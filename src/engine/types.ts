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
  /** Stable cross-age canonical identity linking the same place/unit/group across Eras */
  canonicalId?: string;
  /** Alternative names absorbed via deduplication or historical renaming */
  aliases?: string[];
  /** Audit trail of entity IDs merged into this canonical record */
  mergedFromIds?: string[];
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
  | 'naval'
  | 'tribe'
  | 'guerrilla'
  | 'pirate'
  | 'gang';

export type LocalForcePosture =
  | 'neutral'
  | 'raiding'
  | 'defending'
  | 'smuggling'
  | 'mercenary'
  | 'hostile'
  | 'allied_local';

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
  posture?: LocalForcePosture;
  affiliation?: string; // e.g. "no patron", "sells fuel to both sides", "bribed by Turkey"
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
  | 'contested_by'
  | 'garrisons'
  | 'controls'
  | 'part_of'
  | 'same_place';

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
  | 'marker'
  // Tactical / FOB / Port / Airfield / Terrain creation kinds
  | 'hq'
  | 'barracks'
  | 'bunker'
  | 'tower'
  | 'helipad'
  | 'warehouse'
  | 'fuel'
  | 'crane'
  | 'gate'
  | 'artillery'
  | 'wall'
  | 'trench'
  | 'road'
  | 'pier'
  | 'rail'
  | 'fence'
  | 'runway'
  | 'zone'
  | 'water'
  | 'highground'
  | 'forest';

export type LocalPlanTheme = 'parchment' | 'blueprint' | 'night';
export type LocalPlanTemplateId =
  | 'fob'
  | 'inland_fort'
  | 'port'
  | 'airfield'
  | 'coastal_fort'
  | 'blank';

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
  /** Optional custom footprint width/height in metres for buildings, pads & compounds */
  w?: number;
  h?: number;
  /** Optional rotation angle in degrees (0-360) */
  rot?: number;
  /** Optional line thickness in metres/visual weight */
  strokeW?: number;
  /** Optional color override */
  color?: string;
  /** Optional dashed stroke override */
  dashed?: boolean;
}

export type LocalBackdropSource = 'satellite' | 'topo' | 'osm' | 'atlas' | 'upload';

export interface LocalPlanBackdrop {
  dataUrl: string;
  source: LocalBackdropSource;
  opacity?: number;
  visible?: boolean;
  lat?: number;
  lon?: number;
  extentAtCapture?: [number, number];
  attribution?: string;
}

export interface LocalPlanElevationGrid {
  cols: number;
  rows: number;
  values: number[];
  minM: number;
  maxM: number;
  visible?: boolean;
}

export interface LocalPlan {
  id: string;
  name: string;
  sub: string;
  extent: [number, number];
  coast: [number, number][][];
  features: LocalPlanFeature[];
  theme?: LocalPlanTheme;
  bgMode?: 'sea' | 'land';
  gridStep?: number;
  templateId?: LocalPlanTemplateId;
  /** Optional geographic anchor [lon, lat] for real-world backdrop & vector imports */
  anchor?: [number, number];
  /** Optional raster backdrop (satellite, topo, OSM, Atlas crop, or uploaded sketch) */
  backdrop?: LocalPlanBackdrop;
  /** Optional sampled elevation grid (metres) for contour shading & spot heights */
  elevation?: LocalPlanElevationGrid;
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

export interface LocalPlanReadiness {
  defenseScore: number; // 0..100
  defenseMultiplier: number; // e.g. 1.0 .. 1.65 combat modifier fed into wargame
  supplyCapacity: number; // 0..100
  supplyRadiusBonusKm: number; // extra km reach on theater map
  reconRadiusKm: number; // radar/watchtower spotting radius
  powerBalance: number; // net power/fuel balance
  firingArcCoveragePct: number; // 0..100
  garrisonCapacity: number;
  featureCount: number;
  bottlenecks: string[];
  grade: 'A' | 'B' | 'C' | 'D';
}

export type StrategicBuildKind =
  | 'fort'
  | 'depot'
  | 'rail'
  | 'oil'
  | 'industry'
  | 'airfield'
  | 'base'
  | 'unit_brigade'
  | 'unit_armor'
  | 'unit_air'
  | 'unit_naval';

export interface StrategicBuildOrder {
  id: string;
  faction: FactionId;
  kind: StrategicBuildKind;
  title: string;
  targetLon: number;
  targetLat: number;
  /** Optional second anchor for corridor builds like rail links */
  endLon?: number;
  endLat?: number;
  costOut: number;
  costSteel: number;
  costOil: number;
  turnsRequired: number;
  turnsDone: number;
  status: 'planned' | 'building' | 'completed' | 'committed';
  committedEntityId?: string;
  notes?: string;
  createdAt: string;
}

export interface ActiveResearchProject {
  techId: string;
  faction: FactionId;
  progress: number; // 0..100
  pointsPerTurn: number;
  provingNodeId?: string;
  stage?: 'concept' | 'prototype';
  startedAt: string;
}

export interface AgeStrategyState {
  /** Unlocked doctrine / technology IDs per faction */
  unlockedTechs: Record<string, string[]>;
  /** Long-term strategic construction & mobilization queue */
  buildQueue: StrategicBuildOrder[];
  /** Active research projects per faction */
  researchProjects: ActiveResearchProject[];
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
  /** Optional long-term grand-strategy tech unlocks & build queue */
  strategy?: AgeStrategyState;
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
  locked?: boolean;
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
  | { type: 'UPDATE_UNIT'; payload: { id: string; patch: Partial<Omit<MilitaryUnit, 'id'>> } }
  | { type: 'PLACE_NODE'; payload: Omit<MapNode, 'id'> }
  | { type: 'MOVE_NODE'; payload: { id: string; lon: number; lat: number } }
  | { type: 'UPDATE_NODE'; payload: { id: string; patch: Partial<Omit<MapNode, 'id'>> } }
  | { type: 'ADD_LINE'; payload: Omit<MapLine, 'id'> }
  | { type: 'UPDATE_LINE'; payload: { id: string; patch: Partial<Omit<MapLine, 'id'>> } }
  | { type: 'ADD_ZONE'; payload: Omit<MapZone, 'id'> }
  | { type: 'UPDATE_ZONE'; payload: { id: string; patch: Partial<Omit<MapZone, 'id'>> } }
  | { type: 'DELETE_ENTITY'; payload: { kind: 'unit' | 'node' | 'line' | 'zone'; id: string } }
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
  | { type: 'ADD_GROWTH_LAW'; payload: LivingGrowthLaw }
  | { type: 'ADD_PROGRESSION_EVENT'; payload: WorldProgressionEvent }
  | { type: 'ADD_CUSTOM_TECH'; payload: CustomTechBlueprint }
  | { type: 'ADD_CUSTOM_RULE'; payload: CustomRuleCard }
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

export type MapStyleId =
  | 'maritime'
  | 'biome'
  | 'resource'
  | 'gallery'
  | 'imperial'
  | 'warroom'
  | 'satellite_ops'
  | 'tactical'
  | 'pastel_relief';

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

export type ScenarioPlayMode = 'gm' | 'hotseat' | 'vs_ai';

export interface SimUnitState {
  unitId: string;
  lon: number;
  lat: number;
  strengthK: number;
  maxStrengthK: number;
  ap: number; // Remaining movement/action points in km equivalent fraction (0..1)
  maxAp: number;
  morale: number; // 0..100
  supplied: boolean;
  supplySource: string | null;
  hasAttacked: boolean;
  destroyed: boolean;
  entrenched: boolean;
}

export interface SimEvent {
  id: string;
  round: number;
  faction: FactionId;
  kind: 'move' | 'combat' | 'capture' | 'supply' | 'ai_turn' | 'round' | 'entrench' | 'victory';
  summary: string;
  from?: LonLat;
  to?: LonLat;
  actorId?: string;
  targetId?: string;
  timestamp: string;
}

export interface ScenarioGameState {
  mode: ScenarioPlayMode;
  turnOrder: FactionId[];
  humanFactions: FactionId[];
  activeFaction: FactionId;
  roundNumber: number;
  targetScore: number;
  unitStates: Record<string, SimUnitState>;
  objectiveOwners: Record<string, FactionId | null>;
  scores: Record<string, number>;
  events: SimEvent[];
  seed: number;
  winner: FactionId | null;
  lastSyncedAt?: string;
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
  /** Isolated turn-based simulation state (optional; keeps canon Age safe during gameplay) */
  gameState?: ScenarioGameState;
  /** Optional scenario-level rulebook & constant overrides */
  ruleOverrides?: Partial<WorldRulebookConfig>;
  /** Optional scenario-specific custom rules/triggers */
  scriptedTriggers?: CustomRuleCard[];
  updatedAt: string;
}

export type LibraryDocCategory = 'lore' | 'faction' | 'chronology' | 'reference' | 'note';

export interface LibraryDocument {
  id: string;
  title: string;
  category: LibraryDocCategory;
  body: string;
  summary?: string;
  factionId?: FactionId;
  yearTag?: string;
  tags?: string[];
  updatedAt: string;
}

export type TerrainGroundKind =
  | 'water'
  | 'plain'
  | 'farmland'
  | 'forest'
  | 'hills'
  | 'mountain'
  | 'alpine'
  | 'marsh'
  | 'desert'
  | 'urban';

export interface TerrainArtPatch {
  id: string;
  name: string;
  /** [minLon, minLat, maxLon, maxLat] */
  bounds: [number, number, number, number];
  cols: number;
  rows: number;
  /** Row-major (north -> south, west -> east) meters above sea level */
  elevations: number[];
  /** Row-major ground-cover classification matching elevations length */
  groundCover: TerrainGroundKind[];
  /** Optional user brush overrides keyed by cell index */
  paintOverrides?: Record<number, TerrainGroundKind>;
  /** Optional elevation brush deltas (meters) keyed by cell index */
  elevationOverrides?: Record<number, number>;
  source: 'live_dem_osm' | 'procedural_atlas';
  opacity: number;
  visible: boolean;
  /** Monotonic counter bumped whenever user paints so cached art canvas re-renders */
  revision: number;
  createdAt: string;
  summary?: string;
}

// --- Layer 0 Invariant Core: CalcTrace, Open Rulebook, Requirements & Unified Memory ---

export interface CalcTraceStep {
  label: string;
  value: number | string;
  op?: 'base' | 'mul' | 'add' | 'sub' | 'div' | 'rule' | 'check';
  paramKey?: string;
  ruleId?: string;
  note?: string;
}

export interface CalcTrace {
  label: string;
  result: number | string;
  unit?: string;
  formula?: string;
  steps: CalcTraceStep[];
}

export type RequirementGate = 'hard' | 'soft';

export type RequirementPredicate =
  | { kind: 'all'; items: RequirementPredicate[] }
  | { kind: 'any'; items: RequirementPredicate[] }
  | { kind: 'not'; item: RequirementPredicate }
  | { kind: 'has_tech'; techId: string }
  | { kind: 'branch_level'; branch: keyof PowerTech; min: number }
  | { kind: 'controls_node_category'; category: NodeCategory; minCount: number; nearSea?: boolean }
  | { kind: 'controls_named_site'; query: string }
  | { kind: 'has_local_plan_readiness'; category?: NodeCategory; minDefense?: number; minPower?: number }
  | { kind: 'corridor_network'; lineCategory: LineCategory; minCount: number }
  | { kind: 'resource_capacity'; resource: 'steel' | 'oil' | 'output' | 'pop'; min: number }
  | { kind: 'year_range'; minYear?: number; maxYear?: number }
  | { kind: 'timeline_event_tag'; keyword: string }
  | { kind: 'graph_relation'; relation: RelationType; minEdges: number }
  | { kind: 'season_is'; season: string }
  | { kind: 'terrain_is'; terrain: TerrainGroundKind }
  | { kind: 'unit_supplied'; expected: boolean }
  | { kind: 'world_var'; key: string; op: '>=' | '<=' | '==' | '!='; value: number | string | boolean };

export interface RequirementRule {
  id: string;
  label: string;
  gate: RequirementGate;
  /** Applied when a soft requirement is NOT met (e.g. 0.65 = -35% research speed) */
  softPenaltyMul?: number;
  /** Applied when a soft requirement IS met (e.g. 1.3 = +30% accelerator) */
  softBonusMul?: number;
  predicate: RequirementPredicate;
}

export type CombatAlgorithmId = 'operational' | 'lanchester' | 'crt' | 'custom_formula';

export type RuleHook =
  | 'combat_attack'
  | 'combat_defense'
  | 'move_range'
  | 'supply_reach'
  | 'research_speed'
  | 'turn_start';

export interface CustomRuleCard {
  id: string;
  name: string;
  enabled: boolean;
  hook: RuleHook;
  priority: number;
  condition: RequirementPredicate;
  effectKind: 'mul' | 'add' | 'morale_delta' | 'strength_delta' | 'vp_delta' | 'log';
  effectValue: number;
  logMessage?: string;
  description?: string;
}

export interface TerrainCombatMod {
  defenseBonus: number;
  moveCostMul: number;
  attritionPerTurn?: number;
}

export interface UnitDoctrineOverride {
  moveKm?: number;
  attackRangeKm?: number;
  attackFactor?: number;
  defenseFactor?: number;
  domain?: 'land' | 'air' | 'naval';
  label?: string;
}

export interface WorldRulebookConfig {
  strictness: 'hybrid' | 'strict' | 'sandbox';
  combatAlgorithm: CombatAlgorithmId;
  customAttackFormula?: string;
  customDefenseFormula?: string;
  paramOverrides: Record<string, number>;
  unitDoctrineOverrides: Partial<Record<UnitType, UnitDoctrineOverride>>;
  terrainOverrides: Partial<Record<TerrainGroundKind, Partial<TerrainCombatMod>>>;
  customRules: CustomRuleCard[];
  aiWeights?: {
    attackOddsThreshold?: number;
    objectiveWeight?: number;
    entrenchBias?: number;
    artyFocus?: number;
  };
}

export interface ProgressionEventChoice {
  id: string;
  label: string;
  description: string;
  varUpdates?: Record<string, number | string | boolean>;
  timelineTitle?: string;
  timelineText?: string;
  memoryNote?: string;
  /** Optional open recipes describing what physically appears on the map when this choice is made */
  manifest?: ManifestRecipe[];
}

// --- Living World: Manifestation Engine (decisions -> things that appear on the map) ---

/** Where the engine looks for a sensible spot for a new thing */
export type ManifestSiteAnchor =
  | 'friendly_node' // near a friendly node (optionally of given categories)
  | 'friendly_capital' // near the faction's power seat / largest settlement
  | 'coast' // on land, within a short hop of open sea, near friendly ground
  | 'frontier' // on the friendly side, facing the nearest hostile presence
  | 'between_friendly' // lines only: connects two friendly nodes not yet linked
  | 'anchor_point'; // explicit lon/lat (e.g. AI or author supplied)

export interface ManifestSiting {
  anchor: ManifestSiteAnchor;
  nearCategories?: NodeCategory[];
  minKm?: number;
  maxKm?: number;
  /** Minimum spacing (km) from any existing node so the map does not clump */
  spacingKm?: number;
  /** Defaults to true for nodes/units/zones; set false for sea installations */
  requireLand?: boolean;
  /** Keep at least this far (km) from open sea, e.g. inland arsenals */
  avoidCoastKm?: number;
  lonLat?: LonLat;
}

export interface ManifestRecipe {
  id: string;
  /** Human label, e.g. "Radar mast" */
  label: string;
  entity: 'node' | 'line' | 'unit' | 'zone';
  nodeCategory?: NodeCategory;
  subtype?: string;
  lineCategory?: LineCategory;
  unitType?: UnitType;
  echelon?: string;
  strength?: string;
  zoneCategory?: ZoneCategory;
  zoneRadiusKm?: number;
  radiusKm?: number;
  count: number;
  siting: ManifestSiting;
  /** Tokens: {near} nearest friendly place, {n} ordinal, {faction} faction label, {label} recipe label */
  nameTemplate?: string;
  notes?: string;
}

/** A data-driven "growth law": when its predicate holds, the living world may grow this recipe on a season tick */
export interface LivingGrowthLaw {
  id: string;
  label: string;
  description: string;
  weight: number;
  enabled: boolean;
  condition: RequirementPredicate;
  recipe: ManifestRecipe;
}

export interface ManifestLogItem {
  kind: 'node' | 'line' | 'unit' | 'zone';
  id: string;
  label: string;
  lon: number;
  lat: number;
  pts?: LonLat[];
  why: string;
}

export interface ManifestLogEntry {
  id: string;
  at: string;
  year: number;
  season: string;
  ageId: string;
  source: 'choice' | 'build' | 'pulse' | 'ai' | 'manual';
  sourceLabel: string;
  faction: FactionId;
  items: ManifestLogItem[];
}

export interface LivingWorldSettings {
  /** Faction whose perspective drives dilemmas and growth */
  faction: FactionId;
  /** Automatically make decisions physically appear on the map */
  autoManifest: boolean;
  /** 0 = frozen, 1 = gentle, 2 = lively, 3 = booming (items grown per season) */
  pulseIntensity: 0 | 1 | 2 | 3;
  /** Auto-commit finished strategic builds onto the map on each season tick */
  autoCommitBuilds: boolean;
  seed: number;
  tickCount: number;
}

export interface WorldProgressionEvent {
  id: string;
  title: string;
  category: 'tech' | 'political' | 'economic' | 'military' | 'lore';
  summary: string;
  trigger: RequirementPredicate;
  choices: ProgressionEventChoice[];
  triggeredYear?: number;
  resolvedChoiceId?: string;
  repeatable?: boolean;
  custom?: boolean;
}

export interface CustomTechBlueprint {
  id: string;
  branch: keyof PowerTech;
  tier: 1 | 2 | 3;
  name: string;
  short: string;
  eraHint?: string;
  prereqIds: string[];
  minBranchLevel: number;
  researchCost: number;
  summary: string;
  conceptualPremise?: string;
  effectLabels: string[];
  modifiers: Record<string, number>;
  requirements: RequirementRule[];
  unlocksBuilds?: StrategicBuildKind[];
  custom?: boolean;
}

export type BuiltinChatModeId = 'casual' | 'war_report' | 'narrative' | 'in_universe' | 'coauthor';
export type ChatModeIconHint = 'coffee' | 'radio' | 'feather' | 'scroll' | 'compass' | 'sparkles' | 'message';

export interface ChatModeDefinition {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  tone: string;
  iconHint: ChatModeIconHint;
  placeholderHint: string;
  defaultLibraryCategory: LibraryDocCategory;
  /** Editable system instructions sent to the AI in this mode */
  instructions: string;
  /** Whether approval-gated atlas-patch proposals are enabled by default in this mode */
  allowMapPatchesDefault?: boolean;
  /** True for user-created modes (deletable); false/omitted for built-ins (resettable) */
  custom?: boolean;
}

export interface ChatStylePrefs {
  /** Keep replies natural & conversational without forced headings or canned closing questions */
  freeform: boolean;
  /** Desired response length */
  verbosity: 'concise' | 'balanced' | 'deep';
  /** Include shared worldbuilding grounding guidelines (can be toggled off for pure free chat) */
  includeGroundRules: boolean;
}

export interface ChatThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  mode?: string;
  voice?: string;
  source?: 'ai' | 'local';
  modelLabel?: string;
  editedAt?: string;
}

export interface ChatThreadRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  anchor: LonLat;
  placeName: string;
  targetYear: number;
  radiusKm: number;
  startingVersion?: string;
  mode?: string;
  voice?: string;
  pinnedDocId?: string;
  tags?: string[];
  olderSummary?: string;
  importedFrom?: string;
  /** Optional lineage metadata when branched from another conversation message */
  parentThreadId?: string;
  parentThreadTitle?: string;
  branchedFromMessageId?: string;
  messages: ChatThreadMessage[];
}

export type MemoryKind =
  | 'canon_fact'
  | 'character_arc'
  | 'political_tension'
  | 'world_law'
  | 'open_question'
  | 'working_note';

export type MemoryLifecycle = 'pinned' | 'active' | 'expiring' | 'archived';

export interface WorldMemoryEntry {
  id: string;
  title: string;
  body: string;
  kind: MemoryKind;
  lifecycle: MemoryLifecycle;
  scope: 'world' | 'age' | 'faction' | 'entity' | 'region';
  ageId?: string;
  factionId?: FactionId;
  entityCanonicalId?: string;
  lonLat?: LonLat;
  tags?: string[];
  sourceThreadId?: string;
  createdAt: string;
  updatedAt: string;
  /** Optional ISO expiration date for working notes / expiring scratchpad memories */
  expiresAt?: string;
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
  libraryDocs?: LibraryDocument[];
  terrainPatches?: TerrainArtPatch[];
  /** Layer 0 Open Rulebook: tunable constants, unit doctrines, terrain mods, formulas, IF-THEN rules */
  rulebook?: WorldRulebookConfig;
  /** User-authored custom Tech / Doctrine Blueprints layered onto the base catalog */
  customTechs?: CustomTechBlueprint[];
  /** World Progression Milestones & Triggered Events (exploratory progression loop) */
  progressionEvents?: WorldProgressionEvent[];
  /** Key-value world state variables toggled by events, reforms, and custom rules */
  worldVars?: Record<string, number | string | boolean>;
  /** Unified persistent chat thread archive (travels with exports, disk backups, and Library) */
  chatThreads?: ChatThreadRecord[];
  /** Global custom AI instructions shared across Map Chat, Hub Chat & Voice Companion */
  chatCustomInstructions?: string;
  /** Open response-style preferences (freeform, verbosity, grounding rules toggle) */
  chatStylePrefs?: ChatStylePrefs;
  /** User-created custom chat modes AND user overrides of built-in modes */
  customChatModes?: ChatModeDefinition[];
  /** Structured World Memory Vault (canon facts, arcs, tensions, expiring scratchpad notes) */
  memoryEntries?: WorldMemoryEntry[];
  /** Living World: chronicle of everything that physically appeared on the map and why */
  manifestLog?: ManifestLogEntry[];
  /** Living World: per-choice recipe overrides (choiceId -> recipes) editable in-app */
  manifestRecipeOverrides?: Record<string, ManifestRecipe[]>;
  /** Living World: growth law overrides / additions (merged over the built-in laws by id) */
  growthLaws?: LivingGrowthLaw[];
  /** Living World: perspective faction, pulse intensity, auto-manifest toggles */
  livingWorld?: LivingWorldSettings;
  /** Living Organism Play Mode: focused decisions-only run state (situations, directives, factions, pulse, chronicle) */
  livingOrganism?: LivingOrganismState;
  /** User-saved custom layer visibility sets persisted right inside Layers */
  customLayerPresets?: CustomLayerPreset[];
  appliedAddonIds?: string[];
  dismissedSeedIds?: {
    ages?: string[];
    timeline?: string[];
    scenarios?: string[];
    localPlans?: string[];
  };
}

export type LivingDirectiveId =
  | 'fortify_frontiers'
  | 'rail_and_industry'
  | 'maritime_trade'
  | 'civic_consolidation'
  | 'tech_horizon'
  | 'quiet_observation';

export type LivingMapLens = 'atlas' | 'supply' | 'industry' | 'tension';

export interface LivingSituationChoice {
  id: string;
  label: string;
  subtitle: string;
  tensionDelta: number;
  stabilityDelta?: number;
  supplyDelta?: number;
  industryDelta?: number;
  moraleDelta?: number;
  factionDeltas?: Partial<Record<FactionId, number>>;
  recipes?: ManifestRecipe[];
  worldVarPatch?: Record<string, string | number | boolean>;
  consequenceText: string;
}

export interface LivingSituation {
  id: string;
  title: string;
  category: 'logistics' | 'military' | 'maritime' | 'civic' | 'archive';
  summary: string;
  stage: number;
  maxStage: number;
  /** 0–100 tension/completion bar; hitting 100 triggers an autonomous tipping point */
  progress: number;
  status: 'active' | 'resolved' | 'tipped';
  anchor: LonLat;
  placeName: string;
  faction?: FactionId;
  choices: LivingSituationChoice[];
  historyLog: string[];
  resolvedOutcome?: string;
  custom?: boolean;
}

export interface LivingFactionAgenda {
  faction: FactionId;
  name: string;
  traits: string[];
  agendaTitle: string;
  agendaDetail: string;
  /** 0–100 standing / alignment with the active realm */
  trust: number;
  posture: 'cooperative' | 'watchful' | 'strained' | 'hostile';
  lastReaction?: string;
}

export interface LivingOrganismPulse {
  seasonLabel: string;
  stability: number;
  supplyHealth: number;
  industrialPulse: number;
  civicMorale: number;
  chokepointCount: number;
  starvedUnits: number;
  connectedNodes: number;
  totalNodes: number;
  summary: string;
}

export interface LivingChronicleEntry {
  id: string;
  seasonLabel: string;
  headline: string;
  detail: string;
  kind: 'situation' | 'decision' | 'growth' | 'faction' | 'logistics';
  anchor?: LonLat;
}

export interface LivingOrganismState {
  activeDirective: LivingDirectiveId;
  rulesLocked: boolean;
  startingFaction: FactionId;
  runStartedAt?: string;
  runLabel?: string;
  pulse: LivingOrganismPulse;
  situations: LivingSituation[];
  factions: LivingFactionAgenda[];
  chronicle: LivingChronicleEntry[];
}

export interface CustomLayerPreset {
  id: string;
  name: string;
  layers: Partial<Record<LayerKey, boolean>>;
  updatedAt: string;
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

export type WorkspaceTab = 'map' | 'earth' | 'transport' | 'industry' | 'powers' | 'timeline' | 'regions' | 'library' | 'settings';

export type MapTool =
  | 'select'
  | 'boxSelect'
  | 'place'
  | 'stamp'
  | 'drawLine'
  | 'drawZone'
  | 'link'
  | 'measure'
  | 'paintTerrain';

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
