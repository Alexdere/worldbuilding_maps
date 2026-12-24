import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Brain,
  Check,
  Clock,
  Copy,
  Crosshair,
  Download,
  Edit3,
  Eye,
  FileJson,
  FilePlus2,
  FileText,
  MapPin,
  MessageSquare,
  Pin,
  Play,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BUILTIN_LIBRARY_DOCS,
  LIBRARY_CATEGORY_LABELS,
  type BuiltinLibraryDoc,
} from '../../data/libraryDocs';
import {
  FACTION_COLORS,
  FACTION_LABELS,
  isNonAlignedFaction,
} from '../../data/seedWorld';
import {
  createMemoryExpiryIso,
  distillMemoriesFromThread,
  exportKnowledgeBundleJson,
  exportMemoryVaultToMarkdown,
  exportThreadToMarkdown,
  importExternalKnowledge,
  isMemoryExpired,
  MEMORY_KIND_META,
  MEMORY_LIFECYCLE_META,
} from '../../engine/knowledgeIO';
import type {
  AgeEra,
  ChatThreadRecord,
  FactionId,
  LibraryDocCategory,
  LibraryDocument,
  MemoryKind,
  MemoryLifecycle,
  SelectionTarget,
  WorldMemoryEntry,
} from '../../types/world';
import { MarkdownArticle } from './MarkdownArticle';

interface LibraryStudioProps {
  age: AgeEra;
  worldTitle?: string;
  customDocs: LibraryDocument[];
  chatThreads?: ChatThreadRecord[];
  memoryEntries?: WorldMemoryEntry[];
  onAddDoc: (doc: Omit<LibraryDocument, 'id' | 'updatedAt'> & { id?: string }) => LibraryDocument;
  onUpdateDoc: (id: string, patch: Partial<LibraryDocument>) => void;
  onDeleteDoc: (id: string) => void;
  onDeleteChatThread?: (id: string) => void;
  onResumeChatThread?: (thread: ChatThreadRecord) => void;
  onAddMemoryEntry?: (entry: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateMemoryEntry?: (id: string, patch: Partial<WorldMemoryEntry>) => void;
  onDeleteMemoryEntry?: (id: string) => void;
  onSweepExpiredMemories?: () => void;
  onImportKnowledgeBundle?: (bundle: {
    docs: Omit<LibraryDocument, 'id' | 'updatedAt'>[];
    threads: ChatThreadRecord[];
    memories: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[];
  }) => void;
  onFocusOnMap: (lon: number, lat: number, zoom: number, sel?: SelectionTarget) => void;
  onOpenPowers: () => void;
}

type LibraryMode = 'docs' | 'chats' | 'memory' | 'factions' | 'markers';
type MarkerFilter = 'all' | 'lore' | 'infra' | 'elara' | 'claude' | 'unsure';

interface MarkerEntry {
  kind: 'node' | 'line' | 'zone';
  id: string;
  label: string;
  category: string;
  side?: string;
  notes: string;
  reviewStatus?: string;
  lon: number;
  lat: number;
  zoom: number;
}

function avgLonLat(pts: Array<[number, number]>): [number, number] {
  if (!pts || pts.length === 0) return [15, 42];
  let slon = 0;
  let slat = 0;
  for (const [lo, la] of pts) {
    slon += lo;
    slat += la;
  }
  return [slon / pts.length, slat / pts.length];
}

function downloadFile(filename: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadMarkdown(filename: string, content: string) {
  const safeName = filename.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'note';
  downloadFile(`${safeName}.md`, content, 'text/markdown;charset=utf-8');
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none dark:border-slate-600/70 dark:bg-slate-900/80 dark:text-slate-100';

export const LibraryStudio: React.FC<LibraryStudioProps> = ({
  age,
  worldTitle = 'World Atlas',
  customDocs,
  chatThreads = [],
  memoryEntries = [],
  onAddDoc,
  onUpdateDoc,
  onDeleteDoc,
  onDeleteChatThread,
  onResumeChatThread,
  onAddMemoryEntry,
  onUpdateMemoryEntry,
  onDeleteMemoryEntry,
  onSweepExpiredMemories,
  onImportKnowledgeBundle,
  onFocusOnMap,
  onOpenPowers,
}) => {
  const [mode, setMode] = useState<LibraryMode>('docs');
  const [docSearch, setDocSearch] = useState('');
  const [docCategoryFilter, setDocCategoryFilter] = useState<'all' | LibraryDocCategory>('all');
  const [selectedDocRef, setSelectedDocRef] = useState<{ kind: 'builtin' | 'custom'; id: string }>({
    kind: 'builtin',
    id: BUILTIN_LIBRARY_DOCS[0].id,
  });
  const [builtinCache, setBuiltinCache] = useState<Record<string, string>>({});
  const [loadingDocId, setLoadingDocId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [markerSearch, setMarkerSearch] = useState('');
  const [markerFilter, setMarkerFilter] = useState<MarkerFilter>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const universalFileRef = useRef<HTMLInputElement | null>(null);

  // Previous Chats tab state
  const [chatSearch, setChatSearch] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(chatThreads[0]?.id || null);

  // Memory Vault tab state
  const [memSearch, setMemSearch] = useState('');
  const [memLifecycleFilter, setMemLifecycleFilter] = useState<'active_all' | MemoryLifecycle>('active_all');
  const [memKindFilter, setMemKindFilter] = useState<'all' | MemoryKind>('all');
  const [newMemOpen, setNewMemOpen] = useState(false);
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemBody, setNewMemBody] = useState('');
  const [newMemKind, setNewMemKind] = useState<MemoryKind>('canon_fact');
  const [newMemLifecycle, setNewMemLifecycle] = useState<MemoryLifecycle>('pinned');
  const [newMemExpiryDays, setNewMemExpiryDays] = useState<number>(30);
  const [newMemTags, setNewMemTags] = useState('');

  // Universal Import / Export Hub modal state
  const [ioModalOpen, setIoModalOpen] = useState(false);
  const [ioPasteText, setIoPasteText] = useState('');
  const [ioFileName, setIoFileName] = useState<string | undefined>(undefined);
  const [ioFlash, setIoFlash] = useState<string | null>(null);

  const activeBuiltin: BuiltinLibraryDoc | null =
    selectedDocRef.kind === 'builtin'
      ? BUILTIN_LIBRARY_DOCS.find((d) => d.id === selectedDocRef.id) || null
      : null;

  const activeCustom: LibraryDocument | null =
    selectedDocRef.kind === 'custom'
      ? customDocs.find((d) => d.id === selectedDocRef.id) || null
      : null;

  useEffect(() => {
    if (!activeBuiltin) return;
    if (builtinCache[activeBuiltin.id] !== undefined) {
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadingDocId(activeBuiltin.id);
    setLoadError(null);
    fetch(activeBuiltin.url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (cancelled) return;
        setBuiltinCache((prev) => ({ ...prev, [activeBuiltin.id]: text }));
        setLoadingDocId(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Failed to load document.');
        setLoadingDocId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBuiltin, builtinCache]);

  const filteredBuiltins = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return BUILTIN_LIBRARY_DOCS.filter((d) => {
      if (docCategoryFilter !== 'all' && d.category !== docCategoryFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        (d.yearTag || '').toLowerCase().includes(q)
      );
    });
  }, [docSearch, docCategoryFilter]);

  const filteredCustom = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return customDocs.filter((d) => {
      if (docCategoryFilter !== 'all' && d.category !== docCategoryFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q) ||
        (d.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [customDocs, docSearch, docCategoryFilter]);

  const factionStats = useMemo(() => {
    const ids = Object.keys(FACTION_LABELS) as FactionId[];
    return ids.map((id) => {
      const units = age.units.filter((u) => u.side === id);
      const nodes = age.nodes.filter((n) => n.faction === id);
      const lines = age.lines.filter((l) => l.side === id);
      const zones = age.zones.filter((z) => z.side === id);
      const power = age.powers.find((p) => p.id === id || p.n.toLowerCase() === FACTION_LABELS[id].toLowerCase());
      const dossier = customDocs.find((d) => d.category === 'faction' && d.factionId === id);
      const sampleAnchor: [number, number] | null =
        units[0]
          ? [units[0].lon, units[0].lat]
          : nodes[0]
            ? [nodes[0].lon, nodes[0].lat]
            : lines[0]?.pts?.[0]
              ? lines[0].pts[0]
              : zones[0]?.pts?.[0]
                ? avgLonLat(zones[0].pts)
                : null;
      return {
        id,
        label: FACTION_LABELS[id],
        color: FACTION_COLORS[id] || '#6b5c42',
        isLocal: isNonAlignedFaction(id),
        unitCount: units.length,
        nodeCount: nodes.length,
        lineCount: lines.length,
        zoneCount: zones.length,
        power,
        dossier,
        sampleAnchor,
      };
    });
  }, [age, customDocs]);

  const annotatedMarkers = useMemo<MarkerEntry[]>(() => {
    const out: MarkerEntry[] = [];
    for (const n of age.nodes) {
      if (!n.notes) continue;
      out.push({
        kind: 'node',
        id: n.id,
        label: n.name,
        category: n.category,
        side: n.faction,
        notes: n.notes,
        reviewStatus: n.reviewStatus,
        lon: n.lon,
        lat: n.lat,
        zoom: 2.8,
      });
    }
    for (const l of age.lines) {
      if (!l.notes) continue;
      const [lon, lat] = avgLonLat(l.pts);
      out.push({
        kind: 'line',
        id: l.id,
        label: l.label || l.category,
        category: l.category,
        side: l.side,
        notes: l.notes,
        reviewStatus: l.reviewStatus,
        lon,
        lat,
        zoom: 2.0,
      });
    }
    for (const z of age.zones) {
      if (!z.notes) continue;
      const [lon, lat] = avgLonLat(z.pts || []);
      out.push({
        kind: 'zone',
        id: z.id,
        label: z.label || z.category,
        category: z.category,
        side: z.side,
        notes: z.notes,
        reviewStatus: z.reviewStatus,
        lon,
        lat,
        zoom: 2.2,
      });
    }
    return out.sort((a, b) => {
      const score = (m: MarkerEntry) => (m.id.startsWith('lore-') ? 0 : m.id.startsWith('infra-') ? 1 : 2);
      return score(a) - score(b) || a.label.localeCompare(b.label);
    });
  }, [age]);

  const filteredMarkers = useMemo(() => {
    const q = markerSearch.trim().toLowerCase();
    return annotatedMarkers.filter((m) => {
      if (markerFilter === 'lore' && !m.id.startsWith('lore-')) return false;
      if (markerFilter === 'infra' && !m.id.startsWith('infra-')) return false;
      if (markerFilter === 'elara' && !/^from elara/i.test(m.notes)) return false;
      if (markerFilter === 'claude' && !/^claude's placement/i.test(m.notes)) return false;
      if (markerFilter === 'unsure' && m.reviewStatus !== 'unsure') return false;
      if (!q) return true;
      return (
        m.label.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        (m.side || '').toLowerCase().includes(q)
      );
    });
  }, [annotatedMarkers, markerSearch, markerFilter]);

  const handleNewNote = () => {
    const created = onAddDoc({
      title: 'Untitled Note',
      category: 'note',
      body: '# Untitled Note\n\nWrite markdown, tables, faction lore, or raw text here.\n',
      yearTag: `Y${age.meta.year}`,
    });
    setMode('docs');
    setSelectedDocRef({ kind: 'custom', id: created.id });
    setEditing(true);
  };

  const handleDuplicateBuiltin = (doc: BuiltinLibraryDoc) => {
    const text = builtinCache[doc.id] || '';
    const created = onAddDoc({
      title: `${doc.title} (Copy)`,
      category: doc.category,
      body: text,
      summary: doc.summary,
      yearTag: doc.yearTag,
    });
    setSelectedDocRef({ kind: 'custom', id: created.id });
    setEditing(true);
  };

  const handleOpenFactionDossier = (factionId: FactionId, label: string) => {
    const existing = customDocs.find((d) => d.category === 'faction' && d.factionId === factionId);
    if (existing) {
      setMode('docs');
      setSelectedDocRef({ kind: 'custom', id: existing.id });
      setEditing(false);
      return;
    }
    const created = onAddDoc({
      title: `${label} — Faction Dossier`,
      category: 'faction',
      factionId,
      yearTag: `Y${age.meta.year}`,
      body: `# ${label}\n\n## Overview\n\nAdd background, doctrine, leadership, and territorial goals here.\n\n## Active Forces (Year ${age.meta.year})\n\n- Units: ${age.units.filter((u) => u.side === factionId).length}\n- Sites & Bases: ${age.nodes.filter((n) => n.faction === factionId).length}\n- Lines & Routes: ${age.lines.filter((l) => l.side === factionId).length}\n- Zones: ${age.zones.filter((z) => z.side === factionId).length}\n`,
    });
    setMode('docs');
    setSelectedDocRef({ kind: 'custom', id: created.id });
    setEditing(true);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    let lastCreated: LibraryDocument | null = null;
    for (const file of files) {
      const text = await file.text();
      const title = file.name.replace(/\.(md|markdown|txt)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Note';
      lastCreated = onAddDoc({
        title,
        category: 'note',
        body: text,
        summary: `Imported from ${file.name}`,
      });
    }
    if (lastCreated) {
      setMode('docs');
      setSelectedDocRef({ kind: 'custom', id: lastCreated.id });
      setEditing(false);
    }
  };

  const filteredChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return [...chatThreads]
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
      .filter((t) => {
        if (!q) return true;
        return (
          t.title.toLowerCase().includes(q) ||
          (t.placeName || '').toLowerCase().includes(q) ||
          (t.tags || []).some((tg) => tg.toLowerCase().includes(q)) ||
          t.messages.some((m) => m.text.toLowerCase().includes(q))
        );
      });
  }, [chatThreads, chatSearch]);

  const activeChatThread: ChatThreadRecord | null =
    filteredChats.find((c) => c.id === selectedChatId) || filteredChats[0] || null;

  const expiredMemoryCount = useMemo(
    () => memoryEntries.filter((e) => isMemoryExpired(e)).length,
    [memoryEntries]
  );

  const activeMemoryCount = useMemo(
    () => memoryEntries.filter((e) => e.lifecycle !== 'archived').length,
    [memoryEntries]
  );

  const filteredMemories = useMemo(() => {
    const q = memSearch.trim().toLowerCase();
    return [...memoryEntries]
      .sort((a, b) => {
        const rank = (l: MemoryLifecycle) => (l === 'pinned' ? 0 : l === 'active' ? 1 : l === 'expiring' ? 2 : 3);
        return rank(a.lifecycle) - rank(b.lifecycle) || (b.updatedAt || '').localeCompare(a.updatedAt || '');
      })
      .filter((m) => {
        if (memLifecycleFilter === 'active_all' && m.lifecycle === 'archived') return false;
        if (memLifecycleFilter !== 'active_all' && m.lifecycle !== memLifecycleFilter) return false;
        if (memKindFilter !== 'all' && m.kind !== memKindFilter) return false;
        if (!q) return true;
        return (
          m.title.toLowerCase().includes(q) ||
          m.body.toLowerCase().includes(q) ||
          (m.tags || []).some((tg) => tg.toLowerCase().includes(q))
        );
      });
  }, [memoryEntries, memSearch, memLifecycleFilter, memKindFilter]);

  const ioPreview = useMemo(() => {
    if (!ioPasteText.trim()) return null;
    return importExternalKnowledge(ioPasteText, ioFileName);
  }, [ioPasteText, ioFileName]);

  const handleConfirmExternalImport = () => {
    if (!ioPreview) return;
    if (onImportKnowledgeBundle) {
      onImportKnowledgeBundle({
        docs: ioPreview.docs,
        threads: ioPreview.threads,
        memories: ioPreview.memories,
      });
    } else {
      for (const d of ioPreview.docs) onAddDoc(d);
      if (onAddMemoryEntry) {
        for (const m of ioPreview.memories) onAddMemoryEntry(m);
      }
    }
    setIoFlash(ioPreview.summary.replace(/^Detected:\s*/i, 'Imported: '));
    setIoPasteText('');
    setIoFileName(undefined);
    if (ioPreview.threads.length > 0) setMode('chats');
    else if (ioPreview.memories.length > 0 && ioPreview.docs.length === 0) setMode('memory');
    else setMode('docs');
    window.setTimeout(() => setIoFlash(null), 4000);
  };

  const handleCreateMemory = () => {
    if (!newMemTitle.trim() || !newMemBody.trim() || !onAddMemoryEntry) return;
    const tags = newMemTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    onAddMemoryEntry({
      title: newMemTitle.trim(),
      body: newMemBody.trim(),
      kind: newMemKind,
      lifecycle: newMemLifecycle,
      scope: 'world',
      ageId: age.id,
      tags: tags.length > 0 ? tags : undefined,
      expiresAt:
        newMemLifecycle === 'expiring' ? createMemoryExpiryIso(Math.max(1, newMemExpiryDays)) : undefined,
    });
    setNewMemTitle('');
    setNewMemBody('');
    setNewMemTags('');
    setNewMemOpen(false);
  };

  const activeDocText = activeBuiltin
    ? builtinCache[activeBuiltin.id] || ''
    : activeCustom
      ? activeCustom.body
      : '';

  return (
    <div className="dark-adapt-ui flex h-full w-full flex-col bg-[#f4efe4] text-[#2c2f33]">
      {/* Slim Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0]/95 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#8c7042]" />
            <h1 className="font-display text-base font-semibold text-[#1f2226]">Library &amp; Memory</h1>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-0.5">
            {(
              [
                { id: 'docs', label: 'Documents', icon: FileText, count: BUILTIN_LIBRARY_DOCS.length + customDocs.length },
                { id: 'chats', label: 'Previous Chats', icon: MessageSquare, count: chatThreads.length },
                { id: 'memory', label: 'Memory Vault', icon: Brain, count: activeMemoryCount },
                { id: 'factions', label: 'Factions', icon: Shield, count: factionStats.length },
                { id: 'markers', label: 'Markers & Notes', icon: MapPin, count: annotatedMarkers.length },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = mode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMode(t.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-[#2c2f33] text-[#f6f3ec]'
                      : 'text-[#4a4e53] hover:bg-[#2c2f33]/8'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                  <span className={`font-mono text-[10px] ${active ? 'opacity-80' : 'opacity-60'}`}>
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt"
            multiple
            className="hidden"
            onChange={handleImportFile}
          />
          <button
            type="button"
            onClick={() => setIoModalOpen(true)}
            className="flex items-center gap-1.5 rounded-xl border border-[#8c7042]/35 bg-[#8c7042]/12 px-2.5 py-1.5 text-xs font-semibold text-[#6e542a] hover:bg-[#8c7042]/20 dark:border-[#c99f57]/40 dark:bg-[#c99f57]/15 dark:text-[#e8c47a]"
            title="Import ChatGPT, Claude, Obsidian/Markdown, or Export Portable Knowledge Pack"
          >
            <Upload className="h-3.5 w-3.5" />
            Import / Export Hub
          </button>
          <button
            type="button"
            onClick={handleNewNote}
            className="flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-medium text-[#f6f3ec] hover:opacity-90"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            New Note
          </button>
        </div>
      </div>

      {/* Mode: Documents */}
      {mode === 'docs' && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Sidebar */}
          <aside className="flex w-72 shrink-0 flex-col border-r border-[#2c2f33]/12 bg-[#f6f3ec]">
            <div className="space-y-2 border-b border-[#2c2f33]/10 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e]" />
                <input
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Search docs & notes..."
                  className={`${inputCls} pl-8`}
                />
              </div>
              <select
                value={docCategoryFilter}
                onChange={(e) => setDocCategoryFilter(e.target.value as 'all' | LibraryDocCategory)}
                className={inputCls}
              >
                <option value="all">All categories</option>
                {(Object.keys(LIBRARY_CATEGORY_LABELS) as LibraryDocCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {LIBRARY_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
              {filteredCustom.length > 0 && (
                <div>
                  <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#64696e]">
                    My Notes & Faction Dossiers ({filteredCustom.length})
                  </div>
                  <div className="space-y-1">
                    {filteredCustom.map((doc) => {
                      const isSel = selectedDocRef.kind === 'custom' && selectedDocRef.id === doc.id;
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => {
                            setSelectedDocRef({ kind: 'custom', id: doc.id });
                            setEditing(false);
                            setConfirmDeleteId(null);
                          }}
                          className={`w-full rounded-xl px-2.5 py-2 text-left transition ${
                            isSel
                              ? 'border border-[#8c7042]/45 bg-[#ece3d1]'
                              : 'border border-transparent hover:bg-[#2c2f33]/6'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-[#1f2226]">
                              {doc.title}
                            </span>
                            <span className="shrink-0 font-mono text-[9.5px] uppercase text-[#64696e]">
                              {doc.category}
                            </span>
                          </div>
                          {doc.summary && (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-[#555a5f]">
                              {doc.summary}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#64696e]">
                  Atlas Corpus ({filteredBuiltins.length})
                </div>
                <div className="space-y-1">
                  {filteredBuiltins.map((doc) => {
                    const isSel = selectedDocRef.kind === 'builtin' && selectedDocRef.id === doc.id;
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setSelectedDocRef({ kind: 'builtin', id: doc.id });
                          setEditing(false);
                          setConfirmDeleteId(null);
                        }}
                        className={`w-full rounded-xl px-2.5 py-2 text-left transition ${
                          isSel
                            ? 'border border-[#8c7042]/45 bg-[#ece3d1]'
                            : 'border border-transparent hover:bg-[#2c2f33]/6'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-semibold text-[#1f2226]">
                            {doc.title}
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {doc.isNew && (
                              <span className="rounded bg-[#2f5b69] px-1 py-0.5 font-mono text-[9px] font-semibold text-[#f6f3ec]">
                                NEW
                              </span>
                            )}
                            {doc.yearTag && (
                              <span className="font-mono text-[9.5px] text-[#64696e]">
                                {doc.yearTag}
                              </span>
                            )}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#555a5f]">
                          {doc.summary}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Reader / Editor */}
          <main className="flex min-w-0 flex-1 flex-col bg-[#faf7f0]">
            {(activeBuiltin || activeCustom) ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/10 bg-[#f6f3ec]/80 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    {activeCustom && editing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={activeCustom.title}
                          onChange={(e) => onUpdateDoc(activeCustom.id, { title: e.target.value })}
                          className="min-w-[200px] flex-1 rounded-lg border border-[#2c2f33]/18 bg-[#fbf9f4] px-2.5 py-1 text-sm font-semibold text-[#1f2226] focus:border-[#8c7042] focus:outline-none"
                        />
                        <select
                          value={activeCustom.category}
                          onChange={(e) =>
                            onUpdateDoc(activeCustom.id, {
                              category: e.target.value as LibraryDocCategory,
                            })
                          }
                          className="rounded-lg border border-[#2c2f33]/18 bg-[#fbf9f4] px-2 py-1 text-xs text-[#2c2f33]"
                        >
                          {(Object.keys(LIBRARY_CATEGORY_LABELS) as LibraryDocCategory[]).map((cat) => (
                            <option key={cat} value={cat}>
                              {LIBRARY_CATEGORY_LABELS[cat]}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="truncate font-display text-base font-semibold text-[#1f2226]">
                          {activeBuiltin ? activeBuiltin.title : activeCustom?.title}
                        </span>
                        <span className="shrink-0 rounded border border-[#2c2f33]/14 bg-[#f1ebde] px-1.5 py-0.5 font-mono text-[10px] text-[#555a5f]">
                          {LIBRARY_CATEGORY_LABELS[(activeBuiltin || activeCustom)!.category]}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {activeBuiltin && (
                      <button
                        type="button"
                        onClick={() => handleDuplicateBuiltin(activeBuiltin)}
                        disabled={!builtinCache[activeBuiltin.id]}
                        className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1] disabled:opacity-40"
                        title="Create an editable personal copy in My Notes"
                      >
                        <Copy className="h-3 w-3" />
                        Duplicate & Edit
                      </button>
                    )}
                    {activeCustom && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditing((v) => !v)}
                          className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
                        >
                          {editing ? <Eye className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
                          {editing ? 'Preview' : 'Edit'}
                        </button>
                        {confirmDeleteId === activeCustom.id ? (
                          <div className="flex items-center gap-1 rounded-lg border border-[#7a2e25]/40 bg-[#f6ebd5] px-2 py-0.5">
                            <span className="text-[11px] font-medium text-[#7a2e25]">Delete?</span>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteDoc(activeCustom.id);
                                setConfirmDeleteId(null);
                                setSelectedDocRef({ kind: 'builtin', id: BUILTIN_LIBRARY_DOCS[0].id });
                              }}
                              className="rounded bg-[#7a2e25] px-1.5 py-0.5 text-[10px] font-semibold text-white"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-[10px] text-[#4a4e53] hover:bg-[#2c2f33]/10"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(activeCustom.id)}
                            className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/14 px-2 py-1 text-[11px] text-[#64696e] hover:border-[#7a2e25]/40 hover:text-[#7a2e25]"
                            title="Delete custom note"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        downloadMarkdown(
                          (activeBuiltin || activeCustom)!.title,
                          activeDocText
                        )
                      }
                      disabled={!activeDocText}
                      className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-1 text-[11px] text-[#2c2f33] hover:bg-[#ece3d1] disabled:opacity-40"
                      title="Download as Markdown"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-5">
                  {activeBuiltin && loadingDocId === activeBuiltin.id && (
                    <div className="text-xs text-[#64696e]">Loading document...</div>
                  )}
                  {activeBuiltin && loadError && (
                    <div className="rounded-xl border border-[#7a2e25]/30 bg-[#f6ebd5] px-3 py-2 text-xs text-[#7a2e25]">
                      Could not load document ({loadError}).
                    </div>
                  )}
                  {activeCustom && editing ? (
                    <div className="mx-auto flex h-full max-w-[960px] flex-col gap-3">
                      <input
                        value={activeCustom.summary || ''}
                        onChange={(e) => onUpdateDoc(activeCustom.id, { summary: e.target.value })}
                        placeholder="Short summary (optional)..."
                        className={inputCls}
                      />
                      <textarea
                        value={activeCustom.body}
                        onChange={(e) => onUpdateDoc(activeCustom.id, { body: e.target.value })}
                        placeholder="# Heading&#10;&#10;Write Markdown or plain text here..."
                        className="min-h-[420px] flex-1 resize-none rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] p-4 font-mono text-[12.5px] leading-relaxed text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
                      />
                    </div>
                  ) : (
                    activeDocText && (
                      <div className="mx-auto max-w-[82ch] pb-12">
                        <MarkdownArticle content={activeDocText} />
                      </div>
                    )
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-[#64696e]">
                Select a document or create a new note.
              </div>
            )}
          </main>
        </div>
      )}

      {/* Mode: Factions */}
      {mode === 'factions' && (
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="mx-auto max-w-6xl space-y-6">
            {([false, true] as const).map((isLocalGroup) => {
              const list = factionStats.filter((f) => f.isLocal === isLocalGroup);
              return (
                <section key={String(isLocalGroup)} className="space-y-3">
                  <div className="flex items-center justify-between border-b border-[#2c2f33]/12 pb-1.5">
                    <h2 className="font-display text-lg font-semibold text-[#1f2226]">
                      {isLocalGroup ? 'Local & Non-Aligned Forces' : 'Major Powers & Polities'}
                    </h2>
                    <span className="font-mono text-[11px] text-[#64696e]">
                      Active Age: Year {age.meta.year}
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((f) => (
                      <div
                        key={f.id}
                        className="flex flex-col justify-between rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-3 w-3 shrink-0 rounded-full border border-[#2c2f33]/25"
                                style={{ backgroundColor: f.color }}
                              />
                              <h3 className="font-display text-sm font-semibold text-[#1f2226]">
                                {f.label}
                              </h3>
                            </div>
                            {f.dossier && (
                              <span className="rounded bg-[#2f5b69]/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#224753]">
                                DOSSIER
                              </span>
                            )}
                          </div>

                          <div className="mt-3 grid grid-cols-4 gap-1.5 text-center font-mono text-[10.5px]">
                            <div className="rounded-lg bg-[#f1ebde] px-1.5 py-1.5">
                              <div className="font-semibold text-[#1f2226]">{f.unitCount}</div>
                              <div className="text-[9px] text-[#64696e]">units</div>
                            </div>
                            <div className="rounded-lg bg-[#f1ebde] px-1.5 py-1.5">
                              <div className="font-semibold text-[#1f2226]">{f.nodeCount}</div>
                              <div className="text-[9px] text-[#64696e]">sites</div>
                            </div>
                            <div className="rounded-lg bg-[#f1ebde] px-1.5 py-1.5">
                              <div className="font-semibold text-[#1f2226]">{f.lineCount}</div>
                              <div className="text-[9px] text-[#64696e]">lines</div>
                            </div>
                            <div className="rounded-lg bg-[#f1ebde] px-1.5 py-1.5">
                              <div className="font-semibold text-[#1f2226]">{f.zoneCount}</div>
                              <div className="text-[9px] text-[#64696e]">zones</div>
                            </div>
                          </div>

                          {f.dossier ? (
                            <p className="mt-2.5 line-clamp-2 text-[11.5px] leading-snug text-[#555a5f]">
                              {f.dossier.summary || f.dossier.body.replace(/^#.*$/m, '').trim().slice(0, 140)}
                            </p>
                          ) : f.power ? (
                            <p className="mt-2.5 text-[11px] font-mono text-[#555a5f]">
                              Pop {f.power.pop}M · Steel {f.power.steel} · Oil {f.power.oil}
                            </p>
                          ) : null}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5 pt-2">
                          <button
                            type="button"
                            onClick={() => handleOpenFactionDossier(f.id, f.label)}
                            className="flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#f6f3ec] hover:opacity-90"
                          >
                            <FileText className="h-3 w-3" />
                            {f.dossier ? 'Open Dossier' : 'Add Dossier'}
                          </button>
                          {f.sampleAnchor && (
                            <button
                              type="button"
                              onClick={() => onFocusOnMap(f.sampleAnchor![0], f.sampleAnchor![1], 2.0)}
                              className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-1 text-[11px] text-[#2c2f33] hover:bg-[#ece3d1]"
                            >
                              <Crosshair className="h-3 w-3" />
                              Map
                            </button>
                          )}
                          {!f.isLocal && (
                            <button
                              type="button"
                              onClick={onOpenPowers}
                              className="rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-1 text-[11px] text-[#2c2f33] hover:bg-[#ece3d1]"
                            >
                              Powers
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Mode: Markers & Notes */}
      {mode === 'markers' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-[#2c2f33]/10 bg-[#f6f3ec]/70 px-6 py-2.5">
            <div className="relative min-w-[220px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e]" />
              <input
                value={markerSearch}
                onChange={(e) => setMarkerSearch(e.target.value)}
                placeholder="Search Tolmin, rail, fleet, Bled, Taza..."
                className={`${inputCls} pl-8`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'lore', label: 'Tolmin / Rangers / Fleet' },
                  { id: 'infra', label: 'Rail / Ports / Infra' },
                  { id: 'elara', label: 'From Elara' },
                  { id: 'claude', label: "Claude's placement" },
                  { id: 'unsure', label: 'Unsure' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setMarkerFilter(chip.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    markerFilter === chip.id
                      ? 'bg-[#2c2f33] text-[#f6f3ec]'
                      : 'border border-[#2c2f33]/14 bg-[#fbf9f4] text-[#4a4e53] hover:bg-[#ece3d1]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <span className="ml-auto font-mono text-[11px] text-[#64696e]">
              {filteredMarkers.length} items · Y{age.meta.year}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-4">
            <div className="mx-auto grid max-w-6xl gap-2.5 md:grid-cols-2">
              {filteredMarkers.slice(0, 240).map((m) => {
                const sideCol = (m.side && FACTION_COLORS[m.side]) || '#6b5c42';
                return (
                  <div
                    key={`${m.kind}-${m.id}`}
                    className="flex flex-col justify-between rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: sideCol }}
                          />
                          <h3 className="truncate text-xs font-semibold text-[#1f2226]">
                            {m.label}
                          </h3>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {m.reviewStatus === 'unsure' && (
                            <span className="rounded bg-[#c99f57]/25 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#5e4a28]">
                              ?
                            </span>
                          )}
                          <span className="rounded bg-[#f1ebde] px-1.5 py-0.5 font-mono text-[9.5px] text-[#555a5f]">
                            {m.category}
                          </span>
                        </div>
                      </div>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#4a4e53]">
                        {m.notes}
                      </p>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between pt-1">
                      <span className="font-mono text-[10px] text-[#64696e]">
                        {m.side ? FACTION_LABELS[m.side] || m.side : 'neutral'} · {m.lat.toFixed(2)}, {m.lon.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onFocusOnMap(m.lon, m.lat, m.zoom, { kind: m.kind, id: m.id })
                        }
                        className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-0.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
                      >
                        <Crosshair className="h-3 w-3" />
                        Fly to Map
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {filteredMarkers.length > 240 && (
              <p className="mt-4 text-center text-[11px] text-[#64696e]">
                Showing first 240 of {filteredMarkers.length} matching markers — narrow your search to view more.
              </p>
            )}
          </div>
        </div>
      )}

      {/* MODE: PREVIOUS CHATS ARCHIVE */}
      {mode === 'chats' && (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="flex w-80 shrink-0 flex-col border-r border-[#2c2f33]/12 bg-[#faf7f0]/80">
            <div className="border-b border-[#2c2f33]/10 p-3 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#787c80]" />
                <input
                  type="text"
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search previous chats…"
                  className={`${inputCls} pl-8`}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#64686c]">
                <span>{filteredChats.length} archived conversation{filteredChats.length === 1 ? '' : 's'}</span>
                <button
                  type="button"
                  onClick={() => setIoModalOpen(true)}
                  className="font-semibold text-[#7b6137] hover:underline dark:text-[#e8c47a]"
                >
                  + Import Chats
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {filteredChats.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#2c2f33]/18 p-5 text-center text-xs text-[#64686c]">
                  No archived chats yet. Start a conversation in Map Chat or import ChatGPT / Claude / Markdown transcripts via the Import Hub!
                </div>
              ) : (
                filteredChats.map((thread) => {
                  const selected = activeChatThread?.id === thread.id;
                  return (
                    <button
                      key={thread.id}
                      type="button"
                      onClick={() => setSelectedChatId(thread.id)}
                      className={`w-full text-left rounded-xl border p-2.5 transition ${
                        selected
                          ? 'border-[#8c7042] bg-[#8c7042]/14 dark:border-[#c99f57] dark:bg-[#c99f57]/16'
                          : 'border-[#2c2f33]/10 bg-white/60 hover:bg-[#ece3d1]/50 dark:border-slate-700/60 dark:bg-slate-800/40 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[#1f2226] dark:text-slate-100">
                          {thread.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[#64686c] dark:text-slate-400">
                          {thread.messages.length} msgs
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[#5e6266] dark:text-slate-400">
                        <span>{thread.placeName || 'Atlas'}</span>
                        <span>·</span>
                        <span>Y{thread.targetYear}</span>
                        {thread.mode && (
                          <span className="rounded bg-[#2c2f33]/10 px-1.5 py-0.5 uppercase font-semibold dark:bg-slate-700">
                            {thread.mode}
                          </span>
                        )}
                        {thread.importedFrom && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-700 dark:text-sky-300">
                            {thread.importedFrom}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#f7f4ed] dark:bg-[#111821]">
            {activeChatThread ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0] px-5 py-3 dark:border-slate-700/60 dark:bg-[#16202c]">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-semibold text-[#1f2226] dark:text-slate-100">
                      {activeChatThread.title}
                    </h2>
                    <p className="text-[11px] text-[#64686c] dark:text-slate-400">
                      {activeChatThread.placeName} · Year {activeChatThread.targetYear} · Updated{' '}
                      {new Date(activeChatThread.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onResumeChatThread && (
                      <button
                        type="button"
                        onClick={() => onResumeChatThread(activeChatThread)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-semibold text-[#faf7f0] hover:opacity-90 dark:bg-[#c99f57] dark:text-[#141210]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Resume on Map
                      </button>
                    )}
                    {onAddMemoryEntry && (
                      <button
                        type="button"
                        onClick={() => {
                          const distilled = distillMemoriesFromThread(activeChatThread, age.id);
                          for (const m of distilled) onAddMemoryEntry(m);
                          setMode('memory');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#8c7042]/35 bg-[#8c7042]/12 px-2.5 py-1.5 text-xs font-semibold text-[#6e542a] hover:bg-[#8c7042]/20 dark:text-[#e8c47a]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Distill to Memory
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const created = onAddDoc({
                          title: activeChatThread.title,
                          category: 'lore',
                          yearTag: `Y${activeChatThread.targetYear}`,
                          body: exportThreadToMarkdown(activeChatThread),
                          summary: `Promoted from archived chat (${activeChatThread.messages.length} turns).`,
                        });
                        setSelectedDocRef({ kind: 'custom', id: created.id });
                        setMode('docs');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/16 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      Save as Doc
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadMarkdown(
                          activeChatThread.title,
                          exportThreadToMarkdown(activeChatThread)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/16 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      .md
                    </button>
                    {onDeleteChatThread && (
                      <button
                        type="button"
                        onClick={() => onDeleteChatThread(activeChatThread.id)}
                        className="rounded-xl p-1.5 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300"
                        title="Delete Archived Thread"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
                  <div className="mx-auto max-w-3xl space-y-4">
                    {activeChatThread.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-2xl border p-4 ${
                          m.role === 'user'
                            ? 'ml-8 border-[#8c7042]/30 bg-[#f2ebdc] dark:border-[#c99f57]/35 dark:bg-[#1b2736]'
                            : 'mr-4 border-[#2c2f33]/12 bg-white/85 dark:border-slate-700/60 dark:bg-[#151e29]'
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#64686c] dark:text-slate-400">
                          <span>{m.role === 'user' ? 'Creator Prompt' : m.modelLabel || 'Story Desk / Co-Author'}</span>
                          <span>{new Date(m.at).toLocaleString()}</span>
                        </div>
                        <MarkdownArticle content={m.text} />
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-xs text-[#64686c] dark:text-slate-400">
                <MessageSquare className="mb-2 h-7 w-7 opacity-40" />
                <p>Select a previous chat from the left or import external transcripts from ChatGPT, Claude, or Obsidian.</p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODE: STRUCTURED MEMORY VAULT (LIFECYCLE & EXPIRATION) */}
      {mode === 'memory' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0] px-5 py-3 dark:border-slate-700/60 dark:bg-[#16202c]">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#787c80]" />
                <input
                  type="text"
                  value={memSearch}
                  onChange={(e) => setMemSearch(e.target.value)}
                  placeholder="Search memories…"
                  className={`${inputCls} pl-8`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'active_all', label: 'All Active' },
                    { id: 'pinned', label: 'Pinned Canon' },
                    { id: 'active', label: 'Active' },
                    { id: 'expiring', label: 'Expiring' },
                    { id: 'archived', label: 'Archived' },
                  ] as const
                ).map((lf) => (
                  <button
                    key={lf.id}
                    type="button"
                    onClick={() => setMemLifecycleFilter(lf.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      memLifecycleFilter === lf.id
                        ? 'bg-[#2c2f33] text-[#f6f3ec] dark:bg-[#c99f57] dark:text-[#141210]'
                        : 'border border-[#2c2f33]/14 bg-white/75 text-[#4a4e53] hover:bg-[#ece3d1] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {lf.label}
                  </button>
                ))}
              </div>
              <select
                value={memKindFilter}
                onChange={(e) => setMemKindFilter(e.target.value as 'all' | MemoryKind)}
                className="rounded-xl border border-[#2c2f33]/16 bg-white/85 px-2.5 py-1 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">All Memory Kinds</option>
                {(Object.keys(MEMORY_KIND_META) as MemoryKind[]).map((k) => (
                  <option key={k} value={k}>
                    {MEMORY_KIND_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              {onSweepExpiredMemories && (
                <button
                  type="button"
                  onClick={onSweepExpiredMemories}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium ${
                    expiredMemoryCount > 0
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      : 'border-[#2c2f33]/15 bg-white/75 text-[#52575b] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  Sweep Expired ({expiredMemoryCount})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadMarkdown(
                    `${worldTitle}-memory-vault`,
                    exportMemoryVaultToMarkdown(memoryEntries, worldTitle)
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/15 bg-white/75 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Export .md
              </button>
              {onAddMemoryEntry && (
                <button
                  type="button"
                  onClick={() => setNewMemOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Memory
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {newMemOpen && (
              <div className="mx-auto max-w-4xl rounded-2xl border border-[#8c7042]/35 bg-[#faf7f0] p-4 space-y-3 dark:border-[#c99f57]/40 dark:bg-[#16202c]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                    Record New World Memory Entry
                  </span>
                  <button type="button" onClick={() => setNewMemOpen(false)}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={newMemTitle}
                    onChange={(e) => setNewMemTitle(e.target.value)}
                    placeholder="Memory title (e.g. Dardanelles Treaty Clause)…"
                    className={inputCls}
                  />
                  <select
                    value={newMemKind}
                    onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}
                    className={inputCls}
                  >
                    {(Object.keys(MEMORY_KIND_META) as MemoryKind[]).map((k) => (
                      <option key={k} value={k}>
                        {MEMORY_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <select
                      value={newMemLifecycle}
                      onChange={(e) => setNewMemLifecycle(e.target.value as MemoryLifecycle)}
                      className={inputCls}
                    >
                      <option value="pinned">Pinned Canon (Permanent)</option>
                      <option value="active">Active Memory</option>
                      <option value="expiring">Expiring Scratchpad</option>
                    </select>
                    {newMemLifecycle === 'expiring' && (
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={newMemExpiryDays}
                        onChange={(e) => setNewMemExpiryDays(Number(e.target.value))}
                        className="w-20 rounded-xl border border-[#2c2f33]/16 bg-white px-2 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        title="Days until auto-archive"
                      />
                    )}
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={newMemBody}
                  onChange={(e) => setNewMemBody(e.target.value)}
                  placeholder="Write concise canon facts, character arcs, treaties, or unresolved questions injected into Map Chat…"
                  className={inputCls}
                />
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={newMemTags}
                    onChange={(e) => setNewMemTags(e.target.value)}
                    placeholder="Optional comma-separated tags (e.g. thrace, navy, y124)…"
                    className={`${inputCls} max-w-md`}
                  />
                  <button
                    type="button"
                    disabled={!newMemTitle.trim() || !newMemBody.trim()}
                    onClick={handleCreateMemory}
                    className="rounded-xl bg-[#2c2f33] px-4 py-1.5 text-xs font-semibold text-[#faf7f0] disabled:opacity-40 dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    Save Memory
                  </button>
                </div>
              </div>
            )}

            <div className="mx-auto grid max-w-5xl grid-cols-1 md:grid-cols-2 gap-3">
              {filteredMemories.length === 0 ? (
                <div className="col-span-full rounded-2xl border border-dashed border-[#2c2f33]/18 p-8 text-center text-xs text-[#64686c] dark:border-slate-700 dark:text-slate-400">
                  No memories match this filter yet. Pin memories directly from Map Chat replies, distill previous chats, or click <strong>+ New Memory</strong>!
                </div>
              ) : (
                filteredMemories.map((entry) => {
                  const kMeta = MEMORY_KIND_META[entry.kind];
                  const expired = isMemoryExpired(entry);
                  return (
                    <div
                      key={entry.id}
                      className={`flex flex-col justify-between rounded-2xl border p-4 ${
                        entry.lifecycle === 'pinned'
                          ? 'border-[#8c7042]/45 bg-[#faf7f0] dark:border-[#c99f57]/45 dark:bg-[#192433]'
                          : entry.lifecycle === 'archived'
                            ? 'border-[#2c2f33]/10 bg-[#f1ebde]/60 opacity-75 dark:border-slate-800 dark:bg-[#121923]'
                            : 'border-[#2c2f33]/14 bg-white/85 dark:border-slate-700/60 dark:bg-[#16202c]'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
                              style={{ backgroundColor: kMeta.color }}
                            >
                              {kMeta.short}
                            </span>
                            <span className="rounded-full bg-[#2c2f33]/10 px-2 py-0.5 text-[10px] font-semibold text-[#4a4e53] dark:bg-slate-700 dark:text-slate-200">
                              {MEMORY_LIFECYCLE_META[entry.lifecycle].label}
                            </span>
                            {expired && (
                              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                Expired
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onUpdateMemoryEntry && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateMemoryEntry(entry.id, {
                                      lifecycle: entry.lifecycle === 'pinned' ? 'active' : 'pinned',
                                      expiresAt: undefined,
                                    })
                                  }
                                  title={entry.lifecycle === 'pinned' ? 'Unpin to Active' : 'Pin as Permanent Canon'}
                                  className={`rounded-lg p-1 ${
                                    entry.lifecycle === 'pinned'
                                      ? 'text-[#8c7042] dark:text-[#e8c47a]'
                                      : 'text-[#64686c] hover:bg-black/10 dark:text-slate-400'
                                  }`}
                                >
                                  <Pin className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateMemoryEntry(entry.id, {
                                      lifecycle: entry.lifecycle === 'archived' ? 'active' : 'archived',
                                    })
                                  }
                                  title={entry.lifecycle === 'archived' ? 'Restore to Active' : 'Archive (exclude from live chat context)'}
                                  className="rounded-lg p-1 text-[#64686c] hover:bg-black/10 dark:text-slate-400"
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {onDeleteMemoryEntry && (
                              <button
                                type="button"
                                onClick={() => onDeleteMemoryEntry(entry.id)}
                                className="rounded-lg p-1 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300"
                                title="Delete Memory"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <h3 className="mt-2 text-xs font-semibold text-[#1f2226] dark:text-slate-100">
                          {entry.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-[#4a4e53] dark:text-slate-300 whitespace-pre-wrap">
                          {entry.body}
                        </p>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#2c2f33]/10 pt-2 text-[10px] text-[#64686c] dark:border-slate-700/50 dark:text-slate-400">
                        <div className="flex flex-wrap gap-1">
                          {(entry.tags || []).map((tg) => (
                            <span
                              key={tg}
                              className="rounded bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono dark:bg-slate-800"
                            >
                              #{tg}
                            </span>
                          ))}
                        </div>
                        {entry.expiresAt && (
                          <span>Expires {new Date(entry.expiresAt).toLocaleDateString()}</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* UNIVERSAL IMPORT / EXPORT HUB MODAL */}
      {ioModalOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          onClick={() => setIoModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-[#2c2f33]/18 bg-[#faf7f0] text-[#232629] shadow-2xl overflow-hidden dark:border-slate-700 dark:bg-[#131b26] dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#2c2f33]/12 bg-[#efeae0] px-5 py-3.5 dark:border-slate-700/60 dark:bg-[#182330]">
              <div>
                <h3 className="font-display text-sm font-semibold">
                  Universal Knowledge Import &amp; Export Hub
                </h3>
                <p className="text-[11px] text-[#5e6266] dark:text-slate-400">
                  Import ChatGPT or Claude JSON exports, Obsidian Markdown notes, raw transcripts, or export a full portable World Knowledge Pack.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIoModalOpen(false)}
                className="rounded-xl p-1.5 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {ioFlash && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  <Check className="h-4 w-4" />
                  {ioFlash}
                </div>
              )}

              {/* Export Row */}
              <div className="rounded-xl border border-[#2c2f33]/12 bg-white/75 p-3.5 dark:border-slate-700/60 dark:bg-[#17212e]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a] mb-2">
                  Export Portable Archives
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const json = exportKnowledgeBundleJson({
                        worldTitle,
                        docs: customDocs,
                        threads: chatThreads,
                        memories: memoryEntries,
                      });
                      downloadFile(
                        `${worldTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-knowledge-pack.json`,
                        json,
                        'application/json'
                      );
                      setIoFlash('Exported full Atlas Knowledge Pack (.json)');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                  >
                    <FileJson className="h-3.5 w-3.5" />
                    Full Knowledge Pack (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadMarkdown(
                        `${worldTitle}-memory-vault`,
                        exportMemoryVaultToMarkdown(memoryEntries, worldTitle)
                      );
                      setIoFlash('Exported Obsidian-ready Memory Vault (.md)');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-white px-3 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Memory Vault (.md)
                  </button>
                </div>
              </div>

              {/* Import Area */}
              <div className="rounded-xl border border-[#2c2f33]/12 bg-white/75 p-3.5 space-y-2.5 dark:border-slate-700/60 dark:bg-[#17212e]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e8c47a]">
                    Import From External Tools
                  </span>
                  <input
                    ref={universalFileRef}
                    type="file"
                    accept=".json,.md,.markdown,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      setIoFileName(f.name);
                      f.text().then((txt) => setIoPasteText(txt));
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => universalFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#8c7042]/40 bg-[#8c7042]/12 px-3 py-1 text-xs font-semibold text-[#6e542a] hover:bg-[#8c7042]/20 dark:text-[#e8c47a]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choose .json / .md / .txt File
                  </button>
                </div>

                <textarea
                  rows={6}
                  value={ioPasteText}
                  onChange={(e) => setIoPasteText(e.target.value)}
                  placeholder="Paste ChatGPT conversations.json, Claude export JSON, Obsidian Markdown (with --- frontmatter), Atlas Knowledge Pack JSON, or a raw User: / Assistant: transcript…"
                  className={`${inputCls} font-mono text-[11px]`}
                />

                {ioPreview && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8c7042]/30 bg-[#8c7042]/10 px-3 py-2 text-xs dark:border-[#c99f57]/35 dark:bg-[#c99f57]/12">
                    <div>
                      <span className="font-semibold">Detected:</span>{' '}
                      {ioPreview.summary.replace(/^Detected:\s*/i, '')}
                    </div>
                    <button
                      type="button"
                      onClick={handleConfirmExternalImport}
                      className="rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-semibold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]"
                    >
                      Import Into World
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
