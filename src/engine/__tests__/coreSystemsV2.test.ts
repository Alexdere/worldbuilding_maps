import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import {
  BUILTIN_RULEPACK_PRESETS,
  DEFAULT_RULEBOOK_CONFIG,
  evaluateSafeFormula,
  getEffectiveTerrainMod,
  getParam,
  resolveEffectiveRulebook,
  validateSafeFormula,
} from '../registry';
import {
  evaluateCustomRulesForHook,
  evaluateRequirementPredicate,
  evaluateRequirementRules,
} from '../requirements';
import {
  advanceStrategyTurn,
  BUILTIN_PROGRESSION_EVENTS,
  evaluateProgressionEvents,
  evaluateTechBlueprint,
  getAllTechBlueprints,
  startResearchProject,
  TECH_TREE_CATALOG,
} from '../strategy';
import {
  classifyTerrainAt,
  initMatchState,
  previewCombat,
  resolveCombatAction,
} from '../simulation';
import {
  createMemoryExpiryIso,
  distillMemoriesFromThread,
  exportKnowledgeBundleJson,
  exportMemoryVaultToMarkdown,
  exportThreadToMarkdown,
  importExternalKnowledge,
  isMemoryExpired,
  retrieveRelevantMemories,
  sweepExpiredMemories,
} from '../knowledgeIO';
import { buildMapChatContext } from '../mapChatContext';
import type {
  AgeEra,
  ChatThreadRecord,
  CustomRuleCard,
  CustomTechBlueprint,
  RequirementRule,
  TerrainArtPatch,
  WargameScenario,
  WorldMemoryEntry,
  WorldRulebookConfig,
} from '../types';

function makeTestScenario(age: AgeEra): WargameScenario {
  return {
    id: 'scen-test-v2',
    name: 'Thracian Open Rules Test',
    subtitle: 'Unit test theater',
    briefing: 'Test scenario for open rulebook simulation.',
    ageId: age.id,
    bounds: [22, 38, 30, 44],
    defaultView: { lon: 26.5, lat: 41.5, zoom: 4 },
    includedFactions: ['compact', 'turkey'],
    includedUnitIds: ['u-att', 'u-def'],
    includedNodeIds: [],
    includedFrontIds: [],
    includedLineIds: [],
    playerFaction: 'compact',
    fogOfWar: false,
    reconRadiusKm: 120,
    turnNumber: 1,
    phase: 'orders',
    objectives: [],
    turnLog: [],
    updatedAt: '2026-12-24T00:00:00.000Z',
  };
}

function makeCombatAge(): AgeEra {
  const seed = buildSeedWorld();
  const baseAge = seed.ages[0];
  return {
    ...baseAge,
    meta: { ...baseAge.meta, year: 124, season: 'winter' },
    units: [
      {
        id: 'u-att',
        side: 'compact',
        type: 'mech',
        echelon: 'XXX',
        label: '1st Mechanized Corps',
        lon: 26.4,
        lat: 41.65,
        strength: '18k',
        numericStrength: 18,
        notes: '',
        reviewStatus: 'canon',
      },
      {
        id: 'u-def',
        side: 'turkey',
        type: 'inf',
        echelon: 'XX',
        label: '4th Frontier Division',
        lon: 26.62,
        lat: 41.66,
        strength: '8k',
        numericStrength: 8,
        notes: '',
        reviewStatus: 'canon',
      },
    ],
    nodes: [
      {
        id: 'n-depot-c',
        category: 'depot',
        name: 'Edirne Rail Depot',
        faction: 'compact',
        lon: 26.35,
        lat: 41.65,
        tier: 1,
        notes: '',
        reviewStatus: 'canon',
      },
      {
        id: 'n-depot-t',
        category: 'depot',
        name: 'Kirklareli Depot',
        faction: 'turkey',
        lon: 26.9,
        lat: 41.7,
        tier: 1,
        notes: '',
        reviewStatus: 'canon',
      },
    ],
    lines: [],
    zones: [],
  };
}

function makePaintedAlpinePatch(): TerrainArtPatch {
  const cols = 4;
  const rows = 4;
  const total = cols * rows;
  return {
    id: 'patch-test-alpine',
    name: 'Rhodope Alpine Ridge',
    bounds: [26.0, 41.0, 27.5, 42.2],
    cols,
    rows,
    elevations: Array(total).fill(1850),
    groundCover: Array(total).fill('alpine'),
    source: 'procedural_atlas',
    visible: true,
    opacity: 0.85,
    revision: 1,
    createdAt: '2026-12-24T00:00:00.000Z',
  };
}

describe('Layer 0: Open Registry & Safe Formula Engine', () => {
  it('evaluates safe algebraic formulas with precedence and built-in math functions', () => {
    const vars = {
      strength: 12,
      factor: 1.5,
      supply: 1.0,
      morale: 0.9,
      support: 1.15,
      tech: 1.1,
    };
    const res = evaluateSafeFormula('strength * factor * max(0.5, morale) + sqrt(16)', vars);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toBeCloseTo(12 * 1.5 * 0.9 + 4, 4);
    }

    const clampRes = evaluateSafeFormula('clamp(strength ^ 2, 10, 100)', vars);
    expect(clampRes.ok).toBe(true);
    if (clampRes.ok) {
      expect(clampRes.value).toBe(100);
    }
  });

  it('rejects unsafe code injection, unknown functions, and unknown variables cleanly', () => {
    const vars = { strength: 10, factor: 1 };
    expect(evaluateSafeFormula('window.alert(1)', vars).ok).toBe(false);
    expect(evaluateSafeFormula('eval("1+1")', vars).ok).toBe(false);
    expect(evaluateSafeFormula('strength + nonexistentVar', vars).ok).toBe(false);
    expect(evaluateSafeFormula('strength * (1 + 2', vars).ok).toBe(false);
    expect(evaluateSafeFormula('', vars).ok).toBe(false);

    const v = validateSafeFormula('strength * factor', vars);
    expect(v.valid).toBe(true);
    expect(v.sampleResult).toBe(10);
  });

  it('resolves layered world + scenario rulebook overrides without mutating defaults', () => {
    const worldRb = resolveEffectiveRulebook({
      combatAlgorithm: 'lanchester',
      paramOverrides: { 'combat.fortBaseBonus': 0.44 },
      terrainOverrides: { alpine: { defenseBonus: 0.72 } },
    });
    const scenRb = resolveEffectiveRulebook(worldRb, {
      strictness: 'strict',
      paramOverrides: { 'combat.rngVarianceSpread': 0 },
    });

    expect(scenRb.combatAlgorithm).toBe('lanchester');
    expect(scenRb.strictness).toBe('strict');
    expect(getParam(scenRb, 'combat.fortBaseBonus')).toBe(0.44);
    expect(getParam(scenRb, 'combat.rngVarianceSpread')).toBe(0);
    expect(getEffectiveTerrainMod(scenRb, 'alpine').defenseBonus).toBe(0.72);
    // Original default untouched
    expect(getParam(DEFAULT_RULEBOOK_CONFIG, 'combat.fortBaseBonus')).toBe(0.28);
    expect(BUILTIN_RULEPACK_PRESETS.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Layer 0: Universal Requirement & IF-THEN Rule Engine', () => {
  it('evaluates predicates and honors strict / hybrid / sandbox strictness modes', () => {
    const seed = buildSeedWorld();
    const age = seed.ages[0];

    const rules: RequirementRule[] = [
      {
        id: 'r-hard-year',
        label: 'Year >= 120',
        gate: 'hard',
        predicate: { kind: 'year_range', minYear: 120 },
      },
      {
        id: 'r-soft-impossible-var',
        label: 'Requires Secret Charter Variable',
        gate: 'soft',
        softPenaltyMul: 0.5,
        predicate: { kind: 'world_var', key: 'secret_charter_active', op: '==', value: true },
      },
    ];

    const ctx = { age, faction: 'compact' as const, worldVars: {} };

    const hybrid = evaluateRequirementRules(rules, ctx, 'hybrid');
    expect(hybrid.canStart).toBe(true);
    expect(hybrid.speedMultiplier).toBeLessThan(1);
    expect(hybrid.trace.steps.length).toBeGreaterThan(0);

    const strict = evaluateRequirementRules(rules, ctx, 'strict');
    expect(strict.canStart).toBe(false);

    const sandbox = evaluateRequirementRules(rules, ctx, 'sandbox');
    expect(sandbox.canStart).toBe(true);
    expect(sandbox.speedMultiplier).toBe(1);

    // Satisfying worldVar restores full speed even in strict mode
    const satisfied = evaluateRequirementRules(
      rules,
      { ...ctx, worldVars: { secret_charter_active: true } },
      'strict'
    );
    expect(satisfied.canStart).toBe(true);
    expect(satisfied.speedMultiplier).toBe(1);
  });

  it('evaluates composite predicates and fires matching IF-THEN CustomRuleCards', () => {
    const age = makeCombatAge();
    const winterAlpineRule: CustomRuleCard = {
      id: 'rule-winter-alpine',
      name: 'Winter Alpine Defensive Dug-In',
      enabled: true,
      hook: 'combat_defense',
      priority: 10,
      condition: {
        kind: 'all',
        items: [
          { kind: 'season_is', season: 'winter' },
          { kind: 'terrain_is', terrain: 'alpine' },
        ],
      },
      effectKind: 'mul',
      effectValue: 1.3,
    };

    const predHit = evaluateRequirementPredicate(winterAlpineRule.condition, {
      age,
      faction: 'turkey',
      season: 'winter',
      terrain: 'alpine',
    });
    expect(predHit.passed).toBe(true);

    const ruleRes = evaluateCustomRulesForHook([winterAlpineRule], 'combat_defense', {
      age,
      faction: 'turkey',
      season: 'winter',
      terrain: 'alpine',
    });
    expect(ruleRes.multiplier).toBeCloseTo(1.3, 4);
    expect(ruleRes.triggered).toHaveLength(1);
    expect(ruleRes.triggered[0].ruleId).toBe('rule-winter-alpine');

    const missRes = evaluateCustomRulesForHook([winterAlpineRule], 'combat_defense', {
      age,
      faction: 'turkey',
      season: 'summer',
      terrain: 'plain',
    });
    expect(missRes.multiplier).toBe(1);
    expect(missRes.triggered).toHaveLength(0);
  });
});

describe('Layer 1: Grounded Tech Blueprints & World Progression Events', () => {
  it('grounds all built-in techs with conceptual premises, requirements, and proving-site bonus', () => {
    for (const tech of TECH_TREE_CATALOG) {
      expect(tech.conceptualPremise && tech.conceptualPremise.length > 15).toBe(true);
      expect(Array.isArray(tech.requirements) && tech.requirements.length > 0).toBe(true);
    }

    const seed = buildSeedWorld();
    const age = seed.ages.find((a) => a.nodes.some((n) => n.faction === 'compact')) || seed.ages[0];
    const friendlyNode = age.nodes.find((n) => n.faction === 'compact');
    expect(friendlyNode).toBeTruthy();

    const sampleTechId = TECH_TREE_CATALOG[0].id;
    const baseEval = evaluateTechBlueprint(sampleTechId, age, 'compact');
    const provingEval = evaluateTechBlueprint(sampleTechId, age, 'compact', {
      provingNodeId: friendlyNode?.id,
    });

    expect(baseEval).not.toBeNull();
    expect(provingEval).not.toBeNull();
    expect(provingEval!.effectiveRatePerTurn).toBeGreaterThan(baseEval!.effectiveRatePerTurn);
    expect(
      provingEval!.speedTrace.steps.some((s) => s.paramKey === 'strategy.provingGroundBonus')
    ).toBe(true);
  });

  it('supports authoring, researching, and completing a CustomTechBlueprint', () => {
    const seed = buildSeedWorld();
    const age = seed.ages[0];
    const customTech: CustomTechBlueprint = {
      id: 'custom-alpine-cableway',
      branch: 'engines',
      tier: 1,
      name: 'Alpine Aerial Cableway Logistics',
      short: 'Cableways',
      eraHint: 'Year 124+',
      prereqIds: [],
      minBranchLevel: 1,
      researchCost: 30,
      summary: 'High-tension steel cableways lifting ordnance over winter passes.',
      conceptualPremise: 'Engineered to bypass mud and snowbound mountain hairpins.',
      effectLabels: ['+12% mountain supply reach'],
      modifiers: { supplyReachMul: 0.12 },
      requirements: [
        {
          id: 'req-y120',
          label: 'Year 120+',
          gate: 'soft',
          softPenaltyMul: 0.8,
          predicate: { kind: 'year_range', minYear: 120 },
        },
      ],
      custom: true,
    };

    const catalog = getAllTechBlueprints([customTech]);
    expect(catalog.some((t) => t.id === 'custom-alpine-cableway')).toBe(true);

    const strat = startResearchProject(age, 'compact', customTech.id, {
      customTechs: [customTech],
    });
    expect(strat.researchProjects.some((p) => p.techId === customTech.id)).toBe(true);

    let curAge: AgeEra = { ...age, strategy: strat };
    let unlocked = false;
    for (let i = 0; i < 6; i++) {
      const turnRes = advanceStrategyTurn(curAge, { customTechs: [customTech] });
      curAge = { ...curAge, strategy: turnRes.strategy };
      if (turnRes.completedTechs.some((c) => c.techId === customTech.id)) {
        unlocked = true;
        break;
      }
    }
    expect(unlocked).toBe(true);
    expect(curAge.strategy?.unlockedTechs.compact).toContain(customTech.id);
  });

  it('evaluates built-in World Progression Events against live theater conditions', () => {
    const seed = buildSeedWorld();
    const age = seed.ages[0];
    const evaluated = evaluateProgressionEvents(BUILTIN_PROGRESSION_EVENTS, age, 'compact', {
      localPlans: seed.localPlans,
      timeline: seed.timeline,
      worldVars: {},
    });
    expect(evaluated.length).toBe(BUILTIN_PROGRESSION_EVENTS.length);
    expect(evaluated.some((e) => e.triggered)).toBe(true);
  });
});

describe('Layer 1: Open Wargame Simulation, Algorithms & Painted Terrain', () => {
  it('reads painted TerrainArtPatch ground cover directly into combat defense & CalcTrace', () => {
    const age = makeCombatAge();
    const scenario = makeTestScenario(age);
    const state = initMatchState(scenario, age, { mode: 'hotseat' });
    const alpinePatch = makePaintedAlpinePatch();

    const terrainNoPatch = classifyTerrainAt(26.62, 41.66);
    const terrainWithPatch = classifyTerrainAt(26.62, 41.66, [alpinePatch]);
    expect(terrainWithPatch.groundKind).toBe('alpine');
    expect(terrainWithPatch.fromTerrainPatch).toBe('Rhodope Alpine Ridge');
    expect(terrainWithPatch.defenseBonus).toBeGreaterThan(terrainNoPatch.defenseBonus);

    const previewNoPatch = previewCombat(state, age, 'u-att', 'u-def');
    const previewAlpine = previewCombat(
      state,
      age,
      'u-att',
      'u-def',
      undefined,
      DEFAULT_RULEBOOK_CONFIG,
      [alpinePatch]
    );
    expect(previewAlpine).not.toBeNull();
    expect(previewAlpine!.terrainFromPatch).toBe('Rhodope Alpine Ridge');
    expect(previewAlpine!.defenderPower).toBeGreaterThan(previewNoPatch!.defenderPower);
  });

  it('executes Lanchester, Tabletop CRT (with retreat pushback), Custom Formula, and IF-THEN Rules', () => {
    const age = makeCombatAge();
    const scenario = makeTestScenario(age);
    const state = initMatchState(scenario, age, { mode: 'hotseat' });
    const alpinePatch = makePaintedAlpinePatch();

    // 1. Tabletop CRT with zero RNG spread and overwhelming odds
    const crtRb: WorldRulebookConfig = resolveEffectiveRulebook({
      combatAlgorithm: 'crt',
      paramOverrides: { 'combat.rngVarianceSpread': 0, 'combat.retreatDistanceKm': 35 },
    });
    const crtPrev = previewCombat(state, age, 'u-att', 'u-def', undefined, crtRb);
    expect(crtPrev).not.toBeNull();
    expect(crtPrev!.algorithmUsed).toBe('crt');
    expect(crtPrev!.crtBracket).toBeTruthy();
    expect(crtPrev!.crtOutcome).toBeTruthy();
    expect(crtPrev!.retreatKm || 0).toBeGreaterThan(0);

    const defBefore = state.unitStates['u-def'];
    const resolved = resolveCombatAction(
      state,
      scenario,
      age,
      'u-att',
      'u-def',
      true,
      undefined,
      crtRb
    );
    expect(resolved.error).toBeUndefined();
    const defAfter = resolved.state.unitStates['u-def'];
    const movedOrDestroyed =
      defAfter.destroyed ||
      defAfter.lon !== defBefore.lon ||
      defAfter.lat !== defBefore.lat;
    expect(movedOrDestroyed).toBe(true);

    // 2. Lanchester concentration law
    const lanchRb = resolveEffectiveRulebook({ combatAlgorithm: 'lanchester' });
    const lanchPrev = previewCombat(state, age, 'u-att', 'u-def', undefined, lanchRb);
    expect(lanchPrev!.algorithmUsed).toBe('lanchester');
    expect(lanchPrev!.attackerPower).toBeGreaterThan(0);

    // 3. Custom safe formula + IF-THEN rule firing on winter alpine
    const customRb = resolveEffectiveRulebook({
      combatAlgorithm: 'custom_formula',
      customAttackFormula: 'strength * docFactor * 2.0',
      customDefenseFormula: 'strength * docFactor * terrainMul',
      customRules: [
        {
          id: 'rule-frostbite',
          name: 'Winter Alpine Fortitude',
          enabled: true,
          hook: 'combat_defense',
          priority: 10,
          condition: {
            kind: 'all',
            items: [
              { kind: 'season_is', season: 'winter' },
              { kind: 'terrain_is', terrain: 'alpine' },
            ],
          },
          effectKind: 'mul',
          effectValue: 1.5,
        },
      ],
    });
    const customPrev = previewCombat(
      state,
      age,
      'u-att',
      'u-def',
      undefined,
      customRb,
      [alpinePatch]
    );
    expect(customPrev!.algorithmUsed).toBe('custom_formula');
    expect(customPrev!.triggeredRules.some((r) => r.ruleId === 'rule-frostbite')).toBe(true);
    expect(customPrev!.attackerTrace.steps.some((s) => s.label === 'Custom Attack Formula')).toBe(
      true
    );
  });
});

describe('Layer 1: Unified Memory Vault, Expiration & Universal Knowledge IO', () => {
  it('handles memory expiration sweeps, top-K relevance retrieval, and chat context injection', () => {
    const nowIso = '2026-12-24T12:00:00.000Z';
    const entries: WorldMemoryEntry[] = [
      {
        id: 'mem-pinned',
        title: 'Edirne Treaty Boundary',
        body: 'The Maritsa crossing remains demilitarized under Year 119 treaty clauses.',
        kind: 'canon_fact',
        lifecycle: 'pinned',
        scope: 'region',
        lonLat: [26.56, 41.68],
        tags: ['edirne', 'maritsa'],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'mem-expired',
        title: 'Old Scratchpad Idea',
        body: 'Temporary brainstorm that already passed its expiration date.',
        kind: 'working_note',
        lifecycle: 'expiring',
        scope: 'world',
        expiresAt: '2026-12-10T00:00:00.000Z',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'mem-future',
        title: 'Active Draft Note',
        body: 'Check harbor cranes in Trieste next week.',
        kind: 'working_note',
        lifecycle: 'expiring',
        scope: 'world',
        expiresAt: createMemoryExpiryIso(14, nowIso),
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    expect(isMemoryExpired(entries[1], nowIso)).toBe(true);
    expect(isMemoryExpired(entries[2], nowIso)).toBe(false);

    const swept = sweepExpiredMemories(entries, nowIso);
    expect(swept.archivedCount).toBe(1);
    expect(swept.entries.find((e) => e.id === 'mem-expired')?.lifecycle).toBe('archived');
    expect(swept.entries.find((e) => e.id === 'mem-pinned')?.lifecycle).toBe('pinned');

    const retrieved = retrieveRelevantMemories(
      swept.entries,
      { anchor: [26.56, 41.68], queryText: 'Maritsa crossing Edirne', nowIso },
      5
    );
    expect(retrieved.map((r) => r.id)).toContain('mem-pinned');
    expect(retrieved.map((r) => r.id)).not.toContain('mem-expired');

    const seed = buildSeedWorld();
    const ctx = buildMapChatContext({
      world: { ...seed, memoryEntries: swept.entries },
      activeAgeId: seed.activeAgeId,
      anchor: [26.56, 41.68],
      targetYear: 124,
      radiusKm: 250,
      history: [],
      includeMemory: true,
      queryText: 'Maritsa crossing Edirne',
    });
    expect(ctx.injectedMemoryCount).toBeGreaterThanOrEqual(1);
    expect(ctx.memoryText).toContain('Edirne Treaty Boundary');
  });

  it('distills threads and round-trips Atlas Packs, ChatGPT, Claude, Obsidian MD, and raw transcripts', () => {
    const sampleThread: ChatThreadRecord = {
      id: 'talk-test-1',
      title: 'Maritsa River Defense Briefing',
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:30:00.000Z',
      anchor: [26.56, 41.68],
      placeName: 'Edirne',
      targetYear: 124,
      radiusKm: 200,
      mode: 'discuss',
      messages: [
        {
          id: 'm1',
          role: 'user',
          text: 'How well can the Compact hold the Maritsa bridges during winter thaw?',
          at: '2026-12-20T10:00:00.000Z',
        },
        {
          id: 'm2',
          role: 'assistant',
          text: '**Assessment:** Edirne stone spans remain bottlenecked by narrow rail approaches.\n- Reserve pontoons must be staged south of Svilengrad.\n- Tension with regional rail syndicates may delay heavy bridge timber.',
          at: '2026-12-20T10:05:00.000Z',
        },
      ],
    };

    const distilled = distillMemoriesFromThread(sampleThread);
    expect(distilled.length).toBeGreaterThanOrEqual(1);

    const sampleMemory: WorldMemoryEntry = {
      id: 'm-1',
      title: 'Svilengrad Pontoon Cache',
      body: 'Hidden timber pontoons stored near Svilengrad.',
      kind: 'canon_fact',
      lifecycle: 'pinned',
      scope: 'region',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    };

    // 1. Export & re-import Atlas Knowledge Pack JSON
    const packJson = exportKnowledgeBundleJson({
      worldTitle: 'Thrace Test',
      docs: [
        {
          id: 'doc-1',
          title: 'Maritsa Engineering Folio',
          category: 'reference',
          body: 'Bridge load ratings along the lower Maritsa.',
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
      threads: [sampleThread],
      memories: [sampleMemory],
    });
    const reimportedPack = importExternalKnowledge(packJson, 'atlas-pack.json');
    expect(reimportedPack.format).toBe('atlas_bundle');
    expect(reimportedPack.docs).toHaveLength(1);
    expect(reimportedPack.threads).toHaveLength(1);
    expect(reimportedPack.memories).toHaveLength(1);

    expect(exportThreadToMarkdown(sampleThread)).toContain('type: chat_thread');
    expect(exportMemoryVaultToMarkdown([sampleMemory], 'Thrace Test')).toContain(
      'Svilengrad Pontoon Cache'
    );

    // 2. ChatGPT conversations.json tree format
    const chatGptJson = JSON.stringify([
      {
        id: 'gpt-conv-1',
        title: 'Bosphorus Ferry Logistics',
        create_time: 1734690000,
        update_time: 1734693600,
        mapping: {
          root: { id: 'root', parent: null, children: ['n1'] },
          n1: {
            id: 'n1',
            parent: 'root',
            children: ['n2'],
            message: {
              author: { role: 'user' },
              create_time: 1734690010,
              content: { parts: ['Design a night rail-ferry crossing across the Straits.'] },
            },
          },
          n2: {
            id: 'n2',
            parent: 'n1',
            children: [],
            message: {
              author: { role: 'assistant' },
              create_time: 1734690050,
              content: { parts: ['Use low-profile diesel barges with blackened deck screens.'] },
            },
          },
        },
      },
    ]);
    const gptImported = importExternalKnowledge(chatGptJson, 'conversations.json');
    expect(gptImported.format).toBe('chatgpt_json');
    expect(gptImported.threads).toHaveLength(1);
    expect(gptImported.threads[0].messages).toHaveLength(2);

    // 3. Claude export format
    const claudeJson = JSON.stringify([
      {
        uuid: 'claude-conv-1',
        name: 'Trieste Scrip Crisis',
        created_at: '2026-12-19T08:00:00.000Z',
        updated_at: '2026-12-19T08:20:00.000Z',
        chat_messages: [
          { sender: 'human', text: 'What happens if Pula shipyard bonds default?' },
          { sender: 'assistant', text: 'Merchant houses demand gold clearing within 72 hours.' },
        ],
      },
    ]);
    const claudeImported = importExternalKnowledge(claudeJson, 'claude_export.json');
    expect(claudeImported.format).toBe('claude_json');
    expect(claudeImported.threads).toHaveLength(1);
    expect(claudeImported.threads[0].messages).toHaveLength(2);

    // 4. Obsidian Markdown with YAML frontmatter (Memory card)
    const obsidianMem = `---\ntype: memory\ntitle: Pula Steel Quota\nkind: world_law\nlifecycle: pinned\nscope: faction\nfaction: compact\ntags: [steel, shipyard]\n---\nPula yards reserve 40% of crucible steel for coastal defense hulls.`;
    const obsMemRes = importExternalKnowledge(obsidianMem, 'pula-steel.md');
    expect(obsMemRes.format).toBe('markdown_frontmatter');
    expect(obsMemRes.memories).toHaveLength(1);
    expect(obsMemRes.memories[0].lifecycle).toBe('pinned');

    // 5. Raw transcript
    const transcript = `User: Sketch a smuggling tavern in Alexandroupolis.\nAssistant: The Lantern & Salt warehouse overlooks the old timber quay, run by retired Aegean pilots.`;
    const transRes = importExternalKnowledge(transcript, 'tavern-notes.txt');
    expect(transRes.format).toBe('transcript');
    expect(transRes.threads).toHaveLength(1);
    expect(transRes.threads[0].messages).toHaveLength(2);
  });
});
