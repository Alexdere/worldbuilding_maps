import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  GitBranch,
  GripHorizontal,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildOfflineCoAuthorPatch,
  extractPatchBlocksFromMarkdown,
  type ChatPatchOp,
} from '../engine/chatPatchEngine';
import { loadHubSessionAiConfig } from '../engine/hubDiagnostics';
import {
  buildMapChatContext,
  generateOfflineStoryDeskDraft,
  getEffectiveChatModes,
  resolveChatMode,
} from '../engine/mapChatContext';
import type {
  AgeEra,
  AtlasCommand,
  ChatThreadRecord,
  FactionId,
  LonLat,
  ManifestRecipe,
  WorkspaceTab,
  WorldState,
} from '../engine/types';
import {
  getVoiceCapabilities,
  loadVoiceSettings,
  markdownToSpokenText,
  PANE_CONTEXT_LABELS,
  parseVoiceIntent,
  saveVoiceSettings,
  type VoiceCompanionSettings,
  type VoiceIntent,
} from '../engine/voiceCompanion';
import { useFloatingWindow } from '../hooks/useFloatingWindow';
import { FloatingWindowHandles } from './ui/FloatingWindowHandles';

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface GlobalVoiceCompanionProps {
  open: boolean;
  world: WorldState;
  activeAge: AgeEra;
  activeTab: WorkspaceTab;
  anchor: LonLat | null;
  onClose: () => void;
  onSwitchTab: (tab: WorkspaceTab) => void;
  onOpenFullChat: (threadId?: string) => void;
  onCloseChat: () => void;
  onShowAllLayers: () => void;
  onBaseLayers: () => void;
  onNextSeason: () => void;
  onSetDarkMode: (dark: boolean) => void;
  onUpsertChatThread: (thread: ChatThreadRecord) => void;
  onApplyCommandBatch: (
    items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
    sourceLabel: string,
    opts?: { source?: 'ai' | 'manual'; faction?: FactionId }
  ) => void;
  onForkWhatIf: (
    items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
    branchTitle: string,
    opts?: { source?: 'ai' | 'manual'; faction?: FactionId }
  ) => void;
  onUndo: () => void;
  onNotify: (msg: string) => void;
  /** Emits live status back to top nav indicator (idle / listening / thinking / speaking) */
  onStatusChange?: (status: 'idle' | 'listening' | 'thinking' | 'speaking') => void;
  /** Optional left offset in pixels so the capsule avoids overlapping open left drawers */
  leftOffsetPx?: number;
}

const VOICE_THREAD_ID_PREFIX = 'voice-companion-';

function renderInlineBold(line: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#181b1e] dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-black/8 px-1 py-0.2 font-mono text-[10.5px] dark:bg-white/10"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderVoiceReplyContent(raw: string): React.ReactNode {
  const cleaned = raw.replace(/```[\s\S]*?```/g, '').trim();
  const clipped = cleaned.length > 440 ? `${cleaned.slice(0, 440).trimEnd()}…` : cleaned;
  const lines = clipped.split('\n').filter((l) => l.trim().length > 0);
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (/^#{1,4}\s+/.test(trimmed)) {
          return (
            <div
              key={i}
              className="font-display text-[11.5px] font-bold tracking-tight text-[#23272b] dark:text-[#f0ddb4]"
            >
              {renderInlineBold(trimmed.replace(/^#{1,4}\s+/, ''))}
            </div>
          );
        }
        if (/^[-*+]\s+/.test(trimmed)) {
          return (
            <div key={i} className="flex items-start gap-1.5 pl-1">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              <span>{renderInlineBold(trimmed.replace(/^[-*+]\s+/, ''))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(trimmed)}</p>;
      })}
    </div>
  );
}

export const GlobalVoiceCompanion: React.FC<GlobalVoiceCompanionProps> = ({
  open,
  world,
  activeAge,
  activeTab,
  anchor,
  onClose,
  onSwitchTab,
  onOpenFullChat,
  onCloseChat,
  onShowAllLayers,
  onBaseLayers,
  onNextSeason,
  onSetDarkMode,
  onUpsertChatThread,
  onApplyCommandBatch,
  onForkWhatIf,
  onUndo,
  onNotify,
  onStatusChange,
  leftOffsetPx = 16,
}) => {
  const caps = useMemo(() => getVoiceCapabilities(), []);
  const [settings, setSettings] = useState<VoiceCompanionSettings>(() => loadVoiceSettings());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const win = useFloatingWindow({
    id: 'voice-companion',
    defaultAnchor: 'bottom-left',
    defaultWidth: 360,
    defaultHeight: 350,
    minWidth: 280,
    maxWidth: 620,
    minHeight: 210,
    leftOffset: leftOffsetPx,
    bottomOffset: 56,
    baseZIndex: 40,
  });

  const [listening, setListening] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [textDraft, setTextDraft] = useState('');
  const [lastUserText, setLastUserText] = useState('');
  const [lastReplyText, setLastReplyText] = useState('');
  const [lastPatchOps, setLastPatchOps] = useState<ChatPatchOp[]>([]);
  const [patchStatus, setPatchStatus] = useState<'pending' | 'approved' | 'forked'>('pending');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [serverAiConfigured, setServerAiConfigured] = useState(false);
  const [voiceMode, setVoiceMode] = useState<string>('casual');

  const effectiveModes = useMemo(
    () => getEffectiveChatModes(world.customChatModes),
    [world.customChatModes]
  );
  const activeVoiceModeDef = useMemo(
    () => resolveChatMode(voiceMode, world.customChatModes),
    [voiceMode, world.customChatModes]
  );

  useEffect(() => {
    if (!effectiveModes.some((m) => m.id === voiceMode)) {
      setVoiceMode('casual');
    }
  }, [effectiveModes, voiceMode]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const handleSubmitPromptRef = useRef<(spoken: string) => Promise<void>>(async () => {});

  const voiceThreadId = `${VOICE_THREAD_ID_PREFIX}${world.id}`;
  const effectiveAnchor: LonLat = anchor || [26.55, 41.67];
  const paneLabel = PANE_CONTEXT_LABELS[activeTab] || activeTab;

  // Report live status to parent top bar
  useEffect(() => {
    const next = listening ? 'listening' : thinking ? 'thinking' : speaking ? 'speaking' : 'idle';
    onStatusChange?.(next);
  }, [listening, thinking, speaking, onStatusChange]);

  // Persist settings
  useEffect(() => {
    saveVoiceSettings(settings);
  }, [settings]);

  // Load SpeechSynthesis voices
  useEffect(() => {
    if (!caps.ttsSupported) return;
    const syncVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list && list.length) setVoices(list);
      } catch {
        // ignore
      }
    };
    syncVoices();
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [caps.ttsSupported]);

  // Probe /api/chat/status lazily when opened
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch('./api/chat/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { configured?: boolean } | null) => {
        if (!cancelled) setServerAiConfigured(Boolean(d?.configured));
      })
      .catch(() => {
        if (!cancelled) setServerAiConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const stopSpeaking = useCallback(() => {
    if (!caps.ttsSupported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    setSpeaking(false);
  }, [caps.ttsSupported]);

  const startListening = useCallback(() => {
    setVoiceError(null);
    if (!caps.sttSupported) {
      setVoiceError('Live microphone speech recognition is not supported in this browser — type below to talk and hear spoken replies.');
      return;
    }
    stopSpeaking();
    try {
      const win = window as unknown as Record<string, unknown>;
      const Ctor = (win.SpeechRecognition || win.webkitSpeechRecognition) as new () => SpeechRecognitionLike;
      const rec = new Ctor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = settings.lang || 'en-US';
      let finalTranscript = '';

      rec.onresult = (ev) => {
        let interim = '';
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          const txt = item[0]?.transcript || '';
          if (item.isFinal) finalTranscript += `${txt} `;
          else interim += txt;
        }
        setInterimText((finalTranscript + interim).trim());
      };
      rec.onerror = (ev) => {
        setListening(false);
        if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setVoiceError(`Microphone error: ${ev.error}`);
        }
      };
      rec.onend = () => {
        setListening(false);
        const committed = finalTranscript.trim();
        setInterimText('');
        if (committed) {
          void handleSubmitPromptRef.current(committed);
        }
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch (err) {
      setListening(false);
      setVoiceError(err instanceof Error ? err.message : 'Could not start microphone.');
    }
  }, [caps.sttSupported, settings.lang, stopSpeaking]);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
  }, []);

  const speakText = useCallback(
    (text: string, allowLoopResume = false) => {
      if (!caps.ttsSupported || !text.trim()) return;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = settings.rate;
        utter.pitch = settings.pitch;
        utter.lang = settings.lang;
        if (settings.voiceURI) {
          const match = voices.find((v) => v.voiceURI === settings.voiceURI);
          if (match) utter.voice = match;
        }
        utter.onstart = () => setSpeaking(true);
        utter.onend = () => {
          setSpeaking(false);
          if (allowLoopResume && settings.handsFreeLoop && caps.sttSupported) {
            window.setTimeout(() => startListening(), 320);
          }
        };
        utter.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeaking(false);
      }
    },
    [caps.ttsSupported, caps.sttSupported, settings, voices, startListening]
  );

  // Stop speech & mic if unmounted
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const appendToSharedThread = useCallback(
    (userText: string, assistantText: string) => {
      const existing = (world.chatThreads || []).find((t) => t.id === voiceThreadId);
      const now = new Date().toISOString();
      const nextMsgs = [
        ...(existing?.messages || []),
        { id: `vm-u-${Date.now()}`, role: 'user' as const, text: userText, at: now, mode: voiceMode },
        { id: `vm-a-${Date.now() + 1}`, role: 'assistant' as const, text: assistantText, at: now, mode: voiceMode },
      ].slice(-60);
      const record: ChatThreadRecord = {
        id: voiceThreadId,
        title: existing?.title || 'Atlas Voice Companion',
        placeName: existing?.placeName || PANE_CONTEXT_LABELS[activeTab] || activeAge.name,
        mode: voiceMode,
        voice: existing?.voice,
        anchor: effectiveAnchor,
        targetYear: activeAge.meta.year,
        radiusKm: existing?.radiusKm || 250,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        messages: nextMsgs,
        olderSummary: existing?.olderSummary,
      };
      onUpsertChatThread(record);
    },
    [world.chatThreads, voiceThreadId, activeTab, activeAge.name, effectiveAnchor, activeAge.meta.year, voiceMode, onUpsertChatThread]
  );

  const executeVoiceIntent = useCallback(
    (intent: VoiceIntent) => {
      if (intent.kind === 'switch_tab') {
        onSwitchTab(intent.tab);
      } else {
        switch (intent.action) {
          case 'stop_speaking':
            stopSpeaking();
            return;
          case 'show_all_layers':
            onShowAllLayers();
            break;
          case 'base_layers':
            onBaseLayers();
            break;
          case 'next_season':
            onNextSeason();
            break;
          case 'open_chat':
            onOpenFullChat(voiceThreadId);
            break;
          case 'close_chat':
            onCloseChat();
            break;
          case 'dark_mode':
            onSetDarkMode(true);
            break;
          case 'light_mode':
            onSetDarkMode(false);
            break;
        }
      }
      setLastReplyText(intent.spokenConfirmation);
      setLastPatchOps([]);
      onNotify(intent.spokenConfirmation);
      if (settings.autoSpeak && intent.spokenConfirmation) {
        speakText(intent.spokenConfirmation, true);
      }
    },
    [
      onSwitchTab,
      stopSpeaking,
      onShowAllLayers,
      onBaseLayers,
      onNextSeason,
      onOpenFullChat,
      voiceThreadId,
      onCloseChat,
      onSetDarkMode,
      onNotify,
      settings.autoSpeak,
      speakText,
    ]
  );

  const handleSubmitPrompt = useCallback(
    async (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt || thinking) return;
      setVoiceError(null);
      setLastUserText(prompt);
      setTextDraft('');

      // 1. Check instant hands-free navigation/studio intents first
      const intent = parseVoiceIntent(prompt);
      if (intent) {
        executeVoiceIntent(intent);
        return;
      }

      setThinking(true);
      setLastPatchOps([]);
      setPatchStatus('pending');

      try {
        const sessionCfg = loadHubSessionAiConfig();
        const hasLive = serverAiConfigured || sessionCfg.apiKey.trim().length > 0;
        const ctx = buildMapChatContext({
          world,
          anchor: effectiveAnchor,
          targetYear: activeAge.meta.year,
          radiusKm: 250,
          history: [],
          activeAgeId: activeAge.id,
          mode: voiceMode,
          allowMapPatches: true,
          queryText: prompt,
        });

        let reply = '';
        if (hasLive) {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (sessionCfg.apiKey.trim()) {
            headers['x-chat-api-key'] = sessionCfg.apiKey.trim();
            if (sessionCfg.provider) headers['x-chat-provider'] = sessionCfg.provider;
            if (sessionCfg.model.trim()) headers['x-chat-model'] = sessionCfg.model.trim();
          }
          const resp = await fetch('./api/chat', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              mode: 'chat',
              system: `${ctx.systemPrompt}\n\nVOICE COMPANION MODE: The creator is currently viewing the "${paneLabel}" pane and speaking in "${activeVoiceModeDef.label}" mode. Keep your reply natural to listen to (2–4 short sentences unless asked for detail), and still include an \`\`\`atlas-patch block if they asked to add or modify the map or world systems.`,
              contextBlock: ctx.contextBlock,
              messages: [{ role: 'user', text: prompt }],
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as { reply?: string };
          if (resp.ok && data.reply) reply = data.reply;
        }

        if (!reply) {
          const offlinePatch = buildOfflineCoAuthorPatch({
            prompt,
            age: activeAge,
            anchor: effectiveAnchor,
            placeName: ctx.placeName,
            pinnedEntities: [],
            defaultFaction: world.livingWorld?.faction || 'compact',
          });
          reply =
            offlinePatch ||
            generateOfflineStoryDeskDraft({
              world,
              anchor: effectiveAnchor,
              targetYear: activeAge.meta.year,
              radiusKm: 250,
              mode: voiceMode,
              voice: 'compact_command',
              prompt: `[Viewing ${paneLabel}] ${prompt}`,
              activeAgeId: activeAge.id,
              includeStrategicTelemetry: true,
            });
        }

        const extracted = extractPatchBlocksFromMarkdown(
          reply,
          activeAge,
          effectiveAnchor,
          world.livingWorld?.faction || 'compact'
        );
        const cleanDisplay = extracted.displayMarkdown || reply;
        setLastReplyText(cleanDisplay);
        setLastPatchOps(extracted.ops);
        appendToSharedThread(prompt, reply);

        if (settings.autoSpeak) {
          const spoken = markdownToSpokenText(cleanDisplay, {
            maxChars: 520,
            patchCount: extracted.ops.length,
          });
          speakText(spoken, true);
        }
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Voice turn failed.');
      } finally {
        setThinking(false);
      }
    },
    [
      thinking,
      executeVoiceIntent,
      serverAiConfigured,
      world,
      effectiveAnchor,
      activeAge,
      voiceMode,
      activeVoiceModeDef.label,
      paneLabel,
      appendToSharedThread,
      settings.autoSpeak,
      speakText,
    ]
  );

  handleSubmitPromptRef.current = handleSubmitPrompt;

  if (!open) return null;

  return (
    <aside
      aria-label="Atlas Voice Companion"
      {...win.focusProps}
      style={win.containerStyle}
      className="glass-panel dark-adapt-ui flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-[#8c7042]/35 text-[#212529] shadow-2xl dark:border-[#c9b07d]/35 dark:text-slate-100"
    >
      <FloatingWindowHandles onResizeStart={win.startResize} disabled={win.minimized} />
      {/* Draggable Header */}
      <div
        {...win.dragHandleProps}
        title="Drag to move · Double-click to reset position"
        className="flex items-center justify-between gap-2 border-b border-[#2c2f33]/10 bg-[#f6f1e6]/85 px-3 py-2 cursor-grab active:cursor-grabbing select-none dark:border-white/10 dark:bg-[#141b24]/95"
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => (listening ? stopListening() : startListening())}
            title={listening ? 'Stop listening' : 'Click to speak'}
            className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition-colors ${
              listening
                ? 'bg-rose-600 text-white'
                : 'bg-emerald-600/16 text-emerald-700 hover:bg-emerald-600/25 dark:bg-emerald-400/20 dark:text-emerald-300'
            }`}
          >
            {(listening || speaking) && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-lg bg-emerald-400/50" />
            )}
            {listening ? <MicOff className="relative h-3.5 w-3.5" /> : <Mic className="relative h-3.5 w-3.5" />}
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-xs font-bold">Atlas Voice</span>
              <span className="rounded bg-[#8c7042]/16 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#6e542a] dark:bg-[#c9b07d]/20 dark:text-[#e6c580]">
                {paneLabel.split(' ')[0]}
              </span>
            </div>
            {!win.minimized && (
              <div className="truncate text-[9.5px] text-[#5e6266] dark:text-slate-400">
                {listening
                  ? 'Listening… speak naturally'
                  : thinking
                    ? 'Thinking against live world…'
                    : speaking
                      ? 'Speaking reply aloud…'
                      : 'Persistent across all panes · Alt+V'}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {!win.minimized && (
            <GripHorizontal className="h-3.5 w-3.5 mr-0.5 text-[#7b7f82] opacity-50 dark:text-slate-400" />
          )}
          <button
            type="button"
            onClick={() => {
              if (speaking) stopSpeaking();
              setSettings((s) => ({ ...s, autoSpeak: !s.autoSpeak }));
            }}
            title={settings.autoSpeak ? 'Mute spoken replies' : 'Enable spoken replies (TTS)'}
            className={`rounded-lg p-1.5 transition-colors ${
              settings.autoSpeak
                ? 'text-emerald-700 hover:bg-emerald-600/12 dark:text-emerald-300'
                : 'text-[#7b7f82] hover:bg-black/8 dark:text-slate-400'
            }`}
          >
            {settings.autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
          {!win.minimized && (
            <>
              <button
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                title="Voice settings (voice, speed, hands-free loop)"
                className={`rounded-lg p-1.5 transition-colors ${
                  settingsOpen
                    ? 'bg-[#2c2f33] text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-[#5e6266] hover:bg-black/8 dark:text-slate-300 dark:hover:bg-white/10'
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onOpenFullChat(voiceThreadId)}
                title="Open this voice conversation in full Narrative Studio"
                className="rounded-lg p-1.5 text-[#5e6266] hover:bg-black/8 hover:text-[#212529] dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          {!win.minimized && win.isCustomized && (
            <button
              type="button"
              onClick={win.resetWindow}
              title="Reset voice panel position & size"
              className="rounded-lg p-1 text-[#5e6266] hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={win.toggleMinimized}
            title={win.minimized ? 'Restore voice panel' : 'Minimize voice panel'}
            className="rounded-lg p-1.5 text-[#5e6266] hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
          >
            {win.minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              stopListening();
              stopSpeaking();
              onClose();
            }}
            title="Hide voice capsule"
            className="rounded-lg p-1.5 text-[#5e6266] hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!win.minimized && (
      <>
      {/* Compact Mode Selector Strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#2c2f33]/8 bg-[#f4efe4]/60 px-2.5 py-1 dark:border-white/8 dark:bg-[#111722]/85">
        {effectiveModes.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setVoiceMode(m.id)}
            title={m.description}
            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors ${
              voiceMode === m.id
                ? 'bg-[#2c2f33] text-[#faf7f0] dark:bg-[#c9b07d] dark:text-[#11161d]'
                : 'text-[#5a5f64] hover:bg-black/6 hover:text-[#1f2226] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white'
            }`}
          >
            {m.shortLabel}
          </button>
        ))}
      </div>

      {/* Voice Settings Drawer */}
      {settingsOpen && (
        <div className="space-y-2 border-b border-[#2c2f33]/10 bg-white/80 px-3 py-2 text-[11px] dark:border-white/10 dark:bg-slate-900/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold text-[#5a5f64] dark:text-slate-300">
              Speech Speed
            </span>
            <div className="flex gap-1">
              {[0.9, 1.04, 1.2, 1.35].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, rate: r }))}
                  className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                    Math.abs(settings.rate - r) < 0.03
                      ? 'bg-[#2c2f33] text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                      : 'bg-black/6 text-[#5a5f64] dark:bg-white/10 dark:text-slate-300'
                  }`}
                >
                  {r.toFixed(1)}×
                </button>
              ))}
            </div>
          </div>

          {voices.length > 0 && (
            <label className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-[#5a5f64] dark:text-slate-400">
                Voice Persona
              </span>
              <select
                value={settings.voiceURI}
                onChange={(e) => setSettings((s) => ({ ...s, voiceURI: e.target.value }))}
                className="rounded-lg border border-[#2c2f33]/16 bg-white px-2 py-1 text-[10.5px] dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">System Default Voice</option>
                {voices.slice(0, 30).map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex cursor-pointer items-center justify-between gap-2 text-[10.5px]">
            <span>Hands-free conversation loop (auto-listen after speaking)</span>
            <input
              type="checkbox"
              checked={settings.handsFreeLoop}
              onChange={(e) => setSettings((s) => ({ ...s, handsFreeLoop: e.target.checked }))}
              className="h-3.5 w-3.5 accent-emerald-600"
            />
          </label>
        </div>
      )}

      {/* Body: Live Transcript & Cleanly Formatted Last Reply */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2.5 text-xs">
        {interimText && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] italic text-emerald-950 dark:text-emerald-200">
            “{interimText}”
          </div>
        )}

        {lastUserText && (
          <div className="text-[10.5px] text-[#5e6266] dark:text-slate-400">
            <strong className="text-[#212529] dark:text-slate-200">You:</strong> {lastUserText}
          </div>
        )}

        {lastReplyText ? (
          <div className="rounded-xl border border-[#2c2f33]/12 bg-white/85 px-2.5 py-2 text-[11.5px] leading-relaxed text-[#1f2326] dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-100">
            <div className="break-words">{renderVoiceReplyContent(lastReplyText)}</div>
            {caps.ttsSupported && (
              <div className="mt-1.5 flex items-center justify-end gap-1.5">
                {speaking ? (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-600/15 px-2 py-0.5 text-[10px] font-semibold text-rose-800 dark:text-rose-200"
                  >
                    <Square className="h-2.5 w-2.5" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      speakText(
                        markdownToSpokenText(lastReplyText, { patchCount: lastPatchOps.length }),
                        false
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-black/6 px-2 py-0.5 text-[10px] font-semibold text-[#494d52] hover:bg-black/10 dark:bg-white/10 dark:text-slate-200"
                  >
                    <Volume2 className="h-2.5 w-2.5" />
                    <span>Speak Again</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#2c2f33]/16 px-2.5 py-2 text-[10.5px] leading-relaxed text-[#5e6266] dark:border-slate-700 dark:text-slate-400">
            Talk while browsing any pane — ask lore questions, say{' '}
            <em>“open powers”</em>, <em>“show all layers”</em>, <em>“next season”</em>, or{' '}
            <em>“add a supply depot here”</em>.
          </div>
        )}

        {voiceError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-800 dark:text-rose-200">
            {voiceError}
          </div>
        )}
      </div>

      {/* Sticky Inline Approval Strip (always visible without scrolling when Voice proposes map/system changes) */}
      {lastPatchOps.length > 0 && (
        <div className="border-t border-amber-600/25 bg-amber-500/10 px-3 py-2 dark:border-[#c9b07d]/30 dark:bg-[#231f17]/90">
          <div className="flex items-center justify-between gap-1 text-[10.5px] font-semibold">
            <span className="inline-flex items-center gap-1 text-amber-950 dark:text-[#f0ddb4]">
              <Sparkles className="h-3 w-3" />
              {patchStatus === 'pending'
                ? `${lastPatchOps.length} Proposed Change${lastPatchOps.length === 1 ? '' : 's'}`
                : patchStatus === 'forked'
                  ? 'Forked What-If Age'
                  : 'Injected to Map'}
            </span>
            {patchStatus !== 'pending' && (
              <button
                type="button"
                onClick={() => {
                  onUndo();
                  setPatchStatus('pending');
                }}
                className="inline-flex items-center gap-0.5 text-[10px] text-emerald-800 hover:underline dark:text-emerald-300"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>Undo</span>
              </button>
            )}
          </div>
          {patchStatus === 'pending' && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const batch = lastPatchOps
                    .filter((o) => Boolean(o.command || (o.recipes && o.recipes.length)))
                    .map((o) => ({ command: o.command, recipes: o.recipes }));
                  if (batch.length) {
                    onApplyCommandBatch(batch, `Voice Patch (${batch.length})`, { source: 'ai' });
                    setPatchStatus('approved');
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950"
              >
                <Check className="h-3 w-3" />
                <span>Approve & Inject</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const batch = lastPatchOps
                    .filter((o) => Boolean(o.command || (o.recipes && o.recipes.length)))
                    .map((o) => ({ command: o.command, recipes: o.recipes }));
                  if (batch.length) {
                    onForkWhatIf(batch, lastPatchOps[0]?.label || 'Voice Branch', { source: 'ai' });
                    setPatchStatus('forked');
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-violet-600/35 bg-violet-500/12 px-2 py-1 text-[10px] font-semibold text-violet-900 dark:border-violet-400/35 dark:text-violet-200"
              >
                <GitBranch className="h-3 w-3" />
                <span>Fork What-If</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Footer: Primary Mic Trigger + Quick Type Fallback */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmitPrompt(textDraft);
        }}
        className="flex items-center gap-1.5 border-t border-[#2c2f33]/10 bg-[#f6f1e6]/70 p-2 dark:border-white/10 dark:bg-[#141b24]/95"
      >
        <button
          type="button"
          onClick={() => (listening ? stopListening() : startListening())}
          title={
            listening
              ? 'Stop listening'
              : caps.sttSupported
                ? 'Click to speak (Alt+V)'
                : 'Browser mic speech recognition unavailable — type to speak back'
          }
          className={`flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold shadow-xs transition ${
            listening
              ? 'bg-rose-600 text-white hover:bg-rose-700'
              : 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400'
          }`}
        >
          {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          <span>{listening ? 'Stop' : 'Speak'}</span>
        </button>

        <input
          type="text"
          value={textDraft}
          onChange={(e) => setTextDraft(e.target.value)}
          placeholder="Or type across any pane…"
          className="min-w-0 flex-1 rounded-xl border border-[#2c2f33]/14 bg-white/90 px-2.5 py-1.5 text-[11.5px] text-[#1f2326] placeholder:text-[#7b7f82] focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400"
        />

        <button
          type="submit"
          disabled={thinking || !textDraft.trim()}
          title="Send and speak reply"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2c2f33] text-white disabled:opacity-40 dark:bg-[#c9b07d] dark:text-[#11161d]"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
      </>
      )}
    </aside>
  );
};
