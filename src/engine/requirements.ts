import { areFactionsAllied } from '../data/seedWorld';
import { evaluateLocalPlanReadiness } from './localPlans';
import type {
  AgeEra,
  CalcTrace,
  CalcTraceStep,
  CustomRuleCard,
  FactionId,
  LocalPlan,
  PowerEntry,
  RequirementPredicate,
  RequirementRule,
  RuleHook,
  TerrainGroundKind,
  TimelineEvent,
  WorldRulebookConfig,
} from './types';

export interface RequirementEvalContext {
  age: AgeEra;
  faction: FactionId;
  localPlans?: Record<string, LocalPlan>;
  timeline?: TimelineEvent[];
  worldVars?: Record<string, number | string | boolean>;
  /** Optional dynamic combat/turn context for custom IF-THEN rule hooks */
  season?: string;
  terrain?: TerrainGroundKind;
  unitSupplied?: boolean;
}

export interface PredicateEvalResult {
  passed: boolean;
  detail: string;
}

export interface EvaluatedRequirementCheck {
  id: string;
  label: string;
  gate: 'hard' | 'soft';
  passed: boolean;
  detail: string;
  speedImpactLabel?: string;
}

export interface RequirementSuiteEvaluation {
  canStart: boolean;
  hardPassed: boolean;
  softPassedCount: number;
  softTotalCount: number;
  speedMultiplier: number;
  checks: EvaluatedRequirementCheck[];
  trace: CalcTrace;
}

function findFactionPower(age: AgeEra, faction: FactionId): PowerEntry | null {
  const f = faction.toLowerCase();
  return (
    age.powers.find(
      (p) =>
        p.side.toLowerCase() === f ||
        p.id.toLowerCase() === f ||
        p.n.toLowerCase().includes(f) ||
        (f === 'compact' && /compact|danube/i.test(p.n)) ||
        (f === 'turkey' && /turk|anatol/i.test(p.n)) ||
        (f === 'greece' && /greec|hellen/i.test(p.n)) ||
        (f === 'france' && /franc/i.test(p.n)) ||
        (f === 'spain' && /spain|iber/i.test(p.n))
    ) || null
  );
}

function nodeMatchesFaction(nodeFaction: FactionId | undefined, targetFaction: FactionId): boolean {
  if (!nodeFaction) return false;
  return nodeFaction === targetFaction || areFactionsAllied(nodeFaction, targetFaction);
}

/**
 * Pure Layer 0 Universal Predicate Evaluator.
 * Used identically across Tech Blueprints, Strategic Builds, World Events, and Wargame Custom Rules.
 */
export function evaluateRequirementPredicate(
  pred: RequirementPredicate,
  ctx: RequirementEvalContext
): PredicateEvalResult {
  const { age, faction, localPlans, timeline, worldVars } = ctx;

  switch (pred.kind) {
    case 'all': {
      if (!pred.items.length) return { passed: true, detail: 'All conditions satisfied' };
      const results = pred.items.map((item) => evaluateRequirementPredicate(item, ctx));
      const failed = results.filter((r) => !r.passed);
      return {
        passed: failed.length === 0,
        detail:
          failed.length === 0
            ? results.map((r) => r.detail).join(' · ')
            : failed.map((r) => r.detail).join('; '),
      };
    }

    case 'any': {
      if (!pred.items.length) return { passed: true, detail: 'No gate' };
      const results = pred.items.map((item) => evaluateRequirementPredicate(item, ctx));
      const hit = results.find((r) => r.passed);
      return {
        passed: Boolean(hit),
        detail: hit ? hit.detail : `Needs any: ${results.map((r) => r.detail).join(' OR ')}`,
      };
    }

    case 'not': {
      const inner = evaluateRequirementPredicate(pred.item, ctx);
      return {
        passed: !inner.passed,
        detail: inner.passed ? `Blocked by: ${inner.detail}` : `Clear (${inner.detail})`,
      };
    }

    case 'has_tech': {
      const unlocked = age.strategy?.unlockedTechs?.[faction] || [];
      const has = unlocked.includes(pred.techId);
      return {
        passed: has,
        detail: has ? `Tech "${pred.techId}" adopted` : `Requires tech "${pred.techId}"`,
      };
    }

    case 'branch_level': {
      const power = findFactionPower(age, faction);
      const cur = Number(power?.tech?.[pred.branch] ?? 0);
      const passed = cur >= pred.min;
      return {
        passed,
        detail: `${pred.branch.toUpperCase()} level ${cur}/${pred.min}`,
      };
    }

    case 'controls_node_category': {
      const matching = age.nodes.filter(
        (n) => n.category === pred.category && nodeMatchesFaction(n.faction, faction)
      );
      const count = matching.length;
      const passed = count >= pred.minCount;
      return {
        passed,
        detail: `${count}/${pred.minCount} ${pred.category} site${pred.minCount === 1 ? '' : 's'}`,
      };
    }

    case 'controls_named_site': {
      const q = pred.query.trim().toLowerCase();
      const found = age.nodes.find(
        (n) =>
          nodeMatchesFaction(n.faction, faction) &&
          ((n.canonicalId || '').toLowerCase() === q || n.name.toLowerCase().includes(q))
      );
      return {
        passed: Boolean(found),
        detail: found ? `Controls ${found.name}` : `Does not control "${pred.query}"`,
      };
    }

    case 'has_local_plan_readiness': {
      const plans = localPlans || {};
      const friendlyNodes = age.nodes.filter(
        (n) =>
          n.localPlanId &&
          nodeMatchesFaction(n.faction, faction) &&
          (!pred.category || n.category === pred.category)
      );
      let bestDef = 0;
      let bestSup = 0;
      let bestName = '';
      for (const n of friendlyNodes) {
        const plan = plans[n.localPlanId!];
        if (!plan) continue;
        const r = evaluateLocalPlanReadiness(plan);
        const meetsDef = pred.minDefense === undefined || r.defenseScore >= pred.minDefense;
        const meetsPow =
          pred.minPower === undefined || r.supplyCapacity >= pred.minPower || r.powerBalance >= 0;
        if (r.defenseScore >= bestDef) {
          bestDef = r.defenseScore;
          bestSup = r.supplyCapacity;
          bestName = n.name;
        }
        if (meetsDef && meetsPow) {
          return {
            passed: true,
            detail: `${n.name} plan ready (Def ${r.defenseScore}, Supply ${r.supplyCapacity}%)`,
          };
        }
      }
      return {
        passed: false,
        detail: bestName
          ? `Best plan ${bestName} (Def ${bestDef}, Supply ${bestSup}%) below target`
          : `No qualifying ${pred.category || 'site'} Local Plan`,
      };
    }

    case 'corridor_network': {
      const count = age.lines.filter(
        (l) => l.category === pred.lineCategory && (!l.side || nodeMatchesFaction(l.side, faction))
      ).length;
      const passed = count >= pred.minCount;
      return {
        passed,
        detail: `${count}/${pred.minCount} ${pred.lineCategory} corridor${pred.minCount === 1 ? '' : 's'}`,
      };
    }

    case 'resource_capacity': {
      const power = findFactionPower(age, faction);
      let actual = 0;
      if (pred.resource === 'steel') actual = Number(power?.steel ?? 0);
      else if (pred.resource === 'oil') actual = Number(power?.oil ?? 0);
      else if (pred.resource === 'output') actual = Number(power?.out ?? 0);
      else if (pred.resource === 'pop') actual = Number(power?.pop ?? 0);
      const passed = actual >= pred.min;
      return {
        passed,
        detail: `${pred.resource.toUpperCase()} ${actual.toFixed(1)}/${pred.min}`,
      };
    }

    case 'year_range': {
      const y = age.meta.year;
      const okMin = pred.minYear === undefined || y >= pred.minYear;
      const okMax = pred.maxYear === undefined || y <= pred.maxYear;
      return {
        passed: okMin && okMax,
        detail:
          pred.minYear !== undefined && pred.maxYear !== undefined
            ? `Year ${y} (window Y${pred.minYear}–Y${pred.maxYear})`
            : pred.minYear !== undefined
              ? `Year ${y} (needs Y${pred.minYear}+)`
              : `Year ${y} (max Y${pred.maxYear})`,
      };
    }

    case 'timeline_event_tag': {
      const kw = pred.keyword.trim().toLowerCase();
      const hit = (timeline || []).find(
        (ev) => ev.title.toLowerCase().includes(kw) || ev.text.toLowerCase().includes(kw)
      );
      return {
        passed: Boolean(hit),
        detail: hit ? `Chronicle: "${hit.title}"` : `No chronicle event matching "${pred.keyword}"`,
      };
    }

    case 'graph_relation': {
      const count = (age.edges || []).filter((e) => e.relation === pred.relation).length;
      const passed = count >= pred.minEdges;
      return {
        passed,
        detail: `${count}/${pred.minEdges} "${pred.relation}" links`,
      };
    }

    case 'season_is': {
      const curSeason = (ctx.season || age.meta.season || '').trim().toLowerCase();
      const target = pred.season.trim().toLowerCase();
      const passed = curSeason.includes(target);
      return {
        passed,
        detail: passed ? `Season is ${curSeason}` : `Season is ${curSeason || 'unknown'} (needs ${target})`,
      };
    }

    case 'terrain_is': {
      const cur = ctx.terrain || 'plain';
      const passed = cur === pred.terrain;
      return {
        passed,
        detail: passed ? `Terrain is ${cur}` : `Terrain is ${cur} (needs ${pred.terrain})`,
      };
    }

    case 'unit_supplied': {
      const cur = ctx.unitSupplied ?? true;
      const passed = cur === pred.expected;
      return {
        passed,
        detail: cur ? 'Unit is supplied' : 'Unit is unsupplied',
      };
    }

    case 'world_var': {
      const val = worldVars?.[pred.key];
      let passed = false;
      if (pred.op === '==') passed = val === pred.value;
      else if (pred.op === '!=') passed = val !== pred.value;
      else if (pred.op === '>=') passed = Number(val ?? 0) >= Number(pred.value);
      else if (pred.op === '<=') passed = Number(val ?? 0) <= Number(pred.value);
      return {
        passed,
        detail: `${pred.key} = ${String(val ?? 'unset')} (needs ${pred.op} ${String(pred.value)})`,
      };
    }
  }
}

/**
 * Evaluates a full RequirementRule suite honoring the World Rulebook strictness mode:
 * - 'hybrid': hard gates block; soft gates act as speed/cost multipliers & accelerators.
 * - 'strict': both hard AND soft gates block until met.
 * - 'sandbox': author override — always startable, soft bonuses still accelerate cleanly.
 */
export function evaluateRequirementRules(
  rules: RequirementRule[],
  ctx: RequirementEvalContext,
  strictness: WorldRulebookConfig['strictness'] = 'hybrid',
  suiteLabel = 'Requirements'
): RequirementSuiteEvaluation {
  const checks: EvaluatedRequirementCheck[] = [];
  const traceSteps: CalcTraceStep[] = [];
  let hardPassed = true;
  let softPassedCount = 0;
  let softTotalCount = 0;
  let speedMultiplier = 1.0;

  for (const rule of rules) {
    const res = evaluateRequirementPredicate(rule.predicate, ctx);
    let speedImpactLabel: string | undefined;

    if (rule.gate === 'hard') {
      if (!res.passed) hardPassed = false;
      traceSteps.push({
        label: rule.label,
        value: res.passed ? 'PASS' : 'BLOCKED',
        op: 'check',
        note: res.detail,
      });
    } else {
      softTotalCount++;
      if (res.passed) {
        softPassedCount++;
        if (typeof rule.softBonusMul === 'number' && rule.softBonusMul !== 1) {
          speedMultiplier *= rule.softBonusMul;
          const pct = Math.round((rule.softBonusMul - 1) * 100);
          speedImpactLabel = `${pct >= 0 ? '+' : ''}${pct}% speed`;
          traceSteps.push({
            label: rule.label,
            value: Number(rule.softBonusMul.toFixed(2)),
            op: 'mul',
            note: `${res.detail} (${speedImpactLabel})`,
          });
        } else {
          traceSteps.push({
            label: rule.label,
            value: 'READY',
            op: 'check',
            note: res.detail,
          });
        }
      } else {
        if (
          strictness !== 'sandbox' &&
          typeof rule.softPenaltyMul === 'number' &&
          rule.softPenaltyMul !== 1
        ) {
          speedMultiplier *= rule.softPenaltyMul;
          const pct = Math.round((rule.softPenaltyMul - 1) * 100);
          speedImpactLabel = `${pct}% speed`;
          traceSteps.push({
            label: rule.label,
            value: Number(rule.softPenaltyMul.toFixed(2)),
            op: 'mul',
            note: `${res.detail} (${speedImpactLabel})`,
          });
        } else {
          traceSteps.push({
            label: rule.label,
            value: strictness === 'sandbox' ? 'BYPASS' : 'UNMET',
            op: 'check',
            note: res.detail,
          });
        }
      }
    }

    checks.push({
      id: rule.id,
      label: rule.label,
      gate: rule.gate,
      passed: res.passed,
      detail: res.detail,
      speedImpactLabel,
    });
  }

  speedMultiplier = Number(Math.max(0.35, Math.min(2.5, speedMultiplier)).toFixed(2));
  const canStart =
    strictness === 'sandbox'
      ? true
      : strictness === 'strict'
        ? hardPassed && softPassedCount === softTotalCount
        : hardPassed;

  return {
    canStart,
    hardPassed,
    softPassedCount,
    softTotalCount,
    speedMultiplier,
    checks,
    trace: {
      label: suiteLabel,
      result: canStart ? `${speedMultiplier}× speed` : 'Locked',
      steps: traceSteps,
    },
  };
}

export interface HookRuleOutcome {
  multiplier: number;
  additiveBonus: number;
  moraleDelta: number;
  strengthDelta: number;
  vpDelta: number;
  logs: string[];
  triggered: Array<{ ruleId: string; name: string; effectSummary: string }>;
}

/**
 * Evaluates all enabled user-authored or preset IF-THEN CustomRuleCards for a given hook.
 */
export function evaluateCustomRulesForHook(
  rules: CustomRuleCard[] | undefined,
  hook: RuleHook,
  ctx: RequirementEvalContext
): HookRuleOutcome {
  let multiplier = 1.0;
  let additiveBonus = 0;
  let moraleDelta = 0;
  let strengthDelta = 0;
  let vpDelta = 0;
  const logs: string[] = [];
  const triggered: Array<{ ruleId: string; name: string; effectSummary: string }> = [];

  if (!rules || rules.length === 0) {
    return { multiplier, additiveBonus, moraleDelta, strengthDelta, vpDelta, logs, triggered };
  }

  for (const rule of rules) {
    if (!rule.enabled || rule.hook !== hook) continue;
    const evalRes = evaluateRequirementPredicate(rule.condition, ctx);
    if (!evalRes.passed) continue;

    let effectSummary = '';
    switch (rule.effectKind) {
      case 'mul':
        multiplier *= rule.effectValue;
        effectSummary = `×${rule.effectValue.toFixed(2)}`;
        break;
      case 'add':
        additiveBonus += rule.effectValue;
        effectSummary = `${rule.effectValue >= 0 ? '+' : ''}${rule.effectValue}`;
        break;
      case 'morale_delta':
        moraleDelta += rule.effectValue;
        effectSummary = `${rule.effectValue >= 0 ? '+' : ''}${rule.effectValue} morale`;
        break;
      case 'strength_delta':
        strengthDelta += rule.effectValue;
        effectSummary = `${rule.effectValue >= 0 ? '+' : ''}${rule.effectValue}k strength`;
        break;
      case 'vp_delta':
        vpDelta += rule.effectValue;
        effectSummary = `${rule.effectValue >= 0 ? '+' : ''}${rule.effectValue} VP`;
        break;
      case 'log':
        effectSummary = 'event note';
        break;
    }

    if (rule.logMessage) logs.push(rule.logMessage);
    triggered.push({ ruleId: rule.id, name: rule.name, effectSummary });
  }

  return {
    multiplier: Number(multiplier.toFixed(3)),
    additiveBonus: Number(additiveBonus.toFixed(3)),
    moraleDelta,
    strengthDelta: Number(strengthDelta.toFixed(2)),
    vpDelta,
    logs,
    triggered,
  };
}
