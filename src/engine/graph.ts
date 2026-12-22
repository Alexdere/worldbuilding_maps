import { haversineKm } from '../utils/geo';
import { computeGroupSummary } from './math';
import type { AgeEra, GraphEdge, GraphEntityKind, LonLat, MilitaryUnit, RelationType } from './types';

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

  let supplyEdgeCount = 0;
  let commandEdgeCount = 0;
  const adj = new Map<string, Array<{ toKey: string; toKind: GraphEntityKind; toId: string }>>();

  for (const e of edges) {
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
