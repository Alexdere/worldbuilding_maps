export type LonLat = [number, number];

export type FactionId =
  | 'compact'
  | 'turkey'
  | 'greece'
  | 'spain'
  | 'france'
  | 'other'
  | 'plan'
  | string;

export type ReviewStatus = 'canon' | 'unsure' | 'out_of_place' | 'rework';

export interface ReviewMeta {
  reviewStatus?: ReviewStatus;
  reviewNote?: string;
  reviewBy?: 'user' | 'co-author';
  persistent?: boolean; // Marks entities that carry across Ages as stable landmarks/institutions
}

export type UnitType =
  | 'inf'
  | 'mech'
  | 'arty'
  | 'rocket'
  | 'hq'
  | 'garrison'
  | 'marine'
  | 'air'
  | 'naval';

export interface MilitaryUnit extends ReviewMeta {
  id: string;
  side: FactionId;
  type: UnitType;
  echelon: string;
  label: string;
  lon: number;
  lat: number;
  strength?: string;
  numericStrength?: number; // Optional numeric strength for group rollups & turns
  rangeKm?: number;
  showRing?: boolean;
  notes?: string;
  isDraft?: boolean;
  groupId?: string | null;
}

export type NodeCategory =
  | 'place'
  | 'base'
  | 'fort'
  | 'airfield'
  | 'industry'
  | 'oil'
  | 'depot'
  | 'site'
  | 'crossing'
  | 'mine'
  | 'story'
  | 'fourthSeal'
  | 'housePost'
  | 'pin';

export interface ParametricMetrics {
  anchorYear?: number; // Year when base values were defined (e.g. 124)
  basePop?: number; // Population in thousands (e.g. 420 = 420k)
  baseOutput?: number; // Economic / industrial output index
  localMod?: number; // Per-node secondary multiplier (default 1.0)
  popOverride?: number | null; // Pin an exact population override for this Age
  outputOverride?: number | null;
}

export interface MapNode extends ReviewMeta, ParametricMetrics {
  id: string;
  category: NodeCategory;
  name: string;
  lon: number;
  lat: number;
  subtype?: string;
  faction?: FactionId;
  tier?: number; // 0 major, 1 regional, 2 local, 3 minor
  popWeight?: number;
  radiusKm?: number;
  year?: string;
  storyTitle?: string;
  notes?: string;
  pinned?: boolean;
  isBig?: boolean;
  localPlanId?: string | null;
  groupId?: string | null;
}

export type LineCategory =
  | 'front'
  | 'axis'
  | 'supply'
  | 'border'
  | 'rail'
  | 'route'
  | 'cargo'
  | 'oilFlow'
  | 'fourthPack'
  | 'houseLine'
  | 'draftLine';

export interface MapLine extends ReviewMeta {
  id: string;
  category: LineCategory;
  label: string;
  pts: LonLat[];
  side?: FactionId;
  subtype?: string;
  cadence?: string;
  notes?: string;
  isDraft?: boolean;
}

export type ZoneCategory =
  | 'tier'
  | 'agri'
  | 'zone'
  | 'legion'
  | 'fourthZone';

export interface MapZone extends ReviewMeta {
  id: string;
  category: ZoneCategory;
  label: string;
  pts?: LonLat[];
  center?: LonLat;
  side?: FactionId;
  subtype?: string;
  color?: string;
  notes?: string;
}

// --- v0.2 Engine Primitives ---

export type GroupKind = 'formation' | 'district' | 'theater';

export interface EntityRef {
  kind: 'unit' | 'node';
  id: string;
}

export interface EntityGroup extends ReviewMeta {
  id: string;
  name: string;
  kind: GroupKind;
  side?: FactionId;
  members: EntityRef[];
  collapsed: boolean; // When collapsed (or zoomed far out), shows aggregate higher-level badge
  notes?: string;
}

export type RelationType =
  | 'supplies'
  | 'commands'
  | 'defends'
  | 'produces_for'
  | 'allied_with'
  | 'contested_by';

export type GraphEntityKind = 'unit' | 'node' | 'group' | 'zone';

export interface GraphEdge extends ReviewMeta {
  id: string;
  relation: RelationType;
  fromKind: GraphEntityKind;
  fromId: string;
  toKind: GraphEntityKind;
  toId: string;
  label?: string;
  weight?: number; // e.g., supply throughput or link strength
  notes?: string;
}

/**
 * Shared-Arc Coupled Territory Topology:
 * Two opposing territories share one mutable boundary arc (`arcPts`).
 * Pushing any vertex on `arcPts` expands `leftSide` while simultaneously
 * receding `rightSide` in one interactive gesture — zero gaps, zero overlaps.
 */
export interface CoupledFront extends ReviewMeta {
  id: string;
  name: string;
  leftLabel: string;
  leftSide: FactionId;
  rightLabel: string;
  rightSide: FactionId;
  /** The shared contested front/border line from start to end */
  arcPts: LonLat[];
  /** Outer rear boundary of the left side (connects from arc end back to arc start) */
  leftRearPts: LonLat[];
  /** Outer rear boundary of the right side (connects from arc end back to arc start) */
  rightRearPts: LonLat[];
  notes?: string;
}

export interface AgeGrowthConfig {
  anchorYear: number;
  annualRatePct: number; // Compound annual rate %, e.g. 0.9 = +0.9%/yr
  baseMultiplier: number; // Global baseline multiplier (default 1.0)
  secondaryMultiplier: number; // Era shock/bonus multiplier (e.g. 0.85 war attrition, 1.3 boom)
  secondaryLabel: string; // e.g. "War Attrition" or "Industrial Boom"
}

export interface AgeTurnDelta {
  id: string;
  label: string; // e.g., "Turn 1 · May Push"
  seasonLabel: string;
  notes: string;
  createdAt: string;
  unitPositions: Record<string, LonLat>;
  unitStrengths: Record<string, string>;
  linePts: Record<string, LonLat[]>;
  coupledFrontArcs: Record<string, LonLat[]>;
}

export type LocalFeatureKind =
  | 'islandfort'
  | 'battery'
  | 'superbattery'
  | 'subgallery'
  | 'seaplanecave'
  | 'magazine'
  | 'anchor'
  | 'boom'
  | 'tunnel'
  | 'marker';

export interface LocalPlanFeature {
  id: string;
  k: LocalFeatureKind;
  n: string;
  t?: string;
  at?: [number, number];
  poly?: [number, number][];
  pts?: [number, number][];
  face?: number;
  spread?: number;
  range?: number;
  retract?: number;
}

export interface LocalPlan {
  id: string;
  name: string;
  sub: string;
  extent: [number, number];
  coast: [number, number][][];
  features: LocalPlanFeature[];
}

export interface PowerTech {
  signals: number;
  air: number;
  naval: number;
  armour: number;
  engines: number;
  chemistry: number;
}

export interface PowerEntry {
  id: string;
  n: string;
  side: FactionId;
  p: LonLat;
  pop: number;
  out: number;
  steel: number;
  oil: number;
  yards: number;
  planes: number;
  tanks: number;
  hulls: string;
  tech: PowerTech;
  note: string;
}

export interface RegionEntry {
  id: string;
  name: string;
  side: FactionId;
  p: LonLat;
  pop: number;
  forces: number;
  econ: number;
  note: string;
}

export interface TimelineEvent {
  id: string;
  year: number;
  season: string;
  title: string;
  category: 'political' | 'military' | 'economic' | 'lore' | 'fourth';
  text: string;
  anchor?: [number, number, number];
}

export interface WorldMeta {
  title: string;
  turnLabel: string;
  year: number;
  season: string;
  scripTrust: number;
  notes: string;
}

export interface AgeEra {
  id: string;
  name: string;
  eraLabel: string;
  summary: string;
  meta: WorldMeta;
  growth: AgeGrowthConfig;
  turns: AgeTurnDelta[];
  activeTurnIndex: number; // 0 = baseline age state, 1..N = turns[index-1]
  units: MilitaryUnit[];
  nodes: MapNode[];
  lines: MapLine[];
  zones: MapZone[];
  groups: EntityGroup[];
  edges: GraphEdge[];
  coupledFronts: CoupledFront[];
  powers: PowerEntry[];
  regions: RegionEntry[];
}

export type CatalogItem =
  | {
      id: string;
      kind: 'unit';
      name: string;
      tags: string[];
      template: Omit<MilitaryUnit, 'id' | 'lon' | 'lat'>;
    }
  | {
      id: string;
      kind: 'node';
      name: string;
      tags: string[];
      template: Omit<MapNode, 'id' | 'lon' | 'lat'>;
    };

export interface WorldSnapshot {
  id: string;
  name: string;
  turnLabel: string;
  createdAt: string;
  data: Omit<WorldState, 'snapshots'>;
}

export type WorldMapPreset = 'thrace_med' | 'blank_canvas';

export interface WorldBaseMap {
  preset: WorldMapPreset;
  customImageUrl?: string | null; // Optional uploaded map image for blank/custom worlds
  bounds?: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
}

// --- Command Bus & AI / External API Proposal Staging ---

export type AtlasCommand =
  | { type: 'PLACE_UNIT'; payload: Omit<MilitaryUnit, 'id'> }
  | { type: 'MOVE_UNIT'; payload: { id: string; lon: number; lat: number } }
  | { type: 'PLACE_NODE'; payload: Omit<MapNode, 'id'> }
  | { type: 'MOVE_NODE'; payload: { id: string; lon: number; lat: number } }
  | { type: 'ADD_LINE'; payload: Omit<MapLine, 'id'> }
  | { type: 'ADD_ZONE'; payload: Omit<MapZone, 'id'> }
  | { type: 'ADD_EDGE'; payload: Omit<GraphEdge, 'id'> }
  | { type: 'CREATE_GROUP'; payload: Omit<EntityGroup, 'id'> }
  | { type: 'PUSH_COUPLED_FRONT'; payload: { id: string; arcPts: LonLat[] } }
  | {
      type: 'TAG_REVIEW';
      payload: {
        kind: 'unit' | 'node' | 'line' | 'zone' | 'group' | 'coupledFront';
        id: string;
        status: ReviewStatus;
        note?: string;
        by?: 'user' | 'co-author';
      };
    }
  | { type: 'SET_AGE_GROWTH'; payload: Partial<AgeGrowthConfig> }
  | { type: 'FLY_TO'; payload: { lon: number; lat: number; zoom: number } };

export interface PendingProposal {
  id: string;
  author: string; // e.g., "AI Co-Author" or "External Script"
  summary: string;
  createdAt: string;
  command: AtlasCommand;
}

export interface CommandLogEntry {
  id: string;
  timestamp: string;
  source: 'user' | 'api' | 'proposal';
  type: string;
  summary: string;
}

export type MapStyleId = 'maritime' | 'biome' | 'resource' | 'gallery' | 'tactical';

export type ScenarioPhase = 'briefing' | 'orders' | 'movement' | 'resolution';

export interface ScenarioObjective {
  id: string;
  title: string;
  description?: string;
  lon: number;
  lat: number;
  controlSide?: FactionId;
  completed: boolean;
}

export interface ScenarioTurnLog {
  id: string;
  turn: number;
  phase: ScenarioPhase;
  timestamp: string;
  summary: string;
  adjudication?: string;
}

export interface WargameScenario {
  id: string;
  name: string;
  subtitle: string;
  briefing: string;
  ageId: string;
  /** [minLon, minLat, maxLon, maxLat] defining the theater focus */
  bounds: [number, number, number, number];
  defaultView: { lon: number; lat: number; zoom: number };
  includedFactions: FactionId[];
  /** Optional explicit entity subset; if empty, auto-includes entities inside bounds for includedFactions */
  includedUnitIds: string[];
  includedNodeIds: string[];
  includedFrontIds: string[];
  includedLineIds: string[];
  playerFaction: FactionId | 'gm';
  fogOfWar: boolean;
  reconRadiusKm: number;
  turnNumber: number;
  phase: ScenarioPhase;
  objectives: ScenarioObjective[];
  turnLog: ScenarioTurnLog[];
  updatedAt: string;
}

export interface WorldState {
  id: string;
  version: number;
  title: string;
  description?: string;
  updatedAt: string;
  baseMap: WorldBaseMap;
  activeAgeId: string;
  ages: AgeEra[];
  catalog: CatalogItem[];
  localPlans: Record<string, LocalPlan>;
  timeline: TimelineEvent[];
  snapshots: WorldSnapshot[];
  proposals: PendingProposal[];
  scenarios: WargameScenario[];
}

export interface WorldProjectSummary {
  id: string;
  title: string;
  description: string;
  preset: WorldMapPreset;
  ageCount: number;
  updatedAt: string;
}

export type LayerKey =
  | 'relief'
  | 'hydro'
  | 'graticule'
  | 'worldBorders'
  | 'control'
  | 'tiers'
  | 'borders'
  | 'regions'
  | 'fronts'
  | 'axis'
  | 'supply'
  | 'units'
  | 'drafts'
  | 'bases'
  | 'forts'
  | 'air'
  | 'airRings'
  | 'serv'
  | 'depotRings'
  | 'sites'
  | 'cross'
  | 'mines'
  | 'zones'
  | 'legions'
  | 'picket'
  | 'ind'
  | 'oil'
  | 'rail'
  | 'routes'
  | 'cargo'
  | 'agri'
  | 'powers'
  | 'places'
  | 'story'
  | 'fourth'
  | 'houses'
  | 'pins'
  | 'reviewFlags'
  | 'groups'
  | 'links'
  | 'coupledFronts';

export type LensId =
  | 'strategic'
  | 'operational'
  | 'economic'
  | 'naval'
  | 'rear'
  | 'story'
  | 'fourth'
  | 'all'
  | 'bare';

export type WorkspaceTab = 'map' | 'earth' | 'powers' | 'timeline' | 'regions' | 'settings';

export type MapTool =
  | 'select'
  | 'boxSelect'
  | 'place'
  | 'stamp'
  | 'drawLine'
  | 'drawZone'
  | 'link'
  | 'measure';

export type SelectionTarget =
  | { kind: 'unit'; id: string }
  | { kind: 'node'; id: string }
  | { kind: 'line'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'group'; id: string }
  | { kind: 'edge'; id: string }
  | { kind: 'coupledFront'; id: string }
  | null;

export interface BookmarkView {
  id: string;
  label: string;
  lon: number;
  lat: number;
  zoom: number;
}
