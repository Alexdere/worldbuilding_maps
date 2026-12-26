import economyRaw from './economy.json';
import fortsRaw from './forts.json';
import localPlansRaw from './localPlans.json';
import loreRaw from './lore.json';
import militaryRaw from './military.json';
import placesRaw from './places.json';
import powersRaw from './powers.json';
import { DEFAULT_GROWTH_CONFIG } from '../engine/math';
import { createStarterScenarios } from '../engine/scenarios';
import { buildCoupledFrontFromArc } from '../engine/topology';
import {
  buildBiskraFortPlan,
  buildExpandedTimeline124,
  buildIteration124Age,
} from './iteration124';
import { mergeAges110to155IntoArrays } from './ages110to155';
import type {
  AgeEra,
  BookmarkView,
  CatalogItem,
  CoupledFront,
  EntityGroup,
  FactionId,
  GraphEdge,
  LayerKey,
  LensId,
  LocalPlan,
  LonLat,
  MapLine,
  MapNode,
  MapStyleId,
  MapZone,
  MilitaryUnit,
  PowerEntry,
  RegionEntry,
  ReviewStatus,
  TimelineEvent,
  UnitType,
  WorldState,
} from '../types/world';

export const FACTION_COLORS: Record<string, string> = {
  ...militaryRaw.SIDE,
  compact: '#6d4f9c',
  turkey: '#b8502b',
  greece: '#2f6d9e',
  spain: '#a07c1c',
  france: '#2f3f8a',
  host: '#8c6d3f',
  hungary: '#4a7c59',
  vienna_linz: '#5a6e7f',
  rebels: '#a8493c',
  independent: '#6f685f',
  tribes: '#7c5c3e',
  guerrillas: '#5a6b47',
  pirates: '#6b4254',
  gangs: '#7a4d3a',
  other: '#5c6e3c',
  plan: '#8a7a4e',
};

export const FACTION_LABELS: Record<string, string> = {
  compact: 'The Compact',
  turkey: 'Turkey',
  greece: 'Greece',
  spain: 'Spain',
  france: 'France',
  host: 'The Host',
  hungary: 'Hungary',
  vienna_linz: 'Vienna–Linz',
  rebels: 'Rebels',
  independent: 'Independent / Local',
  tribes: 'Local Tribes',
  guerrillas: 'Guerrillas / Irregulars',
  pirates: 'Pirates / Corsairs',
  gangs: 'Local Gangs / Warlords',
  other: 'Neutral / Other',
  plan: 'Draft / Plan',
};

export const NON_ALIGNED_FACTIONS = new Set<string>([
  'independent',
  'tribes',
  'guerrillas',
  'pirates',
  'gangs',
  'rebels',
]);

export function isNonAlignedFaction(side?: string): boolean {
  return Boolean(side && NON_ALIGNED_FACTIONS.has(side));
}

export const LOCAL_FORCE_POSTURES: Record<string, string> = {
  neutral: 'Neutral / Watchful',
  defending: 'Defending Home Ground',
  raiding: 'Raiding / Opportunistic',
  smuggling: 'Trading / Smuggling',
  mercenary: 'For Hire / Mercenary',
  hostile: 'Hostile to Outsiders',
  allied_local: 'Leans Friendly (Local)',
};

/**
 * Data-driven diplomatic stance table so the wargame AI respects alliances
 * instead of attacking friendly forces (e.g. Compact attacking Greece).
 */
export const FACTION_ALLIES: Record<string, string[]> = {
  compact: ['greece', 'vienna_linz', 'hungary'],
  greece: ['compact'],
  vienna_linz: ['compact'],
  hungary: ['compact'],
  turkey: [],
  spain: ['rebels'],
  rebels: ['spain'],
  france: [],
  host: [],
  independent: [],
  tribes: [],
  guerrillas: [],
  pirates: [],
  gangs: [],
  other: [],
  plan: [],
};

export function areFactionsAllied(a: string, b: string): boolean {
  if (!a || !b || a === b) return true;
  if (a === 'plan' || b === 'plan') return true;
  return Boolean(FACTION_ALLIES[a]?.includes(b) || FACTION_ALLIES[b]?.includes(a));
}

export const REVIEW_STATUS_META: Record<
  ReviewStatus,
  { label: string; short: string; color: string; bg: string }
> = {
  canon: { label: 'Confirmed Canon', short: 'Canon', color: '#8ab886', bg: 'rgba(138,184,134,0.14)' },
  unsure: { label: 'Not Sure / Check', short: 'Unsure', color: '#e5a84b', bg: 'rgba(229,168,75,0.18)' },
  out_of_place: {
    label: 'Out of Place / Wrong Spot',
    short: 'Out of Place',
    color: '#de7352',
    bg: 'rgba(222,115,82,0.18)',
  },
  rework: { label: 'Needs Rework', short: 'Rework', color: '#d45b7a', bg: 'rgba(212,91,122,0.18)' },
};

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  ...(militaryRaw.TYPES as Record<UnitType, string>),
  tribe: 'Tribe / Clan Band',
  guerrilla: 'Guerrilla / Irregular',
  pirate: 'Pirate / Corsair',
  gang: 'Gang / Local Warlord',
};

export const IND_COLORS: Record<string, string> = economyRaw.INDC;
export const IND_LABELS: Record<string, string> = economyRaw.INDN;
export const SERV_COLORS: Record<string, string> = militaryRaw.SERVC;
export const SERV_LABELS: Record<string, string> = militaryRaw.SERVN;
export const DEPOT_REACH_KM: Record<string, number> = militaryRaw.REACH;
export const TIER_STYLES: Record<string, { o: number; c: string }> = economyRaw.TIERC;
export const TIER_LABELS: Record<string, string> = economyRaw.TIERN;
export const CARGO_COLORS: Record<string, string> = economyRaw.CARGOC;
export const OIL_COLORS: Record<string, string> = economyRaw.OILC;
export const FOURTH_STYLES: Record<string, { o: number; c: string; s: string }> = loreRaw.FOURTHC;
export const FOURTH_LABELS: Record<string, string> = loreRaw.FOURTHN;
export const SEAL_COLORS: Record<string, string> = loreRaw.SEALC;
export const HOUSE_COLORS: Record<string, string> = loreRaw.HOUSEC;
export const HOUSE_LABELS: Record<string, string> = loreRaw.HOUSEN;
export const SEASONS: string[] = powersRaw.SEASONS;
export const POWER_FIELDS: [string, string][] = powersRaw.POWF as [string, string][];
export const POWER_TECHS: (keyof PowerEntry['tech'])[] =
  powersRaw.POWT as (keyof PowerEntry['tech'])[];
export const MAP_STYLE_META: Record<
  MapStyleId,
  {
    id: MapStyleId;
    name: string;
    short: string;
    subtitle: string;
    swatches: [string, string, string];
  }
> = {
  maritime: {
    id: 'maritime',
    name: 'Admiralty Chart',
    short: 'Admiralty',
    subtitle: 'Classic ivory nautical sea chart with rhumb lines, compass roses & sea lanes',
    swatches: ['#f2f2ea', '#dfd6c1', '#3f6880'],
  },
  biome: {
    id: 'biome',
    name: 'Biomes & Weather',
    short: 'Biomes',
    subtitle: 'Natural climate zones, alpine snow, Sahara dunes, watersheds & live wind/sea currents',
    swatches: ['#6391ac', '#96ad84', '#deb982'],
  },
  resource: {
    id: 'resource',
    name: 'Resources & Trade',
    short: 'Resources',
    subtitle: 'Deep slate economic atlas spotlighting oil basins, iron/coal belts & grain bowls',
    swatches: ['#2b3b48', '#474c51', '#e0a94a'],
  },
  gallery: {
    id: 'gallery',
    name: 'Painted Folio',
    short: 'Folio',
    subtitle: 'Seamless sunlit vellum & painterly teal seas with 1-click Clean Art showcase',
    swatches: ['#7e9fb1', '#efe6d4', '#b89458'],
  },
  imperial: {
    id: 'imperial',
    name: 'Grand Strategy Folio',
    short: 'Strategy',
    subtitle: 'Illuminated hand-painted parchment, copperplate wave engraving & bold political borders',
    swatches: ['#466c7a', '#eadcc2', '#8f5e36'],
  },
  warroom: {
    id: 'warroom',
    name: 'War Room Command',
    short: 'War Room',
    subtitle: 'Dark woven-linen command table with illuminated fronts, naval grid & live supply pulses',
    swatches: ['#121d2b', '#2b3332', '#e0a94a'],
  },
  satellite_ops: {
    id: 'satellite_ops',
    name: 'High-Res Satellite',
    short: 'Satellite',
    subtitle: 'Live Esri Satellite / Topo high-res tile underlay blended with crisp tactical overlays',
    swatches: ['#1d3849', '#5a6b52', '#c8a86b'],
  },
  tactical: {
    id: 'tactical',
    name: 'Tactical Slate',
    short: 'Tactical',
    subtitle: 'Calm desaturated slate-stone engineered for NATO counters, fronts & supply',
    swatches: ['#9bb0bd', '#e3dfd6', '#5c554c'],
  },
  pastel_relief: {
    id: 'pastel_relief',
    name: 'Dusk Relief',
    short: 'Dusk',
    subtitle: 'Soft dark pastel terrain map highlighting mountain height, ridges & valleys',
    swatches: ['#1d2836', '#4a505e', '#c8a89d'],
  },
};

export const WIDER_BOOKMARKS: BookmarkView[] = [
  { id: 'hemisphere', label: 'Wider World (Europe–Africa–East)', lon: 18.0, lat: 36.5, zoom: 0.65 },
  { id: 'atlantic', label: 'Atlantic & Western Europe', lon: -4.5, lat: 42.5, zoom: 1.35 },
  { id: 'north_europe', label: 'Northern & Central Europe', lon: 12.5, lat: 50.5, zoom: 1.5 },
  { id: 'middle_east', label: 'Levant, Arabia & Persia', lon: 43.5, lat: 30.5, zoom: 1.35 },
  { id: 'sahara_nile', label: 'Sahara, Maghreb & Nile', lon: 14.0, lat: 24.5, zoom: 1.25 },
];

export const BOOKMARKS: BookmarkView[] = [
  ...WIDER_BOOKMARKS,
  ...(placesRaw.VIEWS as BookmarkView[]),
];

export const EXTENDED_SEAS: [string, LonLat, number][] = [
  ['NORTH ATLANTIC OCEAN', [-16.0, 41.5], 14],
  ['NORWEGIAN SEA', [-3.0, 63.0], 12],
  ['BAY OF BISCAY', [-5.8, 45.2], 10],
  ['NORTH SEA', [3.2, 56.2], 11],
  ['BALTIC SEA', [19.4, 57.6], 10],
  ['RED SEA', [38.2, 21.4], 11],
  ['PERSIAN GULF', [51.2, 26.8], 10],
  ['CASPIAN SEA', [50.8, 41.8], 11],
  ['ARAL SEA', [59.8, 45.0], 10],
  ['ARABIAN SEA', [57.5, 16.5], 12],
  ['GULF OF ADEN', [48.0, 12.8], 10],
  ['GULF OF GUINEA', [2.5, 4.8], 11],
  ['SAHARA', [10.5, 23.2], 15],
  ['SAHEL', [12.0, 14.5], 11],
  ['ARABIAN DESERT', [45.5, 23.5], 13],
];

export const WIDER_WORLD_CAPITALS: { name: string; lon: number; lat: number; major?: boolean }[] = [
  { name: 'Reykjavik', lon: -21.94, lat: 64.15 },
  { name: 'London', lon: -0.12, lat: 51.51, major: true },
  { name: 'Dublin', lon: -6.26, lat: 53.35 },
  { name: 'Oslo', lon: 10.75, lat: 59.91 },
  { name: 'Stockholm', lon: 18.07, lat: 59.33 },
  { name: 'Helsinki', lon: 24.94, lat: 60.17 },
  { name: 'Copenhagen', lon: 12.57, lat: 55.68 },
  { name: 'Amsterdam', lon: 4.9, lat: 52.37 },
  { name: 'Brussels', lon: 4.35, lat: 50.85 },
  { name: 'Zurich', lon: 8.54, lat: 47.37 },
  { name: 'Paris', lon: 2.35, lat: 48.86, major: true },
  { name: 'Lisbon', lon: -9.14, lat: 38.72, major: true },
  { name: 'Madrid', lon: -3.7, lat: 40.42, major: true },
  { name: 'Berlin', lon: 13.4, lat: 52.52, major: true },
  { name: 'Vienna', lon: 16.37, lat: 48.21 },
  { name: 'Warsaw', lon: 21.01, lat: 52.23, major: true },
  { name: 'Moscow', lon: 37.62, lat: 55.76, major: true },
  { name: 'Volgograd', lon: 44.51, lat: 48.7 },
  { name: 'Kyiv', lon: 30.52, lat: 50.45, major: true },
  { name: 'Minsk', lon: 27.56, lat: 53.9 },
  { name: 'Prague', lon: 14.43, lat: 50.08 },
  { name: 'Budapest', lon: 19.04, lat: 47.5 },
  { name: 'Tbilisi', lon: 44.78, lat: 41.72 },
  { name: 'Yerevan', lon: 44.51, lat: 40.18 },
  { name: 'Casablanca', lon: -7.59, lat: 33.57 },
  { name: 'Algiers', lon: 3.06, lat: 36.75 },
  { name: 'Tunis', lon: 10.18, lat: 36.8 },
  { name: 'Tripoli', lon: 13.19, lat: 32.89 },
  { name: 'Dakar', lon: -17.44, lat: 14.72 },
  { name: 'Bamako', lon: -8.0, lat: 12.64 },
  { name: 'Niamey', lon: 2.12, lat: 13.51 },
  { name: 'Kano', lon: 8.52, lat: 12.0 },
  { name: 'Lagos', lon: 3.38, lat: 6.52 },
  { name: 'Khartoum', lon: 32.56, lat: 15.5, major: true },
  { name: 'Addis Ababa', lon: 38.75, lat: 8.98 },
  { name: 'Baghdad', lon: 44.36, lat: 33.31, major: true },
  { name: 'Tehran', lon: 51.39, lat: 35.69, major: true },
  { name: 'Riyadh', lon: 46.68, lat: 24.71, major: true },
  { name: 'Jeddah', lon: 39.19, lat: 21.49 },
  { name: 'Aden', lon: 45.03, lat: 12.79 },
  { name: 'Muscat', lon: 58.38, lat: 23.59 },
  { name: 'Baku', lon: 49.87, lat: 40.41 },
  { name: 'Damascus', lon: 36.29, lat: 33.51 },
  { name: 'Amman', lon: 35.93, lat: 31.95 },
];

const RAW_SEAS = placesRaw.SEAS as [string, LonLat][];
const isY124Commentary = (name: string) =>
  name.includes('—') || /cold war|proxy|agreement|large, unmeasured|other people/i.test(name);

export const SEAS: [string, LonLat][] = RAW_SEAS.filter(([name]) => !isY124Commentary(name));
export const COMMENTARY_LABELS_Y124: [string, LonLat][] = RAW_SEAS.filter(([name]) =>
  isY124Commentary(name)
);
export const ISLANDS = placesRaw.ISL as [string, number, number][];
export const PICKET_KEYS = placesRaw.PICKET as string[];
export const PLACES_LOOKUP = placesRaw.PL as unknown as Record<string, LonLat>;
export const CLOSURE_POLYS = economyRaw.CLOSURE as unknown as Record<string, LonLat[]>;

export const ALL_LAYERS: LayerKey[] = [
  'relief',
  'hydro',
  'graticule',
  'worldBorders',
  'control',
  'tiers',
  'borders',
  'regions',
  'fronts',
  'axis',
  'supply',
  'units',
  'drafts',
  'bases',
  'forts',
  'air',
  'airRings',
  'serv',
  'depotRings',
  'sites',
  'cross',
  'mines',
  'zones',
  'legions',
  'picket',
  'ind',
  'oil',
  'rail',
  'routes',
  'cargo',
  'agri',
  'powers',
  'places',
  'story',
  'fourth',
  'houses',
  'pins',
  'reviewFlags',
  'groups',
  'links',
  'coupledFronts',
];

export const LENS_PRESETS: Record<LensId, LayerKey[]> = {
  strategic: [
    'relief',
    'hydro',
    'control',
    'tiers',
    'borders',
    'fronts',
    'coupledFronts',
    'legions',
    'regions',
    'agri',
    'places',
    'zones',
    'worldBorders',
    'powers',
    'oil',
    'forts',
    'groups',
    'reviewFlags',
  ],
  operational: [
    'relief',
    'hydro',
    'control',
    'fronts',
    'coupledFronts',
    'axis',
    'supply',
    'units',
    'groups',
    'links',
    'drafts',
    'cross',
    'sites',
    'serv',
    'rail',
    'places',
    'pins',
    'cargo',
    'forts',
    'reviewFlags',
  ],
  economic: [
    'relief',
    'hydro',
    'ind',
    'rail',
    'routes',
    'agri',
    'serv',
    'borders',
    'places',
    'worldBorders',
    'powers',
    'cargo',
    'oil',
    'houses',
    'reviewFlags',
  ],
  naval: [
    'relief',
    'hydro',
    'zones',
    'mines',
    'picket',
    'bases',
    'routes',
    'air',
    'airRings',
    'units',
    'legions',
    'places',
    'worldBorders',
    'forts',
    'oil',
    'reviewFlags',
  ],
  rear: [
    'relief',
    'hydro',
    'serv',
    'depotRings',
    'rail',
    'routes',
    'cross',
    'bases',
    'supply',
    'air',
    'places',
    'units',
    'cargo',
    'reviewFlags',
  ],
  story: [
    'relief',
    'hydro',
    'story',
    'tiers',
    'fourth',
    'houses',
    'places',
    'pins',
    'agri',
    'borders',
    'worldBorders',
    'forts',
    'reviewFlags',
  ],
  fourth: [
    'relief',
    'hydro',
    'fourth',
    'houses',
    'story',
    'routes',
    'sites',
    'places',
    'bases',
    'worldBorders',
    'reviewFlags',
  ],
  all: [...ALL_LAYERS],
  bare: ['relief', 'hydro', 'places', 'worldBorders', 'reviewFlags'],
};

export function createInitialLayers(lens: LensId = 'operational'): Record<LayerKey, boolean> {
  const active = new Set(LENS_PRESETS[lens]);
  const map = {} as Record<LayerKey, boolean>;
  for (const k of ALL_LAYERS) {
    map[k] = active.has(k);
  }
  return map;
}

export function buildDefaultCatalog(): CatalogItem[] {
  return [
    {
      id: 'cat-compact-legion',
      kind: 'unit',
      name: 'Compact Infantry Division',
      tags: ['compact', 'infantry', 'legion'],
      template: {
        side: 'compact',
        type: 'inf',
        echelon: 'XX',
        label: 'Compact Inf Div',
        strength: '14,000',
        rangeKm: 0,
        showRing: false,
        notes: 'Standard line infantry formation.',
      },
    },
    {
      id: 'cat-compact-mech',
      kind: 'unit',
      name: 'Compact Mechanised Brigade',
      tags: ['compact', 'mech', 'mobile'],
      template: {
        side: 'compact',
        type: 'mech',
        echelon: 'X',
        label: 'Mech Brigade',
        strength: '6,500 · motorised',
        rangeKm: 80,
        showRing: false,
        notes: 'Fast mobile reserve.',
      },
    },
    {
      id: 'cat-turkey-corps',
      kind: 'unit',
      name: 'Turkish Conscript Corps',
      tags: ['turkey', 'infantry', 'corps'],
      template: {
        side: 'turkey',
        type: 'inf',
        echelon: 'XXX',
        label: 'Turkish Corps',
        strength: '32,000',
        rangeKm: 0,
        showRing: false,
        notes: 'Heavy conscript holding corps.',
      },
    },
    {
      id: 'cat-greek-div',
      kind: 'unit',
      name: 'Greek Field Division',
      tags: ['greece', 'infantry'],
      template: {
        side: 'greece',
        type: 'inf',
        echelon: 'XX',
        label: 'Greek Div',
        strength: '12,000',
        rangeKm: 0,
        showRing: false,
        notes: '',
      },
    },
    {
      id: 'cat-naval-squadron',
      kind: 'unit',
      name: 'Fleet Squadron',
      tags: ['naval', 'fleet'],
      template: {
        side: 'compact',
        type: 'naval',
        echelon: 'Sqn',
        label: 'Naval Squadron',
        strength: 'Cruisers & escorts',
        rangeKm: 250,
        showRing: true,
        notes: 'Maritime patrol and interception group.',
      },
    },
    {
      id: 'cat-fort-hinge',
      kind: 'node',
      name: 'Coastal Fortress Hinge',
      tags: ['fort', 'defense', 'persistent'],
      template: {
        category: 'fort',
        name: 'Fortress Hinge',
        faction: 'compact',
        isBig: false,
        persistent: true,
        notes: 'Fortified maritime or mountain hinge.',
      },
    },
    {
      id: 'cat-airfield',
      kind: 'node',
      name: 'Forward Airfield (100km)',
      tags: ['air', 'military'],
      template: {
        category: 'airfield',
        name: 'Forward Strip',
        faction: 'compact',
        tier: 2,
        radiusKm: 100,
        notes: 'Tactical airstrip with 100 km sortie reach.',
      },
    },
    {
      id: 'cat-oil-combine',
      kind: 'node',
      name: 'Petrochemical Combine',
      tags: ['oil', 'economy', 'persistent'],
      template: {
        category: 'oil',
        name: 'Refinery Combine',
        subtype: 'combine',
        persistent: true,
        notes: 'Integrated fuel, medicine, fertiliser, and explosives plant.',
      },
    },
    {
      id: 'cat-house-post',
      kind: 'node',
      name: 'House Trading Post',
      tags: ['houses', 'lore', 'trade'],
      template: {
        category: 'housePost',
        name: 'House Post',
        subtype: 'post',
        notes: 'Unflagged concession post on the frontier.',
      },
    },
    {
      id: 'cat-fourth-seal',
      kind: 'node',
      name: 'Fourth Stream Sealed Site',
      tags: ['fourth', 'anomaly', 'lore'],
      template: {
        category: 'fourthSeal',
        name: 'Sealed Anomaly',
        subtype: 'suspected',
        reviewStatus: 'unsure',
        reviewNote: 'Confirm exact coordinates and first recorded year.',
        notes: '',
      },
    },
  ];
}

export function buildBaselineAge124(): {
  age: AgeEra;
  localPlans: Record<string, LocalPlan>;
  timeline: TimelineEvent[];
} {
  const PL = placesRaw.PL as unknown as Record<string, LonLat>;
  const POPW = placesRaw.POPW as unknown as Record<string, number>;

  const units: MilitaryUnit[] = (militaryRaw.DEF_UNITS as Array<Record<string, unknown>>).map(
    (u, idx) => {
      const p = u.p as LonLat;
      return {
        id: `unit-${idx + 1}`,
        side: String(u.s || 'compact') as FactionId,
        type: String(u.y || 'inf') as UnitType,
        echelon: String(u.e || ''),
        label: String(u.l || `Unit ${idx + 1}`),
        lon: p[0],
        lat: p[1],
        strength: u.str ? String(u.str) : '',
        rangeKm: typeof u.km === 'number' ? u.km : 0,
        showRing: Boolean(u.ring),
        notes: u.n ? String(u.n) : '',
        isDraft: false,
        reviewStatus: 'canon',
      };
    }
  );

  const nodes: MapNode[] = [];
  const seenPlaceKeys = new Set<string>();

  for (const [label, key, tier] of placesRaw.LABELS as [string, string, number][]) {
    const coord = PL[key];
    if (!coord) continue;
    seenPlaceKeys.add(key);
    const pw = POPW[key] ?? 0;
    const basePop = pw > 0 ? Math.round(pw * 18) : tier === 0 ? 18 : tier === 1 ? 55 : tier === 2 ? 180 : 420;
    nodes.push({
      id: `place-${key}`,
      category: 'place',
      name: label,
      lon: coord[0],
      lat: coord[1],
      tier,
      popWeight: pw,
      anchorYear: 124,
      basePop,
      localMod: 1,
      subtype: 'theatre',
      persistent: true,
      reviewStatus: 'canon',
    });
  }

  for (const [label, key, tier] of placesRaw.WPLACES as [string, string, number][]) {
    if (seenPlaceKeys.has(key)) continue;
    const coord = PL[key];
    if (!coord) continue;
    seenPlaceKeys.add(key);
    const pw = POPW[key] ?? 0;
    const basePop = pw > 0 ? Math.round(pw * 22) : tier === 0 ? 1150 : tier === 1 ? 380 : 120;
    nodes.push({
      id: `place-${key}`,
      category: 'place',
      name: label,
      lon: coord[0],
      lat: coord[1],
      tier,
      popWeight: pw,
      anchorYear: 124,
      basePop,
      localMod: 1,
      subtype: 'wider',
      persistent: true,
      reviewStatus: 'canon',
    });
  }

  (militaryRaw.BASES as [string, string][]).forEach(([name, key], i) => {
    const coord = PL[key];
    if (!coord) return;
    nodes.push({
      id: `base-${i + 1}`,
      category: 'base',
      name,
      lon: coord[0],
      lat: coord[1],
      faction: 'compact',
      persistent: true,
      notes: `Base station anchored at ${key}.`,
      reviewStatus: 'canon',
    });
  });

  (fortsRaw as Array<Record<string, unknown>>).forEach((f, i) => {
    const p = f.p as LonLat;
    nodes.push({
      id: `fort-${i + 1}`,
      category: 'fort',
      name: String(f.n || `Fort ${i + 1}`),
      lon: p[0],
      lat: p[1],
      isBig: Boolean(f.big),
      persistent: true,
      notes: String(f.t || ''),
      localPlanId: f.localPlanId ? String(f.localPlanId) : null,
      faction: 'compact',
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.SITES as Array<{ p: LonLat; k: string; t: string }>).forEach((s, i) => {
    nodes.push({
      id: `site-${i + 1}`,
      category: 'site',
      name: s.t,
      lon: s.p[0],
      lat: s.p[1],
      subtype: s.k,
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.AIR as Array<[number, number, string, number?, string?]>).forEach((a, i) => {
    nodes.push({
      id: `air-${i + 1}`,
      category: 'airfield',
      name: a[2],
      lon: a[0],
      lat: a[1],
      tier: a[3] ?? 2,
      faction: (a[4] as FactionId) || 'compact',
      radiusKm: 100,
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.SERV as Array<[number, number, string, string, number?]>).forEach((sv, i) => {
    nodes.push({
      id: `serv-${i + 1}`,
      category: 'depot',
      name: sv[3],
      lon: sv[0],
      lat: sv[1],
      subtype: sv[2],
      tier: sv[4] ?? 2,
      radiusKm: DEPOT_REACH_KM[sv[2]] ?? 90,
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.CROSS as Array<[number, number, string, string]>).forEach((cr, i) => {
    nodes.push({
      id: `cross-${i + 1}`,
      category: 'crossing',
      name: cr[2],
      lon: cr[0],
      lat: cr[1],
      subtype: cr[3],
      persistent: true,
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.MINES as Array<[number, number, string]>).forEach((mn, i) => {
    nodes.push({
      id: `mine-${i + 1}`,
      category: 'mine',
      name: mn[2],
      lon: mn[0],
      lat: mn[1],
      subtype: 'minefield',
      reviewStatus: 'canon',
    });
  });

  (economyRaw.IND as Array<[number, number, string, string, number?]>).forEach((ind, i) => {
    const tier = ind[4] ?? 2;
    nodes.push({
      id: `ind-${i + 1}`,
      category: 'industry',
      name: ind[3],
      lon: ind[0],
      lat: ind[1],
      subtype: ind[2],
      tier,
      anchorYear: 124,
      baseOutput: tier === 0 ? 140 : tier === 1 ? 85 : 45,
      localMod: 1,
      persistent: true,
      reviewStatus: 'canon',
    });
  });

  (economyRaw.OIL.fields as Array<[number, number, string, string]>).forEach((of, i) => {
    nodes.push({
      id: `oil-field-${i + 1}`,
      category: 'oil',
      name: of[2],
      lon: of[0],
      lat: of[1],
      subtype: of[3],
      persistent: true,
      notes: 'Oilfield extraction basin.',
      reviewStatus: 'canon',
    });
  });
  (economyRaw.OIL.refs as Array<[number, number, string, string]>).forEach((or, i) => {
    nodes.push({
      id: `oil-ref-${i + 1}`,
      category: 'oil',
      name: or[2],
      lon: or[0],
      lat: or[1],
      subtype: or[3] === 'A' ? 'combine' : 'inter',
      persistent: true,
      notes:
        or[3] === 'A'
          ? 'Integrated petrochemical combine.'
          : 'Regional topping plant / port refinery.',
      reviewStatus: 'canon',
    });
  });

  (loreRaw.STORY as Array<{ p: LonLat; y: string; s: string; t: string }>).forEach((st, i) => {
    nodes.push({
      id: `story-${i + 1}`,
      category: 'story',
      name: st.t,
      lon: st.p[0],
      lat: st.p[1],
      year: st.y,
      storyTitle: st.s,
      notes: `${st.s} (Year ${st.y})`,
      reviewStatus: 'canon',
    });
  });

  (loreRaw.FOURTH.seals as Array<{ p: LonLat; k: string; t: string }>).forEach((sl, i) => {
    nodes.push({
      id: `seal-${i + 1}`,
      category: 'fourthSeal',
      name: sl.t,
      lon: sl.p[0],
      lat: sl.p[1],
      subtype: sl.k,
      persistent: true,
      reviewStatus: sl.k === 'rumored' ? 'unsure' : 'canon',
      reviewNote: sl.k === 'rumored' ? 'Unconfirmed rumor — verify placement & era.' : '',
      reviewBy: sl.k === 'rumored' ? 'co-author' : undefined,
    });
  });

  (loreRaw.HOUSES.posts as Array<{ p: LonLat; k: string; t: string; n?: string }>).forEach(
    (hp, i) => {
      nodes.push({
        id: `house-post-${i + 1}`,
        category: 'housePost',
        name: hp.t,
        lon: hp.p[0],
        lat: hp.p[1],
        subtype: hp.k,
        notes: hp.n || '',
        reviewStatus: 'canon',
      });
    }
  );
  (loreRaw.HOUSES.desks as Array<{ p: LonLat; t: string; n?: string }>).forEach((hd, i) => {
    nodes.push({
      id: `house-desk-${i + 1}`,
      category: 'housePost',
      name: hd.t,
      lon: hd.p[0],
      lat: hd.p[1],
      subtype: 'desk',
      notes: hd.n || '',
      reviewStatus: 'canon',
    });
  });
  (loreRaw.HOUSES.struck as Array<{ p: LonLat; t: string; n?: string }>).forEach((hs, i) => {
    nodes.push({
      id: `house-struck-${i + 1}`,
      category: 'housePost',
      name: hs.t,
      lon: hs.p[0],
      lat: hs.p[1],
      subtype: 'struck',
      notes: hs.n || '',
      reviewStatus: 'canon',
    });
  });

  const lines: MapLine[] = [];

  (
    militaryRaw.DEF_LINES as Array<{
      id: string;
      kind: 'front' | 'axis' | 'supply';
      side: string;
      label: string;
      pts: LonLat[];
    }>
  ).forEach((dl) => {
    lines.push({
      id: dl.id,
      category: dl.kind,
      label: dl.label,
      side: dl.side as FactionId,
      pts: dl.pts,
      reviewStatus: 'canon',
    });
  });

  (economyRaw.BORDERS as Array<{ t: string; p: LonLat[] }>).forEach((b, i) => {
    lines.push({
      id: `border-${i + 1}`,
      category: 'border',
      label: b.t,
      pts: b.p,
      persistent: true,
      reviewStatus: 'canon',
    });
  });

  (economyRaw.RAIL as string[][]).forEach((seg, i) => {
    const pts = seg.map((k) => PL[k]).filter(Boolean);
    if (pts.length >= 2) {
      lines.push({
        id: `rail-${i + 1}`,
        category: 'rail',
        label: `Rail: ${seg[0]} → ${seg[seg.length - 1]}`,
        pts,
        persistent: true,
        reviewStatus: 'canon',
      });
    }
  });

  (economyRaw.ROUTES as Array<{ t: string; k: string; p: string[] }>).forEach((rt, i) => {
    const pts = rt.p.map((k) => PL[k]).filter(Boolean);
    if (pts.length >= 2) {
      lines.push({
        id: `route-${i + 1}`,
        category: 'route',
        label: rt.t,
        subtype: rt.k,
        pts,
        persistent: rt.k === 'sea',
        reviewStatus: 'canon',
      });
    }
  });

  (
    economyRaw.CARGO as Array<{
      t: string;
      k: string;
      cad?: string;
      side?: string;
      p: LonLat[];
    }>
  ).forEach((cg, i) => {
    lines.push({
      id: `cargo-${i + 1}`,
      category: 'cargo',
      label: cg.t,
      subtype: cg.k,
      cadence: cg.cad || '',
      side: (cg.side as FactionId) || 'compact',
      pts: cg.p,
      reviewStatus: 'canon',
    });
  });

  (economyRaw.OIL.flows as Array<{ p: LonLat[]; t?: string }>).forEach((of, i) => {
    lines.push({
      id: `oil-flow-${i + 1}`,
      category: 'oilFlow',
      label: of.t || `Crude Corridor ${i + 1}`,
      pts: of.p,
      persistent: true,
      reviewStatus: 'canon',
    });
  });

  (loreRaw.FOURTH.packs as Array<{ t: string; pts: LonLat[] }>).forEach((pk, i) => {
    lines.push({
      id: `fourth-pack-${i + 1}`,
      category: 'fourthPack',
      label: pk.t,
      pts: pk.pts,
      persistent: true,
      reviewStatus: 'canon',
    });
  });

  if (loreRaw.HOUSES.line?.p) {
    lines.push({
      id: 'house-guarantee',
      category: 'houseLine',
      subtype: 'guarantee',
      label: loreRaw.HOUSES.line.t,
      pts: loreRaw.HOUSES.line.p as LonLat[],
      reviewStatus: 'canon',
    });
  }
  if (loreRaw.HOUSES.column?.p) {
    lines.push({
      id: 'house-column',
      category: 'houseLine',
      subtype: 'column',
      label: loreRaw.HOUSES.column.t,
      pts: loreRaw.HOUSES.column.p as LonLat[],
      reviewStatus: 'canon',
    });
  }
  if (loreRaw.HOUSES.quiet?.p) {
    lines.push({
      id: 'house-quiet',
      category: 'houseLine',
      subtype: 'quiet',
      label: loreRaw.HOUSES.quiet.t,
      pts: loreRaw.HOUSES.quiet.p as LonLat[],
      reviewStatus: 'canon',
    });
  }

  const zones: MapZone[] = [];

  (economyRaw.TIERS as Array<{ t: string; k: string; p: LonLat[] }>).forEach((tr, i) => {
    zones.push({
      id: `tier-${i + 1}`,
      category: 'tier',
      label: tr.t,
      subtype: tr.k,
      pts: tr.p,
      notes: TIER_LABELS[tr.k] || '',
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.ZONES as Array<{ t: string; p: LonLat[] }>).forEach((zn, i) => {
    zones.push({
      id: `zone-${i + 1}`,
      category: 'zone',
      label: zn.t,
      pts: zn.p,
      reviewStatus: 'canon',
    });
  });

  (militaryRaw.LEGIONS as Array<{ t: string; c: string; p: LonLat[] }>).forEach((lg, i) => {
    zones.push({
      id: `legion-${i + 1}`,
      category: 'legion',
      label: lg.t,
      color: lg.c,
      pts: lg.p,
      reviewStatus: 'canon',
    });
  });

  (economyRaw.AGRI as Array<[string, LonLat, string]>).forEach((ag, i) => {
    zones.push({
      id: `agri-${i + 1}`,
      category: 'agri',
      label: ag[0],
      center: ag[1],
      notes: ag[2],
      persistent: true,
      reviewStatus: 'canon',
    });
  });

  (loreRaw.FOURTH.wrong as Array<{ t: string; k: string; p: LonLat[] }>).forEach((fw, i) => {
    zones.push({
      id: `fourth-zone-${i + 1}`,
      category: 'fourthZone',
      label: fw.t,
      subtype: fw.k,
      pts: fw.p,
      persistent: true,
      notes: FOURTH_LABELS[fw.k] || '',
      reviewStatus: fw.k === 'rumor' ? 'unsure' : 'canon',
      reviewNote: fw.k === 'rumor' ? 'Rumored thinning — confirm extent & canonical status.' : '',
      reviewBy: fw.k === 'rumor' ? 'co-author' : undefined,
    });
  });

  const localPlans: Record<string, LocalPlan> = {};
  for (const [id, rawPlan] of Object.entries(
    localPlansRaw as Record<string, Record<string, unknown>>
  )) {
    const rawFeats = (rawPlan.features as Array<Record<string, unknown>>) || [];
    localPlans[id] = {
      id,
      name: String(rawPlan.name || 'Fortress Plan'),
      sub: String(rawPlan.sub || 'Plan in metres'),
      extent: (rawPlan.extent as [number, number]) || [6000, 4200],
      coast: (rawPlan.coast as [number, number][][]) || [],
      features: rawFeats.map((ft, idx) => ({
        id: `feat-${idx + 1}`,
        k: String(ft.k || 'marker') as LocalPlan['features'][number]['k'],
        n: String(ft.n || `Work ${idx + 1}`),
        t: ft.t ? String(ft.t) : '',
        at: ft.at as [number, number] | undefined,
        poly: ft.poly as [number, number][] | undefined,
        pts: ft.pts as [number, number][] | undefined,
        face: typeof ft.face === 'number' ? ft.face : undefined,
        spread: typeof ft.spread === 'number' ? ft.spread : undefined,
        range: typeof ft.range === 'number' ? ft.range : undefined,
        retract: typeof ft.retract === 'number' ? ft.retract : undefined,
      })),
    };
  }

  const powers: PowerEntry[] = Object.entries(
    powersRaw.POWDEF as unknown as Record<string, Omit<PowerEntry, 'id'>>
  ).map(([id, pw]) => ({
    id,
    ...pw,
  }));

  const dw = powersRaw.defaultWorld;
  const regions: RegionEntry[] = (dw.regions as RegionEntry[]).map((r) => ({ ...r }));

  const timeline: TimelineEvent[] = [
    {
      id: 'tl-107',
      year: 107,
      season: 'autumn',
      title: 'The Door — FOB 37 Opened',
      category: 'fourth',
      text: 'Confirmed Fourth Stream thinning sealed under military watch in the Fezzan deep.',
      anchor: [10.62, 24.95, 9],
    },
    {
      id: 'tl-123-birksar',
      year: 123,
      season: 'autumn',
      title: 'Raid on Bir Ksar & Dorn’s Column',
      category: 'military',
      text: 'House of Zorn trading post raided by a Spanish-tasked squad; Dorn’s column marches 400 km in 31 hours to answer at al-Rahal’s compound.',
      anchor: [1.9, 28.8, 7.5],
    },
    {
      id: 'tl-124-marisa',
      year: 124,
      season: 'spring',
      title: 'The Taking of the Sparviere',
      category: 'lore',
      text: 'The Marisa found adrift in the Sicilian channel — cargo, chronometer, and boat gone, nobody harmed.',
      anchor: [11.55, 37.85, 8],
    },
    {
      id: 'tl-124-thrace',
      year: 124,
      season: 'spring',
      title: 'Thrace — Before the Thaw',
      category: 'military',
      text: 'I Legion holds the Bulgarian staging belt from Sofia to Svilengrad while Greek forces invest Edirne and Turkish divisions harden the Yambol–Strandzha line.',
      anchor: [26.7, 42.1, 10.5],
    },
  ];

  // Starter v0.2 Engine Primitives:
  // 1) Shared-Arc Coupled Front on the Thrace Frontier (drag any vertex -> both sides update in sync!)
  const coupledFronts: CoupledFront[] = [
    buildCoupledFrontFromArc({
      id: 'cf-thrace-frontier',
      name: 'Thrace Frontier (Maritsa–Strandzha)',
      leftLabel: 'Compact Staging Sector',
      leftSide: 'compact',
      rightLabel: 'Turkish Thrace Sector',
      rightSide: 'turkey',
      arcPts: [
        [27.45, 42.55],
        [26.95, 42.18],
        [26.55, 41.72],
        [26.35, 41.22],
        [26.18, 40.82],
      ],
      depthDeg: 1.35,
    }),
  ];

  // 2) Starter Hierarchical Formation Group (first 3 Compact units near Thrace)
  const thraceCompactUnits = units.filter(
    (u) => u.side === 'compact' && u.lon > 22.5 && u.lon < 27.5 && u.lat > 40.5 && u.lat < 43.2
  );
  const groups: EntityGroup[] = [];
  if (thraceCompactUnits.length >= 2) {
    const grpId = 'grp-thrace-spearhead';
    const picked = thraceCompactUnits.slice(0, 3);
    groups.push({
      id: grpId,
      name: 'I Legion — Thrace Spearhead',
      kind: 'formation',
      side: 'compact',
      members: picked.map((u) => ({ kind: 'unit', id: u.id })),
      collapsed: false,
      notes: 'Grouped operational spearhead. Collapse or zoom out to aggregate into one Corps counter.',
      reviewStatus: 'canon',
    });
    const pickedSet = new Set(picked.map((u) => u.id));
    for (const u of units) {
      if (pickedSet.has(u.id)) u.groupId = grpId;
    }
  }

  // 3) Starter Relational Graph Edges (Supply & Command links)
  const edges: GraphEdge[] = [];
  const firstDepot = nodes.find((n) => n.category === 'depot' && n.lon > 22 && n.lon < 28);
  const firstFort = nodes.find((n) => n.category === 'fort' && n.lon > 24 && n.lon < 29);
  if (firstDepot && thraceCompactUnits[0]) {
    edges.push({
      id: 'edge-sup-1',
      relation: 'supplies',
      fromKind: 'node',
      fromId: firstDepot.id,
      toKind: 'unit',
      toId: thraceCompactUnits[0].id,
      label: 'Primary Railhead Supply',
      weight: 100,
    });
  }
  if (thraceCompactUnits[0] && thraceCompactUnits[1]) {
    edges.push({
      id: 'edge-cmd-1',
      relation: 'commands',
      fromKind: 'unit',
      fromId: thraceCompactUnits[0].id,
      toKind: 'unit',
      toId: thraceCompactUnits[1].id,
      label: 'Operational Control',
    });
  }
  if (firstFort && thraceCompactUnits[1]) {
    edges.push({
      id: 'edge-def-1',
      relation: 'defends',
      fromKind: 'unit',
      fromId: thraceCompactUnits[1].id,
      toKind: 'node',
      toId: firstFort.id,
      label: 'Hinge Cover',
    });
  }

  const age: AgeEra = {
    id: 'age-y124-spring',
    name: 'Spring, Year 124',
    eraLabel: 'Y124 · Before the Thaw',
    summary: 'Primary Thrace situation baseline — armies poised before the spring campaign.',
    meta: {
      title: 'Thrace — Year 124',
      turnLabel: powersRaw.freshTurn || 'Spring, Year 124 — before the thaw',
      year: dw.year || 124,
      season: dw.season || 'spring',
      scripTrust: dw.global?.scripTrust ?? 6,
      notes: '',
    },
    growth: { ...DEFAULT_GROWTH_CONFIG, anchorYear: dw.year || 124 },
    turns: [],
    activeTurnIndex: 0,
    units,
    nodes,
    lines,
    zones,
    groups,
    edges,
    coupledFronts,
    powers,
    regions,
  };

  return { age, localPlans, timeline };
}

export function buildSeedWorld(): WorldState {
  const { age, localPlans } = buildBaselineAge124();
  const iter2 = buildIteration124Age(age);
  const biskraPlan = buildBiskraFortPlan();
  const expandedTimeline = buildExpandedTimeline124();
  const baselineAge: AgeEra = {
    ...age,
    name: 'Spring, Year 124 (Baseline)',
  };
  const merged = mergeAges110to155IntoArrays({
    ages: [iter2, baselineAge],
    timeline: expandedTimeline,
    scenarios: createStarterScenarios(iter2.id),
  });
  return {
    id: 'world-thrace-124',
    version: 8,
    title: 'Thrace — World Atlas',
    description: 'Europe, Mediterranean, Middle East & Africa operational atlas — Spring, Year 124.',
    updatedAt: new Date().toISOString(),
    baseMap: { preset: 'thrace_med' },
    activeAgeId: iter2.id,
    ages: merged.ages,
    catalog: buildDefaultCatalog(),
    localPlans: {
      ...localPlans,
      [biskraPlan.id]: biskraPlan,
    },
    timeline: merged.timeline,
    snapshots: [],
    proposals: [],
    scenarios: merged.scenarios,
  };
}

export function buildBlankWorld(opts: {
  id: string;
  title: string;
  description?: string;
  startYear?: number;
  preset?: 'thrace_med' | 'blank_canvas';
  customImageUrl?: string | null;
}): WorldState {
  const yr = opts.startYear ?? 100;
  const ageId = `age-y${yr}-init`;
  const age: AgeEra = {
    id: ageId,
    name: `Year ${yr} — Founding`,
    eraLabel: `Y${yr} · Spring`,
    summary: opts.description || 'Clean canvas world.',
    meta: {
      title: opts.title,
      turnLabel: `Year ${yr} — Spring`,
      year: yr,
      season: 'spring',
      scripTrust: 5,
      notes: '',
    },
    growth: { ...DEFAULT_GROWTH_CONFIG, anchorYear: yr },
    turns: [],
    activeTurnIndex: 0,
    units: [],
    nodes: [
      {
        id: 'place-capital-1',
        category: 'place',
        name: 'Capital City',
        lon: 14.0,
        lat: 39.0,
        tier: 0,
        anchorYear: yr,
        basePop: 500,
        localMod: 1,
        persistent: true,
        reviewStatus: 'canon',
      },
    ],
    lines: [],
    zones: [],
    groups: [],
    edges: [],
    coupledFronts: [],
    powers: [],
    regions: [],
  };

  return {
    id: opts.id,
    version: 8,
    title: opts.title.trim() || 'Untitled World',
    description: opts.description || '',
    updatedAt: new Date().toISOString(),
    baseMap: {
      preset: opts.preset || 'blank_canvas',
      customImageUrl: opts.customImageUrl || null,
      bounds: [-18, 10, 60, 60],
    },
    activeAgeId: ageId,
    ages: [age],
    catalog: buildDefaultCatalog(),
    localPlans: {},
    timeline: [],
    snapshots: [],
    proposals: [],
    scenarios: [],
  };
}
