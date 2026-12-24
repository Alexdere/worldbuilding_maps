import { haversineKm, polygonCentroid } from '../utils/geo';
import { analyzeSupplyNetwork, resolveUnitFieldSupply } from './graph';
import { auditAgeIntegrity, repairAgeIntegrity } from './invariants';
import { computeGroupSummary } from './math';
import type {
  AgeEra,
  EntityGroup,
  GraphEdge,
  LonLat,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
} from './types';

// ---------------------------------------------------------------------------
// Name Normalization & Canonical Identity
// ---------------------------------------------------------------------------

/**
 * Normalizes an entity name for deterministic matching across ages & deduplication:
 * - NFD diacritic stripping & lowercasing
 * - Strips year prefixes (e.g. `y138-`, `y142_`, `y124 `)
 * - Strips parenthetical qualifiers (falling back to paren content if nothing remains)
 * - Strips remaining punctuation and collapses whitespace
 */
export function normalizeEntityName(raw: string): string {
  if (!raw) return '';
  let s = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Strip leading or whitespace-delimited year prefixes like "y138-", "y142_", "y124 "
  s = s.replace(/(?:^|\s)(?:y\d{2,4}[-_:\s]+)+/gi, ' ');

  // Strip parenthetical annotations like "(older map)" or "(Y142)", preserving text if entire name was parenthesized
  const withoutParens = s.replace(/\([^)]*\)/g, ' ').trim();
  if (withoutParens.length > 0) {
    s = withoutParens;
  }

  return s
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function formatCanonCoord(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  const safe = Object.is(rounded, -0) ? 0 : rounded;
  return safe.toFixed(1).replace('.', '_');
}

function slugifyName(raw: string): string {
  const norm = normalizeEntityName(raw);
  if (!norm) return 'unnamed';
  const slug = norm.replace(/\s+/g, '-').slice(0, 48).replace(/-+$/g, '');
  return slug || 'unnamed';
}

/**
 * Computes a deterministic, human-readable canonical ID slug:
 * - Geographic anchors (`node`, `line`, `zone`) include 0.1-degree rounded lon/lat (e.g. `canon:node:uman:30_2:48_8`)
 *   and append `:category` when a non-`'place'` category is specified.
 * - Mobile entities (`unit`, `group`) omit coordinates (e.g. `canon:unit:turkish-1st-army`).
 */
export function computeCanonicalId(
  kind: 'node' | 'unit' | 'group' | 'line' | 'zone',
  name: string,
  lon?: number,
  lat?: number,
  category?: string
): string {
  const slug = slugifyName(name);
  if (kind === 'unit' || kind === 'group') {
    return `canon:${kind}:${slug}`;
  }

  let out = `canon:${kind}:${slug}`;
  if (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lon) &&
    Number.isFinite(lat)
  ) {
    out += `:${formatCanonCoord(lon)}:${formatCanonCoord(lat)}`;
  }
  if (category && category !== 'place') {
    const catSlug = normalizeEntityName(category).replace(/\s+/g, '-');
    if (catSlug) out += `:${catSlug}`;
  }
  return out;
}

function getLineCentroid(line: MapLine): LonLat | null {
  if (!Array.isArray(line.pts) || line.pts.length === 0) return null;
  return polygonCentroid(line.pts);
}

function getZoneCentroid(zone: MapZone): LonLat | null {
  if (zone.center) return zone.center;
  if (Array.isArray(zone.pts) && zone.pts.length > 0) {
    return polygonCentroid(zone.pts);
  }
  return null;
}

/**
 * Idempotently stamps `canonicalId` on all entities in an AgeEra that lack one,
 * preserving every existing `canonicalId` untouched.
 */
export function ensureCanonicalIds(age: AgeEra): { age: AgeEra; assignedCount: number } {
  let assignedCount = 0;

  const nextNodes = age.nodes.map((n) => {
    if (n.canonicalId && n.canonicalId.trim().length > 0) return n;
    assignedCount++;
    return {
      ...n,
      canonicalId: computeCanonicalId('node', n.name, n.lon, n.lat, n.category),
    };
  });

  const nextUnits = age.units.map((u) => {
    if (u.canonicalId && u.canonicalId.trim().length > 0) return u;
    assignedCount++;
    return {
      ...u,
      canonicalId: computeCanonicalId('unit', u.label),
    };
  });

  const nextGroups = (age.groups || []).map((g) => {
    if (g.canonicalId && g.canonicalId.trim().length > 0) return g;
    assignedCount++;
    return {
      ...g,
      canonicalId: computeCanonicalId('group', g.name),
    };
  });

  const nextLines = age.lines.map((l) => {
    if (l.canonicalId && l.canonicalId.trim().length > 0) return l;
    assignedCount++;
    const c = getLineCentroid(l);
    return {
      ...l,
      canonicalId: computeCanonicalId('line', l.label, c?.[0], c?.[1], l.category),
    };
  });

  const nextZones = age.zones.map((z) => {
    if (z.canonicalId && z.canonicalId.trim().length > 0) return z;
    assignedCount++;
    const c = getZoneCentroid(z);
    return {
      ...z,
      canonicalId: computeCanonicalId('zone', z.label, c?.[0], c?.[1], z.category),
    };
  });

  if (assignedCount === 0) {
    return { age, assignedCount: 0 };
  }

  return {
    age: {
      ...age,
      nodes: nextNodes,
      units: nextUnits,
      groups: nextGroups,
      lines: nextLines,
      zones: nextZones,
    },
    assignedCount,
  };
}

// ---------------------------------------------------------------------------
// Within-Age Deduplication & Co-Located Stack Detection
// ---------------------------------------------------------------------------

export interface DuplicateCluster {
  id: string;
  kind: 'node' | 'unit';
  reason: 'exact_name_near' | 'co_located_same_category' | 'co_located_multi_role';
  distanceKm: number;
  primaryId: string;
  memberIds: string[];
  memberNames: string[];
  categories: string[];
  lon: number;
  lat: number;
  suggestedAction: 'merge' | 'link_same_place';
  alreadyLinked: boolean;
}

class DisjointSet {
  private parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }

  find(i: number): number {
    let root = i;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }
    let cur = i;
    while (this.parent[cur] !== root) {
      const nxt = this.parent[cur];
      this.parent[cur] = root;
      cur = nxt;
    }
    return root;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      if (ra < rb) this.parent[rb] = ra;
      else this.parent[ra] = rb;
    }
  }

  components(): number[][] {
    const map = new Map<number, number[]>();
    for (let i = 0; i < this.parent.length; i++) {
      const r = this.find(i);
      let list = map.get(r);
      if (!list) {
        list = [];
        map.set(r, list);
      }
      list.push(i);
    }
    return Array.from(map.values());
  }
}

function buildEdgeCounts(age: AgeEra): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of age.edges || []) {
    const fk = `${e.fromKind}:${e.fromId}`;
    const tk = `${e.toKind}:${e.toId}`;
    counts.set(fk, (counts.get(fk) || 0) + 1);
    counts.set(tk, (counts.get(tk) || 0) + 1);
  }
  return counts;
}

function scoreNodeRichness(n: MapNode, edgeCount: number, multiRole = false): number {
  let score = 0;
  if (n.localPlanId && n.localPlanId.trim().length > 0) score += 1000;
  if (n.reviewStatus === 'canon') score += 200;
  else if (!n.reviewStatus) score += 50;
  score += edgeCount * 45;
  if (typeof n.tier === 'number' && Number.isFinite(n.tier)) {
    score += Math.max(0, (4 - n.tier) * 40);
  }
  score += Math.min(300, (n.notes || '').trim().length * 1.5);
  if (typeof n.basePop === 'number' && n.basePop > 0) score += 25;
  if (typeof n.baseOutput === 'number' && n.baseOutput > 0) score += 20;
  if (n.persistent) score += 15;
  if (multiRole && n.category === 'place') score += 35;
  return score;
}

function scoreUnitRichness(u: MilitaryUnit, edgeCount: number): number {
  let score = 0;
  if (u.reviewStatus === 'canon') score += 200;
  else if (!u.reviewStatus) score += 50;
  score += edgeCount * 45;
  score += Math.min(300, (u.notes || '').trim().length * 1.5);
  if (typeof u.numericStrength === 'number' && !Number.isNaN(u.numericStrength)) score += 40;
  if (u.strength && u.strength.trim().length > 0) score += 20;
  if (u.type === 'hq') score += 30;
  if (u.groupId) score += 20;
  return score;
}

function buildSamePlaceAdjacency(age: AgeEra): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    let s = adj.get(a);
    if (!s) {
      s = new Set();
      adj.set(a, s);
    }
    s.add(b);
  };
  for (const e of age.edges || []) {
    if (e.relation === 'same_place' && e.fromKind === 'node' && e.toKind === 'node') {
      add(e.fromId, e.toId);
      add(e.toId, e.fromId);
    }
  }
  return adj;
}

function areAllNodesLinkedSamePlace(
  memberIds: string[],
  samePlaceAdj: Map<string, Set<string>>
): boolean {
  if (memberIds.length <= 1) return true;
  const memberSet = new Set(memberIds);
  const visited = new Set<string>([memberIds[0]]);
  const queue = [memberIds[0]];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const nxt of samePlaceAdj.get(cur) || []) {
      if (memberSet.has(nxt) && !visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }
  return visited.size === memberSet.size;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Detects duplicate clusters and co-located multi-role node stacks within an AgeEra:
 * - `exact_name_near`: same normalized name & category (or unit name) within `nameRadiusKm` (default 28 km) -> `merge`
 * - `co_located_same_category`: same node category (or same unit side & type) within `radiusKm` (default 6 km) -> `merge`
 * - `co_located_multi_role`: different node categories within `radiusKm` (default 6 km) -> `link_same_place`
 */
export function detectDuplicateClusters(
  age: AgeEra,
  opts?: { radiusKm?: number; nameRadiusKm?: number }
): DuplicateCluster[] {
  const radiusKm = opts?.radiusKm ?? 6;
  const nameRadiusKm = opts?.nameRadiusKm ?? 28;
  const edgeCounts = buildEdgeCounts(age);
  const samePlaceAdj = buildSamePlaceAdjacency(age);
  const clusters: DuplicateCluster[] = [];

  // 1. Nodes — mergeable duplicates (same category)
  const nodes = age.nodes || [];
  const nodeNorms = nodes.map((n) => normalizeEntityName(n.name));
  const mergeDsu = new DisjointSet(nodes.length);
  const exactNamePairs = new Set<string>();

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const normA = nodeNorms[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      if (a.category !== b.category) continue;
      // Fast coarse latitude rejection before haversine
      if (Math.abs(a.lat - b.lat) > (nameRadiusKm / 110) * 1.2 + 0.05) continue;

      const d = haversineKm([a.lon, a.lat], [b.lon, b.lat]);
      const sameName = normA.length > 0 && normA === nodeNorms[j];
      if (sameName && d <= nameRadiusKm) {
        mergeDsu.union(i, j);
        exactNamePairs.add(`${i}:${j}`);
      } else if (d <= radiusKm) {
        mergeDsu.union(i, j);
      }
    }
  }

  for (const comp of mergeDsu.components()) {
    if (comp.length < 2) continue;
    let hasExactName = false;
    for (let aIdx = 0; aIdx < comp.length && !hasExactName; aIdx++) {
      for (let bIdx = aIdx + 1; bIdx < comp.length; bIdx++) {
        const i = Math.min(comp[aIdx], comp[bIdx]);
        const j = Math.max(comp[aIdx], comp[bIdx]);
        if (exactNamePairs.has(`${i}:${j}`)) {
          hasExactName = true;
          break;
        }
      }
    }

    const sorted = comp
      .map((idx) => nodes[idx])
      .sort((a, b) => {
        const sa = scoreNodeRichness(a, edgeCounts.get(`node:${a.id}`) || 0, false);
        const sb = scoreNodeRichness(b, edgeCounts.get(`node:${b.id}`) || 0, false);
        if (sb !== sa) return sb - sa;
        return a.id.localeCompare(b.id);
      });

    const primary = sorted[0];
    let maxDist = 0;
    for (let k = 1; k < sorted.length; k++) {
      const d = haversineKm([primary.lon, primary.lat], [sorted[k].lon, sorted[k].lat]);
      if (d > maxDist) maxDist = d;
    }

    const reason: DuplicateCluster['reason'] = hasExactName
      ? 'exact_name_near'
      : 'co_located_same_category';

    clusters.push({
      id: `dup:node:${reason}:${primary.id}`,
      kind: 'node',
      reason,
      distanceKm: round2(maxDist),
      primaryId: primary.id,
      memberIds: sorted.map((n) => n.id),
      memberNames: sorted.map((n) => n.name),
      categories: Array.from(new Set(sorted.map((n) => n.category))).sort(),
      lon: primary.lon,
      lat: primary.lat,
      suggestedAction: 'merge',
      alreadyLinked: false,
    });
  }

  // 2. Nodes — co-located multi-role stacks (different categories within radiusKm)
  const stackDsu = new DisjointSet(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      if (Math.abs(a.lat - b.lat) > (radiusKm / 110) * 1.2 + 0.02) continue;
      const d = haversineKm([a.lon, a.lat], [b.lon, b.lat]);
      if (d <= radiusKm) {
        stackDsu.union(i, j);
      }
    }
  }

  for (const comp of stackDsu.components()) {
    if (comp.length < 2) continue;
    const members = comp.map((idx) => nodes[idx]);
    const categories = Array.from(new Set(members.map((n) => n.category))).sort();
    if (categories.length < 2) continue;

    const sorted = members.sort((a, b) => {
      const sa = scoreNodeRichness(a, edgeCounts.get(`node:${a.id}`) || 0, true);
      const sb = scoreNodeRichness(b, edgeCounts.get(`node:${b.id}`) || 0, true);
      if (sb !== sa) return sb - sa;
      return a.id.localeCompare(b.id);
    });

    const primary = sorted[0];
    let maxDist = 0;
    for (let k = 1; k < sorted.length; k++) {
      const d = haversineKm([primary.lon, primary.lat], [sorted[k].lon, sorted[k].lat]);
      if (d > maxDist) maxDist = d;
    }

    const memberIds = sorted.map((n) => n.id);
    clusters.push({
      id: `dup:node:co_located_multi_role:${primary.id}`,
      kind: 'node',
      reason: 'co_located_multi_role',
      distanceKm: round2(maxDist),
      primaryId: primary.id,
      memberIds,
      memberNames: sorted.map((n) => n.name),
      categories,
      lon: primary.lon,
      lat: primary.lat,
      suggestedAction: 'link_same_place',
      alreadyLinked: areAllNodesLinkedSamePlace(memberIds, samePlaceAdj),
    });
  }

  // 3. Units — mergeable duplicates
  const units = age.units || [];
  const unitNorms = units.map((u) => normalizeEntityName(u.label));
  const unitDsu = new DisjointSet(units.length);
  const unitExactNamePairs = new Set<string>();

  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    const normA = unitNorms[i];
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      if (Math.abs(a.lat - b.lat) > (nameRadiusKm / 110) * 1.2 + 0.05) continue;
      const d = haversineKm([a.lon, a.lat], [b.lon, b.lat]);
      const sameName = normA.length > 0 && normA === unitNorms[j];
      if (sameName && d <= nameRadiusKm) {
        unitDsu.union(i, j);
        unitExactNamePairs.add(`${i}:${j}`);
      } else if (a.side === b.side && a.type === b.type && d <= radiusKm) {
        unitDsu.union(i, j);
      }
    }
  }

  for (const comp of unitDsu.components()) {
    if (comp.length < 2) continue;
    let hasExactName = false;
    for (let aIdx = 0; aIdx < comp.length && !hasExactName; aIdx++) {
      for (let bIdx = aIdx + 1; bIdx < comp.length; bIdx++) {
        const i = Math.min(comp[aIdx], comp[bIdx]);
        const j = Math.max(comp[aIdx], comp[bIdx]);
        if (unitExactNamePairs.has(`${i}:${j}`)) {
          hasExactName = true;
          break;
        }
      }
    }

    const sorted = comp
      .map((idx) => units[idx])
      .sort((a, b) => {
        const sa = scoreUnitRichness(a, edgeCounts.get(`unit:${a.id}`) || 0);
        const sb = scoreUnitRichness(b, edgeCounts.get(`unit:${b.id}`) || 0);
        if (sb !== sa) return sb - sa;
        return a.id.localeCompare(b.id);
      });

    const primary = sorted[0];
    let maxDist = 0;
    for (let k = 1; k < sorted.length; k++) {
      const d = haversineKm([primary.lon, primary.lat], [sorted[k].lon, sorted[k].lat]);
      if (d > maxDist) maxDist = d;
    }

    const reason: DuplicateCluster['reason'] = hasExactName
      ? 'exact_name_near'
      : 'co_located_same_category';

    clusters.push({
      id: `dup:unit:${reason}:${primary.id}`,
      kind: 'unit',
      reason,
      distanceKm: round2(maxDist),
      primaryId: primary.id,
      memberIds: sorted.map((u) => u.id),
      memberNames: sorted.map((u) => u.label),
      categories: Array.from(new Set(sorted.map((u) => u.type))).sort(),
      lon: primary.lon,
      lat: primary.lat,
      suggestedAction: 'merge',
      alreadyLinked: false,
    });
  }

  clusters.sort((a, b) => {
    const rank = (c: DuplicateCluster): number => {
      if (c.suggestedAction === 'merge') return 0;
      if (!c.alreadyLinked) return 1;
      return 2;
    };
    const dr = rank(a) - rank(b);
    if (dr !== 0) return dr;
    if (b.memberIds.length !== a.memberIds.length) return b.memberIds.length - a.memberIds.length;
    if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
    return a.primaryId.localeCompare(b.primaryId);
  });

  return clusters;
}

function mergeDistinctStrings(primaryValue: string | undefined, candidates: Array<string | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const primaryNorm = primaryValue ? primaryValue.trim().toLowerCase() : '';

  for (const raw of candidates) {
    const t = (raw || '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (key === primaryNorm || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function mergeDistinctNotes(parts: Array<string | undefined>): string | undefined {
  const collected: string[] = [];
  for (const raw of parts) {
    const t = (raw || '').trim();
    if (!t) continue;
    const lower = t.toLowerCase();
    const alreadyCovered = collected.some(
      (existing) => existing.toLowerCase() === lower || existing.toLowerCase().includes(lower)
    );
    if (!alreadyCovered) {
      collected.push(t);
    }
  }
  return collected.length > 0 ? collected.join('\n\n') : undefined;
}

/**
 * Merges duplicate `node` or `unit` entities into `primaryId`:
 * - Absorbs `aliases`, `mergedFromIds`, distinct `notes`, and non-null metrics (`localPlanId`, `basePop`, `baseOutput`, `numericStrength`)
 * - Ensures `canonicalId` is populated on the primary record
 * - Rewires all `GraphEdge` endpoints, `EntityGroup.members`, and `turns` deltas from absorbed IDs to `primaryId`
 * - Runs `repairAgeIntegrity` to eliminate self-loops, duplicate edges, and desynced `groupId` pointers
 */
export function mergeDuplicateEntities(
  age: AgeEra,
  kind: 'node' | 'unit',
  primaryId: string,
  absorbedIds: string[]
): { age: AgeEra; mergedCount: number; rewiredEdges: number; rewiredGroups: number } {
  const absorbedSet = new Set(absorbedIds.filter((id) => id && id !== primaryId));
  if (absorbedSet.size === 0) {
    return { age, mergedCount: 0, rewiredEdges: 0, rewiredGroups: 0 };
  }

  let nextNodes = age.nodes;
  let nextUnits = age.units;
  let mergedCount = 0;

  if (kind === 'node') {
    const primary = age.nodes.find((n) => n.id === primaryId);
    const absorbed = age.nodes.filter((n) => absorbedSet.has(n.id));
    if (!primary || absorbed.length === 0) {
      return { age, mergedCount: 0, rewiredEdges: 0, rewiredGroups: 0 };
    }
    mergedCount = absorbed.length;
    const actualAbsorbedSet = new Set(absorbed.map((n) => n.id));

    const aliases = mergeDistinctStrings(primary.name, [
      ...(primary.aliases || []),
      ...absorbed.flatMap((a) => [a.name, ...(a.aliases || [])]),
    ]);
    const mergedFromIds = Array.from(
      new Set([
        ...(primary.mergedFromIds || []),
        ...absorbed.flatMap((a) => [a.id, ...(a.mergedFromIds || [])]),
      ])
    ).filter((id) => id !== primaryId);

    const mergedNotes = mergeDistinctNotes([primary.notes, ...absorbed.map((a) => a.notes)]);
    const canonicalId =
      primary.canonicalId?.trim() ||
      absorbed.find((a) => a.canonicalId?.trim())?.canonicalId?.trim() ||
      computeCanonicalId('node', primary.name, primary.lon, primary.lat, primary.category);

    const localPlanId =
      primary.localPlanId || absorbed.find((a) => a.localPlanId)?.localPlanId || null;
    const basePop =
      primary.basePop !== undefined && primary.basePop !== null
        ? primary.basePop
        : absorbed.find((a) => a.basePop !== undefined && a.basePop !== null)?.basePop;
    const baseOutput =
      primary.baseOutput !== undefined && primary.baseOutput !== null
        ? primary.baseOutput
        : absorbed.find((a) => a.baseOutput !== undefined && a.baseOutput !== null)?.baseOutput;
    const popOverride =
      primary.popOverride !== undefined && primary.popOverride !== null
        ? primary.popOverride
        : absorbed.find((a) => a.popOverride !== undefined && a.popOverride !== null)?.popOverride;
    const outputOverride =
      primary.outputOverride !== undefined && primary.outputOverride !== null
        ? primary.outputOverride
        : absorbed.find((a) => a.outputOverride !== undefined && a.outputOverride !== null)
            ?.outputOverride;
    const tier =
      primary.tier !== undefined
        ? primary.tier
        : absorbed.find((a) => a.tier !== undefined)?.tier;
    const faction = primary.faction || absorbed.find((a) => a.faction)?.faction;
    const radiusKm =
      primary.radiusKm !== undefined
        ? primary.radiusKm
        : absorbed.find((a) => a.radiusKm !== undefined)?.radiusKm;
    const popWeight =
      primary.popWeight !== undefined
        ? primary.popWeight
        : absorbed.find((a) => a.popWeight !== undefined)?.popWeight;
    const subtype = primary.subtype || absorbed.find((a) => a.subtype)?.subtype;
    const storyTitle = primary.storyTitle || absorbed.find((a) => a.storyTitle)?.storyTitle;
    const year = primary.year || absorbed.find((a) => a.year)?.year;
    const persistent = primary.persistent || absorbed.some((a) => a.persistent) || undefined;
    const isBig = primary.isBig || absorbed.some((a) => a.isBig) || undefined;
    const reviewStatus =
      primary.reviewStatus ||
      (absorbed.some((a) => a.reviewStatus === 'canon')
        ? 'canon'
        : absorbed.find((a) => a.reviewStatus)?.reviewStatus);

    const mergedPrimary: MapNode = {
      ...primary,
      canonicalId,
      aliases: aliases.length > 0 ? aliases : undefined,
      mergedFromIds: mergedFromIds.length > 0 ? mergedFromIds : undefined,
      notes: mergedNotes ?? primary.notes,
      localPlanId,
      basePop,
      baseOutput,
      popOverride,
      outputOverride,
      tier,
      faction,
      radiusKm,
      popWeight,
      subtype,
      storyTitle,
      year,
      persistent,
      isBig,
      reviewStatus,
    };

    nextNodes = age.nodes
      .filter((n) => !actualAbsorbedSet.has(n.id))
      .map((n) => (n.id === primaryId ? mergedPrimary : n));
  } else {
    const primary = age.units.find((u) => u.id === primaryId);
    const absorbed = age.units.filter((u) => absorbedSet.has(u.id));
    if (!primary || absorbed.length === 0) {
      return { age, mergedCount: 0, rewiredEdges: 0, rewiredGroups: 0 };
    }
    mergedCount = absorbed.length;
    const actualAbsorbedSet = new Set(absorbed.map((u) => u.id));

    const aliases = mergeDistinctStrings(primary.label, [
      ...(primary.aliases || []),
      ...absorbed.flatMap((a) => [a.label, ...(a.aliases || [])]),
    ]);
    const mergedFromIds = Array.from(
      new Set([
        ...(primary.mergedFromIds || []),
        ...absorbed.flatMap((a) => [a.id, ...(a.mergedFromIds || [])]),
      ])
    ).filter((id) => id !== primaryId);

    const mergedNotes = mergeDistinctNotes([primary.notes, ...absorbed.map((a) => a.notes)]);
    const canonicalId =
      primary.canonicalId?.trim() ||
      absorbed.find((a) => a.canonicalId?.trim())?.canonicalId?.trim() ||
      computeCanonicalId('unit', primary.label);

    const numericStrength =
      typeof primary.numericStrength === 'number' && !Number.isNaN(primary.numericStrength)
        ? primary.numericStrength
        : absorbed.find(
            (a) => typeof a.numericStrength === 'number' && !Number.isNaN(a.numericStrength)
          )?.numericStrength;
    const strength = primary.strength || absorbed.find((a) => a.strength)?.strength;
    const rangeKm =
      primary.rangeKm !== undefined
        ? primary.rangeKm
        : absorbed.find((a) => a.rangeKm !== undefined)?.rangeKm;
    const affiliation = primary.affiliation || absorbed.find((a) => a.affiliation)?.affiliation;
    const posture = primary.posture || absorbed.find((a) => a.posture)?.posture;
    const persistent = primary.persistent || absorbed.some((a) => a.persistent) || undefined;
    const reviewStatus =
      primary.reviewStatus ||
      (absorbed.some((a) => a.reviewStatus === 'canon')
        ? 'canon'
        : absorbed.find((a) => a.reviewStatus)?.reviewStatus);

    const mergedPrimary: MilitaryUnit = {
      ...primary,
      canonicalId,
      aliases: aliases.length > 0 ? aliases : undefined,
      mergedFromIds: mergedFromIds.length > 0 ? mergedFromIds : undefined,
      notes: mergedNotes ?? primary.notes,
      numericStrength,
      strength,
      rangeKm,
      affiliation,
      posture,
      persistent,
      reviewStatus,
    };

    nextUnits = age.units
      .filter((u) => !actualAbsorbedSet.has(u.id))
      .map((u) => (u.id === primaryId ? mergedPrimary : u));
  }

  // Rewire ALL GraphEdges touching any absorbed entity
  let rewiredEdges = 0;
  const nextEdges: GraphEdge[] = (age.edges || []).map((e) => {
    const rewFrom = e.fromKind === kind && absorbedSet.has(e.fromId);
    const rewTo = e.toKind === kind && absorbedSet.has(e.toId);
    if (!rewFrom && !rewTo) return e;
    rewiredEdges++;
    return {
      ...e,
      fromId: rewFrom ? primaryId : e.fromId,
      toId: rewTo ? primaryId : e.toId,
    };
  });

  // Rewire ALL EntityGroup.members touching any absorbed entity
  let rewiredGroups = 0;
  const nextGroups: EntityGroup[] = (age.groups || []).map((g) => {
    let changed = false;
    const seen = new Set<string>();
    const nextMembers: EntityGroup['members'] = [];
    for (const m of g.members) {
      let member = m;
      if (m.kind === kind && absorbedSet.has(m.id)) {
        changed = true;
        member = { kind, id: primaryId };
      }
      const key = `${member.kind}:${member.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        nextMembers.push(member);
      }
    }
    if (!changed) return g;
    rewiredGroups++;
    return { ...g, members: nextMembers };
  });

  // Rewire turn deltas when merging units
  const nextTurns =
    kind === 'unit' && (age.turns || []).length > 0
      ? age.turns.map((t) => {
          let changed = false;
          const unitPositions: Record<string, LonLat> = { ...(t.unitPositions || {}) };
          const unitStrengths: Record<string, string> = { ...(t.unitStrengths || {}) };

          for (const absId of absorbedSet) {
            if (absId in unitPositions) {
              changed = true;
              if (!(primaryId in unitPositions)) {
                unitPositions[primaryId] = unitPositions[absId];
              }
              delete unitPositions[absId];
            }
            if (absId in unitStrengths) {
              changed = true;
              if (!(primaryId in unitStrengths)) {
                unitStrengths[primaryId] = unitStrengths[absId];
              }
              delete unitStrengths[absId];
            }
          }
          return changed ? { ...t, unitPositions, unitStrengths } : t;
        })
      : age.turns;

  const candidateAge: AgeEra = {
    ...age,
    nodes: nextNodes,
    units: nextUnits,
    edges: nextEdges,
    groups: nextGroups,
    turns: nextTurns,
  };

  const repaired = repairAgeIntegrity(candidateAge);

  return {
    age: repaired.age,
    mergedCount,
    rewiredEdges,
    rewiredGroups,
  };
}

/**
 * Links co-located multi-role nodes (e.g. place + base + story + fourthSeal at one site)
 * via deduplicated `'same_place'` GraphEdges and stamps a shared `canonicalId` stem
 * on nodes lacking an explicit `canonicalId`.
 */
export function linkCoLocatedStack(
  age: AgeEra,
  primaryNodeId: string,
  stackedNodeIds: string[]
): { age: AgeEra; addedEdges: number } {
  const nodeMap = new Map(age.nodes.map((n) => [n.id, n]));
  const primary = nodeMap.get(primaryNodeId);
  if (!primary) return { age, addedEdges: 0 };

  const validStackedIds = Array.from(
    new Set(stackedNodeIds.filter((id) => id && id !== primaryNodeId && nodeMap.has(id)))
  );
  if (validStackedIds.length === 0) return { age, addedEdges: 0 };

  const stem =
    primary.canonicalId?.trim() || computeCanonicalId('node', primary.name, primary.lon, primary.lat);

  const existingEdges = age.edges || [];
  const existingPairSet = new Set<string>();
  const existingEdgeIds = new Set<string>();
  for (const e of existingEdges) {
    existingEdgeIds.add(e.id);
    if (e.relation === 'same_place' && e.fromKind === 'node' && e.toKind === 'node') {
      const a = e.fromId < e.toId ? e.fromId : e.toId;
      const b = e.fromId < e.toId ? e.toId : e.fromId;
      existingPairSet.add(`${a}|${b}`);
    }
  }

  const addedEdges: GraphEdge[] = [];
  for (const sid of validStackedIds) {
    const a = primaryNodeId < sid ? primaryNodeId : sid;
    const b = primaryNodeId < sid ? sid : primaryNodeId;
    const pairKey = `${a}|${b}`;
    if (existingPairSet.has(pairKey)) continue;
    existingPairSet.add(pairKey);

    let edgeId = `edge-same-place-${primaryNodeId}-${sid}`;
    let suffix = 2;
    while (existingEdgeIds.has(edgeId)) {
      edgeId = `edge-same-place-${primaryNodeId}-${sid}-${suffix++}`;
    }
    existingEdgeIds.add(edgeId);

    addedEdges.push({
      id: edgeId,
      relation: 'same_place',
      fromKind: 'node',
      fromId: primaryNodeId,
      toKind: 'node',
      toId: sid,
      label: `Same Place: ${primary.name}`,
    });
  }

  const stackedSet = new Set(validStackedIds);
  const usedCats = new Map<string, number>();
  let updatedNodes = false;

  const nextNodes = age.nodes.map((n) => {
    if (n.id === primaryNodeId) {
      if (n.canonicalId && n.canonicalId.trim().length > 0) return n;
      updatedNodes = true;
      return { ...n, canonicalId: stem };
    }
    if (stackedSet.has(n.id)) {
      if (n.canonicalId && n.canonicalId.trim().length > 0) return n;
      const count = (usedCats.get(n.category) || 0) + 1;
      usedCats.set(n.category, count);
      const suffix = count > 1 ? `${n.category}-${count}` : n.category;
      updatedNodes = true;
      return { ...n, canonicalId: `${stem}:${suffix}` };
    }
    return n;
  });

  if (addedEdges.length === 0 && !updatedNodes) {
    return { age, addedEdges: 0 };
  }

  return {
    age: {
      ...age,
      nodes: updatedNodes ? nextNodes : age.nodes,
      edges: addedEdges.length > 0 ? [...existingEdges, ...addedEdges] : existingEdges,
    },
    addedEdges: addedEdges.length,
  };
}

// ---------------------------------------------------------------------------
// Cross-Age Entity Lineage & Diff Engine
// ---------------------------------------------------------------------------

export interface EntityLineageHit {
  ageId: string;
  ageName: string;
  year: number;
  entityId: string;
  name: string;
  lon: number;
  lat: number;
  faction?: string;
  category?: string;
  matchConfidence: 'canonical' | 'id' | 'name_geo';
}

const LINEAGE_PROXIMITY_KM = 22;
const DIFF_PROXIMITY_KM = 25;
const MOVE_THRESHOLD_KM = 1.0;

function collectNormalizedNames(name: string, aliases?: string[]): Set<string> {
  const out = new Set<string>();
  const main = normalizeEntityName(name);
  if (main) out.add(main);
  for (const a of aliases || []) {
    const na = normalizeEntityName(a);
    if (na) out.add(na);
  }
  return out;
}

function setsIntersect(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) {
    if (b.has(x)) return true;
  }
  return false;
}

/**
 * Matches a node, unit, or group across all Ages by:
 * 1. `canonicalId` (`'canonical'`)
 * 2. Exact `id` or `mergedFromIds` cross-reference (`'id'`)
 * 3. Normalized name/alias match + geographic proximity < 22 km (`'name_geo'`)
 * Results are sorted by Age year ascending.
 */
export function findEntityLineage(
  ages: AgeEra[],
  kind: 'node' | 'unit' | 'group',
  entity: MapNode | MilitaryUnit | EntityGroup
): EntityLineageHit[] {
  const queryId = entity.id;
  const queryCanon = entity.canonicalId?.trim() || '';
  const queryMergedSet = new Set(entity.mergedFromIds || []);

  const queryName =
    kind === 'unit' ? (entity as MilitaryUnit).label : (entity as MapNode | EntityGroup).name;
  const queryNames = collectNormalizedNames(queryName, entity.aliases);
  const queryCategory =
    kind === 'node'
      ? (entity as MapNode).category
      : kind === 'unit'
        ? (entity as MilitaryUnit).type
        : (entity as EntityGroup).kind;

  let queryCoord: LonLat | null = null;
  if (kind === 'node') {
    const n = entity as MapNode;
    queryCoord = [n.lon, n.lat];
  } else if (kind === 'unit') {
    const u = entity as MilitaryUnit;
    queryCoord = [u.lon, u.lat];
  } else {
    const g = entity as EntityGroup;
    const ownerAge = ages.find((a) => (a.groups || []).some((x) => x.id === g.id));
    if (ownerAge) {
      queryCoord = computeGroupSummary(g, ownerAge).centroid;
    }
  }

  const hits: EntityLineageHit[] = [];

  for (const age of ages) {
    if (kind === 'node') {
      let best: {
        node: MapNode;
        confidence: EntityLineageHit['matchConfidence'];
        rank: number;
        catMatch: number;
        dist: number;
      } | null = null;

      for (const cand of age.nodes || []) {
        const d = queryCoord ? haversineKm(queryCoord, [cand.lon, cand.lat]) : 0;
        const catMatch = cand.category === queryCategory ? 1 : 0;

        let confidence: EntityLineageHit['matchConfidence'] | null = null;
        let rank = 99;

        if (queryCanon && cand.canonicalId?.trim() === queryCanon) {
          confidence = 'canonical';
          rank = 0;
        } else if (
          cand.id === queryId ||
          queryMergedSet.has(cand.id) ||
          (cand.mergedFromIds || []).includes(queryId)
        ) {
          confidence = 'id';
          rank = 1;
        } else if (
          queryNames.size > 0 &&
          d < LINEAGE_PROXIMITY_KM &&
          setsIntersect(queryNames, collectNormalizedNames(cand.name, cand.aliases))
        ) {
          confidence = 'name_geo';
          rank = 2;
        }

        if (!confidence) continue;
        if (
          !best ||
          rank < best.rank ||
          (rank === best.rank && catMatch > best.catMatch) ||
          (rank === best.rank && catMatch === best.catMatch && d < best.dist)
        ) {
          best = { node: cand, confidence, rank, catMatch, dist: d };
        }
      }

      if (best) {
        hits.push({
          ageId: age.id,
          ageName: age.name,
          year: age.meta?.year ?? 0,
          entityId: best.node.id,
          name: best.node.name,
          lon: best.node.lon,
          lat: best.node.lat,
          faction: best.node.faction,
          category: best.node.category,
          matchConfidence: best.confidence,
        });
      }
    } else if (kind === 'unit') {
      let best: {
        unit: MilitaryUnit;
        confidence: EntityLineageHit['matchConfidence'];
        rank: number;
        catMatch: number;
        dist: number;
      } | null = null;

      for (const cand of age.units || []) {
        const d = queryCoord ? haversineKm(queryCoord, [cand.lon, cand.lat]) : 0;
        const catMatch = cand.type === queryCategory ? 1 : 0;

        let confidence: EntityLineageHit['matchConfidence'] | null = null;
        let rank = 99;

        if (queryCanon && cand.canonicalId?.trim() === queryCanon) {
          confidence = 'canonical';
          rank = 0;
        } else if (
          cand.id === queryId ||
          queryMergedSet.has(cand.id) ||
          (cand.mergedFromIds || []).includes(queryId)
        ) {
          confidence = 'id';
          rank = 1;
        } else if (
          queryNames.size > 0 &&
          d < LINEAGE_PROXIMITY_KM &&
          setsIntersect(queryNames, collectNormalizedNames(cand.label, cand.aliases))
        ) {
          confidence = 'name_geo';
          rank = 2;
        }

        if (!confidence) continue;
        if (
          !best ||
          rank < best.rank ||
          (rank === best.rank && catMatch > best.catMatch) ||
          (rank === best.rank && catMatch === best.catMatch && d < best.dist)
        ) {
          best = { unit: cand, confidence, rank, catMatch, dist: d };
        }
      }

      if (best) {
        hits.push({
          ageId: age.id,
          ageName: age.name,
          year: age.meta?.year ?? 0,
          entityId: best.unit.id,
          name: best.unit.label,
          lon: best.unit.lon,
          lat: best.unit.lat,
          faction: best.unit.side,
          category: best.unit.type,
          matchConfidence: best.confidence,
        });
      }
    } else {
      let best: {
        group: EntityGroup;
        centroid: LonLat;
        confidence: EntityLineageHit['matchConfidence'];
        rank: number;
        dist: number;
      } | null = null;

      for (const cand of age.groups || []) {
        const candCentroid = computeGroupSummary(cand, age).centroid;
        const d = queryCoord && candCentroid ? haversineKm(queryCoord, candCentroid) : 0;

        let confidence: EntityLineageHit['matchConfidence'] | null = null;
        let rank = 99;

        if (queryCanon && cand.canonicalId?.trim() === queryCanon) {
          confidence = 'canonical';
          rank = 0;
        } else if (
          cand.id === queryId ||
          queryMergedSet.has(cand.id) ||
          (cand.mergedFromIds || []).includes(queryId)
        ) {
          confidence = 'id';
          rank = 1;
        } else if (
          queryNames.size > 0 &&
          (!queryCoord || !candCentroid || d < LINEAGE_PROXIMITY_KM) &&
          setsIntersect(queryNames, collectNormalizedNames(cand.name, cand.aliases))
        ) {
          confidence = 'name_geo';
          rank = 2;
        }

        if (!confidence) continue;
        if (!best || rank < best.rank || (rank === best.rank && d < best.dist)) {
          best = {
            group: cand,
            centroid: candCentroid || [0, 0],
            confidence,
            rank,
            dist: d,
          };
        }
      }

      if (best) {
        hits.push({
          ageId: age.id,
          ageName: age.name,
          year: age.meta?.year ?? 0,
          entityId: best.group.id,
          name: best.group.name,
          lon: best.centroid[0],
          lat: best.centroid[1],
          faction: best.group.side,
          category: best.group.kind,
          matchConfidence: best.confidence,
        });
      }
    }
  }

  hits.sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return a.ageId.localeCompare(b.ageId);
  });

  return hits;
}

/**
 * Propagates selected fields (`coords`, `name`, `faction`, `notes`, `canonicalId`)
 * from a source entity in `sourceAgeId` to matching lineage entities across other Ages.
 */
export function propagateEntityAcrossAges(
  ages: AgeEra[],
  sourceAgeId: string,
  kind: 'node' | 'unit',
  entityId: string,
  opts?: {
    fields?: ('coords' | 'name' | 'faction' | 'notes' | 'canonicalId')[];
    targetAgeIds?: string[];
  }
): { ages: AgeEra[]; updatedAges: number; updatedEntities: number } {
  const sourceAge = ages.find((a) => a.id === sourceAgeId);
  if (!sourceAge) return { ages, updatedAges: 0, updatedEntities: 0 };

  const sourceEntity =
    kind === 'node'
      ? sourceAge.nodes.find((n) => n.id === entityId)
      : sourceAge.units.find((u) => u.id === entityId);
  if (!sourceEntity) return { ages, updatedAges: 0, updatedEntities: 0 };

  const fields = new Set<'coords' | 'name' | 'faction' | 'notes' | 'canonicalId'>(
    opts?.fields ?? ['coords', 'name', 'faction', 'notes', 'canonicalId']
  );
  if (fields.size === 0) return { ages, updatedAges: 0, updatedEntities: 0 };

  const targetFilter = opts?.targetAgeIds ? new Set(opts.targetAgeIds) : null;
  const lineage = findEntityLineage(ages, kind, sourceEntity);
  const hitByAgeId = new Map<string, EntityLineageHit>();
  for (const hit of lineage) {
    if (hit.ageId === sourceAgeId) continue;
    if (targetFilter && !targetFilter.has(hit.ageId)) continue;
    hitByAgeId.set(hit.ageId, hit);
  }

  if (hitByAgeId.size === 0) {
    return { ages, updatedAges: 0, updatedEntities: 0 };
  }

  const canonicalValue =
    sourceEntity.canonicalId?.trim() ||
    (kind === 'node'
      ? computeCanonicalId(
          'node',
          (sourceEntity as MapNode).name,
          (sourceEntity as MapNode).lon,
          (sourceEntity as MapNode).lat,
          (sourceEntity as MapNode).category
        )
      : computeCanonicalId('unit', (sourceEntity as MilitaryUnit).label));

  let updatedAges = 0;
  let updatedEntities = 0;

  const nextAges = ages.map((age) => {
    const hit = hitByAgeId.get(age.id);
    if (!hit) return age;

    if (kind === 'node') {
      const src = sourceEntity as MapNode;
      let changedInAge = false;
      const nextNodes = age.nodes.map((n) => {
        if (n.id !== hit.entityId) return n;
        const patch: Partial<MapNode> = {};
        let changed = false;

        if (fields.has('coords') && (n.lon !== src.lon || n.lat !== src.lat)) {
          patch.lon = src.lon;
          patch.lat = src.lat;
          changed = true;
        }
        if (fields.has('name') && n.name !== src.name) {
          patch.name = src.name;
          changed = true;
        }
        if (fields.has('faction') && n.faction !== src.faction) {
          patch.faction = src.faction;
          changed = true;
        }
        if (fields.has('notes') && n.notes !== src.notes) {
          patch.notes = src.notes;
          changed = true;
        }
        if (fields.has('canonicalId') && n.canonicalId !== canonicalValue) {
          patch.canonicalId = canonicalValue;
          changed = true;
        }

        if (!changed) return n;
        changedInAge = true;
        updatedEntities++;
        return { ...n, ...patch };
      });

      if (!changedInAge) return age;
      updatedAges++;
      return { ...age, nodes: nextNodes };
    } else {
      const src = sourceEntity as MilitaryUnit;
      let changedInAge = false;
      const nextUnits = age.units.map((u) => {
        if (u.id !== hit.entityId) return u;
        const patch: Partial<MilitaryUnit> = {};
        let changed = false;

        if (fields.has('coords') && (u.lon !== src.lon || u.lat !== src.lat)) {
          patch.lon = src.lon;
          patch.lat = src.lat;
          changed = true;
        }
        if (fields.has('name') && u.label !== src.label) {
          patch.label = src.label;
          changed = true;
        }
        if (fields.has('faction') && u.side !== src.side) {
          patch.side = src.side;
          changed = true;
        }
        if (fields.has('notes') && u.notes !== src.notes) {
          patch.notes = src.notes;
          changed = true;
        }
        if (fields.has('canonicalId') && u.canonicalId !== canonicalValue) {
          patch.canonicalId = canonicalValue;
          changed = true;
        }

        if (!changed) return u;
        changedInAge = true;
        updatedEntities++;
        return { ...u, ...patch };
      });

      if (!changedInAge) return age;
      updatedAges++;
      return { ...age, units: nextUnits };
    }
  });

  return {
    ages: updatedAges > 0 ? nextAges : ages,
    updatedAges,
    updatedEntities,
  };
}

export interface AgeDiffEntry {
  kind: 'node' | 'unit' | 'line' | 'zone';
  status: 'added' | 'removed' | 'moved' | 'changed';
  id: string;
  canonicalKey: string;
  label: string;
  fromLonLat?: LonLat;
  toLonLat?: LonLat;
  distanceKm?: number;
  changes: string[];
  faction?: string;
}

export interface AgeDiffReport {
  fromAgeId: string;
  fromAgeName: string;
  fromYear: number;
  toAgeId: string;
  toAgeName: string;
  toYear: number;
  entries: AgeDiffEntry[];
  counts: {
    added: number;
    removed: number;
    moved: number;
    changed: number;
    unchanged: number;
  };
}

interface DiffEntityAdapter<T> {
  item: T;
  id: string;
  canonicalId: string;
  canonicalKey: string;
  label: string;
  normNames: Set<string>;
  mergedFromIds: Set<string>;
  category: string;
  coord: LonLat | null;
  faction?: string;
}

function matchCollections<T>(
  fromList: DiffEntityAdapter<T>[],
  toList: DiffEntityAdapter<T>[]
): {
  matched: Array<{ from: DiffEntityAdapter<T>; to: DiffEntityAdapter<T> }>;
  unmatchedFrom: DiffEntityAdapter<T>[];
  unmatchedTo: DiffEntityAdapter<T>[];
} {
  const matched: Array<{ from: DiffEntityAdapter<T>; to: DiffEntityAdapter<T> }> = [];
  const usedFrom = new Set<number>();
  const usedTo = new Set<number>();

  // Pass 1: exact non-empty canonicalId
  const toByCanon = new Map<string, number[]>();
  for (let j = 0; j < toList.length; j++) {
    const cid = toList[j].canonicalId;
    if (!cid) continue;
    let bucket = toByCanon.get(cid);
    if (!bucket) {
      bucket = [];
      toByCanon.set(cid, bucket);
    }
    bucket.push(j);
  }
  for (let i = 0; i < fromList.length; i++) {
    const cid = fromList[i].canonicalId;
    if (!cid) continue;
    const bucket = toByCanon.get(cid);
    if (!bucket) continue;
    const j = bucket.find((idx) => !usedTo.has(idx));
    if (j !== undefined) {
      usedFrom.add(i);
      usedTo.add(j);
      matched.push({ from: fromList[i], to: toList[j] });
    }
  }

  // Pass 2: exact ID or mergedFromIds cross-reference
  const toById = new Map<string, number>();
  for (let j = 0; j < toList.length; j++) {
    if (!usedTo.has(j)) toById.set(toList[j].id, j);
  }
  for (let i = 0; i < fromList.length; i++) {
    if (usedFrom.has(i)) continue;
    const f = fromList[i];
    let hitJ = toById.get(f.id);
    if (hitJ !== undefined && usedTo.has(hitJ)) hitJ = undefined;

    if (hitJ === undefined) {
      for (let j = 0; j < toList.length; j++) {
        if (usedTo.has(j)) continue;
        const t = toList[j];
        if (f.mergedFromIds.has(t.id) || t.mergedFromIds.has(f.id)) {
          hitJ = j;
          break;
        }
      }
    }
    if (hitJ !== undefined) {
      usedFrom.add(i);
      usedTo.add(hitJ);
      matched.push({ from: f, to: toList[hitJ] });
    }
  }

  // Pass 3: normalized name/alias + proximity < 25 km (greedy closest)
  const candidates: Array<{ i: number; j: number; catMatch: number; dist: number }> = [];
  for (let i = 0; i < fromList.length; i++) {
    if (usedFrom.has(i) || fromList[i].normNames.size === 0) continue;
    const f = fromList[i];
    for (let j = 0; j < toList.length; j++) {
      if (usedTo.has(j) || toList[j].normNames.size === 0) continue;
      const t = toList[j];
      if (!setsIntersect(f.normNames, t.normNames)) continue;
      const d = f.coord && t.coord ? haversineKm(f.coord, t.coord) : 0;
      if (d >= DIFF_PROXIMITY_KM) continue;
      candidates.push({ i, j, catMatch: f.category === t.category ? 1 : 0, dist: d });
    }
  }
  candidates.sort((a, b) => {
    if (b.catMatch !== a.catMatch) return b.catMatch - a.catMatch;
    if (a.dist !== b.dist) return a.dist - b.dist;
    return a.i - b.i || a.j - b.j;
  });
  for (const c of candidates) {
    if (usedFrom.has(c.i) || usedTo.has(c.j)) continue;
    usedFrom.add(c.i);
    usedTo.add(c.j);
    matched.push({ from: fromList[c.i], to: toList[c.j] });
  }

  const unmatchedFrom = fromList.filter((_, i) => !usedFrom.has(i));
  const unmatchedTo = toList.filter((_, j) => !usedTo.has(j));

  return { matched, unmatchedFrom, unmatchedTo };
}

function polylineGeometryChanged(a?: LonLat[], b?: LonLat[]): boolean {
  const pa = a || [];
  const pb = b || [];
  if (pa.length !== pb.length) return true;
  for (let i = 0; i < pa.length; i++) {
    if (haversineKm(pa[i], pb[i]) > 0.5) return true;
  }
  return false;
}

/**
 * Compares two AgeEras across `nodes`, `units`, `lines`, and `zones`,
 * matching entities by `canonicalId`, `id`, or normalized name + < 25 km proximity
 * and classifying every entity as `added`, `removed`, `moved`, `changed`, or `unchanged`.
 */
export function diffAges(fromAge: AgeEra, toAge: AgeEra): AgeDiffReport {
  const entries: AgeDiffEntry[] = [];
  const counts = {
    added: 0,
    removed: 0,
    moved: 0,
    changed: 0,
    unchanged: 0,
  };

  // --- Nodes ---
  const adaptNode = (n: MapNode): DiffEntityAdapter<MapNode> => ({
    item: n,
    id: n.id,
    canonicalId: n.canonicalId?.trim() || '',
    canonicalKey:
      n.canonicalId?.trim() || computeCanonicalId('node', n.name, n.lon, n.lat, n.category),
    label: n.name,
    normNames: collectNormalizedNames(n.name, n.aliases),
    mergedFromIds: new Set(n.mergedFromIds || []),
    category: n.category,
    coord: [n.lon, n.lat],
    faction: n.faction,
  });

  const nodeMatch = matchCollections(
    (fromAge.nodes || []).map(adaptNode),
    (toAge.nodes || []).map(adaptNode)
  );

  for (const { from, to } of nodeMatch.matched) {
    const a = from.item;
    const b = to.item;
    const dist = round2(haversineKm([a.lon, a.lat], [b.lon, b.lat]));
    const changes: string[] = [];

    if (a.name !== b.name) changes.push(`renamed: "${a.name}" → "${b.name}"`);
    if (a.category !== b.category) changes.push(`category: ${a.category} → ${b.category}`);
    if ((a.faction || '') !== (b.faction || '')) {
      changes.push(`faction: ${a.faction || 'none'} → ${b.faction || 'none'}`);
    }
    if (a.tier !== b.tier) changes.push(`tier: ${a.tier ?? '—'} → ${b.tier ?? '—'}`);
    if (a.basePop !== b.basePop || a.popOverride !== b.popOverride) {
      changes.push('population updated');
    }
    if (a.baseOutput !== b.baseOutput || a.outputOverride !== b.outputOverride) {
      changes.push('output updated');
    }
    if ((a.localPlanId || null) !== (b.localPlanId || null)) {
      changes.push('local plan updated');
    }
    if ((a.notes || '').trim() !== (b.notes || '').trim()) {
      changes.push('notes updated');
    }
    if ((a.reviewStatus || '') !== (b.reviewStatus || '')) {
      changes.push(`review: ${a.reviewStatus || 'unset'} → ${b.reviewStatus || 'unset'}`);
    }

    if (dist > MOVE_THRESHOLD_KM) {
      changes.unshift(`moved ${dist.toFixed(1)} km`);
      counts.moved++;
      entries.push({
        kind: 'node',
        status: 'moved',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.name,
        fromLonLat: [a.lon, a.lat],
        toLonLat: [b.lon, b.lat],
        distanceKm: dist,
        changes,
        faction: b.faction,
      });
    } else if (changes.length > 0) {
      counts.changed++;
      entries.push({
        kind: 'node',
        status: 'changed',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.name,
        fromLonLat: [a.lon, a.lat],
        toLonLat: [b.lon, b.lat],
        distanceKm: dist,
        changes,
        faction: b.faction,
      });
    } else {
      counts.unchanged++;
    }
  }
  for (const t of nodeMatch.unmatchedTo) {
    counts.added++;
    entries.push({
      kind: 'node',
      status: 'added',
      id: t.id,
      canonicalKey: t.canonicalKey,
      label: t.label,
      toLonLat: t.coord || undefined,
      changes: ['added'],
      faction: t.faction,
    });
  }
  for (const f of nodeMatch.unmatchedFrom) {
    counts.removed++;
    entries.push({
      kind: 'node',
      status: 'removed',
      id: f.id,
      canonicalKey: f.canonicalKey,
      label: f.label,
      fromLonLat: f.coord || undefined,
      changes: ['removed'],
      faction: f.faction,
    });
  }

  // --- Units ---
  const adaptUnit = (u: MilitaryUnit): DiffEntityAdapter<MilitaryUnit> => ({
    item: u,
    id: u.id,
    canonicalId: u.canonicalId?.trim() || '',
    canonicalKey: u.canonicalId?.trim() || computeCanonicalId('unit', u.label),
    label: u.label,
    normNames: collectNormalizedNames(u.label, u.aliases),
    mergedFromIds: new Set(u.mergedFromIds || []),
    category: u.type,
    coord: [u.lon, u.lat],
    faction: u.side,
  });

  const unitMatch = matchCollections(
    (fromAge.units || []).map(adaptUnit),
    (toAge.units || []).map(adaptUnit)
  );

  for (const { from, to } of unitMatch.matched) {
    const a = from.item;
    const b = to.item;
    const dist = round2(haversineKm([a.lon, a.lat], [b.lon, b.lat]));
    const changes: string[] = [];

    if (a.label !== b.label) changes.push(`renamed: "${a.label}" → "${b.label}"`);
    if (a.side !== b.side) changes.push(`faction: ${a.side} → ${b.side}`);
    if (a.type !== b.type) changes.push(`type: ${a.type} → ${b.type}`);
    if (a.echelon !== b.echelon) changes.push(`echelon: ${a.echelon} → ${b.echelon}`);
    if ((a.strength || '') !== (b.strength || '') || a.numericStrength !== b.numericStrength) {
      changes.push(
        `strength: ${a.strength || a.numericStrength || '—'} → ${b.strength || b.numericStrength || '—'}`
      );
    }
    if ((a.posture || '') !== (b.posture || '')) {
      changes.push(`posture: ${a.posture || 'none'} → ${b.posture || 'none'}`);
    }
    if ((a.notes || '').trim() !== (b.notes || '').trim()) {
      changes.push('notes updated');
    }
    if ((a.reviewStatus || '') !== (b.reviewStatus || '')) {
      changes.push(`review: ${a.reviewStatus || 'unset'} → ${b.reviewStatus || 'unset'}`);
    }

    if (dist > MOVE_THRESHOLD_KM) {
      changes.unshift(`moved ${dist.toFixed(1)} km`);
      counts.moved++;
      entries.push({
        kind: 'unit',
        status: 'moved',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.label,
        fromLonLat: [a.lon, a.lat],
        toLonLat: [b.lon, b.lat],
        distanceKm: dist,
        changes,
        faction: b.side,
      });
    } else if (changes.length > 0) {
      counts.changed++;
      entries.push({
        kind: 'unit',
        status: 'changed',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.label,
        fromLonLat: [a.lon, a.lat],
        toLonLat: [b.lon, b.lat],
        distanceKm: dist,
        changes,
        faction: b.side,
      });
    } else {
      counts.unchanged++;
    }
  }
  for (const t of unitMatch.unmatchedTo) {
    counts.added++;
    entries.push({
      kind: 'unit',
      status: 'added',
      id: t.id,
      canonicalKey: t.canonicalKey,
      label: t.label,
      toLonLat: t.coord || undefined,
      changes: ['added'],
      faction: t.faction,
    });
  }
  for (const f of unitMatch.unmatchedFrom) {
    counts.removed++;
    entries.push({
      kind: 'unit',
      status: 'removed',
      id: f.id,
      canonicalKey: f.canonicalKey,
      label: f.label,
      fromLonLat: f.coord || undefined,
      changes: ['removed'],
      faction: f.faction,
    });
  }

  // --- Lines ---
  const adaptLine = (l: MapLine): DiffEntityAdapter<MapLine> => {
    const c = getLineCentroid(l);
    return {
      item: l,
      id: l.id,
      canonicalId: l.canonicalId?.trim() || '',
      canonicalKey:
        l.canonicalId?.trim() || computeCanonicalId('line', l.label, c?.[0], c?.[1], l.category),
      label: l.label,
      normNames: collectNormalizedNames(l.label, l.aliases),
      mergedFromIds: new Set(l.mergedFromIds || []),
      category: l.category,
      coord: c,
      faction: l.side,
    };
  };

  const lineMatch = matchCollections(
    (fromAge.lines || []).map(adaptLine),
    (toAge.lines || []).map(adaptLine)
  );

  for (const { from, to } of lineMatch.matched) {
    const a = from.item;
    const b = to.item;
    const dist =
      from.coord && to.coord ? round2(haversineKm(from.coord, to.coord)) : 0;
    const changes: string[] = [];

    if (a.label !== b.label) changes.push(`renamed: "${a.label}" → "${b.label}"`);
    if (a.category !== b.category) changes.push(`category: ${a.category} → ${b.category}`);
    if ((a.side || '') !== (b.side || '')) {
      changes.push(`faction: ${a.side || 'none'} → ${b.side || 'none'}`);
    }
    if ((a.notes || '').trim() !== (b.notes || '').trim()) changes.push('notes updated');
    const geomChanged = polylineGeometryChanged(a.pts, b.pts);
    if (geomChanged && dist <= MOVE_THRESHOLD_KM) changes.push('geometry updated');

    if (dist > MOVE_THRESHOLD_KM) {
      changes.unshift(`moved ${dist.toFixed(1)} km`);
      counts.moved++;
      entries.push({
        kind: 'line',
        status: 'moved',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.label,
        fromLonLat: from.coord || undefined,
        toLonLat: to.coord || undefined,
        distanceKm: dist,
        changes,
        faction: b.side,
      });
    } else if (changes.length > 0) {
      counts.changed++;
      entries.push({
        kind: 'line',
        status: 'changed',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.label,
        fromLonLat: from.coord || undefined,
        toLonLat: to.coord || undefined,
        distanceKm: dist,
        changes,
        faction: b.side,
      });
    } else {
      counts.unchanged++;
    }
  }
  for (const t of lineMatch.unmatchedTo) {
    counts.added++;
    entries.push({
      kind: 'line',
      status: 'added',
      id: t.id,
      canonicalKey: t.canonicalKey,
      label: t.label,
      toLonLat: t.coord || undefined,
      changes: ['added'],
      faction: t.faction,
    });
  }
  for (const f of lineMatch.unmatchedFrom) {
    counts.removed++;
    entries.push({
      kind: 'line',
      status: 'removed',
      id: f.id,
      canonicalKey: f.canonicalKey,
      label: f.label,
      fromLonLat: f.coord || undefined,
      changes: ['removed'],
      faction: f.faction,
    });
  }

  // --- Zones ---
  const adaptZone = (z: MapZone): DiffEntityAdapter<MapZone> => {
    const c = getZoneCentroid(z);
    return {
      item: z,
      id: z.id,
      canonicalId: z.canonicalId?.trim() || '',
      canonicalKey:
        z.canonicalId?.trim() || computeCanonicalId('zone', z.label, c?.[0], c?.[1], z.category),
      label: z.label,
      normNames: collectNormalizedNames(z.label, z.aliases),
      mergedFromIds: new Set(z.mergedFromIds || []),
      category: z.category,
      coord: c,
      faction: z.side,
    };
  };

  const zoneMatch = matchCollections(
    (fromAge.zones || []).map(adaptZone),
    (toAge.zones || []).map(adaptZone)
  );

  for (const { from, to } of zoneMatch.matched) {
    const a = from.item;
    const b = to.item;
    const dist =
      from.coord && to.coord ? round2(haversineKm(from.coord, to.coord)) : 0;
    const changes: string[] = [];

    if (a.label !== b.label) changes.push(`renamed: "${a.label}" → "${b.label}"`);
    if (a.category !== b.category) changes.push(`category: ${a.category} → ${b.category}`);
    if ((a.side || '') !== (b.side || '')) {
      changes.push(`faction: ${a.side || 'none'} → ${b.side || 'none'}`);
    }
    if ((a.notes || '').trim() !== (b.notes || '').trim()) changes.push('notes updated');
    const geomChanged = polylineGeometryChanged(a.pts, b.pts);
    if (geomChanged && dist <= MOVE_THRESHOLD_KM) changes.push('boundary updated');

    if (dist > MOVE_THRESHOLD_KM) {
      changes.unshift(`moved ${dist.toFixed(1)} km`);
      counts.moved++;
      entries.push({
        kind: 'zone',
        status: 'moved',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.label,
        fromLonLat: from.coord || undefined,
        toLonLat: to.coord || undefined,
        distanceKm: dist,
        changes,
        faction: b.side,
      });
    } else if (changes.length > 0) {
      counts.changed++;
      entries.push({
        kind: 'zone',
        status: 'changed',
        id: b.id,
        canonicalKey: to.canonicalKey,
        label: b.label,
        fromLonLat: from.coord || undefined,
        toLonLat: to.coord || undefined,
        distanceKm: dist,
        changes,
        faction: b.side,
      });
    } else {
      counts.unchanged++;
    }
  }
  for (const t of zoneMatch.unmatchedTo) {
    counts.added++;
    entries.push({
      kind: 'zone',
      status: 'added',
      id: t.id,
      canonicalKey: t.canonicalKey,
      label: t.label,
      toLonLat: t.coord || undefined,
      changes: ['added'],
      faction: t.faction,
    });
  }
  for (const f of zoneMatch.unmatchedFrom) {
    counts.removed++;
    entries.push({
      kind: 'zone',
      status: 'removed',
      id: f.id,
      canonicalKey: f.canonicalKey,
      label: f.label,
      fromLonLat: f.coord || undefined,
      changes: ['removed'],
      faction: f.faction,
    });
  }

  const statusOrder: Record<AgeDiffEntry['status'], number> = {
    added: 0,
    removed: 1,
    moved: 2,
    changed: 3,
  };
  entries.sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
    return a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  });

  return {
    fromAgeId: fromAge.id,
    fromAgeName: fromAge.name,
    fromYear: fromAge.meta?.year ?? 0,
    toAgeId: toAge.id,
    toAgeName: toAge.name,
    toYear: toAge.meta?.year ?? 0,
    entries,
    counts,
  };
}

// ---------------------------------------------------------------------------
// Canon Health Linter
// ---------------------------------------------------------------------------

export interface CanonLintIssue {
  id: string;
  severity: 'warn' | 'info' | 'error';
  code:
    | 'duplicate_cluster'
    | 'orphan_edge'
    | 'unsure_review'
    | 'missing_notes_major'
    | 'unsupplied_unit'
    | 'unlinked_formation'
    | 'isolated_node';
  title: string;
  detail: string;
  entityRef?: { kind: 'node' | 'unit' | 'group' | 'edge'; id: string };
  lonLat?: LonLat;
}

const MAJOR_NOTE_CATEGORIES = new Set(['fort', 'base']);
const ISOLATED_CHECK_CATEGORIES = new Set(['depot', 'fort']);

/**
 * Combines duplicate cluster detection, structural integrity auditing, review flag checks,
 * missing major-node notes, unsupplied combat units, unlinked formations, and isolated
 * strategic nodes into one actionable Canon Health diagnostic list.
 */
export function lintAgeCanon(age: AgeEra): CanonLintIssue[] {
  const issues: CanonLintIssue[] = [];

  // 1. Duplicate clusters & unlinked co-located multi-role stacks
  const clusters = detectDuplicateClusters(age);
  for (const c of clusters) {
    if (c.suggestedAction === 'merge') {
      issues.push({
        id: `lint:${c.id}`,
        severity: 'warn',
        code: 'duplicate_cluster',
        title: `Duplicate ${c.kind}s: ${c.memberNames[0]}`,
        detail: `${c.memberIds.length} ${c.kind} records within ${c.distanceKm} km (${c.reason}): ${c.memberNames.join(', ')}.`,
        entityRef: { kind: c.kind, id: c.primaryId },
        lonLat: [c.lon, c.lat],
      });
    } else if (!c.alreadyLinked) {
      issues.push({
        id: `lint:${c.id}`,
        severity: 'info',
        code: 'duplicate_cluster',
        title: `Unlinked co-located stack: ${c.memberNames[0]}`,
        detail: `${c.memberIds.length} co-located nodes (${c.categories.join(', ')}) within ${c.distanceKm} km lack 'same_place' links.`,
        entityRef: { kind: 'node', id: c.primaryId },
        lonLat: [c.lon, c.lat],
      });
    }
  }

  // 2. Structural integrity audit (orphan / self-loop / duplicate edges)
  const integrity = auditAgeIntegrity(age);
  for (const eid of integrity.orphanEdgeIds) {
    issues.push({
      id: `lint:orphan-edge:${eid}`,
      severity: 'error',
      code: 'orphan_edge',
      title: `Orphan graph edge: ${eid}`,
      detail: 'Graph edge references a deleted or non-existent entity.',
      entityRef: { kind: 'edge', id: eid },
    });
  }
  for (const eid of integrity.selfLoopEdgeIds) {
    issues.push({
      id: `lint:selfloop-edge:${eid}`,
      severity: 'warn',
      code: 'orphan_edge',
      title: `Self-loop graph edge: ${eid}`,
      detail: 'Graph edge connects an entity to itself.',
      entityRef: { kind: 'edge', id: eid },
    });
  }
  for (const eid of integrity.duplicateEdgeIds) {
    issues.push({
      id: `lint:dup-edge:${eid}`,
      severity: 'info',
      code: 'orphan_edge',
      title: `Duplicate graph edge: ${eid}`,
      detail: 'Redundant duplicate relation between the same endpoints.',
      entityRef: { kind: 'edge', id: eid },
    });
  }

  // 3. Review status flags (`unsure`, `rework`, `out_of_place`)
  for (const n of age.nodes || []) {
    if (
      n.reviewStatus === 'unsure' ||
      n.reviewStatus === 'rework' ||
      n.reviewStatus === 'out_of_place'
    ) {
      issues.push({
        id: `lint:review:node:${n.id}`,
        severity: n.reviewStatus === 'unsure' ? 'info' : 'warn',
        code: 'unsure_review',
        title: `Review (${n.reviewStatus}): ${n.name}`,
        detail: n.reviewNote?.trim() || `Node flagged as ${n.reviewStatus}.`,
        entityRef: { kind: 'node', id: n.id },
        lonLat: [n.lon, n.lat],
      });
    }
  }
  for (const u of age.units || []) {
    if (
      u.reviewStatus === 'unsure' ||
      u.reviewStatus === 'rework' ||
      u.reviewStatus === 'out_of_place'
    ) {
      issues.push({
        id: `lint:review:unit:${u.id}`,
        severity: u.reviewStatus === 'unsure' ? 'info' : 'warn',
        code: 'unsure_review',
        title: `Review (${u.reviewStatus}): ${u.label}`,
        detail: u.reviewNote?.trim() || `Unit flagged as ${u.reviewStatus}.`,
        entityRef: { kind: 'unit', id: u.id },
        lonLat: [u.lon, u.lat],
      });
    }
  }
  for (const g of age.groups || []) {
    if (
      g.reviewStatus === 'unsure' ||
      g.reviewStatus === 'rework' ||
      g.reviewStatus === 'out_of_place'
    ) {
      const c = computeGroupSummary(g, age).centroid;
      issues.push({
        id: `lint:review:group:${g.id}`,
        severity: g.reviewStatus === 'unsure' ? 'info' : 'warn',
        code: 'unsure_review',
        title: `Review (${g.reviewStatus}): ${g.name}`,
        detail: g.reviewNote?.trim() || `Group flagged as ${g.reviewStatus}.`,
        entityRef: { kind: 'group', id: g.id },
        lonLat: c || undefined,
      });
    }
  }

  // 4. Missing notes on major nodes
  for (const n of age.nodes || []) {
    const isMajor = n.tier === 0 || Boolean(n.isBig) || MAJOR_NOTE_CATEGORIES.has(n.category);
    if (isMajor && !(n.notes || '').trim()) {
      issues.push({
        id: `lint:notes:node:${n.id}`,
        severity: 'info',
        code: 'missing_notes_major',
        title: `Missing notes on major ${n.category}: ${n.name}`,
        detail: `Major site "${n.name}" has no lore or operational notes.`,
        entityRef: { kind: 'node', id: n.id },
        lonLat: [n.lon, n.lat],
      });
    }
  }

  // 5. Unsupplied combat units
  const supplySummary = analyzeSupplyNetwork(age);
  for (const u of age.units || []) {
    if (u.isDraft || u.side === 'plan') continue;
    const fieldRes = resolveUnitFieldSupply(age, u, supplySummary);
    if (!fieldRes.supplied) {
      issues.push({
        id: `lint:unsupplied:unit:${u.id}`,
        severity: 'warn',
        code: 'unsupplied_unit',
        title: `Unsupplied unit: ${u.label}`,
        detail: `Unit "${u.label}" (${u.side}) has neither graph supply nor a friendly logistics hub within reach.`,
        entityRef: { kind: 'unit', id: u.id },
        lonLat: [u.lon, u.lat],
      });
    }
  }

  // 6. Formations missing valid command/supply edges (ignoring orphan edges)
  const orphanEdgeSet = new Set(integrity.orphanEdgeIds);
  const validEdges = (age.edges || []).filter((e) => !orphanEdgeSet.has(e.id));
  for (const g of age.groups || []) {
    const memberUnitIds = new Set(g.members.filter((m) => m.kind === 'unit').map((m) => m.id));
    if (g.kind !== 'formation' && memberUnitIds.size === 0) continue;

    const hasCmdOrSupply = validEdges.some((e) => {
      if (e.relation !== 'commands' && e.relation !== 'supplies' && e.relation !== 'produces_for') {
        return false;
      }
      if ((e.fromKind === 'group' && e.fromId === g.id) || (e.toKind === 'group' && e.toId === g.id)) {
        return true;
      }
      if (
        (e.fromKind === 'unit' && memberUnitIds.has(e.fromId)) ||
        (e.toKind === 'unit' && memberUnitIds.has(e.toId))
      ) {
        return true;
      }
      return false;
    });

    if (!hasCmdOrSupply) {
      const c = computeGroupSummary(g, age).centroid;
      issues.push({
        id: `lint:unlinked-formation:${g.id}`,
        severity: 'warn',
        code: 'unlinked_formation',
        title: `Unlinked formation: ${g.name}`,
        detail: `Formation "${g.name}" (${g.members.length} members) has no command or supply graph edges.`,
        entityRef: { kind: 'group', id: g.id },
        lonLat: c || undefined,
      });
    }
  }

  // 7. Isolated strategic nodes (depots/forts with zero valid relational edges)
  const validEdgeCounts = new Map<string, number>();
  for (const e of validEdges) {
    const fk = `${e.fromKind}:${e.fromId}`;
    const tk = `${e.toKind}:${e.toId}`;
    validEdgeCounts.set(fk, (validEdgeCounts.get(fk) || 0) + 1);
    validEdgeCounts.set(tk, (validEdgeCounts.get(tk) || 0) + 1);
  }
  for (const n of age.nodes || []) {
    if (!ISOLATED_CHECK_CATEGORIES.has(n.category)) continue;
    if ((validEdgeCounts.get(`node:${n.id}`) || 0) === 0) {
      issues.push({
        id: `lint:isolated:node:${n.id}`,
        severity: 'info',
        code: 'isolated_node',
        title: `Isolated ${n.category}: ${n.name}`,
        detail: `${n.category} "${n.name}" has no incoming or outgoing relational graph edges.`,
        entityRef: { kind: 'node', id: n.id },
        lonLat: [n.lon, n.lat],
      });
    }
  }

  const sevRank: Record<CanonLintIssue['severity'], number> = {
    error: 0,
    warn: 1,
    info: 2,
  };
  issues.sort((a, b) => {
    if (sevRank[a.severity] !== sevRank[b.severity]) return sevRank[a.severity] - sevRank[b.severity];
    if (a.code !== b.code) return a.code.localeCompare(b.code);
    return a.id.localeCompare(b.id);
  });

  return issues;
}
