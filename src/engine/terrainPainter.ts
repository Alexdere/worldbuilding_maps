import geography from '../data/geography.json';
import { distToSegmentSq, lonLatToXY, makeId, pointInPolygon } from '../utils/geo';
import { isDarkMapStyle } from './mapRenderer';
import type { LonLat, MapStyleId, TerrainArtPatch, TerrainGroundKind } from './types';

export type TerrainBrushKind = TerrainGroundKind | 'raise' | 'lower' | 'clear';

export const TERRAIN_GROUND_META: Record<
  TerrainGroundKind,
  { label: string; shortLabel: string; color: string; darkColor: string; desc: string }
> = {
  water: {
    label: 'Water / Sea',
    shortLabel: 'Water',
    color: '#4e839b',
    darkColor: '#366580',
    desc: 'Open sea, straits, lakes, and coastal estuaries.',
  },
  plain: {
    label: 'Open Plain',
    shortLabel: 'Plain',
    color: '#cbbd92',
    darkColor: '#5c5a48',
    desc: 'Lowland grassland, steppes, and open maneuvering ground.',
  },
  farmland: {
    label: 'Farmland',
    shortLabel: 'Farm',
    color: '#c9a959',
    darkColor: '#8d7942',
    desc: 'Cultivated river valleys, terraced fields, and grain basins.',
  },
  forest: {
    label: 'Woodland',
    shortLabel: 'Forest',
    color: '#4d7651',
    darkColor: '#3a5d43',
    desc: 'Dense pine, oak, and mixed temperate timber cover.',
  },
  hills: {
    label: 'Rolling Hills',
    shortLabel: 'Hills',
    color: '#a78d62',
    darkColor: '#6d5e49',
    desc: 'Elevated uplands, ridges, and broken foothills (440–1,050m).',
  },
  mountain: {
    label: 'Mountains',
    shortLabel: 'Mtn',
    color: '#866e58',
    darkColor: '#5f524a',
    desc: 'Rugged highland massifs and defensible passes (1,050–1,950m).',
  },
  alpine: {
    label: 'Alpine Peaks',
    shortLabel: 'Alpine',
    color: '#d9dfe4',
    darkColor: '#98a6b5',
    desc: 'High snow-capped crags and glacial ridges (1,950m+).',
  },
  marsh: {
    label: 'Marsh & Delta',
    shortLabel: 'Marsh',
    color: '#5d8a7e',
    darkColor: '#3d635d',
    desc: 'Reed wetlands, river deltas, and seasonal floodplains.',
  },
  desert: {
    label: 'Arid / Dunes',
    shortLabel: 'Desert',
    color: '#d6ae76',
    darkColor: '#8a6f4c',
    desc: 'Dry sandstone plateaus, scrub basins, and wind-blown sand.',
  },
  urban: {
    label: 'Urban / Town',
    shortLabel: 'Urban',
    color: '#b56c57',
    darkColor: '#945646',
    desc: 'Walled towns, port districts, and dense masonry settlements.',
  },
};

const VALID_GROUND_KINDS = new Set<TerrainGroundKind>([
  'water',
  'plain',
  'farmland',
  'forest',
  'hills',
  'mountain',
  'alpine',
  'marsh',
  'desert',
  'urban',
]);

// --- Pure-Node Spatial Index over src/data/geography.json ---

interface IndexedPoly {
  pts: [number, number][];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  radius: number;
}

interface IndexedRange extends IndexedPoly {
  name: string;
  peakM: number;
}

interface IndexedLine {
  pts: [number, number][];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface AtlasGeoIndex {
  worldPolys: IndexedPoly[];
  landFinePolys: IndexedPoly[];
  lakePolys: IndexedPoly[];
  riverLines: IndexedLine[];
  rangePolys: IndexedRange[];
}

const EXTENDED_LAND_POLYS: LonLat[][] = [
  [[8.1, 54.8], [8.6, 56.9], [10.6, 57.7], [10.9, 56.2], [9.9, 55.0], [8.5, 54.7]],
  [[5.1, 59.0], [6.2, 62.1], [10.4, 63.6], [14.5, 64.2], [20.5, 63.8], [21.5, 60.4], [18.5, 59.2], [16.5, 56.2], [13.0, 55.4], [11.6, 57.7], [10.7, 59.1], [7.8, 58.0]],
  [[21.2, 60.5], [22.2, 63.4], [29.8, 63.8], [30.2, 60.4], [26.8, 60.3], [22.8, 59.8]],
  [[-16.9, 28.4], [-16.1, 28.5], [-16.4, 28.0]],
  [[-15.8, 28.1], [-15.3, 28.1], [-15.6, 27.7]],
  [[-14.4, 28.7], [-13.8, 28.8], [-14.2, 28.1]],
  [[-17.2, 32.8], [-16.6, 32.8], [-16.9, 32.6]],
  [[-24.2, 16.9], [-23.4, 16.7], [-23.8, 16.4]],
  [[-23.8, 15.3], [-23.4, 15.1], [-23.7, 14.9]],
  [[-25.9, 37.9], [-25.1, 37.8], [-25.5, 37.6]],
];

const RANGE_PEAK_METERS: Record<string, number> = {
  ALPS: 2850,
  PYRENEES: 2450,
  'HAUT ATLAS': 2480,
  'ATLAS MOUNTAINS': 2250,
  'Taurus Mts.': 2380,
  'PONTIC MOUNTAINS': 2250,
  'Transylvanian Alps': 2100,
  'CARPATHIAN MOUNTAINS': 1980,
  'Pindus Mts.': 2050,
  'Dinaric Alps': 1980,
  'Balkan Mts.': 1860,
  'S. Nevada': 2350,
  'Lebanon Mts.': 2150,
  'TIBESTI MTS.': 2450,
  'AHAGGAR MTS.': 2250,
  'HEJAZ MTS.': 1920,
  APPENNINI: 1850,
  'Cord. Cantábrica': 1850,
  'Moyen Atlas': 1900,
  'Anti Atlas': 1720,
  'Atlas Tellien': 1620,
  'ATLAS SAHARIEN': 1640,
  'Er Rif': 1680,
  Vosges: 1180,
  Jura: 1320,
  Calabria: 1420,
  'Sierra Morena': 1120,
  'Al Jabal al Akhdar': 940,
  'Jabal bin Ghunaymah': 980,
};

interface KnownRidgeBelt {
  name: string;
  lon: number;
  lat: number;
  rx: number;
  ry: number;
  rot: number;
  peakM: number;
}

/** Supplemental mountain belts & highland plateaus covering key theaters beyond geography.ranges */
const KNOWN_RIDGE_BELTS: KnownRidgeBelt[] = [
  { name: 'Rhodope Mts.', lon: 24.5, lat: 41.65, rx: 1.85, ry: 0.65, rot: -0.18, peakM: 1980 },
  { name: 'Rila & Pirin', lon: 23.45, lat: 41.95, rx: 0.8, ry: 0.55, rot: 0.25, peakM: 2520 },
  { name: 'Strandzha Hills', lon: 27.55, lat: 41.9, rx: 0.85, ry: 0.42, rot: -0.35, peakM: 880 },
  { name: 'Mount Ida & Biga', lon: 26.85, lat: 39.75, rx: 0.85, ry: 0.4, rot: 0.15, peakM: 1420 },
  { name: 'Gallipoli Heights', lon: 26.55, lat: 40.32, rx: 0.42, ry: 0.18, rot: 0.65, peakM: 460 },
  { name: 'Olympus Massif', lon: 22.35, lat: 40.08, rx: 0.65, ry: 0.45, rot: -0.2, peakM: 2450 },
  { name: 'Peloponnese Taygetus', lon: 22.35, lat: 37.35, rx: 0.7, ry: 0.65, rot: -0.25, peakM: 1850 },
  { name: 'Cretan White Mts.', lon: 24.4, lat: 35.24, rx: 1.25, ry: 0.28, rot: -0.05, peakM: 1950 },
  { name: 'Anatolian Plateau', lon: 33.4, lat: 39.1, rx: 4.8, ry: 1.75, rot: 0.04, peakM: 1180 },
  { name: 'Caucasus Range', lon: 43.4, lat: 42.65, rx: 4.4, ry: 1.05, rot: -0.34, peakM: 2900 },
  { name: 'Zagros Range', lon: 48.6, lat: 33.4, rx: 4.2, ry: 1.4, rot: -0.68, peakM: 2480 },
  { name: 'Armenian Highlands', lon: 42.5, lat: 39.6, rx: 3.1, ry: 1.35, rot: -0.1, peakM: 2250 },
  { name: 'Scottish Highlands', lon: -4.4, lat: 57.1, rx: 1.7, ry: 1.0, rot: 0.35, peakM: 1180 },
  { name: 'Scandinavian Mts.', lon: 11.4, lat: 62.1, rx: 3.8, ry: 2.1, rot: 0.42, peakM: 1880 },
  { name: 'Ethiopian Highlands', lon: 38.8, lat: 9.8, rx: 3.6, ry: 2.6, rot: 0.2, peakM: 2420 },
];

const KNOWN_URBAN_HUBS: Array<{ name: string; lon: number; lat: number; radiusDeg: number }> = [
  { name: 'Constantinople', lon: 28.97, lat: 41.01, radiusDeg: 0.24 },
  { name: 'Edirne', lon: 26.55, lat: 41.67, radiusDeg: 0.16 },
  { name: 'Thessaloniki', lon: 22.94, lat: 40.64, radiusDeg: 0.2 },
  { name: 'Athens', lon: 23.72, lat: 37.98, radiusDeg: 0.22 },
  { name: 'Sofia', lon: 23.32, lat: 42.69, radiusDeg: 0.18 },
  { name: 'Plovdiv', lon: 24.75, lat: 42.14, radiusDeg: 0.16 },
  { name: 'Izmir', lon: 27.14, lat: 38.42, radiusDeg: 0.2 },
  { name: 'Ankara', lon: 32.85, lat: 39.93, radiusDeg: 0.22 },
  { name: 'Bucharest', lon: 26.1, lat: 44.43, radiusDeg: 0.2 },
  { name: 'Belgrade', lon: 20.46, lat: 44.81, radiusDeg: 0.18 },
  { name: 'Rome', lon: 12.49, lat: 41.9, radiusDeg: 0.22 },
  { name: 'Milan', lon: 9.19, lat: 45.46, radiusDeg: 0.22 },
  { name: 'Vienna', lon: 16.37, lat: 48.2, radiusDeg: 0.2 },
  { name: 'Paris', lon: 2.35, lat: 48.86, radiusDeg: 0.26 },
  { name: 'Madrid', lon: -3.7, lat: 40.42, radiusDeg: 0.22 },
  { name: 'London', lon: -0.12, lat: 51.5, radiusDeg: 0.26 },
  { name: 'Cairo', lon: 31.23, lat: 30.04, radiusDeg: 0.24 },
  { name: 'Alexandria', lon: 29.92, lat: 31.2, radiusDeg: 0.2 },
  { name: 'Damascus', lon: 36.29, lat: 33.51, radiusDeg: 0.18 },
  { name: 'Baghdad', lon: 44.36, lat: 33.31, radiusDeg: 0.22 },
];

const REGION_NAME_ANCHORS: Array<{ name: string; lon: number; lat: number; maxDeg: number }> = [
  { name: 'Thrace & Straits', lon: 27.2, lat: 41.2, maxDeg: 2.4 },
  { name: 'Gallipoli & Dardanelles', lon: 26.4, lat: 40.2, maxDeg: 1.2 },
  { name: 'Rhodope Highlands', lon: 24.5, lat: 41.6, maxDeg: 1.8 },
  { name: 'Aegean Littoral', lon: 25.0, lat: 38.6, maxDeg: 3.4 },
  { name: 'Macedonia & Vardar', lon: 22.4, lat: 40.9, maxDeg: 2.2 },
  { name: 'Western Anatolia', lon: 29.0, lat: 39.1, maxDeg: 2.8 },
  { name: 'Central Anatolia', lon: 33.6, lat: 39.2, maxDeg: 3.8 },
  { name: 'Danubian Basin', lon: 24.2, lat: 44.3, maxDeg: 3.2 },
  { name: 'Balkan Crest', lon: 25.2, lat: 42.8, maxDeg: 2.0 },
  { name: 'Alpine Crest', lon: 10.2, lat: 46.5, maxDeg: 3.6 },
  { name: 'Po Valley', lon: 10.8, lat: 45.1, maxDeg: 2.4 },
  { name: 'Italian Peninsula', lon: 13.5, lat: 42.3, maxDeg: 3.2 },
  { name: 'Carpathian Arc', lon: 24.8, lat: 46.7, maxDeg: 3.2 },
  { name: 'Caucasus Ridge', lon: 43.4, lat: 42.6, maxDeg: 3.6 },
  { name: 'Levant Coast', lon: 35.8, lat: 33.9, maxDeg: 2.6 },
  { name: 'Nile Delta', lon: 31.1, lat: 30.6, maxDeg: 2.5 },
  { name: 'Mesopotamian Plain', lon: 44.4, lat: 33.2, maxDeg: 3.5 },
  { name: 'Iberian Highlands', lon: -3.5, lat: 40.5, maxDeg: 4.5 },
  { name: 'Atlas Highlands', lon: -4.2, lat: 32.8, maxDeg: 4.5 },
  { name: 'Paris Basin', lon: 2.4, lat: 48.6, maxDeg: 3.4 },
];

let cachedGeoIndex: AtlasGeoIndex | null = null;

function parseSvgPathToPolys(svgPath: string): [number, number][][] {
  const results: [number, number][][] = [];
  const subpaths = svgPath.split(/M/i);
  for (const raw of subpaths) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const nums = trimmed.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 4) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      pts.push([Number(nums[i]), Number(nums[i + 1])]);
    }
    if (pts.length >= 2) results.push(pts);
  }
  return results;
}

function buildIndexedPoly(pts: [number, number][]): IndexedPoly {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const radius = Math.max(1, Math.hypot(maxX - minX, maxY - minY) * 0.5);
  return { pts, minX, minY, maxX, maxY, cx, cy, radius };
}

function getAtlasGeoIndex(): AtlasGeoIndex {
  if (cachedGeoIndex) return cachedGeoIndex;

  const worldPolys: IndexedPoly[] = [];
  for (const d of geography.world as string[]) {
    for (const pts of parseSvgPathToPolys(d)) {
      if (pts.length >= 3) worldPolys.push(buildIndexedPoly(pts));
    }
  }
  for (const d of geography.land as string[]) {
    for (const pts of parseSvgPathToPolys(d)) {
      if (pts.length >= 3) worldPolys.push(buildIndexedPoly(pts));
    }
  }
  for (const poly of EXTENDED_LAND_POLYS) {
    const pts = poly.map(([lon, lat]) => lonLatToXY(lon, lat));
    worldPolys.push(buildIndexedPoly(pts));
  }

  const landFinePolys: IndexedPoly[] = [];
  for (const d of geography.landFine as string[]) {
    for (const pts of parseSvgPathToPolys(d)) {
      if (pts.length >= 3) landFinePolys.push(buildIndexedPoly(pts));
    }
  }

  const lakePolys: IndexedPoly[] = [];
  for (const d of geography.lakes as string[]) {
    for (const pts of parseSvgPathToPolys(d)) {
      if (pts.length >= 3) lakePolys.push(buildIndexedPoly(pts));
    }
  }

  const riverLines: IndexedLine[] = [];
  for (const d of geography.rivers as string[]) {
    for (const pts of parseSvgPathToPolys(d)) {
      if (pts.length >= 2) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [x, y] of pts) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        riverLines.push({ pts, minX, minY, maxX, maxY });
      }
    }
  }

  const rangePolys: IndexedRange[] = [];
  for (const [d, name] of geography.ranges as [string, string][]) {
    for (const pts of parseSvgPathToPolys(d)) {
      if (pts.length >= 3) {
        const base = buildIndexedPoly(pts);
        rangePolys.push({
          ...base,
          name,
          peakM: RANGE_PEAK_METERS[name] ?? 1750,
        });
      }
    }
  }

  cachedGeoIndex = { worldPolys, landFinePolys, lakePolys, riverLines, rangePolys };
  return cachedGeoIndex;
}

function isPointInIndexedPolys(x: number, y: number, polys: IndexedPoly[]): boolean {
  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) continue;
    if (pointInPolygon(x, y, p.pts)) return true;
  }
  return false;
}

function minDistToPolyEdges(x: number, y: number, pts: [number, number][]): number {
  let bestSq = Infinity;
  const n = pts.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const dSq = distToSegmentSq(x, y, pts[j][0], pts[j][1], pts[i][0], pts[i][1]);
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

function minDistToRiverLines(x: number, y: number, lines: IndexedLine[], maxCheckDist: number): number {
  let bestSq = maxCheckDist * maxCheckDist;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (
      x < ln.minX - maxCheckDist ||
      x > ln.maxX + maxCheckDist ||
      y < ln.minY - maxCheckDist ||
      y > ln.maxY + maxCheckDist
    ) {
      continue;
    }
    const pts = ln.pts;
    for (let k = 1; k < pts.length; k++) {
      const dSq = distToSegmentSq(x, y, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]);
      if (dSq < bestSq) bestSq = dSq;
    }
  }
  return Math.sqrt(bestSq);
}

// --- Deterministic Seeded Multi-Octave Value Noise (fBm & Ridged Multifractal) ---

function hash2i(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = quintic(x - ix);
  const fy = quintic(y - iy);
  const n00 = hash2i(ix, iy, seed);
  const n10 = hash2i(ix + 1, iy, seed);
  const n01 = hash2i(ix, iy + 1, seed);
  const n11 = hash2i(ix + 1, iy + 1, seed);
  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2D(x * freq, y * freq, seed + o * 1013) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.04;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function ridgedFbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise2D(x * freq, y * freq, seed + o * 1997);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.48;
    freq *= 2.1;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function isLandAtXY(wx: number, wy: number, idx: AtlasGeoIndex): boolean {
  if (isPointInIndexedPolys(wx, wy, idx.lakePolys)) return false;
  return (
    isPointInIndexedPolys(wx, wy, idx.worldPolys) ||
    isPointInIndexedPolys(wx, wy, idx.landFinePolys)
  );
}

/**
 * Deterministic, geographically grounded procedural terrain synthesizer backed by src/data/geography.json.
 * Works cleanly in pure Node/Vitest (no DOM required) as well as the browser.
 */
export function synthesizeProceduralTerrainGrid(
  bounds: [number, number, number, number],
  cols: number,
  rows: number
): {
  cols: number;
  rows: number;
  elevations: number[];
  groundCover: TerrainGroundKind[];
} {
  const minLon = Math.min(bounds[0], bounds[2]);
  const maxLon = Math.max(bounds[0], bounds[2]);
  const minLat = Math.min(bounds[1], bounds[3]);
  const maxLat = Math.max(bounds[1], bounds[3]);
  const safeCols = Math.max(4, Math.min(48, Math.round(cols)));
  const safeRows = Math.max(4, Math.min(48, Math.round(rows)));
  const total = safeCols * safeRows;

  const idx = getAtlasGeoIndex();
  const elevations = new Array<number>(total).fill(0);
  const groundCover = new Array<TerrainGroundKind>(total).fill('water');

  const dLon = Math.max(1e-5, maxLon - minLon);
  const dLat = Math.max(1e-5, maxLat - minLat);
  const probeStepWorld = Math.max(2.5, Math.min(10, (dLon * 32.7) / safeCols));

  for (let r = 0; r < safeRows; r++) {
    const lat = maxLat - ((r + 0.5) / safeRows) * dLat;
    for (let c = 0; c < safeCols; c++) {
      const lon = minLon + ((c + 0.5) / safeCols) * dLon;
      const cellIdx = r * safeCols + c;
      const [wx, wy] = lonLatToXY(lon, lat);

      if (!isLandAtXY(wx, wy, idx)) {
        elevations[cellIdx] = 0;
        groundCover[cellIdx] = 'water';
        continue;
      }

      // Coastal proximity factor (0 = immediate shore, 1 = deep interior)
      let landNeighbors = 0;
      const dirs: [number, number][] = [
        [probeStepWorld, 0],
        [-probeStepWorld, 0],
        [0, probeStepWorld],
        [0, -probeStepWorld],
      ];
      for (const [dx, dy] of dirs) {
        if (isLandAtXY(wx + dx, wy + dy, idx)) landNeighbors++;
      }
      const interiorFactor = 0.28 + (landNeighbors / 4) * 0.72;

      // Multi-octave geographic noise
      const macroNoise = fbm2D(lon * 0.65, lat * 0.65, 117, 4);
      const detailNoise = fbm2D(lon * 2.4, lat * 2.4, 541, 3);
      const ridgeNoise = ridgedFbm2D(lon * 1.45, lat * 1.45, 883, 4);
      const moistureNoise = fbm2D(lon * 0.9 + 14.3, lat * 0.9 - 7.1, 2029, 3);

      // 1. Mountain range polygons from geography.json
      let rangeLift = 0;
      const foothillPad = 24;
      for (let i = 0; i < idx.rangePolys.length; i++) {
        const rg = idx.rangePolys[i];
        if (
          wx < rg.minX - foothillPad ||
          wx > rg.maxX + foothillPad ||
          wy < rg.minY - foothillPad ||
          wy > rg.maxY + foothillPad
        ) {
          continue;
        }
        const inside = pointInPolygon(wx, wy, rg.pts);
        const edgeDist = minDistToPolyEdges(wx, wy, rg.pts);
        if (inside) {
          const depthRatio = Math.min(1, edgeDist / Math.max(8, rg.radius * 0.42));
          const spine = 0.46 + 0.54 * Math.pow(depthRatio, 0.58);
          const contrib = rg.peakM * spine * (0.64 + 0.52 * ridgeNoise);
          if (contrib > rangeLift) rangeLift = contrib;
        } else if (edgeDist < foothillPad) {
          const t = 1 - edgeDist / foothillPad;
          const contrib = rg.peakM * 0.34 * t * t * (0.7 + 0.5 * ridgeNoise);
          if (contrib > rangeLift) rangeLift = contrib;
        }
      }

      // 2. Supplemental known ridge belts (Rhodope, Caucasus, Zagros, Anatolian Plateau, etc.)
      for (let i = 0; i < KNOWN_RIDGE_BELTS.length; i++) {
        const belt = KNOWN_RIDGE_BELTS[i];
        const dx = lon - belt.lon;
        const dy = lat - belt.lat;
        const cosR = Math.cos(belt.rot);
        const sinR = Math.sin(belt.rot);
        const rx = (dx * cosR - dy * sinR) / belt.rx;
        const ry = (dx * sinR + dy * cosR) / belt.ry;
        const d2 = rx * rx + ry * ry;
        if (d2 < 3.4) {
          const gauss = Math.exp(-d2 * 1.15);
          const contrib = belt.peakM * gauss * (0.58 + 0.58 * ridgeNoise);
          if (contrib > rangeLift) rangeLift = contrib;
        }
      }

      // 3. River distance & alluvial valley carving
      const riverDist = minDistToRiverLines(wx, wy, idx.riverLines, 18);
      const riverProximity = Math.max(0, 1 - riverDist / 14);

      // 4. Base elevation synthesis
      const baseLowland = 18 + macroNoise * 280 + detailNoise * 135;
      const coastalBlend = rangeLift > 650 ? 0.65 + 0.35 * interiorFactor : interiorFactor;
      let elev = (baseLowland * 0.72 + rangeLift) * coastalBlend;

      // Carve gentle alluvial floodplains close to major rivers
      if (riverProximity > 0.35 && elev < 950) {
        elev *= 1 - (riverProximity - 0.35) * 0.62;
      }

      const finalElev = Math.max(5, Math.min(3950, Math.round(elev)));
      elevations[cellIdx] = finalElev;

      // 5. Urban hub check
      let isUrban = false;
      for (let i = 0; i < KNOWN_URBAN_HUBS.length; i++) {
        const hub = KNOWN_URBAN_HUBS[i];
        const dist = Math.hypot((lon - hub.lon) * 0.78, lat - hub.lat);
        if (dist <= hub.radiusDeg * (0.75 + detailNoise * 0.45)) {
          isUrban = true;
          break;
        }
      }

      // 6. Ground cover classification (elevation + latitude + hydrology + moisture)
      let kind: TerrainGroundKind = 'plain';
      const aridSouth =
        lat < 31.5 ||
        (lat < 35.0 && lon > 36.5 && moistureNoise < 0.56) ||
        (lat < 35.5 && lon < 12.5 && moistureNoise < 0.44);

      if (finalElev >= 1950) {
        kind = 'alpine';
      } else if (finalElev >= 1050) {
        kind = 'mountain';
      } else if (isUrban && finalElev < 820) {
        kind = 'urban';
      } else if (aridSouth && riverProximity < 0.58 && finalElev < 880) {
        kind = finalElev >= 520 ? 'hills' : 'desert';
      } else if (
        (finalElev <= 95 && riverProximity > 0.64 && moistureNoise > 0.45) ||
        (finalElev <= 62 && interiorFactor < 0.78 && riverProximity > 0.28 && moistureNoise > 0.48)
      ) {
        kind = 'marsh';
      } else if (finalElev >= 440) {
        // Mid-elevation temperate hills often carry dense timber on moist slopes
        if (lat >= 37.5 && finalElev < 760 && moistureNoise > 0.52) {
          kind = 'forest';
        } else {
          kind = 'hills';
        }
      } else if (
        (riverProximity > 0.24 && finalElev < 290) ||
        (lat >= 35.5 &&
          lat <= 54.0 &&
          finalElev < 245 &&
          moistureNoise >= 0.36 &&
          moistureNoise <= 0.68 &&
          detailNoise > 0.38)
      ) {
        kind = 'farmland';
      } else if (
        (lat >= 39.5 && moistureNoise > 0.48) ||
        (lat >= 36.0 && finalElev >= 150 && moistureNoise > 0.52) ||
        (lat >= 52.0 && moistureNoise > 0.38)
      ) {
        kind = 'forest';
      } else if (finalElev < 150 && detailNoise > 0.89 && moistureNoise > 0.45 && lat >= 35.0 && lat <= 55.0) {
        kind = 'urban';
      } else {
        kind = 'plain';
      }

      groundCover[cellIdx] = kind;
    }
  }

  return { cols: safeCols, rows: safeRows, elevations, groundCover };
}

export function getEffectivePatchCell(
  patch: TerrainArtPatch,
  index: number
): { elevation: number; ground: TerrainGroundKind } {
  const baseElev = Number(patch.elevations[index] ?? 0);
  const deltaElev = Number(patch.elevationOverrides?.[index] ?? 0);
  const elevation = Math.max(0, Math.min(4800, Math.round(baseElev + deltaElev)));
  const rawGround = patch.paintOverrides?.[index] ?? patch.groundCover[index] ?? 'plain';
  const ground: TerrainGroundKind = VALID_GROUND_KINDS.has(rawGround) ? rawGround : 'plain';
  return { elevation, ground };
}

export function computeTerrainPatchSummary(
  elevations: number[],
  groundCover: TerrainGroundKind[],
  paintOverrides?: Record<number, TerrainGroundKind>,
  elevationOverrides?: Record<number, number>
): string {
  const count = Math.min(elevations.length, groundCover.length);
  if (count === 0) return 'Empty terrain patch';

  let peakM = 0;
  let landCells = 0;
  const counts: Partial<Record<TerrainGroundKind, number>> = {};

  for (let i = 0; i < count; i++) {
    const elev = Math.max(0, Math.round((elevations[i] ?? 0) + (elevationOverrides?.[i] ?? 0)));
    const kind = paintOverrides?.[i] ?? groundCover[i] ?? 'plain';
    if (elev > peakM) peakM = elev;
    if (kind !== 'water') {
      landCells++;
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
  }

  if (landCells === 0) {
    return 'Open Sea · 100% water';
  }

  const topKinds = (Object.entries(counts) as [TerrainGroundKind, number][])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([kind, n]) => `${Math.round((n / landCells) * 100)}% ${kind}`);

  const peakLabel = `Peak ${peakM.toLocaleString('en-US')}m`;
  return topKinds.length > 0 ? `${peakLabel} · ${topKinds.join(', ')}` : peakLabel;
}

function inferPatchRegionName(bounds: [number, number, number, number]): string {
  const cLon = (bounds[0] + bounds[2]) * 0.5;
  const cLat = (bounds[1] + bounds[3]) * 0.5;

  let bestName: string | null = null;
  let bestDist = Infinity;
  for (const anchor of REGION_NAME_ANCHORS) {
    const d = Math.hypot((cLon - anchor.lon) * 0.8, cLat - anchor.lat);
    if (d <= anchor.maxDeg && d < bestDist) {
      bestDist = d;
      bestName = anchor.name;
    }
  }
  if (bestName) return bestName;

  const ns = cLat >= 0 ? 'N' : 'S';
  const ew = cLon >= 0 ? 'E' : 'W';
  return `Sector ${Math.abs(cLat).toFixed(1)}°${ns}, ${Math.abs(cLon).toFixed(1)}°${ew}`;
}

interface RegionalGridApiResponse {
  source?: 'live_dem_osm' | 'offline_fallback';
  degraded?: boolean;
  cols?: number;
  rows?: number;
  elevations?: number[];
  groundCover?: TerrainGroundKind[];
}

/**
 * Scans a geographic bounding box via POST /api/regional-terrain-grid (Copernicus DEM + OSM),
 * seamlessly falling back to the deterministic procedural atlas synthesizer when offline.
 */
export async function scanRegionalTerrainPatch(
  bounds: [number, number, number, number],
  opts?: { name?: string; cols?: number; rows?: number; fetchFn?: typeof fetch }
): Promise<TerrainArtPatch> {
  const normBounds: [number, number, number, number] = [
    Math.min(bounds[0], bounds[2]),
    Math.min(bounds[1], bounds[3]),
    Math.max(bounds[0], bounds[2]),
    Math.max(bounds[1], bounds[3]),
  ];
  const reqCols = Math.max(8, Math.min(28, Math.round(opts?.cols ?? 24)));
  const reqRows = Math.max(8, Math.min(28, Math.round(opts?.rows ?? 24)));

  let finalCols = reqCols;
  let finalRows = reqRows;
  let elevations: number[] | null = null;
  let groundCover: TerrainGroundKind[] | null = null;
  let source: 'live_dem_osm' | 'procedural_atlas' = 'procedural_atlas';

  const fetcher = opts?.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
  if (fetcher) {
    try {
      const resp = await fetcher('/api/regional-terrain-grid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minLon: normBounds[0],
          minLat: normBounds[1],
          maxLon: normBounds[2],
          maxLat: normBounds[3],
          cols: reqCols,
          rows: reqRows,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as RegionalGridApiResponse;
        const c = Number(json.cols) || reqCols;
        const r = Number(json.rows) || reqRows;
        const expected = c * r;
        if (
          json.source === 'live_dem_osm' &&
          Array.isArray(json.elevations) &&
          json.elevations.length === expected &&
          Array.isArray(json.groundCover) &&
          json.groundCover.length === expected
        ) {
          finalCols = c;
          finalRows = r;
          elevations = json.elevations.map((v) => Math.max(0, Math.round(Number(v) || 0)));
          groundCover = json.groundCover.map((g) =>
            VALID_GROUND_KINDS.has(g) ? g : 'plain'
          );
          source = 'live_dem_osm';
        }
      }
    } catch {
      // Offline or unreachable server — cleanly fall back to procedural atlas relief
    }
  }

  if (!elevations || !groundCover) {
    const synth = synthesizeProceduralTerrainGrid(normBounds, reqCols, reqRows);
    finalCols = synth.cols;
    finalRows = synth.rows;
    elevations = synth.elevations;
    groundCover = synth.groundCover;
    source = 'procedural_atlas';
  }

  const name = opts?.name?.trim() || inferPatchRegionName(normBounds);
  return {
    id: makeId('tpatch'),
    name,
    bounds: normBounds,
    cols: finalCols,
    rows: finalRows,
    elevations,
    groundCover,
    source,
    opacity: 0.92,
    visible: true,
    revision: 1,
    createdAt: new Date().toISOString(),
    summary: computeTerrainPatchSummary(elevations, groundCover),
  };
}

/**
 * Applies a ground-cover or elevation brush stroke to cells within `radiusCells` of `(lon, lat)`.
 * Returns `null` if `(lon, lat)` falls outside `patch.bounds`, or a new immutable `TerrainArtPatch`
 * with incremented `revision` and refreshed `summary`.
 */
export function applyTerrainBrushToPatch(
  patch: TerrainArtPatch,
  lon: number,
  lat: number,
  brush: TerrainBrushKind,
  radiusCells = 1.2
): TerrainArtPatch | null {
  const [minLon, minLat, maxLon, maxLat] = patch.bounds;
  if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) {
    return null;
  }

  const spanLon = Math.max(1e-6, maxLon - minLon);
  const spanLat = Math.max(1e-6, maxLat - minLat);
  const fc = ((lon - minLon) / spanLon) * patch.cols - 0.5;
  const fr = ((maxLat - lat) / spanLat) * patch.rows - 0.5;

  const effRadius = Math.max(0.45, radiusCells);
  const rMin = Math.max(0, Math.floor(fr - effRadius));
  const rMax = Math.min(patch.rows - 1, Math.ceil(fr + effRadius));
  const cMin = Math.max(0, Math.floor(fc - effRadius));
  const cMax = Math.min(patch.cols - 1, Math.ceil(fc + effRadius));

  const nextPaint: Record<number, TerrainGroundKind> = { ...(patch.paintOverrides || {}) };
  const nextElev: Record<number, number> = { ...(patch.elevationOverrides || {}) };

  let touched = 0;

  const paintCell = (r: number, c: number, weight: number) => {
    const idx = r * patch.cols + c;
    if (idx < 0 || idx >= patch.cols * patch.rows) return;
    touched++;

    const baseElev = Number(patch.elevations[idx] ?? 0);
    const curDelta = Number(nextElev[idx] ?? 0);
    const curElev = Math.max(0, baseElev + curDelta);
    const curGround = nextPaint[idx] ?? patch.groundCover[idx] ?? 'plain';

    if (brush === 'clear') {
      delete nextPaint[idx];
      delete nextElev[idx];
      return;
    }

    if (brush === 'raise') {
      const step = Math.round(240 * weight);
      const targetElev = Math.min(4200, curElev + Math.max(60, step));
      nextElev[idx] = targetElev - baseElev;
      if (targetElev >= 1950) {
        nextPaint[idx] = 'alpine';
      } else if (targetElev >= 1080 && curGround !== 'alpine') {
        nextPaint[idx] = 'mountain';
      } else if (targetElev >= 460 && (curGround === 'water' || curGround === 'plain' || curGround === 'marsh')) {
        nextPaint[idx] = 'hills';
      } else if (curGround === 'water' && targetElev > 15) {
        nextPaint[idx] = 'plain';
      }
      return;
    }

    if (brush === 'lower') {
      const step = Math.round(240 * weight);
      const targetElev = Math.max(0, curElev - Math.max(60, step));
      nextElev[idx] = targetElev - baseElev;
      if (targetElev <= 4) {
        nextPaint[idx] = 'water';
      } else if (targetElev < 1000 && (curGround === 'alpine' || curGround === 'mountain')) {
        nextPaint[idx] = targetElev >= 440 ? 'hills' : 'plain';
      } else if (targetElev < 380 && curGround === 'hills') {
        nextPaint[idx] = 'plain';
      }
      return;
    }

    // Ground-cover brush
    nextPaint[idx] = brush;
    if (brush === 'water') {
      nextElev[idx] = -baseElev;
    } else if (brush === 'alpine' && curElev < 2050) {
      const target = Math.round(2050 + 380 * weight);
      nextElev[idx] = target - baseElev;
    } else if (brush === 'mountain' && curElev < 1150) {
      const target = Math.round(1150 + 340 * weight);
      nextElev[idx] = target - baseElev;
    } else if (brush === 'hills' && curElev < 520) {
      const target = Math.round(520 + 210 * weight);
      nextElev[idx] = target - baseElev;
    } else if (brush === 'marsh' && curElev > 45) {
      nextElev[idx] = 18 - baseElev;
    } else if (
      (brush === 'plain' || brush === 'farmland' || brush === 'urban' || brush === 'desert' || brush === 'forest') &&
      curElev <= 5
    ) {
      nextElev[idx] = Math.round(65 + 45 * weight) - baseElev;
    }
  };

  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      const dist = Math.hypot(c - fc, r - fr);
      if (dist <= effRadius) {
        const weight = Math.max(0.28, 1 - dist / (effRadius + 0.4));
        paintCell(r, c, weight);
      }
    }
  }

  // Always affect the exact nearest cell even for tight brush sizes
  if (touched === 0) {
    const nr = Math.max(0, Math.min(patch.rows - 1, Math.round(fr)));
    const nc = Math.max(0, Math.min(patch.cols - 1, Math.round(fc)));
    paintCell(nr, nc, 1);
  }

  const hasPaint = Object.keys(nextPaint).length > 0;
  const hasElev = Object.keys(nextElev).length > 0;

  return {
    ...patch,
    paintOverrides: hasPaint ? nextPaint : undefined,
    elevationOverrides: hasElev ? nextElev : undefined,
    revision: patch.revision + 1,
    summary: computeTerrainPatchSummary(
      patch.elevations,
      patch.groundCover,
      hasPaint ? nextPaint : undefined,
      hasElev ? nextElev : undefined
    ),
  };
}

// --- High-Resolution Artistic Canvas Renderer & LRU Cache ---

const MAX_PATCH_CACHE = 16;
const patchCanvasCache = new Map<string, HTMLCanvasElement>();

export function clearTerrainPatchCache(): void {
  patchCanvasCache.clear();
}

export function getTerrainPatchCacheSize(): number {
  return patchCanvasCache.size;
}

type RGB = [number, number, number];

interface TerrainArtPalette {
  shadow: RGB;
  highlight: RGB;
  contourMinor: string;
  contourIndex: string;
  ink: string;
  landBase: Record<TerrainGroundKind, RGB>;
  treeDark: string;
  treeMid: string;
  treeLight: string;
  treeShadow: string;
  farmA: string;
  farmB: string;
  farmLine: string;
  mtnLight: string;
  mtnDark: string;
  mtnInk: string;
  alpineSnow: string;
  alpineShadow: string;
  hillStroke: string;
  hillShade: string;
  marshReed: string;
  marshWater: string;
  duneCrest: string;
  duneShade: string;
  urbanRoofA: string;
  urbanRoofB: string;
  urbanShadow: string;
  plainTuft: string;
  frameColor: string;
}

function getTerrainArtPalette(mapStyle: MapStyleId, darkMode: boolean): TerrainArtPalette {
  const isDark = isDarkMapStyle(mapStyle, darkMode);

  if (mapStyle === 'imperial' && !darkMode) {
    return {
      shadow: [108, 76, 44],
      highlight: [255, 248, 226],
      contourMinor: 'rgba(92, 62, 32, 0.28)',
      contourIndex: 'rgba(74, 48, 22, 0.48)',
      ink: 'rgba(68, 44, 22, 0.62)',
      landBase: {
        water: [92, 134, 148],
        plain: [231, 214, 180],
        farmland: [227, 203, 144],
        forest: [164, 178, 132],
        hills: [208, 184, 142],
        mountain: [184, 154, 118],
        alpine: [238, 232, 218],
        marsh: [152, 176, 158],
        desert: [232, 202, 148],
        urban: [212, 178, 146],
      },
      treeDark: '#47613d',
      treeMid: '#637e4f',
      treeLight: '#8ea46d',
      treeShadow: 'rgba(66, 44, 24, 0.26)',
      farmA: 'rgba(202, 168, 92, 0.34)',
      farmB: 'rgba(158, 166, 98, 0.30)',
      farmLine: 'rgba(122, 88, 44, 0.34)',
      mtnLight: '#ede1c4',
      mtnDark: '#9e7c56',
      mtnInk: 'rgba(64, 42, 22, 0.72)',
      alpineSnow: '#f9f5eb',
      alpineShadow: '#9ea8b2',
      hillStroke: 'rgba(98, 68, 38, 0.48)',
      hillShade: 'rgba(118, 84, 48, 0.22)',
      marshReed: 'rgba(68, 98, 74, 0.62)',
      marshWater: 'rgba(84, 142, 154, 0.44)',
      duneCrest: 'rgba(248, 232, 192, 0.68)',
      duneShade: 'rgba(176, 130, 74, 0.40)',
      urbanRoofA: '#b56348',
      urbanRoofB: '#8f523d',
      urbanShadow: 'rgba(54, 34, 18, 0.34)',
      plainTuft: 'rgba(116, 98, 62, 0.24)',
      frameColor: '#7b5a30',
    };
  }

  if (mapStyle === 'biome' && !darkMode) {
    return {
      shadow: [58, 76, 52],
      highlight: [248, 250, 232],
      contourMinor: 'rgba(66, 78, 52, 0.26)',
      contourIndex: 'rgba(52, 64, 40, 0.45)',
      ink: 'rgba(52, 66, 46, 0.6)',
      landBase: {
        water: [94, 150, 178],
        plain: [184, 198, 142],
        farmland: [204, 198, 122],
        forest: [112, 152, 102],
        hills: [176, 172, 124],
        mountain: [158, 142, 118],
        alpine: [238, 242, 244],
        marsh: [118, 168, 148],
        desert: [224, 190, 132],
        urban: [198, 162, 136],
      },
      treeDark: '#2f5e39',
      treeMid: '#467c4c',
      treeLight: '#70a268',
      treeShadow: 'rgba(32, 48, 28, 0.26)',
      farmA: 'rgba(204, 186, 88, 0.36)',
      farmB: 'rgba(136, 174, 96, 0.32)',
      farmLine: 'rgba(92, 98, 50, 0.34)',
      mtnLight: '#d8ceb6',
      mtnDark: '#867560',
      mtnInk: 'rgba(54, 48, 38, 0.68)',
      alpineSnow: '#f5f8fa',
      alpineShadow: '#8ea4b8',
      hillStroke: 'rgba(84, 78, 52, 0.45)',
      hillShade: 'rgba(94, 86, 54, 0.22)',
      marshReed: 'rgba(46, 102, 80, 0.62)',
      marshWater: 'rgba(72, 154, 168, 0.48)',
      duneCrest: 'rgba(246, 224, 174, 0.68)',
      duneShade: 'rgba(176, 128, 68, 0.38)',
      urbanRoofA: '#b85f48',
      urbanRoofB: '#8e5140',
      urbanShadow: 'rgba(42, 34, 24, 0.34)',
      plainTuft: 'rgba(76, 104, 58, 0.24)',
      frameColor: '#3f6e52',
    };
  }

  if (mapStyle === 'warroom') {
    return {
      shadow: [10, 16, 24],
      highlight: [138, 174, 198],
      contourMinor: 'rgba(132, 194, 226, 0.24)',
      contourIndex: 'rgba(182, 214, 232, 0.44)',
      ink: 'rgba(176, 206, 224, 0.56)',
      landBase: {
        water: [16, 30, 44],
        plain: [42, 52, 54],
        farmland: [58, 62, 48],
        forest: [32, 52, 46],
        hills: [54, 56, 52],
        mountain: [62, 60, 58],
        alpine: [122, 138, 152],
        marsh: [32, 58, 62],
        desert: [74, 64, 50],
        urban: [82, 62, 56],
      },
      treeDark: '#1c3932',
      treeMid: '#2a5348',
      treeLight: '#467a6b',
      treeShadow: 'rgba(4, 9, 14, 0.42)',
      farmA: 'rgba(134, 138, 86, 0.24)',
      farmB: 'rgba(92, 124, 94, 0.22)',
      farmLine: 'rgba(188, 176, 126, 0.26)',
      mtnLight: '#728694',
      mtnDark: '#26323d',
      mtnInk: 'rgba(174, 208, 228, 0.58)',
      alpineSnow: '#c8dce8',
      alpineShadow: '#496378',
      hillStroke: 'rgba(176, 192, 172, 0.36)',
      hillShade: 'rgba(8, 14, 20, 0.34)',
      marshReed: 'rgba(94, 168, 164, 0.54)',
      marshWater: 'rgba(64, 144, 178, 0.44)',
      duneCrest: 'rgba(188, 162, 118, 0.42)',
      duneShade: 'rgba(46, 36, 24, 0.42)',
      urbanRoofA: '#c48364',
      urbanRoofB: '#8e624e',
      urbanShadow: 'rgba(6, 10, 16, 0.48)',
      plainTuft: 'rgba(132, 164, 154, 0.22)',
      frameColor: '#7ebad8',
    };
  }

  if (mapStyle === 'pastel_relief') {
    return {
      shadow: [24, 30, 42],
      highlight: [212, 198, 210],
      contourMinor: 'rgba(216, 202, 214, 0.24)',
      contourIndex: 'rgba(232, 218, 224, 0.42)',
      ink: 'rgba(212, 204, 216, 0.52)',
      landBase: {
        water: [30, 44, 58],
        plain: [64, 74, 82],
        farmland: [84, 84, 74],
        forest: [52, 74, 72],
        hills: [82, 76, 82],
        mountain: [96, 86, 92],
        alpine: [176, 170, 184],
        marsh: [54, 80, 86],
        desert: [104, 88, 78],
        urban: [112, 86, 84],
      },
      treeDark: '#365654',
      treeMid: '#4c726d',
      treeLight: '#739892',
      treeShadow: 'rgba(14, 18, 28, 0.38)',
      farmA: 'rgba(166, 156, 116, 0.26)',
      farmB: 'rgba(122, 152, 134, 0.24)',
      farmLine: 'rgba(210, 198, 176, 0.26)',
      mtnLight: '#b8a8b2',
      mtnDark: '#484252',
      mtnInk: 'rgba(222, 208, 220, 0.54)',
      alpineSnow: '#e6dce8',
      alpineShadow: '#7e7894',
      hillStroke: 'rgba(206, 192, 202, 0.38)',
      hillShade: 'rgba(20, 24, 36, 0.30)',
      marshReed: 'rgba(126, 178, 176, 0.54)',
      marshWater: 'rgba(104, 158, 182, 0.42)',
      duneCrest: 'rgba(214, 188, 164, 0.44)',
      duneShade: 'rgba(66, 52, 46, 0.38)',
      urbanRoofA: '#cc8f82',
      urbanRoofB: '#9e6d68',
      urbanShadow: 'rgba(16, 18, 28, 0.44)',
      plainTuft: 'rgba(166, 182, 186, 0.22)',
      frameColor: '#cbb6c4',
    };
  }

  if (isDark) {
    // Dark mode for imperial, gallery, biome, maritime, resource, tactical, satellite_ops
    return {
      shadow: [12, 16, 22],
      highlight: [194, 182, 152],
      contourMinor: 'rgba(196, 188, 164, 0.22)',
      contourIndex: 'rgba(220, 204, 166, 0.40)',
      ink: 'rgba(206, 196, 174, 0.52)',
      landBase: {
        water: [20, 34, 48],
        plain: [46, 52, 54],
        farmland: [66, 64, 48],
        forest: [38, 58, 46],
        hills: [62, 58, 50],
        mountain: [72, 64, 58],
        alpine: [142, 152, 164],
        marsh: [38, 64, 62],
        desert: [86, 72, 54],
        urban: [92, 66, 58],
      },
      treeDark: '#264432',
      treeMid: '#3a6246',
      treeLight: '#5a8862',
      treeShadow: 'rgba(6, 10, 14, 0.40)',
      farmA: 'rgba(154, 140, 88, 0.26)',
      farmB: 'rgba(102, 134, 92, 0.24)',
      farmLine: 'rgba(202, 184, 134, 0.26)',
      mtnLight: '#968b7c',
      mtnDark: '#36322f',
      mtnInk: 'rgba(212, 198, 172, 0.54)',
      alpineSnow: '#d8e2ea',
      alpineShadow: '#64768a',
      hillStroke: 'rgba(192, 178, 150, 0.36)',
      hillShade: 'rgba(10, 14, 20, 0.32)',
      marshReed: 'rgba(104, 168, 152, 0.54)',
      marshWater: 'rgba(72, 142, 166, 0.42)',
      duneCrest: 'rgba(196, 168, 122, 0.44)',
      duneShade: 'rgba(54, 42, 28, 0.40)',
      urbanRoofA: '#c67d64',
      urbanRoofB: '#945b48',
      urbanShadow: 'rgba(8, 10, 16, 0.46)',
      plainTuft: 'rgba(154, 168, 148, 0.22)',
      frameColor: '#c9b07d',
    };
  }

  // Light mode default for gallery, maritime, tactical
  return {
    shadow: [98, 80, 58],
    highlight: [255, 250, 236],
    contourMinor: 'rgba(96, 78, 54, 0.25)',
    contourIndex: 'rgba(76, 58, 38, 0.44)',
    ink: 'rgba(74, 58, 40, 0.58)',
    landBase: {
      water: [122, 158, 174],
      plain: [232, 224, 202],
      farmland: [226, 212, 162],
      forest: [166, 184, 148],
      hills: [208, 194, 162],
      mountain: [184, 166, 142],
      alpine: [242, 240, 236],
      marsh: [158, 184, 172],
      desert: [234, 208, 162],
      urban: [214, 186, 164],
    },
    treeDark: '#476847',
    treeMid: '#64865c',
    treeLight: '#8ea87c',
    treeShadow: 'rgba(66, 54, 38, 0.24)',
    farmA: 'rgba(196, 174, 104, 0.32)',
    farmB: 'rgba(154, 172, 114, 0.28)',
    farmLine: 'rgba(116, 94, 58, 0.30)',
    mtnLight: '#ebe2cf',
    mtnDark: '#9e886c',
    mtnInk: 'rgba(68, 54, 38, 0.64)',
    alpineSnow: '#faf9f5',
    alpineShadow: '#9aa8b4',
    hillStroke: 'rgba(98, 82, 60, 0.42)',
    hillShade: 'rgba(114, 92, 66, 0.20)',
    marshReed: 'rgba(68, 106, 90, 0.58)',
    marshWater: 'rgba(86, 144, 160, 0.42)',
    duneCrest: 'rgba(248, 236, 202, 0.65)',
    duneShade: 'rgba(176, 138, 88, 0.36)',
    urbanRoofA: '#b86c54',
    urbanRoofB: '#8e5746',
    urbanShadow: 'rgba(54, 42, 30, 0.30)',
    plainTuft: 'rgba(112, 104, 78, 0.22)',
    frameColor: '#7b6137',
  };
}

function makeCellRng(seedA: number, seedB: number, seedC: number): () => number {
  let s =
    (Math.imul(seedA | 0, 374761393) ^
      Math.imul(seedB | 0, 668265263) ^
      Math.imul(seedC | 0, 2147483647) ^
      0x9e3779b9) >>>
    0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawMarchingSquaresContours(
  ctx: CanvasRenderingContext2D,
  elevField: Float32Array,
  landField: Float32Array,
  gw: number,
  gh: number,
  canvasW: number,
  canvasH: number,
  maxElev: number,
  palette: TerrainArtPalette
): void {
  if (maxElev < 200) return;

  const scaleX = canvasW / (gw - 1);
  const scaleY = canvasH / (gh - 1);
  const maxLevel = Math.min(4200, Math.floor(maxElev / 200) * 200);

  const traceSegments = (isIndexPass: boolean) => {
    ctx.beginPath();
    for (let level = 200; level <= maxLevel; level += 200) {
      const isIndex = level % 600 === 0;
      if (isIndex !== isIndexPass) continue;

      for (let y = 0; y < gh - 1; y++) {
        const row0 = y * gw;
        const row1 = (y + 1) * gw;
        for (let x = 0; x < gw - 1; x++) {
          // Skip water borders cleanly
          if (
            landField[row0 + x] < 0.42 ||
            landField[row0 + x + 1] < 0.42 ||
            landField[row1 + x + 1] < 0.42 ||
            landField[row1 + x] < 0.42
          ) {
            continue;
          }

          const v0 = elevField[row0 + x]; // TL
          const v1 = elevField[row0 + x + 1]; // TR
          const v2 = elevField[row1 + x + 1]; // BR
          const v3 = elevField[row1 + x]; // BL

          const mask =
            (v0 >= level ? 8 : 0) |
            (v1 >= level ? 4 : 0) |
            (v2 >= level ? 2 : 0) |
            (v3 >= level ? 1 : 0);

          if (mask === 0 || mask === 15) continue;

          const interp = (a: number, b: number) => {
            const denom = b - a;
            if (Math.abs(denom) < 1e-4) return 0.5;
            return Math.max(0, Math.min(1, (level - a) / denom));
          };

          const topX = (x + interp(v0, v1)) * scaleX;
          const topY = y * scaleY;
          const rightX = (x + 1) * scaleX;
          const rightY = (y + interp(v1, v2)) * scaleY;
          const botX = (x + interp(v3, v2)) * scaleX;
          const botY = (y + 1) * scaleY;
          const leftX = x * scaleX;
          const leftY = (y + interp(v0, v3)) * scaleY;

          const addSeg = (ax: number, ay: number, bx: number, by: number) => {
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
          };

          switch (mask) {
            case 1:
            case 14:
              addSeg(leftX, leftY, botX, botY);
              break;
            case 2:
            case 13:
              addSeg(botX, botY, rightX, rightY);
              break;
            case 3:
            case 12:
              addSeg(leftX, leftY, rightX, rightY);
              break;
            case 4:
            case 11:
              addSeg(topX, topY, rightX, rightY);
              break;
            case 5: {
              const center = (v0 + v1 + v2 + v3) * 0.25;
              if (center >= level) {
                addSeg(leftX, leftY, topX, topY);
                addSeg(botX, botY, rightX, rightY);
              } else {
                addSeg(leftX, leftY, botX, botY);
                addSeg(topX, topY, rightX, rightY);
              }
              break;
            }
            case 6:
            case 9:
              addSeg(topX, topY, botX, botY);
              break;
            case 7:
            case 8:
              addSeg(leftX, leftY, topX, topY);
              break;
            case 10: {
              const center = (v0 + v1 + v2 + v3) * 0.25;
              if (center >= level) {
                addSeg(leftX, leftY, botX, botY);
                addSeg(topX, topY, rightX, rightY);
              } else {
                addSeg(leftX, leftY, topX, topY);
                addSeg(botX, botY, rightX, rightY);
              }
              break;
            }
          }
        }
      }
    }
    ctx.stroke();
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = palette.contourMinor;
  ctx.lineWidth = 0.85;
  traceSegments(false);

  ctx.strokeStyle = palette.contourIndex;
  ctx.lineWidth = 1.45;
  traceSegments(true);
  ctx.restore();
}

function drawGroundCoverIllustrations(
  ctx: CanvasRenderingContext2D,
  patch: TerrainArtPatch,
  canvasW: number,
  canvasH: number,
  palette: TerrainArtPalette
): void {
  const cellW = canvasW / patch.cols;
  const cellH = canvasH / patch.rows;
  const unit = Math.min(cellW, cellH);
  const seedBase =
    Math.round(patch.bounds[0] * 1000) ^ Math.imul(Math.round(patch.bounds[1] * 1000), 31);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let r = 0; r < patch.rows; r++) {
    for (let c = 0; c < patch.cols; c++) {
      const idx = r * patch.cols + c;
      const { ground } = getEffectivePatchCell(patch, idx);
      if (ground === 'water') continue;

      const x0 = c * cellW;
      const y0 = r * cellH;
      const cx = x0 + cellW * 0.5;
      const cy = y0 + cellH * 0.5;
      const rand = makeCellRng(seedBase, r * 131 + 17, c * 257 + 43);

      if (ground === 'forest') {
        const count = 4 + Math.floor(rand() * 4);
        const trees: Array<{ x: number; y: number; s: number; pine: boolean }> = [];
        for (let i = 0; i < count; i++) {
          trees.push({
            x: x0 + (0.14 + rand() * 0.72) * cellW,
            y: y0 + (0.16 + rand() * 0.70) * cellH,
            s: unit * (0.16 + rand() * 0.11),
            pine: rand() > 0.42,
          });
        }
        trees.sort((a, b) => a.y - b.y);

        for (const tr of trees) {
          // Soft SE canopy drop-shadow
          ctx.fillStyle = palette.treeShadow;
          ctx.beginPath();
          ctx.ellipse(tr.x + tr.s * 0.35, tr.y + tr.s * 0.55, tr.s * 0.92, tr.s * 0.48, 0.15, 0, Math.PI * 2);
          ctx.fill();

          if (tr.pine) {
            // Layered miniature conifer
            ctx.fillStyle = palette.treeDark;
            ctx.beginPath();
            ctx.moveTo(tr.x, tr.y - tr.s * 1.15);
            ctx.lineTo(tr.x + tr.s * 0.76, tr.y + tr.s * 0.48);
            ctx.lineTo(tr.x - tr.s * 0.76, tr.y + tr.s * 0.48);
            ctx.closePath();
            ctx.fill();

            // Sunlit NW half-crown
            ctx.fillStyle = palette.treeLight;
            ctx.beginPath();
            ctx.moveTo(tr.x, tr.y - tr.s * 1.15);
            ctx.lineTo(tr.x + tr.s * 0.08, tr.y + tr.s * 0.46);
            ctx.lineTo(tr.x - tr.s * 0.72, tr.y + tr.s * 0.46);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = palette.ink;
            ctx.lineWidth = Math.max(0.55, unit * 0.016);
            ctx.beginPath();
            ctx.moveTo(tr.x, tr.y - tr.s * 1.15);
            ctx.lineTo(tr.x + tr.s * 0.72, tr.y + tr.s * 0.45);
            ctx.moveTo(tr.x, tr.y - tr.s * 1.15);
            ctx.lineTo(tr.x - tr.s * 0.72, tr.y + tr.s * 0.45);
            ctx.stroke();
          } else {
            // Deciduous canopy cluster
            ctx.fillStyle = palette.treeMid;
            ctx.beginPath();
            ctx.arc(tr.x, tr.y, tr.s * 0.78, 0, Math.PI * 2);
            ctx.arc(tr.x - tr.s * 0.44, tr.y + tr.s * 0.18, tr.s * 0.56, 0, Math.PI * 2);
            ctx.arc(tr.x + tr.s * 0.44, tr.y + tr.s * 0.2, tr.s * 0.54, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = palette.treeLight;
            ctx.beginPath();
            ctx.arc(tr.x - tr.s * 0.24, tr.y - tr.s * 0.24, tr.s * 0.46, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = palette.ink;
            ctx.lineWidth = Math.max(0.5, unit * 0.014);
            ctx.beginPath();
            ctx.arc(tr.x, tr.y, tr.s * 0.78, Math.PI * 0.85, Math.PI * 2.15);
            ctx.stroke();
          }
        }
      } else if (ground === 'mountain' || ground === 'alpine') {
        const isAlpine = ground === 'alpine';
        const peakCount = isAlpine ? 2 + Math.floor(rand() * 2) : 2 + (rand() > 0.45 ? 1 : 0);
        const peaks: Array<{ x: number; y: number; w: number; h: number }> = [];
        for (let i = 0; i < peakCount; i++) {
          peaks.push({
            x: x0 + (0.22 + rand() * 0.56) * cellW,
            y: y0 + (0.48 + rand() * 0.34) * cellH,
            w: unit * (0.42 + rand() * 0.22),
            h: unit * (isAlpine ? 0.44 + rand() * 0.24 : 0.32 + rand() * 0.18),
          });
        }
        peaks.sort((a, b) => a.y - b.y);

        for (const pk of peaks) {
          const tipX = pk.x + (rand() - 0.5) * pk.w * 0.14;
          const tipY = pk.y - pk.h;
          const leftX = pk.x - pk.w;
          const rightX = pk.x + pk.w;
          const ridgeMidX = tipX + pk.w * 0.08;
          const ridgeMidY = pk.y - pk.h * 0.18;

          // NW sunlit flank
          ctx.fillStyle = isAlpine ? palette.alpineSnow : palette.mtnLight;
          ctx.beginPath();
          ctx.moveTo(leftX, pk.y);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(ridgeMidX, ridgeMidY);
          ctx.lineTo(pk.x - pk.w * 0.12, pk.y + pk.h * 0.06);
          ctx.closePath();
          ctx.fill();

          // SE shaded flank
          ctx.fillStyle = isAlpine ? palette.alpineShadow : palette.mtnDark;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(rightX, pk.y);
          ctx.lineTo(pk.x - pk.w * 0.12, pk.y + pk.h * 0.06);
          ctx.lineTo(ridgeMidX, ridgeMidY);
          ctx.closePath();
          ctx.fill();

          // Alpine snow cap accent on upper flank
          if (isAlpine) {
            ctx.fillStyle = palette.alpineSnow;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX + pk.w * 0.36, tipY + pk.h * 0.42);
            ctx.lineTo(tipX + pk.w * 0.08, tipY + pk.h * 0.32);
            ctx.lineTo(tipX - pk.w * 0.34, tipY + pk.h * 0.45);
            ctx.closePath();
            ctx.fill();
          }

          // Engraved ridge chevron & eastern hachure strokes
          ctx.strokeStyle = palette.mtnInk;
          ctx.lineWidth = Math.max(0.85, unit * 0.025);
          ctx.beginPath();
          ctx.moveTo(leftX, pk.y);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(rightX, pk.y);
          ctx.stroke();

          ctx.lineWidth = Math.max(0.6, unit * 0.017);
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(ridgeMidX, ridgeMidY);
          for (let h = 1; h <= 3; h++) {
            const t = h / 4;
            const hx = tipX + (ridgeMidX - tipX) * t;
            const hy = tipY + (ridgeMidY - tipY) * t;
            ctx.moveTo(hx, hy);
            ctx.lineTo(hx + pk.w * (0.28 + t * 0.24), hy + pk.h * 0.22);
          }
          ctx.stroke();
        }
      } else if (ground === 'hills') {
        const count = 3 + Math.floor(rand() * 2);
        for (let i = 0; i < count; i++) {
          const hx = x0 + (0.18 + rand() * 0.64) * cellW;
          const hy = y0 + (0.28 + rand() * 0.56) * cellH;
          const hw = unit * (0.24 + rand() * 0.16);
          const hh = unit * (0.12 + rand() * 0.08);

          // Soft rolling hillock shade
          ctx.fillStyle = palette.hillShade;
          ctx.beginPath();
          ctx.moveTo(hx - hw, hy);
          ctx.quadraticCurveTo(hx, hy - hh * 1.45, hx + hw, hy);
          ctx.closePath();
          ctx.fill();

          // Crest arc
          ctx.strokeStyle = palette.hillStroke;
          ctx.lineWidth = Math.max(0.75, unit * 0.022);
          ctx.beginPath();
          ctx.moveTo(hx - hw, hy);
          ctx.quadraticCurveTo(hx - hw * 0.12, hy - hh * 1.45, hx + hw, hy);
          ctx.stroke();

          // Fine SE slope stipple ticks
          ctx.fillStyle = palette.hillStroke;
          for (let d = 0; d < 3; d++) {
            const dx = hx + hw * (0.12 + d * 0.24);
            const dy = hy - hh * (0.48 - d * 0.15);
            ctx.fillRect(dx, dy, 1.1, 1.1);
          }
        }
      } else if (ground === 'farmland') {
        const angle = (rand() - 0.5) * 0.65;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        const pw = cellW * 0.78;
        const ph = cellH * 0.74;
        const halfW = pw * 0.5;
        const halfH = ph * 0.5;

        // 2x2 stitched patchwork field plots
        const plots = [
          { x: -halfW, y: -halfH, w: halfW * 0.94, h: halfH * 0.92, col: palette.farmA, dir: 0 },
          { x: halfW * 0.06, y: -halfH, w: halfW * 0.92, h: halfH * 0.92, col: palette.farmB, dir: 1 },
          { x: -halfW, y: halfH * 0.06, w: halfW * 0.94, h: halfH * 0.92, col: palette.farmB, dir: 1 },
          { x: halfW * 0.06, y: halfH * 0.06, w: halfW * 0.92, h: halfH * 0.92, col: palette.farmA, dir: 0 },
        ];

        ctx.strokeStyle = palette.farmLine;
        ctx.lineWidth = Math.max(0.55, unit * 0.015);
        for (const pl of plots) {
          ctx.fillStyle = pl.col;
          ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
          ctx.beginPath();
          if (pl.dir === 0) {
            const step = Math.max(3.2, pl.h / 4);
            for (let sy = pl.y + step * 0.6; sy < pl.y + pl.h - 1; sy += step) {
              ctx.moveTo(pl.x + 1, sy);
              ctx.lineTo(pl.x + pl.w - 1, sy);
            }
          } else {
            const step = Math.max(3.2, pl.w / 4);
            for (let sx = pl.x + step * 0.6; sx < pl.x + pl.w - 1; sx += step) {
              ctx.moveTo(sx, pl.y + 1);
              ctx.lineTo(sx, pl.y + pl.h - 1);
            }
          }
          ctx.stroke();
        }
        ctx.restore();
      } else if (ground === 'marsh') {
        const tufts = 4 + Math.floor(rand() * 3);
        ctx.lineWidth = Math.max(0.65, unit * 0.018);
        for (let i = 0; i < tufts; i++) {
          const mx = x0 + (0.16 + rand() * 0.68) * cellW;
          const my = y0 + (0.2 + rand() * 0.64) * cellH;
          const mw = unit * (0.22 + rand() * 0.14);

          // Horizontal water glint line
          ctx.strokeStyle = palette.marshWater;
          ctx.beginPath();
          ctx.moveTo(mx - mw, my);
          ctx.lineTo(mx + mw, my);
          ctx.stroke();

          // Miniature sedge reed blades
          ctx.strokeStyle = palette.marshReed;
          ctx.beginPath();
          ctx.moveTo(mx - mw * 0.35, my);
          ctx.lineTo(mx - mw * 0.55, my - mw * 0.52);
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + mw * 0.04, my - mw * 0.68);
          ctx.moveTo(mx + mw * 0.34, my);
          ctx.lineTo(mx + mw * 0.56, my - mw * 0.5);
          ctx.stroke();
        }
      } else if (ground === 'desert') {
        const dunes = 2 + Math.floor(rand() * 2);
        for (let i = 0; i < dunes; i++) {
          const dx = x0 + (0.2 + rand() * 0.6) * cellW;
          const dy = y0 + (0.25 + rand() * 0.55) * cellH;
          const dw = unit * (0.3 + rand() * 0.2);
          const dh = unit * (0.1 + rand() * 0.08);

          ctx.strokeStyle = palette.duneShade;
          ctx.lineWidth = Math.max(1.2, unit * 0.036);
          ctx.beginPath();
          ctx.moveTo(dx - dw, dy + dh * 0.3);
          ctx.quadraticCurveTo(dx, dy - dh, dx + dw, dy + dh * 0.45);
          ctx.stroke();

          ctx.strokeStyle = palette.duneCrest;
          ctx.lineWidth = Math.max(0.75, unit * 0.02);
          ctx.beginPath();
          ctx.moveTo(dx - dw * 0.92, dy + dh * 0.12);
          ctx.quadraticCurveTo(dx - dw * 0.05, dy - dh * 1.1, dx + dw * 0.92, dy + dh * 0.26);
          ctx.stroke();
        }
        // Fine sand stipple
        ctx.fillStyle = palette.duneShade;
        for (let i = 0; i < 6; i++) {
          ctx.fillRect(x0 + rand() * cellW, y0 + rand() * cellH, 1.1, 1.1);
        }
      } else if (ground === 'urban') {
        const roofs = 6 + Math.floor(rand() * 4);
        for (let i = 0; i < roofs; i++) {
          const ang = rand() * Math.PI * 2;
          const dist = Math.sqrt(rand()) * unit * 0.38;
          const bx = cx + Math.cos(ang) * dist;
          const by = cy + Math.sin(ang) * dist;
          const bw = unit * (0.11 + rand() * 0.09);
          const bh = unit * (0.08 + rand() * 0.07);
          const rot = (rand() - 0.5) * 0.7;

          ctx.save();
          ctx.translate(bx, by);
          ctx.rotate(rot);
          ctx.fillStyle = palette.urbanShadow;
          ctx.fillRect(-bw * 0.5 + 1.4, -bh * 0.5 + 1.4, bw, bh);
          ctx.fillStyle = i % 2 === 0 ? palette.urbanRoofA : palette.urbanRoofB;
          ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
          ctx.strokeStyle = palette.ink;
          ctx.lineWidth = 0.5;
          ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
          ctx.restore();
        }
      } else {
        // 'plain': understated grass flecks for natural texture continuity
        ctx.strokeStyle = palette.plainTuft;
        ctx.lineWidth = 0.7;
        for (let i = 0; i < 3; i++) {
          const gx = x0 + (0.18 + rand() * 0.64) * cellW;
          const gy = y0 + (0.2 + rand() * 0.6) * cellH;
          ctx.beginPath();
          ctx.moveTo(gx - 2, gy);
          ctx.lineTo(gx - 3, gy - 3);
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + 1.2, gy - 3.4);
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

/**
 * Renders and caches a high-resolution (max 1024px) style-matched cartographic art plate
 * featuring NW Lambertian hillshade, marching-squares contours, hand-illustrated ground cover,
 * and a soft feathered border so patches blend seamlessly into the surrounding map.
 */
export function renderTerrainArtPatchCanvas(
  patch: TerrainArtPatch,
  mapStyle: MapStyleId,
  darkMode: boolean
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (patch.cols < 2 || patch.rows < 2) return null;

  const cacheKey = `${patch.id}|${patch.revision}|${mapStyle}|${darkMode ? 1 : 0}`;
  const cached = patchCanvasCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order
    patchCanvasCache.delete(cacheKey);
    patchCanvasCache.set(cacheKey, cached);
    return cached;
  }

  const [minLon, minLat, maxLon, maxLat] = patch.bounds;
  const [x0, y0] = lonLatToXY(minLon, maxLat);
  const [x1, y1] = lonLatToXY(maxLon, minLat);
  const worldW = Math.max(1, Math.abs(x1 - x0));
  const worldH = Math.max(1, Math.abs(y1 - y0));

  const maxDim = 1024;
  let canvasW: number;
  let canvasH: number;
  if (worldW >= worldH) {
    canvasW = maxDim;
    canvasH = Math.max(256, Math.min(maxDim, Math.round((maxDim * worldH) / worldW)));
  } else {
    canvasH = maxDim;
    canvasW = Math.max(256, Math.min(maxDim, Math.round((maxDim * worldW) / worldH)));
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = getTerrainArtPalette(mapStyle, darkMode);

  // Extract effective cell values once for fast bilinear sampling
  const cols = patch.cols;
  const rows = patch.rows;
  const cellElev = new Float32Array(cols * rows);
  const cellLand = new Float32Array(cols * rows);
  const cellGround: TerrainGroundKind[] = new Array(cols * rows);
  let maxElev = 0;

  for (let i = 0; i < cols * rows; i++) {
    const eff = getEffectivePatchCell(patch, i);
    cellElev[i] = eff.elevation;
    cellGround[i] = eff.ground;
    cellLand[i] = eff.ground === 'water' ? 0 : 1;
    if (eff.elevation > maxElev) maxElev = eff.elevation;
  }

  // --- Step 1: Bilinearly Interpolated Heightfield Buffer & NW Directional Lambertian Hillshade ---
  const bufMax = 256;
  const bufW = canvasW >= canvasH ? bufMax : Math.max(64, Math.round((bufMax * canvasW) / canvasH));
  const bufH = canvasH >= canvasW ? bufMax : Math.max(64, Math.round((bufMax * canvasH) / canvasW));

  const elevBuf = new Float32Array(bufW * bufH);
  const landBuf = new Float32Array(bufW * bufH);

  const midLat = (minLat + maxLat) * 0.5;
  const cosLat = Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
  const widthMeters = Math.max(1000, Math.abs(maxLon - minLon) * 111320 * cosLat);
  const heightMeters = Math.max(1000, Math.abs(maxLat - minLat) * 111320);
  const dxM = widthMeters / Math.max(1, bufW - 1);
  const dyM = heightMeters / Math.max(1, bufH - 1);
  const zExag = Math.max(1.8, Math.min(6.4, ((dxM + dyM) * 0.5) / 165));

  for (let py = 0; py < bufH; py++) {
    const v = ((py + 0.5) / bufH) * rows - 0.5;
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(v)));
    const r1 = Math.max(0, Math.min(rows - 1, r0 + 1));
    const fy = Math.max(0, Math.min(1, v - r0));
    const lat = maxLat - ((py + 0.5) / bufH) * (maxLat - minLat);

    for (let px = 0; px < bufW; px++) {
      const u = ((px + 0.5) / bufW) * cols - 0.5;
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor(u)));
      const c1 = Math.max(0, Math.min(cols - 1, c0 + 1));
      const fx = Math.max(0, Math.min(1, u - c0));
      const lon = minLon + ((px + 0.5) / bufW) * (maxLon - minLon);

      const i00 = r0 * cols + c0;
      const i10 = r0 * cols + c1;
      const i01 = r1 * cols + c0;
      const i11 = r1 * cols + c1;

      const eTop = cellElev[i00] + (cellElev[i10] - cellElev[i00]) * fx;
      const eBot = cellElev[i01] + (cellElev[i11] - cellElev[i01]) * fx;
      const baseE = eTop + (eBot - eTop) * fy;

      const lTop = cellLand[i00] + (cellLand[i10] - cellLand[i00]) * fx;
      const lBot = cellLand[i01] + (cellLand[i11] - cellLand[i01]) * fx;
      const landW = lTop + (lBot - lTop) * fy;

      // Subtle rocky micro-relief so bilinear slopes feel hand-sculpted
      const micro =
        landW > 0.45 && baseE > 40
          ? (fbm2D(lon * 18.0, lat * 18.0, 311, 2) - 0.5) * Math.min(85, baseE * 0.085)
          : 0;

      const bIdx = py * bufW + px;
      elevBuf[bIdx] = Math.max(0, baseE + micro);
      landBuf[bIdx] = landW;
    }
  }

  // Sun vector: azimuth 315° (NW), altitude 42° in (+x East, +y South, +z Up)
  const altRad = (42 * Math.PI) / 180;
  const lx = -Math.SQRT1_2 * Math.cos(altRad);
  const ly = -Math.SQRT1_2 * Math.cos(altRad);
  const lz = Math.sin(altRad);

  const shadeCanvas = document.createElement('canvas');
  shadeCanvas.width = bufW;
  shadeCanvas.height = bufH;
  const sctx = shadeCanvas.getContext('2d');
  if (sctx) {
    const imgData = sctx.createImageData(bufW, bufH);
    const data = imgData.data;

    for (let py = 0; py < bufH; py++) {
      const pyPrev = Math.max(0, py - 1);
      const pyNext = Math.min(bufH - 1, py + 1);
      const rNear = Math.max(0, Math.min(rows - 1, Math.floor((py / bufH) * rows)));

      for (let px = 0; px < bufW; px++) {
        const bIdx = py * bufW + px;
        const outIdx = bIdx * 4;
        const landW = landBuf[bIdx];

        if (landW < 0.28) {
          data[outIdx + 3] = 0;
          continue;
        }

        const pxPrev = Math.max(0, px - 1);
        const pxNext = Math.min(bufW - 1, px + 1);
        const dzdx = ((elevBuf[py * bufW + pxNext] - elevBuf[py * bufW + pxPrev]) / (2 * dxM)) * zExag;
        const dzdy = ((elevBuf[pyNext * bufW + px] - elevBuf[pyPrev * bufW + px]) / (2 * dyM)) * zExag;

        const invLen = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
        const nx = -dzdx * invLen;
        const ny = -dzdy * invLen;
        const nz = invLen;

        const dot = Math.max(0, Math.min(1, nx * lx + ny * ly + nz * lz));
        const delta = dot - lz;

        // Smooth bilinear blend of base ground-cover pigment across neighboring cells
        const u = ((px + 0.5) / bufW) * cols - 0.5;
        const v = ((py + 0.5) / bufH) * rows - 0.5;
        const c0 = Math.max(0, Math.min(cols - 1, Math.floor(u)));
        const c1 = Math.max(0, Math.min(cols - 1, c0 + 1));
        const r0 = Math.max(0, Math.min(rows - 1, Math.floor(v)));
        const r1 = Math.max(0, Math.min(rows - 1, r0 + 1));
        const fx = Math.max(0, Math.min(1, u - c0));
        const fy = Math.max(0, Math.min(1, v - r0));

        const cNear = Math.max(0, Math.min(cols - 1, Math.floor((px / bufW) * cols)));
        const fallbackKind = cellGround[rNear * cols + cNear] === 'water' ? 'plain' : cellGround[rNear * cols + cNear];

        const colFor = (idx: number): RGB => {
          const g = cellGround[idx];
          return palette.landBase[g === 'water' ? fallbackKind : g];
        };

        const c00 = colFor(r0 * cols + c0);
        const c10 = colFor(r0 * cols + c1);
        const c01 = colFor(r1 * cols + c0);
        const c11 = colFor(r1 * cols + c1);

        let rCol =
          (c00[0] + (c10[0] - c00[0]) * fx) * (1 - fy) +
          (c01[0] + (c11[0] - c01[0]) * fx) * fy;
        let gCol =
          (c00[1] + (c10[1] - c00[1]) * fx) * (1 - fy) +
          (c01[1] + (c11[1] - c01[1]) * fx) * fy;
        let bCol =
          (c00[2] + (c10[2] - c00[2]) * fx) * (1 - fy) +
          (c01[2] + (c11[2] - c01[2]) * fx) * fy;

        // Subtle hypsometric alpine snow lift at high elevations
        const elevHere = elevBuf[bIdx];
        if (elevHere > 1750) {
          const snowMix = Math.min(0.45, (elevHere - 1750) / 1400);
          rCol += (palette.landBase.alpine[0] - rCol) * snowMix;
          gCol += (palette.landBase.alpine[1] - gCol) * snowMix;
          bCol += (palette.landBase.alpine[2] - bCol) * snowMix;
        }

        // Apply directional Lambertian shadow / sunlit highlight
        if (delta < 0) {
          const sAmt = Math.min(0.68, -delta * 1.45);
          rCol += (palette.shadow[0] - rCol) * sAmt;
          gCol += (palette.shadow[1] - gCol) * sAmt;
          bCol += (palette.shadow[2] - bCol) * sAmt;
        } else {
          const hAmt = Math.min(0.56, delta * 1.55);
          rCol += (palette.highlight[0] - rCol) * hAmt;
          gCol += (palette.highlight[1] - gCol) * hAmt;
          bCol += (palette.highlight[2] - bCol) * hAmt;
        }

        const coastAlpha = Math.min(1, Math.max(0, (landW - 0.28) / 0.28));
        data[outIdx] = Math.max(0, Math.min(255, Math.round(rCol)));
        data[outIdx + 1] = Math.max(0, Math.min(255, Math.round(gCol)));
        data[outIdx + 2] = Math.max(0, Math.min(255, Math.round(bCol)));
        data[outIdx + 3] = Math.round(coastAlpha * 238);
      }
    }

    sctx.putImageData(imgData, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(shadeCanvas, 0, 0, canvasW, canvasH);
  }

  // --- Step 2: Marching-Squares Topographic Contour Lines (200m minor / 600m index) ---
  drawMarchingSquaresContours(ctx, elevBuf, landBuf, bufW, bufH, canvasW, canvasH, maxElev, palette);

  // --- Step 3: Hand-Crafted Cartographic Ground-Cover Illustrations ---
  drawGroundCoverIllustrations(ctx, patch, canvasW, canvasH, palette);

  // --- Step 4: Soft Edge Feather Mask (~6.5% inset) for Zero Boxy Seams ---
  const featherX = Math.max(18, Math.round(canvasW * 0.068));
  const featherY = Math.max(18, Math.round(canvasH * 0.068));

  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';

  // Horizontal feather
  const gradX = ctx.createLinearGradient(0, 0, canvasW, 0);
  gradX.addColorStop(0, 'rgba(0,0,0,0)');
  gradX.addColorStop(featherX / canvasW, 'rgba(0,0,0,1)');
  gradX.addColorStop(1 - featherX / canvasW, 'rgba(0,0,0,1)');
  gradX.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradX;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Vertical feather
  const gradY = ctx.createLinearGradient(0, 0, 0, canvasH);
  gradY.addColorStop(0, 'rgba(0,0,0,0)');
  gradY.addColorStop(featherY / canvasH, 'rgba(0,0,0,1)');
  gradY.addColorStop(1 - featherY / canvasH, 'rgba(0,0,0,1)');
  gradY.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradY;
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.restore();

  // Store in LRU cache
  if (patchCanvasCache.size >= MAX_PATCH_CACHE) {
    const oldest = patchCanvasCache.keys().next().value;
    if (oldest) patchCanvasCache.delete(oldest);
  }
  patchCanvasCache.set(cacheKey, canvas);
  return canvas;
}

/**
 * Draws all visible scanned/painted high-res terrain art patches onto the world-transformed
 * map canvas, with optional crisp cartographic frame outlines & active patch highlights.
 */
export function drawTerrainArtPatches(
  ctx: CanvasRenderingContext2D,
  patches: TerrainArtPatch[],
  mapStyle: MapStyleId,
  darkMode: boolean,
  toWorldXY: (lon: number, lat: number) => [number, number],
  cam: { x: number; y: number; k: number },
  activePatchId?: string | null,
  showOutline = false
): void {
  if (!patches || patches.length === 0) return;
  const invK = 1 / Math.max(0.15, cam.k);
  const palette = getTerrainArtPalette(mapStyle, darkMode);

  for (const patch of patches) {
    if (!patch.visible) continue;

    const [minLon, minLat, maxLon, maxLat] = patch.bounds;
    const [x0, y0] = toWorldXY(minLon, maxLat);
    const [x1, y1] = toWorldXY(maxLon, minLat);
    const rx = Math.min(x0, x1);
    const ry = Math.min(y0, y1);
    const rw = Math.abs(x1 - x0);
    const rh = Math.abs(y1 - y0);
    if (rw < 0.5 || rh < 0.5) continue;

    const artCanvas = renderTerrainArtPatchCanvas(patch, mapStyle, darkMode);
    if (artCanvas) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, patch.opacity ?? 0.92));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(artCanvas, rx, ry, rw, rh);
      ctx.restore();
    }

    const isActive = Boolean(activePatchId && patch.id === activePatchId);
    if (showOutline || isActive) {
      ctx.save();
      ctx.strokeStyle = palette.frameColor;
      ctx.globalAlpha = isActive ? 0.85 : 0.42;
      ctx.lineWidth = (isActive ? 1.5 : 1.0) * invK;
      ctx.setLineDash([6 * invK, 4 * invK]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);

      if (isActive) {
        const corner = Math.min(Math.min(rw, rh) * 0.16, 12 * invK);
        ctx.lineWidth = 2.2 * invK;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        // TL
        ctx.moveTo(rx, ry + corner);
        ctx.lineTo(rx, ry);
        ctx.lineTo(rx + corner, ry);
        // TR
        ctx.moveTo(rx + rw - corner, ry);
        ctx.lineTo(rx + rw, ry);
        ctx.lineTo(rx + rw, ry + corner);
        // BL
        ctx.moveTo(rx, ry + rh - corner);
        ctx.lineTo(rx, ry + rh);
        ctx.lineTo(rx + corner, ry + rh);
        // BR
        ctx.moveTo(rx + rw - corner, ry + rh);
        ctx.lineTo(rx + rw, ry + rh);
        ctx.lineTo(rx + rw, ry + rh - corner);
        ctx.stroke();

        // Compact plate label when zoomed enough for readability
        if (rw * cam.k >= 85) {
          const padX = 6 * invK;
          const fontPx = 10 * invK;
          ctx.font = `600 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
          const textW = ctx.measureText(patch.name).width;
          const badgeH = 16 * invK;
          const bx = rx + 6 * invK;
          const by = ry + 6 * invK;
          ctx.fillStyle = isDarkMapStyle(mapStyle, darkMode)
            ? 'rgba(18, 24, 32, 0.84)'
            : 'rgba(250, 246, 238, 0.88)';
          ctx.fillRect(bx, by, textW + padX * 2, badgeH);
          ctx.strokeStyle = palette.frameColor;
          ctx.lineWidth = 0.8 * invK;
          ctx.strokeRect(bx, by, textW + padX * 2, badgeH);
          ctx.fillStyle = isDarkMapStyle(mapStyle, darkMode) ? '#e5ebf2' : '#2c2f33';
          ctx.textBaseline = 'middle';
          ctx.fillText(patch.name, bx + padX, by + badgeH * 0.5 + 0.5 * invK);
        }
      }
      ctx.restore();
    }
  }
}
