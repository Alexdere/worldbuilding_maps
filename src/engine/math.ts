import type {
  AgeEra,
  AgeGrowthConfig,
  EntityGroup,
  MapNode,
  MilitaryUnit,
} from './types';

export const DEFAULT_GROWTH_CONFIG: AgeGrowthConfig = {
  anchorYear: 124,
  annualRatePct: 0.9,
  baseMultiplier: 1.0,
  secondaryMultiplier: 1.0,
  secondaryLabel: 'Baseline Conditions',
};

/**
 * Computes the combined Age scaling factor from:
 * - Compound annual growth over (ageYear - anchorYear)
 * - Base multiplier
 * - Secondary modifier (e.g., war attrition 0.80, industrial boom 1.35)
 */
export function computeAgeGrowthFactor(
  ageYear: number,
  growth: AgeGrowthConfig,
  entityAnchorYear?: number
): {
  yearsDelta: number;
  timeFactor: number;
  combinedFactor: number;
} {
  const anchor = entityAnchorYear ?? growth.anchorYear ?? 124;
  const yearsDelta = ageYear - anchor;
  const r = (growth.annualRatePct || 0) / 100;
  // Clamp extreme negative/positive time exponents so math stays sane
  const timeFactor = Math.max(0.05, Math.min(50, Math.pow(1 + r, yearsDelta)));
  const baseMul = Math.max(0.05, growth.baseMultiplier || 1);
  const secMul = Math.max(0.05, growth.secondaryMultiplier || 1);
  const combinedFactor = timeFactor * baseMul * secMul;
  return { yearsDelta, timeFactor, combinedFactor };
}

export interface ComputedNodeMetrics {
  effectivePop: number | null; // in thousands
  effectiveOutput: number | null;
  isPopOverridden: boolean;
  isOutputOverridden: boolean;
  combinedFactor: number;
  yearsDelta: number;
}

export function computeNodeMetrics(
  node: MapNode,
  ageYear: number,
  growth: AgeGrowthConfig
): ComputedNodeMetrics {
  const { yearsDelta, combinedFactor } = computeAgeGrowthFactor(
    ageYear,
    growth,
    node.anchorYear
  );
  const localMod = Math.max(0.05, node.localMod ?? 1);
  const totalFactor = combinedFactor * localMod;

  const isPopOverridden =
    node.popOverride !== undefined && node.popOverride !== null && !Number.isNaN(node.popOverride);
  const isOutputOverridden =
    node.outputOverride !== undefined &&
    node.outputOverride !== null &&
    !Number.isNaN(node.outputOverride);

  const effectivePop = isPopOverridden
    ? Math.max(0, Math.round(node.popOverride!))
    : node.basePop !== undefined && node.basePop > 0
      ? Math.max(1, Math.round(node.basePop * totalFactor))
      : null;

  const effectiveOutput = isOutputOverridden
    ? Math.max(0, Math.round(node.outputOverride!))
    : node.baseOutput !== undefined && node.baseOutput > 0
      ? Math.max(1, Math.round(node.baseOutput * totalFactor))
      : null;

  return {
    effectivePop,
    effectiveOutput,
    isPopOverridden,
    isOutputOverridden,
    combinedFactor: totalFactor,
    yearsDelta,
  };
}

export function formatPopulationK(popThousands: number | null): string {
  if (popThousands === null || popThousands === undefined) return '—';
  if (popThousands >= 1000) {
    return `${(popThousands / 1000).toFixed(2)}M`;
  }
  return `${Math.round(popThousands).toLocaleString()}k`;
}

export function parseNumericStrength(u: MilitaryUnit): number {
  if (typeof u.numericStrength === 'number' && !Number.isNaN(u.numericStrength)) {
    return u.numericStrength;
  }
  const raw = (u.strength || '').trim();
  if (!raw) return 10;

  // Prefer explicit personnel counts with k/m suffixes anywhere in the label (e.g. "HQ · 155k theatre" or "12.5k")
  const kmMatch = raw.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(k|m)\b/i);
  if (kmMatch) {
    const val = parseFloat(kmMatch[1].replace(/,/g, ''));
    const suffix = kmMatch[2].toLowerCase();
    return suffix === 'm' ? val * 1000 : val;
  }

  // Naval/air hull tallies (e.g., "3 CV · 4 CA · 12 DD" or "45 fast hulls" or "6-10 fast craft")
  if (/\b(cv|bb|ca|cl|dd|ss|ff|corvette|hull|hulls|craft|ship|ships|vessel|vessels|sub|subs|sqn|wing|wings|airframe|plane|planes)\b/i.test(raw)) {
    const hullNums = Array.from(raw.matchAll(/(\d+(?:\.\d+)?)\s*(?:[–-]\s*(\d+(?:\.\d+)?))?\s*(cv|bb|ca|cl|dd|ss|ff|hull|hulls|craft|ship|ships|vessel|vessels|sub|subs|plane|planes|airframe)?/gi));
    let score = 0;
    for (const m of hullNums) {
      const n = m[2] ? (parseFloat(m[1]) + parseFloat(m[2])) / 2 : parseFloat(m[1]);
      const cls = (m[3] || '').toLowerCase();
      if (cls === 'cv' || cls === 'bb') score += n * 2.4;
      else if (cls === 'ca' || cls === 'cl') score += n * 1.1;
      else if (cls === 'dd' || cls === 'ss' || cls === 'ff' || cls === 'sub' || cls === 'subs') score += n * 0.45;
      else if (cls === 'plane' || cls === 'planes' || cls === 'airframe') score += n * 0.06;
      else score += n * 0.25;
    }
    if (score > 0) return Math.max(0.5, Number(score.toFixed(1)));
  }

  // Comma-formatted or range personnel numbers (e.g. "8,500", "600–1,500", "14,500 fighters")
  const numMatch = raw.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?))?/);
  if (!numMatch) return 10; // default nominal 10k division equivalent
  const a = parseFloat(numMatch[1].replace(/,/g, ''));
  const b = numMatch[2] ? parseFloat(numMatch[2].replace(/,/g, '')) : a;
  const val = (a + b) / 2;
  return val >= 200 ? Number((val / 1000).toFixed(2)) : val;
}

export interface GroupSummary {
  centroid: [number, number] | null;
  unitCount: number;
  nodeCount: number;
  totalStrengthK: number;
  totalPopK: number;
  memberCoords: [number, number][];
}

export function computeGroupSummary(group: EntityGroup, age: AgeEra): GroupSummary {
  const unitMap = new Map(age.units.map((u) => [u.id, u]));
  const nodeMap = new Map(age.nodes.map((n) => [n.id, n]));

  const coords: [number, number][] = [];
  let unitCount = 0;
  let nodeCount = 0;
  let totalStrengthK = 0;
  let totalPopK = 0;

  for (const ref of group.members) {
    if (ref.kind === 'unit') {
      const u = unitMap.get(ref.id);
      if (u) {
        unitCount++;
        coords.push([u.lon, u.lat]);
        totalStrengthK += parseNumericStrength(u);
      }
    } else {
      const n = nodeMap.get(ref.id);
      if (n) {
        nodeCount++;
        coords.push([n.lon, n.lat]);
        const m = computeNodeMetrics(n, age.meta.year, age.growth);
        if (m.effectivePop) totalPopK += m.effectivePop;
      }
    }
  }

  let centroid: [number, number] | null = null;
  if (coords.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of coords) {
      sx += x;
      sy += y;
    }
    centroid = [sx / coords.length, sy / coords.length];
  }

  return {
    centroid,
    unitCount,
    nodeCount,
    totalStrengthK: Math.round(totalStrengthK * 10) / 10,
    totalPopK: Math.round(totalPopK),
    memberCoords: coords,
  };
}

/**
 * Projects an AgeEra at its active short-range Turn index (0 = baseline, 1..N = cumulative deltas).
 * Keeping turn deltas lightweight avoids cloning the entire world every single turn.
 */
export function projectAgeAtTurn(age: AgeEra): AgeEra {
  const idx = Math.max(0, Math.min(age.activeTurnIndex || 0, (age.turns || []).length));
  if (idx === 0) return age;

  const unitPos: Record<string, [number, number]> = {};
  const unitStr: Record<string, string> = {};
  const linePts: Record<string, [number, number][]> = {};
  const frontArcs: Record<string, [number, number][]> = {};

  for (let i = 0; i < idx; i++) {
    const t = age.turns[i];
    if (!t) continue;
    Object.assign(unitPos, t.unitPositions || {});
    Object.assign(unitStr, t.unitStrengths || {});
    Object.assign(linePts, t.linePts || {});
    Object.assign(frontArcs, t.coupledFrontArcs || {});
  }

  const activeTurn = age.turns[idx - 1];

  return {
    ...age,
    meta: activeTurn
      ? {
          ...age.meta,
          turnLabel: `${age.name} · ${activeTurn.label}`,
          season: activeTurn.seasonLabel || age.meta.season,
        }
      : age.meta,
    units: age.units.map((u) => {
      const p = unitPos[u.id];
      const s = unitStr[u.id];
      if (!p && s === undefined) return u;
      return {
        ...u,
        lon: p ? p[0] : u.lon,
        lat: p ? p[1] : u.lat,
        strength: s !== undefined ? s : u.strength,
      };
    }),
    lines: age.lines.map((l) => (linePts[l.id] ? { ...l, pts: linePts[l.id] } : l)),
    coupledFronts: (age.coupledFronts || []).map((cf) =>
      frontArcs[cf.id] ? { ...cf, arcPts: frontArcs[cf.id] } : cf
    ),
  };
}
