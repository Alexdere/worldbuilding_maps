import React from 'react';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { VISIBILITY_PRESETS, type RuntimeConfig, type UiTextScale } from '../../engine/config';

interface VisibilityQuickPopoverProps {
  open: boolean;
  config: RuntimeConfig;
  onUpdate: (patch: Partial<RuntimeConfig>) => void;
  onClose: () => void;
  onOpenFullVisibility: () => void;
}

export const VisibilityQuickPopover: React.FC<VisibilityQuickPopoverProps> = ({
  open,
  config,
  onUpdate,
  onClose,
  onOpenFullVisibility,
}) => {
  if (!open) return null;

  return (
    <div className="glass-panel fixed right-4 top-14 z-50 w-[300px] max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto rounded-2xl p-4 text-[#2c2f33] shadow-xl">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#2c2f33]/10">
        <div>
          <div className="text-xs font-semibold text-[#232629]">Visibility &amp; Map Text</div>
          <div className="text-[10.5px] text-[#6d7175]">
            Resize labels &amp; markers live without zooming Chrome
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-[#64686c] hover:bg-[#2c2f33]/8 hover:text-[#232629]"
          aria-label="Close readability popover"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Quick Presets */}
      <div className="mt-3 grid grid-cols-2 gap-1.5">
        {(
          [
            ['standard', 'Standard'],
            ['large_print', 'Large Print'],
            ['wargame_bold', 'Wargame Bold'],
            ['clean_cartography', 'Minimal Art'],
          ] as const
        ).map(([key, label]) => {
          const preset = VISIBILITY_PRESETS[key];
          const active =
            Math.abs((config.textScale ?? 1) - (preset.patch.textScale ?? 1)) < 0.04 &&
            Math.abs((config.markerScale ?? 1) - (preset.patch.markerScale ?? 1)) < 0.04;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onUpdate(preset.patch)}
              className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#8c7042] bg-[#8c7042]/14 text-[#7b6137]'
                  : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#4c5156] hover:text-[#232629]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Live Sliders */}
      <div className="mt-3.5 space-y-3">
        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="font-medium text-[#4c5156]">Map Text Size</span>
            <span className="font-mono-num font-semibold text-[#7b6137]">
              {Math.round((config.textScale ?? 1) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.75}
            max={1.85}
            step={0.05}
            value={config.textScale ?? 1}
            onChange={(e) => onUpdate({ textScale: Number(e.target.value) })}
            className="w-full accent-[#8c7042]"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="font-medium text-[#4c5156]">Counter &amp; Marker Size</span>
            <span className="font-mono-num font-semibold text-[#7b6137]">
              {Math.round((config.markerScale ?? 1) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.75}
            max={1.6}
            step={0.05}
            value={config.markerScale ?? 1}
            onChange={(e) => onUpdate({ markerScale: Number(e.target.value) })}
            className="w-full accent-[#8c7042]"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="font-medium text-[#4c5156]">Line &amp; Route Weight</span>
            <span className="font-mono-num font-semibold text-[#7b6137]">
              {Math.round((config.lineWidthScale ?? 1) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.65}
            max={2.0}
            step={0.05}
            value={config.lineWidthScale ?? 1}
            onChange={(e) => onUpdate({ lineWidthScale: Number(e.target.value) })}
            className="w-full accent-[#8c7042]"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="font-medium text-[#4c5156]">Overlay &amp; Plaque Opacity</span>
            <span className="font-mono-num font-semibold text-[#7b6137]">
              {Math.round((config.overlayOpacity ?? 1) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.35}
            max={1.0}
            step={0.05}
            value={config.overlayOpacity ?? 1}
            onChange={(e) => onUpdate({ overlayOpacity: Number(e.target.value) })}
            className="w-full accent-[#8c7042]"
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] font-medium text-[#4c5156]">UI Text</span>
          <div className="flex items-center gap-1">
            {(
              [
                ['normal', '100%'],
                ['comfortable', '108%'],
                ['large', '116%'],
              ] as [UiTextScale, string][]
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdate({ uiScale: val })}
                className={`rounded-lg px-2 py-0.5 text-[10.5px] font-mono-num font-medium transition-colors ${
                  (config.uiScale ?? 'normal') === val
                    ? 'bg-[#2c2f33] text-[#fbf9f4]'
                    : 'bg-[#2c2f33]/8 text-[#52575b] hover:text-[#232629]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Footer actions */}
      <div className="mt-3.5 flex items-center justify-between gap-2 pt-2.5 border-t border-[#2c2f33]/10">
        <button
          type="button"
          onClick={() =>
            onUpdate({
              textScale: 1.0,
              markerScale: 1.0,
              lineWidthScale: 1.0,
              overlayOpacity: 1.0,
              uiScale: 'normal',
            })
          }
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64686c] hover:text-[#232629]"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenFullVisibility();
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7b6137] hover:underline"
        >
          <SlidersHorizontal className="h-3 w-3" />
          All Visibility Settings
        </button>
      </div>
    </div>
  );
};
