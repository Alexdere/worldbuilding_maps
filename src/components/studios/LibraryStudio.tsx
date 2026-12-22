import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Copy,
  Crosshair,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  FileText,
  MapPin,
  Search,
  Shield,
  Trash2,
  Upload,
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
import type {
  AgeEra,
  FactionId,
  LibraryDocCategory,
  LibraryDocument,
  SelectionTarget,
} from '../../types/world';
import { MarkdownArticle } from './MarkdownArticle';

interface LibraryStudioProps {
  age: AgeEra;
  customDocs: LibraryDocument[];
  onAddDoc: (doc: Omit<LibraryDocument, 'id' | 'updatedAt'> & { id?: string }) => LibraryDocument;
  onUpdateDoc: (id: string, patch: Partial<LibraryDocument>) => void;
  onDeleteDoc: (id: string) => void;
  onFocusOnMap: (lon: number, lat: number, zoom: number, sel?: SelectionTarget) => void;
  onOpenPowers: () => void;
}

type LibraryMode = 'docs' | 'factions' | 'markers';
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

function downloadMarkdown(filename: string, content: string) {
  const safeName = filename.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'note';
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

export const LibraryStudio: React.FC<LibraryStudioProps> = ({
  age,
  customDocs,
  onAddDoc,
  onUpdateDoc,
  onDeleteDoc,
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

  const activeDocText = activeBuiltin
    ? builtinCache[activeBuiltin.id] || ''
    : activeCustom
      ? activeCustom.body
      : '';

  return (
    <div className="dark-adapt-ui flex h-full w-full flex-col bg-[#f4efe4] text-[#2c2f33]">
      {/* Slim Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0]/95 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#8c7042]" />
            <h1 className="font-display text-base font-semibold text-[#1f2226]">Library</h1>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-0.5">
            {(
              [
                { id: 'docs', label: 'Documents', icon: FileText, count: BUILTIN_LIBRARY_DOCS.length + customDocs.length },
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
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import .md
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
    </div>
  );
};
