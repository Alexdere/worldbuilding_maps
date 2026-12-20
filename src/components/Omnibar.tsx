import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Compass,
  Loader2,
  MapPin,
  Palette,
  Play,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  buildCompactWorldContext,
  buildLocalKernelSuggestions,
  queryAiKernel,
  type KernelAiResult,
  type KernelSuggestion,
  type KernelUiAction,
} from '../engine/kernel';
import type {
  AgeEra,
  AtlasCommand,
  MapStyleId,
  SelectionTarget,
  WargameScenario,
  WorkspaceTab,
  WorldState,
} from '../types/world';

interface OmnibarProps {
  open: boolean;
  world: WorldState;
  activeAge: AgeEra;
  mapStyle: MapStyleId;
  activeTab: WorkspaceTab;
  selection: SelectionTarget;
  activeScenario?: WargameScenario | null;
  onClose: () => void;
  onExecuteUiAction: (action: KernelUiAction) => void;
  onStageProposal: (summary: string, command: AtlasCommand) => void;
  onApplyCommandNow: (command: AtlasCommand) => void;
}

export const Omnibar: React.FC<OmnibarProps> = ({
  open,
  world,
  activeAge,
  mapStyle,
  activeTab,
  selection,
  activeScenario,
  onClose,
  onExecuteUiAction,
  onStageProposal,
  onApplyCommandNow,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<KernelAiResult | null>(null);
  const [stagedKeys, setStagedKeys] = useState<Record<number, 'staged' | 'applied'>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setActiveIdx(0);
      setAiError(null);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const suggestions = useMemo(
    () => buildLocalKernelSuggestions(query, world, activeAge, selection),
    [query, world, activeAge, selection]
  );

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const runAiPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || aiLoading) return;
    setAiLoading(true);
    setAiError(null);
    setStagedKeys({});
    try {
      const context = buildCompactWorldContext(world, activeAge, {
        mapStyle,
        activeTab,
        selection,
        activeScenario,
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
      onClose();
    }
  };

  if (!open) return null;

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#1e2226]/32 backdrop-blur-[4px] pt-[10vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel w-full max-w-2xl overflow-hidden rounded-3xl shadow-2xl border border-[#2c2f33]/14">
        {/* Omnibar Input Strip */}
        <div className="flex items-center gap-3 border-b border-[#2c2f33]/10 px-4 py-3.5 bg-[#faf8f3]/80">
          <Sparkles className="h-4 w-4 shrink-0 text-[#8c7042]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(suggestions.length, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                // Shift+Enter or no matching local suggestion -> ask Gemini AI directly!
                if (e.shiftKey || suggestions.length === 0 || activeIdx === suggestions.length) {
                  if (query.trim()) runAiPrompt(query);
                } else {
                  handleSelectSuggestion(suggestions[activeIdx]);
                }
              }
            }}
            placeholder="Jump anywhere, switch map style, launch scenario, or ask AI to help build…"
            className="flex-1 bg-transparent text-sm text-[#24272b] placeholder:text-[#868a8d] focus:outline-none"
          />

          {query.trim() && (
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => runAiPrompt(query)}
              className="flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#1e2124] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {aiLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[#e2c288]" />
              )}
              <span>Ask AI</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1 text-[#787c80] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
            title="Close (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3 space-y-3 bg-[#f6f3ec]/92">
          {/* AI Co-Pilot Live Response Card */}
          {(aiLoading || aiError || aiResult) && (
            <div className="rounded-2xl border border-[#8c7042]/24 bg-[#fbf9f4] p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#7b6137]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Atlas Interaction Kernel</span>
                </div>
                {aiResult && (
                  <button
                    type="button"
                    onClick={() => setAiResult(null)}
                    className="text-[11px] text-[#7b7f82] hover:text-[#2c2f33]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {aiLoading && (
                <div className="flex items-center gap-2 text-xs text-[#5f6367] py-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8c7042]" />
                  <span>Analyzing {activeAge.name} and preparing steps…</span>
                </div>
              )}

              {aiError && (
                <div className="rounded-xl bg-[#a8493c]/10 px-3 py-2 text-xs text-[#8f382d]">
                  {aiError}
                </div>
              )}

              {aiResult && !aiLoading && (
                <div className="space-y-3">
                  <p className="text-xs leading-relaxed text-[#2c2f33]">{aiResult.reply}</p>

                  {/* Executable UI Actions */}
                  {aiResult.uiActions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {aiResult.uiActions.map((act, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            onExecuteUiAction(act);
                            onClose();
                          }}
                          className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/12 bg-[#f3efe6] px-2.5 py-1.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#e7e1d4] transition-colors"
                        >
                          <ArrowRight className="h-3 w-3 text-[#7b6137]" />
                          <span>{act.label}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Proposed Map Edits (Stage as Ghost or Apply Immediately) */}
                  {aiResult.proposals.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-[#2c2f33]/8">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7b7f82]">
                        Proposed Map Additions
                      </div>
                      {aiResult.proposals.map((prop, idx) => {
                        const status = stagedKeys[idx];
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 rounded-xl bg-[#f3efe6]/80 px-3 py-2 text-xs"
                          >
                            <span className="text-[#2c2f33] leading-snug">{prop.summary}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {status ? (
                                <span className="text-[11px] font-medium text-[#3b6a7a]">
                                  {status === 'staged' ? 'Staged as Ghost' : 'Placed on Map'}
                                </span>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onStageProposal(prop.summary, prop.command);
                                      setStagedKeys((s) => ({ ...s, [idx]: 'staged' }));
                                    }}
                                    className="rounded-lg border border-[#3b6a7a]/30 bg-white/80 px-2 py-1 text-[11px] font-medium text-[#2f5d6b] hover:bg-[#3b6a7a]/10 transition-colors"
                                  >
                                    Stage
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onApplyCommandNow(prop.command);
                                      setStagedKeys((s) => ({ ...s, [idx]: 'applied' }));
                                    }}
                                    className="rounded-lg bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#faf7f0] hover:bg-[#1e2124] transition-colors"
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

                  {/* Next-step Follow-up Chips */}
                  {aiResult.followUps.length > 0 && (
                    <div className="pt-1 border-t border-[#2c2f33]/8">
                      <div className="mb-1.5 text-[10.5px] font-medium text-[#7b7f82]">
                        Next steps
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {aiResult.followUps.map((fup, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setQuery(fup);
                              runAiPrompt(fup);
                            }}
                            className="rounded-xl border border-[#8c7042]/24 bg-[#8c7042]/8 px-2.5 py-1 text-[11px] text-[#5c4724] hover:bg-[#8c7042]/16 transition-colors text-left"
                          >
                            {fup}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Local Instant Suggestions & Context Actions */}
          <div className="space-y-0.5">
            {suggestions.map((item, idx) => {
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => handleSelectSuggestion(item)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors ${
                    selected ? 'bg-[#2c2f33]/9 text-[#1e2124]' : 'text-[#3c4045] hover:bg-[#2c2f33]/5'
                  }`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-white/75 border border-[#2c2f33]/8">
                    {badgeIcon(item.category)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{item.title}</div>
                    <div className="text-[11px] text-[#6d7175] truncate">{item.subtitle}</div>
                  </div>
                  <span className="text-[10.5px] font-medium text-[#8a8e91] shrink-0">
                    {item.category}
                  </span>
                </button>
              );
            })}

            {query.trim() && (
              <button
                type="button"
                onMouseEnter={() => setActiveIdx(suggestions.length)}
                onClick={() => runAiPrompt(query)}
                className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors ${
                  activeIdx === suggestions.length
                    ? 'bg-[#8c7042]/14 text-[#24272b]'
                    : 'text-[#5b4827] hover:bg-[#8c7042]/10'
                }`}
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#8c7042]/15">
                  <Sparkles className="h-3.5 w-3.5 text-[#7b6137]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">
                    Ask AI Co-Pilot: “{query.trim()}”
                  </div>
                  <div className="text-[11px] text-[#7b6e56]">
                    Analyze the world, navigate, or stage new units &amp; routes onto the map
                  </div>
                </div>
                <span className="font-mono-num text-[10px] text-[#7b6137] shrink-0">
                  Shift+↵
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Quiet Hint Footer */}
        <div className="flex items-center justify-between border-t border-[#2c2f33]/8 bg-[#f1ede4]/85 px-4 py-2 text-[10.5px] text-[#767a7e]">
          <span>↑↓ navigate · Enter run · Shift+Enter ask AI</span>
          <span>Ctrl+K anywhere</span>
        </div>
      </div>
    </div>
  );
};
