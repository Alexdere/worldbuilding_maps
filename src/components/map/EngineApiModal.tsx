import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Code2,
  GitBranch,
  Play,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { SAMPLE_API_COMMANDS } from '../../engine/commandBus';
import { analyzeSupplyNetwork } from '../../engine/graph';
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
} from '../../types/world';

interface EngineApiModalProps {
  open: boolean;
  initialTab: 'growth' | 'topology' | 'api';
  age: AgeEra;
  proposals: PendingProposal[];
  commandLog: CommandLogEntry[];
  apiAutoCommit: boolean;
  onSetApiAutoCommit: (v: boolean) => void;
  onClose: () => void;
  onUpdateGrowth: (patch: Partial<AgeGrowthConfig>) => void;
  onProposeCommand: (cmd: AtlasCommand, author?: string, summary?: string) => void;
  onAcceptProposal: (id: string) => void;
  onAcceptAllProposals: () => void;
  onRejectProposal: (id: string) => void;
  onSelect: (sel: SelectionTarget) => void;
  onFlyTo: (lon: number, lat: number, zoom: number) => void;
}

const inputCls =
  'w-full border border-[#c99f57]/25 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none';

export const EngineApiModal: React.FC<EngineApiModalProps> = ({
  open,
  initialTab,
  age,
  proposals,
  commandLog,
  apiAutoCommit,
  onSetApiAutoCommit,
  onClose,
  onUpdateGrowth,
  onProposeCommand,
  onAcceptProposal,
  onAcceptAllProposals,
  onRejectProposal,
  onSelect,
  onFlyTo,
}) => {
  const [tab, setTab] = useState<'growth' | 'topology' | 'api'>(initialTab);
  const [customJson, setCustomJson] = useState(
    JSON.stringify(SAMPLE_API_COMMANDS[0].command, null, 2)
  );
  const [jsonErr, setJsonErr] = useState<string | null>(null);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const growth = age.growth || DEFAULT_GROWTH_CONFIG;
  const { yearsDelta, timeFactor, combinedFactor } = computeAgeGrowthFactor(
    age.meta.year,
    growth
  );

  const sampleCities = useMemo(() => {
    return age.nodes
      .filter((n) => n.category === 'place' && (n.basePop || 0) > 0)
      .sort((a, b) => (b.basePop || 0) - (a.basePop || 0))
      .slice(0, 8)
      .map((n) => ({
        node: n,
        metrics: computeNodeMetrics(n, age.meta.year, growth),
      }));
  }, [age.nodes, age.meta.year, growth]);

  const supplyStats = useMemo(() => analyzeSupplyNetwork(age), [age]);

  if (!open) return null;

  const runCustomJson = () => {
    try {
      const parsed = JSON.parse(customJson) as AtlasCommand;
      if (!parsed || typeof parsed.type !== 'string') {
        setJsonErr('JSON must include a valid "type" command field.');
        return;
      }
      setJsonErr(null);
      onProposeCommand(parsed, 'Console / External API');
    } catch (err) {
      setJsonErr(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[84vh] w-full max-w-2xl flex-col border border-[#c99f57]/40 bg-[#1b1815] text-[#ebe3d5] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#c99f57]/20 px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#f3ead9]">
              World Engine, Scaling & External API
            </h2>
            <p className="text-xs text-[#a69a87]">
              Active Age: {age.name} (Year {age.meta.year}) · Headless controller live at{' '}
              <code className="font-mono-num text-[#ddb874]">window.__ATLAS_API__</code>
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-[#a69a87] hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#c99f57]/18 bg-[#151210] px-5">
          {(
            [
              { id: 'growth', label: 'Age Growth Math', Icon: TrendingUp },
              { id: 'topology', label: 'Fronts & Graph', Icon: GitBranch },
              {
                id: 'api',
                label: proposals.length > 0 ? `API & Proposals (${proposals.length})` : 'API & Proposals',
                Icon: Code2,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'border-[#c99f57] text-[#f3ead9]'
                  : 'border-transparent text-[#9b8e7a] hover:text-[#ebe3d5]'
              }`}
            >
              <t.Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'growth' && (
            <>
              <div className="grid grid-cols-3 gap-3 border border-[#c99f57]/20 bg-[#141210] p-3 text-center">
                <div>
                  <div className="text-[11px] text-[#8d806c]">Years From Anchor</div>
                  <div className="font-mono-num text-base font-semibold text-[#f3ead9]">
                    {yearsDelta >= 0 ? `+${yearsDelta}` : yearsDelta} yrs
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8d806c]">Compound Time Curve</div>
                  <div className="font-mono-num text-base font-semibold text-[#ebe3d5]">
                    ×{timeFactor.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#8d806c]">Net Age Multiplier</div>
                  <div className="font-mono-num text-base font-semibold text-[#ddb874]">
                    ×{combinedFactor.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[#a69a87]">
                    Anchor Year (Base Values)
                  </label>
                  <input
                    type="number"
                    className={`${inputCls} font-mono-num`}
                    value={growth.anchorYear}
                    onChange={(e) =>
                      onUpdateGrowth({ anchorYear: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#a69a87]">
                    Avg. Annual Growth Rate (%/yr)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    className={`${inputCls} font-mono-num`}
                    value={growth.annualRatePct}
                    onChange={(e) =>
                      onUpdateGrowth({ annualRatePct: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#a69a87]">
                    Base Multiplier (×)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    className={`${inputCls} font-mono-num`}
                    value={growth.baseMultiplier}
                    onChange={(e) =>
                      onUpdateGrowth({ baseMultiplier: Math.max(0.05, Number(e.target.value) || 1) })
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[#a69a87]">
                    Secondary Modifier / Shock (×)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    className={`${inputCls} font-mono-num`}
                    value={growth.secondaryMultiplier}
                    onChange={(e) =>
                      onUpdateGrowth({
                        secondaryMultiplier: Math.max(0.05, Number(e.target.value) || 1),
                      })
                    }
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[#a69a87]">
                  Secondary Modifier Label (e.g. War Devastation, Industrial Boom, Plague)
                </label>
                <div className="flex gap-2">
                  <input
                    className={inputCls}
                    value={growth.secondaryLabel}
                    onChange={(e) => onUpdateGrowth({ secondaryLabel: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateGrowth({ secondaryMultiplier: 0.78, secondaryLabel: 'War Attrition' })
                    }
                    className="border border-[#c99f57]/25 px-2.5 py-1 text-[11px] text-[#e59287] hover:bg-[#24201b] whitespace-nowrap"
                  >
                    War (×0.78)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateGrowth({ secondaryMultiplier: 1.3, secondaryLabel: 'Industrial Boom' })
                    }
                    className="border border-[#c99f57]/25 px-2.5 py-1 text-[11px] text-[#8ab886] hover:bg-[#24201b] whitespace-nowrap"
                  >
                    Boom (×1.30)
                  </button>
                </div>
              </div>

              {/* Live City Preview Table */}
              <div>
                <div className="mb-2 text-xs font-semibold text-[#f3ead9]">
                  Live City Population Scaling Preview (Top Settlements in {age.name})
                </div>
                <div className="divide-y divide-[#c99f57]/12 border border-[#c99f57]/20 bg-[#141210] text-xs">
                  <div className="grid grid-cols-4 px-3 py-1.5 text-[10px] uppercase tracking-wider text-[#8d806c]">
                    <span>City</span>
                    <span className="text-right">Base (Y{growth.anchorYear})</span>
                    <span className="text-right">Factor</span>
                    <span className="text-right">Effective (Y{age.meta.year})</span>
                  </div>
                  {sampleCities.map(({ node, metrics }) => (
                    <div key={node.id} className="grid grid-cols-4 px-3 py-2 font-mono-num">
                      <span className="font-sans font-medium text-[#ebe3d5] truncate">
                        {node.name}
                      </span>
                      <span className="text-right text-[#a69a87]">
                        {formatPopulationK(node.basePop ?? null)}
                      </span>
                      <span className="text-right text-[#8d806c]">
                        {metrics.isPopOverridden ? 'Pinned' : `×${metrics.combinedFactor.toFixed(2)}`}
                      </span>
                      <span className="text-right font-semibold text-[#f0d399]">
                        {formatPopulationK(metrics.effectivePop)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'topology' && (
            <div className="space-y-5">
              {/* Coupled Fronts */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#f3ead9]">
                  Coupled Push/Pull Frontlines ({(age.coupledFronts || []).length})
                </div>
                {(age.coupledFronts || []).length === 0 ? (
                  <p className="border border-[#c99f57]/15 bg-[#141210] p-3 text-xs text-[#8d806c]">
                    No coupled fronts in this Age. Pick <strong>Line / Front → Coupled Front</strong>{' '}
                    on the bottom dock to draw a shared-arc frontier.
                  </p>
                ) : (
                  (age.coupledFronts || []).map((cf) => {
                    const stats = analyzeCoupledFront(cf, age.nodes, age.units);
                    const mid = cf.arcPts[Math.floor(cf.arcPts.length / 2)] || [26.5, 41.7];
                    return (
                      <div
                        key={cf.id}
                        className="border border-[#c99f57]/20 bg-[#141210] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#f3ead9]">{cf.name}</span>
                          <button
                            type="button"
                            onClick={() => {
                              onSelect({ kind: 'coupledFront', id: cf.id });
                              onFlyTo(mid[0], mid[1], 9.5);
                              onClose();
                            }}
                            className="border border-[#c99f57]/35 px-2.5 py-1 text-[11px] text-[#ddb874] hover:bg-[#24201b]"
                          >
                            Focus & Drag Knots
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div className="border border-[#c99f57]/12 bg-[#1b1815] p-2">
                            <div className="text-[11px] text-[#a69a87]">{cf.leftLabel}</div>
                            <div className="font-mono-num font-semibold text-[#ebe3d5]">
                              {stats.leftAreaKm2.toLocaleString()} km² · {stats.leftNodes.length} nodes ·{' '}
                              {stats.leftUnits.length} units
                            </div>
                          </div>
                          <div className="border border-[#c99f57]/12 bg-[#1b1815] p-2">
                            <div className="text-[11px] text-[#a69a87]">{cf.rightLabel}</div>
                            <div className="font-mono-num font-semibold text-[#ebe3d5]">
                              {stats.rightAreaKm2.toLocaleString()} km² · {stats.rightNodes.length} nodes ·{' '}
                              {stats.rightUnits.length} units
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Relational Supply & Command Graph Summary */}
              <div className="border-t border-[#c99f57]/18 pt-4 space-y-2">
                <div className="text-xs font-semibold text-[#f3ead9]">
                  Relational Graph Telemetry
                </div>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="border border-[#c99f57]/18 bg-[#141210] p-2.5">
                    <div className="text-[10px] text-[#8d806c]">Total Edges</div>
                    <div className="font-mono-num text-sm font-semibold text-[#f3ead9]">
                      {(age.edges || []).length}
                    </div>
                  </div>
                  <div className="border border-[#c99f57]/18 bg-[#141210] p-2.5">
                    <div className="text-[10px] text-[#8d806c]">Supply Links</div>
                    <div className="font-mono-num text-sm font-semibold text-[#58b88a]">
                      {supplyStats.supplyEdgeCount}
                    </div>
                  </div>
                  <div className="border border-[#c99f57]/18 bg-[#141210] p-2.5">
                    <div className="text-[10px] text-[#8d806c]">Supplied Units</div>
                    <div className="font-mono-num text-sm font-semibold text-[#ddb874]">
                      {supplyStats.suppliedUnitIds.size}
                    </div>
                  </div>
                  <div className="border border-[#c99f57]/18 bg-[#141210] p-2.5">
                    <div className="text-[10px] text-[#8d806c]">Groups</div>
                    <div className="font-mono-num text-sm font-semibold text-[#f3ead9]">
                      {(age.groups || []).length}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'api' && (
            <div className="space-y-5">
              {/* Staged Proposal Queue */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#58d5d5]" />
                    <span className="text-xs font-semibold text-[#f3ead9]">
                      Staged API / Co-Author Proposals ({proposals.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#a69a87]">
                      <input
                        type="checkbox"
                        checked={apiAutoCommit}
                        onChange={(e) => onSetApiAutoCommit(e.target.checked)}
                        className="accent-[#c99f57]"
                      />
                      Direct Commit (skip staging)
                    </label>
                    {proposals.length > 0 && (
                      <button
                        type="button"
                        onClick={onAcceptAllProposals}
                        className="flex items-center gap-1 bg-[#58b88a] px-2.5 py-1 text-[11px] font-semibold text-[#141210] hover:bg-[#71cf9f]"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Accept All
                      </button>
                    )}
                  </div>
                </div>

                {proposals.length === 0 ? (
                  <div className="border border-[#c99f57]/15 bg-[#141210] p-3 text-xs text-[#8d806c]">
                    No pending proposals. External scripts or AI agents can call{' '}
                    <code className="text-[#ddb874]">window.__ATLAS_API__.propose(cmd)</code> to
                    preview placements on the map before you accept them into canon.
                  </div>
                ) : (
                  <div className="divide-y divide-[#c99f57]/12 border border-[#58d5d5]/35 bg-[#141210]">
                    {proposals.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#f3ead9]">{p.summary}</div>
                          <div className="text-[10px] text-[#7deaea]">
                            {p.author} · {p.command.type}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onAcceptProposal(p.id)}
                            className="flex items-center gap-1 border border-[#58b88a]/50 bg-[#58b88a]/15 px-2 py-1 text-[11px] text-[#8fe2b8] hover:bg-[#58b88a]/25"
                          >
                            <Check className="h-3 w-3" />
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => onRejectProposal(p.id)}
                            className="p-1 text-[#8d806c] hover:text-[#e59287]"
                            title="Reject proposal"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Sample API Command Runner */}
              <div className="border-t border-[#c99f57]/18 pt-4 space-y-2.5">
                <div className="text-xs font-semibold text-[#f3ead9]">
                  Command Bus Sandbox (Test External / AI Commands)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_API_COMMANDS.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => {
                        setCustomJson(JSON.stringify(s.command, null, 2));
                        onProposeCommand(s.command, 'API Sandbox');
                      }}
                      className="flex items-center gap-1 border border-[#c99f57]/30 bg-[#141210] px-2.5 py-1 text-[11px] text-[#ddb874] hover:bg-[#24201b]"
                    >
                      <Play className="h-3 w-3" />
                      {s.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={7}
                  value={customJson}
                  onChange={(e) => setCustomJson(e.target.value)}
                  className="w-full border border-[#c99f57]/25 bg-[#110f0d] p-2.5 font-mono-num text-[11px] text-[#dcd2c0] focus:border-[#c99f57] focus:outline-none"
                />
                {jsonErr && <p className="text-xs text-[#e59287]">{jsonErr}</p>}
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-[#8d806c]">
                    Exposed methods: getWorldSummary, queryRegion, listFlagged, analyzeFronts, flyTo,
                    propose, dispatch
                  </span>
                  <button
                    type="button"
                    onClick={runCustomJson}
                    className="bg-[#c99f57] px-3.5 py-1.5 text-xs font-semibold text-[#141210] hover:bg-[#ddb874]"
                  >
                    Run Command
                  </button>
                </div>
              </div>

              {/* Recent Command Log */}
              {commandLog.length > 0 && (
                <div className="border-t border-[#c99f57]/18 pt-4 space-y-1.5">
                  <div className="text-xs font-semibold text-[#f3ead9]">Recent Command Bus Log</div>
                  <div className="max-h-32 overflow-y-auto divide-y divide-[#c99f57]/10 border border-[#c99f57]/15 bg-[#141210] font-mono-num text-[11px]">
                    {commandLog.slice(0, 12).map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between px-2.5 py-1.5">
                        <span className="truncate text-[#d5cab6]">{entry.summary}</span>
                        <span className="ml-2 shrink-0 text-[10px] text-[#8d806c]">
                          {entry.source} · {entry.timestamp}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
