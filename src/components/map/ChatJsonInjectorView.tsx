import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Eye,
  Layers,
  MapPin,
  Pin,
  PinOff,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  buildJsonPatchTemplates,
  exportEntityToJson,
  parseFlexiblePatchJson,
  type ChatPatchOp,
  type PinnedChatEntity,
} from '../../engine/chatPatchEngine';
import type { AgeEra, FactionId, LonLat } from '../../engine/types';
import type { ManifestGhost } from './SituationMapCanvas';

export interface ChatJsonInjectorViewProps {
  age: AgeEra | null;
  anchor: LonLat;
  defaultFaction?: FactionId;
  selectedEntity?: { kind: string; id: string; label: string } | null;
  pinnedEntities: PinnedChatEntity[];
  onTogglePinEntity: (ent: PinnedChatEntity) => void;
  onPreviewGhosts: (ghosts: ManifestGhost[]) => void;
  onFlyTo: (lon: number, lat: number, zoom?: number) => void;
  onInjectOps: (ops: ChatPatchOp[], label: string) => void;
  onStageOps: (ops: ChatPatchOp[]) => void;
  onSendJsonToAi: (jsonText: string, instruction: string) => void;
  onNotify: (msg: string) => void;
}

type EntityFilter = 'all' | 'unit' | 'node' | 'line' | 'zone';

export const ChatJsonInjectorView: React.FC<ChatJsonInjectorViewProps> = ({
  age,
  anchor,
  defaultFaction = 'compact',
  selectedEntity,
  pinnedEntities,
  onTogglePinEntity,
  onPreviewGhosts,
  onFlyTo,
  onInjectOps,
  onStageOps,
  onSendJsonToAi,
  onNotify,
}) => {
  const [filter, setFilter] = useState<EntityFilter>('all');
  const [query, setQuery] = useState('');
  const [jsonInput, setJsonInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const templates = useMemo(
    () => (age ? buildJsonPatchTemplates(anchor, age, selectedEntity) : []),
    [age, anchor, selectedEntity]
  );

  const entityList = useMemo(() => {
    if (!age) return [];
    const items: Array<{
      kind: 'unit' | 'node' | 'line' | 'zone';
      id: string;
      label: string;
      meta: string;
      lon?: number;
      lat?: number;
    }> = [];

    if (filter === 'all' || filter === 'unit') {
      for (const u of age.units) {
        items.push({
          kind: 'unit',
          id: u.id,
          label: u.label,
          meta: `${u.side} · ${u.type.toUpperCase()} · ${u.echelon}`,
          lon: u.lon,
          lat: u.lat,
        });
      }
    }
    if (filter === 'all' || filter === 'node') {
      for (const n of age.nodes) {
        items.push({
          kind: 'node',
          id: n.id,
          label: n.name,
          meta: `${n.category}${n.faction ? ` · ${n.faction}` : ''}`,
          lon: n.lon,
          lat: n.lat,
        });
      }
    }
    if (filter === 'all' || filter === 'line') {
      for (const l of age.lines) {
        const mid = l.pts[Math.floor(l.pts.length / 2)];
        items.push({
          kind: 'line',
          id: l.id,
          label: l.label,
          meta: `${l.category} · ${l.pts.length} pts`,
          lon: mid?.[0],
          lat: mid?.[1],
        });
      }
    }
    if (filter === 'all' || filter === 'zone') {
      for (const z of age.zones) {
        const pts = z.pts || [];
        const pt = pts[0] || z.center;
        items.push({
          kind: 'zone',
          id: z.id,
          label: z.label,
          meta: `${z.category} · ${pts.length} pts`,
          lon: pt?.[0],
          lat: pt?.[1],
        });
      }
    }

    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter(
          (it) =>
            it.label.toLowerCase().includes(q) ||
            it.id.toLowerCase().includes(q) ||
            it.meta.toLowerCase().includes(q)
        )
      : items;
    return filtered.slice(0, 60);
  }, [age, filter, query]);

  const parsed = useMemo(() => {
    if (!age || !jsonInput.trim()) return { ops: [], errors: [], normalizedJson: '' };
    return parseFlexiblePatchJson(jsonInput, age, anchor, defaultFaction);
  }, [age, jsonInput, anchor, defaultFaction]);

  const pinnedKeySet = useMemo(
    () => new Set(pinnedEntities.map((p) => `${p.kind}:${p.id}`)),
    [pinnedEntities]
  );

  const handleLoadEntityIntoEditor = (kind: 'unit' | 'node' | 'line' | 'zone', id: string) => {
    if (!age) return;
    const raw = exportEntityToJson(age, kind, id);
    if (!raw) return;
    setJsonInput(raw);
    onNotify('Loaded live entity JSON — edit any field to patch in-place, or remove "id" to clone as new.');
  };

  const handleCopyEntity = (kind: 'unit' | 'node' | 'line' | 'zone', id: string) => {
    if (!age) return;
    const raw = exportEntityToJson(age, kind, id);
    if (!raw) return;
    void navigator.clipboard?.writeText(raw);
    setCopiedId(`${kind}:${id}`);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handlePreviewOnMap = () => {
    const ghosts: ManifestGhost[] = [];
    for (const op of parsed.ops) {
      if (!op.previewCoord) continue;
      ghosts.push({
        lon: op.previewCoord.lon,
        lat: op.previewCoord.lat,
        pts: op.previewCoord.pts,
        label: op.label,
        kind:
          op.entityKind === 'unit'
            ? 'unit'
            : op.entityKind === 'line'
              ? 'line'
              : op.entityKind === 'zone'
                ? 'zone'
                : 'node',
      });
    }
    onPreviewGhosts(ghosts);
    if (ghosts.length > 0) {
      const avgLon = ghosts.reduce((s, g) => s + g.lon, 0) / ghosts.length;
      const avgLat = ghosts.reduce((s, g) => s + g.lat, 0) / ghosts.length;
      onFlyTo(avgLon, avgLat, ghosts.length > 1 ? 5.5 : 6.6);
      onNotify(`Previewing ${ghosts.length} ghost item${ghosts.length === 1 ? '' : 's'} on map.`);
    }
  };

  return (
    <div className="flex-1 space-y-3 overflow-y-auto px-3 py-2.5 text-xs">
      {/* Intro Banner */}
      <div className="rounded-xl border border-stone-900/12 bg-stone-100/80 px-2.5 py-2 text-[10.5px] leading-relaxed text-stone-700 dark:border-slate-300/14 dark:bg-[#19222f] dark:text-slate-300">
        <strong className="text-stone-950 dark:text-slate-100">Direct Entity JSON & AI Context:</strong>{' '}
        Inspect or edit any unit/node JSON directly, paste batch patches to inject onto the map, or{' '}
        <strong>Pin JSON</strong> to feed exact live entity IDs into the AI Chat for approval-gated edits.
      </div>

      {/* Section A: Live Entity Picker (Inspect / Pin / Edit) */}
      <section className="rounded-xl border border-stone-900/12 bg-stone-50/90 p-2.5 dark:border-slate-300/14 dark:bg-[#161e29]/95">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-stone-600 dark:text-slate-400">
            Active Map Entities ({age ? age.units.length + age.nodes.length : 0})
          </span>
          {selectedEntity &&
            (selectedEntity.kind === 'unit' ||
              selectedEntity.kind === 'node' ||
              selectedEntity.kind === 'line' ||
              selectedEntity.kind === 'zone') && (
              <button
                type="button"
                onClick={() =>
                  handleLoadEntityIntoEditor(
                    selectedEntity.kind as 'unit' | 'node' | 'line' | 'zone',
                    selectedEntity.id
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg bg-amber-700/14 px-2 py-0.5 text-[10px] font-semibold text-amber-950 hover:bg-amber-700/22 dark:bg-[#c9b07d]/20 dark:text-[#f0ddb4]"
              >
                <Code2 className="h-3 w-3" />
                <span>Load Selected: {selectedEntity.label.slice(0, 22)}</span>
              </button>
            )}
        </div>

        {/* Filter + Search */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-lg border border-stone-900/12 bg-white/80 p-0.5 text-[10px] font-semibold dark:border-slate-700 dark:bg-slate-900/70">
            {(['all', 'unit', 'node', 'line', 'zone'] as EntityFilter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-md px-1.5 py-0.5 capitalize transition ${
                  filter === f
                    ? 'bg-slate-800 text-white dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-stone-600 hover:text-stone-950 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {f === 'all' ? 'All' : `${f}s`}
              </button>
            ))}
          </div>
          <div className="relative min-w-[130px] flex-1">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-stone-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, id, faction…"
              className="w-full rounded-lg border border-stone-900/14 bg-white py-1 pl-7 pr-2 text-[11px] text-stone-900 placeholder:text-stone-400 focus:border-teal-800/50 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Entity rows */}
        <div className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-0.5">
          {entityList.map((it) => {
            const key = `${it.kind}:${it.id}`;
            const isPinned = pinnedKeySet.has(key);
            const isCopied = copiedId === key;
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-1.5 rounded-lg border border-stone-900/10 bg-white/85 px-2 py-1 text-[10.5px] dark:border-slate-700/70 dark:bg-slate-900/75"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="rounded bg-stone-900/8 px-1 py-0.5 text-[8.5px] font-bold uppercase text-stone-700 dark:bg-white/10 dark:text-slate-300">
                      {it.kind}
                    </span>
                    <span className="truncate font-semibold text-stone-900 dark:text-slate-100">
                      {it.label}
                    </span>
                  </div>
                  <div className="truncate font-mono-num text-[9.5px] text-stone-500 dark:text-slate-400">
                    {it.id} · {it.meta}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onTogglePinEntity({ kind: it.kind, id: it.id, label: it.label })}
                    title={isPinned ? 'Unpin JSON from AI context' : 'Pin exact JSON into AI Chat context'}
                    className={`rounded-md px-1.5 py-1 text-[9.5px] font-semibold transition ${
                      isPinned
                        ? 'bg-amber-600/20 text-amber-900 dark:bg-[#c9b07d]/25 dark:text-[#f0ddb4]'
                        : 'text-stone-600 hover:bg-stone-900/8 dark:text-slate-300 dark:hover:bg-white/10'
                    }`}
                  >
                    {isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadEntityIntoEditor(it.kind, it.id)}
                    title="Load into JSON patch editor below"
                    className="rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold text-teal-900 hover:bg-teal-900/10 dark:text-sky-300 dark:hover:bg-sky-400/15"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyEntity(it.kind, it.id)}
                    title="Copy entity JSON"
                    className="rounded-md p-1 text-stone-500 hover:bg-stone-900/8 dark:text-slate-400 dark:hover:bg-white/10"
                  >
                    {isCopied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  </button>
                  {it.lon !== undefined && it.lat !== undefined && (
                    <button
                      type="button"
                      onClick={() => onFlyTo(it.lon!, it.lat!, 6.8)}
                      title="Fly to entity on map"
                      className="rounded-md p-1 text-stone-500 hover:bg-stone-900/8 dark:text-slate-400 dark:hover:bg-white/10"
                    >
                      <MapPin className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {entityList.length === 0 && (
            <div className="py-3 text-center text-[10.5px] text-stone-500 dark:text-slate-400">
              No matching entities in the active map age.
            </div>
          )}
        </div>
      </section>

      {/* Section B: Direct JSON Injector + Dry-Run Diff Preview */}
      <section className="rounded-xl border border-stone-900/12 bg-stone-50/90 p-2.5 dark:border-slate-300/14 dark:bg-[#161e29]/95">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-stone-600 dark:text-slate-400">
            JSON Injector & Patch Studio
          </span>
          <span className="font-mono-num text-[9.5px] text-stone-500 dark:text-slate-400">
            Anchor {anchor[1].toFixed(2)}°N, {anchor[0].toFixed(2)}°E
          </span>
        </div>

        {/* Starter Templates */}
        <div className="mt-1.5 flex flex-wrap gap-1">
          {templates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              title={tpl.description}
              onClick={() => setJsonInput(tpl.json)}
              className="rounded-lg border border-stone-900/12 bg-white/85 px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:border-teal-800/40 hover:text-stone-950 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-[#c9b07d]/50"
            >
              {tpl.label}
            </button>
          ))}
        </div>

        <textarea
          rows={9}
          value={jsonInput}
          onChange={(e) => setJsonInput(e.target.value)}
          placeholder={`Paste unit/node JSON, AtlasCommand[], { units, nodes }, or { recipe }…\nTip: keeping an existing "id" patches that entity in-place; removing "id" creates a new one.`}
          className="mt-2 w-full rounded-xl border border-stone-900/16 bg-white p-2 font-mono text-[11px] leading-snug text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
        />

        {/* Live Validation / Dry-Run Output */}
        {parsed.errors.length > 0 && (
          <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1.5 text-[10.5px] text-rose-800 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{parsed.errors.join(' · ')}</span>
          </div>
        )}

        {parsed.ops.length > 0 && (
          <div className="mt-2 space-y-1 rounded-xl border border-emerald-600/25 bg-emerald-500/[0.06] p-2 dark:border-emerald-400/25 dark:bg-emerald-950/25">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              Ready to Inject ({parsed.ops.length} operation{parsed.ops.length === 1 ? '' : 's'})
            </div>
            {parsed.ops.map((op) => (
              <div
                key={op.opId}
                className="rounded-lg bg-white/85 px-2 py-1 text-[10.5px] dark:bg-slate-900/75"
              >
                <div className="flex items-center justify-between gap-1 font-semibold text-stone-900 dark:text-slate-100">
                  <span>
                    <span className="uppercase text-emerald-700 dark:text-emerald-300">
                      [{op.action}]
                    </span>{' '}
                    {op.label}
                  </span>
                  {op.previewCoord && (
                    <button
                      type="button"
                      onClick={() => onFlyTo(op.previewCoord!.lon, op.previewCoord!.lat, 6.6)}
                      className="text-stone-500 hover:text-emerald-700 dark:text-slate-400"
                    >
                      <MapPin className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <div className="text-[10px] text-stone-600 dark:text-slate-400">{op.summary}</div>
                {op.diffs && op.diffs.length > 0 && (
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {op.diffs.slice(0, 5).map((d, i) => (
                      <span
                        key={i}
                        className="rounded bg-amber-600/12 px-1 py-0.5 font-mono-num text-[9.5px] text-amber-950 dark:bg-amber-400/15 dark:text-amber-200"
                      >
                        {d.field}: {d.before} → {d.after}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={parsed.ops.length === 0}
            onClick={() => {
              onPreviewGhosts([]);
              onInjectOps(
                parsed.ops,
                `JSON Inject (${parsed.ops.length} change${parsed.ops.length === 1 ? '' : 's'})`
              );
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-40 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Inject to Map ({parsed.ops.length})</span>
          </button>

          <button
            type="button"
            disabled={parsed.ops.length === 0}
            onClick={handlePreviewOnMap}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-900/14 bg-white/85 px-2.5 py-1.5 text-[10.5px] font-semibold text-stone-800 hover:border-amber-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Preview</span>
          </button>

          <button
            type="button"
            disabled={parsed.ops.length === 0}
            onClick={() => onStageOps(parsed.ops)}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-900/14 bg-white/85 px-2.5 py-1.5 text-[10.5px] font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Stage</span>
          </button>

          <button
            type="button"
            disabled={!jsonInput.trim()}
            onClick={() =>
              onSendJsonToAi(
                jsonInput.trim(),
                'Review, expand, or propose improved atlas-patch edits based on this entity JSON:'
              )
            }
            title="Send this JSON straight to the AI Chat to discuss, expand, or refine"
            className="ml-auto inline-flex items-center gap-1 rounded-xl border border-teal-800/30 bg-teal-900/10 px-2.5 py-1.5 text-[10.5px] font-semibold text-teal-950 hover:bg-teal-900/18 disabled:opacity-40 dark:border-sky-300/30 dark:bg-sky-400/15 dark:text-sky-200"
          >
            <Send className="h-3 w-3" />
            <span>Ask AI</span>
          </button>
        </div>
      </section>
    </div>
  );
};
