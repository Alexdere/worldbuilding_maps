import React, { useState } from 'react';
import { Compass, Eye, Globe2, Sparkles } from 'lucide-react';
import { MAP_STYLE_META } from '../../data/seedWorld';
import type { MapStyleId } from '../../types/world';

interface MapStyleSwitcherProps {
  mapStyle: MapStyleId;
  galleryClean: boolean;
  onChangeStyle: (style: MapStyleId) => void;
  onToggleGalleryClean: () => void;
  onJumpWiderWorld: () => void;
}

const STYLE_ORDER: MapStyleId[] = ['maritime', 'biome', 'resource', 'gallery', 'tactical', 'pastel_relief'];

export const MapStyleSwitcher: React.FC<MapStyleSwitcherProps> = ({
  mapStyle,
  galleryClean,
  onChangeStyle,
  onToggleGalleryClean,
  onJumpWiderWorld,
}) => {
  const [expanded, setExpanded] = useState(false);
  const current = MAP_STYLE_META[mapStyle];

  return (
    <div className="pointer-events-auto absolute bottom-4 right-4 z-20 flex flex-col items-end gap-2">
      {expanded && (
        <div className="glass-panel w-68 rounded-2xl p-2.5 text-xs shadow-lg">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold text-[#5b6064]">Cartographic Style</span>
            <button
              type="button"
              onClick={() => {
                onJumpWiderWorld();
                setExpanded(false);
              }}
              className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-[#7b6137] hover:bg-[#8c7042]/12 transition-colors"
            >
              <Globe2 className="h-3 w-3" />
              <span>Wider World</span>
            </button>
          </div>

          <div className="space-y-1">
            {STYLE_ORDER.map((id) => {
              const meta = MAP_STYLE_META[id];
              const active = mapStyle === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onChangeStyle(id);
                    setExpanded(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'bg-[#2c2f33] text-[#f8f5ef]'
                      : 'text-[#3a3e42] hover:bg-[#2c2f33]/7'
                  }`}
                >
                  {/* 3-tone swatch */}
                  <div className="flex h-7 w-7 shrink-0 overflow-hidden rounded-lg border border-black/10">
                    <span className="h-full w-1/2" style={{ backgroundColor: meta.swatches[0] }} />
                    <div className="flex h-full w-1/2 flex-col">
                      <span className="h-1/2 w-full" style={{ backgroundColor: meta.swatches[1] }} />
                      <span className="h-1/2 w-full" style={{ backgroundColor: meta.swatches[2] }} />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-xs truncate">{meta.name}</span>
                      {id === 'gallery' && (
                        <Sparkles
                          className={`h-3 w-3 shrink-0 ${
                            active ? 'text-[#e0c38e]' : 'text-[#8c7042]'
                          }`}
                        />
                      )}
                    </div>
                    <div
                      className={`text-[10.5px] leading-snug line-clamp-1 ${
                        active ? 'text-[#d5d0c6]' : 'text-[#6c7074]'
                      }`}
                    >
                      {meta.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {mapStyle === 'gallery' && (
            <div className="mt-2 border-t border-[#2c2f33]/10 pt-2 px-1">
              <button
                type="button"
                onClick={onToggleGalleryClean}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                  galleryClean
                    ? 'bg-[#8c7042]/18 text-[#594423]'
                    : 'bg-[#2c2f33]/5 text-[#4a4f54] hover:bg-[#2c2f33]/10'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5" />
                  <span>Showcase Clean Mode</span>
                </span>
                <span className="font-mono-num text-[10px]">
                  {galleryClean ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Compact Trigger Row */}
      <div className="flex items-center gap-1.5">
        {mapStyle === 'gallery' && (
          <button
            type="button"
            onClick={onToggleGalleryClean}
            title="Toggle Showcase Clean Mode — admire the painted atlas with softened overlays"
            className={`glass-panel flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              galleryClean
                ? 'bg-[#8c7042] text-[#faf7f0]'
                : 'text-[#4a4f54] hover:text-[#2c2f33]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{galleryClean ? 'Clean Art' : 'Overlays'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title="Switch Cartographic Map Type"
          className="glass-panel flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#f7f4ed] transition-colors whitespace-nowrap"
        >
          <span className="flex h-4 w-4 overflow-hidden rounded border border-black/15">
            <span className="h-full w-1/2" style={{ backgroundColor: current.swatches[0] }} />
            <span className="h-full w-1/2" style={{ backgroundColor: current.swatches[1] }} />
          </span>
          <span>{current.name}</span>
          <Compass className="h-3.5 w-3.5 text-[#7b6137]" />
        </button>
      </div>
    </div>
  );
};
