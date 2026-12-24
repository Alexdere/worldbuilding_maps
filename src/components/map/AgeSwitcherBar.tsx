import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  GitMerge,
  Layers,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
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
  chatOpen: boolean;
  dismissedAgeCount?: number;
  onToggleDrawer: () => void;
  onOpenScenarioPlayer: () => void;
  onOpenGuide: () => void;
  onToggleChat: () => void;
  onSelectAge: (id: string) => void;
  onOpenCreateAge: () => void;
  onOpenMerge: () => void;
  onDeleteAge: (id: string) => void;
  onRestoreDismissedAges?: () => void;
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
  chatOpen,
  dismissedAgeCount = 0,
  onToggleDrawer,
  onOpenScenarioPlayer,
  onOpenGuide,
  onToggleChat,
  onSelectAge,
  onOpenCreateAge,
  onOpenMerge,
  onDeleteAge,
  onRestoreDismissedAges,
  onSelectTurn,
  onCreateTurn,
  onDeleteTurn,
  onOpenProposals,
  onToggleFlagFocus,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [manageMode, setManageMode] = useState(false);
  const [confirmDeleteAgeId, setConfirmDeleteAgeId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const turns = activeAge.turns || [];
  const activeTurnIdx = activeAge.activeTurnIndex || 0;
  const isActiveGuide = activeAge.id === 'age-guide';

  const computeMenuPos = () => {
    const el = btnRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(288, vw - 24);
    const left = Math.max(12, Math.min(vw - width - 12, rect.left));
    const maxH = Math.min(Math.round(vh * 0.7), vh - 24);
    const top = Math.max(12, Math.min(vh - Math.min(maxH, 240) - 12, rect.bottom + 8));
    const maxHeight = Math.max(160, Math.min(maxH, vh - top - 16));
    return { top, left, width, maxHeight };
  };

  useEffect(() => {
    if (!menuOpen) return;
    const syncPos = () => setMenuPos(computeMenuPos());
    syncPos();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        btnRef.current &&
        !btnRef.current.contains(target)
      ) {
        setMenuOpen(false);
        setManageMode(false);
        setConfirmDeleteAgeId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setManageMode(false);
        setConfirmDeleteAgeId(null);
      }
    };
    window.addEventListener('resize', syncPos);
    window.addEventListener('scroll', syncPos, true);
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', syncPos);
      window.removeEventListener('scroll', syncPos, true);
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2">
      {/* Compact Single Floating Bar — Maximum Map Space */}
      <div className="pointer-events-auto glass-panel flex items-center gap-1 rounded-2xl px-2 py-1.5 text-xs">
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
          className="flex items-center gap-1.5 rounded-xl px-2 py-1 font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/12 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="h-3.5 w-3.5" />
          <span>Play</span>
        </button>

        <button
          type="button"
          onClick={onOpenGuide}
          title="Read World Guide & export Reader Copy"
          className="flex items-center gap-1.5 rounded-xl px-2 py-1 font-medium text-[#644e2a] hover:bg-[#8c7042]/12 transition-colors whitespace-nowrap shrink-0"
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>Guide</span>
        </button>

        <button
          type="button"
          onClick={onToggleChat}
          title="Open Map Chat for the marked spot"
          className={`flex items-center gap-1.5 rounded-xl px-2 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
            chatOpen
              ? 'bg-[#2f5b69] text-[#f6f3ec]'
              : 'text-[#2f5b69] hover:bg-[#3b6a7a]/12'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Chat</span>
        </button>

        <div className="mx-1 h-4 w-px bg-[#2c2f33]/12 shrink-0" />

        {/* Single Fold-Down Ages Menu (keeps full map clear!) */}
        <div className="relative shrink-0">
          <button
            ref={btnRef}
            type="button"
            aria-expanded={menuOpen}
            onClick={() => {
              const next = !menuOpen;
              if (next) setMenuPos(computeMenuPos());
              setMenuOpen(next);
              setManageMode(false);
              setConfirmDeleteAgeId(null);
            }}
            title="Switch Age, create a new Age, or merge stages"
            className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-left transition-colors whitespace-nowrap ${
              menuOpen
                ? 'bg-[#8c7042]/20 text-[#2c2f33]'
                : 'bg-[#8c7042]/12 text-[#2c2f33] hover:bg-[#8c7042]/20'
            }`}
          >
            {!isActiveGuide && (
              <span className="font-mono-num text-[10.5px] font-semibold text-[#7b6137]">
                Y{activeAge.meta.year}
              </span>
            )}
            <span className="max-w-[170px] truncate font-semibold">
              {isActiveGuide ? 'World Guide' : activeAge.name}
            </span>
            <span className="font-mono-num text-[10px] text-[#7b7f82]">
              ({ages.length})
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#7b7f82] transition-transform ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* Short-Range Turns Scrubber */}
        {!isActiveGuide && (
          <>
            <div className="mx-1 h-4 w-px bg-[#2c2f33]/12 shrink-0" />
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => onSelectTurn(0)}
                className={`rounded-lg px-2 py-0.5 text-[11px] font-mono-num transition-colors whitespace-nowrap ${
                  activeTurnIdx === 0
                    ? 'bg-[#2c2f33]/12 font-semibold text-[#2c2f33]'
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
                        ? 'bg-[#2c2f33]/12 font-semibold text-[#2c2f33]'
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
          </>
        )}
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

      {/* Viewport-Clamped Fixed Ages Menu (rendered outside backdrop-filtered pill) */}
      {menuOpen && menuPos && (
        <div
          ref={menuRef}
          style={{
            top: menuPos.top,
            left: menuPos.left,
            width: menuPos.width,
            maxHeight: menuPos.maxHeight,
          }}
          className="pointer-events-auto glass-panel fixed z-[65] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto rounded-2xl p-2 shadow-2xl"
        >
          <div className="flex items-center justify-between px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6d7175]">
            <span>Ages / Map Pages</span>
            {ages.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setManageMode((m) => !m);
                  setConfirmDeleteAgeId(null);
                }}
                className={`rounded-md px-1.5 py-0.5 normal-case tracking-normal font-medium transition-colors ${
                  manageMode
                    ? 'bg-[#a8493c]/15 text-[#a8493c]'
                    : 'text-[#6d7175] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
                }`}
              >
                {manageMode ? 'Done' : 'Manage'}
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto space-y-0.5">
            {ages.map((age) => {
              const isActive = age.id === activeAge.id;
              const isGuide = age.id === 'age-guide';
              const isConfirming = confirmDeleteAgeId === age.id;

              return (
                <div
                  key={age.id}
                  className={`flex items-center justify-between gap-1.5 rounded-xl px-2 py-1.5 transition-colors ${
                    isActive
                      ? 'bg-[#8c7042]/16 text-[#24272b]'
                      : 'text-[#4c5155] hover:bg-[#2c2f33]/6 hover:text-[#24272b]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectAge(age.id);
                      setMenuOpen(false);
                      setManageMode(false);
                      setConfirmDeleteAgeId(null);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className="w-10 shrink-0 font-mono-num text-[10.5px] font-semibold text-[#7b6137]">
                      {isGuide ? 'DOC' : `Y${age.meta.year}`}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={`truncate text-xs ${isActive ? 'font-semibold' : 'font-medium'}`}>
                        {age.name}
                      </div>
                      <div className="font-mono-num text-[10px] text-[#7b7f82]">
                        {age.units.length}u · {age.nodes.length}n · {age.lines.length}l
                      </div>
                    </div>
                    {isActive && !manageMode && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#7b6137]" />
                    )}
                  </button>

                  {/* Delete action ONLY appears inside Manage mode with explicit confirmation */}
                  {manageMode && ages.length > 1 && !isGuide && (
                    isConfirming ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteAgeId(null);
                            onDeleteAge(age.id);
                          }}
                          className="rounded-lg bg-[#a8493c] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#8f382d]"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAgeId(null)}
                          className="rounded-lg px-1.5 py-0.5 text-[10px] text-[#5f6367] hover:bg-[#2c2f33]/10"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAgeId(age.id)}
                        title={`Remove ${age.name}`}
                        className="shrink-0 rounded-lg p-1 text-[#7b7f82] hover:bg-[#a8493c]/14 hover:text-[#a8493c]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-2 border-t border-[#2c2f33]/10 pt-2 space-y-1">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCreateAge();
                }}
                className="flex items-center justify-center gap-1 rounded-xl bg-[#8c7042]/14 px-2 py-1.5 text-[11px] font-medium text-[#644e2a] hover:bg-[#8c7042]/24 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Age</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenMerge();
                }}
                className="flex items-center justify-center gap-1 rounded-xl bg-[#3b6a7a]/12 px-2 py-1.5 text-[11px] font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/22 transition-colors"
              >
                <GitMerge className="h-3.5 w-3.5" />
                <span>Merge Stages</span>
              </button>
            </div>

            {dismissedAgeCount > 0 && onRestoreDismissedAges && (
              <button
                type="button"
                onClick={() => {
                  onRestoreDismissedAges();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33]/6 px-2 py-1.5 text-[11px] font-medium text-[#4c5155] hover:bg-[#2c2f33]/12 transition-colors"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restore {dismissedAgeCount} removed built-in age(s)</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
