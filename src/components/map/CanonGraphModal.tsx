import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  GitBranch,
  GitCompare,
  GitMerge,
  Info,
  Layers,
  Link2,
  Network,
  Search,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import {
  analyzeGroupRelations,
  analyzeNetworkBottlenecks,
  analyzeRelationalGraph,
  analyzeSupplyNetwork,
  buildCommandHierarchy,
  RELATION_META,
  resolveEntityAnchor,
  type CommandTreeNode,
} from '../../engine/graph';
import {
  detectDuplicateClusters,
  diffAges,
  lintAgeCanon,
  type AgeDiffEntry,
  type CanonLintIssue,
  type DuplicateCluster,
} from '../../engine/identity';
import type {
  AgeEra,
  GraphEntityKind,
  LonLat,
  MapNode,
  MilitaryUnit,
  SelectionTarget,
  WorldState,
} from '../../types/world';

export type CanonGraphTab = 'dedupe' | 'graph' | 'diff' | 'lint';

export interface CanonGraphModalProps {
  open: boolean;
  initialTab?: CanonGraphTab;
  world: WorldState;
  activeAge: AgeEra;
  activeDiffPair?: { fromAgeId: string; toAgeId: string } | null;
  onClose: () => void;
  onFlyTo: (lon: number, lat: number, zoom: number, sel?: SelectionTarget) => void;
  onMergeCluster: (kind: 'node' | 'unit', primaryId: string, absorbedIds: string[]) => void;
  onLinkSamePlace: (primaryNodeId: string, stackedNodeIds: string[]) => void;
  onAutoWireGraph: () => void;
  onRepairIntegrity: () => void;
  onSetAgeDiff: (fromAgeId: string | null, toAgeId: string | null) => void;
  onHighlightPath?: (waypoints: LonLat[] | null, label?: string) => void;
  onHighlightChokepoints?: (ids: string[]) => void;
}

const REASON_META: Record<
  DuplicateCluster['reason'],
  { label: string; tone: string }
> = {
  exact_name_near: {
    label: 'Exact Name Match',
    tone: 'bg-[#9c493e]/14 text-[#8f382d] border-[#9c493e]/30 dark:bg-[#9c493e]/25 dark:text-[#f0a89f] dark:border-[#df9a91]/35',
  },
  co_located_same_category: {
    label: 'Same Category Co-Located',
    tone: 'bg-[#b87b2b]/14 text-[#7b5218] border-[#b87b2b]/30 dark:bg-[#b87b2b]/25 dark:text-[#eac17a] dark:border-[#eac17a]/35',
  },
  co_located_multi_role: {
    label: 'Multi-Role Site Stack',
    tone: 'bg-[#2f5b69]/14 text-[#224753] border-[#2f5b69]/30 dark:bg-[#2f5b69]/30 dark:text-[#9cc5d2] dark:border-[#8eb7c4]/35',
  },
};

const DIFF_STATUS_META: Record<
  AgeDiffEntry['status'],
  { label: string; symbol: string; pill: string; badge: string }
> = {
  added: {
    label: 'Added',
    symbol: '+',
    pill: 'border-[#3d7a59]/35 bg-[#3d7a59]/12 text-[#2b5e42] dark:bg-[#3d7a59]/24 dark:text-[#8fd4ab]',
    badge: 'bg-[#3d7a59]/16 text-[#2b5e42] dark:bg-[#3d7a59]/28 dark:text-[#9ce0b7]',
  },
  moved: {
    label: 'Moved',
    symbol: '~',
    pill: 'border-[#2f5b69]/35 bg-[#2f5b69]/12 text-[#224753] dark:bg-[#2f5b69]/28 dark:text-[#96c8d8]',
    badge: 'bg-[#2f5b69]/16 text-[#224753] dark:bg-[#2f5b69]/30 dark:text-[#9fd0e0]',
  },
  changed: {
    label: 'Changed',
    symbol: 'Δ',
    pill: 'border-[#a8742a]/35 bg-[#a8742a]/12 text-[#7a5219] dark:bg-[#a8742a]/24 dark:text-[#ecc47c]',
    badge: 'bg-[#a8742a]/16 text-[#7a5219] dark:bg-[#a8742a]/28 dark:text-[#f1cc88]',
  },
  removed: {
    label: 'Removed',
    symbol: '−',
    pill: 'border-[#9c493e]/35 bg-[#9c493e]/12 text-[#8a352b] dark:bg-[#9c493e]/24 dark:text-[#eea69d]',
    badge: 'bg-[#9c493e]/16 text-[#8a352b] dark:bg-[#9c493e]/28 dark:text-[#f3b0a8]',
  },
};

const LINT_CODE_LABELS: Record<CanonLintIssue['code'], string> = {
  duplicate_cluster: 'Duplicates',
  orphan_edge: 'Graph Integrity',
  unsure_review: 'Review Flags',
  missing_notes_major: 'Missing Notes',
  unsupplied_unit: 'Unsupplied Units',
  unlinked_formation: 'Unlinked Formations',
  isolated_node: 'Isolated Hubs',
};

function collectAllTreeKeys(nodes: CommandTreeNode[], out: Set<string> = new Set()): Set<string> {
  for (const n of nodes) {
    if (n.children.length > 0) {
      out.add(n.key);
      collectAllTreeKeys(n.children, out);
    }
  }
  return out;
}

function toSelectionTarget(kind: GraphEntityKind | 'edge', id: string): SelectionTarget {
  return { kind, id } as SelectionTarget;
}

export const CanonGraphModal: React.FC<CanonGraphModalProps> = ({
  open,
  initialTab = 'dedupe',
  world,
  activeAge,
  activeDiffPair = null,
  onClose,
  onFlyTo,
  onMergeCluster,
  onLinkSamePlace,
  onAutoWireGraph,
  onRepairIntegrity,
  onSetAgeDiff,
  onHighlightPath,
  onHighlightChokepoints,
}) => {
  const [tab, setTab] = useState<CanonGraphTab>(initialTab);
  const [selectedPrimaryByCluster, setSelectedPrimaryByCluster] = useState<Record<string, string>>({});
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [chokepointsHighlighted, setChokepointsHighlighted] = useState(false);

  // Command hierarchy expand state
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [treeInitializedForAge, setTreeInitializedForAge] = useState<string>('');

  // Cross-Age Diff selectors & filters
  const defaultDiffIds = useMemo(() => {
    if (activeDiffPair?.fromAgeId && activeDiffPair?.toAgeId) {
      return activeDiffPair;
    }
    const ages = world.ages || [];
    const activeIdx = ages.findIndex((a) => a.id === activeAge.id);
    if (ages.length >= 2) {
      const fromIdx = activeIdx > 0 ? activeIdx - 1 : 0;
      const toIdx = activeIdx > 0 ? activeIdx : 1;
      return { fromAgeId: ages[fromIdx].id, toAgeId: ages[toIdx].id };
    }
    return { fromAgeId: activeAge.id, toAgeId: activeAge.id };
  }, [activeDiffPair, world.ages, activeAge.id]);

  const [fromAgeId, setFromAgeId] = useState<string>(defaultDiffIds.fromAgeId);
  const [toAgeId, setToAgeId] = useState<string>(defaultDiffIds.toAgeId);
  const [diffStatusFilter, setDiffStatusFilter] = useState<'all' | AgeDiffEntry['status']>('all');
  const [diffKindFilter, setDiffKindFilter] = useState<'all' | AgeDiffEntry['kind']>('all');
  const [diffSearch, setDiffSearch] = useState('');

  // Lint filters
  const [lintSeverityFilter, setLintSeverityFilter] = useState<'all' | CanonLintIssue['severity']>('all');
  const [lintCodeFilter, setLintCodeFilter] = useState<'all' | CanonLintIssue['code']>('all');
  const [lintSearch, setLintSearch] = useState('');

  // Sync tab & default ages when opening modal
  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setStatusBanner(null);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    if (activeDiffPair?.fromAgeId && activeDiffPair?.toAgeId) {
      setFromAgeId(activeDiffPair.fromAgeId);
      setToAgeId(activeDiffPair.toAgeId);
      return;
    }
    const ids = new Set(world.ages.map((a) => a.id));
    if (!ids.has(fromAgeId) || !ids.has(toAgeId)) {
      setFromAgeId(defaultDiffIds.fromAgeId);
      setToAgeId(defaultDiffIds.toAgeId);
    }
  }, [open, activeDiffPair, world.ages, fromAgeId, toAgeId, defaultDiffIds]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Quick lookup maps for member richness info
  const nodeById = useMemo(
    () => new Map<string, MapNode>((activeAge.nodes || []).map((n) => [n.id, n])),
    [activeAge.nodes]
  );
  const unitById = useMemo(
    () => new Map<string, MilitaryUnit>((activeAge.units || []).map((u) => [u.id, u])),
    [activeAge.units]
  );
  const edgeCountByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of activeAge.edges || []) {
      const fk = `${e.fromKind}:${e.fromId}`;
      const tk = `${e.toKind}:${e.toId}`;
      map.set(fk, (map.get(fk) || 0) + 1);
      map.set(tk, (map.get(tk) || 0) + 1);
    }
    return map;
  }, [activeAge.edges]);

  // ── Engine Computations (short-circuited when closed) ─────────────────────
  const clusters = useMemo(
    () => (open ? detectDuplicateClusters(activeAge) : []),
    [open, activeAge]
  );

  const mergeableClusters = useMemo(
    () => clusters.filter((c) => c.suggestedAction === 'merge'),
    [clusters]
  );
  const exactSafeClusters = useMemo(
    () => mergeableClusters.filter((c) => c.reason === 'exact_name_near'),
    [mergeableClusters]
  );
  const multiRoleClusters = useMemo(
    () => clusters.filter((c) => c.reason === 'co_located_multi_role'),
    [clusters]
  );
  const unlinkedMultiRoleClusters = useMemo(
    () => multiRoleClusters.filter((c) => !c.alreadyLinked),
    [multiRoleClusters]
  );

  const graphStats = useMemo(
    () =>
      open
        ? analyzeRelationalGraph(activeAge)
        : { nodeCount: 0, edgeCount: 0, componentCount: 0, commandRoots: [], contestedCount: 0 },
    [open, activeAge]
  );

  const supplyStats = useMemo(
    () =>
      open
        ? analyzeSupplyNetwork(activeAge)
        : {
            suppliedUnitIds: new Set<string>(),
            unsuppliedUnitIds: new Set<string>(),
            supplyEdgeCount: 0,
            commandEdgeCount: 0,
            unitPaths: new Map(),
          },
    [open, activeAge]
  );

  const chokepoints = useMemo(
    () => (open ? analyzeNetworkBottlenecks(activeAge, 10) : []),
    [open, activeAge]
  );

  const commandTree = useMemo(
    () => (open ? buildCommandHierarchy(activeAge) : []),
    [open, activeAge]
  );

  const groupRelations = useMemo(
    () => (open ? analyzeGroupRelations(activeAge) : []),
    [open, activeAge]
  );

  // Auto-expand root level of command tree once per active age
  useEffect(() => {
    if (!open || commandTree.length === 0) return;
    if (treeInitializedForAge === activeAge.id) return;
    setExpandedKeys(new Set(commandTree.map((n) => n.key)));
    setTreeInitializedForAge(activeAge.id);
  }, [open, commandTree, activeAge.id, treeInitializedForAge]);

  const fromAge = useMemo(
    () => world.ages.find((a) => a.id === fromAgeId) || activeAge,
    [world.ages, fromAgeId, activeAge]
  );
  const toAge = useMemo(
    () => world.ages.find((a) => a.id === toAgeId) || activeAge,
    [world.ages, toAgeId, activeAge]
  );

  const diffReport = useMemo(() => {
    if (!open) return null;
    return diffAges(fromAge, toAge);
  }, [open, fromAge, toAge]);

  const filteredDiffEntries = useMemo(() => {
    if (!diffReport) return [];
    const q = diffSearch.trim().toLowerCase();
    return diffReport.entries.filter((e) => {
      if (diffStatusFilter !== 'all' && e.status !== diffStatusFilter) return false;
      if (diffKindFilter !== 'all' && e.kind !== diffKindFilter) return false;
      if (!q) return true;
      return (
        e.label.toLowerCase().includes(q) ||
        e.changes.some((c) => c.toLowerCase().includes(q)) ||
        (e.faction || '').toLowerCase().includes(q)
      );
    });
  }, [diffReport, diffStatusFilter, diffKindFilter, diffSearch]);

  const lintIssues = useMemo(
    () => (open ? lintAgeCanon(activeAge) : []),
    [open, activeAge]
  );

  const lintCounts = useMemo(() => {
    let error = 0;
    let warn = 0;
    let info = 0;
    for (const i of lintIssues) {
      if (i.severity === 'error') error++;
      else if (i.severity === 'warn') warn++;
      else info++;
    }
    return { error, warn, info };
  }, [lintIssues]);

  const filteredLintIssues = useMemo(() => {
    const q = lintSearch.trim().toLowerCase();
    return lintIssues.filter((i) => {
      if (lintSeverityFilter !== 'all' && i.severity !== lintSeverityFilter) return false;
      if (lintCodeFilter !== 'all' && i.code !== lintCodeFilter) return false;
      if (!q) return true;
      return (
        i.title.toLowerCase().includes(q) ||
        i.detail.toLowerCase().includes(q) ||
        i.code.toLowerCase().includes(q)
      );
    });
  }, [lintIssues, lintSeverityFilter, lintCodeFilter, lintSearch]);

  if (!open) return null;

  const getChosenPrimary = (c: DuplicateCluster): string => {
    const picked = selectedPrimaryByCluster[c.id];
    if (picked && c.memberIds.includes(picked)) return picked;
    return c.primaryId;
  };

  const handleMergeSingle = (c: DuplicateCluster) => {
    const primaryId = getChosenPrimary(c);
    const absorbedIds = c.memberIds.filter((id) => id !== primaryId);
    if (absorbedIds.length === 0) return;
    onMergeCluster(c.kind, primaryId, absorbedIds);
    const primaryLabel =
      c.kind === 'node'
        ? nodeById.get(primaryId)?.name || c.memberNames[0]
        : unitById.get(primaryId)?.label || c.memberNames[0];
    setStatusBanner(
      `Merged ${absorbedIds.length} duplicate ${c.kind}(s) into "${primaryLabel}" and rewired all graph edges.`
    );
  };

  const handleLinkSingle = (c: DuplicateCluster) => {
    if (c.kind !== 'node') return;
    const primaryId = getChosenPrimary(c);
    const stackedIds = c.memberIds.filter((id) => id !== primaryId);
    if (stackedIds.length === 0) return;
    onLinkSamePlace(primaryId, stackedIds);
    setStatusBanner(
      `Linked ${stackedIds.length + 1} co-located site layers at "${nodeById.get(primaryId)?.name || c.memberNames[0]}" via same_place edges.`
    );
  };

  const handleMergeAllSafeExact = () => {
    if (exactSafeClusters.length === 0) return;
    let totalAbsorbed = 0;
    for (const c of exactSafeClusters) {
      const primaryId = getChosenPrimary(c);
      const absorbedIds = c.memberIds.filter((id) => id !== primaryId);
      if (absorbedIds.length > 0) {
        onMergeCluster(c.kind, primaryId, absorbedIds);
        totalAbsorbed += absorbedIds.length;
      }
    }
    setStatusBanner(
      `Batch merged ${exactSafeClusters.length} exact-name cluster(s) (${totalAbsorbed} duplicate record(s) absorbed).`
    );
  };

  const handleLinkAllStacks = () => {
    if (unlinkedMultiRoleClusters.length === 0) return;
    for (const c of unlinkedMultiRoleClusters) {
      const primaryId = getChosenPrimary(c);
      const stackedIds = c.memberIds.filter((id) => id !== primaryId);
      if (stackedIds.length > 0) {
        onLinkSamePlace(primaryId, stackedIds);
      }
    }
    setStatusBanner(
      `Linked ${unlinkedMultiRoleClusters.length} co-located multi-role stack(s) with same_place edges.`
    );
  };

  const toggleTreeKey = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleChokepointsOverlay = () => {
    if (!onHighlightChokepoints) return;
    if (chokepointsHighlighted) {
      onHighlightChokepoints([]);
      setChokepointsHighlighted(false);
      setStatusBanner('Cleared choke point highlights on map.');
    } else {
      const ids = chokepoints.map((cp) => cp.entityId);
      onHighlightChokepoints(ids);
      setChokepointsHighlighted(true);
      setStatusBanner(`Highlighted top ${ids.length} network choke point(s) on the map.`);
    }
  };

  const isDiffOverlayActive =
    Boolean(activeDiffPair) &&
    activeDiffPair?.fromAgeId === fromAge.id &&
    activeDiffPair?.toAgeId === toAge.id;

  const handleToggleDiffOverlay = () => {
    if (isDiffOverlayActive) {
      onSetAgeDiff(null, null);
      setStatusBanner('Cleared Cross-Age Diff overlay from map.');
    } else {
      onSetAgeDiff(fromAge.id, toAge.id);
      setStatusBanner(`Showing Cross-Age Diff overlay: ${fromAge.name} → ${toAge.name}.`);
    }
  };

  const handleFlyToDiffEntry = (entry: AgeDiffEntry) => {
    const pt = entry.toLonLat || entry.fromLonLat;
    if (!pt) return;
    // Select target only if it exists in the currently viewed Age
    let sel: SelectionTarget = undefined as unknown as SelectionTarget;
    if (entry.kind === 'node' && nodeById.has(entry.id)) {
      sel = { kind: 'node', id: entry.id };
    } else if (entry.kind === 'unit' && unitById.has(entry.id)) {
      sel = { kind: 'unit', id: entry.id };
    } else if (entry.kind === 'line' && activeAge.lines.some((l) => l.id === entry.id)) {
      sel = { kind: 'line', id: entry.id };
    } else if (entry.kind === 'zone' && activeAge.zones.some((z) => z.id === entry.id)) {
      sel = { kind: 'zone', id: entry.id };
    }
    if (entry.status === 'moved' && entry.fromLonLat && entry.toLonLat && onHighlightPath) {
      onHighlightPath(
        [entry.fromLonLat, entry.toLonLat],
        `${entry.label} moved ${entry.distanceKm ?? 0} km`
      );
    }
    onFlyTo(pt[0], pt[1], 2.8, sel);
  };

  const maxCrit = chokepoints[0]?.criticalityScore || 1;

  const renderCommandNode = (node: CommandTreeNode, depth = 0): React.ReactNode => {
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedKeys.has(node.key);
    const col = (node.side && FACTION_COLORS[node.side]) || '#7a7060';
    const relMeta = node.relationFromParent ? RELATION_META[node.relationFromParent] : null;
    const anchor = resolveEntityAnchor(activeAge, node.kind, node.id);

    return (
      <div key={`${depth}-${node.key}`}>
        <div
          className="group flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-[#2c2f33]/6 transition-colors"
          style={{ paddingLeft: `${8 + depth * 18}px` }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleTreeKey(node.key)}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[#5f6367] hover:bg-[#2c2f33]/10"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <span className="h-4 w-4 shrink-0" />
            )}
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: col }}
            />
            <span className="shrink-0 rounded bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#555a5e]">
              {node.kind}
            </span>
            <span className="truncate font-medium text-[#24272b]">{node.label}</span>
            {relMeta && (
              <span
                className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold"
                style={{
                  backgroundColor: `${relMeta.color}22`,
                  color: relMeta.color,
                }}
              >
                {relMeta.short}
              </span>
            )}
            {hasChildren && (
              <span className="font-mono-num text-[10px] text-[#7b7f82]">
                ({node.children.length})
              </span>
            )}
          </div>

          {anchor && (
            <button
              type="button"
              onClick={() => onFlyTo(anchor[0], anchor[1], 2.8, toSelectionTarget(node.kind, node.id))}
              className="flex shrink-0 items-center gap-1 rounded-md border border-[#2c2f33]/14 bg-[#fbf9f4] px-2 py-0.5 text-[10.5px] font-medium text-[#2c2f33] opacity-80 group-hover:opacity-100 hover:bg-[#ece3d1]"
            >
              <Crosshair className="h-3 w-3" />
              Fly
            </button>
          )}
        </div>
        {hasChildren && isExpanded && (
          <div className="border-l border-[#2c2f33]/10 ml-4">
            {node.children.map((ch) => renderCommandNode(ch, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const renderClusterCard = (c: DuplicateCluster) => {
    const chosenPrimaryId = getChosenPrimary(c);
    const reasonMeta = REASON_META[c.reason];
    const isMultiRole = c.reason === 'co_located_multi_role';

    return (
      <div
        key={c.id}
        className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-[#2c2f33]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#2c2f33]">
              {c.kind}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${reasonMeta.tone}`}
            >
              {reasonMeta.label}
            </span>
            <span className="font-mono-num text-[10.5px] text-[#64686c]">
              ≤ {c.distanceKm.toFixed(1)} km · {c.memberIds.length} records
            </span>
            {c.alreadyLinked && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#3d7a59]/30 bg-[#3d7a59]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#2b5e42] dark:text-[#96dab2]">
                <CheckCircle2 className="h-3 w-3" />
                Linked
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {c.categories.map((cat) => (
              <span
                key={cat}
                className="rounded bg-[#f1ebde] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#555a5e]"
              >
                {cat}
              </span>
            ))}
          </div>
        </div>

        {/* Members with primary radio selector */}
        <div className="divide-y divide-[#2c2f33]/8 rounded-lg border border-[#2c2f33]/10 bg-[#f4f1ea]/70">
          {c.memberIds.map((mid, idx) => {
            const isPrimary = mid === chosenPrimaryId;
            const node = c.kind === 'node' ? nodeById.get(mid) : undefined;
            const unit = c.kind === 'unit' ? unitById.get(mid) : undefined;
            const label = node?.name || unit?.label || c.memberNames[idx] || mid;
            const faction = node?.faction || unit?.side;
            const facColor = (faction && FACTION_COLORS[faction]) || '#7a7060';
            const subCat = node ? node.subtype || node.category : unit ? `${unit.type} ${unit.echelon}` : '';
            const edges = edgeCountByKey.get(`${c.kind}:${mid}`) || 0;
            const hasPlan = Boolean(node?.localPlanId);
            const hasNotes = Boolean((node?.notes || unit?.notes || '').trim());

            return (
              <label
                key={mid}
                className={`flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-xs transition-colors ${
                  isPrimary ? 'bg-[#8c7042]/10' : 'hover:bg-[#2c2f33]/4'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    type="radio"
                    name={`primary-${c.id}`}
                    checked={isPrimary}
                    onChange={() =>
                      setSelectedPrimaryByCluster((prev) => ({ ...prev, [c.id]: mid }))
                    }
                    className="accent-[#8c7042]"
                  />
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: facColor }}
                  />
                  <span className="truncate font-medium text-[#24272b]">{label}</span>
                  {subCat && (
                    <span className="shrink-0 font-mono text-[10px] text-[#64686c]">
                      [{subCat}]
                    </span>
                  )}
                  {isPrimary && (
                    <span className="shrink-0 rounded bg-[#8c7042]/18 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#7b6137]">
                      Primary
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 font-mono-num text-[10px] text-[#6c7074]">
                  {hasPlan && (
                    <span className="rounded bg-[#2f5b69]/15 px-1.5 py-0.5 text-[#224753] dark:text-[#96c8d8]">
                      Plan
                    </span>
                  )}
                  {hasNotes && (
                    <span className="rounded bg-[#2c2f33]/8 px-1.5 py-0.5">Notes</span>
                  )}
                  {edges > 0 && <span>{edges}e</span>}
                </div>
              </label>
            );
          })}
        </div>

        {/* Cluster Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() =>
              onFlyTo(c.lon, c.lat, 3.2, toSelectionTarget(c.kind, chosenPrimaryId))
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c2f33]/16 bg-[#f4f1ea] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
          >
            <Crosshair className="h-3 w-3" />
            Fly To
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            {c.kind === 'node' && (
              <button
                type="button"
                onClick={() => handleLinkSingle(c)}
                disabled={c.alreadyLinked}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-45 ${
                  isMultiRole
                    ? 'bg-[#2f5b69] text-[#f6f3ec] hover:opacity-90'
                    : 'border border-[#2c2f33]/16 bg-[#f4f1ea] text-[#2c2f33] hover:bg-[#ece3d1]'
                }`}
              >
                <Link2 className="h-3 w-3" />
                {c.alreadyLinked ? 'Same-Place Linked' : 'Link as Same-Place Stack'}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleMergeSingle(c)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                !isMultiRole
                  ? 'bg-[#2c2f33] text-[#fbf9f4] hover:opacity-90'
                  : 'border border-[#9c493e]/35 bg-[#9c493e]/8 text-[#8f382d] hover:bg-[#9c493e]/16 dark:text-[#f0a89f]'
              }`}
            >
              <GitMerge className="h-3 w-3" />
              Merge &amp; Rewire All Edges
            </button>
          </div>
        </div>
      </div>
    );
  };

  const tabs: Array<{ id: CanonGraphTab; label: string; count: number; Icon: React.FC<{ className?: string }> }> = [
    { id: 'dedupe', label: 'Deduplication & Identity', count: clusters.length, Icon: GitMerge },
    { id: 'graph', label: 'Relational Graph', count: chokepoints.length, Icon: Network },
    { id: 'diff', label: 'Cross-Age Diff', count: diffReport?.entries.length || 0, Icon: GitCompare },
    { id: 'lint', label: 'Canon Linter', count: lintIssues.length, Icon: ShieldAlert },
  ];

  return (
    <div
      className="dark-adapt-ui fixed inset-0 z-50 flex items-center justify-center bg-[#181c22]/45 backdrop-blur-xs p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl text-[#2c2f33]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2c2f33]/12 bg-[#faf7f0]/90 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#8c7042]/16 text-[#7b6137]">
              <Layers className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-[#24272b] leading-tight">
                  Canon, Identity &amp; Graph Workbench
                </h2>
                <span className="rounded-md bg-[#2c2f33]/8 px-2 py-0.5 font-mono-num text-[10.5px] text-[#555a5e]">
                  {activeAge.name} · Y{activeAge.meta.year}
                </span>
              </div>
              <p className="text-[11px] text-[#5f6367] truncate">
                Deduplicate records, analyze supply choke points &amp; command trees, diff across Ages, and lint canon health.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Canon Graph Workbench"
            className="rounded-lg p-1.5 text-[#5f6367] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[#2c2f33]/10 bg-[#f4f1ea]/90 px-5 py-2">
          {tabs.map(({ id, label, count, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-xs'
                    : 'text-[#4a4f54] hover:bg-[#2c2f33]/8 hover:text-[#24272b]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.2 font-mono-num text-[10px] ${
                    active ? 'bg-white/15' : 'bg-[#2c2f33]/8 text-[#64686c]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Status Toast Strip */}
        {statusBanner && (
          <div className="flex items-center justify-between gap-2 border-b border-[#3d7a59]/25 bg-[#3d7a59]/10 px-5 py-2 text-xs text-[#2b5e42] dark:text-[#96dab2]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              {statusBanner}
            </span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="rounded p-0.5 hover:bg-black/10"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#f4f1ea]/65">
          {/* ── TAB 1: DEDUPLICATION & IDENTITY ─────────────────────────────── */}
          {tab === 'dedupe' && (
            <div className="space-y-5">
              {/* Mergeable Duplicates Section */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#24272b]">
                      Mergeable Duplicate Clusters ({mergeableClusters.length})
                    </h3>
                    <p className="text-[11px] text-[#5f6367]">
                      Same-category nodes or units matching by normalized name or tight co-location. Merging preserves aliases, notes, local plans, and rewires every edge &amp; group.
                    </p>
                  </div>
                  {exactSafeClusters.length > 0 && (
                    <button
                      type="button"
                      onClick={handleMergeAllSafeExact}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-semibold text-[#fbf9f4] hover:opacity-90 shadow-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Merge All Safe Exact Duplicates ({exactSafeClusters.length})
                    </button>
                  )}
                </div>

                {mergeableClusters.length === 0 ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-[#3d7a59]/25 bg-[#fbf9f4] px-4 py-3 text-xs text-[#2b5e42] dark:text-[#96dab2]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>No mergeable duplicate nodes or units detected in {activeAge.name}.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {mergeableClusters.map(renderClusterCard)}
                  </div>
                )}
              </div>

              {/* Intentional Multi-Role Co-Located Stacks */}
              <div className="space-y-3 border-t border-[#2c2f33]/10 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#24272b]">
                      Co-Located Multi-Role Stacks ({multiRoleClusters.length})
                    </h3>
                    <p className="text-[11px] text-[#5f6367]">
                      Intentional stacked roles at one place (e.g. City + Fort + Story / Vault). Link them with{' '}
                      <code className="font-mono text-[10.5px]">same_place</code> edges instead of merging so each layer stays distinct.
                    </p>
                  </div>
                  {unlinkedMultiRoleClusters.length > 0 && (
                    <button
                      type="button"
                      onClick={handleLinkAllStacks}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2f5b69] px-3 py-1.5 text-xs font-semibold text-[#f6f3ec] hover:opacity-90"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      Link All Unlinked Stacks ({unlinkedMultiRoleClusters.length})
                    </button>
                  )}
                </div>

                {multiRoleClusters.length === 0 ? (
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] px-4 py-3 text-xs text-[#64686c]">
                    No multi-role co-located node stacks detected within 6 km.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {multiRoleClusters.map(renderClusterCard)}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 2: RELATIONAL GRAPH & CHOKE POINTS ──────────────────────── */}
          {tab === 'graph' && (
            <div className="space-y-5">
              {/* Action Hero */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-4">
                <div>
                  <h3 className="text-sm font-semibold text-[#24272b]">
                    Operational Graph &amp; Logistics Topology
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#5f6367]">
                    Auto-wire missing HQ commands, depot-to-formation supply lines, and fort/garrison defenses across {activeAge.name}.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onHighlightChokepoints && chokepoints.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleChokepointsOverlay}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                        chokepointsHighlighted
                          ? 'border-[#9c493e]/45 bg-[#9c493e]/14 text-[#8f382d] dark:text-[#f0a89f]'
                          : 'border-[#2c2f33]/16 bg-[#f4f1ea] text-[#2c2f33] hover:bg-[#ece3d1]'
                      }`}
                    >
                      {chokepointsHighlighted ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      {chokepointsHighlighted ? 'Clear Choke Highlights' : 'Highlight Choke Points'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onAutoWireGraph();
                      setStatusBanner('Auto-wired missing formation command, depot supply, and garrison links.');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-semibold text-[#fbf9f4] hover:opacity-90"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Auto-Wire Formation &amp; Supply Links
                  </button>
                </div>
              </div>

              {/* High-Level Topology Metrics */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3.5">
                  <div className="text-[10.5px] font-medium text-[#64686c]">Graph Edges / Nodes</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#24272b]">
                    {graphStats.edgeCount}{' '}
                    <span className="text-xs font-normal text-[#6c7074]">
                      / {graphStats.nodeCount} linked
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3.5">
                  <div className="text-[10.5px] font-medium text-[#64686c]">Components / Cmd Roots</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#24272b]">
                    {graphStats.componentCount}{' '}
                    <span className="text-xs font-normal text-[#6c7074]">
                      · {graphStats.commandRoots.length} roots
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3.5">
                  <div className="text-[10.5px] font-medium text-[#64686c]">Graph-Supplied Units</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#3d7a59] dark:text-[#8fd4ab]">
                    {supplyStats.suppliedUnitIds.size}
                    <span className="text-xs font-normal text-[#6c7074]">
                      {' '}
                      / {activeAge.units.length} ({supplyStats.supplyEdgeCount} sup)
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] p-3.5">
                  <div className="text-[10.5px] font-medium text-[#64686c]">Command / Contested</div>
                  <div className="mt-1 font-mono-num text-lg font-semibold text-[#7b6137]">
                    {supplyStats.commandEdgeCount}{' '}
                    <span className="text-xs font-normal text-[#9c493e]">
                      · {graphStats.contestedCount} war
                    </span>
                  </div>
                </div>
              </div>

              {/* Top Network Choke Points */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-[#9c493e]" />
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[#24272b]">
                      Top Network Choke Points ({chokepoints.length})
                    </h4>
                  </div>
                  <span className="text-[11px] text-[#64686c]">
                    Ranked by downstream supply/command loss &amp; corridor convergence
                  </span>
                </div>

                {chokepoints.length === 0 ? (
                  <p className="text-xs text-[#64686c] py-2">
                    No high-criticality bottlenecks detected yet. Wire supply/command links or draw rail/sea corridors to analyze choke points.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {chokepoints.map((cp, idx) => {
                      const pct = Math.max(8, Math.round((cp.criticalityScore / maxCrit) * 100));
                      const barColor =
                        pct >= 75 ? '#b84a3d' : pct >= 45 ? '#c48636' : '#58826e';
                      return (
                        <div
                          key={`${cp.entityKind}:${cp.entityId}`}
                          className="rounded-xl border border-[#2c2f33]/10 bg-[#f4f1ea]/75 px-3 py-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-mono-num text-[10.5px] font-bold text-[#7b6137] w-5">
                                #{idx + 1}
                              </span>
                              <span className="rounded bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#555a5e]">
                                {cp.entityKind}
                              </span>
                              <span className="truncate text-xs font-semibold text-[#24272b]">
                                {cp.label}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="font-mono-num text-[10.5px] text-[#555a5e]">
                                {cp.dependentUnits}u · {cp.dependentNodes}n · deg {cp.degree}
                              </span>
                              <span className="rounded-md bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono-num text-[10.5px] font-semibold text-[#24272b]">
                                {cp.criticalityScore}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  onFlyTo(
                                    cp.lon,
                                    cp.lat,
                                    2.8,
                                    toSelectionTarget(cp.entityKind, cp.entityId)
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-0.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
                              >
                                <Crosshair className="h-3 w-3" />
                                Fly To
                              </button>
                            </div>
                          </div>

                          <div className="mt-1.5 flex items-center gap-3">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#2c2f33]/10">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{ width: `${pct}%`, backgroundColor: barColor }}
                              />
                            </div>
                            <span className="text-[10.5px] text-[#5f6367] truncate max-w-[60%]">
                              {cp.reason}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Command Hierarchy Tree & Inter-Group Topology */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Command Hierarchy */}
                <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-4 w-4 text-[#7b6137]" />
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[#24272b]">
                        Command Hierarchy ({commandTree.length} roots)
                      </h4>
                    </div>
                    {commandTree.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[10.5px]">
                        <button
                          type="button"
                          onClick={() => setExpandedKeys(collectAllTreeKeys(commandTree))}
                          className="rounded px-1.5 py-0.5 text-[#5f6367] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
                        >
                          Expand All
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedKeys(new Set())}
                          className="rounded px-1.5 py-0.5 text-[#5f6367] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
                        >
                          Collapse
                        </button>
                      </div>
                    )}
                  </div>

                  {commandTree.length === 0 ? (
                    <p className="text-xs text-[#64686c]">
                      No command or formation hierarchies yet. Create Groups or click Auto-Wire Formation &amp; Supply Links above.
                    </p>
                  ) : (
                    <div className="max-h-[300px] overflow-y-auto space-y-0.5 pr-1">
                      {commandTree.map((root) => renderCommandNode(root, 0))}
                    </div>
                  )}
                </div>

                {/* Inter-Group Topology */}
                <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Network className="h-4 w-4 text-[#2f5b69]" />
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[#24272b]">
                      Inter-Group Topology ({groupRelations.length})
                    </h4>
                  </div>

                  {groupRelations.length === 0 ? (
                    <p className="text-xs text-[#64686c]">
                      No cross-group edges detected between Formations or Districts in {activeAge.name}.
                    </p>
                  ) : (
                    <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                      {groupRelations.map((rel) => {
                        const fromAnchor = resolveEntityAnchor(activeAge, 'group', rel.fromGroupId);
                        const toAnchor = resolveEntityAnchor(activeAge, 'group', rel.toGroupId);
                        return (
                          <div
                            key={`${rel.fromGroupId}->${rel.toGroupId}`}
                            className="rounded-xl border border-[#2c2f33]/10 bg-[#f4f1ea]/75 p-2.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex min-w-0 items-center gap-1.5 font-medium text-[#24272b]">
                                <button
                                  type="button"
                                  disabled={!fromAnchor}
                                  onClick={() =>
                                    fromAnchor &&
                                    onFlyTo(fromAnchor[0], fromAnchor[1], 2.4, {
                                      kind: 'group',
                                      id: rel.fromGroupId,
                                    })
                                  }
                                  className="truncate hover:underline disabled:no-underline"
                                >
                                  {rel.fromName}
                                </button>
                                <ArrowRight className="h-3 w-3 shrink-0 text-[#6c7074]" />
                                <button
                                  type="button"
                                  disabled={!toAnchor}
                                  onClick={() =>
                                    toAnchor &&
                                    onFlyTo(toAnchor[0], toAnchor[1], 2.4, {
                                      kind: 'group',
                                      id: rel.toGroupId,
                                    })
                                  }
                                  className="truncate hover:underline disabled:no-underline"
                                >
                                  {rel.toName}
                                </button>
                              </div>
                              <span className="shrink-0 font-mono-num text-[10px] text-[#64686c]">
                                {rel.edgeCount} edge{rel.edgeCount === 1 ? '' : 's'}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {rel.relations.map((r) => {
                                const meta = RELATION_META[r];
                                return (
                                  <span
                                    key={r}
                                    className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold"
                                    style={{
                                      backgroundColor: `${meta.color}22`,
                                      color: meta.color,
                                    }}
                                  >
                                    {meta.label}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 3: CROSS-AGE VISUAL DIFF ────────────────────────────────── */}
          {tab === 'diff' && diffReport && (
            <div className="space-y-4">
              {/* Age Pickers & Map Overlay Toggle */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#5f6367]">
                      From Age (Baseline)
                    </label>
                    <select
                      value={fromAge.id}
                      onChange={(e) => setFromAgeId(e.target.value)}
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-[#f4f1ea] px-2.5 py-1.5 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                    >
                      {world.ages.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} (Y{a.meta.year})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="hidden sm:flex sm:col-span-1 justify-center pb-2 text-[#7b7f82]">
                    <ArrowRight className="h-4 w-4" />
                  </div>

                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#5f6367]">
                      To Age (Target)
                    </label>
                    <select
                      value={toAge.id}
                      onChange={(e) => setToAgeId(e.target.value)}
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-[#f4f1ea] px-2.5 py-1.5 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                    >
                      {world.ages.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} (Y{a.meta.year})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      disabled={fromAge.id === toAge.id}
                      onClick={handleToggleDiffOverlay}
                      className={`flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
                        isDiffOverlayActive
                          ? 'bg-[#2f5b69] text-[#f6f3ec]'
                          : 'bg-[#2c2f33] text-[#fbf9f4] hover:opacity-90'
                      }`}
                    >
                      <Compass className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {isDiffOverlayActive ? 'Hide Diff Overlay on Map' : 'Show Diff Overlay on Map'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Summary Pills & Filter Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2c2f33]/10 pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDiffStatusFilter('all')}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        diffStatusFilter === 'all'
                          ? 'border-[#2c2f33] bg-[#2c2f33] text-[#fbf9f4]'
                          : 'border-[#2c2f33]/14 bg-[#f4f1ea] text-[#4a4f54] hover:bg-[#ece3d1]'
                      }`}
                    >
                      All Changes ({diffReport.entries.length})
                    </button>
                    {(['added', 'moved', 'changed', 'removed'] as const).map((st) => {
                      const meta = DIFF_STATUS_META[st];
                      const active = diffStatusFilter === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setDiffStatusFilter(active ? 'all' : st)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                            meta.pill
                          } ${active ? 'ring-2 ring-[#8c7042]/60' : 'opacity-85 hover:opacity-100'}`}
                        >
                          {meta.symbol} {meta.label} ({diffReport.counts[st]})
                        </button>
                      );
                    })}
                    <span className="rounded-lg border border-[#2c2f33]/10 bg-[#f4f1ea] px-2.5 py-1 font-mono-num text-[11px] text-[#64686c]">
                      Unchanged ({diffReport.counts.unchanged})
                    </span>
                  </div>

                  {isDiffOverlayActive && (
                    <button
                      type="button"
                      onClick={() => onSetAgeDiff(null, null)}
                      className="text-[11px] font-medium text-[#2f5b69] hover:underline"
                    >
                      Hide Diff Overlay on Map
                    </button>
                  )}
                </div>

                {/* Search & Kind Filter */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e]" />
                    <input
                      value={diffSearch}
                      onChange={(e) => setDiffSearch(e.target.value)}
                      placeholder="Filter changed cities, armies, lines, or deltas..."
                      className="w-full rounded-xl border border-[#2c2f33]/14 bg-[#f4f1ea] py-1.5 pl-8 pr-3 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {(['all', 'node', 'unit', 'line', 'zone'] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setDiffKindFilter(k)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-medium capitalize ${
                          diffKindFilter === k
                            ? 'bg-[#2c2f33] text-[#fbf9f4]'
                            : 'border border-[#2c2f33]/14 bg-[#f4f1ea] text-[#555a5e] hover:bg-[#ece3d1]'
                        }`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Diff Results List */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] overflow-hidden">
                {fromAge.id === toAge.id ? (
                  <div className="p-8 text-center text-xs text-[#64686c]">
                    Select two different Ages above to compare additions, movements, attribute changes, and removals.
                  </div>
                ) : filteredDiffEntries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#64686c]">
                    No diff entries match the active filters.
                  </div>
                ) : (
                  <div className="divide-y divide-[#2c2f33]/8 max-h-[420px] overflow-y-auto">
                    {filteredDiffEntries.slice(0, 250).map((entry) => {
                      const meta = DIFF_STATUS_META[entry.status];
                      const facCol = (entry.faction && FACTION_COLORS[entry.faction]) || '#7a7060';
                      const canFly = Boolean(entry.toLonLat || entry.fromLonLat);

                      return (
                        <div
                          key={`${entry.status}-${entry.kind}-${entry.id}-${entry.canonicalKey}`}
                          onClick={() => canFly && handleFlyToDiffEntry(entry)}
                          className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors ${
                            canFly ? 'cursor-pointer hover:bg-[#ece3d1]/50' : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${meta.badge}`}
                              >
                                {meta.symbol} {meta.label}
                              </span>
                              <span className="rounded bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#555a5e]">
                                {entry.kind}
                              </span>
                              {entry.faction && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: facCol }}
                                  title={FACTION_LABELS[entry.faction] || entry.faction}
                                />
                              )}
                              <span className="font-semibold text-[#24272b] truncate">
                                {entry.label}
                              </span>
                              {entry.distanceKm !== undefined && entry.distanceKm > 0 && (
                                <span className="font-mono-num text-[10.5px] text-[#2f5b69]">
                                  {entry.distanceKm.toFixed(1)} km
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#5f6367] truncate">
                              {entry.changes.join(' · ')}
                            </div>
                          </div>

                          {canFly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleFlyToDiffEntry(entry);
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#f4f1ea] px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
                            >
                              <Crosshair className="h-3 w-3" />
                              Fly
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 4: CANON HEALTH LINTER ──────────────────────────────────── */}
          {tab === 'lint' && (
            <div className="space-y-4">
              {/* Top Controls */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#24272b]">
                      Canon Health Diagnostics ({lintIssues.length} issue{lintIssues.length === 1 ? '' : 's'})
                    </h3>
                    <p className="text-[11px] text-[#5f6367]">
                      Audits orphan/duplicate edges, duplicate clusters, review flags, unsupplied combat units, unlinked formations, and major notes.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onRepairIntegrity();
                      setStatusBanner('Ran Auto-Repair Structural Integrity on active Age.');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-semibold text-[#fbf9f4] hover:opacity-90"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Auto-Repair Structural Integrity
                  </button>
                </div>

                {/* Severity Chips + Code Select + Search */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[#2c2f33]/10 pt-3">
                  <button
                    type="button"
                    onClick={() => setLintSeverityFilter('all')}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                      lintSeverityFilter === 'all'
                        ? 'border-[#2c2f33] bg-[#2c2f33] text-[#fbf9f4]'
                        : 'border-[#2c2f33]/14 bg-[#f4f1ea] text-[#4a4f54]'
                    }`}
                  >
                    All ({lintIssues.length})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLintSeverityFilter(lintSeverityFilter === 'error' ? 'all' : 'error')
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      lintSeverityFilter === 'error'
                        ? 'border-[#9c493e] bg-[#9c493e] text-white'
                        : 'border-[#9c493e]/35 bg-[#9c493e]/12 text-[#8f382d] dark:text-[#f0a89f]'
                    }`}
                  >
                    <AlertCircle className="h-3 w-3" />
                    Error ({lintCounts.error})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLintSeverityFilter(lintSeverityFilter === 'warn' ? 'all' : 'warn')
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      lintSeverityFilter === 'warn'
                        ? 'border-[#a8742a] bg-[#a8742a] text-white'
                        : 'border-[#a8742a]/35 bg-[#a8742a]/12 text-[#7a5219] dark:text-[#ecc47c]'
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" />
                    Warn ({lintCounts.warn})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLintSeverityFilter(lintSeverityFilter === 'info' ? 'all' : 'info')
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                      lintSeverityFilter === 'info'
                        ? 'border-[#2f5b69] bg-[#2f5b69] text-white'
                        : 'border-[#2f5b69]/35 bg-[#2f5b69]/12 text-[#224753] dark:text-[#96c8d8]'
                    }`}
                  >
                    <Info className="h-3 w-3" />
                    Info ({lintCounts.info})
                  </button>

                  <select
                    value={lintCodeFilter}
                    onChange={(e) => setLintCodeFilter(e.target.value as 'all' | CanonLintIssue['code'])}
                    className="rounded-xl border border-[#2c2f33]/14 bg-[#f4f1ea] px-2.5 py-1 text-xs text-[#24272b]"
                  >
                    <option value="all">All Categories</option>
                    {(Object.keys(LINT_CODE_LABELS) as CanonLintIssue['code'][]).map((code) => (
                      <option key={code} value={code}>
                        {LINT_CODE_LABELS[code]}
                      </option>
                    ))}
                  </select>

                  <div className="relative min-w-[160px] flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1.5 h-3.5 w-3.5 text-[#64696e]" />
                    <input
                      value={lintSearch}
                      onChange={(e) => setLintSearch(e.target.value)}
                      placeholder="Filter issues..."
                      className="w-full rounded-xl border border-[#2c2f33]/14 bg-[#f4f1ea] py-1 pl-8 pr-2.5 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Issues List */}
              {filteredLintIssues.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-2xl border border-[#3d7a59]/25 bg-[#fbf9f4] p-5 text-xs text-[#2b5e42] dark:text-[#96dab2]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    {lintIssues.length === 0
                      ? `Canon health is clean — zero lint issues detected in ${activeAge.name}!`
                      : 'No lint issues match the active filters.'}
                  </span>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredLintIssues.slice(0, 250).map((issue) => {
                    const sevStyle =
                      issue.severity === 'error'
                        ? 'bg-[#9c493e]/16 text-[#8f382d] border-[#9c493e]/30 dark:text-[#f0a89f]'
                        : issue.severity === 'warn'
                          ? 'bg-[#a8742a]/16 text-[#7a5219] border-[#a8742a]/30 dark:text-[#ecc47c]'
                          : 'bg-[#2f5b69]/14 text-[#224753] border-[#2f5b69]/30 dark:text-[#96c8d8]';

                    return (
                      <div
                        key={issue.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4] px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${sevStyle}`}
                            >
                              {issue.severity}
                            </span>
                            <span className="rounded bg-[#2c2f33]/8 px-1.5 py-0.5 font-mono text-[9.5px] text-[#555a5e]">
                              {LINT_CODE_LABELS[issue.code]}
                            </span>
                            <span className="text-xs font-semibold text-[#24272b]">
                              {issue.title}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#5f6367]">{issue.detail}</p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {issue.code === 'duplicate_cluster' && (
                            <button
                              type="button"
                              onClick={() => setTab('dedupe')}
                              className="rounded-lg border border-[#8c7042]/35 bg-[#8c7042]/12 px-2 py-1 text-[10.5px] font-medium text-[#7b6137] hover:bg-[#8c7042]/20"
                            >
                              Review in Dedupe
                            </button>
                          )}
                          {issue.lonLat && (
                            <button
                              type="button"
                              onClick={() =>
                                onFlyTo(
                                  issue.lonLat![0],
                                  issue.lonLat![1],
                                  3.0,
                                  issue.entityRef
                                    ? toSelectionTarget(issue.entityRef.kind, issue.entityRef.id)
                                    : undefined
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#f4f1ea] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
                            >
                              <Crosshair className="h-3 w-3" />
                              Fly To
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
