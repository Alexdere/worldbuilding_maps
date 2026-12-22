import type {
  AgeEra,
  EntityGroup,
  GraphEdge,
  GraphEntityKind,
  LonLat,
  WargameScenario,
} from './types';

export interface IntegrityReport {
  orphanEdgeIds: string[];
  selfLoopEdgeIds: string[];
  duplicateEdgeIds: string[];
  brokenGroupMemberCount: number;
  groupIdDesyncCount: number;
  invalidCoupledFrontIds: string[];
  staleTurnDeltaKeyCount: number;
  outOfBoundsUnits: number;
  outOfBoundsNodes: number;
  totalEntities: number;
}

export interface EntityIdIndex {
  units: Set<string>;
  nodes: Set<string>;
  groups: Set<string>;
  zones: Set<string>;
  lines: Set<string>;
  coupledFronts: Set<string>;
}

/**
 * Safe structural clone using native structuredClone with JSON fallback.
 */
export function cloneSafe<T>(val: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(val);
    } catch {
      // fall back to JSON clone for non-cloneable proxies
    }
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

/**
 * Clamp coordinates to valid geographic atlas bounds.
 */
export function clampLonLat(lon: number, lat: number): LonLat {
  const safeLon = Number.isFinite(lon) ? Math.max(-180, Math.min(180, lon)) : 26;
  const safeLat = Number.isFinite(lat) ? Math.max(-85, Math.min(85, lat)) : 41;
  return [safeLon, safeLat];
}

/**
 * Builds O(1) ID lookup sets for an AgeEra — used by both invariant audits
 * and referential cleanup passes.
 */
export function collectEntityIdIndex(age: AgeEra): EntityIdIndex {
  return {
    units: new Set(age.units.map((u) => u.id)),
    nodes: new Set(age.nodes.map((n) => n.id)),
    groups: new Set((age.groups || []).map((g) => g.id)),
    zones: new Set(age.zones.map((z) => z.id)),
    lines: new Set(age.lines.map((l) => l.id)),
    coupledFronts: new Set((age.coupledFronts || []).map((cf) => cf.id)),
  };
}

function entityExists(idx: EntityIdIndex, kind: GraphEntityKind | string, id: string): boolean {
  if (kind === 'unit') return idx.units.has(id);
  if (kind === 'node') return idx.nodes.has(id);
  if (kind === 'group') return idx.groups.has(id);
  if (kind === 'zone') return idx.zones.has(id);
  return false;
}

/**
 * Shared Core Invariant Auditor: checks relational graph edges, group membership
 * symmetry, coupled-front geometry, stale turn-delta keys, and coordinate bounds.
 */
export function auditAgeIntegrity(age: AgeEra): IntegrityReport {
  const idx = collectEntityIdIndex(age);

  const orphanEdgeIds: string[] = [];
  const selfLoopEdgeIds: string[] = [];
  const duplicateEdgeIds: string[] = [];
  const seenEdgeKeys = new Set<string>();

  for (const e of age.edges || []) {
    if (!entityExists(idx, e.fromKind, e.fromId) || !entityExists(idx, e.toKind, e.toId)) {
      orphanEdgeIds.push(e.id);
      continue;
    }
    if (e.fromKind === e.toKind && e.fromId === e.toId) {
      selfLoopEdgeIds.push(e.id);
      continue;
    }
    const key = `${e.relation}:${e.fromKind}:${e.fromId}->${e.toKind}:${e.toId}`;
    if (seenEdgeKeys.has(key)) {
      duplicateEdgeIds.push(e.id);
    } else {
      seenEdgeKeys.add(key);
    }
  }

  let brokenGroupMemberCount = 0;
  const expectedUnitGroup = new Map<string, string>();
  const expectedNodeGroup = new Map<string, string>();

  for (const g of age.groups || []) {
    for (const m of g.members) {
      if (!entityExists(idx, m.kind, m.id)) {
        brokenGroupMemberCount++;
      } else if (m.kind === 'unit') {
        expectedUnitGroup.set(m.id, g.id);
      } else if (m.kind === 'node') {
        expectedNodeGroup.set(m.id, g.id);
      }
    }
  }

  let groupIdDesyncCount = 0;
  for (const u of age.units) {
    const exp = expectedUnitGroup.get(u.id) || null;
    if ((u.groupId || null) !== exp) groupIdDesyncCount++;
  }
  for (const n of age.nodes) {
    const exp = expectedNodeGroup.get(n.id) || null;
    if ((n.groupId || null) !== exp) groupIdDesyncCount++;
  }

  const invalidCoupledFrontIds: string[] = [];
  for (const cf of age.coupledFronts || []) {
    if (!Array.isArray(cf.arcPts) || cf.arcPts.length < 2) {
      invalidCoupledFrontIds.push(cf.id);
    }
  }

  let staleTurnDeltaKeyCount = 0;
  for (const t of age.turns || []) {
    for (const uid of Object.keys(t.unitPositions || {})) {
      if (!idx.units.has(uid)) staleTurnDeltaKeyCount++;
    }
    for (const uid of Object.keys(t.unitStrengths || {})) {
      if (!idx.units.has(uid)) staleTurnDeltaKeyCount++;
    }
    for (const lid of Object.keys(t.linePts || {})) {
      if (!idx.lines.has(lid)) staleTurnDeltaKeyCount++;
    }
    for (const fid of Object.keys(t.coupledFrontArcs || {})) {
      if (!idx.coupledFronts.has(fid)) staleTurnDeltaKeyCount++;
    }
  }

  let outOfBoundsUnits = 0;
  for (const u of age.units) {
    if (
      !Number.isFinite(u.lon) ||
      !Number.isFinite(u.lat) ||
      u.lon < -30 ||
      u.lon > 70 ||
      u.lat < 5 ||
      u.lat > 68
    ) {
      outOfBoundsUnits++;
    }
  }

  let outOfBoundsNodes = 0;
  for (const n of age.nodes) {
    if (
      !Number.isFinite(n.lon) ||
      !Number.isFinite(n.lat) ||
      n.lon < -30 ||
      n.lon > 70 ||
      n.lat < 5 ||
      n.lat > 68
    ) {
      outOfBoundsNodes++;
    }
  }

  return {
    orphanEdgeIds,
    selfLoopEdgeIds,
    duplicateEdgeIds,
    brokenGroupMemberCount,
    groupIdDesyncCount,
    invalidCoupledFrontIds,
    staleTurnDeltaKeyCount,
    outOfBoundsUnits,
    outOfBoundsNodes,
    totalEntities:
      age.units.length +
      age.nodes.length +
      age.lines.length +
      age.zones.length +
      (age.groups || []).length +
      (age.coupledFronts || []).length,
  };
}

/**
 * Deterministically repairs referential & structural invariants for an AgeEra.
 * Treats `EntityGroup.members` as the canonical source of truth for group membership.
 */
export function repairAgeIntegrity(age: AgeEra): { age: AgeEra; fixes: string[] } {
  const idx = collectEntityIdIndex(age);
  const fixes: string[] = [];

  // 1. Clean edges: drop orphans, self-loops, duplicates
  const seenEdgeKeys = new Set<string>();
  const cleanEdges: GraphEdge[] = [];
  let droppedEdges = 0;
  for (const e of age.edges || []) {
    if (!entityExists(idx, e.fromKind, e.fromId) || !entityExists(idx, e.toKind, e.toId)) {
      droppedEdges++;
      continue;
    }
    if (e.fromKind === e.toKind && e.fromId === e.toId) {
      droppedEdges++;
      continue;
    }
    const key = `${e.relation}:${e.fromKind}:${e.fromId}->${e.toKind}:${e.toId}`;
    if (seenEdgeKeys.has(key)) {
      droppedEdges++;
      continue;
    }
    seenEdgeKeys.add(key);
    cleanEdges.push(e);
  }
  if (droppedEdges > 0) fixes.push(`Removed ${droppedEdges} invalid/duplicate graph edges`);

  // 2. Clean group members & reconcile unit/node groupId
  const canonicalUnitGroup = new Map<string, string>();
  const canonicalNodeGroup = new Map<string, string>();
  let droppedMembers = 0;
  const cleanGroups: EntityGroup[] = (age.groups || []).map((g) => {
    const seen = new Set<string>();
    const validMembers = g.members.filter((m) => {
      const key = `${m.kind}:${m.id}`;
      if (seen.has(key) || !entityExists(idx, m.kind, m.id)) {
        droppedMembers++;
        return false;
      }
      seen.add(key);
      if (m.kind === 'unit' && !canonicalUnitGroup.has(m.id)) canonicalUnitGroup.set(m.id, g.id);
      if (m.kind === 'node' && !canonicalNodeGroup.has(m.id)) canonicalNodeGroup.set(m.id, g.id);
      return true;
    });
    return validMembers.length === g.members.length ? g : { ...g, members: validMembers };
  });
  if (droppedMembers > 0) fixes.push(`Pruned ${droppedMembers} broken/duplicate group members`);

  let syncedGroupIds = 0;
  const cleanUnits = age.units.map((u) => {
    const exp = canonicalUnitGroup.get(u.id) || null;
    if ((u.groupId || null) !== exp) {
      syncedGroupIds++;
      return { ...u, groupId: exp };
    }
    return u;
  });
  const cleanNodes = age.nodes.map((n) => {
    const exp = canonicalNodeGroup.get(n.id) || null;
    if ((n.groupId || null) !== exp) {
      syncedGroupIds++;
      return { ...n, groupId: exp };
    }
    return n;
  });
  if (syncedGroupIds > 0) fixes.push(`Reconciled ${syncedGroupIds} unit/node groupId pointers`);

  // 3. Remove invalid coupled fronts
  const cleanFronts = (age.coupledFronts || []).filter(
    (cf) => Array.isArray(cf.arcPts) && cf.arcPts.length >= 2
  );
  const droppedFronts = (age.coupledFronts || []).length - cleanFronts.length;
  if (droppedFronts > 0) fixes.push(`Removed ${droppedFronts} degenerate coupled fronts`);

  // 4. Prune stale turn delta keys
  let droppedDeltaKeys = 0;
  const cleanTurns = (age.turns || []).map((t) => {
    const unitPositions: Record<string, LonLat> = {};
    for (const [k, v] of Object.entries(t.unitPositions || {})) {
      if (idx.units.has(k)) unitPositions[k] = v;
      else droppedDeltaKeys++;
    }
    const unitStrengths: Record<string, string> = {};
    for (const [k, v] of Object.entries(t.unitStrengths || {})) {
      if (idx.units.has(k)) unitStrengths[k] = v;
      else droppedDeltaKeys++;
    }
    const linePts: Record<string, LonLat[]> = {};
    for (const [k, v] of Object.entries(t.linePts || {})) {
      if (idx.lines.has(k)) linePts[k] = v;
      else droppedDeltaKeys++;
    }
    const coupledFrontArcs: Record<string, LonLat[]> = {};
    for (const [k, v] of Object.entries(t.coupledFrontArcs || {})) {
      if (idx.coupledFronts.has(k)) coupledFrontArcs[k] = v;
      else droppedDeltaKeys++;
    }
    return { ...t, unitPositions, unitStrengths, linePts, coupledFrontArcs };
  });
  if (droppedDeltaKeys > 0) fixes.push(`Pruned ${droppedDeltaKeys} stale turn-delta keys`);

  if (fixes.length === 0) return { age, fixes };

  return {
    age: {
      ...age,
      edges: cleanEdges,
      groups: cleanGroups,
      units: cleanUnits,
      nodes: cleanNodes,
      coupledFronts: cleanFronts,
      turns: cleanTurns,
    },
    fixes,
  };
}

/**
 * Cascading referential cleanup when an entity is deleted from an AgeEra.
 * Guarantees no dangling edges, group members, or turn-delta keys ever remain.
 */
export function pruneDeletedEntityRefs(
  age: AgeEra,
  kind: 'unit' | 'node' | 'line' | 'zone' | 'group' | 'coupledFront',
  id: string
): AgeEra {
  let nextGroups = age.groups || [];
  let nextEdges = age.edges || [];
  let nextTurns = age.turns || [];
  let nextUnits = age.units;
  let nextNodes = age.nodes;

  if (kind === 'unit' || kind === 'node') {
    nextGroups = nextGroups.map((g) => ({
      ...g,
      members: g.members.filter((m) => !(m.kind === kind && m.id === id)),
    }));
  }

  if (kind === 'unit' || kind === 'node' || kind === 'zone' || kind === 'group') {
    nextEdges = nextEdges.filter(
      (e) => !(e.fromKind === kind && e.fromId === id) && !(e.toKind === kind && e.toId === id)
    );
  }

  if (kind === 'group') {
    nextUnits = nextUnits.map((u) => (u.groupId === id ? { ...u, groupId: null } : u));
    nextNodes = nextNodes.map((n) => (n.groupId === id ? { ...n, groupId: null } : n));
  }

  if (kind === 'unit' && nextTurns.length > 0) {
    nextTurns = nextTurns.map((t) => {
      if (!(id in (t.unitPositions || {})) && !(id in (t.unitStrengths || {}))) return t;
      const { [id]: _p, ...unitPositions } = t.unitPositions || {};
      const { [id]: _s, ...unitStrengths } = t.unitStrengths || {};
      return { ...t, unitPositions, unitStrengths };
    });
  } else if (kind === 'line' && nextTurns.length > 0) {
    nextTurns = nextTurns.map((t) => {
      if (!(id in (t.linePts || {}))) return t;
      const { [id]: _l, ...linePts } = t.linePts || {};
      return { ...t, linePts };
    });
  } else if (kind === 'coupledFront' && nextTurns.length > 0) {
    nextTurns = nextTurns.map((t) => {
      if (!(id in (t.coupledFrontArcs || {}))) return t;
      const { [id]: _f, ...coupledFrontArcs } = t.coupledFrontArcs || {};
      return { ...t, coupledFrontArcs };
    });
  }

  return {
    ...age,
    units: nextUnits,
    nodes: nextNodes,
    groups: nextGroups,
    edges: nextEdges,
    turns: nextTurns,
  };
}

/**
 * Cascading cleanup for explicit entity IDs referenced by WargameScenarios.
 */
export function pruneDeletedScenarioRefs(
  scenarios: WargameScenario[],
  kind: 'unit' | 'node' | 'line' | 'coupledFront',
  id: string
): WargameScenario[] {
  if (!scenarios || scenarios.length === 0) return scenarios;
  return scenarios.map((sc) => {
    if (kind === 'unit' && sc.includedUnitIds?.includes(id)) {
      return { ...sc, includedUnitIds: sc.includedUnitIds.filter((x) => x !== id) };
    }
    if (kind === 'node' && sc.includedNodeIds?.includes(id)) {
      return { ...sc, includedNodeIds: sc.includedNodeIds.filter((x) => x !== id) };
    }
    if (kind === 'line' && sc.includedLineIds?.includes(id)) {
      return { ...sc, includedLineIds: sc.includedLineIds.filter((x) => x !== id) };
    }
    if (kind === 'coupledFront' && sc.includedFrontIds?.includes(id)) {
      return { ...sc, includedFrontIds: sc.includedFrontIds.filter((x) => x !== id) };
    }
    return sc;
  });
}
