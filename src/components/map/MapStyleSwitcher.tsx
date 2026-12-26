import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Compass, Eye, Globe2, Layers, Sparkles } from 'lucide-react';
import { MAP_STYLE_META } from '../../data/seedWorld';
import type { MapStyleId } from '../../types/world';

export type SatelliteUnderlayLayer = 'satellite' | 'topo' | 'relief';

export interface MapStyleSwitcherProps {
  mapStyle: MapStyleId;
  galleryClean: boolean;
  onChangeStyle: (style: MapStyleId) => void;
  onToggleGalleryClean: () => void;
  onJumpWiderWorld: () => void;
  satelliteUnderlayLayer?: SatelliteUnderlayLayer;
  onChangeSatelliteLayer?: (layer: SatelliteUnderlayLayer) => void;
  animateSupplyFlows?: boolean;
  onToggleSupplyFlows?: () => void;
}

type StyleBadge = 'ART' | 'OPS' | 'HD';

interface StyleSection {
  title: string;
  items: Array<{ id: MapStyleId; badge?: StyleBadge }>;
}

const STYLE_SECTIONS: StyleSection[] = [
  {
    title: 'Strategy Art',
    items: [
      { id: 'imperial', badge: 'ART' },
      { id: 'warroom', badge: 'OPS' },
      { id: 'gallery' },
    ],
  },
  {
    title: 'High-Res & Terrain',
    items: [
      { id: 'satellite_ops', badge: 'HD' },
      { id: 'biome' },
      { id: 'pastel_relief' },
    ],
  },
  {
    title: 'Classic Atlas',
    items: [
      { id: 'maritime' },
      { id: 'resource' },
      { id: 'tactical' },
    ],
  },
];

const SATELLITE_LAYERS: Array<{ id: SatelliteUnderlayLayer; label: string }> = [
  { id: 'satellite', label: 'Satellite' },
  { id: 'topo', label: 'Topo' },
  { id: 'relief', label: 'Relief' },
];

function getBadgeClasses(badge: StyleBadge, active: boolean): string {
  if (badge === 'ART') {
    return active
      ? 'bg-amber-300/25 text-amber-200 border-amber-300/35'
      : 'bg-amber-700/12 text-amber-900 border-amber-800/20 dark:bg-amber-400/18 dark:text-amber-200 dark:border-amber-300/30';
  }
  if (badge === 'OPS') {
    return active
      ? 'bg-sky-300/25 text-sky-200 border-sky-300/35'
      : 'bg-sky-800/12 text-sky-900 border-sky-800/20 dark:bg-sky-400/18 dark:text-sky-200 dark:border-sky-300/30';
  }
  return active
    ? 'bg-emerald-300/25 text-emerald-200 border-emerald-300/35'
    : 'bg-emerald-800/12 text-emerald-900 border-emerald-800/20 dark:bg-emerald-400/18 dark:text-emerald-200 dark:border-emerald-300/30';
}

export const MapStyleSwitcher: React.FC<MapStyleSwitcherProps> = ({
  mapStyle,
  galleryClean,
  onChangeStyle,
  onToggleGalleryClean,
  onJumpWiderWorld,
  satelliteUnderlayLayer,
  onChangeSatelliteLayer,
  animateSupplyFlows,
  onToggleSupplyFlows,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [localSatLayer, setLocalSatLayer] = useState<SatelliteUnderlayLayer>('satellite');
  const containerRef = useRef<HTMLDivElement>(null);

  const current = MAP_STYLE_META[mapStyle] ?? MAP_STYLE_META.imperial;
  const activeSatLayer = satelliteUnderlayLayer ?? localSatLayer;
  const supplyFlowsEnabled = animateSupplyFlows ?? true;
  const supportsShowcaseClean = mapStyle === 'gallery' || mapStyle === 'imperial';
  const isSatelliteStyle = mapStyle === 'satellite_ops';

  useEffect(() => {
    if (!expanded) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [expanded]);

  const handleSelectSatLayer = (layer: SatelliteUnderlayLayer) => {
    setLocalSatLayer(layer);
    onChangeSatelliteLayer?.(layer);
  };

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto absolute bottom-4 right-4 z-20 flex max-w-[calc(100vw-24px)] flex-col items-end gap-2"
    >
      {expanded && (
        <div className="glass-panel w-[308px] max-w-[calc(100vw-24px)] max-h-[75vh] overflow-y-auto rounded-2xl p-2.5 text-xs shadow-xl border border-stone-900/12 dark:border-slate-300/15">
          {/* Header */}
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold tracking-wide text-stone-600 dark:text-slate-300">
              Cartographic Style
            </span>
            <button
              type="button"
              onClick={() => {
                onJumpWiderWorld();
                setExpanded(false);
              }}
              className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-800/10 dark:text-amber-300 dark:hover:bg-amber-300/12 transition-colors"
            >
              <Globe2 className="h-3 w-3" />
              <span>Wider World</span>
            </button>
          </div>

          {/* 3 Scannable Style Sections */}
          <div className="space-y-1.5">
            {STYLE_SECTIONS.map((section) => (
              <div key={section.title}>
                <div className="mb-0.5 px-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                  {section.title}
                </div>
                <div className="space-y-0.5">
                  {section.items.map(({ id, badge }) => {
                    const meta = MAP_STYLE_META[id];
                    if (!meta) return null;
                    const active = mapStyle === id;
                    return (
                      <div key={id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            onChangeStyle(id);
                            if (id !== 'satellite_ops') {
                              setExpanded(false);
                            }
                          }}
                          className={`flex w-full items-center gap-2 rounded-xl px-2 py-1 text-left transition-colors ${
                            active
                              ? 'bg-stone-900 text-stone-50 shadow-sm dark:bg-sky-400/18 dark:text-slate-50 dark:ring-1 dark:ring-sky-300/35'
                              : 'text-stone-800 hover:bg-stone-900/6 dark:text-slate-100 dark:hover:bg-slate-200/8'
                          }`}
                        >
                          {/* 3-tone cartographic swatch */}
                          <div className="flex h-6 w-6 shrink-0 overflow-hidden rounded-md border border-black/15 dark:border-white/15">
                            <span
                              className="h-full w-1/2"
                              style={{ backgroundColor: meta.swatches[0] }}
                            />
                            <div className="flex h-full w-1/2 flex-col">
                              <span
                                className="h-1/2 w-full"
                                style={{ backgroundColor: meta.swatches[1] }}
                              />
                              <span
                                className="h-1/2 w-full"
                                style={{ backgroundColor: meta.swatches[2] }}
                              />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs truncate">{meta.name}</span>
                              {badge && (
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.25 text-[9px] font-bold tracking-wider border leading-tight ${getBadgeClasses(
                                    badge,
                                    active
                                  )}`}
                                >
                                  {badge}
                                </span>
                              )}
                              {id === 'gallery' && (
                                <Sparkles
                                  className={`h-3 w-3 shrink-0 ${
                                    active
                                      ? 'text-amber-300'
                                      : 'text-amber-700 dark:text-amber-300'
                                  }`}
                                />
                              )}
                            </div>
                            <div
                              className={`text-[10.5px] leading-snug line-clamp-1 ${
                                active
                                  ? 'text-stone-300 dark:text-slate-300'
                                  : 'text-stone-500 dark:text-slate-400'
                              }`}
                            >
                              {meta.subtitle}
                            </div>
                          </div>
                        </button>

                        {/* Inline High-Res Layer Pill Switcher inside popover when Satellite is active */}
                        {id === 'satellite_ops' && active && (
                          <div className="flex items-center gap-1 rounded-xl bg-stone-900/6 p-1 dark:bg-slate-950/60 border border-stone-900/10 dark:border-slate-300/12">
                            <span className="flex items-center gap-1 px-1.5 text-[10px] font-medium text-stone-600 dark:text-slate-400">
                              <Layers className="h-3 w-3" />
                              <span>Layer</span>
                            </span>
                            <div className="flex flex-1 items-center gap-1">
                              {SATELLITE_LAYERS.map((layer) => {
                                const layerActive = activeSatLayer === layer.id;
                                return (
                                  <button
                                    key={layer.id}
                                    type="button"
                                    onClick={() => handleSelectSatLayer(layer.id)}
                                    className={`flex-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                                      layerActive
                                        ? 'bg-stone-900 text-amber-50 shadow-xs dark:bg-emerald-400/25 dark:text-emerald-100 dark:ring-1 dark:ring-emerald-300/40'
                                        : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-900 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
                                    }`}
                                  >
                                    {layer.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Popover Footer Controls: Showcase Clean Mode (Gallery & Imperial) + Living Logistics Flows */}
          <div className="mt-2.5 space-y-1.5 border-t border-stone-900/10 pt-2 dark:border-slate-300/15">
            {supportsShowcaseClean && (
              <button
                type="button"
                onClick={onToggleGalleryClean}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  galleryClean
                    ? 'bg-amber-800/16 text-amber-950 ring-1 ring-amber-800/20 dark:bg-amber-400/20 dark:text-amber-100 dark:ring-amber-300/30'
                    : 'bg-stone-900/5 text-stone-700 hover:bg-stone-900/10 dark:bg-slate-200/8 dark:text-slate-200 dark:hover:bg-slate-200/14'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5" />
                  <span>Showcase Clean Mode</span>
                </span>
                <span
                  className={`font-mono-num rounded px-1.5 py-0.5 text-[9.5px] font-semibold ${
                    galleryClean
                      ? 'bg-amber-900/15 text-amber-950 dark:bg-amber-300/25 dark:text-amber-100'
                      : 'bg-stone-900/8 text-stone-600 dark:bg-slate-700/80 dark:text-slate-300'
                  }`}
                >
                  {galleryClean ? 'ON' : 'OFF'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleSupplyFlows?.()}
              disabled={!onToggleSupplyFlows}
              title="Toggle animated logistics, rail & oil flow pulses across the theater"
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                supplyFlowsEnabled
                  ? 'bg-sky-900/14 text-sky-950 ring-1 ring-sky-900/15 dark:bg-sky-400/20 dark:text-sky-100 dark:ring-sky-300/30'
                  : 'bg-stone-900/5 text-stone-700 hover:bg-stone-900/10 dark:bg-slate-200/8 dark:text-slate-200 dark:hover:bg-slate-200/14'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5" />
                <span>Living Logistics Flows</span>
              </span>
              <span
                className={`font-mono-num rounded px-1.5 py-0.5 text-[9.5px] font-semibold ${
                  supplyFlowsEnabled
                    ? 'bg-sky-900/15 text-sky-950 dark:bg-sky-300/25 dark:text-sky-100'
                    : 'bg-stone-900/8 text-stone-600 dark:bg-slate-700/80 dark:text-slate-300'
                }`}
              >
                {supplyFlowsEnabled ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Compact Trigger Row */}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {/* Quick inline Satellite | Topo | Relief pill switcher beside trigger when Satellite style is active */}
        {isSatelliteStyle && (
          <div
            role="group"
            aria-label="High-res underlay layer"
            className="glass-panel flex items-center gap-0.5 rounded-xl p-1 text-[10.5px] font-semibold border border-stone-900/10 dark:border-slate-300/15"
          >
            {SATELLITE_LAYERS.map((layer) => {
              const layerActive = activeSatLayer === layer.id;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => handleSelectSatLayer(layer.id)}
                  className={`rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
                    layerActive
                      ? 'bg-stone-900 text-amber-50 shadow-xs dark:bg-emerald-400/25 dark:text-emerald-100 dark:ring-1 dark:ring-emerald-300/40'
                      : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-900 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
                  }`}
                >
                  {layer.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Quick Clean Art / Overlays toggle beside trigger for Painted Folio & Grand Strategy Folio */}
        {supportsShowcaseClean && (
          <button
            type="button"
            onClick={onToggleGalleryClean}
            title="Toggle Showcase Clean Mode — admire the painted atlas with softened overlays"
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              galleryClean
                ? 'bg-amber-800 text-amber-50 border border-amber-900/25 shadow-md hover:bg-amber-900 dark:bg-amber-400/25 dark:text-amber-100 dark:border-amber-300/40 dark:hover:bg-amber-400/35'
                : 'glass-panel text-stone-700 hover:text-stone-950 dark:text-slate-200 dark:hover:text-white'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{galleryClean ? 'Clean Art' : 'Overlays'}</span>
          </button>
        )}

        {/* Primary Style Switcher Trigger */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          title="Switch Cartographic Map Type"
          className="glass-panel flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-stone-800 hover:bg-stone-100/90 dark:text-slate-100 dark:hover:bg-slate-800/90 transition-colors whitespace-nowrap"
        >
          <span className="flex h-4 w-4 overflow-hidden rounded border border-black/15 dark:border-white/20">
            <span className="h-full w-1/2" style={{ backgroundColor: current.swatches[0] }} />
            <span className="h-full w-1/2" style={{ backgroundColor: current.swatches[1] }} />
          </span>
          <span>{current.name}</span>
          <Compass className="h-3.5 w-3.5 text-amber-800 dark:text-amber-300" />
          {expanded ? (
            <ChevronDown className="h-3 w-3 text-stone-500 dark:text-slate-400" />
          ) : (
            <ChevronUp className="h-3 w-3 text-stone-500 dark:text-slate-400" />
          )}
        </button>
      </div>
    </div>
  );
};
