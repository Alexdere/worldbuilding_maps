import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Code2,
  Download,
  Eye,
  Gauge,
  GitBranch,
  GitCompare,
  GitMerge,
  HardDrive,
  Layers,
  Loader2,
  Network,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { SEASONS } from '../../data/seedWorld';
import { SAMPLE_API_COMMANDS } from '../../engine/commandBus';
import {
  auditAgeIntegrity,
  DEFAULT_RUNTIME_CONFIG,
  RUNTIME_PRESETS,
  VISIBILITY_PRESETS,
  type BaseMapQuality,
  type LabelDensity,
  type PerfTelemetry,
  type RuntimeConfig,
  type UiTextScale,
} from '../../engine/config';
import { analyzeSupplyNetwork } from '../../engine/graph';
import { detectDuplicateClusters, lintAgeCanon } from '../../engine/identity';
import {
  computeAgeGrowthFactor,
  computeNodeMetrics,
  DEFAULT_GROWTH_CONFIG,
  formatPopulationK,
} from '../../engine/math';
import { analyzeCoupledFront } from '../../engine/topology';
import type {
  AgeEra,
  AgeGrowthConfig,
  AtlasCommand,
  CommandLogEntry,
  PendingProposal,
  SelectionTarget,
  WorldMeta,
  WorldState,
} from '../../types/world';

interface LocalDiskWorldEntry {
  id: string;
  title: string;
  updatedAt: string;
  sizeBytes: number;
}

function formatDiskBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBackupTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export interface SettingsStudioProps {
  initialSection?: 'theater' | 'growth' | 'topology' | 'api' | 'visibility' | 'debug';
  age: AgeEra;
  proposals: PendingProposal[];
  commandLog: CommandLogEntry[];
  apiAutoCommit: boolean;
  runtimeConfig: RuntimeConfig;
  perfTelemetry: PerfTelemetry | null;
  onUpdateRuntimeConfig: (patch: Partial<RuntimeConfig>) => void;
  onResetRuntimeConfig: () => void;
  onRebuildMapCache: () => void;
  onSetApiAutoCommit: (v: boolean) => void;
  onUpdateMeta: (patch: Partial<WorldMeta>) => void;
  onUpdateGrowth: (patch: Partial<AgeGrowthConfig>) => void;
  onProposeCommand: (cmd: AtlasCommand, author?: string, summary?: string) => void;
  onAcceptProposal: (id: string) => void;
  onAcceptAllProposals: () => void;
  onRejectProposal: (id: string) => void;
  onSelectOnMap: (sel: SelectionTarget) => void;
  onFlyToMap: (lon: number, lat: number, zoom: number) => void;
  onRepairIntegrity?: () => string[];
  world?: WorldState;
  onOpenCanonWorkbench?: (tab?: 'dedupe' | 'graph' | 'diff' | 'lint') => void;
  onSaveDiskBackup?: () => Promise<void> | void;
  onLoadDiskBackup?: (worldId: string) => Promise<void> | void;
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-3 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

export const SettingsStudio: React.FC<SettingsStudioProps> = ({
  initialSection = 'theater',
  age,
  proposals,
  commandLog,
  apiAutoCommit,
  runtimeConfig,
  perfTelemetry,
  onUpdateRuntimeConfig,
  onResetRuntimeConfig,
  onRebuildMapCache,
  onSetApiAutoCommit,
  onUpdateMeta,
  onUpdateGrowth,
  onProposeCommand,
  onAcceptProposal,
  onAcceptAllProposals,
  onRejectProposal,
  onSelectOnMap,
  onFlyToMap,
  onRepairIntegrity,
  world,
  onOpenCanonWorkbench,
  onSaveDiskBackup,
  onLoadDiskBackup,
}) => {
  const [section, setSection] = useState<'theater' | 'growth' | 'topology' | 'api' | 'visibility' | 'debug'>(
    initialSection
  );
  const [jsonInput, setJsonInput] = useState<string>(() =>
    JSON.stringify(SAMPLE_API_COMMANDS[0].command, null, 2)
  );
  const [jsonError, setJsonError] = useState<string | null>(null);

  // Local Disk Backup & Sync (.local_worlds/) state
  const [diskBackups, setDiskBackups] = useState<LocalDiskWorldEntry[]>([]);
  const [diskLoading, setDiskLoading] = useState(false);
  const [diskSaving, setDiskSaving] = useState(false);
  const [diskRestoringId, setDiskRestoringId] = useState<string | null>(null);
  const [diskStatus, setDiskStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const refreshDiskBackups = useCallback(async () => {
    setDiskLoading(true);
    try {
      const res = await fetch('/api/local-worlds');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { worlds?: LocalDiskWorldEntry[] };
      setDiskBackups(Array.isArray(data.worlds) ? data.worlds : []);
    } catch {
      setDiskStatus({
        kind: 'err',
        text: 'Local disk backup endpoint (/api/local-worlds) unavailable in static mode.',
      });
    } finally {
      setDiskLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshDiskBackups();
  }, [refreshDiskBackups]);

  const handleSaveToDisk = async () => {
    setDiskSaving(true);
    setDiskStatus(null);
    try {
      if (onSaveDiskBackup) {
        await onSaveDiskBackup();
        setDiskStatus({ kind: 'ok', text: 'Saved current world snapshot to .local_worlds/.' });
      } else if (world) {
        const res = await fetch(`/api/local-worlds/${encodeURIComponent(world.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(world),
        });
        if (!res.ok) throw new Error(`Failed with HTTP ${res.status}`);
        const payload = (await res.json()) as { bytes?: number; path?: string };
        setDiskStatus({
          kind: 'ok',
          text: `Saved ${payload.path || '.local_worlds/'}${payload.bytes ? ` (${formatDiskBytes(payload.bytes)})` : ''}.`,
        });
      }
      await refreshDiskBackups();
    } catch (err) {
      setDiskStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to save disk backup.',
      });
    } finally {
      setDiskSaving(false);
    }
  };

  const handleRestoreFromDisk = async (worldId: string, title: string) => {
    if (!onLoadDiskBackup) return;
    setDiskRestoringId(worldId);
    setDiskStatus(null);
    try {
      await onLoadDiskBackup(worldId);
      setDiskStatus({ kind: 'ok', text: `Restored "${title}" from .local_worlds/.` });
    } catch (err) {
      setDiskStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to restore disk backup.',
      });
    } finally {
      setDiskRestoringId(null);
    }
  };

  const growth = age.growth || DEFAULT_GROWTH_CONFIG;
  const growthBreakdown = computeAgeGrowthFactor(age.meta.year, growth);

  const previewCities = useMemo(
    () => age.nodes.filter((n) => n.category === 'place' && n.basePop).slice(0, 8),
    [age.nodes]
  );

  const frontAnalyses = useMemo(
    () =>
      (age.coupledFronts || []).map((cf) => ({
        front: cf,
        stats: analyzeCoupledFront(cf, age.nodes, age.units),
      })),
    [age.coupledFronts, age.nodes, age.units]
  );

  const supplySummary = useMemo(() => analyzeSupplyNetwork(age), [age]);
  const integrity = useMemo(() => auditAgeIntegrity(age), [age]);
  const duplicateClusters = useMemo(() => detectDuplicateClusters(age), [age]);
  const canonLintIssues = useMemo(() => lintAgeCanon(age), [age]);
  const mergeableDupCount = useMemo(
    () => duplicateClusters.filter((c) => c.suggestedAction === 'merge').length,
    [duplicateClusters]
  );
  const lintErrorOrWarnCount = useMemo(
    () => canonLintIssues.filter((i) => i.severity === 'error' || i.severity === 'warn').length,
    [canonLintIssues]
  );

  const handleRunJson = () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(jsonInput) as AtlasCommand;
      if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) {
        setJsonError('Command JSON must contain a valid "type" field.');
        return;
      }
      onProposeCommand(parsed, 'Settings Sandbox');
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  const renderCanonWorkbenchCard = () => (
    <div className="rounded-2xl border border-[#8c7042]/30 bg-[#f6f3ec] p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#8c7042]/16 text-[#7b6137]">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-[#24272b]">
              Canon, Deduplication &amp; Graph Workbench
            </div>
            <p className="mt-0.5 text-[11px] text-[#64686c]">
              Merge duplicate records, link multi-role site stacks, inspect choke points &amp; command trees, diff Ages, and lint canon health.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={!onOpenCanonWorkbench}
          onClick={() => onOpenCanonWorkbench?.('dedupe')}
          title={onOpenCanonWorkbench ? 'Open Canon & Graph Workbench' : 'Workbench handler unavailable'}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-semibold text-[#fbf9f4] hover:opacity-90 disabled:opacity-45"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Open Workbench
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <button
          type="button"
          disabled={!onOpenCanonWorkbench}
          onClick={() => onOpenCanonWorkbench?.('dedupe')}
          className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3 text-left hover:border-[#8c7042]/45 transition-colors disabled:cursor-default"
        >
          <div className="flex items-center gap-1 text-[10.5px] text-[#6d7175]">
            <GitMerge className="h-3 w-3 text-[#8c7042]" />
            <span>Duplicate Clusters</span>
          </div>
          <div
            className={`mt-1 font-mono-num text-base font-semibold ${
              mergeableDupCount > 0 ? 'text-[#a8493c]' : 'text-[#4c7c57]'
            }`}
          >
            {duplicateClusters.length}
          </div>
          <div className="text-[10px] text-[#7b7f82]">
            {mergeableDupCount} mergeable
          </div>
        </button>

        <button
          type="button"
          disabled={!onOpenCanonWorkbench}
          onClick={() => onOpenCanonWorkbench?.('lint')}
          className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3 text-left hover:border-[#8c7042]/45 transition-colors disabled:cursor-default"
        >
          <div className="flex items-center gap-1 text-[10.5px] text-[#6d7175]">
            <ShieldAlert className="h-3 w-3 text-[#b87b2b]" />
            <span>Canon Lint Issues</span>
          </div>
          <div
            className={`mt-1 font-mono-num text-base font-semibold ${
              lintErrorOrWarnCount > 0 ? 'text-[#b87b2b]' : 'text-[#4c7c57]'
            }`}
          >
            {canonLintIssues.length}
          </div>
          <div className="text-[10px] text-[#7b7f82]">
            {lintErrorOrWarnCount} warn/err
          </div>
        </button>

        <button
          type="button"
          disabled={!onOpenCanonWorkbench}
          onClick={() => onOpenCanonWorkbench?.('graph')}
          className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3 text-left hover:border-[#8c7042]/45 transition-colors disabled:cursor-default"
        >
          <div className="flex items-center gap-1 text-[10.5px] text-[#6d7175]">
            <Network className="h-3 w-3 text-[#2f5b69]" />
            <span>Graph Topology</span>
          </div>
          <div className="mt-1 font-mono-num text-base font-semibold text-[#24272b]">
            {(age.edges || []).length}
          </div>
          <div className="text-[10px] text-[#7b7f82]">Choke points &amp; OOB</div>
        </button>

        <button
          type="button"
          disabled={!onOpenCanonWorkbench}
          onClick={() => onOpenCanonWorkbench?.('diff')}
          className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3 text-left hover:border-[#8c7042]/45 transition-colors disabled:cursor-default"
        >
          <div className="flex items-center gap-1 text-[10.5px] text-[#6d7175]">
            <GitCompare className="h-3 w-3 text-[#51686a]" />
            <span>Cross-Age Diff</span>
          </div>
          <div className="mt-1 font-mono-num text-base font-semibold text-[#24272b]">
            {world?.ages?.length ?? 1}
          </div>
          <div className="text-[10px] text-[#7b7f82]">Compare stages</div>
        </button>
      </div>
    </div>
  );

  const renderDiskBackupCard = () => (
    <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#f6f3ec] p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2f5b69]/14 text-[#2f5b69]">
            <HardDrive className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-semibold text-[#24272b]">
              Local Disk Backup &amp; Sync (<code className="font-mono text-[11px]">.local_worlds/</code>)
            </div>
            <p className="mt-0.5 text-[11px] text-[#64686c]">
              Persist clean JSON snapshots directly to disk alongside browser IndexedDB so world edits are always safely backed up.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={diskLoading}
            onClick={() => void refreshDiskBackups()}
            title="Refresh disk backup list"
            className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${diskLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={diskSaving || (!onSaveDiskBackup && !world)}
            onClick={() => void handleSaveToDisk()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2f5b69] px-3 py-1.5 text-xs font-semibold text-[#f6f3ec] hover:opacity-90 disabled:opacity-45"
          >
            {diskSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Save to Disk</span>
          </button>
        </div>
      </div>

      {diskStatus && (
        <div
          className={`rounded-xl border px-3 py-2 text-[11px] ${
            diskStatus.kind === 'err'
              ? 'border-[#9c493e]/30 bg-[#9c493e]/10 text-[#8f382d]'
              : 'border-[#3d7a59]/30 bg-[#3d7a59]/10 text-[#2b5e42] dark:text-[#96dab2]'
          }`}
        >
          {diskStatus.text}
        </div>
      )}

      {diskBackups.length === 0 ? (
        <div className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] px-3.5 py-3 text-xs text-[#6c7074]">
          {diskLoading
            ? 'Scanning .local_worlds/ directory...'
            : 'No JSON backups saved in .local_worlds/ yet. Click "Save to Disk" to create one.'}
        </div>
      ) : (
        <div className="divide-y divide-[#2c2f33]/8 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]">
          {diskBackups.map((entry) => {
            const isCurrent = world?.id === entry.id;
            const isRestoring = diskRestoringId === entry.id;
            return (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-semibold text-[#24272b]">{entry.title}</span>
                    {isCurrent && (
                      <span className="rounded bg-[#8c7042]/16 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold text-[#7b6137]">
                        Current
                      </span>
                    )}
                  </div>
                  <div className="font-mono-num text-[10.5px] text-[#6c7074]">
                    {entry.id}.json · {formatDiskBytes(entry.sizeBytes)} ·{' '}
                    {formatBackupTime(entry.updatedAt)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`/api/local-worlds/${encodeURIComponent(entry.id)}`}
                    download={`${entry.id}.json`}
                    title="Download raw JSON backup"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/14 bg-[#f4f1ea] px-2 py-1 text-[11px] font-medium text-[#4a4f54] hover:text-[#24272b]"
                  >
                    <Download className="h-3 w-3" />
                    JSON
                  </a>
                  {onLoadDiskBackup && (
                    <button
                      type="button"
                      disabled={Boolean(diskRestoringId)}
                      onClick={() => void handleRestoreFromDisk(entry.id, entry.title)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#fbf9f4] hover:opacity-90 disabled:opacity-45"
                    >
                      {isRestoring ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3 w-3" />
                      )}
                      Restore
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="dark-adapt-ui flex h-full w-full overflow-hidden bg-[#ebe8e0] text-[#2c2f33]">
      {/* Quiet Left Settings Navigation */}
      <aside className="w-[240px] shrink-0 border-r border-[#2c2f33]/10 bg-[#f2efe8] p-5 flex flex-col justify-between">
        <div>
          <h1 className="font-display text-lg font-semibold text-[#2a2e31]">Settings</h1>
          <p className="mt-1 text-xs leading-relaxed text-[#64686c]">
            Backstage theater parameters, era math, and external API controls.
          </p>

          <nav className="mt-6 space-y-1">
            {(
              [
                { id: 'theater', label: 'Theater & Era Details', Icon: Sliders },
                { id: 'growth', label: 'Age Growth Formula', Icon: TrendingUp },
                { id: 'topology', label: 'Fronts & Supply Graph', Icon: GitBranch },
                {
                  id: 'api',
                  label: `Command API${proposals.length ? ` (${proposals.length})` : ''}`,
                  Icon: Code2,
                },
                { id: 'visibility', label: 'Visibility & Readability', Icon: Eye },
                { id: 'debug', label: 'Debug & Optimize', Icon: Gauge },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                  section === id
                    ? 'bg-[#2c2f33] text-[#fbf9f4]'
                    : 'text-[#555a5e] hover:bg-[#2c2f33]/6 hover:text-[#2c2f33]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="text-[11px] text-[#7b7f82]">
          Active Age: <strong className="text-[#2c2f33]">{age.name}</strong>
          <div className="font-mono-num">
            {age.meta.season}, Year {age.meta.year}
          </div>
        </div>
      </aside>

      {/* Main Calm Settings Pane */}
      <div className="flex-1 overflow-y-auto px-10 py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          {/* THEATER & ERA METADATA */}
          {section === 'theater' && (
            <>
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2a2e31]">
                  Theater &amp; Era Details
                </h2>
                <p className="mt-1 text-xs text-[#64686c]">
                  Active turn label, date, currency confidence, and general campaign notes for{' '}
                  {age.name}.
                </p>
              </div>

              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-6 space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#555a5e]">
                    Active Situation / Turn Title
                  </label>
                  <input
                    value={age.meta.turnLabel}
                    onChange={(e) => onUpdateMeta({ turnLabel: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#555a5e]">
                      Era Year
                    </label>
                    <input
                      type="number"
                      value={age.meta.year}
                      onChange={(e) => onUpdateMeta({ year: Number(e.target.value) || 124 })}
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#555a5e]">Season</label>
                    <select
                      value={age.meta.season}
                      onChange={(e) => onUpdateMeta({ season: e.target.value })}
                      className={inputCls}
                    >
                      {SEASONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#555a5e]">Scrip / Currency Trust</span>
                    <span className="font-mono-num font-semibold text-[#7b6137]">
                      {age.meta.scripTrust} / 10
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={age.meta.scripTrust}
                    onChange={(e) => onUpdateMeta({ scripTrust: Number(e.target.value) })}
                    className="brass-slider w-full"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#555a5e]">
                    Campaign &amp; Weather Notes
                  </label>
                  <textarea
                    rows={4}
                    value={age.meta.notes}
                    onChange={(e) => onUpdateMeta({ notes: e.target.value })}
                    placeholder="Supply conditions, seasonal mud, political climate..."
                    className={`${inputCls} leading-relaxed`}
                  />
                </div>
              </div>

              {renderDiskBackupCard()}
            </>
          )}

          {/* AGE GROWTH FORMULA */}
          {section === 'growth' && (
            <>
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2a2e31]">
                  Age Growth &amp; Era Modifiers
                </h2>
                <p className="mt-1 text-xs text-[#64686c]">
                  Automatically scales persistent cities and industry across decades so you do not
                  need to edit every settlement manually when creating a new Age.
                </p>
              </div>

              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2c2f33]/10 pb-4">
                  <div className="text-xs text-[#555a5e]">
                    Effective Scale Factor for Year{' '}
                    <span className="font-mono-num font-semibold text-[#2c2f33]">
                      {age.meta.year}
                    </span>{' '}
                    ({growthBreakdown.yearsDelta >= 0 ? '+' : ''}
                    {growthBreakdown.yearsDelta} yrs from anchor Y{growth.anchorYear})
                  </div>
                  <div className="font-mono-num text-xl font-semibold text-[#7b6137]">
                    ×{growthBreakdown.combinedFactor.toFixed(2)}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[#555a5e]">Anchor Year</label>
                    <input
                      type="number"
                      value={growth.anchorYear}
                      onChange={(e) =>
                        onUpdateGrowth({ anchorYear: Number(e.target.value) || 0 })
                      }
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#555a5e]">
                      Annual Growth Rate (%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={growth.annualRatePct}
                      onChange={(e) =>
                        onUpdateGrowth({ annualRatePct: Number(e.target.value) || 0 })
                      }
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#555a5e]">
                      Base Multiplier (era baseline)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={growth.baseMultiplier}
                      onChange={(e) =>
                        onUpdateGrowth({ baseMultiplier: Number(e.target.value) || 1 })
                      }
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#555a5e]">
                      Secondary Modifier (boom / war shock)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      value={growth.secondaryMultiplier}
                      onChange={(e) =>
                        onUpdateGrowth({ secondaryMultiplier: Number(e.target.value) || 1 })
                      }
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[#555a5e]">Era Modifier Label</label>
                  <input
                    value={growth.secondaryLabel || ''}
                    onChange={(e) => onUpdateGrowth({ secondaryLabel: e.target.value })}
                    placeholder="e.g. Post-War Boom, Grain Famine, Industrial Surge..."
                    className={inputCls}
                  />
                </div>
              </div>

              {previewCities.length > 0 && (
                <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-5">
                  <div className="mb-3 text-xs font-semibold text-[#2c2f33]">
                    Live City Scaling Preview
                  </div>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
                    {previewCities.map((c) => {
                      const m = computeNodeMetrics(c, age.meta.year, growth);
                      return (
                        <div
                          key={c.id}
                          className="flex items-center justify-between border-b border-[#2c2f33]/8 py-1.5"
                        >
                          <span className="truncate font-medium text-[#2c2f33]">{c.name}</span>
                          <span className="font-mono-num text-[11px] text-[#555a5e]">
                            {formatPopulationK(c.basePop || 0)} →{' '}
                            <strong className="text-[#7b6137]">
                              {formatPopulationK(m.effectivePop || 0)}
                            </strong>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {/* COUPLED FRONTS & SUPPLY GRAPH */}
          {section === 'topology' && (
            <>
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2a2e31]">
                  Coupled Fronts &amp; Supply Graph
                </h2>
                <p className="mt-1 text-xs text-[#64686c]">
                  Live spatial summary of shared-arc push/pull frontlines and relational supply
                  links in {age.name}.
                </p>
              </div>

              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-5 space-y-3">
                <div className="text-xs font-semibold text-[#2c2f33]">
                  Coupled Frontlines ({frontAnalyses.length})
                </div>
                {frontAnalyses.length === 0 ? (
                  <p className="text-xs text-[#6c7074]">
                    Draw a Coupled Front on the Situation Map to track opposing sectors on a shared
                    border.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {frontAnalyses.map(({ front, stats }) => (
                      <div
                        key={front.id}
                        className="flex items-center justify-between gap-4 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] px-4 py-3"
                      >
                        <div>
                          <div className="text-xs font-semibold text-[#2c2f33]">{front.name}</div>
                          <div className="mt-0.5 font-mono-num text-[11px] text-[#64686c]">
                            {front.leftLabel}: {stats.leftAreaKm2.toLocaleString()} km² (
                            {stats.leftUnits.length}u) · {front.rightLabel}:{' '}
                            {stats.rightAreaKm2.toLocaleString()} km² ({stats.rightUnits.length}u)
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const mid = front.arcPts[Math.floor(front.arcPts.length / 2)];
                            onSelectOnMap({ kind: 'coupledFront', id: front.id });
                            if (mid) onFlyToMap(mid[0], mid[1], 8);
                          }}
                          className="rounded-xl border border-[#2c2f33]/14 px-3 py-1 text-xs font-medium text-[#2c2f33] hover:bg-[#ebe8e0]"
                        >
                          Inspect on Map
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-5 space-y-2">
                <div className="text-xs font-semibold text-[#2c2f33]">
                  Supply Network Telemetry
                </div>
                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6c7074]">Active Links</div>
                    <div className="mt-0.5 font-mono-num text-lg font-semibold text-[#2c2f33]">
                      {(age.edges || []).length}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6c7074]">Supplied Units</div>
                    <div className="mt-0.5 font-mono-num text-lg font-semibold text-[#4c7a5c]">
                      {supplySummary.suppliedUnitIds.size}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6c7074]">Unlinked Units</div>
                    <div className="mt-0.5 font-mono-num text-lg font-semibold text-[#7b6137]">
                      {supplySummary.unsuppliedUnitIds.size}
                    </div>
                  </div>
                </div>
              </div>

              {renderCanonWorkbenchCard()}
            </>
          )}

          {/* EXTERNAL / AI COMMAND API & PROPOSALS */}
          {section === 'api' && (
            <>
              <div>
                <h2 className="font-display text-xl font-semibold text-[#2a2e31]">
                  Command API &amp; Staged Proposals
                </h2>
                <p className="mt-1 text-xs text-[#64686c]">
                  External scripts or AI agents can call{' '}
                  <code className="font-mono text-[#2c2f33]">window.__ATLAS_API__</code> to inspect
                  the map or stage ghost proposals for your review.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] px-5 py-3.5">
                <div>
                  <div className="text-xs font-semibold text-[#2c2f33]">
                    Proposal Staging Mode
                  </div>
                  <div className="text-[11px] text-[#64686c]">
                    {apiAutoCommit
                      ? 'API commands commit directly to the map.'
                      : 'API commands appear as ghost overlays until you accept them.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSetApiAutoCommit(!apiAutoCommit)}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    apiAutoCommit
                      ? 'bg-[#8c7042] text-[#fbf9f4]'
                      : 'bg-[#2c2f33] text-[#fbf9f4]'
                  }`}
                >
                  {apiAutoCommit ? 'Direct Commit' : 'Stage as Ghosts'}
                </button>
              </div>

              {/* Pending Proposals Queue */}
              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2c2f33]">
                    <Sparkles className="h-3.5 w-3.5 text-[#51686a]" />
                    Pending Proposals ({proposals.length})
                  </span>
                  {proposals.length > 0 && (
                    <button
                      type="button"
                      onClick={onAcceptAllProposals}
                      className="flex items-center gap-1 rounded-xl bg-[#4c7a5c] px-3 py-1 text-xs font-medium text-[#fbf9f4]"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Accept All
                    </button>
                  )}
                </div>

                {proposals.length === 0 ? (
                  <p className="text-xs text-[#6c7074]">
                    No staged proposals waiting. Run a sample command below to preview a ghost
                    overlay on the map.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {proposals.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#2c2f33]">
                            {p.summary}
                          </div>
                          <div className="text-[10px] text-[#6c7074]">
                            {p.author} · {p.command.type}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onAcceptProposal(p.id)}
                            className="flex items-center gap-1 rounded-lg bg-[#4c7a5c] px-2.5 py-1 text-[11px] font-medium text-[#fbf9f4]"
                          >
                            <Check className="h-3 w-3" />
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => onRejectProposal(p.id)}
                            className="rounded-lg p-1 text-[#9c493e] hover:bg-[#9c493e]/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Command Sandbox */}
              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#2c2f33]">Test Command</span>
                  <div className="flex flex-wrap gap-1.5">
                    {SAMPLE_API_COMMANDS.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setJsonInput(JSON.stringify(s.command, null, 2));
                          setJsonError(null);
                        }}
                        className="rounded-lg border border-[#2c2f33]/12 bg-[#fbf9f4] px-2.5 py-1 text-[11px] text-[#4a4f54] hover:text-[#2c2f33]"
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={6}
                  value={jsonInput}
                  onChange={(e) => setJsonInput(e.target.value)}
                  className="w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] p-3 font-mono text-[11px] text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
                />

                {jsonError && <div className="text-xs text-[#9c493e]">{jsonError}</div>}

                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#6c7074]">
                    {commandLog.length} commands logged this session
                  </span>
                  <button
                    type="button"
                    onClick={handleRunJson}
                    className="flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {apiAutoCommit ? 'Dispatch Command' : 'Stage Proposal'}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* DEBUG, ENGINE INVARIANTS & PERFORMANCE OPTIMIZER */}
          {section === 'debug' && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#2a2e31]">
                    Debug &amp; Optimize
                  </h2>
                  <p className="mt-1 text-xs text-[#64686c]">
                    Tune shared rendering constants, inspect offscreen base-map caching, and verify
                    world data invariants.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRebuildMapCache}
                    className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-3 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-white transition-colors"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#7b6137]" />
                    <span>Rebuild Map Cache</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetRuntimeConfig}
                    className="rounded-xl border border-[#2c2f33]/14 px-3 py-1.5 text-xs text-[#5f6367] hover:text-[#2c2f33]"
                  >
                    Reset Defaults
                  </button>
                </div>
              </div>

              {/* 1-Click Performance Presets */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(['performance', 'balanced', 'ultra'] as const).map((key) => {
                  const preset = RUNTIME_PRESETS[key];
                  const active =
                    runtimeConfig.baseMapQuality === preset.patch.baseMapQuality &&
                    runtimeConfig.maxDpr === preset.patch.maxDpr;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onUpdateRuntimeConfig(preset.patch)}
                      className={`rounded-2xl border p-4 text-left transition-colors ${
                        active
                          ? 'border-[#8c7042] bg-[#fbf9f4] shadow-sm'
                          : 'border-[#2c2f33]/10 bg-[#f6f3ec] hover:bg-[#fbf9f4]'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#24272b]">{preset.label}</div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#64686c]">
                        {preset.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Live Telemetry Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-4">
                  <div className="text-[11px] text-[#6d7175]">Frame Rate</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#24272b]">
                    {perfTelemetry ? `${perfTelemetry.fps} fps` : '—'}
                  </div>
                  <div className="text-[10.5px] font-mono-num text-[#7b7f82]">
                    {perfTelemetry ? `${perfTelemetry.frameMs} ms/frame` : 'Visit map to sample'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-4">
                  <div className="text-[11px] text-[#6d7175]">Offscreen Base Cache</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#24272b]">
                    {perfTelemetry ? `${perfTelemetry.cacheWidth}px` : runtimeConfig.baseMapQuality}
                  </div>
                  <div className="text-[10.5px] font-mono-num text-[#7b7f82]">
                    {perfTelemetry
                      ? `${perfTelemetry.cacheBakes} bakes (${perfTelemetry.lastBakeMs}ms)`
                      : 'Single GPU blit'}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-4">
                  <div className="text-[11px] text-[#6d7175]">Canvas DPR Cap</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#24272b]">
                    {runtimeConfig.maxDpr}×
                  </div>
                  <div className="text-[10.5px] text-[#7b7f82]">
                    Native: {(window.devicePixelRatio || 1).toFixed(1)}×
                  </div>
                </div>
                <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-4">
                  <div className="text-[11px] text-[#6d7175]">Active Entities</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#24272b]">
                    {integrity.totalEntities}
                  </div>
                  <div className="text-[10.5px] text-[#7b7f82]">
                    {age.units.length} units · {age.nodes.length} nodes
                  </div>
                </div>
              </div>

              {/* Shared Runtime Constants Editor */}
              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-6 space-y-5">
                <div className="text-xs font-semibold text-[#24272b]">
                  Engine Constants &amp; Render Pipeline
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#555a5e]">
                      Offscreen Cache Resolution
                    </label>
                    <select
                      value={runtimeConfig.baseMapQuality}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({
                          baseMapQuality: e.target.value as BaseMapQuality,
                        })
                      }
                      className={inputCls}
                    >
                      <option value="performance">Performance (1536px)</option>
                      <option value="balanced">Balanced (2304px)</option>
                      <option value="ultra">Ultra (3200px)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#555a5e]">
                      Max Pixel Ratio (DPR)
                    </label>
                    <select
                      value={runtimeConfig.maxDpr}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({
                          maxDpr: Number(e.target.value) as 1 | 1.5 | 2,
                        })
                      }
                      className={inputCls}
                    >
                      <option value={1}>1.0× (Fastest)</option>
                      <option value={1.5}>1.5× (Balanced)</option>
                      <option value={2}>2.0× (Retina Sharp)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#555a5e]">
                      Label Density
                    </label>
                    <select
                      value={runtimeConfig.labelDensity}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({
                          labelDensity: e.target.value as LabelDensity,
                        })
                      }
                      className={inputCls}
                    >
                      <option value="minimal">Minimal</option>
                      <option value="balanced">Balanced</option>
                      <option value="dense">Dense Atlas</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-[#2c2f33]/8">
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Fine Vector Zoom Threshold</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {runtimeConfig.detailVectorZoom.toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.5}
                      max={8}
                      step={0.2}
                      value={runtimeConfig.detailVectorZoom}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ detailVectorZoom: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Wheel Zoom Sensitivity</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {runtimeConfig.zoomSensitivity.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.08}
                      max={1.4}
                      step={0.02}
                      value={runtimeConfig.zoomSensitivity}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ zoomSensitivity: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Pointer Hit Radius</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {runtimeConfig.hitRadiusPx} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={24}
                      step={1}
                      value={runtimeConfig.hitRadiusPx}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ hitRadiusPx: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Max Zoom Out (Wider World)</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {runtimeConfig.minZoom.toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={0.5}
                      step={0.02}
                      value={runtimeConfig.minZoom}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ minZoom: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#2c2f33]/8 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={runtimeConfig.animateWeatherFlows}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ animateWeatherFlows: e.target.checked })
                      }
                      className="accent-[#8c7042]"
                    />
                    <span>Animate Biomes &amp; Weather wind/ocean currents</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={runtimeConfig.animateSupplyFlows ?? true}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ animateSupplyFlows: e.target.checked })
                      }
                      className="accent-[#8c7042]"
                    />
                    <span>Animate GAUGE logistics flow pulses (rail, oil, supply)</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={runtimeConfig.showPlanBadges ?? true}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ showPlanBadges: e.target.checked })
                      }
                      className="accent-[#8c7042]"
                    />
                    <span>Show miniature Local Plan blueprint badges on map nodes</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={runtimeConfig.showPerfOverlay}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ showPerfOverlay: e.target.checked })
                      }
                      className="accent-[#8c7042]"
                    />
                    <span>Show live FPS &amp; cache telemetry on map scale bar</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#2c2f33]/8">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#555a5e]">
                      Satellite Style Underlay Provider
                    </label>
                    <select
                      value={runtimeConfig.satelliteUnderlayLayer ?? 'satellite'}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({
                          satelliteUnderlayLayer: e.target.value as 'satellite' | 'topo' | 'relief',
                        })
                      }
                      className={inputCls}
                    >
                      <option value="satellite">Satellite Imagery (High-Res)</option>
                      <option value="topo">Topographic Survey</option>
                      <option value="relief">Shaded Physical Relief</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Canon, Deduplication & Graph Workbench Launcher */}
              {renderCanonWorkbenchCard()}

              {/* Core Invariants Health Check */}
              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#24272b]">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#4c7c57]" />
                    <span>Core State Invariants Audit ({age.name})</span>
                  </div>
                  {onRepairIntegrity && (
                    <button
                      type="button"
                      onClick={() => onRepairIntegrity()}
                      className="rounded-lg border border-[#2c2f33]/15 bg-[#fbf9f4] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-white transition-colors"
                    >
                      Auto-Repair
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6d7175]">Orphan / Bad Edges</div>
                    <div
                      className={`mt-0.5 font-mono-num font-semibold ${
                        integrity.orphanEdgeIds.length +
                          integrity.selfLoopEdgeIds.length +
                          integrity.duplicateEdgeIds.length ===
                        0
                          ? 'text-[#4c7c57]'
                          : 'text-[#a8493c]'
                      }`}
                    >
                      {integrity.orphanEdgeIds.length +
                        integrity.selfLoopEdgeIds.length +
                        integrity.duplicateEdgeIds.length}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6d7175]">Group Refs / Sync</div>
                    <div
                      className={`mt-0.5 font-mono-num font-semibold ${
                        integrity.brokenGroupMemberCount + integrity.groupIdDesyncCount === 0
                          ? 'text-[#4c7c57]'
                          : 'text-[#a8493c]'
                      }`}
                    >
                      {integrity.brokenGroupMemberCount + integrity.groupIdDesyncCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6d7175]">Stale Turn Deltas</div>
                    <div
                      className={`mt-0.5 font-mono-num font-semibold ${
                        integrity.staleTurnDeltaKeyCount === 0 ? 'text-[#4c7c57]' : 'text-[#b87b2b]'
                      }`}
                    >
                      {integrity.staleTurnDeltaKeyCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#fbf9f4] p-3">
                    <div className="text-[11px] text-[#6d7175]">Out-of-Bounds / Config</div>
                    <div
                      className={`mt-0.5 font-mono-num font-semibold ${
                        integrity.outOfBoundsUnits + integrity.outOfBoundsNodes === 0
                          ? 'text-[#51686a]'
                          : 'text-[#b87b2b]'
                      }`}
                    >
                      {integrity.outOfBoundsUnits + integrity.outOfBoundsNodes} ·{' '}
                      {JSON.stringify(runtimeConfig) === JSON.stringify(DEFAULT_RUNTIME_CONFIG)
                        ? 'Default'
                        : 'Custom'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Local Disk Backup & Sync */}
              {renderDiskBackupCard()}
            </>
          )}

          {section === 'visibility' && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#24272b]">
                    Visibility &amp; Readability
                  </h2>
                  <p className="mt-1 text-sm text-[#64686c]">
                    Scale map text, NATO counters, line weights, overlay opacity, and UI typography live — no Chrome zoom required.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateRuntimeConfig({
                      textScale: 1.0,
                      markerScale: 1.0,
                      lineWidthScale: 1.0,
                      overlayOpacity: 1.0,
                      labelDensity: 'balanced',
                      uiScale: 'normal',
                    })
                  }
                  className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4] px-3 py-1.5 text-xs font-medium text-[#3c4045] hover:bg-[#ebe6dc] transition-colors"
                >
                  Reset Visibility
                </button>
              </div>

              {/* 1-Click Readability Presets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(Object.keys(VISIBILITY_PRESETS) as Array<keyof typeof VISIBILITY_PRESETS>).map((key) => {
                  const preset = VISIBILITY_PRESETS[key];
                  const active =
                    Math.abs(runtimeConfig.textScale - (preset.patch.textScale ?? 1)) < 0.04 &&
                    Math.abs(runtimeConfig.markerScale - (preset.patch.markerScale ?? 1)) < 0.04;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onUpdateRuntimeConfig(preset.patch)}
                      className={`rounded-2xl border p-4 text-left transition-all ${
                        active
                          ? 'border-[#8c7042] bg-[#f4efe3] shadow-sm'
                          : 'border-[#2c2f33]/10 bg-[#f6f3ec] hover:border-[#2c2f33]/25'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#24272b]">{preset.label}</span>
                        {active && (
                          <span className="font-mono-num text-[10px] font-semibold text-[#7b6137]">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#64686c]">
                        {preset.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Fine Visibility Sliders */}
              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-6 space-y-5">
                <div className="text-xs font-semibold text-[#24272b]">
                  Map Typography &amp; Cartographic Scaling
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Map Text Size (Cities, Units, Plaques, Seas)</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {Math.round((runtimeConfig.textScale ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.85}
                      step={0.05}
                      value={runtimeConfig.textScale ?? 1}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ textScale: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                    <div className="mt-1 flex justify-between text-[10px] text-[#7b7f82]">
                      <span>75% Compact</span>
                      <span>100%</span>
                      <span>185% Large Print</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">NATO Counter &amp; Marker Scale</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {Math.round((runtimeConfig.markerScale ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.6}
                      step={0.05}
                      value={runtimeConfig.markerScale ?? 1}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ markerScale: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                    <div className="mt-1 flex justify-between text-[10px] text-[#7b7f82]">
                      <span>75% Fine</span>
                      <span>100%</span>
                      <span>160% Bold</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Route, Front &amp; Supply Line Thickness</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {Math.round((runtimeConfig.lineWidthScale ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.65}
                      max={2.0}
                      step={0.05}
                      value={runtimeConfig.lineWidthScale ?? 1}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ lineWidthScale: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-[#555a5e]">Overlay &amp; Plaque Opacity</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {Math.round((runtimeConfig.overlayOpacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.35}
                      max={1.0}
                      step={0.05}
                      value={runtimeConfig.overlayOpacity ?? 1}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ overlayOpacity: Number(e.target.value) })
                      }
                      className="w-full accent-[#8c7042]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#2c2f33]/8">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#555a5e]">
                      Map Label Density
                    </label>
                    <select
                      value={runtimeConfig.labelDensity}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({
                          labelDensity: e.target.value as LabelDensity,
                        })
                      }
                      className={inputCls}
                    >
                      <option value="minimal">Minimal (Key Hubs Only)</option>
                      <option value="balanced">Balanced Atlas</option>
                      <option value="dense">Dense Gazetteer</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#555a5e]">
                      Studio UI Interface Text Size
                    </label>
                    <select
                      value={runtimeConfig.uiScale ?? 'normal'}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({
                          uiScale: e.target.value as UiTextScale,
                        })
                      }
                      className={inputCls}
                    >
                      <option value="normal">Normal (100%)</option>
                      <option value="comfortable">Comfortable (108%)</option>
                      <option value="large">Large Print (116%)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Map Visual Overlays & Satellite Underlay */}
              <div className="rounded-2xl border border-[#2c2f33]/10 bg-[#f6f3ec] p-6 space-y-4">
                <div className="text-xs font-semibold text-[#24272b]">
                  Live Map Overlays &amp; Satellite Underlay
                </div>
                <div className="space-y-3 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={runtimeConfig.animateSupplyFlows ?? true}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ animateSupplyFlows: e.target.checked })
                      }
                      className="mt-0.5 accent-[#8c7042]"
                    />
                    <div>
                      <div className="font-medium text-[#24272b]">
                        Animate Logistics &amp; Supply Flow Pulses
                      </div>
                      <div className="text-[11px] text-[#64686c]">
                        Render GAUGE-style moving packets along active rail, oil pipeline, and supply corridors.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={runtimeConfig.showPlanBadges ?? true}
                      onChange={(e) =>
                        onUpdateRuntimeConfig({ showPlanBadges: e.target.checked })
                      }
                      className="mt-0.5 accent-[#8c7042]"
                    />
                    <div>
                      <div className="font-medium text-[#24272b]">
                        Show Local Plan Blueprint Badges
                      </div>
                      <div className="text-[11px] text-[#64686c]">
                        Display miniature blueprint readiness markers on strategic nodes with attached metre-scale base plans.
                      </div>
                    </div>
                  </label>
                </div>

                <div className="pt-3 border-t border-[#2c2f33]/8">
                  <label className="mb-1.5 block text-[11px] font-medium text-[#555a5e]">
                    High-Res Satellite Underlay Layer
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'satellite', label: 'Satellite Imagery' },
                        { id: 'topo', label: 'Topographic' },
                        { id: 'relief', label: 'Shaded Relief' },
                      ] as const
                    ).map((opt) => {
                      const active = (runtimeConfig.satelliteUnderlayLayer ?? 'satellite') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateRuntimeConfig({ satelliteUnderlayLayer: opt.id })
                          }
                          className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#8c7042] bg-[#2c2f33] text-[#fbf9f4]'
                              : 'border-[#2c2f33]/14 bg-[#fbf9f4] text-[#4a4f54] hover:bg-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
