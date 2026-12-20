import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FastForward,
  Sparkles,
  X,
} from 'lucide-react';
import type { AtlasTourStop, TourActionKind } from '../../data/atlasTour';
import { MAP_STYLE_META } from '../../data/seedWorld';

interface AtlasTourBarProps {
  stops: AtlasTourStop[];
  activeIndex: number;
  autoApplyStyle: boolean;
  onToggleAutoApplyStyle: () => void;
  onJumpToStop: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
  onTriggerAction: (action: TourActionKind) => void;
}

export const AtlasTourBar: React.FC<AtlasTourBarProps> = ({
  stops,
  activeIndex,
  autoApplyStyle,
  onToggleAutoApplyStyle,
  onJumpToStop,
  onPrev,
  onNext,
  onExit,
  onTriggerAction,
}) => {
  const stop = stops[activeIndex];
  if (!stop) return null;
  const isFirst = activeIndex === 0;
  const isLast = activeIndex === stops.length - 1;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-40 flex justify-center px-3">
      <div className="glass-panel pointer-events-auto w-full max-w-[920px] rounded-2xl p-4 text-[#2c2f33] shadow-2xl">
        {/* Top Row: Sequence Stepper Strip (See all steps, jump or skip freely) */}
        <div className="flex items-center gap-2 pb-2.5 border-b border-[#2c2f33]/10">
          <div className="flex items-center gap-1.5 shrink-0 pr-1">
            <Compass className="h-3.5 w-3.5 text-[#8c7042]" />
            <span className="font-mono-num text-[10.5px] font-semibold uppercase tracking-wider text-[#7b6137]">
              Tour {activeIndex + 1}/{stops.length}
            </span>
          </div>

          <div className="flex flex-1 items-center gap-1 overflow-x-auto py-0.5">
            {stops.map((st, idx) => {
              const active = idx === activeIndex;
              const visited = idx < activeIndex;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onJumpToStop(idx)}
                  title={`${idx + 1}. ${st.title}`}
                  className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#2c2f33] text-[#fbf9f4]'
                      : visited
                        ? 'bg-[#8c7042]/14 text-[#7b6137] hover:bg-[#8c7042]/24'
                        : 'bg-[#2c2f33]/6 text-[#5d6266] hover:bg-[#2c2f33]/12 hover:text-[#232629]'
                  }`}
                >
                  <span className="font-mono-num text-[10px] opacity-75">{idx + 1}</span>
                  <span>{st.shortTitle}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onExit}
            title="Exit Guided Tour (Esc)"
            className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/70 px-2 py-1 text-[11px] font-medium text-[#52575b] hover:text-[#232629] shrink-0 whitespace-nowrap"
          >
            <X className="h-3 w-3" />
            <span>Esc</span>
          </button>
        </div>

        {/* Middle Row: Context Narrative & Interactive Stop Action */}
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[#7b6137]">
              <span className="font-semibold uppercase tracking-wider">{stop.eyebrow}</span>
              <span className="opacity-40">·</span>
              <span className="font-mono-num text-[#64686c]">
                {MAP_STYLE_META[stop.mapStyle].short} · {stop.lens} lens
              </span>
            </div>
            <h3 className="font-display text-base font-semibold leading-snug text-[#232629]">
              {stop.title}
            </h3>
            <p className="text-xs leading-relaxed text-[#3e4347]">{stop.body}</p>
            <div className="flex items-start gap-1.5 pt-0.5 text-[11px] text-[#64686c]">
              <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-[#8c7042]" />
              <span>{stop.engineNote}</span>
            </div>
          </div>

          {/* Right Controls Column */}
          <div className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 sm:flex-col sm:items-end">
            {stop.action && (
              <button
                type="button"
                onClick={() => onTriggerAction(stop.action!)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{stop.action.label}</span>
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPrev}
                disabled={isFirst}
                className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/75 px-2.5 py-1.5 text-xs font-medium text-[#3c4045] hover:bg-[#ebe6dc] disabled:opacity-35 transition-colors whitespace-nowrap"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
              </button>

              {!isLast ? (
                <button
                  type="button"
                  onClick={onNext}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap"
                >
                  <span>Finish Tour</span>
                </button>
              )}

              {!isLast && (
                <button
                  type="button"
                  onClick={() => onJumpToStop(stops.length - 1)}
                  title="Skip to final stop"
                  className="inline-flex items-center justify-center rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/65 p-1.5 text-[#5d6266] hover:text-[#232629] transition-colors"
                >
                  <FastForward className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] text-[#64686c]">
              <input
                type="checkbox"
                checked={autoApplyStyle}
                onChange={onToggleAutoApplyStyle}
                className="accent-[#8c7042]"
              />
              <span>Auto-switch style &amp; lens</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
