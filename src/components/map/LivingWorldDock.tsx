import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Compass,
  Eye,
  FastForward,
  Globe2,
  GripHorizontal,
  MapPin,
  Minimize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { FACTION_LABELS } from '../../data/seedWorld';
import { loadHubSessionAiConfig } from '../../engine/hubDiagnostics';
import { BUILTIN_PROGRESSION_EVENTS, evaluateProgressionEvents } from '../../engine/strategy';
import type {
  AgeEra,
  FactionId,
  LineCategory,
  LivingGrowthLaw,
  LivingWorldSettings,
  LocalPlan,
  ManifestLogEntry,
  ManifestRecipe,
  ManifestSiteAnchor,
  NodeCategory,
  ProgressionEventChoice,
  TimelineEvent,
  UnitType,
  WorldProgressionEvent,
  ZoneCategory,
} from '../../engine/types';
import {
  buildAiManifestPrompt,
  BUILTIN_GROWTH_LAWS,
  choiceManifestSeed,
  describeRecipes,
  getEffectiveGrowthLaws,
  hashSeed,
  type ManifestFocus,
  parseAiManifestRecipes,
  planLivingWorldPulse,
  planManifestation,
  resolveChoiceManifest,
  resolveLivingWorld,
} from '../../engine/worldManifest';
import { useFloatingWindow } from '../../hooks/useFloatingWindow';
import { FloatingWindowHandles } from '../ui/FloatingWindowHandles';
import type { ManifestGhost } from './SituationMapCanvas';

type DockTab = 'unfold' | 'spark' | 'laws' | 'tune';

interface LivingWorldDockProps {
  /** Raw active age (unprojected) so ghost previews match real manifestation siting */
  rawActiveAge: AgeEra;
  progressionEvents: WorldProgressionEvent[];
  localPlans: Record<string, LocalPlan>;
  timeline: TimelineEvent[];
  worldVars: Record<string, number | string | boolean>;
  livingWorld?: LivingWorldSettings;
  manifestLog: ManifestLogEntry[];
  manifestRecipeOverrides: Record<string, ManifestRecipe[]>;
  customGrowthLaws: LivingGrowthLaw[];
  /** Shift left when right-hand drawers are open so nothing overlaps */
  rightOffsetPx: number;
  /** Returns current map camera focus when user chooses "View" mode */
  getViewFocus: () => ManifestFocus | null;
  /** Auto-follow setting controlled by App so flyTo respects preference */
  autoFollow: boolean;
  onChangeAutoFollow: (next: boolean) => void;
  onPreviewGhosts: (ghosts: ManifestGhost[]) => void;
  onFlyTo: (lon: number, lat: number, zoom?: number) => void;
  onTickSeason: (opts?: { focus?: ManifestFocus | null; faction?: FactionId }) => void;
  onResolveChoice: (
    eventId: string,
    choiceId: string,
    opts?: { focus?: ManifestFocus | null; faction?: FactionId }
  ) => void;
  onManifestRecipes: (
    recipes: ManifestRecipe[],
    sourceLabel: string,
    opts?: {
      source?: ManifestLogEntry['source'];
      focus?: ManifestFocus | null;
      faction?: FactionId;
      seed?: number;
    }
  ) => void;
  onUpdateLivingWorld: (patch: Partial<LivingWorldSettings>) => void;
  onSetChoiceOverride: (choiceId: string, recipes: ManifestRecipe[] | null) => void;
  onUpsertGrowthLaw: (law: LivingGrowthLaw) => void;
  onResetGrowthLaw: (lawId: string) => void;
  onOpenPowersStudio?: () => void;
  onNotify?: (msg: string) => void;
}

const NODE_CATS: NodeCategory[] = [
  'place',
  'base',
  'fort',
  'airfield',
  'industry',
  'oil',
  'depot',
  'site',
  'crossing',
  'mine',
  'story',
];

const LINE_CATS: LineCategory[] = ['route', 'rail', 'supply', 'cargo', 'oilFlow', 'border', 'axis'];
const UNIT_TYPES: UnitType[] = ['inf', 'mech', 'arty', 'rocket', 'hq', 'garrison', 'marine', 'air', 'naval'];
const ZONE_CATS: ZoneCategory[] = ['agri', 'zone', 'tier', 'legion', 'fourthZone'];
const ANCHORS: Array<{ value: ManifestSiteAnchor; label: string }> = [
  { value: 'friendly_node', label: 'Near friendly place' },
  { value: 'friendly_capital', label: 'Near capital' },
  { value: 'coast', label: 'On open coast' },
  { value: 'frontier', label: 'Toward frontier' },
  { value: 'between_friendly', label: 'Link two places (lines)' },
];

const PACE_LABELS: Array<{ val: 0 | 1 | 2 | 3; label: string }> = [
  { val: 0, label: 'Still' },
  { val: 1, label: 'Gentle' },
  { val: 2, label: 'Lively' },
  { val: 3, label: 'Booming' },
];

const IDEA_PROMPTS = [
  'Fortify coastal approaches with radar & a harbour',
  'Expand inland rail spur and a new market hamlet',
  'Seed farmland & a fuel depot near the heartland',
];

const SOURCE_BADGE: Record<ManifestLogEntry['source'], { label: string; cls: string }> = {
  choice: {
    label: 'Decision',
    cls: 'bg-amber-500/18 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200',
  },
  build: {
    label: 'Build',
    cls: 'bg-sky-500/18 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200',
  },
  pulse: {
    label: 'Season',
    cls: 'bg-emerald-500/18 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200',
  },
  ai: {
    label: 'AI Spark',
    cls: 'bg-violet-500/18 text-violet-800 dark:bg-violet-400/20 dark:text-violet-200',
  },
  manual: {
    label: 'Sketch',
    cls: 'bg-stone-500/18 text-stone-800 dark:bg-slate-400/20 dark:text-slate-200',
  },
};

function extractRequestedCount(text: string): number {
  const m = text.match(/\b([1-3]|one|two|three)\b/i);
  if (!m) return 1;
  const tok = m[1].toLowerCase();
  if (tok === '2' || tok === 'two') return 2;
  if (tok === '3' || tok === 'three') return 3;
  return 1;
}

/** Deterministic offline idea → ManifestRecipe[] synthesizer so users can dream & grow with zero API keys */
function synthesizeLocalRecipesFromIdea(rawIdea: string): ManifestRecipe[] {
  const idea = rawIdea.trim();
  const low = idea.toLowerCase();
  const count = extractRequestedCount(low);
  const out: ManifestRecipe[] = [];

  const push = (r: ManifestRecipe) => {
    if (out.length < 4) out.push(r);
  };

  if (/radar|signal|radio|watch|warning|beacon/.test(low)) {
    push({
      id: 'local-radar',
      label: 'Watch Mast',
      entity: 'node',
      nodeCategory: 'site',
      count,
      siting: {
        anchor: /coast|sea|shore|maritime/.test(low) ? 'coast' : 'frontier',
        minKm: 20,
        maxKm: 95,
        spacingKm: 35,
      },
      nameTemplate: '{near} Watch Mast',
      notes: idea,
    });
  }
  if (/harbour|harbor|port|dock|pier|marina|fishing/.test(low)) {
    const isFishing = /fishing|cove|village/.test(low);
    push({
      id: 'local-port',
      label: isFishing ? 'Fishing Cove' : 'Coastal Harbour',
      entity: 'node',
      nodeCategory: isFishing ? 'place' : 'base',
      count: 1,
      siting: { anchor: 'coast', minKm: 15, maxKm: 120, spacingKm: 35 },
      nameTemplate: isFishing ? '{newtown}' : '{near} Harbour',
      notes: idea,
    });
  }
  if (/rail|railway|train|track|spur/.test(low)) {
    push({
      id: 'local-rail',
      label: 'Rail Spur',
      entity: 'line',
      lineCategory: 'rail',
      count: 1,
      siting: {
        anchor: 'between_friendly',
        nearCategories: ['place', 'industry', 'depot', 'base'],
        minKm: 40,
        maxKm: 280,
      },
      nameTemplate: '{a}–{b} Rail Spur',
      notes: idea,
    });
  }
  if (/road|highway|route|trail|caravan|trade/.test(low)) {
    push({
      id: 'local-road',
      label: 'Regional Road',
      entity: 'line',
      lineCategory: 'route',
      count: 1,
      siting: {
        anchor: 'between_friendly',
        nearCategories: ['place', 'depot', 'base', 'crossing'],
        minKm: 25,
        maxKm: 240,
      },
      nameTemplate: '{a}–{b} Road',
      notes: idea,
    });
  }
  if (/fort|bastion|bunker|citadel|wall|pass|defen|strongpoint/.test(low)) {
    push({
      id: 'local-fort',
      label: 'Frontier Bastion',
      entity: 'node',
      nodeCategory: 'fort',
      count,
      siting: { anchor: 'frontier', minKm: 20, maxKm: 90, spacingKm: 35 },
      nameTemplate: '{near} Bastion',
      notes: idea,
    });
  }
  if (/airfield|airstrip|runway|airbase|aviation|wing/.test(low)) {
    push({
      id: 'local-air',
      label: 'Forward Airfield',
      entity: 'node',
      nodeCategory: 'airfield',
      count: 1,
      siting: { anchor: 'friendly_node', nearCategories: ['base', 'place'], minKm: 20, maxKm: 75, spacingKm: 45 },
      nameTemplate: '{near} Airfield',
      notes: idea,
    });
  }
  if (/pipe|pipeline/.test(low)) {
    push({
      id: 'local-pipe',
      label: 'Fuel Pipeline',
      entity: 'line',
      lineCategory: 'oilFlow',
      count: 1,
      siting: { anchor: 'between_friendly', nearCategories: ['oil', 'depot', 'industry', 'base'], minKm: 35, maxKm: 320 },
      nameTemplate: '{a}–{b} Pipeline',
      notes: idea,
    });
  } else if (/oil|refinery|fuel|depot|supply/.test(low)) {
    const isOil = /oil|refinery|well/.test(low);
    push({
      id: 'local-fuel',
      label: isOil ? 'Refinery Works' : 'Supply Depot',
      entity: 'node',
      nodeCategory: isOil ? 'oil' : 'depot',
      count: 1,
      siting: { anchor: 'friendly_node', nearCategories: ['place', 'industry', 'base'], minKm: 15, maxKm: 65, spacingKm: 35 },
      nameTemplate: isOil ? '{near} Refinery' : '{near} Fuel Depot',
      notes: idea,
    });
  }
  if (/factory|industry|foundry|mill|works|arsenal|workshop/.test(low)) {
    push({
      id: 'local-ind',
      label: 'Industrial Works',
      entity: 'node',
      nodeCategory: 'industry',
      count: 1,
      siting: { anchor: 'friendly_node', nearCategories: ['place', 'industry'], minKm: 10, maxKm: 50, spacingKm: 25 },
      nameTemplate: '{near} Works',
      notes: idea,
    });
  }
  if (/mine|quarry|ore|coal|iron/.test(low)) {
    push({
      id: 'local-mine',
      label: 'Mining Camp',
      entity: 'node',
      nodeCategory: 'mine',
      count: 1,
      siting: { anchor: 'friendly_node', nearCategories: ['place', 'industry'], minKm: 25, maxKm: 95, spacingKm: 30 },
      nameTemplate: '{near} Mine',
      notes: idea,
    });
  }
  if (/town|village|hamlet|settlement|market|outpost|colony/.test(low)) {
    push({
      id: 'local-town',
      label: 'Market Hamlet',
      entity: 'node',
      nodeCategory: 'place',
      count,
      siting: { anchor: 'friendly_node', nearCategories: ['place'], minKm: 35, maxKm: 115, spacingKm: 32 },
      nameTemplate: '{newtown}',
      notes: idea,
    });
  }
  if (/farm|grain|agri|orchard|pasture|vineyard|breadbasket/.test(low)) {
    push({
      id: 'local-agri',
      label: 'Farmland Belt',
      entity: 'zone',
      zoneCategory: 'agri',
      zoneRadiusKm: 22,
      count: 1,
      siting: { anchor: 'friendly_node', nearCategories: ['place'], minKm: 18, maxKm: 70, spacingKm: 30 },
      nameTemplate: '{near} Grain Belt',
      notes: idea,
    });
  }
  if (/fleet|navy|naval|cruiser|destroyer|patrol boat/.test(low)) {
    push({
      id: 'local-naval',
      label: 'Patrol Flotilla',
      entity: 'unit',
      unitType: 'naval',
      echelon: 'Flotilla',
      count: 1,
      siting: { anchor: 'coast', minKm: 15, maxKm: 110, spacingKm: 30 },
      nameTemplate: '{near} Patrol Flotilla',
      notes: idea,
    });
  } else if (/brigade|division|regiment|garrison|armor|armour|tank|troop|corps/.test(low)) {
    const unitType: UnitType = /armor|armour|tank|mech/.test(low)
      ? 'mech'
      : /garrison/.test(low)
        ? 'garrison'
        : 'inf';
    push({
      id: 'local-unit',
      label: unitType === 'mech' ? 'Armoured Column' : 'Border Brigade',
      entity: 'unit',
      unitType,
      echelon: 'Brigade',
      count: 1,
      siting: { anchor: 'frontier', minKm: 18, maxKm: 85, spacingKm: 28 },
      nameTemplate: unitType === 'mech' ? '{near} Armoured Column' : '{near} Brigade',
      notes: idea,
    });
  }

  if (!out.length) {
    const cleanTitle = (idea || 'New Landmark').slice(0, 38);
    push({
      id: 'local-story',
      label: cleanTitle,
      entity: 'node',
      nodeCategory: 'story',
      count: 1,
      siting: { anchor: 'friendly_node', nearCategories: ['place'], minKm: 18, maxKm: 80, spacingKm: 25 },
      nameTemplate: `${cleanTitle} ({near})`,
      notes: idea || 'Manifested from seasonal idea.',
    });
  }

  return out;
}

export const LivingWorldDock: React.FC<LivingWorldDockProps> = ({
  rawActiveAge,
  progressionEvents,
  localPlans,
  timeline,
  worldVars,
  livingWorld,
  manifestLog,
  manifestRecipeOverrides,
  customGrowthLaws,
  rightOffsetPx,
  getViewFocus,
  autoFollow,
  onChangeAutoFollow,
  onPreviewGhosts,
  onFlyTo,
  onTickSeason,
  onResolveChoice,
  onManifestRecipes,
  onUpdateLivingWorld,
  onSetChoiceOverride,
  onUpsertGrowthLaw,
  onResetGrowthLaw,
  onOpenPowersStudio,
  onNotify,
}) => {
  const lw = useMemo(() => resolveLivingWorld(livingWorld), [livingWorld]);
  const [expanded, setExpanded] = useState(false);
  const win = useFloatingWindow({
    id: 'living-world-dock',
    defaultAnchor: 'top-right',
    defaultWidth: 356,
    defaultHeight: 560,
    minWidth: 296,
    maxWidth: 640,
    minHeight: 260,
    topOffset: 64,
    rightOffset: Math.max(12, rightOffsetPx),
    baseZIndex: 29,
  });
  const [tab, setTab] = useState<DockTab>('unfold');
  const [focusView, setFocusView] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [tempoSec, setTempoSec] = useState<number>(10);
  const [dilemmaIdx, setDilemmaIdx] = useState(0);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [pauseReason, setPauseReason] = useState<string | null>(null);

  // Inline recipe JSON editor for a progression choice
  const [editingChoiceId, setEditingChoiceId] = useState<string | null>(null);
  const [choiceJsonDraft, setChoiceJsonDraft] = useState('');
  const [choiceJsonError, setChoiceJsonError] = useState<string | null>(null);

  // AI / Local Spark state
  const [aiStatus, setAiStatus] = useState<{ checked: boolean; serverConfigured: boolean; provider?: string }>({
    checked: false,
    serverConfigured: false,
  });
  const [sparkIdea, setSparkIdea] = useState('');
  const [sparkLoading, setSparkLoading] = useState(false);
  const [sparkError, setSparkError] = useState<string | null>(null);
  const [sparkRecipes, setSparkRecipes] = useState<ManifestRecipe[] | null>(null);
  const [sparkSeedOffset, setSparkSeedOffset] = useState(0);
  const [sparkFromAi, setSparkFromAi] = useState(false);
  const [sparkJsonOpen, setSparkJsonOpen] = useState(false);
  const [sparkJsonDraft, setSparkJsonDraft] = useState('');

  // Growth laws inline editor
  const [editingLawId, setEditingLawId] = useState<string | null>(null);
  const [creatingLaw, setCreatingLaw] = useState(false);
  const [newLawLabel, setNewLawLabel] = useState('');
  const [newLawEntity, setNewLawEntity] = useState<'node' | 'line' | 'unit' | 'zone'>('node');
  const [newLawCategory, setNewLawCategory] = useState<string>('place');
  const [newLawAnchor, setNewLawAnchor] = useState<ManifestSiteAnchor>('friendly_node');
  const [newLawWeight, setNewLawWeight] = useState<number>(2);

  // Merge built-in + custom progression events
  const mergedEvents = useMemo(() => {
    const byId = new Map<string, WorldProgressionEvent>();
    for (const ev of BUILTIN_PROGRESSION_EVENTS) byId.set(ev.id, ev);
    for (const ev of progressionEvents || []) byId.set(ev.id, ev);
    return Array.from(byId.values());
  }, [progressionEvents]);

  const evaluatedEvents = useMemo(
    () =>
      evaluateProgressionEvents(mergedEvents, rawActiveAge, lw.faction, {
        localPlans,
        timeline,
        worldVars,
      }),
    [mergedEvents, rawActiveAge, lw.faction, localPlans, timeline, worldVars]
  );

  const pendingDilemmas = useMemo(
    () => evaluatedEvents.filter((e) => e.triggered && !e.resolved),
    [evaluatedEvents]
  );

  const resolvedCount = useMemo(() => evaluatedEvents.filter((e) => e.resolved).length, [evaluatedEvents]);

  const activeDilemma = pendingDilemmas.length
    ? pendingDilemmas[Math.min(dilemmaIdx, pendingDilemmas.length - 1)]
    : null;

  useEffect(() => {
    if (dilemmaIdx >= pendingDilemmas.length && pendingDilemmas.length > 0) {
      setDilemmaIdx(pendingDilemmas.length - 1);
    }
  }, [dilemmaIdx, pendingDilemmas.length]);

  // Auto-pause only when a *newly triggered* dilemma appears during autoplay
  const prevPendingIdsRef = useRef<Set<string>>(new Set(pendingDilemmas.map((d) => d.event.id)));
  useEffect(() => {
    const curIds = new Set(pendingDilemmas.map((d) => d.event.id));
    if (playing) {
      let brandNewTitle: string | null = null;
      for (const d of pendingDilemmas) {
        if (!prevPendingIdsRef.current.has(d.event.id)) {
          brandNewTitle = d.event.title;
          break;
        }
      }
      if (brandNewTitle) {
        setPlaying(false);
        setExpanded(true);
        setTab('unfold');
        setPauseReason(`Paused for new dilemma: "${brandNewTitle}"`);
      }
    }
    prevPendingIdsRef.current = curIds;
  }, [pendingDilemmas, playing]);

  const currentFocus = useCallback(
    (): ManifestFocus | null => (focusView ? getViewFocus() : null),
    [focusView, getViewFocus]
  );

  // Autoplay heartbeat
  const tickRef = useRef<() => void>(() => {});
  tickRef.current = () => {
    onTickSeason({ focus: currentFocus(), faction: lw.faction });
  };
  useEffect(() => {
    if (!playing) return;
    const ms = Math.max(3, tempoSec) * 1000;
    const id = window.setInterval(() => {
      tickRef.current();
    }, ms);
    return () => window.clearInterval(id);
  }, [playing, tempoSec]);

  // Check /api/chat/status lazily when Spark tab is opened
  useEffect(() => {
    if (!expanded || tab !== 'spark' || aiStatus.checked) return;
    let cancelled = false;
    fetch('./api/chat/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { configured?: boolean; provider?: string } | null) => {
        if (!cancelled) {
          setAiStatus({
            checked: true,
            serverConfigured: Boolean(d?.configured),
            provider: d?.provider,
          });
        }
      })
      .catch(() => {
        if (!cancelled) setAiStatus({ checked: true, serverConfigured: false });
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, tab, aiStatus.checked]);

  const sessionAiCfg = useMemo(() => loadHubSessionAiConfig(), [expanded, tab]);
  const aiAvailable = aiStatus.serverConfigured || sessionAiCfg.apiKey.trim().length > 0;

  // Spark preview plan + push to map ghosts while spark tab is active
  const sparkSeed = useMemo(
    () => hashSeed(lw.seed, 'spark', lw.tickCount, sparkSeedOffset, sparkIdea),
    [lw.seed, lw.tickCount, sparkSeedOffset, sparkIdea]
  );

  const sparkPlan = useMemo(() => {
    if (!sparkRecipes || !sparkRecipes.length) return null;
    return planManifestation(rawActiveAge, lw.faction, sparkRecipes, sparkSeed, currentFocus());
  }, [sparkRecipes, rawActiveAge, lw.faction, sparkSeed, currentFocus]);

  useEffect(() => {
    if (!expanded || tab !== 'spark' || !sparkPlan) return;
    onPreviewGhosts(
      sparkPlan.items.map((it) => ({
        lon: it.lon,
        lat: it.lat,
        label: it.label,
        kind: it.kind,
        pts: it.pts,
      }))
    );
    return () => onPreviewGhosts([]);
  }, [expanded, tab, sparkPlan, onPreviewGhosts]);

  // Clear ghosts when collapsing or leaving dock
  useEffect(() => {
    if (!expanded) onPreviewGhosts([]);
  }, [expanded, onPreviewGhosts]);

  // Effective laws + eligibility preview
  const effectiveLaws = useMemo(() => getEffectiveGrowthLaws(customGrowthLaws), [customGrowthLaws]);
  const builtinLawIds = useMemo(() => new Set(BUILTIN_GROWTH_LAWS.map((l) => l.id)), []);
  const customLawIds = useMemo(() => new Set((customGrowthLaws || []).map((l) => l.id)), [customGrowthLaws]);

  const eligibleLawIds = useMemo(() => {
    if (!expanded || tab !== 'laws') return new Set<string>();
    const res = planLivingWorldPulse({
      age: rawActiveAge,
      faction: lw.faction,
      laws: effectiveLaws,
      intensity: 0,
      seed: lw.seed,
      worldVars,
      localPlans,
      timeline,
    });
    return new Set(res.eligible.filter((l) => l.passed).map((l) => l.lawId));
  }, [expanded, tab, rawActiveAge, lw.faction, lw.seed, effectiveLaws, worldVars, localPlans, timeline]);

  // Hovering a dilemma choice -> render exact deterministic ghosts on the map
  const handleHoverChoice = useCallback(
    (event: WorldProgressionEvent, choice: ProgressionEventChoice | null) => {
      if (!choice) {
        onPreviewGhosts([]);
        return;
      }
      const recipes = resolveChoiceManifest(event, choice, manifestRecipeOverrides);
      const plan = planManifestation(
        rawActiveAge,
        lw.faction,
        recipes,
        choiceManifestSeed(lw, event.id, choice.id),
        currentFocus()
      );
      onPreviewGhosts(
        plan.items.map((it) => ({
          lon: it.lon,
          lat: it.lat,
          label: it.label,
          kind: it.kind,
          pts: it.pts,
        }))
      );
    },
    [rawActiveAge, lw, manifestRecipeOverrides, currentFocus, onPreviewGhosts]
  );

  const handleOpenChoiceEditor = (event: WorldProgressionEvent, choice: ProgressionEventChoice) => {
    const recipes = resolveChoiceManifest(event, choice, manifestRecipeOverrides);
    setEditingChoiceId(choice.id);
    setChoiceJsonDraft(JSON.stringify(recipes, null, 2));
    setChoiceJsonError(null);
  };

  const handleSaveChoiceRecipes = (choiceId: string) => {
    try {
      const parsed = JSON.parse(choiceJsonDraft);
      if (!Array.isArray(parsed)) throw new Error('Must be a JSON array of ManifestRecipe objects');
      onSetChoiceOverride(choiceId, parsed as ManifestRecipe[]);
      setEditingChoiceId(null);
      setChoiceJsonError(null);
      onNotify?.('Updated choice manifestation recipes');
    } catch (e) {
      setChoiceJsonError(e instanceof Error ? e.message : 'Invalid JSON');
    }
  };

  const handleRunAiSpark = async () => {
    setSparkError(null);
    setSparkLoading(true);
    try {
      const prompt = buildAiManifestPrompt({
        age: rawActiveAge,
        faction: lw.faction,
        worldVars,
        recent: manifestLog,
        idea: sparkIdea.trim() || undefined,
      });
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionAiCfg.apiKey.trim()) {
        headers['x-chat-api-key'] = sessionAiCfg.apiKey.trim();
        if (sessionAiCfg.provider) headers['x-chat-provider'] = sessionAiCfg.provider;
        if (sessionAiCfg.model.trim()) headers['x-chat-model'] = sessionAiCfg.model.trim();
      }
      const resp = await fetch('./api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'chat',
          system:
            'You are a worldbuilding growth director. Respond ONLY with a valid JSON array of ManifestRecipe items. Never output coordinates.',
          contextBlock: `Active age: ${rawActiveAge.name} (${rawActiveAge.meta.season} Y${rawActiveAge.meta.year})`,
          messages: [{ role: 'user', text: prompt }],
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { reply?: string; error?: string };
      if (!resp.ok || !data.reply) {
        throw new Error(data.error || `AI request failed (${resp.status})`);
      }
      const parsed = parseAiManifestRecipes(data.reply);
      if (!parsed.length) {
        throw new Error('AI reply did not contain valid recipes — try again or use Sketch Locally.');
      }
      setSparkRecipes(parsed);
      setSparkFromAi(true);
      setSparkSeedOffset((n) => n + 1);
      setSparkJsonDraft(JSON.stringify(parsed, null, 2));
    } catch (err) {
      setSparkError(err instanceof Error ? err.message : 'Could not reach AI');
    } finally {
      setSparkLoading(false);
    }
  };

  const handleRunLocalSketch = () => {
    setSparkError(null);
    const recipes = synthesizeLocalRecipesFromIdea(
      sparkIdea.trim() || 'Expand a market hamlet and connect a regional road'
    );
    setSparkRecipes(recipes);
    setSparkFromAi(false);
    setSparkSeedOffset((n) => n + 1);
    setSparkJsonDraft(JSON.stringify(recipes, null, 2));
  };

  const handleCommitSpark = () => {
    if (!sparkRecipes || !sparkRecipes.length) return;
    const label = sparkFromAi
      ? `AI Spark: ${sparkIdea.trim() || 'Seasonal growth'}`
      : `Sketch: ${sparkIdea.trim() || describeRecipes(sparkRecipes).join(', ')}`;
    onManifestRecipes(sparkRecipes, label, {
      source: sparkFromAi ? 'ai' : 'manual',
      focus: currentFocus(),
      faction: lw.faction,
      seed: sparkSeed,
    });
    onPreviewGhosts([]);
    setSparkRecipes(null);
    setSparkJsonOpen(false);
    setTab('unfold');
  };

  const handleCreateCustomLaw = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLawLabel.trim();
    if (!label) return;
    const id = `law-custom-${Date.now().toString(36)}`;
    const recipe: ManifestRecipe = {
      id: `${id}-r`,
      label,
      entity: newLawEntity,
      nodeCategory: newLawEntity === 'node' ? (newLawCategory as NodeCategory) : undefined,
      lineCategory: newLawEntity === 'line' ? (newLawCategory as LineCategory) : undefined,
      unitType: newLawEntity === 'unit' ? (newLawCategory as UnitType) : undefined,
      zoneCategory: newLawEntity === 'zone' ? (newLawCategory as ZoneCategory) : undefined,
      zoneRadiusKm: newLawEntity === 'zone' ? 20 : undefined,
      count: 1,
      siting: {
        anchor: newLawEntity === 'line' ? 'between_friendly' : newLawAnchor,
        minKm: newLawEntity === 'line' ? 35 : 18,
        maxKm: newLawEntity === 'line' ? 250 : 90,
        spacingKm: 32,
      },
      nameTemplate: newLawEntity === 'line' ? `{a}–{b} ${label}` : `{near} ${label}`,
    };
    onUpsertGrowthLaw({
      id,
      label,
      description: `Custom growth law: manifests ${label.toLowerCase()} when seasons pass.`,
      weight: newLawWeight,
      enabled: true,
      condition: { kind: 'all', items: [] },
      recipe,
    });
    setNewLawLabel('');
    setCreatingLaw(false);
    onNotify?.(`Added growth law "${label}"`);
  };

  const seasonDisplay = `${rawActiveAge.meta.season ? rawActiveAge.meta.season[0].toUpperCase() + rawActiveAge.meta.season.slice(1) : 'Spring'} Y${rawActiveAge.meta.year}`;
  const factionName = FACTION_LABELS[lw.faction] || lw.faction;
  const overrideKeys = Object.keys(manifestRecipeOverrides || {});

  // Collapsed Pill
  if (!expanded) {
    return (
      <div
        style={{ right: rightOffsetPx }}
        className="pointer-events-auto glass-panel dark-adapt-ui absolute top-16 z-20 flex items-center gap-1.5 rounded-2xl border border-[#8c7042]/30 px-2 py-1.5 shadow-lg transition-[right] duration-200 dark:border-[#c99f57]/35"
      >
        <button
          type="button"
          onClick={() => {
            setExpanded(true);
            setPauseReason(null);
          }}
          className="flex items-center gap-1.5 rounded-xl px-2 py-1 text-left transition-colors hover:bg-[#8c7042]/12 dark:hover:bg-white/10"
          title="Open Living World Unfold Dock — watch decisions & seasons grow onto the map"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
            {playing && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${
                playing ? 'bg-emerald-500' : 'bg-[#8c7042] dark:bg-[#d4a962]'
              }`}
            />
          </span>
          <span className="text-[11.5px] font-semibold tracking-tight text-[#212529] dark:text-slate-100">
            Unfold
          </span>
          <span className="font-mono-num text-[10.5px] text-[#6d6558] dark:text-slate-300">
            {seasonDisplay}
          </span>
          {pendingDilemmas.length > 0 && (
            <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-400/25 dark:text-amber-200">
              {pendingDilemmas.length} {pendingDilemmas.length === 1 ? 'choice' : 'choices'}
            </span>
          )}
          <ChevronDown className="h-3.5 w-3.5 text-[#6d7175] dark:text-slate-400" />
        </button>

        <div className="h-4 w-px bg-[#2c2f33]/12 dark:bg-white/12" />

        <button
          type="button"
          onClick={() => onTickSeason({ focus: currentFocus(), faction: lw.faction })}
          title="Advance one season — finish builds and let the living world grow"
          className="flex items-center gap-1 rounded-xl bg-emerald-600/14 px-2 py-1 text-[11px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-600/24 dark:bg-emerald-400/16 dark:text-emerald-200 dark:hover:bg-emerald-400/26"
        >
          <FastForward className="h-3 w-3" />
          <span>Season</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPauseReason(null);
            setPlaying((p) => !p);
          }}
          title={playing ? 'Pause unfolding' : `Auto-unfold every ${tempoSec}s`}
          className={`flex items-center justify-center rounded-xl p-1.5 transition-colors ${
            playing
              ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
              : 'bg-[#2c2f33]/8 text-[#363a3f] hover:bg-[#2c2f33]/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/18'
          }`}
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>
      </div>
    );
  }

  return (
    <aside
      {...win.focusProps}
      style={win.containerStyle}
      className="pointer-events-auto glass-panel dark-adapt-ui flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-[#8c7042]/30 text-[#212529] shadow-2xl dark:border-[#c99f57]/35 dark:text-slate-100"
    >
      <FloatingWindowHandles onResizeStart={win.startResize} disabled={false} />
      {/* Draggable Header */}
      <div
        {...win.dragHandleProps}
        title="Drag to move · Double-click to reset position"
        className="flex items-center justify-between gap-2 border-b border-[#2c2f33]/10 bg-[#f6f1e6]/70 px-3 py-2 cursor-grab active:cursor-grabbing select-none dark:border-white/10 dark:bg-slate-900/60"
      >
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-600/16 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-xs font-bold tracking-tight">
                Living World
              </span>
              <span className="rounded-md bg-[#8c7042]/15 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#6e542a] dark:bg-[#c99f57]/20 dark:text-[#e6c580]">
                {seasonDisplay}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[10px] text-[#5e6266] dark:text-slate-400">
              <span>Perspective:</span>
              <select
                aria-label="Living world perspective faction"
                value={lw.faction}
                onChange={(e) => onUpdateLivingWorld({ faction: e.target.value as FactionId })}
                className="max-w-[135px] truncate rounded bg-transparent py-0 font-semibold text-[#2c2f33] focus:outline-none dark:text-slate-200"
              >
                {Object.entries(FACTION_LABELS).map(([id, label]) => (
                  <option key={id} value={id} className="bg-white text-stone-900 dark:bg-slate-900 dark:text-slate-100">
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <GripHorizontal className="h-3.5 w-3.5 mr-0.5 text-[#7b7f82] opacity-55 dark:text-slate-400" />
          {win.isCustomized && (
            <button
              type="button"
              onClick={win.resetWindow}
              title="Reset Living World panel position & size"
              className="rounded-lg p-1 text-[#5e6266] hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded(false)}
            title="Minimize to compact Unfold pill"
            className="rounded-lg p-1 text-[#5e6266] hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Primary Play & Season Bar */}
      <div className="flex items-center gap-1.5 border-b border-[#2c2f33]/10 px-3 py-2 dark:border-white/10">
        <button
          type="button"
          onClick={() => {
            setPauseReason(null);
            onTickSeason({ focus: currentFocus(), faction: lw.faction });
          }}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11.5px] font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99] dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          <FastForward className="h-3.5 w-3.5" />
          <span>Next Season</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPauseReason(null);
            setPlaying((p) => !p);
          }}
          className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
            playing
              ? 'border-emerald-500 bg-emerald-500/18 text-emerald-800 dark:text-emerald-200'
              : 'border-[#2c2f33]/16 bg-white/75 text-[#2c2f33] hover:border-[#8c7042] dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100'
          }`}
          title={playing ? 'Pause automatic seasonal unfolding' : `Unfold automatically every ${tempoSec}s`}
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? 'Pause' : 'Unfold'}</span>
        </button>

        <button
          type="button"
          onClick={() => setFocusView((v) => !v)}
          title={
            focusView
              ? 'Growing near where you are currently looking on the map'
              : 'Growing across the whole realm'
          }
          className={`flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[10.5px] font-semibold transition ${
            focusView
              ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#694f26] dark:border-[#d4a962] dark:bg-[#d4a962]/20 dark:text-[#f0cf88]'
              : 'border-[#2c2f33]/14 bg-white/60 text-[#5a5f64] hover:text-[#212529] dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
          }`}
        >
          {focusView ? <Eye className="h-3 w-3" /> : <Globe2 className="h-3 w-3" />}
          <span>{focusView ? 'View' : 'Realm'}</span>
        </button>
      </div>

      {/* Sub-Tabs */}
      <div className="grid grid-cols-4 gap-1 border-b border-[#2c2f33]/10 bg-[#2c2f33]/[0.03] px-2 py-1.5 text-[10.5px] font-semibold dark:border-white/10 dark:bg-white/[0.03]">
        {(
          [
            { id: 'unfold', label: 'Unfold', badge: pendingDilemmas.length || undefined },
            { id: 'spark', label: 'AI Spark' },
            { id: 'laws', label: 'Laws' },
            { id: 'tune', label: 'Tune' },
          ] as Array<{ id: DockTab; label: string; badge?: number }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center justify-center gap-1 rounded-lg py-1 transition ${
              tab === t.id
                ? 'bg-[#2c2f33] text-[#faf7f0] shadow-sm dark:bg-[#c99f57] dark:text-[#141210]'
                : 'text-[#555a5f] hover:bg-black/6 dark:text-slate-300 dark:hover:bg-white/10'
            }`}
          >
            <span>{t.label}</span>
            {t.badge ? (
              <span
                className={`rounded-full px-1 text-[9.5px] font-bold ${
                  tab === t.id
                    ? 'bg-amber-400 text-stone-950'
                    : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                }`}
              >
                {t.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-2.5 text-xs">
        {pauseReason && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
            <span>{pauseReason}</span>
            <button
              type="button"
              onClick={() => setPauseReason(null)}
              className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* ── TAB 1: UNFOLD (Dilemma + Living Feed) ── */}
        {tab === 'unfold' && (
          <>
            {activeDilemma ? (
              <div className="rounded-2xl border border-[#8c7042]/45 bg-[#fbf4e6]/90 p-3 shadow-sm dark:border-[#c99f57]/45 dark:bg-[#232018]/85">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-[#8c7042]/18 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#6e542a] dark:bg-[#c99f57]/22 dark:text-[#f0cf88]">
                      {activeDilemma.event.category}
                    </span>
                    <span className="font-mono-num text-[10px] text-[#6d6558] dark:text-slate-400">
                      Dilemma {Math.min(dilemmaIdx, pendingDilemmas.length - 1) + 1} of{' '}
                      {pendingDilemmas.length}
                    </span>
                  </div>
                  {pendingDilemmas.length > 1 && (
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setDilemmaIdx((i) => (i - 1 + pendingDilemmas.length) % pendingDilemmas.length)
                        }
                        className="rounded-md p-1 hover:bg-black/8 dark:hover:bg-white/10"
                        title="Previous dilemma"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDilemmaIdx((i) => (i + 1) % pendingDilemmas.length)}
                        className="rounded-md p-1 hover:bg-black/8 dark:hover:bg-white/10"
                        title="Next dilemma"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <h3 className="mt-1.5 font-display text-[13px] font-bold leading-snug text-[#1f2326] dark:text-slate-100">
                  {activeDilemma.event.title}
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[#4f5459] dark:text-slate-300">
                  {activeDilemma.event.summary}
                </p>

                <div className="mt-2.5 space-y-1.5">
                  <div className="text-[10px] font-medium text-[#6e6456] dark:text-slate-400">
                    Hover a choice to preview on the map · click to manifest
                  </div>
                  {activeDilemma.event.choices.map((ch) => {
                    const recipes = resolveChoiceManifest(
                      activeDilemma.event,
                      ch,
                      manifestRecipeOverrides
                    );
                    const chips = describeRecipes(recipes);
                    const isCustom = Boolean(manifestRecipeOverrides[ch.id]);
                    const isEditing = editingChoiceId === ch.id;

                    return (
                      <div key={ch.id} className="space-y-1">
                        <div className="group relative flex items-stretch gap-1">
                          <button
                            type="button"
                            onMouseEnter={() => handleHoverChoice(activeDilemma.event, ch)}
                            onFocus={() => handleHoverChoice(activeDilemma.event, ch)}
                            onMouseLeave={() => handleHoverChoice(activeDilemma.event, null)}
                            onBlur={() => handleHoverChoice(activeDilemma.event, null)}
                            onClick={() => {
                              onPreviewGhosts([]);
                              onResolveChoice(activeDilemma.event.id, ch.id, {
                                focus: currentFocus(),
                                faction: lw.faction,
                              });
                            }}
                            className="flex-1 rounded-xl border border-[#2c2f33]/16 bg-white/85 px-2.5 py-2 text-left transition hover:border-emerald-600 hover:bg-emerald-50/70 dark:border-slate-700 dark:bg-slate-900/75 dark:hover:border-emerald-400 dark:hover:bg-emerald-950/35"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[11.5px] font-semibold text-[#1f2326] dark:text-slate-100">
                                {ch.label}
                              </span>
                              {isCustom && (
                                <span className="rounded bg-violet-500/20 px-1 py-0.5 text-[9px] font-bold text-violet-700 dark:text-violet-300">
                                  edited
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[10.5px] leading-snug text-[#555a5f] dark:text-slate-300">
                              {ch.description}
                            </p>
                            {lw.autoManifest && chips.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {chips.map((c, i) => (
                                  <span
                                    key={i}
                                    className="rounded-md bg-emerald-600/14 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-800 dark:bg-emerald-400/18 dark:text-emerald-200"
                                  >
                                    {c}
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              isEditing
                                ? setEditingChoiceId(null)
                                : handleOpenChoiceEditor(activeDilemma.event, ch)
                            }
                            title="Inspect or edit what this choice manifests on the map"
                            className="flex shrink-0 items-center justify-center rounded-xl border border-[#2c2f33]/12 bg-white/60 px-1.5 text-[#5e6266] hover:border-[#8c7042] hover:text-[#212529] dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:text-slate-100"
                          >
                            <Code2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {isEditing && (
                          <div className="rounded-xl border border-[#8c7042]/35 bg-white/95 p-2 dark:border-slate-600 dark:bg-slate-950/90">
                            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-[#5a5f64] dark:text-slate-300">
                              <span>Choice Manifest Recipes (JSON)</span>
                              {isCustom && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSetChoiceOverride(ch.id, null);
                                    setEditingChoiceId(null);
                                  }}
                                  className="text-amber-700 hover:underline dark:text-amber-300"
                                >
                                  Reset built-in
                                </button>
                              )}
                            </div>
                            <textarea
                              rows={6}
                              value={choiceJsonDraft}
                              onChange={(e) => setChoiceJsonDraft(e.target.value)}
                              className="w-full rounded-lg border border-[#2c2f33]/18 bg-[#faf8f4] p-1.5 font-mono text-[10px] leading-snug text-[#1f2326] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            {choiceJsonError && (
                              <div className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">
                                {choiceJsonError}
                              </div>
                            )}
                            <div className="mt-1.5 flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingChoiceId(null)}
                                className="rounded-lg px-2 py-0.5 text-[10.5px] text-[#5e6266] hover:bg-black/6 dark:text-slate-400"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveChoiceRecipes(ch.id)}
                                className="rounded-lg bg-[#2c2f33] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                              >
                                Save Recipe
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-white/65 p-3 text-center dark:border-slate-700/70 dark:bg-slate-900/55">
                <div className="text-[11.5px] font-semibold text-[#2c2f33] dark:text-slate-100">
                  Calm waters for {factionName}
                </div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-[#5a5f64] dark:text-slate-400">
                  No pending dilemmas this season ({resolvedCount} resolved). Press{' '}
                  <strong>Next Season</strong> or <strong>Unfold</strong> to watch towns, roads,
                  and frontier works grow organically.
                </p>
                {onOpenPowersStudio && (
                  <button
                    type="button"
                    onClick={onOpenPowersStudio}
                    className="mt-2 inline-flex items-center gap-1 rounded-lg border border-[#8c7042]/35 px-2.5 py-1 text-[10.5px] font-semibold text-[#755a2e] hover:bg-[#8c7042]/10 dark:text-[#e6c580]"
                  >
                    <Compass className="h-3 w-3" />
                    <span>Browse all milestones & tech</span>
                  </button>
                )}
              </div>
            )}

            {/* Recent Unfolding Feed */}
            <div>
              <div className="mb-1.5 flex items-center justify-between px-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#6a6e72] dark:text-slate-400">
                  Recently Appeared on Map
                </span>
                <span className="font-mono-num text-[10px] text-[#7a7e82] dark:text-slate-500">
                  {manifestLog.length} log{manifestLog.length === 1 ? '' : 's'}
                </span>
              </div>

              {manifestLog.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#2c2f33]/16 px-3 py-2.5 text-[10.5px] text-[#666a6e] dark:border-slate-700 dark:text-slate-400">
                  Nothing manifested yet. Make a choice above, press <strong>Next Season</strong>,
                  or sketch an idea in <strong>AI Spark</strong> — new sites will bloom onto the
                  map with a green ripple.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {manifestLog.slice(0, 8).map((entry) => {
                    const badge = SOURCE_BADGE[entry.source] || SOURCE_BADGE.manual;
                    const isOpen = expandedLogId === entry.id;
                    const first = entry.items[0];
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl border border-[#2c2f33]/12 bg-white/75 p-2 transition hover:border-[#8c7042]/45 dark:border-slate-700/70 dark:bg-slate-900/65"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedLogId(isOpen ? null : entry.id);
                              if (first) onFlyTo(first.lon, first.lat, 6.2);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1">
                              <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${badge.cls}`}>
                                {badge.label}
                              </span>
                              <span className="font-mono-num text-[9.5px] text-[#6d7175] dark:text-slate-400">
                                {entry.season} Y{entry.year}
                              </span>
                              <span className="text-[9.5px] text-emerald-700 dark:text-emerald-300">
                                +{entry.items.length}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] font-semibold text-[#1f2326] dark:text-slate-100">
                              {entry.sourceLabel}
                            </div>
                            <div className="truncate text-[10px] text-[#5e6266] dark:text-slate-400">
                              {entry.items.map((it) => it.label).join(' · ')}
                            </div>
                          </button>
                          {first && (
                            <button
                              type="button"
                              onClick={() => onFlyTo(first.lon, first.lat, 6.5)}
                              title="Fly map to location"
                              className="shrink-0 rounded-lg p-1 text-[#6d7175] hover:bg-black/6 hover:text-emerald-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-emerald-300"
                            >
                              <MapPin className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {isOpen && (
                          <div className="mt-1.5 space-y-1 border-t border-[#2c2f33]/10 pt-1.5 dark:border-white/10">
                            {entry.items.map((it) => (
                              <button
                                key={it.id}
                                type="button"
                                onClick={() => onFlyTo(it.lon, it.lat, 7)}
                                className="block w-full rounded-lg bg-[#2c2f33]/[0.04] px-2 py-1 text-left hover:bg-emerald-500/12 dark:bg-white/[0.04] dark:hover:bg-emerald-500/18"
                              >
                                <div className="flex items-center justify-between text-[10.5px] font-semibold text-[#212529] dark:text-slate-100">
                                  <span>✦ {it.label}</span>
                                  <span className="text-[9px] uppercase text-[#6d7175] dark:text-slate-400">
                                    {it.kind}
                                  </span>
                                </div>
                                <div className="text-[9.5px] text-[#5a5f64] dark:text-slate-400">
                                  {it.why}
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── TAB 2: AI SPARK (AI or Local Idea -> Open Recipes -> Terrain-Aware Siting) ── */}
        {tab === 'spark' && (
          <div className="space-y-2.5">
            <div className="rounded-xl border border-[#8c7042]/28 bg-[#faf4e8]/80 px-2.5 py-2 text-[10.5px] leading-relaxed text-[#4f483d] dark:border-[#c99f57]/30 dark:bg-[#232018]/75 dark:text-slate-300">
              <strong className="text-[#2c2f33] dark:text-slate-100">Recipes, never raw guesswork:</strong>{' '}
              describe what you imagine — AI (or the built-in offline director) writes open{' '}
              <code className="rounded bg-black/8 px-1 dark:bg-white/10">ManifestRecipe</code>{' '}
              items and the terrain engine sites them cleanly on land, coast, or corridors.
            </div>

            <textarea
              rows={2}
              value={sparkIdea}
              onChange={(e) => setSparkIdea(e.target.value)}
              placeholder="e.g. Build two coastal radar masts, a fishing cove, and a rail spur inland…"
              className="w-full rounded-xl border border-[#2c2f33]/18 bg-white/90 px-2.5 py-2 text-[11.5px] text-[#1f2326] placeholder:text-[#868a8e] focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            <div className="flex flex-wrap gap-1">
              {IDEA_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSparkIdea(p)}
                  className="rounded-lg border border-[#2c2f33]/12 bg-white/65 px-2 py-0.5 text-[9.5px] text-[#4f5459] hover:border-[#8c7042] hover:text-[#1f2326] dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              {aiAvailable && (
                <button
                  type="button"
                  disabled={sparkLoading}
                  onClick={() => void handleRunAiSpark()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:bg-violet-700 disabled:opacity-50 dark:bg-violet-500 dark:hover:bg-violet-400"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>{sparkLoading ? 'Thinking…' : 'Ask AI'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={sparkLoading}
                onClick={handleRunLocalSketch}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  aiAvailable
                    ? 'border border-[#2c2f33]/16 bg-white/80 text-[#2c2f33] hover:border-[#8c7042] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    : 'bg-[#2c2f33] text-[#faf7f0] hover:bg-[#1c1e21] dark:bg-[#c99f57] dark:text-[#141210]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{aiAvailable ? 'Sketch Offline' : 'Sketch & Preview'}</span>
              </button>
            </div>

            {!aiAvailable && (
              <div className="text-[10px] text-[#6d7175] dark:text-slate-400">
                Offline director active (no AI key needed). Connect an AI key in the Hub or Map
                Chat to also unlock LLM-written seasonal recipes.
              </div>
            )}

            {sparkError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] text-rose-700 dark:text-rose-300">
                {sparkError}
              </div>
            )}

            {sparkRecipes && sparkPlan && (
              <div className="rounded-2xl border border-amber-500/45 bg-amber-500/[0.08] p-2.5 dark:border-amber-400/40 dark:bg-amber-950/25">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                    Preview on Map ({sparkPlan.items.length} sited)
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSparkSeedOffset((n) => n + 1)}
                      title="Try alternative terrain siting"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-600/30 bg-white/75 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 dark:bg-slate-900/70 dark:text-amber-200"
                    >
                      <Shuffle className="h-3 w-3" />
                      <span>Reseed</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSparkJsonOpen((v) => !v)}
                      title="Inspect or edit recipes JSON"
                      className="rounded-lg border border-amber-600/30 bg-white/75 p-1 text-amber-900 hover:bg-amber-100 dark:bg-slate-900/70 dark:text-amber-200"
                    >
                      <Code2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 space-y-1">
                  {sparkPlan.items.map((it, idx) => (
                    <button
                      key={`${it.recipeId}-${idx}`}
                      type="button"
                      onClick={() => onFlyTo(it.lon, it.lat, 6.6)}
                      className="block w-full rounded-lg bg-white/80 px-2 py-1 text-left hover:bg-white dark:bg-slate-900/75 dark:hover:bg-slate-900"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[#1f2326] dark:text-slate-100">
                        <span>? {it.label}</span>
                        <span className="text-[9px] uppercase text-[#6d7175] dark:text-slate-400">
                          {it.kind}
                        </span>
                      </div>
                      <div className="text-[9.5px] text-[#555a5f] dark:text-slate-400">{it.why}</div>
                    </button>
                  ))}
                  {sparkPlan.items.length === 0 && (
                    <div className="text-[10.5px] text-[#6d7175] dark:text-slate-400">
                      No clear spot found in this view — try switching to <strong>Realm</strong> or
                      reseed.
                    </div>
                  )}
                </div>

                {sparkJsonOpen && (
                  <div className="mt-2 space-y-1">
                    <textarea
                      rows={6}
                      value={sparkJsonDraft}
                      onChange={(e) => setSparkJsonDraft(e.target.value)}
                      className="w-full rounded-lg border border-[#2c2f33]/18 bg-white p-1.5 font-mono text-[10px] text-[#1f2326] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(sparkJsonDraft);
                          if (!Array.isArray(parsed)) throw new Error('Expected JSON array');
                          setSparkRecipes(parsed as ManifestRecipe[]);
                          setSparkError(null);
                        } catch (e) {
                          setSparkError(e instanceof Error ? e.message : 'Invalid JSON');
                        }
                      }}
                      className="rounded-lg bg-[#2c2f33] px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-[#c99f57] dark:text-slate-950"
                    >
                      Apply JSON to Preview
                    </button>
                  </div>
                )}

                <div className="mt-2.5 flex gap-1.5">
                  <button
                    type="button"
                    disabled={sparkPlan.items.length === 0}
                    onClick={handleCommitSpark}
                    className="flex-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40 dark:bg-emerald-500 dark:text-slate-950"
                  >
                    Grow on Map
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSparkRecipes(null);
                      onPreviewGhosts([]);
                    }}
                    className="rounded-xl border border-[#2c2f33]/16 px-2.5 py-1.5 text-[11px] text-[#555a5f] hover:bg-black/6 dark:border-slate-700 dark:text-slate-300"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 3: LAWS (Open, editable Living Growth Laws) ── */}
        {tab === 'laws' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-[#5a5f64] dark:text-slate-400">
                Open seasonal rules — toggle, weight, edit, or trigger any law.
              </span>
              <button
                type="button"
                onClick={() => setCreatingLaw((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#2c2f33] px-2 py-1 text-[10px] font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
              >
                <Plus className="h-3 w-3" />
                <span>New Law</span>
              </button>
            </div>

            {creatingLaw && (
              <form
                onSubmit={handleCreateCustomLaw}
                className="space-y-2 rounded-xl border border-[#8c7042]/40 bg-[#fbf4e6]/85 p-2.5 dark:border-[#c99f57]/40 dark:bg-[#232018]/85"
              >
                <div className="text-[10.5px] font-bold">Author a Growth Law</div>
                <input
                  type="text"
                  required
                  value={newLawLabel}
                  onChange={(e) => setNewLawLabel(e.target.value)}
                  placeholder="e.g. Mountain Signal Post"
                  className="w-full rounded-lg border border-[#2c2f33]/18 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={newLawEntity}
                    onChange={(e) => {
                      const next = e.target.value as 'node' | 'line' | 'unit' | 'zone';
                      setNewLawEntity(next);
                      setNewLawCategory(
                        next === 'node'
                          ? 'place'
                          : next === 'line'
                            ? 'route'
                            : next === 'unit'
                              ? 'inf'
                              : 'agri'
                      );
                    }}
                    className="rounded-lg border border-[#2c2f33]/18 bg-white px-2 py-1 text-[10.5px] dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="node">Node / Site</option>
                    <option value="line">Road / Rail Line</option>
                    <option value="unit">Military Unit</option>
                    <option value="zone">Region / Zone</option>
                  </select>
                  <select
                    value={newLawCategory}
                    onChange={(e) => setNewLawCategory(e.target.value)}
                    className="rounded-lg border border-[#2c2f33]/18 bg-white px-2 py-1 text-[10.5px] dark:border-slate-700 dark:bg-slate-900"
                  >
                    {(newLawEntity === 'node'
                      ? NODE_CATS
                      : newLawEntity === 'line'
                        ? LINE_CATS
                        : newLawEntity === 'unit'
                          ? UNIT_TYPES
                          : ZONE_CATS
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={newLawEntity === 'line' ? 'between_friendly' : newLawAnchor}
                    disabled={newLawEntity === 'line'}
                    onChange={(e) => setNewLawAnchor(e.target.value as ManifestSiteAnchor)}
                    className="rounded-lg border border-[#2c2f33]/18 bg-white px-2 py-1 text-[10.5px] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {ANCHORS.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center justify-between rounded-lg border border-[#2c2f33]/18 bg-white px-2 py-1 text-[10.5px] dark:border-slate-700 dark:bg-slate-900">
                    <span>Weight</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={newLawWeight}
                      onChange={(e) => setNewLawWeight(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                      className="w-10 bg-transparent text-right font-mono-num font-bold focus:outline-none"
                    />
                  </label>
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreatingLaw(false)}
                    className="rounded-lg px-2 py-0.5 text-[10.5px] text-[#5e6266]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-600 px-2.5 py-0.5 text-[10.5px] font-semibold text-white"
                  >
                    Add Law
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-1.5">
              {effectiveLaws.map((law) => {
                const eligible = eligibleLawIds.has(law.id);
                const isEdited = customLawIds.has(law.id);
                const isBuiltin = builtinLawIds.has(law.id);
                const isOpen = editingLawId === law.id;

                return (
                  <div
                    key={law.id}
                    className={`rounded-xl border p-2 transition ${
                      law.enabled
                        ? 'border-[#2c2f33]/14 bg-white/80 dark:border-slate-700/75 dark:bg-slate-900/70'
                        : 'border-[#2c2f33]/10 bg-white/40 opacity-60 dark:border-slate-800 dark:bg-slate-900/35'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                        <input
                          type="checkbox"
                          checked={law.enabled}
                          onChange={(e) => onUpsertGrowthLaw({ ...law, enabled: e.target.checked })}
                          className="mt-0.5 h-3.5 w-3.5 accent-emerald-600"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[11px] font-semibold text-[#1f2326] dark:text-slate-100">
                              {law.label}
                            </span>
                            <span
                              className={`rounded px-1 py-0.5 text-[8.5px] font-bold uppercase ${
                                eligible
                                  ? 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-stone-500/15 text-[#666a6e] dark:text-slate-400'
                              }`}
                            >
                              {eligible ? 'Active' : 'Gated'}
                            </span>
                            {isEdited && (
                              <span className="rounded bg-violet-500/18 px-1 py-0.5 text-[8.5px] font-bold text-violet-700 dark:text-violet-300">
                                {isBuiltin ? 'edited' : 'custom'}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[10px] leading-snug text-[#5a5f64] dark:text-slate-400">
                            {law.description}
                          </div>
                        </div>
                      </label>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onManifestRecipes([law.recipe], `Law: ${law.label}`, {
                              source: 'pulse',
                              focus: currentFocus(),
                              faction: lw.faction,
                            })
                          }
                          title="Trigger this growth law onto the map right now"
                          className="rounded-lg bg-emerald-600/14 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-800 hover:bg-emerald-600/24 dark:bg-emerald-400/18 dark:text-emerald-200"
                        >
                          Grow
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLawId(isOpen ? null : law.id)}
                          title="Edit this growth law"
                          className="rounded-lg p-1 text-[#5e6266] hover:bg-black/6 dark:text-slate-400 dark:hover:bg-white/10"
                        >
                          <Sliders className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="mt-2 space-y-1.5 border-t border-[#2c2f33]/10 pt-2 text-[10.5px] dark:border-white/10">
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9.5px] text-[#6a6e72] dark:text-slate-400">
                              Weight (likelihood)
                            </span>
                            <input
                              type="range"
                              min={1}
                              max={5}
                              value={law.weight}
                              onChange={(e) =>
                                onUpsertGrowthLaw({ ...law, weight: Number(e.target.value) })
                              }
                              className="accent-emerald-600"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9.5px] text-[#6a6e72] dark:text-slate-400">
                              Siting Anchor
                            </span>
                            <select
                              value={law.recipe.siting.anchor}
                              onChange={(e) =>
                                onUpsertGrowthLaw({
                                  ...law,
                                  recipe: {
                                    ...law.recipe,
                                    siting: {
                                      ...law.recipe.siting,
                                      anchor: e.target.value as ManifestSiteAnchor,
                                    },
                                  },
                                })
                              }
                              className="rounded-md border border-[#2c2f33]/16 bg-white px-1.5 py-0.5 text-[10px] dark:border-slate-700 dark:bg-slate-900"
                            >
                              {ANCHORS.map((a) => (
                                <option key={a.value} value={a.value}>
                                  {a.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9.5px] text-[#6a6e72] dark:text-slate-400">Count</span>
                            <input
                              type="number"
                              min={1}
                              max={3}
                              value={law.recipe.count}
                              onChange={(e) =>
                                onUpsertGrowthLaw({
                                  ...law,
                                  recipe: {
                                    ...law.recipe,
                                    count: Math.max(1, Math.min(3, Number(e.target.value) || 1)),
                                  },
                                })
                              }
                              className="rounded-md border border-[#2c2f33]/16 bg-white px-1.5 py-0.5 font-mono-num text-[10px] dark:border-slate-700 dark:bg-slate-900"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9.5px] text-[#6a6e72] dark:text-slate-400">Min km</span>
                            <input
                              type="number"
                              min={0}
                              max={400}
                              value={law.recipe.siting.minKm ?? 15}
                              onChange={(e) =>
                                onUpsertGrowthLaw({
                                  ...law,
                                  recipe: {
                                    ...law.recipe,
                                    siting: { ...law.recipe.siting, minKm: Number(e.target.value) || 0 },
                                  },
                                })
                              }
                              className="rounded-md border border-[#2c2f33]/16 bg-white px-1.5 py-0.5 font-mono-num text-[10px] dark:border-slate-700 dark:bg-slate-900"
                            />
                          </label>
                          <label className="flex flex-col gap-0.5">
                            <span className="text-[9.5px] text-[#6a6e72] dark:text-slate-400">Max km</span>
                            <input
                              type="number"
                              min={10}
                              max={500}
                              value={law.recipe.siting.maxKm ?? 100}
                              onChange={(e) =>
                                onUpsertGrowthLaw({
                                  ...law,
                                  recipe: {
                                    ...law.recipe,
                                    siting: { ...law.recipe.siting, maxKm: Number(e.target.value) || 50 },
                                  },
                                })
                              }
                              className="rounded-md border border-[#2c2f33]/16 bg-white px-1.5 py-0.5 font-mono-num text-[10px] dark:border-slate-700 dark:bg-slate-900"
                            />
                          </label>
                        </div>

                        <div className="flex items-center justify-between pt-0.5">
                          <span className="text-[9.5px] text-[#6d7175] dark:text-slate-400">
                            {describeRecipes([law.recipe]).join(', ')}
                          </span>
                          {isEdited && (
                            <button
                              type="button"
                              onClick={() => onResetGrowthLaw(law.id)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 hover:underline dark:text-amber-300"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>{isBuiltin ? 'Reset' : 'Remove'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── TAB 4: TUNE (Living World Settings) ── */}
        {tab === 'tune' && (
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#6a6e72] dark:text-slate-400">
                Organic Growth per Season
              </div>
              <div className="grid grid-cols-4 gap-1">
                {PACE_LABELS.map((p) => (
                  <button
                    key={p.val}
                    type="button"
                    onClick={() => onUpdateLivingWorld({ pulseIntensity: p.val })}
                    className={`rounded-lg border py-1 text-[10.5px] font-semibold transition ${
                      lw.pulseIntensity === p.val
                        ? 'border-emerald-600 bg-emerald-600/16 text-emerald-900 dark:border-emerald-400 dark:bg-emerald-400/20 dark:text-emerald-200'
                        : 'border-[#2c2f33]/14 bg-white/65 text-[#555a5f] dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#6a6e72] dark:text-slate-400">
                Auto-Unfold Tempo
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[6, 10, 18, 30].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setTempoSec(sec)}
                    className={`rounded-lg border py-1 font-mono-num text-[10.5px] font-semibold transition ${
                      tempoSec === sec
                        ? 'border-[#8c7042] bg-[#8c7042]/18 text-[#694f26] dark:border-[#d4a962] dark:bg-[#d4a962]/20 dark:text-[#f0cf88]'
                        : 'border-[#2c2f33]/14 bg-white/65 text-[#555a5f] dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[#2c2f33]/12 bg-white/70 p-2.5 dark:border-slate-700/75 dark:bg-slate-900/65">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px]">
                <span>Decisions appear on map automatically</span>
                <input
                  type="checkbox"
                  checked={lw.autoManifest}
                  onChange={(e) => onUpdateLivingWorld({ autoManifest: e.target.checked })}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px]">
                <span>Finished builds rise on map automatically</span>
                <input
                  type="checkbox"
                  checked={lw.autoCommitBuilds}
                  onChange={(e) => onUpdateLivingWorld({ autoCommitBuilds: e.target.checked })}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px]">
                <span>Glide camera to newly manifested sites</span>
                <input
                  type="checkbox"
                  checked={autoFollow}
                  onChange={(e) => onChangeAutoFollow(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px]">
                <span>Prefer growing where I am looking</span>
                <input
                  type="checkbox"
                  checked={focusView}
                  onChange={(e) => setFocusView(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-600"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#2c2f33]/12 bg-white/70 px-2.5 py-2 dark:border-slate-700/75 dark:bg-slate-900/65">
              <div>
                <div className="text-[10.5px] font-semibold">Deterministic Siting Seed</div>
                <div className="font-mono-num text-[10px] text-[#6a6e72] dark:text-slate-400">
                  Seed #{lw.seed} · {lw.tickCount} season{lw.tickCount === 1 ? '' : 's'} elapsed
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateLivingWorld({ seed: Math.floor(Math.random() * 9000) + 100 })}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 px-2 py-1 text-[10.5px] font-semibold hover:bg-black/6 dark:border-slate-700 dark:hover:bg-white/10"
              >
                <Shuffle className="h-3 w-3" />
                <span>Reroll</span>
              </button>
            </div>

            {overrideKeys.length > 0 && (
              <div className="rounded-xl border border-[#2c2f33]/12 bg-white/70 p-2.5 dark:border-slate-700/75 dark:bg-slate-900/65">
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#6a6e72] dark:text-slate-400">
                  Customized Choice Recipes ({overrideKeys.length})
                </div>
                <div className="space-y-1">
                  {overrideKeys.map((cid) => (
                    <div key={cid} className="flex items-center justify-between text-[10.5px]">
                      <code className="truncate">{cid}</code>
                      <button
                        type="button"
                        onClick={() => onSetChoiceOverride(cid, null)}
                        className="text-amber-700 hover:underline dark:text-amber-300"
                      >
                        Reset
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
