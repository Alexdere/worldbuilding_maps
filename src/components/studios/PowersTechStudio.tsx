import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  Cpu,
  Crosshair,
  FastForward,
  FlaskConical,
  Hammer,
  Lock,
  MapPin,
  Plus,
  Rocket,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  Table2,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS, POWER_TECHS } from '../../data/seedWorld';
import { resolveEffectiveRulebook } from '../../engine/registry';
import {
  advanceStrategyTurn,
  BUILTIN_PROGRESSION_EVENTS,
  canResearchTech,
  computeFactionModifiers,
  computePowerModifiers,
  createBuildOrder,
  ensureAgeStrategy,
  evaluateBuildBlueprint,
  evaluateProgressionEvents,
  evaluateTechBlueprint,
  getAllTechBlueprints,
  getTechNode,
  materializeBuildOrder,
  startResearchProject,
  STRATEGIC_BUILD_CATALOG,
  TECH_BRANCH_META,
  TECH_TREE_CATALOG,
  unlockFactionTech,
} from '../../engine/strategy';
import { describeRecipes, resolveChoiceManifest } from '../../engine/worldManifest';
import type {
  AgeEra,
  AgeStrategyState,
  CustomTechBlueprint,
  FactionId,
  LocalPlan,
  ManifestRecipe,
  NodeCategory,
  PowerEntry,
  PowerTech,
  RequirementRule,
  StrategicBuildKind,
  StrategicBuildOrder,
  TimelineEvent,
  WorldProgressionEvent,
  WorldRulebookConfig,
} from '../../types/world';
import { makeId } from '../../utils/geo';

export interface PowersTechStudioProps {
  powers: PowerEntry[];
  onUpdatePower: (id: string, patch: Partial<PowerEntry>) => void;
  onAddPower: (power: Omit<PowerEntry, 'id'>) => PowerEntry;
  onDeletePower: (id: string) => void;
  onLocateOnMap: (lon: number, lat: number, zoom: number) => void;
  onOpenSpreadsheet?: () => void;
  /** Optional Grand Strategy & Theorize hooks (backwards-compatible when omitted) */
  age?: AgeEra;
  localPlans?: Record<string, LocalPlan>;
  timeline?: TimelineEvent[];
  worldVars?: Record<string, number | string | boolean>;
  rulebook?: WorldRulebookConfig;
  customTechs?: CustomTechBlueprint[];
  progressionEvents?: WorldProgressionEvent[];
  manifestRecipeOverrides?: Record<string, ManifestRecipe[]>;
  onUnlockTech?: (faction: FactionId, techId: string) => void;
  onStartResearch?: (faction: FactionId, techId: string, provingNodeId?: string) => void;
  onAddCustomTech?: (tech: CustomTechBlueprint) => void;
  onDeleteCustomTech?: (techId: string) => void;
  onResolveProgressionEvent?: (eventId: string, choiceId: string) => void;
  onAddProgressionEvent?: (ev: WorldProgressionEvent) => void;
  onChangeRuleStrictness?: (strictness: WorldRulebookConfig['strictness']) => void;
  onOpenUnderTheHood?: (focusParamKey?: string) => void;
  onAddBuildOrder?: (
    order: Omit<StrategicBuildOrder, 'id' | 'createdAt' | 'turnsDone' | 'status'>
  ) => void;
  onAdvanceStrategyTurn?: () => void;
  onCommitBuildOrder?: (orderId: string) => void;
  onDeleteBuildOrder?: (orderId: string) => void;
  onOpenWargame?: () => void;
}

type StudioSubTab = 'constellation' | 'tree' | 'events' | 'build';

const HALL_IMAGE = './assets/images/horizon_powers_hall_1797789280311.jpg';

const TECH_LABELS: Record<keyof PowerTech, string> = {
  signals: 'Signals',
  air: 'Aviation',
  naval: 'Naval',
  armour: 'Armour',
  engines: 'Engines',
  chemistry: 'Chemistry',
};

const FALLBACK_THEATER_PRESETS: Array<{ name: string; lon: number; lat: number }> = [
  { name: 'Edirne (Maritsa)', lon: 26.56, lat: 41.68 },
  { name: 'Trieste (Compact Core)', lon: 13.78, lat: 45.65 },
  { name: 'Alexandroupolis', lon: 25.87, lat: 40.85 },
  { name: 'Ankara (Plateau)', lon: 32.85, lat: 39.93 },
  { name: 'Athens (Piraeus)', lon: 23.73, lat: 37.98 },
  { name: 'Malta (Central Hinge)', lon: 14.44, lat: 35.89 },
  { name: 'Biskra (Sahara Rim)', lon: 5.73, lat: 34.72 },
  { name: 'Marseille / Toulon', lon: 5.37, lat: 43.3 },
  { name: 'Cap de Creus', lon: 3.31, lat: 42.32 },
  { name: 'Alexandria', lon: 29.92, lat: 31.2 },
];

const BUILD_KIND_GROUPS: Array<{ title: string; kinds: StrategicBuildKind[] }> = [
  {
    title: 'Fortifications & Bases',
    kinds: ['fort', 'airfield', 'base'],
  },
  {
    title: 'Logistics & Economy',
    kinds: ['depot', 'rail', 'oil', 'industry'],
  },
  {
    title: 'Mobilization (Forces)',
    kinds: ['unit_brigade', 'unit_armor', 'unit_air', 'unit_naval'],
  },
];

function avgTech(p: PowerEntry): number {
  const vals = POWER_TECHS.map((k) => p.tech[k] || 0);
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function radarPoint(cx: number, cy: number, r: number, index: number, total: number) {
  const angle = -Math.PI / 2 + (index * Math.PI * 2) / total;
  return {
    x: cx + Math.cos(angle) * r,
    y: cy + Math.sin(angle) * r,
  };
}

function fmtSignedPct(mul: number): string {
  const pct = Math.round((mul - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none dark:border-[#c6daf0]/18 dark:bg-[#1a2330]/90 dark:text-[#e8eef5]';

export const PowersTechStudio: React.FC<PowersTechStudioProps> = ({
  powers,
  onUpdatePower,
  onAddPower,
  onDeletePower,
  onLocateOnMap,
  onOpenSpreadsheet,
  age,
  localPlans,
  timeline,
  worldVars,
  rulebook,
  customTechs = [],
  progressionEvents = [],
  manifestRecipeOverrides = {},
  onUnlockTech,
  onStartResearch,
  onAddCustomTech,
  onDeleteCustomTech,
  onResolveProgressionEvent,
  onAddProgressionEvent,
  onChangeRuleStrictness,
  onOpenUnderTheHood,
  onAddBuildOrder,
  onAdvanceStrategyTurn,
  onCommitBuildOrder,
  onDeleteBuildOrder,
  onOpenWargame,
}) => {
  const [subTab, setSubTab] = useState<StudioSubTab>('constellation');
  const [selectedId, setSelectedId] = useState<string>(powers[0]?.id || '');
  const [compareId, setCompareId] = useState<string>(powers[1]?.id || '');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [inspectedTechId, setInspectedTechId] = useState<string>(TECH_TREE_CATALOG[0]?.id || 'sig-wireless');
  const [provingNodeId, setProvingNodeId] = useState<string>('');
  const [customTechOpen, setCustomTechOpen] = useState(false);

  // Custom Tech Blueprint creator form state
  const [ctName, setCtName] = useState('');
  const [ctBranch, setCtBranch] = useState<keyof PowerTech>('signals');
  const [ctTier, setCtTier] = useState<1 | 2 | 3>(2);
  const [ctCost, setCtCost] = useState(70);
  const [ctPremise, setCtPremise] = useState('');
  const [ctSummary, setCtSummary] = useState('');
  const [ctAttackBonus, setCtAttackBonus] = useState(0.08);
  const [ctDefenseBonus, setCtDefenseBonus] = useState(0.05);
  const [ctIndustryBonus, setCtIndustryBonus] = useState(0);
  const [ctReqKind, setCtReqKind] = useState<'none' | 'facility' | 'steel' | 'year'>('facility');
  const [ctReqFacility, setCtReqFacility] = useState<NodeCategory>('industry');
  const [ctReqMin, setCtReqMin] = useState(1);

  // Custom Progression Event creator state
  const [newEvOpen, setNewEvOpen] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evSummary, setEvSummary] = useState('');
  const [evMinYear, setEvMinYear] = useState(age?.meta?.year ?? 124);
  const [evChoiceA, setEvChoiceA] = useState('Adopt Reform');
  const [evChoiceB, setEvChoiceB] = useState('Preserve Doctrine');
  const [localResolvedEvents, setLocalResolvedEvents] = useState<Record<string, string>>({});

  // Local fallback strategy state when parent doesn't pass `age` / mutation callbacks
  const [fallbackStrategy, setFallbackStrategy] = useState<AgeStrategyState>(() =>
    ensureAgeStrategy(age)
  );

  // Build Planner form state
  const [buildKind, setBuildKind] = useState<StrategicBuildKind>('fort');
  const [buildTitle, setBuildTitle] = useState<string>('');
  const [buildLon, setBuildLon] = useState<string>('26.56');
  const [buildLat, setBuildLat] = useState<string>('41.68');
  const [buildEndLon, setBuildEndLon] = useState<string>('25.87');
  const [buildEndLat, setBuildEndLat] = useState<string>('40.85');
  const [buildNotes, setBuildNotes] = useState<string>('');
  const [queueFilter, setQueueFilter] = useState<'selected' | 'all'>('selected');

  const selected = powers.find((p) => p.id === selectedId) || powers[0] || null;
  const comparePower =
    powers.find((p) => p.id === compareId && p.id !== selected?.id) || null;

  const effectiveRulebook = useMemo(() => resolveEffectiveRulebook(rulebook), [rulebook]);
  const allTechBlueprints = useMemo(() => getAllTechBlueprints(customTechs), [customTechs]);
  const strategyEvalOpts = useMemo(
    () => ({
      localPlans,
      timeline,
      worldVars,
      rulebook: effectiveRulebook,
      customTechs,
    }),
    [localPlans, timeline, worldVars, effectiveRulebook, customTechs]
  );

  const effectiveStrategy: AgeStrategyState = useMemo(() => {
    if (age?.strategy) return ensureAgeStrategy(age);
    return fallbackStrategy;
  }, [age, fallbackStrategy]);

  const effectiveAgeForEngine: AgeEra = useMemo(() => {
    if (age) {
      return {
        ...age,
        powers,
        strategy: effectiveStrategy,
      };
    }
    return {
      id: 'preview-age',
      name: 'Active Era',
      eraLabel: 'Y124',
      summary: '',
      meta: {
        title: 'Atlas',
        turnLabel: 'Year 124',
        year: 124,
        season: 'spring',
        scripTrust: 8,
        notes: '',
      },
      growth: {
        anchorYear: 124,
        annualRatePct: 0.9,
        baseMultiplier: 1,
        secondaryMultiplier: 1,
        secondaryLabel: '',
      },
      turns: [],
      activeTurnIndex: 0,
      units: [],
      nodes: [],
      lines: [],
      zones: [],
      groups: [],
      edges: [],
      coupledFronts: [],
      powers,
      regions: [],
      strategy: effectiveStrategy,
    };
  }, [age, powers, effectiveStrategy]);

  const selectedFaction: FactionId = selected?.side || 'compact';

  const selectedUnlockedIds = useMemo(
    () => effectiveStrategy.unlockedTechs[selectedFaction] || [],
    [effectiveStrategy, selectedFaction]
  );

  const selectedModifiers = useMemo(() => {
    if (!selected) return computeFactionModifiers(effectiveAgeForEngine, 'compact');
    // Bind directly to the selected PowerEntry's live sliders + faction unlocked doctrines
    return computePowerModifiers(selected, selectedUnlockedIds);
  }, [selected, selectedUnlockedIds, effectiveAgeForEngine]);

  const activeResearchForSelected = useMemo(
    () => effectiveStrategy.researchProjects.find((r) => r.faction === selectedFaction) || null,
    [effectiveStrategy.researchProjects, selectedFaction]
  );

  const theaterPresets = useMemo(() => {
    if (age?.nodes && age.nodes.length > 0) {
      const hubs = age.nodes
        .filter(
          (n) =>
            (n.category === 'place' && (n.tier ?? 2) <= 1) ||
            n.category === 'base' ||
            n.category === 'fort' ||
            n.category === 'depot'
        )
        .slice(0, 14)
        .map((n) => ({ name: n.name, lon: n.lon, lat: n.lat }));
      if (hubs.length >= 4) return hubs;
    }
    return FALLBACK_THEATER_PRESETS;
  }, [age]);

  const maxStats = useMemo(() => {
    return {
      pop: Math.max(1, ...powers.map((p) => p.pop || 0)),
      out: Math.max(1, ...powers.map((p) => p.out || 0)),
      steel: Math.max(1, ...powers.map((p) => p.steel || 0)),
      oil: Math.max(1, ...powers.map((p) => p.oil || 0)),
      planes: Math.max(1, ...powers.map((p) => p.planes || 0)),
      tanks: Math.max(1, ...powers.map((p) => p.tanks || 0)),
    };
  }, [powers]);

  const handleCreatePower = () => {
    const created = onAddPower({
      n: 'New Power',
      side: 'other',
      p: [18, 41],
      pop: 5,
      out: 25,
      steel: 1.2,
      oil: 10,
      yards: 2,
      planes: 60,
      tanks: 80,
      hulls: '25 light vessels',
      tech: { signals: 5, air: 5, naval: 5, armour: 5, engines: 5, chemistry: 5 },
      note: '',
    });
    setSelectedId(created.id);
  };

  const handleUnlockTech = (faction: FactionId, techId: string) => {
    const node = getTechNode(techId, customTechs);
    if (onUnlockTech) {
      onUnlockTech(faction, techId);
    } else {
      setFallbackStrategy((prev) => unlockFactionTech(prev, faction, techId));
    }
    if (node) {
      setStatusNotice(`Adopted "${node.name}" for ${FACTION_LABELS[faction] || faction}.`);
    }
  };

  const handleStartResearch = (faction: FactionId, techId: string, siteId?: string) => {
    const node = getTechNode(techId, customTechs);
    const chosenSite = siteId || provingNodeId || undefined;
    if (onStartResearch) {
      onStartResearch(faction, techId, chosenSite);
    } else {
      setFallbackStrategy(() =>
        startResearchProject(effectiveAgeForEngine, faction, techId, {
          ...strategyEvalOpts,
          provingNodeId: chosenSite,
        })
      );
    }
    if (node) {
      const siteNode = chosenSite ? effectiveAgeForEngine.nodes.find((n) => n.id === chosenSite) : null;
      setStatusNotice(
        `Started prototype on "${node.name}" (${node.researchCost} pts${siteNode ? ` · anchored at ${siteNode.name}` : ''}).`
      );
    }
  };

  const friendlyProvingSites = useMemo(() => {
    const fac = selected?.side || 'compact';
    return effectiveAgeForEngine.nodes
      .filter(
        (n) =>
          (!n.faction || n.faction === fac) &&
          ['industry', 'fort', 'base', 'airfield', 'depot', 'oil', 'place'].includes(n.category)
      )
      .slice(0, 28);
  }, [effectiveAgeForEngine.nodes, selected?.side]);

  const inspectedBlueprintEval = useMemo(() => {
    if (!selected) return null;
    return evaluateTechBlueprint(
      inspectedTechId,
      effectiveAgeForEngine,
      selected.side,
      strategyEvalOpts
    );
  }, [inspectedTechId, effectiveAgeForEngine, selected, strategyEvalOpts]);

  const activeBuildEval = useMemo(() => {
    if (!selected) return null;
    return evaluateBuildBlueprint(buildKind, effectiveAgeForEngine, selected.side, strategyEvalOpts);
  }, [buildKind, effectiveAgeForEngine, selected, strategyEvalOpts]);

  const evaluatedProgressionEvents = useMemo(() => {
    const mergedMap = new Map<string, WorldProgressionEvent>();
    for (const ev of BUILTIN_PROGRESSION_EVENTS) mergedMap.set(ev.id, ev);
    for (const ev of progressionEvents) mergedMap.set(ev.id, ev);
    const merged = Array.from(mergedMap.values()).map((ev) =>
      localResolvedEvents[ev.id] && !ev.resolvedChoiceId
        ? { ...ev, resolvedChoiceId: localResolvedEvents[ev.id] }
        : ev
    );
    return evaluateProgressionEvents(
      merged,
      effectiveAgeForEngine,
      selected?.side || 'compact',
      strategyEvalOpts
    );
  }, [progressionEvents, localResolvedEvents, effectiveAgeForEngine, selected?.side, strategyEvalOpts]);

  const readyProgressionCount = useMemo(
    () => evaluatedProgressionEvents.filter((e) => e.triggered && !e.resolved).length,
    [evaluatedProgressionEvents]
  );

  const handleCreateCustomTech = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ctName.trim() || !onAddCustomTech) return;
    const reqs: RequirementRule[] = [];
    if (ctReqKind === 'facility') {
      reqs.push({
        id: makeId('req'),
        label: `Controls ≥ ${ctReqMin} ${ctReqFacility} site(s)`,
        gate: 'hard',
        predicate: {
          kind: 'controls_node_category',
          category: ctReqFacility,
          minCount: Math.max(1, ctReqMin),
        },
      });
    } else if (ctReqKind === 'steel') {
      reqs.push({
        id: makeId('req'),
        label: `Steel Output ≥ ${ctReqMin} Mt/yr`,
        gate: 'soft',
        softBonusMul: 1.25,
        softPenaltyMul: 0.75,
        predicate: { kind: 'resource_capacity', resource: 'steel', min: Math.max(0.5, ctReqMin) },
      });
    } else if (ctReqKind === 'year') {
      reqs.push({
        id: makeId('req'),
        label: `Era Year ≥ ${ctReqMin}`,
        gate: 'hard',
        predicate: { kind: 'year_range', minYear: ctReqMin },
      });
    }

    const modifiers: Record<string, number> = {};
    const effectLabels: string[] = [];
    if (ctAttackBonus !== 0) {
      modifiers.attackBonus = ctAttackBonus;
      effectLabels.push(`${ctAttackBonus > 0 ? '+' : ''}${Math.round(ctAttackBonus * 100)}% attack`);
    }
    if (ctDefenseBonus !== 0) {
      modifiers.defenseBonus = ctDefenseBonus;
      effectLabels.push(`${ctDefenseBonus > 0 ? '+' : ''}${Math.round(ctDefenseBonus * 100)}% defense`);
    }
    if (ctIndustryBonus !== 0) {
      modifiers.industryOutputBonus = ctIndustryBonus;
      effectLabels.push(`${ctIndustryBonus > 0 ? '+' : ''}${Math.round(ctIndustryBonus * 100)}% industry`);
    }
    if (effectLabels.length === 0) effectLabels.push('Custom Doctrine Effect');

    const created: CustomTechBlueprint = {
      id: makeId('tech-custom'),
      branch: ctBranch,
      tier: ctTier,
      name: ctName.trim(),
      short: ctName.trim().slice(0, 18),
      eraHint: `Y${effectiveAgeForEngine.meta.year}+ Custom Blueprint`,
      prereqIds: [],
      minBranchLevel: ctTier === 1 ? 2 : ctTier === 2 ? 5 : 7,
      researchCost: Math.max(20, ctCost),
      summary: ctSummary.trim() || `Custom ${TECH_BRANCH_META[ctBranch].label} technology blueprint.`,
      conceptualPremise:
        ctPremise.trim() ||
        'Authored directly inside the Atlas Blueprint Studio — grounded in living world requirements.',
      effectLabels,
      modifiers,
      requirements: reqs,
      custom: true,
    };
    onAddCustomTech(created);
    setInspectedTechId(created.id);
    setCtName('');
    setCtSummary('');
    setCtPremise('');
    setCustomTechOpen(false);
    setStatusNotice(`Created custom tech blueprint "${created.name}".`);
  };

  const handleCreateCustomEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim() || !onAddProgressionEvent) return;
    const ev: WorldProgressionEvent = {
      id: makeId('prog-ev'),
      title: evTitle.trim(),
      category: 'political',
      summary: evSummary.trim() || 'A turning point in the world’s institutional and strategic trajectory.',
      trigger: { kind: 'year_range', minYear: evMinYear },
      choices: [
        {
          id: 'choice-a',
          label: evChoiceA.trim() || 'Adopt Reform',
          description: 'Commit state resources and log this transformation into world canon.',
          varUpdates: { [evTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')]: true },
          timelineTitle: `${evTitle.trim()} — ${evChoiceA.trim() || 'Reform Adopted'}`,
          timelineText: evSummary.trim() || 'Custom world progression decision enacted.',
          memoryNote: `Decision (${evTitle.trim()}): ${evChoiceA.trim() || 'Adopt Reform'}.`,
        },
        {
          id: 'choice-b',
          label: evChoiceB.trim() || 'Preserve Doctrine',
          description: 'Hold existing institutions steady and defer radical change.',
          varUpdates: { [evTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')]: false },
          timelineTitle: `${evTitle.trim()} — ${evChoiceB.trim() || 'Doctrine Preserved'}`,
          timelineText: evSummary.trim() || 'Existing institutional order maintained.',
          memoryNote: `Decision (${evTitle.trim()}): ${evChoiceB.trim() || 'Preserve Doctrine'}.`,
        },
      ],
      custom: true,
    };
    onAddProgressionEvent(ev);
    setEvTitle('');
    setEvSummary('');
    setNewEvOpen(false);
    setStatusNotice(`Authored progression milestone "${ev.title}".`);
  };

  const handleAdvanceTurn = () => {
    if (onAdvanceStrategyTurn) {
      const preview = advanceStrategyTurn(effectiveAgeForEngine, strategyEvalOpts);
      onAdvanceStrategyTurn();
      const parts: string[] = [];
      if (preview.completedTechs.length > 0) {
        parts.push(
          `Completed tech: ${preview.completedTechs.map((t) => t.name).join(', ')}`
        );
      }
      if (preview.completedBuilds.length > 0) {
        parts.push(
          `Ready to deploy: ${preview.completedBuilds.map((b) => b.title).join(', ')}`
        );
      }
      setStatusNotice(
        parts.length > 0
          ? `Strategic Turn +1 — ${parts.join(' · ')}`
          : 'Strategic Turn +1 — Active research & construction progressed.'
      );
      return;
    }

    const res = advanceStrategyTurn(effectiveAgeForEngine, strategyEvalOpts);
    setFallbackStrategy(res.strategy);
    const parts: string[] = [];
    if (res.completedTechs.length > 0) {
      parts.push(`Unlocked: ${res.completedTechs.map((t) => t.name).join(', ')}`);
    }
    if (res.completedBuilds.length > 0) {
      parts.push(`Ready: ${res.completedBuilds.map((b) => b.title).join(', ')}`);
    }
    setStatusNotice(
      parts.length > 0
        ? `Strategic Turn +1 — ${parts.join(' · ')}`
        : 'Strategic Turn +1 — Active research & construction progressed.'
    );
  };

  const handleQueueBuild = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const spec = STRATEGIC_BUILD_CATALOG[buildKind];
    const lon = Number(buildLon);
    const lat = Number(buildLat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      setStatusNotice('Enter valid numeric longitude and latitude coordinates.');
      return;
    }
    const endLon = buildKind === 'rail' ? Number(buildEndLon) : undefined;
    const endLat = buildKind === 'rail' ? Number(buildEndLat) : undefined;
    const title =
      buildTitle.trim() || `${FACTION_LABELS[selectedFaction] || selected.n} ${spec.label}`;

    if (onAddBuildOrder) {
      onAddBuildOrder({
        faction: selectedFaction,
        kind: buildKind,
        title,
        targetLon: lon,
        targetLat: lat,
        ...(typeof endLon === 'number' && Number.isFinite(endLon) ? { endLon } : {}),
        ...(typeof endLat === 'number' && Number.isFinite(endLat) ? { endLat } : {}),
        costOut: spec.costOut,
        costSteel: spec.costSteel,
        costOil: spec.costOil,
        turnsRequired: spec.turnsRequired,
        notes: buildNotes.trim() || undefined,
      });
    } else {
      const created = createBuildOrder({
        faction: selectedFaction,
        kind: buildKind,
        title,
        targetLon: lon,
        targetLat: lat,
        endLon: typeof endLon === 'number' && Number.isFinite(endLon) ? endLon : undefined,
        endLat: typeof endLat === 'number' && Number.isFinite(endLat) ? endLat : undefined,
        notes: buildNotes.trim() || undefined,
      });
      setFallbackStrategy((prev) => ({
        ...prev,
        buildQueue: [...prev.buildQueue, created],
      }));
    }

    setBuildTitle('');
    setBuildNotes('');
    setStatusNotice(`Queued "${title}" (${spec.turnsRequired} turns) for ${selected.n}.`);
  };

  const handleCommitBuild = (orderId: string) => {
    if (onCommitBuildOrder) {
      onCommitBuildOrder(orderId);
      setStatusNotice('Deployed completed strategic work onto the active Age map!');
      return;
    }
    const res = materializeBuildOrder(effectiveAgeForEngine, orderId);
    if (res && res.age.strategy) {
      setFallbackStrategy(res.age.strategy);
      setStatusNotice(res.summary);
    }
  };

  const handleDeleteBuild = (orderId: string) => {
    if (onDeleteBuildOrder) {
      onDeleteBuildOrder(orderId);
      return;
    }
    setFallbackStrategy((prev) => ({
      ...prev,
      buildQueue: prev.buildQueue.filter((b) => b.id !== orderId),
    }));
  };

  const cx = 180;
  const cy = 165;
  const maxR = 114;

  const selectedPolygon = useMemo(() => {
    if (!selected) return '';
    return POWER_TECHS.map((tk, i) => {
      const pt = radarPoint(cx, cy, ((selected.tech[tk] || 1) / 10) * maxR, i, POWER_TECHS.length);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(' ');
  }, [selected]);

  const comparePolygon = useMemo(() => {
    if (!comparePower) return '';
    return POWER_TECHS.map((tk, i) => {
      const pt = radarPoint(
        cx,
        cy,
        ((comparePower.tech[tk] || 1) / 10) * maxR,
        i,
        POWER_TECHS.length
      );
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(' ');
  }, [comparePower]);

  const selColor = selected ? FACTION_COLORS[selected.side] || '#8c7042' : '#8c7042';
  const cmpColor = comparePower ? FACTION_COLORS[comparePower.side] || '#51686a' : '#51686a';

  const visibleBuildQueue = useMemo(() => {
    const list = effectiveStrategy.buildQueue;
    if (queueFilter === 'all') return list;
    return list.filter((b) => b.faction === selectedFaction);
  }, [effectiveStrategy.buildQueue, queueFilter, selectedFaction]);

  const selectedBuildMeta = STRATEGIC_BUILD_CATALOG[buildKind];

  const completedReadyCount = effectiveStrategy.buildQueue.filter(
    (b) => b.status === 'completed'
  ).length;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#e3dfd6] dark:bg-[#11161d] text-[#2c2f33] dark:text-[#e6edf5]">
      {/* Endless Horizon Terrace Backdrop */}
      <img
        src={HALL_IMAGE}
        alt="Minimalist stone terrace overlooking a calm misty sea and distant coastal hills at twilight"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none transition-[filter] duration-300 dark:brightness-[0.30] dark:saturate-[0.68]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#f4f1ea]/55 via-[#f2eee6]/24 to-[#e6e1d7]/66 dark:from-[#11161d]/84 dark:via-[#161e28]/72 dark:to-[#0f141b]/88" />

      {/* Quiet Header with Grand Strategy Sub-View Tabs */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-7 pt-5 pb-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#2a2e31] dark:text-[#f0f4f8]">
            Powers &amp; Technology
          </h1>
          <p className="text-xs text-[#575b5e] dark:text-[#9eb0c2]">
            {powers.length} powers · Live tech doctrines &amp; long-term theater mobilization
          </p>
        </div>

        {/* Sub-view Switcher */}
        <div className="glass-panel-soft flex flex-wrap items-center gap-1 rounded-2xl p-1">
          {(
            [
              { id: 'constellation', label: 'Constellation', icon: Compass },
              { id: 'tree', label: 'Tech Blueprints', icon: Cpu },
              { id: 'events', label: 'World Progression', icon: ScrollText },
              { id: 'build', label: 'Build Queue', icon: Hammer },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-xs dark:bg-[#8c7042] dark:text-[#fbf9f4]'
                    : 'text-[#4a4f54] hover:bg-[#fbf9f4]/60 dark:text-[#b5c4d4] dark:hover:bg-[#1f2937]/60'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
                {tab.id === 'events' && readyProgressionCount > 0 && (
                  <span className="ml-0.5 rounded-full bg-[#c98b32] px-1.5 py-0.2 text-[10px] font-semibold text-white">
                    {readyProgressionCount}
                  </span>
                )}
                {tab.id === 'build' && completedReadyCount > 0 && (
                  <span className="ml-0.5 rounded-full bg-[#4e8a64] px-1.5 py-0.2 text-[10px] font-semibold text-white">
                    {completedReadyCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onChangeRuleStrictness && (
            <select
              value={effectiveRulebook.strictness}
              onChange={(e) =>
                onChangeRuleStrictness(e.target.value as WorldRulebookConfig['strictness'])
              }
              title="World Requirement Strictness for Tech & Builds"
              className="glass-panel-soft rounded-2xl px-2.5 py-1.5 text-[11px] font-semibold text-[#2c2f33] dark:text-[#e6edf5] focus:outline-none"
            >
              <option value="hybrid">Reqs: Hybrid</option>
              <option value="strict">Reqs: Strict</option>
              <option value="sandbox">Reqs: Sandbox</option>
            </select>
          )}
          {onOpenUnderTheHood && (
            <button
              type="button"
              onClick={() => onOpenUnderTheHood('strategy.researchRateScale')}
              title="Open Under-the-Hood Rule, Constant & Formula Workbench"
              className="glass-panel-soft flex items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs font-medium text-[#2c2f33] dark:text-[#e6edf5] hover:bg-[#fbf9f4]/90 transition-colors whitespace-nowrap shrink-0"
            >
              <Wrench className="h-3.5 w-3.5 text-[#8c7042]" />
              Rules
            </button>
          )}
          {subTab !== 'constellation' && (
            <button
              type="button"
              onClick={handleAdvanceTurn}
              className="flex items-center gap-1.5 rounded-2xl bg-[#8c7042] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] transition-colors whitespace-nowrap shrink-0"
            >
              <FastForward className="h-3.5 w-3.5" />
              Advance Turn (+1)
            </button>
          )}
          {onOpenWargame && (
            <button
              type="button"
              onClick={onOpenWargame}
              className="glass-panel-soft flex items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-medium text-[#2c2f33] dark:text-[#e6edf5] hover:bg-[#fbf9f4]/90 transition-colors whitespace-nowrap shrink-0"
            >
              <Swords className="h-3.5 w-3.5 text-[#9c493e]" />
              Wargame
            </button>
          )}
          {onOpenSpreadsheet && (
            <button
              type="button"
              onClick={onOpenSpreadsheet}
              className="glass-panel-soft flex items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-medium text-[#2c2f33] dark:text-[#e6edf5] hover:bg-[#fbf9f4]/90 transition-colors whitespace-nowrap shrink-0"
            >
              <Table2 className="h-3.5 w-3.5 text-[#8c7042]" />
              Spreadsheet
            </button>
          )}
          <button
            type="button"
            onClick={handleCreatePower}
            className="flex items-center gap-1.5 rounded-2xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Power
          </button>
        </div>
      </div>

      {/* Live Strategic Action Notice */}
      {statusNotice && (
        <div className="relative z-10 mx-7 mb-2 flex items-center justify-between gap-3 rounded-xl border border-[#8c7042]/30 bg-[#fbf9f4]/90 px-3.5 py-1.5 text-xs text-[#3b3428] shadow-xs dark:bg-[#1a2330]/90 dark:text-[#e8dfc9]">
          <span className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-[#8c7042]" />
            {statusNotice}
          </span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-[11px] font-medium text-[#7b6137] hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-5 px-7 pb-6 lg:grid-cols-12">
        {/* Shared Left: Calm Power Selector Strip */}
        <aside className="glass-panel-soft flex min-h-0 flex-col rounded-2xl p-3 lg:col-span-3 overflow-y-auto">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="text-[11px] font-medium text-[#64686c] dark:text-[#9eb0c2]">
              Major Powers
            </span>
            {selected && (
              <span className="font-mono-num text-[10px] text-[#7b6137] dark:text-[#d5b57c]">
                {selectedUnlockedIds.length}/{TECH_TREE_CATALOG.length} tech
              </span>
            )}
          </div>
          <div className="space-y-1">
            {powers.map((p) => {
              const isSel = selected?.id === p.id;
              const pct = Math.min(100, (p.out / maxStats.out) * 100);
              const unlockedCount = (effectiveStrategy.unlockedTechs[p.side] || []).length;
              const researching = effectiveStrategy.researchProjects.find(
                (r) => r.faction === p.side
              );
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${
                    isSel
                      ? 'bg-[#fbf9f4]/92 shadow-xs ring-1 ring-[#8c7042]/35 dark:bg-[#1d2735]/95'
                      : 'hover:bg-[#fbf9f4]/55 dark:hover:bg-[#1a2330]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: FACTION_COLORS[p.side] || '#7c8187' }}
                      />
                      <span className="truncate text-xs font-semibold text-[#272a2e] dark:text-[#edf2f7]">
                        {p.n}
                      </span>
                    </span>
                    <span className="font-mono-num text-[11px] text-[#7b6137] dark:text-[#d5b57c]">
                      {avgTech(p).toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#2c2f33]/10 dark:bg-white/10">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: FACTION_COLORS[p.side] || '#8c7042',
                          opacity: 0.72,
                        }}
                      />
                    </div>
                    <span className="font-mono-num text-[10px] text-[#6c7074] dark:text-[#98a8b8]">
                      {p.out} idx
                    </span>
                  </div>
                  {(unlockedCount > 0 || researching) && (
                    <div className="mt-1 flex items-center justify-between text-[10px] text-[#64686c] dark:text-[#9eb0c2]">
                      <span>{unlockedCount} doctrines</span>
                      {researching && (
                        <span className="text-[#7b6137] dark:text-[#dfb975]">
                          {Math.round(researching.progress)}% R&amp;D
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Power Quick Strategic Capacity Strip */}
          {selected && subTab !== 'constellation' && (
            <div className="mt-3 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]/65 p-3 text-[11px] dark:border-white/10 dark:bg-[#17202c]/75">
              <div className="mb-1.5 font-semibold text-[#2a2e31] dark:text-[#edf2f7]">
                {selected.n} Capacity
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono-num text-[11px]">
                <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                  <div className="text-[9px] text-[#6c7074]">Output</div>
                  <div className="font-semibold">{selected.out} idx</div>
                </div>
                <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                  <div className="text-[9px] text-[#6c7074]">Research</div>
                  <div className="font-semibold text-[#7b6137] dark:text-[#dfb975]">
                    {selectedModifiers.researchRatePerTurn}/turn
                  </div>
                </div>
                <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                  <div className="text-[9px] text-[#6c7074]">Steel / Oil</div>
                  <div className="font-semibold">
                    {selected.steel}Mt · {selected.oil}k
                  </div>
                </div>
                <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                  <div className="text-[9px] text-[#6c7074]">Build Slots</div>
                  <div className="font-semibold">{selectedModifiers.industrialSlots} parallel</div>
                </div>
              </div>
            </div>
          )}
        </aside>

        {/* ── TAB 1: CONSTELLATION & ECONOMY ──────────────────────────────── */}
        {subTab === 'constellation' && selected && (
          <>
            {/* Center: Interactive 6-Axis Tech Constellation + Sliders */}
            <section className="glass-panel flex min-h-0 flex-col justify-between rounded-2xl p-5 lg:col-span-5 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#6a6f73] dark:text-[#9eb0c2]">
                    Technology Constellation
                  </div>
                  <input
                    value={selected.n}
                    onChange={(e) => onUpdatePower(selected.id, { n: e.target.value })}
                    className="w-full bg-transparent font-display text-xl font-semibold text-[#272a2e] dark:text-[#f0f4f8] focus:outline-none"
                  />
                </div>

                <select
                  value={compareId}
                  onChange={(e) => setCompareId(e.target.value)}
                  className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1 text-xs text-[#4a4f54] dark:border-white/15 dark:bg-[#1a2330] dark:text-[#d5e0ec] focus:outline-none"
                >
                  <option value="">No overlay</option>
                  {powers
                    .filter((p) => p.id !== selected.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        Compare: {p.n}
                      </option>
                    ))}
                </select>
              </div>

              {/* Interactive SVG Spider Constellation */}
              <div className="my-1 flex items-center justify-center">
                <svg viewBox="0 0 360 330" className="h-[260px] w-full max-w-[360px]">
                  {[2, 4, 6, 8, 10].map((level) => {
                    const pts = POWER_TECHS.map((_, i) => {
                      const p = radarPoint(cx, cy, (level / 10) * maxR, i, POWER_TECHS.length);
                      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    }).join(' ');
                    return (
                      <polygon
                        key={level}
                        points={pts}
                        fill="none"
                        className="stroke-[#2c2f33]/12 dark:stroke-[#c6daf0]/18"
                        strokeWidth={level === 10 ? 1.2 : 0.8}
                      />
                    );
                  })}

                  {POWER_TECHS.map((tk, i) => {
                    const outer = radarPoint(cx, cy, maxR, i, POWER_TECHS.length);
                    const labelPt = radarPoint(cx, cy, maxR + 24, i, POWER_TECHS.length);
                    const val = selected.tech[tk] || 1;
                    return (
                      <g key={tk}>
                        <line
                          x1={cx}
                          y1={cy}
                          x2={outer.x}
                          y2={outer.y}
                          className="stroke-[#2c2f33]/14 dark:stroke-[#c6daf0]/20"
                          strokeWidth={1}
                        />
                        <text
                          x={labelPt.x}
                          y={labelPt.y + 4}
                          textAnchor="middle"
                          className="fill-[#3f4448] dark:fill-[#c9d6e4] text-[11px] font-medium select-none"
                        >
                          {TECH_LABELS[tk]} ({val})
                        </text>
                        {[2, 4, 6, 8, 10].map((lv) => {
                          const pt = radarPoint(cx, cy, (lv / 10) * maxR, i, POWER_TECHS.length);
                          return (
                            <circle
                              key={lv}
                              cx={pt.x}
                              cy={pt.y}
                              r={6}
                              fill="transparent"
                              className="cursor-pointer"
                              onClick={() =>
                                onUpdatePower(selected.id, {
                                  tech: { ...selected.tech, [tk]: lv },
                                })
                              }
                            />
                          );
                        })}
                      </g>
                    );
                  })}

                  {comparePolygon && (
                    <polygon
                      points={comparePolygon}
                      fill={cmpColor}
                      fillOpacity={0.12}
                      stroke={cmpColor}
                      strokeOpacity={0.55}
                      strokeWidth={1.5}
                      strokeDasharray="4 4"
                    />
                  )}

                  {selectedPolygon && (
                    <polygon
                      points={selectedPolygon}
                      fill={selColor}
                      fillOpacity={0.24}
                      stroke={selColor}
                      strokeOpacity={0.88}
                      strokeWidth={2}
                    />
                  )}

                  {POWER_TECHS.map((tk, i) => {
                    const val = selected.tech[tk] || 1;
                    const pt = radarPoint(cx, cy, (val / 10) * maxR, i, POWER_TECHS.length);
                    return (
                      <circle
                        key={`v-${tk}`}
                        cx={pt.x}
                        cy={pt.y}
                        r={4.2}
                        className="fill-[#fbf9f4] dark:fill-[#161e28]"
                        stroke={selColor}
                        strokeWidth={2}
                      />
                    );
                  })}
                </svg>
              </div>

              {/* Compact 2-Column Tactile Tech Sliders */}
              <div className="grid grid-cols-2 gap-x-5 gap-y-2 border-t border-[#2c2f33]/10 pt-3 dark:border-white/10">
                {POWER_TECHS.map((tk) => {
                  const val = selected.tech[tk] || 1;
                  return (
                    <div key={tk}>
                      <div className="mb-0.5 flex items-center justify-between text-[11px]">
                        <span className="text-[#555a5e] dark:text-[#aebdca]">{TECH_LABELS[tk]}</span>
                        <span className="font-mono-num font-semibold text-[#2c2f33] dark:text-[#edf2f7]">
                          {val}/10
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        step={1}
                        value={val}
                        onChange={(e) =>
                          onUpdatePower(selected.id, {
                            tech: { ...selected.tech, [tk]: Number(e.target.value) },
                          })
                        }
                        className="brass-slider w-full"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Live Active Wargame & Economy Modifiers Card */}
              <div className="mt-3 rounded-xl border border-[#8c7042]/25 bg-[#fbf9f4]/78 p-3 dark:border-[#c6a66b]/25 dark:bg-[#16202d]/85">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#2a2e31] dark:text-[#edf2f7]">
                    <Zap className="h-3.5 w-3.5 text-[#8c7042]" />
                    Active Wargame &amp; Economy Modifiers
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubTab('tree')}
                    className="text-[10px] font-medium text-[#8c7042] hover:underline"
                  >
                    {selectedModifiers.unlockedIds.length} doctrines unlocked →
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5 font-mono-num text-[10px]">
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Attack</div>
                    <div className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                      {fmtSignedPct(selectedModifiers.attackMul)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Defense</div>
                    <div className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                      {fmtSignedPct(selectedModifiers.defenseMul)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Fort Def</div>
                    <div className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                      {fmtSignedPct(selectedModifiers.fortDefenseMul)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Industry</div>
                    <div className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                      {fmtSignedPct(selectedModifiers.industryOutputMul)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Land / Mech</div>
                    <div className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                      {fmtSignedPct(selectedModifiers.moveMul)} / {fmtSignedPct(selectedModifiers.mechMoveMul)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Air / Naval</div>
                    <div className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                      {fmtSignedPct(selectedModifiers.airMoveMul)} / {fmtSignedPct(selectedModifiers.navalMoveMul)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">Supply / Recon</div>
                    <div className="font-semibold text-[#4e7a5e] dark:text-[#7ec99b]">
                      +{selectedModifiers.supplyReachBonusKm} / +{selectedModifiers.reconRadiusBonusKm}km
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 dark:bg-white/5">
                    <div className="text-[9px] text-[#666b70] dark:text-[#98a8b8]">R&amp;D Rate</div>
                    <div className="font-semibold text-[#7b6137] dark:text-[#dfb975]">
                      {selectedModifiers.researchRatePerTurn} pts/t
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Right: Visual Capacity Gauges + Doctrine & Fleet */}
            <aside className="glass-panel flex min-h-0 flex-col justify-between rounded-2xl p-5 lg:col-span-4 overflow-y-auto">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={selected.side}
                    onChange={(e) =>
                      onUpdatePower(selected.id, { side: e.target.value as FactionId })
                    }
                    className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] dark:border-white/15 dark:bg-[#1a2330] dark:text-[#e6edf5]"
                  >
                    {Object.entries(FACTION_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onLocateOnMap(selected.p[0], selected.p[1], 7)}
                    className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] whitespace-nowrap"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Locate
                  </button>
                </div>

                {/* Proportional Industrial Gauges with Direct Inline Inputs */}
                <div className="space-y-2.5">
                  {(
                    [
                      { key: 'pop', label: 'Population (M)', max: maxStats.pop, step: 0.5 },
                      { key: 'out', label: 'Industrial Output', max: maxStats.out, step: 5 },
                      { key: 'steel', label: 'Steel (Mt/yr)', max: maxStats.steel, step: 0.2 },
                      { key: 'oil', label: 'Oil (kbbl/d)', max: maxStats.oil, step: 10 },
                      { key: 'planes', label: 'Airframes / yr', max: maxStats.planes, step: 20 },
                      { key: 'tanks', label: 'Armour / yr', max: maxStats.tanks, step: 20 },
                    ] as const
                  ).map((m) => {
                    const val = Number(selected[m.key]) || 0;
                    const pct = Math.min(100, (val / m.max) * 100);
                    return (
                      <div key={m.key}>
                        <div className="mb-1 flex items-center justify-between text-[11px]">
                          <span className="text-[#575b5e] dark:text-[#aebdca]">{m.label}</span>
                          <input
                            type="number"
                            step={m.step}
                            value={val}
                            onChange={(e) =>
                              onUpdatePower(selected.id, {
                                [m.key]: Number(e.target.value) || 0,
                              })
                            }
                            className="w-20 rounded-lg bg-[#fbf9f4]/75 px-2 py-0.5 text-right font-mono-num text-xs font-semibold text-[#2c2f33] dark:bg-[#1a2330] dark:text-[#edf2f7] focus:outline-none focus:ring-1 focus:ring-[#8c7042]/50"
                          />
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2c2f33]/10 dark:bg-white/10">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, backgroundColor: selColor, opacity: 0.72 }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[#5f6367] dark:text-[#9eb0c2]">
                    Fleet &amp; Hulls
                  </label>
                  <input
                    value={selected.hulls}
                    onChange={(e) => onUpdatePower(selected.id, { hulls: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[#5f6367] dark:text-[#9eb0c2]">
                    Strategic Doctrine
                  </label>
                  <textarea
                    rows={3}
                    value={selected.note}
                    onChange={(e) => onUpdatePower(selected.id, { note: e.target.value })}
                    className={`${inputCls} leading-relaxed`}
                  />
                </div>
              </div>

              {powers.length > 1 && (
                <div className="mt-3 flex justify-end border-t border-[#2c2f33]/10 pt-2.5 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      const next = powers.find((p) => p.id !== selected.id);
                      onDeletePower(selected.id);
                      if (next) setSelectedId(next.id);
                    }}
                    className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-[#9c493e] hover:bg-[#9c493e]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Power
                  </button>
                </div>
              )}
            </aside>
          </>
        )}

        {/* ── TAB 2: GROUNDED TECH & CONCEPTUAL BLUEPRINT TREE ────────────────── */}
        {subTab === 'tree' && selected && (
          <section className="glass-panel flex min-h-0 flex-col rounded-2xl p-5 lg:col-span-9 overflow-y-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2c2f33]/10 pb-3 dark:border-white/10">
              <div>
                <div className="text-[11px] text-[#64686c] dark:text-[#9eb0c2]">
                  Grounded Tech Blueprints · {selected.n} ({FACTION_LABELS[selectedFaction] || selectedFaction}) · Mode: <strong className="uppercase">{effectiveRulebook.strictness}</strong>
                </div>
                <h2 className="font-display text-lg font-semibold text-[#272a2e] dark:text-[#f0f4f8]">
                  6 Branches · {allTechBlueprints.length} Conceptual &amp; Industrial Blueprints
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onAddCustomTech && (
                  <button
                    type="button"
                    onClick={() => setCustomTechOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#8c7042]/40 bg-[#8c7042]/14 px-3 py-1.5 text-xs font-semibold text-[#6e542a] hover:bg-[#8c7042]/24 dark:text-[#e8c47a]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Custom Tech Blueprint
                  </button>
                )}
                {activeResearchForSelected ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-[#8c7042]/30 bg-[#fbf9f4]/85 px-3 py-1.5 text-xs dark:bg-[#1a2330]/90">
                    <FlaskConical className="h-4 w-4 text-[#8c7042]" />
                    <div>
                      <div className="font-semibold text-[#2a2e31] dark:text-[#edf2f7]">
                        Prototype: {getTechNode(activeResearchForSelected.techId, customTechs)?.name}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-[#64686c] dark:text-[#9eb0c2]">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#2c2f33]/12 dark:bg-white/15">
                          <div
                            className="h-full rounded-full bg-[#8c7042]"
                            style={{ width: `${activeResearchForSelected.progress}%` }}
                          />
                        </div>
                        <span className="font-mono-num">
                          {Math.round(activeResearchForSelected.progress)}% (+
                          {activeResearchForSelected.pointsPerTurn} pts/t)
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#2c2f33]/6 px-3 py-1.5 text-[11px] text-[#575b5e] dark:bg-white/6 dark:text-[#9eb0c2]">
                    Base Rate:{' '}
                    <span className="font-mono-num font-semibold text-[#7b6137] dark:text-[#dfb975]">
                      {selectedModifiers.researchRatePerTurn} pts/turn
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Custom Tech Blueprint Authoring Drawer */}
            {customTechOpen && (
              <form
                onSubmit={handleCreateCustomTech}
                className="rounded-2xl border border-[#8c7042]/40 bg-[#faf7f0]/95 p-4 space-y-3 dark:border-[#c99f57]/40 dark:bg-[#16202d]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                    Author New Custom Tech / Doctrine Blueprint (Zero Code)
                  </span>
                  <button type="button" onClick={() => setCustomTechOpen(false)}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                  <input
                    type="text"
                    required
                    value={ctName}
                    onChange={(e) => setCtName(e.target.value)}
                    placeholder="Blueprint Name (e.g. River Monitor Flotillas)"
                    className={`${inputCls} md:col-span-2`}
                  />
                  <select
                    value={ctBranch}
                    onChange={(e) => setCtBranch(e.target.value as keyof PowerTech)}
                    className={inputCls}
                  >
                    {POWER_TECHS.map((b) => (
                      <option key={b} value={b}>
                        {TECH_BRANCH_META[b].label}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <select
                      value={ctTier}
                      onChange={(e) => setCtTier(Number(e.target.value) as 1 | 2 | 3)}
                      className={inputCls}
                    >
                      <option value={1}>Tier 1</option>
                      <option value={2}>Tier 2</option>
                      <option value={3}>Tier 3</option>
                    </select>
                    <input
                      type="number"
                      min={20}
                      max={300}
                      value={ctCost}
                      onChange={(e) => setCtCost(Number(e.target.value))}
                      className={inputCls}
                      title="Research Cost (pts)"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={ctSummary}
                    onChange={(e) => setCtSummary(e.target.value)}
                    placeholder="Short operational summary…"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={ctPremise}
                    onChange={(e) => setCtPremise(e.target.value)}
                    placeholder="Conceptual premise & institutional trade-off…"
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 items-end">
                  <div>
                    <label className="block text-[10px] text-[#5e6266] dark:text-slate-400 mb-0.5">Attack Bonus</label>
                    <input
                      type="number"
                      step={0.02}
                      value={ctAttackBonus}
                      onChange={(e) => setCtAttackBonus(Number(e.target.value))}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#5e6266] dark:text-slate-400 mb-0.5">Defense Bonus</label>
                    <input
                      type="number"
                      step={0.02}
                      value={ctDefenseBonus}
                      onChange={(e) => setCtDefenseBonus(Number(e.target.value))}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#5e6266] dark:text-slate-400 mb-0.5">Industry Bonus</label>
                    <input
                      type="number"
                      step={0.02}
                      value={ctIndustryBonus}
                      onChange={(e) => setCtIndustryBonus(Number(e.target.value))}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#5e6266] dark:text-slate-400 mb-0.5">World Requirement</label>
                    <select
                      value={ctReqKind}
                      onChange={(e) => setCtReqKind(e.target.value as 'none' | 'facility' | 'steel' | 'year')}
                      className={inputCls}
                    >
                      <option value="facility">Requires Facility</option>
                      <option value="steel">Requires Steel (Soft)</option>
                      <option value="year">Requires Min Year</option>
                      <option value="none">No Gate</option>
                    </select>
                  </div>
                  <div className="flex gap-1.5">
                    {ctReqKind === 'facility' && (
                      <select
                        value={ctReqFacility}
                        onChange={(e) => setCtReqFacility(e.target.value as NodeCategory)}
                        className={inputCls}
                      >
                        <option value="industry">Industry</option>
                        <option value="base">Naval Base</option>
                        <option value="fort">Fort</option>
                        <option value="airfield">Airfield</option>
                        <option value="oil">Oil</option>
                        <option value="depot">Depot</option>
                      </select>
                    )}
                    {ctReqKind !== 'none' && (
                      <input
                        type="number"
                        step={ctReqKind === 'steel' ? 0.5 : 1}
                        value={ctReqMin}
                        onChange={(e) => setCtReqMin(Number(e.target.value))}
                        className="w-16 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      />
                    )}
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="rounded-xl bg-[#2c2f33] px-4 py-1.5 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    Save Blueprint to World
                  </button>
                </div>
              </form>
            )}

            {/* Grounded Conceptual Blueprint & Requirements Inspector */}
            {inspectedBlueprintEval && (
              <div className="rounded-2xl border border-[#8c7042]/35 bg-[#faf7f0]/95 p-4 dark:border-[#c99f57]/35 dark:bg-[#15202d]">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                  <div className="xl:col-span-5 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded-lg px-2 py-0.5 font-mono-num text-[10px] font-bold text-white"
                        style={{
                          backgroundColor: TECH_BRANCH_META[inspectedBlueprintEval.tech.branch].color,
                        }}
                      >
                        {TECH_BRANCH_META[inspectedBlueprintEval.tech.branch].short} · T
                        {inspectedBlueprintEval.tech.tier}
                      </span>
                      <span className="rounded-full bg-[#2c2f33]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#494d52] dark:bg-slate-700 dark:text-slate-200">
                        Stage:{' '}
                        {inspectedBlueprintEval.unlocked
                          ? 'Adopted Doctrine'
                          : inspectedBlueprintEval.activeProject
                            ? `Prototype (${Math.round(inspectedBlueprintEval.activeProject.progress)}%)`
                            : 'Concept Blueprint'}
                      </span>
                      {inspectedBlueprintEval.tech.eraHint && (
                        <span className="text-[10px] font-medium text-[#7b6137] dark:text-[#e0b86b]">
                          {inspectedBlueprintEval.tech.eraHint}
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#1f2226] dark:text-slate-100">
                      {inspectedBlueprintEval.tech.name}
                    </h3>
                    <p className="text-xs leading-relaxed text-[#464a4f] dark:text-slate-300">
                      {inspectedBlueprintEval.tech.conceptualPremise || inspectedBlueprintEval.tech.summary}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {inspectedBlueprintEval.tech.effectLabels.map((ef) => (
                        <span
                          key={ef}
                          className="rounded-md bg-[#8c7042]/14 px-2 py-0.5 text-[10px] font-semibold text-[#6e542a] dark:bg-[#c99f57]/18 dark:text-[#e8c47a]"
                        >
                          {ef}
                        </span>
                      ))}
                      {(inspectedBlueprintEval.tech.unlocksBuilds || []).map((bk) => (
                        <span
                          key={bk}
                          className="rounded-md bg-emerald-500/14 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300"
                        >
                          Unlocks: {STRATEGIC_BUILD_CATALOG[bk]?.label || bk}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Live World Requirement Checklist */}
                  <div className="xl:col-span-4 space-y-1.5 border-t xl:border-t-0 xl:border-l border-[#2c2f33]/10 pt-3 xl:pt-0 xl:pl-4 dark:border-slate-700/60">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b]">
                      <span>Live World Requirements</span>
                      <span className="font-mono-num">
                        {inspectedBlueprintEval.evaluation.speedMultiplier}× speed
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {inspectedBlueprintEval.evaluation.checks.map((chk) => (
                        <div
                          key={chk.id}
                          className={`flex items-start justify-between gap-2 rounded-lg border px-2 py-1 text-[11px] ${
                            chk.passed
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                              : chk.gate === 'hard'
                                ? 'border-rose-500/30 bg-rose-500/10 text-rose-900 dark:text-rose-200'
                                : 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 font-semibold">
                              {chk.passed ? (
                                <Check className="h-3 w-3 shrink-0" />
                              ) : (
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                              )}
                              <span className="truncate">{chk.label}</span>
                            </div>
                            <div className="text-[10px] opacity-80">{chk.detail}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="block rounded bg-black/10 px-1 py-0.2 text-[9px] font-bold uppercase dark:bg-white/10">
                              {chk.gate}
                            </span>
                            {chk.speedImpactLabel && (
                              <span className="font-mono text-[9px] font-semibold">
                                {chk.speedImpactLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Proving Site Anchor & Speed CalcTrace */}
                  <div className="xl:col-span-3 flex flex-col justify-between gap-2.5 border-t xl:border-t-0 xl:border-l border-[#2c2f33]/10 pt-3 xl:pt-0 xl:pl-4 dark:border-slate-700/60">
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64686c] dark:text-slate-400 mb-1">
                          Proving Site Anchor (+25% speed)
                        </label>
                        <select
                          value={provingNodeId}
                          onChange={(e) => setProvingNodeId(e.target.value)}
                          className={inputCls}
                        >
                          <option value="">No specific proving site</option>
                          {friendlyProvingSites.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name} ({n.category})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="rounded-xl bg-[#2c2f33]/6 p-2 text-[10px] space-y-0.5 dark:bg-white/5">
                        <div className="flex items-center justify-between font-semibold text-[#232629] dark:text-slate-100">
                          <span>Speed Breakdown</span>
                          <span className="font-mono text-[#7b6137] dark:text-[#e8c47a]">
                            {inspectedBlueprintEval.effectiveRatePerTurn} pts/t (~
                            {inspectedBlueprintEval.estTurns}t)
                          </span>
                        </div>
                        {inspectedBlueprintEval.speedTrace.steps.slice(0, 4).map((st, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between text-[#5e6266] dark:text-slate-400"
                          >
                            <span className="truncate">{st.label}</span>
                            <span className="font-mono">{String(st.value)}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {!inspectedBlueprintEval.unlocked && (
                        <>
                          <button
                            type="button"
                            disabled={!inspectedBlueprintEval.evaluation.canStart}
                            onClick={() =>
                              handleStartResearch(
                                selectedFaction,
                                inspectedBlueprintEval.tech.id,
                                provingNodeId
                              )
                            }
                            className="rounded-xl bg-[#8c7042] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#775e35] disabled:opacity-40"
                          >
                            Start Prototype
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUnlockTech(selectedFaction, inspectedBlueprintEval.tech.id)
                            }
                            className="rounded-xl border border-[#2c2f33]/18 bg-white/85 px-2.5 py-1.5 text-[11px] font-semibold text-[#232629] hover:bg-[#2c2f33] hover:text-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                          >
                            Adopt Now
                          </button>
                        </>
                      )}
                      {inspectedBlueprintEval.tech.custom && onDeleteCustomTech && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomTech(inspectedBlueprintEval.tech.id)}
                          className="rounded-xl p-1.5 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300"
                          title="Delete Custom Blueprint"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 6-Branch Blueprint Grid */}
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
              {POWER_TECHS.map((branch) => {
                const meta = TECH_BRANCH_META[branch];
                const branchLevel = selected.tech[branch] || 1;
                const nodes = allTechBlueprints
                  .filter((n) => n.branch === branch)
                  .sort((a, b) => a.tier - b.tier);
                return (
                  <div
                    key={branch}
                    className="flex flex-col rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4]/72 p-3 dark:border-white/10 dark:bg-[#17202d]/78"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="rounded-lg px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-white"
                          style={{ backgroundColor: meta.color }}
                        >
                          {meta.short}
                        </span>
                        <span className="text-xs font-semibold text-[#272a2e] dark:text-[#f0f4f8]">
                          {meta.label}
                        </span>
                      </div>
                      <span className="font-mono-num text-[11px] font-semibold text-[#7b6137] dark:text-[#dfb975]">
                        Lv {branchLevel}/10
                      </span>
                    </div>

                    <div className="space-y-2">
                      {nodes.map((node) => {
                        const isUnlocked = selectedUnlockedIds.includes(node.id);
                        const isResearching = activeResearchForSelected?.techId === node.id;
                        const isInspected = inspectedTechId === node.id;
                        const bpEval = evaluateTechBlueprint(
                          node.id,
                          effectiveAgeForEngine,
                          selectedFaction,
                          strategyEvalOpts
                        );
                        const check = canResearchTech(
                          effectiveAgeForEngine,
                          selectedFaction,
                          node.id,
                          selected,
                          strategyEvalOpts
                        );
                        const estTurns = bpEval?.estTurns ?? Math.max(
                          1,
                          Math.ceil(node.researchCost / Math.max(1, selectedModifiers.researchRatePerTurn))
                        );

                        return (
                          <div
                            key={node.id}
                            onClick={() => setInspectedTechId(node.id)}
                            className={`cursor-pointer rounded-xl border p-2.5 transition-all ${
                              isInspected
                                ? 'ring-2 ring-[#8c7042] border-[#8c7042] bg-[#fbf4e6] dark:ring-[#c99f57] dark:border-[#c99f57] dark:bg-[#232d3b]'
                                : isUnlocked
                                  ? 'border-[#4e8a64]/45 bg-[#eef7f0]/90 dark:border-[#5ea377]/40 dark:bg-[#172c22]/80'
                                  : isResearching
                                    ? 'border-[#8c7042]/55 bg-[#fbf4e6]/95 dark:border-[#c9a55b]/50 dark:bg-[#2a2419]/80'
                                    : check.allowed
                                      ? 'border-[#2c2f33]/15 bg-white/80 dark:border-white/15 dark:bg-[#1c2635]/85'
                                      : 'border-[#2c2f33]/10 bg-[#2c2f33]/[0.03] opacity-85 dark:border-white/8 dark:bg-white/[0.02]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono-num text-[9px] font-semibold uppercase tracking-wider text-[#6a6f73] dark:text-[#94a3b8]">
                                    T{node.tier}
                                  </span>
                                  <span className="truncate text-xs font-semibold text-[#25292d] dark:text-[#f1f5f9]">
                                    {node.name}
                                  </span>
                                  {node.custom && (
                                    <span className="rounded bg-[#8c7042]/18 px-1 text-[8px] font-bold uppercase text-[#7b6137] dark:text-[#e8c47a]">
                                      Custom
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[10px] leading-snug text-[#5a5f64] dark:text-[#9fb0c2] line-clamp-2">
                                  {node.summary}
                                </p>
                              </div>
                              {isUnlocked ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#458059]" />
                              ) : !check.allowed ? (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-[#8a8e93]" />
                              ) : null}
                            </div>

                            {bpEval && (
                              <div className="mt-1.5 flex items-center justify-between text-[9.5px] text-[#5e6266] dark:text-slate-400">
                                <span>
                                  {bpEval.evaluation.checks.filter((c) => c.passed).length}/
                                  {bpEval.evaluation.checks.length} world reqs met
                                </span>
                                <span className="font-mono font-semibold text-[#7b6137] dark:text-[#dfb975]">
                                  {bpEval.evaluation.speedMultiplier}× · ~{estTurns}t
                                </span>
                              </div>
                            )}

                            {!isUnlocked && (
                              <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#2c2f33]/8 pt-1.5 dark:border-white/8">
                                <div className="truncate text-[10px] text-[#666b70] dark:text-[#98a8b8]">
                                  {check.allowed ? (
                                    <span className="font-mono-num">
                                      {node.researchCost} pts
                                    </span>
                                  ) : (
                                    <span className="text-[#9c493e] dark:text-[#e08b7d]">
                                      {check.reasons[0]}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {check.allowed && !isResearching && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleStartResearch(selectedFaction, node.id);
                                      }}
                                      className="rounded-lg bg-[#8c7042] px-2 py-0.5 text-[10px] font-medium text-white hover:bg-[#775e35]"
                                    >
                                      Research
                                    </button>
                                  )}
                                  {isResearching && (
                                    <span className="rounded-lg bg-[#8c7042]/18 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-[#7b6137] dark:text-[#dfb975]">
                                      {Math.round(activeResearchForSelected.progress)}%
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    title="Theorize / Author immediate adopt"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUnlockTech(selectedFaction, node.id);
                                    }}
                                    className="rounded-lg border border-[#2c2f33]/18 bg-[#fbf9f4]/90 px-2 py-0.5 text-[10px] font-medium text-[#2c2f33] hover:bg-[#2c2f33] hover:text-white dark:border-white/20 dark:bg-[#1a2330] dark:text-[#dbe5f0]"
                                  >
                                    Adopt
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ── TAB 3: EXPLORATORY WORLD PROGRESSION & MILESTONE EVENTS ────────── */}
        {subTab === 'events' && selected && (
          <section className="glass-panel flex min-h-0 flex-col rounded-2xl p-5 lg:col-span-9 overflow-y-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2c2f33]/10 pb-3 dark:border-white/10">
              <div>
                <div className="text-[11px] text-[#64686c] dark:text-[#9eb0c2]">
                  Exploratory World Progression · Year {effectiveAgeForEngine.meta.year} · {selected.n}
                </div>
                <h2 className="font-display text-lg font-semibold text-[#272a2e] dark:text-[#f0f4f8]">
                  Triggered Milestones, Institutional Reforms &amp; World Decisions
                </h2>
              </div>
              {onAddProgressionEvent && (
                <button
                  type="button"
                  onClick={() => setNewEvOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Author Milestone
                </button>
              )}
            </div>

            {newEvOpen && (
              <form
                onSubmit={handleCreateCustomEvent}
                className="rounded-2xl border border-[#8c7042]/40 bg-[#faf7f0]/95 p-4 space-y-2.5 dark:border-[#c99f57]/40 dark:bg-[#16202d]"
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                    placeholder="Milestone title (e.g. Aegean Customs Union)…"
                    className={`${inputCls} md:col-span-2`}
                  />
                  <input
                    type="number"
                    value={evMinYear}
                    onChange={(e) => setEvMinYear(Number(e.target.value))}
                    placeholder="Trigger Year"
                    className={inputCls}
                  />
                </div>
                <textarea
                  rows={2}
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Describe the dilemma or historical turning point…"
                  className={inputCls}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={evChoiceA}
                    onChange={(e) => setEvChoiceA(e.target.value)}
                    placeholder="Option A label…"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    value={evChoiceB}
                    onChange={(e) => setEvChoiceB(e.target.value)}
                    placeholder="Option B label…"
                    className={inputCls}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setNewEvOpen(false)}
                    className="rounded-xl border border-[#2c2f33]/16 px-3 py-1 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#2c2f33] px-4 py-1 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    Create Milestone
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
              {evaluatedProgressionEvents.map(({ event, triggered, resolved, triggerDetail }) => (
                <div
                  key={event.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 ${
                    resolved
                      ? 'border-emerald-500/35 bg-emerald-500/8 dark:bg-emerald-950/25'
                      : triggered
                        ? 'border-[#8c7042]/55 bg-[#fbf4e6]/95 dark:border-[#c99f57]/55 dark:bg-[#23211a]/85'
                        : 'border-[#2c2f33]/12 bg-white/70 opacity-80 dark:border-slate-700/60 dark:bg-[#17202d]/75'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-[#2c2f33]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#494d52] dark:bg-slate-700 dark:text-slate-200">
                        {event.category}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          resolved
                            ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                            : triggered
                              ? 'bg-[#c98b32]/20 text-[#7b5218] dark:text-[#f0c774]'
                              : 'bg-slate-500/15 text-[#5e6266] dark:text-slate-400'
                        }`}
                      >
                        {resolved ? 'Resolved' : triggered ? 'Ready to Resolve' : 'Locked'}
                      </span>
                    </div>
                    <h3 className="mt-2 font-display text-sm font-semibold text-[#212529] dark:text-slate-100">
                      {event.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#4f5459] dark:text-slate-300">
                      {event.summary}
                    </p>
                    <div className="mt-2 rounded-lg bg-[#2c2f33]/6 px-2.5 py-1 text-[10.5px] text-[#5e6266] dark:bg-white/6 dark:text-slate-300">
                      <strong>Trigger:</strong> {triggerDetail}
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 border-t border-[#2c2f33]/10 pt-3 dark:border-white/10">
                    {event.choices.map((ch) => {
                      const picked = event.resolvedChoiceId === ch.id;
                      const manifestChips = describeRecipes(
                        resolveChoiceManifest(event, ch, manifestRecipeOverrides)
                      );
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          disabled={resolved || (!triggered && effectiveRulebook.strictness !== 'sandbox')}
                          onClick={() => {
                            if (onResolveProgressionEvent) {
                              onResolveProgressionEvent(event.id, ch.id);
                            } else {
                              setLocalResolvedEvents((prev) => ({ ...prev, [event.id]: ch.id }));
                            }
                            setStatusNotice(`Resolved "${event.title}" → ${ch.label}`);
                          }}
                          className={`w-full text-left rounded-xl border px-3 py-2 text-xs transition ${
                            picked
                              ? 'border-emerald-500 bg-emerald-500/18 text-emerald-900 dark:text-emerald-200'
                              : 'border-[#2c2f33]/14 bg-white/80 hover:border-[#8c7042] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span>{ch.label}</span>
                            {picked && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                          </div>
                          <div className="mt-0.5 text-[10.5px] opacity-80">{ch.description}</div>
                          {manifestChips.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              <span className="text-[9.5px] font-semibold uppercase tracking-wide text-emerald-800/80 dark:text-emerald-300/80">
                                {picked ? 'Appeared on map:' : 'Will appear on map:'}
                              </span>
                              {manifestChips.map((chip, idx) => (
                                <span
                                  key={idx}
                                  className="rounded-md bg-emerald-600/14 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-800 dark:bg-emerald-400/18 dark:text-emerald-200"
                                >
                                  {chip}
                                </span>
                              ))}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── TAB 4: STRATEGIC BUILD & THEORIZE PLANNER ───────────────────── */}
        {subTab === 'build' && selected && (
          <>
            {/* Center: Queue Strategic Construction / Mobilization Form */}
            <section className="glass-panel flex min-h-0 flex-col rounded-2xl p-5 lg:col-span-5 overflow-y-auto">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-[#64686c] dark:text-[#9eb0c2]">
                    Long-Term Strategic Planner · {selected.n}
                  </div>
                  <h2 className="font-display text-lg font-semibold text-[#272a2e] dark:text-[#f0f4f8]">
                    Queue Works &amp; Mobilization
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBuildLon(selected.p[0].toFixed(2));
                    setBuildLat(selected.p[1].toFixed(2));
                  }}
                  className="rounded-xl border border-[#2c2f33]/15 bg-[#fbf9f4]/80 px-2.5 py-1 text-[11px] font-medium text-[#4a4f54] hover:bg-[#fbf9f4] dark:border-white/15 dark:bg-[#1a2330] dark:text-[#cbd6e2]"
                >
                  Use Capital Coords
                </button>
              </div>

              {activeBuildEval && activeBuildEval.checks.length > 0 && (
                <div className="mb-3 rounded-xl border border-[#8c7042]/30 bg-[#faf7f0]/90 p-2.5 space-y-1 dark:border-[#c99f57]/30 dark:bg-[#16202d]">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                    <span>Build World Requirements ({STRATEGIC_BUILD_CATALOG[buildKind].label})</span>
                    <span>{activeBuildEval.canStart ? 'Eligible' : 'Gate Unmet'}</span>
                  </div>
                  {activeBuildEval.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className={`flex items-center justify-between text-[10.5px] ${
                        chk.passed
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : chk.gate === 'hard'
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <span className="truncate">
                        {chk.passed ? '✓' : '!'} {chk.label} ({chk.detail})
                      </span>
                      <span className="ml-2 uppercase text-[9px] font-bold">{chk.gate}</span>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleQueueBuild} className="space-y-3">
                {/* Build Kind Selector Grouped */}
                <div className="space-y-2">
                  {BUILD_KIND_GROUPS.map((grp) => (
                    <div key={grp.title}>
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6a6f73] dark:text-[#94a3b8]">
                        {grp.title}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {grp.kinds.map((k) => {
                          const meta = STRATEGIC_BUILD_CATALOG[k];
                          const active = buildKind === k;
                          return (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setBuildKind(k)}
                              className={`rounded-xl border px-2.5 py-1.5 text-left transition-all ${
                                active
                                  ? 'border-[#8c7042] bg-[#fbf4e6] shadow-xs dark:bg-[#2a2419]'
                                  : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 hover:bg-[#fbf9f4] dark:border-white/10 dark:bg-[#192230]/75'
                              }`}
                            >
                              <div className="text-[11px] font-semibold text-[#272a2e] dark:text-[#f0f4f8]">
                                {meta.label}
                              </div>
                              <div className="font-mono-num text-[9px] text-[#666b70] dark:text-[#98a8b8]">
                                {meta.turnsRequired}t · Out {meta.costOut} · St {meta.costSteel} · Oil {meta.costOil}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Selected Blueprint Cost Summary */}
                <div className="rounded-xl border border-[#8c7042]/25 bg-[#fbf9f4]/80 p-2.5 text-[11px] dark:bg-[#16202d]/85">
                  <div className="flex items-center justify-between font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                    <span>{selectedBuildMeta.label}</span>
                    <span className="font-mono-num text-[#7b6137] dark:text-[#dfb975]">
                      {selectedBuildMeta.turnsRequired} Strategic Turns
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#5a5f64] dark:text-[#9eb0c2]">
                    {selectedBuildMeta.description}
                  </p>
                </div>

                {/* Title & Theater Presets */}
                <div>
                  <label className="mb-1 block text-[11px] text-[#575b5e] dark:text-[#aebdca]">
                    Project / Formation Title
                  </label>
                  <input
                    value={buildTitle}
                    onChange={(e) => setBuildTitle(e.target.value)}
                    placeholder={`e.g. ${selected.n} ${selectedBuildMeta.label}`}
                    className={inputCls}
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] text-[#575b5e] dark:text-[#aebdca]">
                    <span>Target Theater Coordinates</span>
                    <select
                      value=""
                      onChange={(e) => {
                        const hit = theaterPresets.find((t) => t.name === e.target.value);
                        if (hit) {
                          setBuildLon(hit.lon.toFixed(2));
                          setBuildLat(hit.lat.toFixed(2));
                        }
                      }}
                      className="rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-0.5 text-[10px] text-[#4a4f54] dark:border-white/15 dark:bg-[#1a2330] dark:text-[#cbd6e2]"
                    >
                      <option value="">Preset Theater City…</option>
                      {theaterPresets.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.05"
                      value={buildLon}
                      onChange={(e) => setBuildLon(e.target.value)}
                      placeholder="Lon"
                      className={`${inputCls} font-mono-num`}
                    />
                    <input
                      type="number"
                      step="0.05"
                      value={buildLat}
                      onChange={(e) => setBuildLat(e.target.value)}
                      placeholder="Lat"
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                </div>

                {buildKind === 'rail' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-[#575b5e] dark:text-[#aebdca]">
                      Rail Corridor Terminus (End Lon / Lat)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="0.05"
                        value={buildEndLon}
                        onChange={(e) => setBuildEndLon(e.target.value)}
                        placeholder="End Lon"
                        className={`${inputCls} font-mono-num`}
                      />
                      <input
                        type="number"
                        step="0.05"
                        value={buildEndLat}
                        onChange={(e) => setBuildEndLat(e.target.value)}
                        placeholder="End Lat"
                        className={`${inputCls} font-mono-num`}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-[11px] text-[#575b5e] dark:text-[#aebdca]">
                    Engineering / Staff Notes (Optional)
                  </label>
                  <input
                    value={buildNotes}
                    onChange={(e) => setBuildNotes(e.target.value)}
                    placeholder="Strategic rationale, garrison assignment, or supply route…"
                    className={inputCls}
                  />
                </div>

                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33] px-4 py-2 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] dark:bg-[#8c7042] dark:hover:bg-[#7b6137]"
                >
                  <Hammer className="h-3.5 w-3.5" />
                  Queue {selectedBuildMeta.label} ({selectedBuildMeta.turnsRequired} Turns)
                </button>
              </form>
            </section>

            {/* Right: Active Build Queue & Deploy-to-Map Pipeline */}
            <aside className="glass-panel flex min-h-0 flex-col rounded-2xl p-5 lg:col-span-4 overflow-y-auto">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[#64686c] dark:text-[#9eb0c2]">
                    Strategic Construction Pipeline
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#272a2e] dark:text-[#f0f4f8]">
                    Queue &amp; Deployment ({visibleBuildQueue.length})
                  </h3>
                </div>
                <div className="flex rounded-xl bg-[#2c2f33]/8 p-0.5 text-[10px] dark:bg-white/10">
                  <button
                    type="button"
                    onClick={() => setQueueFilter('selected')}
                    className={`rounded-lg px-2 py-0.5 font-medium ${
                      queueFilter === 'selected'
                        ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs dark:bg-[#233042] dark:text-white'
                        : 'text-[#5a5f64] dark:text-[#9eb0c2]'
                    }`}
                  >
                    Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('all')}
                    className={`rounded-lg px-2 py-0.5 font-medium ${
                      queueFilter === 'all'
                        ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs dark:bg-[#233042] dark:text-white'
                        : 'text-[#5a5f64] dark:text-[#9eb0c2]'
                    }`}
                  >
                    All ({effectiveStrategy.buildQueue.length})
                  </button>
                </div>
              </div>

              {/* Active Research Summary in Queue Column */}
              {effectiveStrategy.researchProjects.length > 0 && (
                <div className="mb-3 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6a6f73] dark:text-[#94a3b8]">
                    Active Research Projects
                  </div>
                  {effectiveStrategy.researchProjects.map((proj) => {
                    const node = getTechNode(proj.techId);
                    return (
                      <div
                        key={`${proj.faction}-${proj.techId}`}
                        className="rounded-xl border border-[#8c7042]/25 bg-[#fbf4e6]/80 p-2.5 text-xs dark:bg-[#241f16]/80"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#2a2e31] dark:text-[#f0f4f8]">
                            {node?.name || proj.techId}
                          </span>
                          <span className="font-mono-num text-[10px] text-[#7b6137] dark:text-[#dfb975]">
                            {Math.round(proj.progress)}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#2c2f33]/12 dark:bg-white/15">
                          <div
                            className="h-full rounded-full bg-[#8c7042]"
                            style={{ width: `${proj.progress}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Build Queue Cards */}
              {visibleBuildQueue.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#2c2f33]/18 p-6 text-center text-xs text-[#64686c] dark:border-white/15 dark:text-[#9eb0c2]">
                  <Shield className="mb-2 h-6 w-6 text-[#8c7042]/70" />
                  <p className="font-medium text-[#3b3f44] dark:text-[#d5e0ec]">
                    No queued works yet
                  </p>
                  <p className="mt-1 text-[11px]">
                    Queue a fortress, rail corridor, refinery, or brigade on the left, then click{' '}
                    <strong>Advance Turn (+1)</strong> to construct and deploy it onto the map.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {visibleBuildQueue.map((order) => {
                    const pct = Math.min(
                      100,
                      Math.round((order.turnsDone / Math.max(1, order.turnsRequired)) * 100)
                    );
                    const badgeStyle =
                      order.status === 'committed'
                        ? 'bg-[#2f6d9e]/15 text-[#23547a] dark:text-[#86c2f0]'
                        : order.status === 'completed'
                          ? 'bg-[#458059]/18 text-[#2e6340] dark:text-[#85d49e]'
                          : order.status === 'building'
                            ? 'bg-[#8c7042]/18 text-[#7b6137] dark:text-[#dfb975]'
                            : 'bg-[#2c2f33]/10 text-[#575b5e] dark:bg-white/10 dark:text-[#b4c2d0]';

                    return (
                      <div
                        key={order.id}
                        className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/82 p-3 dark:border-white/12 dark:bg-[#182230]/88"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: FACTION_COLORS[order.faction] || '#8c7042',
                                }}
                              />
                              <span className="truncate text-xs font-semibold text-[#25292d] dark:text-[#f0f4f8]">
                                {order.title}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono-num text-[10px] text-[#64686c] dark:text-[#98a8b8]">
                              {STRATEGIC_BUILD_CATALOG[order.kind].label} ·{' '}
                              {order.targetLat.toFixed(2)}°N, {order.targetLon.toFixed(2)}°E
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-semibold capitalize ${badgeStyle}`}
                          >
                            {order.status === 'committed' ? 'Deployed' : order.status}
                          </span>
                        </div>

                        <div className="mt-2">
                          <div className="mb-1 flex items-center justify-between font-mono-num text-[10px] text-[#5a5f64] dark:text-[#9fb0c2]">
                            <span>
                              Progress: {order.turnsDone}/{order.turnsRequired} turns
                            </span>
                            <span>
                              Out {order.costOut} · St {order.costSteel} · Oil {order.costOil}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2c2f33]/10 dark:bg-white/10">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${pct}%`,
                                backgroundColor:
                                  order.status === 'completed' || order.status === 'committed'
                                    ? '#458059'
                                    : '#8c7042',
                              }}
                            />
                          </div>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onLocateOnMap(order.targetLon, order.targetLat, 6.5)}
                            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium text-[#575b5e] hover:bg-[#2c2f33]/8 dark:text-[#aebdca] dark:hover:bg-white/10"
                          >
                            <MapPin className="h-3 w-3" />
                            Locate
                          </button>

                          <div className="flex items-center gap-1.5">
                            {order.status === 'completed' && (
                              <button
                                type="button"
                                onClick={() => handleCommitBuild(order.id)}
                                className="flex items-center gap-1 rounded-lg bg-[#458059] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#386b49]"
                              >
                                <Rocket className="h-3 w-3" />
                                Deploy to Map
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteBuild(order.id)}
                              className="rounded-lg p-1 text-[#9c493e] hover:bg-[#9c493e]/10"
                              title="Remove build order"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          </>
        )}
      </div>
    </div>
  );
};
