import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Circle,
  Compass,
  Eye,
  EyeOff,
  Flag,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Ruler,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  Trash2,
} from 'lucide-react';
import {
  createInitialLayers,
  FACTION_COLORS,
  FACTION_LABELS,
  MAP_STYLE_META,
} from '../../data/seedWorld';
import type { RuntimeConfig } from '../../engine/config';
import { buildCompactWorldContext, queryAiKernel } from '../../engine/kernel';
import { buildScenarioAgeSlice } from '../../engine/scenarios';
import type {
  AgeEra,
  FactionId,
  LonLat,
  MapStyleId,
  MapTool,
  ScenarioPhase,
  SelectionTarget,
  WargameScenario,
  WorldState,
} from '../../types/world';
import { makeId } from '../../utils/geo';
import { SituationMapCanvas, type SituationMapHandle } from '../map/SituationMapCanvas';

const SCENARIO_STYLE_ORDER: MapStyleId[] = [
  'maritime',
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
  onChangeMapStyle: (style: MapStyleId) => void;
  onExit: () => void;
  onOpenOmnibar: () => void;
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

export const ScenarioPlayer: React.FC<ScenarioPlayerProps> = ({
  world,
  activeAge,
  initialScenarioId,
  mapStyle,
  darkMode = false,
  runtimeConfig,
  cacheEpoch,
  onChangeMapStyle,
  onExit,
  onOpenOmnibar,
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
  const [trayTab, setTrayTab] = useState<'brief' | 'orders' | 'composer'>('brief');
  const [tool, setTool] = useState<MapTool>('select');
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [ordersDraft, setOrdersDraft] = useState('');
  const [refereeBusy, setRefereeBusy] = useState(false);
  const [refereeError, setRefereeError] = useState<string | null>(null);

  // Composer state
  const [newName, setNewName] = useState('');
  const [newBrief, setNewBrief] = useState('');
  const [newPresetId, setNewPresetId] = useState(THEATER_PRESETS[0].id);
  const [newFactions, setNewFactions] = useState<FactionId[]>(['compact', 'turkey', 'greece']);

  const scenario = useMemo(
    () => scenarios.find((s) => s.id === activeId) || scenarios[0] || null,
    [scenarios, activeId]
  );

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

  const sliceResult = useMemo(() => {
    if (!scenario) {
      return { slicedAge: targetAge, hiddenEnemyCount: 0, totalTheaterUnits: targetAge.units.length };
    }
    return buildScenarioAgeSlice(targetAge, scenario);
  }, [targetAge, scenario]);

  // Auto-frame the theater whenever the active scenario switches
  useEffect(() => {
    if (!scenario) return;
    const timer = window.setTimeout(() => {
      mapRef.current?.flyTo(
        scenario.defaultView.lon,
        scenario.defaultView.lat,
        scenario.defaultView.zoom
      );
    }, 60);
    return () => window.clearTimeout(timer);
  }, [scenario?.id]);

  const advancePhase = () => {
    if (!scenario) return;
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
      const context = buildCompactWorldContext(world, sliceResult.slicedAge, {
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
    } catch (err) {
      setRefereeError(err instanceof Error ? err.message : 'Referee request failed.');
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
    setTrayTab('brief');
  };

  const selectedUnit = useMemo(() => {
    if (selection?.kind !== 'unit') return null;
    return sliceResult.slicedAge.units.find((u) => u.id === selection.id) || null;
  }, [selection, sliceResult.slicedAge.units]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#eae5dc] dark:bg-[#11161d]">
      {/* Focused Full-Bleed Scenario Map */}
      <SituationMapCanvas
        ref={mapRef}
        age={sliceResult.slicedAge}
        baseMap={world.baseMap}
        mapStyle={mapStyle}
        darkMode={darkMode}
        scenarioBounds={scenario?.bounds || null}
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
        onSelect={setSelection}
        onMultiSelect={() => {}}
        onPlaceAt={() => {}}
        onStampAt={() => {}}
        onDropPayloadAt={() => {}}
        onCommitLine={() => {}}
        onCommitZone={() => {}}
        onCommitLink={() => {}}
        onMoveUnit={onMoveUnit}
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
        {/* Left: Exit + Scenario Picker + Turn/Phase Stepper */}
        <div className="pointer-events-auto glass-panel flex items-center gap-2 rounded-2xl px-2.5 py-1.5 text-xs">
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
            className="max-w-[230px] rounded-xl bg-transparent px-1.5 py-1 font-display text-sm font-semibold text-[#24272b] focus:outline-none cursor-pointer"
          >
            {scenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>

          {scenario && (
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
          )}
        </div>

        {/* Right: Fog of War Seat + Measure + Map Style + Tray Toggle */}
        <div className="pointer-events-auto glass-panel flex items-center gap-1.5 rounded-2xl px-2 py-1.5 text-xs">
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
                  {scenario.fogOfWar && sliceResult.hiddenEnemyCount > 0 && (
                    <span className="font-mono-num text-[10px]">
                      ({sliceResult.hiddenEnemyCount} unseen)
                    </span>
                  )}
                </button>
              )}
            </>
          )}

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

      {/* Selected Unit Quiet Floating Card (bottom center when a unit is clicked) */}
      {selectedUnit && (
        <div className="glass-panel pointer-events-auto absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-2xl px-4 py-2.5 text-xs">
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
              {FACTION_LABELS[selectedUnit.side] || selectedUnit.side} ·{' '}
              {selectedUnit.strength || 'Standard'} · Drag counter directly on map to move
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelection(null)}
            className="ml-2 text-[#787c80] hover:text-[#2c2f33]"
          >
            ×
          </button>
        </div>
      )}

      {/* Right Collapsible Focused Scenario Briefing & Orders Tray */}
      {trayOpen && (
        <aside className="glass-panel absolute top-16 right-3 bottom-4 z-20 flex w-[340px] max-w-[92vw] flex-col overflow-hidden rounded-3xl shadow-xl">
          {/* Sub-tabs */}
          <div className="flex items-center gap-1 border-b border-[#2c2f33]/10 p-2 bg-[#f8f5ef]/75">
            <button
              type="button"
              onClick={() => setTrayTab('brief')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium transition-colors ${
                trayTab === 'brief'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              <span>Briefing</span>
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('orders')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium transition-colors ${
                trayTab === 'orders'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <ScrollText className="h-3.5 w-3.5" />
              <span>Orders</span>
            </button>
            <button
              type="button"
              onClick={() => setTrayTab('composer')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-medium transition-colors ${
                trayTab === 'composer'
                  ? 'bg-[#2c2f33] text-[#faf7f0]'
                  : 'text-[#5b6064] hover:bg-[#2c2f33]/7'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Set</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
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
                      {sliceResult.slicedAge.units.length}
                    </div>
                    <div className="text-[10px] text-[#6d7175]">Active Units</div>
                  </div>
                  <div>
                    <div className="font-mono-num text-sm font-semibold text-[#24272b]">
                      {sliceResult.slicedAge.nodes.length}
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
                      const count = sliceResult.slicedAge.units.filter((u) => u.side === f).length;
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
                      <span>AI Referee</span>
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
