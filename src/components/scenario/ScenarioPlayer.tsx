import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  ListChecks,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  RotateCcw,
  Ruler,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Undo2,
  Upload,
  Users,
  Wrench,
} from 'lucide-react';
import {
  createInitialLayers,
  FACTION_COLORS,
  FACTION_LABELS,
  MAP_STYLE_META,
} from '../../data/seedWorld';
import type { RuntimeConfig } from '../../engine/config';
import { buildCompactWorldContext, queryAiKernel } from '../../engine/kernel';
import {
  BUILTIN_RULEPACK_PRESETS,
  COMBAT_ALGORITHM_META,
  resolveEffectiveRulebook,
} from '../../engine/registry';
import { buildScenarioAgeSlice } from '../../engine/scenarios';
import {
  buildDeterministicAdjudication,
  buildSyncPatchFromGameState,
  endFactionTurn,
  entrenchUnitAction,
  getUnitDoctrine,
  getUnitMoveRangeKm,
  initMatchState,
  moveUnitAction,
  previewCombat,
  projectSliceWithGameState,
  resolveCombatAction,
  runAiFactionTurn,
} from '../../engine/simulation';
import type {
  AgeEra,
  FactionId,
  LonLat,
  MapStyleId,
  MapTool,
  ScenarioGameState,
  ScenarioPhase,
  ScenarioPlayMode,
  SelectionTarget,
  TerrainArtPatch,
  WargameScenario,
  WorldRulebookConfig,
  WorldState,
} from '../../types/world';
import { makeId } from '../../utils/geo';
import {
  SituationMapCanvas,
  type SituationMapHandle,
  type WargameOverlayData,
} from '../map/SituationMapCanvas';

const SCENARIO_STYLE_ORDER: MapStyleId[] = [
  'imperial',
  'warroom',
  'satellite_ops',
  'maritime',
  'pastel_relief',
  'biome',
  'resource',
  'gallery',
  'tactical',
];

interface ScenarioPlayerProps {
  world: WorldState;
  activeAge: AgeEra;
  initialScenarioId?: string | null;
  mapStyle: MapStyleId;
  darkMode?: boolean;
  runtimeConfig?: RuntimeConfig;
  cacheEpoch?: number;
  rulebook?: WorldRulebookConfig;
  terrainPatches?: TerrainArtPatch[];
  onChangeMapStyle: (style: MapStyleId) => void;
  onExit: () => void;
  onOpenOmnibar: () => void;
  onOpenUnderTheHood?: (focusParamKey?: string) => void;
  onAddScenario: (scenario: Omit<WargameScenario, 'id' | 'updatedAt'>) => WargameScenario;
  onUpdateScenario: (id: string, patch: Partial<WargameScenario>) => void;
  onDeleteScenario: (id: string) => void;
  onMoveUnit: (id: string, lon: number, lat: number) => void;
  onMoveNode: (id: string, lon: number, lat: number) => void;
  onUpdateCoupledFrontArc: (id: string, arcPts: LonLat[]) => void;
  onPushHistory: () => void;
  onOpenLocalPlan: (planId: string) => void;
}

const PHASES: { id: ScenarioPhase; label: string }[] = [
  { id: 'briefing', label: 'Briefing' },
  { id: 'orders', label: 'Orders' },
  { id: 'movement', label: 'Movement' },
  { id: 'resolution', label: 'Resolution' },
];

const THEATER_PRESETS: {
  id: string;
  label: string;
  bounds: [number, number, number, number];
  view: { lon: number; lat: number; zoom: number };
}[] = [
  {
    id: 'thrace',
    label: 'Thrace & North Aegean',
    bounds: [21.5, 38.2, 31.2, 43.2],
    view: { lon: 26.4, lat: 41.0, zoom: 5.4 },
  },
  {
    id: 'west_med',
    label: 'Western Med & Gibraltar',
    bounds: [-10.5, 33.5, 16.5, 45.5],
    view: { lon: 2.5, lat: 39.2, zoom: 2.3 },
  },
  {
    id: 'levant',
    label: 'Levant, Suez & Arabia',
    bounds: [28.0, 22.0, 54.0, 39.0],
    view: { lon: 39.5, lat: 31.0, zoom: 1.6 },
  },
  {
    id: 'europe',
    label: 'Western & Central Europe',
    bounds: [-10.0, 42.0, 28.0, 57.5],
    view: { lon: 9.0, lat: 49.5, zoom: 1.45 },
  },
  {
    id: 'sahara',
    label: 'Maghreb, Sahara & Nile',
    bounds: [-17.5, 12.0, 36.0, 37.5],
    view: { lon: 11.0, lat: 25.5, zoom: 1.25 },
  },
];

const ALL_FACTIONS: FactionId[] = ['compact', 'turkey', 'greece', 'spain', 'france', 'other'];

interface PlannedMoveOrder {
  unitId: string;
  label: string;
  from: LonLat;
  to: LonLat;
}

export const ScenarioPlayer: React.FC<ScenarioPlayerProps> = ({
  world,
  activeAge,
  initialScenarioId,
  mapStyle,
  darkMode = false,
  runtimeConfig,
  cacheEpoch,
  rulebook,
  terrainPatches,
  onChangeMapStyle,
  onExit,
  onOpenOmnibar,
  onOpenUnderTheHood,
  onAddScenario,
  onUpdateScenario,
  onDeleteScenario,
  onMoveUnit,
  onMoveNode,
  onUpdateCoupledFrontArc,
  onPushHistory,
  onOpenLocalPlan,
}) => {
  const mapRef = useRef<SituationMapHandle>(null);
  const scenarios = world.scenarios || [];

  const [activeId, setActiveId] = useState<string>(
    () => initialScenarioId || scenarios[0]?.id || ''
  );
  const [trayOpen, setTrayOpen] = useState(true);
  const [trayTab, setTrayTab] = useState<'play' | 'brief' | 'orders' | 'composer'>('play');
  const [tool, setTool] = useState<MapTool>('select');
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [attackTargetId, setAttackTargetId] = useState<string | null>(null);
  const [matchBanner, setMatchBanner] = useState<string | null>(null);
  const [ordersDraft, setOrdersDraft] = useState('');
  const [refereeBusy, setRefereeBusy] = useState(false);
  const [refereeError, setRefereeError] = useState<string | null>(null);
  const [clickToMove, setClickToMove] = useState(false);
  const [autoPlayAi, setAutoPlayAi] = useState(true);

  // Tabletop Overhaul state: Undo history, Orders Planning mode, OOB Dock & CalcTrace Inspector
  const [historyStack, setHistoryStack] = useState<ScenarioGameState[]>([]);
  const [planningMode, setPlanningMode] = useState(false);
  const [plannedMoves, setPlannedMoves] = useState<PlannedMoveOrder[]>([]);
  const [oobOpen, setOobOpen] = useState(true);
  const [showCalcTrace, setShowCalcTrace] = useState(true);

  // Composer state
  const [newName, setNewName] = useState('');
  const [newBrief, setNewBrief] = useState('');
  const [newPresetId, setNewPresetId] = useState(THEATER_PRESETS[0].id);
  const [newFactions, setNewFactions] = useState<FactionId[]>(['compact', 'turkey', 'greece']);

  const scenario = useMemo(
    () => scenarios.find((s) => s.id === activeId) || scenarios[0] || null,
    [scenarios, activeId]
  );

  const flashBanner = (msg: string) => {
    setMatchBanner(msg);
  };

  // Clean focused operational layers (no worldbuilding clutter)
  const scenarioLayers = useMemo(() => {
    const base = createInitialLayers('operational');
    return {
      ...base,
      reviewFlags: false,
      story: false,
      fourth: false,
      houses: false,
      agri: false,
      tiers: false,
      powers: false,
      regions: false,
    };
  }, []);

  const targetAge = useMemo(
    () => world.ages.find((a) => a.id === scenario?.ageId) || activeAge,
    [world.ages, scenario?.ageId, activeAge]
  );

  const gameState: ScenarioGameState | null = scenario?.gameState || null;
  const isTurnPlayActive = Boolean(gameState && gameState.mode !== 'gm');

  // Effective Age for simulation math (uses base slice + isolated match state)
  const baseSliceResult = useMemo(() => {
    if (!scenario) {
      return { slicedAge: targetAge, hiddenEnemyCount: 0, totalTheaterUnits: targetAge.units.length };
    }
    return buildScenarioAgeSlice(targetAge, scenario);
  }, [targetAge, scenario]);

  const displayedAge = useMemo(() => {
    if (!gameState) return baseSliceResult.slicedAge;
    return projectSliceWithGameState(baseSliceResult.slicedAge, gameState);
  }, [baseSliceResult.slicedAge, gameState]);

  const effectiveRulebook = useMemo(
    () =>
      resolveEffectiveRulebook(
        rulebook || world.rulebook,
        scenario?.ruleOverrides,
        scenario?.scriptedTriggers
      ),
    [rulebook, world.rulebook, scenario?.ruleOverrides, scenario?.scriptedTriggers]
  );

  const effectiveTerrainPatches = useMemo(
    () => terrainPatches ?? world.terrainPatches ?? [],
    [terrainPatches, world.terrainPatches]
  );

  // Auto-frame the theater whenever the active scenario switches
  useEffect(() => {
    if (!scenario) return;
    setSelection(null);
    setAttackTargetId(null);
    setMatchBanner(null);
    setHistoryStack([]);
    setPlannedMoves([]);
    const timer = window.setTimeout(() => {
      mapRef.current?.flyTo(
        scenario.defaultView.lon,
        scenario.defaultView.lat,
        scenario.defaultView.zoom
      );
    }, 60);
    return () => window.clearTimeout(timer);
  }, [scenario?.id]);

  // Auto-trigger AI turn when in vs_ai mode and active faction is AI-controlled
  const isAiTurn = Boolean(
    gameState &&
      gameState.mode === 'vs_ai' &&
      !gameState.winner &&
      !gameState.humanFactions.includes(gameState.activeFaction)
  );

  // Automatic sequential AI turn execution when Auto-Play AI is enabled
  const aiLoopGuardRef = useRef<string>('');
  useEffect(() => {
    if (!autoPlayAi || !isAiTurn || !scenario || !gameState || gameState.winner) {
      aiLoopGuardRef.current = '';
      return;
    }
    const turnKey = `${scenario.id}|${gameState.roundNumber}|${gameState.activeFaction}`;
    if (aiLoopGuardRef.current === turnKey) return;
    aiLoopGuardRef.current = turnKey;
    const timer = window.setTimeout(() => {
      const aiFaction = gameState.activeFaction;
      const res = runAiFactionTurn(
        gameState,
        scenario,
        targetAge,
        aiFaction,
        world.localPlans,
        effectiveRulebook,
        effectiveTerrainPatches
      );
      updateGameState(res.state, true);
      setAttackTargetId(null);
      flashBanner(
        `AI (${FACTION_LABELS[aiFaction] || aiFaction}) took ${res.actionsTaken.length} action${res.actionsTaken.length === 1 ? '' : 's'}. Now ${FACTION_LABELS[res.state.activeFaction] || res.state.activeFaction}'s turn.`
      );
    }, 550);
    return () => window.clearTimeout(timer);
  }, [autoPlayAi, isAiTurn, scenario?.id, gameState?.roundNumber, gameState?.activeFaction, gameState?.winner]);

  const updateGameState = (next: ScenarioGameState, recordUndo = false) => {
    if (!scenario) return;
    if (recordUndo && gameState) {
      setHistoryStack((prev) => [...prev.slice(-24), gameState]);
    }
    onUpdateScenario(scenario.id, {
      gameState: next,
      turnNumber: next.roundNumber,
      objectives: scenario.objectives.map((o) => ({
        ...o,
        controlSide: next.objectiveOwners[o.id] || o.controlSide,
        completed: Boolean(
          next.objectiveOwners[o.id] &&
            scenario.playerFaction !== 'gm' &&
            next.objectiveOwners[o.id] === scenario.playerFaction
        ),
      })),
    });
  };

  const handleUndoStep = () => {
    if (!scenario || historyStack.length === 0) return;
    const prev = historyStack[historyStack.length - 1];
    setHistoryStack((s) => s.slice(0, -1));
    setPlannedMoves([]);
    setAttackTargetId(null);
    updateGameState(prev, false);
    flashBanner(`Rewound to Round ${prev.roundNumber} (${FACTION_LABELS[prev.activeFaction] || prev.activeFaction}).`);
  };

  const handleStartMatch = (mode: ScenarioPlayMode, humanSide?: FactionId) => {
    if (!scenario) return;
    const baseState = initMatchState(scenario, targetAge, {
      mode,
      humanFactions: mode === 'vs_ai' && humanSide ? [humanSide] : undefined,
    });
    setHistoryStack([]);
    setPlannedMoves([]);
    updateGameState(baseState, false);
    setSelection(null);
    setAttackTargetId(null);
    setTrayTab('play');
    flashBanner(
      mode === 'hotseat'
        ? `Hotseat started — ${FACTION_LABELS[baseState.activeFaction] || baseState.activeFaction} moves first.`
        : mode === 'vs_ai'
          ? `Skirmish started vs AI — you command ${FACTION_LABELS[baseState.humanFactions[0]] || baseState.humanFactions[0]}.`
          : 'GM Sandbox active — drag any unit freely.'
    );
  };

  const handleResetMatch = () => {
    if (!scenario || !gameState) return;
    const fresh = initMatchState(scenario, targetAge, {
      mode: gameState.mode,
      humanFactions: gameState.humanFactions,
      targetScore: gameState.targetScore,
    });
    setHistoryStack([]);
    setPlannedMoves([]);
    updateGameState(fresh, false);
    setSelection(null);
    setAttackTargetId(null);
    flashBanner('Match reset to initial deployment.');
  };

  const handleSyncToAtlas = () => {
    if (!gameState) return;
    onPushHistory();
    const patches = buildSyncPatchFromGameState(gameState);
    for (const p of patches) {
      onMoveUnit(p.unitId, p.lon, p.lat);
    }
    flashBanner(`Synced ${patches.length} unit positions back to Atlas Age "${targetAge.name}".`);
  };

  const handleSimUnitDrop = (unitId: string, lon: number, lat: number) => {
    if (!scenario || !gameState || gameState.mode === 'gm') {
      onMoveUnit(unitId, lon, lat);
      return;
    }
    if (planningMode) {
      const unit = targetAge.units.find((u) => u.id === unitId);
      const st = gameState.unitStates[unitId];
      if (!unit || !st || unit.side !== gameState.activeFaction) {
        flashBanner(`Select a ${FACTION_LABELS[gameState.activeFaction] || gameState.activeFaction} unit to plan orders.`);
        return;
      }
      setPlannedMoves((prev) => [
        ...prev.filter((o) => o.unitId !== unitId),
        { unitId, label: unit.label, from: [st.lon, st.lat], to: [lon, lat] },
      ]);
      flashBanner(`Queued movement order for ${unit.label}. Click Execute Orders when ready.`);
      return;
    }
    const res = moveUnitAction(
      gameState,
      scenario,
      targetAge,
      unitId,
      lon,
      lat,
      true,
      effectiveRulebook,
      effectiveTerrainPatches
    );
    if (res.error) {
      flashBanner(res.error);
      return;
    }
    updateGameState(res.state, true);
    if (res.event) flashBanner(res.event.summary);
  };

  const handleExecutePlannedOrders = () => {
    if (!scenario || !gameState || plannedMoves.length === 0) return;
    let cur = gameState;
    let executed = 0;
    for (const order of plannedMoves) {
      const res = moveUnitAction(
        cur,
        scenario,
        targetAge,
        order.unitId,
        order.to[0],
        order.to[1],
        true,
        effectiveRulebook,
        effectiveTerrainPatches
      );
      if (!res.error) {
        cur = res.state;
        executed++;
      }
    }
    setPlannedMoves([]);
    if (executed > 0) {
      updateGameState(cur, true);
      flashBanner(`Executed ${executed} planned movement order${executed === 1 ? '' : 's'}.`);
    } else {
      flashBanner('No planned orders could be executed (check range/domain).');
    }
  };

  const handleMapClickMove = (lon: number, lat: number) => {
    if (
      (clickToMove || planningMode) &&
      isTurnPlayActive &&
      gameState &&
      selection?.kind === 'unit'
    ) {
      const unit = targetAge.units.find((u) => u.id === selection.id);
      if (unit && unit.side === gameState.activeFaction) {
        handleSimUnitDrop(unit.id, lon, lat);
        return;
      }
    }
    setAttackTargetId(null);
    setSelection(null);
  };

  const handleCanvasSelect = (nextSel: SelectionTarget) => {
    // In turn-based mode, clicking an enemy while a friendly unit is selected sets it as attack target!
    if (
      isTurnPlayActive &&
      gameState &&
      selection?.kind === 'unit' &&
      nextSel?.kind === 'unit' &&
      nextSel.id !== selection.id
    ) {
      const att = targetAge.units.find((u) => u.id === selection.id);
      const tgt = targetAge.units.find((u) => u.id === nextSel.id);
      if (att && tgt && att.side === gameState.activeFaction && tgt.side !== gameState.activeFaction) {
        setAttackTargetId(tgt.id);
        return;
      }
    }
    setAttackTargetId(null);
    setSelection(nextSel);
  };

  const handleAttack = () => {
    if (!scenario || !gameState || selection?.kind !== 'unit' || !attackTargetId) return;
    const res = resolveCombatAction(
      gameState,
      scenario,
      targetAge,
      selection.id,
      attackTargetId,
      true,
      world.localPlans,
      effectiveRulebook,
      effectiveTerrainPatches
    );
    if (res.error) {
      flashBanner(res.error);
      return;
    }
    updateGameState(res.state, true);
    setAttackTargetId(null);
    if (res.event) flashBanner(res.event.summary);
  };

  const handleEntrench = () => {
    if (!gameState || selection?.kind !== 'unit') return;
    const res = entrenchUnitAction(gameState, targetAge, selection.id);
    if (res.error) {
      flashBanner(res.error);
      return;
    }
    updateGameState(res.state, true);
    const u = targetAge.units.find((x) => x.id === selection.id);
    flashBanner(`${u?.label || 'Unit'} dug in (+25% defense).`);
  };

  const handleEndTurn = () => {
    if (!scenario || !gameState || gameState.winner) return;
    setPlannedMoves([]);
    const afterEnd = endFactionTurn(
      gameState,
      scenario,
      targetAge,
      world.localPlans,
      effectiveRulebook,
      effectiveTerrainPatches
    );
    updateGameState(afterEnd, true);
    setAttackTargetId(null);
    if (afterEnd.winner) {
      flashBanner(`Victory: ${FACTION_LABELS[afterEnd.winner] || afterEnd.winner}!`);
    } else {
      flashBanner(
        `Turn passed to ${FACTION_LABELS[afterEnd.activeFaction] || afterEnd.activeFaction} (Round ${afterEnd.roundNumber}).`
      );
    }
  };

  const handleRunAiTurn = () => {
    if (!scenario || !gameState || gameState.winner) return;
    const aiFaction = gameState.activeFaction;
    const res = runAiFactionTurn(
      gameState,
      scenario,
      targetAge,
      aiFaction,
      world.localPlans,
      effectiveRulebook,
      effectiveTerrainPatches
    );
    updateGameState(res.state, true);
    setAttackTargetId(null);
    flashBanner(
      `AI (${FACTION_LABELS[aiFaction] || aiFaction}) took ${res.actionsTaken.length} action${res.actionsTaken.length === 1 ? '' : 's'}. Now ${FACTION_LABELS[res.state.activeFaction] || res.state.activeFaction}'s turn.`
    );
  };

  const advancePhase = () => {
    if (!scenario) return;
    if (isTurnPlayActive) {
      handleEndTurn();
      return;
    }
    const idx = PHASES.findIndex((p) => p.id === scenario.phase);
    if (idx < PHASES.length - 1) {
      onUpdateScenario(scenario.id, { phase: PHASES[idx + 1].id });
    } else {
      const nextTurn = scenario.turnNumber + 1;
      onUpdateScenario(scenario.id, {
        turnNumber: nextTurn,
        phase: 'briefing',
        turnLog: [
          ...scenario.turnLog,
          {
            id: makeId('tlog'),
            turn: nextTurn,
            phase: 'briefing',
            timestamp: new Date().toISOString(),
            summary: `Turn ${nextTurn} opened — review positions and issue new orders.`,
          },
        ],
      });
    }
  };

  const handleLogOrders = () => {
    if (!scenario || !ordersDraft.trim()) return;
    onUpdateScenario(scenario.id, {
      phase: 'movement',
      turnLog: [
        ...scenario.turnLog,
        {
          id: makeId('tlog'),
          turn: scenario.turnNumber,
          phase: 'orders',
          timestamp: new Date().toISOString(),
          summary: ordersDraft.trim(),
        },
      ],
    });
    setOrdersDraft('');
  };

  const handleAdjudicateTurn = async () => {
    if (!scenario || refereeBusy) return;
    const orderText =
      ordersDraft.trim() ||
      `Adjudicate Turn ${scenario.turnNumber} (${scenario.phase}) based on current unit deployments and objectives.`;
    setRefereeBusy(true);
    setRefereeError(null);
    try {
      const context = buildCompactWorldContext(world, displayedAge, {
        mapStyle,
        activeTab: 'map',
        selection,
        activeScenario: scenario,
      });
      const result = await queryAiKernel({
        prompt: orderText,
        mode: 'adjudicate',
        context,
      });
      onUpdateScenario(scenario.id, {
        phase: 'resolution',
        turnLog: [
          ...scenario.turnLog,
          {
            id: makeId('tlog'),
            turn: scenario.turnNumber,
            phase: 'resolution',
            timestamp: new Date().toISOString(),
            summary: ordersDraft.trim() || `Turn ${scenario.turnNumber} Resolution`,
            adjudication: result.reply,
          },
        ],
      });
      setOrdersDraft('');
    } catch {
      // Objective improvement: graceful deterministic fallback when offline / no API key
      const fallbackState =
        gameState || initMatchState(scenario, targetAge, { mode: 'gm' });
      const offlineText = buildDeterministicAdjudication(fallbackState, scenario, ordersDraft);
      onUpdateScenario(scenario.id, {
        phase: 'resolution',
        turnLog: [
          ...scenario.turnLog,
          {
            id: makeId('tlog'),
            turn: scenario.turnNumber,
            phase: 'resolution',
            timestamp: new Date().toISOString(),
            summary: ordersDraft.trim() || `Turn ${scenario.turnNumber} Local Resolution`,
            adjudication: `[Engine Umpire] ${offlineText}`,
          },
        ],
      });
      setOrdersDraft('');
    } finally {
      setRefereeBusy(false);
    }
  };

  const handleCreateScenario = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const preset = THEATER_PRESETS.find((p) => p.id === newPresetId) || THEATER_PRESETS[0];
    const created = onAddScenario({
      name: newName.trim(),
      subtitle: `${preset.label} · ${newFactions.map((f) => FACTION_LABELS[f] || f).join(', ')}`,
      briefing:
        newBrief.trim() ||
        `Focused operational scenario set in ${preset.label}. Only forces and installations within this theater are active.`,
      ageId: activeAge.id,
      bounds: preset.bounds,
      defaultView: preset.view,
      includedFactions: newFactions.length > 0 ? newFactions : ['compact', 'turkey'],
      includedUnitIds: [],
      includedNodeIds: [],
      includedFrontIds: [],
      includedLineIds: [],
      playerFaction: 'gm',
      fogOfWar: false,
      reconRadiusKm: 180,
      turnNumber: 1,
      phase: 'briefing',
      objectives: [
        {
          id: makeId('obj'),
          title: `Primary Objective — ${preset.label}`,
          lon: preset.view.lon,
          lat: preset.view.lat,
          completed: false,
        },
      ],
      turnLog: [
        {
          id: makeId('tlog'),
          turn: 1,
          phase: 'briefing',
          timestamp: new Date().toISOString(),
          summary: `Scenario "${newName.trim()}" initialized.`,
        },
      ],
    });
    setActiveId(created.id);
    setNewName('');
    setNewBrief('');
    setTrayTab('play');
  };

  const selectedUnit = useMemo(() => {
    if (selection?.kind !== 'unit') return null;
    return displayedAge.units.find((u) => u.id === selection.id) || null;
  }, [selection, displayedAge.units]);

  const selectedSimUnit = useMemo(() => {
    if (!gameState || !selectedUnit) return null;
    return gameState.unitStates[selectedUnit.id] || null;
  }, [gameState, selectedUnit]);

  const inRangeEnemies = useMemo(() => {
    if (!gameState || !selectedUnit || !selectedSimUnit || selectedSimUnit.destroyed) return [];
    if (gameState.mode !== 'gm' && selectedUnit.side !== gameState.activeFaction) return [];
    if (selectedSimUnit.hasAttacked) return [];
    return displayedAge.units
      .filter((u) => u.side !== selectedUnit.side)
      .map((u) => ({
        unit: u,
        preview: previewCombat(
          gameState,
          targetAge,
          selectedUnit.id,
          u.id,
          world.localPlans,
          effectiveRulebook,
          effectiveTerrainPatches
        ),
      }))
      .filter((x) => x.preview && x.preview.inRange);
  }, [
    gameState,
    selectedUnit,
    selectedSimUnit,
    displayedAge.units,
    targetAge,
    world.localPlans,
    effectiveRulebook,
    effectiveTerrainPatches,
  ]);

  const activeCombatPreview = useMemo(() => {
    if (!gameState || !selectedUnit || !attackTargetId) return null;
    return previewCombat(
      gameState,
      targetAge,
      selectedUnit.id,
      attackTargetId,
      world.localPlans,
      effectiveRulebook,
      effectiveTerrainPatches
    );
  }, [
    gameState,
    selectedUnit,
    attackTargetId,
    targetAge,
    world.localPlans,
    effectiveRulebook,
    effectiveTerrainPatches,
  ]);

  const attackTargetUnit = useMemo(() => {
    if (!attackTargetId) return null;
    return displayedAge.units.find((u) => u.id === attackTargetId) || null;
  }, [attackTargetId, displayedAge.units]);

  // Active faction units for Bottom Order-of-Battle (OOB) Tactical Roster Dock
  const activeFactionRoster = useMemo(() => {
    if (!gameState) return displayedAge.units.slice(0, 18).map((u) => ({ unit: u, sim: null }));
    const fac = gameState.mode === 'gm' ? null : gameState.activeFaction;
    return displayedAge.units
      .filter((u) => (!fac || u.side === fac) && !gameState.unitStates[u.id]?.destroyed)
      .map((u) => ({ unit: u, sim: gameState.unitStates[u.id] || null }))
      .sort((a, b) => (b.sim?.ap ?? 0) - (a.sim?.ap ?? 0));
  }, [displayedAge.units, gameState]);

  const handleSelectNextReadyUnit = () => {
    const ready = activeFactionRoster.filter((r) => !r.sim || r.sim.ap > 0.1 || !r.sim.hasAttacked);
    if (ready.length === 0) return;
    const curIdx =
      selection?.kind === 'unit' ? ready.findIndex((r) => r.unit.id === selection.id) : -1;
    const next = ready[(curIdx + 1) % ready.length];
    if (!next) return;
    setSelection({ kind: 'unit', id: next.unit.id });
    setAttackTargetId(null);
    const lon = next.sim?.lon ?? next.unit.lon;
    const lat = next.sim?.lat ?? next.unit.lat;
    mapRef.current?.flyTo(lon, lat, Math.max(4.0, scenario?.defaultView.zoom || 4.5));
  };

  const wargameOverlay: WargameOverlayData | null = useMemo(() => {
    if (!scenario) return null;
    const objectives = scenario.objectives.map((o) => ({
      id: o.id,
      title: o.title,
      lon: o.lon,
      lat: o.lat,
      owner: gameState ? gameState.objectiveOwners[o.id] : o.controlSide,
    }));

    let moveRing: WargameOverlayData['moveRing'] = null;
    let attackRing: WargameOverlayData['attackRing'] = null;
    if (isTurnPlayActive && gameState && selectedUnit && selectedSimUnit) {
      const doc = getUnitDoctrine(selectedUnit.type, effectiveRulebook);
      const moveKm = getUnitMoveRangeKm(selectedUnit, selectedSimUnit, targetAge, effectiveRulebook);
      if (selectedUnit.side === gameState.activeFaction && moveKm > 0) {
        moveRing = { lon: selectedSimUnit.lon, lat: selectedSimUnit.lat, radiusKm: moveKm };
      }
      if (selectedUnit.side === gameState.activeFaction && !selectedSimUnit.hasAttacked) {
        attackRing = { lon: selectedSimUnit.lon, lat: selectedSimUnit.lat, radiusKm: doc.attackRangeKm };
      }
    }

    const recentVectors = (gameState?.events || [])
      .slice(-8)
      .filter((e) => (e.kind === 'move' || e.kind === 'combat') && e.from && e.to)
      .map((e) => ({
        from: e.from!,
        to: e.to!,
        kind: e.kind as 'move' | 'combat',
      }));

    const plannedVectors = plannedMoves.map((pm) => ({
      from: pm.from,
      to: pm.to,
      kind: 'move' as const,
      color: '#e0b86b',
    }));

    return {
      objectives,
      moveRing,
      attackRing,
      actionVectors: [...recentVectors, ...plannedVectors],
    };
  }, [
    scenario,
    gameState,
    isTurnPlayActive,
    selectedUnit,
    selectedSimUnit,
    effectiveRulebook,
    targetAge,
    plannedMoves,
  ]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#eae5dc] dark:bg-[#11161d]">
      {/* Focused Full-Bleed Scenario Map */}
      <SituationMapCanvas
        ref={mapRef}
        age={displayedAge}
        baseMap={world.baseMap}
        mapStyle={mapStyle}
        darkMode={darkMode}
        scenarioBounds={scenario?.bounds || null}
        wargameOverlay={wargameOverlay}
        terrainPatches={effectiveTerrainPatches}
        onUnitMoveEnd={isTurnPlayActive ? handleSimUnitDrop : undefined}
        onMapClick={(clickToMove || planningMode) && isTurnPlayActive ? handleMapClickMove : undefined}
        runtimeConfig={runtimeConfig}
        cacheEpoch={cacheEpoch}
        proposals={[]}
        layers={scenarioLayers}
        tool={tool}
        placeKind="unit"
        activeStampItem={null}
        drawLineCategory="front"
        drawZoneCategory="zone"
        drawCoupledFrontMode={false}
        linkRelation="supplies"
        drawFaction="compact"
        selection={selection}
        multiSelection={[]}
        highlightFlaggedOnly={false}
        onSelect={handleCanvasSelect}
        onMultiSelect={() => {}}
        onPlaceAt={() => {}}
        onStampAt={() => {}}
        onDropPayloadAt={() => {}}
        onCommitLine={() => {}}
        onCommitZone={() => {}}
        onCommitLink={() => {}}
        onMoveUnit={isTurnPlayActive ? () => {} : onMoveUnit}
        onMoveNode={onMoveNode}
        onMoveGroupBy={() => {}}
        onToggleGroupCollapsed={() => {}}
        onUpdateLinePts={() => {}}
        onUpdateZonePts={() => {}}
        onUpdateCoupledFrontArc={onUpdateCoupledFrontArc}
        onPushHistory={onPushHistory}
        onOpenLocalPlan={onOpenLocalPlan}
      />

      {/* Top Floating Focused Wargame HUD */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2">
        {/* Left: Exit + Scenario Picker + Turn/Phase Stepper + Undo + Plan Mode */}
        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-2 rounded-2xl px-2.5 py-1.5 text-xs">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-2.5 py-1.5 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#1e2124] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Atlas Studio</span>
          </button>

          <div className="h-4 w-px bg-[#2c2f33]/12" />

          <select
            value={scenario?.id || ''}
            onChange={(e) => setActiveId(e.target.value)}
            className="max-w-[205px] rounded-xl bg-transparent px-1.5 py-1 font-display text-sm font-semibold text-[#24272b] focus:outline-none cursor-pointer"
          >
            {scenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>

          {scenario && isTurnPlayActive && gameState ? (
            <>
              <div className="h-4 w-px bg-[#2c2f33]/12 hidden md:block" />
              <div className="hidden md:flex items-center gap-1.5">
                <span className="font-mono-num text-[11px] font-semibold text-[#7b6137]">
                  R{gameState.roundNumber}
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[11px] font-semibold text-white"
                  style={{ backgroundColor: FACTION_COLORS[gameState.activeFaction] || '#666' }}
                >
                  <span>{FACTION_LABELS[gameState.activeFaction] || gameState.activeFaction}</span>
                  {isAiTurn && <Bot className="h-3 w-3" />}
                </span>

                {/* Instant vs Orders Planning Mode Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    setPlanningMode((v) => !v);
                    if (planningMode) setPlannedMoves([]);
                  }}
                  title="Queue movement orders for multiple units before executing them together"
                  className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    planningMode
                      ? 'border-[#8c7042] bg-[#8c7042]/18 text-[#6e542a] dark:text-[#e8c47a]'
                      : 'border-[#2c2f33]/14 bg-white/60 text-[#555a5e] hover:text-[#232629] dark:border-slate-600 dark:bg-slate-800/70 dark:text-slate-300'
                  }`}
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>{planningMode ? 'Plan Orders' : 'Instant'}</span>
                </button>

                {plannedMoves.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExecutePlannedOrders}
                    className="flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                  >
                    <Play className="h-3 w-3" />
                    Execute ({plannedMoves.length})
                  </button>
                )}

                <button
                  type="button"
                  disabled={historyStack.length === 0}
                  onClick={handleUndoStep}
                  title="Undo last wargame action or round"
                  className="rounded-xl border border-[#2c2f33]/14 p-1 text-[#555a5e] hover:text-[#232629] disabled:opacity-35 dark:border-slate-600 dark:text-slate-300"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>

                {isAiTurn ? (
                  <button
                    type="button"
                    onClick={handleRunAiTurn}
                    className="flex items-center gap-1 rounded-xl bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#faf7f0] hover:bg-[#1e2124] transition-colors whitespace-nowrap"
                  >
                    <Play className="h-3 w-3" />
                    <span>Run AI Turn</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleEndTurn}
                    disabled={Boolean(gameState.winner)}
                    className="flex items-center gap-0.5 rounded-xl bg-[#8c7042] px-2.5 py-1 text-[11px] font-medium text-[#faf7f0] hover:bg-[#755c35] disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    <span>End Turn</span>
                    <ChevronRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            </>
          ) : (
            scenario && (
              <>
                <div className="h-4 w-px bg-[#2c2f33]/12 hidden md:block" />
                <div className="hidden md:flex items-center gap-1">
                  <span className="font-mono-num text-[11px] font-semibold text-[#7b6137] px-1.5">
                    T{scenario.turnNumber}
                  </span>
                  {PHASES.map((p) => {
                    const active = scenario.phase === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onUpdateScenario(scenario.id, { phase: p.id })}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#8c7042]/18 text-[#4b3a1d] font-semibold'
                            : 'text-[#6c7074] hover:text-[#2c2f33]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={advancePhase}
                    title="Advance to next phase or turn"
                    className="ml-0.5 flex items-center gap-0.5 rounded-xl bg-[#8c7042] px-2.5 py-1 text-[11px] font-medium text-[#faf7f0] hover:bg-[#755c35] transition-colors whitespace-nowrap"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              </>
            )
          )}
        </div>

        {/* Right: Open Rulebook + Fog of War Seat + OOB Dock Toggle + Measure + Map Style + Tray Toggle */}
        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-1.5 rounded-2xl px-2 py-1.5 text-xs">
          {onOpenUnderTheHood && (
            <button
              type="button"
              onClick={() => onOpenUnderTheHood()}
              title="Open Under-the-Hood Rulebook — tweak combat formulas, constants, unit doctrines, terrain mods & IF-THEN rules live"
              className="flex items-center gap-1.5 rounded-xl border border-[#8c7042]/40 bg-[#8c7042]/14 px-2.5 py-1 text-[11px] font-semibold text-[#6e542a] hover:bg-[#8c7042]/24 dark:text-[#e8c47a]"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Rules: {COMBAT_ALGORITHM_META[effectiveRulebook.combatAlgorithm].short}</span>
            </button>
          )}

          {scenario && (
            <select
              value=""
              onChange={(e) => {
                const preset = BUILTIN_RULEPACK_PRESETS.find((p) => p.id === e.target.value);
                if (!preset) return;
                onUpdateScenario(scenario.id, {
                  ruleOverrides: {
                    ...(scenario.ruleOverrides || {}),
                    ...preset.config,
                  },
                });
                flashBanner(`Scenario rulepack switched to "${preset.name}".`);
              }}
              title="Quick-equip a Scenario Rulepack Preset"
              className="rounded-xl bg-[#2c2f33]/6 px-2 py-1 text-[11px] font-medium text-[#2c2f33] focus:outline-none cursor-pointer"
            >
              <option value="">Rulepack…</option>
              {BUILTIN_RULEPACK_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          {scenario && (
            <>
              <select
                value={scenario.playerFaction}
                onChange={(e) =>
                  onUpdateScenario(scenario.id, {
                    playerFaction: e.target.value as FactionId | 'gm',
                    fogOfWar: e.target.value !== 'gm' ? true : scenario.fogOfWar,
                  })
                }
                title="Perspective seat"
                className="rounded-xl bg-[#2c2f33]/6 px-2 py-1 text-[11px] font-medium text-[#2c2f33] focus:outline-none cursor-pointer"
              >
                <option value="gm">GM Full Table</option>
                {scenario.includedFactions.map((f) => (
                  <option key={f} value={f}>
                    Seat: {FACTION_LABELS[f] || f}
                  </option>
                ))}
              </select>

              {scenario.playerFaction !== 'gm' && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateScenario(scenario.id, { fogOfWar: !scenario.fogOfWar })
                  }
                  title="Toggle Fog of War recon radius"
                  className={`flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    scenario.fogOfWar
                      ? 'bg-[#3b6a7a]/18 text-[#244c59]'
                      : 'text-[#6c7074] hover:bg-[#2c2f33]/8'
                  }`}
                >
                  {scenario.fogOfWar ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  <span>FoW</span>
                  {scenario.fogOfWar && baseSliceResult.hiddenEnemyCount > 0 && (
                    <span className="font-mono-num text-[10px]">
                      ({baseSliceResult.hiddenEnemyCount} unseen)
                    </span>
                  )}
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => setOobOpen((v) => !v)}
            title="Toggle Bottom Order-of-Battle Roster Dock"
            className={`rounded-xl px-2 py-1 text-[11px] font-semibold transition-colors ${
              oobOpen
                ? 'bg-[#2c2f33]/12 text-[#232629] dark:bg-white/15 dark:text-slate-100'
                : 'text-[#555a5e] hover:bg-[#2c2f33]/8'
            }`}
          >
            OOB ({activeFactionRoster.length})
          </button>

          <button
            type="button"
            onClick={() => setTool((t) => (t === 'measure' ? 'select' : 'measure'))}
            title="Measure distance & march time"
            className={`rounded-xl p-1.5 transition-colors ${
              tool === 'measure'
                ? 'bg-[#2c2f33] text-[#faf7f0]'
                : 'text-[#555a5e] hover:bg-[#2c2f33]/8'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              const idx = SCENARIO_STYLE_ORDER.indexOf(mapStyle);
              const next = SCENARIO_STYLE_ORDER[(idx + 1) % SCENARIO_STYLE_ORDER.length];
              onChangeMapStyle(next);
            }}
            title={`Cycle map style (Current: ${MAP_STYLE_META[mapStyle]?.name || mapStyle})`}
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 transition-colors"
          >
            <Compass className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenOmnibar}
            title="Open Omnibar & AI Co-Pilot (Ctrl+K)"
            className="rounded-xl p-1.5 text-[#7b6137] hover:bg-[#8c7042]/12 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setTrayOpen((v) => !v)}
            title={trayOpen ? 'Hide Briefing Tray' : 'Show Briefing Tray'}
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 transition-colors"
          >
            {trayOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Live Action Banner */}
      {matchBanner && (
        <div className="glass-panel pointer-events-auto absolute top-28 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-2xl px-3.5 py-1.5 text-[11.5px] font-medium text-[#24272b] shadow-md max-w-[520px]">
          <span className="truncate">{matchBanner}</span>
          <button
            type="button"
            onClick={() => setMatchBanner(null)}
            className="text-[#787c80] hover:text-[#2c2f33] shrink-0"
          >
            ×
          </button>
        </div>
      )}

      {/* Bottom Collapsible Order-of-Battle (OOB) Tactical Roster Dock + Selected Unit Action Bar + Combat Breakdown */}
      <div
        className={`pointer-events-none absolute bottom-3 left-3 z-20 flex flex-col gap-2 ${
          trayOpen ? 'right-[368px]' : 'right-3'
        }`}
      >
        {/* Interactive CalcTrace Battle Breakdown Drawer (stacked cleanly above Selected Unit Bar & OOB) */}
        {selectedUnit && activeCombatPreview && attackTargetUnit && (
          <div className="glass-panel pointer-events-auto self-start w-[460px] max-w-full max-h-[42vh] overflow-y-auto rounded-2xl border border-[#a84236]/35 p-3.5 text-xs shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-[#2c2f33]/10 pb-2 dark:border-slate-700/60">
              <div className="flex items-center gap-2">
                <Swords className="h-4 w-4 text-[#a84236]" />
                <span className="font-display font-semibold text-[#212529] dark:text-slate-100">
                  {selectedUnit.label} vs {attackTargetUnit.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-[#a84236]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#7e2d24] dark:text-rose-300">
                  {activeCombatPreview.oddsRatio}:1 · {activeCombatPreview.verdict}
                </span>
                {activeCombatPreview.crtOutcome && (
                  <span className="rounded-full bg-[#8c7042]/18 px-2 py-0.5 font-mono text-[10px] font-bold text-[#6e542a] dark:text-[#e8c47a]">
                    CRT {activeCombatPreview.crtBracket} → {activeCombatPreview.crtOutcome}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowCalcTrace((v) => !v)}
                  className="rounded-lg p-1 text-[#5e6266] hover:bg-black/10 dark:text-slate-400"
                  title="Toggle Under-the-Hood Calculation Trace"
                >
                  {showCalcTrace ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap gap-1.5">
                {activeCombatPreview.terrainLabel && (
                  <span className="rounded-md bg-[#2c2f33]/8 px-2 py-0.5 dark:bg-white/10">
                    {activeCombatPreview.terrainLabel}
                    {activeCombatPreview.terrainDefenseBonusPct
                      ? ` +${activeCombatPreview.terrainDefenseBonusPct}%`
                      : ''}
                    {activeCombatPreview.terrainFromPatch ? ` (Painted Patch)` : ''}
                  </span>
                )}
                {activeCombatPreview.localPlanDefenseBonusPct ? (
                  <span className="rounded-md bg-[#8c7042]/16 px-2 py-0.5 font-semibold text-[#5e4721] dark:text-[#e8c47a]">
                    Local Plan +{activeCombatPreview.localPlanDefenseBonusPct}%
                  </span>
                ) : null}
                {activeCombatPreview.retreatKm ? (
                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                    Retreat ~{activeCombatPreview.retreatKm} km
                  </span>
                ) : null}
                {activeCombatPreview.triggeredRules.map((tr) => (
                  <span
                    key={tr.ruleId}
                    className="rounded-md bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-800 dark:text-sky-300"
                  >
                    Rule: {tr.name} ({tr.effectSummary})
                  </span>
                ))}
              </div>
              <span className="font-mono text-[10.5px] text-[#5e6266] dark:text-slate-300">
                Est. Loss: −{activeCombatPreview.expectedAttackerLossK}k vs −{activeCombatPreview.expectedDefenderLossK}k
              </span>
            </div>

            {showCalcTrace && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5 rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0]/80 p-2.5 text-[10.5px] dark:border-slate-700/60 dark:bg-[#111821]/85">
                <div>
                  <div className="mb-1 flex items-center justify-between font-bold text-[#2f6d9e] dark:text-sky-300">
                    <span>Attacker Power</span>
                    <span className="font-mono">{activeCombatPreview.attackerPower}</span>
                  </div>
                  <div className="space-y-0.5">
                    {activeCombatPreview.attackerTrace.steps.map((st, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-1 text-[#4a4f54] dark:text-slate-300">
                        <span className="truncate">{st.label}</span>
                        <span className="flex items-center gap-1 shrink-0 font-mono">
                          {st.op === 'mul' ? '×' : st.op === 'add' ? '+' : ''}
                          {st.value}
                          {st.paramKey && onOpenUnderTheHood && (
                            <button
                              type="button"
                              onClick={() => onOpenUnderTheHood(st.paramKey)}
                              title={`Tune ${st.paramKey} under the hood`}
                              className="text-[#8c7042] hover:text-[#232629] dark:text-[#e8c47a]"
                            >
                              <Wrench className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-l border-[#2c2f33]/10 pl-2.5 dark:border-slate-700/60">
                  <div className="mb-1 flex items-center justify-between font-bold text-[#a84236] dark:text-rose-300">
                    <span>Defender Power</span>
                    <span className="font-mono">{activeCombatPreview.defenderPower}</span>
                  </div>
                  <div className="space-y-0.5">
                    {activeCombatPreview.defenderTrace.steps.map((st, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-1 text-[#4a4f54] dark:text-slate-300">
                        <span className="truncate">{st.label}</span>
                        <span className="flex items-center gap-1 shrink-0 font-mono">
                          {st.op === 'mul' ? '×' : st.op === 'add' ? '+' : ''}
                          {st.value}
                          {st.paramKey && onOpenUnderTheHood && (
                            <button
                              type="button"
                              onClick={() => onOpenUnderTheHood(st.paramKey)}
                              title={`Tune ${st.paramKey} under the hood`}
                              className="text-[#8c7042] hover:text-[#232629] dark:text-[#e8c47a]"
                            >
                              <Wrench className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenUnderTheHood?.('combat.defenderLossScale')}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7b6137] hover:underline dark:text-[#e8c47a]"
              >
                <Wrench className="h-3 w-3" />
                Open Formula &amp; Constants
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAttackTargetId(null)}
                  className="rounded-xl border border-[#2c2f33]/15 px-2.5 py-1 text-[11px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAttack}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#a84236] px-3.5 py-1 text-[11px] font-semibold text-white hover:bg-[#8e352b]"
                >
                  <Swords className="h-3.5 w-3.5" />
                  Execute Attack
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Contextual Selected Unit Action Bar */}
        {selectedUnit && (
          <div className="glass-panel pointer-events-auto flex flex-wrap items-center gap-3 self-center rounded-2xl px-4 py-2 text-xs max-w-full shadow-lg">
            <span
              className="h-3 w-3 rounded-full shrink-0"
              style={{ backgroundColor: FACTION_COLORS[selectedUnit.side] || '#6d4f9c' }}
            />
            <div>
              <div className="font-semibold text-[#24272b]">
                {selectedUnit.label}{' '}
                <span className="font-mono-num text-[10.5px] text-[#7b6137]">
                  {selectedUnit.echelon}
                </span>
              </div>
              <div className="text-[11px] text-[#666b6f]">
                {isTurnPlayActive && selectedSimUnit ? (
                  <>
                    {FACTION_LABELS[selectedUnit.side] || selectedUnit.side} ·{' '}
                    {selectedSimUnit.strengthK}k · Morale {selectedSimUnit.morale}% · Move{' '}
                    {getUnitMoveRangeKm(selectedUnit, selectedSimUnit, targetAge, effectiveRulebook)} km ·{' '}
                    {selectedSimUnit.supplied ? 'Supplied' : 'Low Supply'}
                  </>
                ) : (
                  <>
                    {FACTION_LABELS[selectedUnit.side] || selectedUnit.side} ·{' '}
                    {selectedUnit.strength || 'Standard'} · Drag counter directly on map to move
                  </>
                )}
              </div>
            </div>

            {isTurnPlayActive &&
              gameState &&
              selectedUnit.side === gameState.activeFaction &&
              selectedSimUnit &&
              !selectedSimUnit.destroyed && (
                <div className="flex flex-wrap items-center gap-1.5 border-l border-[#2c2f33]/12 pl-3">
                  <button
                    type="button"
                    onClick={() => setClickToMove((v) => !v)}
                    title="Click open map to move selected unit"
                    className={`flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      clickToMove
                        ? 'border-[#2f9e6b] bg-[#2f9e6b]/15 text-[#1c6b47]'
                        : 'border-[#2c2f33]/14 bg-white/80 text-[#2c2f33] hover:bg-white'
                    }`}
                  >
                    <Crosshair className="h-3 w-3" />
                    <span>{clickToMove ? 'Click-Move On' : 'Click-Move'}</span>
                  </button>
                  {!selectedSimUnit.entrenched && selectedSimUnit.ap > 0.05 && (
                    <button
                      type="button"
                      onClick={handleEntrench}
                      className="rounded-xl border border-[#2c2f33]/14 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-white transition-colors"
                    >
                      Dig In (+25%)
                    </button>
                  )}
                  {inRangeEnemies.length > 0 && !attackTargetUnit && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) setAttackTargetId(e.target.value);
                      }}
                      className="rounded-xl border border-[#a84236]/35 bg-[#a84236]/8 px-2 py-1 text-[11px] font-medium text-[#7e2d24] focus:outline-none cursor-pointer"
                    >
                      <option value="">Attack Target ({inRangeEnemies.length} in range)</option>
                      {inRangeEnemies.map(({ unit: eu, preview }) => (
                        <option key={eu.id} value={eu.id}>
                          {eu.label} · {preview?.oddsRatio}:1 ({preview?.verdict})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

            <button
              type="button"
              onClick={handleSelectNextReadyUnit}
              className="rounded-xl border border-[#2c2f33]/14 bg-white/75 px-2 py-1 text-[10.5px] font-semibold text-[#232629] hover:bg-white"
              title="Cycle to next ready unit"
            >
              Next Ready →
            </button>

            <button
              type="button"
              onClick={() => {
                setSelection(null);
                setAttackTargetId(null);
              }}
              className="ml-1 text-[#787c80] hover:text-[#2c2f33]"
            >
              ×
            </button>
          </div>
        )}

        {/* Collapsible OOB Tactical Roster Strip */}
        {oobOpen && activeFactionRoster.length > 0 && (
          <div className="glass-panel pointer-events-auto flex items-center gap-2 overflow-x-auto rounded-2xl px-3 py-2 text-[11px] shadow-md">
            <div className="flex shrink-0 flex-col pr-2 border-r border-[#2c2f33]/12">
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#7b6137]">
                Order of Battle
              </span>
              <span className="text-[10px] text-[#5e6266]">
                {activeFactionRoster.length} active
              </span>
            </div>
            {activeFactionRoster.slice(0, 16).map(({ unit: u, sim }) => {
              const isSel = selection?.kind === 'unit' && selection.id === u.id;
              const apPct = sim ? Math.round(sim.ap * 100) : 100;
              const isPlanned = plannedMoves.some((pm) => pm.unitId === u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setSelection({ kind: 'unit', id: u.id });
                    setAttackTargetId(null);
                    mapRef.current?.flyTo(
                      sim?.lon ?? u.lon,
                      sim?.lat ?? u.lat,
                      Math.max(4.0, scenario?.defaultView.zoom || 4.5)
                    );
                  }}
                  className={`flex w-36 shrink-0 flex-col rounded-xl border px-2.5 py-1.5 text-left transition ${
                    isSel
                      ? 'border-[#8c7042] bg-[#8c7042]/16 ring-1 ring-[#8c7042]/50'
                      : 'border-[#2c2f33]/12 bg-white/75 hover:border-[#8c7042]/50 dark:border-slate-700 dark:bg-slate-900/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold text-[#232629] dark:text-slate-100">
                      {u.label}
                    </span>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        sim ? (sim.supplied ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-slate-400'
                      }`}
                      title={sim ? (sim.supplied ? 'Supplied' : 'Unsupplied') : 'Sandbox'}
                    />
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[9.5px] text-[#5e6266] dark:text-slate-400">
                    <span>{sim ? `${sim.strengthK}k` : u.strength || u.type}</span>
                    <span>
                      {isPlanned ? 'Ordered' : sim?.entrenched ? 'Dug In' : `AP ${apPct}%`}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#2c2f33]/12 dark:bg-slate-700">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${apPct}%`,
                        backgroundColor: FACTION_COLORS[u.side] || '#8c7042',
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Collapsible Focused Scenario Tray */}
      {trayOpen && (
        <aside className="glass-panel absolute top-16 right-3 bottom-4 z-20 flex w-[348px] max-w-[92vw] flex-col overflow-hidden rounded-3xl shadow-xl">
          {/* Sub-tabs */}
          <div className="flex items-center gap-1 border-b border-[#2c2f33]/10 p-2 bg-[#f8f5ef]/75">
            <button
              type="button"
              onClick={() => setTrayTab('play')}
              className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11.5px] font-medium transition-colors ${
                trayTab === 'play'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <Swords className="h-3.5 w-3.5" />
              <span>Play</span>
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('brief')}
              className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11.5px] font-medium transition-colors ${
                trayTab === 'brief'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              <span>Brief</span>
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('orders')}
              className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11.5px] font-medium transition-colors ${
                trayTab === 'orders'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              <span>Log</span>
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('composer')}
              className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-1.5 text-[11.5px] font-medium transition-colors ${
                trayTab === 'composer'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* PLAY TAB — Hotseat (Both Sides) & vs AI Turn-Based Engine */}
            {trayTab === 'play' && scenario && (
              <>
                {!gameState || gameState.mode === 'gm' ? (
                  <div className="space-y-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-[#222529]">
                        Start Playable Match
                      </h2>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#5c6165]">
                        Matches run in an isolated simulation state so your canon worldbuilding Age stays completely safe.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleStartMatch('hotseat')}
                      className="flex w-full items-center gap-3 rounded-2xl border border-[#2c2f33]/14 bg-white/85 p-3 text-left hover:bg-white transition-colors"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#8c7042]/15 text-[#7b6137] shrink-0">
                        <Users className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#24272b]">Hotseat · Play Both Sides</div>
                        <div className="text-[10.5px] text-[#6a6f73]">
                          Alternating turns — move &amp; attack for every faction yourself.
                        </div>
                      </div>
                    </button>

                    <div className="rounded-2xl border border-[#2c2f33]/14 bg-white/75 p-3 space-y-2">
                      <div className="flex items-center gap-2 font-semibold text-[#24272b]">
                        <Bot className="h-4 w-4 text-[#3b6a7a]" />
                        <span>Play vs AI Commander</span>
                      </div>
                      <p className="text-[10.5px] text-[#6a6f73]">
                        Pick your faction. The built-in tactical AI runs the opposing side(s) with zero API key needed.
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        {scenario.includedFactions.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => handleStartMatch('vs_ai', f)}
                            className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/14 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#24272b] hover:border-[#8c7042] transition-colors"
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: FACTION_COLORS[f] || '#666' }}
                            />
                            <span className="truncate">{FACTION_LABELS[f] || f}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#2c2f33]/5 p-3 text-[11px] leading-relaxed text-[#555a5e] space-y-1">
                      <div className="font-semibold text-[#2c2f33]">Rules Under the Hood</div>
                      <div>• Drag your unit inside its green ring to move (clamped to AP).</div>
                      <div>• Click an enemy inside your red ring (or pick Target) to attack.</div>
                      <div>• Supply pulls from relational graph edges + depot proximity.</div>
                      <div>• Hold objectives each round to score Victory Points.</div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {/* Active Turn Header */}
                    <div className="rounded-2xl border border-[#2c2f33]/12 bg-white/80 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-num text-[11px] font-semibold text-[#7b6137]">
                          ROUND {gameState.roundNumber} · TARGET {gameState.targetScore} VP
                        </span>
                        <span className="text-[10.5px] font-medium text-[#666b6f] uppercase">
                          {gameState.mode === 'vs_ai' ? 'vs AI' : 'Hotseat'}
                        </span>
                      </div>

                      {gameState.winner ? (
                        <div
                          className="rounded-xl p-2.5 text-center font-semibold text-white"
                          style={{ backgroundColor: FACTION_COLORS[gameState.winner] || '#4c7c57' }}
                        >
                          Victory — {FACTION_LABELS[gameState.winner] || gameState.winner}!
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-3 w-3 rounded-full shrink-0"
                              style={{ backgroundColor: FACTION_COLORS[gameState.activeFaction] || '#666' }}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[#24272b] truncate">
                                {FACTION_LABELS[gameState.activeFaction] || gameState.activeFaction}
                              </div>
                              <div className="text-[10.5px] text-[#6d7175]">
                                {isAiTurn ? 'AI Commander ready' : 'Your turn — drag or attack'}
                              </div>
                            </div>
                          </div>
                          {isAiTurn ? (
                            <button
                              type="button"
                              onClick={handleRunAiTurn}
                              className="flex items-center gap-1 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1d2023] shrink-0"
                            >
                              <Bot className="h-3.5 w-3.5" />
                              <span>Run AI</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleEndTurn}
                              className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#755c35] shrink-0"
                            >
                              <span>End Turn</span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}

                      {gameState.mode === 'vs_ai' && !gameState.winner && (
                        <div className="flex items-center justify-between border-t border-[#2c2f33]/10 pt-2 text-[11px]">
                          <span className="text-[#5c6165]">Auto-Play AI Turns</span>
                          <button
                            type="button"
                            onClick={() => setAutoPlayAi((v) => !v)}
                            className={`rounded-lg px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                              autoPlayAi
                                ? 'bg-[#2f9e6b]/18 text-[#1c6b47]'
                                : 'bg-[#2c2f33]/10 text-[#5c6165]'
                            }`}
                          >
                            {autoPlayAi ? 'On' : 'Manual'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Scoreboard */}
                    <div className="space-y-1.5">
                      <div className="font-semibold text-[#3c4045]">Victory Points</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {gameState.turnOrder.map((f) => {
                          const alive = Object.values(gameState.unitStates).filter((s) => {
                            if (s.destroyed) return false;
                            const u = targetAge.units.find((x) => x.id === s.unitId);
                            return u?.side === f;
                          }).length;
                          const isTurn = f === gameState.activeFaction && !gameState.winner;
                          return (
                            <div
                              key={f}
                              className={`flex items-center justify-between rounded-xl border px-2.5 py-1.5 ${
                                isTurn
                                  ? 'border-[#8c7042] bg-[#8c7042]/10'
                                  : 'border-[#2c2f33]/10 bg-white/65'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: FACTION_COLORS[f] || '#666' }}
                                />
                                <span className="truncate font-medium text-[#24272b]">
                                  {FACTION_LABELS[f] || f}
                                </span>
                              </div>
                              <span className="font-mono-num text-[11px] text-[#555a5e] shrink-0">
                                {gameState.scores[f] || 0}VP · {alive}u
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Active Unit Quick Roster */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#3c4045]">
                          {FACTION_LABELS[gameState.activeFaction] || gameState.activeFaction} Units
                        </span>
                        <span className="text-[10.5px] text-[#7b7f82]">Click to focus</span>
                      </div>
                      <div className="max-h-[145px] overflow-y-auto space-y-1 pr-0.5">
                        {displayedAge.units
                          .filter((u) => u.side === gameState.activeFaction)
                          .map((u) => {
                            const st = gameState.unitStates[u.id];
                            if (!st) return null;
                            const isSel = selection?.kind === 'unit' && selection.id === u.id;
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => {
                                  setSelection({ kind: 'unit', id: u.id });
                                  setAttackTargetId(null);
                                  mapRef.current?.flyTo(st.lon, st.lat, 5.6);
                                }}
                                className={`flex w-full items-center justify-between rounded-xl border px-2.5 py-1.5 text-left transition-colors ${
                                  isSel
                                    ? 'border-[#8c7042] bg-[#8c7042]/12'
                                    : 'border-[#2c2f33]/10 bg-white/70 hover:bg-white'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-medium text-[#24272b] truncate">{u.label}</div>
                                  <div className="text-[10px] text-[#6d7175]">
                                    {st.strengthK}k · Move {getUnitMoveRangeKm(u, st)}km
                                    {!st.supplied ? ' · No Supply' : ''}
                                    {st.entrenched ? ' · Dug In' : ''}
                                  </div>
                                </div>
                                <Crosshair className="h-3.5 w-3.5 text-[#8c7042] shrink-0" />
                              </button>
                            );
                          })}
                      </div>
                    </div>

                    {/* Recent Battle Feed */}
                    <div className="space-y-1.5 pt-2 border-t border-[#2c2f33]/10">
                      <div className="font-semibold text-[#3c4045]">Battle Feed</div>
                      <div className="max-h-[150px] overflow-y-auto space-y-1.5 pr-0.5">
                        {[...gameState.events].reverse().slice(0, 12).map((ev) => (
                          <div
                            key={ev.id}
                            className={`rounded-xl border px-2.5 py-1.5 text-[11px] leading-snug ${
                              ev.kind === 'combat'
                                ? 'border-[#a84236]/25 bg-[#a84236]/8 text-[#63241d]'
                                : ev.kind === 'capture'
                                  ? 'border-[#8c7042]/30 bg-[#8c7042]/10 text-[#493b21]'
                                  : 'border-[#2c2f33]/8 bg-white/65 text-[#3a3e42]'
                            }`}
                          >
                            <span className="font-mono-num text-[10px] opacity-70 mr-1.5">
                              R{ev.round}
                            </span>
                            {ev.summary}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Match Controls */}
                    <div className="flex items-center gap-1.5 pt-2 border-t border-[#2c2f33]/10">
                      <button
                        type="button"
                        onClick={handleResetMatch}
                        className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-[#2c2f33]/15 bg-white/80 py-1.5 text-[11px] font-medium text-[#2c2f33] hover:bg-white"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleSyncToAtlas}
                        title="Commit current match unit positions into canon Atlas Age"
                        className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-[#8c7042]/35 bg-[#8c7042]/12 py-1.5 text-[11px] font-medium text-[#5e4721] hover:bg-[#8c7042]/20"
                      >
                        <Upload className="h-3 w-3" />
                        <span>Sync Atlas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateScenario(scenario.id, { gameState: undefined })}
                        className="rounded-xl border border-[#2c2f33]/12 bg-white/70 px-2.5 py-1.5 text-[11px] text-[#666b6f] hover:bg-white"
                      >
                        GM
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {trayTab === 'brief' && scenario && (
              <>
                <div>
                  <h2 className="font-display text-base font-semibold text-[#222529]">
                    {scenario.name}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[#7b6137]">{scenario.subtitle}</p>
                  <p className="mt-2.5 leading-relaxed text-[#464b4f]">{scenario.briefing}</p>
                </div>

                {/* Theater Scope Stats */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#2c2f33]/5 p-2.5 text-center">
                  <div>
                    <div className="font-mono-num text-sm font-semibold text-[#24272b]">
                      {displayedAge.units.length}
                    </div>
                    <div className="text-[10px] text-[#6d7175]">Active Units</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-semibold text-[#24272b]">
                      {displayedAge.nodes.length}
                    </div>
                    <div className="text-[10px] text-[#6d7175]">Key Sites</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-semibold text-[#24272b]">
                      {scenario.includedFactions.length}
                    </div>
                    <div className="text-[10px] text-[#6d7175]">Factions</div>
                  </div>
                </div>

                {/* Objectives Checklist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#3c4045]">Theater Objectives</span>
                    <button
                      type="button"
                      onClick={() =>
                        mapRef.current?.flyTo(
                          scenario.defaultView.lon,
                          scenario.defaultView.lat,
                          scenario.defaultView.zoom
                        )
                      }
                      className="text-[11px] text-[#7b6137] hover:underline"
                    >
                      Reframe Theater
                    </button>
                  </div>

                  {scenario.objectives.map((obj) => (
                    <div
                      key={obj.id}
                      className="flex items-start gap-2.5 rounded-2xl border border-[#2c2f33]/10 bg-white/65 p-2.5"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateScenario(scenario.id, {
                            objectives: scenario.objectives.map((o) =>
                              o.id === obj.id ? { ...o, completed: !o.completed } : o
                            ),
                          })
                        }
                        className="mt-0.5 text-[#7b6137] shrink-0"
                        title="Toggle objective completed"
                      >
                        {obj.completed ? (
                          <CheckCircle2 className="h-4 w-4 text-[#4c7c57]" />
                        ) : (
                          <Circle className="h-4 w-4 text-[#9aa0a4]" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => mapRef.current?.flyTo(obj.lon, obj.lat, 6.2)}
                        className="flex-1 text-left"
                      >
                        <div
                          className={`font-medium leading-snug ${
                            obj.completed ? 'line-through text-[#808589]' : 'text-[#262a2e]'
                          }`}
                        >
                          {obj.title}
                        </div>
                        {obj.description && (
                          <div className="mt-0.5 text-[11px] text-[#6a6f73]">
                            {obj.description}
                          </div>
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                {/* Active Factions */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#3c4045]">Forces in This Set</div>
                  <div className="flex flex-wrap gap-1.5">
                    {scenario.includedFactions.map((f) => {
                      const count = displayedAge.units.filter((u) => u.side === f).length;
                      return (
                        <span
                          key={f}
                          className="flex items-center gap-1.5 rounded-xl bg-white/75 border border-[#2c2f33]/10 px-2.5 py-1 text-[11px]"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[f] || '#666' }}
                          />
                          <span className="font-medium text-[#2c2f33]">
                            {FACTION_LABELS[f] || f}
                          </span>
                          <span className="font-mono-num text-[#7b7f82]">{count}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>

                {scenarios.length > 1 && (
                  <div className="pt-2 border-t border-[#2c2f33]/8 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteScenario(scenario.id);
                        const next = scenarios.find((s) => s.id !== scenario.id);
                        if (next) setActiveId(next.id);
                      }}
                      className="flex items-center gap-1 text-[11px] text-[#9b4b40] hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove Scenario</span>
                    </button>
                  </div>
                )}
              </>
            )}

            {trayTab === 'orders' && scenario && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#2c2f33]">
                      Turn {scenario.turnNumber} Orders
                    </span>
                    <span className="text-[11px] text-[#7b6137] capitalize">
                      {scenario.phase} phase
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={ordersDraft}
                    onChange={(e) => setOrdersDraft(e.target.value)}
                    placeholder="Write unit orders, probes, naval escorts, or air strikes for this turn…"
                    className="w-full rounded-2xl border border-[#2c2f33]/14 bg-white/80 p-3 text-xs text-[#24272b] placeholder:text-[#8d9195] focus:border-[#8c7042] focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLogOrders}
                      disabled={!ordersDraft.trim()}
                      className="flex-1 rounded-xl border border-[#2c2f33]/15 bg-white/80 py-2 text-xs font-medium text-[#2c2f33] hover:bg-white disabled:opacity-40 transition-colors"
                    >
                      Log Orders
                    </button>
                    <button
                      type="button"
                      onClick={handleAdjudicateTurn}
                      disabled={refereeBusy}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33] py-2 text-xs font-medium text-[#fbf9f4] hover:bg-[#1e2124] disabled:opacity-50 transition-colors"
                    >
                      {refereeBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Swords className="h-3.5 w-3.5 text-[#e2c288]" />
                      )}
                      <span>Adjudicate</span>
                    </button>
                  </div>
                  {refereeError && (
                    <div className="rounded-xl bg-[#a8493c]/10 px-3 py-2 text-[11px] text-[#8f382d]">
                      {refereeError}
                    </div>
                  )}
                </div>

                {/* Turn Chronicle Log */}
                <div className="space-y-2 pt-2 border-t border-[#2c2f33]/10">
                  <div className="font-semibold text-[#3c4045]">Turn Log</div>
                  {[...scenario.turnLog].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-2xl border border-[#2c2f33]/10 bg-white/70 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[10.5px] text-[#7b6137]">
                        <span className="font-mono-num font-semibold">
                          Turn {entry.turn} · {entry.phase}
                        </span>
                      </div>
                      <div className="text-[#262a2e] leading-snug">{entry.summary}</div>
                      {entry.adjudication && (
                        <div className="rounded-xl bg-[#8c7042]/10 p-2 text-[11px] leading-relaxed text-[#493b21]">
                          <strong className="font-semibold">Referee:</strong> {entry.adjudication}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {trayTab === 'composer' && (
              <form onSubmit={handleCreateScenario} className="space-y-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#222529]">
                    Build a Focused Scenario Set
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#6d7175]">
                    Pull only one theater &amp; faction set out of {activeAge.name} for clean tabletop play.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#52575b] mb-1">
                    Scenario Title
                  </label>
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Battle for the Levantine Coast"
                    required
                    className="w-full rounded-xl border border-[#2c2f33]/14 bg-white/85 px-3 py-2 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#52575b] mb-1">
                    Theater Window
                  </label>
                  <select
                    value={newPresetId}
                    onChange={(e) => setNewPresetId(e.target.value)}
                    className="w-full rounded-xl border border-[#2c2f33]/14 bg-white/85 px-3 py-2 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                  >
                    {THEATER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#52575b] mb-1.5">
                    Included Factions
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_FACTIONS.map((f) => {
                      const on = newFactions.includes(f);
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() =>
                            setNewFactions((prev) =>
                              prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]
                            )
                          }
                          className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                            on
                              ? 'border-[#2c2f33] bg-[#2c2f33] text-[#faf7f0]'
                              : 'border-[#2c2f33]/14 bg-white/70 text-[#4c5155]'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[f] || '#666' }}
                          />
                          <span>{FACTION_LABELS[f] || f}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#52575b] mb-1">
                    Briefing Notes
                  </label>
                  <textarea
                    rows={3}
                    value={newBrief}
                    onChange={(e) => setNewBrief(e.target.value)}
                    placeholder="Initial situation, victory conditions, special weather or supply rules…"
                    className="w-full rounded-xl border border-[#2c2f33]/14 bg-white/85 p-2.5 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#8c7042] py-2.5 text-xs font-semibold text-[#faf7f0] hover:bg-[#755c35] transition-colors"
                >
                  <Shield className="h-3.5 w-3.5" />
                  <span>Launch Focused Scenario</span>
                </button>
              </form>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
