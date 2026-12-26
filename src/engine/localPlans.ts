import { makeId } from '../utils/geo';
import type {
  LocalFeatureKind,
  LocalPlan,
  LocalPlanFeature,
  LocalPlanReadiness,
  LocalPlanTemplateId,
  LocalPlanTheme,
  NodeCategory,
} from './types';

export type LocalDrawShape = 'point' | 'line' | 'poly';

export interface LocalFeatureMeta {
  label: string;
  short: string;
  color: string;
  shape: LocalDrawShape;
  group: 'defense' | 'base' | 'maritime' | 'infra' | 'terrain';
  defaultW?: number;
  defaultH?: number;
  defaultRange?: number;
  defaultSpread?: number;
  hasArc?: boolean;
  dashed?: boolean;
}

export const LOCAL_FEATURE_META: Record<LocalFeatureKind, LocalFeatureMeta> = {
  // Defense & Fortifications
  battery: { label: 'Casemate Battery', short: 'BAT', color: '#9c3d2d', shape: 'point', group: 'defense', defaultRange: 1400, defaultSpread: 75, hasArc: true },
  superbattery: { label: 'Super-Battery', short: 'SUP', color: '#6b2920', shape: 'point', group: 'defense', defaultRange: 2600, defaultSpread: 110, hasArc: true },
  artillery: { label: 'Artillery / Mortar Pit', short: 'ART', color: '#a84f2a', shape: 'point', group: 'defense', defaultRange: 900, defaultSpread: 120, hasArc: true },
  bunker: { label: 'Bunker / Pillbox', short: 'BNK', color: '#62594f', shape: 'point', group: 'defense', defaultW: 36, defaultH: 26, defaultRange: 320, defaultSpread: 90, hasArc: true },
  tower: { label: 'Watch / Radar Tower', short: 'TWR', color: '#506478', shape: 'point', group: 'defense', defaultRange: 450, defaultSpread: 360, hasArc: true },
  gate: { label: 'Gate / Checkpoint', short: 'GAT', color: '#7d6847', shape: 'point', group: 'defense', defaultW: 48, defaultH: 22 },
  islandfort: { label: 'Fortress Bastion', short: 'FRT', color: '#70604b', shape: 'poly', group: 'defense' },
  wall: { label: 'Wall / Hesco Bastion', short: 'WAL', color: '#6d5e48', shape: 'line', group: 'defense' },
  trench: { label: 'Trench / Earthwork', short: 'TRN', color: '#5b4b38', shape: 'line', group: 'defense', dashed: true },
  fence: { label: 'Perimeter Wire / Fence', short: 'FNC', color: '#73797f', shape: 'line', group: 'defense', dashed: true },

  // FOB / Base / Buildings
  hq: { label: 'Command HQ / TOC', short: 'HQ', color: '#8f6c2e', shape: 'point', group: 'base', defaultW: 72, defaultH: 48 },
  barracks: { label: 'Barracks / Quarters', short: 'BRK', color: '#5c6b57', shape: 'point', group: 'base', defaultW: 85, defaultH: 38 },
  warehouse: { label: 'Warehouse / Depot', short: 'DEP', color: '#7a6345', shape: 'point', group: 'base', defaultW: 96, defaultH: 46 },
  magazine: { label: 'Magazine / Ammo Vault', short: 'MAG', color: '#7a5e2d', shape: 'point', group: 'base', defaultW: 54, defaultH: 34 },
  fuel: { label: 'Fuel Farm / Tank', short: 'FUL', color: '#b56e28', shape: 'point', group: 'base', defaultW: 56, defaultH: 56 },
  helipad: { label: 'Helipad / LZ', short: 'H', color: '#3f7687', shape: 'point', group: 'base', defaultW: 58, defaultH: 58 },
  marker: { label: 'Custom Pin / Note', short: 'PIN', color: '#8a6d3b', shape: 'point', group: 'base' },

  // Maritime & Air
  anchor: { label: 'Anchorage / Berth', short: 'ANC', color: '#34617a', shape: 'point', group: 'maritime' },
  crane: { label: 'Dock Crane / Gantry', short: 'CRN', color: '#475c6e', shape: 'point', group: 'maritime', defaultW: 36, defaultH: 56 },
  subgallery: { label: 'Submarine Gallery', short: 'SUB', color: '#2b5875', shape: 'point', group: 'maritime', defaultW: 72, defaultH: 30 },
  seaplanecave: { label: 'Seaplane Cave', short: 'SEA', color: '#396f85', shape: 'point', group: 'maritime', defaultW: 66, defaultH: 34 },
  pier: { label: 'Pier / Quay / Jetty', short: 'PIR', color: '#5e6469', shape: 'line', group: 'maritime' },
  boom: { label: 'Harbour Boom / Net', short: 'BOM', color: '#7d392b', shape: 'line', group: 'maritime', dashed: true },
  runway: { label: 'Runway / Airstrip', short: 'RWY', color: '#454a50', shape: 'line', group: 'maritime' },

  // Infrastructure Lines
  road: { label: 'Road / Taxiway', short: 'RD', color: '#8c8374', shape: 'line', group: 'infra' },
  rail: { label: 'Rail Spur / Track', short: 'RL', color: '#3d3935', shape: 'line', group: 'infra' },
  tunnel: { label: 'Tunnel / Gallery', short: 'TNL', color: '#473c2e', shape: 'line', group: 'infra', dashed: true },

  // Terrain & Areas
  zone: { label: 'Compound / Concrete Pad', short: 'PAD', color: '#a89f8e', shape: 'poly', group: 'terrain' },
  water: { label: 'Water Basin / Moat', short: 'WTR', color: '#4d7c94', shape: 'poly', group: 'terrain' },
  highground: { label: 'Ridge / High Ground', short: 'RDG', color: '#9c8b6e', shape: 'poly', group: 'terrain' },
  forest: { label: 'Wood / Tree Cover', short: 'WOD', color: '#5f7d52', shape: 'poly', group: 'terrain' },
};

export const POINT_KINDS: LocalFeatureKind[] = (Object.keys(LOCAL_FEATURE_META) as LocalFeatureKind[]).filter(
  (k) => LOCAL_FEATURE_META[k].shape === 'point'
);
export const LINE_KINDS: LocalFeatureKind[] = (Object.keys(LOCAL_FEATURE_META) as LocalFeatureKind[]).filter(
  (k) => LOCAL_FEATURE_META[k].shape === 'line'
);
export const POLY_KINDS: LocalFeatureKind[] = (Object.keys(LOCAL_FEATURE_META) as LocalFeatureKind[]).filter(
  (k) => LOCAL_FEATURE_META[k].shape === 'poly'
);

export interface ThemePalette {
  id: LocalPlanTheme;
  label: string;
  bgSea: string;
  bgLand: string;
  landFill: string;
  landStroke: string;
  grid: string;
  gridMajor: string;
  labelText: string;
  labelHalo: string;
  accent: string;
}

export const LOCAL_PLAN_THEMES: Record<LocalPlanTheme, ThemePalette> = {
  parchment: {
    id: 'parchment',
    label: 'Parchment',
    bgSea: '#8ea6b5',
    bgLand: '#ddd3bd',
    landFill: '#e8dec8',
    landStroke: '#6b5e4a',
    grid: 'rgba(42, 36, 28, 0.11)',
    gridMajor: 'rgba(42, 36, 28, 0.24)',
    labelText: '#241d15',
    labelHalo: 'rgba(244, 238, 224, 0.92)',
    accent: '#9c732e',
  },
  blueprint: {
    id: 'blueprint',
    label: 'Blueprint',
    bgSea: '#0f2842',
    bgLand: '#143252',
    landFill: '#1a3f66',
    landStroke: '#9ec5e8',
    grid: 'rgba(176, 214, 248, 0.14)',
    gridMajor: 'rgba(176, 214, 248, 0.28)',
    labelText: '#eef6ff',
    labelHalo: 'rgba(12, 30, 50, 0.92)',
    accent: '#7cd1ff',
  },
  night: {
    id: 'night',
    label: 'Night Ops',
    bgSea: '#141c24',
    bgLand: '#1e242a',
    landFill: '#282f36',
    landStroke: '#6d7a88',
    grid: 'rgba(180, 198, 216, 0.08)',
    gridMajor: 'rgba(180, 198, 216, 0.18)',
    labelText: '#e9eef4',
    labelHalo: 'rgba(16, 20, 24, 0.92)',
    accent: '#e0b86b',
  },
};

export const LOCAL_TEMPLATE_META: Record<
  LocalPlanTemplateId,
  { label: string; subtitle: string; bgMode: 'sea' | 'land'; extent: [number, number] }
> = {
  fob: {
    label: 'Forward Operating Base (FOB)',
    subtitle: 'Perimeter wall, gate, TOC/HQ, barracks, fuel farm, helipad & mortar pit',
    bgMode: 'land',
    extent: [1200, 900],
  },
  inland_fort: {
    label: 'Fortress / Citadel',
    subtitle: 'Bastion walls, trench ring, overlapping batteries, keep & underground tunnels',
    bgMode: 'land',
    extent: [1600, 1200],
  },
  port: {
    label: 'Naval Port / Harbour',
    subtitle: 'Coastline, piers, dock cranes, warehouses, fuel tanks, rail spur & harbour boom',
    bgMode: 'sea',
    extent: [2600, 1900],
  },
  airfield: {
    label: 'Airfield / Forward Strip',
    subtitle: 'Main runway, taxiway apron, hangars, fuel farm, control tower & AA bunkers',
    bgMode: 'land',
    extent: [3000, 1900],
  },
  coastal_fort: {
    label: 'Coastal Headland Fort',
    subtitle: 'Sea approach, headland batteries, island fort, submarine gallery & magazine',
    bgMode: 'sea',
    extent: [4200, 3000],
  },
  blank: {
    label: 'Blank Drafting Grid',
    subtitle: 'Clean empty canvas ready to sketch any site from scratch',
    bgMode: 'land',
    extent: [1600, 1200],
  },
};

export function templateForNodeCategory(cat?: NodeCategory): LocalPlanTemplateId {
  switch (cat) {
    case 'depot':
    case 'crossing':
    case 'site':
      return 'fob';
    case 'base':
      return 'port';
    case 'airfield':
      return 'airfield';
    case 'fort':
      return 'inland_fort';
    case 'industry':
    case 'oil':
    case 'mine':
      return 'port';
    default:
      return 'blank';
  }
}

function f(spec: Omit<LocalPlanFeature, 'id'>): LocalPlanFeature {
  return { id: makeId('feat'), ...spec };
}

export function buildLocalPlanFromTemplate(
  templateId: LocalPlanTemplateId,
  name: string,
  planId = makeId('plan')
): LocalPlan {
  const cleanName = name.trim() || LOCAL_TEMPLATE_META[templateId].label;

  if (templateId === 'fob') {
    return {
      id: planId,
      name: `${cleanName} — FOB Layout`,
      sub: 'Forward Operating Base · scale in metres',
      extent: [1200, 900],
      bgMode: 'land',
      theme: 'parchment',
      gridStep: 50,
      templateId,
      coast: [],
      features: [
        f({ k: 'zone', n: 'Inner Compound', poly: [[300, 210], [900, 210], [900, 690], [300, 690]], color: '#c9bfab' }),
        f({ k: 'wall', n: 'Hesco Perimeter', pts: [[280, 190], [920, 190], [920, 710], [560, 710]] }),
        f({ k: 'wall', n: 'South Wall', pts: [[480, 710], [280, 710], [280, 190]] }),
        f({ k: 'fence', n: 'Outer Wire', pts: [[235, 145], [965, 145], [965, 755], [235, 755], [235, 145]] }),
        f({ k: 'road', n: 'MSR Approach', pts: [[520, 880], [520, 440], [740, 440], [740, 310]], strokeW: 16 }),
        f({ k: 'gate', n: 'Main ECP Gate', at: [520, 710], w: 64, h: 24 }),
        f({ k: 'hq', n: 'Command TOC', at: [520, 430], w: 86, h: 52, t: 'Operations center, comms mast, and planning room.' }),
        f({ k: 'barracks', n: 'North Barracks', at: [440, 285], w: 120, h: 40 }),
        f({ k: 'barracks', n: 'West Quarters', at: [380, 470], w: 42, h: 110 }),
        f({ k: 'warehouse', n: 'Supply Yard', at: [690, 565], w: 110, h: 52 }),
        f({ k: 'fuel', n: 'Fuel Bladder Farm', at: [815, 565], w: 62, h: 62 }),
        f({ k: 'magazine', n: 'ASP Ammo Bunker', at: [815, 290], w: 64, h: 40 }),
        f({ k: 'helipad', n: 'LZ Eagle', at: [700, 305], w: 72, h: 72, t: 'Heavy lift & medevac pad.' }),
        f({ k: 'tower', n: 'NW Watch Tower', at: [285, 195], face: 225, spread: 140, range: 260 }),
        f({ k: 'tower', n: 'NE Watch Tower', at: [915, 195], face: 315, spread: 140, range: 260 }),
        f({ k: 'artillery', n: 'Mortar Pit', at: [410, 620], face: 20, spread: 110, range: 480 }),
      ],
    };
  }

  if (templateId === 'inland_fort') {
    return {
      id: planId,
      name: `${cleanName} — Fortress Plan`,
      sub: 'Bastion fortress & outer defense works · scale in metres',
      extent: [1600, 1200],
      bgMode: 'land',
      theme: 'parchment',
      gridStep: 100,
      templateId,
      coast: [],
      features: [
        f({ k: 'highground', n: 'Citadel Ridge', poly: [[450, 310], [1150, 290], [1260, 610], [1080, 910], [490, 880], [340, 580]] }),
        f({ k: 'water', n: 'Dry / Wet Moat', poly: [[530, 390], [1070, 390], [1070, 810], [530, 810]], color: '#618294' }),
        f({ k: 'islandfort', n: 'Inner Citadel', poly: [[600, 460], [1000, 460], [1000, 740], [600, 740]] }),
        f({ k: 'trench', n: 'Outer Trench Line', pts: [[260, 480], [440, 220], [1180, 210], [1360, 560], [1210, 960]] }),
        f({ k: 'road', n: 'Supply Causeway', pts: [[800, 1170], [800, 600]] }),
        f({ k: 'tunnel', n: 'East Sappers Gallery', pts: [[940, 600], [1260, 590]] }),
        f({ k: 'hq', n: 'Citadel Keep', at: [800, 560], w: 96, h: 64 }),
        f({ k: 'magazine', n: 'Deep Magazine', at: [790, 665], w: 68, h: 38 }),
        f({ k: 'battery', n: 'North Bastion', at: [620, 470], face: 270, spread: 110, range: 650, retract: 1 }),
        f({ k: 'battery', n: 'NE Bastion', at: [980, 470], face: 320, spread: 110, range: 650, retract: 1 }),
        f({ k: 'battery', n: 'SW Bastion', at: [620, 730], face: 145, spread: 110, range: 650, retract: 1 }),
        f({ k: 'battery', n: 'SE Bastion', at: [980, 730], face: 35, spread: 110, range: 650, retract: 1 }),
        f({ k: 'gate', n: 'South Gatehouse', at: [800, 810], w: 72, h: 28 }),
      ],
    };
  }

  if (templateId === 'port') {
    return {
      id: planId,
      name: `${cleanName} — Port & Quay`,
      sub: 'Harbour infrastructure, berths & defenses · scale in metres',
      extent: [2600, 1900],
      bgMode: 'sea',
      theme: 'parchment',
      gridStep: 200,
      templateId,
      coast: [
        [
          [0, 0],
          [2600, 0],
          [2600, 720],
          [2120, 760],
          [1760, 840],
          [1300, 820],
          [820, 860],
          [420, 780],
          [0, 850],
        ],
      ],
      features: [
        f({ k: 'zone', n: 'Concrete Quay Apron', poly: [[520, 620], [1860, 620], [1860, 830], [520, 830]], color: '#c0bab0' }),
        f({ k: 'pier', n: 'West Deepwater Pier', pts: [[820, 830], [820, 1340]], strokeW: 26 }),
        f({ k: 'pier', n: 'East Cargo Pier', pts: [[1480, 830], [1480, 1380]], strokeW: 26 }),
        f({ k: 'wall', n: 'Outer Breakwater', pts: [[240, 1490], [920, 1580], [1220, 1520]], strokeW: 22 }),
        f({ k: 'boom', n: 'Harbour Net Boom', pts: [[1240, 1510], [1860, 1510]] }),
        f({ k: 'rail', n: 'Port Rail Spur', pts: [[0, 480], [900, 560], [1880, 560], [2600, 460]] }),
        f({ k: 'road', n: 'Dockside Haul Road', pts: [[120, 660], [2420, 660]] }),
        f({ k: 'warehouse', n: 'Transit Shed A', at: [720, 500], w: 180, h: 72 }),
        f({ k: 'warehouse', n: 'Transit Shed B', at: [1180, 500], w: 180, h: 72 }),
        f({ k: 'fuel', n: 'Bunker Fuel Farm', at: [1760, 430], w: 140, h: 120 }),
        f({ k: 'crane', n: 'Gantry 1', at: [820, 1020], w: 50, h: 66 }),
        f({ k: 'crane', n: 'Gantry 2', at: [1480, 1040], w: 50, h: 66 }),
        f({ k: 'anchor', n: 'Berth Alpha', at: [1120, 1180] }),
        f({ k: 'anchor', n: 'Berth Bravo', at: [1760, 1220] }),
        f({ k: 'hq', n: 'Harbour Master HQ', at: [1460, 520], w: 110, h: 66 }),
        f({ k: 'battery', n: 'Breakwater Battery', at: [420, 1510], face: 85, spread: 120, range: 900, retract: 1 }),
      ],
    };
  }

  if (templateId === 'airfield') {
    return {
      id: planId,
      name: `${cleanName} — Airfield Plan`,
      sub: 'Runway, taxiway apron, hangars & air defense · scale in metres',
      extent: [3000, 1900],
      bgMode: 'land',
      theme: 'parchment',
      gridStep: 250,
      templateId,
      coast: [],
      features: [
        f({ k: 'fence', n: 'Airfield Perimeter', pts: [[160, 180], [2840, 180], [2840, 1720], [160, 1720], [160, 180]] }),
        f({ k: 'zone', n: 'Parking Apron', poly: [[880, 560], [2120, 560], [2120, 820], [880, 820]], color: '#beb8ad' }),
        f({ k: 'runway', n: 'Runway 09 / 27 (2400m)', pts: [[300, 1220], [2700, 1220]], strokeW: 36 }),
        f({ k: 'road', n: 'Taxiway Loop', pts: [[480, 1220], [560, 960], [2440, 960], [2520, 1220]], strokeW: 18 }),
        f({ k: 'road', n: 'Apron Connector W', pts: [[1020, 960], [1020, 820]], strokeW: 16 }),
        f({ k: 'road', n: 'Apron Connector E', pts: [[1980, 960], [1980, 820]], strokeW: 16 }),
        f({ k: 'warehouse', n: 'Hangar 1', at: [1040, 480], w: 190, h: 96 }),
        f({ k: 'warehouse', n: 'Hangar 2', at: [1340, 480], w: 190, h: 96 }),
        f({ k: 'warehouse', n: 'Maintenance Bay', at: [1640, 480], w: 190, h: 96 }),
        f({ k: 'tower', n: 'Control Tower & Radar', at: [1940, 500], face: 90, spread: 360, range: 650 }),
        f({ k: 'fuel', n: 'Avgas Tank Farm', at: [2320, 660], w: 120, h: 120 }),
        f({ k: 'helipad', n: 'SAR Pad', at: [640, 690], w: 96, h: 96 }),
        f({ k: 'barracks', n: 'Crew Quarters', at: [1360, 310], w: 220, h: 70 }),
        f({ k: 'bunker', n: 'AA Pit West', at: [280, 1490], face: 270, spread: 360, range: 480 }),
        f({ k: 'bunker', n: 'AA Pit East', at: [2720, 1490], face: 270, spread: 360, range: 480 }),
      ],
    };
  }

  if (templateId === 'coastal_fort') {
    return {
      id: planId,
      name: `${cleanName} — Coastal Fort`,
      sub: 'Headland batteries, island citadel & sea galleries · scale in metres',
      extent: [4200, 3000],
      bgMode: 'sea',
      theme: 'parchment',
      gridStep: 500,
      templateId,
      coast: [
        [
          [0, 600],
          [1100, 480],
          [2250, 740],
          [2700, 1280],
          [2100, 1980],
          [980, 2150],
          [0, 2320],
        ],
      ],
      features: [
        f({ k: 'islandfort', n: 'Sea Island Fort', poly: [[3120, 1220], [3490, 1180], [3580, 1480], [3260, 1620], [3060, 1460]] }),
        f({ k: 'boom', n: 'Channel Boom', pts: [[2660, 1320], [3080, 1430]] }),
        f({ k: 'tunnel', n: 'Ammo Gallery', pts: [[1640, 1340], [2340, 1180]] }),
        f({ k: 'battery', n: 'North Casemate', at: [2340, 1180], face: 10, spread: 95, range: 1500, retract: 1 }),
        f({ k: 'superbattery', n: 'Inland Super-Battery', at: [1480, 1080], face: 20, spread: 115, range: 2400, retract: 1 }),
        f({ k: 'magazine', n: 'Central Vault', at: [1640, 1340], w: 120, h: 76 }),
        f({ k: 'subgallery', n: 'Submarine Pen', at: [2120, 1890], w: 150, h: 66 }),
        f({ k: 'anchor', n: 'Deep Anchorage', at: [3050, 2140] }),
      ],
    };
  }

  // Blank canvas
  return {
    id: planId,
    name: `${cleanName} — Local Plan`,
    sub: 'Custom metre-scale tactical plan · pick a template or start drawing',
    extent: [1600, 1200],
    bgMode: 'land',
    theme: 'parchment',
    gridStep: 100,
    templateId: 'blank',
    coast: [],
    features: [],
  };
}

export function polyCentroid(pts: [number, number][]): [number, number] {
  if (!pts.length) return [0, 0];
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
  }
  return [x / pts.length, y / pts.length];
}

export function polylineLengthM(pts: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return total;
}

export function distToSegM(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function snapMetre(val: number, step: number): number {
  if (step <= 0) return Math.round(val);
  return Math.round(val / step) * step;
}

export function rectToPoly(x1: number, y1: number, x2: number, y2: number): [number, number][] {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
}

// ── GAUGE-INSPIRED HEADLESS BASE READINESS & MICRO-SIMULATION EVALUATOR ───

const FIRING_ARC_KINDS = new Set<LocalFeatureKind>([
  'battery',
  'superbattery',
  'artillery',
  'bunker',
  'tower',
]);

const CONDUIT_KINDS = new Set<LocalFeatureKind>([
  'road',
  'rail',
  'pier',
  'tunnel',
  'runway',
  'boom',
]);

/**
 * Computes angular firing-sector coverage (0..100%) around a 360-degree compass
 * using 72 five-degree buckets across all directional weapons and observation towers.
 */
function computeFiringArcCoveragePct(features: LocalPlanFeature[]): number {
  const buckets = new Uint8Array(72);
  let anyArc = false;

  for (const feat of features) {
    const meta = LOCAL_FEATURE_META[feat.k];
    const hasExplicitArc =
      typeof feat.face === 'number' ||
      typeof feat.spread === 'number' ||
      typeof feat.range === 'number';
    if (!hasExplicitArc && !meta?.hasArc && !FIRING_ARC_KINDS.has(feat.k)) {
      continue;
    }

    const spread = Math.max(
      0,
      Math.min(360, feat.spread ?? meta?.defaultSpread ?? (feat.k === 'tower' ? 360 : 90))
    );
    if (spread <= 0) continue;

    anyArc = true;
    if (spread >= 360) {
      buckets.fill(1);
      continue;
    }

    const face = (((feat.face ?? 0) % 360) + 360) % 360;
    const half = spread / 2;
    for (let i = 0; i < 72; i++) {
      const deg = i * 5 + 2.5;
      let diff = Math.abs(deg - face);
      if (diff > 180) diff = 360 - diff;
      if (diff <= half) {
        buckets[i] = 1;
      }
    }
  }

  if (!anyArc) return 0;
  let covered = 0;
  for (let i = 0; i < 72; i++) {
    if (buckets[i]) covered++;
  }
  return Math.round((covered / 72) * 100);
}

/**
 * Headless tactical blueprint evaluator: inspects fortifications, logistics, command,
 * firing sectors, and fuel/ammo balance to produce deterministic wargame modifiers
 * (`defenseMultiplier` 1.0..1.65, `supplyRadiusBonusKm` 0..160, `reconRadiusKm` 0..220).
 */
export function evaluateLocalPlanReadiness(
  plan: LocalPlan | null | undefined
): LocalPlanReadiness {
  const features = plan?.features || [];
  if (!plan || features.length === 0) {
    return {
      defenseScore: 0,
      defenseMultiplier: 1.0,
      supplyCapacity: 0,
      supplyRadiusBonusKm: 0,
      reconRadiusKm: 0,
      powerBalance: 0,
      firingArcCoveragePct: 0,
      garrisonCapacity: 0,
      featureCount: 0,
      bottlenecks: ['No tactical structures drafted yet'],
      grade: 'D',
    };
  }

  const counts: Partial<Record<LocalFeatureKind, number>> = {};
  let defenseRaw = 0;
  let supplyRaw = 0;
  let reconKm = 0;
  let powerSupply = 0;
  let powerDemand = 0;
  let garrisonCapacity = 0;

  for (const feat of features) {
    counts[feat.k] = (counts[feat.k] || 0) + 1;
    const lineLenFactor =
      feat.pts && feat.pts.length >= 2
        ? Math.min(2.0, Math.max(0.6, polylineLengthM(feat.pts) / 500))
        : 1;

    switch (feat.k) {
      // Defense works
      case 'superbattery':
        defenseRaw += 22;
        powerDemand += 18;
        garrisonCapacity += 180;
        reconKm += 12;
        break;
      case 'battery':
        defenseRaw += 14;
        powerDemand += 10;
        garrisonCapacity += 120;
        break;
      case 'artillery':
        defenseRaw += 11;
        powerDemand += 8;
        garrisonCapacity += 90;
        break;
      case 'bunker':
        defenseRaw += 8;
        powerDemand += 4;
        garrisonCapacity += 70;
        break;
      case 'tower':
        defenseRaw += 6;
        powerDemand += 4;
        garrisonCapacity += 25;
        reconKm += 55;
        break;
      case 'islandfort':
        defenseRaw += 18;
        powerDemand += 8;
        garrisonCapacity += 350;
        reconKm += 18;
        break;
      case 'wall':
        defenseRaw += Math.round(7 * lineLenFactor);
        powerDemand += 1;
        break;
      case 'trench':
        defenseRaw += Math.round(6 * lineLenFactor);
        powerDemand += 1;
        garrisonCapacity += 40;
        break;
      case 'gate':
        defenseRaw += 5;
        powerDemand += 2;
        garrisonCapacity += 40;
        break;
      case 'boom':
        defenseRaw += 9;
        powerDemand += 2;
        break;
      case 'fence':
        defenseRaw += 3;
        break;

      // Logistics & Infrastructure
      case 'warehouse':
        supplyRaw += 18;
        powerSupply += 14;
        break;
      case 'fuel':
        supplyRaw += 22;
        powerSupply += 28;
        break;
      case 'magazine':
        supplyRaw += 14;
        defenseRaw += 6;
        powerSupply += 12;
        break;
      case 'pier':
        supplyRaw += 16;
        powerSupply += 16;
        break;
      case 'crane':
        supplyRaw += 9;
        powerSupply += 8;
        powerDemand += 3;
        break;
      case 'rail':
        supplyRaw += Math.round(16 * Math.min(1.6, lineLenFactor));
        powerSupply += 18;
        break;
      case 'road':
        supplyRaw += 8;
        powerSupply += 6;
        break;
      case 'runway':
        supplyRaw += 14;
        powerDemand += 10;
        reconKm += 75;
        break;
      case 'helipad':
        supplyRaw += 9;
        powerDemand += 6;
        reconKm += 40;
        break;
      case 'anchor':
        supplyRaw += 8;
        powerSupply += 6;
        break;
      case 'tunnel':
        defenseRaw += 5;
        supplyRaw += 6;
        powerSupply += 4;
        break;

      // Command & Special Facilities
      case 'hq':
        defenseRaw += 10;
        supplyRaw += 12;
        powerSupply += 6;
        powerDemand += 8;
        reconKm += 50;
        garrisonCapacity += 150;
        break;
      case 'barracks':
        defenseRaw += 6;
        powerDemand += 6;
        garrisonCapacity += 420;
        break;
      case 'subgallery':
        defenseRaw += 12;
        supplyRaw += 10;
        powerDemand += 10;
        garrisonCapacity += 220;
        break;
      case 'seaplanecave':
        defenseRaw += 8;
        supplyRaw += 8;
        powerDemand += 8;
        reconKm += 55;
        garrisonCapacity += 120;
        break;

      default:
        break;
    }
  }

  const firingArcCoveragePct = computeFiringArcCoveragePct(features);
  const heavyWeaponsCount =
    (counts.battery || 0) + (counts.superbattery || 0) + (counts.artillery || 0);
  const airOrPortCount =
    (counts.runway || 0) +
    (counts.helipad || 0) +
    (counts.pier || 0) +
    (counts.subgallery || 0) +
    (counts.seaplanecave || 0);
  const hasDefenseWorks =
    heavyWeaponsCount > 0 ||
    (counts.bunker || 0) > 0 ||
    (counts.islandfort || 0) > 0 ||
    (counts.wall || 0) > 0 ||
    (counts.trench || 0) > 0 ||
    (counts.tower || 0) > 0;

  const powerBalance = Math.round(powerSupply - powerDemand);
  const bottlenecks: string[] = [];

  if (!(counts.hq || 0)) {
    bottlenecks.push('No Command HQ/TOC');
  }
  if (heavyWeaponsCount > 0 && !(counts.magazine || 0)) {
    bottlenecks.push('Heavy batteries lack Magazine/Ammo Vault');
  }
  if (airOrPortCount > 0 && !(counts.fuel || 0)) {
    bottlenecks.push('No Fuel Farm for Airfield/Port');
  }
  if (hasDefenseWorks && firingArcCoveragePct < 50) {
    bottlenecks.push('Unprotected rear firing sector (<180° arc coverage)');
  }
  if (powerBalance < 0) {
    bottlenecks.push('Logistics & fuel deficit (add Fuel Farm, Warehouse, Pier, or Rail)');
  }
  if (
    features.length >= 3 &&
    !(counts.barracks || 0) &&
    !(counts.bunker || 0) &&
    !(counts.islandfort || 0)
  ) {
    bottlenecks.push('No Barracks or fortified Garrison quarters');
  }

  // Arc coverage reinforces static defenses; missing ammo vault penalizes heavy batteries
  const arcBonus = Math.round(firingArcCoveragePct * 0.16);
  const ammoPenalty = heavyWeaponsCount > 0 && !(counts.magazine || 0) ? 10 : 0;
  const hqPenalty = !(counts.hq || 0) && features.length >= 2 ? 6 : 0;

  const defenseScore = Math.max(0, Math.min(100, Math.round(defenseRaw + arcBonus - ammoPenalty - hqPenalty)));
  const defenseMultiplier = Number((1.0 + (defenseScore / 100) * 0.65).toFixed(2));
  const supplyCapacity = Math.max(0, Math.min(100, Math.round(supplyRaw)));
  const supplyRadiusBonusKm = Math.round((supplyCapacity / 100) * 160);
  const reconRadiusKm = Math.max(0, Math.min(220, Math.round(reconKm)));
  const roundedGarrison = Math.round(garrisonCapacity / 10) * 10;

  const reconNormalized = Math.min(100, (reconRadiusKm / 180) * 100);
  const overall =
    defenseScore * 0.45 +
    supplyCapacity * 0.35 +
    reconNormalized * 0.2 -
    bottlenecks.length * 5.5;

  const grade: 'A' | 'B' | 'C' | 'D' =
    overall >= 68 && bottlenecks.length <= 1
      ? 'A'
      : overall >= 46
        ? 'B'
        : overall >= 24
          ? 'C'
          : 'D';

  return {
    defenseScore,
    defenseMultiplier,
    supplyCapacity,
    supplyRadiusBonusKm,
    reconRadiusKm,
    powerBalance,
    firingArcCoveragePct,
    garrisonCapacity: roundedGarrison,
    featureCount: features.length,
    bottlenecks,
    grade,
  };
}

export interface LocalPlanMicroTick {
  tick: number;
  fuelFlowPerHr: number;
  ammoReadinessPct: number;
  powerLoadPct: number;
  radarSweepDeg: number;
  activeConduits: number;
  status: 'NOMINAL' | 'STRAINED' | 'CRITICAL';
}

/**
 * Lightweight deterministic fixed-tick base simulator inspired by GAUGE v0.1.
 * Allows LocalPlanModal to run a live operational pulse over drafted fortifications & logistics.
 */
export function stepLocalPlanMicroTick(plan: LocalPlan, tick: number): LocalPlanMicroTick {
  const safeTick = Math.max(0, Math.floor(tick));
  const readiness = evaluateLocalPlanReadiness(plan);
  const features = plan?.features || [];

  let fuelNodes = 0;
  let magazineNodes = 0;
  let heavyWeapons = 0;
  let logisticsHubs = 0;
  let activeConduits = 0;

  for (const feat of features) {
    if (feat.k === 'fuel') fuelNodes++;
    if (feat.k === 'magazine') magazineNodes++;
    if (feat.k === 'battery' || feat.k === 'superbattery' || feat.k === 'artillery') heavyWeapons++;
    if (feat.k === 'warehouse' || feat.k === 'pier' || feat.k === 'rail') logisticsHubs++;
    if (CONDUIT_KINDS.has(feat.k)) activeConduits++;
  }

  // Deterministic harmonic wave for operational tempo shifts
  const wave = Math.sin(safeTick * 0.55);
  const minorWave = Math.cos(safeTick * 0.35);

  const baseFuelFlow = fuelNodes * 42 + logisticsHubs * 14 + activeConduits * 6;
  const fuelFlowPerHr =
    features.length === 0
      ? 0
      : Math.max(0, Math.round(baseFuelFlow * (1 + wave * 0.08)));

  // Ammo readiness stays near 95% with adequate magazines, drops steadily under sustained firing without them
  let ammoBase = 96;
  if (features.length === 0) {
    ammoBase = 0;
  } else if (heavyWeapons > 0 && magazineNodes === 0) {
    ammoBase = Math.max(38, 66 - (safeTick % 12) * 2.2);
  } else if (heavyWeapons > magazineNodes * 3) {
    ammoBase = 80 + minorWave * 5;
  } else {
    ammoBase = 94 + minorWave * 4;
  }
  const ammoReadinessPct = Math.max(0, Math.min(100, Math.round(ammoBase)));

  // Power / logistics load % (100% = fully saturated; >100% = overloaded)
  const supplyBasis = Math.max(12, readiness.supplyCapacity + Math.max(0, readiness.powerBalance));
  const demandBasis = Math.max(
    0,
    supplyBasis - readiness.powerBalance + heavyWeapons * 4
  );
  const rawLoad =
    features.length === 0
      ? 0
      : (demandBasis / Math.max(10, supplyBasis)) * 78 + wave * 6;
  const powerLoadPct = Math.max(0, Math.min(150, Math.round(rawLoad)));

  const sweepSpeed = readiness.reconRadiusKm > 0 ? 24 : 12;
  const radarSweepDeg = (safeTick * sweepSpeed) % 360;

  let status: 'NOMINAL' | 'STRAINED' | 'CRITICAL' = 'NOMINAL';
  if (
    features.length === 0 ||
    powerLoadPct > 110 ||
    ammoReadinessPct < 55 ||
    readiness.powerBalance < -20
  ) {
    status = 'CRITICAL';
  } else if (
    powerLoadPct > 85 ||
    ammoReadinessPct < 78 ||
    readiness.powerBalance < 0 ||
    readiness.bottlenecks.length >= 3
  ) {
    status = 'STRAINED';
  }

  return {
    tick: safeTick,
    fuelFlowPerHr,
    ammoReadinessPct,
    powerLoadPct,
    radarSweepDeg,
    activeConduits,
    status,
  };
}

