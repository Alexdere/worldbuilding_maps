import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Cpu,
  Download,
  FileJson,
  FolderOpen,
  GitBranch,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Map as MapIcon,
  MessageSquare,
  Moon,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Swords,
  Trash2,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { BaseMapQuality, RuntimeConfig, UiTextScale } from '../../engine/config';
import {
  formatDiagnosticsMarkdown,
  loadHubSessionAiConfig,
  runFullSystemDiagnostics,
  saveHubSessionAiConfig,
  type DiagnosticStatus,
  type HubLaunchPref,
  type HubSessionAiConfig,
  type SystemCheckItem,
  type SystemDiagnosticsReport,
} from '../../engine/hubDiagnostics';
import {
  exportKnowledgeBundleJson,
  exportMemoryVaultToMarkdown,
  exportThreadToMarkdown,
  importExternalKnowledge,
  isMemoryExpired,
  MEMORY_KIND_META,
  MEMORY_LIFECYCLE_META,
} from '../../engine/knowledgeIO';
import {
  buildMapChatContext,
  generateOfflineStoryDeskDraft,
  getEffectiveChatModes,
  IN_UNIVERSE_VOICE_META,
  normalizeChatModeId,
  resolveChatMode,
  type InUniverseVoice,
} from '../../engine/mapChatContext';
import {
  LIVING_DIRECTIVE_META,
  LIVING_RUN_PRESETS,
  type LivingRunPreset,
} from '../../engine/livingOrganism';
import { COMBAT_ALGORITHM_META } from '../../engine/registry';
import type { ChatModeDefinition, ChatStylePrefs } from '../../engine/types';
import type {
  AgeEra,
  ChatThreadMessage,
  ChatThreadRecord,
  LibraryDocCategory,
  LibraryDocument,
  WorldMemoryEntry,
  WorldProjectSummary,
  WorldRulebookConfig,
  WorldState,
  WorkspaceTab,
} from '../../types/world';
import { makeId } from '../../utils/geo';
import { ChatPromptsManagerView, renderChatModeIcon } from '../map/ChatPromptsManagerView';
import { MarkdownArticle } from '../studios/MarkdownArticle';

export type HubSectionId = 'worlds' | 'living' | 'chat' | 'diagnostics' | 'knowledge' | 'settings';

export interface AtlasMainMenuProps {
  world: WorldState;
  activeAge: AgeEra;
  projects: WorldProjectSummary[];
  rulebook: WorldRulebookConfig;
  runtimeConfig: RuntimeConfig;
  darkMode: boolean;
  launchPref: HubLaunchPref;
  initialSection?: HubSectionId;
  onToggleDarkMode: () => void;
  onChangeLaunchPref: (pref: HubLaunchPref) => void;
  onUpdateRuntimeConfig: (patch: Partial<RuntimeConfig>) => void;
  onEnterWorld: (targetTab?: WorkspaceTab, openWargame?: boolean) => void;
  onEnterLivingWorld?: (opts?: {
    preset?: LivingRunPreset;
    forkAge?: boolean;
    rulesLocked?: boolean;
    resume?: boolean;
  }) => void;
  onSwitchProject: (projectId: string) => Promise<void>;
  onCreateProject: (opts: {
    title: string;
    description?: string;
    template: 'thrace_copy' | 'blank_med' | 'blank_custom';
    startYear?: number;
  }) => Promise<WorldState>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onExportWorldJson: () => void;
  onImportWorldJson: (jsonText: string) => void;
  onSaveWorldToDisk: () => Promise<void>;
  onLoadWorldFromDisk: (worldId: string) => Promise<void>;
  onOpenUnderTheHood: () => void;
  onUpsertChatThread: (thread: ChatThreadRecord) => void;
  onDeleteChatThread: (id: string) => void;
  onResumeChatOnMap: (thread: ChatThreadRecord) => void;
  onAddMemoryEntry: (entry: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onSweepExpiredMemories: () => void;
  onAddLibraryDoc: (doc: Omit<LibraryDocument, 'id' | 'updatedAt'> & { id?: string }) => void;
  onImportKnowledgeBundle: (bundle: {
    docs: Omit<LibraryDocument, 'id' | 'updatedAt'>[];
    threads: ChatThreadRecord[];
    memories: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[];
  }) => void;
  onUpdateChatCustomInstructions?: (text: string) => void;
  onUpdateChatStylePrefs?: (patch: Partial<ChatStylePrefs>) => void;
  onUpsertCustomChatMode?: (mode: ChatModeDefinition) => void;
  onDeleteOrResetCustomChatMode?: (modeId: string) => void;
  onNotify: (msg: string) => void;
}

const HERO_IMAGE = './assets/images/horizon_regions_vista_1797789281298.jpg';

const HUB_STARTER_PROMPTS = [
  'What are the sharpest political & logistical fault lines across this world right now?',
  'Give me a sharp frontline war report on our current force posture and exposed flanks.',
  'Draft a short atmospheric opening scene set at a strategic border crossing or harbor.',
  'Just kick around a few wild "what if" ideas for how the next decade could unfold.',
];

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function statusColors(status: DiagnosticStatus) {
  if (status === 'green') {
    return {
      dot: 'bg-emerald-500',
      badge: 'border-emerald-500/35 bg-emerald-500/14 text-emerald-700 dark:text-emerald-300',
      panel: 'border-emerald-500/30 bg-emerald-500/8',
      label: 'GREEN',
    };
  }
  if (status === 'amber') {
    return {
      dot: 'bg-amber-500',
      badge: 'border-amber-500/35 bg-amber-500/14 text-amber-800 dark:text-amber-300',
      panel: 'border-amber-500/30 bg-amber-500/8',
      label: 'AMBER',
    };
  }
  return {
    dot: 'bg-rose-500',
    badge: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
    panel: 'border-rose-500/35 bg-rose-500/10',
    label: 'RED',
  };
}

export const AtlasMainMenu: React.FC<AtlasMainMenuProps> = ({
  world,
  activeAge,
  projects,
  rulebook,
  runtimeConfig,
  darkMode,
  launchPref,
  initialSection = 'worlds',
  onToggleDarkMode,
  onChangeLaunchPref,
  onUpdateRuntimeConfig,
  onEnterWorld,
  onEnterLivingWorld,
  onSwitchProject,
  onCreateProject,
  onDeleteProject,
  onExportWorldJson,
  onImportWorldJson,
  onSaveWorldToDisk,
  onLoadWorldFromDisk,
  onOpenUnderTheHood,
  onUpsertChatThread,
  onDeleteChatThread,
  onResumeChatOnMap,
  onAddMemoryEntry,
  onSweepExpiredMemories,
  onAddLibraryDoc,
  onImportKnowledgeBundle,
  onUpdateChatCustomInstructions,
  onUpdateChatStylePrefs,
  onUpsertCustomChatMode,
  onDeleteOrResetCustomChatMode,
  onNotify,
}) => {
  const [section, setSection] = useState<HubSectionId>(initialSection);

  // Living World Launcher state
  const [selectedPresetId, setSelectedPresetId] = useState<string>(LIVING_RUN_PRESETS[0].id);
  const [livingForkSafe, setLivingForkSafe] = useState(true);
  const [livingLockRules, setLivingLockRules] = useState(true);

  // Live System Greenlight Diagnostics
  const [diagReport, setDiagReport] = useState<SystemDiagnosticsReport | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);

  // New World Creator state
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTemplate, setNewTemplate] = useState<'thrace_copy' | 'blank_med' | 'blank_custom'>('thrace_copy');
  const [newYear, setNewYear] = useState(124);
  const worldImportRef = useRef<HTMLInputElement>(null);

  // Standalone Hub AI Chat state
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [chatSearch, setChatSearch] = useState('');
  const [chatMode, setChatMode] = useState<string>('casual');
  const [chatVoice, setChatVoice] = useState<InUniverseVoice>('compact_command');
  const [includeMemory, setIncludeMemory] = useState(true);
  const [preferLocalDesk, setPreferLocalDesk] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [showKeyBox, setShowKeyBox] = useState(false);
  const [showPromptsDrawer, setShowPromptsDrawer] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgDraft, setEditingMsgDraft] = useState('');
  const [sessionAiCfg, setSessionAiCfg] = useState<HubSessionAiConfig>(() => loadHubSessionAiConfig());
  const [serverAiConfigured, setServerAiConfigured] = useState(false);
  const [serverAiLabel, setServerAiLabel] = useState('Local Story Desk');
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const effectiveModes = useMemo(
    () => getEffectiveChatModes(world.customChatModes),
    [world.customChatModes]
  );
  const activeModeDef = useMemo(
    () => resolveChatMode(chatMode, world.customChatModes),
    [chatMode, world.customChatModes]
  );

  useEffect(() => {
    if (!effectiveModes.some((m) => m.id === chatMode)) {
      setChatMode('casual');
    }
  }, [effectiveModes, chatMode]);

  // Knowledge Hub Universal Import state
  const [ioText, setIoText] = useState('');
  const [ioFileName, setIoFileName] = useState<string | undefined>(undefined);
  const [ioFlash, setIoFlash] = useState<string | null>(null);
  const knowledgeFileRef = useRef<HTMLInputElement>(null);

  const runDiagnostics = useCallback(
    async (probeExternal = false) => {
      setDiagLoading(true);
      try {
        const report = await runFullSystemDiagnostics({
          probeExternal,
          world,
          activeAge,
          projectsCount: projects.length,
        });
        setDiagReport(report);
        const aiCheck = report.checks.find((c) => c.id === 'ai_chat_backend');
        if (aiCheck && aiCheck.status === 'green') {
          setServerAiConfigured(true);
          setServerAiLabel(aiCheck.summary);
        } else {
          setServerAiConfigured(false);
          setServerAiLabel('Grounded Story Desk · Local');
        }
      } finally {
        setDiagLoading(false);
      }
    },
    [world, activeAge, projects.length]
  );

  // Auto-run greenlight diagnostics on mount and whenever world changes
  useEffect(() => {
    void runDiagnostics(false);
  }, [runDiagnostics]);

  const sortedThreads = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return [...(world.chatThreads || [])]
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
      .filter((t) => {
        if (!q) return true;
        return (
          t.title.toLowerCase().includes(q) ||
          (t.placeName || '').toLowerCase().includes(q) ||
          t.messages.some((m) => m.text.toLowerCase().includes(q))
        );
      });
  }, [world.chatThreads, chatSearch]);

  const activeThread: ChatThreadRecord | null = useMemo(
    () => sortedThreads.find((t) => t.id === selectedThreadId) || null,
    [sortedThreads, selectedThreadId]
  );

  useEffect(() => {
    if (section === 'chat') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeThread?.messages.length, chatSending, section]);

  const memoryStats = useMemo(() => {
    const entries = world.memoryEntries || [];
    let pinned = 0;
    let active = 0;
    let expiring = 0;
    let expired = 0;
    let archived = 0;
    for (const m of entries) {
      if (m.lifecycle === 'pinned') pinned++;
      else if (m.lifecycle === 'active') active++;
      else if (m.lifecycle === 'expiring') {
        expiring++;
        if (isMemoryExpired(m)) expired++;
      } else if (m.lifecycle === 'archived') archived++;
    }
    return { total: entries.length, pinned, active, expiring, expired, archived };
  }, [world.memoryEntries]);

  const ioPreview = useMemo(
    () => (ioText.trim() ? importExternalKnowledge(ioText, ioFileName) : null),
    [ioText, ioFileName]
  );

  const hasLiveAi = serverAiConfigured || sessionAiCfg.apiKey.trim().length > 0;
  const usingOfflineDesk = !hasLiveAi || preferLocalDesk;

  const updateSessionKey = (patch: Partial<HubSessionAiConfig>) => {
    setSessionAiCfg((prev) => {
      const next = { ...prev, ...patch };
      saveHubSessionAiConfig(next);
      return next;
    });
  };

  const hubSystemPromptPreview = useMemo(() => {
    const anchor = activeThread?.anchor || ([26.56, 41.68] as [number, number]);
    const targetYear = activeThread?.targetYear || activeAge.meta.year;
    return buildMapChatContext({
      world,
      activeAgeId: activeAge.id,
      anchor,
      targetYear,
      radiusKm: activeThread?.radiusKm || 600,
      history: [],
      mode: chatMode,
      voice: chatVoice,
      includeStrategicTelemetry: true,
      includeMemory,
    }).systemPrompt;
  }, [world, activeAge.id, activeAge.meta.year, activeThread?.anchor, activeThread?.targetYear, activeThread?.radiusKm, chatMode, chatVoice, includeMemory]);

  const handleSendHubChat = async (
    promptOverride?: string,
    opts?: {
      baseMessages?: ChatThreadMessage[];
      skipAppendUser?: boolean;
      threadOverride?: ChatThreadRecord | null;
    }
  ) => {
    const text = (promptOverride ?? chatDraft).trim();
    if (!text || chatSending) return;

    const nowIso = new Date().toISOString();
    const existing = opts?.threadOverride !== undefined ? opts.threadOverride : activeThread;
    const threadId = existing?.id || makeId('talk');
    const anchor = existing?.anchor || [26.56, 41.68];
    const targetYear = existing?.targetYear || activeAge.meta.year;
    const prior = opts?.baseMessages ?? existing?.messages ?? [];
    const baseMessages: ChatThreadMessage[] = opts?.skipAppendUser
      ? prior
      : [
          ...prior,
          {
            id: makeId('msg'),
            role: 'user',
            text,
            at: nowIso,
            mode: chatMode,
            voice: chatMode === 'in_universe' ? chatVoice : undefined,
          },
        ];

    const title =
      existing?.title ||
      (text.replace(/\s+/g, ' ').slice(0, 52) + (text.length > 52 ? '…' : ''));

    const draftThread: ChatThreadRecord = {
      id: threadId,
      title,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      anchor,
      placeName: existing?.placeName || `${world.title} · Hub`,
      targetYear,
      radiusKm: existing?.radiusKm || 600,
      startingVersion: existing?.startingVersion || `${activeAge.name} · Y${activeAge.meta.year}`,
      mode: chatMode,
      voice: chatMode === 'in_universe' ? chatVoice : undefined,
      parentThreadId: existing?.parentThreadId,
      parentThreadTitle: existing?.parentThreadTitle,
      branchedFromMessageId: existing?.branchedFromMessageId,
      tags: Array.from(new Set([...(existing?.tags || []), 'hub-chat', chatMode, `y${targetYear}`])),
      messages: baseMessages,
    };

    onUpsertChatThread(draftThread);
    setSelectedThreadId(threadId);
    if (!opts?.skipAppendUser && promptOverride == null) setChatDraft('');
    setChatSending(true);

    try {
      const chatCtx = buildMapChatContext({
        world,
        activeAgeId: activeAge.id,
        anchor,
        targetYear,
        radiusKm: draftThread.radiusKm,
        history: baseMessages.slice(0, -1).map((m) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          createdAt: m.at,
        })),
        mode: chatMode,
        voice: chatVoice,
        includeStrategicTelemetry: true,
        includeMemory,
        queryText: text,
      });

      let replyText = '';
      let source: 'ai' | 'local' = 'local';
      let modelLabel = 'Grounded Story Desk · Hub';

      if (!usingOfflineDesk) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (sessionAiCfg.apiKey.trim()) {
          headers['x-chat-api-key'] = sessionAiCfg.apiKey.trim();
          if (sessionAiCfg.provider) headers['x-chat-provider'] = sessionAiCfg.provider;
          if (sessionAiCfg.model.trim()) headers['x-chat-model'] = sessionAiCfg.model.trim();
        }
        try {
          const resp = await fetch('./api/chat', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              mode: 'chat',
              system: chatCtx.systemPrompt,
              contextBlock: chatCtx.contextBlock,
              messages: baseMessages.map((m) => ({ role: m.role, text: m.text })),
              targetYear,
              startingVersion: draftThread.startingVersion,
              anchor,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as {
              reply?: string;
              provider?: string;
              model?: string;
            };
            if (data.reply) {
              replyText = data.reply;
              source = 'ai';
              modelLabel = `${data.provider || 'AI'} · ${data.model || 'live'}`;
            }
          }
        } catch {
          // Gracefully fall back to Grounded Local Story Desk below
        }
      }

      if (!replyText) {
        replyText = generateOfflineStoryDeskDraft({
          world,
          anchor,
          targetYear,
          radiusKm: draftThread.radiusKm,
          mode: chatMode,
          voice: chatVoice,
          prompt: text,
          activeAgeId: activeAge.id,
          includeStrategicTelemetry: true,
        });
      }

      const replyMsg: ChatThreadMessage = {
        id: makeId('msg'),
        role: 'assistant',
        text: replyText,
        at: new Date().toISOString(),
        mode: chatMode,
        voice: chatMode === 'in_universe' ? chatVoice : undefined,
        source,
        modelLabel,
      };

      onUpsertChatThread({
        ...draftThread,
        updatedAt: replyMsg.at,
        messages: [...baseMessages, replyMsg],
      });
    } finally {
      setChatSending(false);
    }
  };

  const handleHubSaveEdit = (msgId: string, rerun: boolean) => {
    if (!activeThread) return;
    const trimmed = editingMsgDraft.trim();
    if (!trimmed) return;
    const idx = activeThread.messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;

    const nowIso = new Date().toISOString();
    const updatedMsgs = activeThread.messages.map((m, i) =>
      i === idx ? { ...m, text: trimmed, editedAt: nowIso } : m
    );
    setEditingMsgId(null);
    setEditingMsgDraft('');

    if (rerun && activeThread.messages[idx].role === 'user') {
      const truncated = updatedMsgs.slice(0, idx + 1);
      const updatedThread: ChatThreadRecord = {
        ...activeThread,
        updatedAt: nowIso,
        messages: truncated,
      };
      onUpsertChatThread(updatedThread);
      onNotify('Prompt updated — regenerating reply…');
      void handleSendHubChat(trimmed, {
        baseMessages: truncated,
        skipAppendUser: true,
        threadOverride: updatedThread,
      });
    } else {
      onUpsertChatThread({
        ...activeThread,
        updatedAt: nowIso,
        messages: updatedMsgs,
      });
      onNotify('Message edited.');
    }
  };

  const handleHubRegenerate = (assistantMsgId: string) => {
    if (!activeThread || chatSending) return;
    const idx = activeThread.messages.findIndex((m) => m.id === assistantMsgId);
    if (idx < 0) return;
    let userIdx = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if (activeThread.messages[i].role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx < 0) return;
    const upToUser = activeThread.messages.slice(0, userIdx + 1);
    const updatedThread: ChatThreadRecord = {
      ...activeThread,
      updatedAt: new Date().toISOString(),
      messages: upToUser,
    };
    setEditingMsgId(null);
    onUpsertChatThread(updatedThread);
    void handleSendHubChat(activeThread.messages[userIdx].text, {
      baseMessages: upToUser,
      skipAppendUser: true,
      threadOverride: updatedThread,
    });
  };

  const handleHubBranchFromMessage = (msgId: string) => {
    if (!activeThread) return;
    const idx = activeThread.messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const nowIso = new Date().toISOString();
    const sliced = activeThread.messages.slice(0, idx + 1).map((m) => ({ ...m }));
    const baseTitle = activeThread.title.replace(/\s*·\s*Branch(?:\s*\d+)?$/i, '');
    const existingBranches = (world.chatThreads || []).filter((t) =>
      t.title.startsWith(`${baseTitle} · Branch`)
    ).length;
    const branchTitle =
      existingBranches > 0
        ? `${baseTitle} · Branch ${existingBranches + 1}`
        : `${baseTitle} · Branch`;

    const branched: ChatThreadRecord = {
      ...activeThread,
      id: makeId('talk'),
      title: branchTitle,
      createdAt: nowIso,
      updatedAt: nowIso,
      parentThreadId: activeThread.id,
      parentThreadTitle: activeThread.title,
      branchedFromMessageId: msgId,
      messages: sliced,
    };
    onUpsertChatThread(branched);
    setSelectedThreadId(branched.id);
    setEditingMsgId(null);
    onNotify(`Branched into "${branchTitle}" (${sliced.length} msg${sliced.length === 1 ? '' : 's'}).`);
  };

  const handleHubDeleteMessage = (msgId: string, trimFollowing = false) => {
    if (!activeThread) return;
    const idx = activeThread.messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const nextMsgs = trimFollowing
      ? activeThread.messages.slice(0, idx)
      : activeThread.messages.filter((m) => m.id !== msgId);
    if (editingMsgId === msgId) {
      setEditingMsgId(null);
      setEditingMsgDraft('');
    }
    onUpsertChatThread({
      ...activeThread,
      updatedAt: new Date().toISOString(),
      messages: nextMsgs,
    });
    onNotify(trimFollowing ? 'Trimmed conversation below that message.' : 'Message deleted.');
  };

  const handleCreateWorldSubmit = async () => {
    const created = await onCreateProject({
      title: newTitle.trim() || 'New World Campaign',
      description: newDesc.trim() || undefined,
      template: newTemplate,
      startYear: Number(newYear) || 124,
    });
    setNewTitle('');
    setNewDesc('');
    setCreateOpen(false);
    onNotify(`Created "${created.title}"`);
  };

  const handleConfirmKnowledgeImport = () => {
    if (!ioPreview) return;
    onImportKnowledgeBundle({
      docs: ioPreview.docs,
      threads: ioPreview.threads,
      memories: ioPreview.memories,
    });
    setIoFlash(ioPreview.summary.replace(/^Detected:\s*/i, 'Imported: '));
    setIoText('');
    setIoFileName(undefined);
    window.setTimeout(() => setIoFlash(null), 4500);
  };

  const overallColors = statusColors(diagReport?.overallStatus || 'amber');
  const backendChecks = (diagReport?.checks || []).filter((c) => c.layer !== 'frontend');
  const frontendChecks = (diagReport?.checks || []).filter((c) => c.layer === 'frontend');

  const inputCls =
    'w-full rounded-xl border border-[#2c2f33]/15 bg-[#fbf9f4] px-3 py-2 text-xs text-[#232629] placeholder:text-[#7c8084] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-[#111822] dark:text-slate-100 dark:placeholder:text-slate-500';

  const renderCheckCard = (c: SystemCheckItem) => {
    const col = statusColors(c.status);
    return (
      <div
        key={c.id}
        className={`rounded-2xl border p-3.5 transition ${
          c.status === 'red'
            ? 'border-rose-500/40 bg-rose-500/8 dark:bg-rose-950/25'
            : c.status === 'amber'
              ? 'border-amber-500/35 bg-amber-500/6 dark:bg-amber-950/20'
              : 'border-[#2c2f33]/12 bg-white/85 dark:border-slate-700/60 dark:bg-[#161f2b]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${col.dot}`} />
            <span className="font-semibold text-xs text-[#1f2226] dark:text-slate-100 truncate">
              {c.label}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {typeof c.latencyMs === 'number' && (
              <span className="font-mono text-[10px] text-[#64686c] dark:text-slate-400">
                {c.latencyMs}ms
              </span>
            )}
            <span className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold ${col.badge}`}>
              {col.label}
            </span>
          </div>
        </div>
        <p className="mt-1.5 text-[11.5px] text-[#3d4145] dark:text-slate-300">{c.summary}</p>
        {c.location && (
          <div className="mt-1 font-mono text-[10px] text-[#6d7276] dark:text-slate-400">
            Location: {c.location}
          </div>
        )}
        {c.detail && (
          <div className="mt-1 text-[10.5px] text-[#5e6266] dark:text-slate-400">{c.detail}</div>
        )}
        {c.fixHint && (
          <div className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-900 dark:text-amber-200">
            <strong>Action:</strong> {c.fixHint}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="dark-adapt-ui flex h-screen w-screen overflow-hidden bg-[#f4efe4] text-[#232629] dark:bg-[#0e141c] dark:text-slate-100">
      {/* Left Hub Navigation Rail */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-[#2c2f33]/12 bg-[#faf7f0]/95 dark:border-slate-800 dark:bg-[#121923]">
        {/* Brand Header */}
        <div className="border-b border-[#2c2f33]/10 px-4 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2c2f33] text-[#f3dfb6] shadow-sm dark:bg-[#c99f57] dark:text-[#141210]">
              <Compass className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold leading-tight text-[#1f2226] dark:text-slate-50 truncate">
                Atlas Studio Hub
              </div>
              <div className="text-[10.5px] text-[#64686c] dark:text-slate-400">
                Multi-World Creative OS
              </div>
            </div>
          </div>

          {/* Live System Greenlight Pill */}
          <button
            type="button"
            onClick={() => setSection('diagnostics')}
            className={`mt-3 flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] font-medium transition ${overallColors.badge}`}
            title="Inspect Backend & Frontend Greenlight Diagnostics"
          >
            <span className="flex items-center gap-1.5 truncate">
              <span className={`h-2 w-2 shrink-0 rounded-full ${overallColors.dot}`} />
              <span className="truncate">
                {diagLoading
                  ? 'Checking systems…'
                  : diagReport?.overallStatus === 'green'
                    ? 'All Systems Green'
                    : diagReport?.overallStatus === 'red'
                      ? `${diagReport.counts.red} Failure${diagReport.counts.red === 1 ? '' : 's'} Detected`
                      : 'Core Ready (Optional)'}
              </span>
            </span>
            <Activity className="h-3.5 w-3.5 shrink-0 opacity-80" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
          {(
            [
              {
                id: 'worlds',
                label: 'Worlds & Campaigns',
                icon: Globe,
                badge: String(Math.max(1, projects.length)),
              },
              {
                id: 'living',
                label: 'Living World',
                icon: Sparkles,
                badge: world.livingOrganism
                  ? `${world.livingOrganism.situations.filter((s) => s.status === 'active').length} open`
                  : 'Play',
              },
              {
                id: 'chat',
                label: 'AI Chat Hub',
                icon: MessageSquare,
                badge: String((world.chatThreads || []).length),
              },
              {
                id: 'diagnostics',
                label: 'System Health',
                icon: Activity,
                badge: diagReport
                  ? diagReport.counts.red > 0
                    ? `${diagReport.counts.red}!`
                    : 'OK'
                  : '…',
              },
              {
                id: 'knowledge',
                label: 'Knowledge & Import',
                icon: Brain,
                badge: String(memoryStats.total),
              },
              {
                id: 'settings',
                label: 'Global Settings',
                icon: Settings,
              },
            ] as Array<{
              id: HubSectionId;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              badge?: string;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-medium transition ${
                  active
                    ? 'bg-[#2c2f33] text-[#faf7f0] shadow-sm dark:bg-[#c99f57]/20 dark:text-[#f3dfb6] dark:ring-1 dark:ring-[#c99f57]/40'
                    : 'text-[#4c5155] hover:bg-[#2c2f33]/7 hover:text-[#1f2226] dark:text-slate-300 dark:hover:bg-white/6 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      item.id === 'diagnostics' && diagReport?.counts.red
                        ? 'bg-rose-500 text-white'
                        : active
                          ? 'bg-white/20 text-current'
                          : 'bg-[#2c2f33]/8 text-[#5e6266] dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Persistent Controls */}
        <div className="space-y-2 border-t border-[#2c2f33]/10 p-3 dark:border-slate-800">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenUnderTheHood}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#2c2f33]/14 bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-[#3c4045] hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
              title="Open Under-the-Hood Rulebook, Constants & Formula Workbench"
            >
              <Wrench className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#e8c47a]" />
              <span>Rulebook</span>
            </button>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex items-center justify-center rounded-xl border border-[#2c2f33]/14 bg-white/80 p-1.5 text-[#3c4045] hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
              title={darkMode ? 'Switch to Light Studio' : 'Switch to Dark Mode'}
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
          <button
            type="button"
            onClick={() => onEnterWorld('map')}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#8c7042] px-3.5 py-2.5 text-xs font-semibold text-[#faf7f0] shadow-md hover:bg-[#775d34] transition dark:bg-[#c99f57] dark:text-[#141210] dark:hover:bg-[#d8b16a]"
          >
            <MapIcon className="h-4 w-4" />
            <span>Enter Active World</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>

      {/* Main Content Stage */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        {/* ════════════════════════════════════════════════════════════════
            TAB 1: WORLDS & CAMPAIGNS GALLERY
            ════════════════════════════════════════════════════════════════ */}
        {section === 'worlds' && (
          <div className="mx-auto max-w-5xl space-y-5 p-6">
            {/* Compact Top Greenlight Strip */}
            {diagReport && (
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs ${overallColors.panel}`}
              >
                <div className="flex items-center gap-2.5">
                  {diagReport.overallStatus === 'green' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  ) : diagReport.overallStatus === 'amber' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-500 shrink-0" />
                  )}
                  <div>
                    <span className="font-semibold">
                      {diagReport.overallStatus === 'green'
                        ? 'System Greenlight: Backend, Assets, Storage & Canvas Verified'
                        : diagReport.overallStatus === 'amber'
                          ? 'Core Studio Ready — Optional Cloud Keys / External APIs Standing By'
                          : `Attention Needed: ${diagReport.counts.red} subsystem check${diagReport.counts.red === 1 ? '' : 's'} reported RED`}
                    </span>
                    <span className="ml-2 font-mono text-[11px] opacity-75">
                      ({diagReport.counts.green} green · {diagReport.counts.amber} amber ·{' '}
                      {diagReport.counts.red} red)
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void runDiagnostics(false)}
                    disabled={diagLoading}
                    className="inline-flex items-center gap-1 rounded-xl border border-current/20 px-2.5 py-1 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <RefreshCw className={`h-3 w-3 ${diagLoading ? 'animate-spin' : ''}`} />
                    Re-Check
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('diagnostics')}
                    className="rounded-xl bg-[#2c2f33] px-2.5 py-1 text-[11px] font-semibold text-[#faf7f0] dark:bg-slate-200 dark:text-slate-900"
                  >
                    Full Diagnostics
                  </button>
                </div>
              </div>
            )}

            {/* Active World Hero Card */}
            <section className="relative overflow-hidden rounded-3xl border border-[#2c2f33]/15 bg-[#1c232d] text-[#faf7f0] shadow-xl dark:border-slate-700/70">
              <img
                src={HERO_IMAGE}
                alt="Active World Horizon"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#111720]/95 via-[#151d28]/82 to-[#151d28]/55" />
              <div className="relative z-10 flex flex-col justify-between gap-5 p-6 md:flex-row md:items-end">
                <div className="max-w-xl space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                    <span className="rounded-full border border-[#c99f57]/45 bg-[#c99f57]/20 px-2.5 py-0.5 text-[#f3dfb6]">
                      Active World
                    </span>
                    <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-slate-200">
                      {activeAge.name} · Year {activeAge.meta.year}
                    </span>
                    <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-slate-200">
                      Rules: {COMBAT_ALGORITHM_META[rulebook.combatAlgorithm]?.short || rulebook.combatAlgorithm}
                    </span>
                  </div>
                  <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
                    {world.title}
                  </h1>
                  <p className="text-xs leading-relaxed text-slate-300">
                    {world.description ||
                      'Interactive situation atlas, grand-strategy tech & progression studio, turn-based wargame table, and unified lore & memory vault.'}
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1 font-mono text-[11px] text-slate-300">
                    <span>{world.ages.length} Ages</span>
                    <span>·</span>
                    <span>{activeAge.nodes.length} Sites &amp; Nodes</span>
                    <span>·</span>
                    <span>{activeAge.units.length} Formations</span>
                    <span>·</span>
                    <span>{memoryStats.total} Memories</span>
                    <span>·</span>
                    <span>{(world.chatThreads || []).length} Chats</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2 shrink-0">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSection('living')}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-4 py-3 text-xs font-bold text-slate-950 shadow-lg hover:bg-emerald-400 transition"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Play Living World</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorld('map')}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#c99f57] px-4 py-3 text-xs font-bold text-[#141210] shadow-lg hover:bg-[#d8b16a] transition"
                    >
                      <MapIcon className="h-4 w-4" />
                      <span>Open Studio</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEnterWorld('map', true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/18 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/20"
                    >
                      <Swords className="h-3 w-3" />
                      Wargame
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorld('powers')}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/18 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/20"
                    >
                      <Cpu className="h-3 w-3" />
                      Tech
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterWorld('library')}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/18 bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/20"
                    >
                      <BookOpen className="h-3 w-3" />
                      Library
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('chat')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#c99f57]/45 bg-[#c99f57]/18 px-2.5 py-1.5 text-[11px] font-medium text-[#f3dfb6] hover:bg-[#c99f57]/28"
                    >
                      <MessageSquare className="h-3 w-3" />
                      Discuss in Hub
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* All Worlds Gallery Header + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#1f2226] dark:text-slate-100">
                  Saved World Projects
                </h2>
                <p className="text-xs text-[#64686c] dark:text-slate-400">
                  Switch between independent campaigns, fork a template, or import a portable JSON world archive.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={worldImportRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    f.text().then((txt) => onImportWorldJson(txt));
                  }}
                />
                <button
                  type="button"
                  onClick={() => worldImportRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-white/85 px-3 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import World .json
                </button>
                <button
                  type="button"
                  onClick={onExportWorldJson}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-white/85 px-3 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Active .json
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-semibold text-[#faf7f0] hover:bg-[#3c4045] dark:bg-[#c99f57] dark:text-[#141210]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New World
                </button>
              </div>
            </div>

            {/* Inline Create New World Panel */}
            {createOpen && (
              <div className="rounded-2xl border border-[#8c7042]/35 bg-[#faf7f0] p-4 shadow-md space-y-3 dark:border-[#c99f57]/35 dark:bg-[#151e2a]">
                <div className="font-display text-sm font-semibold">Create New World Project</div>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-[#5e6266] dark:text-slate-400">
                      World Title
                    </label>
                    <input
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="e.g., Thrace Alternate 130 · Adriatic Breakaway"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#5e6266] dark:text-slate-400">
                      Starting Year
                    </label>
                    <input
                      type="number"
                      value={newYear}
                      onChange={(e) => setNewYear(Number(e.target.value))}
                      className={inputCls}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#5e6266] dark:text-slate-400">
                    Short Premise / Notes
                  </label>
                  <input
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Optional campaign pitch or divergence point…"
                    className={inputCls}
                  />
                </div>
                <div className="grid gap-2 md:grid-cols-3">
                  {(
                    [
                      {
                        id: 'thrace_copy',
                        label: 'Thrace Year 124 Full Copy',
                        desc: 'Clones all canon Thrace/Mediterranean Ages, units, local plans & scenarios.',
                      },
                      {
                        id: 'blank_med',
                        label: 'Blank Mediterranean Map',
                        desc: 'Clean geography canvas with zero pre-placed units so you build from scratch.',
                      },
                      {
                        id: 'blank_custom',
                        label: 'Blank Custom Canvas',
                        desc: 'Empty world ready for your own custom fantasy/sci-fi map backdrop image.',
                      },
                    ] as const
                  ).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setNewTemplate(tpl.id)}
                      className={`rounded-xl border p-3 text-left transition ${
                        newTemplate === tpl.id
                          ? 'border-[#8c7042] bg-[#8c7042]/14 dark:border-[#c99f57] dark:bg-[#c99f57]/16'
                          : 'border-[#2c2f33]/12 bg-white/70 dark:border-slate-700 dark:bg-[#111822]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{tpl.label}</div>
                      <div className="mt-0.5 text-[10.5px] text-[#5e6266] dark:text-slate-400">
                        {tpl.desc}
                      </div>
                    </button>
                  ))}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="rounded-xl border border-[#2c2f33]/15 px-3 py-1.5 text-xs dark:border-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreateWorldSubmit()}
                    className="rounded-xl bg-[#8c7042] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#775d34] dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    Create &amp; Select World
                  </button>
                </div>
              </div>
            )}

            {/* Projects Cards Grid */}
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(projects.length > 0
                ? projects
                : [
                    {
                      id: world.id,
                      title: world.title,
                      description: world.description || '',
                      preset: world.baseMap.preset,
                      ageCount: world.ages.length,
                      updatedAt: world.updatedAt,
                    },
                  ]
              ).map((proj) => {
                const isActive = proj.id === world.id;
                return (
                  <div
                    key={proj.id}
                    className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                      isActive
                        ? 'border-[#8c7042] bg-white shadow-md ring-1 ring-[#8c7042]/30 dark:border-[#c99f57] dark:bg-[#16202d] dark:ring-[#c99f57]/25'
                        : 'border-[#2c2f33]/12 bg-white/80 hover:border-[#8c7042]/50 dark:border-slate-800 dark:bg-[#131b26]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-display text-sm font-semibold text-[#1f2226] dark:text-slate-100">
                          {proj.title}
                        </div>
                        {isActive && (
                          <span className="shrink-0 rounded-full bg-[#8c7042]/16 px-2 py-0.5 text-[10px] font-semibold text-[#7b6137] dark:bg-[#c99f57]/20 dark:text-[#f3dfb6]">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-[#5e6266] dark:text-slate-400">
                        {proj.description || 'Worldbuilding & operational atlas project.'}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2 font-mono text-[10px] text-[#6d7276] dark:text-slate-400">
                        <span>{proj.ageCount} Ages</span>
                        <span>·</span>
                        <span>{proj.preset === 'thrace_med' ? 'Med/Thrace Map' : 'Custom Canvas'}</span>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#2c2f33]/10 pt-3 dark:border-slate-800">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isActive) await onSwitchProject(proj.id);
                            onEnterWorld('map');
                          }}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-[11px] font-semibold text-[#faf7f0] hover:bg-[#3e4247] dark:bg-[#c99f57] dark:text-[#141210]"
                        >
                          <Play className="h-3 w-3" />
                          Open
                        </button>
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => void onSwitchProject(proj.id)}
                            className="rounded-xl border border-[#2c2f33]/15 px-2.5 py-1.5 text-[11px] font-medium hover:bg-black/5 dark:border-slate-700 dark:hover:bg-white/5"
                          >
                            Select
                          </button>
                        )}
                      </div>
                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void onDeleteProject(proj.id)}
                          className="rounded-lg p-1.5 text-rose-600/75 hover:bg-rose-500/12 hover:text-rose-600 dark:text-rose-400"
                          title="Delete World Project"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 1B: LIVING WORLD ("LIVING ORGANISM") LAUNCHER
            ════════════════════════════════════════════════════════════════ */}
        {section === 'living' && (
          <div className="mx-auto max-w-5xl space-y-5 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl space-y-1">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-800 dark:text-emerald-300">
                  <Sparkles className="h-3 w-3" />
                  <span>Focused Play Mode</span>
                </div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-[#1f2226] dark:text-slate-100">
                  Living World — Decisions Only
                </h1>
                <p className="text-xs leading-relaxed text-[#5e6266] dark:text-slate-400">
                  A calm, distraction-free mode entered from a defined starting state. Direct dragging and editing start locked so you steer purely through <strong>Realm Directives</strong>, <strong>multi-stage Situations</strong>, and <strong>Faction Agendas</strong> — and watch towns, rail spurs, forts, and harbours rise organically on the map. You can unlock rules or jump into Full Studio anytime.
                </p>
              </div>

              {world.livingOrganism && (
                <button
                  type="button"
                  onClick={() => onEnterLivingWorld?.({ resume: true })}
                  className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 transition"
                >
                  <Play className="h-4 w-4" />
                  <span>Resume Current Run</span>
                </button>
              )}
            </div>

            {/* Active Run Snapshot if present */}
            {world.livingOrganism && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#1f2226] dark:text-slate-100">
                    Active Run: {world.livingOrganism.runLabel || world.title}
                  </div>
                  <div className="font-mono text-[10.5px] text-[#5e6266] dark:text-slate-300">
                    {world.livingOrganism.pulse.seasonLabel} · Stability {world.livingOrganism.pulse.stability} · Supply {world.livingOrganism.pulse.supplyHealth} · Industry {world.livingOrganism.pulse.industrialPulse} · {world.livingOrganism.situations.filter((s) => s.status === 'active').length} active situations
                  </div>
                </div>
                <span className="rounded-full bg-emerald-600/18 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                  {world.livingOrganism.rulesLocked ? 'Decisions Only' : 'Unlocked'}
                </span>
              </div>
            )}

            {/* 4 Defined Starting Presets */}
            <div className="grid gap-3 md:grid-cols-2">
              {LIVING_RUN_PRESETS.map((preset) => {
                const selected = selectedPresetId === preset.id;
                const dMeta = LIVING_DIRECTIVE_META[preset.directive];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedPresetId(preset.id)}
                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                      selected
                        ? 'border-emerald-600 bg-white shadow-md ring-1 ring-emerald-500/30 dark:border-emerald-400 dark:bg-[#162230] dark:ring-emerald-400/25'
                        : 'border-[#2c2f33]/12 bg-white/80 hover:border-emerald-600/45 dark:border-slate-800 dark:bg-[#131b26]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-semibold text-[#1f2226] dark:text-slate-100">
                          {preset.title}
                        </span>
                        <span className="rounded-full bg-emerald-500/14 px-2 py-0.5 text-[9.5px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                          {preset.badge}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[#5e6266] dark:text-slate-300">
                        {preset.subtitle}
                      </p>
                      <p className="text-[10.5px] italic text-[#6d7276] dark:text-slate-400">
                        {preset.premise}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#2c2f33]/10 pt-2.5 text-[10px] font-mono text-[#5e6266] dark:border-slate-800 dark:text-slate-400">
                      <span className="rounded bg-black/6 px-1.5 py-0.5 font-sans font-semibold text-[#2c2f33] dark:bg-white/10 dark:text-slate-200">
                        Faction: {preset.faction}
                      </span>
                      <span className="rounded bg-amber-500/14 px-1.5 py-0.5 font-sans font-semibold text-amber-900 dark:text-[#f0ddb4]">
                        Directive: {dMeta.shortLabel}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Guardrails & Launch Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 dark:border-slate-800 dark:bg-[#141d29]">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={livingForkSafe}
                    onChange={(e) => setLivingForkSafe(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>
                    <strong>Safe Forked Branch</strong>{' '}
                    <span className="text-[#64686c] dark:text-slate-400">(keeps canon untouched)</span>
                  </span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={livingLockRules}
                    onChange={(e) => setLivingLockRules(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>
                    <strong>Decisions-Only Lock</strong>{' '}
                    <span className="text-[#64686c] dark:text-slate-400">(no direct dragging unless unlocked)</span>
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  const chosen =
                    LIVING_RUN_PRESETS.find((p) => p.id === selectedPresetId) || LIVING_RUN_PRESETS[0];
                  onEnterLivingWorld?.({
                    preset: chosen,
                    forkAge: livingForkSafe,
                    rulesLocked: livingLockRules,
                    resume: false,
                  });
                }}
                className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 transition"
              >
                <Sparkles className="h-4 w-4" />
                <span>Start Living World</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 2: STANDALONE AI CHAT & WORLDBUILDING HUB
            ════════════════════════════════════════════════════════════════ */}
        {section === 'chat' && (
          <div className="flex h-full min-h-0">
            {/* Left Thread Archive Sidebar */}
            <div className="flex w-[268px] shrink-0 flex-col border-r border-[#2c2f33]/12 bg-[#faf7f0]/80 dark:border-slate-800 dark:bg-[#111822]">
              <div className="space-y-2 border-b border-[#2c2f33]/10 p-3 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-semibold">World Discussions</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedThreadId(null);
                      setEditingMsgId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2 py-1 text-[10.5px] font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    <Plus className="h-3 w-3" />
                    New
                  </button>
                </div>
                <input
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search past chats…"
                  className={inputCls}
                />
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {sortedThreads.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-[#64686c] dark:text-slate-400">
                    No saved discussions yet. Start one on the right — it syncs automatically to Map Chat &amp; Library.
                  </div>
                ) : (
                  sortedThreads.map((t) => {
                    const active = activeThread?.id === t.id;
                    const tModeMeta = resolveChatMode(t.mode, world.customChatModes);
                    return (
                      <div
                        key={t.id}
                        className={`group rounded-xl border p-2.5 text-left transition cursor-pointer ${
                          active
                            ? 'border-[#8c7042] bg-[#8c7042]/14 dark:border-[#c99f57] dark:bg-[#c99f57]/15'
                            : 'border-[#2c2f33]/10 bg-white/75 hover:border-[#8c7042]/40 dark:border-slate-800 dark:bg-[#151e2a]'
                        }`}
                        onClick={() => {
                          setSelectedThreadId(t.id);
                          setEditingMsgId(null);
                          if (t.mode) setChatMode(normalizeChatModeId(t.mode));
                        }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="line-clamp-2 text-[11.5px] font-semibold leading-snug">
                            {t.title}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteChatThread(t.id);
                              if (selectedThreadId === t.id) setSelectedThreadId(null);
                            }}
                            className="opacity-0 group-hover:opacity-100 rounded p-0.5 text-rose-500 hover:bg-rose-500/15"
                            title="Delete Thread"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[9.5px] text-[#64686c] dark:text-slate-400">
                          <span className="rounded bg-black/6 px-1 py-0.2 font-semibold text-[#2c2f33] dark:bg-white/10 dark:text-slate-200">
                            {tModeMeta.shortLabel}
                          </span>
                          {t.parentThreadTitle && (
                            <span
                              title={`Branched from ${t.parentThreadTitle}`}
                              className="inline-flex items-center gap-0.5 rounded bg-violet-700/14 px-1 py-0.2 font-medium text-violet-900 dark:bg-violet-400/18 dark:text-violet-200"
                            >
                              <GitBranch className="h-2.5 w-2.5" />
                              Branch
                            </span>
                          )}
                          <span className="truncate">{t.placeName} · Y{t.targetYear}</span>
                          <span className="ml-auto font-mono">{t.messages.length}m</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Main Chat Stage */}
            <div className="flex flex-1 flex-col min-w-0">
              {/* Chat Context & Mode Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0]/90 px-4 py-2.5 dark:border-slate-800 dark:bg-[#131b26]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-semibold">
                    {activeThread ? activeThread.title : `New Discussion · ${world.title}`}
                  </span>
                  <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-white/80 p-0.5 dark:border-slate-700 dark:bg-[#0f1620]">
                    {effectiveModes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setChatMode(m.id)}
                        title={m.description}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium transition ${
                          chatMode === m.id
                            ? 'bg-[#2c2f33] text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]'
                            : 'text-[#5e6266] hover:text-[#232629] dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {renderChatModeIcon(m.iconHint, 'h-3 w-3 shrink-0')}
                        <span>{m.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                  {chatMode === 'in_universe' && (
                    <select
                      value={chatVoice}
                      onChange={(e) => setChatVoice(e.target.value as InUniverseVoice)}
                      className="rounded-lg border border-[#2c2f33]/15 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-[#0f1620]"
                    >
                      {(Object.keys(IN_UNIVERSE_VOICE_META) as InUniverseVoice[]).map((vk) => (
                        <option key={vk} value={vk}>
                          {IN_UNIVERSE_VOICE_META[vk].label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setShowPromptsDrawer((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold transition ${
                      showPromptsDrawer
                        ? 'border-[#8c7042] bg-[#8c7042] text-white dark:border-[#c99f57] dark:bg-[#c99f57] dark:text-[#141210]'
                        : 'border-[#2c2f33]/15 bg-white/80 text-[#3c4045] hover:border-[#8c7042]/50 dark:border-slate-700 dark:bg-[#0f1620] dark:text-slate-200'
                    }`}
                    title="Inspect & edit custom instructions, style preferences, and custom chat modes"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    <span>Prompts &amp; Modes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncludeMemory((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-medium ${
                      includeMemory
                        ? 'border-[#8c7042]/45 bg-[#8c7042]/14 text-[#6e542a] dark:border-[#c99f57]/45 dark:text-[#f3dfb6]'
                        : 'border-[#2c2f33]/15 text-[#5e6266] dark:border-slate-700 dark:text-slate-400'
                    }`}
                  >
                    <Brain className="h-3 w-3" />
                    Memory ({memoryStats.pinned + memoryStats.active})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowKeyBox((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/15 bg-white/80 px-2 py-1 font-medium dark:border-slate-700 dark:bg-[#0f1620]"
                    title="Configure live Gemini / Claude / OpenRouter session API key"
                  >
                    <KeyRound className="h-3 w-3 text-[#8c7042] dark:text-[#e8c47a]" />
                    <span>{usingOfflineDesk ? 'Local Story Desk' : serverAiLabel}</span>
                  </button>
                  {activeThread && (
                    <>
                      <button
                        type="button"
                        onClick={() => onResumeChatOnMap(activeThread)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#8c7042] px-2.5 py-1 font-semibold text-white dark:bg-[#c99f57] dark:text-[#141210]"
                      >
                        <MapIcon className="h-3 w-3" />
                        Open on Map
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${activeThread.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                            exportThreadToMarkdown(activeThread),
                            'text/markdown;charset=utf-8'
                          )
                        }
                        className="rounded-lg border border-[#2c2f33]/15 p-1 dark:border-slate-700"
                        title="Export Thread (.md)"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Optional Collapsible Prompts & Modes Drawer */}
              {showPromptsDrawer && (
                <div className="max-h-[48vh] overflow-y-auto border-b border-[#2c2f33]/12 bg-[#f6f1e6] px-4 py-3 dark:border-slate-800 dark:bg-[#141c28]">
                  <div className="mx-auto max-w-3xl">
                    <ChatPromptsManagerView
                      activeModeId={chatMode}
                      customModes={world.customChatModes || []}
                      customInstructions={world.chatCustomInstructions || ''}
                      stylePrefs={world.chatStylePrefs}
                      compiledSystemPrompt={hubSystemPromptPreview}
                      onSelectMode={(modeId) => {
                        setChatMode(modeId);
                        onNotify(`Switched Hub Chat mode to ${resolveChatMode(modeId, world.customChatModes).label}.`);
                      }}
                      onUpdateCustomInstructions={(txt) => onUpdateChatCustomInstructions?.(txt)}
                      onUpdateStylePrefs={(patch) => onUpdateChatStylePrefs?.(patch)}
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
              )}

              {/* Optional Collapsible AI Key Box */}
              {showKeyBox && (
                <div className="border-b border-[#2c2f33]/12 bg-[#f3ede0] px-4 py-3 text-xs dark:border-slate-800 dark:bg-[#16202c]">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-36">
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider opacity-70">
                        Provider
                      </label>
                      <select
                        value={sessionAiCfg.provider}
                        onChange={(e) =>
                          updateSessionKey({
                            provider: e.target.value as HubSessionAiConfig['provider'],
                          })
                        }
                        className={inputCls}
                      >
                        <option value="">Auto-detect</option>
                        <option value="gemini">Gemini</option>
                        <option value="claude">Claude</option>
                        <option value="openrouter">OpenRouter</option>
                      </select>
                    </div>
                    <div className="w-44">
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider opacity-70">
                        Model (optional)
                      </label>
                      <input
                        value={sessionAiCfg.model}
                        onChange={(e) => updateSessionKey({ model: e.target.value })}
                        placeholder="default model"
                        className={inputCls}
                      />
                    </div>
                    <div className="flex-1 min-w-[200px]">
                      <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider opacity-70">
                        Session API Key (browser sessionStorage only)
                      </label>
                      <input
                        type="password"
                        value={sessionAiCfg.apiKey}
                        onChange={(e) => updateSessionKey({ apiKey: e.target.value })}
                        placeholder="Paste key or leave blank for built-in Local Story Desk"
                        className={inputCls}
                      />
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] pb-2">
                      <input
                        type="checkbox"
                        checked={preferLocalDesk}
                        onChange={(e) => setPreferLocalDesk(e.target.checked)}
                      />
                      Force Local Desk
                    </label>
                  </div>
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {!activeThread || activeThread.messages.length === 0 ? (
                  <div className="mx-auto max-w-2xl py-8 text-center space-y-5">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#8c7042]/16 text-[#8c7042] dark:bg-[#c99f57]/18 dark:text-[#f3dfb6]">
                      {renderChatModeIcon(activeModeDef.iconHint, 'h-6 w-6')}
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-semibold">
                        {activeModeDef.label} · {world.title}
                      </h2>
                      <p className="mt-1 text-xs text-[#5e6266] dark:text-slate-400">
                        {activeModeDef.description} Every thread shares your Memory Vault, Custom Instructions, and Modes across Map Chat, Hub, and Voice.
                      </p>
                    </div>
                    <div className="grid gap-2 text-left sm:grid-cols-2">
                      {HUB_STARTER_PROMPTS.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => void handleSendHubChat(sp)}
                          className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-3 text-xs leading-relaxed text-[#2c2f33] hover:border-[#8c7042] transition dark:border-slate-800 dark:bg-[#151e2a] dark:text-slate-200 dark:hover:border-[#c99f57]"
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="mx-auto max-w-3xl space-y-4">
                    {activeThread.parentThreadTitle && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-700/25 bg-violet-600/10 px-3 py-1.5 text-xs text-violet-950 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-200">
                        <span className="flex items-center gap-1.5">
                          <GitBranch className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Branched from <strong>{activeThread.parentThreadTitle}</strong>
                          </span>
                        </span>
                        {activeThread.parentThreadId &&
                          (world.chatThreads || []).some((t) => t.id === activeThread.parentThreadId) && (
                            <button
                              type="button"
                              onClick={() => setSelectedThreadId(activeThread.parentThreadId!)}
                              className="rounded-md border border-violet-700/30 bg-white/75 px-2 py-0.5 text-[10.5px] font-semibold hover:bg-white dark:border-violet-300/35 dark:bg-violet-950/50"
                            >
                              Open Parent
                            </button>
                          )}
                      </div>
                    )}

                    {activeThread.messages.map((m, idx) => {
                      const isEditing = editingMsgId === m.id;
                      const hasFollowing = idx < activeThread.messages.length - 1;
                      const msgModeMeta = resolveChatMode(m.mode || activeThread.mode, world.customChatModes);
                      return (
                        <div
                          key={m.id}
                          className={`rounded-2xl border p-4 ${
                            m.role === 'user'
                              ? 'ml-10 border-[#8c7042]/30 bg-[#f2ebdc] dark:border-[#c99f57]/35 dark:bg-[#1a2636]'
                              : 'mr-6 border-[#2c2f33]/12 bg-white/90 dark:border-slate-700/60 dark:bg-[#151e2a]'
                          }`}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#64686c] dark:text-slate-400">
                            <div className="flex items-center gap-1.5">
                              <span>
                                {m.role === 'user' ? 'Creator' : m.modelLabel || 'Story Desk / AI Hub'}
                              </span>
                              <span className="rounded bg-black/6 px-1.5 py-0.2 normal-case text-[9.5px] font-semibold text-[#3c4045] dark:bg-white/10 dark:text-slate-200">
                                {msgModeMeta.shortLabel}
                              </span>
                              {m.editedAt && (
                                <span className="rounded bg-black/5 px-1 py-0.2 normal-case font-mono text-[9px] opacity-75 dark:bg-white/10">
                                  edited
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1 normal-case">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsgId(m.id);
                                  setEditingMsgDraft(m.text);
                                }}
                                title="Edit message"
                                className="inline-flex items-center gap-0.5 rounded-md border border-[#2c2f33]/14 px-1.5 py-0.5 text-[10px] hover:bg-black/6 dark:border-slate-700 dark:hover:bg-white/10"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                                Edit
                              </button>
                              {m.role === 'assistant' && (
                                <button
                                  type="button"
                                  disabled={chatSending}
                                  onClick={() => handleHubRegenerate(m.id)}
                                  title="Regenerate reply using active mode & instructions"
                                  className="inline-flex items-center gap-0.5 rounded-md border border-[#2c2f33]/14 px-1.5 py-0.5 text-[10px] hover:bg-black/6 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-white/10"
                                >
                                  <RefreshCw className="h-2.5 w-2.5" />
                                  Regenerate
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleHubBranchFromMessage(m.id)}
                                title="Fork a new conversation branch from this message"
                                className="inline-flex items-center gap-0.5 rounded-md border border-violet-700/25 px-1.5 py-0.5 text-[10px] text-violet-900 hover:bg-violet-600/12 dark:border-violet-400/30 dark:text-violet-200 dark:hover:bg-violet-400/15"
                              >
                                <GitBranch className="h-2.5 w-2.5" />
                                Branch
                              </button>
                              {hasFollowing && (
                                <button
                                  type="button"
                                  onClick={() => handleHubDeleteMessage(m.id, true)}
                                  title="Trim this message and everything below it"
                                  className="rounded-md border border-rose-600/20 px-1.5 py-0.5 text-[10px] text-rose-700 hover:bg-rose-500/10 dark:text-rose-300"
                                >
                                  Trim
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleHubDeleteMessage(m.id, false)}
                                title="Delete message"
                                className="rounded-md p-1 text-rose-600/80 hover:bg-rose-500/12 hover:text-rose-700 dark:text-rose-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                              {m.role === 'assistant' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onAddMemoryEntry({
                                        title: `${activeThread.title} (Hub Note)`,
                                        body: m.text.slice(0, 600),
                                        kind: 'canon_fact',
                                        lifecycle: 'pinned',
                                        scope: 'world',
                                        ageId: activeAge.id,
                                        sourceThreadId: activeThread.id,
                                        tags: ['hub-chat', chatMode],
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#8c7042]/35 px-1.5 py-0.5 text-[10px] text-[#6e542a] hover:bg-[#8c7042]/12 dark:text-[#e8c47a]"
                                  >
                                    <Pin className="h-2.5 w-2.5" />
                                    Pin Memory
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onAddLibraryDoc({
                                        title: activeThread.title,
                                        category: msgModeMeta.defaultLibraryCategory as LibraryDocCategory,
                                        body: m.text,
                                        yearTag: `Y${activeAge.meta.year}`,
                                        tags: ['hub-chat', msgModeMeta.id],
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#2c2f33]/15 px-1.5 py-0.5 text-[10px] hover:bg-black/5 dark:border-slate-700 dark:hover:bg-white/10"
                                  >
                                    <BookOpen className="h-2.5 w-2.5" />
                                    Save Doc
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="space-y-2">
                              <textarea
                                rows={m.role === 'user' ? 3 : 6}
                                value={editingMsgDraft}
                                onChange={(e) => setEditingMsgDraft(e.target.value)}
                                className={`${inputCls} resize-y`}
                              />
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(null);
                                    setEditingMsgDraft('');
                                  }}
                                  className="rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#5e6266] hover:bg-black/6 dark:text-slate-300 dark:hover:bg-white/10"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleHubSaveEdit(m.id, false)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/20 bg-white/80 px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                                >
                                  <Check className="h-3 w-3" />
                                  Save Only
                                </button>
                                {m.role === 'user' && (
                                  <button
                                    type="button"
                                    disabled={chatSending}
                                    onClick={() => handleHubSaveEdit(m.id, true)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#8c7042] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#775d34] disabled:opacity-45 dark:bg-[#c99f57] dark:text-[#141210]"
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                    Save &amp; Re-Run
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <MarkdownArticle content={m.text} />
                          )}
                        </div>
                      );
                    })}
                    {chatSending && (
                      <div className="flex items-center gap-2 text-xs text-[#64686c] dark:text-slate-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Synthesizing grounded response ({activeModeDef.shortLabel})…
                      </div>
                    )}
                    <div ref={chatBottomRef} />
                  </div>
                )}
              </div>

              {/* Composer */}
              <div className="border-t border-[#2c2f33]/12 bg-[#faf7f0]/95 p-3 dark:border-slate-800 dark:bg-[#131b26]">
                <div className="mx-auto flex max-w-3xl items-end gap-2">
                  <textarea
                    rows={2}
                    value={chatDraft}
                    onChange={(e) => setChatDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendHubChat();
                      }
                    }}
                    placeholder={`${activeModeDef.placeholderHint} (Enter to send, Shift+Enter for newline)`}
                    className={`${inputCls} resize-none`}
                  />
                  <button
                    type="button"
                    disabled={chatSending || !chatDraft.trim()}
                    onClick={() => void handleSendHubChat()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#8c7042] px-4 text-xs font-semibold text-white hover:bg-[#775d34] disabled:opacity-45 dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 3: SYSTEM HEALTH & GREENLIGHT READINESS BOARD
            ════════════════════════════════════════════════════════════════ */}
        {section === 'diagnostics' && (
          <div className="mx-auto max-w-5xl space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-semibold">
                  System Health &amp; Greenlight Monitor
                </h1>
                <p className="text-xs text-[#64686c] dark:text-slate-400">
                  Live end-to-end verification across the Express backend, cartographic assets, disk backups, AI providers, and browser storage/canvas engines.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runDiagnostics(false)}
                  disabled={diagLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-2 text-xs font-semibold text-[#faf7f0] hover:bg-[#3c4045] dark:bg-[#c99f57] dark:text-[#141210]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
                  Re-Run Checks
                </button>
                <button
                  type="button"
                  onClick={() => void runDiagnostics(true)}
                  disabled={diagLoading}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/18 bg-white/85 px-3 py-2 text-xs font-medium text-[#232629] hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Globe className="h-3.5 w-3.5" />
                  Probe Live Web APIs (DEM/OSM)
                </button>
                {diagReport && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(formatDiagnosticsMarkdown(diagReport)).catch(() => {});
                      setCopiedDiag(true);
                      window.setTimeout(() => setCopiedDiag(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/18 bg-white/85 px-3 py-2 text-xs font-medium text-[#232629] hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {copiedDiag ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedDiag ? 'Copied' : 'Copy Report'}
                  </button>
                )}
              </div>
            </div>

            {/* Big Verdict Banner */}
            {diagReport && (
              <div className={`rounded-3xl border p-5 ${overallColors.panel}`}>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    {diagReport.overallStatus === 'green' ? (
                      <CheckCircle2 className="h-9 w-9 text-emerald-500 shrink-0" />
                    ) : diagReport.overallStatus === 'amber' ? (
                      <AlertTriangle className="h-9 w-9 text-amber-500 shrink-0" />
                    ) : (
                      <XCircle className="h-9 w-9 text-rose-500 shrink-0" />
                    )}
                    <div>
                      <div className="font-display text-lg font-semibold">
                        {diagReport.overallStatus === 'green'
                          ? 'ALL SYSTEMS GREEN — Ready for Worldbuilding & Wargaming'
                          : diagReport.overallStatus === 'amber'
                            ? 'CORE GREEN — Ready (Optional Cloud API Keys Not Configured)'
                            : `RED ALERT — ${diagReport.counts.red} Subsystem${diagReport.counts.red === 1 ? '' : 's'} Require Attention`}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] opacity-80">
                        Backend: {diagReport.backendReachable ? `${diagReport.mode} · Node ${diagReport.nodeVersion} · Port ${diagReport.port} · Uptime ${diagReport.uptimeSec}s` : 'Offline / Unreachable'} · Checked {new Date(diagReport.checkedAt).toLocaleTimeString()}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-xs font-bold">
                    <span className="rounded-xl bg-emerald-500/20 px-3 py-1.5 text-emerald-700 dark:text-emerald-300">
                      {diagReport.counts.green} GREEN
                    </span>
                    <span className="rounded-xl bg-amber-500/20 px-3 py-1.5 text-amber-800 dark:text-amber-300">
                      {diagReport.counts.amber} AMBER
                    </span>
                    <span className="rounded-xl bg-rose-500/20 px-3 py-1.5 text-rose-700 dark:text-rose-300">
                      {diagReport.counts.red} RED
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Split Backend vs Frontend Check Lists */}
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                  <HardDrive className="h-3.5 w-3.5" />
                  Backend, Assets &amp; API Connections
                </div>
                <div className="space-y-2.5">
                  {backendChecks.map(renderCheckCard)}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                  <Layers className="h-3.5 w-3.5" />
                  Frontend Browser, Storage &amp; Renderer
                </div>
                <div className="space-y-2.5">
                  {frontendChecks.map(renderCheckCard)}
                </div>
              </div>
            </div>

            {/* Local Disk World Backups Manager */}
            <section className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 space-y-3 dark:border-slate-800 dark:bg-[#151e2a]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold">
                    Local Disk World Backups (<code className="font-mono text-xs">.local_worlds/</code>)
                  </h3>
                  <p className="text-[11px] text-[#5e6266] dark:text-slate-400">
                    Save human-readable JSON snapshots straight to your computer&apos;s hard drive alongside browser IndexedDB.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await onSaveWorldToDisk();
                    void runDiagnostics(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#775d34] dark:bg-[#c99f57] dark:text-[#141210]"
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  Backup Active World to Disk
                </button>
              </div>
              {diagReport && diagReport.diskBackups.length > 0 ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {diagReport.diskBackups.map((bk) => (
                    <div
                      key={bk.id}
                      className="flex items-center justify-between rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#101720]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold truncate">{bk.id}.json</div>
                        <div className="text-[10px] text-[#64686c] dark:text-slate-400">
                          {Math.round(bk.bytes / 1024)} KB · {new Date(bk.updatedAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onLoadWorldFromDisk(bk.id)}
                        className="rounded-lg border border-[#8c7042]/40 px-2.5 py-1 text-[11px] font-semibold text-[#6e542a] hover:bg-[#8c7042]/12 dark:text-[#e8c47a]"
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#64686c] dark:text-slate-400">
                  No disk backups yet — click &ldquo;Backup Active World to Disk&rdquo; anytime to write a portable backup file.
                </div>
              )}
            </section>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 4: CROSS-WORLD KNOWLEDGE, MEMORY & UNIVERSAL IMPORT/EXPORT
            ════════════════════════════════════════════════════════════════ */}
        {section === 'knowledge' && (
          <div className="mx-auto max-w-5xl space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-semibold">
                  Knowledge Vault &amp; Universal Interchange
                </h1>
                <p className="text-xs text-[#64686c] dark:text-slate-400">
                  Manage canon memory lifecycles, sweep expired scratchpad notes, and import/export across ChatGPT, Claude, Obsidian, and Atlas Knowledge Packs without opening the map.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterWorld('library')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-2 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Open Full Library Studio
              </button>
            </div>

            {/* Memory Lifecycle KPI Cards */}
            <div className="grid gap-3 sm:grid-cols-4">
              {(
                [
                  { key: 'pinned', count: memoryStats.pinned, color: 'text-[#8c7042] dark:text-[#f3dfb6]' },
                  { key: 'active', count: memoryStats.active, color: 'text-emerald-600 dark:text-emerald-400' },
                  { key: 'expiring', count: memoryStats.expiring, color: 'text-amber-600 dark:text-amber-400' },
                  { key: 'archived', count: memoryStats.archived, color: 'text-slate-500 dark:text-slate-400' },
                ] as const
              ).map((stat) => (
                <div
                  key={stat.key}
                  className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 dark:border-slate-800 dark:bg-[#151e2a]"
                >
                  <div className="text-[11px] font-semibold text-[#5e6266] dark:text-slate-400">
                    {MEMORY_LIFECYCLE_META[stat.key].label}
                  </div>
                  <div className={`mt-1 font-mono text-2xl font-bold ${stat.color}`}>{stat.count}</div>
                </div>
              ))}
            </div>

            {memoryStats.expired > 0 && (
              <div className="flex items-center justify-between rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs">
                <span>
                  <strong>{memoryStats.expired}</strong> expiring working note
                  {memoryStats.expired === 1 ? '' : 's'} passed expiration and can be archived safely.
                </span>
                <button
                  type="button"
                  onClick={onSweepExpiredMemories}
                  className="rounded-xl bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
                >
                  Sweep to Archive
                </button>
              </div>
            )}

            {/* Portable Export + Universal Import */}
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 space-y-3 dark:border-slate-800 dark:bg-[#151e2a]">
                <h3 className="font-display text-sm font-semibold">Portable Exports</h3>
                <p className="text-xs text-[#5e6266] dark:text-slate-400">
                  Export your entire Knowledge Vault (Library Docs + Chat Archive + Memory Cards) for Obsidian, backup, or transfer into another world.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const json = exportKnowledgeBundleJson({
                        worldTitle: world.title,
                        docs: world.libraryDocs || [],
                        threads: world.chatThreads || [],
                        memories: world.memoryEntries || [],
                      });
                      downloadTextFile(
                        `${world.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-knowledge-pack.json`,
                        json,
                        'application/json'
                      );
                      onNotify('Exported Atlas Knowledge Pack (.json)');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-2 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    <FileJson className="h-3.5 w-3.5" />
                    Atlas Knowledge Pack (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        `${world.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-memory-vault.md`,
                        exportMemoryVaultToMarkdown(world.memoryEntries || [], world.title),
                        'text/markdown;charset=utf-8'
                      );
                      onNotify('Exported Obsidian Memory Vault (.md)');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Memory Vault (.md)
                  </button>
                </div>

                {(world.memoryEntries || []).length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                      Recent Memory Cards
                    </div>
                    {(world.memoryEntries || []).slice(0, 4).map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2.5 text-xs dark:border-slate-700/60 dark:bg-[#101720]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold truncate">{m.title}</span>
                          <span className="shrink-0 rounded-full bg-[#8c7042]/16 px-2 py-0.5 text-[9.5px] font-semibold text-[#6e542a] dark:text-[#e8c47a]">
                            {MEMORY_KIND_META[m.kind]?.short || m.kind} · {m.lifecycle}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-[#5e6266] dark:text-slate-400">
                          {m.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 space-y-3 dark:border-slate-800 dark:bg-[#151e2a]">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold">
                    Universal Import (ChatGPT · Claude · Obsidian · Transcripts)
                  </h3>
                  <input
                    ref={knowledgeFileRef}
                    type="file"
                    accept=".json,.md,.markdown,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      setIoFileName(f.name);
                      f.text().then((txt) => setIoText(txt));
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => knowledgeFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#8c7042]/40 bg-[#8c7042]/12 px-2.5 py-1 text-[11px] font-semibold text-[#6e542a] dark:text-[#e8c47a]"
                  >
                    <FolderOpen className="h-3 w-3" />
                    Choose File
                  </button>
                </div>

                {ioFlash && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    {ioFlash}
                  </div>
                )}

                <textarea
                  rows={6}
                  value={ioText}
                  onChange={(e) => setIoText(e.target.value)}
                  placeholder="Paste ChatGPT conversations.json, Claude JSON export, Obsidian Markdown with YAML frontmatter, Atlas Knowledge Pack JSON, or raw User: / Assistant: transcript…"
                  className={`${inputCls} font-mono text-[11px]`}
                />

                {ioPreview && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8c7042]/35 bg-[#8c7042]/10 px-3 py-2 text-xs">
                    <span>
                      <strong>Detected:</strong> {ioPreview.summary.replace(/^Detected:\s*/i, '')}
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmKnowledgeImport}
                      className="rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                    >
                      Import Into {world.title}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 5: GLOBAL STUDIO SETTINGS & MODULAR HUB ROADMAP
            ════════════════════════════════════════════════════════════════ */}
        {section === 'settings' && (
          <div className="mx-auto max-w-5xl space-y-5 p-6">
            <div>
              <h1 className="font-display text-xl font-semibold">
                Global Studio Preferences &amp; Hub Architecture
              </h1>
              <p className="text-xs text-[#64686c] dark:text-slate-400">
                Preferences that apply across all worlds — launch flow, readability, rendering quality, shared AI session key, and open simulation defaults.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {/* Launch Behavior & Theme */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 space-y-4 dark:border-slate-800 dark:bg-[#151e2a]">
                <div className="flex items-center gap-2 font-display text-sm font-semibold">
                  <Sliders className="h-4 w-4 text-[#8c7042] dark:text-[#e8c47a]" />
                  Launch &amp; Display
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-medium">When opening Atlas Studio</div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'hub', label: 'Open Main Menu Hub' },
                        { id: 'last_world', label: 'Resume Active World' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeLaunchPref(opt.id)}
                        className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                          launchPref === opt.id
                            ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#6e542a] dark:border-[#c99f57] dark:bg-[#c99f57]/20 dark:text-[#f3dfb6]'
                            : 'border-[#2c2f33]/14 dark:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium">Color Theme</div>
                    <div className="text-[11px] text-[#64686c] dark:text-slate-400">
                      Applies globally to Hub, Map, Studios &amp; Wargame
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 px-3 py-1.5 text-xs font-semibold dark:border-slate-700"
                  >
                    {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                    {darkMode ? 'Dark Mode' : 'Light Studio'}
                  </button>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-medium">Global UI Text Scale</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['normal', 'comfortable', 'large'] as UiTextScale[]).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => onUpdateRuntimeConfig({ uiScale: sc })}
                        className={`rounded-xl border px-2.5 py-1.5 text-xs capitalize transition ${
                          runtimeConfig.uiScale === sc
                            ? 'border-[#8c7042] bg-[#8c7042]/16 font-semibold dark:border-[#c99f57] dark:bg-[#c99f57]/20'
                            : 'border-[#2c2f33]/14 dark:border-slate-700'
                        }`}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-medium">Base Map Rendering Quality</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['performance', 'balanced', 'ultra'] as BaseMapQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onUpdateRuntimeConfig({ baseMapQuality: q })}
                        className={`rounded-xl border px-2.5 py-1.5 text-xs capitalize transition ${
                          runtimeConfig.baseMapQuality === q
                            ? 'border-[#8c7042] bg-[#8c7042]/16 font-semibold dark:border-[#c99f57] dark:bg-[#c99f57]/20'
                            : 'border-[#2c2f33]/14 dark:border-slate-700'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Open Rulebook & Shared AI Session Key */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-white/85 p-4 space-y-4 dark:border-slate-800 dark:bg-[#151e2a]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-display text-sm font-semibold">
                    <Wrench className="h-4 w-4 text-[#8c7042] dark:text-[#e8c47a]" />
                    Open Simulation Rulebook
                  </div>
                  <button
                    type="button"
                    onClick={onOpenUnderTheHood}
                    className="rounded-xl bg-[#8c7042] px-3 py-1 text-xs font-semibold text-white dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    Open Workbench
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2 dark:border-slate-700 dark:bg-[#101720]">
                    <div className="text-[9.5px] uppercase opacity-65">Algorithm</div>
                    <div className="font-bold">{COMBAT_ALGORITHM_META[rulebook.combatAlgorithm]?.short}</div>
                  </div>
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2 dark:border-slate-700 dark:bg-[#101720]">
                    <div className="text-[9.5px] uppercase opacity-65">Strictness</div>
                    <div className="font-bold capitalize">{rulebook.strictness}</div>
                  </div>
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2 dark:border-slate-700 dark:bg-[#101720]">
                    <div className="text-[9.5px] uppercase opacity-65">IF-THEN Rules</div>
                    <div className="font-bold">{(rulebook.customRules || []).filter((r) => r.enabled).length}</div>
                  </div>
                </div>

                <div className="border-t border-[#2c2f33]/10 pt-3 space-y-2 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <KeyRound className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#e8c47a]" />
                    Shared Session AI Key (Hub Chat + Map Chat)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={sessionAiCfg.provider}
                      onChange={(e) =>
                        updateSessionKey({
                          provider: e.target.value as HubSessionAiConfig['provider'],
                        })
                      }
                      className={inputCls}
                    >
                      <option value="">Auto-detect provider</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="claude">Anthropic Claude</option>
                      <option value="openrouter">OpenRouter</option>
                    </select>
                    <input
                      value={sessionAiCfg.model}
                      onChange={(e) => updateSessionKey({ model: e.target.value })}
                      placeholder="Model override (optional)"
                      className={inputCls}
                    />
                  </div>
                  <input
                    type="password"
                    value={sessionAiCfg.apiKey}
                    onChange={(e) => updateSessionKey({ apiKey: e.target.value })}
                    placeholder="Optional session API key (clears when tab closes)"
                    className={inputCls}
                  />
                </div>
              </div>
            </div>

            {/* What This Higher-Level Hub Opens Up Next */}
            <section className="rounded-2xl border border-[#8c7042]/28 bg-[#faf7f0]/90 p-5 space-y-3 dark:border-[#c99f57]/28 dark:bg-[#141d28]">
              <div className="flex items-center gap-2 font-display text-sm font-semibold text-[#6e542a] dark:text-[#f3dfb6]">
                <Shield className="h-4 w-4" />
                Why This Top-Level Hub Exists — Modular Expansion Slots
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                {[
                  {
                    title: 'Cross-World AI Workshop',
                    desc: 'Brainstorm lore, character arcs, or alternate timelines across worlds without loading map geometry.',
                  },
                  {
                    title: 'Shared Rulepack & Tech Forge',
                    desc: 'Export combat formulas, IF-THEN rules, and tech blueprints once and equip them across any campaign.',
                  },
                  {
                    title: 'Live System Greenlight',
                    desc: 'Instant backend, asset, disk-backup, and AI health visibility before you invest time in a session.',
                  },
                  {
                    title: 'Future GM Companion & RAG',
                    desc: 'Clean plug-in slot for semantic cross-world lore search, session chroniclers, and multiplayer tabletop lobbies.',
                  },
                ].map((card) => (
                  <div
                    key={card.title}
                    className="rounded-xl border border-[#2c2f33]/10 bg-white/80 p-3 dark:border-slate-700/60 dark:bg-[#101720]"
                  >
                    <div className="font-semibold text-[#1f2226] dark:text-slate-100">{card.title}</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#5e6266] dark:text-slate-400">
                      {card.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
