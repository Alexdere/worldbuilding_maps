import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BoxSelect,
  Compass,
  Download,
  GitBranch,
  Globe2,
  HelpCircle,
  Link2,
  Loader2,
  MapPin,
  MousePointer2,
  Palette,
  Pentagon,
  Play,
  Plus,
  Redo2,
  Ruler,
  Sparkles,
  Spline,
  Undo2,
  Users,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import { RELATION_META } from '../../engine/graph';
import {
  buildCompactWorldContext,
  buildLocalKernelSuggestions,
  queryAiKernel,
  type KernelAiResult,
  type KernelSuggestion,
  type KernelUiAction,
} from '../../engine/kernel';
import type {
  AgeEra,
  AtlasCommand,
  EntityRef,
  FactionId,
  LineCategory,
  MapStyleId,
  MapTool,
  NodeCategory,
  RelationType,
  SelectionTarget,
  WorkspaceTab,
  WorldState,
  ZoneCategory,
} from '../../types/world';

interface VerdBarProps {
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
  ['/ or Ctrl+K', 'Focus Verd-Bar hybrid command, search & AI input'],
  ['0', 'Fly out to full Wider World (Europe · Atlantic · Africa · Middle East)'],
  ['M', 'Cycle the 5 Cartographic Map Styles'],
  ['P', 'Launch Focused Scenario & Wargame Player'],
  ['G', 'Group 2+ box-selected units or cities into a collapsible Formation'],
  ['Shift + Drag', 'Quick marquee box-select from any tool'],
  ['Ctrl+Z / Y', 'Undo / Redo map edits'],
];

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
}) => {
  const [hoveredSlot, setHoveredSlot] = useState<MapTool | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const [query, setQuery] = useState('');
  const [barFocused, setBarFocused] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<KernelAiResult | null>(null);
  const [stagedKeys, setStagedKeys] = useState<Record<number, 'staged' | 'applied'>>({});

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Focus input when parent triggers Ctrl+K or /
  useEffect(() => {
    if (focusSignal > 0) {
      setBarFocused(true);
      setShowHelp(false);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [focusSignal]);

  // Close popover when clicking outside VerdBar
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setBarFocused(false);
        setShowHelp(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  const suggestions = useMemo(
    () => buildLocalKernelSuggestions(query, world, activeAge, selection),
    [query, world, activeAge, selection]
  );

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const openSlotHover = (slot: MapTool) => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    setHoveredSlot(slot);
  };

  const closeSlotHoverSoon = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setHoveredSlot(null), 160);
  };

  const runAiPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || aiLoading) return;
    setBarFocused(true);
    setShowHelp(false);
    setAiLoading(true);
    setAiError(null);
    setStagedKeys({});
    try {
      const context = buildCompactWorldContext(world, activeAge, {
        mapStyle,
        activeTab,
        selection,
        activeScenario: null,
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

  const badgeIcon = (cat: KernelSuggestion['category']) => {
    switch (cat) {
      case 'Style':
        return <Palette className="h-3.5 w-3.5 text-[#7b6137]" />;
      case 'Scenario':
        return <Play className="h-3.5 w-3.5 text-[#3b6a7a]" />;
      case 'Jump':
        return <Compass className="h-3.5 w-3.5 text-[#51686a]" />;
      case 'AI':
        return <Sparkles className="h-3.5 w-3.5 text-[#8c7042]" />;
      case 'Entity':
        return <MapPin className="h-3.5 w-3.5 text-[#5b6064]" />;
      default:
        return <Wand2 className="h-3.5 w-3.5 text-[#5b6064]" />;
    }
  };

  const showPopover = barFocused || showHelp || aiLoading || Boolean(aiResult) || Boolean(aiError);

  return (
    <div
      ref={containerRef}
      className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 max-w-[96vw]"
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

      {/* Upward-Expanding Hybrid Command / Help / AI Drawer */}
      {showPopover && (
        <div className="pointer-events-auto glass-panel w-[560px] max-w-[94vw] max-h-[52vh] overflow-y-auto rounded-3xl p-3 shadow-2xl space-y-2.5 text-xs">
          {/* Help & Keybinds Sheet */}
          {showHelp && (
            <div className="rounded-2xl bg-[#fbf9f4]/90 border border-[#2c2f33]/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-semibold text-[#24272b]">
                  Verd-Bar Shortcuts &amp; Workflow Guide
                </span>
                <button
                  type="button"
                  onClick={() => setShowHelp(false)}
                  className="text-[#787c80] hover:text-[#2c2f33]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {KEYBIND_HELP.map(([k, desc]) => (
                  <div
                    key={k}
                    className="flex items-start gap-2 rounded-xl bg-[#f3efe6]/80 px-2.5 py-1.5"
                  >
                    <span className="font-mono-num rounded-md bg-[#2c2f33] px-1.5 py-0.5 text-[10px] font-semibold text-[#faf7f0] shrink-0">
                      {k}
                    </span>
                    <span className="text-[11px] text-[#454a4e] leading-snug">{desc}</span>
                  </div>
                ))}
              </div>
              <div className="text-[11px] text-[#6d7175]">
                Tip: Hover any hotbar slot <strong className="text-[#2c2f33]">1–7</strong> to pop open
                its sub-tools, or type any question and press{' '}
                <strong className="text-[#7b6137]">Shift+Enter</strong> to ask the AI Co-Pilot.
              </div>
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
                  <span>Reading {activeAge.name} and preparing options…</span>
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

          {/* Local Instant Suggestions (when bar input is focused) */}
          {barFocused && !showHelp && (
            <div className="space-y-0.5">
              {suggestions.slice(0, 6).map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => handleSelectSuggestion(item)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                    idx === activeIdx
                      ? 'bg-[#2c2f33]/9 text-[#1e2124]'
                      : 'text-[#3c4045] hover:bg-[#2c2f33]/5'
                  }`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/80 border border-[#2c2f33]/8">
                    {badgeIcon(item.category)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{item.title}</div>
                    <div className="text-[10.5px] text-[#6d7175] truncate">{item.subtitle}</div>
                  </div>
                  <span className="text-[10px] text-[#8a8e91] shrink-0">{item.category}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* WoW-Style Hover Flyout Sub-Menu for Hotbar Slots 1–7 */}
      {hoveredSlot && !showPopover && (
        <div
          onMouseEnter={() => openSlotHover(hoveredSlot)}
          onMouseLeave={closeSlotHoverSoon}
          className="pointer-events-auto glass-panel rounded-2xl px-3 py-2.5 text-xs shadow-xl max-w-[92vw]"
        >
          {hoveredSlot === 'select' && (
            <div className="flex items-center gap-2 text-[11px] text-[#454a4e]">
              <strong className="text-[#24272b]">[1] Select &amp; Pan:</strong>
              <span>Drag counters/cities · Double-click fort plans · Shift+drag to box-select</span>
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

      {/* UNIFIED VERD-BAR: Top Hybrid Command/AI Strip + Bottom WoW 1-7 Hotbar */}
      <div className="pointer-events-auto glass-panel flex flex-col gap-1 rounded-2xl p-1.5 shadow-xl">
        {/* Top Slim Hybrid Command & Help Input */}
        <div className="flex items-center gap-1.5 rounded-xl bg-[#fbf9f4]/78 px-2.5 py-1 border border-[#2c2f33]/8">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#8c7042]" />
          <input
            ref={inputRef}
            value={query}
            onFocus={() => setBarFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim() === '/help') setShowHelp(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setBarFocused(false);
                setShowHelp(false);
                inputRef.current?.blur();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(Math.max(0, suggestions.length - 1), i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const t = query.trim();
                if (t === '/help' || t === 'help') {
                  setShowHelp(true);
                  return;
                }
                if (e.shiftKey || suggestions.length === 0) {
                  if (t) runAiPrompt(t);
                } else if (suggestions[activeIdx]) {
                  handleSelectSuggestion(suggestions[activeIdx]);
                }
              }
            }}
            placeholder="Verd-Bar · type command, city, style, /help, or Shift+Enter to ask AI…"
            className="w-[340px] max-w-[60vw] flex-1 bg-transparent text-xs text-[#24272b] placeholder:text-[#868a8d] focus:outline-none"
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
                <Sparkles className="h-3 w-3 text-[#e2c288]" />
              )}
              <span>Ask AI</span>
            </button>
          ) : (
            <span className="font-mono-num text-[10px] text-[#8a8e91] hidden sm:inline">/ or ⌘K</span>
          )}

          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            title="Keybinds & Help Guide"
            className={`rounded-lg p-1 transition-colors ${
              showHelp
                ? 'bg-[#8c7042]/18 text-[#634c26]'
                : 'text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bottom WoW-Style 1-7 Hotbar + Compact Controls */}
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
                    active ? 'text-[#e0c38e]' : 'text-[#8c9094]'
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

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] disabled:opacity-30 transition-colors"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] disabled:opacity-30 transition-colors"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-[#2c2f33]/12 shrink-0" />

          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom Out"
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom In"
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onWiderWorld}
            title="Wider World View (Key 0)"
            className="rounded-xl p-1.5 text-[#7b6137] hover:bg-[#8c7042]/12 transition-colors"
          >
            <Globe2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onFitView}
            title="Reset Theater View"
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <Compass className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onExportPng}
            title="Export PNG Snapshot"
            className="rounded-xl p-1.5 text-[#555a5e] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
