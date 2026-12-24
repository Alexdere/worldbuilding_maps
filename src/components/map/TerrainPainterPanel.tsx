import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BoxSelect,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripHorizontal,
  Layers,
  Loader2,
  LocateFixed,
  Paintbrush,
  RotateCcw,
  Scan,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { TERRAIN_GROUND_META } from '../../engine/terrainPainter';
import type { TerrainArtPatch, TerrainGroundKind } from '../../types/world';

export interface TerrainPainterPanelProps {
  open: boolean;
  scanning: boolean;
  patches: TerrainArtPatch[];
  activePatchId: string | null;
  activeBrush: TerrainGroundKind | 'raise' | 'lower' | 'clear';
  brushRadius: number;
  paintModeActive: boolean;
  hasActiveBox: boolean;
  onClose: () => void;
  onScanActiveBox: () => void;
  onScanCurrentViewport: () => void;
  onStartDrawBox: () => void;
  onSelectPatch: (id: string | null) => void;
  onTogglePatchVisible: (id: string) => void;
  onChangePatchOpacity: (id: string, opacity: number) => void;
  onDeletePatch: (id: string) => void;
  onFlyToPatch: (patch: TerrainArtPatch) => void;
  onChangeBrush: (brush: TerrainGroundKind | 'raise' | 'lower' | 'clear') => void;
  onChangeBrushRadius: (r: number) => void;
  onTogglePaintMode: (active: boolean) => void;
}

const GROUND_BRUSHES: { id: TerrainGroundKind; label: string }[] = [
  { id: 'forest', label: 'Forest' },
  { id: 'farmland', label: 'Farmland' },
  { id: 'hills', label: 'Hills' },
  { id: 'mountain', label: 'Mountain' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'marsh', label: 'Marsh' },
  { id: 'desert', label: 'Desert' },
  { id: 'urban', label: 'Urban' },
];

const BRUSH_SIZES = [1, 2, 3] as const;

export const TerrainPainterPanel: React.FC<TerrainPainterPanelProps> = ({
  open,
  scanning,
  patches,
  activePatchId,
  activeBrush,
  brushRadius,
  paintModeActive,
  hasActiveBox,
  onClose,
  onScanActiveBox,
  onScanCurrentViewport,
  onStartDrawBox,
  onSelectPatch,
  onTogglePatchVisible,
  onChangePatchOpacity,
  onDeletePatch,
  onFlyToPatch,
  onChangeBrush,
  onChangeBrushRadius,
  onTogglePaintMode,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startClientX;
      const dy = e.clientY - ds.startClientY;
      const panelW = panelRef.current?.offsetWidth ?? 300;
      const panelH = panelRef.current?.offsetHeight ?? 420;
      // Default anchor is right-4 (16px) and top-16 (64px)
      const minX = -(window.innerWidth - panelW - 28);
      const maxX = 4;
      const minY = -52;
      const maxY = Math.max(0, window.innerHeight - panelH - 76);
      setDragOffset({
        x: Math.max(minX, Math.min(maxX, ds.origX + dx)),
        y: Math.max(minY, Math.min(maxY, ds.origY + dy)),
      });
    };
    const onUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  if (!open) return null;

  const visibleCount = patches.filter((p) => p.visible).length;
  const normalizedRadius = Math.max(1, Math.min(3, Math.round(brushRadius)));

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: dragOffset.x,
      origY: dragOffset.y,
    };
  };

  return (
    <aside
      ref={panelRef}
      style={{
        transform:
          dragOffset.x !== 0 || dragOffset.y !== 0
            ? `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`
            : undefined,
      }}
      className="glass-panel dark-adapt-ui fixed right-4 top-16 z-30 flex w-[300px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-140px)] flex-col overflow-hidden rounded-2xl shadow-2xl text-xs"
    >
      {/* Draggable Header */}
      <div
        onMouseDown={handleHeaderMouseDown}
        className="flex items-center justify-between gap-2 border-b border-[#2c2f33]/12 dark:border-slate-300/12 px-3 py-2.5 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#8c7042]/16 dark:bg-[#c9b07d]/18 text-[#7b6137] dark:text-[#d8c190]">
            <Paintbrush className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-semibold text-[#24272b] dark:text-[#e5ebf2]">
                Art Terrain Painter
              </span>
              <span className="font-mono-num shrink-0 rounded-full bg-[#2c2f33]/10 dark:bg-slate-200/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#5f6367] dark:text-[#c7d3e0]">
                {patches.length}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <GripHorizontal className="h-3.5 w-3.5 mr-0.5 text-[#7b7f82] dark:text-slate-500 opacity-60" />
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
            className="rounded-lg p-1 text-[#6c7074] dark:text-slate-400 hover:bg-[#2c2f33]/8 dark:hover:bg-slate-200/12 hover:text-[#24272b] dark:hover:text-slate-100 transition-colors"
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Terrain Painter"
            className="rounded-lg p-1 text-[#6c7074] dark:text-slate-400 hover:bg-[#2c2f33]/8 dark:hover:bg-slate-200/12 hover:text-[#24272b] dark:hover:text-slate-100 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* SECTION 1: SCAN & PAINT AREA */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6d7175] dark:text-slate-400">
              <span>Scan &amp; Paint Area</span>
              {scanning && (
                <span className="flex items-center gap-1 text-[#7b6137] dark:text-[#d8c190] normal-case font-medium">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Scanning…
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {hasActiveBox ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={onScanActiveBox}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#8c7042] px-2.5 py-2 font-semibold text-[#fbf9f4] shadow-sm hover:bg-[#7a6035] disabled:opacity-55 transition-colors"
                  >
                    {scanning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>Scan Marked Box</span>
                  </button>
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={onStartDrawBox}
                    title="Redraw area selection box"
                    className="rounded-xl border border-[#2c2f33]/14 dark:border-slate-300/16 bg-[#fbf9f4]/75 dark:bg-slate-800/75 p-2 text-[#454a4e] dark:text-slate-200 hover:bg-[#2c2f33]/10 dark:hover:bg-slate-700/80 disabled:opacity-55 transition-colors"
                  >
                    <BoxSelect className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={scanning}
                  onClick={onStartDrawBox}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#8c7042]/35 dark:border-[#c9b07d]/35 bg-[#8c7042]/12 dark:bg-[#c9b07d]/14 px-2.5 py-2 font-semibold text-[#644e2a] dark:text-[#dfc896] hover:bg-[#8c7042]/20 dark:hover:bg-[#c9b07d]/24 disabled:opacity-55 transition-colors"
                >
                  <BoxSelect className="h-3.5 w-3.5" />
                  <span>Draw Area Box</span>
                </button>
              )}

              <button
                type="button"
                disabled={scanning}
                onClick={onScanCurrentViewport}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33] px-2.5 py-2 font-semibold text-[#fbf9f4] hover:bg-[#3d4146] disabled:opacity-55 transition-colors"
              >
                {scanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Scan className="h-3.5 w-3.5" />
                )}
                <span>Scan Current View</span>
              </button>
            </div>
          </div>

          {/* SECTION 2: INTERACTIVE TERRAIN BRUSH PALETTE */}
          <div className="space-y-2 border-t border-[#2c2f33]/10 dark:border-slate-300/12 pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6d7175] dark:text-slate-400">
                Terrain Brush
              </span>
              <button
                type="button"
                onClick={() => onTogglePaintMode(!paintModeActive)}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                  paintModeActive
                    ? 'bg-[#2f5b69] text-[#fbf9f4] shadow-sm'
                    : 'bg-[#2c2f33]/8 dark:bg-slate-200/10 text-[#3c4045] dark:text-slate-200 hover:bg-[#2c2f33]/14 dark:hover:bg-slate-200/18'
                }`}
              >
                <Paintbrush className="h-3 w-3" />
                <span>{paintModeActive ? 'Painting Active' : 'Paint on Map'}</span>
              </button>
            </div>

            {paintModeActive && (
              <div className="rounded-xl border border-[#2f5b69]/28 dark:border-[#78a8b8]/32 bg-[#2f5b69]/10 dark:bg-[#2f5b69]/22 px-2.5 py-1.5 text-[11px] leading-snug text-[#224753] dark:text-[#b4dce8]">
                Click or drag inside a scanned patch to paint art terrain
                {patches.length === 0 ? ' (scan a region above first).' : '.'}
              </div>
            )}

            {/* 8 Ground Cover Brushes */}
            <div className="grid grid-cols-2 gap-1">
              {GROUND_BRUSHES.map((b) => {
                const meta = TERRAIN_GROUND_META[b.id];
                const selected = activeBrush === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    title={meta.desc}
                    onClick={() => onChangeBrush(b.id)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition-all ${
                      selected
                        ? 'border-[#8c7042] dark:border-[#d4bc88] bg-[#8c7042]/16 dark:bg-[#c9b07d]/20 text-[#24272b] dark:text-[#f2f6fa] ring-1 ring-[#8c7042]/40 dark:ring-[#d4bc88]/45'
                        : 'border-[#2c2f33]/10 dark:border-slate-300/12 bg-[#fbf9f4]/70 dark:bg-slate-800/65 text-[#3c4045] dark:text-slate-200 hover:bg-[#fbf9f4] dark:hover:bg-slate-700/80'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/25 dark:border-white/25 shadow-xs"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate">{b.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Elevation Sculpt & Reset Tools */}
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => onChangeBrush('raise')}
                className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[10.5px] font-medium transition-colors ${
                  activeBrush === 'raise'
                    ? 'border-[#8c7042] dark:border-[#d4bc88] bg-[#8c7042]/18 dark:bg-[#c9b07d]/22 text-[#24272b] dark:text-[#f2f6fa]'
                    : 'border-[#2c2f33]/10 dark:border-slate-300/12 bg-[#fbf9f4]/65 dark:bg-slate-800/65 text-[#3c4045] dark:text-slate-200 hover:bg-[#2c2f33]/8 dark:hover:bg-slate-700/80'
                }`}
              >
                <ArrowUp className="h-3 w-3" />
                <span>Raise Alt</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeBrush('lower')}
                className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[10.5px] font-medium transition-colors ${
                  activeBrush === 'lower'
                    ? 'border-[#8c7042] dark:border-[#d4bc88] bg-[#8c7042]/18 dark:bg-[#c9b07d]/22 text-[#24272b] dark:text-[#f2f6fa]'
                    : 'border-[#2c2f33]/10 dark:border-slate-300/12 bg-[#fbf9f4]/65 dark:bg-slate-800/65 text-[#3c4045] dark:text-slate-200 hover:bg-[#2c2f33]/8 dark:hover:bg-slate-700/80'
                }`}
              >
                <ArrowDown className="h-3 w-3" />
                <span>Lower Alt</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeBrush('clear')}
                className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[10.5px] font-medium transition-colors ${
                  activeBrush === 'clear'
                    ? 'border-[#a8493c] dark:border-[#df9a91] bg-[#a8493c]/14 dark:bg-[#a8493c]/25 text-[#8f382d] dark:text-[#f2b5ad]'
                    : 'border-[#2c2f33]/10 dark:border-slate-300/12 bg-[#fbf9f4]/65 dark:bg-slate-800/65 text-[#3c4045] dark:text-slate-200 hover:bg-[#2c2f33]/8 dark:hover:bg-slate-700/80'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Cell</span>
              </button>
            </div>

            {/* Brush Size Selector (1 / 2 / 3) */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10.5px] font-medium text-[#5f6367] dark:text-slate-300">
                Brush Size
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-[#2c2f33]/6 dark:bg-slate-800/80 p-0.5">
                {BRUSH_SIZES.map((sz) => {
                  const isActive = normalizedRadius === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onChangeBrushRadius(sz)}
                      className={`font-mono-num min-w-[28px] rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-xs'
                          : 'text-[#5f6367] dark:text-slate-300 hover:text-[#24272b] dark:hover:text-white'
                      }`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* SECTION 3: SCANNED PATCHES LIST */}
          <div className="space-y-1.5 border-t border-[#2c2f33]/10 dark:border-slate-300/12 pt-2.5">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6d7175] dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Layers className="h-3 w-3" />
                <span>Scanned Patches</span>
              </span>
              {patches.length > 0 && (
                <span className="font-mono-num">
                  {visibleCount}/{patches.length} visible
                </span>
              )}
            </div>

            {patches.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2c2f33]/18 dark:border-slate-400/20 bg-[#f4f1ea]/70 dark:bg-slate-800/45 px-3 py-3 text-center text-[11px] leading-relaxed text-[#64686c] dark:text-slate-300">
                No regional art patches yet. Draw a box or click{' '}
                <span className="font-semibold text-[#24272b] dark:text-slate-100">
                  Scan Current View
                </span>{' '}
                to paint high-res relief, contours &amp; woodlands.
              </div>
            ) : (
              <div className="space-y-1.5">
                {patches.map((patch) => {
                  const isSelected = patch.id === activePatchId;
                  const isLive = patch.source === 'live_dem_osm';
                  return (
                    <div
                      key={patch.id}
                      onClick={() => onSelectPatch(isSelected ? null : patch.id)}
                      className={`cursor-pointer rounded-xl border p-2 space-y-1.5 transition-all ${
                        isSelected
                          ? 'border-[#8c7042]/65 dark:border-[#d4bc88]/65 bg-[#8c7042]/12 dark:bg-[#c9b07d]/14 shadow-xs'
                          : 'border-[#2c2f33]/10 dark:border-slate-300/12 bg-[#fbf9f4]/70 dark:bg-slate-800/65 hover:border-[#2c2f33]/22 dark:hover:border-slate-300/25'
                      } ${!patch.visible ? 'opacity-65' : ''}`}
                    >
                      {/* Patch Title & Actions */}
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-[#24272b] dark:text-[#e5ebf2]">
                            {patch.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            <span
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                isLive
                                  ? 'bg-[#2f5b69]/15 dark:bg-teal-400/18 text-[#224753] dark:text-teal-200'
                                  : 'bg-[#8c7042]/16 dark:bg-amber-300/16 text-[#644e2a] dark:text-amber-200'
                              }`}
                            >
                              {isLive ? 'Real DEM + OSM' : 'Atlas Relief'}
                            </span>
                            <span className="font-mono-num text-[9.5px] text-[#7b7f82] dark:text-slate-400">
                              {patch.cols}×{patch.rows}
                            </span>
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            title="Fly to patch"
                            onClick={() => onFlyToPatch(patch)}
                            className="rounded-lg p-1 text-[#5f6367] dark:text-slate-300 hover:bg-[#2c2f33]/10 dark:hover:bg-slate-700 hover:text-[#24272b] dark:hover:text-white transition-colors"
                          >
                            <LocateFixed className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title={patch.visible ? 'Hide patch' : 'Show patch'}
                            onClick={() => onTogglePatchVisible(patch.id)}
                            className="rounded-lg p-1 text-[#5f6367] dark:text-slate-300 hover:bg-[#2c2f33]/10 dark:hover:bg-slate-700 hover:text-[#24272b] dark:hover:text-white transition-colors"
                          >
                            {patch.visible ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5 opacity-60" />
                            )}
                          </button>
                          <button
                            type="button"
                            title="Delete patch"
                            onClick={() => onDeletePatch(patch.id)}
                            className="rounded-lg p-1 text-[#a8493c] dark:text-[#df9a91] hover:bg-[#a8493c]/12 dark:hover:bg-[#a8493c]/22 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Elevation / Ground Cover Summary */}
                      {patch.summary && (
                        <div className="text-[10.5px] leading-snug text-[#5f6367] dark:text-slate-300">
                          {patch.summary}
                        </div>
                      )}

                      {/* Opacity Slider */}
                      <div
                        className="flex items-center gap-2 pt-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-[10px] text-[#6d7175] dark:text-slate-400">
                          Opacity
                        </span>
                        <input
                          type="range"
                          min={0.2}
                          max={1}
                          step={0.05}
                          value={patch.opacity}
                          onChange={(e) =>
                            onChangePatchOpacity(patch.id, Number(e.target.value))
                          }
                          aria-label={`${patch.name} opacity`}
                          className="brass-slider flex-1 cursor-pointer"
                        />
                        <span className="font-mono-num w-8 text-right text-[10px] font-medium text-[#5f6367] dark:text-slate-300">
                          {Math.round(patch.opacity * 100)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
