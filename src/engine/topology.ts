import type { CoupledFront, FactionId, LonLat, MapNode, MilitaryUnit } from './types';

/**
 * Builds the two airtight adjacent territory polygons from a single Shared-Arc Coupled Front.
 * Both polygons share `arcPts` verbatim — moving any vertex on `arcPts` expands one side
 * while simultaneously receding the other with zero gaps or overlaps.
 */
export function buildCoupledFrontPolygons(front: CoupledFront): {
  leftPoly: LonLat[];
  rightPoly: LonLat[];
} {
  const arc = front.arcPts || [];
  const leftPoly: LonLat[] = [...arc, ...(front.leftRearPts || [])];
  const rightPoly: LonLat[] = [...arc, ...(front.rightRearPts || [])];
  return { leftPoly, rightPoly };
}

/** Standard ray-casting point-in-polygon check in lon/lat space */
export function pointInPolygon(pt: LonLat, poly: LonLat[]): boolean {
  if (!poly || poly.length < 3) return false;
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Approximate spherical polygon area in km² (good for regional comparison) */
export function polygonAreaKm2(poly: LonLat[]): number {
  if (!poly || poly.length < 3) return 0;
  let avgLat = 0;
  for (const [, lat] of poly) avgLat += lat;
  avgLat /= poly.length;
  const kx = 111.32 * Math.cos((avgLat * Math.PI) / 180);
  const ky = 111.32;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * kx * (y2 * ky) - x2 * kx * (y1 * ky);
  }
  return Math.abs(sum) * 0.5;
}

export interface CoupledFrontAnalysis {
  leftAreaKm2: number;
  rightAreaKm2: number;
  leftNodes: MapNode[];
  rightNodes: MapNode[];
  leftUnits: MilitaryUnit[];
  rightUnits: MilitaryUnit[];
}

export function analyzeCoupledFront(
  front: CoupledFront,
  nodes: MapNode[],
  units: MilitaryUnit[]
): CoupledFrontAnalysis {
  const { leftPoly, rightPoly } = buildCoupledFrontPolygons(front);
  const leftNodes: MapNode[] = [];
  const rightNodes: MapNode[] = [];
  const leftUnits: MilitaryUnit[] = [];
  const rightUnits: MilitaryUnit[] = [];

  for (const n of nodes) {
    const pt: LonLat = [n.lon, n.lat];
    if (pointInPolygon(pt, leftPoly)) leftNodes.push(n);
    else if (pointInPolygon(pt, rightPoly)) rightNodes.push(n);
  }
  for (const u of units) {
    const pt: LonLat = [u.lon, u.lat];
    if (pointInPolygon(pt, leftPoly)) leftUnits.push(u);
    else if (pointInPolygon(pt, rightPoly)) rightUnits.push(u);
  }

  return {
    leftAreaKm2: Math.round(polygonAreaKm2(leftPoly)),
    rightAreaKm2: Math.round(polygonAreaKm2(rightPoly)),
    leftNodes,
    rightNodes,
    leftUnits,
    rightUnits,
  };
}

/**
 * Creates a clean Coupled Front centered around a clicked/drawn arc by automatically
 * projecting rear polygons on both left and right flanks so the user can immediately push/pull it.
 */
export function buildCoupledFrontFromArc(opts: {
  id: string;
  name: string;
  leftLabel: string;
  leftSide: FactionId;
  rightLabel: string;
  rightSide: FactionId;
  arcPts: LonLat[];
  depthDeg?: number;
}): CoupledFront {
  const pts = opts.arcPts.length >= 2 ? opts.arcPts : [
    [25.8, 41.9] as LonLat,
    [26.2, 41.3] as LonLat,
    [26.5, 40.7] as LonLat,
  ];
  const depth = opts.depthDeg ?? 1.4;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last[0] - first[0];
  const dy = last[1] - first[1];
  const len = Math.hypot(dx, dy) || 1;
  // Unit perpendicular vector
  const nx = -dy / len;
  const ny = dx / len;

  const leftRearPts: LonLat[] = [
    [last[0] - nx * depth, last[1] - ny * depth],
    [first[0] - nx * depth, first[1] - ny * depth],
  ];
  const rightRearPts: LonLat[] = [
    [last[0] + nx * depth, last[1] + ny * depth],
    [first[0] + nx * depth, first[1] + ny * depth],
  ];

  return {
    id: opts.id,
    name: opts.name,
    leftLabel: opts.leftLabel,
    leftSide: opts.leftSide,
    rightLabel: opts.rightLabel,
    rightSide: opts.rightSide,
    arcPts: pts,
    leftRearPts,
    rightRearPts,
    reviewStatus: 'canon',
    notes: 'Shared-arc coupled front — drag any vertex on the center line to push one side forward and pull the opposing sector back simultaneously.',
  };
}
