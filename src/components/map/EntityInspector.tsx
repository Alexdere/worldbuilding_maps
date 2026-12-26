import React, { useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Copy,
  Crosshair,
  ExternalLink,
  GripHorizontal,
  Link2,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  FACTION_LABELS,
  IND_LABELS,
  isNonAlignedFaction,
  LOCAL_FORCE_POSTURES,
  REVIEW_STATUS_META,
  SERV_LABELS,
  UNIT_TYPE_LABELS,
} from '../../data/seedWorld';
import { useFloatingWindow } from '../../hooks/useFloatingWindow';
import { FloatingWindowHandles } from '../ui/FloatingWindowHandles';
import { getEntityEdges, RELATION_META, resolveEntityLabel } from '../../engine/graph';
import { findEntityLineage } from '../../engine/identity';
import {
  evaluateLocalPlanReadiness,
  LOCAL_TEMPLATE_META,
  templateForNodeCategory,
} from '../../engine/localPlans';
import {
  computeGroupSummary,
  computeNodeMetrics,
  DEFAULT_GROWTH_CONFIG,
  formatPopulationK,
} from '../../engine/math';
import { analyzeCoupledFront } from '../../engine/topology';
import type {
  AgeEra,
  CoupledFront,
  EntityGroup,
  FactionId,
  GraphEdge,
  GroupKind,
  LocalForcePosture,
  LocalPlan,
  LocalPlanTemplateId,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  NodeCategory,
  RelationType,
  ReviewMeta,
  ReviewStatus,
  SelectionTarget,
  UnitType,
} from '../../types/world';
import { formatCoord, polylineKm } from '../../utils/geo';

interface EntityInspectorProps {
  age: AgeEra;
  allAges?: AgeEra[];
  localPlans?: Record<string, LocalPlan>;
  selection: SelectionTarget;
  onClose: () => void;
  onSelect: (sel: SelectionTarget) => void;
  onUpdateUnit: (id: string, patch: Partial<MilitaryUnit>, record?: boolean) => void;
  onDeleteUnit: (id: string) => void;
  onDuplicateUnit: (u: MilitaryUnit) => void;
  onSaveUnitToCatalog: (u: MilitaryUnit) => void;
  onUpdateNode: (id: string, patch: Partial<MapNode>, record?: boolean) => void;
  onDeleteNode: (id: string) => void;
  onSaveNodeToCatalog: (n: MapNode) => void;
  onUpdateLine: (id: string, patch: Partial<MapLine>, record?: boolean) => void;
  onDeleteLine: (id: string) => void;
  onUpdateZone: (id: string, patch: Partial<MapZone>, record?: boolean) => void;
  onDeleteZone: (id: string) => void;
  onUpdateGroup: (id: string, patch: Partial<EntityGroup>, record?: boolean) => void;
  onDeleteGroup: (id: string) => void;
  onUpdateEdge: (id: string, patch: Partial<GraphEdge>, record?: boolean) => void;
  onDeleteEdge: (id: string) => void;
  onUpdateCoupledFront: (id: string, patch: Partial<CoupledFront>, record?: boolean) => void;
  onDeleteCoupledFront: (id: string) => void;
  onOpenLocalPlan: (planId: string) => void;
  onCreateLocalPlan: (
    nodeId: string,
    name: string,
    category?: NodeCategory,
    templateId?: LocalPlanTemplateId
  ) => void;
  onOpenGrowthTuner: () => void;
  onFlyTo: (lon: number, lat: number, zoom: number) => void;
  onSwitchAge?: (ageId: string) => void;
  onPropagateAcrossAges?: (kind: 'node' | 'unit', entityId: string) => void;
  onOpenCanonWorkbench?: (tab?: 'dedupe' | 'graph' | 'diff' | 'lint') => void;
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';
const labelCls = 'block text-[11px] font-medium text-[#5f6367] mb-1';

const REVIEW_OPTIONS: ReviewStatus[] = ['canon', 'unsure', 'out_of_place', 'rework'];
const LOCAL_PLAN_CATEGORIES = new Set<NodeCategory>([
  'fort',
  'base',
  'airfield',
  'depot',
  'place',
  'industry',
  'oil',
  'crossing',
  'site',
  'mine',
]);
const QUICK_PLAN_TEMPLATES: Array<{ id: LocalPlanTemplateId; short: string }> = [
  { id: 'fob', short: 'FOB' },
  { id: 'inland_fort', short: 'Fortress' },
  { id: 'port', short: 'Port' },
  { id: 'airfield', short: 'Airfield' },
  { id: 'coastal_fort', short: 'Coastal' },
  { id: 'blank', short: 'Blank' },
];

export const EntityInspector: React.FC<EntityInspectorProps> = ({
  age,
  allAges,
  localPlans,
  selection,
  onClose,
  onSelect,
  onUpdateUnit,
  onDeleteUnit,
  onDuplicateUnit,
  onSaveUnitToCatalog,
  onUpdateNode,
  onDeleteNode,
  onSaveNodeToCatalog,
  onUpdateLine,
  onDeleteLine,
  onUpdateZone,
  onDeleteZone,
  onUpdateGroup,
  onDeleteGroup,
  onUpdateEdge,
  onDeleteEdge,
  onUpdateCoupledFront,
  onDeleteCoupledFront,
  onOpenLocalPlan,
  onCreateLocalPlan,
  onOpenGrowthTuner,
  onFlyTo,
  onSwitchAge,
  onPropagateAcrossAges,
  onOpenCanonWorkbench,
}) => {
  const [inspectorTab, setInspectorTab] = useState<'details' | 'engine' | 'review'>('details');

  const win = useFloatingWindow({
    id: 'entity-inspector',
    defaultAnchor: 'top-right',
    defaultWidth: 320,
    defaultHeight: 'fill',
    minWidth: 276,
    maxWidth: 640,
    minHeight: 240,
    topOffset: 64,
    bottomOffset: 16,
    rightOffset: 12,
    baseZIndex: 28,
  });

  if (!selection) return null;

  const unit = selection.kind === 'unit' ? age.units.find((u) => u.id === selection.id) : null;
  const node = selection.kind === 'node' ? age.nodes.find((n) => n.id === selection.id) : null;
  const line = selection.kind === 'line' ? age.lines.find((l) => l.id === selection.id) : null;
  const zone = selection.kind === 'zone' ? age.zones.find((z) => z.id === selection.id) : null;
  const group =
    selection.kind === 'group' ? (age.groups || []).find((g) => g.id === selection.id) : null;
  const edge =
    selection.kind === 'edge' ? (age.edges || []).find((e) => e.id === selection.id) : null;
  const coupledFront =
    selection.kind === 'coupledFront'
      ? (age.coupledFronts || []).find((cf) => cf.id === selection.id)
      : null;

  const activeEntity: ReviewMeta | null =
    unit || node || line || zone || group || edge || coupledFront || null;
  if (!activeEntity) return null;

  const currentStatus: ReviewStatus = activeEntity.reviewStatus || 'canon';

  const patchReview = (patch: Partial<ReviewMeta>) => {
    if (unit) onUpdateUnit(unit.id, patch, true);
    else if (node) onUpdateNode(node.id, patch, true);
    else if (line) onUpdateLine(line.id, patch, true);
    else if (zone) onUpdateZone(zone.id, patch, true);
    else if (group) onUpdateGroup(group.id, patch, true);
    else if (edge) onUpdateEdge(edge.id, patch, true);
    else if (coupledFront) onUpdateCoupledFront(coupledFront.id, patch, true);
  };

  const graphEdgesForSelection =
    unit || node || group || zone
      ? getEntityEdges(
          age,
          unit ? 'unit' : node ? 'node' : group ? 'group' : 'zone',
          (unit || node || group || zone)!.id
        )
      : { incoming: [], outgoing: [] };

  const nodeMetrics = node
    ? computeNodeMetrics(node, age.meta.year, age.growth || DEFAULT_GROWTH_CONFIG)
    : null;

  const nodePlanReadiness =
    node?.localPlanId && localPlans?.[node.localPlanId]
      ? evaluateLocalPlanReadiness(localPlans[node.localPlanId])
      : null;

  const lineageHits =
    allAges && allAges.length > 1
      ? node
        ? findEntityLineage(allAges, 'node', node)
        : unit
          ? findEntityLineage(allAges, 'unit', unit)
          : group
            ? findEntityLineage(allAges, 'group', group)
            : []
      : [];

  const groupSummary = group ? computeGroupSummary(group, age) : null;
  const frontAnalysis = coupledFront
    ? analyzeCoupledFront(coupledFront, age.nodes, age.units)
    : null;

  return (
    <aside
      {...win.focusProps}
      style={win.containerStyle}
      className="glass-panel dark-adapt-ui flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl text-[#2c2f33] shadow-xl"
    >
      <FloatingWindowHandles onResizeStart={win.startResize} disabled={win.minimized} />
      {/* Draggable Header */}
      <div
        {...win.dragHandleProps}
        title="Drag to move · Double-click to reset position"
        className="flex items-start justify-between border-b border-[#2c2f33]/10 px-4 py-3 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="min-w-0 pr-2">
          <div className="flex items-center gap-1.5 text-[11px] text-[#8c7042] capitalize">
            <span>
              {unit
                ? `NATO Unit · ${FACTION_LABELS[unit.side] || unit.side}`
                : node
                  ? `Map Node · ${node.category}`
                  : line
                    ? `Corridor / Line · ${line.category}`
                    : zone
                      ? `Area / Zone · ${zone.category}`
                      : group
                        ? `Group · ${group.kind}`
                        : coupledFront
                          ? 'Coupled Front (Shared Arc)'
                          : `Relational Link · ${edge?.relation}`}
            </span>
          </div>
          <h3 className="font-display text-base font-semibold text-[#272a2e] truncate">
            {unit?.label ||
              node?.name ||
              line?.label ||
              zone?.label ||
              group?.name ||
              coupledFront?.name ||
              edge?.label ||
              'Relational Link'}
          </h3>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <GripHorizontal className="h-3.5 w-3.5 mr-0.5 text-[#7b7f82] opacity-60" />
          {win.isCustomized && (
            <button
              type="button"
              onClick={win.resetWindow}
              className="rounded-lg p-1 text-[#5f6367] hover:bg-black/6 hover:text-[#2c2f33]"
              title="Reset position & size"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={win.toggleMinimized}
            className="rounded-lg p-1 text-[#5f6367] hover:bg-black/6 hover:text-[#2c2f33]"
            title={win.minimized ? 'Restore Inspector' : 'Minimize Inspector'}
          >
            {win.minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#5f6367] hover:bg-black/6 hover:text-[#2c2f33]"
            title="Close Inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!win.minimized && (
      <>
      {/* Progressive Disclosure 3-Tab Switcher */}
      <div className="grid grid-cols-3 border-b border-[#2c2f33]/10 bg-[#ece8df] px-2 pt-2">
        <button
          type="button"
          onClick={() => setInspectorTab('details')}
          className={`border-b-2 pb-2 text-[11px] font-medium transition-colors ${
            inspectorTab === 'details'
              ? 'border-[#8c7042] text-[#272a2e]'
              : 'border-transparent text-[#6c7074] hover:text-[#2c2f33]'
          }`}
        >
          Details
        </button>
        <button
          type="button"
          onClick={() => setInspectorTab('engine')}
          className={`border-b-2 pb-2 text-[11px] font-medium transition-colors ${
            inspectorTab === 'engine'
              ? 'border-[#8c7042] text-[#272a2e]'
              : 'border-transparent text-[#6c7074] hover:text-[#2c2f33]'
          }`}
        >
          Scale & Links
        </button>
        <button
          type="button"
          onClick={() => setInspectorTab('review')}
          className={`flex items-center justify-center gap-1 border-b-2 pb-2 text-[11px] font-medium transition-colors ${
            inspectorTab === 'review'
              ? 'border-[#8c7042] text-[#272a2e]'
              : 'border-transparent text-[#6c7074] hover:text-[#2c2f33]'
          }`}
        >
          {currentStatus !== 'canon' && (
            <AlertCircle
              className="h-3 w-3"
              style={{ color: REVIEW_STATUS_META[currentStatus].color }}
            />
          )}
          <span>Review</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {inspectorTab === 'engine' ? (
          <div className="space-y-4">
            {/* Parametric Age Scaling for Nodes */}
            {node && nodeMetrics && (
              <div className="border border-[#2c2f33]/12 bg-[#fbf9f4] p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#272a2e]">
                    Age Growth Scaling
                  </span>
                  <button
                    type="button"
                    onClick={onOpenGrowthTuner}
                    className="text-[10px] text-[#8c7042] hover:underline"
                  >
                    Tune Age Formula
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="border border-[#2c2f33]/10 bg-[#f4f1ea] p-2">
                    <div className="text-[10px] text-[#6c7074]">Effective Pop (Y{age.meta.year})</div>
                    <div className="font-mono-num text-sm font-semibold text-[#7b6137]">
                      {formatPopulationK(nodeMetrics.effectivePop)}
                    </div>
                  </div>
                  <div className="border border-[#2c2f33]/10 bg-[#f4f1ea] p-2">
                    <div className="text-[10px] text-[#6c7074]">Combined Factor</div>
                    <div className="font-mono-num text-sm font-semibold text-[#2c2f33]">
                      ×{nodeMetrics.combinedFactor.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Base Pop (k)</label>
                    <input
                      type="number"
                      className={`${inputCls} font-mono-num`}
                      value={node.basePop ?? ''}
                      placeholder="e.g. 250"
                      onChange={(e) =>
                        onUpdateNode(node.id, {
                          basePop: e.target.value ? Number(e.target.value) : undefined,
                          anchorYear: node.anchorYear ?? age.meta.year,
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Local Mod (×)</label>
                    <input
                      type="number"
                      step="0.05"
                      className={`${inputCls} font-mono-num`}
                      value={node.localMod ?? 1}
                      onChange={(e) =>
                        onUpdateNode(node.id, { localMod: Number(e.target.value) || 1 })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Base Output</label>
                    <input
                      type="number"
                      className={`${inputCls} font-mono-num`}
                      value={node.baseOutput ?? ''}
                      placeholder="optional"
                      onChange={(e) =>
                        onUpdateNode(node.id, {
                          baseOutput: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Pin Pop Override (k)</label>
                    <input
                      type="number"
                      className={`${inputCls} font-mono-num`}
                      value={node.popOverride ?? ''}
                      placeholder="auto"
                      onChange={(e) =>
                        onUpdateNode(node.id, {
                          popOverride: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Relational Graph Links for Selected Entity */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#272a2e]">
                Connected Graph Links (
                {graphEdgesForSelection.incoming.length + graphEdgesForSelection.outgoing.length})
              </div>
              {graphEdgesForSelection.incoming.length + graphEdgesForSelection.outgoing.length ===
              0 ? (
                <p className="border border-[#2c2f33]/8 bg-[#fbf9f4] p-2.5 text-[11px] text-[#6c7074]">
                  No links yet. Pick the <strong>Link</strong> tool on the bottom dock to connect
                  supply depots, HQs, units, and cities directly on the map.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {[...graphEdgesForSelection.outgoing, ...graphEdgesForSelection.incoming].map(
                    (ed) => {
                      const meta = RELATION_META[ed.relation] || RELATION_META.supplies;
                      return (
                        <div
                          key={ed.id}
                          className="flex items-center justify-between gap-2 border border-[#8c7042]/16 bg-[#fbf9f4] px-2.5 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelect({ kind: 'edge', id: ed.id })}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="text-[10px] font-semibold" style={{ color: meta.color }}>
                              {meta.label}
                            </div>
                            <div className="truncate text-[11px] text-[#2c2f33]">
                              {resolveEntityLabel(age, ed.fromKind, ed.fromId)} →{' '}
                              {resolveEntityLabel(age, ed.toKind, ed.toId)}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEdge(ed.id)}
                            className="p-1 text-[#6c7074] hover:text-[#9c493e]"
                            title="Remove link"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    }
                  )}
                </div>
              )}
              {onOpenCanonWorkbench && (
                <button
                  type="button"
                  onClick={() => onOpenCanonWorkbench('graph')}
                  className="w-full rounded-xl border border-[#8c7042]/28 bg-[#fbf9f4] px-2.5 py-1.5 text-[11px] font-medium text-[#6e542a] hover:bg-[#f2ebdc] transition-colors"
                >
                  Open Graph &amp; Choke-Point Workbench
                </button>
              )}
            </div>

            {/* Cross-Age Canonical Identity & Lineage */}
            {(node || unit || group) && (
              <div className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#272a2e]">
                    Cross-Age Lineage ({lineageHits.length || 1} Era{lineageHits.length === 1 ? '' : 's'})
                  </span>
                  {activeEntity.canonicalId && (
                    <span className="font-mono-num truncate max-w-[130px] text-[9.5px] text-[#7b6137]" title={activeEntity.canonicalId}>
                      {activeEntity.canonicalId}
                    </span>
                  )}
                </div>
                {activeEntity.aliases && activeEntity.aliases.length > 0 && (
                  <div className="text-[10.5px] text-[#5f6367]">
                    Aliases: <span className="font-medium text-[#2c2f33]">{activeEntity.aliases.join(', ')}</span>
                  </div>
                )}
                {lineageHits.length > 1 ? (
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                    {lineageHits.map((hit) => {
                      const isCurrent = hit.ageId === age.id;
                      return (
                        <button
                          key={`${hit.ageId}-${hit.entityId}`}
                          type="button"
                          onClick={() => {
                            if (!isCurrent && onSwitchAge) onSwitchAge(hit.ageId);
                            onFlyTo(hit.lon, hit.lat, 8);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11px] transition-colors ${
                            isCurrent
                              ? 'bg-[#8c7042]/16 font-semibold text-[#4e3b1c]'
                              : 'bg-[#f4f1ea] text-[#3a3e42] hover:bg-[#eae3d4]'
                          }`}
                        >
                          <span className="truncate">
                            <span className="font-mono-num text-[10px] mr-1.5 text-[#7b6137]">Y{hit.year}</span>
                            {hit.name}
                          </span>
                          <span className="text-[9.5px] uppercase text-[#6c7074] shrink-0 ml-1">
                            {isCurrent ? 'Current' : hit.matchConfidence}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[10.5px] text-[#6c7074]">
                    Only detected in this Age so far.
                  </p>
                )}
                {(node || unit) && onPropagateAcrossAges && lineageHits.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      onPropagateAcrossAges(node ? 'node' : 'unit', (node || unit)!.id)
                    }
                    className="w-full rounded-lg bg-[#2c2f33] px-2.5 py-1.5 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#3d4147] transition-colors"
                  >
                    Propagate Edits to Other Ages
                  </button>
                )}
              </div>
            )}
          </div>
        ) : inspectorTab === 'review' ? (
          <div className="space-y-4">
            {/* Canon / Uncertainty Status */}
            <div>
              <label className={labelCls}>Canon & Verification Status</label>
              <div className="space-y-1.5">
                {REVIEW_OPTIONS.map((st) => {
                  const meta = REVIEW_STATUS_META[st];
                  const active = currentStatus === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        patchReview({
                          reviewStatus: st,
                          reviewBy: st === 'canon' ? undefined : activeEntity.reviewBy || 'user',
                        })
                      }
                      className={`flex w-full items-center justify-between border px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-[#8c7042] bg-[#ebe7dd] text-[#272a2e]'
                          : 'border-[#2c2f33]/10 bg-[#fbf9f4] text-[#5f6367] hover:border-[#2c2f33]/16'
                      }`}
                    >
                      <span className="font-medium">{meta.label}</span>
                      <span
                        className="h-2.5 w-2.5 shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {currentStatus !== 'canon' && (
              <>
                <div>
                  <label className={labelCls}>Flagged By</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'user', label: 'My Note' },
                        { id: 'co-author', label: 'Co-Author / Check' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchReview({ reviewBy: opt.id })}
                        className={`border py-1.5 text-xs font-medium ${
                          (activeEntity.reviewBy || 'user') === opt.id
                            ? 'border-[#8c7042] bg-[#ebe7dd] text-[#7b6137]'
                            : 'border-[#2c2f33]/10 bg-[#fbf9f4] text-[#6c7074]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Why is this flagged?</label>
                  <textarea
                    rows={4}
                    value={activeEntity.reviewNote || ''}
                    onChange={(e) => patchReview({ reviewNote: e.target.value })}
                    placeholder="e.g. Might be 20 km too far east, or shouldn't exist yet in this Age..."
                    className={inputCls}
                  />
                </div>
              </>
            )}

            {/* Persistence across Ages */}
            <div className="border-t border-[#2c2f33]/10 pt-4 space-y-2">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[#272a2e]">Persists Across Ages</div>
                  <p className="mt-0.5 text-[11px] text-[#6c7074] leading-relaxed">
                    Carry this item over automatically when creating a new future or past Age tab.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(activeEntity.persistent)}
                  onChange={(e) => patchReview({ persistent: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#c99f57]"
                />
              </label>
            </div>

            {/* Save as reusable template in World Catalog */}
            {(unit || node) && (
              <div className="border-t border-[#2c2f33]/10 pt-4 space-y-2">
                <div className="text-xs font-medium text-[#272a2e]">World Entity Catalog</div>
                <p className="text-[11px] text-[#6c7074] leading-relaxed">
                  Save this {unit ? 'unit' : 'node'} as a reusable blueprint so you can search,
                  drag, or stamp multiple copies in any Age.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (unit) onSaveUnitToCatalog(unit);
                    else if (node) onSaveNodeToCatalog(node);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 border border-[#2c2f33]/18 bg-[#ebe7dd] py-2 text-xs font-medium text-[#7b6137] hover:bg-[#e5e0d4] transition-colors"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save Blueprint to Catalog
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Quick status banner if flagged */}
            {currentStatus !== 'canon' && (
              <button
                type="button"
                onClick={() => setInspectorTab('review')}
                className="flex w-full items-center justify-between border border-[#e5a84b]/40 bg-[#e5a84b]/10 px-3 py-2 text-left text-xs"
              >
                <span className="font-medium" style={{ color: REVIEW_STATUS_META[currentStatus].color }}>
                  {REVIEW_STATUS_META[currentStatus].label}
                </span>
                <span className="text-[11px] font-medium text-[#7b6137] underline">Edit flag</span>
              </button>
            )}

            {/* UNIT EDITOR */}
            {unit && (
              <>
                <div>
                  <label className={labelCls}>Designation</label>
                  <input
                    className={inputCls}
                    value={unit.label}
                    onChange={(e) => onUpdateUnit(unit.id, { label: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Faction</label>
                    <select
                      className={inputCls}
                      value={unit.side}
                      onChange={(e) =>
                        onUpdateUnit(unit.id, { side: e.target.value as FactionId }, true)
                      }
                    >
                      {Object.entries(FACTION_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Branch / Symbol</label>
                    <select
                      className={inputCls}
                      value={unit.type}
                      onChange={(e) =>
                        onUpdateUnit(unit.id, { type: e.target.value as UnitType }, true)
                      }
                    >
                      {Object.entries(UNIT_TYPE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Echelon</label>
                    <input
                      className={`${inputCls} font-mono-num`}
                      placeholder="XXX, XX, X, III..."
                      value={unit.echelon}
                      onChange={(e) => onUpdateUnit(unit.id, { echelon: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Strength / Size</label>
                    <input
                      className={inputCls}
                      placeholder="e.g. 14,000 · 3 bns"
                      value={unit.strength || ''}
                      onChange={(e) => onUpdateUnit(unit.id, { strength: e.target.value })}
                    />
                  </div>
                </div>

                {(isNonAlignedFaction(unit.side) ||
                  unit.type === 'tribe' ||
                  unit.type === 'guerrilla' ||
                  unit.type === 'pirate' ||
                  unit.type === 'gang' ||
                  unit.posture ||
                  unit.affiliation) && (
                  <div className="rounded-xl border border-dashed border-[#7c5c3e]/35 bg-[#f6efe2]/75 p-2.5 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6e5235]">
                      Local / Non-Aligned Force
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      <div>
                        <label className={labelCls}>Posture / Behavior</label>
                        <select
                          className={inputCls}
                          value={unit.posture || 'neutral'}
                          onChange={(e) =>
                            onUpdateUnit(
                              unit.id,
                              { posture: e.target.value as LocalForcePosture },
                              true
                            )
                          }
                        >
                          {Object.entries(LOCAL_FORCE_POSTURES).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Patron / Leaning (optional)</label>
                        <input
                          className={inputCls}
                          placeholder="e.g. No patron, sells fuel to both sides"
                          value={unit.affiliation || ''}
                          onChange={(e) => onUpdateUnit(unit.id, { affiliation: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="border-t border-[#2c2f33]/10 pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[11px] font-medium text-[#5f6367]">
                      Operational Range Ring (km)
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[#4a4f54] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(unit.showRing)}
                        onChange={(e) =>
                          onUpdateUnit(unit.id, { showRing: e.target.checked }, true)
                        }
                        className="accent-[#c99f57]"
                      />
                      Show
                    </label>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    className={`${inputCls} font-mono-num`}
                    value={unit.rangeKm || 0}
                    onChange={(e) =>
                      onUpdateUnit(unit.id, { rangeKm: Number(e.target.value) || 0, showRing: true })
                    }
                  />
                  <div className="mt-1.5 flex gap-1">
                    {[30, 80, 150, 300].map((km) => (
                      <button
                        key={km}
                        type="button"
                        onClick={() => onUpdateUnit(unit.id, { rangeKm: km, showRing: true }, true)}
                        className="flex-1 border border-[#2c2f33]/12 bg-[#fbf9f4] py-1 text-[11px] font-mono-num text-[#5f6367] hover:border-[#8c7042]/50 hover:bg-[#ebe7dd] hover:text-[#232629] transition-colors"
                      >
                        {km}km
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between border-t border-[#2c2f33]/10 pt-3 text-xs text-[#4a4f54] cursor-pointer">
                  <span>Mark as Draft Order (Ghost Counter)</span>
                  <input
                    type="checkbox"
                    checked={Boolean(unit.isDraft)}
                    onChange={(e) => onUpdateUnit(unit.id, { isDraft: e.target.checked }, true)}
                    className="accent-[#c99f57]"
                  />
                </label>

                <div>
                  <label className={labelCls}>Operational Notes</label>
                  <textarea
                    rows={4}
                    className={inputCls}
                    value={unit.notes || ''}
                    onChange={(e) => onUpdateUnit(unit.id, { notes: e.target.value })}
                    placeholder="Orders, supply state, morale, readiness..."
                  />
                </div>

                <div className="text-[11px] font-mono-num text-[#6c7074]">
                  {formatCoord(unit.lon, unit.lat)} · Drag on chart to move
                </div>
              </>
            )}

            {/* UNIVERSAL NODE EDITOR */}
            {node && (
              <>
                {LOCAL_PLAN_CATEGORIES.has(node.category) && (() => {
                  const defaultTemplate = templateForNodeCategory(node.category);
                  const defaultLabel = LOCAL_TEMPLATE_META[defaultTemplate].label;
                  return (
                    <div className="rounded-xl border border-[#2c2f33]/14 bg-[#ebe7dd] p-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold text-[#5c4724]">
                          Local Plan Studio
                        </span>
                        <span className="text-[10px] font-medium uppercase tracking-wide text-[#6b655a]">
                          Metre-scale
                        </span>
                      </div>
                      <p className="text-[11px] text-[#565a5e] mb-2.5 leading-relaxed">
                        {node.localPlanId
                          ? 'Open this site blueprint to edit buildings, walls, piers, runways, firing arcs, and terrain.'
                          : `Sketch a detailed FOB, fortress, port, airfield, or custom layout. Default starter: ${defaultLabel}.`}
                      </p>
                      {node.localPlanId ? (
                        <div className="space-y-2">
                          {nodePlanReadiness && (
                            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#8c7042]/22 bg-[#fbf9f4] p-2 text-center">
                              <div>
                                <div className="text-[9.5px] text-[#6c7074]">Grade</div>
                                <div className="font-mono-num text-xs font-bold text-[#7b6137]">
                                  {nodePlanReadiness.grade} · {nodePlanReadiness.defenseMultiplier.toFixed(2)}×
                                </div>
                              </div>
                              <div>
                                <div className="text-[9.5px] text-[#6c7074]">Supply</div>
                                <div className="font-mono-num text-xs font-semibold text-[#2d6d54]">
                                  +{nodePlanReadiness.supplyRadiusBonusKm}km
                                </div>
                              </div>
                              <div>
                                <div className="text-[9.5px] text-[#6c7074]">Recon</div>
                                <div className="font-mono-num text-xs font-semibold text-[#315d82]">
                                  {nodePlanReadiness.reconRadiusKm}km
                                </div>
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenLocalPlan(node.localPlanId!)}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2c2f33] px-3 py-2 text-xs font-semibold text-[#fbf9f4] hover:bg-[#3c4045] transition-colors"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Open Local Plan Studio
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() =>
                              onCreateLocalPlan(node.id, node.name, node.category, defaultTemplate)
                            }
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2c2f33] px-3 py-2 text-xs font-semibold text-[#fbf9f4] hover:bg-[#3c4045] transition-colors"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Create Plan ({QUICK_PLAN_TEMPLATES.find((t) => t.id === defaultTemplate)?.short || 'Starter'})
                          </button>
                          <div className="grid grid-cols-3 gap-1">
                            {QUICK_PLAN_TEMPLATES.map((tpl) => (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() =>
                                  onCreateLocalPlan(node.id, node.name, node.category, tpl.id)
                                }
                                title={`Start with ${LOCAL_TEMPLATE_META[tpl.id].label}`}
                                className={`rounded-md border px-1.5 py-1 text-[10px] font-medium transition-colors ${
                                  tpl.id === defaultTemplate
                                    ? 'border-[#8c7042]/60 bg-[#f6f1e6] text-[#4e3b1c] hover:bg-[#efe7d4]'
                                    : 'border-[#2c2f33]/15 bg-[#fbf9f4] text-[#45494e] hover:bg-[#f2ede2]'
                                }`}
                              >
                                {tpl.short}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div>
                  <label className={labelCls}>Name</label>
                  <input
                    className={inputCls}
                    value={node.name}
                    onChange={(e) => onUpdateNode(node.id, { name: e.target.value })}
                  />
                </div>

                {node.category === 'story' && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className={labelCls}>Story / Arc Title</label>
                      <input
                        className={inputCls}
                        value={node.storyTitle || ''}
                        onChange={(e) => onUpdateNode(node.id, { storyTitle: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Year</label>
                      <input
                        className={`${inputCls} font-mono-num`}
                        value={node.year || ''}
                        onChange={(e) => onUpdateNode(node.id, { year: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                {(node.category === 'industry' ||
                  node.category === 'depot' ||
                  node.category === 'oil') && (
                  <div>
                    <label className={labelCls}>Subtype / Classification</label>
                    {node.category === 'industry' ? (
                      <select
                        className={inputCls}
                        value={node.subtype || 'iron'}
                        onChange={(e) => onUpdateNode(node.id, { subtype: e.target.value }, true)}
                      >
                        {Object.entries(IND_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    ) : node.category === 'depot' ? (
                      <select
                        className={inputCls}
                        value={node.subtype || 'depot'}
                        onChange={(e) => onUpdateNode(node.id, { subtype: e.target.value }, true)}
                      >
                        {Object.entries(SERV_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        className={inputCls}
                        value={node.subtype || 'main'}
                        onChange={(e) => onUpdateNode(node.id, { subtype: e.target.value }, true)}
                      >
                        <option value="main">Main Oilfield</option>
                        <option value="trickle">Minor / Trickle Field</option>
                        <option value="secure">Secure Reserve</option>
                        <option value="combine">Integrated Combine</option>
                        <option value="inter">Topping Plant / Port Refinery</option>
                      </select>
                    )}
                  </div>
                )}

                {(node.category === 'airfield' || node.category === 'depot') && (
                  <div>
                    <label className={labelCls}>Reach Radius (km)</label>
                    <input
                      type="number"
                      className={`${inputCls} font-mono-num`}
                      value={node.radiusKm || 100}
                      onChange={(e) =>
                        onUpdateNode(node.id, { radiusKm: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                )}

                {node.category === 'place' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className={labelCls}>Cartographic Tier</label>
                      <select
                        className={inputCls}
                        value={node.tier ?? 2}
                        onChange={(e) =>
                          onUpdateNode(node.id, { tier: Number(e.target.value) }, true)
                        }
                      >
                        <option value={0}>0 · Major Capital</option>
                        <option value={1}>1 · Regional Hub</option>
                        <option value={2}>2 · Town / Port</option>
                        <option value={3}>3 · Minor Point</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="flex items-center gap-2 text-xs text-[#4a4f54] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(node.pinned)}
                          onChange={(e) =>
                            onUpdateNode(node.id, { pinned: e.target.checked }, true)
                          }
                          className="accent-[#c99f57]"
                        />
                        Always Show Label
                      </label>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Longitude</label>
                    <input
                      type="number"
                      step="0.01"
                      className={`${inputCls} font-mono-num`}
                      value={Number(node.lon.toFixed(3))}
                      onChange={(e) => onUpdateNode(node.id, { lon: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Latitude</label>
                    <input
                      type="number"
                      step="0.01"
                      className={`${inputCls} font-mono-num`}
                      value={Number(node.lat.toFixed(3))}
                      onChange={(e) => onUpdateNode(node.id, { lat: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Worldbuilding & Tactical Notes</label>
                  <textarea
                    rows={5}
                    className={inputCls}
                    value={node.notes || ''}
                    onChange={(e) => onUpdateNode(node.id, { notes: e.target.value })}
                    placeholder="Garrison, infrastructure, lore details..."
                  />
                </div>
              </>
            )}

            {/* LINE EDITOR */}
            {line && (
              <>
                <div>
                  <label className={labelCls}>Label</label>
                  <input
                    className={inputCls}
                    value={line.label}
                    onChange={(e) => onUpdateLine(line.id, { label: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelCls}>Faction / Color</label>
                    <select
                      className={inputCls}
                      value={line.side || 'compact'}
                      onChange={(e) =>
                        onUpdateLine(line.id, { side: e.target.value as FactionId }, true)
                      }
                    >
                      {Object.entries(FACTION_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Length</label>
                    <div className="border border-[#2c2f33]/10 bg-[#fbf9f4] px-2.5 py-1.5 text-xs font-mono-num text-[#7b6137]">
                      {Math.round(polylineKm(line.pts)).toLocaleString()} km · {line.pts.length} pts
                    </div>
                  </div>
                </div>

                {line.category === 'cargo' && (
                  <div>
                    <label className={labelCls}>Cadence / Volume</label>
                    <input
                      className={inputCls}
                      value={line.cadence || ''}
                      onChange={(e) => onUpdateLine(line.id, { cadence: e.target.value })}
                    />
                  </div>
                )}

                <div>
                  <label className={labelCls}>Notes</label>
                  <textarea
                    rows={4}
                    className={inputCls}
                    value={line.notes || ''}
                    onChange={(e) => onUpdateLine(line.id, { notes: e.target.value })}
                  />
                </div>

                <p className="text-[11px] text-[#6c7074] leading-relaxed">
                  Drag any brass vertex handle on the chart to reshape. Click a midpoint dot to add
                  a vertex, or Alt-click a vertex to remove it.
                </p>
              </>
            )}

            {/* ZONE EDITOR */}
            {zone && (
              <>
                <div>
                  <label className={labelCls}>Zone Name</label>
                  <input
                    className={inputCls}
                    value={zone.label}
                    onChange={(e) => onUpdateZone(zone.id, { label: e.target.value })}
                  />
                </div>

                {zone.category === 'tier' && (
                  <div>
                    <label className={labelCls}>Control Tier</label>
                    <select
                      className={inputCls}
                      value={zone.subtype || 'outer'}
                      onChange={(e) => onUpdateZone(zone.id, { subtype: e.target.value }, true)}
                    >
                      <option value="full">Full Citizens</option>
                      <option value="inner">Inner Hinterland</option>
                      <option value="outer">Outer Hinterland</option>
                      <option value="prot">Protectorate</option>
                      <option value="theatre">Theatre Administration</option>
                      <option value="liminal">Liminal Fiat Zone</option>
                    </select>
                  </div>
                )}

                {zone.category === 'fourthZone' && (
                  <div>
                    <label className={labelCls}>Thinning Severity</label>
                    <select
                      className={inputCls}
                      value={zone.subtype || 'chronic'}
                      onChange={(e) => onUpdateZone(zone.id, { subtype: e.target.value }, true)}
                    >
                      <option value="acute">Acute Thinning</option>
                      <option value="chronic">Chronic</option>
                      <option value="dormant">Dormant</option>
                      <option value="rumor">Rumored</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className={labelCls}>Notes</label>
                  <textarea
                    rows={5}
                    className={inputCls}
                    value={zone.notes || ''}
                    onChange={(e) => onUpdateZone(zone.id, { notes: e.target.value })}
                  />
                </div>
              </>
            )}

            {/* HIERARCHICAL GROUP INSPECTOR */}
            {group && groupSummary && (
              <>
                <div>
                  <label className={labelCls}>Group / Formation Name</label>
                  <input
                    className={inputCls}
                    value={group.name}
                    onChange={(e) => onUpdateGroup(group.id, { name: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Hierarchy Kind</label>
                    <select
                      className={inputCls}
                      value={group.kind}
                      onChange={(e) =>
                        onUpdateGroup(group.id, { kind: e.target.value as GroupKind }, true)
                      }
                    >
                      <option value="formation">Military Formation</option>
                      <option value="district">Economic District</option>
                      <option value="theater">Theater Command</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Faction</label>
                    <select
                      className={inputCls}
                      value={group.side || 'compact'}
                      onChange={(e) =>
                        onUpdateGroup(group.id, { side: e.target.value as FactionId }, true)
                      }
                    >
                      {Object.entries(FACTION_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between border border-[#2c2f33]/12 bg-[#fbf9f4] px-3 py-2 text-xs">
                  <span>Collapse into High-Level Counter</span>
                  <input
                    type="checkbox"
                    checked={group.collapsed}
                    onChange={(e) =>
                      onUpdateGroup(group.id, { collapsed: e.target.checked }, true)
                    }
                    className="h-3.5 w-3.5 accent-[#c99f57]"
                  />
                </label>

                <div className="grid grid-cols-3 gap-2 text-center border border-[#2c2f33]/10 bg-[#fbf9f4] p-2.5">
                  <div>
                    <div className="text-[10px] text-[#6c7074]">Units</div>
                    <div className="font-mono-num text-sm font-semibold text-[#272a2e]">
                      {groupSummary.unitCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6c7074]">Est. Strength</div>
                    <div className="font-mono-num text-sm font-semibold text-[#7b6137]">
                      ~{groupSummary.totalStrengthK}k
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#6c7074]">Nodes Pop</div>
                    <div className="font-mono-num text-sm font-semibold text-[#272a2e]">
                      {formatPopulationK(groupSummary.totalPopK || null)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className={labelCls}>Members ({group.members.length})</div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-[#2c2f33]/8 border border-[#2c2f33]/10 bg-[#fbf9f4]">
                    {group.members.map((m) => (
                      <button
                        key={`${m.kind}-${m.id}`}
                        type="button"
                        onClick={() => onSelect({ kind: m.kind, id: m.id })}
                        className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-[#ebe7dd]"
                      >
                        <span className="truncate text-[#2c2f33]">
                          {resolveEntityLabel(age, m.kind, m.id)}
                        </span>
                        <span className="text-[10px] text-[#6c7074] capitalize">{m.kind}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Notes</label>
                  <textarea
                    rows={3}
                    className={inputCls}
                    value={group.notes || ''}
                    onChange={(e) => onUpdateGroup(group.id, { notes: e.target.value })}
                  />
                </div>
              </>
            )}

            {/* SHARED-ARC COUPLED FRONT INSPECTOR */}
            {coupledFront && frontAnalysis && (
              <>
                <div>
                  <label className={labelCls}>Front / Contested Border Name</label>
                  <input
                    className={inputCls}
                    value={coupledFront.name}
                    onChange={(e) => onUpdateCoupledFront(coupledFront.id, { name: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="border border-[#2c2f33]/10 bg-[#fbf9f4] p-2.5 space-y-1.5">
                    <div className="text-[10px] text-[#6c7074]">Left Sector</div>
                    <input
                      className={inputCls}
                      value={coupledFront.leftLabel}
                      onChange={(e) =>
                        onUpdateCoupledFront(coupledFront.id, { leftLabel: e.target.value })
                      }
                    />
                    <select
                      className={inputCls}
                      value={coupledFront.leftSide}
                      onChange={(e) =>
                        onUpdateCoupledFront(
                          coupledFront.id,
                          { leftSide: e.target.value as FactionId },
                          true
                        )
                      }
                    >
                      {Object.entries(FACTION_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <div className="font-mono-num text-[11px] text-[#7b6137]">
                      {frontAnalysis.leftAreaKm2.toLocaleString()} km² · {frontAnalysis.leftNodes.length} nodes
                    </div>
                  </div>

                  <div className="border border-[#2c2f33]/10 bg-[#fbf9f4] p-2.5 space-y-1.5">
                    <div className="text-[10px] text-[#6c7074]">Right Sector</div>
                    <input
                      className={inputCls}
                      value={coupledFront.rightLabel}
                      onChange={(e) =>
                        onUpdateCoupledFront(coupledFront.id, { rightLabel: e.target.value })
                      }
                    />
                    <select
                      className={inputCls}
                      value={coupledFront.rightSide}
                      onChange={(e) =>
                        onUpdateCoupledFront(
                          coupledFront.id,
                          { rightSide: e.target.value as FactionId },
                          true
                        )
                      }
                    >
                      {Object.entries(FACTION_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <div className="font-mono-num text-[11px] text-[#7b6137]">
                      {frontAnalysis.rightAreaKm2.toLocaleString()} km² · {frontAnalysis.rightNodes.length} nodes
                    </div>
                  </div>
                </div>

                <div className="border border-[#2c2f33]/10 bg-[#fbf9f4] px-3 py-2 text-[11px] text-[#5f6367] leading-relaxed">
                  Drag any gold knot on the seam to push one sector forward and pull the opposite
                  sector back in one action. Click a midpoint dot to add a vertex; Alt+Click to
                  remove.
                </div>

                <div>
                  <label className={labelCls}>Notes</label>
                  <textarea
                    rows={3}
                    className={inputCls}
                    value={coupledFront.notes || ''}
                    onChange={(e) =>
                      onUpdateCoupledFront(coupledFront.id, { notes: e.target.value })
                    }
                  />
                </div>
              </>
            )}

            {/* RELATIONAL GRAPH EDGE INSPECTOR */}
            {edge && (
              <>
                <div className="border border-[#2c2f33]/12 bg-[#fbf9f4] p-3 text-xs space-y-1">
                  <div className="text-[10px] text-[#6c7074]">Directed Relation</div>
                  <div className="flex items-center gap-1.5 font-medium text-[#272a2e]">
                    <Link2 className="h-3.5 w-3.5 text-[#58b88a]" />
                    <span>{resolveEntityLabel(age, edge.fromKind, edge.fromId)}</span>
                    <span className="text-[#8c7042]">→</span>
                    <span>{resolveEntityLabel(age, edge.toKind, edge.toId)}</span>
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Relation Type</label>
                  <select
                    className={inputCls}
                    value={edge.relation}
                    onChange={(e) =>
                      onUpdateEdge(edge.id, { relation: e.target.value as RelationType }, true)
                    }
                  >
                    {(Object.keys(RELATION_META) as RelationType[]).map((rel) => (
                      <option key={rel} value={rel}>
                        {RELATION_META[rel].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={labelCls}>Label</label>
                  <input
                    className={inputCls}
                    value={edge.label || ''}
                    placeholder="e.g. Primary Railhead Supply"
                    onChange={(e) => onUpdateEdge(edge.id, { label: e.target.value })}
                  />
                </div>

                <div>
                  <label className={labelCls}>Notes</label>
                  <textarea
                    rows={3}
                    className={inputCls}
                    value={edge.notes || ''}
                    onChange={(e) => onUpdateEdge(edge.id, { notes: e.target.value })}
                  />
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between border-t border-[#2c2f33]/10 px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          {(unit || node || (group && groupSummary?.centroid)) && (
            <button
              type="button"
              onClick={() => {
                if (unit) onFlyTo(unit.lon, unit.lat, 16);
                else if (node) onFlyTo(node.lon, node.lat, 16);
                else if (group && groupSummary?.centroid) {
                  onFlyTo(groupSummary.centroid[0], groupSummary.centroid[1], 10);
                }
              }}
              className="flex items-center gap-1 border border-[#2c2f33]/14 px-2.5 py-1.5 text-xs text-[#4a4f54] hover:bg-[#ebe7dd] hover:text-[#232629] transition-colors"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Focus
            </button>
          )}
          {unit && (
            <button
              type="button"
              onClick={() => onDuplicateUnit(unit)}
              className="flex items-center gap-1 border border-[#2c2f33]/14 px-2.5 py-1.5 text-xs text-[#4a4f54] hover:bg-[#ebe7dd] hover:text-[#232629] transition-colors"
            >
              <Copy className="h-3.5 w-3.5" />
              Clone
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (unit) onDeleteUnit(unit.id);
            else if (node) onDeleteNode(node.id);
            else if (line) onDeleteLine(line.id);
            else if (zone) onDeleteZone(zone.id);
            else if (group) onDeleteGroup(group.id);
            else if (edge) onDeleteEdge(edge.id);
            else if (coupledFront) onDeleteCoupledFront(coupledFront.id);
            onClose();
          }}
          className="flex items-center gap-1 border border-[#a83e32]/50 bg-[#a83e32]/15 px-2.5 py-1.5 text-xs font-medium text-[#9c493e] hover:bg-[#a83e32]/30"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {group ? 'Ungroup' : 'Delete'}
        </button>
      </div>
      </>
      )}
    </aside>
  );
};
