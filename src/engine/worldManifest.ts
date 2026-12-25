/**
 * Living World — Manifestation Engine (pure, headless, deterministic)
 * ====================================================================
 * Turns *decisions* into *things on the map* so the author never has to hand-draw them:
 *
 *   ProgressionEvent choice ─┐
 *   Finished strategic build ├─▶ ManifestRecipe[] ─▶ planManifestation() ─▶ ManifestPlan ─▶ applyManifestPlan()
 *   Seasonal growth laws ────┘        (open data)       (terrain-aware siting,     (preview / ghost)   (real nodes,
 *   AI suggestions (recipes) ─┘                          "why here" for each)                          lines, units, zones)
 *
 * Design rules (Invariant Core):
 *  - Recipes and growth laws are plain JSON — editable in-app, importable, overridable per world.
 *  - Siting is deterministic for a given seed, so previews match what actually appears.
 *  - Every placement carries a plain-language `why` (distance/bearing/terrain/hostile proximity).
 *  - AI never draws coordinates directly: it proposes recipes and this engine sites them.
 */
import { areFactionsAllied, FACTION_LABELS } from '../data/seedWorld';
import { clampLonLat } from './invariants';
import { evaluateRequirementPredicate, type RequirementEvalContext } from './requirements';
import { isPointOnLand } from './simulation';
import { haversineKm, makeId } from '../utils/geo';
import type {
  AgeEra,
  FactionId,
  LineCategory,
  LivingGrowthLaw,
  LivingWorldSettings,
  LocalPlan,
  LonLat,
  ManifestLogEntry,
  ManifestLogItem,
  ManifestRecipe,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  NodeCategory,
  ProgressionEventChoice,
  TimelineEvent,
  UnitType,
  WorldProgressionEvent,
  ZoneCategory,
} from './types';

// ── Deterministic RNG ────────────────────────────────────────────────────────

export function hashSeed(...parts: Array<string | number>): number {
  let h = 2166136261 >>> 0;
  const s = parts.join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Geometry helpers ─────────────────────────────────────────────────────────

const DEG = Math.PI / 180;

export function offsetLonLat(lon: number, lat: number, km: number, bearingRad: number): LonLat {
  const dLat = (km * Math.cos(bearingRad)) / 110.57;
  const dLon = (km * Math.sin(bearingRad)) / (111.32 * Math.max(0.2, Math.cos(lat * DEG)));
  return clampLonLat(lon + dLon, lat + dLat);
}

function bearingBetween(a: LonLat, b: LonLat): number {
  const dx = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * DEG);
  const dy = b[1] - a[1];
  return Math.atan2(dx, dy); // 0 = north, clockwise
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function compassOf(bearingRad: number): string {
  const deg = ((bearingRad / DEG) % 360 + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

/** True when open sea lies within `km` of the point in any of 8 directions */
export function isNearSea(lon: number, lat: number, km: number): boolean {
  for (let i = 0; i < 8; i++) {
    const [x, y] = offsetLonLat(lon, lat, km, (i * Math.PI) / 4);
    if (!isPointOnLand(x, y)) return true;
  }
  return false;
}

function shortName(name: string): string {
  let cut = name.split(/\s+[(—·–-]\s*|\s*\(|,/)[0].trim() || name.slice(0, 22);
  if (cut.length > 22) cut = cut.slice(0, 22).trim();
  // Title-case shouty atlas labels ("CAP DE CREUS" -> "Cap De Creus")
  if (cut === cut.toUpperCase() && /[A-Z]{3,}/.test(cut)) {
    cut = cut.toLowerCase().replace(/(^|\s)(\S)/g, (_m, a: string, b: string) => a + b.toUpperCase());
  }
  return cut;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

// Regional (Balkan / Anatolian / Aegean) settlement-name generator so new towns feel native
const TOWN_PREFIX = ['Novo', 'Stara', 'Gorno', 'Dolno', 'Yeni', 'Kara', 'Ak', 'Ayios', 'Nea', 'Palaio', 'Kızıl', 'Belo', 'Krasno', 'Sveti'];
const TOWN_ROOT = ['Selo', 'köy', 'pazar', 'Polje', 'Kastro', 'Chori', 'dere', 'Brod', 'hisar', 'Most', 'Gradets', 'tepe', 'Limani', 'Vrysi'];

function generateTownName(rng: () => number): string {
  const p = TOWN_PREFIX[Math.floor(rng() * TOWN_PREFIX.length)];
  const r = TOWN_ROOT[Math.floor(rng() * TOWN_ROOT.length)];
  // lowercase roots fuse ("Yeniköy"), capitalised roots stay separate ("Novo Selo")
  return r[0] === r[0].toLowerCase() ? `${p}${r}` : `${p} ${r}`;
}

// ── Environment (who is friendly / hostile / where things already are) ─────

interface ManifestEnv {
  age: AgeEra;
  faction: FactionId;
  friendly: MapNode[];
  hostile: Array<{ lon: number; lat: number; name: string }>;
  occupied: LonLat[];
  capital: { lon: number; lat: number; name: string } | null;
  usedPairs: Set<string>;
  plannedLines: Array<{ category: LineCategory; pts: LonLat[] }>;
  places: MapNode[];
}

/** Optional "where I'm looking" focus so growth appears in the current view */
export interface ManifestFocus {
  lon: number;
  lat: number;
  radiusKm: number;
}

const NEUTRAL_SIDES = new Set(['', 'other', 'plan']);

function isFriendlySide(side: FactionId | undefined, faction: FactionId): boolean {
  if (!side) return false;
  return side === faction || (side !== 'plan' && areFactionsAllied(side, faction));
}

function isHostileSide(side: FactionId | undefined, faction: FactionId): boolean {
  if (!side || NEUTRAL_SIDES.has(side)) return false;
  return !areFactionsAllied(side, faction);
}

function buildEnv(age: AgeEra, faction: FactionId, focus?: ManifestFocus | null): ManifestEnv {
  const own = age.nodes.filter((n) => n.faction === faction);
  let friendly = own.length >= 3 ? own : age.nodes.filter((n) => isFriendlySide(n.faction, faction));
  if (focus && focus.radiusKm > 0) {
    const inView = friendly.filter((n) => haversineKm([n.lon, n.lat], [focus.lon, focus.lat]) <= focus.radiusKm);
    if (inView.length >= 2) friendly = inView;
  }
  const hostile = [
    ...age.nodes
      .filter((n) => isHostileSide(n.faction, faction))
      .map((n) => ({ lon: n.lon, lat: n.lat, name: n.name })),
    ...age.units
      .filter((u) => isHostileSide(u.side, faction))
      .map((u) => ({ lon: u.lon, lat: u.lat, name: u.label })),
  ];

  const power =
    age.powers.find((p) => p.side === faction) ||
    age.powers.find((p) => p.id.toLowerCase() === String(faction).toLowerCase());
  let capital: ManifestEnv['capital'] = null;
  if (power?.p) capital = { lon: power.p[0], lat: power.p[1], name: shortName(power.n) };
  if (!capital) {
    const big = [...friendly]
      .filter((n) => n.category === 'place')
      .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3) || (b.popWeight ?? 0) - (a.popWeight ?? 0))[0];
    if (big) capital = { lon: big.lon, lat: big.lat, name: shortName(big.name) };
  }
  if (!capital && friendly[0]) {
    capital = { lon: friendly[0].lon, lat: friendly[0].lat, name: shortName(friendly[0].name) };
  }

  return {
    age,
    faction,
    friendly,
    hostile,
    occupied: age.nodes.map((n) => [n.lon, n.lat] as LonLat),
    capital,
    usedPairs: new Set(),
    plannedLines: [],
    places: age.nodes.filter((n) => n.category === 'place'),
  };
}

function nearest<T extends { lon: number; lat: number }>(pt: LonLat, list: T[]): { item: T; km: number } | null {
  let best: T | null = null;
  let bestKm = Infinity;
  for (const it of list) {
    const d = haversineKm(pt, [it.lon, it.lat]);
    if (d < bestKm) {
      bestKm = d;
      best = it;
    }
  }
  return best ? { item: best, km: bestKm } : null;
}

function nearestPlaceName(env: ManifestEnv, pt: LonLat, fallback?: string): string {
  // Prefer a real town within ~70 km (any owner) so names read like local geography
  const town = nearest(pt, env.places);
  if (town && town.km <= 70) return shortName(town.item.name);
  if (fallback) return fallback;
  const hit = nearest(pt, env.friendly) || nearest(pt, env.age.nodes);
  return hit ? shortName(hit.item.name) : env.capital?.name || 'Frontier';
}

// ── Plan types ───────────────────────────────────────────────────────────────

export interface PlannedManifestItem {
  recipeId: string;
  recipeLabel: string;
  kind: 'node' | 'line' | 'unit' | 'zone';
  label: string;
  lon: number;
  lat: number;
  pts?: LonLat[];
  why: string;
  node?: Omit<MapNode, 'id'>;
  line?: Omit<MapLine, 'id'>;
  unit?: Omit<MilitaryUnit, 'id'>;
  zone?: Omit<MapZone, 'id'>;
}

export interface ManifestPlan {
  items: PlannedManifestItem[];
  skipped: string[];
}

// ── Siting ───────────────────────────────────────────────────────────────────

interface SitedPoint {
  lon: number;
  lat: number;
  why: string;
  baseName?: string;
}

function siteOne(recipe: ManifestRecipe, env: ManifestEnv, rng: () => number): SitedPoint | null {
  const s = recipe.siting;
  const minKm = Math.max(0, s.minKm ?? 20);
  const maxKm = Math.max(minKm + 1, s.maxKm ?? 90);
  const spacing = s.spacingKm ?? 16;
  const requireLand = s.requireLand ?? true;

  if (s.anchor === 'anchor_point' && s.lonLat) {
    const [lon, lat] = clampLonLat(s.lonLat[0], s.lonLat[1]);
    const okLand = !requireLand || isPointOnLand(lon, lat);
    if (okLand) {
      return { lon, lat, why: `Placed at the requested point near ${nearestPlaceName(env, [lon, lat])}` };
    }
  }

  const cats = s.nearCategories && s.nearCategories.length ? new Set(s.nearCategories) : null;
  let anchors: Array<{ lon: number; lat: number; name: string }> = [];

  if (s.anchor === 'friendly_capital' && env.capital) {
    anchors = [env.capital];
  } else if (s.anchor === 'anchor_point' && s.lonLat) {
    anchors = [{ lon: s.lonLat[0], lat: s.lonLat[1], name: nearestPlaceName(env, s.lonLat) }];
  } else {
    const pool = env.friendly.filter((n) => !cats || cats.has(n.category));
    const base = pool.length ? pool : env.friendly;
    anchors = base.map((n) => ({ lon: n.lon, lat: n.lat, name: shortName(n.name) }));
    if (s.anchor === 'frontier' && env.hostile.length) {
      anchors = anchors
        .map((a) => ({ a, d: nearest([a.lon, a.lat], env.hostile)?.km ?? Infinity }))
        .sort((x, y) => x.d - y.d)
        .slice(0, 8)
        .map((x) => x.a);
    } else if (s.anchor === 'coast') {
      const coastal = anchors.filter((a) => isNearSea(a.lon, a.lat, Math.min(70, maxKm + 25)));
      if (coastal.length) anchors = coastal;
    }
  }
  if (!anchors.length && env.capital) anchors = [env.capital];
  if (!anchors.length) return null;

  type Cand = { lon: number; lat: number; score: number; why: string; baseName: string };
  const cands: Cand[] = [];
  const attempts = s.anchor === 'coast' ? 110 : 54;
  const coastTolKm = 26;
  for (let i = 0; i < attempts; i++) {
    const base = anchors[Math.floor(rng() * anchors.length)];
    const dist = minKm + rng() * (maxKm - minKm);
    let bearing = rng() * Math.PI * 2;
    const hostileHit = env.hostile.length ? nearest([base.lon, base.lat], env.hostile) : null;
    if (s.anchor === 'frontier' && hostileHit) {
      bearing = bearingBetween([base.lon, base.lat], [hostileHit.item.lon, hostileHit.item.lat]) + (rng() - 0.5) * 1.6;
    }
    const [lon, lat] = offsetLonLat(base.lon, base.lat, dist, bearing);

    if (requireLand && !isPointOnLand(lon, lat)) continue;
    const coastal = s.anchor === 'coast' ? isNearSea(lon, lat, coastTolKm) : false;
    if (s.anchor === 'coast' && (!coastal || !isPointOnLand(lon, lat))) continue;
    if (s.avoidCoastKm && isNearSea(lon, lat, s.avoidCoastKm)) continue;

    let tooClose = false;
    for (const o of env.occupied) {
      if (haversineKm([lon, lat], o) < spacing) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const flags: string[] = [];
    let score = rng() * 0.3;
    const hNear = env.hostile.length ? nearest([lon, lat], env.hostile) : null;
    if (s.anchor === 'frontier') {
      const fNear = nearest([lon, lat], env.friendly);
      if (!hNear || !fNear) continue;
      if (hNear.km < 25 || fNear.km > hNear.km) continue; // must stay on the friendly side
      score += 1 - hNear.km / 400;
      flags.push(`faces ${shortName(hNear.item.name)} at ${Math.round(hNear.km)} km`);
    } else if (s.anchor === 'coast') {
      score += 1 - dist / (maxKm + 1);
      flags.push(`sea access within ${coastTolKm} km`);
    } else {
      score += 1 - Math.abs(dist - (minKm + maxKm) / 2) / (maxKm + 1);
    }
    if (s.avoidCoastKm) flags.push(`≥${s.avoidCoastKm} km inland`);
    if (requireLand) flags.push('on land');
    if (hNear && s.anchor !== 'frontier' && hNear.km < 120) {
      score -= 0.25; // keep rear-area works away from the guns unless frontier is intended
      flags.push(`${Math.round(hNear.km)} km from hostile ${shortName(hNear.item.name)}`);
    }

    cands.push({
      lon,
      lat,
      score,
      why: `${Math.round(dist)} km ${compassOf(bearing)} of ${base.name} · ${flags.join(' · ')}`,
      baseName: base.name,
    });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  const pick = cands[0];
  return { lon: pick.lon, lat: pick.lat, why: pick.why, baseName: pick.baseName };
}

function linesConnect(pts: LonLat[], a: LonLat, b: LonLat, tolKm = 22): boolean {
  let nearA = false;
  let nearB = false;
  for (const p of pts) {
    if (!nearA && haversineKm(p, a) <= tolKm) nearA = true;
    if (!nearB && haversineKm(p, b) <= tolKm) nearB = true;
    if (nearA && nearB) return true;
  }
  return false;
}

function siteLineBetween(
  recipe: ManifestRecipe,
  env: ManifestEnv,
  rng: () => number
): { pts: LonLat[]; a: string; b: string; why: string } | null {
  const s = recipe.siting;
  const cat = recipe.lineCategory || 'route';
  const minKm = s.minKm ?? 40;
  const maxKm = s.maxKm ?? 180;
  const requireLand = s.requireLand ?? (cat === 'rail' || cat === 'route');
  const cats = new Set<NodeCategory>(
    s.nearCategories && s.nearCategories.length
      ? s.nearCategories
      : ['place', 'depot', 'industry', 'base', 'fort', 'oil', 'airfield']
  );
  const pool = env.friendly
    .filter((n) => cats.has(n.category))
    .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3))
    .slice(0, 70);
  if (pool.length < 2) return null;

  const sameCatLines = [
    ...env.age.lines.filter((l) => l.category === cat).map((l) => l.pts),
    ...env.plannedLines.filter((l) => l.category === cat).map((l) => l.pts),
  ];

  let best: { a: MapNode; b: MapNode; d: number; score: number } | null = null;
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const a = pool[i];
      const b = pool[j];
      const key = [a.id, b.id].sort().join('~');
      if (env.usedPairs.has(key)) continue;
      const d = haversineKm([a.lon, a.lat], [b.lon, b.lat]);
      if (d < minKm || d > maxKm) continue;
      const pa: LonLat = [a.lon, a.lat];
      const pb: LonLat = [b.lon, b.lat];
      if (sameCatLines.some((pts) => linesConnect(pts, pa, pb))) continue;
      if (requireLand) {
        const mid: LonLat = [(a.lon + b.lon) / 2, (a.lat + b.lat) / 2];
        if (!isPointOnLand(mid[0], mid[1])) continue;
      }
      const score = -d + rng() * 30 - ((a.tier ?? 3) + (b.tier ?? 3)) * 8;
      if (!best || score > best.score) best = { a, b, d, score };
    }
  }
  if (!best) return null;

  const { a, b, d } = best;
  env.usedPairs.add([a.id, b.id].sort().join('~'));
  const pa: LonLat = [a.lon, a.lat];
  const pb: LonLat = [b.lon, b.lat];
  const brg = bearingBetween(pa, pb);
  const mid: LonLat = [(a.lon + b.lon) / 2, (a.lat + b.lat) / 2];
  const bend = offsetLonLat(mid[0], mid[1], d * 0.07 * (rng() - 0.5) * 2, brg + Math.PI / 2);
  const useBend = !requireLand || isPointOnLand(bend[0], bend[1]);
  const pts: LonLat[] = useBend ? [pa, bend, pb] : [pa, mid, pb];
  return {
    pts,
    a: shortName(a.name),
    b: shortName(b.name),
    why: `Links ${shortName(a.name)} and ${shortName(b.name)} (${Math.round(d)} km) — no ${cat} connection existed`,
  };
}

function circlePts(lon: number, lat: number, rKm: number, n = 12): LonLat[] {
  const out: LonLat[] = [];
  for (let i = 0; i < n; i++) out.push(offsetLonLat(lon, lat, rKm, (i / n) * Math.PI * 2));
  return out;
}

const DEFAULT_NODE_TEMPLATES: Partial<Record<NodeCategory, string>> = {
  fort: '{near} Bastion',
  depot: '{near} Depot',
  airfield: '{near} Airstrip',
  industry: '{near} Works',
  oil: '{near} Oil Works',
  base: '{near} Station',
  site: '{near} {label}',
  place: '{newtown}',
  story: '{label} at {near}',
  pin: '{label} · {near}',
  mine: '{near} Mine',
  crossing: '{near} Crossing',
  fourthSeal: '{near} Seal',
};

function fillTemplate(
  tpl: string,
  tokens: { near?: string; n?: number; faction?: string; label?: string; a?: string; b?: string },
  rng: () => number
): string {
  return tpl
    .replace(/\{near\}/g, tokens.near || 'Frontier')
    .replace(/\{n\}/g, ROMAN[Math.max(0, (tokens.n ?? 1) - 1) % ROMAN.length])
    .replace(/\{faction\}/g, tokens.faction || '')
    .replace(/\{label\}/g, tokens.label || '')
    .replace(/\{a\}/g, tokens.a || '')
    .replace(/\{b\}/g, tokens.b || '')
    .replace(/\{newtown\}/g, () => generateTownName(rng))
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function parseStrengthK(strength?: string): number | undefined {
  if (!strength) return undefined;
  const m = strength.replace(/,/g, '').match(/([\d.]+)\s*(k)?/i);
  if (!m) return undefined;
  const v = Number(m[1]);
  if (!Number.isFinite(v)) return undefined;
  return m[2] ? v : v >= 100 ? v / 1000 : v;
}

/**
 * Pure planner: sites every recipe against the live world. Deterministic for a given seed,
 * so the same plan can be shown as a ghost preview and then applied exactly.
 */
export function planManifestation(
  age: AgeEra,
  faction: FactionId,
  recipes: ManifestRecipe[],
  seed: number,
  focus?: ManifestFocus | null
): ManifestPlan {
  const env = buildEnv(age, faction, focus);
  const rng = mulberry32(seed);
  const items: PlannedManifestItem[] = [];
  const skipped: string[] = [];
  const factionLabel = FACTION_LABELS[faction] || String(faction);
  const year = age.meta?.year ?? 124;

  for (const recipe of recipes) {
    const count = Math.max(1, Math.min(6, Math.round(recipe.count || 1)));
    for (let k = 0; k < count; k++) {
      const n = k + 1;
      if (recipe.entity === 'line' && recipe.siting.anchor === 'between_friendly') {
        const res = siteLineBetween(recipe, env, rng);
        if (!res) {
          skipped.push(`${recipe.label}: no unconnected friendly pair in range`);
          continue;
        }
        const cat = recipe.lineCategory || 'route';
        const tpl =
          recipe.nameTemplate ||
          (cat === 'rail' ? '{a}–{b} Railway' : cat === 'supply' ? '{a}–{b} Supply Route' : '{a}–{b} {label}');
        const label = fillTemplate(tpl, { a: res.a, b: res.b, label: recipe.label, n, faction: factionLabel }, rng);
        const mid = res.pts[Math.floor(res.pts.length / 2)];
        env.plannedLines.push({ category: cat, pts: res.pts });
        items.push({
          recipeId: recipe.id,
          recipeLabel: recipe.label,
          kind: 'line',
          label,
          lon: mid[0],
          lat: mid[1],
          pts: res.pts,
          why: res.why,
          line: {
            category: cat,
            label,
            pts: res.pts,
            side: faction,
            subtype: recipe.subtype,
            notes: recipe.notes,
            reviewStatus: 'canon',
          },
        });
        continue;
      }

      const spot = siteOne(recipe, env, rng);
      if (!spot) {
        skipped.push(`${recipe.label}: no valid ground found`);
        continue;
      }
      const near = nearestPlaceName(env, [spot.lon, spot.lat], spot.baseName);
      env.occupied.push([spot.lon, spot.lat]);

      if (recipe.entity === 'node') {
        const cat = recipe.nodeCategory || 'site';
        const tpl = recipe.nameTemplate || DEFAULT_NODE_TEMPLATES[cat] || '{near} {label}';
        const label = fillTemplate(tpl, { near, n, label: recipe.label, faction: factionLabel }, rng);
        const node: Omit<MapNode, 'id'> = {
          category: cat,
          name: label,
          lon: spot.lon,
          lat: spot.lat,
          subtype: recipe.subtype,
          faction,
          tier: cat === 'place' ? 3 : 2,
          radiusKm: recipe.radiusKm,
          anchorYear: year,
          basePop: cat === 'place' ? Math.round(6 + rng() * 18) : undefined,
          notes: recipe.notes,
          reviewStatus: 'canon',
        };
        items.push({ recipeId: recipe.id, recipeLabel: recipe.label, kind: 'node', label, lon: spot.lon, lat: spot.lat, why: spot.why, node });
      } else if (recipe.entity === 'unit') {
        const tpl = recipe.nameTemplate || '{n} {label}';
        const label = fillTemplate(tpl, { near, n, label: recipe.label, faction: factionLabel }, rng);
        const unit: Omit<MilitaryUnit, 'id'> = {
          side: faction,
          type: (recipe.unitType || 'inf') as UnitType,
          echelon: recipe.echelon || 'II',
          label,
          lon: spot.lon,
          lat: spot.lat,
          strength: recipe.strength || '1k',
          numericStrength: parseStrengthK(recipe.strength || '1k'),
          rangeKm: recipe.radiusKm,
          notes: recipe.notes,
          reviewStatus: 'canon',
        };
        items.push({ recipeId: recipe.id, recipeLabel: recipe.label, kind: 'unit', label, lon: spot.lon, lat: spot.lat, why: spot.why, unit });
      } else if (recipe.entity === 'zone') {
        const tpl = recipe.nameTemplate || '{near} {label}';
        const label = fillTemplate(tpl, { near, n, label: recipe.label, faction: factionLabel }, rng);
        const pts = circlePts(spot.lon, spot.lat, Math.max(5, recipe.zoneRadiusKm ?? 25));
        const zone: Omit<MapZone, 'id'> = {
          category: (recipe.zoneCategory || 'zone') as ZoneCategory,
          label,
          pts,
          side: faction,
          subtype: recipe.subtype,
          notes: recipe.notes,
          reviewStatus: 'canon',
        };
        items.push({ recipeId: recipe.id, recipeLabel: recipe.label, kind: 'zone', label, lon: spot.lon, lat: spot.lat, pts, why: spot.why, zone });
      } else if (recipe.entity === 'line') {
        // Spur: connect the sited point to the nearest friendly node
        const hub = nearest([spot.lon, spot.lat], env.friendly);
        if (!hub) {
          skipped.push(`${recipe.label}: no friendly hub to connect`);
          continue;
        }
        const cat = recipe.lineCategory || 'route';
        const pts: LonLat[] = [[hub.item.lon, hub.item.lat], [spot.lon, spot.lat]];
        const label = fillTemplate(recipe.nameTemplate || '{near} {label}', { near: shortName(hub.item.name), n, label: recipe.label }, rng);
        env.plannedLines.push({ category: cat, pts });
        items.push({
          recipeId: recipe.id,
          recipeLabel: recipe.label,
          kind: 'line',
          label,
          lon: spot.lon,
          lat: spot.lat,
          pts,
          why: `Spur from ${shortName(hub.item.name)} · ${spot.why}`,
          line: { category: cat, label, pts, side: faction, subtype: recipe.subtype, notes: recipe.notes, reviewStatus: 'canon' },
        });
      }
    }
  }
  return { items, skipped };
}

/**
 * Pure applier: commits a plan into an AgeEra and returns the chronicle entry.
 */
export function applyManifestPlan(
  age: AgeEra,
  plan: ManifestPlan,
  meta: {
    source: ManifestLogEntry['source'];
    sourceLabel: string;
    faction: FactionId;
  }
): { age: AgeEra; entry: ManifestLogEntry } {
  const nodes = [...age.nodes];
  const lines = [...age.lines];
  const units = [...age.units];
  const zones = [...age.zones];
  const logItems: ManifestLogItem[] = [];
  const tag = (notes: string | undefined, why: string) =>
    [notes, `Manifested · ${meta.sourceLabel} — ${why}`].filter(Boolean).join('\n');

  for (const it of plan.items) {
    if (it.kind === 'node' && it.node) {
      const id = makeId('node-lw');
      nodes.push({ ...it.node, id, notes: tag(it.node.notes, it.why) });
      logItems.push({ kind: 'node', id, label: it.label, lon: it.lon, lat: it.lat, why: it.why });
    } else if (it.kind === 'line' && it.line) {
      const id = makeId('line-lw');
      lines.push({ ...it.line, id, notes: tag(it.line.notes, it.why) });
      logItems.push({ kind: 'line', id, label: it.label, lon: it.lon, lat: it.lat, pts: it.pts, why: it.why });
    } else if (it.kind === 'unit' && it.unit) {
      const id = makeId('unit-lw');
      units.push({ ...it.unit, id, notes: tag(it.unit.notes, it.why) });
      logItems.push({ kind: 'unit', id, label: it.label, lon: it.lon, lat: it.lat, why: it.why });
    } else if (it.kind === 'zone' && it.zone) {
      const id = makeId('zone-lw');
      zones.push({ ...it.zone, id, notes: tag(it.zone.notes, it.why) });
      logItems.push({ kind: 'zone', id, label: it.label, lon: it.lon, lat: it.lat, pts: it.pts, why: it.why });
    }
  }

  const entry: ManifestLogEntry = {
    id: makeId('mf'),
    at: new Date().toISOString(),
    year: age.meta?.year ?? 124,
    season: age.meta?.season || 'spring',
    ageId: age.id,
    source: meta.source,
    sourceLabel: meta.sourceLabel,
    faction: meta.faction,
    items: logItems,
  };
  return { age: { ...age, nodes, lines, units, zones }, entry };
}

// ── Recipe helpers & built-in choice manifests ──────────────────────────────

function R(
  id: string,
  label: string,
  entity: ManifestRecipe['entity'],
  count: number,
  siting: ManifestRecipe['siting'],
  extra: Partial<ManifestRecipe> = {}
): ManifestRecipe {
  return { id, label, entity, count, siting, ...extra };
}

/**
 * What physically appears for each built-in dilemma choice. Plain data — overridable per world
 * via `WorldState.manifestRecipeOverrides[choiceId]` or a choice's own `manifest` field.
 */
export const BUILTIN_CHOICE_MANIFESTS: Record<string, ManifestRecipe[]> = {
  'hinge-radar-chain': [
    R('radar-mast', 'Radar Mast', 'node', 2, { anchor: 'coast', nearCategories: ['fort', 'base'], minKm: 6, maxKm: 45, spacingKm: 14 }, { nodeCategory: 'site', subtype: 'radar', nameTemplate: '{near} Radar Mast', radiusKm: 80 }),
  ],
  'mobile-frontier-pickets': [
    R('signal-picket', 'Signal Picket Coy', 'unit', 2, { anchor: 'frontier', nearCategories: ['fort', 'base', 'place'], minKm: 15, maxKm: 60 }, { unitType: 'hq', echelon: 'I', strength: '0.4k', radiusKm: 60 }),
  ],
  'allied-warning-grid': [
    R('allied-watch', 'Allied Watch Station', 'node', 1, { anchor: 'coast', minKm: 8, maxKm: 60 }, { nodeCategory: 'site', subtype: 'radar', nameTemplate: '{near} Allied Watch' }),
    R('warning-link', 'Warning Link', 'line', 1, { anchor: 'between_friendly', nearCategories: ['fort', 'base', 'place'], minKm: 60, maxKm: 260, requireLand: false }, { lineCategory: 'supply', subtype: 'signals', nameTemplate: '{a}–{b} Warning Link' }),
  ],
  'mandate-unified-gauge': [
    R('military-trunk', 'Military Trunk', 'line', 2, { anchor: 'between_friendly', nearCategories: ['place', 'depot', 'industry', 'base'], minKm: 60, maxKm: 240 }, { lineCategory: 'rail', nameTemplate: '{a}–{b} Military Trunk' }),
  ],
  'dual-gauge-bogie-yards': [
    R('bogie-yard', 'Bogie Yard', 'node', 2, { anchor: 'friendly_node', nearCategories: ['place', 'depot'], minKm: 6, maxKm: 25, spacingKm: 10 }, { nodeCategory: 'depot', subtype: 'rail_yard', nameTemplate: '{near} Bogie Yard' }),
  ],
  'syndicate-charter-bonds': [
    R('syndicate-exchange', 'Syndicate Exchange', 'node', 1, { anchor: 'friendly_capital', minKm: 8, maxKm: 30, spacingKm: 8 }, { nodeCategory: 'industry', subtype: 'finance', nameTemplate: '{near} Syndicate Exchange' }),
    R('syndicate-line', 'Syndicate Line', 'line', 1, { anchor: 'between_friendly', minKm: 40, maxKm: 160 }, { lineCategory: 'rail', nameTemplate: '{a}–{b} Syndicate Line' }),
  ],
  'inland-synfuel-drive': [
    R('synfuel-cracker', 'Synfuel Cracker', 'node', 2, { anchor: 'friendly_node', nearCategories: ['industry', 'mine', 'place'], minKm: 20, maxKm: 110, avoidCoastKm: 40 }, { nodeCategory: 'industry', subtype: 'synfuel', nameTemplate: '{near} Synfuel Cracker' }),
  ],
  'maritime-oil-charter': [
    R('tanker-jetty', 'Tanker Jetty', 'node', 2, { anchor: 'coast', nearCategories: ['oil', 'base', 'place'], minKm: 5, maxKm: 40 }, { nodeCategory: 'base', subtype: 'tanker_jetty', nameTemplate: '{near} Tanker Jetty' }),
    R('escort-group', 'Escort Group', 'unit', 1, { anchor: 'coast', nearCategories: ['base'], minKm: 5, maxKm: 30 }, { unitType: 'naval', echelon: 'TF', strength: '3k · Escorts' }),
  ],
  'subterranean-reserve-pool': [
    R('fuel-gallery', 'Fuel Gallery', 'node', 2, { anchor: 'friendly_node', nearCategories: ['fort', 'base'], minKm: 8, maxKm: 35 }, { nodeCategory: 'depot', subtype: 'fuel_vault', nameTemplate: '{near} Fuel Gallery', radiusKm: 120 }),
  ],
  'grade-heavy-aprons': [
    R('forward-field', 'Forward Field', 'node', 2, { anchor: 'frontier', nearCategories: ['airfield', 'base', 'place'], minKm: 30, maxKm: 90 }, { nodeCategory: 'airfield', subtype: 'heavy', nameTemplate: '{near} Forward Field', radiusKm: 260 }),
    R('forward-air-zone', 'Forward Air Zone', 'zone', 1, { anchor: 'frontier', minKm: 30, maxKm: 80, spacingKm: 0 }, { zoneCategory: 'zone', zoneRadiusKm: 35 }),
  ],
  'dispersed-mat-strips': [
    R('dispersal-strip', 'Dispersal Strip', 'node', 3, { anchor: 'friendly_node', nearCategories: ['depot', 'place'], minKm: 15, maxKm: 55 }, { nodeCategory: 'airfield', subtype: 'dispersal', nameTemplate: '{near} Dispersal Strip', radiusKm: 180 }),
  ],
  'sovereign-defense-bonds': [
    R('bond-arsenal', 'Bond Arsenal', 'node', 1, { anchor: 'friendly_capital', minKm: 10, maxKm: 45 }, { nodeCategory: 'industry', subtype: 'arsenal', nameTemplate: '{near} Bond Arsenal' }),
    R('bond-road', 'Arsenal Road', 'line', 1, { anchor: 'between_friendly', minKm: 35, maxKm: 140 }, { lineCategory: 'route', nameTemplate: '{a}–{b} Arsenal Road' }),
  ],
  'direct-arsenal-requisition': [
    R('requisition-works', 'Requisition Works', 'node', 3, { anchor: 'friendly_node', nearCategories: ['industry', 'place'], minKm: 10, maxKm: 45 }, { nodeCategory: 'industry', subtype: 'requisition', nameTemplate: '{near} Requisition Works' }),
  ],
  'capped-neutral-crude-clearing': [
    R('clearing-terminal', 'Clearing Terminal', 'node', 1, { anchor: 'coast', nearCategories: ['oil', 'base', 'place'], minKm: 5, maxKm: 40 }, { nodeCategory: 'oil', subtype: 'terminal', nameTemplate: '{near} Clearing Terminal' }),
    R('crude-lane', 'Crude Clearing Lane', 'line', 1, { anchor: 'between_friendly', nearCategories: ['oil', 'base', 'place'], minKm: 80, maxKm: 420, requireLand: false }, { lineCategory: 'cargo', nameTemplate: '{a}–{b} Crude Lane' }),
  ],
  'tolmin-sealed-protocol': [
    R('sealed-cordon', 'Sealed Cordon', 'zone', 1, { anchor: 'friendly_node', nearCategories: ['fourthSeal', 'story', 'site'], minKm: 5, maxKm: 30, spacingKm: 0 }, { zoneCategory: 'fourthZone', zoneRadiusKm: 28, nameTemplate: '{near} Sealed Cordon' }),
    R('archive-seal', 'Archive Seal', 'node', 1, { anchor: 'friendly_node', nearCategories: ['fourthSeal', 'story', 'site'], minKm: 8, maxKm: 40 }, { nodeCategory: 'fourthSeal', nameTemplate: '{near} Archive Seal' }),
  ],
  'technical-acoustic-commission': [
    R('gradient-lab', 'Gradient Instrument Lab', 'node', 1, { anchor: 'friendly_capital', minKm: 12, maxKm: 50 }, { nodeCategory: 'site', subtype: 'lab', nameTemplate: '{near} Gradient Lab' }),
    R('anomaly-trace', 'Anomaly Trace', 'node', 1, { anchor: 'friendly_node', nearCategories: ['story', 'fourthSeal', 'mine'], minKm: 20, maxKm: 80 }, { nodeCategory: 'story', nameTemplate: 'Gradient Trace near {near}' }),
  ],
  'frontier-survey-cordon': [
    R('survey-post', 'Survey Post', 'node', 2, { anchor: 'frontier', minKm: 20, maxKm: 70 }, { nodeCategory: 'site', subtype: 'survey', nameTemplate: '{near} Survey Post' }),
    R('survey-qrf', 'Survey QRF', 'unit', 1, { anchor: 'frontier', minKm: 15, maxKm: 50 }, { unitType: 'garrison', echelon: 'II', strength: '0.8k' }),
  ],
};

/** Generic fallback so custom author events also leave a mark on the map */
const CATEGORY_FALLBACK_MANIFEST: Record<WorldProgressionEvent['category'], ManifestRecipe[]> = {
  tech: [R('fb-proving', 'Proving Ground', 'node', 1, { anchor: 'friendly_capital', minKm: 15, maxKm: 60 }, { nodeCategory: 'site', subtype: 'proving_ground', nameTemplate: '{near} Proving Ground' })],
  political: [R('fb-assembly', 'Assembly', 'node', 1, { anchor: 'friendly_capital', minKm: 2, maxKm: 15, spacingKm: 4 }, { nodeCategory: 'story', nameTemplate: '{label} — {near}' })],
  economic: [R('fb-works', 'Works', 'node', 1, { anchor: 'friendly_node', nearCategories: ['place', 'industry'], minKm: 10, maxKm: 45 }, { nodeCategory: 'industry' })],
  military: [R('fb-bastion', 'Bastion', 'node', 1, { anchor: 'frontier', minKm: 20, maxKm: 70 }, { nodeCategory: 'fort' })],
  lore: [R('fb-lore', 'Story Site', 'node', 1, { anchor: 'friendly_node', minKm: 15, maxKm: 70 }, { nodeCategory: 'story', nameTemplate: '{label} near {near}' })],
};

export function resolveChoiceManifest(
  event: Pick<WorldProgressionEvent, 'category'>,
  choice: ProgressionEventChoice,
  overrides?: Record<string, ManifestRecipe[]>
): ManifestRecipe[] {
  if (overrides && Array.isArray(overrides[choice.id])) return overrides[choice.id];
  if (Array.isArray(choice.manifest) && choice.manifest.length) return choice.manifest;
  if (BUILTIN_CHOICE_MANIFESTS[choice.id]) return BUILTIN_CHOICE_MANIFESTS[choice.id];
  return (CATEGORY_FALLBACK_MANIFEST[event.category] || CATEGORY_FALLBACK_MANIFEST.lore).map((r) => ({
    ...r,
    label: choice.label.slice(0, 40),
  }));
}

/** Seed shared by previews (ghosts) and the real resolution so they match exactly */
export function choiceManifestSeed(lw: Pick<LivingWorldSettings, 'seed' | 'tickCount'>, eventId: string, choiceId: string): number {
  return hashSeed(lw.seed, eventId, choiceId, lw.tickCount);
}

/** Short "what will appear" chips, e.g. ["+2 Radar Mast", "+1 Warning Link"] */
export function describeRecipes(recipes: ManifestRecipe[]): string[] {
  return recipes.map((r) => `+${Math.max(1, r.count)} ${r.label}`);
}

// ── Living growth laws (open, data-driven) ──────────────────────────────────

const ALWAYS = { kind: 'all', items: [] } as const;

export const BUILTIN_GROWTH_LAWS: LivingGrowthLaw[] = [
  {
    id: 'law-roads',
    label: 'Roads find their towns',
    description: 'Two friendly towns within a day or two of travel with no road between them get connected.',
    weight: 3,
    enabled: true,
    condition: { ...ALWAYS, items: [] },
    recipe: R('road', 'Road', 'line', 1, { anchor: 'between_friendly', nearCategories: ['place', 'depot', 'base', 'fort', 'industry'], minKm: 35, maxKm: 150 }, { lineCategory: 'route', nameTemplate: '{a}–{b} Road' }),
  },
  {
    id: 'law-hamlet',
    label: 'New settlements take root',
    description: 'Population spills out of established towns into new villages on open land.',
    weight: 2,
    enabled: true,
    condition: { ...ALWAYS, items: [] },
    recipe: R('hamlet', 'Settlement', 'node', 1, { anchor: 'friendly_node', nearCategories: ['place'], minKm: 22, maxKm: 65, spacingKm: 22 }, { nodeCategory: 'place' }),
  },
  {
    id: 'law-rail',
    label: 'Rail follows freight',
    description: 'Once rail policy or an existing network exists, new trunk links grow between hubs.',
    weight: 2,
    enabled: true,
    condition: {
      kind: 'any',
      items: [
        { kind: 'world_var', key: 'rail_throughput_tier', op: '>=', value: 1 },
        { kind: 'corridor_network', lineCategory: 'rail', minCount: 3 },
      ],
    },
    recipe: R('rail-link', 'Rail Link', 'line', 1, { anchor: 'between_friendly', nearCategories: ['place', 'depot', 'industry'], minKm: 70, maxKm: 230 }, { lineCategory: 'rail', nameTemplate: '{a}–{b} Railway' }),
  },
  {
    id: 'law-industry',
    label: 'Industry clusters',
    description: 'Industrial tempo or high output spawns new works beside existing industry and towns.',
    weight: 2,
    enabled: true,
    condition: {
      kind: 'any',
      items: [
        { kind: 'world_var', key: 'industry_tempo', op: '>=', value: 1 },
        { kind: 'resource_capacity', resource: 'output', min: 15 },
      ],
    },
    recipe: R('works', 'Works', 'node', 1, { anchor: 'friendly_node', nearCategories: ['industry', 'oil', 'mine', 'place'], minKm: 12, maxKm: 55 }, { nodeCategory: 'industry' }),
  },
  {
    id: 'law-frontier-fort',
    label: 'Tension hardens borders',
    description: 'Rising frontier tension raises bastions on the friendly side of the nearest hostile presence.',
    weight: 2,
    enabled: true,
    condition: { kind: 'world_var', key: 'frontier_tension', op: '>=', value: 1 },
    recipe: R('frontier-bastion', 'Bastion', 'node', 1, { anchor: 'frontier', minKm: 20, maxKm: 70 }, { nodeCategory: 'fort', radiusKm: 60 }),
  },
  {
    id: 'law-coastal-watch',
    label: 'Coasts are watched',
    description: 'A coastal warning doctrine adds watch stations along friendly shores.',
    weight: 1.5,
    enabled: true,
    condition: { kind: 'world_var', key: 'coastal_warning_tier', op: '>=', value: 1 },
    recipe: R('watch-station', 'Watch Station', 'node', 1, { anchor: 'coast', minKm: 10, maxKm: 70 }, { nodeCategory: 'site', subtype: 'radar', nameTemplate: '{near} Watch Station' }),
  },
  {
    id: 'law-fuel-depot',
    label: 'Fuel is hoarded',
    description: 'Reserve or blockade-resilience policies keep adding fuel depots behind the lines.',
    weight: 1.5,
    enabled: true,
    condition: {
      kind: 'any',
      items: [
        { kind: 'world_var', key: 'fuel_reserve_months', op: '>=', value: 1 },
        { kind: 'world_var', key: 'blockade_resilience', op: '>=', value: 1 },
      ],
    },
    recipe: R('fuel-depot', 'Fuel Depot', 'node', 1, { anchor: 'friendly_node', nearCategories: ['base', 'fort', 'depot'], minKm: 15, maxKm: 60 }, { nodeCategory: 'depot', subtype: 'fuel', nameTemplate: '{near} Fuel Depot' }),
  },
  {
    id: 'law-harbour',
    label: 'Harbours expand',
    description: 'Sea-supply priority grows new harbour works on friendly coasts.',
    weight: 1.5,
    enabled: true,
    condition: { kind: 'world_var', key: 'sea_supply_priority', op: '>=', value: 1 },
    recipe: R('harbour', 'Harbour Works', 'node', 1, { anchor: 'coast', nearCategories: ['base', 'place'], minKm: 8, maxKm: 50 }, { nodeCategory: 'base', subtype: 'harbour', nameTemplate: '{near} Harbour Works' }),
  },
  {
    id: 'law-airstrip',
    label: 'Airstrips multiply',
    description: 'Forward or dispersed air basing keeps grading new strips.',
    weight: 1.2,
    enabled: true,
    condition: {
      kind: 'any',
      items: [
        { kind: 'world_var', key: 'air_basing_posture', op: '==', value: 'heavy_forward' },
        { kind: 'world_var', key: 'air_surprise_ready', op: '==', value: true },
      ],
    },
    recipe: R('airstrip', 'Airstrip', 'node', 1, { anchor: 'friendly_node', nearCategories: ['depot', 'place', 'airfield'], minKm: 20, maxKm: 70 }, { nodeCategory: 'airfield', radiusKm: 200 }),
  },
  {
    id: 'law-survey',
    label: 'Survey posts creep outward',
    description: 'Garrisoned anomaly surveys add new posts toward the frontier.',
    weight: 1.2,
    enabled: true,
    condition: { kind: 'world_var', key: 'frontier_survey_posts', op: '>=', value: 1 },
    recipe: R('survey', 'Survey Post', 'node', 1, { anchor: 'frontier', minKm: 25, maxKm: 80 }, { nodeCategory: 'site', subtype: 'survey', nameTemplate: '{near} Survey Post' }),
  },
  {
    id: 'law-farmland',
    label: 'Fields are cleared',
    description: 'Around growing towns new farmland is reclaimed.',
    weight: 1,
    enabled: true,
    condition: { ...ALWAYS, items: [] },
    recipe: R('farmland', 'Reclaimed Farmland', 'zone', 1, { anchor: 'friendly_node', nearCategories: ['place'], minKm: 12, maxKm: 40, spacingKm: 0 }, { zoneCategory: 'agri', zoneRadiusKm: 16, nameTemplate: '{near} Fields' }),
  },
];

export function getEffectiveGrowthLaws(custom?: LivingGrowthLaw[]): LivingGrowthLaw[] {
  const map = new Map<string, LivingGrowthLaw>();
  for (const l of BUILTIN_GROWTH_LAWS) map.set(l.id, l);
  for (const l of custom || []) map.set(l.id, l);
  return Array.from(map.values());
}

export interface PulseResult {
  plan: ManifestPlan;
  fired: Array<{ lawId: string; label: string; itemCount: number }>;
  eligible: Array<{ lawId: string; label: string; passed: boolean; detail: string }>;
}

/**
 * One "season" of organic growth: picks eligible laws by weight and sites one recipe per pick.
 */
export function planLivingWorldPulse(params: {
  age: AgeEra;
  faction: FactionId;
  laws: LivingGrowthLaw[];
  intensity: number;
  seed: number;
  focus?: ManifestFocus | null;
  worldVars?: Record<string, number | string | boolean>;
  localPlans?: Record<string, LocalPlan>;
  timeline?: TimelineEvent[];
}): PulseResult {
  const { age, faction, laws, intensity, seed } = params;
  const ctx: RequirementEvalContext = {
    age,
    faction,
    worldVars: params.worldVars,
    localPlans: params.localPlans,
    timeline: params.timeline,
    season: age.meta?.season,
  };
  const eligible = laws
    .filter((l) => l.enabled)
    .map((l) => {
      const r = evaluateRequirementPredicate(l.condition, ctx);
      return { law: l, passed: r.passed, detail: r.detail };
    });
  const pool = eligible.filter((e) => e.passed).map((e) => e.law);
  const rng = mulberry32(seed);
  const target = Math.max(0, Math.min(6, Math.round(intensity)));
  const items: PlannedManifestItem[] = [];
  const skipped: string[] = [];
  const fired: PulseResult['fired'] = [];
  let workingAge = age;

  const remaining = [...pool];
  let guard = 0;
  while (items.length < target && remaining.length && guard < 20) {
    guard++;
    const total = remaining.reduce((s, l) => s + Math.max(0.01, l.weight), 0);
    let roll = rng() * total;
    let idx = 0;
    for (; idx < remaining.length; idx++) {
      roll -= Math.max(0.01, remaining[idx].weight);
      if (roll <= 0) break;
    }
    const law = remaining.splice(Math.min(idx, remaining.length - 1), 1)[0];
    const plan = planManifestation(workingAge, faction, [{ ...law.recipe, count: 1 }], hashSeed(seed, law.id, guard), params.focus);
    if (plan.items.length) {
      items.push(...plan.items);
      fired.push({ lawId: law.id, label: law.label, itemCount: plan.items.length });
      // Make subsequent picks aware of what was just planned (spacing / connectivity)
      workingAge = {
        ...workingAge,
        nodes: [
          ...workingAge.nodes,
          ...plan.items.filter((i) => i.node).map((i, n) => ({ ...i.node!, id: `tmp-${guard}-${n}` })),
        ],
        lines: [
          ...workingAge.lines,
          ...plan.items.filter((i) => i.line).map((i, n) => ({ ...i.line!, id: `tmp-l-${guard}-${n}` })),
        ],
      };
    } else {
      skipped.push(...plan.skipped);
    }
  }

  return {
    plan: { items, skipped },
    fired,
    eligible: eligible.map((e) => ({ lawId: e.law.id, label: e.law.label, passed: e.passed, detail: e.detail })),
  };
}

// ── Seasons ─────────────────────────────────────────────────────────────────

const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;

export function nextSeason(season: string, year: number): { season: string; year: number } {
  const raw = (season || 'spring').trim();
  const low = raw.toLowerCase();
  let idx = SEASONS.findIndex((s) => low.includes(s));
  if (idx < 0 && low.includes('fall')) idx = 2;
  if (idx < 0) idx = 0;
  const nextIdx = (idx + 1) % 4;
  const nextYear = nextIdx === 0 ? year + 1 : year;
  const name = SEASONS[nextIdx];
  const capital = raw[0] && raw[0] === raw[0].toUpperCase();
  return { season: capital ? name[0].toUpperCase() + name.slice(1) : name, year: nextYear };
}

export const DEFAULT_LIVING_WORLD: LivingWorldSettings = {
  faction: 'compact',
  autoManifest: true,
  pulseIntensity: 1,
  autoCommitBuilds: true,
  seed: 124,
  tickCount: 0,
};

export function resolveLivingWorld(s?: Partial<LivingWorldSettings> | null): LivingWorldSettings {
  return { ...DEFAULT_LIVING_WORLD, ...(s || {}) };
}

/** One-line dispatch summarizing a season, used for the Chronicle entry */
export function summarizeSeason(entries: ManifestLogEntry[], seasonLabel: string): string {
  const all = entries.flatMap((e) => e.items);
  if (!all.length) return `${seasonLabel}: a quiet season — nothing new rose on the map.`;
  const names = all.slice(0, 4).map((i) => i.label);
  const more = all.length > 4 ? ` and ${all.length - 4} more` : '';
  return `${seasonLabel}: ${names.join(', ')}${more} appeared on the map.`;
}

// ── AI path: the model proposes *recipes*, the engine sites them ────────────

const VALID_NODE: NodeCategory[] = ['place', 'base', 'fort', 'airfield', 'industry', 'oil', 'depot', 'site', 'crossing', 'mine', 'story', 'pin', 'fourthSeal'];
const VALID_LINE: LineCategory[] = ['route', 'rail', 'supply', 'cargo', 'oilFlow', 'border', 'axis'];
const VALID_UNIT: UnitType[] = ['inf', 'mech', 'arty', 'rocket', 'hq', 'garrison', 'marine', 'air', 'naval'];
const VALID_ANCHOR = ['friendly_node', 'friendly_capital', 'coast', 'frontier', 'between_friendly'] as const;

export function buildAiManifestPrompt(params: {
  age: AgeEra;
  faction: FactionId;
  worldVars?: Record<string, number | string | boolean>;
  recent?: ManifestLogEntry[];
  idea?: string;
}): string {
  const { age, faction, worldVars, recent, idea } = params;
  const own = age.nodes.filter((n) => n.faction === faction);
  const counts: Record<string, number> = {};
  for (const n of own) counts[n.category] = (counts[n.category] || 0) + 1;
  return [
    `You are the "living world" growth director for faction "${faction}" in ${age.meta.season} Year ${age.meta.year}.`,
    `Owned node counts: ${JSON.stringify(counts)}. World variables: ${JSON.stringify(worldVars || {})}.`,
    recent && recent.length
      ? `Recently appeared: ${recent.slice(0, 6).flatMap((e) => e.items.map((i) => i.label)).join('; ')}.`
      : '',
    idea ? `The author's idea for this season: "${idea}".` : 'Propose what plausibly grows next season.',
    'Do NOT give coordinates. Reply ONLY with a JSON array (max 4) of recipes:',
    '[{"label": string, "entity": "node"|"line"|"unit"|"zone", "nodeCategory"?: ' +
      VALID_NODE.map((c) => `"${c}"`).join('|') +
      ', "lineCategory"?: ' + VALID_LINE.map((c) => `"${c}"`).join('|') +
      ', "unitType"?: ' + VALID_UNIT.map((c) => `"${c}"`).join('|') +
      ', "count": 1-3, "anchor": ' + VALID_ANCHOR.map((c) => `"${c}"`).join('|') +
      ', "nearCategories"?: [nodeCategory], "minKm"?: number, "maxKm"?: number, "nameTemplate"?: string (tokens {near} {a} {b} {n} {newtown}), "notes"?: string}]',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Tolerant parser + sanitizer for AI recipe replies (extracts the first JSON array) */
export function parseAiManifestRecipes(text: string): ManifestRecipe[] {
  if (!text) return [];
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: ManifestRecipe[] = [];
  raw.slice(0, 4).forEach((r, i) => {
    if (!r || typeof r !== 'object') return;
    const o = r as Record<string, unknown>;
    const entity = o.entity === 'line' || o.entity === 'unit' || o.entity === 'zone' ? o.entity : 'node';
    const anchorRaw = String(o.anchor || (entity === 'line' ? 'between_friendly' : 'friendly_node'));
    const anchor = (VALID_ANCHOR as readonly string[]).includes(anchorRaw)
      ? (anchorRaw as ManifestRecipe['siting']['anchor'])
      : 'friendly_node';
    const nearCategories = Array.isArray(o.nearCategories)
      ? (o.nearCategories.filter((c) => VALID_NODE.includes(c as NodeCategory)) as NodeCategory[])
      : undefined;
    const num = (v: unknown, lo: number, hi: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined;
    out.push({
      id: `ai-${i}-${String(o.label || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
      label: String(o.label || 'New Site').slice(0, 48),
      entity,
      nodeCategory: VALID_NODE.includes(o.nodeCategory as NodeCategory) ? (o.nodeCategory as NodeCategory) : entity === 'node' ? 'site' : undefined,
      lineCategory: VALID_LINE.includes(o.lineCategory as LineCategory) ? (o.lineCategory as LineCategory) : entity === 'line' ? 'route' : undefined,
      unitType: VALID_UNIT.includes(o.unitType as UnitType) ? (o.unitType as UnitType) : entity === 'unit' ? 'inf' : undefined,
      count: Math.round(num(o.count, 1, 3) ?? 1),
      siting: {
        anchor: entity !== 'line' && anchor === 'between_friendly' ? 'friendly_node' : anchor,
        nearCategories: nearCategories && nearCategories.length ? nearCategories : undefined,
        minKm: num(o.minKm, 0, 400),
        maxKm: num(o.maxKm, 5, 500),
      },
      nameTemplate: typeof o.nameTemplate === 'string' ? o.nameTemplate.slice(0, 60) : undefined,
      notes: typeof o.notes === 'string' ? o.notes.slice(0, 280) : undefined,
      zoneRadiusKm: entity === 'zone' ? 20 : undefined,
    });
  });
  return out;
}
