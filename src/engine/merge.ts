import { cloneSafe, repairAgeIntegrity } from './invariants';
import type { GeoBox } from './terrainIntel';
import type {
  AgeEra,
  CoupledFront,
  EntityGroup,
  GraphEdge,
  LonLat,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  NodeCategory,
  PowerEntry,
  RegionEntry,
  TimelineEvent,
  WargameScenario,
  WorldState,
} from '../types/world';
import { haversineKm, polygonCentroid } from '../utils/geo';

export type MergeMode = 'add_missing' | 'update_matching' | 'replace_area';
export type MergeScope = 'whole_stage' | 'area';
export type MergeMatchStrategy = 'id_only' | 'id_or_geo';
export type MergeNodeFilter = 'all' | 'military' | 'economy' | 'settlements' | 'lore';

export interface MergeCategories {
  units: boolean;
  nodes: boolean;
  lines: boolean;
  zones: boolean;
  coupledFronts: boolean;
  groups: boolean;
  edges: boolean;
  powers: boolean;
  regions: boolean;
  timeline: boolean;
  scenarios: boolean;
}

export const DEFAULT_MERGE_CATEGORIES: MergeCategories = {
  units: true,
  nodes: true,
  lines: true,
  zones: true,
  coupledFronts: true,
  groups: true,
  edges: true,
  powers: false,
  regions: false,
  timeline: false,
  scenarios: false,
};

export interface MergeOptions {
  mode: MergeMode;
  scope: MergeScope;
  area: GeoBox | null;
  matchStrategy: MergeMatchStrategy;
  nodeFilter: MergeNodeFilter;
  categories: MergeCategories;
  flagImported: boolean;
  flagNote?: string;
}

export interface CategoryDiff {
  add: number;
  update: number;
  skip: number;
  remove: number;
  samplesAdd: string[];
  samplesUpdate: string[];
  samplesRemove: string[];
}

export interface MergeWorldExtras {
  timeline: TimelineEvent[];
  scenarios: WargameScenario[];
}

export interface MergePreview {
  byCategory: Record<keyof MergeCategories, CategoryDiff>;
  totals: {
    add: number;
    update: number;
    skip: number;
    remove: number;
  };
}

export interface ParsedMergeFile {
  title: string;
  ages: AgeEra[];
  timeline: TimelineEvent[];
  scenarios: WargameScenario[];
}

const MILITARY_NODE_CATS = new Set<NodeCategory>([
  'base',
  'fort',
  'airfield',
  'depot',
  'crossing',
  'mine',
  'site',
]);
const ECONOMY_NODE_CATS = new Set<NodeCategory>(['industry', 'oil', 'depot']);
const SETTLEMENT_NODE_CATS = new Set<NodeCategory>(['place']);
const LORE_NODE_CATS = new Set<NodeCategory>(['story', 'fourthSeal', 'housePost', 'pin']);

export function nodeMatchesFilter(node: MapNode, filter: MergeNodeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'military') return MILITARY_NODE_CATS.has(node.category);
  if (filter === 'economy') return ECONOMY_NODE_CATS.has(node.category);
  if (filter === 'settlements') return SETTLEMENT_NODE_CATS.has(node.category);
  if (filter === 'lore') return LORE_NODE_CATS.has(node.category);
  return true;
}

function normText(s?: string): string {
  return (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function pointInBox(lon: number, lat: number, box: GeoBox): boolean {
  return lon >= box.minLon && lon <= box.maxLon && lat >= box.minLat && lat <= box.maxLat;
}

function ptsOverlapBox(pts: LonLat[] | undefined, box: GeoBox): boolean {
  if (!pts || pts.length === 0) return false;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of pts) {
    if (pointInBox(lon, lat, box)) return true;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return !(maxLon < box.minLon || minLon > box.maxLon || maxLat < box.minLat || minLat > box.maxLat);
}

function isUnitInScope(u: MilitaryUnit, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  return pointInBox(u.lon, u.lat, opts.area);
}

function isNodeInScope(n: MapNode, opts: MergeOptions): boolean {
  if (!nodeMatchesFilter(n, opts.nodeFilter)) return false;
  if (opts.scope !== 'area' || !opts.area) return true;
  return pointInBox(n.lon, n.lat, opts.area);
}

function isLineInScope(l: MapLine, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  return ptsOverlapBox(l.pts, opts.area);
}

function isZoneInScope(z: MapZone, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  if (z.center && pointInBox(z.center[0], z.center[1], opts.area)) return true;
  return ptsOverlapBox(z.pts, opts.area);
}

function isCoupledFrontInScope(cf: CoupledFront, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  return ptsOverlapBox(cf.arcPts, opts.area);
}

function isPowerInScope(p: PowerEntry, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  return pointInBox(p.p[0], p.p[1], opts.area);
}

function isRegionInScope(r: RegionEntry, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  return pointInBox(r.p[0], r.p[1], opts.area);
}

function isTimelineInScope(t: TimelineEvent, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  if (!t.anchor) return false;
  return pointInBox(t.anchor[0], t.anchor[1], opts.area);
}

function isScenarioInScope(s: WargameScenario, opts: MergeOptions): boolean {
  if (opts.scope !== 'area' || !opts.area) return true;
  if (s.defaultView && pointInBox(s.defaultView.lon, s.defaultView.lat, opts.area)) return true;
  if (s.bounds) {
    const [bMinLon, bMinLat, bMaxLon, bMaxLat] = s.bounds;
    return !(
      bMaxLon < opts.area.minLon ||
      bMinLon > opts.area.maxLon ||
      bMaxLat < opts.area.minLat ||
      bMinLat > opts.area.maxLat
    );
  }
  return false;
}

function findUnitMatchIndex(
  candidate: MilitaryUnit,
  list: MilitaryUnit[],
  strategy: MergeMatchStrategy
): number {
  const byId = list.findIndex((u) => u.id === candidate.id);
  if (byId >= 0) return byId;
  if (strategy === 'id_or_geo') {
    const cname = normText(candidate.label);
    if (!cname) return -1;
    return list.findIndex(
      (u) =>
        normText(u.label) === cname &&
        u.side === candidate.side &&
        haversineKm([u.lon, u.lat], [candidate.lon, candidate.lat]) <= 18
    );
  }
  return -1;
}

function findNodeMatchIndex(
  candidate: MapNode,
  list: MapNode[],
  strategy: MergeMatchStrategy
): number {
  const byId = list.findIndex((n) => n.id === candidate.id);
  if (byId >= 0) return byId;
  if (strategy === 'id_or_geo') {
    const cname = normText(candidate.name);
    if (!cname) return -1;
    return list.findIndex(
      (n) =>
        n.category === candidate.category &&
        normText(n.name) === cname &&
        haversineKm([n.lon, n.lat], [candidate.lon, candidate.lat]) <= 18
    );
  }
  return -1;
}

function lineAnchor(l: MapLine): LonLat | null {
  if (!l.pts.length) return null;
  return l.pts[Math.floor(l.pts.length / 2)];
}

function findLineMatchIndex(
  candidate: MapLine,
  list: MapLine[],
  strategy: MergeMatchStrategy
): number {
  const byId = list.findIndex((l) => l.id === candidate.id);
  if (byId >= 0) return byId;
  if (strategy === 'id_or_geo') {
    const clabel = normText(candidate.label);
    const ca = lineAnchor(candidate);
    if (!clabel || !ca) return -1;
    return list.findIndex((l) => {
      if (l.category !== candidate.category || normText(l.label) !== clabel) return false;
      const la = lineAnchor(l);
      return la ? haversineKm(la, ca) <= 30 : false;
    });
  }
  return -1;
}

function zoneAnchor(z: MapZone): LonLat | null {
  if (z.center) return z.center;
  if (z.pts && z.pts.length) return polygonCentroid(z.pts);
  return null;
}

function findZoneMatchIndex(
  candidate: MapZone,
  list: MapZone[],
  strategy: MergeMatchStrategy
): number {
  const byId = list.findIndex((z) => z.id === candidate.id);
  if (byId >= 0) return byId;
  if (strategy === 'id_or_geo') {
    const clabel = normText(candidate.label);
    const ca = zoneAnchor(candidate);
    if (!clabel || !ca) return -1;
    return list.findIndex((z) => {
      if (z.category !== candidate.category || normText(z.label) !== clabel) return false;
      const za = zoneAnchor(z);
      return za ? haversineKm(za, ca) <= 35 : false;
    });
  }
  return -1;
}

function emptyDiff(): CategoryDiff {
  return {
    add: 0,
    update: 0,
    skip: 0,
    remove: 0,
    samplesAdd: [],
    samplesUpdate: [],
    samplesRemove: [],
  };
}

function pushSample(arr: string[], label: string) {
  if (arr.length < 4 && label.trim()) arr.push(label.trim());
}

function decorateReview<T extends { reviewStatus?: string; reviewNote?: string; reviewBy?: 'user' | 'co-author' }>(
  item: T,
  opts: MergeOptions
): T {
  if (!opts.flagImported) return item;
  return {
    ...item,
    reviewStatus: 'unsure',
    reviewNote: opts.flagNote?.trim() || item.reviewNote || 'Merged — verify placement.',
    reviewBy: 'user',
  };
}

function mergeGenericList<T>(
  sourceItems: T[],
  targetItems: T[],
  inScope: (item: T) => boolean,
  findMatch: (candidate: T, targetList: T[]) => number,
  getLabel: (item: T) => string,
  transform: (item: T) => T,
  mode: MergeMode
): { next: T[]; diff: CategoryDiff } {
  const diff = emptyDiff();
  const srcScoped = sourceItems.filter(inScope);
  let next: T[];

  if (mode === 'replace_area') {
    const removed = targetItems.filter(inScope);
    next = targetItems.filter((item) => !inScope(item));
    diff.remove = removed.length;
    for (const r of removed) pushSample(diff.samplesRemove, getLabel(r));

    for (const src of srcScoped) {
      const cloned = transform(cloneSafe(src));
      const existingIdx = next.findIndex((t) => findMatch(cloned, [t]) === 0);
      if (existingIdx >= 0) {
        next[existingIdx] = cloned;
      } else {
        next.push(cloned);
      }
      diff.add += 1;
      pushSample(diff.samplesAdd, getLabel(src));
    }
    return { next, diff };
  }

  next = cloneSafe(targetItems);
  for (const src of srcScoped) {
    const idx = findMatch(src, next);
    if (idx < 0) {
      next.push(transform(cloneSafe(src)));
      diff.add += 1;
      pushSample(diff.samplesAdd, getLabel(src));
    } else if (mode === 'update_matching') {
      const preservedId = (next[idx] as { id?: string }).id;
      const incoming = transform(cloneSafe(src));
      if (preservedId && typeof incoming === 'object' && incoming && 'id' in incoming) {
        (incoming as { id?: string }).id = preservedId;
      }
      next[idx] = incoming;
      diff.update += 1;
      pushSample(diff.samplesUpdate, getLabel(src));
    } else {
      diff.skip += 1;
    }
  }
  return { next, diff };
}

function executeMergeInternal(
  sourceAge: AgeEra,
  targetAge: AgeEra,
  options: MergeOptions,
  sourceExtras?: MergeWorldExtras,
  targetExtras?: MergeWorldExtras
): {
  nextAge: AgeEra;
  nextTimeline: TimelineEvent[];
  nextScenarios: WargameScenario[];
  preview: MergePreview;
} {
  const cats = options.categories;
  const byCategory: Record<keyof MergeCategories, CategoryDiff> = {
    units: emptyDiff(),
    nodes: emptyDiff(),
    lines: emptyDiff(),
    zones: emptyDiff(),
    coupledFronts: emptyDiff(),
    groups: emptyDiff(),
    edges: emptyDiff(),
    powers: emptyDiff(),
    regions: emptyDiff(),
    timeline: emptyDiff(),
    scenarios: emptyDiff(),
  };

  let units = cloneSafe(targetAge.units);
  if (cats.units) {
    const res = mergeGenericList<MilitaryUnit>(
      sourceAge.units || [],
      targetAge.units || [],
      (u) => isUnitInScope(u, options),
      (c, list) => findUnitMatchIndex(c, list, options.matchStrategy),
      (u) => u.label,
      (u) => decorateReview(u, options),
      options.mode
    );
    units = res.next;
    byCategory.units = res.diff;
  }

  let nodes = cloneSafe(targetAge.nodes);
  if (cats.nodes) {
    const res = mergeGenericList<MapNode>(
      sourceAge.nodes || [],
      targetAge.nodes || [],
      (n) => isNodeInScope(n, options),
      (c, list) => findNodeMatchIndex(c, list, options.matchStrategy),
      (n) => n.name,
      (n) => decorateReview(n, options),
      options.mode
    );
    nodes = res.next;
    byCategory.nodes = res.diff;
  }

  let lines = cloneSafe(targetAge.lines);
  if (cats.lines) {
    const res = mergeGenericList<MapLine>(
      sourceAge.lines || [],
      targetAge.lines || [],
      (l) => isLineInScope(l, options),
      (c, list) => findLineMatchIndex(c, list, options.matchStrategy),
      (l) => l.label,
      (l) => decorateReview(l, options),
      options.mode
    );
    lines = res.next;
    byCategory.lines = res.diff;
  }

  let zones = cloneSafe(targetAge.zones);
  if (cats.zones) {
    const res = mergeGenericList<MapZone>(
      sourceAge.zones || [],
      targetAge.zones || [],
      (z) => isZoneInScope(z, options),
      (c, list) => findZoneMatchIndex(c, list, options.matchStrategy),
      (z) => z.label || z.category,
      (z) => decorateReview(z, options),
      options.mode
    );
    zones = res.next;
    byCategory.zones = res.diff;
  }

  let coupledFronts = cloneSafe(targetAge.coupledFronts || []);
  if (cats.coupledFronts) {
    const res = mergeGenericList<CoupledFront>(
      sourceAge.coupledFronts || [],
      targetAge.coupledFronts || [],
      (cf) => isCoupledFrontInScope(cf, options),
      (c, list) =>
        list.findIndex(
          (f) =>
            f.id === c.id ||
            (options.matchStrategy === 'id_or_geo' &&
              normText(f.name) === normText(c.name) &&
              Boolean(normText(c.name)))
        ),
      (cf) => cf.name,
      (cf) => decorateReview(cf, options),
      options.mode
    );
    coupledFronts = res.next;
    byCategory.coupledFronts = res.diff;
  }

  // Track present unit & node IDs after merge so groups/edges scope cleanly
  const presentUnitIds = new Set(units.map((u) => u.id));
  const presentNodeIds = new Set(nodes.map((n) => n.id));
  const presentZoneIds = new Set(zones.map((z) => z.id));

  let groups = cloneSafe(targetAge.groups || []);
  if (cats.groups) {
    const res = mergeGenericList<EntityGroup>(
      sourceAge.groups || [],
      targetAge.groups || [],
      (g) => {
        if (options.scope !== 'area' || !options.area) return true;
        return g.members.some((m) => {
          if (m.kind === 'unit') {
            if (presentUnitIds.has(m.id)) {
              const u = units.find((x) => x.id === m.id);
              return Boolean(u && pointInBox(u.lon, u.lat, options.area!));
            }
            const su = sourceAge.units.find((x) => x.id === m.id);
            return Boolean(su && pointInBox(su.lon, su.lat, options.area!));
          }
          if (presentNodeIds.has(m.id)) {
            const n = nodes.find((x) => x.id === m.id);
            return Boolean(n && pointInBox(n.lon, n.lat, options.area!));
          }
          const sn = sourceAge.nodes.find((x) => x.id === m.id);
          return Boolean(sn && pointInBox(sn.lon, sn.lat, options.area!));
        });
      },
      (c, list) => list.findIndex((g) => g.id === c.id),
      (g) => g.name,
      (g) => {
        const filteredMembers = g.members.filter((m) =>
          m.kind === 'unit' ? presentUnitIds.has(m.id) : presentNodeIds.has(m.id)
        );
        return decorateReview({ ...g, members: filteredMembers }, options);
      },
      options.mode === 'replace_area' ? 'update_matching' : options.mode
    );
    groups = res.next.filter((g) => g.members.length > 0);
    byCategory.groups = res.diff;
  }

  const presentGroupIds = new Set(groups.map((g) => g.id));

  let edges = cloneSafe(targetAge.edges || []);
  if (cats.edges) {
    const endpointExists = (kind: GraphEdge['fromKind'], id: string) =>
      kind === 'unit'
        ? presentUnitIds.has(id)
        : kind === 'node'
        ? presentNodeIds.has(id)
        : kind === 'group'
        ? presentGroupIds.has(id)
        : presentZoneIds.has(id);

    const res = mergeGenericList<GraphEdge>(
      (sourceAge.edges || []).filter(
        (e) => endpointExists(e.fromKind, e.fromId) && endpointExists(e.toKind, e.toId)
      ),
      targetAge.edges || [],
      () => true,
      (c, list) =>
        list.findIndex(
          (e) =>
            e.id === c.id ||
            (e.relation === c.relation &&
              e.fromKind === c.fromKind &&
              e.fromId === c.fromId &&
              e.toKind === c.toKind &&
              e.toId === c.toId)
        ),
      (e) => e.label || `${e.relation}`,
      (e) => e,
      options.mode === 'replace_area' ? 'add_missing' : options.mode
    );
    edges = res.next;
    byCategory.edges = res.diff;
  }

  let powers = cloneSafe(targetAge.powers || []);
  if (cats.powers) {
    const res = mergeGenericList<PowerEntry>(
      sourceAge.powers || [],
      targetAge.powers || [],
      (p) => isPowerInScope(p, options),
      (c, list) => list.findIndex((p) => p.id === c.id),
      (p) => p.n,
      (p) => p,
      options.mode
    );
    powers = res.next;
    byCategory.powers = res.diff;
  }

  let regions = cloneSafe(targetAge.regions || []);
  if (cats.regions) {
    const res = mergeGenericList<RegionEntry>(
      sourceAge.regions || [],
      targetAge.regions || [],
      (r) => isRegionInScope(r, options),
      (c, list) => list.findIndex((r) => r.id === c.id),
      (r) => r.name,
      (r) => r,
      options.mode
    );
    regions = res.next;
    byCategory.regions = res.diff;
  }

  let nextTimeline = cloneSafe(targetExtras?.timeline || []);
  if (cats.timeline && sourceExtras && targetExtras) {
    const res = mergeGenericList<TimelineEvent>(
      sourceExtras.timeline || [],
      targetExtras.timeline || [],
      (t) => isTimelineInScope(t, options),
      (c, list) => list.findIndex((t) => t.id === c.id),
      (t) => `Y${t.year} ${t.title}`,
      (t) => t,
      options.mode === 'replace_area' ? 'update_matching' : options.mode
    );
    nextTimeline = res.next.sort((a, b) => a.year - b.year);
    byCategory.timeline = res.diff;
  }

  let nextScenarios = cloneSafe(targetExtras?.scenarios || []);
  if (cats.scenarios && sourceExtras && targetExtras) {
    const res = mergeGenericList<WargameScenario>(
      sourceExtras.scenarios || [],
      targetExtras.scenarios || [],
      (s) => isScenarioInScope(s, options),
      (c, list) => list.findIndex((s) => s.id === c.id),
      (s) => s.name,
      (s) => ({ ...s, ageId: targetAge.id }),
      options.mode === 'replace_area' ? 'update_matching' : options.mode
    );
    nextScenarios = res.next;
    byCategory.scenarios = res.diff;
  }

  const repairedAge = repairAgeIntegrity({
    ...targetAge,
    units,
    nodes,
    lines,
    zones,
    groups,
    edges,
    coupledFronts,
    powers,
    regions,
  }).age;

  const totals = { add: 0, update: 0, skip: 0, remove: 0 };
  for (const key of Object.keys(byCategory) as (keyof MergeCategories)[]) {
    totals.add += byCategory[key].add;
    totals.update += byCategory[key].update;
    totals.skip += byCategory[key].skip;
    totals.remove += byCategory[key].remove;
  }

  return {
    nextAge: repairedAge,
    nextTimeline,
    nextScenarios,
    preview: { byCategory, totals },
  };
}

export function previewStageMerge(
  sourceAge: AgeEra,
  targetAge: AgeEra,
  options: MergeOptions,
  sourceExtras?: MergeWorldExtras,
  targetExtras?: MergeWorldExtras
): MergePreview {
  return executeMergeInternal(sourceAge, targetAge, options, sourceExtras, targetExtras).preview;
}

export function applyStageMergeToWorld(
  world: WorldState,
  targetAgeId: string,
  sourceAge: AgeEra,
  options: MergeOptions,
  sourceExtras?: MergeWorldExtras
): { world: WorldState; preview: MergePreview } {
  const targetAge = world.ages.find((a) => a.id === targetAgeId) || world.ages[0];
  const { nextAge, nextTimeline, nextScenarios, preview } = executeMergeInternal(
    sourceAge,
    targetAge,
    options,
    sourceExtras,
    { timeline: world.timeline || [], scenarios: world.scenarios || [] }
  );

  const nextWorld: WorldState = {
    ...world,
    updatedAt: new Date().toISOString(),
    ages: world.ages.map((a) => (a.id === targetAge.id ? nextAge : a)),
    timeline: nextTimeline,
    scenarios: nextScenarios,
  };
  return { world: nextWorld, preview };
}

/**
 * Safely parses an uploaded World JSON file (multi-age or single-age legacy format)
 * strictly for selective merging without mutating or replacing the active world.
 */
export function parseWorldFileForMerge(rawText: string, fileName?: string): ParsedMergeFile {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (Array.isArray(parsed.ages) && parsed.ages.length > 0) {
    return {
      title: String(parsed.title || fileName || 'Imported JSON'),
      ages: (parsed.ages as AgeEra[]).map((a) => repairAgeIntegrity(cloneSafe(a)).age),
      timeline: Array.isArray(parsed.timeline) ? (parsed.timeline as TimelineEvent[]) : [],
      scenarios: Array.isArray(parsed.scenarios) ? (parsed.scenarios as WargameScenario[]) : [],
    };
  }
  if (Array.isArray(parsed.units) || Array.isArray(parsed.nodes) || Array.isArray(parsed.lines)) {
    const meta = (parsed.meta as AgeEra['meta']) || {
      title: String(parsed.title || fileName || 'Imported Stage'),
      turnLabel: 'Imported Stage',
      year: 124,
      season: 'spring',
      scripTrust: 6,
      notes: '',
    };
    const stage: AgeEra = repairAgeIntegrity({
      id: String(parsed.id || 'imported-stage'),
      name: String(parsed.name || fileName || meta.title || 'Imported Stage'),
      eraLabel: String(parsed.eraLabel || `Y${meta.year}`),
      summary: String(parsed.summary || ''),
      meta,
      growth: (parsed.growth as AgeEra['growth']) || {
        anchorYear: meta.year,
        annualRatePct: 0.9,
        baseMultiplier: 1,
        secondaryMultiplier: 1,
        secondaryLabel: 'Baseline',
      },
      turns: Array.isArray(parsed.turns) ? (parsed.turns as AgeEra['turns']) : [],
      activeTurnIndex: 0,
      units: Array.isArray(parsed.units) ? (parsed.units as MilitaryUnit[]) : [],
      nodes: Array.isArray(parsed.nodes) ? (parsed.nodes as MapNode[]) : [],
      lines: Array.isArray(parsed.lines) ? (parsed.lines as MapLine[]) : [],
      zones: Array.isArray(parsed.zones) ? (parsed.zones as MapZone[]) : [],
      groups: Array.isArray(parsed.groups) ? (parsed.groups as EntityGroup[]) : [],
      edges: Array.isArray(parsed.edges) ? (parsed.edges as GraphEdge[]) : [],
      coupledFronts: Array.isArray(parsed.coupledFronts) ? (parsed.coupledFronts as CoupledFront[]) : [],
      powers: Array.isArray(parsed.powers) ? (parsed.powers as PowerEntry[]) : [],
      regions: Array.isArray(parsed.regions) ? (parsed.regions as RegionEntry[]) : [],
    }).age;
    return {
      title: stage.name,
      ages: [stage],
      timeline: Array.isArray(parsed.timeline) ? (parsed.timeline as TimelineEvent[]) : [],
      scenarios: [],
    };
  }
  throw new Error('JSON file does not contain any Stages/Ages or map entities.');
}
