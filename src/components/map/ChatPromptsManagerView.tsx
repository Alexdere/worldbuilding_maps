import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Coffee,
  Compass,
  Eye,
  Feather,
  MessageSquare,
  Pencil,
  Plus,
  Radio,
  RotateCcw,
  ScrollText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BUILTIN_CHAT_MODES,
  DEFAULT_CHAT_STYLE_PREFS,
  getEffectiveChatModes,
  isBuiltinChatModeId,
} from '../../engine/mapChatContext';
import type {
  ChatModeDefinition,
  ChatModeIconHint,
  ChatStylePrefs,
} from '../../engine/types';

export interface ChatPromptsManagerViewProps {
  activeModeId: string;
  customModes: ChatModeDefinition[];
  customInstructions: string;
  stylePrefs?: Partial<ChatStylePrefs>;
  compiledSystemPrompt: string;
  onSelectMode: (modeId: string) => void;
  onUpdateCustomInstructions: (text: string) => void;
  onUpdateStylePrefs: (patch: Partial<ChatStylePrefs>) => void;
  onUpsertMode: (mode: ChatModeDefinition) => void;
  onDeleteOrResetMode: (modeId: string) => void;
}

const ICON_OPTIONS: Array<{ id: ChatModeIconHint; label: string }> = [
  { id: 'coffee', label: 'Casual' },
  { id: 'radio', label: 'Report' },
  { id: 'feather', label: 'Story' },
  { id: 'scroll', label: 'Archive' },
  { id: 'compass', label: 'Builder' },
  { id: 'sparkles', label: 'Spark' },
  { id: 'message', label: 'Talk' },
];

const QUICK_INSTRUCTION_CHIPS: Array<{ label: string; snippet: string }> = [
  {
    label: '+ Casual & brief',
    snippet: 'Keep replies conversational, relaxed, and brief (1-3 short paragraphs).',
  },
  {
    label: '+ No bullet walls',
    snippet: 'Write in natural prose paragraphs rather than bulleted templates unless I ask for a list.',
  },
  {
    label: '+ Hard military realism',
    snippet: 'Be unsentimental about supply tonnage, rail gauge bottlenecks, weather attrition, and fog of war.',
  },
  {
    label: '+ Ask me sharp follow-ups',
    snippet: 'End with one intriguing question or angle to help me flesh out the world further.',
  },
];

export function renderChatModeIcon(iconHint: ChatModeIconHint | string, className = 'h-3.5 w-3.5') {
  switch (iconHint) {
    case 'coffee':
      return <Coffee className={className} />;
    case 'radio':
      return <Radio className={className} />;
    case 'feather':
      return <Feather className={className} />;
    case 'scroll':
      return <ScrollText className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <MessageSquare className={className} />;
  }
}

export const ChatPromptsManagerView: React.FC<ChatPromptsManagerViewProps> = ({
  activeModeId,
  customModes,
  customInstructions,
  stylePrefs,
  compiledSystemPrompt,
  onSelectMode,
  onUpdateCustomInstructions,
  onUpdateStylePrefs,
  onUpsertMode,
  onDeleteOrResetMode,
}) => {
  const effectiveModes = useMemo(() => getEffectiveChatModes(customModes), [customModes]);
  const overriddenBuiltinIds = useMemo(
    () => new Set(customModes.filter((m) => isBuiltinChatModeId(m.id)).map((m) => m.id)),
    [customModes]
  );

  const prefs: ChatStylePrefs = {
    ...DEFAULT_CHAT_STYLE_PREFS,
    ...(stylePrefs || {}),
  };

  const [editingMode, setEditingMode] = useState<ChatModeDefinition | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [showCompiledPrompt, setShowCompiledPrompt] = useState(false);

  const startCreateMode = () => {
    setCreatingNew(true);
    setEditingMode({
      id: '',
      label: '',
      shortLabel: '',
      description: '',
      tone: 'Custom tone',
      iconHint: 'sparkles',
      placeholderHint: 'Ask anything in this mode…',
      defaultLibraryCategory: 'note',
      instructions: '',
      allowMapPatchesDefault: false,
      custom: true,
    });
  };

  const handleSaveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMode) return;
    if (!editingMode.label.trim() || !editingMode.instructions.trim()) return;
    const savedId =
      editingMode.id ||
      `mode_${editingMode.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')}_${Date.now().toString(36).slice(-4)}`;
    onUpsertMode({
      ...editingMode,
      id: savedId,
      label: editingMode.label.trim(),
      shortLabel: (editingMode.shortLabel || editingMode.label).trim().slice(0, 18),
      description: editingMode.description.trim() || 'Custom chat mode',
      instructions: editingMode.instructions.trim(),
      custom: !isBuiltinChatModeId(savedId),
    });
    onSelectMode(savedId);
    setEditingMode(null);
    setCreatingNew(false);
  };

  const appendQuickInstruction = (snippet: string) => {
    const curr = (customInstructions || '').trim();
    if (curr.toLowerCase().includes(snippet.toLowerCase())) return;
    onUpdateCustomInstructions(curr ? `${curr}\n${snippet}` : snippet);
  };

  return (
    <div className="space-y-3 text-xs">
      {/* 1. Response Style & Openness Controls */}
      <div className="rounded-xl border border-[#2c2f33]/12 bg-white/80 p-2.5 dark:border-slate-700/80 dark:bg-slate-900/75">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#6e542a] dark:text-[#e6c580]">
            Response Style (Applies Everywhere)
          </span>
          <span className="text-[10px] text-[#6c7074] dark:text-slate-400">
            Map · Hub · Voice
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#2c2f33] dark:text-slate-200">
              Length
            </span>
            <div className="flex items-center gap-1 rounded-lg bg-[#2c2f33]/6 p-0.5 dark:bg-white/8">
              {(['concise', 'balanced', 'deep'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onUpdateStylePrefs({ verbosity: v })}
                  className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold capitalize transition-colors ${
                    prefs.verbosity === v
                      ? 'bg-[#2c2f33] text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                      : 'text-[#5f6367] hover:text-[#232629] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-[#2c2f33] dark:text-slate-200">
            <span>
              <strong>Freeform mode</strong>{' '}
              <span className="text-[10px] text-[#6c7074] dark:text-slate-400">
                (avoid rigid headers &amp; canned lists)
              </span>
            </span>
            <input
              type="checkbox"
              checked={prefs.freeform}
              onChange={(e) => onUpdateStylePrefs({ freeform: e.target.checked })}
              className="h-3.5 w-3.5 accent-emerald-600"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-[#2c2f33] dark:text-slate-200">
            <span>
              <strong>Include world grounding rules</strong>{' '}
              <span className="text-[10px] text-[#6c7074] dark:text-slate-400">
                (distances, canon &amp; supply realism)
              </span>
            </span>
            <input
              type="checkbox"
              checked={prefs.includeGroundRules}
              onChange={(e) => onUpdateStylePrefs({ includeGroundRules: e.target.checked })}
              className="h-3.5 w-3.5 accent-emerald-600"
            />
          </label>
        </div>
      </div>

      {/* 2. Global Custom Instructions */}
      <div className="rounded-xl border border-[#2c2f33]/12 bg-white/80 p-2.5 dark:border-slate-700/80 dark:bg-slate-900/75">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#6e542a] dark:text-[#e6c580]">
            Global Custom Instructions
          </span>
          {customInstructions.trim() && (
            <button
              type="button"
              onClick={() => onUpdateCustomInstructions('')}
              className="text-[10px] text-rose-700 hover:underline dark:text-rose-300"
            >
              Clear
            </button>
          )}
        </div>
        <textarea
          value={customInstructions}
          onChange={(e) => onUpdateCustomInstructions(e.target.value)}
          rows={3}
          placeholder="Tell the AI how you want it to talk across all modes — e.g. 'Talk casually like a friend, keep replies punchy, favor 1920s Balkan grit, never add bullet summaries'…"
          className="w-full resize-y rounded-lg border border-[#2c2f33]/16 bg-white/95 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#1f2326] placeholder:text-[#7b7f82] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-400"
        />
        <div className="mt-1.5 flex flex-wrap gap-1">
          {QUICK_INSTRUCTION_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => appendQuickInstruction(chip.snippet)}
              className="rounded-md border border-[#2c2f33]/12 bg-[#f6f1e6]/80 px-1.5 py-0.5 text-[10px] font-medium text-[#4a4f54] hover:border-[#8c7042]/45 hover:text-[#232629] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-white"
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. Open Chat Modes Library (Edit any built-in OR create custom modes) */}
      <div className="rounded-xl border border-[#2c2f33]/12 bg-white/80 p-2.5 dark:border-slate-700/80 dark:bg-slate-900/75">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#6e542a] dark:text-[#e6c580]">
              Chat Modes ({effectiveModes.length})
            </span>
            <p className="text-[10px] text-[#6c7074] dark:text-slate-400">
              Inspect, rewrite, or add your own custom conversation modes.
            </p>
          </div>
          <button
            type="button"
            onClick={startCreateMode}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
          >
            <Plus className="h-3 w-3" />
            <span>New Mode</span>
          </button>
        </div>

        {/* Inline Mode Editor Form */}
        {editingMode && (
          <form
            onSubmit={handleSaveEditor}
            className="mb-2.5 space-y-2 rounded-xl border border-[#8c7042]/40 bg-[#faf4e8]/90 p-2.5 dark:border-[#c9b07d]/40 dark:bg-slate-950/90"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#6e542a] dark:text-[#e6c580]">
                {creatingNew ? 'Create Custom Chat Mode' : `Edit Mode: ${editingMode.label}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingMode(null);
                  setCreatingNew(false);
                }}
                className="text-[10px] text-[#6c7074] hover:text-[#232629] dark:text-slate-400 dark:hover:text-white"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="block">
                <span className="text-[10px] font-semibold text-[#5a5f64] dark:text-slate-400">
                  Mode Name
                </span>
                <input
                  type="text"
                  required
                  value={editingMode.label}
                  onChange={(e) =>
                    setEditingMode((m) => (m ? { ...m, label: e.target.value } : m))
                  }
                  placeholder="e.g. Diplomatic Cable"
                  className="mt-0.5 w-full rounded-lg border border-[#2c2f33]/16 bg-white px-2 py-1 text-[11px] text-[#1f2326] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold text-[#5a5f64] dark:text-slate-400">
                  Tab Pill Label
                </span>
                <input
                  type="text"
                  value={editingMode.shortLabel}
                  onChange={(e) =>
                    setEditingMode((m) => (m ? { ...m, shortLabel: e.target.value } : m))
                  }
                  placeholder="e.g. Diplomat"
                  className="mt-0.5 w-full rounded-lg border border-[#2c2f33]/16 bg-white px-2 py-1 text-[11px] text-[#1f2326] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="block">
                <span className="text-[10px] font-semibold text-[#5a5f64] dark:text-slate-400">
                  Tone / Vibe
                </span>
                <input
                  type="text"
                  value={editingMode.tone}
                  onChange={(e) =>
                    setEditingMode((m) => (m ? { ...m, tone: e.target.value } : m))
                  }
                  placeholder="e.g. Dry, wry, gossipy"
                  className="mt-0.5 w-full rounded-lg border border-[#2c2f33]/16 bg-white px-2 py-1 text-[11px] text-[#1f2326] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold text-[#5a5f64] dark:text-slate-400">
                  Icon
                </span>
                <select
                  value={editingMode.iconHint}
                  onChange={(e) =>
                    setEditingMode((m) =>
                      m ? { ...m, iconHint: e.target.value as ChatModeIconHint } : m
                    )
                  }
                  className="mt-0.5 w-full rounded-lg border border-[#2c2f33]/16 bg-white px-2 py-1 text-[11px] text-[#1f2326] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {ICON_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-[10px] font-semibold text-[#5a5f64] dark:text-slate-400">
                Mode Instructions (exact prompt sent to AI)
              </span>
              <textarea
                required
                rows={4}
                value={editingMode.instructions}
                onChange={(e) =>
                  setEditingMode((m) => (m ? { ...m, instructions: e.target.value } : m))
                }
                placeholder="Describe exactly how the AI should behave, sound, and structure replies in this mode…"
                className="mt-0.5 w-full resize-y rounded-lg border border-[#2c2f33]/16 bg-white px-2 py-1.5 font-mono text-[10.5px] leading-relaxed text-[#1f2326] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-2 text-[10.5px] text-[#2c2f33] dark:text-slate-200">
              <span>Allow approval-gated map patches by default in this mode</span>
              <input
                type="checkbox"
                checked={Boolean(editingMode.allowMapPatchesDefault)}
                onChange={(e) =>
                  setEditingMode((m) =>
                    m ? { ...m, allowMapPatchesDefault: e.target.checked } : m
                  )
                }
                className="h-3.5 w-3.5 accent-emerald-600"
              />
            </label>

            <div className="flex items-center justify-end gap-1.5 pt-1">
              {!creatingNew && isBuiltinChatModeId(editingMode.id) && (
                <button
                  type="button"
                  onClick={() => {
                    const orig = BUILTIN_CHAT_MODES.find((b) => b.id === editingMode.id);
                    if (orig) setEditingMode({ ...orig });
                  }}
                  className="rounded-lg border border-[#2c2f33]/16 px-2 py-1 text-[10.5px] font-medium text-[#5f6367] hover:bg-black/5 dark:border-slate-700 dark:text-slate-300"
                >
                  Load Built-In Default
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#3d4147] dark:bg-[#c9b07d] dark:text-[#11161d]"
              >
                <Check className="h-3 w-3" />
                <span>Save Mode</span>
              </button>
            </div>
          </form>
        )}

        {/* Mode Cards List */}
        <div className="space-y-1.5">
          {effectiveModes.map((m) => {
            const isActive = m.id === activeModeId;
            const isOverridden = overriddenBuiltinIds.has(m.id);
            return (
              <div
                key={m.id}
                className={`rounded-xl border p-2 transition-colors ${
                  isActive
                    ? 'border-[#8c7042]/55 bg-[#faf4e8]/90 dark:border-[#c9b07d]/50 dark:bg-[#231f17]/80'
                    : 'border-[#2c2f33]/10 bg-[#fbf9f4]/60 hover:border-[#2c2f33]/25 dark:border-slate-800 dark:bg-slate-950/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectMode(m.id)}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#8c7042]/14 text-[#6e542a] dark:bg-[#c9b07d]/18 dark:text-[#e6c580]">
                      {renderChatModeIcon(m.iconHint, 'h-3.5 w-3.5')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#1f2326] dark:text-slate-100">
                          {m.label}
                        </span>
                        {isActive && (
                          <span className="rounded bg-emerald-600/15 px-1.5 py-0.2 text-[9.5px] font-bold text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200">
                            ACTIVE
                          </span>
                        )}
                        {m.custom && (
                          <span className="rounded bg-violet-600/15 px-1.5 py-0.2 text-[9.5px] font-bold text-violet-800 dark:bg-violet-400/20 dark:text-violet-200">
                            CUSTOM
                          </span>
                        )}
                        {isOverridden && !m.custom && (
                          <span className="rounded bg-amber-600/15 px-1.5 py-0.2 text-[9.5px] font-bold text-amber-800 dark:bg-amber-400/20 dark:text-amber-200">
                            EDITED
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-[#5f6367] dark:text-slate-400">
                        {m.description}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingNew(false);
                        setEditingMode({ ...m });
                      }}
                      title="Inspect & edit this mode's prompt"
                      className="rounded-lg p-1 text-[#5f6367] hover:bg-black/8 hover:text-[#1f2326] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    {m.custom ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteOrResetMode(m.id);
                          if (isActive) onSelectMode('casual');
                        }}
                        title="Delete custom mode"
                        className="rounded-lg p-1 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ) : isOverridden ? (
                      <button
                        type="button"
                        onClick={() => onDeleteOrResetMode(m.id)}
                        title="Reset built-in mode to default"
                        className="rounded-lg p-1 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Transparent Live Compiled System Prompt Preview */}
      <div className="rounded-xl border border-[#2c2f33]/12 bg-white/80 dark:border-slate-700/80 dark:bg-slate-900/75">
        <button
          type="button"
          onClick={() => setShowCompiledPrompt((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-[11px] font-semibold text-[#2c2f33] dark:text-slate-200"
        >
          <span className="inline-flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#e6c580]" />
            <span>Inspect Exact Active System Instructions</span>
          </span>
          {showCompiledPrompt ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>
        {showCompiledPrompt && (
          <pre className="max-h-56 overflow-auto border-t border-[#2c2f33]/10 bg-[#f6f1e6]/70 p-2.5 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-[#2c2f33] dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-200">
            {compiledSystemPrompt}
          </pre>
        )}
      </div>
    </div>
  );
};
