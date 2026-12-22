import { areFactionsAllied } from '../data/seedWorld';
import { haversineKm, makeId } from '../utils/geo';
import { analyzeSupplyNetwork, resolveUnitFieldSupply } from './graph';
import { clampLonLat } from './invariants';
import { parseNumericStrength } from './math';
import { buildScenarioAgeSlice } from './scenarios';
import type {
  AgeEra,
  FactionId,
  LonLat,
  MilitaryUnit,
  ScenarioGameState,
  ScenarioPlayMode,
  SimEvent,
  SimUnitState,
  UnitType,
  WargameScenario,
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
 * Single Source of Truth for unit movement, range, and combat doctrine.
 * Tuned for operational/theater scale (100–600 km scenario windows).
 */
export const UNIT_DOCTRINE: Record<UnitType, UnitDoctrineStats> = {
  inf: { moveKm: 75, attackRangeKm: 48, attackFactor: 1.0, defenseFactor: 1.2, domain: 'land', label: 'Infantry' },
  mech: { moveKm: 135, attackRangeKm: 55, attackFactor: 1.35, defenseFactor: 1.15, domain: 'land', label: 'Mechanized' },
  arty: { moveKm: 60, attackRangeKm: 120, attackFactor: 1.15, defenseFactor: 0.75, domain: 'land', label: 'Artillery' },
  rocket: { moveKm: 65, attackRangeKm: 170, attackFactor: 1.25, defenseFactor: 0.65, domain: 'land', label: 'Rocket / SSM' },
  hq: { moveKm: 90, attackRangeKm: 35, attackFactor: 0.45, defenseFactor: 0.9, domain: 'land', label: 'HQ' },
  garrison: { moveKm: 28, attackRangeKm: 55, attackFactor: 0.7, defenseFactor: 1.55, domain: 'land', label: 'Garrison' },
  marine: { moveKm: 105, attackRangeKm: 55, attackFactor: 1.2, defenseFactor: 1.05, domain: 'land', label: 'Marine' },
  air: { moveKm: 360, attackRangeKm: 260, attackFactor: 1.45, defenseFactor: 0.7, domain: 'air', label: 'Air Wing' },
  naval: { moveKm: 220, attackRangeKm: 155, attackFactor: 1.3, defenseFactor: 1.2, domain: 'naval', label: 'Naval Group' },
  tribe: { moveKm: 95, attackRangeKm: 32, attackFactor: 0.65, defenseFactor: 1.15, domain: 'land', label: 'Local Tribe' },
  guerrilla: { moveKm: 85, attackRangeKm: 38, attackFactor: 0.85, defenseFactor: 1.35, domain: 'land', label: 'Guerrilla Band' },
  pirate: { moveKm: 190, attackRangeKm: 75, attackFactor: 0.75, defenseFactor: 0.7, domain: 'naval', label: 'Corsairs / Pirates' },
  gang: { moveKm: 65, attackRangeKm: 26, attackFactor: 0.55, defenseFactor: 0.9, domain: 'land', label: 'Local Gang' },
};

export const OBJECTIVE_CAPTURE_KM = 68;
export const FORT_DEFENSE_RADIUS_KM = 55;
export const SUPPORT_BONUS_CAP = 0.45;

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

export function getUnitDoctrine(type: UnitType): UnitDoctrineStats {
  return UNIT_DOCTRINE[type] || UNIT_DOCTRINE.inf;
}

/**
 * Returns remaining movement allowance in km based on AP, morale, and supply status.
 */
export function getUnitMoveRangeKm(unit: MilitaryUnit, sim: SimUnitState): number {
  if (sim.destroyed || sim.ap <= 0.02) return 0;
  const doc = getUnitDoctrine(unit.type);
  const supplyMul = sim.supplied ? 1.0 : 0.62;
  const moraleMul = 0.65 + (Math.max(0, Math.min(100, sim.morale)) / 100) * 0.35;
  return Math.round(doc.moveKm * sim.ap * supplyMul * moraleMul);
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
    const sup = resolveUnitFieldSupply(age, u, supplySummary);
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
  age: AgeEra
): { state: ScenarioGameState; events: SimEvent[] } {
  const unitMap = new Map(age.units.map((u) => [u.id, u]));
  const nextOwners = { ...state.objectiveOwners };
  const events: SimEvent[] = [];

  for (const obj of scenario.objectives) {
    let closestDist = OBJECTIVE_CAPTURE_KM;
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

/**
 * Refreshes supply status for every unit in the match using multi-hop graph edges +
 * spatial proximity to depots/bases/major cities.
 */
export function recomputeMatchSupply(
  state: ScenarioGameState,
  age: AgeEra
): ScenarioGameState {
  const effAge = buildEffectiveAge(age, state);
  const graphSummary = analyzeSupplyNetwork(effAge);
  const unitMap = new Map(effAge.units.map((u) => [u.id, u]));
  const nextStates: Record<string, SimUnitState> = { ...state.unitStates };

  for (const [uid, st] of Object.entries(state.unitStates)) {
    if (st.destroyed) continue;
    const u = unitMap.get(uid);
    if (!u) continue;
    const sup = resolveUnitFieldSupply(effAge, u, graphSummary);
    nextStates[uid] = {
      ...st,
      supplied: sup.supplied,
      supplySource: sup.sourceLabel,
    };
  }

  return { ...state, unitStates: nextStates };
}

/**
 * Clamps and applies a unit movement action respecting remaining AP/range invariants.
 */
export function moveUnitAction(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  unitId: string,
  targetLon: number,
  targetLat: number,
  enforceTurnOwner = true
): { state: ScenarioGameState; movedKm: number; clamped: boolean; error?: string; event?: SimEvent } {
  const unit = age.units.find((u) => u.id === unitId);
  const st = state.unitStates[unitId];
  if (!unit || !st || st.destroyed) {
    return { state, movedKm: 0, clamped: false, error: 'Unit not active in scenario.' };
  }
  if (enforceTurnOwner && state.mode !== 'gm' && unit.side !== state.activeFaction) {
    return { state, movedKm: 0, clamped: false, error: `It is ${state.activeFaction}'s turn.` };
  }
  const maxKm = getUnitMoveRangeKm(unit, st);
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

  const doc = getUnitDoctrine(unit.type);
  const baseCap = Math.max(1, doc.moveKm * (st.supplied ? 1 : 0.62));
  const usedFraction = Math.min(st.ap, actualKm / baseCap);
  const nextAp = Math.max(0, Number((st.ap - usedFraction).toFixed(2)));

  const ev: SimEvent = {
    id: makeId('ev'),
    round: state.roundNumber,
    faction: unit.side,
    kind: 'move',
    summary: `${unit.label} moved ${Math.round(actualKm)} km${clamped ? ' (max range)' : ''}.`,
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

  nextState = captureObjectives(nextState, scenario, age).state;
  return { state: nextState, movedKm: Math.round(actualKm), clamped, event: ev };
}

/**
 * Dig in / entrench action — trades remaining AP for +25% defense & slight morale boost.
 */
export function entrenchUnitAction(
  state: ScenarioGameState,
  age: AgeEra,
  unitId: string
): { state: ScenarioGameState; error?: string } {
  const unit = age.units.find((u) => u.id === unitId);
  const st = state.unitStates[unitId];
  if (!unit || !st || st.destroyed) return { state, error: 'Unit not active.' };
  if (state.mode !== 'gm' && unit.side !== state.activeFaction) {
    return { state, error: `It is ${state.activeFaction}'s turn.` };
  }
  const ev: SimEvent = {
    id: makeId('ev'),
    round: state.roundNumber,
    faction: unit.side,
    kind: 'entrench',
    summary: `${unit.label} entrenched in defensive positions (+25% defense).`,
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
}

/**
 * Pure combat odds preview (zero mutation, zero RNG) — great for UI confirmation!
 */
export function previewCombat(
  state: ScenarioGameState,
  age: AgeEra,
  attackerId: string,
  defenderId: string
): CombatPreview | null {
  const attU = age.units.find((u) => u.id === attackerId);
  const defU = age.units.find((u) => u.id === defenderId);
  const attS = state.unitStates[attackerId];
  const defS = state.unitStates[defenderId];
  if (!attU || !defU || !attS || !defS || attS.destroyed || defS.destroyed) return null;

  const docA = getUnitDoctrine(attU.type);
  const docD = getUnitDoctrine(defU.type);
  const distKm = Math.round(haversineKm([attS.lon, attS.lat], [defS.lon, defS.lat]));
  const inRange = distKm <= docA.attackRangeKm;

  // Check nearby friendly artillery/air support for attacker
  let supportBonus = 0;
  let supportCount = 0;
  for (const [uid, st] of Object.entries(state.unitStates)) {
    if (uid === attackerId || st.destroyed) continue;
    const u = age.units.find((x) => x.id === uid);
    if (!u || u.side !== attU.side) continue;
    const dDoc = getUnitDoctrine(u.type);
    const d = haversineKm([st.lon, st.lat], [defS.lon, defS.lat]);
    if ((u.type === 'arty' || u.type === 'rocket' || u.type === 'air') && d <= dDoc.attackRangeKm) {
      supportCount++;
      supportBonus += 0.15;
    } else if (d <= 60) {
      supportCount++;
      supportBonus += 0.08;
    }
  }
  supportBonus = Math.min(SUPPORT_BONUS_CAP, supportBonus);

  // Check if defender is near a friendly fort/base
  const defenderFortified =
    defS.entrenched ||
    age.nodes.some(
      (n) =>
        (n.category === 'fort' || n.category === 'base') &&
        (!n.faction || n.faction === defU.side) &&
        haversineKm([defS.lon, defS.lat], [n.lon, n.lat]) <= FORT_DEFENSE_RADIUS_KM
    );

  const attSupMul = attS.supplied ? 1.0 : 0.7;
  const defSupMul = defS.supplied ? 1.0 : 0.72;
  const attMoraleMul = 0.6 + (attS.morale / 100) * 0.4;
  const defMoraleMul = 0.6 + (defS.morale / 100) * 0.4;
  const fortMul = defenderFortified ? 1.28 : 1.0;

  const attackerPower = attS.strengthK * docA.attackFactor * attSupMul * attMoraleMul * (1 + supportBonus);
  const defenderPower = defS.strengthK * docD.defenseFactor * defSupMul * defMoraleMul * fortMul;
  const oddsRatio = Number((attackerPower / Math.max(0.5, defenderPower)).toFixed(2));

  // Ranged bombardment (arty/rocket/air) takes minimal return fire
  const isRanged =
    (attU.type === 'arty' || attU.type === 'rocket' || attU.type === 'air') && distKm > 62;
  const exchangeFactor = isRanged ? 0.18 : 1.0;

  const expectedDefenderLossK = Number(
    Math.min(defS.strengthK, Math.max(0.5, attackerPower * 0.24)).toFixed(1)
  );
  const expectedAttackerLossK = Number(
    Math.min(attS.strengthK * 0.85, Math.max(0.2, defenderPower * 0.19 * exchangeFactor)).toFixed(1)
  );

  const verdict =
    oddsRatio >= 2.0
      ? 'Decisive Advantage'
      : oddsRatio >= 1.35
        ? 'Favorable Attack'
        : oddsRatio >= 0.85
          ? 'Contested Exchange'
          : 'Risky Assault';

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
  };
}

/**
 * Resolves a deterministic combat engagement between two opposing units.
 */
export function resolveCombatAction(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  attackerId: string,
  defenderId: string,
  enforceTurnOwner = true
): { state: ScenarioGameState; error?: string; event?: SimEvent } {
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

  const preview = previewCombat(state, age, attackerId, defenderId);
  if (!preview || !preview.inRange) {
    const maxR = getUnitDoctrine(attU.type).attackRangeKm;
    return {
      state,
      error: `${defU.label} is out of range (${preview?.distanceKm ?? '?'} km > ${maxR} km).`,
    };
  }

  const r1 = nextRand(state.seed);
  const r2 = nextRand(r1.nextSeed);
  const defVariance = 0.85 + r1.value * 0.3; // 0.85..1.15
  const attVariance = 0.85 + r2.value * 0.3;

  const defLoss = Math.min(defS.strengthK, Math.max(0.5, Number((preview.expectedDefenderLossK * defVariance).toFixed(1))));
  const attLoss = Math.min(attS.strengthK - 0.5, Math.max(0, Number((preview.expectedAttackerLossK * attVariance).toFixed(1))));

  const newDefStr = Number(Math.max(0, defS.strengthK - defLoss).toFixed(1));
  const newAttStr = Number(Math.max(0.5, attS.strengthK - attLoss).toFixed(1));
  const defDestroyed = newDefStr <= 0.3;

  const nextScores = { ...state.scores };
  if (defDestroyed) {
    nextScores[attU.side] = (nextScores[attU.side] || 0) + 2;
  }

  const ev: SimEvent = {
    id: makeId('ev'),
    round: state.roundNumber,
    faction: attU.side,
    kind: 'combat',
    summary: defDestroyed
      ? `${attU.label} shattered ${defU.label}! (-${attLoss}k vs -${defLoss}k, ${preview.oddsRatio}:1)`
      : `${attU.label} engaged ${defU.label}: ${defU.label} -${defLoss}k, ${attU.label} -${attLoss}k (${preview.oddsRatio}:1${preview.defenderFortified ? ', fortified' : ''}).`,
    from: [attS.lon, attS.lat],
    to: [defS.lon, defS.lat],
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
        strengthK: newDefStr,
        destroyed: defDestroyed,
        morale: defDestroyed ? 0 : Math.max(15, defS.morale - (defLoss > 2 ? 12 : 6)),
      },
    },
    events: [...state.events, ev].slice(-80),
  };

  if (defDestroyed) {
    nextState = captureObjectives(nextState, scenario, age).state;
  }

  return { state: nextState, event: ev };
}

/**
 * Ends the active faction's turn, cycles to the next faction, and handles round-end
 * supply checks, AP refresh, objective Victory Points, and winner detection.
 */
export function endFactionTurn(
  state: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra
): ScenarioGameState {
  if (state.winner) return state;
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
    nextState = captureObjectives(nextState, scenario, age).state;
    nextState = recomputeMatchSupply(nextState, age);

    // Award Victory Points for held objectives
    const nextScores = { ...nextState.scores };
    for (const obj of scenario.objectives) {
      const owner = nextState.objectiveOwners[obj.id];
      if (owner) nextScores[owner] = (nextScores[owner] || 0) + 1;
    }
    nextState = { ...nextState, scores: nextScores };

    // Refresh AP & subtle morale recovery for all living units
    const refreshed: Record<string, SimUnitState> = {};
    for (const [uid, st] of Object.entries(nextState.unitStates)) {
      if (st.destroyed) {
        refreshed[uid] = st;
        continue;
      }
      const moraleDelta = st.supplied ? 4 : -6;
      const regen = st.supplied ? 0.35 : 0;
      refreshed[uid] = {
        ...st,
        ap: st.maxAp,
        hasAttacked: false,
        morale: Math.max(20, Math.min(100, st.morale + moraleDelta)),
        strengthK: Math.min(st.maxStrengthK, Number((st.strengthK + regen).toFixed(1))),
      };
    }
    nextState = { ...nextState, unitStates: refreshed };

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
 * Runs one complete turn for `faction` — attacks favorable targets in range,
 * advances toward unowned/enemy objectives, or digs in when holding key ground.
 */
export function runAiFactionTurn(
  initialState: ScenarioGameState,
  scenario: WargameScenario,
  age: AgeEra,
  faction: FactionId
): { state: ScenarioGameState; actionsTaken: SimEvent[] } {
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

  for (const unit of myUnits) {
    const curSt = state.unitStates[unit.id];
    if (!curSt || curSt.destroyed) continue;

    // 1. Try best in-range attack first if favorable
    const pickBestTarget = () => {
      const enemies = getEnemies();
      let best: { id: string; score: number; preview: CombatPreview } | null = null;
      for (const e of enemies) {
        const prev = previewCombat(state, age, unit.id, e.id);
        if (!prev || !prev.inRange) continue;
        // Slightly prefer artillery/weakened targets & high odds
        const score = prev.oddsRatio * 2 + (e.type === 'arty' || e.type === 'rocket' ? 0.6 : 0);
        if (prev.oddsRatio >= 0.9 && (!best || score > best.score)) {
          best = { id: e.id, score, preview: prev };
        }
      }
      return best;
    };

    let target = pickBestTarget();
    if (target && !curSt.hasAttacked) {
      const res = resolveCombatAction(state, scenario, age, unit.id, target.id, false);
      state = res.state;
      if (res.event) actionsTaken.push(res.event);
    }

    // 2. If still has movement AP, evaluate whether holding an objective or advancing
    const afterAtkSt = state.unitStates[unit.id];
    if (!afterAtkSt || afterAtkSt.destroyed || afterAtkSt.ap <= 0.15) continue;

    const holdingMyObj = scenario.objectives.some(
      (obj) =>
        state.objectiveOwners[obj.id] === faction &&
        haversineKm([afterAtkSt.lon, afterAtkSt.lat], [obj.lon, obj.lat]) <= OBJECTIVE_CAPTURE_KM * 0.75
    );

    if (holdingMyObj && unit.type !== 'air' && unit.type !== 'mech') {
      const ent = entrenchUnitAction(state, age, unit.id);
      state = ent.state;
      continue;
    }

    // Pick highest-value objective not yet owned by faction, else closest enemy
    let goal: LonLat | null = null;
    let bestGoalScore = Infinity;
    for (const obj of scenario.objectives) {
      const owner = state.objectiveOwners[obj.id];
      if (owner && areFactionsAllied(owner, faction)) continue;
      const d = haversineKm([afterAtkSt.lon, afterAtkSt.lat], [obj.lon, obj.lat]);
      if (d < bestGoalScore) {
        bestGoalScore = d;
        goal = [obj.lon, obj.lat];
      }
    }
    if (!goal) {
      const enemies = getEnemies();
      for (const e of enemies) {
        const es = state.unitStates[e.id];
        if (!es) continue;
        const d = haversineKm([afterAtkSt.lon, afterAtkSt.lat], [es.lon, es.lat]);
        if (d < bestGoalScore) {
          bestGoalScore = d;
          goal = [es.lon, es.lat];
        }
      }
    }

    if (goal) {
      const moveRes = moveUnitAction(state, scenario, age, unit.id, goal[0], goal[1], false);
      state = moveRes.state;
      if (moveRes.event) actionsTaken.push(moveRes.event);
    }

    // 3. Re-check attack after closing distance
    const postMoveSt = state.unitStates[unit.id];
    if (postMoveSt && !postMoveSt.destroyed && !postMoveSt.hasAttacked) {
      target = pickBestTarget();
      if (target) {
        const res = resolveCombatAction(state, scenario, age, unit.id, target.id, false);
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
  state = endFactionTurn(state, scenario, age);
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
