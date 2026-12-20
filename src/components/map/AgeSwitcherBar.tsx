import React from 'react';
import {
  AlertCircle,
  Layers,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AgeEra } from '../../types/world';

interface AgeSwitcherBarProps {
  ages: AgeEra[];
  activeAge: AgeEra;
  flaggedCount: number;
  proposalCount: number;
  highlightFlaggedOnly: boolean;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  onOpenScenarioPlayer: () => void;
  onSelectAge: (id: string) => void;
  onOpenCreateAge: () => void;
  onDeleteAge: (id: string) => void;
  onSelectTurn: (turnIndex: number) => void;
  onCreateTurn: () => void;
  onDeleteTurn: (turnIndex1Based: number) => void;
  onOpenProposals: () => void;
  onToggleFlagFocus: () => void;
}

export const AgeSwitcherBar: React.FC<AgeSwitcherBarProps> = ({
  ages,
  activeAge,
  flaggedCount,
  proposalCount,
  highlightFlaggedOnly,
  drawerOpen,
  onToggleDrawer,
  onOpenScenarioPlayer,
  onSelectAge,
  onOpenCreateAge,
  onDeleteAge,
  onSelectTurn,
  onCreateTurn,
  onDeleteTurn,
  onOpenProposals,
  onToggleFlagFocus,
}) => {
  const turns = activeAge.turns || [];
  const activeTurnIdx = activeAge.activeTurnIndex || 0;

  return (
    <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-3">
      {/* Left Floating Strip: Atlas Drawer + Play Scenario + Ages + Turns */}
      <div className="pointer-events-auto glass-panel flex max-w-[82%] items-center gap-1 rounded-2xl px-2 py-1.5 text-xs">
        <button
          type="button"
          onClick={onToggleDrawer}
          title="Layers, Catalog & Audit"
          className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
            drawerOpen
              ? 'bg-[#2c2f33] text-[#f6f3ec]'
              : 'text-[#3c4045] hover:bg-[#2c2f33]/8'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Layers</span>
        </button>

        <button
          type="button"
          onClick={onOpenScenarioPlayer}
          title="Open Focused Scenario & Wargame Player (Key P)"
          className="flex items-center gap-1.5 rounded-xl px-2.5 py-1 font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/12 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="h-3.5 w-3.5" />
          <span>Play</span>
        </button>

        <div className="mx-1 h-4 w-px bg-[#2c2f33]/12 shrink-0" />

        {/* Age Panes */}
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {ages.map((age) => {
            const isActive = age.id === activeAge.id;
            return (
              <div
                key={age.id}
                className={`group flex items-center rounded-xl transition-colors shrink-0 ${
                  isActive
                    ? 'bg-[#8c7042]/16 text-[#2c2f33]'
                    : 'text-[#5f6367] hover:bg-[#2c2f33]/6 hover:text-[#2c2f33]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAge(age.id)}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-left whitespace-nowrap"
                >
                  <span className={isActive ? 'font-semibold' : 'font-medium'}>{age.name}</span>
                  <span className="font-mono-num text-[10px] text-[#7b7f82]">Y{age.meta.year}</span>
                </button>
                {ages.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteAge(age.id);
                    }}
                    title={`Remove ${age.name}`}
                    className="pr-2 pl-0.5 text-[#7b7f82] opacity-0 group-hover:opacity-100 hover:text-[#a8493c] transition-opacity"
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
            title="Create new Age / Era"
            className="ml-0.5 flex items-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-medium text-[#7b6137] hover:bg-[#8c7042]/12 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>Age</span>
          </button>
        </div>

        {/* Subtle Short-Range Turns Scrubber */}
        <div className="mx-1 h-4 w-px bg-[#2c2f33]/12 shrink-0" />
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectTurn(0)}
            className={`rounded-lg px-2 py-0.5 text-[11px] font-mono-num transition-colors whitespace-nowrap ${
              activeTurnIdx === 0
                ? 'bg-[#2c2f33]/10 font-semibold text-[#2c2f33]'
                : 'text-[#6c7074] hover:text-[#2c2f33]'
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
                className={`group flex items-center rounded-lg transition-colors ${
                  isSel
                    ? 'bg-[#2c2f33]/10 font-semibold text-[#2c2f33]'
                    : 'text-[#6c7074] hover:text-[#2c2f33]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTurn(idx1)}
                  className="px-1.5 py-0.5 text-[11px] font-mono-num whitespace-nowrap"
                  title={t.notes || t.label}
                >
                  T{idx1}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTurn(idx1)}
                  className="pr-1 text-[#7b7f82] opacity-0 group-hover:opacity-100 hover:text-[#a8493c]"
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
            title="Start next short-range campaign turn inside this Age"
            className="flex items-center rounded-lg p-1 text-[#7b6137] hover:bg-[#8c7042]/12 transition-colors"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Right Quiet Signals (only shown when relevant) */}
      <div className="pointer-events-auto flex items-center gap-2 shrink-0">
        {proposalCount > 0 && (
          <button
            type="button"
            onClick={onOpenProposals}
            className="glass-panel flex items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs font-medium text-[#2f5d6b] hover:bg-[#f4f1ea] transition-colors whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#3b7a8c]" />
            <span>
              Proposals <strong className="font-mono-num">{proposalCount}</strong>
            </span>
          </button>
        )}

        {(flaggedCount > 0 || highlightFlaggedOnly) && (
          <button
            type="button"
            onClick={onToggleFlagFocus}
            title="Isolate uncertain or flagged items on the map"
            className={`glass-panel flex items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              highlightFlaggedOnly
                ? 'bg-[#8c7042] text-[#f8f5ef]'
                : 'text-[#5f523b] hover:bg-[#f4f1ea]'
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5" />
            <span>
              Review <strong className="font-mono-num">{flaggedCount}</strong>
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
