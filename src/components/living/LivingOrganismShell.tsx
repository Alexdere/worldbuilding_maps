import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Anchor,
  Compass,
  Factory,
  FastForward,
  Flame,
  GripHorizontal,
  Home,
  Lock,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Mic,
  Minimize2,
  Moon,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  ScrollText,
  Shield,
  Sparkles,
  Sun,
  Unlock,
  Wrench,
  X,
} from 'lucide-react';
import {
  LIVING_DIRECTIVE_LIST,
  LIVING_DIRECTIVE_META,
} from '../../engine/livingOrganism';
import { analyzeSupplyNetwork, resolveUnitFieldSupply } from '../../engine/graph';
import {
  hashSeed,
  planManifestation,
  resolveLivingWorld,
  type ManifestFocus,
} from '../../engine/worldManifest';
import type {
  AgeEra,
  LivingDirectiveId,
  LivingFactionAgenda,
  LivingMapLens,
  LivingOrganismState,
  LivingSituation,
  LivingWorldSettings,
  LonLat,
  SelectionTarget,
  WorldProgressionEvent,
} from '../../engine/types';
import { makeId } from '../../utils/geo';
import { useFloatingWindow } from '../../hooks/useFloatingWindow';
import { FloatingWindowHandles } from '../ui/FloatingWindowHandles';
import type { ManifestGhost } from '../map/SituationMapCanvas';

export interface LivingOrganismShellProps {
  worldTitle: string;
  age: AgeEra;
  livingOrganism: LivingOrganismState;
  livingWorld?: LivingWorldSettings;
  progressionEvents: WorldProgressionEvent[];
  lens: LivingMapLens;
  onChangeLens: (lens: LivingMapLens) => void;
  selection: SelectionTarget;
  onClearSelection: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  voiceOpen: boolean;
  onToggleVoice: () => void;
  chatOpen: boolean;
  onToggleChat: (prefill?: { mode?: string; prompt?: string }) => void;
  getViewFocus: () => ManifestFocus | null;
  onFlyTo: (lon: number, lat: number, zoom?: number) => void;
  onPreviewGhosts: (ghosts: ManifestGhost[] | null) => void;
  onTickSeason: (opts?: { focus?: ManifestFocus | null }) => void;
  onResolveSituation: (situationId: string, choiceId: string, opts?: { focus?: ManifestFocus | null }) => void;
  onResolveProgressionChoice: (eventId: string, choiceId: string) => void;
  onSetDirective: (directive: LivingDirectiveId) => void;
  onSetRulesLocked: (locked: boolean) => void;
  onUpsertCustomSituation: (sit: LivingSituation) => void;
  onOpenFullStudio: () => void;
  onOpenHub: () => void;
}

const LENS_ITEMS: Array<{ id: LivingMapLens; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'atlas', label: 'Atlas', icon: MapIcon },
  { id: 'supply', label: 'Supply', icon: Compass },
  { id: 'industry', label: 'Industry', icon: Factory },
  { id: 'tension', label: 'Tension', icon: Flame },
];

const CATEGORY_COLORS: Record<LivingSituation['category'], string> = {
  logistics: 'bg-sky-500/15 text-sky-900 border-sky-500/30 dark:bg-sky-400/18 dark:text-sky-200',
  military: 'bg-rose-500/15 text-rose-900 border-rose-500/30 dark:bg-rose-400/18 dark:text-rose-200',
  maritime: 'bg-teal-500/15 text-teal-900 border-teal-500/30 dark:bg-teal-400/18 dark:text-teal-200',
  civic: 'bg-emerald-500/15 text-emerald-900 border-emerald-500/30 dark:bg-emerald-400/18 dark:text-emerald-200',
  archive: 'bg-violet-500/15 text-violet-900 border-violet-500/30 dark:bg-violet-400/18 dark:text-violet-200',
};

const POSTURE_BADGE: Record<LivingFactionAgenda['posture'], string> = {
  cooperative: 'bg-emerald-500/15 text-emerald-800 dark:bg-emerald-400/18 dark:text-emerald-200',
  watchful: 'bg-amber-500/15 text-amber-900 dark:bg-amber-400/18 dark:text-amber-200',
  strained: 'bg-orange-500/15 text-orange-900 dark:bg-orange-400/18 dark:text-orange-200',
  hostile: 'bg-rose-500/15 text-rose-900 dark:bg-rose-400/18 dark:text-rose-200',
};

function meterColor(val: number): string {
  if (val >= 68) return 'bg-emerald-500';
  if (val >= 42) return 'bg-amber-500';
  return 'bg-rose-500';
}

export const LivingOrganismShell: React.FC<LivingOrganismShellProps> = ({
  worldTitle,
  age,
  livingOrganism,
  livingWorld,
  progressionEvents,
  lens,
  onChangeLens,
  selection,
  onClearSelection,
  darkMode,
  onToggleDarkMode,
  voiceOpen,
  onToggleVoice,
  chatOpen,
  onToggleChat,
  getViewFocus,
  onFlyTo,
  onPreviewGhosts,
  onTickSeason,
  onResolveSituation,
  onResolveProgressionChoice,
  onSetDirective,
  onSetRulesLocked,
  onUpsertCustomSituation,
  onOpenFullStudio,
  onOpenHub,
}) => {
  const [drawerTab, setDrawerTab] = useState<'situations' | 'factions' | 'chronicle'>('situations');
  const [autoPlay, setAutoPlay] = useState(false);
  const [creatingSit, setCreatingSit] = useState(false);
  const [newSitTitle, setNewSitTitle] = useState('');
  const [newSitSummary, setNewSitSummary] = useState('');
  const [newSitCategory, setNewSitCategory] = useState<LivingSituation['category']>('civic');
  const [newSitPlace, setNewSitPlace] = useState('');

  const panelWin = useFloatingWindow({
    id: 'living-chronicle',
    defaultAnchor: 'top-right',
    defaultWidth: 408,
    defaultHeight: 'fill',
    minWidth: 320,
    maxWidth: 720,
    minHeight: 280,
    topOffset: 62,
    bottomOffset: 56,
    rightOffset: 12,
    baseZIndex: 32,
  });

  // Gentle seasonal autoplay loop
  useEffect(() => {
    if (!autoPlay) return;
    const id = window.setInterval(() => {
      onTickSeason({ focus: getViewFocus() });
    }, 5200);
    return () => window.clearInterval(id);
  }, [autoPlay, getViewFocus, onTickSeason]);

  const activeSituations = useMemo(
    () => livingOrganism.situations.filter((s) => s.status === 'active'),
    [livingOrganism.situations]
  );
  const closedSituations = useMemo(
    () => livingOrganism.situations.filter((s) => s.status !== 'active'),
    [livingOrganism.situations]
  );
  const pendingEvents = useMemo(
    () => progressionEvents.filter((ev) => !ev.resolvedChoiceId),
    [progressionEvents]
  );
  const lw = useMemo(() => resolveLivingWorld(livingWorld), [livingWorld]);
  const dirMeta = LIVING_DIRECTIVE_META[livingOrganism.activeDirective];
  const { pulse } = livingOrganism;

  const supplyInfo = useMemo(() => {
    if (!selection || selection.kind !== 'unit') return null;
    try {
      const unit = age.units.find((x) => x.id === selection.id);
      if (!unit) return null;
      const net = analyzeSupplyNetwork(age);
      return resolveUnitFieldSupply(age, unit, net);
    } catch {
      return null;
    }
  }, [age, selection]);

  const selectedEntityCard = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'unit') {
      const u = age.units.find((x) => x.id === selection.id);
      if (!u) return null;
      return {
        label: u.label,
        sub: `${u.side} · ${u.echelon || u.type}`,
        notes: u.notes || '',
        anchor: [u.lon, u.lat] as LonLat,
        supplyText: supplyInfo
          ? supplyInfo.supplied
            ? `Supplied (${supplyInfo.sourceLabel ? `${supplyInfo.sourceLabel} · ${supplyInfo.via}` : supplyInfo.via})`
            : 'Strained (outside friendly supply reach)'
          : undefined,
      };
    }
    if (selection.kind === 'node') {
      const n = age.nodes.find((x) => x.id === selection.id);
      if (!n) return null;
      return {
        label: n.name,
        sub: `${n.faction || 'neutral'} · ${n.category}`,
        notes: n.notes || '',
        anchor: [n.lon, n.lat] as LonLat,
      };
    }
    if (selection.kind === 'line') {
      const l = age.lines.find((x) => x.id === selection.id);
      if (!l) return null;
      return {
        label: l.label,
        sub: `${l.side || 'neutral'} · ${l.category}`,
        notes: l.notes || '',
        anchor: l.pts[Math.floor(l.pts.length / 2)] || null,
      };
    }
    if (selection.kind === 'zone') {
      const z = age.zones.find((x) => x.id === selection.id);
      if (!z) return null;
      return {
        label: z.label,
        sub: `${z.side || 'neutral'} · ${z.category}`,
        notes: z.notes || '',
        anchor: z.pts?.[0] || null,
      };
    }
    return null;
  }, [age, selection, supplyInfo]);

  const handleHoverChoiceRecipes = (sit: LivingSituation, choiceId: string) => {
    const choice = sit.choices.find((c) => c.id === choiceId);
    if (!choice?.recipes?.length) {
      onPreviewGhosts(null);
      return;
    }
    const plan = planManifestation(
      age,
      lw.faction,
      choice.recipes,
      hashSeed(lw.seed, sit.id, choice.id, lw.tickCount),
      getViewFocus()
    );
    const ghosts: ManifestGhost[] = plan.items.map((it) => ({
      lon: it.lon,
      lat: it.lat,
      label: it.label,
      kind: it.kind,
      pts: it.pts,
    }));
    onPreviewGhosts(ghosts.length ? ghosts : null);
  };

  const handleCreateCustomSituation = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSitTitle.trim();
    if (!title) return;
    const focus = getViewFocus();
    const anchor: LonLat = focus ? [focus.lon, focus.lat] : [26.55, 41.35];
    const placeName = newSitPlace.trim() || 'Frontier Sector';
    const seasonLabel = `${age.meta.season || 'Spring'} Y${age.meta.year}`;
    const created: LivingSituation = {
      id: makeId('sit'),
      title,
      category: newSitCategory,
      summary: newSitSummary.trim() || 'Emerging regional pressure awaiting a policy decision.',
      stage: 1,
      maxStage: 3,
      progress: 30,
      status: 'active',
      anchor,
      placeName,
      faction: lw.faction,
      historyLog: [`${seasonLabel}: Created custom situation around ${placeName}.`],
      custom: true,
      choices: [
        {
          id: makeId('ch'),
          label: 'Build Local Infrastructure',
          subtitle: 'Raises a depot or works · eases pressure',
          tensionDelta: -22,
          supplyDelta: 8,
          industryDelta: 5,
          recipes: [
            {
              id: makeId('rc'),
              label: 'Local Depot',
              entity: 'node',
              count: 1,
              siting: { anchor: 'friendly_node', nearCategories: ['place', 'base'], minKm: 12, maxKm: 60 },
              nodeCategory: 'depot',
              nameTemplate: `${placeName} Works`,
            },
          ],
          consequenceText: `New works rise around ${placeName}, easing immediate bottlenecks.`,
        },
        {
          id: makeId('ch'),
          label: 'Hold & Observe Calmly',
          subtitle: 'Calms civic mood · leaves situation open',
          tensionDelta: -10,
          moraleDelta: 5,
          stabilityDelta: 3,
          consequenceText: `Envoys calm local tension around ${placeName} while watching how events evolve.`,
        },
      ],
    };
    onUpsertCustomSituation(created);
    setNewSitTitle('');
    setNewSitSummary('');
    setNewSitPlace('');
    setCreatingSit(false);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-30">
      {/* ── Focused Top Living Chronicle Bar ──────────────────────────────── */}
      <header className="glass-panel pointer-events-auto fixed top-2 right-3 left-3 z-40 flex h-12 items-center justify-between gap-2 rounded-2xl border border-stone-900/15 px-3 text-stone-900 shadow-lg dark:border-slate-300/16 dark:text-slate-100">
        {/* Left: Home, Mode Badge & Season Controls */}
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenHub}
            title="Return to Atlas Main Menu Hub"
            className="flex items-center gap-1 rounded-xl border border-stone-900/12 bg-white/75 px-2 py-1 text-[11px] font-semibold hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-slate-700"
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Hub</span>
          </button>

          <div className="flex items-center gap-1.5 rounded-xl bg-emerald-600/14 px-2 py-1 text-[11px] font-semibold text-emerald-900 dark:bg-emerald-400/16 dark:text-emerald-200">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline truncate max-w-[120px]">Living World</span>
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-stone-900/12 bg-stone-50/80 px-2 py-1 font-mono-num text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-900/80">
            <span>{age.meta.season || 'Spring'}</span>
            <span className="opacity-60">Y{age.meta.year}</span>
          </div>

          <button
            type="button"
            onClick={() => onTickSeason({ focus: getViewFocus() })}
            title="Advance one season — grows map, shifts factions & progresses situations"
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:bg-emerald-800 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <FastForward className="h-3.5 w-3.5" />
            <span>Season</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoPlay((v) => !v)}
            title={autoPlay ? 'Pause seasonal unfolding' : 'Auto-play seasons so the world unfolds like a living atlas'}
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-semibold transition ${
              autoPlay
                ? 'border-amber-600/50 bg-amber-500/20 text-amber-950 dark:text-amber-200'
                : 'border-stone-900/12 bg-white/75 text-stone-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
            }`}
          >
            {autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{autoPlay ? 'Pause' : 'Unfold'}</span>
          </button>
        </div>

        {/* Center: 4 One-Click Grand Strategy Lenses */}
        <div className="hidden md:flex items-center gap-0.5 rounded-xl border border-stone-900/12 bg-stone-200/60 p-0.5 dark:border-slate-700 dark:bg-[#10161e]">
          {LENS_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = lens === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeLens(item.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition ${
                  active
                    ? 'bg-slate-800 text-white shadow-xs dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-700 hover:text-stone-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Realm Pulse compact readout + Lock Toggle + Chat/Voice/Studio */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onSetRulesLocked(!livingOrganism.rulesLocked)}
            title={
              livingOrganism.rulesLocked
                ? 'Rules Locked (Decisions Only): dragging units/nodes is disabled so you steer by decisions. Click to unlock direct editing.'
                : 'Rules Unlocked: direct map dragging enabled. Click to re-lock into Decisions Only mode.'
            }
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[10.5px] font-semibold transition ${
              livingOrganism.rulesLocked
                ? 'border-amber-700/35 bg-amber-600/14 text-amber-950 dark:border-[#c9b07d]/45 dark:bg-[#c9b07d]/18 dark:text-[#f0ddb4]'
                : 'border-emerald-700/35 bg-emerald-600/14 text-emerald-900 dark:border-emerald-400/45 dark:bg-emerald-400/18 dark:text-emerald-200'
            }`}
          >
            {livingOrganism.rulesLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            <span className="hidden lg:inline">
              {livingOrganism.rulesLocked ? 'Decisions Only' : 'Unlocked'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onToggleChat()}
            title="Open Atlas Chat (reads live Living World state)"
            className={`rounded-xl p-1.5 transition ${
              chatOpen
                ? 'bg-slate-800 text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                : 'border border-stone-900/12 bg-white/75 text-stone-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleVoice}
            title="Toggle Atlas Voice Companion (Alt+V)"
            className={`rounded-xl p-1.5 transition ${
              voiceOpen
                ? 'bg-emerald-600 text-white'
                : 'border border-stone-900/12 bg-white/75 text-stone-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            title="Toggle Light / Dark Mode"
            className="rounded-xl border border-stone-900/12 bg-white/75 p-1.5 text-stone-700 hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onOpenFullStudio}
            title="Switch to Full Authoring Studio (all 9 tabs, Verd-Bar & Layers)"
            className="inline-flex items-center gap-1 rounded-xl border border-stone-900/15 bg-slate-800 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-slate-700 dark:border-slate-600 dark:bg-slate-200 dark:text-slate-900 dark:hover:bg-white"
          >
            <Wrench className="h-3 w-3" />
            <span className="hidden sm:inline">Studio</span>
          </button>
        </div>
      </header>

      {/* ── Movable, Resizable, Minimizable Living Chronicle Panel ────────── */}
      {panelWin.minimized ? (
        <aside
          aria-label="Living Chronicle (Minimized)"
          style={panelWin.containerStyle}
          {...panelWin.focusProps}
          className="glass-panel pointer-events-auto flex items-center justify-between gap-2 rounded-2xl border border-stone-900/15 px-3 py-2 text-stone-900 shadow-xl dark:border-slate-300/18 dark:text-slate-100"
        >
          <div
            {...panelWin.dragHandleProps}
            className="flex min-w-0 flex-1 cursor-grab items-center gap-2 select-none active:cursor-grabbing"
          >
            <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate text-xs font-semibold">
              Living Chronicle · {activeSituations.length} open
            </span>
          </div>
          <button
            type="button"
            onClick={panelWin.toggleMinimized}
            aria-label="Expand Living Chronicle"
            className="rounded-lg p-1 hover:bg-black/8 dark:hover:bg-white/10"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </aside>
      ) : (
        <aside
          aria-label="Living Chronicle Panel"
          style={panelWin.containerStyle}
          {...panelWin.focusProps}
          className="glass-panel pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-stone-900/15 text-stone-900 shadow-2xl dark:border-slate-300/16 dark:text-slate-100"
        >
          <FloatingWindowHandles onResizeStart={panelWin.startResize} disabled={panelWin.minimized} />

          {/* Draggable Header */}
          <div
            {...panelWin.dragHandleProps}
            title="Drag header to move · Double-click to reset"
            className="flex cursor-grab items-center justify-between gap-2 border-b border-stone-900/10 bg-stone-100/90 px-3 py-2 select-none active:cursor-grabbing dark:border-slate-300/12 dark:bg-[#141b24]/95"
          >
            <div className="flex min-w-0 items-center gap-2">
              <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-stone-400 dark:text-slate-500" />
              <div className="min-w-0">
                <div className="truncate font-display text-[13px] font-semibold">
                  {livingOrganism.runLabel || worldTitle}
                </div>
                <div className="truncate text-[10px] text-stone-600 dark:text-slate-400">
                  Directive: {dirMeta.label} · {livingOrganism.rulesLocked ? 'Decisions Only' : 'Unlocked'}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {panelWin.isCustomized && (
                <button
                  type="button"
                  onClick={panelWin.resetWindow}
                  title="Reset Living Chronicle panel"
                  className="rounded-lg p-1 text-stone-500 hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={panelWin.toggleMinimized}
                aria-label="Minimize Living Chronicle"
                className="rounded-lg p-1 text-stone-600 hover:bg-black/8 dark:text-slate-300 dark:hover:bg-white/10"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Coupled Realm Pulse Strip */}
          <div className="grid grid-cols-4 gap-1.5 border-b border-stone-900/10 bg-stone-50/80 px-3 py-2 dark:border-slate-300/10 dark:bg-[#121923]/95">
            {[
              { label: 'Stability', val: pulse.stability },
              { label: 'Supply', val: pulse.supplyHealth },
              { label: 'Industry', val: pulse.industrialPulse },
              { label: 'Morale', val: pulse.civicMorale },
            ].map((m) => (
              <div key={m.label} className="space-y-0.5">
                <div className="flex items-center justify-between text-[9.5px] font-semibold">
                  <span className="text-stone-600 dark:text-slate-400">{m.label}</span>
                  <span className="font-mono-num">{m.val}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-900/10 dark:bg-white/10">
                  <div className={`h-full rounded-full transition-all ${meterColor(m.val)}`} style={{ width: `${m.val}%` }} />
                </div>
              </div>
            ))}
            <div className="col-span-4 pt-0.5 text-[10px] leading-snug text-stone-600 dark:text-slate-400">
              {pulse.summary} · {pulse.chokepointCount} choke point{pulse.chokepointCount === 1 ? '' : 's'}
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="flex items-center gap-1 border-b border-stone-900/10 bg-stone-100/70 p-1.5 dark:border-slate-300/10 dark:bg-[#141b24]/90">
            {[
              { id: 'situations' as const, label: `Situations (${activeSituations.length})` },
              { id: 'factions' as const, label: 'Directives & Factions' },
              { id: 'chronicle' as const, label: `Chronicle (${livingOrganism.chronicle.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDrawerTab(tab.id)}
                className={`flex-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition ${
                  drawerTab === tab.id
                    ? 'bg-slate-800 text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-600 hover:bg-black/6 dark:text-slate-300 dark:hover:bg-white/8'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            {drawerTab === 'situations' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-stone-600 dark:text-slate-400">
                    Unfolding Arcs (hover choice to preview)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreatingSit((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-900/15 bg-white/80 px-2 py-0.5 text-[10px] font-semibold hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" />
                    New
                  </button>
                </div>

                {creatingSit && (
                  <form
                    onSubmit={handleCreateCustomSituation}
                    className="space-y-2 rounded-xl border border-amber-700/30 bg-amber-50/80 p-2.5 dark:border-[#c9b07d]/35 dark:bg-[#1a222f]"
                  >
                    <input
                      value={newSitTitle}
                      onChange={(e) => setNewSitTitle(e.target.value)}
                      placeholder="Situation title (e.g. Harbor Strike at Kavala)"
                      className="w-full rounded-lg border border-stone-900/15 bg-white px-2.5 py-1.5 text-[11.5px] dark:border-slate-700 dark:bg-slate-900"
                    />
                    <textarea
                      rows={2}
                      value={newSitSummary}
                      onChange={(e) => setNewSitSummary(e.target.value)}
                      placeholder="Short premise or stakes…"
                      className="w-full rounded-lg border border-stone-900/15 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                    />
                    <div className="flex gap-1.5">
                      <select
                        value={newSitCategory}
                        onChange={(e) => setNewSitCategory(e.target.value as LivingSituation['category'])}
                        className="rounded-lg border border-stone-900/15 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="logistics">Logistics</option>
                        <option value="military">Military</option>
                        <option value="maritime">Maritime</option>
                        <option value="civic">Civic</option>
                        <option value="archive">Archive</option>
                      </select>
                      <input
                        value={newSitPlace}
                        onChange={(e) => setNewSitPlace(e.target.value)}
                        placeholder="Place name"
                        className="flex-1 rounded-lg border border-stone-900/15 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-800 px-2.5 py-1 text-[10.5px] font-semibold text-white dark:bg-[#c9b07d] dark:text-[#11161d]"
                      >
                        Add
                      </button>
                    </div>
                  </form>
                )}

                {activeSituations.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-900/15 p-4 text-center text-[11px] text-stone-600 dark:border-slate-700 dark:text-slate-400">
                    All current situations have settled. Advance a season, write a custom arc, or open Chat to brainstorm what breaks next.
                  </div>
                ) : (
                  activeSituations.map((sit) => (
                    <div
                      key={sit.id}
                      className="space-y-2 rounded-2xl border border-stone-900/12 bg-white/90 p-3 shadow-xs dark:border-slate-700/75 dark:bg-[#19222f]/95"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-md border px-1.5 py-0.2 text-[9px] font-bold uppercase ${CATEGORY_COLORS[sit.category]}`}>
                              {sit.category}
                            </span>
                            <span className="font-mono-num text-[9.5px] text-stone-500 dark:text-slate-400">
                              Stage {sit.stage}/{sit.maxStage}
                            </span>
                          </div>
                          <h3 className="mt-1 font-display text-[13px] font-semibold leading-snug">
                            {sit.title}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => onFlyTo(sit.anchor[0], sit.anchor[1], 6.4)}
                          title={`Fly to ${sit.placeName}`}
                          className="shrink-0 rounded-lg border border-stone-900/12 px-2 py-0.5 text-[10px] font-semibold hover:bg-black/5 dark:border-slate-700 dark:hover:bg-white/10"
                        >
                          Fly
                        </button>
                      </div>

                      <p className="text-[11px] leading-relaxed text-stone-600 dark:text-slate-300">
                        {sit.summary}
                      </p>

                      {/* Tension / Tipping Bar */}
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[9.5px] font-medium text-stone-500 dark:text-slate-400">
                          <span>{sit.placeName}</span>
                          <span className="font-mono-num">{sit.progress}% tension</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-900/10 dark:bg-white/10">
                          <div
                            className={`h-full rounded-full transition-all ${sit.progress >= 70 ? 'bg-rose-500' : 'bg-amber-500'}`}
                            style={{ width: `${sit.progress}%` }}
                          />
                        </div>
                      </div>

                      {/* Decision Buttons */}
                      <div className="space-y-1.5 pt-0.5">
                        {sit.choices.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onMouseEnter={() => handleHoverChoiceRecipes(sit, ch.id)}
                            onMouseLeave={() => onPreviewGhosts(null)}
                            onClick={() => {
                              onPreviewGhosts(null);
                              onResolveSituation(sit.id, ch.id, { focus: getViewFocus() });
                            }}
                            className="w-full rounded-xl border border-stone-900/12 bg-stone-50/90 px-2.5 py-2 text-left transition hover:border-amber-700/50 hover:bg-amber-50/70 dark:border-slate-700 dark:bg-[#131b25] dark:hover:border-[#c9b07d]/60 dark:hover:bg-[#1e2938]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11.5px] font-semibold text-stone-950 dark:text-slate-100">
                                {ch.label}
                              </span>
                              {ch.recipes && ch.recipes.length > 0 && (
                                <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.2 text-[9px] font-semibold text-emerald-800 dark:text-emerald-300">
                                  On Map
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-stone-600 dark:text-slate-400">
                              {ch.subtitle}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                )}

                {pendingEvents.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-slate-400">
                      Realm Progression Dilemmas ({pendingEvents.length})
                    </div>
                    {pendingEvents.slice(0, 3).map((ev) => (
                      <div
                        key={ev.id}
                        className="space-y-1.5 rounded-xl border border-stone-900/12 bg-stone-50/90 p-2.5 dark:border-slate-700/70 dark:bg-[#161f2b]"
                      >
                        <div className="font-semibold text-[11.5px]">{ev.title}</div>
                        <div className="text-[10.5px] text-stone-600 dark:text-slate-400">
                          {ev.summary}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {ev.choices.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => onResolveProgressionChoice(ev.id, c.id)}
                              className="rounded-lg border border-amber-700/35 bg-amber-600/10 px-2 py-1 text-[10px] font-semibold text-amber-950 hover:bg-amber-600/20 dark:border-[#c9b07d]/40 dark:text-[#f0ddb4]"
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {closedSituations.length > 0 && (
                  <div className="space-y-1 pt-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-stone-500 dark:text-slate-400">
                      Settled Arcs ({closedSituations.length})
                    </div>
                    {closedSituations.slice(0, 4).map((s) => (
                      <div
                        key={s.id}
                        className="rounded-xl border border-stone-900/10 bg-stone-50/60 px-2.5 py-1.5 text-[10.5px] opacity-80 dark:border-slate-800 dark:bg-slate-900/50"
                      >
                        <span className="font-semibold">{s.title}</span>
                        <span className="ml-1.5 uppercase text-[9px] text-emerald-700 dark:text-emerald-300">
                          {s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {drawerTab === 'factions' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-stone-600 dark:text-slate-400">
                    Active Realm Directive
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {LIVING_DIRECTIVE_LIST.map((d) => {
                      const active = livingOrganism.activeDirective === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => onSetDirective(d.id)}
                          className={`rounded-xl border p-2 text-left transition ${
                            active
                              ? 'border-amber-700 bg-amber-600/16 text-amber-950 dark:border-[#c9b07d] dark:bg-[#c9b07d]/20 dark:text-[#f4e2bc]'
                              : 'border-stone-900/12 bg-white/80 hover:border-stone-900/25 dark:border-slate-700 dark:bg-[#161e29]'
                          }`}
                        >
                          <div className="text-[11px] font-semibold">{d.shortLabel}</div>
                          <div className="mt-0.5 line-clamp-2 text-[9.5px] opacity-75">
                            {d.effectHint}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-stone-600 dark:text-slate-400">
                    Faction Personas &amp; Agendas
                  </div>
                  {livingOrganism.factions.map((fac) => (
                    <div
                      key={fac.faction}
                      className="space-y-1.5 rounded-2xl border border-stone-900/12 bg-white/90 p-3 dark:border-slate-700/75 dark:bg-[#18212e]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display text-[12.5px] font-semibold">{fac.name}</div>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {fac.traits.map((tr) => (
                              <span key={tr} className="rounded bg-black/6 px-1.5 py-0.2 text-[9px] font-medium dark:bg-white/10">
                                {tr}
                              </span>
                            ))}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${POSTURE_BADGE[fac.posture]}`}>
                          {fac.posture}
                        </span>
                      </div>

                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[10px]">
                          <span className="font-semibold text-stone-700 dark:text-slate-200">
                            Agenda: {fac.agendaTitle}
                          </span>
                          <span className="font-mono-num">{fac.trust}/100</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-900/10 dark:bg-white/10">
                          <div className={`h-full rounded-full ${meterColor(fac.trust)}`} style={{ width: `${fac.trust}%` }} />
                        </div>
                      </div>

                      <p className="text-[10.5px] text-stone-600 dark:text-slate-400">
                        {fac.agendaDetail}
                      </p>
                      {fac.lastReaction && (
                        <div className="text-[10px] italic text-stone-500 dark:text-slate-400">
                          {fac.lastReaction}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onToggleChat({
                            mode: 'war_report',
                            prompt: `Give me a concise War Report from ${fac.name}'s perspective on our current Directive (${dirMeta.label}), supply pulse (${pulse.supplyHealth}/100), and active situations.`,
                          })
                        }
                        className="mt-1 inline-flex items-center gap-1 rounded-lg border border-stone-900/14 bg-stone-100/90 px-2 py-1 text-[10px] font-semibold hover:bg-stone-200/80 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
                      >
                        <Radio className="h-3 w-3" />
                        <span>War Report</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {drawerTab === 'chronicle' && (
              <div className="space-y-2">
                {livingOrganism.chronicle.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border border-stone-900/10 bg-white/85 p-2.5 dark:border-slate-700/70 dark:bg-[#17202c]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono-num text-stone-500 dark:text-slate-400">
                      <span>{c.seasonLabel}</span>
                      <span className="uppercase font-sans font-semibold">{c.kind}</span>
                    </div>
                    <div className="mt-0.5 text-[11.5px] font-semibold">{c.headline}</div>
                    <p className="mt-0.5 text-[10.5px] text-stone-600 dark:text-slate-300">
                      {c.detail}
                    </p>
                    {c.anchor && (
                      <button
                        type="button"
                        onClick={() => onFlyTo(c.anchor![0], c.anchor![1], 6.4)}
                        className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 hover:underline dark:text-[#dcc696]"
                      >
                        <Anchor className="h-2.5 w-2.5" />
                        <span>View on Map</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* ── Read-Only Entity Pulse Pill (bottom-left, clears scale bar) ───── */}
      {selectedEntityCard && (
        <div className="glass-panel pointer-events-auto fixed bottom-14 left-3 z-30 max-w-[330px] rounded-2xl border border-stone-900/15 p-3 text-xs text-stone-900 shadow-xl dark:border-slate-300/18 dark:text-slate-100">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate font-display text-[13px] font-semibold">
                {selectedEntityCard.label}
              </div>
              <div className="truncate text-[10px] text-stone-600 dark:text-slate-400">
                {selectedEntityCard.sub}
              </div>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              className="rounded p-0.5 hover:bg-black/8 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {selectedEntityCard.supplyText && (
            <div className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
              <Shield className="h-2.5 w-2.5" />
              <span>{selectedEntityCard.supplyText}</span>
            </div>
          )}
          {selectedEntityCard.notes && (
            <p className="mt-1.5 line-clamp-2 text-[10.5px] text-stone-600 dark:text-slate-300">
              {selectedEntityCard.notes}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                onToggleChat({
                  mode: 'casual',
                  prompt: `Tell me about ${selectedEntityCard.label} (${selectedEntityCard.sub}) right now in our Living World.`,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[10px] font-semibold text-white dark:bg-[#c9b07d] dark:text-[#11161d]"
            >
              <ScrollText className="h-3 w-3" />
              Ask Chat
            </button>
            {livingOrganism.rulesLocked && (
              <button
                type="button"
                onClick={() => onSetRulesLocked(false)}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-900/15 bg-white/80 px-2 py-1 text-[10px] font-semibold dark:border-slate-700 dark:bg-slate-800"
              >
                <Unlock className="h-3 w-3" />
                Unlock Rules
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
