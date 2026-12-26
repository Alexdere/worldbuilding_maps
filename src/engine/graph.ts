import { haversineKm } from '../utils/geo';
import { computeGroupSummary } from './math';
import type {
  AgeEra,
  GraphEdge,
  GraphEntityKind,
  LonLat,
  MapLine,
  MapNode,
  MilitaryUnit,
  RelationType,
} from './types';

export const RELATION_META: Record<
  RelationType,
  { label: string; color: string; dashed: boolean; short: string }
> = {
  supplies: { label: 'Supplies', color: '#58b88a', dashed: false, short: 'SUP' },
  commands: { label: 'Commands', color: '#d8b065', dashed: false, short: 'CMD' },
  defends: { label: 'Defends', color: '#64a6e3', dashed: true, short: 'DEF' },
  produces_for: { label: 'Produces For', color: '#c4864b', dashed: false, short: 'IND' },
  allied_with: { label: 'Allied With', color: '#8f9de8', dashed: true, short: 'ALY' },
  contested_by: { label: 'Contested By', color: '#e26c5e', dashed: true, short: 'WAR' },
  garrisons: { label: 'Garrisons', color: '#5298b8', dashed: false, short: 'GAR' },
  controls: { label: 'Controls', color: '#b8914a', dashed: false, short: 'CTL' },
  part_of: { label: 'Part Of', color: '#8d7bb8', dashed: true, short: 'PRT' },
  same_place: { label: 'Same Place', color: '#9a9488', dashed: true, short: 'LOC' },
};

export function resolveEntityAnchor(
  age: AgeEra,
  kind: GraphEntityKind,
  id: string
): LonLat | null {
  if (kind === 'unit') {
    const u = age.units.find((x) => x.id === id);
    return u ? [u.lon, u.lat] : null;
  }
  if (kind === 'node') {
    const n = age.nodes.find((x) => x.id === id);
    return n ? [n.lon, n.lat] : null;
  }
  if (kind === 'group') {
    const g = (age.groups || []).find((x) => x.id === id);
    if (!g) return null;
    return computeGroupSummary(g, age).centroid;
  }
  if (kind === 'zone') {
    const z = age.zones.find((x) => x.id === id);
    if (!z) return null;
    if (z.center) return z.center;
    if (z.pts && z.pts.length > 0) {
      let sx = 0;
      let sy = 0;
      for (const [x, y] of z.pts) {
        sx += x;
        sy += y;
      }
      return [sx / z.pts.length, sy / z.pts.length];
    }
  }
  return null;
}

export function resolveEntityLabel(
  age: AgeEra,
  kind: GraphEntityKind,
  id: string
): string {
  if (kind === 'unit') {
    return age.units.find((x) => x.id === id)?.label || 'Unknown Unit';
  }
  if (kind === 'node') {
    return age.nodes.find((x) => x.id === id)?.name || 'Unknown Node';
  }
  if (kind === 'group') {
    return (age.groups || []).find((x) => x.id === id)?.name || 'Unknown Group';
  }
  if (kind === 'zone') {
    return age.zones.find((x) => x.id === id)?.label || 'Unknown Zone';
  }
  return id;
}

export function getEntityEdges(
  age: AgeEra,
  kind: GraphEntityKind,
  id: string
): { incoming: GraphEdge[]; outgoing: GraphEdge[] } {
  const edges = age.edges || [];
  return {
    incoming: edges.filter((e) => e.toKind === kind && e.toId === id),
    outgoing: edges.filter((e) => e.fromKind === kind && e.fromId === id),
  };
}

export function getConnectedEntityIds(
  age: AgeEra,
  kind: GraphEntityKind,
  id: string
): Set<string> {
  const out = new Set<string>([`${kind}:${id}`]);
  for (const e of age.edges || []) {
    if (e.fromKind === kind && e.fromId === id) {
      out.add(`${e.toKind}:${e.toId}`);
    } else if (e.toKind === kind && e.toId === id) {
      out.add(`${e.fromKind}:${e.fromId}`);
    }
  }
  return out;
}

export interface UnitSupplyResolution {
  supplied: boolean;
  via: 'graph' | 'proximity' | 'none';
  sourceId: string | null;
  sourceLabel: string | null;
  hops: number;
  chain: string[];
}

export interface SupplyNetworkSummary {
  suppliedUnitIds: Set<string>;
  unsuppliedUnitIds: Set<string>;
  supplyEdgeCount: number;
  commandEdgeCount: number;
  unitPaths: Map<string, UnitSupplyResolution>;
}

const SUPPLY_NODE_CATEGORIES = new Set(['depot', 'base', 'oil', 'industry', 'airfield']);

/**
 * Multi-hop BFS Supply Network Analyzer:
 * - Follows transitive `supplies` and `produces_for` edges (Depot -> Hub -> Group -> Unit)
 * - Propagates supply into all `unit` members of any supplied `group`
 * - Guards against cycles deterministically
 */
export function analyzeSupplyNetwork(age: AgeEra): SupplyNetworkSummary {
  const edges = age.edges || [];
  const groupMap = new Map((age.groups || []).map((g) => [g.id, g]));
  const unitIds = new Set(age.units.map((u) => u.id));
  const nodeIds = new Set(age.nodes.map((n) => n.id));
  const zoneIds = new Set(age.zones.map((z) => z.id));

  const exists = (kind: GraphEntityKind, id: string): boolean => {
    if (kind === 'unit') return unitIds.has(id);
    if (kind === 'node') return nodeIds.has(id);
    if (kind === 'group') return groupMap.has(id);
    if (kind === 'zone') return zoneIds.has(id);
    return false;
  };

  let supplyEdgeCount = 0;
  let commandEdgeCount = 0;
  const adj = new Map<string, Array<{ toKey: string; toKind: GraphEntityKind; toId: string }>>();

  for (const e of edges) {
    if (!exists(e.fromKind, e.fromId) || !exists(e.toKind, e.toId)) continue;
    if (e.relation === 'commands') {
      commandEdgeCount++;
      continue;
    }
    if (e.relation === 'supplies' || e.relation === 'produces_for') {
      if (e.relation === 'supplies') supplyEdgeCount++;
      const fromKey = `${e.fromKind}:${e.fromId}`;
      const toKey = `${e.toKind}:${e.toId}`;
      if (!adj.has(fromKey)) adj.set(fromKey, []);
      adj.get(fromKey)!.push({ toKey, toKind: e.toKind, toId: e.toId });
    }
  }

  // Seed BFS from every source that originates a supply/produces edge
  const visited = new Map<string, { rootKey: string; hops: number; chain: string[] }>();
  const queue: Array<{ key: string; rootKey: string; hops: number; chain: string[] }> = [];

  for (const [fromKey] of adj.entries()) {
    const [fk, fid] = fromKey.split(':') as [GraphEntityKind, string];
    // Prefer logistics/production nodes and HQ units as primary roots
    const isNodeRoot =
      fk === 'node' &&
      SUPPLY_NODE_CATEGORIES.has(age.nodes.find((n) => n.id === fid)?.category || '');
    const isDirectSource = isNodeRoot || !Array.from(adj.values()).some((list) => list.some((x) => x.toKey === fromKey));
    if (isDirectSource) {
      const entry = { key: fromKey, rootKey: fromKey, hops: 0, chain: [fromKey] };
      visited.set(fromKey, { rootKey: fromKey, hops: 0, chain: [fromKey] });
      queue.push(entry);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = adj.get(cur.key) || [];
    for (const next of neighbors) {
      if (visited.has(next.toKey)) continue;
      const nextChain = [...cur.chain, next.toKey];
      const info = { rootKey: cur.rootKey, hops: cur.hops + 1, chain: nextChain };
      visited.set(next.toKey, info);
      queue.push({ key: next.toKey, ...info });

      // Propagate into group members
      if (next.toKind === 'group') {
        const g = groupMap.get(next.toId);
        if (g) {
          for (const m of g.members) {
            if (m.kind === 'unit') {
              const mk = `unit:${m.id}`;
              if (!visited.has(mk)) {
                const mInfo = { rootKey: cur.rootKey, hops: cur.hops + 1, chain: [...nextChain, mk] };
                visited.set(mk, mInfo);
                queue.push({ key: mk, ...mInfo });
              }
            }
          }
        }
      }
    }
  }

  const suppliedUnitIds = new Set<string>();
  const unsuppliedUnitIds = new Set<string>();
  const unitPaths = new Map<string, UnitSupplyResolution>();

  for (const u of age.units) {
    const hit = visited.get(`unit:${u.id}`);
    if (hit && hit.hops > 0) {
      suppliedUnitIds.add(u.id);
      const [rk, rid] = hit.rootKey.split(':') as [GraphEntityKind, string];
      unitPaths.set(u.id, {
        supplied: true,
        via: 'graph',
        sourceId: rid,
        sourceLabel: resolveEntityLabel(age, rk, rid),
        hops: hit.hops,
        chain: hit.chain,
      });
    } else {
      unsuppliedUnitIds.add(u.id);
      unitPaths.set(u.id, {
        supplied: false,
        via: 'none',
        sourceId: null,
        sourceLabel: null,
        hops: -1,
        chain: [],
      });
    }
  }

  return {
    suppliedUnitIds,
    unsuppliedUnitIds,
    supplyEdgeCount,
    commandEdgeCount,
    unitPaths,
  };
}

/**
 * Spatial fallback supply check for wargame play when relational edges aren't
 * wired for every unit: checks distance to friendly depot/base/port/oilfield.
 */
export function resolveUnitFieldSupply(
  age: AgeEra,
  unit: MilitaryUnit,
  graphSummary?: SupplyNetworkSummary,
  maxRadiusKm = 240
): UnitSupplyResolution {
  const g = graphSummary || analyzeSupplyNetwork(age);
  const direct = g.unitPaths.get(unit.id);
  if (direct?.supplied) return direct;

  let bestDist = Infinity;
  let bestNode: { id: string; name: string } | null = null;
  for (const n of age.nodes) {
    if (n.faction && n.faction !== unit.side) continue;
    const isHub =
      n.category === 'depot' ||
      n.category === 'base' ||
      n.category === 'airfield' ||
      n.category === 'oil' ||
      n.category === 'industry' ||
      (n.category === 'place' && (n.tier ?? 2) <= 1);
    if (!isHub) continue;
    const reach = Math.max(maxRadiusKm, n.radiusKm || 0);
    const d = haversineKm([unit.lon, unit.lat], [n.lon, n.lat]);
    if (d <= reach && d < bestDist) {
      bestDist = d;
      bestNode = { id: n.id, name: n.name };
    }
  }

  if (bestNode) {
    return {
      supplied: true,
      via: 'proximity',
      sourceId: bestNode.id,
      sourceLabel: bestNode.name,
      hops: 1,
      chain: [`node:${bestNode.id}`, `unit:${unit.id}`],
    };
  }

  return {
    supplied: false,
    via: 'none',
    sourceId: null,
    sourceLabel: null,
    hops: -1,
    chain: [],
  };
}

/**
 * High-level relational graph topology summary for diagnostics and Scenario briefing.
 */
export function analyzeRelationalGraph(age: AgeEra): {
  nodeCount: number;
  edgeCount: number;
  componentCount: number;
  commandRoots: string[];
  contestedCount: number;
} {
  const edges = age.edges || [];
  const adj = new Map<string, Set<string>>();
  const hasIncomingCmd = new Set<string>();
  const cmdSenders = new Set<string>();
  let contestedCount = 0;

  const ensure = (k: string) => {
    if (!adj.has(k)) adj.set(k, new Set());
    return adj.get(k)!;
  };

  for (const e of edges) {
    const a = `${e.fromKind}:${e.fromId}`;
    const b = `${e.toKind}:${e.toId}`;
    ensure(a).add(b);
    ensure(b).add(a);
    if (e.relation === 'commands') {
      cmdSenders.add(a);
      hasIncomingCmd.add(b);
    } else if (e.relation === 'contested_by') {
      contestedCount++;
    }
  }

  const visited = new Set<string>();
  let componentCount = 0;
  for (const k of adj.keys()) {
    if (visited.has(k)) continue;
    componentCount++;
    const stack = [k];
    while (stack.length) {
      const cur = stack.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) stack.push(nxt);
      }
    }
  }

  const commandRoots = Array.from(cmdSenders).filter((k) => !hasIncomingCmd.has(k));

  return {
    nodeCount: adj.size,
    edgeCount: edges.length,
    componentCount,
    commandRoots,
    contestedCount,
  };
}

// ---------------------------------------------------------------------------
// Multi-Modal Corridor Logistics Network & Weighted Dijkstra Pathfinder
// ---------------------------------------------------------------------------

export type CorridorMode = 'rail' | 'road' | 'sea' | 'pipeline' | 'supply' | 'edge';

export interface LogisticsPathResult {
  found: boolean;
  fromId: string;
  toId: string;
  fromLabel: string;
  toLabel: string;
  totalKm: number;
  effectiveCost: number;
  estHours: number;
  modes: CorridorMode[];
  waypoints: LonLat[];
  nodeChain: Array<{ id: string; name: string; lon: number; lat: number }>;
  lineIds: string[];
}

const CORRIDOR_WEIGHTS: Record<CorridorMode, { costPerKm: number; speedKmh: number }> = {
  rail: { costPerKm: 0.55, speedKmh: 45 },
  pipeline: { costPerKm: 0.6, speedKmh: 30 },
  sea: { costPerKm: 0.65, speedKmh: 22 },
  road: { costPerKm: 1.0, speedKmh: 32 },
  supply: { costPerKm: 1.0, speedKmh: 32 },
  edge: { costPerKm: 0.9, speedKmh: 34 },
};

const NODE_SNAP_RADIUS_KM = 38;
const JUNCTION_TRANSFER_RADIUS_KM = 12;
const INTERMEDIATE_NODE_MATCH_KM = 12;

function parseEntityKey(key: string): [GraphEntityKind, string] {
  const idx = key.indexOf(':');
  return [key.slice(0, idx) as GraphEntityKind, key.slice(idx + 1)];
}

function classifyLineCorridorMode(line: MapLine): CorridorMode | null {
  if (line.category === 'rail') return 'rail';
  if (line.category === 'oilFlow') return 'pipeline';
  if (line.category === 'supply') return 'supply';
  if (line.category === 'route') {
    const sub = (line.subtype || '').toLowerCase();
    if (sub === 'sea' || /sea|ferry|convoy|maritime|naval|port/.test(sub)) {
      return 'sea';
    }
    return 'road';
  }
  if (line.category === 'cargo') {
    const sub = (line.subtype || '').toLowerCase();
    if (sub === 'rail') return 'rail';
    if (sub === 'pipe' || sub === 'pipeline' || sub === 'oil') return 'pipeline';
    if (sub === 'sea' || sub === 'naval' || sub === 'ship' || /sea|maritime|convoy/.test(sub)) {
      return 'sea';
    }
    return 'road';
  }
  return null;
}

interface CorridorGraphEdge {
  to: string;
  km: number;
  cost: number;
  hours: number;
  mode: CorridorMode;
  lineId?: string;
  isTransfer?: boolean;
}

interface HeapItem {
  key: string;
  cost: number;
}

class DeterministicMinHeap {
  private data: HeapItem[] = [];

  get size(): number {
    return this.data.length;
  }

  push(item: HeapItem): void {
    this.data.push(item);
    this.siftUp(this.data.length - 1);
  }

  pop(): HeapItem | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0];
    const last = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private less(a: HeapItem, b: HeapItem): boolean {
    if (a.cost !== b.cost) return a.cost < b.cost;
    return a.key < b.key;
  }

  private siftUp(idx: number): void {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(this.data[i], this.data[parent])) break;
      const tmp = this.data[i];
      this.data[i] = this.data[parent];
      this.data[parent] = tmp;
      i = parent;
    }
  }

  private siftDown(idx: number): void {
    let i = idx;
    const n = this.data.length;
    while (true) {
      let smallest = i;
      const left = (i << 1) + 1;
      const right = left + 1;
      if (left < n && this.less(this.data[left], this.data[smallest])) smallest = left;
      if (right < n && this.less(this.data[right], this.data[smallest])) smallest = right;
      if (smallest === i) break;
      const tmp = this.data[i];
      this.data[i] = this.data[smallest];
      this.data[smallest] = tmp;
      i = smallest;
    }
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Finds the minimum effective-cost multi-modal logistics path between two MapNodes
 * using deterministic Dijkstra over authored MapLines (`rail`, `route`, `supply`,
 * `oilFlow`, `cargo`), node snapping within 38 km, and `supplies`/`produces_for` GraphEdges.
 */
export function findLogisticsPath(
  age: AgeEra,
  fromNodeId: string,
  toNodeId: string,
  opts?: { allowedModes?: CorridorMode[]; factionFilter?: string }
): LogisticsPathResult {
  const nodeMap = new Map<string, MapNode>(age.nodes.map((n) => [n.id, n]));
  const fromNode = nodeMap.get(fromNodeId);
  const toNode = nodeMap.get(toNodeId);

  const emptyResult = (found: boolean): LogisticsPathResult => ({
    found,
    fromId: fromNodeId,
    toId: toNodeId,
    fromLabel: fromNode?.name || 'Unknown Node',
    toLabel: toNode?.name || 'Unknown Node',
    totalKm: 0,
    effectiveCost: 0,
    estHours: 0,
    modes: [],
    waypoints: found && fromNode ? [[fromNode.lon, fromNode.lat]] : [],
    nodeChain:
      found && fromNode
        ? [{ id: fromNode.id, name: fromNode.name, lon: fromNode.lon, lat: fromNode.lat }]
        : [],
    lineIds: [],
  });

  if (!fromNode || !toNode) return emptyResult(false);
  if (fromNodeId === toNodeId) return emptyResult(true);

  const allowedModes = opts?.allowedModes ? new Set<CorridorMode>(opts.allowedModes) : null;
  const factionFilter = opts?.factionFilter;

  const isNodeAllowed = (n: MapNode): boolean => {
    if (!factionFilter) return true;
    if (n.id === fromNodeId || n.id === toNodeId) return true;
    return !n.faction || n.faction === factionFilter;
  };

  const coords = new Map<string, LonLat>();
  const adj = new Map<string, CorridorGraphEdge[]>();
  const addEdge = (from: string, edge: CorridorGraphEdge) => {
    let list = adj.get(from);
    if (!list) {
      list = [];
      adj.set(from, list);
    }
    list.push(edge);
  };
  const addBidirectional = (
    a: string,
    b: string,
    km: number,
    cost: number,
    hours: number,
    mode: CorridorMode,
    lineId?: string,
    isTransfer?: boolean
  ) => {
    addEdge(a, { to: b, km, cost, hours, mode, lineId, isTransfer });
    addEdge(b, { to: a, km, cost, hours, mode, lineId, isTransfer });
  };

  const eligibleNodes: MapNode[] = [];
  for (const n of age.nodes) {
    if (!isNodeAllowed(n)) continue;
    eligibleNodes.push(n);
    coords.set(`node:${n.id}`, [n.lon, n.lat]);
  }

  // Track polyline vertices in a 0.25-degree spatial grid for fast cross-line junction transfers
  interface PolyVertexRef {
    key: string;
    lineId: string;
    coord: LonLat;
    mode: CorridorMode;
    isEndpoint: boolean;
  }
  const vertexGrid = new Map<string, PolyVertexRef[]>();
  const allPolyVertices: PolyVertexRef[] = [];
  const vertexNearestNode = new Map<string, { node: MapNode; distKm: number }>();

  const gridCell = (lon: number, lat: number): [number, number] => [
    Math.floor(lon * 4),
    Math.floor(lat * 4),
  ];

  // 1. Add corridor MapLines and snap eligible MapNodes within 38 km
  for (const line of age.lines || []) {
    if (!Array.isArray(line.pts) || line.pts.length < 2) continue;
    const mode = classifyLineCorridorMode(line);
    if (!mode) continue;
    if (allowedModes && !allowedModes.has(mode)) continue;
    if (factionFilter && line.side && line.side !== factionFilter) continue;

    const weights = CORRIDOR_WEIGHTS[mode];
    const pts = line.pts;

    // Bounding box of the line for fast pre-filter before node snapping
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p[0] < minLon) minLon = p[0];
      if (p[0] > maxLon) maxLon = p[0];
      if (p[1] < minLat) minLat = p[1];
      if (p[1] > maxLat) maxLat = p[1];

      const vKey = `pt:${line.id}:${i}`;
      coords.set(vKey, p);
      const ref: PolyVertexRef = {
        key: vKey,
        lineId: line.id,
        coord: p,
        mode,
        isEndpoint: i === 0 || i === pts.length - 1,
      };
      allPolyVertices.push(ref);
      const [gx, gy] = gridCell(p[0], p[1]);
      const cellKey = `${gx},${gy}`;
      let bucket = vertexGrid.get(cellKey);
      if (!bucket) {
        bucket = [];
        vertexGrid.set(cellKey, bucket);
      }
      bucket.push(ref);

      if (i > 0) {
        const prevKey = `pt:${line.id}:${i - 1}`;
        const km = haversineKm(pts[i - 1], p);
        addBidirectional(
          prevKey,
          vKey,
          km,
          km * weights.costPerKm,
          km / weights.speedKmh,
          mode,
          line.id,
          false
        );
      }
    }

    // Snap each eligible node to its nearest vertex on this line if within 38 km
    const padLon = 0.6; // ~45-66 km padding at mid-latitudes
    const padLat = 0.4; // ~44 km padding
    for (const n of eligibleNodes) {
      if (
        n.lon < minLon - padLon ||
        n.lon > maxLon + padLon ||
        n.lat < minLat - padLat ||
        n.lat > maxLat + padLat
      ) {
        continue;
      }
      let bestIdx = -1;
      let bestDist = Infinity;
      const nCoord: LonLat = [n.lon, n.lat];
      for (let i = 0; i < pts.length; i++) {
        const d = haversineKm(nCoord, pts[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0 && bestDist <= NODE_SNAP_RADIUS_KM) {
        const vKey = `pt:${line.id}:${bestIdx}`;
        const effKm = bestDist < 0.05 ? 0 : bestDist;
        addBidirectional(
          `node:${n.id}`,
          vKey,
          effKm,
          effKm * CORRIDOR_WEIGHTS.road.costPerKm,
          effKm / CORRIDOR_WEIGHTS.road.speedKmh,
          mode,
          undefined,
          true
        );
        if (bestDist <= INTERMEDIATE_NODE_MATCH_KM) {
          const cur = vertexNearestNode.get(vKey);
          if (!cur || bestDist < cur.distKm) {
            vertexNearestNode.set(vKey, { node: n, distKm: bestDist });
          }
        }
      }
    }
  }

  // 2. Connect nearby cross-line vertices within 12 km so corridors transfer smoothly at junctions
  const linkedCrossPairs = new Set<string>();
  for (const v of allPolyVertices) {
    const [gx, gy] = gridCell(v.coord[0], v.coord[1]);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = vertexGrid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other.lineId === v.lineId) continue;
          const pairKey = v.key < other.key ? `${v.key}|${other.key}` : `${other.key}|${v.key}`;
          if (linkedCrossPairs.has(pairKey)) continue;
          const d = haversineKm(v.coord, other.coord);
          if (d <= JUNCTION_TRANSFER_RADIUS_KM) {
            linkedCrossPairs.add(pairKey);
            const effKm = d < 0.05 ? 0 : d;
            addBidirectional(
              v.key,
              other.key,
              effKm,
              effKm * CORRIDOR_WEIGHTS.road.costPerKm,
              effKm / CORRIDOR_WEIGHTS.road.speedKmh,
              other.mode,
              undefined,
              true
            );
          }
        }
      }
    }
  }

  // 3. Add relational GraphEdges (`supplies`, `produces_for`, plus zero-cost `same_place` transfers)
  const allowGraphEdgeMode = !allowedModes || allowedModes.has('edge');
  for (const e of age.edges || []) {
    if (e.fromKind !== 'node' || e.toKind !== 'node') continue;
    const a = nodeMap.get(e.fromId);
    const b = nodeMap.get(e.toId);
    if (!a || !b || !isNodeAllowed(a) || !isNodeAllowed(b)) continue;

    if (e.relation === 'same_place') {
      const km = haversineKm([a.lon, a.lat], [b.lon, b.lat]);
      const effKm = km < 0.05 ? 0 : km;
      addBidirectional(
        `node:${a.id}`,
        `node:${b.id}`,
        effKm,
        effKm * 0.5,
        effKm / 32,
        'edge',
        undefined,
        true
      );
      continue;
    }

    if (allowGraphEdgeMode && (e.relation === 'supplies' || e.relation === 'produces_for')) {
      const km = haversineKm([a.lon, a.lat], [b.lon, b.lat]);
      addBidirectional(
        `node:${a.id}`,
        `node:${b.id}`,
        km,
        km * CORRIDOR_WEIGHTS.edge.costPerKm,
        km / CORRIDOR_WEIGHTS.edge.speedKmh,
        'edge',
        undefined,
        false
      );
    }
  }

  // 4. Deterministic Dijkstra
  const startKey = `node:${fromNodeId}`;
  const goalKey = `node:${toNodeId}`;
  const distCost = new Map<string, number>([[startKey, 0]]);
  const prev = new Map<string, { from: string; edge: CorridorGraphEdge }>();
  const settled = new Set<string>();
  const heap = new DeterministicMinHeap();
  heap.push({ key: startKey, cost: 0 });

  while (heap.size > 0) {
    const cur = heap.pop()!;
    if (settled.has(cur.key)) continue;
    settled.add(cur.key);
    if (cur.key === goalKey) break;

    const neighbors = adj.get(cur.key);
    if (!neighbors) continue;
    for (const edge of neighbors) {
      if (settled.has(edge.to)) continue;
      const nextCost = cur.cost + edge.cost;
      const known = distCost.get(edge.to);
      if (known === undefined || nextCost < known - 1e-9) {
        distCost.set(edge.to, nextCost);
        prev.set(edge.to, { from: cur.key, edge });
        heap.push({ key: edge.to, cost: nextCost });
      }
    }
  }

  if (!settled.has(goalKey)) {
    return emptyResult(false);
  }

  // 5. Reconstruct waypoints, node chain, corridor modes, line IDs, and totals
  const steps: Array<{ from: string; to: string; edge: CorridorGraphEdge }> = [];
  let cursor = goalKey;
  while (cursor !== startKey) {
    const step = prev.get(cursor);
    if (!step) return emptyResult(false);
    steps.push({ from: step.from, to: cursor, edge: step.edge });
    cursor = step.from;
  }
  steps.reverse();

  let totalKm = 0;
  let effectiveCost = 0;
  let estHours = 0;
  const modes: CorridorMode[] = [];
  const modeSeen = new Set<CorridorMode>();
  const lineIds: string[] = [];
  const lineSeen = new Set<string>();
  const waypoints: LonLat[] = [];
  const nodeChain: Array<{ id: string; name: string; lon: number; lat: number }> = [];
  const seenChainIds = new Set<string>();

  const pushWaypoint = (pt: LonLat | undefined) => {
    if (!pt) return;
    if (waypoints.length === 0) {
      waypoints.push([pt[0], pt[1]]);
      return;
    }
    const last = waypoints[waypoints.length - 1];
    if (haversineKm(last, pt) >= 0.01) {
      waypoints.push([pt[0], pt[1]]);
    }
  };

  const pushChainNode = (n: MapNode | undefined) => {
    if (!n || seenChainIds.has(n.id)) return;
    seenChainIds.add(n.id);
    nodeChain.push({ id: n.id, name: n.name, lon: n.lon, lat: n.lat });
  };

  pushWaypoint([fromNode.lon, fromNode.lat]);
  pushChainNode(fromNode);

  for (const s of steps) {
    totalKm += s.edge.km;
    effectiveCost += s.edge.cost;
    estHours += s.edge.hours;

    if (!s.edge.isTransfer && !modeSeen.has(s.edge.mode)) {
      modeSeen.add(s.edge.mode);
      modes.push(s.edge.mode);
    }
    if (s.edge.lineId && !lineSeen.has(s.edge.lineId)) {
      lineSeen.add(s.edge.lineId);
      lineIds.push(s.edge.lineId);
    }

    pushWaypoint(coords.get(s.to));

    if (s.to.startsWith('node:')) {
      pushChainNode(nodeMap.get(s.to.slice(5)));
    } else {
      const snapped = vertexNearestNode.get(s.to);
      if (snapped) pushChainNode(snapped.node);
    }
  }

  // Ensure destination node & waypoint are explicitly closed out
  pushWaypoint([toNode.lon, toNode.lat]);
  pushChainNode(toNode);

  // If the entire path consisted solely of transfer snaps (e.g., co-located nodes), record fallback mode if non-zero
  if (modes.length === 0 && totalKm > 0 && steps.length > 0) {
    modes.push(steps[0].edge.mode);
  }

  return {
    found: true,
    fromId: fromNodeId,
    toId: toNodeId,
    fromLabel: fromNode.name,
    toLabel: toNode.name,
    totalKm: round2(totalKm),
    effectiveCost: round2(effectiveCost),
    estHours: round2(estHours),
    modes,
    waypoints,
    nodeChain,
    lineIds,
  };
}

// ---------------------------------------------------------------------------
// Bottleneck & Choke-Point Analyzer
// ---------------------------------------------------------------------------

export interface ChokePointReport {
  entityKind: GraphEntityKind;
  entityId: string;
  label: string;
  lon: number;
  lat: number;
  degree: number;
  dependentUnits: number;
  dependentNodes: number;
  criticalityScore: number;
  reason: string;
}

const STRATEGIC_HUB_NODE_CATEGORIES = new Set([
  'depot',
  'crossing',
  'base',
  'oil',
  'industry',
  'airfield',
  'fort',
]);

function simulateSupplyReach(
  age: AgeEra,
  adj: Map<string, Array<{ toKey: string; toKind: GraphEntityKind; toId: string }>>,
  roots: string[],
  excludeKey?: string
): { units: Set<string>; nodes: Set<string> } {
  const groupMap = new Map((age.groups || []).map((g) => [g.id, g]));
  const visited = new Set<string>();
  const queue: string[] = [];

  for (const r of roots) {
    if (r === excludeKey || visited.has(r)) continue;
    visited.add(r);
    queue.push(r);
  }

  const units = new Set<string>();
  const nodes = new Set<string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = adj.get(cur) || [];
    for (const next of neighbors) {
      if (next.toKey === excludeKey || visited.has(next.toKey)) continue;
      visited.add(next.toKey);
      queue.push(next.toKey);
      if (next.toKind === 'unit') units.add(next.toId);
      else if (next.toKind === 'node') nodes.add(next.toId);
      else if (next.toKind === 'group') {
        const g = groupMap.get(next.toId);
        if (g) {
          for (const m of g.members) {
            const mk = `${m.kind}:${m.id}`;
            if (mk === excludeKey || visited.has(mk)) continue;
            visited.add(mk);
            queue.push(mk);
            if (m.kind === 'unit') units.add(m.id);
            else if (m.kind === 'node') nodes.add(m.id);
          }
        }
      }
    }
  }

  return { units, nodes };
}

function countConnectedComponents(
  undirectedAdj: Map<string, Set<string>>,
  excludeKey?: string
): number {
  const visited = new Set<string>();
  let count = 0;
  for (const k of undirectedAdj.keys()) {
    if (k === excludeKey || visited.has(k)) continue;
    count++;
    const stack = [k];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === excludeKey || visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of undirectedAdj.get(cur) || []) {
        if (nxt !== excludeKey && !visited.has(nxt)) stack.push(nxt);
      }
    }
  }
  return count;
}

/**
 * Identifies single-point-of-failure hubs (depots, crossings, ports, HQs, refineries)
 * by evaluating downstream supply & command loss when each candidate is removed,
 * combined with relational degree and transport corridor intersections.
 */
export function analyzeNetworkBottlenecks(age: AgeEra, limit = 10): ChokePointReport[] {
  const edges = age.edges || [];
  const supplyAdj = new Map<string, Array<{ toKey: string; toKind: GraphEntityKind; toId: string }>>();
  const supplyInDeg = new Map<string, number>();
  const cmdAdj = new Map<string, string[]>();
  const undirectedAdj = new Map<string, Set<string>>();
  const edgeDegreeMap = new Map<string, number>();

  const ensureUndirected = (k: string) => {
    let s = undirectedAdj.get(k);
    if (!s) {
      s = new Set();
      undirectedAdj.set(k, s);
    }
    return s;
  };

  const nodeMap = new Map(age.nodes.map((n) => [n.id, n]));
  const unitMap = new Map(age.units.map((u) => [u.id, u]));
  const groupIds = new Set((age.groups || []).map((g) => g.id));
  const zoneIds = new Set(age.zones.map((z) => z.id));

  const exists = (kind: GraphEntityKind, id: string): boolean => {
    if (kind === 'unit') return unitMap.has(id);
    if (kind === 'node') return nodeMap.has(id);
    if (kind === 'group') return groupIds.has(id);
    if (kind === 'zone') return zoneIds.has(id);
    return false;
  };

  for (const e of edges) {
    if (!exists(e.fromKind, e.fromId) || !exists(e.toKind, e.toId)) continue;
    const fromKey = `${e.fromKind}:${e.fromId}`;
    const toKey = `${e.toKind}:${e.toId}`;
    edgeDegreeMap.set(fromKey, (edgeDegreeMap.get(fromKey) || 0) + 1);
    edgeDegreeMap.set(toKey, (edgeDegreeMap.get(toKey) || 0) + 1);
    ensureUndirected(fromKey).add(toKey);
    ensureUndirected(toKey).add(fromKey);

    if (e.relation === 'supplies' || e.relation === 'produces_for') {
      let list = supplyAdj.get(fromKey);
      if (!list) {
        list = [];
        supplyAdj.set(fromKey, list);
      }
      list.push({ toKey, toKind: e.toKind, toId: e.toId });
      supplyInDeg.set(toKey, (supplyInDeg.get(toKey) || 0) + 1);
    } else if (e.relation === 'commands') {
      let list = cmdAdj.get(fromKey);
      if (!list) {
        list = [];
        cmdAdj.set(fromKey, list);
      }
      list.push(toKey);
    }
  }

  // Determine true supply roots (in-degree 0 sources, plus cycle roots in supply node categories)
  const supplyRoots: string[] = [];
  for (const fromKey of supplyAdj.keys()) {
    if ((supplyInDeg.get(fromKey) || 0) === 0) {
      supplyRoots.push(fromKey);
    }
  }
  if (supplyRoots.length === 0 && supplyAdj.size > 0) {
    for (const fromKey of supplyAdj.keys()) {
      const [fk, fid] = parseEntityKey(fromKey);
      if (fk === 'node' && SUPPLY_NODE_CATEGORIES.has(nodeMap.get(fid)?.category || '')) {
        supplyRoots.push(fromKey);
      }
    }
    if (supplyRoots.length === 0) {
      supplyRoots.push(Array.from(supplyAdj.keys())[0]);
    }
  }

  const baselineSupply = simulateSupplyReach(age, supplyAdj, supplyRoots);
  const baselineComponents = countConnectedComponents(undirectedAdj);

  // Corridor intersection degree per MapNode (distinct logistics lines within 38 km)
  const corridorLines = (age.lines || []).filter(
    (l) => Array.isArray(l.pts) && l.pts.length >= 2 && classifyLineCorridorMode(l) !== null
  );
  const corridorDegreeByNode = new Map<string, number>();
  for (const line of corridorLines) {
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const p of line.pts) {
      if (p[0] < minLon) minLon = p[0];
      if (p[0] > maxLon) maxLon = p[0];
      if (p[1] < minLat) minLat = p[1];
      if (p[1] > maxLat) maxLat = p[1];
    }
    for (const n of age.nodes) {
      if (
        n.lon < minLon - 0.6 ||
        n.lon > maxLon + 0.6 ||
        n.lat < minLat - 0.4 ||
        n.lat > maxLat + 0.4
      ) {
        continue;
      }
      const nc: LonLat = [n.lon, n.lat];
      let touches = false;
      for (const p of line.pts) {
        if (haversineKm(nc, p) <= NODE_SNAP_RADIUS_KM) {
          touches = true;
          break;
        }
      }
      if (touches) {
        corridorDegreeByNode.set(n.id, (corridorDegreeByNode.get(n.id) || 0) + 1);
      }
    }
  }

  // Collect candidate entities to score
  const candidateKeys = new Set<string>(edgeDegreeMap.keys());
  for (const [nid, deg] of corridorDegreeByNode.entries()) {
    const n = nodeMap.get(nid);
    if (deg >= 2 || (deg >= 1 && n && STRATEGIC_HUB_NODE_CATEGORIES.has(n.category))) {
      candidateKeys.add(`node:${nid}`);
    }
  }
  for (const u of age.units) {
    if (u.type === 'hq' && (edgeDegreeMap.get(`unit:${u.id}`) || 0) > 0) {
      candidateKeys.add(`unit:${u.id}`);
    }
  }

  const groupMap = new Map((age.groups || []).map((g) => [g.id, g]));
  const reports: ChokePointReport[] = [];

  for (const key of candidateKeys) {
    const [kind, id] = parseEntityKey(key);
    const anchor = resolveEntityAnchor(age, kind, id);
    if (!anchor) continue;

    const edgeDeg = edgeDegreeMap.get(key) || 0;
    const corridorDeg = kind === 'node' ? corridorDegreeByNode.get(id) || 0 : 0;
    const degree = edgeDeg + corridorDeg;

    // 1. Supply loss if candidate is removed
    const withoutSupply = simulateSupplyReach(age, supplyAdj, supplyRoots, key);
    const lostUnits = new Set<string>();
    const lostNodes = new Set<string>();
    for (const uid of baselineSupply.units) {
      if (kind === 'unit' && uid === id) continue;
      if (!withoutSupply.units.has(uid)) lostUnits.add(uid);
    }
    for (const nid of baselineSupply.nodes) {
      if (kind === 'node' && nid === id) continue;
      if (!withoutSupply.nodes.has(nid)) lostNodes.add(nid);
    }

    // 2. Downstream command reach for HQs / command roots
    if (cmdAdj.has(key)) {
      const cmdVisited = new Set<string>([key]);
      const q = [key];
      while (q.length > 0) {
        const cur = q.shift()!;
        for (const nxt of cmdAdj.get(cur) || []) {
          if (cmdVisited.has(nxt)) continue;
          cmdVisited.add(nxt);
          q.push(nxt);
          const [nk, nid] = parseEntityKey(nxt);
          if (nk === 'unit') lostUnits.add(nid);
          else if (nk === 'node') lostNodes.add(nid);
          else if (nk === 'group') {
            const g = groupMap.get(nid);
            if (g) {
              for (const m of g.members) {
                if (m.kind === 'unit') lostUnits.add(m.id);
                else if (m.kind === 'node') lostNodes.add(m.id);
              }
            }
          }
        }
      }
    }

    // 3. Articulation check on undirected relational graph
    const splitsComponent =
      edgeDeg >= 2 && countConnectedComponents(undirectedAdj, key) > baselineComponents;

    const dependentUnits = lostUnits.size;
    const dependentNodes = lostNodes.size;

    const isStrategicRole =
      (kind === 'node' && STRATEGIC_HUB_NODE_CATEGORIES.has(nodeMap.get(id)?.category || '')) ||
      (kind === 'unit' && unitMap.get(id)?.type === 'hq');

    if (dependentUnits === 0 && dependentNodes === 0 && degree < 2 && !splitsComponent) {
      continue;
    }

    const criticalityScore =
      Math.round(
        (dependentUnits * 25 +
          dependentNodes * 12 +
          edgeDeg * 6 +
          corridorDeg * 8 +
          (splitsComponent ? 15 : 0) +
          (isStrategicRole && (dependentUnits > 0 || dependentNodes > 0 || degree >= 2) ? 10 : 0)) *
          10
      ) / 10;

    if (criticalityScore <= 0) continue;

    const reasons: string[] = [];
    if (dependentUnits > 0 || dependentNodes > 0) {
      const parts: string[] = [];
      if (dependentUnits > 0) parts.push(`${dependentUnits} unit(s)`);
      if (dependentNodes > 0) parts.push(`${dependentNodes} node(s)`);
      reasons.push(`Removal disrupts ${parts.join(' & ')}`);
    }
    if (splitsComponent) {
      reasons.push('graph articulation point');
    }
    if (corridorDeg >= 2) {
      reasons.push(`${corridorDeg} transport corridors converge`);
    } else if (edgeDeg >= 2 && reasons.length === 0) {
      reasons.push(`high relational degree (${edgeDeg})`);
    }

    reports.push({
      entityKind: kind,
      entityId: id,
      label: resolveEntityLabel(age, kind, id),
      lon: anchor[0],
      lat: anchor[1],
      degree,
      dependentUnits,
      dependentNodes,
      criticalityScore,
      reason: reasons.join('; ') || 'Network hub',
    });
  }

  reports.sort((a, b) => {
    if (b.criticalityScore !== a.criticalityScore) return b.criticalityScore - a.criticalityScore;
    if (b.dependentUnits !== a.dependentUnits) return b.dependentUnits - a.dependentUnits;
    if (b.degree !== a.degree) return b.degree - a.degree;
    return a.entityId.localeCompare(b.entityId);
  });

  return reports.slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------
// Command Hierarchy & Group-to-Group Topology
// ---------------------------------------------------------------------------

export interface CommandTreeNode {
  key: string;
  kind: GraphEntityKind;
  id: string;
  label: string;
  side?: string;
  relationFromParent?: RelationType;
  children: CommandTreeNode[];
}

const KIND_SORT_ORDER: Record<GraphEntityKind, number> = {
  group: 0,
  unit: 1,
  node: 2,
  zone: 3,
};

function resolveEntitySide(age: AgeEra, kind: GraphEntityKind, id: string): string | undefined {
  if (kind === 'unit') return age.units.find((u) => u.id === id)?.side;
  if (kind === 'node') return age.nodes.find((n) => n.id === id)?.faction;
  if (kind === 'group') return (age.groups || []).find((g) => g.id === id)?.side;
  if (kind === 'zone') return age.zones.find((z) => z.id === id)?.side;
  return undefined;
}

function entityExistsInAge(age: AgeEra, kind: GraphEntityKind, id: string): boolean {
  if (kind === 'unit') return age.units.some((u) => u.id === id);
  if (kind === 'node') return age.nodes.some((n) => n.id === id);
  if (kind === 'group') return (age.groups || []).some((g) => g.id === id);
  if (kind === 'zone') return age.zones.some((z) => z.id === id);
  return false;
}

/**
 * Builds cycle-safe command trees across `commands` edges, `part_of` edges,
 * and `EntityGroup.members` containment.
 */
export function buildCommandHierarchy(age: AgeEra): CommandTreeNode[] {
  const edges = age.edges || [];
  const groups = age.groups || [];

  // Map parentKey -> Map<childKey, RelationType>
  const childrenMap = new Map<string, Map<string, RelationType>>();
  const parentsMap = new Map<string, Set<string>>();
  const participants = new Set<string>();

  const registerLink = (parentKey: string, childKey: string, rel: RelationType) => {
    if (parentKey === childKey) return;
    const [pk, pid] = parseEntityKey(parentKey);
    const [ck, cid] = parseEntityKey(childKey);
    if (!entityExistsInAge(age, pk, pid) || !entityExistsInAge(age, ck, cid)) return;

    participants.add(parentKey);
    participants.add(childKey);

    let childEdges = childrenMap.get(parentKey);
    if (!childEdges) {
      childEdges = new Map();
      childrenMap.set(parentKey, childEdges);
    }
    // Prefer 'commands' over 'part_of' when both connect the exact same pair
    if (!childEdges.has(childKey) || rel === 'commands') {
      childEdges.set(childKey, rel);
    }

    let pSet = parentsMap.get(childKey);
    if (!pSet) {
      pSet = new Set();
      parentsMap.set(childKey, pSet);
    }
    pSet.add(parentKey);
  };

  // Track direct command links first so intra-group subordinate units nest cleanly under their group HQ
  const commandParentsByChild = new Map<string, Set<string>>();
  for (const e of edges) {
    if (e.relation === 'commands') {
      const pKey = `${e.fromKind}:${e.fromId}`;
      const cKey = `${e.toKind}:${e.toId}`;
      registerLink(pKey, cKey, 'commands');
      let set = commandParentsByChild.get(cKey);
      if (!set) {
        set = new Set();
        commandParentsByChild.set(cKey, set);
      }
      set.add(pKey);
    } else if (e.relation === 'part_of') {
      // "from part_of to" means `to` is the parent container of `from`
      registerLink(`${e.toKind}:${e.toId}`, `${e.fromKind}:${e.fromId}`, 'part_of');
    }
  }

  for (const g of groups) {
    const gKey = `group:${g.id}`;
    const memberKeys = new Set(g.members.map((m) => `${m.kind}:${m.id}`));
    for (const m of g.members) {
      const mKey = `${m.kind}:${m.id}`;
      // If another member inside the same group directly commands this member, nest under that commander instead of duplicating directly under the group
      const cmdParents = commandParentsByChild.get(mKey);
      const commandedInsideGroup =
        cmdParents && Array.from(cmdParents).some((pk) => pk !== mKey && memberKeys.has(pk));
      if (!commandedInsideGroup) {
        registerLink(gKey, mKey, 'part_of');
      }
    }
  }

  const labelCache = new Map<string, string>();
  const getLabel = (k: string): string => {
    let lbl = labelCache.get(k);
    if (lbl === undefined) {
      const [kind, id] = parseEntityKey(k);
      lbl = resolveEntityLabel(age, kind, id);
      labelCache.set(k, lbl);
    }
    return lbl;
  };

  const sortKeys = (keys: string[]): string[] =>
    keys.sort((a, b) => {
      const [ak] = parseEntityKey(a);
      const [bk] = parseEntityKey(b);
      if (KIND_SORT_ORDER[ak] !== KIND_SORT_ORDER[bk]) {
        return KIND_SORT_ORDER[ak] - KIND_SORT_ORDER[bk];
      }
      const cmp = getLabel(a).localeCompare(getLabel(b));
      return cmp !== 0 ? cmp : a.localeCompare(b);
    });

  const globallyVisited = new Set<string>();

  const buildNode = (
    key: string,
    relationFromParent: RelationType | undefined,
    ancestors: Set<string>
  ): CommandTreeNode => {
    globallyVisited.add(key);
    const [kind, id] = parseEntityKey(key);
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(key);

    const rawChildren = childrenMap.get(key);
    const childKeys = rawChildren ? sortKeys(Array.from(rawChildren.keys())) : [];
    const children: CommandTreeNode[] = [];
    for (const ck of childKeys) {
      if (nextAncestors.has(ck)) continue; // Cycle guard
      children.push(buildNode(ck, rawChildren!.get(ck), nextAncestors));
    }

    return {
      key,
      kind,
      id,
      label: getLabel(key),
      side: resolveEntitySide(age, kind, id),
      relationFromParent,
      children,
    };
  };

  // 1. Natural roots (in-degree 0)
  const naturalRoots = sortKeys(
    Array.from(participants).filter((k) => (parentsMap.get(k)?.size || 0) === 0)
  );
  const trees: CommandTreeNode[] = [];
  for (const rootKey of naturalRoots) {
    trees.push(buildNode(rootKey, undefined, new Set()));
  }

  // 2. Break any pure cycles that had no in-degree-0 root
  while (globallyVisited.size < participants.size) {
    const remaining = Array.from(participants).filter((k) => !globallyVisited.has(k));
    remaining.sort((a, b) => {
      const degDiff = (childrenMap.get(b)?.size || 0) - (childrenMap.get(a)?.size || 0);
      if (degDiff !== 0) return degDiff;
      return a.localeCompare(b);
    });
    if (remaining.length === 0) break;
    trees.push(buildNode(remaining[0], undefined, new Set()));
  }

  return trees;
}

export interface GroupRelationSummary {
  fromGroupId: string;
  fromName: string;
  toGroupId: string;
  toName: string;
  relations: RelationType[];
  edgeCount: number;
}

/**
 * Rolls up both direct group-to-group edges AND member-to-member / group-to-member edges
 * into an inter-formation topology summary.
 */
export function analyzeGroupRelations(age: AgeEra): GroupRelationSummary[] {
  const groups = age.groups || [];
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const memberToGroups = new Map<string, Set<string>>();

  const addMembership = (entityKey: string, groupId: string) => {
    if (!groupMap.has(groupId)) return;
    let set = memberToGroups.get(entityKey);
    if (!set) {
      set = new Set();
      memberToGroups.set(entityKey, set);
    }
    set.add(groupId);
  };

  for (const g of groups) {
    for (const m of g.members) {
      addMembership(`${m.kind}:${m.id}`, g.id);
    }
  }
  for (const u of age.units) {
    if (u.groupId) addMembership(`unit:${u.id}`, u.groupId);
  }
  for (const n of age.nodes) {
    if (n.groupId) addMembership(`node:${n.id}`, n.groupId);
  }

  const resolveGroups = (kind: GraphEntityKind, id: string): string[] => {
    if (kind === 'group') return groupMap.has(id) ? [id] : [];
    if (kind === 'unit' || kind === 'node') {
      return Array.from(memberToGroups.get(`${kind}:${id}`) || []);
    }
    return [];
  };

  const agg = new Map<
    string,
    { fromGroupId: string; toGroupId: string; relations: Set<RelationType>; edgeCount: number }
  >();

  for (const e of age.edges || []) {
    const fromGroups = resolveGroups(e.fromKind, e.fromId);
    const toGroups = resolveGroups(e.toKind, e.toId);
    if (fromGroups.length === 0 || toGroups.length === 0) continue;

    for (const fg of fromGroups) {
      for (const tg of toGroups) {
        if (fg === tg) continue; // Inter-group topology only
        const pairKey = `${fg}->${tg}`;
        let entry = agg.get(pairKey);
        if (!entry) {
          entry = {
            fromGroupId: fg,
            toGroupId: tg,
            relations: new Set<RelationType>(),
            edgeCount: 0,
          };
          agg.set(pairKey, entry);
        }
        entry.relations.add(e.relation);
        entry.edgeCount++;
      }
    }
  }

  return Array.from(agg.values())
    .map((x) => ({
      fromGroupId: x.fromGroupId,
      fromName: groupMap.get(x.fromGroupId)?.name || x.fromGroupId,
      toGroupId: x.toGroupId,
      toName: groupMap.get(x.toGroupId)?.name || x.toGroupId,
      relations: Array.from(x.relations).sort(),
      edgeCount: x.edgeCount,
    }))
    .sort((a, b) => {
      if (b.edgeCount !== a.edgeCount) return b.edgeCount - a.edgeCount;
      const cmp = a.fromGroupId.localeCompare(b.fromGroupId);
      return cmp !== 0 ? cmp : a.toGroupId.localeCompare(b.toGroupId);
    });
}

// ---------------------------------------------------------------------------
// Smart Auto-Wire Assistant
// ---------------------------------------------------------------------------

const LOGISTICS_SOURCE_CATEGORIES = new Set(['depot', 'base', 'oil']);
const DEFENDABLE_SITE_CATEGORIES = new Set(['place', 'crossing', 'base']);

function isFactionCompatible(nodeFaction: string | undefined, targetSide: string | undefined): boolean {
  if (!nodeFaction || !targetSide) return true;
  return nodeFaction === targetSide;
}

/**
 * Deterministically proposes and wires missing (deduplicated) relational GraphEdges:
 * 1. Inside each EntityGroup: HQ unit `commands` combat units; group depot/base `supplies` HQ & combat units.
 * 2. Friendly `depot`/`base`/`oil` nodes within `maxSupplyKm` (default 140 km) `supplies` nearest unsupplied friendly HQ or formation group.
 * 3. Friendly `garrison`/`fort` units/nodes within `maxDefendKm` (default 35 km) of a city/crossing/base get `garrisons`/`defends` edges.
 */
export function autoWireRelations(
  age: AgeEra,
  opts?: { maxSupplyKm?: number; maxDefendKm?: number }
): { age: AgeEra; addedEdges: GraphEdge[]; summary: string } {
  const maxSupplyKm = opts?.maxSupplyKm ?? 140;
  const maxDefendKm = opts?.maxDefendKm ?? 35;

  const existingEdges = age.edges || [];
  const edgeKeys = new Set<string>(
    existingEdges.map((e) => `${e.relation}:${e.fromKind}:${e.fromId}->${e.toKind}:${e.toId}`)
  );
  const edgeIds = new Set<string>(existingEdges.map((e) => e.id));
  const addedEdges: GraphEdge[] = [];

  const unitMap = new Map(age.units.map((u) => [u.id, u]));
  const nodeMap = new Map(age.nodes.map((n) => [n.id, n]));

  const proposeEdge = (edge: Omit<GraphEdge, 'id'>): boolean => {
    if (edge.fromKind === edge.toKind && edge.fromId === edge.toId) return false;
    const key = `${edge.relation}:${edge.fromKind}:${edge.fromId}->${edge.toKind}:${edge.toId}`;
    if (edgeKeys.has(key)) return false;
    edgeKeys.add(key);

    let id = `auto-${edge.relation}-${edge.fromId}-${edge.toId}`;
    let suffix = 2;
    while (edgeIds.has(id)) {
      id = `auto-${edge.relation}-${edge.fromId}-${edge.toId}-${suffix++}`;
    }
    edgeIds.add(id);
    addedEdges.push({ id, ...edge });
    return true;
  };

  // Rule 1: Intra-group HQ -> commands combat units; group depot/base -> supplies HQ & combat units
  for (const g of age.groups || []) {
    const memberUnits: MilitaryUnit[] = [];
    const memberNodes: MapNode[] = [];
    for (const m of g.members) {
      if (m.kind === 'unit') {
        const u = unitMap.get(m.id);
        if (u) memberUnits.push(u);
      } else if (m.kind === 'node') {
        const n = nodeMap.get(m.id);
        if (n) memberNodes.push(n);
      }
    }

    const hqUnits = memberUnits.filter((u) => u.type === 'hq');
    const combatUnits = memberUnits.filter((u) => u.type !== 'hq');
    const primaryHq = hqUnits[0];

    if (primaryHq) {
      for (const u of combatUnits) {
        proposeEdge({
          relation: 'commands',
          fromKind: 'unit',
          fromId: primaryHq.id,
          toKind: 'unit',
          toId: u.id,
          label: `${g.name} Command`,
        });
      }
    }

    const groupSupplyNodes = memberNodes.filter((n) => LOGISTICS_SOURCE_CATEGORIES.has(n.category));
    for (const hub of groupSupplyNodes) {
      for (const u of memberUnits) {
        if (!isFactionCompatible(hub.faction, u.side)) continue;
        proposeEdge({
          relation: 'supplies',
          fromKind: 'node',
          fromId: hub.id,
          toKind: 'unit',
          toId: u.id,
          label: `${g.name} Supply`,
          weight: 80,
        });
      }
    }
  }

  // Re-evaluate supply network including Rule 1 additions before Rule 2
  const workingAgeForSupply: AgeEra =
    addedEdges.length > 0 ? { ...age, edges: [...existingEdges, ...addedEdges] } : age;
  const supplyNet = analyzeSupplyNetwork(workingAgeForSupply);
  const suppliedUnits = new Set(supplyNet.suppliedUnitIds);
  const suppliedGroups = new Set<string>();
  for (const e of workingAgeForSupply.edges || []) {
    if ((e.relation === 'supplies' || e.relation === 'produces_for') && e.toKind === 'group') {
      suppliedGroups.add(e.toId);
    }
  }

  const logisticsHubs = age.nodes.filter((n) => LOGISTICS_SOURCE_CATEGORIES.has(n.category));

  const findNearestFriendlyHub = (
    targetCoord: LonLat,
    targetSide: string | undefined
  ): MapNode | null => {
    let bestHub: MapNode | null = null;
    let bestExact = false;
    let bestDist = Infinity;

    for (const hub of logisticsHubs) {
      if (!isFactionCompatible(hub.faction, targetSide)) continue;
      const d = haversineKm([hub.lon, hub.lat], targetCoord);
      if (d > maxSupplyKm) continue;
      const exact = Boolean(hub.faction && targetSide && hub.faction === targetSide);
      // Prefer exact faction match when within range, else closest distance
      if (
        !bestHub ||
        (exact && !bestExact) ||
        (exact === bestExact && d < bestDist - 1e-6) ||
        (exact === bestExact && Math.abs(d - bestDist) <= 1e-6 && hub.id < bestHub.id)
      ) {
        bestHub = hub;
        bestExact = exact;
        bestDist = d;
      }
    }
    return bestHub;
  };

  // Rule 2a: Nearest friendly depot/base/oil supplies unsupplied formation groups
  for (const g of age.groups || []) {
    if (g.kind !== 'formation') continue;
    const memberUnitIds = g.members.filter((m) => m.kind === 'unit').map((m) => m.id);
    if (memberUnitIds.length === 0) continue;
    const alreadySupplied =
      suppliedGroups.has(g.id) || memberUnitIds.every((uid) => suppliedUnits.has(uid));
    if (alreadySupplied) continue;

    const centroid = computeGroupSummary(g, age).centroid;
    if (!centroid) continue;
    const side = g.side || unitMap.get(memberUnitIds[0])?.side;
    const hub = findNearestFriendlyHub(centroid, side);
    if (hub) {
      if (
        proposeEdge({
          relation: 'supplies',
          fromKind: 'node',
          fromId: hub.id,
          toKind: 'group',
          toId: g.id,
          label: `Supply → ${g.name}`,
          weight: 90,
        })
      ) {
        suppliedGroups.add(g.id);
        for (const uid of memberUnitIds) suppliedUnits.add(uid);
      }
    }
  }

  // Rule 2b: Nearest friendly depot/base/oil supplies unsupplied HQ units
  for (const u of age.units) {
    if (u.type !== 'hq') continue;
    if (suppliedUnits.has(u.id)) continue;
    const hub = findNearestFriendlyHub([u.lon, u.lat], u.side);
    if (hub) {
      if (
        proposeEdge({
          relation: 'supplies',
          fromKind: 'node',
          fromId: hub.id,
          toKind: 'unit',
          toId: u.id,
          label: `Supply → ${u.label}`,
          weight: 90,
        })
      ) {
        suppliedUnits.add(u.id);
      }
    }
  }

  // Rule 3: Friendly garrison units & fort nodes within maxDefendKm of city/crossing/base get garrisons/defends edges
  const strategicSites = age.nodes.filter((n) => DEFENDABLE_SITE_CATEGORIES.has(n.category));
  const garrisonTargets = age.nodes.filter(
    (n) => DEFENDABLE_SITE_CATEGORIES.has(n.category) || n.category === 'fort'
  );

  for (const u of age.units) {
    if (u.type !== 'garrison') continue;
    let bestTarget: MapNode | null = null;
    let bestDist = Infinity;
    for (const target of garrisonTargets) {
      if (!isFactionCompatible(target.faction, u.side)) continue;
      const d = haversineKm([u.lon, u.lat], [target.lon, target.lat]);
      if (d > maxDefendKm) continue;
      if (d < bestDist - 1e-6 || (Math.abs(d - bestDist) <= 1e-6 && target.id < (bestTarget?.id || ''))) {
        bestDist = d;
        bestTarget = target;
      }
    }
    if (bestTarget) {
      proposeEdge({
        relation: 'garrisons',
        fromKind: 'unit',
        fromId: u.id,
        toKind: 'node',
        toId: bestTarget.id,
        label: `Garrison: ${bestTarget.name}`,
      });
    }
  }

  for (const fort of age.nodes) {
    if (fort.category !== 'fort') continue;
    let bestSite: MapNode | null = null;
    let bestDist = Infinity;
    for (const site of strategicSites) {
      if (site.id === fort.id) continue;
      if (!isFactionCompatible(fort.faction, site.faction)) continue;
      const d = haversineKm([fort.lon, fort.lat], [site.lon, site.lat]);
      if (d > maxDefendKm) continue;
      if (d < bestDist - 1e-6 || (Math.abs(d - bestDist) <= 1e-6 && site.id < (bestSite?.id || ''))) {
        bestDist = d;
        bestSite = site;
      }
    }
    if (bestSite) {
      proposeEdge({
        relation: 'defends',
        fromKind: 'node',
        fromId: fort.id,
        toKind: 'node',
        toId: bestSite.id,
        label: `Defends ${bestSite.name}`,
      });
    }
  }

  if (addedEdges.length === 0) {
    return {
      age,
      addedEdges: [],
      summary: 'No missing operational links detected.',
    };
  }

  const byRel = new Map<RelationType, number>();
  for (const e of addedEdges) {
    byRel.set(e.relation, (byRel.get(e.relation) || 0) + 1);
  }
  const breakdown = Array.from(byRel.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([rel, count]) => `${count} ${rel}`)
    .join(', ');

  return {
    age: {
      ...age,
      edges: [...existingEdges, ...addedEdges],
    },
    addedEdges,
    summary: `Auto-wired ${addedEdges.length} edge(s): ${breakdown}.`,
  };
}

