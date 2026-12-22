import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  History,
  Lock,
  MapPin,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildMapChatContext,
  formatTalkAsText,
  loadSavedTalks,
  MAP_CHAT_HOUSE_RULES,
  saveSavedTalks,
  type MapChatMessage,
  type SavedMapTalk,
} from '../../engine/mapChatContext';
import type {
  AtlasCommand,
  FactionId,
  LineCategory,
  LonLat,
  NodeCategory,
  UnitType,
  WorldState,
} from '../../engine/types';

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

interface MapChatPanelProps {
  open: boolean;
  world: WorldState;
  activeAgeId: string;
  anchor: LonLat | null;
  onChangeAnchor: (anchor: LonLat | null) => void;
  onFlyTo: (lon: number, lat: number, zoom?: number) => void;
  onStageProposal: (author: string, summary: string, command: AtlasCommand) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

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
}) => {
  const activeAgeYear = useMemo(() => {
    const age = world.ages.find((a) => a.id === activeAgeId && a.id !== 'age-guide');
    return age?.meta?.year ?? 142;
  }, [world.ages, activeAgeId]);

  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [passcode, setPasscode] = useState(''); // memory only, never persisted
  const [passcodeNeededPrompt, setPasscodeNeededPrompt] = useState(false);

  const [savedTalks, setSavedTalks] = useState<SavedMapTalk[]>(() => loadSavedTalks(world.id));
  const [activeTalkId, setActiveTalkId] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<'chat' | 'saved'>('chat');
  const [confirmDeleteTalkId, setConfirmDeleteTalkId] = useState<string | null>(null);

  const [targetYear, setTargetYear] = useState<number>(activeAgeYear);
  const [radiusKm, setRadiusKm] = useState<number>(250);
  const [messages, setMessages] = useState<MapChatMessage[]>([]);
  const [olderSummary, setOlderSummary] = useState<string>('');
  const [heldProposals, setHeldProposals] = useState<SavedMapTalk['heldProposals']>([]);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [extractingMsgId, setExtractingMsgId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [showHeld, setShowHeld] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);

  // Sync saved talks when world changes
  useEffect(() => {
    setSavedTalks(loadSavedTalks(world.id));
    setActiveTalkId(null);
    setMessages([]);
    setHeldProposals([]);
    setOlderSummary('');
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
        // Ignore transient status fetch failure
      });
    return () => {
      cancelled = true;
    };
  }, [open, passcode]);

  // Scroll to bottom when new messages arrive
  useEffect(() => {
    if (open && viewTab === 'chat') {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending, open, viewTab]);

  const effectiveAnchor: LonLat = anchor || [33.6, 46.15]; // default near Perekop if unmarked yet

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
      }),
    [world, effectiveAnchor, targetYear, radiusKm, messages, olderSummary, activeAgeId]
  );

  const persistTalk = useCallback(
    (
      nextMessages: MapChatMessage[],
      nextHeld: SavedMapTalk['heldProposals'],
      overrideTalkId?: string | null
    ) => {
      const id = overrideTalkId || activeTalkId || makeLocalId('talk');
      const firstUser = nextMessages.find((m) => m.role === 'user')?.text || '';
      const rawTitle = firstUser
        ? firstUser.replace(/\s+/g, ' ').slice(0, 44) + (firstUser.length > 44 ? '…' : '')
        : `${chatCtx.placeName} · Y${targetYear}`;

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
        messages: nextMessages,
        olderSummary: olderSummary || undefined,
        heldProposals: nextHeld,
        updatedAt: new Date().toISOString(),
      };

      setActiveTalkId(id);
      setSavedTalks((prev) => {
        const next = [talk, ...prev.filter((t) => t.id !== id)];
        saveSavedTalks(world.id, next);
        return next;
      });
    },
    [
      activeTalkId,
      chatCtx.placeName,
      chatCtx.resolved.startingAgeId,
      chatCtx.resolved.startingAgeName,
      chatCtx.resolved.startingTurnLabel,
      chatCtx.resolved.startingYear,
      effectiveAnchor,
      olderSummary,
      radiusKm,
      targetYear,
      world.id,
    ]
  );

  const handleNewTalk = () => {
    setActiveTalkId(null);
    setMessages([]);
    setOlderSummary('');
    setHeldProposals([]);
    setTargetYear(activeAgeYear);
    setErrorMsg(null);
    setViewTab('chat');
  };

  const handleOpenSavedTalk = (talk: SavedMapTalk) => {
    setActiveTalkId(talk.id);
    setMessages(talk.messages || []);
    setOlderSummary(talk.olderSummary || '');
    setHeldProposals(talk.heldProposals || []);
    setTargetYear(talk.targetYear);
    setRadiusKm(talk.radiusKm || 250);
    onChangeAnchor(talk.anchor);
    onFlyTo(talk.anchor[0], talk.anchor[1], 6.5);
    setErrorMsg(null);
    setViewTab('chat');
  };

  const handleDeleteTalk = (id: string) => {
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

  const buildHeaders = (): HeadersInit => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (passcode.trim()) {
      headers['x-chat-passcode'] = passcode.trim();
    }
    return headers;
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    if (status?.passcodeRequired && !passcode.trim()) {
      setPasscodeNeededPrompt(true);
      setErrorMsg('Enter the server chat passcode first.');
      return;
    }

    setErrorMsg(null);
    setSending(true);

    const userMsg: MapChatMessage = {
      id: makeLocalId('msg'),
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
      anchor: effectiveAnchor,
      targetYear,
    };
    const nextHistory = [...messages, userMsg];

    const contextBlock = [
      chatCtx.guideText ? `=== WORLD GUIDE ===\n${chatCtx.guideText}` : '',
      `=== YEAR & STARTING PAGE ===\n${chatCtx.yearText}`,
      `=== GROUND WITHIN ${radiusKm} KM ===\n${chatCtx.placeText}`,
      `=== TIMELINE ===\n${chatCtx.timelineText}`,
      olderSummary ? `=== EARLIER SUMMARY ===\n${olderSummary}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          mode: 'chat',
          system: MAP_CHAT_HOUSE_RULES,
          contextBlock,
          messages: nextHistory.slice(-20).map((m) => ({ role: m.role, text: m.text })),
          targetYear,
          startingVersion: chatCtx.resolved.chipLabel,
          anchor: effectiveAnchor,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        passcodeRequired?: boolean;
      };
      if (!resp.ok || !data.reply) {
        if (resp.status === 401 || data.passcodeRequired) {
          setPasscodeNeededPrompt(true);
        }
        setErrorMsg(data.error || `Chat request failed (HTTP ${resp.status}).`);
        return; // keep typed draft intact!
      }

      const assistantMsg: MapChatMessage = {
        id: makeLocalId('msg'),
        role: 'assistant',
        text: data.reply,
        createdAt: new Date().toISOString(),
        anchor: effectiveAnchor,
        targetYear,
      };
      const finalMsgs = [...nextHistory, assistantMsg];
      setMessages(finalMsgs);
      setDraft('');
      persistTalk(finalMsgs, heldProposals);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Network error reaching the chat server.'
      );
      // keep typed draft intact
    } finally {
      setSending(false);
    }
  };

  const handleKeepThis = async (msg: MapChatMessage) => {
    if (extractingMsgId) return;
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
        }
        setErrorMsg(data.error || 'Could not extract proposals from that reply.');
        return;
      }

      const extracted = Array.isArray(data.proposals) ? data.proposals : [];
      if (extracted.length === 0) {
        onNotify('No concrete proposals found in that reply.');
        return;
      }

      const noteSuffix = `Proposed from Map Chat for Year ${targetYear} (starting from ${chatCtx.resolved.chipLabel}). Marked unsure as a chat idea.`;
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
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to extract proposals.'
      );
    } finally {
      setExtractingMsgId(null);
    }
  };

  if (!open) return null;

  return (
    <aside
      aria-label="Map Chat"
      className="glass-panel fixed top-16 right-3 bottom-16 z-30 flex w-[380px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[#2c2f33]/14 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#2c2f33]/10 bg-[#faf7f0]/80 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquare className="h-4 w-4 shrink-0 text-[#2f5b69]" />
          <div className="min-w-0">
            <div className="truncate font-semibold text-xs text-[#24272b]">Map Chat</div>
            <div className="truncate font-mono-num text-[10px] text-[#6d7175]">
              {status
                ? status.configured
                  ? `${status.provider} · ${status.model}`
                  : `${status.provider} · not configured`
                : 'Connecting…'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setViewTab((t) => (t === 'saved' ? 'chat' : 'saved'))}
            title="Saved talks"
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
              viewTab === 'saved'
                ? 'bg-[#2c2f33] text-[#f6f3ec]'
                : 'text-[#555a5f] hover:bg-[#2c2f33]/8'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>{savedTalks.length}</span>
          </button>
          <button
            type="button"
            onClick={handleNewTalk}
            title="Start a new talk"
            className="rounded-lg p-1 text-[#555a5f] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close Map Chat"
            className="rounded-lg p-1 text-[#6d7175] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Location + Year + Radius Context Chip */}
      <div className="border-b border-[#2c2f33]/10 bg-[#f4efe4]/75 px-3 py-2 space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[#24272b]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8c7042]" />
            <span className="truncate font-medium">
              {anchor ? chatCtx.placeName : `Default: ${chatCtx.placeName} (click map to move)`}
            </span>
          </div>
          {anchor && (
            <button
              type="button"
              onClick={() => onFlyTo(anchor[0], anchor[1], 6.5)}
              className="shrink-0 text-[10px] font-medium text-[#2f5b69] hover:underline"
            >
              Center
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label className="flex items-center gap-1 rounded-lg bg-[#fbf9f4] border border-[#2c2f33]/12 px-2 py-0.5">
            <span className="text-[#6d7175]">Year</span>
            <input
              type="number"
              value={targetYear}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (!Number.isNaN(v)) setTargetYear(v);
              }}
              className="w-12 bg-transparent font-mono-num text-[11px] font-semibold text-[#24272b] focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-1 rounded-lg bg-[#fbf9f4] border border-[#2c2f33]/12 px-2 py-0.5">
            <span className="text-[#6d7175]">Radius</span>
            <select
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="bg-transparent font-mono-num text-[11px] font-medium text-[#24272b] focus:outline-none"
            >
              {RADIUS_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r} km
                </option>
              ))}
            </select>
          </label>

          <span className="truncate rounded-lg bg-[#8c7042]/12 px-2 py-0.5 font-mono-num text-[10px] text-[#5e4a28]">
            {chatCtx.resolved.chipLabel}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => setShowContext((v) => !v)}
            className="flex items-center gap-1 text-[10.5px] font-medium text-[#2f5b69] hover:text-[#1f424d]"
          >
            {showContext ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            <Eye className="h-3 w-3" />
            <span>
              What it sees ({chatCtx.includedCount} entries · ~{chatCtx.approxTokens.toLocaleString()} tok)
            </span>
          </button>

          {activeTalkId && (
            <button
              type="button"
              onClick={() => {
                const talk = savedTalks.find((t) => t.id === activeTalkId);
                if (talk) {
                  downloadTextFile(
                    `${talk.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'map-talk'}.md`,
                    formatTalkAsText(talk)
                  );
                }
              }}
              title="Export this talk as Markdown"
              className="flex items-center gap-1 text-[10px] font-medium text-[#5f6367] hover:text-[#24272b]"
            >
              <Download className="h-3 w-3" />
              <span>Export</span>
            </button>
          )}
        </div>

        {showContext && (
          <div className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-2 font-mono-num text-[10px] leading-relaxed text-[#3c4045] whitespace-pre-wrap">
            {chatCtx.droppedCount > 0 && (
              <div className="mb-1.5 rounded bg-[#8c7042]/14 px-1.5 py-0.5 text-[#5e4a28]">
                {chatCtx.droppedCount} farthest entries trimmed to keep context focused.
              </div>
            )}
            {chatCtx.whatItSees}
          </div>
        )}
      </div>

      {/* Optional Passcode Prompt (in memory only) */}
      {(passcodeNeededPrompt || status?.passcodeRequired) && (
        <div className="flex items-center gap-2 border-b border-[#8c7042]/20 bg-[#f6ebd5]/80 px-3 py-1.5 text-[11px]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#7b6137]" />
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="Server chat passcode (session only)"
            className="min-w-0 flex-1 rounded-md border border-[#8c7042]/30 bg-[#fbf9f4] px-2 py-0.5 text-[11px] text-[#24272b] focus:outline-none focus:border-[#8c7042]"
          />
          {passcode && (
            <button
              type="button"
              onClick={() => setPasscodeNeededPrompt(false)}
              className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[#5e4a28] hover:bg-[#8c7042]/15"
            >
              OK
            </button>
          )}
        </div>
      )}

      {/* Body: Saved Talks OR Chat Thread */}
      {viewTab === 'saved' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#555a5f]">
            <span>Saved Talks (stored beside this world)</span>
            <button
              type="button"
              onClick={handleNewTalk}
              className="flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2 py-1 text-[10.5px] text-[#f6f3ec]"
            >
              <Plus className="h-3 w-3" />
              <span>New</span>
            </button>
          </div>

          {savedTalks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2c2f33]/16 p-4 text-center text-xs text-[#6d7175]">
              No saved talks yet. Mark a spot on the map and start a conversation.
            </div>
          ) : (
            savedTalks.map((talk) => (
              <div
                key={talk.id}
                className={`rounded-xl border p-2.5 text-xs transition-colors ${
                  talk.id === activeTalkId
                    ? 'border-[#2f5b69]/40 bg-[#2f5b69]/8'
                    : 'border-[#2c2f33]/10 bg-[#fbf9f4]/80 hover:border-[#2c2f33]/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenSavedTalk(talk)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-[#24272b]">{talk.title}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono-num text-[10px] text-[#6d7175]">
                      <span>{talk.placeName}</span>
                      <span>·</span>
                      <span>Y{talk.targetYear}</span>
                      <span>·</span>
                      <span>{talk.messages.length} msgs</span>
                      {talk.heldProposals.length > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-[#7b6137]">{talk.heldProposals.length} held</span>
                        </>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${talk.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'map-talk'}.md`,
                          formatTalkAsText(talk)
                        )
                      }
                      title="Export talk"
                      className="rounded p-1 text-[#6d7175] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                    {confirmDeleteTalkId === talk.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteTalk(talk.id)}
                          className="rounded bg-[#a8493c] px-1.5 py-0.5 text-[10px] font-medium text-white"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTalkId(null)}
                          className="rounded px-1 py-0.5 text-[10px] text-[#5f6367] hover:bg-[#2c2f33]/8"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTalkId(talk.id)}
                        title="Delete talk"
                        className="rounded p-1 text-[#6d7175] hover:bg-[#a8493c]/12 hover:text-[#a8493c]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
          {messages.length === 0 && (
            <div className="rounded-xl border border-dashed border-[#2c2f33]/16 bg-[#fbf9f4]/60 p-3 text-xs leading-relaxed text-[#555a5f]">
              Mark any spot on the map, set the year you want to think in, and write a note below.
              The chat reads the full World Guide, the nearest map entries within{' '}
              <span className="font-mono-num font-medium">{radiusKm} km</span>, and the surrounding timeline.
              {!chatCtx.resolved.exactYearMatch && (
                <div className="mt-1.5 text-[#644e2a]">
                  Year {targetYear} has no map page yet — starting from {chatCtx.resolved.chipLabel}.
                </div>
              )}
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-2xl px-3 py-2.5 text-xs leading-relaxed ${
                m.role === 'user'
                  ? 'ml-6 bg-[#2c2f33] text-[#f6f3ec]'
                  : 'mr-2 border border-[#2c2f33]/10 bg-[#fbf9f4] text-[#24272b]'
              }`}
            >
              <div className="whitespace-pre-wrap break-words">{m.text}</div>
              {m.role === 'assistant' && (
                <div className="mt-2 flex items-center justify-end border-t border-[#2c2f33]/8 pt-1.5">
                  <button
                    type="button"
                    disabled={extractingMsgId === m.id}
                    onClick={() => void handleKeepThis(m)}
                    className="flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/12 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{extractingMsgId === m.id ? 'Extracting…' : 'Keep this'}</span>
                  </button>
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="mr-6 rounded-2xl border border-[#2c2f33]/10 bg-[#fbf9f4] px-3 py-2 text-xs text-[#6d7175]">
              Thinking against the map…
            </div>
          )}

          {/* Held proposals for years without a map page or locationless items */}
          {heldProposals.length > 0 && (
            <div className="rounded-xl border border-[#8c7042]/28 bg-[#f5eedf]/85 p-2 text-[11px]">
              <button
                type="button"
                onClick={() => setShowHeld((v) => !v)}
                className="flex w-full items-center justify-between font-semibold text-[#5e4a28]"
              >
                <span className="flex items-center gap-1.5">
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>Held with this talk ({heldProposals.length})</span>
                </span>
                {showHeld ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {showHeld && (
                <div className="mt-1.5 space-y-1.5">
                  {heldProposals.map((hp) => (
                    <div
                      key={hp.id}
                      className="rounded-lg bg-[#fbf9f4] p-2 border border-[#8c7042]/18 text-[#2c2f33]"
                    >
                      <div className="font-medium">
                        {hp.summary}{' '}
                        <span className="font-mono-num text-[9.5px] text-[#7b6137]">
                          Y{hp.targetYear}
                          {hp.locationless ? ' · note' : ''}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[#555a5f]">{hp.note}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div ref={threadEndRef} />
        </div>
      )}

      {/* Error banner */}
      {errorMsg && (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl border border-[#a8493c]/30 bg-[#a8493c]/10 px-2.5 py-2 text-[11px] text-[#7a2e25]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#7a2e25]/70 hover:text-[#7a2e25]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Composer */}
      {viewTab === 'chat' && (
        <div className="border-t border-[#2c2f33]/10 bg-[#faf7f0]/85 p-2.5">
          <div className="flex items-end gap-2 rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] p-2 focus-within:border-[#2f5b69]/55">
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={`Ask about ${chatCtx.placeName} in Year ${targetYear}…`}
              className="min-h-[38px] max-h-28 flex-1 resize-none bg-transparent text-xs leading-relaxed text-[#24272b] placeholder:text-[#8c9094] focus:outline-none"
            />
            <button
              type="button"
              disabled={sending || !draft.trim()}
              onClick={() => void handleSend()}
              title="Send message"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2c2f33] text-[#f6f3ec] transition-colors hover:bg-[#3f444a] disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};
