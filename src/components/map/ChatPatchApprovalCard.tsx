import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  Link2,
  MapPin,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  parseFlexiblePatchJson,
  suggestRelationalAutoLinks,
  type ChatPatchOp,
} from '../../engine/chatPatchEngine';
import type { AgeEra, FactionId, LonLat } from '../../engine/types';
import type { ManifestGhost } from './SituationMapCanvas';

export interface ChatPatchApprovalCardProps {
  messageId: string;
  initialOps: ChatPatchOp[];
  initialRawJson: string;
  age: AgeEra | null;
  fallbackAnchor: LonLat;
  defaultFaction?: FactionId;
  onPreviewGhosts: (ghosts: ManifestGhost[]) => void;
  onFlyTo: (lon: number, lat: number, zoom?: number) => void;
  onApproveOps: (ops: ChatPatchOp[], label: string) => void;
  onForkWhatIf?: (ops: ChatPatchOp[], branchTitle: string) => void;
  onStageOps: (ops: ChatPatchOp[]) => void;
  onUndo?: () => void;
}

const ACTION_BADGE: Record<ChatPatchOp['action'], { label: string; cls: string }> = {
  create: {
    label: '+ CREATE',
    cls: 'bg-emerald-600/15 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200',
  },
  update: {
    label: '~ UPDATE',
    cls: 'bg-amber-600/15 text-amber-900 dark:bg-amber-400/20 dark:text-amber-200',
  },
  move: {
    label: '→ MOVE',
    cls: 'bg-sky-600/15 text-sky-800 dark:bg-sky-400/20 dark:text-sky-200',
  },
  link: {
    label: '↗ LINK',
    cls: 'bg-indigo-600/15 text-indigo-800 dark:bg-indigo-400/20 dark:text-indigo-200',
  },
  manifest: {
    label: '✦ AUTO-SITE',
    cls: 'bg-violet-600/15 text-violet-800 dark:bg-violet-400/20 dark:text-violet-200',
  },
  system: {
    label: '⚙ SYSTEM',
    cls: 'bg-teal-600/16 text-teal-900 dark:bg-teal-400/20 dark:text-teal-200',
  },
  delete: {
    label: '− DELETE',
    cls: 'bg-rose-600/15 text-rose-800 dark:bg-rose-400/20 dark:text-rose-200',
  },
};

function opsToGhosts(ops: ChatPatchOp[]): ManifestGhost[] {
  const ghosts: ManifestGhost[] = [];
  for (const op of ops) {
    if (!op.previewCoord) continue;
    const kind: ManifestGhost['kind'] =
      op.entityKind === 'unit'
        ? 'unit'
        : op.entityKind === 'line'
          ? 'line'
          : op.entityKind === 'zone'
            ? 'zone'
            : 'node';
    ghosts.push({
      lon: op.previewCoord.lon,
      lat: op.previewCoord.lat,
      pts: op.previewCoord.pts,
      label: op.label,
      kind,
    });
  }
  return ghosts;
}

export const ChatPatchApprovalCard: React.FC<ChatPatchApprovalCardProps> = ({
  messageId,
  initialOps,
  initialRawJson,
  age,
  fallbackAnchor,
  defaultFaction = 'compact',
  onPreviewGhosts,
  onFlyTo,
  onApproveOps,
  onForkWhatIf,
  onStageOps,
  onUndo,
}) => {
  const [status, setStatus] = useState<'pending' | 'approved' | 'forked' | 'staged' | 'dismissed'>('pending');
  const [editOpen, setEditOpen] = useState(false);
  const [jsonDraft, setJsonDraft] = useState(initialRawJson);
  const [ops, setOps] = useState<ChatPatchOp[]>(initialOps);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(initialOps.map((o) => o.opId))
  );
  const [previewActive, setPreviewActive] = useState(false);
  const [appliedCount, setAppliedCount] = useState(0);

  // Clear ghosts if unmounted while previewing
  useEffect(() => {
    return () => {
      if (previewActive) onPreviewGhosts([]);
    };
  }, [previewActive, onPreviewGhosts]);

  const selectedOps = useMemo(
    () => ops.filter((o) => selectedIds.has(o.opId)),
    [ops, selectedIds]
  );

  const suggestedAutoLinks = useMemo(() => {
    if (!age || status !== 'pending') return [];
    return suggestRelationalAutoLinks(ops, age);
  }, [age, ops, status]);

  const toggleOp = (opId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(opId)) next.delete(opId);
      else next.add(opId);
      return next;
    });
  };

  const handleAddAutoLinks = () => {
    if (!suggestedAutoLinks.length) return;
    setOps((prev) => [...prev, ...suggestedAutoLinks]);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      suggestedAutoLinks.forEach((l) => next.add(l.opId));
      return next;
    });
  };

  const handleApplyEditedJson = () => {
    if (!age) return;
    const res = parseFlexiblePatchJson(jsonDraft, age, fallbackAnchor, defaultFaction);
    setParseErrors(res.errors);
    if (res.ops.length > 0) {
      setOps(res.ops);
      setSelectedIds(new Set(res.ops.map((o) => o.opId)));
      setEditOpen(false);
      if (previewActive) onPreviewGhosts(opsToGhosts(res.ops));
    }
  };

  const handleTogglePreview = () => {
    if (previewActive) {
      setPreviewActive(false);
      onPreviewGhosts([]);
      return;
    }
    const ghosts = opsToGhosts(selectedOps.length ? selectedOps : ops);
    onPreviewGhosts(ghosts);
    setPreviewActive(true);
    if (ghosts.length > 0) {
      const avgLon = ghosts.reduce((s, g) => s + g.lon, 0) / ghosts.length;
      const avgLat = ghosts.reduce((s, g) => s + g.lat, 0) / ghosts.length;
      onFlyTo(avgLon, avgLat, ghosts.length > 1 ? 5.4 : 6.4);
    }
  };

  const handleApprove = () => {
    if (!selectedOps.length) return;
    onPreviewGhosts([]);
    setPreviewActive(false);
    onApproveOps(selectedOps, `AI Chat Patch (${selectedOps.length} change${selectedOps.length === 1 ? '' : 's'})`);
    setAppliedCount(selectedOps.length);
    setStatus('approved');
  };

  const handleFork = () => {
    if (!selectedOps.length || !onForkWhatIf) return;
    onPreviewGhosts([]);
    setPreviewActive(false);
    const title = selectedOps[0]?.label || 'Chat Branch';
    onForkWhatIf(selectedOps, title);
    setAppliedCount(selectedOps.length);
    setStatus('forked');
  };

  const handleStage = () => {
    if (!selectedOps.length) return;
    onPreviewGhosts([]);
    setPreviewActive(false);
    onStageOps(selectedOps);
    setStatus('staged');
  };

  if (status === 'dismissed') {
    return (
      <div className="mt-2.5 flex items-center justify-between rounded-xl border border-stone-900/10 bg-stone-100/70 px-2.5 py-1.5 text-[10.5px] text-stone-600 dark:border-slate-300/12 dark:bg-slate-800/60 dark:text-slate-400">
        <span>Dismissed proposed map patch ({ops.length} item{ops.length === 1 ? '' : 's'})</span>
        <button
          type="button"
          onClick={() => setStatus('pending')}
          className="font-semibold text-teal-800 hover:underline dark:text-[#dcc696]"
        >
          Reopen
        </button>
      </div>
    );
  }

  return (
    <div
      data-patch-card={messageId}
      className={`mt-3 rounded-xl border p-2.5 text-xs transition-colors ${
        status === 'approved' || status === 'forked'
          ? 'border-emerald-600/40 bg-emerald-500/[0.08] dark:border-emerald-400/35 dark:bg-emerald-950/30'
          : status === 'staged'
            ? 'border-sky-600/35 bg-sky-500/[0.08] dark:border-sky-400/30 dark:bg-sky-950/25'
            : 'border-amber-700/35 bg-amber-50/90 dark:border-[#c9b07d]/40 dark:bg-[#231f17]/85'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          {status === 'approved' || status === 'forked' ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-amber-700 dark:text-[#e6c580]" />
          )}
          <span className="font-semibold text-stone-900 dark:text-slate-100">
            {status === 'approved'
              ? `Injected ${appliedCount} Change${appliedCount === 1 ? '' : 's'} onto Map`
              : status === 'forked'
                ? `Forked What-If Age (${appliedCount} Change${appliedCount === 1 ? '' : 's'} + Diff Active)`
                : status === 'staged'
                  ? 'Staged to Review Proposals Tray'
                  : `AI Proposed Patch (${ops.length})`}
          </span>
          {status === 'pending' && (
            <span className="rounded-full bg-amber-600/16 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-900 dark:bg-amber-400/20 dark:text-amber-200">
              Needs Approval
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {status === 'pending' && (
            <>
              {suggestedAutoLinks.length > 0 && (
                <button
                  type="button"
                  onClick={handleAddAutoLinks}
                  title="Automatically append typed relational graph links (defends / supplies / produces_for) to nearby friendly hubs"
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-600/30 bg-indigo-500/12 px-2 py-0.5 text-[10px] font-semibold text-indigo-900 hover:bg-indigo-500/22 dark:border-indigo-400/35 dark:bg-indigo-400/18 dark:text-indigo-200"
                >
                  <Link2 className="h-3 w-3" />
                  <span>+ Auto-Link ({suggestedAutoLinks.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleTogglePreview}
                title={previewActive ? 'Hide map ghost preview' : 'Preview ghosts on the live map'}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                  previewActive
                    ? 'border-amber-600 bg-amber-500/20 text-amber-950 dark:border-amber-400 dark:text-amber-100'
                    : 'border-stone-900/14 bg-white/80 text-stone-700 hover:border-amber-700/50 dark:border-slate-600 dark:bg-slate-800/80 dark:text-slate-200'
                }`}
              >
                {previewActive ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                <span>{previewActive ? 'Hide Ghosts' : 'Preview'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditOpen((v) => !v)}
                title="Inspect or edit the patch JSON before approving"
                className="inline-flex items-center gap-1 rounded-lg border border-stone-900/14 bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:border-stone-900/35 dark:border-slate-600 dark:bg-slate-800/80 dark:text-slate-200"
              >
                <Code2 className="h-3 w-3" />
                <span>JSON</span>
              </button>
            </>
          )}
          {(status === 'approved' || status === 'forked') && onUndo && (
            <button
              type="button"
              onClick={() => {
                onUndo();
                setStatus('pending');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-700/30 bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-400/35 dark:bg-slate-900/70 dark:text-emerald-200"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Undo</span>
            </button>
          )}
        </div>
      </div>

      {/* Operation List */}
      <div className="mt-2 space-y-1.5">
        {ops.map((op) => {
          const badge = ACTION_BADGE[op.action];
          const checked = selectedIds.has(op.opId);
          return (
            <div
              key={op.opId}
              className={`rounded-lg border px-2 py-1.5 transition-colors ${
                checked || status !== 'pending'
                  ? 'border-stone-900/12 bg-white/85 dark:border-slate-700/80 dark:bg-slate-900/75'
                  : 'border-stone-900/8 bg-white/40 opacity-60 dark:border-slate-800 dark:bg-slate-900/35'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                  {status === 'pending' && (
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOp(op.opId)}
                      className="mt-0.5 h-3.5 w-3.5 accent-emerald-600"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="truncate text-[11px] font-semibold text-stone-900 dark:text-slate-100">
                        {op.label}
                      </span>
                      {op.targetId && (
                        <code className="rounded bg-stone-900/6 px-1 text-[9px] text-stone-600 dark:bg-white/10 dark:text-slate-400">
                          {op.targetId}
                        </code>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-stone-600 dark:text-slate-300">
                      {op.summary}
                    </div>
                    {op.why && (
                      <div className="mt-0.5 text-[10px] italic text-violet-800 dark:text-violet-300">
                        Terrain siting: {op.why}
                      </div>
                    )}
                    {op.diffs && op.diffs.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {op.diffs.slice(0, 6).map((d, i) => (
                          <span
                            key={`${op.opId}-d-${i}`}
                            className="inline-flex items-center gap-1 rounded bg-amber-600/10 px-1.5 py-0.5 font-mono-num text-[9.5px] text-stone-800 dark:bg-amber-400/15 dark:text-amber-100"
                          >
                            <span className="font-semibold">{d.field}:</span>
                            <span className="line-through opacity-60">{d.before}</span>
                            <span>→</span>
                            <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                              {d.after}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                    {op.warnings && op.warnings.length > 0 && (
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        <span>{op.warnings.join(' ')}</span>
                      </div>
                    )}
                  </div>
                </label>

                {op.previewCoord && (
                  <button
                    type="button"
                    onClick={() => onFlyTo(op.previewCoord!.lon, op.previewCoord!.lat, 6.8)}
                    title="Fly map to this location"
                    className="shrink-0 rounded-md p-1 text-stone-500 hover:bg-stone-900/8 hover:text-emerald-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-emerald-300"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Inline Editable JSON Drawer */}
      {editOpen && status === 'pending' && (
        <div className="mt-2 space-y-1.5 rounded-lg border border-stone-900/15 bg-white/95 p-2 dark:border-slate-700 dark:bg-slate-950/90">
          <div className="flex items-center justify-between text-[10px] font-semibold text-stone-600 dark:text-slate-300">
            <span>Edit Patch JSON (AtlasCommand[], entity JSON, system rule, or ManifestRecipe)</span>
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <textarea
            rows={7}
            value={jsonDraft}
            onChange={(e) => setJsonDraft(e.target.value)}
            className="w-full rounded-lg border border-stone-900/16 bg-stone-50 p-2 font-mono text-[10.5px] leading-snug text-stone-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          {parseErrors.length > 0 && (
            <div className="text-[10px] text-rose-700 dark:text-rose-300">
              {parseErrors.join(' · ')}
            </div>
          )}
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="rounded-lg px-2 py-1 text-[10.5px] text-stone-600 hover:bg-black/6 dark:text-slate-400"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyEditedJson}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-[10.5px] font-semibold text-white dark:bg-[#c9b07d] dark:text-[#11161d]"
            >
              Validate & Update Preview
            </button>
          </div>
        </div>
      )}

      {/* Approval Action Footer */}
      {status === 'pending' && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-amber-800/15 pt-2 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={selectedOps.length === 0}
              onClick={handleApprove}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-40 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Approve & Inject ({selectedOps.length})</span>
            </button>
            {onForkWhatIf && (
              <button
                type="button"
                disabled={selectedOps.length === 0}
                onClick={handleFork}
                title="Fork current Age into a safe What-If branch, inject these changes there, and open Age Diff without touching canon"
                className="inline-flex items-center gap-1 rounded-lg border border-violet-600/35 bg-violet-500/12 px-2 py-1 text-[10.5px] font-semibold text-violet-900 hover:bg-violet-500/20 disabled:opacity-40 dark:border-violet-400/35 dark:bg-violet-400/18 dark:text-violet-200"
              >
                <GitBranch className="h-3 w-3" />
                <span>Fork What-If</span>
              </button>
            )}
            <button
              type="button"
              disabled={selectedOps.length === 0}
              onClick={handleStage}
              title="Queue into the map Proposals Review Tray instead of injecting immediately"
              className="inline-flex items-center gap-1 rounded-lg border border-stone-900/16 bg-white/80 px-2 py-1 text-[10.5px] font-semibold text-stone-800 hover:bg-stone-100 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Layers className="h-3 w-3" />
              <span>Stage</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              onPreviewGhosts([]);
              setPreviewActive(false);
              setStatus('dismissed');
            }}
            className="rounded-lg px-2 py-1 text-[10.5px] font-medium text-stone-600 hover:bg-black/8 hover:text-stone-950 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};
