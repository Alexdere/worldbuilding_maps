import geography from '../data/geography.json';
import { areFactionsAllied } from '../data/seedWorld';
import {
  distToSegmentSq,
  haversineKm,
  lonLatToXY,
  makeId,
  pointInPolygon,
  PX_PER_KM,
} from '../utils/geo';
import { analyzeSupplyNetwork, resolveUnitFieldSupply } from './graph';
import { clampLonLat } from './invariants';
import { evaluateLocalPlanReadiness } from './localPlans';
import { parseNumericStrength } from './math';
import {
  DEFAULT_ATTACK_FORMULA,
  DEFAULT_DEFENSE_FORMULA,
  DEFAULT_RULEBOOK_CONFIG,
  DEFAULT_UNIT_DOCTRINE,
  evaluateSafeFormula,
  getEffectiveTerrainMod,
  getEffectiveUnitDoctrine,
  getParam,
} from './registry';
import { evaluateCustomRulesForHook } from './requirements';
import { buildScenarioAgeSlice } from './scenarios';
import { computeFactionModifiers } from './strategy';
import { getEffectivePatchCell } from './terrainPainter';
import type {
  AgeEra,
  CalcTrace,
  CalcTraceStep,
  CombatAlgorithmId,
  FactionId,
  LocalPlan,
  LonLat,
  MilitaryUnit,
  ScenarioGameState,
  ScenarioPlayMode,
  SimEvent,
  SimUnitState,
  TerrainArtPatch,
  TerrainGroundKind,
  UnitType,
  WargameScenario,
  WorldRulebookConfig,
} from './types';

export interface UnitDoctrineStats {
  moveKm: number;
  attackRangeKm: number;
  attackFactor: number;
  defenseFactor: number;
  domain: 'land' | 'air' | 'naval';
  label: string;
}

/**
 * Single Source of Truth for default unit movement, range, and combat doctrine.
 * Backed by Layer 0 `DEFAULT_UNIT_DOCTRINE` in `src/engine/registry.ts`.
 */
export const UNIT_DOCTRINE: Record<UnitType, UnitDoctrineStats> = DEFAULT_UNIT_DOCTRINE;

export const OBJECTIVE_CAPTURE_KM = 68;
export const FORT_DEFENSE_RADIUS_KM = 55;
export const SUPPORT_BONUS_CAP = 0.45;

export const CORRIDOR_PROXIMITY_KM = 35;
export const AMPHIBIOUS_PORT_RADIUS_KM = 45;
export const NAVAL_DOCK_RADIUS_KM = 22;
export const RIVER_PROXIMITY_KM = 16;

function activeRulebook(rulebook?: WorldRulebookConfig): WorldRulebookConfig {
  return rulebook ?? DEFAULT_RULEBOOK_CONFIG;
}

// ── CACHED GEOGRAPHY POLYGONS & TERRAIN CLASSIFIER ────────────────────────

interface BBoxPoly {
  pts: [number, number][];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  name?: string;
}

interface GeoMaskCache {
  landPolys: BBoxPoly[];
  rangePolys: BBoxPoly[];
  riverLines: BBoxPoly[];
}

let cachedGeoMask: GeoMaskCache | null = null;

function parseSvgPathToPolys(pathStr: string, minPts: number, name?: string): BBoxPoly[] {
  if (!pathStr || typeof pathStr !== 'string') return [];
  const out: BBoxPoly[] = [];
  const subpaths = pathStr.split(/(?=[Mm])/).filter(Boolean);
  for (const sp of subpaths) {
    const nums = sp.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < minPts * 2) continue;
    const pts: [number, number][] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = parseFloat(nums[i]);
      const y = parseFloat(nums[i + 1]);
      if (Number.isNaN(x) || Number.isNaN(y)) continue;
      pts.push([x, y]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (pts.length >= minPts) {
      out.push({ pts, minX, maxX, minY, maxY, name });
    }
  }
  return out;
}

function getGeoMask(): GeoMaskCache {
  if (cachedGeoMask) return cachedGeoMask;
  const g = geography as {
    land?: string[];
    landFine?: string[];
    world?: string[];
    ranges?: string[][];
    rivers?: string[];
  };

  const landPolys: BBoxPoly[] = [];
  for (const src of [g.land || [], g.world || [], g.landFine || []]) {
    for (const s of src) {
      const parsed = parseSvgPathToPolys(s, 3);
      for (const p of parsed) landPolys.push(p);
    }
  }

  const rangePolys: BBoxPoly[] = [];
  for (const entry of g.ranges || []) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
    const parsed = parseSvgPathToPolys(entry[0], 3, entry[1]);
    for (const p of parsed) rangePolys.push(p);
  }

  const riverLines: BBoxPoly[] = [];
  for (const s of g.rivers || []) {
    const parsed = parseSvgPathToPolys(s, 2);
    for (const p of parsed) riverLines.push(p);
  }

  cachedGeoMask = { landPolys, rangePolys, riverLines };
  return cachedGeoMask;
}

function isXYOnLand(x: number, y: number, mask: GeoMaskCache): boolean {
  for (const poly of mask.landPolys) {
    if (x < poly.minX || x > poly.maxX || y < poly.minY || y > poly.maxY) continue;
    if (pointInPolygon(x, y, poly.pts)) return true;
  }
  return false;
}

/**
 * Grounded land/sea mask backed by `geography.json` polygons with AABB pre-filtering.
 */
export function isPointOnLand(lon: number, lat: number): boolean {
  const [x, y] = lonLatToXY(lon, lat);
  return isXYOnLand(x, y, getGeoMask());
}

export interface TerrainClassification {
  isLand: boolean;
  isMountain: boolean;
  nearRiver: boolean;
  rangeName?: string;
  groundKind: TerrainGroundKind;
  fromTerrainPatch?: string;
  defenseBonus: number;
  moveCostMul: number;
  attritionPerTurn: number;
  label: string;
}

const GROUND_KIND_LABELS: Record<TerrainGroundKind, string> = {
  water: 'Open Sea',
  plain: 'Open Plain',
  farmland: 'Farmland',
  forest: 'Woodland',
  hills: 'Rolling Hills',
  mountain: 'Mountains',
  alpine: 'Alpine Peaks',
  marsh: 'Marsh & Delta',
  desert: 'Arid / Dunes',
  urban: 'Urban / Town',
};

function sampleTerrainPatchAt(
  lon: number,
  lat: number,
  terrainPatches?: TerrainArtPatch[]
): { patch: TerrainArtPatch; ground: TerrainGroundKind; elevation: number } | null {
  if (!terrainPatches || terrainPatches.length === 0) return null;
  // Walk top-most visible painted patch first so newest art overlays take priority
  for (let i = terrainPatches.length - 1; i >= 0; i--) {
    const patch = terrainPatches[i];
    if (!patch || !patch.visible || patch.cols <= 0 || patch.rows <= 0) continue;
    const minLon = Math.min(patch.bounds[0], patch.bounds[2]);
    const maxLon = Math.max(patch.bounds[0], patch.bounds[2]);
    const minLat = Math.min(patch.bounds[1], patch.bounds[3]);
    const maxLat = Math.max(patch.bounds[1], patch.bounds[3]);
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    const dLon = Math.max(1e-6, maxLon - minLon);
    const dLat = Math.max(1e-6, maxLat - minLat);
    const col = Math.max(0, Math.min(patch.cols - 1, Math.floor(((lon - minLon) / dLon) * patch.cols)));
    const row = Math.max(0, Math.min(patch.rows - 1, Math.floor(((maxLat - lat) / dLat) * patch.rows)));
    const cellIdx = row * patch.cols + col;
    const cell = getEffectivePatchCell(patch, cellIdx);
    return { patch, ground: cell.ground, elevation: cell.elevation };
  }
  return null;
}

/**
 * Classifies geographic terrain at `[lon, lat]`:
 * 1. First samples visible high-resolution painted `TerrainArtPatch`es (so painted forest/urban/alpine/marsh/etc. directly drives combat & movement).
 * 2. Falls back to `geography.json` land/sea/mountain/river polygons using open `WorldRulebookConfig` terrain modifiers.
 */
export function classifyTerrainAt(
  lon: number,
  lat: number,
  terrainPatches?: TerrainArtPatch[],
  rulebook?: WorldRulebookConfig
): TerrainClassification {
  const rb = activeRulebook(rulebook);

  // 1. Check visible TerrainArtPatch grid first
  const patchHit = sampleTerrainPatchAt(lon, lat, terrainPatches);
  if (patchHit) {
    const groundKind = patchHit.ground;
    const mod = getEffectiveTerrainMod(rb, groundKind);
    const isLand = groundKind !== 'water';
    const isMountain = groundKind === 'mountain' || groundKind === 'alpine';
    return {
      isLand,
      isMountain,
      nearRiver: false,
      groundKind,
      fromTerrainPatch: patchHit.patch.name,
      defenseBonus: Number(mod.defenseBonus.toFixed(2)),
      moveCostMul: Number(mod.moveCostMul.toFixed(2)),
      attritionPerTurn: Number((mod.attritionPerTurn ?? 0).toFixed(2)),
      label: GROUND_KIND_LABELS[groundKind] || 'Open Land',
    };
  }

  // 2. Fallback to atlas geography.json land/sea/mountain/river polygons
  const mask = getGeoMask();
  const [x, y] = lonLatToXY(lon, lat);
  const isLand = isXYOnLand(x, y, mask);

  if (!isLand) {
    const waterMod = getEffectiveTerrainMod(rb, 'water');
    return {
      isLand: false,
      isMountain: false,
      nearRiver: false,
      groundKind: 'water',
      defenseBonus: Number(waterMod.defenseBonus.toFixed(2)),
      moveCostMul: Number(waterMod.moveCostMul.toFixed(2)),
      attritionPerTurn: Number((waterMod.attritionPerTurn ?? 0).toFixed(2)),
      label: 'Open Sea',
    };
  }

  let isMountain = false;
  let rangeName: string | undefined;
  for (const range of mask.rangePolys) {
    if (x < range.minX || x > range.maxX || y < range.minY || y > range.maxY) continue;
    if (pointInPolygon(x, y, range.pts)) {
      isMountain = true;
      rangeName = range.name;
      break;
    }
  }

  const riverThreshPx = RIVER_PROXIMITY_KM * PX_PER_KM;
  const riverThreshSq = riverThreshPx * riverThreshPx;
  let nearRiver = false;
  for (const river of mask.riverLines) {
    if (
      x < river.minX - riverThreshPx ||
      x > river.maxX + riverThreshPx ||
      y < river.minY - riverThreshPx ||
      y > river.maxY + riverThreshPx
    ) {
      continue;
    }
    const pts = river.pts;
    for (let i = 1; i < pts.length; i++) {
      const dSq = distToSegmentSq(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      if (dSq <= riverThreshSq) {
        nearRiver = true;
        break;
      }
    }
    if (nearRiver) break;
  }

  const groundKind: TerrainGroundKind = isMountain ? 'mountain' : 'plain';
  const baseMod = getEffectiveTerrainMod(rb, groundKind);
  let defenseBonus = baseMod.defenseBonus;
  let moveCostMul = baseMod.moveCostMul;
  const attritionPerTurn = baseMod.attritionPerTurn ?? 0;

  if (nearRiver) {
    defenseBonus += 0.15;
    moveCostMul *= 0.88;
  }

  const label =
    isMountain && nearRiver
      ? `Mountain River${rangeName ? ` (${rangeName})` : ''}`
      : isMountain
        ? `Mountains${rangeName ? ` (${rangeName})` : ''}`
        : nearRiver
          ? 'River Crossing'
          : 'Open Land';

  return {
    isLand: true,
    isMountain,
    nearRiver,
    rangeName,
    groundKind,
    defenseBonus: Number(defenseBonus.toFixed(2)),
    moveCostMul: Number(moveCostMul.toFixed(2)),
    attritionPerTurn: Number(attritionPerTurn.toFixed(2)),
    label,
  };
}

/**
 * Checks whether a point is within `radiusKm` of the opposite surface (land near sea, or sea near land)
 * by probing an 8-point compass ring + mid-ring.
 */
function hasOppositeTerrainWithinKm(lon: number, lat: number, targetIsLand: boolean, radiusKm: number): boolean {
  const mask = getGeoMask();
  const [cx, cy] = lonLatToXY(lon, lat);
  const radii = [radiusKm * 0.5 * PX_PER_KM, radiusKm * PX_PER_KM];
  for (const rPx of radii) {
    for (let k = 0; k < 8; k++) {
      const ang = (k * Math.PI) / 4;
      const sx = cx + Math.cos(ang) * rPx;
      const sy = cy + Math.sin(ang) * rPx;
      if (isXYOnLand(sx, sy, mask) === targetIsLand) {
        return true;
      }
    }
  }
  return false;
}

function isNearFriendlyPort(
  lon: number,
  lat: number,
  age: AgeEra,
  side: FactionId,
  radiusKm: number
): boolean {
  return age.nodes.some((n) => {
    const isPortHub =
      n.category === 'base' ||
      n.category === 'depot' ||
      (n.category === 'place' && (n.tier ?? 2) <= 1);
    if (!isPortHub) return false;
    if (n.faction && !areFactionsAllied(n.faction, side)) return false;
    return haversineKm([lon, lat], [n.lon, n.lat]) <= radiusKm;
  });
}

function getNearbyCorridorKind(
  lon: number,
  lat: number,
  age: AgeEra,
  side: FactionId,
  proximityKm = CORRIDOR_PROXIMITY_KM
): 'rail' | 'route' | null {
  const [px, py] = lonLatToXY(lon, lat);
  const threshPx = proximityKm * PX_PER_KM;
  const threshSq = threshPx * threshPx;
  let foundRoute = false;

  for (const line of age.lines || []) {
    if (line.category !== 'rail' && line.category !== 'route') continue;
    if (line.side && !areFactionsAllied(line.side, side)) continue;
    const pts = line.pts;
    if (!pts || pts.length < 2) continue;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = lonLatToXY(pts[i - 1][0], pts[i - 1][1]);
      const [bx, by] = lonLatToXY(pts[i][0], pts[i][1]);
      if (distToSegmentSq(px, py, ax, ay, bx, by) <= threshSq) {
        if (line.category === 'rail') return 'rail';
        foundRoute = true;
      }
    }
  }
  return foundRoute ? 'route' : null;
}

/** Deterministic seeded PRNG (Mulberry32) so match replays remain reproducible. */
function nextRand(seed: number): { value: number; nextSeed: number } {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextSeed: (seed + 0x9e3779b9) | 0 };
}

function nowIso(): string {
  return new Date().toISOString();
}

export function getUnitDoctrine(type: UnitType, rulebook?: WorldRulebookConfig): UnitDoctrineStats {
  return getEffectiveUnitDoctrine(rulebook, type);
}

function resolveSimUnitState(
  unit: MilitaryUnit,
  simOrState: SimUnitState | ScenarioGameState
): SimUnitState | null {
  if ('unitStates' in simOrState) {
    return simOrState.unitStates[unit.id] ?? null;
  }
  return simOrState;
}

function computeUnitMoveBreakdown(
  unit: MilitaryUnit,
  simOrState: SimUnitState | ScenarioGameState,
  age?: AgeEra,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): { rangeKm: number; trace: CalcTrace } {
  const sim = resolveSimUnitState(unit, simOrState);
  const rb = activeRulebook(rulebook);
  const doc = getUnitDoctrine(unit.type, rb);

  if (!sim || sim.destroyed || sim.ap <= 0.02) {
    const reason = !sim ? 'Unit not deployed' : sim.destroyed ? 'Unit destroyed' : 'No AP remaining';
    return {
      rangeKm: 0,
      trace: {
        label: `${unit.label} Move Range`,
        result: 0,
        unit: 'km',
        formula: 'baseMove × AP × supply × morale × tech × corridor',
        steps: [{ label: reason, value: 0, op: 'base' }],
      },
    };
  }

  const unsuppliedMoveMul = getParam(rb, 'movement.unsuppliedMoveMul');
  const railSpeedBonus = getParam(rb, 'movement.railSpeedBonus');
  const corridorProximityKm = getParam(rb, 'movement.corridorProximityKm');

  const supplyMul = sim.supplied ? 1.0 : unsuppliedMoveMul;
  const moraleMul = 0.65 + (Math.max(0, Math.min(100, sim.morale)) / 100) * 0.35;

  const steps: CalcTraceStep[] = [
    {
      label: `${doc.label} Base Move`,
      value: doc.moveKm,
      op: 'base',
      note: `${doc.domain} doctrine`,
    },
    {
      label: 'Action Points (AP)',
      value: Number(sim.ap.toFixed(2)),
      op: 'mul',
      note: `${Math.round(sim.ap * 100)}% remaining`,
    },
    {
      label: sim.supplied ? 'Supplied' : 'Unsupplied Movement',
      value: Number(supplyMul.toFixed(2)),
      op: 'mul',
      paramKey: sim.supplied ? undefined : 'movement.unsuppliedMoveMul',
      note: sim.supplied ? sim.supplySource || 'In supply' : 'Cut off from supply',
    },
    {
      label: `Morale (${sim.morale}%)`,
      value: Number(moraleMul.toFixed(2)),
      op: 'mul',
    },
  ];

  let techMoveMul = 1.0;
  let corridorMul = 1.0;
  let ruleMul = 1.0;
  let ruleAddKm = 0;

  if (age) {
    const mods = computeFactionModifiers(age, unit.side);
    if (doc.domain === 'air') {
      techMoveMul = mods.airMoveMul;
    } else if (doc.domain === 'naval') {
      techMoveMul = mods.navalMoveMul;
    } else if (unit.type === 'mech') {
      techMoveMul = mods.mechMoveMul;
    } else {
      techMoveMul = mods.moveMul;
    }

    if (Math.abs(techMoveMul - 1) > 0.001) {
      steps.push({
        label: 'Faction Tech / Doctrine',
        value: Number(techMoveMul.toFixed(2)),
        op: 'mul',
        note: `${techMoveMul >= 1 ? '+' : ''}${Math.round((techMoveMul - 1) * 100)}%`,
      });
    }

    if (doc.domain === 'land' && sim.supplied) {
      const corridor = getNearbyCorridorKind(sim.lon, sim.lat, age, unit.side, corridorProximityKm);
      if (corridor === 'rail') {
        corridorMul = 1 + railSpeedBonus + mods.railMoveBonus;
        steps.push({
          label: 'Rail Corridor Transit',
          value: Number(corridorMul.toFixed(2)),
          op: 'mul',
          paramKey: 'movement.railSpeedBonus',
          note:
            mods.railMoveBonus > 0
              ? `Rail +${Math.round(railSpeedBonus * 100)}% + Tech +${Math.round(mods.railMoveBonus * 100)}% (within ${corridorProximityKm} km)`
              : `Within ${corridorProximityKm} km of friendly rail`,
        });
      } else if (corridor === 'route') {
        const routeBonus = Number((railSpeedBonus * 0.88).toFixed(3));
        corridorMul = 1 + routeBonus;
        steps.push({
          label: 'Road Corridor Transit',
          value: Number(corridorMul.toFixed(2)),
          op: 'mul',
          paramKey: 'movement.corridorProximityKm',
          note: `Within ${corridorProximityKm} km of friendly route`,
        });
      }
    }

    const hasMoveRules = rb.customRules?.some((r) => r.enabled && r.hook === 'move_range');
    if (hasMoveRules) {
      const terrainHere = classifyTerrainAt(sim.lon, sim.lat, terrainPatches, rb);
      const hookRes = evaluateCustomRulesForHook(rb.customRules, 'move_range', {
        age,
        faction: unit.side,
        season: age.meta.season,
        terrain: terrainHere.groundKind,
        unitSupplied: sim.supplied,
      });
      ruleMul = hookRes.multiplier;
      ruleAddKm = hookRes.additiveBonus;
      for (const tr of hookRes.triggered) {
        steps.push({
          label: tr.name,
          value: tr.effectSummary,
          op: 'rule',
          ruleId: tr.ruleId,
        });
      }
    }
  }

  const rawKm = doc.moveKm * sim.ap * supplyMul * moraleMul * techMoveMul * corridorMul;
  const rangeKm = Math.max(0, Math.round(rawKm * ruleMul + ruleAddKm));

  return {
    rangeKm,
    trace: {
      label: `${unit.label} Move Range`,
      result: rangeKm,
      unit: 'km',
      formula: 'baseMove × AP × supply × morale × tech × corridor',
      steps,
    },
  };
}

/**
 * Returns remaining movement allowance in km based on AP, morale, supply,
 * optional AgeEra rail/road corridors, faction Engine/Doctrine tech modifiers,
 * open WorldRulebookConfig parameters, and `move_range` IF-THEN custom rules.
 */
export function getUnitMoveRangeKm(
  unit: MilitaryUnit,
  sim: SimUnitState | ScenarioGameState,
  age?: AgeEra,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): number {
  return computeUnitMoveBreakdown(unit, sim, age, rulebook, terrainPatches).rangeKm;
}

/**
 * Returns a transparent step-by-step `CalcTrace` explaining exactly why a unit moves `N km`.
 */
export function getUnitMoveTrace(
  unit: MilitaryUnit,
  simOrState: SimUnitState | ScenarioGameState,
  age?: AgeEra,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): CalcTrace {
  return computeUnitMoveBreakdown(unit, simOrState, age, rulebook, terrainPatches).trace;
}

/**
 * Projects an AgeEra slice using the isolated ScenarioGameState positions/strengths
 * so playing a wargame NEVER mutates or corrupts the canon worldbuilding Age!
 */
export function projectSliceWithGameState(
  slicedAge: AgeEra,
  gameState?: ScenarioGameState | null
): AgeEra {
  if (!gameState) return slicedAge;
  const nextUnits: MilitaryUnit[] = [];
  for (const u of slicedAge.units) {
    const st = gameState.unitStates[u.id];
    if (!st) {
      nextUnits.push(u);
      continue;
    }
    if (st.destroyed) continue;
    nextUnits.push({
      ...u,
      lon: st.lon,
      lat: st.lat,
      numericStrength: Math.round(st.strengthK * 10) / 10,
      strength: `${Math.round(st.strengthK * 10) / 10}k · ${st.morale}%${st.entrenched ? ' · DIG' : ''}${!st.supplied ? ' · LOW SUP' : ''}`,
    });
  }
  return {
    ...slicedAge,
    units: nextUnits,
  };
}

/**
 * Builds the effective Age projection for supply/defense checks inside a match.
 */
function buildEffectiveAge(age: AgeEra, state: ScenarioGameState): AgeEra {
  return {
    ...age,
    units: age.units
      .map((u) => {
        const st = state.unitStates[u.id];
        if (!st) return u;
        if (st.destroyed) return null;
        return { ...u, lon: st.lon, lat: st.lat, numericStrength: st.strengthK };
      })
      .filter((u): u is MilitaryUnit => u !== null),
  };
}

/**
 * Initializes a clean, isolated, invariant-checked match state from a WargameScenario.
 */
export function initMatchState(
  scenario: WargameScenario,
  age: AgeEra,
  opts?: {
    mode?: ScenarioPlayMode;
    humanFactions?: FactionId[];
    targetScore?: number;
    seed?: number;
    localPlans?: Record<string, LocalPlan>;
  }
): ScenarioGameState {
  const { slicedAge } = buildScenarioAgeSlice(age, scenario);
  const supplySummary = analyzeSupplyNetwork(age);

  const presentFactions = new Set<FactionId>();
  for (const u of slicedAge.units) presentFactions.add(u.side);
  const turnOrder = scenario.includedFactions.filter((f) => presentFactions.has(f));
  const fallbackOrder = turnOrder.length > 0 ? turnOrder : scenario.includedFactions;

  const mode: ScenarioPlayMode = opts?.mode || 'hotseat';
  const humanFactions: FactionId[] =
    opts?.humanFactions && opts.humanFactions.length > 0
      ? opts.humanFactions
      : mode === 'vs_ai'
        ? [fallbackOrder[0] || 'compact']
        : [...fallbackOrder];

  const unitStates: Record<string, SimUnitState> = {};
  for (const u of slicedAge.units) {
    const str = Math.max(1, Math.round(parseNumericStrength(u) * 10) / 10);
    const mods = computeFactionModifiers(age, u.side);
    const planBonusKm = getBestLocalPlanSupplyBonusKm(age, u.side, [u.lon, u.lat], opts?.localPlans);
    const sup = resolveUnitFieldSupply(age, u, supplySummary, 240 + mods.supplyReachBonusKm + planBonusKm);
    unitStates[u.id] = {
      unitId: u.id,
      lon: u.lon,
      lat: u.lat,
      strengthK: str,
      maxStrengthK: str,
      ap: 1,
      maxAp: 1,
      morale: 85,
      supplied: sup.supplied,
      supplySource: sup.sourceLabel,
      hasAttacked: false,
      destroyed: false,
      entrenched: u.type === 'garrison',
    };
  }

  const objectiveOwners: Record<string, FactionId | null> = {};
  for (const obj of scenario.objectives) {
    objectiveOwners[obj.id] = obj.controlSide || null;
  }

  const scores: Record<string, number> = {};
  for (const f of fallbackOrder) scores[f] = 0;

  const seed = opts?.seed ?? (Math.floor(Date.now() % 2147483647) || 124124);
  const activeFaction = fallbackOrder[0] || 'compact';

  const startEvent: SimEvent = {
    id: makeId('ev'),
    round: 1,
    faction: activeFaction,
    kind: 'round',
    summary: `Match initialized (${mode === 'hotseat' ? 'Hotseat — play both sides' : mode === 'vs_ai' ? 'vs AI Commander' : 'GM Sandbox'}). ${Object.keys(unitStates).length} units deployed.`,
    timestamp: nowIso(),
  };

  return {
    mode,
    turnOrder: fallbackOrder,
    humanFactions,
    activeFaction,
    roundNumber: 1,
    targetScore: opts?.targetScore ?? Math.max(6, scenario.objectives.length * 3),
    unitStates,
    objectiveOwners,
    scores,
    events: [startEvent],
    seed,
    winner: null,
  };
}

/**
 * Computes objective control based on closest living unit within capture radius.
 */
export function captureObjectives(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  rulebook?: WorldRulebookConfig
): { state: ScenarioGameState; events: SimEvent[] } {
  const rb = activeRulebook(rulebook);
  const captureRadiusKm = getParam(rb, 'movement.objectiveCaptureKm');
  const unitMap = new Map(age.units.map((u) => [u.id, u]));
  const nextOwners = { ...state.objectiveOwners };
  const events: SimEvent[] = [];

  for (const obj of scenario.objectives) {
    let closestDist = captureRadiusKm;
    let closestFaction: FactionId | null = null;
    let closestUnit: MilitaryUnit | null = null;

    for (const st of Object.values(state.unitStates)) {
      if (st.destroyed) continue;
      const u = unitMap.get(st.unitId);
      if (!u) continue;
      const d = haversineKm([st.lon, st.lat], [obj.lon, obj.lat]);
      if (d <= closestDist) {
        closestDist = d;
        closestFaction = u.side;
        closestUnit = u;
      }
    }

    if (closestFaction && closestFaction !== nextOwners[obj.id]) {
      const prevOwner = nextOwners[obj.id];
      nextOwners[obj.id] = closestFaction;
      events.push({
        id: makeId('ev'),
        round: state.roundNumber,
        faction: closestFaction,
        kind: 'capture',
        summary: `${closestUnit?.label || closestFaction} seized "${obj.title}"${prevOwner ? ` (from ${prevOwner})` : ''}.`,
        to: [obj.lon, obj.lat],
        actorId: closestUnit?.id,
        timestamp: nowIso(),
      });
    }
  }

  if (events.length === 0) return { state, events };
  return {
    state: {
      ...state,
      objectiveOwners: nextOwners,
      events: [...state.events, ...events].slice(-80),
    },
    events,
  };
}

function getBestLocalPlanSupplyBonusKm(
  age: AgeEra,
  side: FactionId,
  pos: LonLat,
  localPlans?: Record<string, LocalPlan>
): number {
  if (!localPlans) return 0;
  let best = 0;
  for (const n of age.nodes) {
    if (!n.localPlanId) continue;
    const plan = localPlans[n.localPlanId];
    if (!plan) continue;
    if (n.faction && !areFactionsAllied(n.faction, side)) continue;
    const r = evaluateLocalPlanReadiness(plan);
    if (r.supplyRadiusBonusKm <= best) continue;
    const reach = Math.max(240, n.radiusKm || 0) + r.supplyRadiusBonusKm;
    if (haversineKm(pos, [n.lon, n.lat]) <= reach) {
      best = r.supplyRadiusBonusKm;
    }
  }
  return best;
}

/**
 * Refreshes supply status for every unit in the match using multi-hop graph edges +
 * spatial proximity to depots/bases/major cities + faction tech & local-plan supply bonuses.
 */
export function recomputeMatchSupply(
  state: ScenarioGameState,
  age: AgeEra,
  localPlans?: Record<string, LocalPlan>,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): ScenarioGameState {
  const rb = activeRulebook(rulebook);
  const hasSupplyRules = rb.customRules?.some((r) => r.enabled && r.hook === 'supply_reach');
  const effAge = buildEffectiveAge(age, state);
  const graphSummary = analyzeSupplyNetwork(effAge);
  const unitMap = new Map(effAge.units.map((u) => [u.id, u]));
  const nextStates: Record<string, SimUnitState> = { ...state.unitStates };

  for (const [uid, st] of Object.entries(state.unitStates)) {
    if (st.destroyed) continue;
    const u = unitMap.get(uid);
    if (!u) continue;
    const mods = computeFactionModifiers(age, u.side);
    const planBonusKm = getBestLocalPlanSupplyBonusKm(effAge, u.side, [st.lon, st.lat], localPlans);
    let reachKm = 240 + mods.supplyReachBonusKm + planBonusKm;
    if (hasSupplyRules) {
      const terrainHere = classifyTerrainAt(st.lon, st.lat, terrainPatches, rb);
      const supHook = evaluateCustomRulesForHook(rb.customRules, 'supply_reach', {
        age,
        faction: u.side,
        localPlans,
        season: age.meta.season,
        terrain: terrainHere.groundKind,
        unitSupplied: st.supplied,
      });
      reachKm = Math.max(40, Math.round(reachKm * supHook.multiplier + supHook.additiveBonus));
    }
    const sup = resolveUnitFieldSupply(effAge, u, graphSummary, reachKm);
    nextStates[uid] = {
      ...st,
      supplied: sup.supplied,
      supplySource: sup.sourceLabel,
    };
  }

  return { ...state, unitStates: nextStates };
}

/**
 * Clamps and applies a unit movement action respecting remaining AP/range invariants,
 * geographic land/sea domain rules, amphibious sealift hops, and terrain movement costs.
 */
export function moveUnitAction(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  unitId: string,
  targetLon: number,
  targetLat: number,
  enforceTurnOwner = true,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): { state: ScenarioGameState; movedKm: number; clamped: boolean; error?: string; event?: SimEvent } {
  const rb = activeRulebook(rulebook);
  const amphibiousPortRadiusKm = getParam(rb, 'movement.amphibiousPortRadiusKm');
  const unit = age.units.find((u) => u.id === unitId);
  const st = state.unitStates[unitId];
  if (!unit || !st || st.destroyed) {
    return { state, movedKm: 0, clamped: false, error: 'Unit not active in scenario.' };
  }
  if (enforceTurnOwner && state.mode !== 'gm' && unit.side !== state.activeFaction) {
    return { state, movedKm: 0, clamped: false, error: `It is ${state.activeFaction}'s turn.` };
  }
  const maxKm = getUnitMoveRangeKm(unit, st, age, rb, terrainPatches);
  if (maxKm <= 0) {
    return { state, movedKm: 0, clamped: false, error: `${unit.label} has no movement left this turn.` };
  }

  const [safeLon, safeLat] = clampLonLat(targetLon, targetLat);
  const distKm = haversineKm([st.lon, st.lat], [safeLon, safeLat]);
  if (distKm < 2) {
    return { state, movedKm: 0, clamped: false };
  }

  let finalLon = safeLon;
  let finalLat = safeLat;
  let clamped = false;
  let actualKm = distKm;

  if (distKm > maxKm) {
    const ratio = maxKm / distKm;
    finalLon = st.lon + (safeLon - st.lon) * ratio;
    finalLat = st.lat + (safeLat - st.lat) * ratio;
    actualKm = maxKm;
    clamped = true;
  }

  // Keep inside scenario bounds
  const [minLon, minLat, maxLon, maxLat] = scenario.bounds;
  finalLon = Math.max(minLon, Math.min(maxLon, finalLon));
  finalLat = Math.max(minLat, Math.min(maxLat, finalLat));

  const doc = getUnitDoctrine(unit.type, rb);
  let amphibiousTransit = false;

  if (doc.domain === 'land') {
    const isMarine = unit.type === 'marine';
    const destIsLand = isPointOnLand(finalLon, finalLat);
    const rawTargetIsLand = isPointOnLand(safeLon, safeLat);

    // Block direct orders to unambiguous open sea (>18 km from any coast) for non-marine land units
    if (!isMarine && !rawTargetIsLand && !hasOppositeTerrainWithinKm(safeLon, safeLat, true, 18)) {
      return {
        state,
        movedKm: 0,
        clamped: false,
        error:
          'Land formation cannot cross open sea without a friendly port/amphibious hop.',
      };
    }

    // Check if the ray crosses wide open sea
    const sampleSteps = 16;
    let consecutiveWater = 0;
    let maxWaterRun = 0;
    let firstWaterStep = -1;
    for (let i = 1; i <= sampleSteps; i++) {
      const t = i / sampleSteps;
      const sx = st.lon + (finalLon - st.lon) * t;
      const sy = st.lat + (finalLat - st.lat) * t;
      if (!isPointOnLand(sx, sy)) {
        if (firstWaterStep === -1) firstWaterStep = i;
        consecutiveWater++;
        if (consecutiveWater > maxWaterRun) maxWaterRun = consecutiveWater;
      } else {
        consecutiveWater = 0;
      }
    }
    const crossesOpenSea = maxWaterRun >= 2;

    if (!destIsLand) {
      const marineCoastalOk =
        isMarine &&
        (hasOppositeTerrainWithinKm(finalLon, finalLat, true, amphibiousPortRadiusKm) ||
          isNearFriendlyPort(finalLon, finalLat, age, unit.side, amphibiousPortRadiusKm));

      if (!marineCoastalOk) {
        const destIsDeepSea = !hasOppositeTerrainWithinKm(finalLon, finalLat, true, 18);
        if (destIsDeepSea) {
          return {
            state,
            movedKm: 0,
            clamped: false,
            error:
              'Land formation cannot cross open sea without a friendly port/amphibious hop.',
          };
        }

        // Shallow shoreline overshoot: slide back along ray to the last valid land tile before water
        let foundLand: LonLat | null = null;
        for (let step = 22; step >= 2; step--) {
          const t = step / 24;
          const cx = st.lon + (finalLon - st.lon) * t;
          const cy = st.lat + (finalLat - st.lat) * t;
          if (isPointOnLand(cx, cy)) {
            foundLand = [cx, cy];
            break;
          }
        }
        if (!foundLand || haversineKm([st.lon, st.lat], foundLand) < 8) {
          return {
            state,
            movedKm: 0,
            clamped: false,
            error:
              'Land formation cannot cross open sea without a friendly port/amphibious hop.',
          };
        }
        finalLon = foundLand[0];
        finalLat = foundLand[1];
        actualKm = haversineKm([st.lon, st.lat], foundLand);
        clamped = true;
      } else {
        amphibiousTransit = true;
      }
    } else if (crossesOpenSea) {
      // Destination is on land across water: allow only via marine or friendly port amphibious sealift
      const departNearPort = isNearFriendlyPort(
        st.lon,
        st.lat,
        age,
        unit.side,
        amphibiousPortRadiusKm
      );
      const landNearCoast =
        hasOppositeTerrainWithinKm(finalLon, finalLat, false, amphibiousPortRadiusKm) ||
        isNearFriendlyPort(finalLon, finalLat, age, unit.side, amphibiousPortRadiusKm);

      if (isMarine || (departNearPort && landNearCoast)) {
        amphibiousTransit = true;
      } else {
        // Slide back before the water crossing
        let preSeaLand: LonLat | null = null;
        const limitStep = Math.max(1, firstWaterStep - 1);
        for (let step = limitStep; step >= 1; step--) {
          const t = step / sampleSteps;
          const cx = st.lon + (finalLon - st.lon) * t;
          const cy = st.lat + (finalLat - st.lat) * t;
          if (isPointOnLand(cx, cy)) {
            preSeaLand = [cx, cy];
            break;
          }
        }
        if (!preSeaLand || haversineKm([st.lon, st.lat], preSeaLand) < 8) {
          return {
            state,
            movedKm: 0,
            clamped: false,
            error:
              'Land formation cannot cross open sea without a friendly port/amphibious hop.',
          };
        }
        finalLon = preSeaLand[0];
        finalLat = preSeaLand[1];
        actualKm = haversineKm([st.lon, st.lat], preSeaLand);
        clamped = true;
      }
    }
  } else if (doc.domain === 'naval') {
    const destIsLand = isPointOnLand(finalLon, finalLat);
    const rawTargetIsLand = isPointOnLand(safeLon, safeLat);

    // Block direct orders to deep inland coordinates (not near water / coastal port)
    const rawIsDeepInland =
      rawTargetIsLand &&
      !hasOppositeTerrainWithinKm(safeLon, safeLat, false, NAVAL_DOCK_RADIUS_KM) &&
      !isNearFriendlyPort(safeLon, safeLat, age, unit.side, NAVAL_DOCK_RADIUS_KM);
    if (rawIsDeepInland) {
      return {
        state,
        movedKm: 0,
        clamped: false,
        error: 'Naval group cannot sail inland.',
      };
    }

    const canDockAtDest =
      destIsLand &&
      isNearFriendlyPort(finalLon, finalLat, age, unit.side, NAVAL_DOCK_RADIUS_KM) &&
      hasOppositeTerrainWithinKm(finalLon, finalLat, false, 25);

    if (destIsLand && !canDockAtDest) {
      const destIsDeepInland = !hasOppositeTerrainWithinKm(
        finalLon,
        finalLat,
        false,
        NAVAL_DOCK_RADIUS_KM
      );

      if (destIsDeepInland) {
        return {
          state,
          movedKm: 0,
          clamped: false,
          error: 'Naval group cannot sail inland.',
        };
      }

      // Shallow coastal overshoot: slide back to last open-sea coordinate
      let foundSea: LonLat | null = null;
      for (let step = 22; step >= 2; step--) {
        const t = step / 24;
        const cx = st.lon + (finalLon - st.lon) * t;
        const cy = st.lat + (finalLat - st.lat) * t;
        if (!isPointOnLand(cx, cy)) {
          foundSea = [cx, cy];
          break;
        }
      }
      if (!foundSea || haversineKm([st.lon, st.lat], foundSea) < 8) {
        return {
          state,
          movedKm: 0,
          clamped: false,
          error: 'Naval group cannot sail inland.',
        };
      }
      finalLon = foundSea[0];
      finalLat = foundSea[1];
      actualKm = haversineKm([st.lon, st.lat], foundSea);
      clamped = true;
    } else if (!destIsLand) {
      // Prevent naval teleportation across a wide solid landmass
      for (let i = 2; i <= 14; i++) {
        const t = i / 16;
        const sx = st.lon + (finalLon - st.lon) * t;
        const sy = st.lat + (finalLat - st.lat) * t;
        if (isPointOnLand(sx, sy) && !hasOppositeTerrainWithinKm(sx, sy, false, 22)) {
          return {
            state,
            movedKm: 0,
            clamped: false,
            error: 'Naval group cannot sail inland.',
          };
        }
      }
    }
  }
  // doc.domain === 'air' flies freely over both land and sea

  // Terrain movement cost for land units (painted TerrainArtPatch or atlas geography)
  const terrain = classifyTerrainAt(finalLon, finalLat, terrainPatches, rb);
  const terrainSpeedMul = doc.domain === 'land' ? Math.max(0.45, terrain.moveCostMul) : 1.0;

  const fullRangeAtFullAp = Math.max(
    1,
    getUnitMoveRangeKm(unit, { ...st, ap: 1 }, age, rb, terrainPatches) * terrainSpeedMul
  );
  const usedFraction = Math.min(st.ap, actualKm / fullRangeAtFullAp);
  const nextAp = Math.max(0, Number((st.ap - usedFraction).toFixed(2)));

  const tags: string[] = [];
  if (clamped) tags.push('clamped');
  if (amphibiousTransit) tags.push('amphibious sealift');
  if (doc.domain === 'land' && terrain.isMountain) {
    tags.push('mountains');
  } else if (doc.domain === 'land' && terrain.fromTerrainPatch && terrain.groundKind !== 'plain') {
    tags.push(terrain.label.toLowerCase());
  }
  const tagStr = tags.length > 0 ? ` (${tags.join(', ')})` : '';

  const ev: SimEvent = {
    id: makeId('ev'),
    round: state.roundNumber,
    faction: unit.side,
    kind: 'move',
    summary: `${unit.label} moved ${Math.round(actualKm)} km${tagStr}.`,
    from: [st.lon, st.lat],
    to: [finalLon, finalLat],
    actorId: unit.id,
    timestamp: nowIso(),
  };

  let nextState: ScenarioGameState = {
    ...state,
    unitStates: {
      ...state.unitStates,
      [unitId]: {
        ...st,
        lon: finalLon,
        lat: finalLat,
        ap: nextAp,
        entrenched: false, // Moving breaks entrenchment
      },
    },
    events: [...state.events, ev].slice(-80),
  };

  nextState = captureObjectives(nextState, scenario, age, rb).state;
  return { state: nextState, movedKm: Math.round(actualKm), clamped, event: ev };
}

/**
 * Dig in / entrench action — trades remaining AP for fortification defense & slight morale boost.
 */
export function entrenchUnitAction(
  state: ScenarioGameState,
  age: AgeEra,
  unitId: string,
  rulebook?: WorldRulebookConfig
): { state: ScenarioGameState; error?: string } {
  const rb = activeRulebook(rulebook);
  const unit = age.units.find((u) => u.id === unitId);
  const st = state.unitStates[unitId];
  if (!unit || !st || st.destroyed) return { state, error: 'Unit not active.' };
  if (state.mode !== 'gm' && unit.side !== state.activeFaction) {
    return { state, error: `It is ${state.activeFaction}'s turn.` };
  }
  const fortPct = Math.round(getParam(rb, 'combat.fortBaseBonus') * 100);
  const ev: SimEvent = {
    id: makeId('ev'),
    round: state.roundNumber,
    faction: unit.side,
    kind: 'entrench',
    summary: `${unit.label} entrenched in defensive positions (+${fortPct}% defense).`,
    to: [st.lon, st.lat],
    actorId: unit.id,
    timestamp: nowIso(),
  };
  return {
    state: {
      ...state,
      unitStates: {
        ...state.unitStates,
        [unitId]: {
          ...st,
          ap: 0,
          entrenched: true,
          morale: Math.min(100, st.morale + 5),
        },
      },
      events: [...state.events, ev].slice(-80),
    },
  };
}

export interface CombatPreview {
  distanceKm: number;
  inRange: boolean;
  oddsRatio: number;
  attackerPower: number;
  defenderPower: number;
  attackerSupplied: boolean;
  defenderSupplied: boolean;
  defenderFortified: boolean;
  supportCount: number;
  expectedAttackerLossK: number;
  expectedDefenderLossK: number;
  verdict: string;
  terrainLabel?: string;
  terrainDefenseBonusPct?: number;
  terrainFromPatch?: string;
  localPlanDefenseBonusPct?: number;
  techAttackBonusPct?: number;
  techDefenseBonusPct?: number;
  algorithmUsed: CombatAlgorithmId;
  attackerTrace: CalcTrace;
  defenderTrace: CalcTrace;
  crtBracket?: string;
  crtOutcome?: 'AE' | 'AR' | 'EX' | 'DR' | 'DE';
  retreatKm?: number;
  triggeredRules: Array<{ ruleId: string; name: string; effectSummary: string }>;
}

/**
 * Pure combat odds preview (zero mutation, zero RNG) — wired with painted TerrainArtPatch /
 * atlas geography terrain, faction Tech & Doctrine modifiers, LocalPlan base readiness,
 * open WorldRulebookConfig constants, pluggable combat algorithms (Operational, Lanchester,
 * Tabletop CRT, Custom Formula), IF-THEN custom rules, and full CalcTrace breakdowns!
 */
export function previewCombat(
  state: ScenarioGameState,
  age: AgeEra,
  attackerId: string,
  defenderId: string,
  localPlans?: Record<string, LocalPlan>,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): CombatPreview | null {
  const rb = activeRulebook(rulebook);
  const attU = age.units.find((u) => u.id === attackerId);
  const defU = age.units.find((u) => u.id === defenderId);
  const attS = state.unitStates[attackerId];
  const defS = state.unitStates[defenderId];
  if (!attU || !defU || !attS || !defS || attS.destroyed || defS.destroyed) return null;

  const docA = getUnitDoctrine(attU.type, rb);
  const docD = getUnitDoctrine(defU.type, rb);
  const attMods = computeFactionModifiers(age, attU.side);
  const defMods = computeFactionModifiers(age, defU.side);

  // Read every tunable combat constant from Layer 0 Registry
  const unsuppliedAttackMul = getParam(rb, 'combat.unsuppliedAttackMul');
  const unsuppliedDefenseMul = getParam(rb, 'combat.unsuppliedDefenseMul');
  const moraleFloor = getParam(rb, 'combat.moraleFloor');
  const fortBaseBonus = getParam(rb, 'combat.fortBaseBonus');
  const entrenchLocalPlanBonus = getParam(rb, 'combat.entrenchLocalPlanBonus');
  const fortDefenseRadiusKm = getParam(rb, 'combat.fortDefenseRadiusKm');
  const supportBonusCap = getParam(rb, 'combat.supportBonusCap');
  const rangedReturnFireFactor = getParam(rb, 'combat.rangedReturnFireFactor');
  const defenderLossScale = getParam(rb, 'combat.defenderLossScale');
  const attackerLossScale = getParam(rb, 'combat.attackerLossScale');
  const lanchesterExponent = getParam(rb, 'combat.lanchesterExponent');
  const retreatDistanceKm = getParam(rb, 'combat.retreatDistanceKm');

  const algorithmUsed: CombatAlgorithmId = rb.combatAlgorithm || 'operational';

  // Tech-enhanced bombardment / sortie range
  let effectiveAttackRangeKm = docA.attackRangeKm;
  if (attU.type === 'arty' || attU.type === 'rocket') {
    effectiveAttackRangeKm = Math.round(docA.attackRangeKm * attMods.artyRangeMul);
  } else if (attU.type === 'air') {
    effectiveAttackRangeKm = Math.round(docA.attackRangeKm * Math.sqrt(attMods.airMoveMul));
  }

  const distKm = Math.round(haversineKm([attS.lon, attS.lat], [defS.lon, defS.lat]));
  const inRange = distKm <= effectiveAttackRangeKm;

  // Check nearby friendly artillery/air/adjacent support for attacker
  let supportBonus = 0;
  let supportCount = 0;
  for (const [uid, st] of Object.entries(state.unitStates)) {
    if (uid === attackerId || st.destroyed) continue;
    const u = age.units.find((x) => x.id === uid);
    if (!u || u.side !== attU.side) continue;
    const dDoc = getUnitDoctrine(u.type, rb);
    const d = haversineKm([st.lon, st.lat], [defS.lon, defS.lat]);
    if ((u.type === 'arty' || u.type === 'rocket' || u.type === 'air') && d <= dDoc.attackRangeKm) {
      supportCount++;
      supportBonus += 0.15;
    } else if (d <= 60) {
      supportCount++;
      supportBonus += 0.08;
    }
  }
  supportBonus = Math.min(supportBonusCap, supportBonus);

  // 1. Terrain bonus (painted TerrainArtPatch or atlas geography + open rulebook terrain overrides)
  const terrain = classifyTerrainAt(defS.lon, defS.lat, terrainPatches, rb);
  const terrainMul = 1 + terrain.defenseBonus;
  const terrainDefenseBonusPct = Math.round(terrain.defenseBonus * 100);

  // 2. Fortifications & LocalPlan readiness multiplier
  const nearbyFriendlyNodes = age.nodes.filter(
    (n) =>
      (!n.faction || areFactionsAllied(n.faction, defU.side)) &&
      haversineKm([defS.lon, defS.lat], [n.lon, n.lat]) <= fortDefenseRadiusKm
  );
  const nearFortOrBase = nearbyFriendlyNodes.some(
    (n) => n.category === 'fort' || n.category === 'base'
  );

  let bestLocalPlanMul = 1.0;
  if (localPlans) {
    for (const n of nearbyFriendlyNodes) {
      if (!n.localPlanId) continue;
      const plan = localPlans[n.localPlanId];
      if (!plan) continue;
      const readiness = evaluateLocalPlanReadiness(plan);
      if (readiness.defenseMultiplier > bestLocalPlanMul) {
        bestLocalPlanMul = readiness.defenseMultiplier;
      }
    }
  }

  const hasLocalPlanFort = bestLocalPlanMul > 1.0;
  const defenderFortified = defS.entrenched || nearFortOrBase || hasLocalPlanFort;

  let fortMul = 1.0;
  let localPlanDefenseBonusPct = 0;
  if (hasLocalPlanFort) {
    localPlanDefenseBonusPct = Math.round((bestLocalPlanMul - 1) * 100);
    fortMul =
      1 +
      (bestLocalPlanMul - 1) * defMods.fortDefenseMul +
      (defS.entrenched ? entrenchLocalPlanBonus : 0);
  } else if (defenderFortified) {
    fortMul = 1 + fortBaseBonus * defMods.fortDefenseMul;
  }

  // 3. Faction Tech & Doctrine combat multipliers
  let attTechMul = attMods.attackMul;
  if (attU.type === 'mech') {
    attTechMul *= attMods.mechAttackMul * (1 + attMods.breakthroughBonus);
  } else if (attU.type === 'air') {
    attTechMul *= attMods.airAttackMul;
  } else if (attU.type === 'naval' || attU.type === 'pirate') {
    attTechMul *= attMods.navalAttackMul;
  } else if (attU.type === 'arty' || attU.type === 'rocket') {
    attTechMul *= attMods.artyAttackMul;
  } else if (attU.type === 'marine' && !isPointOnLand(attS.lon, attS.lat)) {
    attTechMul *= 1 + attMods.amphibiousBonus;
  }

  let defTechMul = defMods.defenseMul;
  if (defU.type === 'mech') {
    defTechMul *= defMods.mechDefenseMul;
  } else if (defU.type === 'naval' || defU.type === 'pirate') {
    defTechMul *= defMods.navalDefenseMul;
  }
  if (attU.type === 'air') {
    defTechMul *= defMods.airDefenseMul;
  }

  const attSupMul = attS.supplied ? 1.0 : unsuppliedAttackMul;
  const defSupMul = defS.supplied ? 1.0 : unsuppliedDefenseMul;
  const attMoraleMul = moraleFloor + (Math.max(0, Math.min(100, attS.morale)) / 100) * (1 - moraleFloor);
  const defMoraleMul = moraleFloor + (Math.max(0, Math.min(100, defS.morale)) / 100) * (1 - moraleFloor);

  // 4. Evaluate combat_attack and combat_defense IF-THEN CustomRuleCards
  const attRuleRes = evaluateCustomRulesForHook(rb.customRules, 'combat_attack', {
    age,
    faction: attU.side,
    localPlans,
    season: age.meta.season,
    terrain: terrain.groundKind,
    unitSupplied: attS.supplied,
  });
  const defRuleRes = evaluateCustomRulesForHook(rb.customRules, 'combat_defense', {
    age,
    faction: defU.side,
    localPlans,
    season: age.meta.season,
    terrain: terrain.groundKind,
    unitSupplied: defS.supplied,
  });
  const triggeredRules = [...attRuleRes.triggered, ...defRuleRes.triggered];

  // 5. Base or Safe Custom Formula Power Evaluation
  const defaultAttPower =
    attS.strengthK * docA.attackFactor * attSupMul * attMoraleMul * (1 + supportBonus) * attTechMul;
  const defaultDefPower =
    defS.strengthK * docD.defenseFactor * defSupMul * defMoraleMul * fortMul * terrainMul * defTechMul;

  let rawAttPower = defaultAttPower;
  let rawDefPower = defaultDefPower;
  let attFormulaFallbackErr: string | undefined;
  let defFormulaFallbackErr: string | undefined;

  const attFormulaExpr =
    algorithmUsed === 'custom_formula'
      ? rb.customAttackFormula || DEFAULT_ATTACK_FORMULA
      : DEFAULT_ATTACK_FORMULA;
  const defFormulaExpr =
    algorithmUsed === 'custom_formula'
      ? rb.customDefenseFormula || DEFAULT_DEFENSE_FORMULA
      : DEFAULT_DEFENSE_FORMULA;

  if (algorithmUsed === 'custom_formula') {
    const attVars: Record<string, number> = {
      strength: attS.strengthK,
      docFactor: docA.attackFactor,
      supplyMul: attSupMul,
      moraleMul: attMoraleMul,
      supportBonus,
      fortMul: 1,
      terrainMul: 1,
      techMul: attTechMul,
    };
    const defVars: Record<string, number> = {
      strength: defS.strengthK,
      docFactor: docD.defenseFactor,
      supplyMul: defSupMul,
      moraleMul: defMoraleMul,
      supportBonus: 0,
      fortMul,
      terrainMul,
      techMul: defTechMul,
    };
    const attEval = evaluateSafeFormula(attFormulaExpr, attVars);
    if (attEval.ok && attEval.value >= 0) {
      rawAttPower = attEval.value;
    } else {
      attFormulaFallbackErr = attEval.ok ? 'Negative result' : attEval.error;
    }
    const defEval = evaluateSafeFormula(defFormulaExpr, defVars);
    if (defEval.ok && defEval.value >= 0) {
      rawDefPower = defEval.value;
    } else {
      defFormulaFallbackErr = defEval.ok ? 'Negative result' : defEval.error;
    }
  }

  const attackerPower = Math.max(0.1, rawAttPower * attRuleRes.multiplier + attRuleRes.additiveBonus);
  const defenderPower = Math.max(0.1, rawDefPower * defRuleRes.multiplier + defRuleRes.additiveBonus);
  const oddsRatio = Number((attackerPower / Math.max(0.5, defenderPower)).toFixed(2));

  // Ranged bombardment (arty/rocket/air) takes minimal return fire
  const isRanged =
    (attU.type === 'arty' || attU.type === 'rocket' || attU.type === 'air') && distKm > 62;
  const exchangeFactor = isRanged ? rangedReturnFireFactor : 1.0;

  let expectedDefenderLossK = 0;
  let expectedAttackerLossK = 0;
  let crtBracket: string | undefined;
  let crtOutcome: 'AE' | 'AR' | 'EX' | 'DR' | 'DE' | undefined;
  let retreatKm: number | undefined;
  let lanchesterFactor = 1.0;
  let verdict = '';

  if (algorithmUsed === 'lanchester') {
    const clampedRatio = Math.max(0.2, Math.min(5.0, attackerPower / Math.max(0.5, defenderPower)));
    const exp = Math.max(1.0, Math.min(2.0, lanchesterExponent));
    lanchesterFactor = Math.max(0.4, Math.min(2.8, Math.pow(clampedRatio, exp - 1)));

    expectedDefenderLossK = Number(
      Math.min(defS.strengthK, Math.max(0.5, attackerPower * defenderLossScale * lanchesterFactor)).toFixed(1)
    );
    expectedAttackerLossK = Number(
      Math.min(
        attS.strengthK * 0.85,
        Math.max(0.2, (defenderPower * attackerLossScale * exchangeFactor) / lanchesterFactor)
      ).toFixed(1)
    );
    if (!isRanged && oddsRatio >= 2.2) {
      retreatKm = Math.round(retreatDistanceKm);
    }
    verdict =
      oddsRatio >= 2.0
        ? 'Lanchester Breakthrough'
        : oddsRatio >= 1.35
          ? 'Concentrated Advantage'
          : oddsRatio >= 0.85
            ? 'Contested Firefight'
            : 'Outnumbered Assault';
  } else if (algorithmUsed === 'crt') {
    const baseDefL = attackerPower * defenderLossScale;
    const baseAttL = defenderPower * attackerLossScale * exchangeFactor;

    if (oddsRatio < 0.6) {
      crtBracket = '1:2';
      crtOutcome = oddsRatio < 0.38 ? 'AE' : 'AR';
      expectedDefenderLossK = Number(Math.min(defS.strengthK, Math.max(0.2, baseDefL * 0.45)).toFixed(1));
      expectedAttackerLossK = Number(
        Math.min(
          attS.strengthK * (crtOutcome === 'AE' ? 0.85 : 0.65),
          Math.max(0.5, baseAttL * (crtOutcome === 'AE' ? 1.55 : 1.25))
        ).toFixed(1)
      );
      verdict = crtOutcome === 'AE' ? 'CRT 1:2 — Attacker Eliminated (AE)' : 'CRT 1:2 — Attacker Repulsed (AR)';
    } else if (oddsRatio < 0.95) {
      crtBracket = '1:1';
      crtOutcome = 'EX';
      expectedDefenderLossK = Number(Math.min(defS.strengthK, Math.max(0.5, baseDefL * 0.95)).toFixed(1));
      expectedAttackerLossK = Number(Math.min(attS.strengthK * 0.85, Math.max(0.3, baseAttL * 1.05)).toFixed(1));
      verdict = 'CRT 1:1 — Contested Exchange (EX)';
    } else if (oddsRatio < 1.65) {
      crtBracket = '3:2';
      crtOutcome = oddsRatio >= 1.35 ? 'DR' : 'EX';
      expectedDefenderLossK = Number(Math.min(defS.strengthK, Math.max(0.5, baseDefL * 1.12)).toFixed(1));
      expectedAttackerLossK = Number(Math.min(attS.strengthK * 0.85, Math.max(0.2, baseAttL * 0.85)).toFixed(1));
      if (crtOutcome === 'DR' && !isRanged) {
        retreatKm = Math.round(retreatDistanceKm * 0.75);
      }
      verdict =
        crtOutcome === 'DR'
          ? 'CRT 3:2 — Defender Retreats (DR)'
          : 'CRT 3:2 — Tactical Exchange (EX)';
    } else if (oddsRatio < 2.6) {
      crtBracket = '2:1';
      crtOutcome = 'DR';
      expectedDefenderLossK = Number(Math.min(defS.strengthK, Math.max(0.6, baseDefL * 1.3)).toFixed(1));
      expectedAttackerLossK = Number(Math.min(attS.strengthK * 0.85, Math.max(0.2, baseAttL * 0.65)).toFixed(1));
      if (!isRanged) {
        retreatKm = Math.round(retreatDistanceKm);
      }
      verdict = 'CRT 2:1 — Defender Retreats (DR)';
    } else if (oddsRatio < 3.6) {
      crtBracket = '3:1';
      crtOutcome = 'DR';
      expectedDefenderLossK = Number(Math.min(defS.strengthK, Math.max(0.8, baseDefL * 1.55)).toFixed(1));
      expectedAttackerLossK = Number(Math.min(attS.strengthK * 0.85, Math.max(0.2, baseAttL * 0.45)).toFixed(1));
      if (!isRanged) {
        retreatKm = Math.round(retreatDistanceKm * 1.25);
      }
      verdict = 'CRT 3:1 — Heavy Retreat (DR)';
    } else {
      crtBracket = '4:1+';
      crtOutcome = 'DE';
      expectedDefenderLossK = Number(defS.strengthK.toFixed(1));
      expectedAttackerLossK = Number(Math.min(attS.strengthK * 0.85, Math.max(0.1, baseAttL * 0.3)).toFixed(1));
      if (!isRanged) {
        retreatKm = Math.round(retreatDistanceKm * 1.5);
      }
      verdict = 'CRT 4:1+ — Defender Eliminated (DE)';
    }
  } else {
    // 'operational' or 'custom_formula'
    expectedDefenderLossK = Number(
      Math.min(defS.strengthK, Math.max(0.5, attackerPower * defenderLossScale)).toFixed(1)
    );
    expectedAttackerLossK = Number(
      Math.min(attS.strengthK * 0.85, Math.max(0.2, defenderPower * attackerLossScale * exchangeFactor)).toFixed(1)
    );
    if (!isRanged && oddsRatio >= 2.2) {
      retreatKm = Math.round(retreatDistanceKm);
    }
    verdict =
      oddsRatio >= 2.0
        ? 'Decisive Advantage'
        : oddsRatio >= 1.35
          ? 'Favorable Attack'
          : oddsRatio >= 0.85
            ? 'Contested Exchange'
            : 'Risky Assault';
  }

  // 6. Build full inspectable CalcTrace objects with direct paramKey & ruleId links
  const attackerSteps: CalcTraceStep[] = [
    { label: 'Active Strength', value: attS.strengthK, op: 'base', note: `${attS.strengthK}k active` },
    { label: `${docA.label} Attack Factor`, value: docA.attackFactor, op: 'mul', note: 'Unit Doctrine' },
    {
      label: attS.supplied ? 'Supplied' : 'Unsupplied Attack',
      value: Number(attSupMul.toFixed(2)),
      op: 'mul',
      paramKey: attS.supplied ? undefined : 'combat.unsuppliedAttackMul',
      note: attS.supplied ? attS.supplySource || 'In supply' : 'Cut off from supply',
    },
    {
      label: `Morale (${attS.morale}%)`,
      value: Number(attMoraleMul.toFixed(2)),
      op: 'mul',
      paramKey: 'combat.moraleFloor',
      note: `Floor ${moraleFloor.toFixed(2)}× → 1.00×`,
    },
  ];
  if (supportBonus > 0) {
    attackerSteps.push({
      label: `Combined-Arms Support (${supportCount})`,
      value: Number((1 + supportBonus).toFixed(2)),
      op: 'mul',
      paramKey: 'combat.supportBonusCap',
      note: `+${Math.round(supportBonus * 100)}% (cap +${Math.round(supportBonusCap * 100)}%)`,
    });
  }
  if (Math.abs(attTechMul - 1) > 0.001) {
    attackerSteps.push({
      label: 'Faction Tech & Doctrine',
      value: Number(attTechMul.toFixed(2)),
      op: 'mul',
      note: `${attTechMul >= 1 ? '+' : ''}${Math.round((attTechMul - 1) * 100)}%`,
    });
  }
  if (algorithmUsed === 'custom_formula') {
    attackerSteps.push({
      label: attFormulaFallbackErr ? 'Formula Fallback' : 'Custom Attack Formula',
      value: Number(rawAttPower.toFixed(1)),
      op: 'rule',
      note: attFormulaFallbackErr
        ? `Defaulted (${attFormulaFallbackErr})`
        : attFormulaExpr,
    });
  }
  for (const tr of attRuleRes.triggered) {
    attackerSteps.push({
      label: tr.name,
      value: tr.effectSummary,
      op: 'rule',
      ruleId: tr.ruleId,
    });
  }
  if (algorithmUsed === 'lanchester') {
    attackerSteps.push({
      label: `Lanchester Concentration (^${lanchesterExponent.toFixed(2)})`,
      value: Number(lanchesterFactor.toFixed(2)),
      op: 'mul',
      paramKey: 'combat.lanchesterExponent',
      note: 'Firepower concentration casualty leverage',
    });
  }
  if (algorithmUsed === 'crt' && crtBracket && crtOutcome) {
    attackerSteps.push({
      label: `CRT Band ${crtBracket}`,
      value: crtOutcome,
      op: 'check',
      paramKey: retreatKm ? 'combat.retreatDistanceKm' : undefined,
      note: retreatKm ? `Forces ${retreatKm} km retreat` : verdict,
    });
  }
  attackerSteps.push({
    label: 'Defender Lethality Scale',
    value: defenderLossScale,
    op: 'check',
    paramKey: 'combat.defenderLossScale',
    note: `Expected enemy loss -${expectedDefenderLossK}k`,
  });

  const defenderSteps: CalcTraceStep[] = [
    { label: 'Active Strength', value: defS.strengthK, op: 'base', note: `${defS.strengthK}k active` },
    { label: `${docD.label} Defense Factor`, value: docD.defenseFactor, op: 'mul', note: 'Unit Doctrine' },
    {
      label: defS.supplied ? 'Supplied' : 'Unsupplied Defense',
      value: Number(defSupMul.toFixed(2)),
      op: 'mul',
      paramKey: defS.supplied ? undefined : 'combat.unsuppliedDefenseMul',
      note: defS.supplied ? defS.supplySource || 'In supply' : 'Cut off from supply',
    },
    {
      label: `Morale (${defS.morale}%)`,
      value: Number(defMoraleMul.toFixed(2)),
      op: 'mul',
      paramKey: 'combat.moraleFloor',
      note: `Floor ${moraleFloor.toFixed(2)}× → 1.00×`,
    },
  ];
  if (fortMul > 1.001) {
    defenderSteps.push({
      label: hasLocalPlanFort
        ? 'Local Plan Fortification'
        : defS.entrenched
          ? 'Entrenched Positions'
          : 'Nearby Fort / Base',
      value: Number(fortMul.toFixed(2)),
      op: 'mul',
      paramKey: hasLocalPlanFort ? 'combat.entrenchLocalPlanBonus' : 'combat.fortBaseBonus',
      note: hasLocalPlanFort
        ? `Plan +${localPlanDefenseBonusPct}%${defS.entrenched ? ` + dig-in +${Math.round(entrenchLocalPlanBonus * 100)}%` : ''}`
        : `Within ${fortDefenseRadiusKm} km radius`,
    });
  }
  if (terrain.defenseBonus !== 0 || terrain.fromTerrainPatch) {
    defenderSteps.push({
      label: `Terrain: ${terrain.label}`,
      value: Number(terrainMul.toFixed(2)),
      op: 'mul',
      note: terrain.fromTerrainPatch
        ? `Painted Patch "${terrain.fromTerrainPatch}" (${terrain.groundKind})`
        : `Atlas terrain (${terrain.groundKind})`,
    });
  }
  if (Math.abs(defTechMul - 1) > 0.001) {
    defenderSteps.push({
      label: 'Faction Tech & Doctrine',
      value: Number(defTechMul.toFixed(2)),
      op: 'mul',
      note: `${defTechMul >= 1 ? '+' : ''}${Math.round((defTechMul - 1) * 100)}%`,
    });
  }
  if (algorithmUsed === 'custom_formula') {
    defenderSteps.push({
      label: defFormulaFallbackErr ? 'Formula Fallback' : 'Custom Defense Formula',
      value: Number(rawDefPower.toFixed(1)),
      op: 'rule',
      note: defFormulaFallbackErr
        ? `Defaulted (${defFormulaFallbackErr})`
        : defFormulaExpr,
    });
  }
  for (const tr of defRuleRes.triggered) {
    defenderSteps.push({
      label: tr.name,
      value: tr.effectSummary,
      op: 'rule',
      ruleId: tr.ruleId,
    });
  }
  defenderSteps.push({
    label: isRanged ? 'Ranged Counter-Battery' : 'Counter-Fire Lethality',
    value: isRanged ? rangedReturnFireFactor : attackerLossScale,
    op: 'check',
    paramKey: isRanged ? 'combat.rangedReturnFireFactor' : 'combat.attackerLossScale',
    note: `Expected attacker loss -${expectedAttackerLossK}k`,
  });

  const attackerTrace: CalcTrace = {
    label: `${attU.label} Attack Power`,
    result: Number(attackerPower.toFixed(1)),
    unit: 'pwr',
    formula: attFormulaExpr,
    steps: attackerSteps,
  };
  const defenderTrace: CalcTrace = {
    label: `${defU.label} Defense Power`,
    result: Number(defenderPower.toFixed(1)),
    unit: 'pwr',
    formula: defFormulaExpr,
    steps: defenderSteps,
  };

  return {
    distanceKm: distKm,
    inRange,
    oddsRatio,
    attackerPower: Number(attackerPower.toFixed(1)),
    defenderPower: Number(defenderPower.toFixed(1)),
    attackerSupplied: attS.supplied,
    defenderSupplied: defS.supplied,
    defenderFortified,
    supportCount,
    expectedAttackerLossK,
    expectedDefenderLossK,
    verdict,
    terrainLabel: terrain.label,
    terrainDefenseBonusPct,
    terrainFromPatch: terrain.fromTerrainPatch,
    localPlanDefenseBonusPct,
    techAttackBonusPct: Math.round((attTechMul - 1) * 100),
    techDefenseBonusPct: Math.round((defTechMul - 1) * 100),
    algorithmUsed,
    attackerTrace,
    defenderTrace,
    crtBracket,
    crtOutcome,
    retreatKm,
    triggeredRules,
  };
}

/**
 * Computes a domain-valid retreat coordinate pushing a defeated defender away from its attacker
 * while remaining strictly within `scenario.bounds` and valid land/sea terrain.
 */
function computeRetreatPosition(
  attPos: LonLat,
  defPos: LonLat,
  retreatKm: number,
  defUnit: MilitaryUnit,
  scenarioBounds: [number, number, number, number],
  rb: WorldRulebookConfig
): { pos: LonLat; movedKm: number } | null {
  if (retreatKm < 4) return null;
  const doc = getUnitDoctrine(defUnit.type, rb);
  const [minLon, minLat, maxLon, maxLat] = scenarioBounds;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = Math.max(20, 111.32 * Math.cos((defPos[1] * Math.PI) / 180));

  const dxKm = (defPos[0] - attPos[0]) * kmPerDegLon;
  const dyKm = (defPos[1] - attPos[1]) * kmPerDegLat;
  const mag = Math.hypot(dxKm, dyKm);
  const baseAng = mag > 0.01 ? Math.atan2(dyKm, dxKm) : 0;

  const angleOffsets = [0, 0.35, -0.35, 0.72, -0.72, 1.15, -1.15];
  const distFractions = [1.0, 0.75, 0.5];

  const isValidDomain = (lon: number, lat: number): boolean => {
    if (doc.domain === 'air') return true;
    const onLand = isPointOnLand(lon, lat);
    if (doc.domain === 'land') {
      return onLand || (defUnit.type === 'marine' && hasOppositeTerrainWithinKm(lon, lat, true, 30));
    }
    return !onLand;
  };

  for (const frac of distFractions) {
    const targetDist = retreatKm * frac;
    for (const offset of angleOffsets) {
      const ang = baseAng + offset;
      const candLon = Math.max(minLon, Math.min(maxLon, defPos[0] + (Math.cos(ang) * targetDist) / kmPerDegLon));
      const candLat = Math.max(minLat, Math.min(maxLat, defPos[1] + (Math.sin(ang) * targetDist) / kmPerDegLat));
      if (!isValidDomain(candLon, candLat)) continue;
      const actualMoved = haversineKm(defPos, [candLon, candLat]);
      if (actualMoved >= 4) {
        return { pos: [candLon, candLat], movedKm: Math.round(actualMoved) };
      }
    }
  }
  return null;
}

/**
 * Resolves a deterministic combat engagement between two opposing units,
 * honoring open rulebook RNG spread, pluggable algorithms, and forced retreat pushback.
 */
export function resolveCombatAction(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  attackerId: string,
  defenderId: string,
  enforceTurnOwner = true,
  localPlans?: Record<string, LocalPlan>,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): { state: ScenarioGameState; error?: string; event?: SimEvent } {
  const rb = activeRulebook(rulebook);
  const attU = age.units.find((u) => u.id === attackerId);
  const defU = age.units.find((u) => u.id === defenderId);
  const attS = state.unitStates[attackerId];
  const defS = state.unitStates[defenderId];
  if (!attU || !defU || !attS || !defS || attS.destroyed || defS.destroyed) {
    return { state, error: 'Invalid combatant.' };
  }
  if (attU.side === defU.side) {
    return { state, error: 'Cannot attack friendly unit.' };
  }
  if (enforceTurnOwner && state.mode !== 'gm' && attU.side !== state.activeFaction) {
    return { state, error: `It is ${state.activeFaction}'s turn.` };
  }
  if (attS.hasAttacked) {
    return { state, error: `${attU.label} already attacked this turn.` };
  }

  const preview = previewCombat(state, age, attackerId, defenderId, localPlans, rb, terrainPatches);
  if (!preview || !preview.inRange) {
    const maxR = getUnitDoctrine(attU.type, rb).attackRangeKm;
    return {
      state,
      error: `${defU.label} is out of range (${preview?.distanceKm ?? '?'} km > ${maxR} km).`,
    };
  }

  const spread = Math.max(0, Math.min(0.45, getParam(rb, 'combat.rngVarianceSpread')));
  const r1 = nextRand(state.seed);
  const r2 = nextRand(r1.nextSeed);
  const defVariance = 1 - spread + r1.value * (spread * 2);
  const attVariance = 1 - spread + r2.value * (spread * 2);

  const defLoss = Math.min(
    defS.strengthK,
    Math.max(0.5, Number((preview.expectedDefenderLossK * defVariance).toFixed(1)))
  );
  const attLoss = Math.min(
    attS.strengthK - 0.5,
    Math.max(0, Number((preview.expectedAttackerLossK * attVariance).toFixed(1)))
  );

  const newDefStr = Number(Math.max(0, defS.strengthK - defLoss).toFixed(1));
  const newAttStr = Number(Math.max(0.5, attS.strengthK - attLoss).toFixed(1));
  const defDestroyed = newDefStr <= 0.3 || preview.crtOutcome === 'DE';

  // Forced retreat pushback on CRT 'DR' or decisive breakthrough (oddsRatio >= 2.2)
  const isRanged =
    (attU.type === 'arty' || attU.type === 'rocket' || attU.type === 'air') &&
    preview.distanceKm > 62;
  const fallbackRetreatKm = preview.retreatKm ?? Math.round(getParam(rb, 'combat.retreatDistanceKm'));
  const shouldRetreat =
    !defDestroyed &&
    !isRanged &&
    (preview.crtOutcome === 'DR' || preview.oddsRatio >= 2.2) &&
    fallbackRetreatKm > 0;

  const retreatHit = shouldRetreat
    ? computeRetreatPosition(
        [attS.lon, attS.lat],
        [defS.lon, defS.lat],
        fallbackRetreatKm,
        defU,
        scenario.bounds,
        rb
      )
    : null;

  const nextScores = { ...state.scores };
  if (defDestroyed) {
    nextScores[attU.side] = (nextScores[attU.side] || 0) + 2;
  }

  const modifiersNote: string[] = [];
  if (preview.crtBracket && preview.crtOutcome) {
    modifiersNote.push(`CRT ${preview.crtBracket} ${preview.crtOutcome}`);
  } else if (preview.algorithmUsed === 'lanchester') {
    modifiersNote.push('Lanchester');
  }
  if (preview.localPlanDefenseBonusPct && preview.localPlanDefenseBonusPct > 0) {
    modifiersNote.push(`plan +${preview.localPlanDefenseBonusPct}%`);
  } else if (preview.defenderFortified) {
    modifiersNote.push('fortified');
  }
  if (preview.terrainDefenseBonusPct && preview.terrainDefenseBonusPct > 0 && preview.terrainLabel) {
    modifiersNote.push(`${preview.terrainLabel} +${preview.terrainDefenseBonusPct}%`);
  }
  if (retreatHit) {
    modifiersNote.push(`forced back ${retreatHit.movedKm} km`);
  }
  const modSuffix = modifiersNote.length > 0 ? `, ${modifiersNote.join(', ')}` : '';

  const ev: SimEvent = {
    id: makeId('ev'),
    round: state.roundNumber,
    faction: attU.side,
    kind: 'combat',
    summary: defDestroyed
      ? `${attU.label} shattered ${defU.label}! (-${attLoss}k vs -${defLoss}k, ${preview.oddsRatio}:1)`
      : `${attU.label} engaged ${defU.label}: ${defU.label} -${defLoss}k, ${attU.label} -${attLoss}k (${preview.oddsRatio}:1${modSuffix}).`,
    from: [attS.lon, attS.lat],
    to: retreatHit ? retreatHit.pos : [defS.lon, defS.lat],
    actorId: attU.id,
    targetId: defU.id,
    timestamp: nowIso(),
  };

  let nextState: ScenarioGameState = {
    ...state,
    seed: r2.nextSeed,
    scores: nextScores,
    unitStates: {
      ...state.unitStates,
      [attackerId]: {
        ...attS,
        strengthK: newAttStr,
        hasAttacked: true,
        ap: Math.max(0, Number((attS.ap - 0.45).toFixed(2))),
        morale: Math.min(100, attS.morale + (defDestroyed ? 10 : preview.oddsRatio >= 1.2 ? 3 : -4)),
      },
      [defenderId]: {
        ...defS,
        lon: retreatHit ? retreatHit.pos[0] : defS.lon,
        lat: retreatHit ? retreatHit.pos[1] : defS.lat,
        entrenched: retreatHit ? false : defS.entrenched,
        strengthK: defDestroyed ? 0 : newDefStr,
        destroyed: defDestroyed,
        morale: defDestroyed
          ? 0
          : Math.max(15, defS.morale - (defLoss > 2 ? 12 : 6) - (retreatHit ? 6 : 0)),
      },
    },
    events: [...state.events, ev].slice(-80),
  };

  if (defDestroyed || retreatHit) {
    nextState = captureObjectives(nextState, scenario, age, rb).state;
  }

  return { state: nextState, event: ev };
}

/**
 * Ends the active faction's turn, cycles to the next faction, and handles round-end
 * supply checks, open supply/terrain attrition, `turn_start` IF-THEN custom rules,
 * AP refresh, objective Victory Points, and winner detection.
 */
export function endFactionTurn(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  localPlans?: Record<string, LocalPlan>,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): ScenarioGameState {
  if (state.winner) return state;
  const rb = activeRulebook(rulebook);
  const order = state.turnOrder.length > 0 ? state.turnOrder : scenario.includedFactions;
  const curIdx = Math.max(0, order.indexOf(state.activeFaction));
  const nextIdx = (curIdx + 1) % order.length;
  const completedRound = nextIdx === 0;
  const nextFaction = order[nextIdx];
  const nextRound = completedRound ? state.roundNumber + 1 : state.roundNumber;

  let nextState: ScenarioGameState = {
    ...state,
    activeFaction: nextFaction,
    roundNumber: nextRound,
  };

  const newEvents: SimEvent[] = [];

  if (completedRound) {
    // Recompute objective capture & multi-hop supply
    nextState = captureObjectives(nextState, scenario, age, rb).state;
    nextState = recomputeMatchSupply(nextState, age, localPlans, rb, terrainPatches);

    // Award Victory Points for held objectives
    const nextScores = { ...nextState.scores };
    for (const obj of scenario.objectives) {
      const owner = nextState.objectiveOwners[obj.id];
      if (owner) nextScores[owner] = (nextScores[owner] || 0) + 1;
    }

    const unsuppliedAttritionK = getParam(rb, 'supply.unsuppliedAttritionK');
    const unsuppliedMoraleLoss = getParam(rb, 'supply.unsuppliedMoraleLoss');
    const suppliedMoraleRecovery = getParam(rb, 'supply.suppliedMoraleRecovery');
    const hasTurnStartRules = rb.customRules?.some((r) => r.enabled && r.hook === 'turn_start');

    const unitMap = new Map(age.units.map((u) => [u.id, u]));
    const appliedRuleVpKeys = new Set<string>();
    const loggedRuleMessages = new Set<string>();

    // Refresh AP, supply/terrain attrition, morale & turn_start IF-THEN custom rules
    const refreshed: Record<string, SimUnitState> = {};
    for (const [uid, st] of Object.entries(nextState.unitStates)) {
      if (st.destroyed) {
        refreshed[uid] = st;
        continue;
      }
      const u = unitMap.get(uid);
      const doc = u ? getUnitDoctrine(u.type, rb) : null;
      const terrain = classifyTerrainAt(st.lon, st.lat, terrainPatches, rb);

      let moraleDelta = st.supplied ? suppliedMoraleRecovery : -unsuppliedMoraleLoss;
      let strDelta = st.supplied ? 0.35 : -unsuppliedAttritionK;

      if (doc?.domain === 'land' && terrain.attritionPerTurn > 0) {
        strDelta -= terrain.attritionPerTurn;
      }

      if (u && hasTurnStartRules) {
        const turnRuleRes = evaluateCustomRulesForHook(rb.customRules, 'turn_start', {
          age,
          faction: u.side,
          localPlans,
          season: age.meta.season,
          terrain: terrain.groundKind,
          unitSupplied: st.supplied,
        });
        moraleDelta += turnRuleRes.moraleDelta;
        strDelta += turnRuleRes.strengthDelta;

        if (turnRuleRes.vpDelta !== 0) {
          const vpKey = `${u.side}:${turnRuleRes.triggered.map((t) => t.ruleId).join(',')}`;
          if (!appliedRuleVpKeys.has(vpKey)) {
            appliedRuleVpKeys.add(vpKey);
            nextScores[u.side] = (nextScores[u.side] || 0) + turnRuleRes.vpDelta;
          }
        }
        for (const msg of turnRuleRes.logs) {
          if (!loggedRuleMessages.has(msg)) {
            loggedRuleMessages.add(msg);
            newEvents.push({
              id: makeId('ev'),
              round: nextRound,
              faction: u.side,
              kind: 'supply',
              summary: msg,
              timestamp: nowIso(),
            });
          }
        }
      }

      const nextStr = Math.max(0.5, Math.min(st.maxStrengthK, Number((st.strengthK + strDelta).toFixed(1))));
      refreshed[uid] = {
        ...st,
        ap: st.maxAp,
        hasAttacked: false,
        morale: Math.max(10, Math.min(100, Math.round(st.morale + moraleDelta))),
        strengthK: nextStr,
      };
    }

    nextState = { ...nextState, scores: nextScores, unitStates: refreshed };

    newEvents.push({
      id: makeId('ev'),
      round: nextRound,
      faction: nextFaction,
      kind: 'round',
      summary: `Round ${nextRound} begins — AP refreshed, supply verified, objective VPs awarded.`,
      timestamp: nowIso(),
    });

    // Check victory by score
    const topEntry = Object.entries(nextScores).sort((a, b) => b[1] - a[1])[0];
    if (topEntry && topEntry[1] >= nextState.targetScore) {
      nextState = { ...nextState, winner: topEntry[0] };
      newEvents.push({
        id: makeId('ev'),
        round: nextRound,
        faction: topEntry[0],
        kind: 'victory',
        summary: `Victory! ${topEntry[0]} reached ${topEntry[1]} VP.`,
        timestamp: nowIso(),
      });
    }
  }

  // Check elimination victory
  if (!nextState.winner) {
    const aliveFactions = new Set<FactionId>();
    for (const st of Object.values(nextState.unitStates)) {
      if (st.destroyed) continue;
      const u = age.units.find((x) => x.id === st.unitId);
      if (u) aliveFactions.add(u.side);
    }
    if (aliveFactions.size === 1) {
      const lastFaction = Array.from(aliveFactions)[0];
      nextState = { ...nextState, winner: lastFaction };
      newEvents.push({
        id: makeId('ev'),
        round: nextRound,
        faction: lastFaction,
        kind: 'victory',
        summary: `Decisive Victory! ${lastFaction} controls the theater unopposed.`,
        timestamp: nowIso(),
      });
    }
  }

  if (newEvents.length > 0) {
    nextState = {
      ...nextState,
      events: [...nextState.events, ...newEvents].slice(-80),
    };
  }

  return nextState;
}

/**
 * Deterministic Heuristic AI Commander:
 * Runs one complete turn for `faction` — reads open rulebook AI weights, attacks favorable
 * targets in range, advances along domain-valid routes (never driving fleets inland or
 * marching infantry into open sea), or digs in when holding key ground.
 */
export function runAiFactionTurn(
  initialState: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  faction: FactionId,
  localPlans?: Record<string, LocalPlan>,
  rulebook?: WorldRulebookConfig,
  terrainPatches?: TerrainArtPatch[]
): { state: ScenarioGameState; actionsTaken: SimEvent[] } {
  const rb = activeRulebook(rulebook);
  const attackOddsThreshold =
    typeof rb.paramOverrides?.['ai.attackOddsThreshold'] === 'number'
      ? rb.paramOverrides['ai.attackOddsThreshold']
      : typeof rb.aiWeights?.attackOddsThreshold === 'number'
        ? rb.aiWeights.attackOddsThreshold
        : getParam(rb, 'ai.attackOddsThreshold');
  const artyTargetBonus =
    typeof rb.paramOverrides?.['ai.artyTargetBonus'] === 'number'
      ? rb.paramOverrides['ai.artyTargetBonus']
      : typeof rb.aiWeights?.artyFocus === 'number'
        ? rb.aiWeights.artyFocus
        : getParam(rb, 'ai.artyTargetBonus');
  const captureRadiusKm = getParam(rb, 'movement.objectiveCaptureKm');

  let state: ScenarioGameState = {
    ...initialState,
    activeFaction: faction,
  };
  const actionsTaken: SimEvent[] = [];

  const myUnits = age.units.filter((u) => {
    const st = state.unitStates[u.id];
    return u.side === faction && st && !st.destroyed;
  });

  const getEnemies = () =>
    age.units.filter((u) => {
      const st = state.unitStates[u.id];
      return !areFactionsAllied(u.side, faction) && st && !st.destroyed;
    });

  const isGoalDomainValid = (unit: MilitaryUnit, lon: number, lat: number): boolean => {
    const doc = getUnitDoctrine(unit.type, rb);
    if (doc.domain === 'air') return true;
    if (doc.domain === 'land') {
      if (unit.type === 'marine') return true;
      return isPointOnLand(lon, lat);
    }
    // Naval: must be open sea or coastal port within docking range
    if (!isPointOnLand(lon, lat)) return true;
    return (
      hasOppositeTerrainWithinKm(lon, lat, false, 25) &&
      isNearFriendlyPort(lon, lat, age, unit.side, NAVAL_DOCK_RADIUS_KM)
    );
  };

  for (const unit of myUnits) {
    const curSt = state.unitStates[unit.id];
    if (!curSt || curSt.destroyed) continue;

    // 1. Try best in-range attack first if favorable
    const pickBestTarget = () => {
      const enemies = getEnemies();
      let best: { id: string; score: number; preview: CombatPreview } | null = null;
      for (const e of enemies) {
        const prev = previewCombat(state, age, unit.id, e.id, localPlans, rb, terrainPatches);
        if (!prev || !prev.inRange) continue;
        // Prefer artillery/weakened targets & high odds weighted by open AI rulebook params
        const score = prev.oddsRatio * 2 + (e.type === 'arty' || e.type === 'rocket' ? artyTargetBonus : 0);
        if (prev.oddsRatio >= attackOddsThreshold && (!best || score > best.score)) {
          best = { id: e.id, score, preview: prev };
        }
      }
      return best;
    };

    let target = pickBestTarget();
    if (target && !curSt.hasAttacked) {
      const res = resolveCombatAction(
        state,
        scenario,
        age,
        unit.id,
        target.id,
        false,
        localPlans,
        rb,
        terrainPatches
      );
      state = res.state;
      if (res.event) actionsTaken.push(res.event);
    }

    // 2. If still has movement AP, evaluate whether holding an objective or advancing
    const afterAtkSt = state.unitStates[unit.id];
    if (!afterAtkSt || afterAtkSt.destroyed || afterAtkSt.ap <= 0.15) continue;

    const holdingMyObj = scenario.objectives.some(
      (obj) =>
        state.objectiveOwners[obj.id] === faction &&
        haversineKm([afterAtkSt.lon, afterAtkSt.lat], [obj.lon, obj.lat]) <= captureRadiusKm * 0.75
    );

    if (holdingMyObj && unit.type !== 'air' && unit.type !== 'mech' && unit.type !== 'naval') {
      const ent = entrenchUnitAction(state, age, unit.id, rb);
      state = ent.state;
      continue;
    }

    // Collect candidate domain-valid goals (unowned objectives first, then enemies), sorted by distance
    const candidates: Array<{ pt: LonLat; dist: number; priority: number }> = [];
    for (const obj of scenario.objectives) {
      const owner = state.objectiveOwners[obj.id];
      if (owner && areFactionsAllied(owner, faction)) continue;
      if (!isGoalDomainValid(unit, obj.lon, obj.lat)) continue;
      candidates.push({
        pt: [obj.lon, obj.lat],
        dist: haversineKm([afterAtkSt.lon, afterAtkSt.lat], [obj.lon, obj.lat]),
        priority: 0,
      });
    }
    const enemies = getEnemies();
    for (const e of enemies) {
      const es = state.unitStates[e.id];
      if (!es) continue;
      if (!isGoalDomainValid(unit, es.lon, es.lat)) continue;
      candidates.push({
        pt: [es.lon, es.lat],
        dist: haversineKm([afterAtkSt.lon, afterAtkSt.lat], [es.lon, es.lat]),
        priority: 1,
      });
    }
    candidates.sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.dist - b.dist));

    for (const cand of candidates.slice(0, 4)) {
      const moveRes = moveUnitAction(
        state,
        scenario,
        age,
        unit.id,
        cand.pt[0],
        cand.pt[1],
        false,
        rb,
        terrainPatches
      );
      if (!moveRes.error && moveRes.movedKm > 0) {
        state = moveRes.state;
        if (moveRes.event) actionsTaken.push(moveRes.event);
        break;
      }
    }

    // 3. Re-check attack after closing distance
    const postMoveSt = state.unitStates[unit.id];
    if (postMoveSt && !postMoveSt.destroyed && !postMoveSt.hasAttacked) {
      target = pickBestTarget();
      if (target) {
        const res = resolveCombatAction(
          state,
          scenario,
          age,
          unit.id,
          target.id,
          false,
          localPlans,
          rb,
          terrainPatches
        );
        state = res.state;
        if (res.event) actionsTaken.push(res.event);
      }
    }
  }

  if (actionsTaken.length === 0) {
    const idleEv: SimEvent = {
      id: makeId('ev'),
      round: state.roundNumber,
      faction,
      kind: 'ai_turn',
      summary: `${faction} consolidated positions and held the line.`,
      timestamp: nowIso(),
    };
    actionsTaken.push(idleEv);
    state = { ...state, events: [...state.events, idleEv].slice(-80) };
  }

  // Advance turn past AI faction
  state = endFactionTurn(state, scenario, age, localPlans, rb, terrainPatches);
  return { state, actionsTaken };
}

/**
 * Generates a concise grounded umpire summary strictly from simulation state & events.
 * Works offline (zero API key) and acts as a reliable fallback for AI Referee!
 */
export function buildDeterministicAdjudication(
  state: ScenarioGameState,
  scenario: WargameScenario,
  ordersText?: string
): string {
  const recent = state.events.slice(-6).filter((e) => e.kind === 'combat' || e.kind === 'capture');
  const scoreLine = Object.entries(state.scores)
    .map(([f, v]) => `${f}: ${v} VP`)
    .join(' · ');
  const ownedObjs = scenario.objectives.filter((o) => Boolean(state.objectiveOwners[o.id])).length;

  const parts: string[] = [];
  if (ordersText?.trim()) {
    parts.push(`Orders noted: "${ordersText.trim().slice(0, 100)}".`);
  }
  if (recent.length > 0) {
    parts.push(recent.slice(-2).map((e) => e.summary).join(' '));
  } else {
    parts.push(`Round ${state.roundNumber} standoff — units maneuvered without decisive contact.`);
  }
  parts.push(`Objectives claimed: ${ownedObjs}/${scenario.objectives.length}. Scoreboard — ${scoreLine}.`);
  return parts.join(' ');
}

/**
 * Writes the current match unit positions back into the canon AgeEra if the player
 * explicitly asks to commit the wargame result to their atlas timeline.
 */
export function buildSyncPatchFromGameState(
  state: ScenarioGameState
): Array<{ unitId: string; lon: number; lat: number; strength?: string }> {
  return Object.values(state.unitStates)
    .filter((st) => !st.destroyed)
    .map((st) => ({
      unitId: st.unitId,
      lon: st.lon,
      lat: st.lat,
      strength: `${Math.round(st.strengthK * 10) / 10}k`,
    }));
}
