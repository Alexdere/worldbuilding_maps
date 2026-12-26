import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Bookmark,
  BookOpen,
  BookPlus,
  Brain,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  GripHorizontal,
  History,
  KeyRound,
  Lightbulb,
  Lock,
  MapPin,
  Maximize2,
  Minimize2,
  Network,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { BUILTIN_LIBRARY_DOCS } from '../../data/libraryDocs';
import {
  buildOfflineCoAuthorPatch,
  exportEntityToJson,
  extractPatchBlocksFromMarkdown,
  type ChatPatchOp,
  type PinnedChatEntity,
} from '../../engine/chatPatchEngine';
import {
  createMemoryExpiryIso,
  distillMemoriesFromThread,
  exportThreadToMarkdown,
  importExternalKnowledge,
  isMemoryExpired,
  MEMORY_KIND_META,
  MEMORY_LIFECYCLE_META,
  sweepExpiredMemories,
} from '../../engine/knowledgeIO';
import {
  buildMapChatContext,
  buildModeStarterPrompts,
  extractTitleAndExcerptFromMarkdown,
  formatTalkAsText,
  generateOfflineStoryDeskDraft,
  getEffectiveChatModes,
  IN_UNIVERSE_VOICE_META,
  loadSavedTalks,
  normalizeChatModeId,
  normalizeSeason,
  resolveChatMode,
  saveSavedTalks,
  talkToThreadRecord,
  threadRecordToTalk,
  type ChatPinnedDocContext,
  type ChatSelectedEntityContext,
  type InUniverseVoice,
  type MapChatMessage,
  type SavedMapTalk,
} from '../../engine/mapChatContext';
import type {
  AtlasCommand,
  ChatModeDefinition,
  ChatStylePrefs,
  ChatThreadRecord,
  FactionId,
  LibraryDocCategory,
  LibraryDocument,
  LineCategory,
  LonLat,
  ManifestRecipe,
  MemoryKind,
  MemoryLifecycle,
  NodeCategory,
  UnitType,
  WorldMemoryEntry,
  WorldState,
} from '../../engine/types';
import { useFloatingWindow } from '../../hooks/useFloatingWindow';
import { FloatingWindowHandles } from '../ui/FloatingWindowHandles';
import { ChatJsonInjectorView } from './ChatJsonInjectorView';
import { ChatPatchApprovalCard } from './ChatPatchApprovalCard';
import { ChatPromptsManagerView, renderChatModeIcon } from './ChatPromptsManagerView';
import type { ManifestGhost } from './SituationMapCanvas';

interface ChatStatus {
  configured: boolean;
  provider: string;
  model: string;
  passcodeRequired: boolean;
}

interface RawExtractedProposal {
  summary?: string;
  actionType?: 'PLACE_UNIT' | 'PLACE_NODE' | 'ADD_LINE' | 'NOTE_ONLY';
  name?: string;
  side?: FactionId;
  unitType?: UnitType;
  echelon?: string;
  strength?: string;
  nodeCategory?: NodeCategory;
  lineCategory?: LineCategory;
  lon?: number;
  lat?: number;
  pts?: LonLat[];
  notes?: string;
}

interface SessionKeyConfig {
  provider: '' | 'gemini' | 'claude' | 'openrouter';
  model: string;
  apiKey: string;
}

export type MapChatSelectedEntity = ChatSelectedEntityContext;

export interface MapChatPanelProps {
  open: boolean;
  world: WorldState;
  activeAgeId: string;
  anchor: LonLat | null;
  onChangeAnchor: (anchor: LonLat | null) => void;
  onFlyTo: (lon: number, lat: number, zoom?: number) => void;
  onStageProposal: (author: string, summary: string, command: AtlasCommand) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
  selectedEntity?: MapChatSelectedEntity | null;
  onSaveToLibrary?: (doc: {
    title: string;
    category: LibraryDocCategory;
    body: string;
    yearTag?: string;
    tags?: string[];
  }) => void;
  onStampStoryNode?: (payload: {
    name: string;
    lon: number;
    lat: number;
    notes: string;
  }) => void;
  onAddTimelineEvent?: (payload: {
    year: number;
    season: 'spring' | 'summer' | 'autumn' | 'winter';
    title: string;
    description: string;
    lon?: number;
    lat?: number;
  }) => void;
  chatThreads?: ChatThreadRecord[];
  memoryEntries?: WorldMemoryEntry[];
  onUpsertChatThread?: (thread: ChatThreadRecord) => void;
  onDeleteChatThread?: (id: string) => void;
  onAddMemoryEntry?: (entry: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateMemoryEntry?: (id: string, patch: Partial<WorldMemoryEntry>) => void;
  onDeleteMemoryEntry?: (id: string) => void;
  onSweepExpiredMemories?: () => void;
  onImportKnowledgeBundle?: (bundle: {
    docs: Omit<LibraryDocument, 'id' | 'updatedAt'>[];
    threads: ChatThreadRecord[];
    memories: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[];
  }) => void;
  resumeThreadId?: string | null;
  onConsumedResumeThread?: () => void;
  /** Atomically apply approved AI or manual JSON patches with blooms + undo checkpoint */
  onApplyCommandBatch?: (
    items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
    sourceLabel: string,
    opts?: { source?: 'ai' | 'manual'; faction?: FactionId }
  ) => void;
  onForkWhatIf?: (
    items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
    branchTitle: string,
    opts?: { source?: 'ai' | 'manual'; faction?: FactionId }
  ) => void;
  onUndo?: () => void;
  onPreviewGhosts?: (ghosts: ManifestGhost[]) => void;
  onWidthChange?: (widthPx: number) => void;
  /** Entities sent from a map box/lasso selection to pin as JSON context */
  incomingPinBatch?: PinnedChatEntity[] | null;
  onConsumedIncomingPinBatch?: () => void;
  /** Open custom instructions, style preferences & user-editable chat modes */
  onUpdateChatCustomInstructions?: (text: string) => void;
  onUpdateChatStylePrefs?: (patch: Partial<ChatStylePrefs>) => void;
  onUpsertCustomChatMode?: (mode: ChatModeDefinition) => void;
  onDeleteOrResetCustomChatMode?: (modeId: string) => void;
}

const SESSION_KEY_STORAGE = 'atlas_map_chat_session_v1';

const VALID_UNIT_TYPES = new Set<UnitType>([
  'inf',
  'mech',
  'arty',
  'rocket',
  'hq',
  'garrison',
  'marine',
  'air',
  'naval',
  'tribe',
  'guerrilla',
  'pirate',
  'gang',
]);

const VALID_NODE_CATS = new Set<NodeCategory>([
  'place',
  'base',
  'fort',
  'airfield',
  'industry',
  'oil',
  'depot',
  'crossing',
  'story',
  'pin',
]);

const VALID_LINE_CATS = new Set<LineCategory>([
  'front',
  'axis',
  'supply',
  'border',
  'rail',
  'route',
]);

const RADIUS_OPTIONS = [100, 200, 250, 400, 600, 800];

const IN_UNIVERSE_VOICES: InUniverseVoice[] = [
  'compact_command',
  'turkish_staff',
  'correspondent',
  'syndicate_broker',
  'fourth_archive',
];

function loadSessionKeyConfig(): SessionKeyConfig {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY_STORAGE);
    if (!raw) return { provider: '', model: '', apiKey: '' };
    const parsed = JSON.parse(raw) as Partial<SessionKeyConfig>;
    const provider =
      parsed.provider === 'gemini' || parsed.provider === 'claude' || parsed.provider === 'openrouter'
        ? parsed.provider
        : '';
    return {
      provider,
      model: typeof parsed.model === 'string' ? parsed.model : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { provider: '', model: '', apiKey: '' };
  }
}

function saveSessionKeyConfig(cfg: SessionKeyConfig): void {
  try {
    if (!cfg.apiKey.trim() && !cfg.model.trim() && !cfg.provider) {
      window.sessionStorage.removeItem(SESSION_KEY_STORAGE);
    } else {
      window.sessionStorage.setItem(SESSION_KEY_STORAGE, JSON.stringify(cfg));
    }
  } catch {
    // ignore storage errors
  }
}

function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function buildCommandFromExtracted(
  item: RawExtractedProposal,
  fallbackAnchor: LonLat,
  noteSuffix: string
): AtlasCommand | null {
  const name = (item.name || item.summary || 'Proposed item').trim();
  const lon = typeof item.lon === 'number' && Number.isFinite(item.lon) ? item.lon : fallbackAnchor[0];
  const lat = typeof item.lat === 'number' && Number.isFinite(item.lat) ? item.lat : fallbackAnchor[1];
  const side: FactionId = item.side || 'other';
  const notes = [item.notes?.trim(), noteSuffix].filter(Boolean).join('\n\n');

  if (item.actionType === 'PLACE_UNIT') {
    const unitType: UnitType = item.unitType && VALID_UNIT_TYPES.has(item.unitType) ? item.unitType : 'inf';
    return {
      type: 'PLACE_UNIT',
      payload: {
        side,
        type: unitType,
        echelon: item.echelon || 'XX',
        label: name,
        lon,
        lat,
        strength: item.strength,
        notes,
        reviewStatus: 'unsure',
        reviewBy: 'co-author',
        reviewNote: noteSuffix,
      },
    };
  }

  if (item.actionType === 'PLACE_NODE') {
    const category: NodeCategory =
      item.nodeCategory && VALID_NODE_CATS.has(item.nodeCategory) ? item.nodeCategory : 'pin';
    return {
      type: 'PLACE_NODE',
      payload: {
        category,
        name,
        lon,
        lat,
        faction: side,
        notes,
        reviewStatus: 'unsure',
        reviewBy: 'co-author',
        reviewNote: noteSuffix,
      },
    };
  }

  if (item.actionType === 'ADD_LINE') {
    const category: LineCategory =
      item.lineCategory && VALID_LINE_CATS.has(item.lineCategory) ? item.lineCategory : 'supply';
    const validPts = Array.isArray(item.pts)
      ? item.pts.filter(
          (p): p is LonLat =>
            Array.isArray(p) &&
            p.length === 2 &&
            typeof p[0] === 'number' &&
            typeof p[1] === 'number' &&
            Number.isFinite(p[0]) &&
            Number.isFinite(p[1])
        )
      : [];
    if (validPts.length < 2) return null;
    return {
      type: 'ADD_LINE',
      payload: {
        category,
        label: name,
        pts: validPts,
        side,
        notes,
        reviewStatus: 'unsure',
        reviewBy: 'co-author',
        reviewNote: noteSuffix,
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Safe Pure-React Markdown Renderer for Chat Replies (Zero Raw HTML Injection)
// ---------------------------------------------------------------------------

function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\(P\)|\(C\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      parts.push(
        <strong
          key={`${keyPrefix}-b-${idx++}`}
          className="font-semibold text-stone-950 dark:text-slate-50"
        >
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      parts.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic text-stone-800 dark:text-slate-200">
          {tok.slice(1, -1)}
        </em>
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded border border-stone-900/10 bg-stone-200/75 px-1 py-0.5 font-mono-num text-[11px] text-stone-900 dark:border-slate-300/15 dark:bg-[#111720] dark:text-sky-200"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok === '(P)') {
      parts.push(
        <span
          key={`${keyPrefix}-p-${idx++}`}
          title="Older project files (mixed authorship)"
          className="mx-0.5 inline-block rounded border border-teal-800/30 bg-teal-900/10 px-1 font-mono-num text-[10px] font-semibold text-teal-900 dark:border-sky-300/35 dark:bg-sky-400/15 dark:text-sky-200"
        >
          P
        </span>
      );
    } else if (tok === '(C)') {
      parts.push(
        <span
          key={`${keyPrefix}-cl-${idx++}`}
          title="Co-author addition (unconfirmed)"
          className="mx-0.5 inline-block rounded border border-amber-800/35 bg-amber-600/15 px-1 font-mono-num text-[10px] font-semibold text-amber-900 dark:border-[#c9b07d]/45 dark:bg-[#c9b07d]/20 dark:text-[#ecd8ac]"
        >
          C
        </span>
      );
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

const ChatMarkdown: React.FC<{ content: string; editorialSerif?: boolean }> = React.memo(
  ({ content, editorialSerif = false }) => {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    const blocks: React.ReactNode[] = [];
    let i = 0;

    const proseTextClass = editorialSerif
      ? 'font-display text-[13.5px] leading-[1.72] text-stone-800 dark:text-slate-200'
      : 'text-[12.5px] leading-[1.64] text-stone-800 dark:text-slate-200';

    while (i < lines.length) {
      const line = lines[i].trimEnd();
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code block
      if (trimmed.startsWith('```')) {
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        blocks.push(
          <pre
            key={`pre-${i}`}
            className="my-2 overflow-x-auto rounded-lg border border-stone-900/12 bg-stone-200/60 p-2.5 font-mono-num text-[11px] leading-relaxed text-stone-900 dark:border-slate-300/14 dark:bg-[#111720] dark:text-slate-200"
          >
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        blocks.push(
          <hr key={`hr-${i}`} className="my-3 border-stone-900/12 dark:border-slate-300/14" />
        );
        i++;
        continue;
      }

      // Headings
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        if (level === 1) {
          blocks.push(
            <h1
              key={`h1-${i}`}
              className="mb-2 mt-1 font-display text-[17px] font-semibold leading-snug text-stone-950 dark:text-slate-50"
            >
              {renderInlineMarkdown(text, `h1-${i}`)}
            </h1>
          );
        } else if (level === 2) {
          blocks.push(
            <h2
              key={`h2-${i}`}
              className="mb-1.5 mt-3 first:mt-0 border-b border-stone-900/10 pb-1 font-display text-[15.5px] font-semibold leading-snug text-stone-950 dark:border-slate-300/14 dark:text-slate-50"
            >
              {renderInlineMarkdown(text, `h2-${i}`)}
            </h2>
          );
        } else if (level === 3) {
          blocks.push(
            <h3
              key={`h3-${i}`}
              className="mb-1 mt-2.5 first:mt-0 text-[12px] font-bold tracking-wide uppercase text-amber-900 dark:text-[#dcc696]"
            >
              {renderInlineMarkdown(text, `h3-${i}`)}
            </h3>
          );
        } else {
          blocks.push(
            <h4
              key={`h4-${i}`}
              className="mb-1 mt-2 text-[12px] font-semibold text-stone-900 dark:text-slate-100"
            >
              {renderInlineMarkdown(text, `h4-${i}`)}
            </h4>
          );
        }
        i++;
        continue;
      }

      // Blockquote (supports consecutive lines)
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        const startIdx = i;
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        blocks.push(
          <blockquote
            key={`bq-${startIdx}`}
            className="my-2 rounded-r-lg border-l-2 border-amber-700/65 bg-amber-900/6 px-3 py-1.5 text-[11.5px] leading-relaxed text-stone-800 dark:border-[#c9b07d]/75 dark:bg-[#c9b07d]/10 dark:text-slate-200"
          >
            {quoteLines.map((ql, qi) =>
              ql ? (
                <div key={`bq-${startIdx}-${qi}`} className={qi > 0 ? 'mt-1' : ''}>
                  {renderInlineMarkdown(ql, `bq-${startIdx}-${qi}`)}
                </div>
              ) : (
                <div key={`bq-${startIdx}-${qi}`} className="h-1.5" />
              )
            )}
          </blockquote>
        );
        continue;
      }

      // Unordered list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items: string[] = [];
        const startIdx = i;
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i++;
        }
        blocks.push(
          <ul
            key={`ul-${startIdx}`}
            className={`my-1.5 list-disc space-y-1 pl-4 ${proseTextClass}`}
          >
            {items.map((item, idx) => (
              <li key={`ul-${startIdx}-${idx}`} className="marker:text-amber-800/70 dark:marker:text-[#c9b07d]/80">
                {renderInlineMarkdown(item, `ul-${startIdx}-${idx}`)}
              </li>
            ))}
          </ul>
        );
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        const startIdx = i;
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        blocks.push(
          <ol
            key={`ol-${startIdx}`}
            className={`my-1.5 list-decimal space-y-1.5 pl-4 ${proseTextClass}`}
          >
            {items.map((item, idx) => (
              <li
                key={`ol-${startIdx}-${idx}`}
                className="marker:font-mono-num marker:text-[11px] marker:font-semibold marker:text-amber-800/80 dark:marker:text-[#c9b07d]"
              >
                {renderInlineMarkdown(item, `ol-${startIdx}-${idx}`)}
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // Regular paragraph (group contiguous plain lines)
      const paraLines: string[] = [];
      const startIdx = i;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (
          !cur ||
          cur.startsWith('```') ||
          cur.startsWith('>') ||
          /^(#{1,4})\s+/.test(cur) ||
          /^[-*•]\s+/.test(cur) ||
          /^\d+\.\s+/.test(cur) ||
          /^(-{3,}|\*{3,}|_{3,})$/.test(cur)
        ) {
          break;
        }
        paraLines.push(cur);
        i++;
      }
      blocks.push(
        <p key={`p-${startIdx}`} className={`my-2 first:mt-0 last:mb-0 ${proseTextClass}`}>
          {renderInlineMarkdown(paraLines.join(' '), `p-${startIdx}`)}
        </p>
      );
    }

    return <div className="space-y-0.5 break-words">{blocks}</div>;
  }
);
ChatMarkdown.displayName = 'ChatMarkdown';

export const MapChatPanel: React.FC<MapChatPanelProps> = ({
  open,
  world,
  activeAgeId,
  anchor,
  onChangeAnchor,
  onFlyTo,
  onStageProposal,
  onNotify,
  onClose,
  selectedEntity = null,
  onSaveToLibrary,
  onStampStoryNode,
  onAddTimelineEvent,
  chatThreads,
  memoryEntries,
  onUpsertChatThread,
  onDeleteChatThread,
  onAddMemoryEntry,
  onUpdateMemoryEntry,
  onDeleteMemoryEntry,
  onSweepExpiredMemories,
  onImportKnowledgeBundle,
  resumeThreadId = null,
  onConsumedResumeThread,
  onApplyCommandBatch,
  onForkWhatIf,
  onUndo,
  onPreviewGhosts,
  onWidthChange,
  incomingPinBatch = null,
  onConsumedIncomingPinBatch,
  onUpdateChatCustomInstructions,
  onUpdateChatStylePrefs,
  onUpsertCustomChatMode,
  onDeleteOrResetCustomChatMode,
}) => {
  const activeAge = useMemo(
    () => world.ages.find((a) => a.id === activeAgeId && a.id !== 'age-guide') || null,
    [world.ages, activeAgeId]
  );

  const activeAgeYear = activeAge?.meta?.year ?? 142;

  // Unified movable, resizable, minimizable floating window
  const chatWin = useFloatingWindow({
    id: 'map-chat',
    defaultAnchor: 'top-right',
    defaultWidth: 472,
    defaultHeight: 'fill',
    minWidth: 340,
    maxWidth: 1120,
    minHeight: 300,
    topOffset: 64,
    bottomOffset: 16,
    rightOffset: 12,
    baseZIndex: 35,
  });

  const expanded = chatWin.rect.width >= 640;
  const [mode, setMode] = useState<string>('casual');
  const [voice, setVoice] = useState<InUniverseVoice>('compact_command');
  const [editorialSerif, setEditorialSerif] = useState(true);
  const [allowMapPatches, setAllowMapPatches] = useState(true);
  const [pinnedJsonEntities, setPinnedJsonEntities] = useState<PinnedChatEntity[]>([]);

  const effectiveModes = useMemo(
    () => getEffectiveChatModes(world.customChatModes),
    [world.customChatModes]
  );
  const currentModeMeta = useMemo(
    () => resolveChatMode(mode, world.customChatModes),
    [mode, world.customChatModes]
  );

  // Keep active mode valid if a custom mode gets deleted
  useEffect(() => {
    if (!effectiveModes.some((m) => m.id === mode)) {
      setMode('casual');
    }
  }, [effectiveModes, mode]);

  // Consume lasso/sector batch sent from the map into pinned JSON context
  useEffect(() => {
    if (!open || !incomingPinBatch || incomingPinBatch.length === 0) return;
    setPinnedJsonEntities((prev) => {
      const merged = [...prev];
      for (const item of incomingPinBatch) {
        if (!merged.some((x) => x.kind === item.kind && x.id === item.id)) {
          merged.push(item);
        }
      }
      return merged.slice(-8);
    });
    setAllowMapPatches(true);
    setViewTab('chat');
    chatWin.setMinimized(false);
    onConsumedIncomingPinBatch?.();
  }, [open, incomingPinBatch, onConsumedIncomingPinBatch, chatWin.setMinimized]);

  // Notify parent of panel width so sibling docks (like LivingWorldDock) avoid overlap
  useEffect(() => {
    if (!open) return;
    onWidthChange?.(chatWin.minimized ? 0 : chatWin.rect.width);
  }, [open, chatWin.minimized, chatWin.rect.width, onWidthChange]);

  const cyclePanelWidthPreset = useCallback(() => {
    const maxW = typeof window !== 'undefined' ? Math.max(420, window.innerWidth - 28) : 960;
    const nextW =
      chatWin.rect.width < 560
        ? Math.min(720, maxW)
        : chatWin.rect.width < 840
          ? Math.min(960, maxW)
          : 448;
    chatWin.setWidth(nextW);
  }, [chatWin]);

  const handleTogglePinJsonEntity = useCallback((ent: PinnedChatEntity) => {
    setPinnedJsonEntities((prev) => {
      const exists = prev.some((p) => p.kind === ent.kind && p.id === ent.id);
      if (exists) return prev.filter((p) => !(p.kind === ent.kind && p.id === ent.id));
      return [...prev.slice(-7), ent];
    });
  }, []);

  // Server & session AI config
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [passcode, setPasscode] = useState(''); // memory only, never persisted
  const [passcodeNeededPrompt, setPasscodeNeededPrompt] = useState(false);
  const [sessionCfg, setSessionCfg] = useState<SessionKeyConfig>(() => loadSessionKeyConfig());
  const [showApiKeyPlain, setShowApiKeyPlain] = useState(false);
  const [preferLocalDesk, setPreferLocalDesk] = useState(false);

  // Context Pins
  const [includeSelectedEntity, setIncludeSelectedEntity] = useState(true);
  const [includeStrategicTelemetry, setIncludeStrategicTelemetry] = useState(true);
  const [includeMemory, setIncludeMemory] = useState(true);
  const [pinnedDocId, setPinnedDocId] = useState<string>('');
  const [builtinDocBodies, setBuiltinDocBodies] = useState<Record<string, string>>({});
  const [loadingPinnedDoc, setLoadingPinnedDoc] = useState(false);

  // Saved talks, WorldState threads & Memory Vault drawer
  const [savedTalks, setSavedTalks] = useState<SavedMapTalk[]>(() => loadSavedTalks(world.id));
  const [localMemories, setLocalMemories] = useState<WorldMemoryEntry[]>([]);
  const [activeTalkId, setActiveTalkId] = useState<string | null>(null);
  const [activeBranchMeta, setActiveBranchMeta] = useState<{
    parentThreadId?: string;
    parentThreadTitle?: string;
    branchedFromMessageId?: string;
  } | null>(null);
  const [viewTab, setViewTab] = useState<'chat' | 'json' | 'prompts' | 'vault'>('chat');
  const [vaultSubTab, setVaultSubTab] = useState<'chats' | 'memories' | 'import'>('chats');
  const [confirmDeleteTalkId, setConfirmDeleteTalkId] = useState<string | null>(null);

  // Message inline editing state
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgDraft, setEditingMsgDraft] = useState('');

  // Drawer search, filter, create & import states
  const [chatSearch, setChatSearch] = useState('');
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryFilter, setMemoryFilter] = useState<'all_active' | MemoryLifecycle>('all_active');
  const [showNewMemoryForm, setShowNewMemoryForm] = useState(false);
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemBody, setNewMemBody] = useState('');
  const [newMemKind, setNewMemKind] = useState<MemoryKind>('canon_fact');
  const [newMemPreset, setNewMemPreset] = useState<'pinned' | 'active' | '7d' | '14d' | '30d'>('pinned');
  const [newMemScope, setNewMemScope] = useState<WorldMemoryEntry['scope']>('region');
  const [importDraftText, setImportDraftText] = useState('');
  const [importFileName, setImportFileName] = useState<string | undefined>(undefined);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const [targetYear, setTargetYear] = useState<number>(activeAgeYear);
  const [radiusKm, setRadiusKm] = useState<number>(250);
  const [messages, setMessages] = useState<MapChatMessage[]>([]);
  const [olderSummary, setOlderSummary] = useState<string>('');
  const [heldProposals, setHeldProposals] = useState<SavedMapTalk['heldProposals']>([]);

  // Drawers & interactive states
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [extractingMsgId, setExtractingMsgId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [showScopeDrawer, setShowScopeDrawer] = useState(false);
  const [scopeDrawerTab, setScopeDrawerTab] = useState<'scope' | 'key'>('scope');
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [showHeld, setShowHeld] = useState(false);
  const [showQuickPrompts, setShowQuickPrompts] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<Record<string, string>>({});

  const threadEndRef = useRef<HTMLDivElement>(null);
  const migratedWorldsRef = useRef<Set<string>>(new Set());

  const worldChatThreads = useMemo(
    () => chatThreads ?? world.chatThreads ?? [],
    [chatThreads, world.chatThreads]
  );

  const effectiveMemories: WorldMemoryEntry[] = useMemo(() => {
    if (memoryEntries) return memoryEntries;
    if (world.memoryEntries && onAddMemoryEntry) return world.memoryEntries;
    if (world.memoryEntries && world.memoryEntries.length > 0 && localMemories.length === 0) {
      return world.memoryEntries;
    }
    return localMemories.length > 0 ? localMemories : world.memoryEntries || [];
  }, [memoryEntries, world.memoryEntries, onAddMemoryEntry, localMemories]);

  // Seamlessly migrate legacy localStorage talks into WorldState.chatThreads on mount/world switch
  useEffect(() => {
    if (!onUpsertChatThread) return;
    if (migratedWorldsRef.current.has(world.id)) return;
    migratedWorldsRef.current.add(world.id);
    const legacyTalks = loadSavedTalks(world.id);
    if (legacyTalks.length === 0) return;
    const existingIds = new Set(worldChatThreads.map((t) => t.id));
    for (const talk of legacyTalks) {
      if (!existingIds.has(talk.id) && (talk.messages || []).length > 0) {
        onUpsertChatThread(talkToThreadRecord(talk));
      }
    }
  }, [world.id, onUpsertChatThread, worldChatThreads]);

  // Unified list of threads across WorldState.chatThreads & localStorage fallback
  const allThreads: ChatThreadRecord[] = useMemo(() => {
    const byId = new Map<string, ChatThreadRecord>();
    for (const t of worldChatThreads) {
      byId.set(t.id, t);
    }
    for (const talk of savedTalks) {
      if (!byId.has(talk.id)) {
        byId.set(talk.id, talkToThreadRecord(talk));
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
  }, [worldChatThreads, savedTalks]);

  const activeNonArchivedMemoryCount = useMemo(
    () => effectiveMemories.filter((m) => m.lifecycle !== 'archived' && !isMemoryExpired(m)).length,
    [effectiveMemories]
  );

  const expiredMemoryCount = useMemo(
    () => effectiveMemories.filter((m) => isMemoryExpired(m)).length,
    [effectiveMemories]
  );

  const importPreview = useMemo(
    () => (importDraftText.trim() ? importExternalKnowledge(importDraftText, importFileName) : null),
    [importDraftText, importFileName]
  );

  const flashActionFeedback = useCallback((key: string, label: string) => {
    setActionFeedback((prev) => ({ ...prev, [key]: label }));
    window.setTimeout(() => {
      setActionFeedback((prev) => {
        if (prev[key] !== label) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 2200);
  }, []);

  // Persist session-only API key config into sessionStorage (never localStorage)
  const updateSessionCfg = useCallback((patch: Partial<SessionKeyConfig>) => {
    setSessionCfg((prev) => {
      const next = { ...prev, ...patch };
      saveSessionKeyConfig(next);
      return next;
    });
  }, []);

  // Sync saved talks when world changes
  useEffect(() => {
    setSavedTalks(loadSavedTalks(world.id));
    setLocalMemories([]);
    setActiveTalkId(null);
    setMessages([]);
    setHeldProposals([]);
    setOlderSummary('');
    setPinnedDocId('');
  }, [world.id]);

  // Sync default year when opening a fresh talk
  useEffect(() => {
    if (open && !activeTalkId && messages.length === 0) {
      setTargetYear(activeAgeYear);
    }
  }, [open, activeTalkId, messages.length, activeAgeYear]);

  // Check server chat status when panel opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch('/api/chat/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ChatStatus | null) => {
        if (!cancelled && data) {
          setStatus(data);
          if (data.passcodeRequired && !passcode) {
            setPasscodeNeededPrompt(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus({
            configured: false,
            provider: 'local',
            model: 'story-desk',
            passcodeRequired: false,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, passcode]);

  // Lazy-fetch built-in library doc markdown when pinned
  useEffect(() => {
    if (!pinnedDocId) return;
    const isWorldDoc = (world.libraryDocs || []).some((d) => d.id === pinnedDocId);
    if (isWorldDoc) return;
    if (builtinDocBodies[pinnedDocId]) return;
    const builtin = BUILTIN_LIBRARY_DOCS.find((d) => d.id === pinnedDocId);
    if (!builtin) return;

    let cancelled = false;
    setLoadingPinnedDoc(true);
    fetch(builtin.url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((text) => {
        if (!cancelled) {
          setBuiltinDocBodies((prev) => ({ ...prev, [pinnedDocId]: text }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          onNotify(`Could not load "${builtin.title}" — using summary instead.`);
          setBuiltinDocBodies((prev) => ({ ...prev, [pinnedDocId]: builtin.summary }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPinnedDoc(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pinnedDocId, world.libraryDocs, builtinDocBodies, onNotify]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    if (open && viewTab === 'chat') {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending, open, viewTab]);

  const effectiveAnchor: LonLat = useMemo(() => anchor || [33.6, 46.15], [anchor]);

  const pinnedDoc: ChatPinnedDocContext | null = useMemo(() => {
    if (!pinnedDocId) return null;
    const userDoc = (world.libraryDocs || []).find((d) => d.id === pinnedDocId);
    if (userDoc) {
      return {
        id: userDoc.id,
        title: userDoc.title,
        category: userDoc.category,
        yearTag: userDoc.yearTag,
        body: userDoc.body,
      };
    }
    const builtin = BUILTIN_LIBRARY_DOCS.find((d) => d.id === pinnedDocId);
    if (builtin) {
      return {
        id: builtin.id,
        title: builtin.title,
        category: builtin.category,
        yearTag: builtin.yearTag,
        body: builtinDocBodies[builtin.id] || builtin.summary,
      };
    }
    return null;
  }, [pinnedDocId, world.libraryDocs, builtinDocBodies]);

  const pinnedJsonSnapshots = useMemo(() => {
    if (!activeAge || pinnedJsonEntities.length === 0) return [];
    const snaps: Array<{ kind: string; id: string; label: string; json: string }> = [];
    for (const pe of pinnedJsonEntities) {
      const json = exportEntityToJson(activeAge, pe.kind, pe.id);
      if (json) snaps.push({ kind: pe.kind, id: pe.id, label: pe.label, json });
    }
    return snaps;
  }, [activeAge, pinnedJsonEntities]);

  const chatCtx = useMemo(
    () =>
      buildMapChatContext({
        world,
        anchor: effectiveAnchor,
        targetYear,
        radiusKm,
        history: messages,
        olderSummary,
        activeAgeId,
        mode,
        voice,
        selectedEntity,
        includeSelectedEntity,
        pinnedDoc,
        includeStrategicTelemetry,
        memoryEntries: effectiveMemories,
        includeMemory,
        queryText: draft,
        allowMapPatches,
        pinnedJsonSnapshots,
      }),
    [
      world,
      effectiveAnchor,
      targetYear,
      radiusKm,
      messages,
      olderSummary,
      activeAgeId,
      mode,
      voice,
      selectedEntity,
      includeSelectedEntity,
      pinnedDoc,
      includeStrategicTelemetry,
      effectiveMemories,
      includeMemory,
      draft,
      allowMapPatches,
      pinnedJsonSnapshots,
    ]
  );

  const handleApprovePatchOps = useCallback(
    (ops: ChatPatchOp[], label: string, source: 'ai' | 'manual' = 'ai') => {
      const batch = ops
        .filter((o) => Boolean(o.command || (o.recipes && o.recipes.length)))
        .map((o) => ({ command: o.command, recipes: o.recipes }));
      if (!batch.length) {
        onNotify('No executable commands in this patch.');
        return;
      }
      if (onApplyCommandBatch) {
        onApplyCommandBatch(batch, label, { source });
      } else {
        for (const op of ops) {
          if (op.command) onStageProposal(source === 'ai' ? 'AI Chat' : 'JSON Inject', op.summary, op.command);
        }
      }
    },
    [onApplyCommandBatch, onStageProposal, onNotify]
  );

  const handleStagePatchOps = useCallback(
    (ops: ChatPatchOp[]) => {
      let count = 0;
      for (const op of ops) {
        if (op.command) {
          onStageProposal('AI Chat Patch', `[Y${targetYear}] ${op.summary}`, op.command);
          count++;
        }
      }
      if (count > 0) {
        onNotify(`Staged ${count} operation${count === 1 ? '' : 's'} into the Review Proposals Tray.`);
      } else {
        onNotify('Auto-site recipes execute directly via Approve & Inject.');
      }
    },
    [onStageProposal, targetYear, onNotify]
  );

  const injectedMemoryIdSet = useMemo(
    () => new Set(chatCtx.injectedMemories.map((m) => m.id)),
    [chatCtx.injectedMemories]
  );

  const starterPrompts = useMemo(
    () =>
      buildModeStarterPrompts({
        world,
        anchor: effectiveAnchor,
        targetYear,
        radiusKm,
        mode,
        voice,
        activeAgeId,
        selectedEntity: includeSelectedEntity ? selectedEntity : null,
      }),
    [world, effectiveAnchor, targetYear, radiusKm, mode, voice, activeAgeId, selectedEntity, includeSelectedEntity]
  );

  const hasSessionKey = sessionCfg.apiKey.trim().length > 0;
  const hasServerKey = Boolean(status?.configured);
  const hasLiveAi = hasSessionKey || hasServerKey;
  const usingOfflineDesk = !hasLiveAi || preferLocalDesk;

  const activeEngineLabel = useMemo(() => {
    if (usingOfflineDesk) return 'Grounded Story Desk · Local';
    if (hasSessionKey) {
      const prov = sessionCfg.provider || 'auto';
      const mod = sessionCfg.model.trim() || 'default';
      return `Session · ${prov} (${mod})`;
    }
    if (status?.configured) {
      return `${status.provider} · ${status.model}`;
    }
    return 'Connecting…';
  }, [usingOfflineDesk, hasSessionKey, sessionCfg.provider, sessionCfg.model, status]);

  const persistTalk = useCallback(
    (
      nextMessages: MapChatMessage[],
      nextHeld: SavedMapTalk['heldProposals'],
      overrideTalkId?: string | null,
      overrideMeta?: {
        title?: string;
        parentThreadId?: string;
        parentThreadTitle?: string;
        branchedFromMessageId?: string;
      }
    ) => {
      const id = overrideTalkId || activeTalkId || makeLocalId('talk');
      const existingThread = allThreads.find((t) => t.id === id);
      const firstUser = nextMessages.find((m) => m.role === 'user')?.text || '';
      const rawTitle =
        overrideMeta?.title ||
        existingThread?.title ||
        (firstUser
          ? firstUser.replace(/\s+/g, ' ').slice(0, 48) + (firstUser.length > 48 ? '…' : '')
          : `${chatCtx.placeName} · Y${targetYear}`);

      const parentThreadId =
        overrideMeta?.parentThreadId ??
        existingThread?.parentThreadId ??
        activeBranchMeta?.parentThreadId;
      const parentThreadTitle =
        overrideMeta?.parentThreadTitle ??
        existingThread?.parentThreadTitle ??
        activeBranchMeta?.parentThreadTitle;
      const branchedFromMessageId =
        overrideMeta?.branchedFromMessageId ??
        existingThread?.branchedFromMessageId ??
        activeBranchMeta?.branchedFromMessageId;

      const nowIso = new Date().toISOString();
      const talk: SavedMapTalk = {
        id,
        worldId: world.id,
        title: rawTitle,
        placeName: chatCtx.placeName,
        anchor: effectiveAnchor,
        targetYear,
        radiusKm,
        startingAgeId: chatCtx.resolved.startingAgeId,
        startingAgeName: chatCtx.resolved.startingAgeName,
        startingYear: chatCtx.resolved.startingYear,
        startingTurnLabel: chatCtx.resolved.startingTurnLabel || undefined,
        mode,
        voice: mode === 'in_universe' ? voice : undefined,
        messages: nextMessages,
        olderSummary: olderSummary || undefined,
        parentThreadId,
        parentThreadTitle,
        branchedFromMessageId,
        heldProposals: nextHeld,
        updatedAt: nowIso,
      };

      setActiveTalkId(id);
      if (onUpsertChatThread) {
        const threadRecord = talkToThreadRecord(talk);
        onUpsertChatThread({
          ...threadRecord,
          createdAt: existingThread?.createdAt || threadRecord.createdAt,
          pinnedDocId: pinnedDocId || existingThread?.pinnedDocId,
          importedFrom: existingThread?.importedFrom,
          tags: Array.from(
            new Set([
              ...(existingThread?.tags || []),
              mode,
              `y${targetYear}`,
            ])
          ),
        });
      }
      setSavedTalks((prev) => {
        const next = [talk, ...prev.filter((t) => t.id !== id)];
        saveSavedTalks(world.id, next);
        return next;
      });
    },
    [
      activeBranchMeta?.branchedFromMessageId,
      activeBranchMeta?.parentThreadId,
      activeBranchMeta?.parentThreadTitle,
      activeTalkId,
      allThreads,
      chatCtx.placeName,
      chatCtx.resolved.startingAgeId,
      chatCtx.resolved.startingAgeName,
      chatCtx.resolved.startingTurnLabel,
      chatCtx.resolved.startingYear,
      effectiveAnchor,
      mode,
      olderSummary,
      onUpsertChatThread,
      pinnedDocId,
      radiusKm,
      targetYear,
      voice,
      world.id,
    ]
  );

  const handleNewTalk = () => {
    setActiveTalkId(null);
    setActiveBranchMeta(null);
    setEditingMsgId(null);
    setEditingMsgDraft('');
    setMessages([]);
    setOlderSummary('');
    setHeldProposals([]);
    setTargetYear(activeAgeYear);
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setViewTab('chat');
  };

  const handleOpenThread = (thread: ChatThreadRecord) => {
    const legacyMatch = savedTalks.find((t) => t.id === thread.id);
    const talk = threadRecordToTalk(thread, world.id);
    setActiveTalkId(thread.id);
    setActiveBranchMeta(
      thread.parentThreadId || thread.parentThreadTitle
        ? {
            parentThreadId: thread.parentThreadId,
            parentThreadTitle: thread.parentThreadTitle,
            branchedFromMessageId: thread.branchedFromMessageId,
          }
        : null
    );
    setEditingMsgId(null);
    setEditingMsgDraft('');
    setMessages(talk.messages || []);
    setOlderSummary(talk.olderSummary || '');
    setHeldProposals(legacyMatch?.heldProposals || []);
    setTargetYear(talk.targetYear);
    setRadiusKm(talk.radiusKm || 250);
    if (talk.mode) setMode(normalizeChatModeId(talk.mode));
    if (talk.voice) setVoice(talk.voice);
    if (thread.pinnedDocId) setPinnedDocId(thread.pinnedDocId);
    onChangeAnchor(talk.anchor);
    onFlyTo(talk.anchor[0], talk.anchor[1], 6.5);
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setViewTab('chat');
  };

  useEffect(() => {
    if (!open || !resumeThreadId) return;
    const match = allThreads.find((t) => t.id === resumeThreadId);
    if (match) {
      handleOpenThread(match);
    }
    onConsumedResumeThread?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resumeThreadId, allThreads]);

  const handleDeleteTalk = (id: string) => {
    onDeleteChatThread?.(id);
    setSavedTalks((prev) => {
      const next = prev.filter((t) => t.id !== id);
      saveSavedTalks(world.id, next);
      return next;
    });
    if (activeTalkId === id) {
      handleNewTalk();
    }
    setConfirmDeleteTalkId(null);
  };

  // --- Memory Card CRUD Helpers (WorldState when wired, graceful local fallback otherwise) ---

  const handleAddMemory = useCallback(
    (entry: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>) => {
      if (onAddMemoryEntry) {
        onAddMemoryEntry(entry);
      } else {
        const now = new Date().toISOString();
        const created: WorldMemoryEntry = {
          ...entry,
          id: makeLocalId('mem'),
          createdAt: now,
          updatedAt: now,
        };
        setLocalMemories((prev) => [created, ...(prev.length > 0 ? prev : world.memoryEntries || [])]);
      }
    },
    [onAddMemoryEntry, world.memoryEntries]
  );

  const handleUpdateMemory = useCallback(
    (id: string, patch: Partial<WorldMemoryEntry>) => {
      if (onUpdateMemoryEntry) {
        onUpdateMemoryEntry(id, patch);
      } else {
        const now = new Date().toISOString();
        setLocalMemories((prev) => {
          const base = prev.length > 0 ? prev : world.memoryEntries || [];
          return base.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: now } : m));
        });
      }
    },
    [onUpdateMemoryEntry, world.memoryEntries]
  );

  const handleDeleteMemory = useCallback(
    (id: string) => {
      if (onDeleteMemoryEntry) {
        onDeleteMemoryEntry(id);
      } else {
        setLocalMemories((prev) => {
          const base = prev.length > 0 ? prev : world.memoryEntries || [];
          return base.filter((m) => m.id !== id);
        });
      }
    },
    [onDeleteMemoryEntry, world.memoryEntries]
  );

  const handleSweepExpired = useCallback(() => {
    const expiredCount = effectiveMemories.filter((m) => isMemoryExpired(m)).length;
    if (expiredCount === 0) {
      onNotify('No expired memory notes to archive.');
      return;
    }
    if (onSweepExpiredMemories) {
      onSweepExpiredMemories();
    } else {
      const { entries } = sweepExpiredMemories(effectiveMemories);
      setLocalMemories(entries);
    }
    onNotify(`Archived ${expiredCount} expired memory note${expiredCount === 1 ? '' : 's'}.`);
  }, [effectiveMemories, onSweepExpiredMemories, onNotify]);

  const handleDistillThread = useCallback(
    (thread: ChatThreadRecord) => {
      const proposed = distillMemoriesFromThread(thread, activeAgeId);
      if (proposed.length === 0) {
        onNotify('Not enough narrative content in that chat to distill memory cards.');
        return;
      }
      for (const card of proposed) {
        handleAddMemory(card);
      }
      onNotify(
        `Distilled ${proposed.length} memory card${proposed.length === 1 ? '' : 's'} from "${thread.title}".`
      );
      setVaultSubTab('memories');
    },
    [activeAgeId, handleAddMemory, onNotify]
  );

  const handleCreateMemorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newMemTitle.trim();
    const body = newMemBody.trim();
    if (!title && !body) return;
    const lifecycle: MemoryLifecycle =
      newMemPreset === 'pinned'
        ? 'pinned'
        : newMemPreset === 'active'
          ? 'active'
          : 'expiring';
    const expiresAt =
      newMemPreset === '7d'
        ? createMemoryExpiryIso(7)
        : newMemPreset === '14d'
          ? createMemoryExpiryIso(14)
          : newMemPreset === '30d'
            ? createMemoryExpiryIso(30)
            : undefined;

    handleAddMemory({
      title: title || body.slice(0, 60),
      body: body || title,
      kind: newMemKind,
      lifecycle,
      scope: newMemScope,
      ageId: newMemScope === 'age' || newMemScope === 'region' ? activeAgeId : undefined,
      lonLat: newMemScope === 'region' ? [effectiveAnchor[0], effectiveAnchor[1]] : undefined,
      tags: [
        chatCtx.placeName.replace(/^Near\s+/i, '').replace(/\s*\(\d+\s*km\)$/i, '').trim(),
        `y${targetYear}`,
      ].filter(Boolean),
      sourceThreadId: activeTalkId || undefined,
      expiresAt,
    });
    setNewMemTitle('');
    setNewMemBody('');
    setShowNewMemoryForm(false);
    onNotify(`Saved memory card "${title || body.slice(0, 40)}" (${MEMORY_LIFECYCLE_META[lifecycle].label}).`);
  };

  const handleImportFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setImportFileName(file.name);
    setImportDraftText(text);
  };

  const handleCommitImport = () => {
    if (!importPreview) return;
    const { docs, threads, memories } = importPreview;
    if (docs.length === 0 && threads.length === 0 && memories.length === 0) {
      onNotify('Nothing recognizable to import.');
      return;
    }

    if (onImportKnowledgeBundle) {
      onImportKnowledgeBundle({ docs, threads, memories });
    } else {
      for (const d of docs) {
        onSaveToLibrary?.({
          title: d.title,
          category: d.category,
          body: d.body,
          yearTag: d.yearTag,
          tags: d.tags,
        });
      }
      for (const m of memories) {
        handleAddMemory(m);
      }
      if (threads.length > 0) {
        for (const t of threads) {
          onUpsertChatThread?.(t);
        }
        setSavedTalks((prev) => {
          const importedTalks = threads.map((t) => threadRecordToTalk(t, world.id));
          const existingIds = new Set(importedTalks.map((t) => t.id));
          const next = [...importedTalks, ...prev.filter((t) => !existingIds.has(t.id))];
          saveSavedTalks(world.id, next);
          return next;
        });
      }
    }

    onNotify(`Imported ${threads.length} chat(s), ${docs.length} doc(s), ${memories.length} memory card(s).`);
    setImportDraftText('');
    setImportFileName(undefined);
    if (threads.length === 1 && docs.length === 0 && memories.length === 0) {
      handleOpenThread(threads[0]);
    } else if (threads.length > 0) {
      setVaultSubTab('chats');
    } else if (memories.length > 0) {
      setVaultSubTab('memories');
    }
  };

  const buildHeaders = useCallback((): HeadersInit => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (passcode.trim()) {
      headers['x-chat-passcode'] = passcode.trim();
    }
    if (sessionCfg.apiKey.trim()) {
      headers['x-chat-api-key'] = sessionCfg.apiKey.trim();
      if (sessionCfg.provider) {
        headers['x-chat-provider'] = sessionCfg.provider;
      }
      if (sessionCfg.model.trim()) {
        headers['x-chat-model'] = sessionCfg.model.trim();
      }
    }
    return headers;
  }, [passcode, sessionCfg.apiKey, sessionCfg.model, sessionCfg.provider]);

  const runOfflineDeskTurn = useCallback(
    (
      promptText: string,
      clearComposer: boolean,
      opts?: { baseMessages?: MapChatMessage[]; skipAppendUser?: boolean }
    ) => {
      const base = opts?.baseMessages ?? messages;
      const nextWithUser: MapChatMessage[] = opts?.skipAppendUser
        ? base
        : [
            ...base,
            {
              id: makeLocalId('msg'),
              role: 'user',
              text: promptText,
              createdAt: new Date().toISOString(),
              anchor: effectiveAnchor,
              targetYear,
              mode,
              voice: mode === 'in_universe' ? voice : undefined,
            },
          ];

      const offlinePatch = allowMapPatches
        ? buildOfflineCoAuthorPatch({
            prompt: promptText,
            age: activeAge,
            anchor: effectiveAnchor,
            placeName: chatCtx.placeName,
            pinnedEntities: pinnedJsonEntities,
            defaultFaction: world.livingWorld?.faction || 'compact',
          })
        : null;

      const replyText =
        offlinePatch ||
        generateOfflineStoryDeskDraft({
          world,
          anchor: effectiveAnchor,
          targetYear,
          radiusKm,
          mode,
          voice,
          prompt: promptText,
          activeAgeId,
          selectedEntity: includeSelectedEntity ? selectedEntity : null,
          pinnedDoc,
          includeStrategicTelemetry,
        });

      const assistantMsg: MapChatMessage = {
        id: makeLocalId('msg'),
        role: 'assistant',
        text: replyText,
        createdAt: new Date().toISOString(),
        anchor: effectiveAnchor,
        targetYear,
        mode,
        voice: mode === 'in_universe' ? voice : undefined,
        source: 'offline_desk',
        modelLabel: offlinePatch ? 'Co-Author Patch · Local' : 'Grounded Story Desk',
      };

      const finalMsgs = [...nextWithUser, assistantMsg];
      setMessages(finalMsgs);
      if (clearComposer) setDraft('');
      setErrorMsg(null);
      setLastFailedPrompt(null);
      persistTalk(finalMsgs, heldProposals);
    },
    [
      activeAge,
      activeAgeId,
      allowMapPatches,
      chatCtx.placeName,
      effectiveAnchor,
      heldProposals,
      includeSelectedEntity,
      includeStrategicTelemetry,
      messages,
      mode,
      persistTalk,
      pinnedDoc,
      pinnedJsonEntities,
      radiusKm,
      selectedEntity,
      targetYear,
      voice,
      world,
    ]
  );

  const handleSend = async (
    overrideText?: string,
    forceOffline = false,
    opts?: { baseMessages?: MapChatMessage[]; skipAppendUser?: boolean }
  ) => {
    const rawText = (overrideText ?? draft).trim();
    if (!rawText || sending) return;
    setShowQuickPrompts(false);

    // Quick slash shortcuts right inside the chat composer
    if (!opts?.skipAppendUser && rawText === '/json') {
      setViewTab('json');
      if (overrideText == null) setDraft('');
      return;
    }
    if (!opts?.skipAppendUser && rawText === '/prompts') {
      setViewTab('prompts');
      if (overrideText == null) setDraft('');
      return;
    }
    if (!opts?.skipAppendUser && rawText === '/pin') {
      if (
        selectedEntity &&
        (selectedEntity.kind === 'unit' ||
          selectedEntity.kind === 'node' ||
          selectedEntity.kind === 'line' ||
          selectedEntity.kind === 'zone')
      ) {
        handleTogglePinJsonEntity({
          kind: selectedEntity.kind,
          id: selectedEntity.id,
          label: selectedEntity.label,
        });
        onNotify(`Toggled JSON pin for "${selectedEntity.label}".`);
      } else {
        onNotify('Select a unit, node, line, or zone on the map first, or open the JSON tab.');
      }
      if (overrideText == null) setDraft('');
      return;
    }

    let text = rawText;
    if (!opts?.skipAppendUser && /^\/expand\b/i.test(rawText)) {
      setAllowMapPatches(true);
      const extra = rawText.replace(/^\/expand\s*/i, '').trim();
      text = extra
        ? `Expand the map around ${chatCtx.placeName}: ${extra}. Propose concrete additions or upgrades in an \`\`\`atlas-patch block for my approval.`
        : `Expand the map around ${chatCtx.placeName} with a realistic fort, supply depot, unit, or corridor grounded in local geography. Propose an \`\`\`atlas-patch block for my approval.`;
    } else if (!opts?.skipAppendUser && /^\/patch\b/i.test(rawText)) {
      setAllowMapPatches(true);
      const extra = rawText.replace(/^\/patch\s*/i, '').trim();
      text = `${extra || 'Propose grounded map edits for this sector'} — return a concrete \`\`\`atlas-patch JSON block for my approval.`;
    }

    if (forceOffline || usingOfflineDesk) {
      setErrorMsg(null);
      setSending(true);
      try {
        await new Promise((r) => window.setTimeout(r, 120));
        runOfflineDeskTurn(text, overrideText == null && !opts?.skipAppendUser, opts);
      } finally {
        setSending(false);
      }
      return;
    }

    if (status?.passcodeRequired && !passcode.trim()) {
      setPasscodeNeededPrompt(true);
      setShowScopeDrawer(true);
      setScopeDrawerTab('key');
      setErrorMsg('Enter the server chat passcode first (or switch to Local Story Desk).');
      setLastFailedPrompt(text);
      return;
    }

    setErrorMsg(null);
    setLastFailedPrompt(null);
    setSending(true);

    const baseHistory = opts?.baseMessages ?? messages;
    const nextHistory: MapChatMessage[] = opts?.skipAppendUser
      ? baseHistory
      : [
          ...baseHistory,
          {
            id: makeLocalId('msg'),
            role: 'user',
            text,
            createdAt: new Date().toISOString(),
            anchor: effectiveAnchor,
            targetYear,
            mode,
            voice: mode === 'in_universe' ? voice : undefined,
          },
        ];

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          mode: 'chat',
          system: chatCtx.systemPrompt,
          contextBlock: chatCtx.contextBlock,
          messages: nextHistory.slice(-20).map((m) => ({ role: m.role, text: m.text })),
          targetYear,
          startingVersion: chatCtx.resolved.chipLabel,
          anchor: effectiveAnchor,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        provider?: string;
        model?: string;
        passcodeRequired?: boolean;
      };
      if (!resp.ok || !data.reply) {
        if (resp.status === 401 || data.passcodeRequired) {
          setPasscodeNeededPrompt(true);
          setShowScopeDrawer(true);
          setScopeDrawerTab('key');
        }
        setErrorMsg(data.error || `Chat request failed (HTTP ${resp.status}).`);
        setLastFailedPrompt(text);
        return; // keep typed draft intact!
      }

      const assistantMsg: MapChatMessage = {
        id: makeLocalId('msg'),
        role: 'assistant',
        text: data.reply,
        createdAt: new Date().toISOString(),
        anchor: effectiveAnchor,
        targetYear,
        mode,
        voice: mode === 'in_universe' ? voice : undefined,
        source: 'live',
        modelLabel: data.model || status?.model || sessionCfg.model || 'Live AI',
      };
      const finalMsgs = [...nextHistory, assistantMsg];
      setMessages(finalMsgs);
      if (overrideText == null && !opts?.skipAppendUser) setDraft('');
      persistTalk(finalMsgs, heldProposals);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Network error reaching the chat server.'
      );
      setLastFailedPrompt(text);
    } finally {
      setSending(false);
    }
  };

  // --- Message Edit, Regenerate, Branch & Delete ---

  const handleStartEditMessage = (msg: MapChatMessage) => {
    setEditingMsgId(msg.id);
    setEditingMsgDraft(msg.text);
  };

  const handleSaveMessageEdit = (msgId: string, rerun: boolean) => {
    const trimmed = editingMsgDraft.trim();
    if (!trimmed) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;

    const nowIso = new Date().toISOString();
    const updated = messages.map((m, i) =>
      i === idx ? { ...m, text: trimmed, editedAt: nowIso } : m
    );
    setEditingMsgId(null);
    setEditingMsgDraft('');

    if (rerun && messages[idx].role === 'user') {
      const truncated = updated.slice(0, idx + 1);
      setMessages(truncated);
      persistTalk(truncated, heldProposals);
      onNotify('Prompt updated — regenerating reply…');
      void handleSend(trimmed, false, { baseMessages: truncated, skipAppendUser: true });
    } else {
      setMessages(updated);
      persistTalk(updated, heldProposals);
      onNotify('Message updated.');
    }
  };

  const handleRegenerateMessage = (assistantMsgId: string) => {
    if (sending) return;
    const idx = messages.findIndex((m) => m.id === assistantMsgId);
    if (idx < 0) return;
    let userIdx = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx < 0) {
      onNotify('No preceding prompt found to regenerate from.');
      return;
    }
    const upToUser = messages.slice(0, userIdx + 1);
    setEditingMsgId(null);
    setMessages(upToUser);
    persistTalk(upToUser, heldProposals);
    void handleSend(messages[userIdx].text, false, {
      baseMessages: upToUser,
      skipAppendUser: true,
    });
  };

  const handleBranchFromMessage = (msgId: string) => {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const sliced = messages.slice(0, idx + 1).map((m) => ({ ...m }));
    const existing = activeTalkId ? allThreads.find((t) => t.id === activeTalkId) : null;
    const firstUser = sliced.find((m) => m.role === 'user')?.text || '';
    const baseTitle = (
      existing?.title ||
      (firstUser ? firstUser.replace(/\s+/g, ' ').slice(0, 42) : `${chatCtx.placeName} · Y${targetYear}`)
    ).replace(/\s*·\s*Branch(?:\s*\d+)?$/i, '');

    const existingBranches = allThreads.filter((t) =>
      t.title.startsWith(`${baseTitle} · Branch`)
    ).length;
    const branchTitle =
      existingBranches > 0
        ? `${baseTitle} · Branch ${existingBranches + 1}`
        : `${baseTitle} · Branch`;

    const branchMeta = {
      parentThreadId: activeTalkId || undefined,
      parentThreadTitle: existing?.title || baseTitle,
      branchedFromMessageId: msgId,
    };
    const newId = makeLocalId('talk');
    setActiveBranchMeta(branchMeta);
    setEditingMsgId(null);
    setMessages(sliced);
    setHeldProposals([]);
    persistTalk(sliced, [], newId, {
      title: branchTitle,
      ...branchMeta,
    });
    onNotify(`Branched into "${branchTitle}" (${sliced.length} msg${sliced.length === 1 ? '' : 's'}).`);
  };

  const handleDeleteMessage = (msgId: string, trimFollowing = false) => {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const nextMsgs = trimFollowing
      ? messages.slice(0, idx)
      : messages.filter((m) => m.id !== msgId);
    if (editingMsgId === msgId || (trimFollowing && editingMsgId && !nextMsgs.some((m) => m.id === editingMsgId))) {
      setEditingMsgId(null);
      setEditingMsgDraft('');
    }
    setMessages(nextMsgs);
    persistTalk(nextMsgs, heldProposals);
    onNotify(trimFollowing ? 'Trimmed conversation from that message.' : 'Message deleted.');
  };

  // --- Turn Chat Into World Canon Actions ---

  const handleSaveReplyToLibrary = (msg: MapChatMessage) => {
    const msgMode = msg.mode || mode;
    const msgModeDef = resolveChatMode(msgMode, world.customChatModes);
    const msgVoice = msg.voice || voice;
    const msgYear = msg.targetYear ?? targetYear;
    const fallbackTitle = `${msgModeDef.shortLabel}: ${chatCtx.placeName} (Y${msgYear})`;
    const { title } = extractTitleAndExcerptFromMarkdown(msg.text, fallbackTitle);

    const category: LibraryDocCategory =
      msgMode === 'in_universe'
        ? IN_UNIVERSE_VOICE_META[msgVoice].defaultCategory
        : msgModeDef.defaultLibraryCategory;

    const tags = Array.from(
      new Set(
        [
          msgMode,
          msgMode === 'in_universe' ? msgVoice : '',
          chatCtx.placeName.replace(/^Near\s+/i, '').replace(/\s*\(\d+\s*km\)$/i, '').trim(),
          selectedEntity?.label || '',
        ].filter(Boolean)
      )
    );

    if (onSaveToLibrary) {
      onSaveToLibrary({
        title,
        category,
        body: msg.text,
        yearTag: `Y${msgYear}`,
        tags,
      });
      flashActionFeedback(`lib-${msg.id}`, 'Saved');
      onNotify(`Saved "${title}" to Library (${category}).`);
    } else {
      downloadTextFile(
        `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 44) || 'atlas-lore'}.md`,
        `# ${title}\n\n> Year ${msgYear} · ${chatCtx.placeName}\n\n${msg.text}`
      );
      flashActionFeedback(`lib-${msg.id}`, 'Exported');
      onNotify(`Downloaded "${title}.md" (Library archive ready).`);
    }
  };

  const handleStampReplyAsStoryPin = (msg: MapChatMessage) => {
    const msgYear = msg.targetYear ?? targetYear;
    const pinLon =
      includeSelectedEntity && selectedEntity && typeof selectedEntity.lon === 'number'
        ? selectedEntity.lon
        : msg.anchor?.[0] ?? effectiveAnchor[0];
    const pinLat =
      includeSelectedEntity && selectedEntity && typeof selectedEntity.lat === 'number'
        ? selectedEntity.lat
        : msg.anchor?.[1] ?? effectiveAnchor[1];

    const fallbackName = `${chatCtx.placeName} Story (Y${msgYear})`;
    const { title, excerpt } = extractTitleAndExcerptFromMarkdown(msg.text, fallbackName);
    const msgModeDef = resolveChatMode(msg.mode || mode, world.customChatModes);
    const notes = `[Year ${msgYear} · ${msgModeDef.label}]\n\n${excerpt}`;

    if (onStampStoryNode) {
      onStampStoryNode({
        name: title,
        lon: pinLon,
        lat: pinLat,
        notes,
      });
      flashActionFeedback(`pin-${msg.id}`, 'Pinned');
      onNotify(`Stamped Story Pin "${title}" at ${pinLat.toFixed(2)}°N, ${pinLon.toFixed(2)}°E.`);
    } else {
      onStageProposal('Narrative Studio', `[Y${msgYear}] Story Pin: ${title}`, {
        type: 'PLACE_NODE',
        payload: {
          category: 'story',
          name: title,
          lon: pinLon,
          lat: pinLat,
          year: String(msgYear),
          storyTitle: title,
          notes,
          reviewStatus: 'unsure',
          reviewBy: 'co-author',
          reviewNote: 'Stamped from Narrative & Discussion Studio.',
        },
      });
      flashActionFeedback(`pin-${msg.id}`, 'Staged');
      onNotify(`Staged Story Pin "${title}" in the proposal tray.`);
    }
  };

  const handleAddReplyToTimeline = (msg: MapChatMessage) => {
    const msgYear = msg.targetYear ?? targetYear;
    const season = normalizeSeason(activeAge?.meta?.season);
    const fallbackTitle = `${chatCtx.placeName} Development`;
    const { title, excerpt } = extractTitleAndExcerptFromMarkdown(msg.text, fallbackTitle);
    const lon = msg.anchor?.[0] ?? effectiveAnchor[0];
    const lat = msg.anchor?.[1] ?? effectiveAnchor[1];

    if (onAddTimelineEvent) {
      onAddTimelineEvent({
        year: msgYear,
        season,
        title,
        description: excerpt,
        lon,
        lat,
      });
      flashActionFeedback(`tl-${msg.id}`, 'Logged');
      onNotify(`Added "${title}" to Timeline (Year ${msgYear}, ${season}).`);
    } else {
      const formatted = `- **Year ${msgYear} (${season}) — ${title}**: ${excerpt}`;
      void navigator.clipboard?.writeText(formatted).catch(() => {});
      flashActionFeedback(`tl-${msg.id}`, 'Copied');
      onNotify(`Copied timeline entry for Year ${msgYear} to clipboard.`);
    }
  };

  const handlePinReplyToMemory = (msg: MapChatMessage, asExpiringNote = false) => {
    const msgMode = msg.mode || mode;
    const msgYear = msg.targetYear ?? targetYear;
    const cleanPlace = chatCtx.placeName
      .replace(/^Near\s+/i, '')
      .replace(/\s*\(\d+\s*km\)$/i, '')
      .trim();
    const fallbackTitle = `${cleanPlace || 'Sector'} Note (Y${msgYear})`;
    const { title, excerpt } = extractTitleAndExcerptFromMarkdown(msg.text, fallbackTitle);
    const inferredKind: MemoryKind = asExpiringNote
      ? 'working_note'
      : msgMode === 'narrative'
        ? 'character_arc'
        : msgMode === 'in_universe'
          ? 'political_tension'
          : 'canon_fact';

    const lonLat: LonLat = msg.anchor ? [msg.anchor[0], msg.anchor[1]] : [effectiveAnchor[0], effectiveAnchor[1]];
    handleAddMemory({
      title,
      body: excerpt,
      kind: inferredKind,
      lifecycle: asExpiringNote ? 'expiring' : 'pinned',
      scope: 'region',
      ageId: activeAgeId,
      lonLat,
      tags: Array.from(new Set([cleanPlace.toLowerCase(), `y${msgYear}`, msgMode].filter(Boolean))),
      sourceThreadId: activeTalkId || undefined,
      expiresAt: asExpiringNote ? createMemoryExpiryIso(14) : undefined,
    });

    if (asExpiringNote) {
      flashActionFeedback(`mem14-${msg.id}`, '14d Saved');
      onNotify(`Saved 14-day expiring note "${title}" to Memory Vault.`);
    } else {
      flashActionFeedback(`mem-${msg.id}`, 'Pinned');
      onNotify(`Pinned "${title}" to World Memory Vault.`);
    }
  };

  const handleCopyReply = (msg: MapChatMessage) => {
    void navigator.clipboard
      ?.writeText(msg.text)
      .then(() => {
        flashActionFeedback(`copy-${msg.id}`, 'Copied');
      })
      .catch(() => {
        onNotify('Could not access clipboard.');
      });
  };

  const handleKeepThis = async (msg: MapChatMessage) => {
    if (extractingMsgId) return;
    if (!hasLiveAi) {
      onNotify('Add a server or session API key to auto-extract structured map proposals, or use Stamp Story Pin directly.');
      return;
    }
    setErrorMsg(null);
    setExtractingMsgId(msg.id);

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          mode: 'extract_proposals',
          replyText: msg.text,
          targetYear,
          startingVersion: chatCtx.resolved.chipLabel,
          anchor: effectiveAnchor,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        proposals?: RawExtractedProposal[];
        error?: string;
        passcodeRequired?: boolean;
      };
      if (!resp.ok) {
        if (resp.status === 401 || data.passcodeRequired) {
          setPasscodeNeededPrompt(true);
          setShowScopeDrawer(true);
          setScopeDrawerTab('key');
        }
        setErrorMsg(data.error || 'Could not extract proposals from that reply.');
        return;
      }

      const extracted = Array.isArray(data.proposals) ? data.proposals : [];
      if (extracted.length === 0) {
        onNotify('No concrete map proposals found in that reply.');
        return;
      }

      const noteSuffix = `Proposed from Narrative Studio for Year ${targetYear} (starting from ${chatCtx.resolved.chipLabel}). Marked unsure as a chat idea.`;
      let stagedCount = 0;
      const newlyHeld: SavedMapTalk['heldProposals'] = [];

      for (const item of extracted) {
        const summary = (item.summary || item.name || 'Chat proposal').trim();
        const isLocationless = item.actionType === 'NOTE_ONLY';
        const canStageIntoTray = chatCtx.resolved.exactYearMatch && !isLocationless;

        if (canStageIntoTray) {
          const cmd = buildCommandFromExtracted(item, effectiveAnchor, noteSuffix);
          if (cmd) {
            onStageProposal('AI chat', `[Y${targetYear}] ${summary}`, cmd);
            stagedCount++;
            continue;
          }
        }

        newlyHeld.push({
          id: makeLocalId('held'),
          summary,
          note: [item.notes?.trim(), noteSuffix].filter(Boolean).join(' — '),
          targetYear,
          startingVersion: chatCtx.resolved.chipLabel,
          commandJson: item as unknown as Record<string, unknown>,
          locationless: isLocationless,
        });
      }

      if (newlyHeld.length > 0) {
        const updatedHeld = [...newlyHeld, ...heldProposals];
        setHeldProposals(updatedHeld);
        persistTalk(messages, updatedHeld);
        setShowHeld(true);
      }

      if (stagedCount > 0 && newlyHeld.length > 0) {
        onNotify(
          `Staged ${stagedCount} proposal(s) to the tray and held ${newlyHeld.length} with this talk.`
        );
      } else if (stagedCount > 0) {
        onNotify(`Staged ${stagedCount} proposal(s) in the review tray (marked unsure).`);
      } else {
        onNotify(
          `Held ${newlyHeld.length} proposal(s) with this talk (Year ${targetYear} has no map page or item has no location).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to extract proposals.');
    } finally {
      setExtractingMsgId(null);
    }
  };

  if (!open) return null;

  const worldLibraryDocs = world.libraryDocs || [];
  const hasCustomPromptRules =
    Boolean((world.chatCustomInstructions || '').trim()) ||
    Boolean((world.customChatModes || []).length);

  if (chatWin.minimized) {
    return (
      <aside
        aria-label="Atlas Chat (Minimized)"
        style={chatWin.containerStyle}
        {...chatWin.focusProps}
        className="glass-panel flex items-center justify-between gap-2 rounded-2xl border border-stone-900/18 px-3 py-2 text-stone-900 shadow-2xl dark:border-slate-300/20 dark:text-slate-100"
      >
        <div
          {...chatWin.dragHandleProps}
          title="Drag to move · Double-click to reset position"
          className="flex min-w-0 flex-1 cursor-grab items-center gap-2 select-none active:cursor-grabbing"
        >
          <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-stone-400 dark:text-slate-500" />
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-800/10 text-teal-900 dark:bg-[#c9b07d]/16 dark:text-[#dcc696]">
            {renderChatModeIcon(currentModeMeta.iconHint, 'h-3.5 w-3.5')}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-[12px] font-semibold text-stone-950 dark:text-slate-50">
                Chat · {currentModeMeta.shortLabel}
              </span>
              <span
                className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                  usingOfflineDesk
                    ? 'bg-amber-600 dark:bg-amber-400'
                    : 'bg-emerald-600 dark:bg-emerald-400'
                }`}
              />
            </div>
            <div className="truncate font-mono-num text-[9.5px] text-stone-600 dark:text-slate-400">
              {messages.length} msg{messages.length === 1 ? '' : 's'} · Y{targetYear}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={chatWin.toggleMinimized}
            aria-label="Expand chat panel"
            title="Restore chat window"
            className="rounded-lg p-1.5 text-stone-700 transition-colors hover:bg-stone-900/10 hover:text-stone-950 dark:text-slate-200 dark:hover:bg-slate-200/12 dark:hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat panel"
            title="Close Narrative Studio"
            className="rounded-lg p-1.5 text-stone-600 transition-colors hover:bg-stone-900/10 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/12 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Narrative & Worldbuilding Studio"
      style={chatWin.containerStyle}
      {...chatWin.focusProps}
      className={`glass-panel flex flex-col overflow-hidden rounded-2xl border border-stone-900/15 shadow-2xl text-stone-900 dark:border-slate-300/16 dark:text-slate-100 ${
        chatWin.dragging || chatWin.resizing ? 'select-none' : ''
      }`}
    >
      <FloatingWindowHandles onResizeStart={chatWin.startResize} disabled={chatWin.minimized} />

      {chatWin.resizing && (
        <div className="pointer-events-none absolute top-2 left-3 z-50 rounded-md bg-slate-900/90 px-2 py-0.5 font-mono-num text-[10px] font-semibold text-white shadow">
          {Math.round(chatWin.rect.width)} × {Math.round(chatWin.rect.height)}px
        </div>
      )}

      {/* ── Draggable Header ────────────────────────────────────────────────── */}
      <div
        {...chatWin.dragHandleProps}
        title="Drag header to move · Double-click header to reset position & size"
        className="flex cursor-grab items-center justify-between gap-1.5 border-b border-stone-900/10 bg-stone-100/90 px-2.5 py-2 select-none active:cursor-grabbing dark:border-slate-300/12 dark:bg-[#141b24]/95"
      >
        <div className="flex min-w-[116px] flex-1 items-center gap-1.5">
          <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-stone-400 dark:text-slate-500" />
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-800/10 text-teal-900 dark:bg-[#c9b07d]/16 dark:text-[#dcc696]">
            {renderChatModeIcon(currentModeMeta.iconHint, 'h-3.5 w-3.5')}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-[12.5px] font-semibold tracking-tight text-stone-950 dark:text-slate-50">
                Atlas Chat
              </span>
              <span
                className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                  usingOfflineDesk
                    ? 'bg-amber-600 dark:bg-amber-400'
                    : 'bg-emerald-600 dark:bg-emerald-400'
                }`}
                title={activeEngineLabel}
              />
            </div>
            <div className="truncate font-mono-num text-[9.5px] text-stone-600 dark:text-slate-400">
              {usingOfflineDesk ? 'Story Desk · Local' : activeEngineLabel}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setEditorialSerif((v) => !v)}
            title={editorialSerif ? 'Switch prose to clean Sans' : 'Switch prose to Editorial Serif'}
            className={`rounded-lg p-1 text-[10.5px] font-medium transition-colors ${
              editorialSerif
                ? 'bg-amber-800/14 text-amber-950 dark:bg-[#c9b07d]/20 dark:text-[#ecd8ac]'
                : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-900 dark:text-slate-400 dark:hover:bg-slate-200/10 dark:hover:text-slate-100'
            }`}
          >
            <Type className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setViewTab((v) => (v === 'prompts' ? 'chat' : 'prompts'))}
            title="Inspect & Edit Custom Instructions, Style Prefs, and Chat Modes (/prompts)"
            aria-label="Prompts"
            className={`relative flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors ${
              viewTab === 'prompts'
                ? 'bg-amber-700 text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {chatWin.rect.width >= 540 && <span>Prompts</span>}
            {hasCustomPromptRules && viewTab !== 'prompts' && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-600 dark:bg-[#dcc696]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setViewTab((v) => (v === 'json' ? 'chat' : 'json'))}
            title="Unit & Node JSON Inspector, Direct Patch Injector & Context Pinner (/json)"
            aria-label="JSON Injector"
            className={`flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-colors ${
              viewTab === 'json'
                ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            {chatWin.rect.width >= 580 && <span>JSON</span>}
            {pinnedJsonEntities.length > 0 && (
              <span className="rounded-full bg-amber-500/25 px-1 font-mono-num text-[9.5px] font-bold">
                {pinnedJsonEntities.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewTab === 'vault' && vaultSubTab === 'memories') {
                setViewTab('chat');
              } else {
                setVaultSubTab('memories');
                setViewTab('vault');
              }
            }}
            title="World Memory Vault & Expiration"
            className={`flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors ${
              viewTab === 'vault' && vaultSubTab === 'memories'
                ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            <span className="font-mono-num text-[10px]">{activeNonArchivedMemoryCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (viewTab === 'vault' && vaultSubTab === 'chats') {
                setViewTab('chat');
              } else {
                setVaultSubTab('chats');
                setViewTab('vault');
              }
            }}
            title="Previous Chats, Branches & Transcripts"
            className={`flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-medium transition-colors ${
              viewTab === 'vault' && vaultSubTab === 'chats'
                ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span className="font-mono-num text-[10px]">{allThreads.length}</span>
          </button>

          <button
            type="button"
            onClick={handleNewTalk}
            title="Start a new talk"
            className="rounded-lg p-1 text-stone-600 transition-colors hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          {chatWin.rect.width >= 520 && (
            <button
              type="button"
              onClick={cyclePanelWidthPreset}
              title={`Cycle width preset (472 / 720 / 960px) · current ${Math.round(chatWin.rect.width)}px`}
              className={`rounded-lg p-1 transition-colors ${
                expanded
                  ? 'bg-slate-800/12 text-slate-900 dark:bg-[#c9b07d]/20 dark:text-[#ecd8ac]'
                  : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}

          {chatWin.isCustomized && (
            <button
              type="button"
              onClick={chatWin.resetWindow}
              title="Reset chat window position & size"
              className="rounded-lg p-1 text-stone-500 transition-colors hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-400 dark:hover:bg-slate-200/10 dark:hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}

          <button
            type="button"
            onClick={chatWin.toggleMinimized}
            aria-label="Minimize chat panel"
            title="Minimize chat to compact floating pill"
            className="rounded-lg p-1 text-stone-600 transition-colors hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat panel"
            title="Close Atlas Chat"
            className="rounded-lg p-1 text-stone-600 transition-colors hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/10 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* ── Open Mode Selector Bar (Built-in + User Custom Modes) ──────────── */}
      <div className="border-b border-stone-900/10 bg-stone-100/80 px-3 py-2 dark:border-slate-300/12 dark:bg-[#151c26]/95">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-stone-900/10 bg-stone-200/55 p-1 dark:border-slate-300/12 dark:bg-[#10161e]">
          {effectiveModes.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                title={m.description}
                className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-all ${
                  active
                    ? 'bg-slate-800 text-stone-50 shadow-xs dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-700 hover:bg-stone-900/6 hover:text-stone-950 dark:text-slate-300 dark:hover:bg-slate-200/8 dark:hover:text-white'
                }`}
              >
                {renderChatModeIcon(m.iconHint, 'h-3 w-3 shrink-0')}
                <span className="truncate">{m.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setViewTab((v) => (v === 'prompts' ? 'chat' : 'prompts'))}
            title="Customize instructions, edit modes, or add your own chat mode"
            className={`ml-auto inline-flex items-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition-colors ${
              viewTab === 'prompts'
                ? 'border-amber-700/40 bg-amber-700/15 text-amber-950 dark:border-[#c9b07d]/50 dark:bg-[#c9b07d]/20 dark:text-[#f0ddb4]'
                : 'border-dashed border-stone-900/20 text-stone-600 hover:border-stone-900/35 hover:text-stone-950 dark:border-slate-400/25 dark:text-slate-300 dark:hover:border-slate-300/45 dark:hover:text-white'
            }`}
          >
            <Plus className="h-2.5 w-2.5" />
            <span>Modes &amp; Rules</span>
          </button>
        </div>

        {/* Secondary In-Universe Voice Picker */}
        {mode === 'in_universe' && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {IN_UNIVERSE_VOICES.map((v) => {
              const vMeta = IN_UNIVERSE_VOICE_META[v];
              const active = voice === v;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVoice(v)}
                  title={vMeta.label}
                  className={`rounded-lg border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    active
                      ? 'border-amber-800/35 bg-amber-800/14 text-amber-950 dark:border-[#c9b07d]/50 dark:bg-[#c9b07d]/20 dark:text-[#f0ddb4]'
                      : 'border-stone-900/10 bg-stone-50/70 text-stone-600 hover:border-stone-900/20 hover:text-stone-900 dark:border-slate-300/12 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-slate-300/25 dark:hover:text-white'
                  }`}
                >
                  {vMeta.shortLabel}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Interactive Context Pin Strip ───────────────────────────────────── */}
      <div className="border-b border-stone-900/10 bg-stone-100/70 px-3 py-2 text-[11px] dark:border-slate-300/12 dark:bg-[#171f2b]/95">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Anchor Pin Chip */}
          <div className="flex max-w-[205px] items-center gap-1 rounded-lg border border-amber-800/25 bg-amber-800/10 px-2 py-0.5 text-amber-950 dark:border-[#c9b07d]/35 dark:bg-[#c9b07d]/14 dark:text-[#ebd8ae]">
            <button
              type="button"
              onClick={() => onFlyTo(effectiveAnchor[0], effectiveAnchor[1], 6.5)}
              title="Fly map to chat anchor"
              className="flex min-w-0 items-center gap-1 hover:underline"
            >
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate font-medium">
                {anchor ? chatCtx.placeName : `${chatCtx.placeName} (default)`}
              </span>
            </button>
            {anchor && (
              <button
                type="button"
                onClick={() => onChangeAnchor(null)}
                title="Clear custom anchor"
                className="ml-0.5 rounded p-0.5 opacity-70 hover:bg-amber-900/15 hover:opacity-100 dark:hover:bg-[#c9b07d]/25"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>

          {/* Selected Entity Toggleable Chip */}
          {selectedEntity && (
            <div
              className={`flex max-w-[210px] items-center gap-1 rounded-lg border px-2 py-0.5 transition-colors ${
                includeSelectedEntity
                  ? 'border-teal-800/30 bg-teal-900/10 text-teal-950 dark:border-sky-300/35 dark:bg-sky-400/14 dark:text-sky-100'
                  : 'border-stone-900/12 bg-stone-200/60 text-stone-500 line-through dark:border-slate-400/20 dark:bg-slate-800/70 dark:text-slate-400'
              }`}
            >
              <button
                type="button"
                onClick={() => setIncludeSelectedEntity((v) => !v)}
                title={
                  includeSelectedEntity
                    ? 'Selected entity dossier pinned (click to exclude)'
                    : 'Click to include selected entity dossier in context'
                }
                className="flex min-w-0 items-center gap-1"
              >
                <Crosshair className="h-3 w-3 shrink-0" />
                <span className="truncate font-medium">{selectedEntity.label}</span>
              </button>
              {typeof selectedEntity.lon === 'number' && typeof selectedEntity.lat === 'number' && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeAnchor([selectedEntity.lon!, selectedEntity.lat!]);
                    onFlyTo(selectedEntity.lon!, selectedEntity.lat!, 6.8);
                  }}
                  title="Snap chat anchor to selected entity"
                  className="rounded px-1 text-[9.5px] font-semibold opacity-75 hover:bg-teal-900/15 hover:opacity-100 dark:hover:bg-sky-300/20"
                >
                  Pin
                </button>
              )}
            </div>
          )}

          {/* Choke Points & Tech Telemetry Chip */}
          <button
            type="button"
            onClick={() => setIncludeStrategicTelemetry((v) => !v)}
            title="Toggle Age choke-point bottlenecks, supply network & unlocked tech context"
            className={`flex items-center gap-1 rounded-lg border px-2 py-0.5 font-medium transition-colors ${
              includeStrategicTelemetry
                ? 'border-teal-800/25 bg-teal-900/10 text-teal-950 dark:border-teal-300/30 dark:bg-teal-400/14 dark:text-teal-100'
                : 'border-stone-900/12 bg-stone-200/60 text-stone-500 dark:border-slate-400/20 dark:bg-slate-800/70 dark:text-slate-400'
            }`}
          >
            <Network className="h-3 w-3 shrink-0" />
            <span>Choke &amp; Tech</span>
            {includeStrategicTelemetry && (chatCtx.chokePointCount > 0 || chatCtx.unlockedTechCount > 0) && (
              <span className="font-mono-num text-[9.5px] opacity-80">
                ({chatCtx.chokePointCount}/{chatCtx.unlockedTechCount})
              </span>
            )}
          </button>

          {/* Toggleable World Memory Vault Context Chip */}
          <div
            className={`flex items-center gap-1 rounded-lg border px-2 py-0.5 font-medium transition-colors ${
              includeMemory
                ? 'border-amber-800/30 bg-amber-700/12 text-amber-950 dark:border-[#c9b07d]/40 dark:bg-[#c9b07d]/16 dark:text-[#f0ddb4]'
                : 'border-stone-900/12 bg-stone-200/60 text-stone-500 line-through dark:border-slate-400/20 dark:bg-slate-800/70 dark:text-slate-400'
            }`}
          >
            <button
              type="button"
              onClick={() => setIncludeMemory((v) => !v)}
              title={
                includeMemory
                  ? `Injecting ${chatCtx.injectedMemoryCount} relevant Memory Card(s) into context (click to toggle off)`
                  : 'World Memory Vault injection paused (click to enable)'
              }
              className="flex items-center gap-1"
            >
              <Brain className="h-3 w-3 shrink-0" />
              <span>Memory ({includeMemory ? chatCtx.injectedMemoryCount : 0})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVaultSubTab('memories');
                setViewTab('vault');
              }}
              title="Open Memory & Past Chats drawer"
              className="rounded px-1 text-[9.5px] font-semibold opacity-75 hover:bg-amber-900/15 hover:opacity-100 dark:hover:bg-[#c9b07d]/25"
            >
              Vault
            </button>
          </div>

          {/* Pin Library Document Selector */}
          <label
            className={`flex max-w-[195px] items-center gap-1 rounded-lg border px-2 py-0.5 transition-colors ${
              pinnedDocId
                ? 'border-amber-800/35 bg-amber-700/12 text-amber-950 dark:border-[#c9b07d]/45 dark:bg-[#c9b07d]/16 dark:text-[#f0ddb4]'
                : 'border-stone-900/14 bg-stone-50/90 text-stone-700 dark:border-slate-300/18 dark:bg-[#1a222e] dark:text-slate-200'
            }`}
            title="Pin a Library lore document directly into context"
          >
            <BookOpen className="h-3 w-3 shrink-0" />
            <select
              value={pinnedDocId}
              onChange={(e) => setPinnedDocId(e.target.value)}
              className="min-w-0 max-w-[140px] truncate bg-transparent text-[10.5px] font-medium focus:outline-none"
            >
              <option value="">{loadingPinnedDoc ? 'Loading doc…' : 'Pin Library Doc…'}</option>
              {worldLibraryDocs.length > 0 && (
                <optgroup
                  label="World Library"
                  className="bg-stone-50 text-stone-800 dark:bg-[#171f2a] dark:text-slate-200"
                >
                  {worldLibraryDocs.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.yearTag ? `[${doc.yearTag}] ` : ''}
                      {doc.title}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup
                label="Atlas Reference Dossiers"
                className="bg-stone-50 text-stone-800 dark:bg-[#171f2a] dark:text-slate-200"
              >
                {BUILTIN_LIBRARY_DOCS.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.yearTag ? `[${doc.yearTag}] ` : ''}
                    {doc.title}
                  </option>
                ))}
              </optgroup>
            </select>
            {pinnedDocId && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setPinnedDocId('');
                }}
                title="Unpin document"
                className="rounded p-0.5 hover:bg-stone-900/10 dark:hover:bg-slate-200/15"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </label>

          {/* Scope & Key Collapsible Trigger */}
          <button
            type="button"
            onClick={() => setShowScopeDrawer((v) => !v)}
            title="Configure target year, radius, context inspection, and session API key"
            className={`ml-auto flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono-num text-[10.5px] font-medium transition-colors ${
              showScopeDrawer
                ? 'border-slate-800 bg-slate-800 text-stone-50 dark:border-[#c9b07d] dark:bg-[#c9b07d] dark:text-[#11161d]'
                : 'border-stone-900/14 bg-stone-50/90 text-stone-700 hover:border-stone-900/25 dark:border-slate-300/18 dark:bg-[#1a222e] dark:text-slate-200 dark:hover:border-slate-300/35'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span>
              Y{targetYear} · {radiusKm}km
            </span>
          </button>
        </div>

        {/* Collapsible Scope, Context & Model Key Drawer */}
        {showScopeDrawer && (
          <div className="mt-2 rounded-xl border border-stone-900/14 bg-stone-50/95 p-2.5 text-[11px] shadow-xs dark:border-slate-300/16 dark:bg-[#121821]">
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-stone-900/10 pb-1.5 dark:border-slate-300/12">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setScopeDrawerTab('scope')}
                  className={`rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                    scopeDrawerTab === 'scope'
                      ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                      : 'text-stone-600 hover:bg-stone-900/6 dark:text-slate-300 dark:hover:bg-slate-200/10'
                  }`}
                >
                  Scope &amp; Context
                </button>
                <button
                  type="button"
                  onClick={() => setScopeDrawerTab('key')}
                  className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                    scopeDrawerTab === 'key'
                      ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                      : 'text-stone-600 hover:bg-stone-900/6 dark:text-slate-300 dark:hover:bg-slate-200/10'
                  }`}
                >
                  <KeyRound className="h-3 w-3" />
                  <span>Model &amp; Key</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowScopeDrawer(false)}
                className="rounded p-0.5 text-stone-500 hover:text-stone-900 dark:text-slate-400 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {scopeDrawerTab === 'scope' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 rounded-lg border border-stone-900/14 bg-stone-100/80 px-2 py-1 dark:border-slate-300/18 dark:bg-[#1a222e]">
                    <span className="text-stone-600 dark:text-slate-400">Year</span>
                    <input
                      type="number"
                      value={targetYear}
                      onChange={(e) => {
                        const v = parseInt(e.target.value, 10);
                        if (!Number.isNaN(v)) setTargetYear(v);
                      }}
                      className="w-14 bg-transparent font-mono-num text-[11px] font-semibold text-stone-950 focus:outline-none dark:text-slate-100"
                    />
                  </label>

                  {targetYear !== activeAgeYear && (
                    <button
                      type="button"
                      onClick={() => setTargetYear(activeAgeYear)}
                      className="rounded-md border border-stone-900/12 px-1.5 py-0.5 text-[10px] font-medium text-teal-900 hover:bg-stone-900/6 dark:border-slate-300/16 dark:text-sky-200 dark:hover:bg-slate-200/10"
                    >
                      Reset to Y{activeAgeYear}
                    </button>
                  )}

                  <label className="flex items-center gap-1.5 rounded-lg border border-stone-900/14 bg-stone-100/80 px-2 py-1 dark:border-slate-300/18 dark:bg-[#1a222e]">
                    <span className="text-stone-600 dark:text-slate-400">Radius</span>
                    <select
                      value={radiusKm}
                      onChange={(e) => setRadiusKm(Number(e.target.value))}
                      className="bg-transparent font-mono-num text-[11px] font-medium text-stone-950 focus:outline-none dark:text-slate-100"
                    >
                      {RADIUS_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r} km
                        </option>
                      ))}
                    </select>
                  </label>

                  <span className="truncate rounded-md bg-amber-800/12 px-2 py-0.5 font-mono-num text-[10px] text-amber-950 dark:bg-[#c9b07d]/18 dark:text-[#ebd8ae]">
                    {chatCtx.resolved.chipLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowContextPreview((v) => !v)}
                    className="flex items-center gap-1 text-[10.5px] font-medium text-teal-900 hover:underline dark:text-sky-300"
                  >
                    {showContextPreview ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                    <Eye className="h-3 w-3" />
                    <span>
                      Inspect prompt &amp; context ({chatCtx.includedCount} entries · ~
                      {chatCtx.approxTokens.toLocaleString()} tok)
                    </span>
                  </button>

                  {activeTalkId && (
                    <button
                      type="button"
                      onClick={() => {
                        const thread = allThreads.find((t) => t.id === activeTalkId);
                        if (thread) {
                          downloadTextFile(
                            `${thread.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'map-talk'}.md`,
                            exportThreadToMarkdown(thread)
                          );
                          return;
                        }
                        const talk = savedTalks.find((t) => t.id === activeTalkId);
                        if (talk) {
                          downloadTextFile(
                            `${talk.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'map-talk'}.md`,
                            formatTalkAsText(talk)
                          );
                        }
                      }}
                      className="flex items-center gap-1 text-[10.5px] font-medium text-stone-700 hover:text-stone-950 dark:text-slate-300 dark:hover:text-white"
                    >
                      <Download className="h-3 w-3" />
                      <span>Export .md</span>
                    </button>
                  )}
                </div>

                {showContextPreview && (
                  <div className="max-h-52 overflow-y-auto rounded-lg border border-stone-900/12 bg-stone-100/90 p-2 font-mono-num text-[10px] leading-relaxed whitespace-pre-wrap text-stone-800 dark:border-slate-300/14 dark:bg-[#0e131b] dark:text-slate-300">
                    {chatCtx.droppedCount > 0 && (
                      <div className="mb-1.5 rounded bg-amber-700/15 px-1.5 py-0.5 text-amber-950 dark:bg-[#c9b07d]/20 dark:text-[#ebd8ae]">
                        {chatCtx.droppedCount} farthest entries trimmed to stay focused.
                      </div>
                    )}
                    {chatCtx.whatItSees}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-900/10 bg-stone-100/80 px-2.5 py-1.5 text-[10.5px] dark:border-slate-300/14 dark:bg-[#1a222e]">
                  <div>
                    <span className="font-semibold text-stone-900 dark:text-slate-100">Server Status: </span>
                    <span className="text-stone-700 dark:text-slate-300">
                      {status?.configured
                        ? `Configured (${status.provider} · ${status.model})`
                        : 'No server API key set'}
                    </span>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] font-medium text-stone-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={preferLocalDesk}
                      onChange={(e) => setPreferLocalDesk(e.target.checked)}
                      className="accent-amber-700 dark:accent-[#c9b07d]"
                    />
                    <span>Prefer Local Desk</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="block text-[10px] font-medium text-stone-600 dark:text-slate-400">
                      Session Provider
                    </span>
                    <select
                      value={sessionCfg.provider}
                      onChange={(e) =>
                        updateSessionCfg({
                          provider: e.target.value as SessionKeyConfig['provider'],
                        })
                      }
                      className="w-full rounded-lg border border-stone-900/15 bg-stone-50 px-2 py-1 text-[11px] text-stone-900 focus:outline-none dark:border-slate-300/20 dark:bg-[#18202b] dark:text-slate-100"
                    >
                      <option value="">Auto-detect</option>
                      <option value="gemini">Gemini</option>
                      <option value="claude">Claude (Anthropic)</option>
                      <option value="openrouter">OpenRouter</option>
                    </select>
                  </label>

                  <label className="space-y-0.5">
                    <span className="block text-[10px] font-medium text-stone-600 dark:text-slate-400">
                      Model Override (optional)
                    </span>
                    <input
                      type="text"
                      value={sessionCfg.model}
                      onChange={(e) => updateSessionCfg({ model: e.target.value })}
                      placeholder="e.g. claude-sonnet-4-20250514"
                      className="w-full rounded-lg border border-stone-900/15 bg-stone-50 px-2 py-1 font-mono-num text-[11px] text-stone-900 placeholder:text-stone-400 focus:outline-none dark:border-slate-300/20 dark:bg-[#18202b] dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                  </label>
                </div>

                <label className="block space-y-0.5">
                  <span className="block text-[10px] font-medium text-stone-600 dark:text-slate-400">
                    Session API Key (sessionStorage only — clears when tab closes)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type={showApiKeyPlain ? 'text' : 'password'}
                      value={sessionCfg.apiKey}
                      onChange={(e) => updateSessionCfg({ apiKey: e.target.value })}
                      placeholder="Paste Gemini, Anthropic, or OpenRouter key…"
                      className="min-w-0 flex-1 rounded-lg border border-stone-900/15 bg-stone-50 px-2 py-1 font-mono-num text-[11px] text-stone-900 placeholder:text-stone-400 focus:outline-none dark:border-slate-300/20 dark:bg-[#18202b] dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKeyPlain((v) => !v)}
                      title={showApiKeyPlain ? 'Hide key' : 'Show key'}
                      className="rounded-lg border border-stone-900/12 p-1.5 text-stone-600 hover:text-stone-950 dark:border-slate-300/18 dark:text-slate-300 dark:hover:text-white"
                    >
                      {showApiKeyPlain ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    {sessionCfg.apiKey && (
                      <button
                        type="button"
                        onClick={() => updateSessionCfg({ apiKey: '', model: '', provider: '' })}
                        className="rounded-lg border border-rose-700/25 px-2 py-1 text-[10.5px] font-medium text-rose-800 hover:bg-rose-700/10 dark:border-rose-400/30 dark:text-rose-300 dark:hover:bg-rose-400/15"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </label>

                {(passcodeNeededPrompt || status?.passcodeRequired) && (
                  <div className="flex items-center gap-2 rounded-lg border border-amber-700/30 bg-amber-100/70 px-2.5 py-1.5 dark:border-amber-400/30 dark:bg-amber-500/12">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-amber-800 dark:text-amber-300" />
                    <input
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Server chat passcode (memory only)"
                      className="min-w-0 flex-1 bg-transparent text-[11px] text-stone-900 placeholder:text-stone-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
                    />
                  </div>
                )}

                <p className="text-[10px] leading-relaxed text-stone-600 dark:text-slate-400">
                  Your session key is kept only in browser <code className="font-mono-num">sessionStorage</code> and
                  forwarded directly to your local <code className="font-mono-num">/api/chat</code> route via request
                  headers. Without a key, the built-in Grounded Story Desk drafts locally from live map data.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Subtle Local Story Desk Status Banner ───────────────────────────── */}
      {usingOfflineDesk && viewTab === 'chat' && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-700/20 bg-amber-100/75 px-3 py-1.5 text-[10.5px] text-amber-950 dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-200">
          <span className="truncate">
            {!hasLiveAi
              ? 'Live AI key not set — running Grounded Story Desk locally'
              : 'Local Grounded Story Desk selected (instant offline drafts)'}
          </span>
          {!hasLiveAi ? (
            <button
              type="button"
              onClick={() => {
                setShowScopeDrawer(true);
                setScopeDrawerTab('key');
              }}
              className="shrink-0 rounded-md border border-amber-800/30 bg-amber-800/12 px-2 py-0.5 text-[10px] font-semibold hover:bg-amber-800/20 dark:border-amber-300/35 dark:bg-amber-400/15 dark:hover:bg-amber-400/25"
            >
              Add Session Key
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setPreferLocalDesk(false)}
              className="shrink-0 rounded-md border border-amber-800/30 bg-amber-800/12 px-2 py-0.5 text-[10px] font-semibold hover:bg-amber-800/20 dark:border-amber-300/35 dark:bg-amber-400/15 dark:hover:bg-amber-400/25"
            >
              Use Live AI
            </button>
          )}
        </div>
      )}

      {/* ── Body: Prompts & Modes OR JSON Injector OR Memory & Past Chats OR Chat Thread ─ */}
      {viewTab === 'prompts' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-stone-900/10 bg-stone-100/80 px-3 py-2 dark:border-slate-300/12 dark:bg-[#141b24]/95">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-900 dark:text-slate-100">
              <SlidersHorizontal className="h-3.5 w-3.5 text-amber-800 dark:text-[#dcc696]" />
              <span>Custom Instructions &amp; Chat Modes</span>
            </div>
            <button
              type="button"
              onClick={() => setViewTab('chat')}
              className="rounded-lg border border-stone-900/14 bg-stone-50 px-2 py-1 text-[10.5px] font-medium text-stone-800 hover:bg-stone-200/70 dark:border-slate-300/18 dark:bg-[#1a222e] dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Back to Chat
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            <ChatPromptsManagerView
              activeModeId={mode}
              customModes={world.customChatModes || []}
              customInstructions={world.chatCustomInstructions || ''}
              stylePrefs={world.chatStylePrefs}
              compiledSystemPrompt={chatCtx.systemPrompt}
              onSelectMode={(modeId) => {
                setMode(modeId);
                onNotify(`Switched chat mode to ${resolveChatMode(modeId, world.customChatModes).label}.`);
              }}
              onUpdateCustomInstructions={(text) => {
                onUpdateChatCustomInstructions?.(text);
              }}
              onUpdateStylePrefs={(patch) => {
                onUpdateChatStylePrefs?.(patch);
              }}
              onUpsertMode={(nextMode) => {
                onUpsertCustomChatMode?.(nextMode);
                onNotify(`Saved chat mode "${nextMode.label}".`);
              }}
              onDeleteOrResetMode={(modeId) => {
                onDeleteOrResetCustomChatMode?.(modeId);
                onNotify('Updated chat mode library.');
              }}
            />
          </div>
        </div>
      ) : viewTab === 'json' ? (
        <ChatJsonInjectorView
          age={activeAge}
          anchor={effectiveAnchor}
          defaultFaction={world.livingWorld?.faction || 'compact'}
          selectedEntity={selectedEntity}
          pinnedEntities={pinnedJsonEntities}
          onTogglePinEntity={handleTogglePinJsonEntity}
          onPreviewGhosts={(ghosts) => onPreviewGhosts?.(ghosts)}
          onFlyTo={onFlyTo}
          onInjectOps={(ops, label) => handleApprovePatchOps(ops, label, 'manual')}
          onStageOps={handleStagePatchOps}
          onSendJsonToAi={(jsonText, instruction) => {
            setAllowMapPatches(true);
            setViewTab('chat');
            const prompt = `${instruction}\n\n\`\`\`json\n${jsonText}\n\`\`\``;
            void handleSend(prompt);
          }}
          onNotify={onNotify}
        />
      ) : viewTab === 'vault' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Vault Sub-Tab Header */}
          <div className="flex items-center justify-between gap-2 border-b border-stone-900/10 bg-stone-100/80 px-3 py-2 dark:border-slate-300/12 dark:bg-[#141b24]/95">
            <div className="flex items-center gap-1 rounded-xl border border-stone-900/10 bg-stone-200/55 p-0.5 dark:border-slate-300/12 dark:bg-[#10161e]">
              <button
                type="button"
                onClick={() => setVaultSubTab('chats')}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                  vaultSubTab === 'chats'
                    ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-700 hover:text-stone-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <History className="h-3 w-3" />
                <span>Chats ({allThreads.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setVaultSubTab('memories')}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                  vaultSubTab === 'memories'
                    ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-700 hover:text-stone-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Brain className="h-3 w-3" />
                <span>Memory ({activeNonArchivedMemoryCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setVaultSubTab('import')}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                  vaultSubTab === 'import'
                    ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-700 hover:text-stone-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Upload className="h-3 w-3" />
                <span>Import</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setViewTab('chat')}
              className="rounded-lg border border-stone-900/14 bg-stone-50 px-2 py-1 text-[10.5px] font-medium text-stone-800 hover:bg-stone-200/70 dark:border-slate-300/18 dark:bg-[#1a222e] dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Back to Chat
            </button>
          </div>

          {/* Sub-Tab 1: Previous Chats */}
          {vaultSubTab === 'chats' && (
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-500 dark:text-slate-400" />
                  <input
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder="Search past chats, places, keywords…"
                    className="w-full rounded-xl border border-stone-900/14 bg-stone-50 py-1.5 pr-2.5 pl-8 text-[11.5px] text-stone-900 placeholder:text-stone-400 focus:border-teal-800/50 focus:outline-none dark:border-slate-300/18 dark:bg-[#18202c] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#c9b07d]/60"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleNewTalk}
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-800 px-2.5 py-1.5 text-[10.5px] font-semibold text-stone-50 hover:bg-slate-700 dark:bg-[#c9b07d] dark:text-[#11161d] dark:hover:bg-[#dcc696]"
                >
                  <Plus className="h-3 w-3" />
                  <span>New</span>
                </button>
              </div>

              {(() => {
                const q = chatSearch.trim().toLowerCase();
                const filtered = allThreads.filter((t) => {
                  if (!q) return true;
                  return (
                    t.title.toLowerCase().includes(q) ||
                    (t.placeName || '').toLowerCase().includes(q) ||
                    (t.mode || '').toLowerCase().includes(q) ||
                    (t.tags || []).some((tag) => tag.toLowerCase().includes(q)) ||
                    t.messages.some((m) => m.text.toLowerCase().includes(q))
                  );
                });

                if (filtered.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-stone-900/16 bg-stone-50/60 p-5 text-center text-xs text-stone-600 dark:border-slate-300/18 dark:bg-[#18202c]/60 dark:text-slate-400">
                      {allThreads.length === 0
                        ? 'No previous chats yet. Start writing, or switch to Import to load ChatGPT, Claude, or Markdown transcripts.'
                        : 'No chats match your search.'}
                    </div>
                  );
                }

                return filtered.map((thread) => {
                  const dateLabel = (thread.updatedAt || thread.createdAt || '').slice(0, 10);
                  const threadModeMeta = resolveChatMode(thread.mode, world.customChatModes);
                  return (
                    <div
                      key={thread.id}
                      className={`rounded-xl border p-2.5 text-xs transition-colors ${
                        thread.id === activeTalkId
                          ? 'border-teal-800/40 bg-teal-900/8 dark:border-[#c9b07d]/45 dark:bg-[#c9b07d]/12'
                          : 'border-stone-900/12 bg-stone-50/85 hover:border-stone-900/25 dark:border-slate-300/14 dark:bg-[#1a222f]/90 dark:hover:border-slate-300/28'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenThread(thread)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-semibold text-stone-950 dark:text-slate-100">
                            {thread.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono-num text-[10px] text-stone-600 dark:text-slate-400">
                            {thread.mode && (
                              <span className="rounded bg-stone-900/8 px-1.5 py-0.2 font-sans text-[9.5px] font-semibold text-stone-800 dark:bg-slate-200/12 dark:text-slate-200">
                                {threadModeMeta.shortLabel}
                              </span>
                            )}
                            {thread.parentThreadTitle && (
                              <span
                                title={`Branched from ${thread.parentThreadTitle}`}
                                className="inline-flex items-center gap-0.5 rounded bg-violet-700/12 px-1.5 py-0.2 font-sans text-[9.5px] font-medium text-violet-900 dark:bg-violet-400/18 dark:text-violet-200"
                              >
                                <GitBranch className="h-2.5 w-2.5" />
                                <span>Branch</span>
                              </span>
                            )}
                            {thread.importedFrom && (
                              <span className="rounded bg-teal-900/10 px-1.5 py-0.2 font-sans text-[9.5px] font-medium text-teal-900 dark:bg-sky-400/15 dark:text-sky-200">
                                {thread.importedFrom}
                              </span>
                            )}
                            <span>{thread.placeName}</span>
                            <span>·</span>
                            <span>Y{thread.targetYear}</span>
                            <span>·</span>
                            <span>{thread.messages.length} msgs</span>
                            {dateLabel && (
                              <>
                                <span>·</span>
                                <span>{dateLabel}</span>
                              </>
                            )}
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDistillThread(thread)}
                            title="Distill key canon & tensions into World Memory Cards"
                            className="rounded p-1 text-amber-900 hover:bg-amber-800/14 dark:text-[#dcc696] dark:hover:bg-[#c9b07d]/20"
                          >
                            <Wand2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadTextFile(
                                `${thread.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'map-talk'}.md`,
                                exportThreadToMarkdown(thread)
                              )
                            }
                            title="Export chat as Obsidian Markdown (.md)"
                            className="rounded p-1 text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-400 dark:hover:bg-slate-200/10 dark:hover:text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteTalkId === thread.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteTalk(thread.id)}
                                className="rounded bg-rose-700 px-1.5 py-0.5 text-[10px] font-medium text-white hover:bg-rose-800"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTalkId(null)}
                                className="rounded px-1.5 py-0.5 text-[10px] text-stone-600 hover:bg-stone-900/8 dark:text-slate-300 dark:hover:bg-slate-200/10"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTalkId(thread.id)}
                              title="Delete chat"
                              className="rounded p-1 text-stone-600 hover:bg-rose-700/12 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-400/15 dark:hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          )}

          {/* Sub-Tab 2: World Memory Cards */}
          {vaultSubTab === 'memories' && (
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative min-w-[150px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-500 dark:text-slate-400" />
                  <input
                    value={memorySearch}
                    onChange={(e) => setMemorySearch(e.target.value)}
                    placeholder="Filter memory cards…"
                    className="w-full rounded-xl border border-stone-900/14 bg-stone-50 py-1.5 pr-2.5 pl-8 text-[11.5px] text-stone-900 placeholder:text-stone-400 focus:border-teal-800/50 focus:outline-none dark:border-slate-300/18 dark:bg-[#18202c] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#c9b07d]/60"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewMemoryForm((v) => !v)}
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-800 px-2.5 py-1.5 text-[10.5px] font-semibold text-stone-50 hover:bg-slate-700 dark:bg-[#c9b07d] dark:text-[#11161d] dark:hover:bg-[#dcc696]"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Card</span>
                </button>
                <button
                  type="button"
                  onClick={handleSweepExpired}
                  title="Move expired working notes into Archived without deleting them"
                  className={`flex shrink-0 items-center gap-1 rounded-xl border px-2 py-1.5 text-[10.5px] font-semibold transition-colors ${
                    expiredMemoryCount > 0
                      ? 'border-amber-700/40 bg-amber-600/15 text-amber-950 hover:bg-amber-600/25 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-200'
                      : 'border-stone-900/14 bg-stone-50 text-stone-600 hover:bg-stone-200/70 dark:border-slate-300/16 dark:bg-[#1a222e] dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <Archive className="h-3 w-3" />
                  <span>Archive Expired{expiredMemoryCount > 0 ? ` (${expiredMemoryCount})` : ''}</span>
                </button>
              </div>

              {/* Lifecycle Filter Chips */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all_active', label: 'Active Vault' },
                    { id: 'pinned', label: 'Pinned' },
                    { id: 'active', label: 'Active' },
                    { id: 'expiring', label: 'Expiring' },
                    { id: 'archived', label: 'Archived' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setMemoryFilter(chip.id)}
                    className={`rounded-lg px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      memoryFilter === chip.id
                        ? 'bg-slate-800 text-stone-50 dark:bg-[#c9b07d] dark:text-[#11161d]'
                        : 'border border-stone-900/12 bg-stone-50 text-stone-700 hover:bg-stone-200/70 dark:border-slate-300/16 dark:bg-[#1a222f] dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {/* Inline Create Memory Card Form */}
              {showNewMemoryForm && (
                <form
                  onSubmit={handleCreateMemorySubmit}
                  className="space-y-2 rounded-xl border border-amber-800/30 bg-stone-50 p-2.5 text-[11px] dark:border-[#c9b07d]/35 dark:bg-[#161e2a]"
                >
                  <div className="flex items-center justify-between font-semibold text-stone-900 dark:text-slate-100">
                    <span>New Memory Card</span>
                    <button
                      type="button"
                      onClick={() => setShowNewMemoryForm(false)}
                      className="text-stone-500 hover:text-stone-900 dark:text-slate-400 dark:hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    value={newMemTitle}
                    onChange={(e) => setNewMemTitle(e.target.value)}
                    placeholder="Concise canon fact, tension, or working note title…"
                    className="w-full rounded-lg border border-stone-900/14 bg-white px-2.5 py-1.5 text-[11.5px] text-stone-900 focus:border-teal-800/50 focus:outline-none dark:border-slate-300/18 dark:bg-[#111720] dark:text-slate-100"
                  />
                  <textarea
                    rows={2}
                    value={newMemBody}
                    onChange={(e) => setNewMemBody(e.target.value)}
                    placeholder="Atomic detail to remember (kept compact so prompts stay sharp)…"
                    className="w-full resize-none rounded-lg border border-stone-900/14 bg-white px-2.5 py-1.5 text-[11.5px] text-stone-900 focus:border-teal-800/50 focus:outline-none dark:border-slate-300/18 dark:bg-[#111720] dark:text-slate-100"
                  />
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      value={newMemKind}
                      onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}
                      className="rounded-lg border border-stone-900/14 bg-white px-2 py-1 text-[10.5px] text-stone-900 dark:border-slate-300/18 dark:bg-[#111720] dark:text-slate-100"
                    >
                      {(Object.keys(MEMORY_KIND_META) as MemoryKind[]).map((k) => (
                        <option key={k} value={k}>
                          {MEMORY_KIND_META[k].label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newMemPreset}
                      onChange={(e) =>
                        setNewMemPreset(e.target.value as 'pinned' | 'active' | '7d' | '14d' | '30d')
                      }
                      className="rounded-lg border border-stone-900/14 bg-white px-2 py-1 text-[10.5px] text-stone-900 dark:border-slate-300/18 dark:bg-[#111720] dark:text-slate-100"
                    >
                      <option value="pinned">Pinned Canon</option>
                      <option value="active">Active Memory</option>
                      <option value="7d">Expiring (7d)</option>
                      <option value="14d">Expiring (14d)</option>
                      <option value="30d">Expiring (30d)</option>
                    </select>
                    <select
                      value={newMemScope}
                      onChange={(e) => setNewMemScope(e.target.value as WorldMemoryEntry['scope'])}
                      className="rounded-lg border border-stone-900/14 bg-white px-2 py-1 text-[10.5px] text-stone-900 dark:border-slate-300/18 dark:bg-[#111720] dark:text-slate-100"
                    >
                      <option value="region">Region (Anchor)</option>
                      <option value="age">Current Age</option>
                      <option value="world">Whole World</option>
                    </select>
                  </div>
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowNewMemoryForm(false)}
                      className="rounded-lg px-2.5 py-1 text-[10.5px] text-stone-600 hover:bg-stone-200/70 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!newMemTitle.trim() && !newMemBody.trim()}
                      className="rounded-lg bg-slate-800 px-3 py-1 text-[10.5px] font-semibold text-stone-50 hover:bg-slate-700 disabled:opacity-40 dark:bg-[#c9b07d] dark:text-[#11161d]"
                    >
                      Save Card
                    </button>
                  </div>
                </form>
              )}

              {/* Memory Cards List */}
              {(() => {
                const q = memorySearch.trim().toLowerCase();
                const filtered = effectiveMemories.filter((m) => {
                  if (memoryFilter === 'all_active' && m.lifecycle === 'archived') return false;
                  if (memoryFilter !== 'all_active' && m.lifecycle !== memoryFilter) return false;
                  if (!q) return true;
                  return (
                    m.title.toLowerCase().includes(q) ||
                    m.body.toLowerCase().includes(q) ||
                    (m.tags || []).some((t) => t.toLowerCase().includes(q))
                  );
                });

                if (filtered.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-stone-900/16 bg-stone-50/60 p-5 text-center text-xs text-stone-600 dark:border-slate-300/18 dark:bg-[#18202c]/60 dark:text-slate-400">
                      {effectiveMemories.length === 0
                        ? 'No Memory Cards yet. Click "Pin to Memory" on any assistant reply, distill a chat, or add a canon card above.'
                        : 'No memory cards match this filter.'}
                    </div>
                  );
                }

                return filtered.map((m) => {
                  const kindMeta = MEMORY_KIND_META[m.kind];
                  const expired = isMemoryExpired(m);
                  const inContext = includeMemory && injectedMemoryIdSet.has(m.id);

                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-2.5 text-xs transition-colors ${
                        inContext
                          ? 'border-amber-800/35 bg-amber-50/70 dark:border-[#c9b07d]/40 dark:bg-[#1f2633]'
                          : 'border-stone-900/12 bg-stone-50/90 dark:border-slate-300/14 dark:bg-[#1a222f]/90'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: kindMeta?.color || '#8c7042' }}
                            />
                            <span className="font-semibold text-stone-950 dark:text-slate-100">
                              {m.title}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1 font-mono-num text-[9.5px]">
                            <span className="rounded bg-stone-900/8 px-1.5 py-0.5 text-stone-700 dark:bg-slate-200/12 dark:text-slate-200">
                              {kindMeta?.short || m.kind}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-semibold ${
                                m.lifecycle === 'pinned'
                                  ? 'bg-amber-800/15 text-amber-950 dark:bg-[#c9b07d]/25 dark:text-[#f0ddb4]'
                                  : m.lifecycle === 'expiring'
                                    ? expired
                                      ? 'bg-rose-700/15 text-rose-900 dark:bg-rose-500/20 dark:text-rose-200'
                                      : 'bg-amber-600/15 text-amber-900 dark:bg-amber-400/18 dark:text-amber-200'
                                    : m.lifecycle === 'archived'
                                      ? 'bg-stone-300/70 text-stone-600 dark:bg-slate-700/70 dark:text-slate-400'
                                      : 'bg-teal-900/10 text-teal-900 dark:bg-sky-400/15 dark:text-sky-200'
                              }`}
                            >
                              {expired
                                ? 'Expired'
                                : MEMORY_LIFECYCLE_META[m.lifecycle]?.label || m.lifecycle}
                            </span>
                            {inContext && (
                              <span className="rounded bg-emerald-700/14 px-1.5 py-0.5 font-semibold text-emerald-900 dark:bg-emerald-400/18 dark:text-emerald-200">
                                In Context
                              </span>
                            )}
                            {m.expiresAt && m.lifecycle === 'expiring' && !expired && (
                              <span className="text-stone-500 dark:text-slate-400">
                                exp {m.expiresAt.slice(0, 10)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <p className="mt-1.5 line-clamp-3 text-[11px] leading-relaxed text-stone-700 dark:text-slate-300">
                        {m.body}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-stone-900/8 pt-1.5 text-[10px] dark:border-slate-300/10">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateMemory(m.id, {
                              lifecycle: m.lifecycle === 'pinned' ? 'active' : 'pinned',
                              expiresAt: undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-stone-900/12 bg-stone-100 px-1.5 py-0.5 font-medium text-stone-800 hover:bg-stone-200 dark:border-slate-300/16 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          {m.lifecycle === 'pinned' ? (
                            <>
                              <PinOff className="h-2.5 w-2.5" />
                              <span>Unpin</span>
                            </>
                          ) : (
                            <>
                              <Pin className="h-2.5 w-2.5" />
                              <span>Pin</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateMemory(m.id, {
                              lifecycle: 'expiring',
                              expiresAt: createMemoryExpiryIso(7),
                            })
                          }
                          title="Set as expiring note (7 days)"
                          className="inline-flex items-center gap-0.5 rounded-md border border-stone-900/12 bg-stone-100 px-1.5 py-0.5 font-mono-num text-stone-700 hover:bg-stone-200 dark:border-slate-300/16 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          <Clock className="h-2.5 w-2.5" />
                          <span>7d</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateMemory(m.id, {
                              lifecycle: 'expiring',
                              expiresAt: createMemoryExpiryIso(30),
                            })
                          }
                          title="Set as expiring note (30 days)"
                          className="inline-flex items-center gap-0.5 rounded-md border border-stone-900/12 bg-stone-100 px-1.5 py-0.5 font-mono-num text-stone-700 hover:bg-stone-200 dark:border-slate-300/16 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          <Clock className="h-2.5 w-2.5" />
                          <span>30d</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateMemory(m.id, {
                              lifecycle: m.lifecycle === 'archived' ? 'active' : 'archived',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-stone-900/12 bg-stone-100 px-1.5 py-0.5 text-stone-700 hover:bg-stone-200 dark:border-slate-300/16 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          {m.lifecycle === 'archived' ? (
                            <>
                              <RotateCcw className="h-2.5 w-2.5" />
                              <span>Restore</span>
                            </>
                          ) : (
                            <>
                              <Archive className="h-2.5 w-2.5" />
                              <span>Archive</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMemory(m.id)}
                          title="Delete memory card"
                          className="ml-auto rounded p-1 text-stone-500 hover:bg-rose-700/12 hover:text-rose-700 dark:text-slate-400 dark:hover:bg-rose-400/15 dark:hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          )}

          {/* Sub-Tab 3: Import Chat / Transcript / Knowledge Pack */}
          {vaultSubTab === 'import' && (
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
              <div className="rounded-xl border border-stone-900/12 bg-stone-50/90 p-3 dark:border-slate-300/14 dark:bg-[#1a222f]/90">
                <div className="font-semibold text-stone-950 dark:text-slate-100">
                  Import External Chats, Notes &amp; Memory
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-stone-600 dark:text-slate-400">
                  Upload or paste ChatGPT <code className="font-mono-num">conversations.json</code>,
                  Claude exports, Atlas Knowledge Packs, Obsidian Markdown with YAML frontmatter, or
                  raw <code className="font-mono-num">User: / Assistant:</code> transcripts.
                </p>

                <input
                  ref={importFileInputRef}
                  type="file"
                  accept=".json,.md,.markdown,.txt"
                  className="hidden"
                  onChange={handleImportFilePick}
                />

                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-900/16 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-900 hover:bg-stone-100 dark:border-slate-300/20 dark:bg-[#121821] dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Choose File (.json / .md / .txt)</span>
                  </button>
                  {importFileName && (
                    <span className="truncate font-mono-num text-[10.5px] text-teal-900 dark:text-sky-300">
                      {importFileName}
                    </span>
                  )}
                </div>

                <textarea
                  rows={6}
                  value={importDraftText}
                  onChange={(e) => setImportDraftText(e.target.value)}
                  placeholder={'Paste ChatGPT/Claude JSON, Obsidian YAML Markdown, or a transcript:\n\nUser: What happens if the Maritsa bridge falls?\nAssistant: Supply shifts south to coastal barges...'}
                  className="mt-2.5 w-full resize-y rounded-xl border border-stone-900/14 bg-white p-2.5 font-mono-num text-[11px] leading-relaxed text-stone-900 placeholder:text-stone-400 focus:border-teal-800/50 focus:outline-none dark:border-slate-300/18 dark:bg-[#111720] dark:text-slate-100 dark:placeholder:text-slate-500"
                />

                {importPreview && (
                  <div className="mt-2.5 rounded-xl border border-teal-800/25 bg-teal-900/8 p-2.5 dark:border-sky-300/30 dark:bg-sky-400/12">
                    <div className="text-[11px] font-semibold text-teal-950 dark:text-sky-100">
                      {importPreview.summary}
                    </div>
                    {importPreview.threads.length > 0 && (
                      <div className="mt-1 space-y-0.5 text-[10.5px] text-stone-700 dark:text-slate-300">
                        {importPreview.threads.slice(0, 4).map((t) => (
                          <div key={t.id} className="truncate">
                            • Chat: <strong>{t.title}</strong> ({t.messages.length} turns)
                          </div>
                        ))}
                        {importPreview.threads.length > 4 && (
                          <div className="text-[10px] opacity-75">
                            + {importPreview.threads.length - 4} more chat(s)
                          </div>
                        )}
                      </div>
                    )}
                    {importPreview.memories.length > 0 && (
                      <div className="mt-1 text-[10.5px] text-stone-700 dark:text-slate-300">
                        • {importPreview.memories.length} memory card(s) ready
                      </div>
                    )}
                    {importPreview.docs.length > 0 && (
                      <div className="mt-1 text-[10.5px] text-stone-700 dark:text-slate-300">
                        • {importPreview.docs.length} Library document(s) ready
                      </div>
                    )}
                    <div className="mt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setImportDraftText('');
                          setImportFileName(undefined);
                        }}
                        className="rounded-lg px-2 py-1 text-[10.5px] text-stone-600 hover:bg-stone-200/70 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={handleCommitImport}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1 text-[11px] font-semibold text-stone-50 hover:bg-slate-700 dark:bg-[#c9b07d] dark:text-[#11161d] dark:hover:bg-[#dcc696]"
                      >
                        <Check className="h-3 w-3" />
                        <span>Import Into World</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 space-y-3.5 overflow-y-auto px-3.5 py-3.5">
          {/* Active Branch Lineage Banner */}
          {activeBranchMeta?.parentThreadTitle && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-700/25 bg-violet-600/10 px-2.5 py-1.5 text-[11px] text-violet-950 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-200">
              <span className="flex min-w-0 items-center gap-1.5">
                <GitBranch className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  Branched from <strong>{activeBranchMeta.parentThreadTitle}</strong>
                </span>
              </span>
              {activeBranchMeta.parentThreadId &&
                allThreads.some((t) => t.id === activeBranchMeta.parentThreadId) && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = allThreads.find((t) => t.id === activeBranchMeta.parentThreadId);
                      if (parent) handleOpenThread(parent);
                    }}
                    className="shrink-0 rounded-md border border-violet-700/30 bg-white/70 px-2 py-0.5 text-[10px] font-semibold hover:bg-white dark:border-violet-300/35 dark:bg-violet-950/50 dark:hover:bg-violet-900/60"
                  >
                    Open Parent
                  </button>
                )}
            </div>
          )}

          {/* Empty State with Mode Descriptor & Smart Starter Prompts */}
          {messages.length === 0 && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-stone-900/12 bg-stone-50/90 p-3.5 dark:border-slate-300/14 dark:bg-[#1a222f]/90">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-800/12 text-amber-900 dark:bg-[#c9b07d]/18 dark:text-[#dcc696]">
                      {renderChatModeIcon(currentModeMeta.iconHint, 'h-3.5 w-3.5')}
                    </span>
                    <div className="font-display text-[14px] font-semibold text-stone-950 dark:text-slate-50">
                      {currentModeMeta.label}
                      {mode === 'in_universe' && (
                        <span className="ml-1.5 font-sans text-[11px] font-medium text-amber-800 dark:text-[#dcc696]">
                          · {IN_UNIVERSE_VOICE_META[voice].shortLabel}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewTab('prompts')}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-900/12 bg-stone-100/90 px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:border-amber-700/40 hover:text-stone-950 dark:border-slate-300/15 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:text-white"
                  >
                    <SlidersHorizontal className="h-2.5 w-2.5" />
                    <span>Edit Instructions</span>
                  </button>
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-stone-700 dark:text-slate-300">
                  {currentModeMeta.description}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-num text-[10.5px] text-stone-600 dark:text-slate-400">
                  <span>{chatCtx.includedCount} nearby entries</span>
                  <span>·</span>
                  <span>{radiusKm} km radius</span>
                  <span>·</span>
                  <span>Year {targetYear}</span>
                  {pinnedDoc && (
                    <>
                      <span>·</span>
                      <span className="text-amber-900 dark:text-[#dcc696]">
                        Pinned: {pinnedDoc.title}
                      </span>
                    </>
                  )}
                </div>
                {!chatCtx.resolved.exactYearMatch && (
                  <div className="mt-2 rounded-lg border border-amber-700/25 bg-amber-100/70 px-2.5 py-1.5 text-[11px] text-amber-950 dark:border-amber-400/25 dark:bg-amber-500/12 dark:text-amber-200">
                    Year {targetYear} has no map page yet — starting from {chatCtx.resolved.chipLabel}.
                  </div>
                )}
              </div>

              {/* 1-Click Starter Prompts */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 px-0.5 text-[10.5px] font-semibold tracking-wide uppercase text-stone-600 dark:text-slate-400">
                  <Lightbulb className="h-3 w-3 text-amber-700 dark:text-[#dcc696]" />
                  <span>Grounded Starters for {chatCtx.placeName}</span>
                </div>
                <div className={expanded ? 'grid grid-cols-1 gap-2 sm:grid-cols-3' : 'space-y-1.5'}>
                  {starterPrompts.map((item, idx) => (
                    <button
                      key={`${mode}-${voice}-${idx}`}
                      type="button"
                      onClick={() => void handleSend(item.prompt)}
                      className="group flex flex-col items-start rounded-xl border border-stone-900/12 bg-stone-50/90 p-2.5 text-left transition-all hover:border-teal-800/35 hover:bg-stone-100 dark:border-slate-300/14 dark:bg-[#19212e]/90 dark:hover:border-[#c9b07d]/45 dark:hover:bg-[#1f2938]"
                    >
                      <span className="text-[11.5px] font-semibold text-stone-900 group-hover:text-teal-900 dark:text-slate-100 dark:group-hover:text-[#ecd8ac]">
                        {item.label}
                      </span>
                      <span className="mt-1 line-clamp-2 text-[11px] leading-snug text-stone-600 dark:text-slate-400">
                        {item.prompt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Conversation Messages */}
          {messages.map((m, msgIdx) => {
            const isUser = m.role === 'user';
            const msgMode = m.mode || mode;
            const msgModeMeta = resolveChatMode(msgMode, world.customChatModes);
            const msgVoice = m.voice;
            const isEditing = editingMsgId === m.id;
            const hasFollowing = msgIdx < messages.length - 1;
            const useSerifForMsg =
              editorialSerif && (msgMode === 'narrative' || msgMode === 'in_universe');

            if (isUser) {
              return (
                <div key={m.id} className="group flex flex-col items-end gap-1">
                  <div
                    className={`rounded-2xl rounded-br-md border border-slate-900/20 bg-slate-800 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-stone-50 shadow-xs dark:border-sky-300/25 dark:bg-[#243447] dark:text-[#f0f5fa] ${
                      isEditing ? 'w-full' : expanded ? 'max-w-[78%]' : 'max-w-[88%]'
                    }`}
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={3}
                          value={editingMsgDraft}
                          onChange={(e) => setEditingMsgDraft(e.target.value)}
                          className="w-full resize-y rounded-lg border border-slate-500/50 bg-slate-900/70 p-2 text-[12px] leading-relaxed text-white focus:border-amber-300 focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(null);
                              setEditingMsgDraft('');
                            }}
                            className="rounded-lg px-2 py-1 text-[10.5px] font-medium text-slate-300 hover:bg-white/10 hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveMessageEdit(m.id, false)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-white/20"
                          >
                            <Check className="h-3 w-3" />
                            <span>Save Only</span>
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => handleSaveMessageEdit(m.id, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#c9b07d] px-2.5 py-1 text-[10.5px] font-semibold text-[#11161d] hover:bg-[#dcc696] disabled:opacity-50"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Save &amp; Re-Run</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="whitespace-pre-wrap break-words">{m.text}</div>
                        {m.editedAt && (
                          <div className="mt-1 text-right font-mono-num text-[9px] text-slate-300/75">
                            edited
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-1 pr-1 text-[10px] text-stone-500 opacity-80 transition-opacity group-hover:opacity-100 dark:text-slate-400">
                      <button
                        type="button"
                        onClick={() => handleStartEditMessage(m)}
                        title="Edit prompt (save in place or re-run from here)"
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-stone-900/8 hover:text-stone-900 dark:hover:bg-slate-200/10 dark:hover:text-slate-100"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBranchFromMessage(m.id)}
                        title="Fork a new conversation branch up to this prompt"
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-violet-700/12 hover:text-violet-900 dark:hover:bg-violet-400/15 dark:hover:text-violet-200"
                      >
                        <GitBranch className="h-2.5 w-2.5" />
                        <span>Branch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(m.id, false)}
                        title="Delete this message"
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-rose-700/12 hover:text-rose-800 dark:hover:bg-rose-400/15 dark:hover:text-rose-300"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            const libDone = actionFeedback[`lib-${m.id}`];
            const pinDone = actionFeedback[`pin-${m.id}`];
            const tlDone = actionFeedback[`tl-${m.id}`];
            const memDone = actionFeedback[`mem-${m.id}`];
            const mem14Done = actionFeedback[`mem14-${m.id}`];
            const copyDone = actionFeedback[`copy-${m.id}`];

            return (
              <article
                key={m.id}
                className="rounded-2xl border border-stone-900/12 bg-stone-50/95 px-4 py-3 text-stone-900 shadow-xs dark:border-slate-300/15 dark:bg-[#1b232f]/95 dark:text-slate-100"
              >
                {/* Assistant Card Metadata Strip + Message Controls */}
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-stone-900/8 pb-1.5 text-[10px] dark:border-slate-300/10">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md bg-stone-900/7 px-1.5 py-0.5 font-semibold text-stone-800 dark:bg-slate-200/10 dark:text-slate-200">
                      {renderChatModeIcon(msgModeMeta.iconHint, 'h-2.5 w-2.5')}
                      <span>{msgModeMeta.shortLabel}</span>
                    </span>
                    {msgMode === 'in_universe' && msgVoice && (
                      <span className="rounded-md bg-amber-800/12 px-1.5 py-0.5 font-medium text-amber-950 dark:bg-[#c9b07d]/18 dark:text-[#ebd8ae]">
                        {IN_UNIVERSE_VOICE_META[msgVoice].shortLabel}
                      </span>
                    )}
                    <span
                      className={`font-mono-num ${
                        m.source === 'offline_desk'
                          ? 'text-amber-800 dark:text-amber-300'
                          : 'text-teal-900 dark:text-sky-300'
                      }`}
                    >
                      {m.source === 'offline_desk'
                        ? 'Story Desk · Local'
                        : m.modelLabel || 'Live AI'}
                    </span>
                    {m.editedAt && (
                      <span className="rounded bg-stone-900/6 px-1 py-0.2 font-mono-num text-[9px] text-stone-500 dark:bg-slate-200/10 dark:text-slate-400">
                        edited
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 text-stone-500 dark:text-slate-400">
                    {m.targetYear != null && (
                      <span className="mr-1 font-mono-num">Y{m.targetYear}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStartEditMessage(m)}
                      title="Edit this reply in place"
                      className="rounded p-1 hover:bg-stone-900/8 hover:text-stone-900 dark:hover:bg-slate-200/10 dark:hover:text-white"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => handleRegenerateMessage(m.id)}
                      title="Regenerate this reply using the current mode & custom instructions"
                      className="rounded p-1 hover:bg-stone-900/8 hover:text-stone-900 disabled:opacity-40 dark:hover:bg-slate-200/10 dark:hover:text-white"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBranchFromMessage(m.id)}
                      title="Branch into a new saved chat thread from this message"
                      className="rounded p-1 hover:bg-violet-700/12 hover:text-violet-900 dark:hover:bg-violet-400/15 dark:hover:text-violet-200"
                    >
                      <GitBranch className="h-3 w-3" />
                    </button>
                    {hasFollowing && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(m.id, true)}
                        title="Trim this message and everything below it"
                        className="rounded px-1 py-0.5 text-[9.5px] font-medium hover:bg-rose-700/12 hover:text-rose-800 dark:hover:bg-rose-400/15 dark:hover:text-rose-300"
                      >
                        Trim
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteMessage(m.id, false)}
                      title="Delete this reply"
                      className="rounded p-1 hover:bg-rose-700/12 hover:text-rose-800 dark:hover:bg-rose-400/15 dark:hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Inline Reply Editor OR Pure-React Markdown Body + Inline Patch Card */}
                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      rows={6}
                      value={editingMsgDraft}
                      onChange={(e) => setEditingMsgDraft(e.target.value)}
                      className="w-full resize-y rounded-xl border border-stone-900/18 bg-white p-2.5 text-[12px] leading-relaxed text-stone-900 focus:border-teal-800/50 focus:outline-none dark:border-slate-300/20 dark:bg-[#111720] dark:text-slate-100 dark:focus:border-[#c9b07d]/60"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(null);
                          setEditingMsgDraft('');
                        }}
                        className="rounded-lg px-2.5 py-1 text-[10.5px] font-medium text-stone-600 hover:bg-stone-200/70 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveMessageEdit(m.id, false)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[10.5px] font-semibold text-stone-50 hover:bg-slate-700 dark:bg-[#c9b07d] dark:text-[#11161d] dark:hover:bg-[#dcc696]"
                      >
                        <Check className="h-3 w-3" />
                        <span>Save Edit</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const extracted = activeAge
                      ? extractPatchBlocksFromMarkdown(
                          m.text,
                          activeAge,
                          m.anchor || effectiveAnchor,
                          world.livingWorld?.faction || 'compact'
                        )
                      : { displayMarkdown: m.text, ops: [], rawBlocks: [], errors: [] };
                    return (
                      <>
                        <ChatMarkdown
                          content={extracted.displayMarkdown || m.text}
                          editorialSerif={useSerifForMsg}
                        />
                        {extracted.ops.length > 0 && (
                          <ChatPatchApprovalCard
                            messageId={m.id}
                            initialOps={extracted.ops}
                            initialRawJson={extracted.rawBlocks.join('\n\n')}
                            age={activeAge}
                            fallbackAnchor={m.anchor || effectiveAnchor}
                            defaultFaction={world.livingWorld?.faction || 'compact'}
                            onPreviewGhosts={(ghosts) => onPreviewGhosts?.(ghosts)}
                            onFlyTo={onFlyTo}
                            onApproveOps={(ops, label) => handleApprovePatchOps(ops, label, 'ai')}
                            onForkWhatIf={
                              onForkWhatIf
                                ? (ops, branchTitle) => {
                                    const batch = ops
                                      .filter((o) => Boolean(o.command || (o.recipes && o.recipes.length)))
                                      .map((o) => ({ command: o.command, recipes: o.recipes }));
                                    if (batch.length) onForkWhatIf(batch, branchTitle, { source: 'ai' });
                                  }
                                : undefined
                            }
                            onStageOps={handleStagePatchOps}
                            onUndo={onUndo}
                          />
                        )}
                      </>
                    );
                  })()
                )}

                {/* Turn Chat Into World Canon Action Bar */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-stone-900/10 pt-2 dark:border-slate-300/12">
                  <button
                    type="button"
                    onClick={() => handlePinReplyToMemory(m, false)}
                    title="Pin a distilled Pinned Canon card into World Memory Vault"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                      memDone
                        ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                        : 'border-amber-800/30 bg-amber-700/10 text-amber-950 hover:bg-amber-700/18 dark:border-[#c9b07d]/40 dark:bg-[#c9b07d]/16 dark:text-[#f0ddb4] dark:hover:bg-[#c9b07d]/25'
                    }`}
                  >
                    {memDone ? <Check className="h-3 w-3" /> : <Brain className="h-3 w-3" />}
                    <span>{memDone || 'Pin to Memory'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePinReplyToMemory(m, true)}
                    title="Save as a 14-day Expiring Working Note in World Memory Vault"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                      mem14Done
                        ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                        : 'border-stone-900/12 bg-stone-100/90 text-stone-700 hover:bg-stone-200/80 hover:text-stone-950 dark:border-slate-300/16 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700/90 dark:hover:text-white'
                    }`}
                  >
                    {mem14Done ? <Check className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                    <span>{mem14Done || '14d Note'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSaveReplyToLibrary(m)}
                    title="Save this reply directly into the World Library"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                      libDone
                        ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                        : 'border-stone-900/12 bg-stone-100/90 text-stone-800 hover:bg-stone-200/80 hover:text-stone-950 dark:border-slate-300/16 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/90 dark:hover:text-white'
                    }`}
                  >
                    {libDone ? <Check className="h-3 w-3" /> : <BookPlus className="h-3 w-3" />}
                    <span>{libDone || 'Save to Library'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStampReplyAsStoryPin(m)}
                    title="Stamp a Story Pin onto the map at the anchor or selected entity"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                      pinDone
                        ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                        : 'border-stone-900/12 bg-stone-100/90 text-stone-800 hover:bg-stone-200/80 hover:text-stone-950 dark:border-slate-300/16 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/90 dark:hover:text-white'
                    }`}
                  >
                    {pinDone ? <Check className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
                    <span>{pinDone || 'Stamp Story Pin'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddReplyToTimeline(m)}
                    title={`Log a chronicle event for Year ${m.targetYear ?? targetYear}`}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                      tlDone
                        ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                        : 'border-stone-900/12 bg-stone-100/90 text-stone-800 hover:bg-stone-200/80 hover:text-stone-950 dark:border-slate-300/16 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/90 dark:hover:text-white'
                    }`}
                  >
                    {tlDone ? <Check className="h-3 w-3" /> : <CalendarPlus className="h-3 w-3" />}
                    <span>{tlDone || 'Add to Timeline'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyReply(m)}
                    title="Copy Markdown reply"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                      copyDone
                        ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                        : 'border-stone-900/12 bg-stone-100/90 text-stone-700 hover:bg-stone-200/80 hover:text-stone-950 dark:border-slate-300/16 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700/90 dark:hover:text-white'
                    }`}
                  >
                    {copyDone ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copyDone || 'Copy'}</span>
                  </button>

                  {hasLiveAi && (
                    <button
                      type="button"
                      disabled={extractingMsgId === m.id}
                      onClick={() => void handleKeepThis(m)}
                      title="Extract structured map unit, node, and corridor proposals into the review tray"
                      className="ml-auto inline-flex items-center gap-1 rounded-lg border border-teal-800/30 bg-teal-900/10 px-2 py-1 text-[10.5px] font-semibold text-teal-950 transition-colors hover:bg-teal-900/18 disabled:opacity-50 dark:border-sky-300/35 dark:bg-sky-400/14 dark:text-sky-200 dark:hover:bg-sky-400/22"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>
                        {extractingMsgId === m.id ? 'Extracting…' : 'Extract Proposals'}
                      </span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          {sending && (
            <div className="mr-6 flex items-center gap-2 rounded-2xl border border-stone-900/12 bg-stone-50/90 px-3.5 py-2.5 text-xs text-stone-600 dark:border-slate-300/14 dark:bg-[#1a222f]/90 dark:text-slate-300">
              <Sparkles className="h-3.5 w-3.5 animate-pulse text-amber-700 dark:text-[#dcc696]" />
              <span>
                {usingOfflineDesk
                  ? `Drafting from live map ground (${currentModeMeta.shortLabel})…`
                  : `Drafting against ${chatCtx.placeName} & Year ${targetYear}…`}
              </span>
            </div>
          )}

          {/* Held proposals for years without a map page or locationless items */}
          {heldProposals.length > 0 && (
            <div className="rounded-xl border border-amber-800/30 bg-amber-100/65 p-2.5 text-[11px] dark:border-[#c9b07d]/35 dark:bg-[#c9b07d]/10">
              <button
                type="button"
                onClick={() => setShowHeld((v) => !v)}
                className="flex w-full items-center justify-between font-semibold text-amber-950 dark:text-[#ecd8ac]"
              >
                <span className="flex items-center gap-1.5">
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>Held proposals with this talk ({heldProposals.length})</span>
                </span>
                {showHeld ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {showHeld && (
                <div className="mt-2 space-y-1.5">
                  {heldProposals.map((hp) => (
                    <div
                      key={hp.id}
                      className="rounded-lg border border-amber-800/20 bg-stone-50/95 p-2 text-stone-900 dark:border-[#c9b07d]/25 dark:bg-[#161e29] dark:text-slate-100"
                    >
                      <div className="font-medium">
                        {hp.summary}{' '}
                        <span className="font-mono-num text-[9.5px] text-amber-800 dark:text-[#dcc696]">
                          Y{hp.targetYear}
                          {hp.locationless ? ' · note' : ''}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-stone-600 dark:text-slate-400">
                        {hp.note}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div ref={threadEndRef} />
        </div>
      )}

      {/* ── Error Banner (with 1-Click Local Story Desk Fallback) ───────────── */}
      {errorMsg && (
        <div className="mx-3 mb-2 space-y-1.5 rounded-xl border border-rose-700/30 bg-rose-700/10 px-3 py-2 text-[11px] text-rose-900 dark:border-rose-400/35 dark:bg-rose-500/14 dark:text-rose-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{errorMsg}</span>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setLastFailedPrompt(null);
              }}
              className="opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {lastFailedPrompt && (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleSend(lastFailedPrompt, true)}
                className="rounded-md border border-amber-800/35 bg-amber-100/90 px-2 py-0.5 text-[10.5px] font-semibold text-amber-950 hover:bg-amber-200/80 dark:border-[#c9b07d]/45 dark:bg-[#c9b07d]/20 dark:text-[#f0ddb4] dark:hover:bg-[#c9b07d]/30"
              >
                Draft with Local Story Desk instead
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Composer ────────────────────────────────────────────────────────── */}
      {viewTab === 'chat' && (
        <div className="border-t border-stone-900/10 bg-stone-100/90 p-2.5 dark:border-slate-300/12 dark:bg-[#141b24]/95">
          {/* Co-Author Map Edits Toggle, Pinned JSON Chips & Quick Explore Actions */}
          <div className="mb-2 flex flex-wrap items-center gap-1 text-[10px]">
            <button
              type="button"
              onClick={() => setAllowMapPatches((v) => !v)}
              title="When ON, AI can propose approval-gated map additions & unit/node JSON edits directly in chat"
              className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 font-semibold transition-colors ${
                allowMapPatches
                  ? 'border-emerald-700/35 bg-emerald-600/12 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/18 dark:text-emerald-200'
                  : 'border-stone-900/12 bg-white/70 text-stone-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400'
              }`}
            >
              <Sparkles className="h-2.5 w-2.5" />
              <span>AI Map Edits: {allowMapPatches ? 'Approval ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend('/expand')}
              title="Ask AI to propose grounded map additions (fort, depot, unit, or corridor) around the anchor for approval"
              className="inline-flex items-center gap-1 rounded-lg border border-stone-900/12 bg-white/80 px-1.5 py-0.5 font-medium text-stone-700 hover:border-teal-800/40 hover:text-stone-950 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-[#c9b07d]/50"
            >
              <Wand2 className="h-2.5 w-2.5" />
              <span>Expand Here</span>
            </button>

            {pinnedJsonEntities.length > 0 && (
              <button
                type="button"
                disabled={sending}
                onClick={() =>
                  void handleSend(
                    `Update and strengthen the pinned entities (${pinnedJsonEntities.map((p) => p.label).join(', ')}) with realistic notes and readiness adjustments — return an \`\`\`atlas-patch block for approval.`
                  )
                }
                title="Ask AI to propose JSON edits for the pinned units/nodes"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-700/35 bg-amber-600/10 px-1.5 py-0.5 font-semibold text-amber-950 hover:bg-amber-600/18 disabled:opacity-40 dark:border-[#c9b07d]/40 dark:bg-[#c9b07d]/15 dark:text-[#f0ddb4]"
              >
                <Code2 className="h-2.5 w-2.5" />
                <span>Edit Pinned ({pinnedJsonEntities.length})</span>
              </button>
            )}

            {selectedEntity &&
              (selectedEntity.kind === 'unit' ||
                selectedEntity.kind === 'node' ||
                selectedEntity.kind === 'line' ||
                selectedEntity.kind === 'zone') &&
              !pinnedJsonEntities.some(
                (p) => p.kind === selectedEntity.kind && p.id === selectedEntity.id
              ) && (
                <button
                  type="button"
                  onClick={() =>
                    handleTogglePinJsonEntity({
                      kind: selectedEntity.kind as PinnedChatEntity['kind'],
                      id: selectedEntity.id,
                      label: selectedEntity.label,
                    })
                  }
                  title="Attach selected map entity's exact JSON into the AI context"
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-700/30 bg-amber-500/10 px-1.5 py-0.5 font-semibold text-amber-950 hover:bg-amber-500/20 dark:border-[#c9b07d]/35 dark:bg-[#c9b07d]/15 dark:text-[#f0ddb4]"
                >
                  <Pin className="h-2.5 w-2.5" />
                  <span className="max-w-[120px] truncate">+ Pin {selectedEntity.label}</span>
                </button>
              )}

            <button
              type="button"
              onClick={() => setViewTab('json')}
              title="Open direct unit/node JSON Inspector & Patch Injector"
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-stone-900/12 bg-white/80 px-1.5 py-0.5 font-medium text-stone-700 hover:border-emerald-700/40 hover:text-emerald-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:text-emerald-300"
            >
              <Code2 className="h-2.5 w-2.5" />
              <span>Inject JSON</span>
            </button>
          </div>

          {/* Active Pinned Entity JSON Chips */}
          {pinnedJsonEntities.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1">
              {pinnedJsonEntities.map((pe) => (
                <span
                  key={`${pe.kind}:${pe.id}`}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-700/30 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-medium text-amber-950 dark:border-[#c9b07d]/35 dark:bg-[#c9b07d]/18 dark:text-[#f0ddb4]"
                >
                  <Pin className="h-2.5 w-2.5 opacity-75" />
                  <span className="max-w-[130px] truncate">{pe.label}</span>
                  <button
                    type="button"
                    onClick={() => handleTogglePinJsonEntity(pe)}
                    className="rounded hover:bg-black/10 dark:hover:bg-white/15"
                    title="Unpin entity JSON"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Quick Mid-Conversation Starter Prompts Drawer */}
          {showQuickPrompts && (
            <div className="mb-2 space-y-1 rounded-xl border border-stone-900/12 bg-stone-50/95 p-2 dark:border-slate-300/14 dark:bg-[#18202c]">
              <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wide text-stone-600 dark:text-slate-400">
                <span>Quick {currentModeMeta.shortLabel} Prompts</span>
                <button
                  type="button"
                  onClick={() => setShowQuickPrompts(false)}
                  className="rounded p-0.5 hover:text-stone-950 dark:hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {starterPrompts.map((item, idx) => (
                  <button
                    key={`qp-${idx}`}
                    type="button"
                    onClick={() => {
                      setDraft(item.prompt);
                      setShowQuickPrompts(false);
                    }}
                    className="rounded-lg border border-stone-900/12 bg-stone-100 px-2 py-1 text-left text-[10.5px] font-medium text-stone-800 hover:border-teal-800/35 hover:bg-stone-200/70 dark:border-slate-300/16 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-[#c9b07d]/45 dark:hover:bg-slate-700"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-end gap-2 rounded-xl border border-stone-900/16 bg-stone-50 p-2 transition-colors focus-within:border-teal-800/60 dark:border-slate-300/18 dark:bg-[#1a222e] dark:focus-within:border-[#c9b07d]/65">
            <button
              type="button"
              onClick={() => setShowQuickPrompts((v) => !v)}
              title="Insert a grounded prompt idea"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                showQuickPrompts
                  ? 'bg-amber-800/15 text-amber-950 dark:bg-[#c9b07d]/22 dark:text-[#ecd8ac]'
                  : 'text-stone-600 hover:bg-stone-900/8 hover:text-stone-950 dark:text-slate-400 dark:hover:bg-slate-200/10 dark:hover:text-slate-100'
              }`}
            >
              <Lightbulb className="h-3.5 w-3.5" />
            </button>

            <textarea
              rows={expanded ? 3 : 2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={`${currentModeMeta.placeholderHint} (try /expand, /patch, /prompts, /json, /pin)`}
              className="min-h-[38px] max-h-36 flex-1 resize-none bg-transparent text-[12.5px] leading-relaxed text-stone-900 placeholder:text-stone-500 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
            />

            <button
              type="button"
              disabled={sending || !draft.trim()}
              onClick={() => void handleSend()}
              title={usingOfflineDesk ? 'Draft with Grounded Story Desk' : 'Send to Narrative Studio'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-stone-50 transition-colors hover:bg-slate-700 disabled:opacity-40 dark:bg-[#c9b07d] dark:text-[#11161d] dark:hover:bg-[#dcc696]"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
