import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mergeAges110to155IntoArrays } from '../data/ages110to155';
import { applyPendingMarkerAddons } from '../data/markerAddons';
import { buildBlankWorld, buildDefaultCatalog, buildSeedWorld } from '../data/seedWorld';
import {
  applyAtlasCommand,
  buildFrontSummaries,
  buildQueryRegionResult,
  describeCommand,
  type AtlasControllerAPI,
} from '../engine/commandBus';
import {
  cloneSafe,
  pruneDeletedEntityRefs,
  pruneDeletedScenarioRefs,
  repairAgeIntegrity,
} from '../engine/invariants';
import {
  ensureCanonicalIds,
  linkCoLocatedStack,
  mergeDuplicateEntities,
  propagateEntityAcrossAges,
} from '../engine/identity';
import { autoWireRelations } from '../engine/graph';
import {
  advanceStrategyTurn,
  BUILTIN_PROGRESSION_EVENTS,
  createBuildOrder,
  ensureAgeStrategy,
  getTechNode,
  materializeBuildOrder,
  startResearchProject,
  unlockFactionTech,
} from '../engine/strategy';
import {
  DEFAULT_RULEBOOK_CONFIG,
  resolveEffectiveRulebook,
} from '../engine/registry';
import { sweepExpiredMemories } from '../engine/knowledgeIO';
import {
  applyManifestPlan,
  choiceManifestSeed,
  getEffectiveGrowthLaws,
  hashSeed,
  nextSeason,
  planLivingWorldPulse,
  planManifestation,
  resolveChoiceManifest,
  resolveLivingWorld,
  summarizeSeason,
  type ManifestFocus,
} from '../engine/worldManifest';
import { DEFAULT_GROWTH_CONFIG, projectAgeAtTurn } from '../engine/math';
import {
  buildLocalPlanFromTemplate,
  templateForNodeCategory,
} from '../engine/localPlans';
import {
  applyStageMergeToWorld,
  type MergeOptions,
  type MergePreview,
  type MergeWorldExtras,
} from '../engine/merge';
import { createStarterScenarios } from '../engine/scenarios';
import {
  deleteWorldFromDb,
  getActiveProjectId,
  listWorldProjects,
  loadWorldFromDb,
  readLegacyLocalStorageWorld,
  saveWorldToDb,
  setActiveProjectId,
} from '../engine/storage';
import {
  applyTerrainBrushToPatch,
  type TerrainBrushKind,
} from '../engine/terrainPainter';
import {
  advanceLivingOrganismTick,
  applyDirectiveToGrowthLaws,
  createInitialLivingOrganismState,
  resolveLivingSituationChoice,
} from '../engine/livingOrganism';
import { buildCoupledFrontFromArc } from '../engine/topology';
import type {
  AgeEra,
  AgeGrowthConfig,
  AgeTurnDelta,
  AtlasCommand,
  CatalogItem,
  ChatModeDefinition,
  ChatStylePrefs,
  ChatThreadRecord,
  CommandLogEntry,
  CoupledFront,
  CustomLayerPreset,
  CustomTechBlueprint,
  EntityGroup,
  EntityRef,
  FactionId,
  GraphEdge,
  GroupKind,
  LayerKey,
  LibraryDocument,
  LivingDirectiveId,
  LivingGrowthLaw,
  LivingOrganismState,
  LivingSituation,
  LivingWorldSettings,
  LocalPlan,
  LocalPlanFeature,
  LonLat,
  ManifestLogEntry,
  ManifestLogItem,
  ManifestRecipe,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  NodeCategory,
  PendingProposal,
  PowerEntry,
  RegionEntry,
  RelationType,
  StrategicBuildOrder,
  TerrainArtPatch,
  TimelineEvent,
  WargameScenario,
  WorldMemoryEntry,
  WorldMeta,
  WorldProgressionEvent,
  WorldProjectSummary,
  WorldRulebookConfig,
  WorldSnapshot,
  WorldState,
} from '../types/world';
import { makeId } from '../utils/geo';

const MAX_HISTORY = 40;

export type AgeCarryMode = 'blank' | 'persistent' | 'full';

function stripSnapshots(w: WorldState): Omit<WorldState, 'snapshots'> {
  const { snapshots: _s, ...rest } = w;
  return rest;
}

function deepClone<T>(val: T): T {
  return cloneSafe(val);
}

function normalizeAge(raw: Partial<AgeEra>, fallbackYear = 124): AgeEra {
  const year = raw.meta?.year ?? fallbackYear;
  return {
    id: raw.id || makeId('age'),
    name: raw.name || `Year ${year}`,
    eraLabel: raw.eraLabel || `Y${year} · ${raw.meta?.season || 'spring'}`,
    summary: raw.summary || '',
    meta: {
      title: raw.meta?.title || 'World Atlas',
      turnLabel: raw.meta?.turnLabel || `Year ${year}`,
      year,
      season: raw.meta?.season || 'spring',
      scripTrust: raw.meta?.scripTrust ?? 6,
      notes: raw.meta?.notes || '',
    },
    growth: {
      ...DEFAULT_GROWTH_CONFIG,
      anchorYear: raw.growth?.anchorYear ?? year,
      ...(raw.growth || {}),
    },
    turns: Array.isArray(raw.turns) ? raw.turns : [],
    activeTurnIndex: typeof raw.activeTurnIndex === 'number' ? raw.activeTurnIndex : 0,
    units: Array.isArray(raw.units) ? raw.units : [],
    nodes: Array.isArray(raw.nodes) ? raw.nodes : [],
    lines: Array.isArray(raw.lines) ? raw.lines : [],
    zones: Array.isArray(raw.zones) ? raw.zones : [],
    groups: Array.isArray(raw.groups) ? raw.groups : [],
    edges: Array.isArray(raw.edges) ? raw.edges : [],
    coupledFronts: Array.isArray(raw.coupledFronts) ? raw.coupledFronts : [],
    powers: Array.isArray(raw.powers) ? raw.powers : [],
    regions: Array.isArray(raw.regions) ? raw.regions : [],
  };
}

function normalizeWorld(raw: Partial<WorldState>): WorldState {
  const seed = buildSeedWorld();
  const dismissed = raw.dismissedSeedIds || {};
  const dismissedAges = new Set(dismissed.ages || []);
  const dismissedTimeline = new Set(dismissed.timeline || []);
  const dismissedScenarios = new Set(dismissed.scenarios || []);
  const dismissedPlans = new Set(dismissed.localPlans || []);

  const baseAges =
    Array.isArray(raw.ages) && raw.ages.length > 0
      ? raw.ages.map((a) => normalizeAge(a))
      : seed.ages;

  const isThraceWorld = (raw.baseMap?.preset ?? 'thrace_med') === 'thrace_med';
  const iter2Seed = seed.ages.find((a) => a.id === 'age-y124-iter2');
  let ages = baseAges;
  // Never silently overwrite an existing age-y124-iter2 if the user edited its notes,
  // and never re-insert it if the user explicitly deleted it.
  if (isThraceWorld && iter2Seed) {
    const existingIter2 = baseAges.find((a) => a.id === 'age-y124-iter2');
    if (!existingIter2 && !dismissedAges.has('age-y124-iter2')) {
      ages = [iter2Seed, ...baseAges];
    }
  }

  const activeAgeId = ages.some((a) => a.id === raw.activeAgeId) ? raw.activeAgeId! : ages[0].id;
  const starterScenarios = isThraceWorld
    ? createStarterScenarios(activeAgeId).filter((s) => !dismissedScenarios.has(s.id))
    : [];
  const rawScenarios = Array.isArray(raw.scenarios) ? raw.scenarios : [];
  const existingScenIds = new Set(rawScenarios.map((s) => s.id));
  const scenarios =
    rawScenarios.length > 0
      ? [
          ...rawScenarios,
          ...starterScenarios.filter((s) => !existingScenIds.has(s.id)),
        ]
      : starterScenarios;

  const filteredSeedPlans: Record<string, LocalPlan> = {};
  if (isThraceWorld) {
    for (const [k, v] of Object.entries(seed.localPlans)) {
      if (!dismissedPlans.has(k)) filteredSeedPlans[k] = v;
    }
  }
  const mergedLocalPlans: Record<string, LocalPlan> = {
    ...filteredSeedPlans,
    ...(raw.localPlans || {}),
  };

  const rawTimeline = Array.isArray(raw.timeline) ? raw.timeline : seed.timeline;
  const existingTlIds = new Set(rawTimeline.map((t) => t.id));
  let mergedTimeline = isThraceWorld
    ? [
        ...rawTimeline,
        ...seed.timeline.filter((t) => !existingTlIds.has(t.id) && !dismissedTimeline.has(t.id)),
      ].sort((a, b) => a.year - b.year)
    : rawTimeline;

  let mergedAges = ages;
  let mergedScenarios = scenarios;
  let appliedAddonIds = Array.isArray(raw.appliedAddonIds) ? raw.appliedAddonIds : [];
  if (isThraceWorld) {
    const packMerged = mergeAges110to155IntoArrays({
      ages: mergedAges,
      timeline: mergedTimeline,
      scenarios: mergedScenarios,
      dismissed,
    });
    mergedAges = packMerged.ages;
    mergedTimeline = packMerged.timeline;
    mergedScenarios = packMerged.scenarios;

    const addonRes = applyPendingMarkerAddons(mergedAges, appliedAddonIds);
    mergedAges = addonRes.ages;
    appliedAddonIds = addonRes.appliedAddonIds;
  }

  return {
    id: raw.id || makeId('world'),
    version: 8,
    title: raw.title || seed.title,
    description: raw.description ?? seed.description,
    updatedAt: raw.updatedAt || new Date().toISOString(),
    baseMap: raw.baseMap || { preset: 'thrace_med' },
    activeAgeId,
    ages: mergedAges,
    catalog: Array.isArray(raw.catalog) ? raw.catalog : seed.catalog,
    localPlans: mergedLocalPlans,
    timeline: mergedTimeline,
    snapshots: Array.isArray(raw.snapshots) ? raw.snapshots : [],
    proposals: Array.isArray(raw.proposals) ? raw.proposals : [],
    scenarios: mergedScenarios,
    libraryDocs: Array.isArray(raw.libraryDocs) ? raw.libraryDocs : [],
    terrainPatches: Array.isArray(raw.terrainPatches) ? raw.terrainPatches : [],
    rulebook: raw.rulebook ? resolveEffectiveRulebook(raw.rulebook) : undefined,
    customTechs: Array.isArray(raw.customTechs) ? raw.customTechs : [],
    progressionEvents: Array.isArray(raw.progressionEvents) ? raw.progressionEvents : [],
    worldVars:
      raw.worldVars && typeof raw.worldVars === 'object' && !Array.isArray(raw.worldVars)
        ? raw.worldVars
        : {},
    chatThreads: Array.isArray(raw.chatThreads) ? raw.chatThreads : [],
    chatCustomInstructions:
      typeof raw.chatCustomInstructions === 'string' ? raw.chatCustomInstructions : '',
    chatStylePrefs:
      raw.chatStylePrefs && typeof raw.chatStylePrefs === 'object'
        ? {
            freeform: Boolean(raw.chatStylePrefs.freeform),
            verbosity:
              raw.chatStylePrefs.verbosity === 'concise' ||
              raw.chatStylePrefs.verbosity === 'deep'
                ? raw.chatStylePrefs.verbosity
                : 'balanced',
            includeGroundRules:
              typeof raw.chatStylePrefs.includeGroundRules === 'boolean'
                ? raw.chatStylePrefs.includeGroundRules
                : true,
          }
        : undefined,
    customChatModes: Array.isArray(raw.customChatModes) ? raw.customChatModes : [],
    memoryEntries: Array.isArray(raw.memoryEntries) ? raw.memoryEntries : [],
    manifestLog: Array.isArray(raw.manifestLog) ? raw.manifestLog : [],
    manifestRecipeOverrides:
      raw.manifestRecipeOverrides && typeof raw.manifestRecipeOverrides === 'object'
        ? raw.manifestRecipeOverrides
        : {},
    growthLaws: Array.isArray(raw.growthLaws) ? raw.growthLaws : [],
    livingWorld: resolveLivingWorld(raw.livingWorld),
    livingOrganism:
      raw.livingOrganism && typeof raw.livingOrganism === 'object' && Array.isArray((raw.livingOrganism as LivingOrganismState).situations)
        ? (raw.livingOrganism as LivingOrganismState)
        : undefined,
    customLayerPresets: Array.isArray(raw.customLayerPresets) ? raw.customLayerPresets : [],
    appliedAddonIds,
    dismissedSeedIds: dismissed,
  };
}

function migrateLegacyRecord(raw: Record<string, unknown>): WorldState {
  if (Array.isArray(raw.ages) && raw.ages.length > 0) {
    return normalizeWorld({
      ...(raw as Partial<WorldState>),
      id: (raw.id as string) || 'world-thrace-124',
    });
  }
  const seed = buildSeedWorld();
  const baseAge = seed.ages[0];
  const meta = (raw.meta as WorldMeta) || baseAge.meta;
  const migratedAge = normalizeAge({
    ...baseAge,
    name: `${meta.season} · Year ${meta.year}`,
    eraLabel: meta.turnLabel || baseAge.eraLabel,
    meta,
    units: Array.isArray(raw.units) ? (raw.units as MilitaryUnit[]) : baseAge.units,
    nodes: Array.isArray(raw.nodes) ? (raw.nodes as MapNode[]) : baseAge.nodes,
    lines: Array.isArray(raw.lines) ? (raw.lines as MapLine[]) : baseAge.lines,
    zones: Array.isArray(raw.zones) ? (raw.zones as MapZone[]) : baseAge.zones,
    powers: Array.isArray(raw.powers) ? (raw.powers as PowerEntry[]) : baseAge.powers,
    regions: Array.isArray(raw.regions) ? (raw.regions as RegionEntry[]) : baseAge.regions,
  });
  return {
    ...seed,
    title: meta.title || 'Thrace — World Atlas',
    activeAgeId: migratedAge.id,
    ages: [migratedAge],
    localPlans: (raw.localPlans as Record<string, LocalPlan>) || seed.localPlans,
    timeline: Array.isArray(raw.timeline) ? (raw.timeline as TimelineEvent[]) : seed.timeline,
  };
}

declare global {
  interface Window {
    __ATLAS_API__?: AtlasControllerAPI;
  }
}

export function useWorldStore(
  onNotify?: (message: string) => void,
  onApiFlyTo?: (lon: number, lat: number, zoom: number) => void
) {
  const [world, setWorld] = useState<WorldState>(() => buildSeedWorld());
  const [projects, setProjects] = useState<WorldProjectSummary[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [commandLog, setCommandLog] = useState<CommandLogEntry[]>([]);
  const [apiAutoCommit, setApiAutoCommit] = useState(false);

  const worldRef = useRef(world);
  worldRef.current = world;

  const rawActiveAge: AgeEra = useMemo(
    () => world.ages.find((a) => a.id === world.activeAgeId) || world.ages[0],
    [world.ages, world.activeAgeId]
  );

  // Active Age projected at the currently selected short-range Turn!
  const activeAge: AgeEra = useMemo(() => projectAgeAtTurn(rawActiveAge), [rawActiveAge]);

  const appendLog = useCallback(
    (source: 'user' | 'api' | 'proposal', type: string, summary: string) => {
      setCommandLog((prev) => [
        {
          id: makeId('log'),
          timestamp: new Date().toLocaleTimeString(),
          source,
          type,
          summary,
        },
        ...prev.slice(0, 49),
      ]);
    },
    []
  );

  const refreshProjectList = useCallback(async () => {
    const list = await listWorldProjects();
    setProjects(list);
  }, []);

  // Hydrate from IndexedDB on boot (with automatic legacy localStorage migration)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const existingList = await listWorldProjects();
      const wantedId = getActiveProjectId();
      let loaded: WorldState | null = null;

      if (wantedId) {
        loaded = await loadWorldFromDb(wantedId);
      }
      if (!loaded && existingList.length > 0) {
        loaded = await loadWorldFromDb(existingList[0].id);
      }
      if (!loaded) {
        const legacy = readLegacyLocalStorageWorld();
        loaded = legacy ? migrateLegacyRecord(legacy) : buildSeedWorld();
        await saveWorldToDb(loaded);
      }

      if (!cancelled) {
        const normalized = normalizeWorld(loaded);
        setWorld(normalized);
        setActiveProjectId(normalized.id);
        await refreshProjectList();
        setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshProjectList]);

  // Debounced auto-save to IndexedDB whenever world changes (after hydration)
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(async () => {
      const ok = await saveWorldToDb(world);
      if (ok) {
        setSaveError(null);
        refreshProjectList();
      } else {
        setSaveError('Browser storage full — export your world JSON to back up changes.');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [world, hydrated, refreshProjectList]);

  const commit = useCallback(
    (updater: (prev: WorldState) => WorldState, recordHistory = true) => {
      setWorld((prev) => {
        if (recordHistory) {
          const serialized = JSON.stringify(stripSnapshots(prev));
          setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), serialized]);
          setRedoStack([]);
        }
        return { ...updater(prev), updatedAt: new Date().toISOString() };
      });
    },
    []
  );

  const updateActiveAge = useCallback(
    (updater: (age: AgeEra) => AgeEra, recordHistory = false) => {
      commit(
        (w) => ({
          ...w,
          ages: w.ages.map((a) => (a.id === w.activeAgeId ? updater(a) : a)),
        }),
        recordHistory
      );
    },
    [commit]
  );

  const pushHistoryCheckpoint = useCallback(() => {
    const serialized = JSON.stringify(stripSnapshots(worldRef.current));
    setUndoStack((u) => [...u.slice(-(MAX_HISTORY - 1)), serialized]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    setUndoStack((u) => {
      if (!u.length) return u;
      const last = u[u.length - 1];
      const currentSerialized = JSON.stringify(stripSnapshots(worldRef.current));
      setRedoStack((r) => [...r, currentSerialized]);
      try {
        const restored = JSON.parse(last) as Omit<WorldState, 'snapshots'>;
        setWorld((prev) => ({ ...restored, snapshots: prev.snapshots }));
        onNotify?.('Undid last change');
      } catch {
        // ignore
      }
      return u.slice(0, -1);
    });
  }, [onNotify]);

  const redo = useCallback(() => {
    setRedoStack((r) => {
      if (!r.length) return r;
      const next = r[r.length - 1];
      const currentSerialized = JSON.stringify(stripSnapshots(worldRef.current));
      setUndoStack((u) => [...u, currentSerialized]);
      try {
        const restored = JSON.parse(next) as Omit<WorldState, 'snapshots'>;
        setWorld((prev) => ({ ...restored, snapshots: prev.snapshots }));
        onNotify?.('Redid change');
      } catch {
        // ignore
      }
      return r.slice(0, -1);
    });
  }, [onNotify]);

  // --- Multi-World / Project Management ---
  const switchProject = useCallback(
    async (projectId: string) => {
      if (projectId === worldRef.current.id) return;
      await saveWorldToDb(worldRef.current);
      const target = await loadWorldFromDb(projectId);
      if (!target) return;
      const normalized = normalizeWorld(target);
      setUndoStack([]);
      setRedoStack([]);
      setWorld(normalized);
      setActiveProjectId(normalized.id);
      onNotify?.(`Opened world "${normalized.title}"`);
    },
    [onNotify]
  );

  const createProject = useCallback(
    async (opts: {
      title: string;
      description?: string;
      template: 'thrace_copy' | 'blank_med' | 'blank_custom';
      startYear?: number;
      customImageUrl?: string | null;
    }) => {
      await saveWorldToDb(worldRef.current);
      const id = makeId('world');
      let next: WorldState;
      if (opts.template === 'thrace_copy') {
        const base = buildSeedWorld();
        next = {
          ...base,
          id,
          title: opts.title.trim() || 'Thrace Alternate Campaign',
          description: opts.description || base.description,
          updatedAt: new Date().toISOString(),
        };
      } else {
        next = buildBlankWorld({
          id,
          title: opts.title.trim() || 'New World Project',
          description: opts.description,
          startYear: opts.startYear ?? 100,
          preset: opts.template === 'blank_med' ? 'thrace_med' : 'blank_canvas',
          customImageUrl: opts.customImageUrl || null,
        });
      }
      await saveWorldToDb(next);
      setUndoStack([]);
      setRedoStack([]);
      setWorld(next);
      setActiveProjectId(next.id);
      await refreshProjectList();
      onNotify?.(`Created world "${next.title}"`);
      return next;
    },
    [onNotify, refreshProjectList]
  );

  const renameCurrentProject = useCallback(
    (title: string, description?: string) => {
      commit(
        (w) => ({
          ...w,
          title: title.trim() || w.title,
          description: description !== undefined ? description : w.description,
        }),
        false
      );
    },
    [commit]
  );

  const updateBaseMapImage = useCallback(
    (customImageUrl: string | null) => {
      commit((w) => ({
        ...w,
        baseMap: {
          ...w.baseMap,
          preset: customImageUrl ? 'blank_canvas' : w.baseMap.preset,
          customImageUrl,
        },
      }));
      onNotify?.(customImageUrl ? 'Updated custom map backdrop' : 'Cleared custom map backdrop');
    },
    [commit, onNotify]
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      const list = await listWorldProjects();
      if (list.length <= 1) {
        onNotify?.('Cannot delete your only world project');
        return;
      }
      await deleteWorldFromDb(projectId);
      const remaining = await listWorldProjects();
      setProjects(remaining);
      if (worldRef.current.id === projectId && remaining.length > 0) {
        const next = await loadWorldFromDb(remaining[0].id);
        if (next) {
          setWorld(normalizeWorld(next));
          setActiveProjectId(next.id);
        }
      }
      onNotify?.('Deleted world project');
    },
    [onNotify]
  );

  // --- Age / Era Management ---
  const setActiveAge = useCallback((ageId: string) => {
    setWorld((w) =>
      w.ages.some((a) => a.id === ageId) ? { ...w, activeAgeId: ageId } : w
    );
  }, []);

  const createAge = useCallback(
    (opts: {
      name: string;
      year: number;
      season: string;
      summary: string;
      sourceAgeId: string;
      carryMode: AgeCarryMode;
      growth?: Partial<AgeGrowthConfig>;
    }): AgeEra => {
      const sourceRaw =
        worldRef.current.ages.find((a) => a.id === opts.sourceAgeId) ||
        worldRef.current.ages[0];
      const source = projectAgeAtTurn(sourceRaw);
      const newId = makeId('age');

      let units: MilitaryUnit[] = [];
      let nodes: MapNode[] = [];
      let lines: MapLine[] = [];
      let zones: MapZone[] = [];
      let groups: EntityGroup[] = [];
      let edges: GraphEdge[] = [];
      let coupledFronts: CoupledFront[] = [];
      let powers: PowerEntry[] = deepClone(source.powers);
      let regions: RegionEntry[] = deepClone(source.regions);

      if (opts.carryMode === 'full') {
        units = deepClone(source.units);
        nodes = deepClone(source.nodes);
        lines = deepClone(source.lines);
        zones = deepClone(source.zones);
        groups = deepClone(source.groups || []);
        edges = deepClone(source.edges || []);
        coupledFronts = deepClone(source.coupledFronts || []);
      } else if (opts.carryMode === 'persistent') {
        units = [];
        nodes = deepClone(source.nodes.filter((n) => n.persistent || n.category === 'place')).map(
          (n) => ({ ...n, popOverride: null, outputOverride: null })
        );
        lines = deepClone(source.lines.filter((l) => l.persistent));
        zones = deepClone(source.zones.filter((z) => z.persistent));
        coupledFronts = deepClone((source.coupledFronts || []).filter((cf) => cf.persistent));
      } else {
        units = [];
        nodes = deepClone(source.nodes.filter((n) => n.category === 'place')).map((n) => ({
          ...n,
          popOverride: null,
          outputOverride: null,
        }));
        lines = [];
        zones = [];
        powers = deepClone(source.powers);
        regions = deepClone(source.regions).map((r) => ({ ...r, forces: 0, note: '' }));
      }

      const created: AgeEra = {
        id: newId,
        name: opts.name.trim() || `Year ${opts.year}`,
        eraLabel: `Y${opts.year} · ${opts.season}`,
        summary: opts.summary.trim(),
        meta: {
          title: worldRef.current.title,
          turnLabel: `${opts.name.trim() || `Year ${opts.year}`} — ${opts.season}`,
          year: opts.year,
          season: opts.season,
          scripTrust: source.meta.scripTrust,
          notes: opts.summary.trim(),
        },
        growth: {
          ...DEFAULT_GROWTH_CONFIG,
          anchorYear: source.growth?.anchorYear ?? source.meta.year,
          annualRatePct: source.growth?.annualRatePct ?? 0.9,
          baseMultiplier: 1.0,
          secondaryMultiplier: 1.0,
          secondaryLabel: 'Baseline Conditions',
          ...(opts.growth || {}),
        },
        turns: [],
        activeTurnIndex: 0,
        units,
        nodes,
        lines,
        zones,
        groups,
        edges,
        coupledFronts,
        powers,
        regions,
      };

      commit((w) => ({
        ...w,
        ages: [...w.ages, created],
        activeAgeId: created.id,
      }));
      onNotify?.(`Created Age "${created.name}" (Y${created.meta.year})`);
      return created;
    },
    [commit, onNotify]
  );

  const updateAgeGrowth = useCallback(
    (patch: Partial<AgeGrowthConfig>) => {
      updateActiveAge(
        (a) => ({
          ...a,
          growth: { ...(a.growth || DEFAULT_GROWTH_CONFIG), ...patch },
        }),
        false
      );
    },
    [updateActiveAge]
  );

  const deleteAge = useCallback(
    (ageId: string) => {
      commit((w) => {
        if (w.ages.length <= 1) return w;
        const remaining = w.ages.filter((a) => a.id !== ageId);
        const prevDismissed = w.dismissedSeedIds || {};
        const nextAgesDismissed = Array.from(new Set([...(prevDismissed.ages || []), ageId]));
        return {
          ...w,
          ages: remaining,
          activeAgeId: w.activeAgeId === ageId ? remaining[0].id : w.activeAgeId,
          dismissedSeedIds: { ...prevDismissed, ages: nextAgesDismissed },
        };
      });
      onNotify?.('Removed Age tab');
    },
    [commit, onNotify]
  );

  const restoreDismissedSeedAges = useCallback(() => {
    commit((w) => {
      const prevDismissed = w.dismissedSeedIds || {};
      const nextDismissed = { ...prevDismissed, ages: [] };
      const packMerged = mergeAges110to155IntoArrays({
        ages: w.ages,
        timeline: w.timeline,
        scenarios: w.scenarios,
        dismissed: nextDismissed,
      });
      return {
        ...w,
        ages: packMerged.ages,
        timeline: packMerged.timeline,
        scenarios: packMerged.scenarios,
        dismissedSeedIds: nextDismissed,
      };
    });
    onNotify?.('Restored removed built-in age(s)');
  }, [commit, onNotify]);

  // --- Short-Range Turns inside an Age ---
  const setActiveTurnIndex = useCallback(
    (idx: number) => {
      updateActiveAge(
        (a) => ({
          ...a,
          activeTurnIndex: Math.max(0, Math.min(idx, (a.turns || []).length)),
        }),
        false
      );
    },
    [updateActiveAge]
  );

  const createTurn = useCallback(
    (label?: string, seasonLabel?: string, notes = '') => {
      updateActiveAge((a) => {
        const nextNum = (a.turns || []).length + 1;
        const turn: AgeTurnDelta = {
          id: makeId('turn'),
          label: label?.trim() || `Turn ${nextNum}`,
          seasonLabel: seasonLabel || a.meta.season,
          notes,
          createdAt: new Date().toISOString(),
          unitPositions: {},
          unitStrengths: {},
          linePts: {},
          coupledFrontArcs: {},
        };
        const turns = [...(a.turns || []), turn];
        return {
          ...a,
          turns,
          activeTurnIndex: turns.length,
        };
      }, true);
      onNotify?.('Added new campaign Turn — unit & front moves now record into this Turn');
    },
    [updateActiveAge, onNotify]
  );

  const deleteTurn = useCallback(
    (turnIndex1Based: number) => {
      updateActiveAge((a) => {
        const turns = (a.turns || []).filter((_, i) => i !== turnIndex1Based - 1);
        return {
          ...a,
          turns,
          activeTurnIndex: Math.min(a.activeTurnIndex, turns.length),
        };
      }, true);
      onNotify?.('Removed Turn');
    },
    [updateActiveAge, onNotify]
  );

  // Pull / copy any entity from another Age into the active Age
  const pullEntityFromAge = useCallback(
    (
      sourceAgeId: string,
      kind: 'unit' | 'node' | 'line' | 'zone',
      entityId: string,
      dropAt?: LonLat
    ): { kind: 'unit' | 'node' | 'line' | 'zone'; id: string } | null => {
      const source = worldRef.current.ages.find((a) => a.id === sourceAgeId);
      if (!source) return null;

      if (kind === 'unit') {
        const orig = source.units.find((u) => u.id === entityId);
        if (!orig) return null;
        const copy: MilitaryUnit = {
          ...deepClone(orig),
          id: makeId('unit'),
          groupId: null,
          lon: dropAt ? dropAt[0] : orig.lon,
          lat: dropAt ? dropAt[1] : orig.lat,
        };
        updateActiveAge((a) => ({ ...a, units: [...a.units, copy] }), true);
        onNotify?.(`Pulled "${copy.label}" into ${activeAge.name}`);
        return { kind: 'unit', id: copy.id };
      }

      if (kind === 'node') {
        const orig = source.nodes.find((n) => n.id === entityId);
        if (!orig) return null;
        const copy: MapNode = {
          ...deepClone(orig),
          id: makeId(orig.category),
          groupId: null,
          lon: dropAt ? dropAt[0] : orig.lon,
          lat: dropAt ? dropAt[1] : orig.lat,
        };
        updateActiveAge((a) => ({ ...a, nodes: [...a.nodes, copy] }), true);
        onNotify?.(`Pulled "${copy.name}" into ${activeAge.name}`);
        return { kind: 'node', id: copy.id };
      }

      if (kind === 'line') {
        const orig = source.lines.find((l) => l.id === entityId);
        if (!orig) return null;
        const copy: MapLine = { ...deepClone(orig), id: makeId(orig.category) };
        updateActiveAge((a) => ({ ...a, lines: [...a.lines, copy] }), true);
        onNotify?.(`Pulled "${copy.label}" into ${activeAge.name}`);
        return { kind: 'line', id: copy.id };
      }

      const orig = source.zones.find((z) => z.id === entityId);
      if (!orig) return null;
      const copy: MapZone = { ...deepClone(orig), id: makeId(orig.category) };
      updateActiveAge((a) => ({ ...a, zones: [...a.zones, copy] }), true);
      onNotify?.(`Pulled "${copy.label}" into ${activeAge.name}`);
      return { kind: 'zone', id: copy.id };
    },
    [updateActiveAge, activeAge.name, onNotify]
  );

  // --- Catalog ---
  const saveUnitToCatalog = useCallback(
    (u: MilitaryUnit) => {
      const { id: _id, lon: _lo, lat: _la, groupId: _g, ...tpl } = u;
      const item: CatalogItem = {
        id: makeId('cat'),
        kind: 'unit',
        name: u.label,
        tags: [u.side, u.type, u.echelon].filter(Boolean),
        template: deepClone(tpl),
      };
      commit((w) => ({ ...w, catalog: [item, ...w.catalog] }));
      onNotify?.(`Saved "${u.label}" to World Catalog`);
      return item;
    },
    [commit, onNotify]
  );

  const saveNodeToCatalog = useCallback(
    (n: MapNode) => {
      const { id: _id, lon: _lo, lat: _la, groupId: _g, ...tpl } = n;
      const item: CatalogItem = {
        id: makeId('cat'),
        kind: 'node',
        name: n.name,
        tags: [n.category, n.subtype || '', n.faction || ''].filter(Boolean),
        template: deepClone(tpl),
      };
      commit((w) => ({ ...w, catalog: [item, ...w.catalog] }));
      onNotify?.(`Saved "${n.name}" to World Catalog`);
      return item;
    },
    [commit, onNotify]
  );

  const deleteCatalogItem = useCallback(
    (id: string) => {
      commit((w) => ({ ...w, catalog: w.catalog.filter((c) => c.id !== id) }));
    },
    [commit]
  );

  const placeCatalogItemAt = useCallback(
    (item: CatalogItem, lon: number, lat: number): { kind: 'unit' | 'node'; id: string } => {
      if (item.kind === 'unit') {
        const created: MilitaryUnit = {
          ...deepClone(item.template),
          id: makeId('unit'),
          lon,
          lat,
        };
        updateActiveAge((a) => ({ ...a, units: [...a.units, created] }), true);
        return { kind: 'unit', id: created.id };
      }
      const created: MapNode = {
        ...deepClone(item.template),
        id: makeId(item.template.category),
        lon,
        lat,
      };
      updateActiveAge((a) => ({ ...a, nodes: [...a.nodes, created] }), true);
      return { kind: 'node', id: created.id };
    },
    [updateActiveAge]
  );

  // --- Meta ---
  const updateMeta = useCallback(
    (patch: Partial<WorldMeta>) => {
      updateActiveAge(
        (a) => ({
          ...a,
          meta: { ...a.meta, ...patch },
          eraLabel:
            patch.year !== undefined || patch.season !== undefined
              ? `Y${patch.year ?? a.meta.year} · ${patch.season ?? a.meta.season}`
              : a.eraLabel,
        }),
        false
      );
    },
    [updateActiveAge]
  );

  // --- Units (Turn-aware when activeTurnIndex > 0!) ---
  const addUnit = useCallback(
    (unit: Omit<MilitaryUnit, 'id'>): MilitaryUnit => {
      const created: MilitaryUnit = { ...unit, id: makeId('unit') };
      updateActiveAge((a) => ({ ...a, units: [...a.units, created] }), true);
      return created;
    },
    [updateActiveAge]
  );

  const updateUnit = useCallback(
    (id: string, patch: Partial<MilitaryUnit>, recordHistory = false) => {
      updateActiveAge((a) => {
        const turnIdx = a.activeTurnIndex || 0;
        const isPosOrStrOnly =
          turnIdx > 0 &&
          Object.keys(patch).every((k) => k === 'lon' || k === 'lat' || k === 'strength');

        if (isPosOrStrOnly && a.turns[turnIdx - 1]) {
          const projected = projectAgeAtTurn(a);
          const cur = projected.units.find((u) => u.id === id);
          if (!cur) return a;
          const nextTurns = a.turns.map((t, i) => {
            if (i !== turnIdx - 1) return t;
            return {
              ...t,
              unitPositions:
                patch.lon !== undefined || patch.lat !== undefined
                  ? {
                      ...t.unitPositions,
                      [id]: [patch.lon ?? cur.lon, patch.lat ?? cur.lat] as LonLat,
                    }
                  : t.unitPositions,
              unitStrengths:
                patch.strength !== undefined
                  ? { ...t.unitStrengths, [id]: patch.strength }
                  : t.unitStrengths,
            };
          });
          return { ...a, turns: nextTurns };
        }

        return {
          ...a,
          units: a.units.map((u) => (u.id === id ? { ...u, ...patch } : u)),
        };
      }, recordHistory);
    },
    [updateActiveAge]
  );

  const deleteUnit = useCallback(
    (id: string) => {
      commit(
        (w) => ({
          ...w,
          ages: w.ages.map((a) =>
            a.id === w.activeAgeId
              ? pruneDeletedEntityRefs(
                  { ...a, units: a.units.filter((u) => u.id !== id) },
                  'unit',
                  id
                )
              : a
          ),
          scenarios: pruneDeletedScenarioRefs(w.scenarios || [], 'unit', id),
        }),
        true
      );
    },
    [commit]
  );

  // --- Nodes ---
  const addNode = useCallback(
    (node: Omit<MapNode, 'id'>): MapNode => {
      const created: MapNode = { ...node, id: makeId(node.category) };
      updateActiveAge((a) => ({ ...a, nodes: [...a.nodes, created] }), true);
      return created;
    },
    [updateActiveAge]
  );

  const updateNode = useCallback(
    (id: string, patch: Partial<MapNode>, recordHistory = false) => {
      updateActiveAge(
        (a) => ({
          ...a,
          nodes: a.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
        }),
        recordHistory
      );
    },
    [updateActiveAge]
  );

  const deleteNode = useCallback(
    (id: string) => {
      commit(
        (w) => ({
          ...w,
          ages: w.ages.map((a) =>
            a.id === w.activeAgeId
              ? pruneDeletedEntityRefs(
                  { ...a, nodes: a.nodes.filter((n) => n.id !== id) },
                  'node',
                  id
                )
              : a
          ),
          scenarios: pruneDeletedScenarioRefs(w.scenarios || [], 'node', id),
        }),
        true
      );
    },
    [commit]
  );

  // --- Lines (Turn-aware for pts!) ---
  const addLine = useCallback(
    (line: Omit<MapLine, 'id'>): MapLine => {
      const created: MapLine = { ...line, id: makeId(line.category) };
      updateActiveAge((a) => ({ ...a, lines: [...a.lines, created] }), true);
      return created;
    },
    [updateActiveAge]
  );

  const updateLine = useCallback(
    (id: string, patch: Partial<MapLine>, recordHistory = false) => {
      updateActiveAge((a) => {
        const turnIdx = a.activeTurnIndex || 0;
        if (turnIdx > 0 && patch.pts && Object.keys(patch).length === 1 && a.turns[turnIdx - 1]) {
          const nextTurns = a.turns.map((t, i) =>
            i === turnIdx - 1 ? { ...t, linePts: { ...t.linePts, [id]: patch.pts! } } : t
          );
          return { ...a, turns: nextTurns };
        }
        return {
          ...a,
          lines: a.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)),
        };
      }, recordHistory);
    },
    [updateActiveAge]
  );

  const deleteLine = useCallback(
    (id: string) => {
      commit(
        (w) => ({
          ...w,
          ages: w.ages.map((a) =>
            a.id === w.activeAgeId
              ? pruneDeletedEntityRefs(
                  { ...a, lines: a.lines.filter((l) => l.id !== id) },
                  'line',
                  id
                )
              : a
          ),
          scenarios: pruneDeletedScenarioRefs(w.scenarios || [], 'line', id),
        }),
        true
      );
    },
    [commit]
  );

  // --- Zones ---
  const addZone = useCallback(
    (zone: Omit<MapZone, 'id'>): MapZone => {
      const created: MapZone = { ...zone, id: makeId(zone.category) };
      updateActiveAge((a) => ({ ...a, zones: [...a.zones, created] }), true);
      return created;
    },
    [updateActiveAge]
  );

  const updateZone = useCallback(
    (id: string, patch: Partial<MapZone>, recordHistory = false) => {
      updateActiveAge(
        (a) => ({
          ...a,
          zones: a.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
        }),
        recordHistory
      );
    },
    [updateActiveAge]
  );

  const deleteZone = useCallback(
    (id: string) => {
      updateActiveAge(
        (a) =>
          pruneDeletedEntityRefs(
            { ...a, zones: a.zones.filter((z) => z.id !== id) },
            'zone',
            id
          ),
        true
      );
    },
    [updateActiveAge]
  );

  // --- Hierarchical Groups / Formations ---
  const createGroup = useCallback(
    (members: EntityRef[], name?: string, kind: GroupKind = 'formation', side?: FactionId): EntityGroup => {
      const grp: EntityGroup = {
        id: makeId('grp'),
        name: name?.trim() || `Group (${members.length} items)`,
        kind,
        side,
        members,
        collapsed: false,
        notes: '',
        reviewStatus: 'canon',
      };
      const unitIds = new Set(members.filter((m) => m.kind === 'unit').map((m) => m.id));
      const nodeIds = new Set(members.filter((m) => m.kind === 'node').map((m) => m.id));
      updateActiveAge(
        (a) => ({
          ...a,
          groups: [...(a.groups || []), grp],
          units: a.units.map((u) => (unitIds.has(u.id) ? { ...u, groupId: grp.id } : u)),
          nodes: a.nodes.map((n) => (nodeIds.has(n.id) ? { ...n, groupId: grp.id } : n)),
        }),
        true
      );
      onNotify?.(`Grouped ${members.length} entities into "${grp.name}"`);
      return grp;
    },
    [updateActiveAge, onNotify]
  );

  const updateGroup = useCallback(
    (id: string, patch: Partial<EntityGroup>, recordHistory = false) => {
      updateActiveAge(
        (a) => ({
          ...a,
          groups: (a.groups || []).map((g) => (g.id === id ? { ...g, ...patch } : g)),
        }),
        recordHistory
      );
    },
    [updateActiveAge]
  );

  const moveGroupBy = useCallback(
    (groupId: string, dLon: number, dLat: number) => {
      updateActiveAge((a) => {
        const grp = (a.groups || []).find((g) => g.id === groupId);
        if (!grp) return a;
        const unitIds = new Set(grp.members.filter((m) => m.kind === 'unit').map((m) => m.id));
        const nodeIds = new Set(grp.members.filter((m) => m.kind === 'node').map((m) => m.id));
        const turnIdx = a.activeTurnIndex || 0;

        if (turnIdx > 0 && a.turns[turnIdx - 1]) {
          const proj = projectAgeAtTurn(a);
          const nextPositions = { ...a.turns[turnIdx - 1].unitPositions };
          for (const u of proj.units) {
            if (unitIds.has(u.id)) {
              nextPositions[u.id] = [u.lon + dLon, u.lat + dLat];
            }
          }
          return {
            ...a,
            turns: a.turns.map((t, i) =>
              i === turnIdx - 1 ? { ...t, unitPositions: nextPositions } : t
            ),
            nodes: a.nodes.map((n) =>
              nodeIds.has(n.id) ? { ...n, lon: n.lon + dLon, lat: n.lat + dLat } : n
            ),
          };
        }

        return {
          ...a,
          units: a.units.map((u) =>
            unitIds.has(u.id) ? { ...u, lon: u.lon + dLon, lat: u.lat + dLat } : u
          ),
          nodes: a.nodes.map((n) =>
            nodeIds.has(n.id) ? { ...n, lon: n.lon + dLon, lat: n.lat + dLat } : n
          ),
        };
      }, false);
    },
    [updateActiveAge]
  );

  const deleteGroup = useCallback(
    (id: string) => {
      updateActiveAge(
        (a) =>
          pruneDeletedEntityRefs(
            { ...a, groups: (a.groups || []).filter((g) => g.id !== id) },
            'group',
            id
          ),
        true
      );
      onNotify?.('Ungrouped formation (members preserved)');
    },
    [updateActiveAge, onNotify]
  );

  // --- Relational Graph Edges ---
  const addEdge = useCallback(
    (edge: Omit<GraphEdge, 'id'>): GraphEdge => {
      const created: GraphEdge = { ...edge, id: makeId('edge') };
      updateActiveAge((a) => ({ ...a, edges: [...(a.edges || []), created] }), true);
      onNotify?.(`Linked entities (${created.relation})`);
      return created;
    },
    [updateActiveAge, onNotify]
  );

  const updateEdge = useCallback(
    (id: string, patch: Partial<GraphEdge>, recordHistory = false) => {
      updateActiveAge(
        (a) => ({
          ...a,
          edges: (a.edges || []).map((e) => (e.id === id ? { ...e, ...patch } : e)),
        }),
        recordHistory
      );
    },
    [updateActiveAge]
  );

  const deleteEdge = useCallback(
    (id: string) => {
      updateActiveAge(
        (a) => ({ ...a, edges: (a.edges || []).filter((e) => e.id !== id) }),
        true
      );
    },
    [updateActiveAge]
  );

  // --- Shared-Arc Coupled Frontlines ---
  const addCoupledFront = useCallback(
    (opts: {
      name: string;
      leftLabel: string;
      leftSide: FactionId;
      rightLabel: string;
      rightSide: FactionId;
      arcPts: LonLat[];
    }): CoupledFront => {
      const created = buildCoupledFrontFromArc({
        id: makeId('cfront'),
        ...opts,
      });
      updateActiveAge(
        (a) => ({ ...a, coupledFronts: [...(a.coupledFronts || []), created] }),
        true
      );
      onNotify?.(`Created coupled front "${created.name}"`);
      return created;
    },
    [updateActiveAge, onNotify]
  );

  const updateCoupledFront = useCallback(
    (id: string, patch: Partial<CoupledFront>, recordHistory = false) => {
      updateActiveAge((a) => {
        const turnIdx = a.activeTurnIndex || 0;
        if (
          turnIdx > 0 &&
          patch.arcPts &&
          Object.keys(patch).length === 1 &&
          a.turns[turnIdx - 1]
        ) {
          const nextTurns = a.turns.map((t, i) =>
            i === turnIdx - 1
              ? { ...t, coupledFrontArcs: { ...t.coupledFrontArcs, [id]: patch.arcPts! } }
              : t
          );
          return { ...a, turns: nextTurns };
        }
        return {
          ...a,
          coupledFronts: (a.coupledFronts || []).map((cf) =>
            cf.id === id ? { ...cf, ...patch } : cf
          ),
        };
      }, recordHistory);
    },
    [updateActiveAge]
  );

  const deleteCoupledFront = useCallback(
    (id: string) => {
      commit(
        (w) => ({
          ...w,
          ages: w.ages.map((a) =>
            a.id === w.activeAgeId
              ? pruneDeletedEntityRefs(
                  { ...a, coupledFronts: (a.coupledFronts || []).filter((cf) => cf.id !== id) },
                  'coupledFront',
                  id
                )
              : a
          ),
          scenarios: pruneDeletedScenarioRefs(w.scenarios || [], 'coupledFront', id),
        }),
        true
      );
    },
    [commit]
  );

  const repairActiveAgeIntegrity = useCallback(() => {
    let summary: string[] = [];
    updateActiveAge((a) => {
      const res = repairAgeIntegrity(a);
      summary = res.fixes;
      return res.age;
    }, true);
    if (summary.length > 0) {
      onNotify?.(`Repaired: ${summary.join(' · ')}`);
    } else {
      onNotify?.('World invariants already clean');
    }
    return summary;
  }, [updateActiveAge, onNotify]);

  // --- Bulk Selection Actions ---
  const bulkUpdateSelection = useCallback(
    (refs: EntityRef[], patch: { side?: FactionId; reviewStatus?: 'canon' | 'unsure' | 'out_of_place' | 'rework'; reviewNote?: string }) => {
      const unitIds = new Set(refs.filter((r) => r.kind === 'unit').map((r) => r.id));
      const nodeIds = new Set(refs.filter((r) => r.kind === 'node').map((r) => r.id));
      updateActiveAge(
        (a) => ({
          ...a,
          units: a.units.map((u) =>
            unitIds.has(u.id)
              ? {
                  ...u,
                  ...(patch.side ? { side: patch.side } : {}),
                  ...(patch.reviewStatus ? { reviewStatus: patch.reviewStatus } : {}),
                  ...(patch.reviewNote !== undefined ? { reviewNote: patch.reviewNote } : {}),
                }
              : u
          ),
          nodes: a.nodes.map((n) =>
            nodeIds.has(n.id)
              ? {
                  ...n,
                  ...(patch.side ? { faction: patch.side } : {}),
                  ...(patch.reviewStatus ? { reviewStatus: patch.reviewStatus } : {}),
                  ...(patch.reviewNote !== undefined ? { reviewNote: patch.reviewNote } : {}),
                }
              : n
          ),
        }),
        true
      );
      onNotify?.(`Updated ${refs.length} selected entities`);
    },
    [updateActiveAge, onNotify]
  );

  // Atomic batch update for Spreadsheet / Ledger mass-edits & CSV import (single undo checkpoint)
  const batchUpdateActiveAge = useCallback(
    (updater: (age: AgeEra) => AgeEra, summary?: string) => {
      updateActiveAge(updater, true);
      if (summary) onNotify?.(summary);
    },
    [updateActiveAge, onNotify]
  );

  // --- Command Bus & Staged API Proposals ---
  const dispatchCommand = useCallback(
    (cmd: AtlasCommand, source: 'user' | 'api' | 'proposal' = 'api') => {
      if (cmd.type === 'FLY_TO') {
        onApiFlyTo?.(cmd.payload.lon, cmd.payload.lat, cmd.payload.zoom);
        appendLog(source, cmd.type, describeCommand(cmd));
        return { ok: true };
      }
      let createdId: string | undefined;
      commit((w) => {
        const res = applyAtlasCommand(w, cmd);
        createdId = res.createdId;
        return res.world;
      }, true);
      appendLog(source, cmd.type, describeCommand(cmd));
      onNotify?.(describeCommand(cmd));
      return { ok: true, createdId };
    },
    [commit, appendLog, onApiFlyTo, onNotify]
  );

  /** Atomically apply a batch of AtlasCommands & ManifestRecipes (e.g. approved AI chat patch or JSON injection) */
  const applyBatchToWorldState = useCallback(
    (
      startWorld: WorldState,
      items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
      sourceLabel: string,
      opts?: { source?: ManifestLogEntry['source']; faction?: FactionId }
    ): { world: WorldState; count: number } => {
      let nextWorld = startWorld;
      let appliedCount = 0;
      const lw = resolveLivingWorld(startWorld.livingWorld);
      const faction = opts?.faction || lw.faction;
      const logItems: ManifestLogItem[] = [];
      const createdByLabel = new Map<string, { kind: 'unit' | 'node'; id: string }>();

      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        if (item.recipes && item.recipes.length > 0) {
          const age = nextWorld.ages.find((a) => a.id === nextWorld.activeAgeId);
          if (!age) continue;
          const plan = planManifestation(
            age,
            faction,
            item.recipes,
            hashSeed(lw.seed, sourceLabel, lw.tickCount, idx)
          );
          if (plan.items.length > 0) {
            const res = applyManifestPlan(age, plan, {
              source: opts?.source || 'ai',
              sourceLabel,
              faction,
            });
            nextWorld = {
              ...nextWorld,
              updatedAt: new Date().toISOString(),
              ages: nextWorld.ages.map((a) => (a.id === age.id ? res.age : a)),
            };
            for (const it of res.entry.items) {
              if (it.kind === 'unit' || it.kind === 'node') {
                createdByLabel.set(it.label.trim().toLowerCase(), { kind: it.kind, id: it.id });
              }
            }
            logItems.push(...res.entry.items);
            appliedCount += res.entry.items.length;
          }
          continue;
        }

        if (!item.command) continue;
        let cmd = item.command;
        if (cmd.type === 'FLY_TO') {
          onApiFlyTo?.(cmd.payload.lon, cmd.payload.lat, cmd.payload.zoom);
          continue;
        }
        // Resolve ADD_EDGE endpoints that reference entities created earlier in the same batch by label/name
        if (cmd.type === 'ADD_EDGE') {
          const fromHit = createdByLabel.get(cmd.payload.fromId.trim().toLowerCase());
          const toHit = createdByLabel.get(cmd.payload.toId.trim().toLowerCase());
          if (fromHit || toHit) {
            cmd = {
              type: 'ADD_EDGE',
              payload: {
                ...cmd.payload,
                fromKind: fromHit ? fromHit.kind : cmd.payload.fromKind,
                fromId: fromHit ? fromHit.id : cmd.payload.fromId,
                toKind: toHit ? toHit.kind : cmd.payload.toKind,
                toId: toHit ? toHit.id : cmd.payload.toId,
              },
            };
          }
        }

        const res = applyAtlasCommand(nextWorld, cmd);
        nextWorld = res.world;
        appliedCount++;

        const age = nextWorld.ages.find((a) => a.id === nextWorld.activeAgeId);
        if (!age) continue;
        if (cmd.type === 'PLACE_UNIT' && res.createdId) {
          const u = age.units.find((x) => x.id === res.createdId);
          if (u) {
            createdByLabel.set(u.label.trim().toLowerCase(), { kind: 'unit', id: u.id });
            logItems.push({ kind: 'unit', id: u.id, label: u.label, lon: u.lon, lat: u.lat, why: sourceLabel });
          }
        } else if (cmd.type === 'UPDATE_UNIT' || cmd.type === 'MOVE_UNIT') {
          const u = age.units.find((x) => x.id === cmd.payload.id);
          if (u) logItems.push({ kind: 'unit', id: u.id, label: u.label, lon: u.lon, lat: u.lat, why: describeCommand(cmd) });
        } else if (cmd.type === 'PLACE_NODE' && res.createdId) {
          const n = age.nodes.find((x) => x.id === res.createdId);
          if (n) {
            createdByLabel.set(n.name.trim().toLowerCase(), { kind: 'node', id: n.id });
            logItems.push({ kind: 'node', id: n.id, label: n.name, lon: n.lon, lat: n.lat, why: sourceLabel });
          }
        } else if (cmd.type === 'UPDATE_NODE' || cmd.type === 'MOVE_NODE') {
          const n = age.nodes.find((x) => x.id === cmd.payload.id);
          if (n) logItems.push({ kind: 'node', id: n.id, label: n.name, lon: n.lon, lat: n.lat, why: describeCommand(cmd) });
        } else if (cmd.type === 'ADD_LINE' && res.createdId) {
          const l = age.lines.find((x) => x.id === res.createdId);
          if (l && l.pts.length) {
            const mid = l.pts[Math.floor(l.pts.length / 2)];
            logItems.push({ kind: 'line', id: l.id, label: l.label, lon: mid[0], lat: mid[1], pts: l.pts, why: sourceLabel });
          }
        } else if (cmd.type === 'UPDATE_LINE') {
          const l = age.lines.find((x) => x.id === cmd.payload.id);
          if (l && l.pts.length) {
            const mid = l.pts[Math.floor(l.pts.length / 2)];
            logItems.push({ kind: 'line', id: l.id, label: l.label, lon: mid[0], lat: mid[1], pts: l.pts, why: describeCommand(cmd) });
          }
        } else if (cmd.type === 'ADD_ZONE' && res.createdId) {
          const z = age.zones.find((x) => x.id === res.createdId);
          const zPts = z?.pts || [];
          if (z && zPts.length) {
            const lon = zPts.reduce((s, p) => s + p[0], 0) / zPts.length;
            const lat = zPts.reduce((s, p) => s + p[1], 0) / zPts.length;
            logItems.push({ kind: 'zone', id: z.id, label: z.label, lon, lat, pts: zPts, why: sourceLabel });
          }
        }
      }

      if (logItems.length > 0) {
        const curAge = nextWorld.ages.find((a) => a.id === nextWorld.activeAgeId);
        const entry: ManifestLogEntry = {
          id: makeId('mf'),
          at: new Date().toISOString(),
          year: curAge?.meta.year ?? 124,
          season: curAge?.meta.season || 'spring',
          ageId: curAge?.id || nextWorld.activeAgeId,
          source: opts?.source || 'ai',
          sourceLabel,
          faction,
          items: logItems,
        };
        nextWorld = {
          ...nextWorld,
          manifestLog: [entry, ...(nextWorld.manifestLog || [])].slice(0, 240),
        };
      }
      return { world: nextWorld, count: appliedCount || items.length };
    },
    [onApiFlyTo]
  );

  const dispatchCommandBatch = useCallback(
    (
      items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
      sourceLabel: string,
      opts?: { source?: ManifestLogEntry['source']; faction?: FactionId }
    ) => {
      if (!items.length) return { count: 0 };
      let count = 0;
      commit((w) => {
        const res = applyBatchToWorldState(w, items, sourceLabel, opts);
        count = res.count;
        return res.world;
      }, true);

      appendLog('proposal', 'BATCH_PATCH', `${sourceLabel} (${count || items.length} ops)`);
      onNotify?.(`Injected ${count || items.length} change${(count || items.length) === 1 ? '' : 's'} — ${sourceLabel}`);
      return { count: count || items.length };
    },
    [commit, applyBatchToWorldState, appendLog, onNotify]
  );

  /** Fork the active Age into a fresh What-If branch Age and apply a batch of approved patches onto it */
  const forkAgeWithBatch = useCallback(
    (
      items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
      branchTitle: string,
      opts?: { source?: ManifestLogEntry['source']; faction?: FactionId }
    ): { originalAgeId: string; forkedAgeId: string; count: number } => {
      const originalAgeId = worldRef.current.activeAgeId;
      const forkedAgeId = makeId('age');
      let count = 0;

      commit((w) => {
        const sourceRaw = w.ages.find((a) => a.id === w.activeAgeId) || w.ages[0];
        if (!sourceRaw) return w;
        const source = projectAgeAtTurn(sourceRaw);
        const forkedAge: AgeEra = {
          id: forkedAgeId,
          name: `What-If: ${branchTitle.slice(0, 36)}`,
          eraLabel: `Y${source.meta.year} · What-If`,
          summary: `Branched from ${sourceRaw.name} via AI Chat patch.`,
          meta: { ...deepClone(source.meta), title: `What-If: ${branchTitle.slice(0, 42)}` },
          growth: deepClone(source.growth || DEFAULT_GROWTH_CONFIG),
          units: deepClone(source.units),
          nodes: deepClone(source.nodes),
          lines: deepClone(source.lines),
          zones: deepClone(source.zones),
          groups: deepClone(source.groups || []),
          edges: deepClone(source.edges || []),
          coupledFronts: deepClone(source.coupledFronts || []),
          powers: deepClone(source.powers),
          regions: deepClone(source.regions),
          strategy: source.strategy ? deepClone(source.strategy) : undefined,
          turns: [],
          activeTurnIndex: 0,
        };
        const withFork: WorldState = {
          ...w,
          updatedAt: new Date().toISOString(),
          activeAgeId: forkedAgeId,
          ages: [...w.ages, forkedAge],
        };
        const res = applyBatchToWorldState(withFork, items, `What-If Fork: ${branchTitle}`, opts);
        count = res.count;
        return res.world;
      }, true);

      appendLog('proposal', 'FORK_WHAT_IF', `Forked What-If Age "${branchTitle}" (${count || items.length} ops)`);
      onNotify?.(`Forked What-If Age "${branchTitle}" with Age Diff active`);
      return { originalAgeId, forkedAgeId, count: count || items.length };
    },
    [commit, applyBatchToWorldState, appendLog, onNotify]
  );

  // --- Custom Saved Layer Views (persisted inside WorldState) ---
  const saveCustomLayerPreset = useCallback(
    (name: string, layers: Record<LayerKey, boolean>, overwriteId?: string): CustomLayerPreset => {
      const cleanName = name.trim() || 'Custom Layers';
      const preset: CustomLayerPreset = {
        id: overwriteId || makeId('lyr'),
        name: cleanName,
        layers: { ...layers },
        updatedAt: new Date().toISOString(),
      };
      commit((w) => {
        const list = w.customLayerPresets || [];
        const exists = list.some((p) => p.id === preset.id);
        return {
          ...w,
          customLayerPresets: exists
            ? list.map((p) => (p.id === preset.id ? preset : p))
            : [...list, preset],
        };
      }, false);
      onNotify?.(`Saved layer set "${cleanName}"`);
      return preset;
    },
    [commit, onNotify]
  );

  const deleteCustomLayerPreset = useCallback(
    (presetId: string) => {
      commit((w) => ({
        ...w,
        customLayerPresets: (w.customLayerPresets || []).filter((p) => p.id !== presetId),
      }), false);
      onNotify?.('Removed saved layer set');
    },
    [commit, onNotify]
  );

  const proposeCommand = useCallback(
    (cmd: AtlasCommand, author = 'External / AI API', summary?: string): string => {
      if (cmd.type === 'FLY_TO') {
        onApiFlyTo?.(cmd.payload.lon, cmd.payload.lat, cmd.payload.zoom);
        appendLog('api', cmd.type, describeCommand(cmd));
        return 'nav-executed';
      }
      if (apiAutoCommit) {
        const res = dispatchCommand(cmd, 'api');
        return res.createdId || 'committed';
      }
      const id = makeId('prop');
      const proposal: PendingProposal = {
        id,
        author,
        summary: summary || describeCommand(cmd),
        createdAt: new Date().toISOString(),
        command: cmd,
      };
      commit((w) => ({ ...w, proposals: [proposal, ...(w.proposals || [])] }), false);
      appendLog('proposal', cmd.type, `Staged: ${proposal.summary}`);
      onNotify?.(`Staged proposal: ${proposal.summary}`);
      return id;
    },
    [apiAutoCommit, commit, dispatchCommand, appendLog, onApiFlyTo, onNotify]
  );

  const acceptProposal = useCallback(
    (proposalId: string) => {
      const target = (worldRef.current.proposals || []).find((p) => p.id === proposalId);
      if (!target) return;
      commit((w) => {
        const res = applyAtlasCommand(w, target.command);
        return {
          ...res.world,
          proposals: (res.world.proposals || []).filter((p) => p.id !== proposalId),
        };
      }, true);
      appendLog('proposal', target.command.type, `Accepted: ${target.summary}`);
      onNotify?.(`Accepted proposal: ${target.summary}`);
    },
    [commit, appendLog, onNotify]
  );

  const acceptAllProposals = useCallback(() => {
    const list = worldRef.current.proposals || [];
    if (!list.length) return;
    commit((w) => {
      let cur = w;
      for (const p of [...(w.proposals || [])].reverse()) {
        cur = applyAtlasCommand(cur, p.command).world;
      }
      return { ...cur, proposals: [] };
    }, true);
    appendLog('proposal', 'BATCH_ACCEPT', `Accepted ${list.length} proposals`);
    onNotify?.(`Accepted all ${list.length} staged proposals`);
  }, [commit, appendLog, onNotify]);

  const rejectProposal = useCallback(
    (proposalId: string) => {
      commit(
        (w) => ({
          ...w,
          proposals: (w.proposals || []).filter((p) => p.id !== proposalId),
        }),
        false
      );
    },
    [commit]
  );

  // Mount live window.__ATLAS_API__ headless controller for external tools & future AI agents
  useEffect(() => {
    const api: AtlasControllerAPI = {
      version: '0.2.0',
      getWorldSummary: () => {
        const w = worldRef.current;
        const a = projectAgeAtTurn(w.ages.find((x) => x.id === w.activeAgeId) || w.ages[0]);
        return {
          id: w.id,
          title: w.title,
          activeAgeId: a.id,
          activeAgeName: a.name,
          activeYear: a.meta.year,
          activeTurnIndex: a.activeTurnIndex || 0,
          counts: {
            ages: w.ages.length,
            units: a.units.length,
            nodes: a.nodes.length,
            lines: a.lines.length,
            zones: a.zones.length,
            groups: (a.groups || []).length,
            edges: (a.edges || []).length,
            coupledFronts: (a.coupledFronts || []).length,
            proposals: (w.proposals || []).length,
          },
        };
      },
      queryRegion: (bbox) => {
        const w = worldRef.current;
        const a = projectAgeAtTurn(w.ages.find((x) => x.id === w.activeAgeId) || w.ages[0]);
        return buildQueryRegionResult(a, bbox);
      },
      listFlagged: () => {
        const w = worldRef.current;
        const a = projectAgeAtTurn(w.ages.find((x) => x.id === w.activeAgeId) || w.ages[0]);
        const out: Array<{ kind: string; id: string; name: string; status: string; note: string }> =
          [];
        for (const u of a.units)
          if (u.reviewStatus && u.reviewStatus !== 'canon')
            out.push({ kind: 'unit', id: u.id, name: u.label, status: u.reviewStatus, note: u.reviewNote || '' });
        for (const n of a.nodes)
          if (n.reviewStatus && n.reviewStatus !== 'canon')
            out.push({ kind: 'node', id: n.id, name: n.name, status: n.reviewStatus, note: n.reviewNote || '' });
        for (const l of a.lines)
          if (l.reviewStatus && l.reviewStatus !== 'canon')
            out.push({ kind: 'line', id: l.id, name: l.label, status: l.reviewStatus, note: l.reviewNote || '' });
        for (const z of a.zones)
          if (z.reviewStatus && z.reviewStatus !== 'canon')
            out.push({ kind: 'zone', id: z.id, name: z.label, status: z.reviewStatus, note: z.reviewNote || '' });
        return out;
      },
      analyzeFronts: () => {
        const w = worldRef.current;
        const a = projectAgeAtTurn(w.ages.find((x) => x.id === w.activeAgeId) || w.ages[0]);
        return buildFrontSummaries(a);
      },
      flyTo: (lon, lat, zoom = 9) => {
        onApiFlyTo?.(lon, lat, zoom);
      },
      propose: (cmd, author, summary) => proposeCommand(cmd, author, summary),
      dispatch: (cmd) => dispatchCommand(cmd, 'api'),
    };
    window.__ATLAS_API__ = api;
    return () => {
      delete window.__ATLAS_API__;
    };
  }, [dispatchCommand, proposeCommand, onApiFlyTo]);

  // --- Local Plans ---
  const createLocalPlanForNode = useCallback(
    (nodeId: string, name: string, category?: NodeCategory, templateOverride?: LocalPlan['templateId']): LocalPlan => {
      const planId = makeId('plan');
      const tpl = templateOverride || templateForNodeCategory(category);
      const newPlan = buildLocalPlanFromTemplate(tpl, name, planId);
      commit((w) => ({
        ...w,
        localPlans: { ...w.localPlans, [planId]: newPlan },
        ages: w.ages.map((a) =>
          a.id === w.activeAgeId
            ? {
                ...a,
                nodes: a.nodes.map((n) => (n.id === nodeId ? { ...n, localPlanId: planId } : n)),
              }
            : a
        ),
      }));
      onNotify?.(`Created local plan (${tpl}) for ${name}`);
      return newPlan;
    },
    [commit, onNotify]
  );

  const updateLocalPlan = useCallback(
    (planId: string, updater: (plan: LocalPlan) => LocalPlan, recordHistory = true) => {
      commit((w) => {
        const existing = w.localPlans[planId];
        if (!existing) return w;
        return {
          ...w,
          localPlans: { ...w.localPlans, [planId]: updater(existing) },
        };
      }, recordHistory);
    },
    [commit]
  );

  const addLocalPlanFeature = useCallback(
    (planId: string, feat: Omit<LocalPlanFeature, 'id'>): LocalPlanFeature => {
      const created: LocalPlanFeature = { ...feat, id: makeId('feat') };
      updateLocalPlan(planId, (plan) => ({
        ...plan,
        features: [...plan.features, created],
      }));
      return created;
    },
    [updateLocalPlan]
  );

  // --- Powers & Regions ---
  const updatePower = useCallback(
    (id: string, patch: Partial<PowerEntry>) => {
      updateActiveAge(
        (a) => ({
          ...a,
          powers: a.powers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        }),
        false
      );
    },
    [updateActiveAge]
  );

  const addPower = useCallback(
    (power: Omit<PowerEntry, 'id'>) => {
      const created: PowerEntry = { ...power, id: makeId('power') };
      updateActiveAge((a) => ({ ...a, powers: [...a.powers, created] }), true);
      onNotify?.(`Added power: ${created.n}`);
      return created;
    },
    [updateActiveAge, onNotify]
  );

  const deletePower = useCallback(
    (id: string) => {
      updateActiveAge((a) => ({ ...a, powers: a.powers.filter((p) => p.id !== id) }), true);
    },
    [updateActiveAge]
  );

  const updateRegion = useCallback(
    (id: string, patch: Partial<RegionEntry>) => {
      updateActiveAge(
        (a) => ({
          ...a,
          regions: a.regions.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }),
        false
      );
    },
    [updateActiveAge]
  );

  const addRegion = useCallback(
    (region: Omit<RegionEntry, 'id'>) => {
      const created: RegionEntry = { ...region, id: makeId('reg') };
      updateActiveAge((a) => ({ ...a, regions: [...a.regions, created] }), true);
      onNotify?.(`Added region: ${created.name}`);
      return created;
    },
    [updateActiveAge, onNotify]
  );

  const deleteRegion = useCallback(
    (id: string) => {
      updateActiveAge((a) => ({ ...a, regions: a.regions.filter((r) => r.id !== id) }), true);
    },
    [updateActiveAge]
  );

  // --- Timeline ---
  const addTimelineEvent = useCallback(
    (ev: Omit<TimelineEvent, 'id'>) => {
      const created: TimelineEvent = { ...ev, id: makeId('tl') };
      commit((w) => ({ ...w, timeline: [...w.timeline, created] }));
      onNotify?.(`Logged event: ${created.title}`);
      return created;
    },
    [commit, onNotify]
  );

  const updateTimelineEvent = useCallback(
    (id: string, patch: Partial<TimelineEvent>) => {
      commit(
        (w) => ({
          ...w,
          timeline: w.timeline.map((e) => (e.id === id ? { ...e, ...patch } : e)),
        }),
        false
      );
    },
    [commit]
  );

  const deleteTimelineEvent = useCallback(
    (id: string) => {
      commit((w) => {
        const prevDismissed = w.dismissedSeedIds || {};
        return {
          ...w,
          timeline: w.timeline.filter((e) => e.id !== id),
          dismissedSeedIds: {
            ...prevDismissed,
            timeline: Array.from(new Set([...(prevDismissed.timeline || []), id])),
          },
        };
      });
    },
    [commit]
  );

  // --- Snapshots ---
  const saveSnapshot = useCallback(
    (name: string) => {
      const curAge =
        worldRef.current.ages.find((a) => a.id === worldRef.current.activeAgeId) ||
        worldRef.current.ages[0];
      const snap: WorldSnapshot = {
        id: makeId('snap'),
        name: name.trim() || `${curAge.name}`,
        turnLabel: curAge.meta.turnLabel,
        createdAt: new Date().toISOString(),
        data: deepClone(stripSnapshots(worldRef.current)),
      };
      setWorld((w) => {
        const locked = w.snapshots.filter((s) => s.locked);
        const unlocked = w.snapshots.filter((s) => !s.locked);
        return { ...w, snapshots: [snap, ...locked, ...unlocked.slice(0, Math.max(0, 15 - locked.length))] };
      });
      onNotify?.(`Saved snapshot "${snap.name}"`);
    },
    [onNotify]
  );

  const restoreSnapshot = useCallback(
    (snapId: string) => {
      const target = worldRef.current.snapshots.find((s) => s.id === snapId);
      if (!target) return;
      commit((w) => ({
        ...normalizeWorld(deepClone(target.data)),
        snapshots: w.snapshots,
      }));
      onNotify?.(`Restored snapshot "${target.name}"`);
    },
    [commit, onNotify]
  );

  const deleteSnapshot = useCallback((snapId: string) => {
    setWorld((w) => ({ ...w, snapshots: w.snapshots.filter((s) => s.id !== snapId) }));
  }, []);

  // --- Export / Import / Reset ---
  const exportWorldJson = useCallback(() => {
    const data = JSON.stringify(worldRef.current, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = worldRef.current.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    a.download = `${slug || 'world'}-${worldRef.current.ages.length}ages.world.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('Exported full multi-age world JSON');
  }, [onNotify]);

  const importWorldJson = useCallback(
    (rawText: string, asNewProject = false): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const imported = migrateLegacyRecord(parsed);
        if (asNewProject) {
          const fresh: WorldState = { ...imported, id: makeId('world') };
          saveWorldToDb(fresh).then(() => refreshProjectList());
          setWorld(fresh);
          setActiveProjectId(fresh.id);
          onNotify?.(`Imported as new project "${fresh.title}"`);
          return { ok: true };
        }
        commit(() => ({ ...imported, id: worldRef.current.id }));
        onNotify?.('Imported world file into current project (undoable with Ctrl+Z)');
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Could not parse JSON file.',
        };
      }
    },
    [commit, onNotify, refreshProjectList]
  );

  const resetToBaseline = useCallback(() => {
    commit((prev) => ({
      ...buildSeedWorld(),
      id: prev.id,
      snapshots: prev.snapshots,
    }));
    onNotify?.('Reset world to Spring, Year 124 baseline');
  }, [commit, onNotify]);

  const mergeIntoAge = useCallback(
    (params: {
      targetAgeId: string;
      sourceAge: AgeEra;
      sourceLabel: string;
      options: MergeOptions;
      sourceExtras?: MergeWorldExtras;
    }): MergePreview | null => {
      let resultPreview: MergePreview | null = null;
      commit((prev) => {
        const res = applyStageMergeToWorld(
          prev,
          params.targetAgeId,
          params.sourceAge,
          params.options,
          params.sourceExtras
        );
        resultPreview = res.preview;
        return res.world;
      });
      if (resultPreview) {
        const p = resultPreview as MergePreview;
        const parts: string[] = [];
        if (p.totals.add > 0) parts.push(`+${p.totals.add} added`);
        if (p.totals.update > 0) parts.push(`~${p.totals.update} updated`);
        if (p.totals.remove > 0) parts.push(`-${p.totals.remove} cleared`);
        const summary = parts.length ? parts.join(', ') : 'no changes';
        appendLog('user', 'MERGE_STAGE', `Merged from ${params.sourceLabel} (${summary})`);
        onNotify?.(`Merged from ${params.sourceLabel}: ${summary} (Ctrl+Z to undo)`);
      }
      return resultPreview;
    },
    [commit, appendLog, onNotify]
  );

  const addScenario = useCallback(
    (scenario: Omit<WargameScenario, 'id' | 'updatedAt'>) => {
      const created: WargameScenario = {
        ...scenario,
        id: makeId('scen'),
        updatedAt: new Date().toISOString(),
      };
      commit((w) => ({ ...w, scenarios: [...(w.scenarios || []), created] }));
      onNotify?.(`Created scenario "${created.name}"`);
      return created;
    },
    [commit, onNotify]
  );

  const updateScenario = useCallback(
    (id: string, patch: Partial<WargameScenario>) => {
      setWorld((w) => ({
        ...w,
        updatedAt: new Date().toISOString(),
        scenarios: (w.scenarios || []).map((s) =>
          s.id === id ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
        ),
      }));
    },
    []
  );

  const deleteScenario = useCallback(
    (id: string) => {
      commit((w) => {
        const prevDismissed = w.dismissedSeedIds || {};
        return {
          ...w,
          scenarios: (w.scenarios || []).filter((s) => s.id !== id),
          dismissedSeedIds: {
            ...prevDismissed,
            scenarios: Array.from(new Set([...(prevDismissed.scenarios || []), id])),
          },
        };
      });
      onNotify?.('Removed scenario');
    },
    [commit, onNotify]
  );

  const batchCreateForce = useCallback(
    (spec: {
      groupName: string;
      side: FactionId;
      depot: Omit<MapNode, 'id'>;
      units: Array<Omit<MilitaryUnit, 'id'>>;
      edges: Array<{
        from: 'depot' | number;
        to: number;
        relation: RelationType;
        label?: string;
      }>;
    }): { groupId: string; unitIds: string[]; depotId: string } => {
      const depotId = makeId(spec.depot.category);
      const groupId = makeId('grp');
      const createdDepot: MapNode = { ...spec.depot, id: depotId, groupId };
      const createdUnits: MilitaryUnit[] = spec.units.map((u) => ({
        ...u,
        id: makeId('unit'),
        groupId,
      }));
      const createdEdges: GraphEdge[] = spec.edges
        .map((e) => {
          const toUnit = createdUnits[e.to];
          if (!toUnit) return null;
          if (e.from === 'depot') {
            return {
              id: makeId('edge'),
              fromKind: 'node' as const,
              fromId: depotId,
              toKind: 'unit' as const,
              toId: toUnit.id,
              relation: e.relation,
              label: e.label,
            };
          }
          const fromUnit = createdUnits[e.from];
          if (!fromUnit) return null;
          return {
            id: makeId('edge'),
            fromKind: 'unit' as const,
            fromId: fromUnit.id,
            toKind: 'unit' as const,
            toId: toUnit.id,
            relation: e.relation,
            label: e.label,
          };
        })
        .filter(Boolean) as GraphEdge[];

      const createdGroup: EntityGroup = {
        id: groupId,
        name: spec.groupName,
        kind: 'formation',
        side: spec.side,
        collapsed: false,
        members: [
          { kind: 'node', id: depotId },
          ...createdUnits.map((u) => ({ kind: 'unit' as const, id: u.id })),
        ],
        notes: `Coherent force deployed with ${createdUnits.length} units, forward depot, and ${createdEdges.length} command/supply links.`,
      };

      updateActiveAge(
        (a) => ({
          ...a,
          nodes: [...a.nodes, createdDepot],
          units: [...a.units, ...createdUnits],
          edges: [...(a.edges || []), ...createdEdges],
          groups: [...(a.groups || []), createdGroup],
        }),
        true
      );
      onNotify?.(
        `Deployed ${spec.groupName}: ${createdUnits.length} units + depot + ${createdEdges.length} links`
      );
      return { groupId, unitIds: createdUnits.map((u) => u.id), depotId };
    },
    [updateActiveAge, onNotify]
  );

  const addLibraryDoc = useCallback(
    (doc: Omit<LibraryDocument, 'id' | 'updatedAt'> & { id?: string }) => {
      const created: LibraryDocument = {
        ...doc,
        id: doc.id || makeId('doc'),
        updatedAt: new Date().toISOString(),
      };
      commit((w) => ({
        ...w,
        libraryDocs: [created, ...(w.libraryDocs || []).filter((d) => d.id !== created.id)],
      }));
      onNotify?.(`Saved to Library: ${created.title}`);
      return created;
    },
    [commit, onNotify]
  );

  const updateLibraryDoc = useCallback(
    (id: string, patch: Partial<LibraryDocument>) => {
      const now = new Date().toISOString();
      commit((w) => ({
        ...w,
        libraryDocs: (w.libraryDocs || []).map((d) =>
          d.id === id ? { ...d, ...patch, updatedAt: now } : d
        ),
      }));
    },
    [commit]
  );

  const deleteLibraryDoc = useCallback(
    (id: string) => {
      commit((w) => ({
        ...w,
        libraryDocs: (w.libraryDocs || []).filter((d) => d.id !== id),
      }));
      onNotify?.('Removed note from Library');
    },
    [commit, onNotify]
  );

  const mergeDuplicatesInActiveAge = useCallback(
    (kind: 'node' | 'unit', primaryId: string, absorbedIds: string[]) => {
      if (!absorbedIds.length) return;
      let summary = '';
      updateActiveAge((a) => {
        const res = mergeDuplicateEntities(a, kind, primaryId, absorbedIds);
        summary = `Merged ${res.mergedCount} duplicate ${kind}${res.mergedCount === 1 ? '' : 's'} (rewired ${res.rewiredEdges} link${res.rewiredEdges === 1 ? '' : 's'}, ${res.rewiredGroups} group${res.rewiredGroups === 1 ? '' : 's'})`;
        return res.age;
      }, true);
      if (summary) onNotify?.(summary);
    },
    [updateActiveAge, onNotify]
  );

  const linkSamePlaceStack = useCallback(
    (primaryNodeId: string, stackedNodeIds: string[]) => {
      let added = 0;
      updateActiveAge((a) => {
        const res = linkCoLocatedStack(a, primaryNodeId, stackedNodeIds);
        added = res.addedEdges;
        return res.age;
      }, true);
      onNotify?.(
        added > 0
          ? `Linked ${added} co-located stack aspect${added === 1 ? '' : 's'} as same_place`
          : 'Stack already linked'
      );
    },
    [updateActiveAge, onNotify]
  );

  const ensureActiveAgeCanonicalIds = useCallback(() => {
    let assigned = 0;
    updateActiveAge((a) => {
      const res = ensureCanonicalIds(a);
      assigned = res.assignedCount;
      return res.age;
    }, true);
    onNotify?.(
      assigned > 0
        ? `Assigned canonical IDs to ${assigned} entities`
        : 'All entities already have canonical IDs'
    );
  }, [updateActiveAge, onNotify]);

  const propagateEntityToOtherAges = useCallback(
    (
      kind: 'node' | 'unit',
      entityId: string,
      fields: ('coords' | 'name' | 'faction' | 'notes' | 'canonicalId')[] = [
        'coords',
        'name',
        'faction',
        'notes',
        'canonicalId',
      ]
    ) => {
      let msg = '';
      commit((w) => {
        const res = propagateEntityAcrossAges(w.ages, w.activeAgeId, kind, entityId, { fields });
        msg =
          res.updatedEntities > 0
            ? `Propagated changes to ${res.updatedEntities} matching record${res.updatedEntities === 1 ? '' : 's'} across ${res.updatedAges} other Age${res.updatedAges === 1 ? '' : 's'}`
            : 'No matching lineage entities found in other Ages';
        return { ...w, ages: res.ages };
      });
      if (msg) onNotify?.(msg);
    },
    [commit, onNotify]
  );

  const autoWireActiveAgeGraph = useCallback(() => {
    let summary = '';
    updateActiveAge((a) => {
      const res = autoWireRelations(a);
      summary = res.summary;
      return res.age;
    }, true);
    if (summary) onNotify?.(summary);
  }, [updateActiveAge, onNotify]);

  // --- Grand Strategy Tech & Build Queue Actions ---
  const unlockTechForFaction = useCallback(
    (faction: FactionId, techId: string) => {
      let label = techId;
      commit((w) => {
        const node = getTechNode(techId, w.customTechs);
        if (node) label = node.name;
        return {
          ...w,
          ages: w.ages.map((a) =>
            a.id === w.activeAgeId
              ? {
                  ...a,
                  strategy: unlockFactionTech(ensureAgeStrategy(a), faction, techId, w.customTechs),
                }
              : a
          ),
        };
      }, true);
      onNotify?.(`Unlocked doctrine "${label}" for ${faction}`);
    },
    [commit, onNotify]
  );

  const startResearchForFaction = useCallback(
    (faction: FactionId, techId: string, provingNodeId?: string) => {
      let label = techId;
      let started = false;
      commit((w) => {
        const node = getTechNode(techId, w.customTechs);
        if (node) label = node.name;
        return {
          ...w,
          ages: w.ages.map((a) => {
            if (a.id !== w.activeAgeId) return a;
            const prevStrat = ensureAgeStrategy(a);
            const nextStrat = startResearchProject(a, faction, techId, {
              provingNodeId,
              localPlans: w.localPlans,
              timeline: w.timeline,
              worldVars: w.worldVars,
              rulebook: w.rulebook,
              customTechs: w.customTechs,
            });
            started = nextStrat !== prevStrat;
            return {
              ...a,
              strategy: nextStrat,
            };
          }),
        };
      }, true);
      onNotify?.(
        started
          ? `Researching "${label}" (${faction})${provingNodeId ? ' · Proving site anchored' : ''}`
          : `Requirements not met for "${label}" under current rulebook strictness`
      );
    },
    [commit, onNotify]
  );

  const addStrategicBuildOrder = useCallback(
    (
      order: Omit<StrategicBuildOrder, 'id' | 'createdAt' | 'turnsDone' | 'status'>
    ) => {
      const created = createBuildOrder({
        faction: order.faction,
        kind: order.kind,
        title: order.title,
        targetLon: order.targetLon,
        targetLat: order.targetLat,
        endLon: order.endLon,
        endLat: order.endLat,
        notes: order.notes,
      });
      updateActiveAge((a) => {
        const strat = ensureAgeStrategy(a);
        return {
          ...a,
          strategy: {
            ...strat,
            buildQueue: [created, ...strat.buildQueue],
          },
        };
      }, true);
      onNotify?.(`Queued strategic build: ${created.title}`);
    },
    [updateActiveAge, onNotify]
  );

  const advanceActiveAgeStrategyTurn = useCallback(() => {
    let msg = '';
    commit((w) => {
      return {
        ...w,
        ages: w.ages.map((a) => {
          if (a.id !== w.activeAgeId) return a;
          const res = advanceStrategyTurn(a, {
            localPlans: w.localPlans,
            timeline: w.timeline,
            worldVars: w.worldVars,
            rulebook: w.rulebook,
            customTechs: w.customTechs,
          });
          const parts: string[] = [];
          if (res.completedTechs.length > 0) {
            parts.push(
              `${res.completedTechs.length} tech${res.completedTechs.length === 1 ? '' : 's'} unlocked`
            );
          }
          if (res.completedBuilds.length > 0) {
            parts.push(
              `${res.completedBuilds.length} build${res.completedBuilds.length === 1 ? '' : 's'} ready to deploy`
            );
          }
          msg =
            parts.length > 0
              ? `Strategic turn advanced — ${parts.join(', ')}`
              : 'Strategic turn advanced (+1 progress)';
          return {
            ...a,
            strategy: res.strategy,
          };
        }),
      };
    }, true);
    if (msg) onNotify?.(msg);
  }, [commit, onNotify]);

  const commitStrategicBuildOrder = useCallback(
    (orderId: string) => {
      let summary = '';
      updateActiveAge((a) => {
        const res = materializeBuildOrder(a, orderId);
        if (!res) return a;
        summary = res.summary;
        return res.age;
      }, true);
      if (summary) onNotify?.(summary);
    },
    [updateActiveAge, onNotify]
  );

  const deleteStrategicBuildOrder = useCallback(
    (orderId: string) => {
      updateActiveAge((a) => {
        const strat = ensureAgeStrategy(a);
        return {
          ...a,
          strategy: {
            ...strat,
            buildQueue: strat.buildQueue.filter((o) => o.id !== orderId),
          },
        };
      }, true);
    },
    [updateActiveAge]
  );

  // --- Optional Local Disk Backup / Restore (/api/local-worlds) ---
  const saveWorldToDisk = useCallback(async () => {
    try {
      const current = worldRef.current;
      const resp = await fetch(`/api/local-worlds/${encodeURIComponent(current.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(current),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { path?: string; bytes?: number };
      const kb = Math.round((data.bytes || 0) / 1024);
      onNotify?.(`Saved local disk backup (${kb} KB → ${data.path || '.local_worlds/'})`);
    } catch {
      onNotify?.('Could not reach local server for disk backup (IndexedDB still active)');
    }
  }, [onNotify]);

  const loadWorldFromDisk = useCallback(
    async (worldId: string) => {
      try {
        const resp = await fetch(`/api/local-worlds/${encodeURIComponent(worldId)}`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const parsed = (await resp.json()) as Partial<WorldState>;
        const normalized = normalizeWorld(parsed);
        await saveWorldToDb(normalized);
        setActiveProjectId(normalized.id);
        setWorld(normalized);
        setUndoStack([]);
        setRedoStack([]);
        refreshProjectList();
        onNotify?.(`Restored "${normalized.title}" from local disk`);
      } catch {
        onNotify?.('Failed to restore world backup from disk');
      }
    },
    [refreshProjectList, onNotify]
  );

  const addTerrainPatch = useCallback(
    (patch: TerrainArtPatch) => {
      commit((w) => ({
        ...w,
        terrainPatches: [patch, ...(w.terrainPatches || []).filter((p) => p.id !== patch.id)],
      }));
      onNotify?.(`Painted terrain patch: ${patch.name}`);
      return patch;
    },
    [commit, onNotify]
  );

  const updateTerrainPatch = useCallback(
    (id: string, patchUpdate: Partial<TerrainArtPatch>) => {
      setWorld((w) => ({
        ...w,
        updatedAt: new Date().toISOString(),
        terrainPatches: (w.terrainPatches || []).map((p) =>
          p.id === id ? { ...p, ...patchUpdate } : p
        ),
      }));
    },
    []
  );

  const deleteTerrainPatch = useCallback(
    (id: string) => {
      commit((w) => ({
        ...w,
        terrainPatches: (w.terrainPatches || []).filter((p) => p.id !== id),
      }));
      onNotify?.('Removed terrain art patch');
    },
    [commit, onNotify]
  );

  const paintTerrainPatchAt = useCallback(
    (
      id: string | null,
      lon: number,
      lat: number,
      brush: TerrainBrushKind,
      radiusCells = 1.2
    ): boolean => {
      let painted = false;
      setWorld((w) => {
        const list = w.terrainPatches || [];
        if (list.length === 0) return w;
        const target =
          (id ? list.find((p) => p.id === id && p.visible) : null) ||
          list.find(
            (p) =>
              p.visible &&
              lon >= p.bounds[0] &&
              lon <= p.bounds[2] &&
              lat >= p.bounds[1] &&
              lat <= p.bounds[3]
          );
        if (!target) return w;
        const nextPatch = applyTerrainBrushToPatch(target, lon, lat, brush, radiusCells);
        if (!nextPatch) return w;
        painted = true;
        return {
          ...w,
          updatedAt: new Date().toISOString(),
          terrainPatches: list.map((p) => (p.id === target.id ? nextPatch : p)),
        };
      });
      return painted;
    },
    []
  );

  // --- Open Rulebook, Custom Tech Blueprints & World Progression Events ---
  const updateRulebook = useCallback(
    (next: WorldRulebookConfig) => {
      const resolved = resolveEffectiveRulebook(next);
      commit((w) => ({
        ...w,
        rulebook: resolved,
      }));
      onNotify?.(`Updated rulebook (${resolved.combatAlgorithm} · ${resolved.strictness})`);
    },
    [commit, onNotify]
  );

  const resetRulebook = useCallback(() => {
    commit((w) => ({
      ...w,
      rulebook: resolveEffectiveRulebook(DEFAULT_RULEBOOK_CONFIG),
    }));
    onNotify?.('Restored default rulebook & constants');
  }, [commit, onNotify]);

  const addCustomTech = useCallback(
    (tech: CustomTechBlueprint) => {
      commit((w) => ({
        ...w,
        customTechs: [tech, ...(w.customTechs || []).filter((t) => t.id !== tech.id)],
      }));
      onNotify?.(`Added custom tech blueprint: ${tech.name}`);
      return tech;
    },
    [commit, onNotify]
  );

  const deleteCustomTech = useCallback(
    (techId: string) => {
      commit((w) => ({
        ...w,
        customTechs: (w.customTechs || []).filter((t) => t.id !== techId),
      }));
      onNotify?.('Removed custom tech blueprint');
    },
    [commit, onNotify]
  );

  const addProgressionEvent = useCallback(
    (ev: WorldProgressionEvent) => {
      commit((w) => ({
        ...w,
        progressionEvents: [
          ev,
          ...(w.progressionEvents || []).filter((e) => e.id !== ev.id),
        ],
      }));
      onNotify?.(`Authored world event: ${ev.title}`);
      return ev;
    },
    [commit, onNotify]
  );

  const resolveProgressionEvent = useCallback(
    (eventId: string, choiceId: string, opts?: { focus?: ManifestFocus | null; faction?: FactionId }) => {
      let summary = '';
      commit((w) => {
        const stored = w.progressionEvents || [];
        const baseEvent =
          stored.find((e) => e.id === eventId) ||
          BUILTIN_PROGRESSION_EVENTS.find((e) => e.id === eventId);
        if (!baseEvent) return w;
        const choice = baseEvent.choices.find((c) => c.id === choiceId);
        if (!choice) return w;

        const curAge = w.ages.find((a) => a.id === w.activeAgeId) || w.ages[0];
        const curYear = curAge?.meta.year ?? 124;
        const curSeason = curAge?.meta.season || 'spring';
        const nowIso = new Date().toISOString();

        const updatedEvent: WorldProgressionEvent = {
          ...baseEvent,
          resolvedChoiceId: choice.id,
          triggeredYear: curYear,
        };
        const existsInStored = stored.some((e) => e.id === eventId);
        const nextEvents = existsInStored
          ? stored.map((e) => (e.id === eventId ? updatedEvent : e))
          : [...stored, updatedEvent];

        const nextVars = choice.varUpdates
          ? { ...(w.worldVars || {}), ...choice.varUpdates }
          : w.worldVars || {};

        let nextTimeline = w.timeline;
        if (choice.timelineTitle) {
          const tlCategory: TimelineEvent['category'] =
            baseEvent.category === 'tech' ? 'economic' : baseEvent.category;
          const tlEvent: TimelineEvent = {
            id: makeId('tl'),
            year: curYear,
            season: curSeason,
            title: choice.timelineTitle,
            category: tlCategory,
            text: choice.timelineText || choice.description,
          };
          nextTimeline = [...w.timeline, tlEvent].sort((a, b) => a.year - b.year);
        }

        let nextMemories = w.memoryEntries || [];
        if (choice.memoryNote) {
          const mem: WorldMemoryEntry = {
            id: makeId('mem'),
            title: `${baseEvent.title}: ${choice.label}`,
            body: choice.memoryNote,
            kind: 'canon_fact',
            lifecycle: 'pinned',
            scope: 'world',
            tags: ['event', baseEvent.category, `Y${curYear}`],
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          nextMemories = [mem, ...nextMemories];
        }

        // Living World: make the decision physically appear on the map
        const lw = resolveLivingWorld(w.livingWorld);
        let nextAges = w.ages;
        let nextLog = w.manifestLog || [];
        if (lw.autoManifest && curAge) {
          const faction = opts?.faction || lw.faction;
          const recipes = resolveChoiceManifest(baseEvent, choice, w.manifestRecipeOverrides);
          const plan = planManifestation(
            curAge,
            faction,
            recipes,
            choiceManifestSeed(lw, eventId, choiceId),
            opts?.focus
          );
          if (plan.items.length) {
            const applied = applyManifestPlan(curAge, plan, {
              source: 'choice',
              sourceLabel: `${baseEvent.title} → ${choice.label}`,
              faction,
            });
            nextAges = w.ages.map((a) => (a.id === curAge.id ? applied.age : a));
            nextLog = [applied.entry, ...nextLog].slice(0, 240);
          }
        }

        summary = `Resolved "${baseEvent.title}" → ${choice.label}`;
        return {
          ...w,
          ages: nextAges,
          manifestLog: nextLog,
          progressionEvents: nextEvents,
          worldVars: nextVars,
          timeline: nextTimeline,
          memoryEntries: nextMemories,
        };
      }, true);
      if (summary) onNotify?.(summary);
    },
    [commit, onNotify]
  );

  // --- Living World: season ticks, organic growth, recipe & law editing ---
  const updateLivingWorld = useCallback(
    (patch: Partial<LivingWorldSettings>) => {
      setWorld((w) => ({
        ...w,
        updatedAt: new Date().toISOString(),
        livingWorld: { ...resolveLivingWorld(w.livingWorld), ...patch },
      }));
    },
    []
  );

  const manifestRecipesNow = useCallback(
    (
      recipes: ManifestRecipe[],
      sourceLabel: string,
      opts?: { source?: ManifestLogEntry['source']; focus?: ManifestFocus | null; faction?: FactionId; seed?: number }
    ) => {
      commit((w) => {
        const lw = resolveLivingWorld(w.livingWorld);
        const age = w.ages.find((a) => a.id === w.activeAgeId);
        if (!age) return w;
        const faction = opts?.faction || lw.faction;
        const plan = planManifestation(
          age,
          faction,
          recipes,
          opts?.seed ?? hashSeed(lw.seed, sourceLabel, lw.tickCount, (w.manifestLog || []).length),
          opts?.focus
        );
        if (!plan.items.length) return w;
        const applied = applyManifestPlan(age, plan, {
          source: opts?.source || 'manual',
          sourceLabel,
          faction,
        });
        return {
          ...w,
          ages: w.ages.map((a) => (a.id === age.id ? applied.age : a)),
          manifestLog: [applied.entry, ...(w.manifestLog || [])].slice(0, 240),
        };
      }, true);
    },
    [commit]
  );

  const tickLivingWorld = useCallback(
    (opts?: { focus?: ManifestFocus | null; faction?: FactionId }) => {
      let note = '';
      commit((w) => {
        const lw = resolveLivingWorld(w.livingWorld);
        const tick = lw.tickCount + 1;
        const faction = opts?.faction || lw.faction;
        const entries: ManifestLogEntry[] = [];
        let seasonLabel = '';
        let seasonYear = 0;
        let seasonName = '';

        const ages = w.ages.map((a) => {
          if (a.id !== w.activeAgeId) return a;
          const ns = nextSeason(a.meta.season, a.meta.year);
          seasonYear = ns.year;
          seasonName = ns.season;
          seasonLabel = `${ns.season} Y${ns.year}`;
          let age: AgeEra = { ...a, meta: { ...a.meta, season: ns.season, year: ns.year } };

          // 1. Long-term research & construction progress
          const sres = advanceStrategyTurn(age, {
            localPlans: w.localPlans,
            timeline: w.timeline,
            worldVars: w.worldVars,
            rulebook: w.rulebook,
            customTechs: w.customTechs,
          });
          age = { ...age, strategy: sres.strategy };

          // 2. Finished builds rise onto the map by themselves
          if (lw.autoCommitBuilds) {
            const ready = (age.strategy?.buildQueue || []).filter((b) => b.status === 'completed');
            for (const order of ready) {
              const m = materializeBuildOrder(age, order.id);
              if (!m) continue;
              age = m.age;
              const items: ManifestLogItem[] = [];
              if (m.createdKind === 'node') {
                const n = age.nodes.find((x) => x.id === m.createdId);
                if (n) items.push({ kind: 'node', id: n.id, label: n.name, lon: n.lon, lat: n.lat, why: 'Strategic build completed' });
              } else if (m.createdKind === 'unit') {
                const u = age.units.find((x) => x.id === m.createdId);
                if (u) items.push({ kind: 'unit', id: u.id, label: u.label, lon: u.lon, lat: u.lat, why: 'Mobilization completed' });
              } else {
                const l = age.lines.find((x) => x.id === m.createdId);
                if (l && l.pts.length) {
                  const mid = l.pts[Math.floor(l.pts.length / 2)];
                  items.push({ kind: 'line', id: l.id, label: l.label, lon: mid[0], lat: mid[1], pts: l.pts, why: 'Corridor construction completed' });
                }
              }
              if (items.length) {
                entries.push({
                  id: makeId('mf'),
                  at: new Date().toISOString(),
                  year: ns.year,
                  season: ns.season,
                  ageId: a.id,
                  source: 'build',
                  sourceLabel: `Build finished: ${order.title}`,
                  faction: order.faction,
                  items,
                });
              }
            }
          }

          // 3. Organic growth from open, data-driven growth laws (weighted by active Living Directive)
          if (lw.pulseIntensity > 0) {
            const baseLaws = getEffectiveGrowthLaws(w.growthLaws);
            const laws = w.livingOrganism
              ? applyDirectiveToGrowthLaws(baseLaws, w.livingOrganism.activeDirective)
              : baseLaws;
            const pulse = planLivingWorldPulse({
              age,
              faction,
              laws,
              intensity: lw.pulseIntensity,
              seed: hashSeed(lw.seed, tick, a.id),
              focus: opts?.focus,
              worldVars: w.worldVars,
              localPlans: w.localPlans,
              timeline: w.timeline,
            });
            if (pulse.plan.items.length) {
              const applied = applyManifestPlan(age, pulse.plan, {
                source: 'pulse',
                sourceLabel: `${seasonLabel} growth · ${pulse.fired.map((f) => f.label).join(', ')}`,
                faction,
              });
              age = applied.age;
              entries.push(applied.entry);
            }
          }
          return age;
        });

        // 4. Advance Living Organism State (coupled Pulse, Multi-Stage Situations, Faction Agendas & Tipping Points)
        let nextLivingOrganism = w.livingOrganism;
        let finalAges = ages;
        if (nextLivingOrganism && seasonLabel) {
          const activeAfterGrowth = finalAges.find((a) => a.id === w.activeAgeId);
          if (activeAfterGrowth) {
            const loTick = advanceLivingOrganismTick({
              age: activeAfterGrowth,
              state: nextLivingOrganism,
              seasonLabel,
              manifestEntries: entries,
            });
            nextLivingOrganism = loTick.state;
            if (loTick.autoRecipes.length > 0) {
              finalAges = finalAges.map((a) => {
                if (a.id !== w.activeAgeId) return a;
                let updated = a;
                for (const tip of loTick.autoRecipes) {
                  const plan = planManifestation(
                    updated,
                    tip.faction,
                    tip.recipes,
                    hashSeed(lw.seed, tick, tip.sourceLabel),
                    opts?.focus
                  );
                  if (plan.items.length > 0) {
                    const applied = applyManifestPlan(updated, plan, {
                      source: 'choice',
                      sourceLabel: tip.sourceLabel,
                      faction: tip.faction,
                    });
                    updated = applied.age;
                    entries.push(applied.entry);
                  }
                }
                return updated;
              });
            }
          }
        }

        const itemCount = entries.reduce((s, e) => s + e.items.length, 0);
        let timeline = w.timeline;
        if (itemCount > 0 && seasonYear) {
          timeline = [
            ...w.timeline,
            {
              id: makeId('tl'),
              year: seasonYear,
              season: seasonName.toLowerCase(),
              title: `${seasonLabel} — The World Unfolds`,
              category: 'economic' as const,
              text: summarizeSeason(entries, seasonLabel),
              anchor: entries[0]?.items[0]
                ? ([entries[0].items[0].lon, entries[0].items[0].lat, 6] as [number, number, number])
                : undefined,
            },
          ].sort((x, y) => x.year - y.year);
        }
        note = itemCount
          ? `${seasonLabel}: ${itemCount} new thing${itemCount === 1 ? '' : 's'} appeared on the map`
          : `${seasonLabel}: a quiet season`;
        return {
          ...w,
          ages: finalAges,
          timeline,
          manifestLog: [...entries, ...(w.manifestLog || [])].slice(0, 240),
          livingWorld: { ...lw, tickCount: tick },
          livingOrganism: nextLivingOrganism,
        };
      }, true);
      if (note) onNotify?.(note);
    },
    [commit, onNotify]
  );

  // ── Living Organism Play Mode Actions ──────────────────────────────────────

  const startLivingOrganismRun = useCallback(
    (opts: {
      faction: FactionId;
      directive: LivingDirectiveId;
      runLabel?: string;
      forkAge?: boolean;
      rulesLocked?: boolean;
    }) => {
      let targetAgeLabel = '';
      commit((w) => {
        const baseAge = w.ages.find((a) => a.id === w.activeAgeId) || w.ages[0];
        if (!baseAge) return w;
        let activeAgeId = baseAge.id;
        let targetAge = baseAge;
        let nextAges = w.ages;

        if (opts.forkAge) {
          const cloned = cloneSafe(baseAge);
          const forkedId = makeId('age');
          cloned.id = forkedId;
          cloned.name = `Living Run: ${opts.runLabel || baseAge.name}`;
          nextAges = [...w.ages, cloned];
          activeAgeId = forkedId;
          targetAge = cloned;
        }
        targetAgeLabel = targetAge.name;
        const lw = resolveLivingWorld(w.livingWorld);
        const lo = createInitialLivingOrganismState(
          targetAge,
          opts.faction,
          opts.directive,
          opts.runLabel
        );
        lo.rulesLocked = opts.rulesLocked ?? true;
        return {
          ...w,
          ages: nextAges,
          activeAgeId,
          livingWorld: {
            ...lw,
            faction: opts.faction,
            pulseIntensity: (lw.pulseIntensity > 0 ? lw.pulseIntensity : 1) as 0 | 1 | 2 | 3,
          },
          livingOrganism: lo,
        };
      }, true);
      onNotify?.(`Living World started on "${targetAgeLabel}"`);
    },
    [commit, onNotify]
  );

  const setLivingDirective = useCallback(
    (directive: LivingDirectiveId) => {
      commit((w) => {
        if (!w.livingOrganism) return w;
        const activeAge = w.ages.find((a) => a.id === w.activeAgeId);
        const seasonLabel = activeAge ? `${activeAge.meta.season || 'Spring'} Y${activeAge.meta.year}` : w.livingOrganism.pulse.seasonLabel;
        return {
          ...w,
          livingOrganism: {
            ...w.livingOrganism,
            activeDirective: directive,
            chronicle: [
              {
                id: makeId('chr'),
                seasonLabel,
                headline: `Directive shifted: ${directive.replace(/_/g, ' ')}`,
                detail: 'Seasonal growth laws and faction posture will adapt from next turn.',
                kind: 'decision' as const,
              },
              ...w.livingOrganism.chronicle,
            ].slice(0, 80),
          },
        };
      }, false);
      onNotify?.(`Realm directive updated: ${directive.replace(/_/g, ' ')}`);
    },
    [commit, onNotify]
  );

  const setLivingRulesLocked = useCallback(
    (locked: boolean) => {
      commit((w) => {
        if (!w.livingOrganism) return w;
        return {
          ...w,
          livingOrganism: {
            ...w.livingOrganism,
            rulesLocked: locked,
          },
        };
      }, false);
      onNotify?.(
        locked
          ? 'Rules locked: Decisions Only mode active'
          : 'Rules unlocked: Direct map editing enabled'
      );
    },
    [commit, onNotify]
  );

  const resolveLivingSituation = useCallback(
    (situationId: string, choiceId: string, opts?: { focus?: ManifestFocus | null }) => {
      let summary = '';
      commit((w) => {
        if (!w.livingOrganism) return w;
        const activeAge = w.ages.find((a) => a.id === w.activeAgeId);
        const seasonLabel = activeAge
          ? `${activeAge.meta.season || 'Spring'} Y${activeAge.meta.year}`
          : w.livingOrganism.pulse.seasonLabel;
        const res = resolveLivingSituationChoice({
          state: w.livingOrganism,
          situationId,
          choiceId,
          seasonLabel,
        });
        if (!res.appliedLabel) return w;
        summary = res.appliedLabel;
        const lw = resolveLivingWorld(w.livingWorld);
        let nextAges = w.ages;
        let nextManifestLog = w.manifestLog || [];
        let createdCount = 0;

        if (activeAge && res.recipes.length > 0) {
          const plan = planManifestation(
            activeAge,
            lw.faction,
            res.recipes,
            hashSeed(lw.seed, situationId, choiceId, lw.tickCount),
            opts?.focus
          );
          if (plan.items.length > 0) {
            const applied = applyManifestPlan(activeAge, plan, {
              source: 'choice',
              sourceLabel: res.appliedLabel,
              faction: lw.faction,
            });
            createdCount = applied.entry.items.length;
            nextAges = w.ages.map((a) => (a.id === activeAge.id ? applied.age : a));
            nextManifestLog = [applied.entry, ...nextManifestLog].slice(0, 240);
          }
        }

        const nextVars = { ...(w.worldVars || {}), ...res.worldVarPatch };
        const nextMemories = res.memoryNote
          ? [
              {
                ...res.memoryNote,
                id: makeId('mem'),
                ageId: w.activeAgeId,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              ...(w.memoryEntries || []),
            ].slice(0, 180)
          : w.memoryEntries || [];

        if (createdCount > 0) {
          summary = `${res.appliedLabel} — ${createdCount} new feature${createdCount === 1 ? '' : 's'} placed on map`;
        }

        return {
          ...w,
          ages: nextAges,
          worldVars: nextVars,
          memoryEntries: nextMemories,
          manifestLog: nextManifestLog,
          livingOrganism: res.state,
        };
      }, true);
      if (summary) onNotify?.(summary);
    },
    [commit, onNotify]
  );

  const upsertCustomLivingSituation = useCallback(
    (situation: LivingSituation) => {
      commit((w) => {
        if (!w.livingOrganism) return w;
        const exists = w.livingOrganism.situations.some((s) => s.id === situation.id);
        const nextSits = exists
          ? w.livingOrganism.situations.map((s) => (s.id === situation.id ? situation : s))
          : [situation, ...w.livingOrganism.situations];
        return {
          ...w,
          livingOrganism: {
            ...w.livingOrganism,
            situations: nextSits,
          },
        };
      }, true);
      onNotify?.(`Saved situation "${situation.title}"`);
    },
    [commit, onNotify]
  );

  const setChoiceManifestOverride = useCallback(
    (choiceId: string, recipes: ManifestRecipe[] | null) => {
      commit((w) => {
        const next = { ...(w.manifestRecipeOverrides || {}) };
        if (recipes) next[choiceId] = recipes;
        else delete next[choiceId];
        return { ...w, manifestRecipeOverrides: next };
      }, true);
    },
    [commit]
  );

  const upsertGrowthLaw = useCallback(
    (law: LivingGrowthLaw) => {
      commit((w) => ({
        ...w,
        growthLaws: [law, ...(w.growthLaws || []).filter((l) => l.id !== law.id)],
      }), true);
    },
    [commit]
  );

  const resetGrowthLaw = useCallback(
    (lawId: string) => {
      commit((w) => ({
        ...w,
        growthLaws: (w.growthLaws || []).filter((l) => l.id !== lawId),
      }), true);
    },
    [commit]
  );

  // --- Unified Chat Threads, Memory Vault & Knowledge Interchange ---
  const upsertChatThread = useCallback((thread: ChatThreadRecord) => {
    setWorld((w) => {
      const list = w.chatThreads || [];
      const next = [thread, ...list.filter((t) => t.id !== thread.id)];
      return {
        ...w,
        updatedAt: new Date().toISOString(),
        chatThreads: next,
      };
    });
  }, []);

  const deleteChatThread = useCallback(
    (id: string) => {
      commit((w) => ({
        ...w,
        chatThreads: (w.chatThreads || []).filter((t) => t.id !== id),
      }));
      onNotify?.('Deleted chat thread');
    },
    [commit, onNotify]
  );

  const updateChatCustomInstructions = useCallback(
    (instructions: string) => {
      setWorld((w) => ({
        ...w,
        updatedAt: new Date().toISOString(),
        chatCustomInstructions: instructions,
      }));
    },
    []
  );

  const updateChatStylePrefs = useCallback(
    (patch: Partial<ChatStylePrefs>) => {
      setWorld((w) => ({
        ...w,
        updatedAt: new Date().toISOString(),
        chatStylePrefs: {
          freeform: false,
          verbosity: 'balanced',
          includeGroundRules: true,
          ...(w.chatStylePrefs || {}),
          ...patch,
        },
      }));
    },
    []
  );

  const upsertCustomChatMode = useCallback(
    (mode: ChatModeDefinition) => {
      const cleanId =
        mode.id.trim() ||
        `mode_${mode.label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '')}_${Date.now().toString(36).slice(-4)}`;
      const saved: ChatModeDefinition = {
        ...mode,
        id: cleanId,
        label: mode.label.trim() || 'Custom Mode',
        shortLabel: (mode.shortLabel || mode.label).trim().slice(0, 18) || 'Custom',
      };
      commit((w) => {
        const list = w.customChatModes || [];
        const exists = list.some((m) => m.id === saved.id);
        return {
          ...w,
          customChatModes: exists
            ? list.map((m) => (m.id === saved.id ? saved : m))
            : [...list, saved],
        };
      }, false);
      onNotify?.(`Saved chat mode "${saved.label}"`);
      return saved;
    },
    [commit, onNotify]
  );

  const deleteOrResetCustomChatMode = useCallback(
    (modeId: string) => {
      commit((w) => ({
        ...w,
        customChatModes: (w.customChatModes || []).filter((m) => m.id !== modeId),
      }), false);
      onNotify?.('Reset / removed chat mode override');
    },
    [commit, onNotify]
  );

  const addMemoryEntry = useCallback(
    (entry: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
      const nowIso = new Date().toISOString();
      const created: WorldMemoryEntry = {
        ...entry,
        id: makeId('mem'),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      commit((w) => ({
        ...w,
        memoryEntries: [created, ...(w.memoryEntries || [])],
      }));
      onNotify?.(`Saved to Memory Vault: ${created.title}`);
      return created;
    },
    [commit, onNotify]
  );

  const updateMemoryEntry = useCallback(
    (id: string, patch: Partial<WorldMemoryEntry>) => {
      const nowIso = new Date().toISOString();
      commit((w) => ({
        ...w,
        memoryEntries: (w.memoryEntries || []).map((m) =>
          m.id === id ? { ...m, ...patch, updatedAt: nowIso } : m
        ),
      }));
    },
    [commit]
  );

  const deleteMemoryEntry = useCallback(
    (id: string) => {
      commit((w) => ({
        ...w,
        memoryEntries: (w.memoryEntries || []).filter((m) => m.id !== id),
      }));
      onNotify?.('Removed memory entry');
    },
    [commit, onNotify]
  );

  const sweepExpiredWorldMemories = useCallback(() => {
    let archivedCount = 0;
    commit((w) => {
      const res = sweepExpiredMemories(w.memoryEntries || []);
      archivedCount = res.archivedCount;
      if (archivedCount === 0) return w;
      return {
        ...w,
        memoryEntries: res.entries,
      };
    }, true);
    onNotify?.(
      archivedCount > 0
        ? `Archived ${archivedCount} expired working note${archivedCount === 1 ? '' : 's'}`
        : 'No expired memories to archive'
    );
  }, [commit, onNotify]);

  const importKnowledgeBundle = useCallback(
    (bundle: {
      docs: Omit<LibraryDocument, 'id' | 'updatedAt'>[];
      threads: ChatThreadRecord[];
      memories: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[];
    }) => {
      const nowIso = new Date().toISOString();
      const createdDocs: LibraryDocument[] = (bundle.docs || []).map((d) => ({
        ...d,
        id: makeId('doc'),
        updatedAt: nowIso,
      }));
      const createdMems: WorldMemoryEntry[] = (bundle.memories || []).map((m) => ({
        ...m,
        id: makeId('mem'),
        createdAt: nowIso,
        updatedAt: nowIso,
      }));
      const importedThreads: ChatThreadRecord[] = (bundle.threads || []).map((t) => ({
        ...t,
        id: t.id || makeId('talk'),
      }));

      commit((w) => {
        const existingThreads = w.chatThreads || [];
        const importedThreadIds = new Set(importedThreads.map((t) => t.id));
        return {
          ...w,
          libraryDocs: [...createdDocs, ...(w.libraryDocs || [])],
          chatThreads: [
            ...importedThreads,
            ...existingThreads.filter((t) => !importedThreadIds.has(t.id)),
          ],
          memoryEntries: [...createdMems, ...(w.memoryEntries || [])],
        };
      }, true);

      const parts: string[] = [];
      if (importedThreads.length) parts.push(`${importedThreads.length} chat${importedThreads.length === 1 ? '' : 's'}`);
      if (createdMems.length) parts.push(`${createdMems.length} memor${createdMems.length === 1 ? 'y' : 'ies'}`);
      if (createdDocs.length) parts.push(`${createdDocs.length} doc${createdDocs.length === 1 ? '' : 's'}`);
      onNotify?.(
        parts.length > 0 ? `Imported ${parts.join(', ')} into Library` : 'Nothing imported'
      );
    },
    [commit, onNotify]
  );

  return {
    world,
    activeAge,
    rawActiveAge,
    projects,
    hydrated,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    saveError,
    commandLog,
    apiAutoCommit,
    setApiAutoCommit,
    undo,
    redo,
    pushHistoryCheckpoint,
    switchProject,
    createProject,
    renameCurrentProject,
    updateBaseMapImage,
    deleteProject,
    setActiveAge,
    createAge,
    updateAgeGrowth,
    deleteAge,
    restoreDismissedSeedAges,
    setActiveTurnIndex,
    createTurn,
    deleteTurn,
    pullEntityFromAge,
    saveUnitToCatalog,
    saveNodeToCatalog,
    deleteCatalogItem,
    placeCatalogItemAt,
    updateMeta,
    addUnit,
    updateUnit,
    deleteUnit,
    addNode,
    updateNode,
    deleteNode,
    addLine,
    updateLine,
    deleteLine,
    addZone,
    updateZone,
    deleteZone,
    createGroup,
    updateGroup,
    moveGroupBy,
    deleteGroup,
    addEdge,
    updateEdge,
    deleteEdge,
    addCoupledFront,
    updateCoupledFront,
    deleteCoupledFront,
    bulkUpdateSelection,
    batchUpdateActiveAge,
    batchCreateForce,
    repairActiveAgeIntegrity,
    mergeDuplicatesInActiveAge,
    linkSamePlaceStack,
    ensureActiveAgeCanonicalIds,
    propagateEntityToOtherAges,
    autoWireActiveAgeGraph,
    unlockTechForFaction,
    startResearchForFaction,
    addStrategicBuildOrder,
    advanceActiveAgeStrategyTurn,
    commitStrategicBuildOrder,
    deleteStrategicBuildOrder,
    updateRulebook,
    resetRulebook,
    addCustomTech,
    deleteCustomTech,
    addProgressionEvent,
    resolveProgressionEvent,
    updateLivingWorld,
    manifestRecipesNow,
    tickLivingWorld,
    startLivingOrganismRun,
    setLivingDirective,
    setLivingRulesLocked,
    resolveLivingSituation,
    upsertCustomLivingSituation,
    setChoiceManifestOverride,
    upsertGrowthLaw,
    resetGrowthLaw,
    upsertChatThread,
    deleteChatThread,
    updateChatCustomInstructions,
    updateChatStylePrefs,
    upsertCustomChatMode,
    deleteOrResetCustomChatMode,
    addMemoryEntry,
    updateMemoryEntry,
    deleteMemoryEntry,
    sweepExpiredWorldMemories,
    importKnowledgeBundle,
    saveWorldToDisk,
    loadWorldFromDisk,
    dispatchCommand,
    dispatchCommandBatch,
    forkAgeWithBatch,
    saveCustomLayerPreset,
    deleteCustomLayerPreset,
    proposeCommand,
    acceptProposal,
    acceptAllProposals,
    rejectProposal,
    createLocalPlanForNode,
    updateLocalPlan,
    addLocalPlanFeature,
    updatePower,
    addPower,
    deletePower,
    updateRegion,
    addRegion,
    deleteRegion,
    addTimelineEvent,
    updateTimelineEvent,
    deleteTimelineEvent,
    addLibraryDoc,
    updateLibraryDoc,
    deleteLibraryDoc,
    addTerrainPatch,
    updateTerrainPatch,
    deleteTerrainPatch,
    paintTerrainPatchAt,
    addScenario,
    updateScenario,
    deleteScenario,
    saveSnapshot,
    restoreSnapshot,
    deleteSnapshot,
    exportWorldJson,
    importWorldJson,
    mergeIntoAge,
    resetToBaseline,
  };
}
