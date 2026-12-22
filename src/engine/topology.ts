import { pointInPolygon as geoPointInPolygon } from '../utils/geo';
import type { CoupledFront, FactionId, LonLat, MapNode, MilitaryUnit } from './types';

/**
 * Signed planar area helper (in lon/lat degrees) used to guarantee consistent winding.
 */
function signedArea(poly: LonLat[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

/**
 * Ensures rear boundary points connect cleanly from arc end -> arc start so the
 * polygon never self-intersects into a bowtie.
 */
function orientRearToArc(arc: LonLat[], rear: LonLat[]): LonLat[] {
  if (arc.length < 2 || rear.length < 2) return rear;
  const arcEnd = arc[arc.length - 1];
  const dFirst = Math.hypot(rear[0][0] - arcEnd[0], rear[0][1] - arcEnd[1]);
  const dLast = Math.hypot(rear[rear.length - 1][0] - arcEnd[0], rear[rear.length - 1][1] - arcEnd[1]);
  return dLast < dFirst ? [...rear].reverse() : rear;
}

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
  const leftRear = orientRearToArc(arc, front.leftRearPts || []);
  const rightRear = orientRearToArc(arc, front.rightRearPts || []);
  const leftPoly: LonLat[] = [...arc, ...leftRear];
  const rightPoly: LonLat[] = [...arc, ...rightRear];
  // Guarantee outward winding consistency (left CCW, right CW) when possible
  if (leftPoly.length >= 3 && signedArea(leftPoly) < 0) {
    leftPoly.reverse();
  }
  if (rightPoly.length >= 3 && signedArea(rightPoly) > 0) {
    rightPoly.reverse();
  }
  return { leftPoly, rightPoly };
}

/** Standard ray-casting point-in-polygon check in lon/lat space (delegates to shared util). */
export function pointInPolygon(pt: LonLat, poly: LonLat[]): boolean {
  if (!poly || poly.length < 3) return false;
  return geoPointInPolygon(pt[0], pt[1], poly);
}

/** Segment-segment intersection test for accurate bounding-box clipping. */
function orientation(a: LonLat, b: LonLat, c: LonLat): number {
  const v = (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]);
  if (Math.abs(v) < 1e-12) return 0;
  return v > 0 ? 1 : 2;
}

function onSegment(a: LonLat, b: LonLat, c: LonLat): boolean {
  return (
    b[0] <= Math.max(a[0], c[0]) + 1e-12 &&
    b[0] >= Math.min(a[0], c[0]) - 1e-12 &&
    b[1] <= Math.max(a[1], c[1]) + 1e-12 &&
    b[1] >= Math.min(a[1], c[1]) - 1e-12
  );
}

export function segmentsIntersect(a1: LonLat, a2: LonLat, b1: LonLat, b2: LonLat): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a1, b1, a2)) return true;
  if (o2 === 0 && onSegment(a1, b2, a2)) return true;
  if (o3 === 0 && onSegment(b1, a1, b2)) return true;
  if (o4 === 0 && onSegment(b1, a2, b2)) return true;
  return false;
}

/**
 * Exact polyline vs axis-aligned bounding box intersection.
 * Unlike vertex-only checks, this catches long supply/front/border segments that pass
 * straight through a scenario window without placing a vertex inside it.
 */
export function polylineIntersectsBounds(
  pts: LonLat[],
  bounds: [number, number, number, number]
): boolean {
  if (!pts || pts.length === 0) return false;
  const [minLon, minLat, maxLon, maxLat] = bounds;
  const inBox = ([x, y]: LonLat) => x >= minLon && x <= maxLon && y >= minLat && y <= maxLat;
  if (pts.some(inBox)) return true;
  if (pts.length < 2) return false;

  const tl: LonLat = [minLon, maxLat];
  const tr: LonLat = [maxLon, maxLat];
  const br: LonLat = [maxLon, minLat];
  const bl: LonLat = [minLon, minLat];
  const edges: [LonLat, LonLat][] = [
    [tl, tr],
    [tr, br],
    [br, bl],
    [bl, tl],
  ];

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    // Quick bbox reject
    if (
      Math.max(a[0], b[0]) < minLon ||
      Math.min(a[0], b[0]) > maxLon ||
      Math.max(a[1], b[1]) < minLat ||
      Math.min(a[1], b[1]) > maxLat
    ) {
      continue;
    }
    for (const [e1, e2] of edges) {
      if (segmentsIntersect(a, b, e1, e2)) return true;
    }
  }
  return false;
}

/** Approximate spherical polygon area in km² (uses per-segment latitude cosine weighting). */
export function polygonAreaKm2(poly: LonLat[]): number {
  if (!poly || poly.length < 3) return 0;
  const ky = 111.32;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const segCos = Math.cos((((y1 + y2) * 0.5) * Math.PI) / 180);
    const kx = 111.32 * Math.max(0.1, segCos);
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
  const pts =
    opts.arcPts.length >= 2
      ? opts.arcPts
      : [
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
    notes:
      'Shared-arc coupled front — drag any vertex on the center line to push one side forward and pull the opposing sector back simultaneously.',
  };
}
