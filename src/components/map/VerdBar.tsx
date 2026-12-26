import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  BoxSelect,
  Clock3,
  Compass,
  Crosshair,
  Download,
  GitBranch,
  GitCompareArrows,
  Globe2,
  HardDrive,
  HelpCircle,
  History,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  MapPin,
  MoreVertical,
  MousePointer2,
  Network,
  Palette,
  Pentagon,
  Play,
  Plus,
  Redo2,
  Route,
  Ruler,
  ShieldCheck,
  Sparkles,
  Spline,
  Undo2,
  Users,
  Wand2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import {
  parseDeterministicCommand,
  type CoherentForceSpec,
} from '../../engine/commands';
import { RELATION_META } from '../../engine/graph';
import {
  buildCompactWorldContext,
  buildLocalKernelSuggestions,
  queryAiKernel,
  type KernelAiResult,
  type KernelSuggestion,
  type KernelUiAction,
} from '../../engine/kernel';
import {
  getTerminalAutocompletes,
  parseAndRunTerminalQuery,
  TERMINAL_HELPER_GROUPS,
  type AutocompleteCategory,
  type AutocompleteOption,
  type TerminalActionChip,
  type TerminalReport,
  type TerminalRowAction,
} from '../../engine/terminal';
import type {
  AgeEra,
  AtlasCommand,
  EntityRef,
  FactionId,
  LayerKey,
  LineCategory,
  LocalPlanTemplateId,
  LonLat,
  MapNode,
  MapStyleId,
  MapTool,
  MilitaryUnit,
  NodeCategory,
  RelationType,
  SelectionTarget,
  WorkspaceTab,
  WorldState,
  ZoneCategory,
} from '../../types/world';

export interface VerdBarProps {
  world: WorldState;
  activeAge: AgeEra;
  mapStyle: MapStyleId;
  activeTab: WorkspaceTab;
  selection: SelectionTarget;
  focusSignal: number;
  tool: MapTool;
  onToolChange: (tool: MapTool) => void;
  placeKind: NodeCategory | 'unit';
  onPlaceKindChange: (kind: NodeCategory | 'unit') => void;
  drawLineCategory: LineCategory;
  onDrawLineCategoryChange: (cat: LineCategory) => void;
  drawZoneCategory: ZoneCategory;
  onDrawZoneCategoryChange: (cat: ZoneCategory) => void;
  drawCoupledFrontMode: boolean;
  onToggleCoupledFrontMode: (v: boolean) => void;
  drawRightFaction: FactionId;
  onDrawRightFactionChange: (f: FactionId) => void;
  linkRelation: RelationType;
  onLinkRelationChange: (r: RelationType) => void;
  drawFaction: string;
  onDrawFactionChange: (faction: string) => void;
  multiSelection: EntityRef[];
  onGroupMultiSelection: () => void;
  onBulkFactionMultiSelection: (side: FactionId) => void;
  onBulkFlagMultiSelection: () => void;
  onSendMultiSelectionToChat?: () => void;
  onClearMultiSelection: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onWiderWorld: () => void;
  onExportPng: () => void;
  onExecuteUiAction: (action: KernelUiAction) => void;
  onStageProposal: (summary: string, command: AtlasCommand) => void;
  onApplyCommandNow: (command: AtlasCommand) => void;
  // Map-anchored deterministic commands & quick actions
  mapAnchor?: LonLat | null;
  onClearMapAnchor?: () => void;
  onDeployCoherentForce?: (spec: CoherentForceSpec) => void;
  onQuickPlaceUnit?: (unit: Omit<MilitaryUnit, 'id'>) => void;
  onQuickPlaceNode?: (node: Omit<MapNode, 'id'>) => void;
  supplyVisualMode?: boolean;
  onToggleSupplyVisualMode?: (forceState?: boolean) => void;
  onSetLayers?: (mode: 'show' | 'hide' | 'only', keys: LayerKey[]) => void;
  onSwitchAge?: (ageId: string) => void;
  onOpenLocalPlan?: (planId: string) => void;
  onCreateAndLaunchScene?: (name: string, focus: 'anchor' | 'oil' | 'front') => void;
  onRepairIntegrity?: () => void;
  onOpenLocalPlanStudio?: (templateId?: LocalPlanTemplateId) => void;
  onOpenScenario?: () => void;
  onStartTour?: () => void;
  onCreateTurn?: () => void;
  onNotify?: (msg: string) => void;
  // Optional Wave 1B strategic & canon workbench callbacks (100% backwards-compatible)
  onOpenCanonWorkbench?: (tab?: 'dedupe' | 'graph' | 'diff' | 'lint') => void;
  onAutoWireGraph?: () => void;
  onToggleSupplyFlows?: (forceState?: boolean) => void;
  animateSupplyFlows?: boolean;
  onSetAgeDiff?: (fromAgeId: string | null, toAgeId: string | null) => void;
  activeDiffActive?: boolean;
  onHighlightLogisticsPath?: (waypoints: LonLat[] | null, label?: string) => void;
  onSaveDiskBackup?: () => void;
  duplicateCount?: number;
  chokepointCount?: number;
}

const PLACE_OPTIONS: { id: NodeCategory | 'unit'; label: string }[] = [
  { id: 'unit', label: 'Unit Counter' },
  { id: 'place', label: 'City / Town' },
  { id: 'fort', label: 'Fortress' },
  { id: 'base', label: 'Naval Base' },
  { id: 'airfield', label: 'Airfield' },
  { id: 'industry', label: 'Industry' },
  { id: 'oil', label: 'Oil Facility' },
  { id: 'depot', label: 'Supply Depot' },
  { id: 'story', label: 'Lore Note' },
  { id: 'pin', label: 'Custom Pin' },
];

const LINE_OPTIONS: { id: LineCategory; label: string }[] = [
  { id: 'front', label: 'Frontline' },
  { id: 'axis', label: 'Attack Axis' },
  { id: 'supply', label: 'Supply Line' },
  { id: 'border', label: 'Border' },
  { id: 'rail', label: 'Railway' },
  { id: 'route', label: 'Sea / Trade Route' },
];

const ZONE_OPTIONS: { id: ZoneCategory; label: string }[] = [
  { id: 'zone', label: 'Control Zone' },
  { id: 'legion', label: 'Legion Sector' },
  { id: 'tier', label: 'Tier Region' },
  { id: 'agri', label: 'Agriculture' },
  { id: 'fourthZone', label: 'Fourth Zone' },
];

const RELATION_OPTIONS: RelationType[] = [
  'supplies',
  'commands',
  'defends',
  'produces_for',
  'allied_with',
  'contested_by',
];

const FACTIONS: FactionId[] = ['compact', 'turkey', 'greece', 'spain', 'france', 'other', 'plan'];

const HOTBAR_SLOTS: {
  keyNum: string;
  id: MapTool;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { keyNum: '1', id: 'select', label: 'Select', Icon: MousePointer2 },
  { keyNum: '2', id: 'boxSelect', label: 'Box', Icon: BoxSelect },
  { keyNum: '3', id: 'place', label: 'Place', Icon: Plus },
  { keyNum: '4', id: 'drawLine', label: 'Line', Icon: Spline },
  { keyNum: '5', id: 'drawZone', label: 'Zone', Icon: Pentagon },
  { keyNum: '6', id: 'link', label: 'Link', Icon: Link2 },
  { keyNum: '7', id: 'measure', label: 'Measure', Icon: Ruler },
];

const KEYBIND_HELP: [string, string][] = [
  ['1 – 7', 'Switch Verd-Bar tool (Select, Box, Place, Line, Zone, Link, Measure)'],
  ['/ or Ctrl+K', 'Focus Verd-Bar command, search & AI input'],
  ['↑ / ↓', 'Cycle command history or navigate live autocomplete'],
  ['Tab', 'Complete active autocomplete suggestion without submitting'],
  ['M', 'Cycle all 9 Cartographic Map Styles'],
  ['0', 'Fly out to full Wider World (Europe · Atlantic · Africa · Middle East)'],
  ['P', 'Launch Focused Scenario & Wargame Player'],
  ['G', 'Group 2+ box-selected units or cities into a Formation'],
  ['Shift + Drag', 'Quick marquee box-select from any tool'],
  ['Ctrl+Z / Y', 'Undo / Redo map edits'],
];

const LOCK_STORAGE_KEY = 'thrace_verdbar_locked_v1';
const MAX_CMD_HISTORY = 30;

function formatAnchor(pt: LonLat): string {
  const latStr = `${Math.abs(pt[1]).toFixed(2)}°${pt[1] >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(pt[0]).toFixed(2)}°${pt[0] >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lonStr}`;
}

function categoryPillClasses(cat?: AutocompleteCategory): string {
  switch (cat) {
    case 'QUERY':
      return 'bg-[#3b6a7a]/15 text-[#224c5a] dark:bg-sky-400/15 dark:text-sky-300';
    case 'STYLE':
      return 'bg-[#8c7042]/18 text-[#5f471f] dark:bg-amber-400/15 dark:text-amber-300';
    case 'PLACE':
      return 'bg-[#3c6e58]/15 text-[#23523d] dark:bg-emerald-400/15 dark:text-emerald-300';
    case 'UNIT':
      return 'bg-[#a8493c]/15 text-[#7f2e24] dark:bg-rose-400/15 dark:text-rose-300';
    case 'COMMAND':
    default:
      return 'bg-[#2c2f33]/12 text-[#2c2f33] dark:bg-slate-400/18 dark:text-slate-200';
  }
}

export const VerdBar: React.FC<VerdBarProps> = ({
  world,
  activeAge,
  mapStyle,
  activeTab,
  selection,
  focusSignal,
  tool,
  onToolChange,
  placeKind,
  onPlaceKindChange,
  drawLineCategory,
  onDrawLineCategoryChange,
  drawZoneCategory,
  onDrawZoneCategoryChange,
  drawCoupledFrontMode,
  onToggleCoupledFrontMode,
  drawRightFaction,
  onDrawRightFactionChange,
  linkRelation,
  onLinkRelationChange,
  drawFaction,
  onDrawFactionChange,
  multiSelection,
  onGroupMultiSelection,
  onBulkFactionMultiSelection,
  onBulkFlagMultiSelection,
  onSendMultiSelectionToChat,
  onClearMultiSelection,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onFitView,
  onWiderWorld,
  onExportPng,
  onExecuteUiAction,
  onStageProposal,
  onApplyCommandNow,
  mapAnchor = null,
  onClearMapAnchor,
  onDeployCoherentForce,
  onQuickPlaceUnit,
  onQuickPlaceNode,
  supplyVisualMode = false,
  onToggleSupplyVisualMode,
  onSetLayers,
  onSwitchAge,
  onOpenLocalPlan,
  onCreateAndLaunchScene,
  onRepairIntegrity,
  onOpenLocalPlanStudio,
  onOpenScenario,
  onStartTour,
  onCreateTurn,
  onNotify,
  onOpenCanonWorkbench,
  onAutoWireGraph,
  onToggleSupplyFlows,
  animateSupplyFlows = false,
  onSetAgeDiff,
  activeDiffActive = false,
  onHighlightLogisticsPath,
  onSaveDiskBackup,
  duplicateCount = 0,
  chokepointCount = 0,
}) => {
  const [hoveredSlot, setHoveredSlot] = useState<MapTool | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const [isLocked, setIsLocked] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(LOCK_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [barHovered, setBarHovered] = useState(false);
  const [idleCollapsed, setIdleCollapsed] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [query, setQuery] = useState('');
  const [barFocused, setBarFocused] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [navIdx, setNavIdx] = useState(0);
  const [navActive, setNavActive] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<KernelAiResult | null>(null);
  const [terminalReport, setTerminalReport] = useState<TerminalReport | null>(null);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [stagedKeys, setStagedKeys] = useState<Record<number, 'staged' | 'applied'>>({});
  const [highlightedPathLabel, setHighlightedPathLabel] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<number | null>(null);
  const draftBeforeHistoryRef = useRef<string>('');

  const toggleLock = () => {
    setIsLocked((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(LOCK_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (next) setIdleCollapsed(false);
      onNotify?.(next ? 'Verd-Bar pinned open' : 'Verd-Bar auto-minimize enabled');
      return next;
    });
  };

  // Busy = bar must stay expanded
  const isBusy =
    isLocked ||
    barHovered ||
    barFocused ||
    showHelp ||
    moreMenuOpen ||
    aiLoading ||
    Boolean(aiResult) ||
    Boolean(aiError) ||
    Boolean(terminalReport) ||
    Boolean(query.trim()) ||
    multiSelection.length > 0;

  useEffect(() => {
    if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isBusy) {
      setIdleCollapsed(false);
      return;
    }
    idleTimerRef.current = window.setTimeout(() => {
      setIdleCollapsed(true);
    }, 3200);
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [isBusy, tool]);

  // Focus input when parent triggers Ctrl+K or /
  useEffect(() => {
    if (focusSignal > 0) {
      setIdleCollapsed(false);
      setBarFocused(true);
      setShowHelp(false);
      setMoreMenuOpen(false);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [focusSignal]);

  // Close popovers when clicking outside VerdBar
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setBarFocused(false);
        setShowHelp(false);
        setMoreMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Only compute suggestions when the user actually types (no clutter list on empty focus!)
  const hasTypedQuery = query.trim().length > 0;
  const suggestions = useMemo(
    () => (hasTypedQuery ? buildLocalKernelSuggestions(query, world, activeAge, selection) : []),
    [hasTypedQuery, query, world, activeAge, selection]
  );

  // Instant deterministic command preview & fuzzy autocompletes as user types
  const detPreview = useMemo(
    () =>
      hasTypedQuery
        ? parseDeterministicCommand(query, {
            anchor: mapAnchor,
            defaultFaction: drawFaction,
          })
        : null,
    [hasTypedQuery, query, mapAnchor, drawFaction]
  );

  const autocompletes = useMemo(
    () => (hasTypedQuery ? getTerminalAutocompletes(query, world, activeAge) : []),
    [hasTypedQuery, query, world, activeAge]
  );

  const queryPreview = useMemo(
    () =>
      hasTypedQuery && !detPreview
        ? parseAndRunTerminalQuery(query, world, activeAge, { mapAnchor })
        : null,
    [hasTypedQuery, detPreview, query, world, activeAge, mapAnchor]
  );

  const visibleAutocompletes = useMemo(() => autocompletes.slice(0, 7), [autocompletes]);
  const visibleSuggestions = useMemo(() => suggestions.slice(0, 6), [suggestions]);
  const totalNavItems = visibleAutocompletes.length + visibleSuggestions.length;

  useEffect(() => {
    setNavIdx(0);
    setNavActive(false);
  }, [query]);

  const openSlotHover = (slot: MapTool) => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    setHoveredSlot(slot);
  };

  const closeSlotHoverSoon = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setHoveredSlot(null), 160);
  };

  const pushHistory = (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    setCmdHistory((prev) => [trimmed, ...prev.filter((x) => x !== trimmed)].slice(0, MAX_CMD_HISTORY));
    setHistoryIdx(-1);
    draftBeforeHistoryRef.current = '';
  };

  const resolveAgeByYear = (year: number): AgeEra | null => {
    if (!world.ages.length) return null;
    const exact = world.ages.find((a) => a.meta.year === year);
    if (exact) return exact;
    return [...world.ages].sort(
      (a, b) => Math.abs(a.meta.year - year) - Math.abs(b.meta.year - year)
    )[0];
  };

  const applyTerminalReport = (report: TerminalReport) => {
    if (report.autoLayersOn?.length) onSetLayers?.('show', report.autoLayersOn);
    if (report.autoSupplyMode) onToggleSupplyVisualMode?.(true);
    if (report.autoSwitchAgeId) onSwitchAge?.(report.autoSwitchAgeId);
    setTerminalReport(report);
    setAiResult(null);
    setAiError(null);
    setShowHelp(false);
    setBarFocused(true);
  };

  const runDeterministicCommand = (
    cmd: NonNullable<ReturnType<typeof parseDeterministicCommand>>
  ) => {
    switch (cmd.kind) {
      case 'createForce':
        onDeployCoherentForce?.(cmd.spec);
        break;
      case 'placeUnit':
        onQuickPlaceUnit?.(cmd.unit);
        break;
      case 'placeNode':
        onQuickPlaceNode?.(cmd.node);
        break;
      case 'toggleSupplyMode':
        onToggleSupplyVisualMode?.(cmd.forceState);
        break;
      case 'setLayers':
        onSetLayers?.(cmd.mode, cmd.keys);
        onNotify?.(cmd.label);
        break;
      case 'repairIntegrity':
        onRepairIntegrity?.();
        break;
      case 'openLocalPlan':
        onOpenLocalPlanStudio?.(cmd.templateId);
        break;
      case 'openCanonWorkbench':
        if (onOpenCanonWorkbench) {
          onOpenCanonWorkbench(cmd.initialTab);
          onNotify?.(cmd.label);
        } else {
          // Graceful fallback before host wires workbench modal: show inline canon audit report
          const fallbackRep = parseAndRunTerminalQuery('canon audit', world, activeAge, {
            mapAnchor,
          });
          if (fallbackRep) {
            applyTerminalReport(fallbackRep);
            setQuery('');
            return;
          }
          onNotify?.(cmd.label);
        }
        break;
      case 'autoWireGraph':
        onAutoWireGraph?.();
        onNotify?.(
          onAutoWireGraph
            ? 'Auto-wired operational supply & command links'
            : 'Auto-wire graph command ready'
        );
        break;
      case 'toggleSupplyFlows': {
        const nextFlowState =
          typeof cmd.forceState === 'boolean' ? cmd.forceState : !animateSupplyFlows;
        onToggleSupplyFlows?.(cmd.forceState);
        onNotify?.(nextFlowState ? 'Living supply flows enabled' : 'Living supply flows paused');
        break;
      }
      case 'setAgeDiff':
        if (cmd.clear) {
          onSetAgeDiff?.(null, null);
          onNotify?.('Cleared cross-age diff overlay');
        } else if (typeof cmd.fromYear === 'number' && typeof cmd.toYear === 'number') {
          const ageA = resolveAgeByYear(cmd.fromYear);
          const ageB = resolveAgeByYear(cmd.toYear);
          if (ageA && ageB && ageA.id !== ageB.id) {
            onSetAgeDiff?.(ageA.id, ageB.id);
            onNotify?.(
              `Cross-age diff active: ${ageA.name} (Yr ${ageA.meta.year}) → ${ageB.name} (Yr ${ageB.meta.year})`
            );
            const rep = parseAndRunTerminalQuery(
              `diff ${ageA.meta.year} ${ageB.meta.year}`,
              world,
              activeAge,
              { mapAnchor }
            );
            if (rep) {
              applyTerminalReport(rep);
              setQuery('');
              return;
            }
          } else {
            onNotify?.('Need two distinct Ages to compare.');
          }
        }
        break;
      case 'saveDiskBackup':
        onSaveDiskBackup?.();
        onNotify?.(
          onSaveDiskBackup ? 'Saved world archive backup to disk' : 'Disk backup command triggered'
        );
        break;
      case 'uiAction':
        onExecuteUiAction(cmd.action);
        break;
    }
    setQuery('');
    setTerminalReport(null);
    setBarFocused(false);
    inputRef.current?.blur();
  };

  const runTerminalText = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    pushHistory(t);
    setNavActive(false);
    if (t === '/help' || t === 'help' || t === '?') {
      setShowHelp(true);
      setTerminalReport(null);
      return;
    }
    const det = parseDeterministicCommand(t, {
      anchor: mapAnchor,
      defaultFaction: drawFaction,
    });
    if (det) {
      runDeterministicCommand(det);
      return;
    }
    const rep = parseAndRunTerminalQuery(t, world, activeAge, { mapAnchor });
    if (rep) {
      applyTerminalReport(rep);
      setQuery('');
      return;
    }
    const sugIdx = navIdx >= visibleAutocompletes.length ? navIdx - visibleAutocompletes.length : 0;
    const matchedSug = visibleSuggestions[sugIdx] || visibleSuggestions[0];
    if (matchedSug && t.length <= 24 && !t.includes('?')) {
      handleSelectSuggestion(matchedSug);
      return;
    }
    runAiPrompt(t);
  };

  const handleSelectAutocomplete = (ac: AutocompleteOption) => {
    setHistoryIdx(-1);
    setNavActive(false);
    if (ac.select) {
      pushHistory(ac.text);
      if (typeof ac.lon === 'number' && typeof ac.lat === 'number') {
        onExecuteUiAction({
          kind: 'flyTo',
          label: ac.text,
          lon: ac.lon,
          lat: ac.lat,
          zoom: 4.4,
        });
      }
      onExecuteUiAction({ kind: 'selectEntity', label: ac.text, target: ac.select });
      setQuery('');
      setBarFocused(false);
      inputRef.current?.blur();
      return;
    }
    if (ac.runImmediately) {
      runTerminalText(ac.text);
    } else {
      setQuery(ac.text);
      setBarFocused(true);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  };

  const handleTerminalRowClick = (row: TerminalRowAction) => {
    if (row.actionKind === 'highlightPath' && row.waypoints) {
      const label = row.actionTitle || row.title;
      onHighlightLogisticsPath?.(row.waypoints, label);
      setHighlightedPathLabel(label);
      onNotify?.(`Highlighted path: ${label}`);
      return;
    }
    if (row.actionKind === 'openCanonWorkbench') {
      onOpenCanonWorkbench?.(row.tab);
      onNotify?.(`Opened Canon Workbench${row.tab ? ` (${row.tab})` : ''}`);
      return;
    }
    if (row.actionKind === 'autoWireGraph') {
      onAutoWireGraph?.();
      onNotify?.('Auto-wired operational supply & command links');
      return;
    }
    if (row.actionKind === 'setAgeDiff' && row.fromAgeId && row.toAgeId) {
      onSetAgeDiff?.(row.fromAgeId, row.toAgeId);
      onNotify?.(`Enabled map diff: ${row.title}`);
      return;
    }
    if (row.actionKind === 'toggleSupplyFlows') {
      onToggleSupplyFlows?.();
      onNotify?.(animateSupplyFlows ? 'Living supply flows paused' : 'Living supply flows enabled');
      return;
    }
    if (row.openPlanId && onOpenLocalPlan) {
      onOpenLocalPlan(row.openPlanId);
      return;
    }
    if (typeof row.lon === 'number' && typeof row.lat === 'number') {
      onExecuteUiAction({
        kind: 'flyTo',
        label: row.title,
        lon: row.lon,
        lat: row.lat,
        zoom: row.zoom ?? 4.2,
      });
    }
    if (row.select) {
      onExecuteUiAction({ kind: 'selectEntity', label: row.title, target: row.select });
    }
  };

  const handleTerminalActionChip = (chip: TerminalActionChip) => {
    if (chip.kind === 'ui' && chip.uiAction) {
      onExecuteUiAction(chip.uiAction);
    } else if (chip.kind === 'layer') {
      if (chip.layersOn?.length) onSetLayers?.('show', chip.layersOn);
      if (chip.layersOff?.length) onSetLayers?.('hide', chip.layersOff);
    } else if (chip.kind === 'supplyMode') {
      onToggleSupplyVisualMode?.(chip.supplyMode);
    } else if (chip.kind === 'openPlan' && chip.planId) {
      onOpenLocalPlan?.(chip.planId);
    } else if (chip.kind === 'switchAge' && chip.ageId) {
      onSwitchAge?.(chip.ageId);
      onNotify?.(`Switched age: ${chip.label}`);
    } else if (chip.kind === 'createScene' && chip.sceneName) {
      onCreateAndLaunchScene?.(chip.sceneName, chip.sceneFocus || 'anchor');
      setTerminalReport(null);
      setBarFocused(false);
    } else if (chip.kind === 'runCommand' && chip.commandText) {
      runTerminalText(chip.commandText);
    } else if (chip.kind === 'askAi' && chip.aiPrompt) {
      setTerminalReport(null);
      runAiPrompt(chip.aiPrompt);
    } else if (chip.kind === 'highlightPath' && chip.waypoints) {
      const pathTitle = chip.title || chip.label;
      onHighlightLogisticsPath?.(chip.waypoints, pathTitle);
      setHighlightedPathLabel(pathTitle);
      if (chip.waypoints.length > 0) {
        const mid = chip.waypoints[Math.floor(chip.waypoints.length / 2)];
        if (mid) {
          onExecuteUiAction({
            kind: 'flyTo',
            label: pathTitle,
            lon: mid[0],
            lat: mid[1],
            zoom: 2.6,
          });
        }
      }
      onNotify?.(`Highlighted logistics path: ${pathTitle}`);
    } else if (chip.kind === 'openCanonWorkbench') {
      onOpenCanonWorkbench?.(chip.tab);
      onNotify?.(`Opened Canon Workbench${chip.tab ? ` (${chip.tab})` : ''}`);
    } else if (chip.kind === 'autoWireGraph') {
      onAutoWireGraph?.();
      onNotify?.('Auto-wired operational supply & command links');
    } else if (chip.kind === 'setAgeDiff' && chip.fromAgeId && chip.toAgeId) {
      onSetAgeDiff?.(chip.fromAgeId, chip.toAgeId);
      onNotify?.(`Enabled cross-age map diff: ${chip.label}`);
    } else if (chip.kind === 'toggleSupplyFlows') {
      const nextFlowState =
        typeof chip.forceState === 'boolean' ? chip.forceState : !animateSupplyFlows;
      onToggleSupplyFlows?.(chip.forceState);
      onNotify?.(nextFlowState ? 'Living supply flows enabled' : 'Living supply flows paused');
    }
  };

  const runAiPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || aiLoading) return;
    setIdleCollapsed(false);
    setBarFocused(true);
    setShowHelp(false);
    setMoreMenuOpen(false);
    setTerminalReport(null);
    setAiLoading(true);
    setAiError(null);
    setStagedKeys({});
    try {
      const context = buildCompactWorldContext(world, activeAge, {
        mapStyle,
        activeTab,
        selection,
        activeScenario: null,
        mapAnchor,
      });
      const result = await queryAiKernel({ prompt: trimmed, mode: 'omnibar', context });
      setAiResult(result);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not reach AI kernel.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSelectSuggestion = (item: KernelSuggestion) => {
    if (item.aiPrompt) {
      setQuery(item.aiPrompt);
      runAiPrompt(item.aiPrompt);
      return;
    }
    if (item.action) {
      onExecuteUiAction(item.action);
      setQuery('');
      setBarFocused(false);
      inputRef.current?.blur();
    }
  };

  const handleQuickDiffToggle = () => {
    if (activeDiffActive) {
      onSetAgeDiff?.(null, null);
      onNotify?.('Cleared cross-age diff overlay');
      return;
    }
    const sortedAges = [...world.ages].sort((a, b) => a.meta.year - b.meta.year);
    if (sortedAges.length >= 2) {
      const curIdx = sortedAges.findIndex((a) => a.id === activeAge.id);
      const fromAge = curIdx > 0 ? sortedAges[curIdx - 1] : sortedAges[0];
      const toAge = curIdx > 0 ? sortedAges[curIdx] : sortedAges[1];
      onSetAgeDiff?.(fromAge.id, toAge.id);
      onNotify?.(`Diff active: Yr ${fromAge.meta.year} → Yr ${toAge.meta.year}`);
    } else if (onOpenCanonWorkbench) {
      onOpenCanonWorkbench('diff');
    }
  };

  const badgeIcon = (cat: KernelSuggestion['category']) => {
    switch (cat) {
      case 'Style':
        return <Palette className="h-3.5 w-3.5 text-[#7b6137]" />;
      case 'Scenario':
        return <Play className="h-3.5 w-3.5 text-[#3b6a7a] dark:text-sky-300" />;
      case 'Jump':
        return <Compass className="h-3.5 w-3.5 text-[#51686a] dark:text-teal-300" />;
      case 'AI':
        return <Sparkles className="h-3.5 w-3.5 text-[#8c7042]" />;
      case 'Entity':
        return <MapPin className="h-3.5 w-3.5 text-[#5b6064]" />;
      default:
        return <Wand2 className="h-3.5 w-3.5 text-[#5b6064]" />;
    }
  };

  const hasStrategicMenuItems = Boolean(
    onOpenCanonWorkbench ||
      onToggleSupplyFlows ||
      onAutoWireGraph ||
      onSetAgeDiff ||
      onSaveDiskBackup
  );
  const hasAlertBadge =
    duplicateCount > 0 || activeDiffActive || animateSupplyFlows || Boolean(highlightedPathLabel);

  // Only pop up the drawer when there is genuinely something to show
  const showSuggestions =
    barFocused &&
    !showHelp &&
    hasTypedQuery &&
    (visibleSuggestions.length > 0 ||
      Boolean(detPreview) ||
      Boolean(queryPreview) ||
      visibleAutocompletes.length > 0);
  const showPopover =
    showHelp ||
    Boolean(terminalReport) ||
    aiLoading ||
    Boolean(aiResult) ||
    Boolean(aiError) ||
    showSuggestions;
  const activeSlotObj = HOTBAR_SLOTS.find((s) => s.id === tool) || HOTBAR_SLOTS[0];
  const ActiveToolIcon = activeSlotObj.Icon;

  // Collapsed slim quiet handle when unlocked & idle
  if (idleCollapsed && !isBusy) {
    return (
      <div
        ref={containerRef}
        onMouseEnter={() => {
          setBarHovered(true);
          setIdleCollapsed(false);
        }}
        className="pointer-events-auto fixed bottom-3 left-1/2 -translate-x-1/2 z-30"
      >
        <button
          type="button"
          onClick={() => {
            setIdleCollapsed(false);
            setBarFocused(true);
            window.setTimeout(() => inputRef.current?.focus(), 20);
          }}
          title="Expand Verd-Bar (hover or press /)"
          className="glass-panel flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] font-medium text-[#3c4045] shadow-md hover:shadow-lg transition-all"
        >
          <ActiveToolIcon className="h-3.5 w-3.5 text-[#7b6137]" />
          <span>{activeSlotObj.label}</span>
          {mapAnchor && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#9c732e]" title="Map anchor active" />
          )}
          {animateSupplyFlows && (
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Living flows active" />
          )}
          {activeDiffActive && (
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Cross-age diff active" />
          )}
          <span className="text-[#8a8e91] dark:text-slate-400 font-mono-num text-[10px]">· /</span>
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setBarHovered(true)}
      onMouseLeave={() => setBarHovered(false)}
      className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 max-w-[calc(100vw-24px)]"
    >
      {/* Multi-selection Batch Actions Bar */}
      {multiSelection.length > 0 && (
        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-2 rounded-2xl px-3 py-1.5 text-xs">
          <span className="font-mono-num font-semibold text-[#7b6137]">
            {multiSelection.length} selected
          </span>
          {multiSelection.length >= 2 && (
            <button
              type="button"
              onClick={onGroupMultiSelection}
              className="flex items-center gap-1 rounded-xl bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#3e4247] transition-colors"
            >
              <Users className="h-3 w-3" />
              <span>Group (G)</span>
            </button>
          )}
          <div className="flex items-center gap-1 border-l border-[#2c2f33]/12 pl-2">
            {FACTIONS.slice(0, 6).map((f) => (
              <button
                key={f}
                type="button"
                title={`Reassign all to ${FACTION_LABELS[f]}`}
                onClick={() => onBulkFactionMultiSelection(f)}
                className="h-4 w-4 rounded-full border border-[#2c2f33]/25 hover:scale-110 transition-transform"
                style={{ backgroundColor: FACTION_COLORS[f] }}
              />
            ))}
          </div>
          {onSendMultiSelectionToChat && (
            <button
              type="button"
              onClick={onSendMultiSelectionToChat}
              title="Pin all selected units & nodes as live JSON into AI Chat to discuss or batch-edit"
              className="flex items-center gap-1 rounded-xl bg-emerald-600/14 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-600/24 dark:bg-emerald-400/18 dark:text-emerald-200 transition-colors"
            >
              <Sparkles className="h-3 w-3" />
              <span>Send to Chat</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBulkFlagMultiSelection}
            className="flex items-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium text-[#8c6427] hover:bg-[#8c7042]/12 transition-colors"
          >
            <AlertCircle className="h-3 w-3" />
            <span>Flag Unsure</span>
          </button>
          <button
            type="button"
            onClick={onClearMultiSelection}
            className="text-[11px] text-[#6d7175] hover:text-[#2c2f33] px-1"
          >
            Clear
          </button>
        </div>
      )}

      {/* Upward-Expanding Hybrid Command / Help / AI Drawer (never pops up empty noise) */}
      {showPopover && (
        <div className="pointer-events-auto glass-panel w-[540px] max-w-[calc(100vw-24px)] max-h-[52vh] overflow-y-auto rounded-3xl p-3 shadow-2xl space-y-2.5 text-xs">
          {/* Interactive Zero-Memorization Command Helper Drawer */}
          {showHelp && (
            <div className="rounded-2xl bg-[#fbf9f4]/95 border border-[#2c2f33]/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-semibold text-[#24272b]">
                  Verd-Bar Terminal Helpers
                </span>
                <button
                  type="button"
                  onClick={() => setShowHelp(false)}
                  className="text-[#787c80] dark:text-slate-400 hover:text-[#2c2f33] dark:hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="space-y-2.5">
                {TERMINAL_HELPER_GROUPS.map((grp) => (
                  <div key={grp.title} className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#7b6137]">
                      {grp.title}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {grp.items.map((item) => (
                        <button
                          key={item.cmd}
                          type="button"
                          title={item.hint}
                          onClick={() => {
                            if (item.template) {
                              setQuery(item.cmd);
                              setShowHelp(false);
                              setBarFocused(true);
                              window.setTimeout(() => inputRef.current?.focus(), 10);
                            } else {
                              setShowHelp(false);
                              runTerminalText(item.cmd);
                            }
                          }}
                          className="rounded-lg border border-[#2c2f33]/12 bg-[#f3efe6] px-2 py-1 text-[11px] font-medium text-[#24272b] hover:border-[#8c7042]/45 hover:bg-[#eae3d3] dark:hover:bg-[#273344] transition-colors"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-2 gap-1.5 border-t border-[#2c2f33]/10 pt-2">
                {KEYBIND_HELP.slice(0, 8).map(([k, desc]) => (
                  <div key={k} className="flex items-center gap-1.5 text-[10px] text-[#555a5e]">
                    <span className="font-mono-num rounded bg-[#2c2f33] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#faf7f0] dark:text-[#10161d] shrink-0">
                      {k}
                    </span>
                    <span className="truncate">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Deterministic Terminal Report Card (Pathfinder, Choke Points, Canon Audit, Cross-Age Diff, Tech/Doctrine, Oil, Supply, OOB, Corridors, Status) */}
          {terminalReport && !aiLoading && (
            <div className="rounded-2xl border border-[#8c7042]/28 dark:border-amber-300/20 bg-[#fbf9f4] p-3.5 shadow-sm space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-display text-sm font-semibold text-[#24272b]">
                      {terminalReport.title}
                    </span>
                    {terminalReport.badge && (
                      <span className="rounded-md bg-[#8c7042]/14 dark:bg-amber-400/15 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#6b5022] dark:text-amber-200">
                        {terminalReport.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-[#45494e] dark:text-[#bac6d4]">
                    {terminalReport.summary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTerminalReport(null)}
                  className="text-[11px] text-[#7b7f82] hover:text-[#2c2f33] dark:hover:text-slate-100 shrink-0"
                >
                  Dismiss
                </button>
              </div>

              {terminalReport.metrics && terminalReport.metrics.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {terminalReport.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-xl border border-[#2c2f33]/8 dark:border-slate-300/12 bg-[#f4f0e7] dark:bg-[#19222e] px-2.5 py-1.5"
                    >
                      <div className="text-[9.5px] uppercase tracking-wide text-[#706a5f] dark:text-[#8ea0b5]">
                        {m.label}
                      </div>
                      <div className="font-mono-num text-xs font-bold text-[#24272b] truncate">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {terminalReport.rows.length > 0 && (
                <div className="max-h-[196px] overflow-y-auto space-y-1 pr-0.5">
                  {terminalReport.rows.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => handleTerminalRowClick(row)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#2c2f33]/8 dark:border-slate-300/12 bg-[#f7f4ec] dark:bg-[#1b2431] px-2.5 py-1.5 text-left hover:border-[#8c7042]/45 dark:hover:border-amber-300/35 hover:bg-[#eee8da] dark:hover:bg-[#243041] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[11.5px] text-[#24272b] truncate">
                          {row.title}
                        </div>
                        <div className="text-[10.5px] text-[#5e6266] dark:text-[#98a9bc] truncate">
                          {row.subtitle}
                        </div>
                      </div>
                      {row.badge && (
                        <span
                          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            row.badgeTone === 'warn'
                              ? 'bg-[#a8493c]/14 text-[#8c3429] dark:bg-rose-400/16 dark:text-rose-300'
                              : row.badgeTone === 'ok'
                                ? 'bg-[#3c6e58]/14 text-[#285440] dark:bg-emerald-400/16 dark:text-emerald-300'
                                : row.badgeTone === 'accent'
                                  ? 'bg-[#8c7042]/18 text-[#5c451f] dark:bg-amber-400/16 dark:text-amber-300'
                                  : 'bg-[#2c2f33]/10 text-[#4c5054] dark:bg-slate-400/16 dark:text-slate-300'
                          }`}
                        >
                          {row.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {terminalReport.actions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#2c2f33]/8">
                  {terminalReport.actions.map((chip, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleTerminalActionChip(chip)}
                      className="flex items-center gap-1 rounded-xl bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#3d4146] transition-colors"
                    >
                      {chip.kind === 'highlightPath' ? (
                        <Route className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
                      ) : chip.kind === 'openCanonWorkbench' ? (
                        <ShieldCheck className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
                      ) : chip.kind === 'autoWireGraph' ? (
                        <Network className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
                      ) : chip.kind === 'setAgeDiff' ? (
                        <GitCompareArrows className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
                      ) : chip.kind === 'toggleSupplyFlows' ? (
                        <Activity className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
                      ) : (
                        <ArrowRight className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
                      )}
                      <span>{chip.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {terminalReport.followUps.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-[#7a7e82] dark:text-slate-400">Next:</span>
                  {terminalReport.followUps.map((fup) => (
                    <button
                      key={fup}
                      type="button"
                      onClick={() => runTerminalText(fup)}
                      className="rounded-lg border border-[#8c7042]/24 dark:border-amber-300/25 bg-[#8c7042]/8 dark:bg-amber-400/10 px-2 py-0.5 font-mono-num text-[10px] text-[#5c4724] dark:text-amber-200 hover:bg-[#8c7042]/16 dark:hover:bg-amber-400/20 transition-colors"
                    >
                      {fup}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* AI Response Card */}
          {(aiLoading || aiError || aiResult) && (
            <div className="rounded-2xl border border-[#8c7042]/24 bg-[#fbf9f4] p-3.5 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#7b6137]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Verd-Bar AI Co-Pilot</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAiResult(null);
                    setAiError(null);
                  }}
                  className="text-[11px] text-[#7b7f82] hover:text-[#2c2f33]"
                >
                  Dismiss
                </button>
              </div>

              {aiLoading && (
                <div className="flex items-center gap-2 text-xs text-[#5f6367] py-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8c7042]" />
                  <span>
                    Reading {activeAge.name}
                    {mapAnchor ? ` around ${formatAnchor(mapAnchor)}` : ''}…
                  </span>
                </div>
              )}

              {aiError && (
                <div className="rounded-xl bg-[#a8493c]/10 px-3 py-2 text-xs text-[#8f382d]">
                  {aiError}
                </div>
              )}

              {aiResult && !aiLoading && (
                <div className="space-y-2.5">
                  <p className="text-xs leading-relaxed text-[#2c2f33]">{aiResult.reply}</p>

                  {aiResult.uiActions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {aiResult.uiActions.map((act, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            onExecuteUiAction(act);
                            setBarFocused(false);
                          }}
                          className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f3efe6] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#e7e1d4]"
                        >
                          <ArrowRight className="h-3 w-3 text-[#7b6137]" />
                          <span>{act.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {aiResult.proposals.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-[#2c2f33]/8">
                      {aiResult.proposals.map((prop, idx) => {
                        const st = stagedKeys[idx];
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 rounded-xl bg-[#f3efe6]/80 px-2.5 py-1.5"
                          >
                            <span className="text-[#2c2f33]">{prop.summary}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              {st ? (
                                <span className="text-[11px] font-medium text-[#3b6a7a]">
                                  {st === 'staged' ? 'Staged' : 'Placed'}
                                </span>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onStageProposal(prop.summary, prop.command);
                                      setStagedKeys((s) => ({ ...s, [idx]: 'staged' }));
                                    }}
                                    className="rounded-lg border border-[#3b6a7a]/30 bg-white px-2 py-0.5 text-[11px] text-[#2f5d6b]"
                                  >
                                    Stage
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onApplyCommandNow(prop.command);
                                      setStagedKeys((s) => ({ ...s, [idx]: 'applied' }));
                                    }}
                                    className="rounded-lg bg-[#2c2f33] px-2 py-0.5 text-[11px] text-[#faf7f0]"
                                  >
                                    Place
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {aiResult.followUps.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#2c2f33]/8">
                      {aiResult.followUps.map((fup, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setQuery(fup);
                            runAiPrompt(fup);
                          }}
                          className="rounded-xl border border-[#8c7042]/24 bg-[#8c7042]/8 px-2.5 py-1 text-[11px] text-[#5c4724] hover:bg-[#8c7042]/16 text-left"
                        >
                          {fup}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Instant Deterministic Match + Query Preview + Smart Keyboard Fuzzy Autocompletes + Search Suggestions */}
          {showSuggestions && (
            <div className="space-y-1.5">
              {historyIdx >= 0 && cmdHistory.length > 0 && (
                <div className="flex items-center justify-between rounded-xl bg-[#2c2f33]/6 dark:bg-slate-400/10 px-2.5 py-1 text-[10px] text-[#5f6367] dark:text-slate-300">
                  <span className="flex items-center gap-1.5 font-medium">
                    <History className="h-3 w-3 text-[#8c7042] dark:text-amber-300" />
                    <span>
                      Command history {historyIdx + 1} / {cmdHistory.length}
                    </span>
                  </span>
                  <span className="font-mono-num opacity-80">↑ / ↓ cycle · Enter run</span>
                </div>
              )}

              {detPreview && (
                <button
                  type="button"
                  onClick={() => runDeterministicCommand(detPreview)}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-[#8c7042]/14 dark:bg-amber-400/12 px-2.5 py-2 text-left text-[#24272b] hover:bg-[#8c7042]/22 dark:hover:bg-amber-400/20 transition-colors border border-[#8c7042]/28 dark:border-amber-300/25"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#2c2f33] text-[#e8c47a] dark:text-[#10161d]">
                    <Crosshair className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{detPreview.label}</div>
                    <div className="text-[10.5px] text-[#5c4724] dark:text-amber-200/85 truncate">
                      {mapAnchor
                        ? `Anchored at ${formatAnchor(mapAnchor)} · Press Enter to run`
                        : 'Instant deterministic command · Press Enter'}
                    </div>
                  </div>
                  <span className="rounded px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold bg-[#8c7042]/18 dark:bg-amber-400/18 text-[#5c4724] dark:text-amber-200 shrink-0">
                    ↵
                  </span>
                </button>
              )}

              {!detPreview && queryPreview && (
                <button
                  type="button"
                  onClick={() => runTerminalText(query)}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-[#3b6a7a]/12 dark:bg-sky-400/12 px-2.5 py-2 text-left text-[#24272b] hover:bg-[#3b6a7a]/20 dark:hover:bg-sky-400/20 transition-colors border border-[#3b6a7a]/25 dark:border-sky-300/25"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#24434e] dark:bg-sky-400/25 text-[#e8f4f8] dark:text-sky-100">
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{queryPreview.title}</div>
                    <div className="text-[10.5px] text-[#2e525f] dark:text-sky-200/85 truncate">
                      {queryPreview.badge} · Press Enter for live report
                    </div>
                  </div>
                  <span className="rounded px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold bg-[#3b6a7a]/16 dark:bg-sky-400/18 text-[#224c5a] dark:text-sky-200 shrink-0">
                    ↵
                  </span>
                </button>
              )}

              {visibleAutocompletes.length > 0 && (
                <div className="space-y-0.5 pt-0.5">
                  {visibleAutocompletes.map((ac, idx) => {
                    const isHighlighted = historyIdx === -1 && navIdx === idx;
                    const cat = ac.category || (ac.runImmediately ? 'COMMAND' : 'QUERY');
                    return (
                      <button
                        key={`${cat}-${ac.text}`}
                        type="button"
                        onMouseEnter={() => {
                          setNavIdx(idx);
                          setNavActive(true);
                        }}
                        onClick={() => handleSelectAutocomplete(ac)}
                        className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                          isHighlighted
                            ? 'bg-[#8c7042]/14 dark:bg-amber-400/14 text-[#1e2124] ring-1 ring-[#8c7042]/35 dark:ring-amber-300/30'
                            : 'text-[#3c4045] hover:bg-[#2c2f33]/6 dark:hover:bg-slate-400/10'
                        }`}
                      >
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono-num text-[9px] font-bold tracking-wider shrink-0 ${categoryPillClasses(cat)}`}
                        >
                          {cat}
                        </span>
                        <span className="font-mono-num text-[11px] font-semibold text-[#24272b] truncate shrink-0 max-w-[44%]">
                          {ac.text}
                        </span>
                        <span className="text-[10.5px] text-[#6d7175] dark:text-slate-400 truncate flex-1">
                          {ac.desc}
                        </span>
                        {isHighlighted && (
                          <span className="font-mono-num text-[9.5px] text-[#7b6137] dark:text-amber-300/90 shrink-0">
                            Tab · ↵
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {visibleSuggestions.length > 0 && (
                <div className={visibleAutocompletes.length > 0 ? 'space-y-0.5 border-t border-[#2c2f33]/8 pt-1' : 'space-y-0.5'}>
                  {visibleSuggestions.map((item, sIdx) => {
                    const combinedIdx = visibleAutocompletes.length + sIdx;
                    const isHighlighted = historyIdx === -1 && navActive && navIdx === combinedIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => {
                          setNavIdx(combinedIdx);
                          setNavActive(true);
                        }}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                          isHighlighted
                            ? 'bg-[#2c2f33]/10 dark:bg-slate-400/16 text-[#1e2124] ring-1 ring-[#2c2f33]/18 dark:ring-slate-300/20'
                            : 'text-[#3c4045] hover:bg-[#2c2f33]/5 dark:hover:bg-slate-400/10'
                        }`}
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/80 border border-[#2c2f33]/8">
                          {badgeIcon(item.category)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold truncate">{item.title}</div>
                          <div className="text-[10.5px] text-[#6d7175] dark:text-slate-400 truncate">
                            {item.subtitle}
                          </div>
                        </div>
                        <span className="text-[10px] text-[#8a8e91] dark:text-slate-400 shrink-0">
                          {item.category}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Vertical "More Actions" Quick Menu (Right of Measure 7) */}
      {moreMenuOpen && !showPopover && (
        <div className="pointer-events-auto self-end glass-panel w-[264px] max-w-[calc(100vw-24px)] max-h-[65vh] overflow-y-auto rounded-2xl p-1.5 shadow-2xl text-xs space-y-0.5">
          {/* Compact Strategic Quick-Chips Strip (Canon & Graph, Flows, Diff, Auto-Wire, Disk Backup) */}
          {hasStrategicMenuItems && (
            <>
              <div className="px-1.5 pt-1 pb-0.5 flex items-center justify-between">
                <span className="text-[9.5px] font-semibold uppercase tracking-wider text-[#7b6137]">
                  Strategic Deck
                </span>
                {(duplicateCount > 0 || chokepointCount > 0) && (
                  <span className="font-mono-num text-[9.5px] text-[#787c80] dark:text-slate-400">
                    {duplicateCount > 0 ? `${duplicateCount} dup` : ''}
                    {duplicateCount > 0 && chokepointCount > 0 ? ' · ' : ''}
                    {chokepointCount > 0 ? `${chokepointCount} choke` : ''}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1 px-1 pb-1">
                {onOpenCanonWorkbench && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenCanonWorkbench(duplicateCount > 0 ? 'dedupe' : undefined);
                      setMoreMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#8c7042]/28 dark:border-amber-300/25 bg-[#8c7042]/10 dark:bg-amber-400/12 px-2 py-1 text-[10.5px] font-semibold text-[#5c451f] dark:text-amber-200 hover:bg-[#8c7042]/18 dark:hover:bg-amber-400/20 transition-colors"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    <span>Canon &amp; Graph</span>
                    {duplicateCount > 0 && (
                      <span className="rounded-full bg-[#a8493c] dark:bg-rose-400 px-1.5 py-0 font-mono-num text-[9px] font-bold text-white dark:text-[#11161d]">
                        {duplicateCount}
                      </span>
                    )}
                    {duplicateCount === 0 && chokepointCount > 0 && (
                      <span className="rounded-full bg-[#2c2f33]/14 dark:bg-slate-300/20 px-1.5 py-0 font-mono-num text-[9px] font-semibold text-[#2c2f33] dark:text-slate-100">
                        {chokepointCount}
                      </span>
                    )}
                  </button>
                )}

                {onToggleSupplyFlows && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleSupplyFlows();
                      onNotify?.(
                        animateSupplyFlows
                          ? 'Living supply flows paused'
                          : 'Living supply flows enabled'
                      );
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                      animateSupplyFlows
                        ? 'border-emerald-600/35 bg-emerald-600/15 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-400/16 dark:text-emerald-200'
                        : 'border-[#2c2f33]/12 bg-[#f3efe6] text-[#2c2f33] hover:bg-[#eae3d3] dark:hover:bg-[#273344]'
                    }`}
                  >
                    <Activity className="h-3 w-3" />
                    <span>{animateSupplyFlows ? 'Flows ON' : 'Flows'}</span>
                  </button>
                )}

                {onSetAgeDiff && (
                  <button
                    type="button"
                    onClick={() => {
                      handleQuickDiffToggle();
                      setMoreMenuOpen(false);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                      activeDiffActive
                        ? 'border-amber-600/35 bg-amber-500/18 text-amber-900 dark:border-amber-400/35 dark:bg-amber-400/18 dark:text-amber-200'
                        : 'border-[#2c2f33]/12 bg-[#f3efe6] text-[#2c2f33] hover:bg-[#eae3d3] dark:hover:bg-[#273344]'
                    }`}
                  >
                    <GitCompareArrows className="h-3 w-3" />
                    <span>{activeDiffActive ? 'Diff ON' : 'Age Diff'}</span>
                  </button>
                )}

                {onAutoWireGraph && (
                  <button
                    type="button"
                    onClick={() => {
                      onAutoWireGraph();
                      onNotify?.('Auto-wired operational supply & command links');
                      setMoreMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/12 bg-[#f3efe6] px-2 py-1 text-[10.5px] font-medium text-[#2c2f33] hover:bg-[#eae3d3] dark:hover:bg-[#273344] transition-colors"
                  >
                    <Link2 className="h-3 w-3 text-[#3b6a7a] dark:text-sky-300" />
                    <span>Auto-Wire Links</span>
                  </button>
                )}

                {onSaveDiskBackup && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveDiskBackup();
                      onNotify?.('Saved world archive backup to disk');
                      setMoreMenuOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/12 bg-[#f3efe6] px-2 py-1 text-[10.5px] font-medium text-[#2c2f33] hover:bg-[#eae3d3] dark:hover:bg-[#273344] transition-colors"
                  >
                    <HardDrive className="h-3 w-3 text-[#5f6367] dark:text-slate-300" />
                    <span>Save Disk</span>
                  </button>
                )}
              </div>
              <div className="my-1 h-px bg-[#2c2f33]/10" />
            </>
          )}

          <button
            type="button"
            onClick={toggleLock}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left hover:bg-[#2c2f33]/8 transition-colors"
          >
            <span className="flex items-center gap-2 font-medium text-[#24272b]">
              {isLocked ? (
                <Lock className="h-3.5 w-3.5 text-[#7b6137]" />
              ) : (
                <LockOpen className="h-3.5 w-3.5 text-[#5f6367]" />
              )}
              <span>{isLocked ? 'Pinned Open' : 'Auto-Minimize On'}</span>
            </span>
            <span className="text-[10px] text-[#787c80] dark:text-slate-400">
              {isLocked ? 'On' : 'Auto'}
            </span>
          </button>

          {onToggleSupplyVisualMode && (
            <button
              type="button"
              onClick={() => {
                onToggleSupplyVisualMode();
                setMoreMenuOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                supplyVisualMode
                  ? 'bg-[#2c9e6b]/14 text-[#1e6a48] dark:bg-emerald-400/16 dark:text-emerald-200'
                  : 'hover:bg-[#2c2f33]/8 text-[#24272b]'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <Network className="h-3.5 w-3.5" />
                <span>Supply &amp; Command View</span>
              </span>
              <span className="text-[10px]">{supplyVisualMode ? 'On' : 'Off'}</span>
            </button>
          )}

          <div className="my-1 h-px bg-[#2c2f33]/10" />

          <div className="grid grid-cols-2 gap-1 px-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className="flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-medium text-[#3c4045] hover:bg-[#2c2f33]/8 disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              className="flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-medium text-[#3c4045] hover:bg-[#2c2f33]/8 disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span>Redo</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 px-1">
            <button
              type="button"
              onClick={onZoomOut}
              className="flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-medium text-[#3c4045] hover:bg-[#2c2f33]/8"
            >
              <ZoomOut className="h-3.5 w-3.5" />
              <span>Zoom Out</span>
            </button>
            <button
              type="button"
              onClick={onZoomIn}
              className="flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-medium text-[#3c4045] hover:bg-[#2c2f33]/8"
            >
              <ZoomIn className="h-3.5 w-3.5" />
              <span>Zoom In</span>
            </button>
          </div>

          <div className="my-1 h-px bg-[#2c2f33]/10" />

          <button
            type="button"
            onClick={() => {
              onWiderWorld();
              setMoreMenuOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
          >
            <Globe2 className="h-3.5 w-3.5 text-[#7b6137]" />
            <span>Wider World View (0)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onFitView();
              setMoreMenuOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
          >
            <Compass className="h-3.5 w-3.5 text-[#5f6367]" />
            <span>Reset Theater View</span>
          </button>
          {onOpenScenario && (
            <button
              type="button"
              onClick={() => {
                onOpenScenario();
                setMoreMenuOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
            >
              <Play className="h-3.5 w-3.5 text-[#3b6a7a]" />
              <span>Play Scenario (P)</span>
            </button>
          )}
          {onStartTour && (
            <button
              type="button"
              onClick={() => {
                onStartTour();
                setMoreMenuOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
            >
              <Compass className="h-3.5 w-3.5 text-[#8c7042]" />
              <span>Guided Tour (T)</span>
            </button>
          )}
          {onOpenLocalPlanStudio && (
            <button
              type="button"
              onClick={() => {
                onOpenLocalPlanStudio();
                setMoreMenuOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
            >
              <MapPin className="h-3.5 w-3.5 text-[#8c7042]" />
              <span>Local Plan Studio</span>
            </button>
          )}
          {onCreateTurn && (
            <button
              type="button"
              onClick={() => {
                onCreateTurn();
                setMoreMenuOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
            >
              <Clock3 className="h-3.5 w-3.5 text-[#5f6367]" />
              <span>New Turn Snapshot</span>
            </button>
          )}
          {onRepairIntegrity && (
            <button
              type="button"
              onClick={() => {
                onRepairIntegrity();
                setMoreMenuOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
            >
              <Wrench className="h-3.5 w-3.5 text-[#5f6367]" />
              <span>Auto-Repair Invariants</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onExportPng();
              setMoreMenuOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#24272b] hover:bg-[#2c2f33]/8"
          >
            <Download className="h-3.5 w-3.5 text-[#5f6367]" />
            <span>Export PNG Snapshot</span>
          </button>
        </div>
      )}

      {/* Hover Flyout Sub-Menu for Hotbar Slots 1–7 */}
      {hoveredSlot && !showPopover && !moreMenuOpen && (
        <div
          onMouseEnter={() => openSlotHover(hoveredSlot)}
          onMouseLeave={closeSlotHoverSoon}
          className="pointer-events-auto glass-panel rounded-2xl px-3 py-2.5 text-xs shadow-xl max-w-[calc(100vw-24px)] max-h-[45vh] overflow-y-auto"
        >
          {hoveredSlot === 'select' && (
            <div className="flex items-center gap-2 text-[11px] text-[#454a4e]">
              <strong className="text-[#24272b]">[1] Select &amp; Anchor:</strong>
              <span>Click open map to anchor commands · Drag counters · Shift+drag to box-select</span>
            </div>
          )}

          {hoveredSlot === 'boxSelect' && (
            <div className="flex items-center gap-2 text-[11px] text-[#454a4e]">
              <strong className="text-[#24272b]">[2] Marquee Box:</strong>
              <span>Drag over multiple units/cities, then press G to collapse into a Battle Group</span>
            </div>
          )}

          {hoveredSlot === 'place' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1">
                {PLACE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onPlaceKindChange(opt.id);
                      onToolChange('place');
                      setHoveredSlot(null);
                    }}
                    className={`rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      tool === 'place' && placeKind === opt.id
                        ? 'bg-[#2c2f33] text-[#faf7f0]'
                        : 'bg-[#2c2f33]/6 text-[#3c4045] hover:bg-[#2c2f33]/14'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 border-t border-[#2c2f33]/10 pt-1.5">
                <span className="text-[10.5px] text-[#6d7175]">Faction:</span>
                {FACTIONS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    title={FACTION_LABELS[f]}
                    onClick={() => {
                      onDrawFactionChange(f);
                      onToolChange('place');
                    }}
                    className={`h-4 w-4 rounded-full border transition-transform ${
                      drawFaction === f
                        ? 'scale-115 border-[#2c2f33] ring-2 ring-[#8c7042]/45'
                        : 'border-[#2c2f33]/25 opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: FACTION_COLORS[f] }}
                  />
                ))}
              </div>
            </div>
          )}

          {hoveredSlot === 'drawLine' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onToggleCoupledFrontMode(true);
                    onToolChange('drawLine');
                    setHoveredSlot(null);
                  }}
                  className={`flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    drawCoupledFrontMode && tool === 'drawLine'
                      ? 'bg-[#8c7042] text-[#faf7f0]'
                      : 'bg-[#8c7042]/14 text-[#614c27] hover:bg-[#8c7042]/22'
                  }`}
                >
                  <GitBranch className="h-3 w-3" />
                  <span>Coupled Front</span>
                </button>
                {LINE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onToggleCoupledFrontMode(false);
                      onDrawLineCategoryChange(opt.id);
                      onToolChange('drawLine');
                      setHoveredSlot(null);
                    }}
                    className={`rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      tool === 'drawLine' && !drawCoupledFrontMode && drawLineCategory === opt.id
                        ? 'bg-[#2c2f33] text-[#faf7f0]'
                        : 'bg-[#2c2f33]/6 text-[#3c4045] hover:bg-[#2c2f33]/14'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 border-t border-[#2c2f33]/10 pt-1.5 text-[10.5px]">
                <span className="text-[#6d7175]">
                  {drawCoupledFrontMode ? 'Left side:' : 'Faction:'}
                </span>
                <div className="flex items-center gap-1">
                  {FACTIONS.slice(0, 6).map((f) => (
                    <button
                      key={f}
                      type="button"
                      title={FACTION_LABELS[f]}
                      onClick={() => onDrawFactionChange(f)}
                      className={`h-4 w-4 rounded-full border ${
                        drawFaction === f
                          ? 'scale-115 border-[#2c2f33] ring-2 ring-[#8c7042]/45'
                          : 'border-[#2c2f33]/25 opacity-70 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: FACTION_COLORS[f] }}
                    />
                  ))}
                </div>
                {drawCoupledFrontMode && (
                  <>
                    <span className="text-[#6d7175] ml-2">vs:</span>
                    <div className="flex items-center gap-1">
                      {FACTIONS.slice(0, 6).map((f) => (
                        <button
                          key={f}
                          type="button"
                          title={FACTION_LABELS[f]}
                          onClick={() => onDrawRightFactionChange(f)}
                          className={`h-4 w-4 rounded-full border ${
                            drawRightFaction === f
                              ? 'scale-115 border-[#2c2f33] ring-2 ring-[#8c7042]/45'
                              : 'border-[#2c2f33]/25 opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: FACTION_COLORS[f] }}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {hoveredSlot === 'drawZone' && (
            <div className="flex flex-wrap items-center gap-1">
              {ZONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onDrawZoneCategoryChange(opt.id);
                    onToolChange('drawZone');
                    setHoveredSlot(null);
                  }}
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    tool === 'drawZone' && drawZoneCategory === opt.id
                      ? 'bg-[#2c2f33] text-[#faf7f0]'
                      : 'bg-[#2c2f33]/6 text-[#3c4045] hover:bg-[#2c2f33]/14'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {hoveredSlot === 'link' && (
            <div className="flex flex-wrap items-center gap-1">
              {RELATION_OPTIONS.map((rel) => (
                <button
                  key={rel}
                  type="button"
                  onClick={() => {
                    onLinkRelationChange(rel);
                    onToolChange('link');
                    setHoveredSlot(null);
                  }}
                  className={`rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    tool === 'link' && linkRelation === rel
                      ? 'bg-[#2c2f33] text-[#faf7f0]'
                      : 'bg-[#2c2f33]/6 text-[#3c4045] hover:bg-[#2c2f33]/14'
                  }`}
                >
                  {RELATION_META[rel].label}
                </button>
              ))}
            </div>
          )}

          {hoveredSlot === 'measure' && (
            <div className="flex items-center gap-2 text-[11px] text-[#454a4e]">
              <strong className="text-[#24272b]">[7] Distance &amp; Logistics:</strong>
              <span>Click waypoints to estimate March, Motor, Rail, Convoy &amp; Air times</span>
            </div>
          )}
        </div>
      )}

      {/* UNIFIED VERD-BAR: Compact Command Strip + 1-7 Hotbar + Vertical More Menu */}
      <div className="pointer-events-auto glass-panel flex max-w-[calc(100vw-24px)] flex-col gap-1 rounded-2xl p-1.5 shadow-xl">
        {/* Top Slim Hybrid Command & Help Input */}
        <div className="flex min-w-0 items-center gap-1.5 rounded-xl bg-[#fbf9f4]/78 px-2.5 py-1 border border-[#2c2f33]/8">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#8c7042]" />

          {mapAnchor && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#8c7042]/14 dark:bg-amber-400/15 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[#6c5124] dark:text-amber-200 shrink-0">
              <Crosshair className="h-2.5 w-2.5" />
              <span>{formatAnchor(mapAnchor)}</span>
              {onClearMapAnchor && (
                <button
                  type="button"
                  onClick={onClearMapAnchor}
                  title="Clear map anchor"
                  className="hover:text-[#24272b] dark:hover:text-white"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </span>
          )}

          {/* Subtle Active Status Pills (shown ONLY when active so default bar stays clutter-free) */}
          {animateSupplyFlows && (
            <button
              type="button"
              onClick={() => {
                onToggleSupplyFlows?.(false);
                onNotify?.('Living supply flows paused');
              }}
              title="Living supply flows active — click to pause"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/14 dark:bg-emerald-400/16 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-600/22 dark:hover:bg-emerald-400/25 shrink-0 transition-colors"
            >
              <Activity className="h-2.5 w-2.5" />
              <span>Flows ON</span>
            </button>
          )}

          {activeDiffActive && (
            <button
              type="button"
              onClick={() => {
                onSetAgeDiff?.(null, null);
                onNotify?.('Cleared cross-age diff overlay');
              }}
              title="Cross-age diff overlay active — click to clear"
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600/15 dark:bg-amber-400/18 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-600/25 dark:hover:bg-amber-400/28 shrink-0 transition-colors"
            >
              <GitCompareArrows className="h-2.5 w-2.5" />
              <span>Diff ON</span>
              <X className="h-2.5 w-2.5" />
            </button>
          )}

          {highlightedPathLabel && onHighlightLogisticsPath && (
            <button
              type="button"
              onClick={() => {
                onHighlightLogisticsPath(null);
                setHighlightedPathLabel(null);
                onNotify?.('Cleared highlighted logistics path');
              }}
              title={`Highlighted route: ${highlightedPathLabel} — click to clear`}
              className="inline-flex items-center gap-1 rounded-lg bg-[#3b6a7a]/15 dark:bg-sky-400/16 px-1.5 py-0.5 font-mono-num text-[9.5px] font-semibold text-[#224c5a] dark:text-sky-200 hover:bg-[#3b6a7a]/24 dark:hover:bg-sky-400/26 shrink-0 transition-colors"
            >
              <Route className="h-2.5 w-2.5" />
              <span>Path</span>
              <X className="h-2.5 w-2.5" />
            </button>
          )}

          <input
            ref={inputRef}
            value={query}
            onFocus={() => setBarFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setHistoryIdx(-1);
              if (e.target.value.trim() === '/help') setShowHelp(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setBarFocused(false);
                setShowHelp(false);
                setMoreMenuOpen(false);
                setHistoryIdx(-1);
                setNavActive(false);
                inputRef.current?.blur();
              } else if (e.key === 'Tab' && visibleAutocompletes.length > 0) {
                e.preventDefault();
                const target =
                  visibleAutocompletes[navIdx < visibleAutocompletes.length ? navIdx : 0];
                if (target) {
                  setQuery(target.text);
                  setHistoryIdx(-1);
                  setNavIdx(0);
                  setNavActive(false);
                }
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                const shouldCycleHistory =
                  cmdHistory.length > 0 &&
                  (historyIdx >= 0 ||
                    !hasTypedQuery ||
                    e.altKey ||
                    totalNavItems === 0 ||
                    (!navActive && navIdx === 0));

                if (shouldCycleHistory) {
                  if (historyIdx === -1) {
                    draftBeforeHistoryRef.current = query;
                  }
                  const next = Math.min(cmdHistory.length - 1, historyIdx + 1);
                  setHistoryIdx(next);
                  setNavActive(false);
                  setQuery(cmdHistory[next]);
                } else if (totalNavItems > 0) {
                  setNavActive(true);
                  setNavIdx((i) => Math.max(0, i - 1));
                }
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (historyIdx >= 0) {
                  const next = historyIdx - 1;
                  setHistoryIdx(next);
                  setNavActive(false);
                  setQuery(next < 0 ? draftBeforeHistoryRef.current : cmdHistory[next]);
                } else if (e.altKey && cmdHistory.length > 0) {
                  const next = Math.max(-1, historyIdx - 1);
                  setHistoryIdx(next);
                  setQuery(next === -1 ? draftBeforeHistoryRef.current : cmdHistory[next]);
                } else if (totalNavItems > 0) {
                  if (!navActive) {
                    setNavActive(true);
                    setNavIdx(totalNavItems > 1 ? 1 : 0);
                  } else {
                    setNavIdx((i) => Math.min(totalNavItems - 1, i + 1));
                  }
                }
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const t = query.trim();
                if (!t) return;
                if (e.shiftKey) {
                  pushHistory(t);
                  runAiPrompt(t);
                  return;
                }
                if (navActive && historyIdx === -1) {
                  if (navIdx < visibleAutocompletes.length) {
                    handleSelectAutocomplete(visibleAutocompletes[navIdx]);
                    return;
                  }
                  const sIdx = navIdx - visibleAutocompletes.length;
                  if (sIdx >= 0 && sIdx < visibleSuggestions.length) {
                    handleSelectSuggestion(visibleSuggestions[sIdx]);
                    return;
                  }
                }
                runTerminalText(t);
              }
            }}
            placeholder={
              mapAnchor
                ? 'Command, path ("path A to B"), "chokepoints", "diff 124 142", or ?…'
                : 'Ask ("chokepoints", "path A to B", "tech", "style imperial") or ?…'
            }
            className="w-[290px] max-w-[52vw] flex-1 bg-transparent text-xs text-[#24272b] placeholder:text-[#868a8d] focus:outline-none"
          />

          {query.trim() ? (
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => runAiPrompt(query)}
              className="flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2 py-0.5 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#1e2124] disabled:opacity-50 whitespace-nowrap"
            >
              {aiLoading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Sparkles className="h-3 w-3 text-[#e2c288] dark:text-[#10161d]" />
              )}
              <span>Ask AI</span>
            </button>
          ) : (
            <span className="font-mono-num text-[10px] text-[#8a8e91] dark:text-slate-400 hidden sm:inline">
              /
            </span>
          )}

          <button
            type="button"
            onClick={toggleLock}
            title={isLocked ? 'Pinned open (click for auto-minimize)' : 'Auto-minimize on (click to pin open)'}
            className={`rounded-lg p-1 transition-colors ${
              isLocked
                ? 'bg-[#8c7042]/18 text-[#634c26] dark:bg-amber-400/18 dark:text-amber-200'
                : 'text-[#787c80] dark:text-slate-400 hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
            }`}
          >
            {isLocked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowHelp((v) => !v);
              setMoreMenuOpen(false);
            }}
            title="Commands & Keybinds"
            className={`rounded-lg p-1 transition-colors ${
              showHelp
                ? 'bg-[#8c7042]/18 text-[#634c26] dark:bg-amber-400/18 dark:text-amber-200'
                : 'text-[#6c7074] dark:text-slate-400 hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bottom 1-7 Hotbar + Vertical More Actions Menu */}
        <div className="flex items-center gap-0.5">
          {HOTBAR_SLOTS.map(({ keyNum, id, label, Icon }) => {
            const active = tool === id;
            return (
              <button
                key={id}
                type="button"
                onMouseEnter={() => openSlotHover(id)}
                onMouseLeave={closeSlotHoverSoon}
                onClick={() => onToolChange(id)}
                title={`${label} (Key ${keyNum}) — hover for options`}
                className={`relative flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-sm'
                    : 'text-[#4e5358] hover:bg-[#2c2f33]/8 hover:text-[#24272b]'
                }`}
              >
                <span
                  className={`font-mono-num text-[9.5px] leading-none ${
                    active ? 'text-[#e0c38e] dark:text-[#10161d]/75' : 'text-[#8c9094]'
                  }`}
                >
                  {keyNum}
                </span>
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{label}</span>
              </button>
            );
          })}

          <div className="mx-1 h-4 w-px bg-[#2c2f33]/12 shrink-0" />

          {/* Vertical More Actions Button directly right of Measure (7) */}
          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen((v) => !v);
              setShowHelp(false);
              setHoveredSlot(null);
            }}
            title="More Quick Actions (Strategic Deck, Undo/Redo, Zoom, Supply View, Scenario, Export)"
            className={`relative flex items-center justify-center rounded-xl p-1.5 transition-colors shrink-0 ${
              moreMenuOpen || supplyVisualMode
                ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-sm'
                : 'text-[#4e5358] hover:bg-[#2c2f33]/8 hover:text-[#24272b]'
            }`}
          >
            <MoreVertical className="h-3.5 w-3.5" />
            {hasAlertBadge && !moreMenuOpen && (
              <span
                className={`absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#f4f1ea] dark:ring-[#171e27] ${
                  duplicateCount > 0
                    ? 'bg-[#b8502b] dark:bg-rose-400'
                    : activeDiffActive
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                }`}
              />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
