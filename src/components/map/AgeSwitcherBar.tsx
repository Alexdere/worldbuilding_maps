import React from 'react';
import {
  AlertCircle,
  Clock,
  GitBranch,
  Plus,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { computeAgeGrowthFactor, DEFAULT_GROWTH_CONFIG } from '../../engine/math';
import type { AgeEra } from '../../types/world';

interface AgeSwitcherBarProps {
  ages: AgeEra[];
  activeAge: AgeEra;
  flaggedCount: number;
  proposalCount: number;
  highlightFlaggedOnly: boolean;
  onSelectAge: (id: string) => void;
  onOpenCreateAge: () => void;
  onDeleteAge: (id: string) => void;
  onSelectTurn: (turnIndex: number) => void;
  onCreateTurn: () => void;
  onDeleteTurn: (turnIndex1Based: number) => void;
  onOpenEngineModal: (tab: 'growth' | 'topology' | 'api') => void;
  onToggleFlagFocus: () => void;
}

export const AgeSwitcherBar: React.FC<AgeSwitcherBarProps> = ({
  ages,
  activeAge,
  flaggedCount,
  proposalCount,
  highlightFlaggedOnly,
  onSelectAge,
  onOpenCreateAge,
  onDeleteAge,
  onSelectTurn,
  onCreateTurn,
  onDeleteTurn,
  onOpenEngineModal,
  onToggleFlagFocus,
}) => {
  const growth = activeAge.growth || DEFAULT_GROWTH_CONFIG;
  const { combinedFactor } = computeAgeGrowthFactor(activeAge.meta.year, growth);
  const turns = activeAge.turns || [];
  const activeTurnIdx = activeAge.activeTurnIndex || 0;

  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-[#c99f57]/18 bg-[#161310] px-4 text-xs z-20">
      {/* Left: Age / Era Panes */}
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
        <span className="mr-1.5 flex items-center gap-1 text-[11px] font-medium text-[#8d806c] whitespace-nowrap shrink-0">
          <Clock className="h-3.5 w-3.5 text-[#c99f57]/80" />
          Ages
        </span>

        {ages.map((age) => {
          const isActive = age.id === activeAge.id;
          return (
            <div
              key={age.id}
              className={`group flex items-center border transition-colors shrink-0 ${
                isActive
                  ? 'border-[#c99f57]/55 bg-[#24201b] text-[#f3ead9]'
                  : 'border-transparent bg-transparent text-[#a69a87] hover:bg-[#1e1a16] hover:text-[#ebe3d5]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectAge(age.id)}
                className="flex items-center gap-2 px-2.5 py-1 text-left whitespace-nowrap"
              >
                <span className="font-medium">{age.name}</span>
                <span className="font-mono-num text-[10px] text-[#8d806c]">Y{age.meta.year}</span>
              </button>
              {ages.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAge(age.id);
                  }}
                  title={`Remove ${age.name}`}
                  className="pr-2 pl-0.5 text-[#776c5c] opacity-0 group-hover:opacity-100 hover:text-[#e59287] transition-opacity"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={onOpenCreateAge}
          className="ml-1 flex items-center gap-1 border border-dashed border-[#c99f57]/35 px-2 py-1 text-[11px] font-medium text-[#c99f57] hover:bg-[#24201b] hover:text-[#f0d399] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3 w-3" />
          Age
        </button>

        {/* Short-Range Turns inside Active Age */}
        <div className="mx-2 h-4 w-px bg-[#c99f57]/20 shrink-0" />
        <div className="flex items-center gap-1 shrink-0">
          <span className="mr-1 flex items-center gap-1 text-[11px] text-[#8d806c] whitespace-nowrap">
            <GitBranch className="h-3 w-3 text-[#c99f57]/70" />
            Turns
          </span>
          <button
            type="button"
            onClick={() => onSelectTurn(0)}
            className={`px-2 py-0.5 text-[11px] font-mono-num border transition-colors whitespace-nowrap ${
              activeTurnIdx === 0
                ? 'border-[#c99f57]/55 bg-[#24201b] text-[#f3ead9]'
                : 'border-transparent text-[#8d806c] hover:text-[#ebe3d5]'
            }`}
          >
            Base
          </button>
          {turns.map((t, i) => {
            const idx1 = i + 1;
            const isSel = activeTurnIdx === idx1;
            return (
              <div
                key={t.id}
                className={`group flex items-center border transition-colors ${
                  isSel
                    ? 'border-[#c99f57]/55 bg-[#24201b] text-[#f3ead9]'
                    : 'border-transparent text-[#8d806c] hover:text-[#ebe3d5]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTurn(idx1)}
                  className="px-2 py-0.5 text-[11px] font-mono-num whitespace-nowrap"
                  title={t.notes || t.label}
                >
                  T{idx1}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTurn(idx1)}
                  className="pr-1 text-[#776c5c] opacity-0 group-hover:opacity-100 hover:text-[#e59287]"
                  title="Delete turn"
                >
                  ×
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={onCreateTurn}
            title="Start a new short-range campaign turn inside this Age"
            className="flex items-center gap-0.5 border border-[#c99f57]/25 px-1.5 py-0.5 text-[11px] text-[#c99f57] hover:bg-[#24201b] whitespace-nowrap"
          >
            <Plus className="h-3 w-3" />
            Turn
          </button>
        </div>
      </div>

      {/* Right: Growth Formula shortcut, Staged API Proposals, Review Queue */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onOpenEngineModal('growth')}
          className="hidden md:flex items-center gap-1.5 px-2 py-1 text-[11px] text-[#b4a690] hover:bg-[#24201b] hover:text-[#f0d399] whitespace-nowrap"
          title="Adjust Age growth multiplier & secondary era modifier"
        >
          <TrendingUp className="h-3.5 w-3.5 text-[#c99f57]" />
          <span className="font-mono-num">×{combinedFactor.toFixed(2)}</span>
        </button>

        {proposalCount > 0 && (
          <button
            type="button"
            onClick={() => onOpenEngineModal('api')}
            className="flex items-center gap-1.5 border border-[#58d5d5]/45 bg-[#58d5d5]/15 px-2.5 py-1 text-[11px] font-medium text-[#7deaea] hover:bg-[#58d5d5]/25 whitespace-nowrap"
          >
            <Sparkles className="h-3 w-3" />
            Proposals <strong className="font-mono-num">{proposalCount}</strong>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleFlagFocus}
          className={`flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
            highlightFlaggedOnly
              ? 'border border-[#e5a84b] bg-[#e5a84b]/20 text-[#f5cf87]'
              : 'text-[#a69a87] hover:text-[#ebe3d5]'
          }`}
          title="Dim confirmed items and highlight flagged review items on the map"
        >
          <AlertCircle className="h-3.5 w-3.5 text-[#e5a84b]" />
          <span>
            Review <strong className="font-mono-num">{flaggedCount}</strong>
          </span>
        </button>
      </div>
    </div>
  );
};
