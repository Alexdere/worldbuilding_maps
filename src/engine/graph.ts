import { computeGroupSummary } from './math';
import type { AgeEra, GraphEdge, GraphEntityKind, LonLat, RelationType } from './types';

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

export function analyzeSupplyNetwork(age: AgeEra): {
  suppliedUnitIds: Set<string>;
  unsuppliedUnitIds: Set<string>;
  supplyEdgeCount: number;
  commandEdgeCount: number;
} {
  const edges = age.edges || [];
  const suppliedUnitIds = new Set<string>();
  let supplyEdgeCount = 0;
  let commandEdgeCount = 0;

  for (const e of edges) {
    if (e.relation === 'supplies') {
      supplyEdgeCount++;
      if (e.toKind === 'unit') suppliedUnitIds.add(e.toId);
      if (e.toKind === 'group') {
        const g = (age.groups || []).find((gr) => gr.id === e.toId);
        if (g) {
          for (const m of g.members) {
            if (m.kind === 'unit') suppliedUnitIds.add(m.id);
          }
        }
      }
    } else if (e.relation === 'commands') {
      commandEdgeCount++;
    }
  }

  const unsuppliedUnitIds = new Set<string>();
  for (const u of age.units) {
    if (!suppliedUnitIds.has(u.id)) unsuppliedUnitIds.add(u.id);
  }

  return {
    suppliedUnitIds,
    unsuppliedUnitIds,
    supplyEdgeCount,
    commandEdgeCount,
  };
}
