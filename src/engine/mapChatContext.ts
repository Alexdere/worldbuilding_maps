import { haversineKm } from '../utils/geo';
import {
  analyzeNetworkBottlenecks,
  analyzeSupplyNetwork,
  getEntityEdges,
  RELATION_META,
  resolveEntityLabel,
  resolveUnitFieldSupply,
  type ChokePointReport,
} from './graph';
import {
  MEMORY_KIND_META,
  MEMORY_LIFECYCLE_META,
  retrieveRelevantMemories,
} from './knowledgeIO';
import { formatLivingOrganismChatContext } from './livingOrganism';
import { getTechNode } from './strategy';
import type {
  AgeEra,
  BuiltinChatModeId,
  ChatModeDefinition,
  ChatModeIconHint,
  ChatStylePrefs,
  ChatThreadMessage,
  ChatThreadRecord,
  CoupledFront,
  GraphEntityKind,
  LibraryDocCategory,
  LonLat,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  TimelineEvent,
  WorldMemoryEntry,
  WorldState,
} from './types';

export const MAP_CHAT_HOUSE_RULES = [
  'The world guide, active map entries, timeline, and memory vault are your canonical ground — check what already exists before inventing.',
  'Respect real distances, terrain, rail/sea supply, seasonal weather, and industrial cost. Play every faction honestly.',
  'Where older notes disagree, briefly mention which version you are building on instead of silently erasing the other.',
  'Entries marked "unsure" or "rework" are open placements, not settled canon.',
  'Keep supernatural or Fourth Archive elements understated and implied through physical detail unless asked otherwise.',
  'If the chosen year has no dedicated map page, mention briefly which starting map page you are extrapolating from.',
].join('\n');

export const MAP_CHAT_KEEP_LAST_MESSAGES = 20;
const MAX_PLACE_CHARS = 24000; // ~6,000 tokens cap for local ground entries
const MAX_PINNED_DOC_CHARS = 10000;

/** Supports all built-in modes ('casual' | 'war_report' | 'narrative' | 'in_universe' | 'coauthor'), legacy 'discuss', and any user-created custom mode ID */
export type ChatWorkshopMode = string;

export type InUniverseVoice =
  | 'compact_command'
  | 'turkish_staff'
  | 'correspondent'
  | 'syndicate_broker'
  | 'fourth_archive';

export type ChatModeMeta = ChatModeDefinition;

export const DEFAULT_CHAT_STYLE_PREFS: ChatStylePrefs = {
  freeform: false,
  verbosity: 'balanced',
  includeGroundRules: true,
};

export const BUILTIN_CHAT_MODES: ChatModeDefinition[] = [
  {
    id: 'casual',
    label: 'Casual Chat',
    shortLabel: 'Casual',
    description:
      'Relaxed, natural back-and-forth with a thoughtful co-creator — kick around ideas, brainstorm loosely, or chat without rigid templates.',
    tone: 'Warm, natural, un-formulaic',
    iconHint: 'coffee',
    placeholderHint: 'Just talk freely — brainstorm an idea, ask a quick question, or vibe-check the map…',
    defaultLibraryCategory: 'note',
    allowMapPatchesDefault: false,
    instructions: [
      'Talk naturally like a sharp, friendly fellow worldbuilder sitting across the table.',
      'Do NOT force markdown section headers, numbered report templates, bullet-point walls, or canned lists of follow-up questions unless the creator asks for them.',
      'Match the creator’s energy and length: if they ask a quick casual question, reply conversationally in a few natural sentences or short paragraphs.',
      'Weave in real places, units, and distances from the map context effortlessly when relevant, without sounding like a formal briefing.',
    ].join('\n'),
  },
  {
    id: 'war_report',
    label: 'War Report / Sitrep',
    shortLabel: 'War Report',
    description:
      'Crisp military & intelligence rapport straight from the theater — force disposition, bearings, supply pressure, friction, and commander options.',
    tone: 'Terse, tactical, field-rapport',
    iconHint: 'radio',
    placeholderHint: 'Request a front-line sitrep, sector threat report, supply audit, or casualty/readiness estimate…',
    defaultLibraryCategory: 'faction',
    allowMapPatchesDefault: false,
    instructions: [
      'Deliver an authentic, crisp military / theater intelligence rapport straight from the front or operations room.',
      'Open with a compact signal header (`WAR REPORT // <SECTOR> // YEAR <Y>, <SEASON>`), followed by tight operational sections: Situation & Weather, Force Disposition (real units, strengths, bearings & km), Logistics & Choke-Point Status, Enemy / Friction Indicators, and Immediate Commander Options.',
      'Stay unsentimental, concrete, and grounded in exact map numbers, terrain, and supply vulnerability. Avoid literary fluff.',
    ].join('\n'),
  },
  {
    id: 'narrative',
    label: 'Scene & Fiction',
    shortLabel: 'Scene',
    description:
      'Pure atmospheric storytelling — scenes, dialogue, letters, tavern rumors, and vignettes rooted in real map ground with zero meta-commentary.',
    tone: 'Vivid, sensory, literary',
    iconHint: 'feather',
    placeholderHint: 'Set a scene, POV character, weather, or moment to bring alive in prose…',
    defaultLibraryCategory: 'lore',
    allowMapPatchesDefault: false,
    instructions: [
      'Write pure, immersive fiction — scenes, dialogue, eyewitness vignettes, or chronicle passages anchored in the map’s real places, units, weather, and year.',
      'Use concrete sensory detail (coal smoke, damp wool, telegraph clicks, limestone, diesel, sea salt, voices) and natural human dialogue.',
      'Do NOT append out-of-universe bullet summaries, craft notes, or analytical questions at the end. Let the story stand on its own.',
    ].join('\n'),
  },
  {
    id: 'in_universe',
    label: 'In-Universe Voice',
    shortLabel: 'In-Universe',
    description:
      'Period-authentic primary source documents written strictly in character (Compact HQ, Turkish Staff, Correspondent, Syndicate, or Fourth Archive).',
    tone: 'Diegetic, period-authentic, partisan',
    iconHint: 'scroll',
    placeholderHint: 'Request a staff cable, censored press wire, freight ledger, or Fourth Archive folio…',
    defaultLibraryCategory: 'lore',
    allowMapPatchesDefault: false,
    instructions: [
      'Write ENTIRELY in character as a period-authentic primary source document in the selected faction/persona voice.',
      'Include matching header metadata (Callsign, Date/Year/Season, Sector, Routing), authentic institutional bias, and fog-of-war blind spots.',
      'Never break character with out-of-universe meta commentary unless explicitly asked.',
    ].join('\n'),
  },
  {
    id: 'coauthor',
    label: 'Map & Canon Builder',
    shortLabel: 'Co-Author',
    description:
      'Structured canon auditor and cartographic co-author — spot continuity gaps and draft concrete approval-gated map & world-system patches.',
    tone: 'Structured, cartographic, actionable',
    iconHint: 'compass',
    placeholderHint: 'Design units, forts, supply hubs, growth laws, dilemmas, or audit local canon…',
    defaultLibraryCategory: 'reference',
    allowMapPatchesDefault: true,
    instructions: [
      'Act as a hands-on cartographic co-author and canon engineer turning ideas into concrete map & world-system additions.',
      'Check existing nearby entities, corridors, and Memory Vault facts first so new placements connect cleanly into the network.',
      'Mark invented suggestions plainly as `[Idea / unsure]` and tie them to realistic locations or terrain-sited recipes.',
    ].join('\n'),
  },
];

const BUILTIN_MODE_MAP: Record<BuiltinChatModeId, ChatModeDefinition> = BUILTIN_CHAT_MODES.reduce(
  (acc, m) => {
    acc[m.id as BuiltinChatModeId] = m;
    return acc;
  },
  {} as Record<BuiltinChatModeId, ChatModeDefinition>
);

/** Backward-compatible lookup map (includes legacy 'discuss' mapped smoothly to 'casual') */
export const CHAT_MODE_META: Record<string, ChatModeDefinition> = {
  ...BUILTIN_MODE_MAP,
  discuss: BUILTIN_MODE_MAP.casual,
};

export function normalizeChatModeId(mode?: string): string {
  if (!mode || mode === 'discuss') return 'casual';
  return mode;
}

export function isBuiltinChatModeId(id: string): id is BuiltinChatModeId {
  return id in BUILTIN_MODE_MAP;
}

/**
 * Returns the full ordered list of available Chat Modes:
 * all 5 built-in modes (with any user edits merged in by id) + all user-created custom modes.
 */
export function getEffectiveChatModes(customModes?: ChatModeDefinition[]): ChatModeDefinition[] {
  const overrideMap = new Map<string, ChatModeDefinition>();
  const extras: ChatModeDefinition[] = [];
  for (const cm of customModes || []) {
    if (!cm || !cm.id) continue;
    if (isBuiltinChatModeId(cm.id)) {
      overrideMap.set(cm.id, { ...BUILTIN_MODE_MAP[cm.id], ...cm, custom: false });
    } else {
      extras.push({ ...cm, custom: true });
    }
  }
  const mergedBuiltins = BUILTIN_CHAT_MODES.map((base) => overrideMap.get(base.id) || base);
  return [...mergedBuiltins, ...extras];
}

export function resolveChatMode(
  modeId: string | undefined,
  customModes?: ChatModeDefinition[]
): ChatModeDefinition {
  const norm = normalizeChatModeId(modeId);
  const all = getEffectiveChatModes(customModes);
  return all.find((m) => m.id === norm) || BUILTIN_MODE_MAP.casual;
}

export interface InUniverseVoiceMeta {
  id: InUniverseVoice;
  label: string;
  shortLabel: string;
  callsign: string;
  signatureHeader: string;
  personaInstructions: string;
  defaultCategory: LibraryDocCategory;
}

export const IN_UNIVERSE_VOICE_META: Record<InUniverseVoice, InUniverseVoiceMeta> = {
  compact_command: {
    id: 'compact_command',
    label: 'Compact High Command Dispatch',
    shortLabel: 'Compact HQ',
    callsign: 'HQ-COMPACT / OPS-3',
    signatureHeader: 'COMPACT SUPREME OPERATIONS DIRECTORATE // SIGNAL PRIORITY FLASH',
    personaInstructions:
      'Write as a senior staff officer in Compact High Command. Crisp military staff prose, railhead distances, brigade readiness, logistics tonnage, understated institutional confidence, and sober attention to overstretched flanks and opposing Turkish/regional rail power.',
    defaultCategory: 'faction',
  },
  turkish_staff: {
    id: 'turkish_staff',
    label: 'Turkish General Staff Memorandum',
    shortLabel: 'Turkish Staff',
    callsign: 'ERKAN-I HARBIYE / THRACE DESK',
    signatureHeader: 'GENERAL STAFF OF THE REPUBLIC // THEATRE OPERATIONS BUREAU (EYES ONLY)',
    personaInstructions:
      'Write as an operations planner on the Turkish General Staff. Unsentimental, disciplined analysis focused on the Straits, Gallipoli approaches, Anatolian rail bottlenecks, coastal artillery coverage, reserve mobilization, and preserving operational depth.',
    defaultCategory: 'faction',
  },
  correspondent: {
    id: 'correspondent',
    label: 'Frontline Correspondent Wire',
    shortLabel: 'Correspondent',
    callsign: 'PRESS WIRE / FIELD DESPATCH',
    signatureHeader: 'PRESS WIRELESS CABLE // VIA THESSALONIKI RELAY — PASSED BY FIELD CENSOR',
    personaInstructions:
      'Write as a veteran interwar/near-modern war correspondent filing from a damp telegraph office or troop-train siding. Vivid human observation—mud, coal smoke, requisitioned lorries, soldiers’ rumours, occasional `[EXCISED BY CENSOR]` gaps, journalistic rhythm balancing eyewitness grit with strategic stakes.',
    defaultCategory: 'lore',
  },
  syndicate_broker: {
    id: 'syndicate_broker',
    label: 'Mediterranean Merchant Syndicate Ledger',
    shortLabel: 'Syndicate',
    callsign: 'CLEARING DESK // AEGEAN LEDGER',
    signatureHeader: 'LEVANT & AEGEAN CLEARING HOUSE // PRIVATE FREIGHT & WAR-RISK CIRCULAR',
    personaInstructions:
      'Write as an astute Mediterranean freight broker, underwriter, and smuggling syndicate factor. Interpret military reality through hull war-risk premia, bunker oil availability, scrip discount rates, customs bribes, neutral flags, and which port cranes are still turning.',
    defaultCategory: 'reference',
  },
  fourth_archive: {
    id: 'fourth_archive',
    label: 'Fourth Archive Encrypted Folio',
    shortLabel: 'Fourth Archive',
    callsign: 'ARCHIVIST-IV / SEAL RECORD',
    signatureHeader: 'FOURTH ARCHIVE // MARGINALIA FOLIO — SEAL GRADE IV (RESTRICTED)',
    personaInstructions:
      'Write as a meticulous archivist-investigator of the Fourth Archive compiling cross-referenced marginalia. Keep every supernatural or anomalous thread strictly implied and anchored in physical discrepancies—shifted survey benchmarks, quiet seal-houses, mismatched casualty rolls, weather diverging from meteorological tables. Scholarly, haunted, spare.',
    defaultCategory: 'lore',
  },
};

export interface ChatSelectedEntityContext {
  kind: string;
  id: string;
  label: string;
  summary?: string;
  lon?: number;
  lat?: number;
}

export interface ChatPinnedDocContext {
  id: string;
  title: string;
  category?: string;
  yearTag?: string;
  body: string;
}

export interface MapChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  anchor?: LonLat;
  targetYear?: number;
  mode?: ChatWorkshopMode;
  voice?: InUniverseVoice;
  source?: 'live' | 'offline_desk';
  modelLabel?: string;
  editedAt?: string;
}

export interface SavedMapTalk {
  id: string;
  worldId: string;
  title: string;
  placeName: string;
  anchor: LonLat;
  targetYear: number;
  radiusKm: number;
  startingAgeId: string;
  startingAgeName: string;
  startingYear: number;
  startingTurnLabel?: string;
  mode?: ChatWorkshopMode;
  voice?: InUniverseVoice;
  messages: MapChatMessage[];
  olderSummary?: string;
  parentThreadId?: string;
  parentThreadTitle?: string;
  branchedFromMessageId?: string;
  heldProposals: Array<{
    id: string;
    summary: string;
    note: string;
    targetYear: number;
    startingVersion: string;
    commandJson: Record<string, unknown>;
    locationless?: boolean;
  }>;
  updatedAt: string;
}

export interface ResolvedChatYear {
  age: AgeEra | null;
  effectiveAge: AgeEra | null;
  startingAgeId: string;
  startingAgeName: string;
  startingYear: number;
  startingTurnLabel: string | null;
  exactYearMatch: boolean;
  isBeforeFirstAge: boolean;
  hasSharedYearSibling: boolean;
  chipLabel: string;
  yearHeader: string;
}

/**
 * Builds the open, user-inspectable & editable system prompt for Chat across Map, Hub, and Voice.
 * Respects custom modes, edited built-in modes, global custom instructions, and style preferences.
 */
export function buildMapChatSystemPrompt(options?: {
  mode?: ChatWorkshopMode;
  voice?: InUniverseVoice;
  pinnedDocTitle?: string;
  selectedEntityLabel?: string;
  worldTitle?: string;
  memoryCount?: number;
  allowMapPatches?: boolean;
  pinnedJsonCount?: number;
  customModes?: ChatModeDefinition[];
  customInstructions?: string;
  stylePrefs?: Partial<ChatStylePrefs>;
}): string {
  const modeDef = resolveChatMode(options?.mode, options?.customModes);
  const voice: InUniverseVoice = options?.voice || 'compact_command';
  const worldTitle = options?.worldTitle ? `"${options.worldTitle}"` : 'this worldbuilding atlas';
  const prefs: ChatStylePrefs = {
    ...DEFAULT_CHAT_STYLE_PREFS,
    ...(options?.stylePrefs || {}),
  };

  const sections: string[] = [];

  if (prefs.includeGroundRules) {
    sections.push(
      [
        `You are collaborating with the creator on ${worldTitle}.`,
        MAP_CHAT_HOUSE_RULES,
      ].join('\n')
    );
  } else {
    sections.push(
      `You are collaborating freely with the creator on ${worldTitle}. Use the live map & canon context below whenever helpful, without rigid formatting constraints.`
    );
  }

  const modeLines: string[] = [
    `=== MODE: ${modeDef.label.toUpperCase()} ===`,
    modeDef.instructions.trim(),
  ];

  if (modeDef.id === 'in_universe') {
    const vMeta = IN_UNIVERSE_VOICE_META[voice] || IN_UNIVERSE_VOICE_META.compact_command;
    modeLines.push(
      `VOICE: ${vMeta.label} (${vMeta.callsign})`,
      `SIGNATURE HEADER: ${vMeta.signatureHeader}`,
      vMeta.personaInstructions
    );
  }
  sections.push(modeLines.join('\n'));

  const styleHints: string[] = [];
  if (prefs.freeform) {
    styleHints.push(
      'FREEFORM STYLE: Avoid rigid templates, numbered headings, or formulaic closing checklists — respond conversationally and naturally.'
    );
  }
  if (prefs.verbosity === 'concise') {
    styleHints.push('LENGTH: Keep replies crisp and tight (roughly 1–3 short paragraphs unless more detail is asked for).');
  } else if (prefs.verbosity === 'deep') {
    styleHints.push('LENGTH: Go deep and thorough, unpacking causal chains, specific map details, and rich nuances.');
  }
  if (styleHints.length > 0) {
    sections.push(styleHints.join('\n'));
  }

  const customInstr = (options?.customInstructions || '').trim();
  if (customInstr) {
    sections.push(`=== CREATOR CUSTOM INSTRUCTIONS ===\n${customInstr}`);
  }

  const pinInstructions: string[] = [];
  if (options?.selectedEntityLabel) {
    pinInstructions.push(
      `PINNED FOCUS ENTITY: "${options.selectedEntityLabel}" is actively pinned from the map. Foreground its dossier, notes, and relational graph connections wherever relevant.`
    );
  }
  if (options?.pinnedJsonCount && options.pinnedJsonCount > 0) {
    pinInstructions.push(
      `PINNED ENTITY JSON (${options.pinnedJsonCount}): Exact live JSON objects for these specific units/nodes are supplied below. Always reuse their exact \`id\` when proposing edits or moves.`
    );
  }
  if (options?.pinnedDocTitle) {
    pinInstructions.push(
      `PINNED LIBRARY DOCUMENT: "${options.pinnedDocTitle}" is pinned into context. Treat it as active primary reference material for tone, terminology, and continuity.`
    );
  }
  if (options?.memoryCount && options.memoryCount > 0) {
    pinInstructions.push(
      `WORLD MEMORY VAULT: ${options.memoryCount} high-signal continuity card(s) are loaded below. Honor Pinned Canon facts, active character arcs, and world laws consistently without contradicting them.`
    );
  }
  if (pinInstructions.length > 0) {
    sections.push(pinInstructions.join('\n'));
  }

  const patchesEnabled =
    options?.allowMapPatches ?? Boolean(modeDef.allowMapPatchesDefault || modeDef.id === 'coauthor');
  if (patchesEnabled) {
    sections.push(
      [
        '=== APPROVAL-GATED MAP PATCHES (OPTIONAL) ===',
        'When the creator asks to add, place, modify, move, link, fortify, expand, or remove map units, nodes, corridors, or zones, append ONE fenced ` ```atlas-patch ` JSON array at the end of your reply.',
        'Nothing is applied automatically — the studio renders an interactive Approval Card with map ghosts and field diffs so the creator can inspect, edit, and approve.',
        'Supported array entries:',
        '- Create unit: `{"type":"PLACE_UNIT","payload":{"label":"...","side":"compact","type":"inf|mech|arty|rocket|hq|garrison|marine|air|naval","echelon":"Brigade","strength":"95%","lon":26.5,"lat":41.6,"notes":"..."}}`',
        '- Edit unit by exact id: `{"type":"UPDATE_UNIT","payload":{"id":"<exact unit id>","patch":{"strength":"100%","posture":"defend","notes":"..."}}}`',
        '- Create node: `{"type":"PLACE_NODE","payload":{"name":"...","category":"place|base|fort|airfield|industry|oil|depot|site|crossing|mine|story","faction":"compact","lon":26.5,"lat":41.6,"tier":2,"notes":"..."}}`',
        '- Edit node by exact id: `{"type":"UPDATE_NODE","payload":{"id":"<exact node id>","patch":{"tier":1,"output":120,"notes":"..."}}}`',
        '- Draw line/zone/link/remove: `ADD_LINE` (`pts:[[lon,lat],...]`), `ADD_ZONE`, `ADD_EDGE` (`fromId`,`toId`,`relation`), `DELETE_ENTITY` (`kind`,`id`).',
        '- Author world systems (approval-gated): `ADD_GROWTH_LAW` (Living World seasonal law), `ADD_PROGRESSION_EVENT` (dilemma with choices & optional `manifest` recipes), `ADD_CUSTOM_TECH` (tech blueprint), `ADD_CUSTOM_RULE` (wargame IF-THEN rule).',
        '- Coordinate-free terrain siting (prefer when placing generic works without exact coords): `{"recipe":{"label":"Radar Mast","entity":"node","nodeCategory":"site","count":1,"anchor":"coast|frontier|friendly_node|between_friendly","minKm":20,"maxKm":95,"nameTemplate":"{near} Radar Mast"}}`.',
        'Only emit an `atlas-patch` block when proposing concrete map edits or additions; omit it during pure lore discussion unless asked.',
      ].join('\n')
    );
  }

  return sections.join('\n\n');
}

function minDistToPointsKm(anchor: LonLat, pts: LonLat[] | undefined): number {
  if (!pts || pts.length === 0) return Infinity;
  let best = Infinity;
  for (const pt of pts) {
    const d = haversineKm(anchor, pt);
    if (d < best) best = d;
  }
  return best;
}

function minDistToLineSegmentKm(anchor: LonLat, a: LonLat, b: LonLat): number {
  // Approximate planar projection at mid-latitude for segment distance
  const cosLat = Math.max(0.2, Math.cos((((a[1] + b[1]) * 0.5) * Math.PI) / 180));
  const ax = a[0] * cosLat;
  const ay = a[1];
  const bx = b[0] * cosLat;
  const by = b[1];
  const px = anchor[0] * cosLat;
  const py = anchor[1];
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return haversineKm(anchor, a);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const closest: LonLat = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return haversineKm(anchor, closest);
}

function minDistToPolylineKm(anchor: LonLat, pts: LonLat[] | undefined, closed = false): number {
  if (!pts || pts.length === 0) return Infinity;
  if (pts.length === 1) return haversineKm(anchor, pts[0]);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = minDistToLineSegmentKm(anchor, pts[i], pts[i + 1]);
    if (d < best) best = d;
  }
  if (closed && pts.length >= 3) {
    const d = minDistToLineSegmentKm(anchor, pts[pts.length - 1], pts[0]);
    if (d < best) best = d;
  }
  return best;
}

function polylineLengthKm(pts: LonLat[] | undefined): number {
  if (!pts || pts.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += haversineKm(pts[i - 1], pts[i]);
  }
  return sum;
}

function pointInPolygon(pt: LonLat, poly: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > pt[1] !== yj > pt[1] &&
      pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistToZoneKm(anchor: LonLat, z: MapZone): number {
  if (z.center) return haversineKm(anchor, z.center);
  if (!z.pts || z.pts.length === 0) return Infinity;
  if (z.pts.length >= 3 && pointInPolygon(anchor, z.pts)) return 0;
  return minDistToPolylineKm(anchor, z.pts, true);
}

function minDistToCoupledFrontKm(anchor: LonLat, cf: CoupledFront): number {
  return Math.min(
    minDistToPolylineKm(anchor, cf.arcPts, false),
    minDistToPointsKm(anchor, cf.leftRearPts),
    minDistToPointsKm(anchor, cf.rightRearPts)
  );
}

function compassBearing(from: LonLat, to: LonLat): string {
  const dLon = (to[0] - from[0]) * Math.cos(((from[1] + to[1]) * 0.5 * Math.PI) / 180);
  const dLat = to[1] - from[1];
  if (Math.abs(dLon) < 1e-5 && Math.abs(dLat) < 1e-5) return 'at anchor';
  const deg = ((Math.atan2(dLon, dLat) * 180) / Math.PI + 360) % 360;
  const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  return dirs[Math.round(deg / 45) % 8];
}

function applyLastTurn(age: AgeEra): { effectiveAge: AgeEra; lastTurnLabel: string | null; lastTurnNotes: string } {
  const turns = age.turns || [];
  if (turns.length === 0) {
    return { effectiveAge: age, lastTurnLabel: null, lastTurnNotes: '' };
  }
  const last = turns[turns.length - 1];
  const units: MilitaryUnit[] = age.units.map((u) => {
    const pos = last.unitPositions?.[u.id];
    const str = last.unitStrengths?.[u.id];
    if (!pos && !str) return u;
    return {
      ...u,
      lon: pos ? pos[0] : u.lon,
      lat: pos ? pos[1] : u.lat,
      strength: str ?? u.strength,
    };
  });
  const lines: MapLine[] = age.lines.map((l) => {
    const pts = last.linePts?.[l.id];
    return pts ? { ...l, pts } : l;
  });
  const coupledFronts: CoupledFront[] = (age.coupledFronts || []).map((cf) => {
    const arc = last.coupledFrontArcs?.[cf.id];
    return arc ? { ...cf, arcPts: arc } : cf;
  });
  return {
    effectiveAge: { ...age, units, lines, coupledFronts },
    lastTurnLabel: last.label || `T${turns.length}`,
    lastTurnNotes: [last.seasonLabel, last.notes].filter(Boolean).join(' — '),
  };
}

/**
 * Resolves which Age page should anchor a conversation set in `targetYear`.
 * Never selects `age-guide`. Uses latest age with year <= targetYear (or earliest if before all ages).
 */
export function resolveChatYearAge(
  world: WorldState,
  targetYear: number,
  activeAgeId?: string
): ResolvedChatYear {
  const candidates = (world.ages || []).filter((a) => a.id !== 'age-guide');
  if (candidates.length === 0) {
    return {
      age: null,
      effectiveAge: null,
      startingAgeId: '',
      startingAgeName: 'No page',
      startingYear: targetYear,
      startingTurnLabel: null,
      exactYearMatch: false,
      isBeforeFirstAge: false,
      hasSharedYearSibling: false,
      chipLabel: `${targetYear} (no map page)`,
      yearHeader: `Chosen year: ${targetYear}. No map page is available in this world.`,
    };
  }

  const sorted = [...candidates].sort((a, b) => (a.meta?.year ?? 0) - (b.meta?.year ?? 0));
  const atOrBefore = sorted.filter((a) => (a.meta?.year ?? 0) <= targetYear);

  let chosen: AgeEra;
  let isBeforeFirstAge = false;
  if (atOrBefore.length > 0) {
    const maxYear = atOrBefore[atOrBefore.length - 1].meta.year;
    const sameYear = atOrBefore.filter((a) => a.meta.year === maxYear);
    chosen = sameYear.find((a) => a.id === activeAgeId) || sameYear[0];
  } else {
    isBeforeFirstAge = true;
    const minYear = sorted[0].meta.year;
    const sameYear = sorted.filter((a) => a.meta.year === minYear);
    chosen = sameYear.find((a) => a.id === activeAgeId) || sameYear[0];
  }

  const startingYear = chosen.meta?.year ?? targetYear;
  const sameYearAll = candidates.filter((a) => (a.meta?.year ?? 0) === startingYear);
  const hasSharedYearSibling = sameYearAll.length > 1;
  const exactYearMatch = startingYear === targetYear;

  const { effectiveAge, lastTurnLabel, lastTurnNotes } = applyLastTurn(chosen);
  const turnBit = lastTurnLabel ? ` (${lastTurnLabel})` : '';
  const siblingBit = hasSharedYearSibling ? ` [${chosen.name}]` : '';

  let chipLabel: string;
  if (isBeforeFirstAge) {
    chipLabel = `${targetYear}, before first page (using ${startingYear}${siblingBit})`;
  } else if (!exactYearMatch) {
    chipLabel = `${targetYear}, starting from ${startingYear}${turnBit}${siblingBit}`;
  } else {
    chipLabel = `${targetYear}${turnBit}${siblingBit}`;
  }

  const headerLines = [
    `Chosen year: ${targetYear}`,
    `Starting map page: ${chosen.name} (Year ${startingYear}${chosen.meta?.season ? `, ${chosen.meta.season}` : ''}${lastTurnLabel ? `, final turn: ${lastTurnLabel}` : ''})`,
  ];
  if (lastTurnNotes) headerLines.push(`Final turn note: ${lastTurnNotes}`);
  if (isBeforeFirstAge) {
    headerLines.push(
      `Note: Year ${targetYear} is before the earliest map page (Year ${startingYear}). Treat everything in this page cautiously as later context.`
    );
  } else if (!exactYearMatch) {
    headerLines.push(
      `Note: Year ${targetYear} has no map page of its own. Starting from Year ${startingYear}'s final state. Anything between ${startingYear} and ${targetYear} comes strictly from the timeline events below or is clearly flagged as your own idea.`
    );
  }
  if (chosen.summary) headerLines.push(`Page summary: ${chosen.summary}`);

  return {
    age: chosen,
    effectiveAge,
    startingAgeId: chosen.id,
    startingAgeName: chosen.name,
    startingYear,
    startingTurnLabel: lastTurnLabel,
    exactYearMatch,
    isBeforeFirstAge,
    hasSharedYearSibling,
    chipLabel,
    yearHeader: headerLines.join('\n'),
  };
}

function formatEntryLine(parts: Array<string | null | undefined | false>): string {
  return parts.filter(Boolean).join(' · ');
}

export function findNearestPlaceName(age: AgeEra | null, anchor: LonLat): string {
  if (!age) return `${anchor[1].toFixed(2)}°N, ${anchor[0].toFixed(2)}°E`;
  let bestName = '';
  let bestDist = Infinity;
  for (const n of age.nodes) {
    if (n.category === 'place' || n.category === 'fort' || n.category === 'base') {
      const d = haversineKm(anchor, [n.lon, n.lat]);
      if (d < bestDist) {
        bestDist = d;
        bestName = n.name;
      }
    }
  }
  if (!bestName || bestDist > 180) {
    return `${anchor[1].toFixed(2)}°N, ${anchor[0].toFixed(2)}°E`;
  }
  return bestDist < 12 ? bestName : `Near ${bestName} (${Math.round(bestDist)} km)`;
}

function formatGraphNeighbors(age: AgeEra, kind: GraphEntityKind, id: string): string[] {
  const { incoming, outgoing } = getEntityEdges(age, kind, id);
  const lines: string[] = [];
  for (const e of outgoing.slice(0, 8)) {
    const rel = RELATION_META[e.relation]?.label || e.relation;
    const target = resolveEntityLabel(age, e.toKind, e.toId);
    lines.push(`  → ${rel} ${target} [${e.toKind}]${e.label ? ` (${e.label})` : ''}`);
  }
  for (const e of incoming.slice(0, 8)) {
    const rel = RELATION_META[e.relation]?.label || e.relation;
    const src = resolveEntityLabel(age, e.fromKind, e.fromId);
    lines.push(`  ← ${src} [${e.fromKind}] ${rel.toLowerCase()} this${e.label ? ` (${e.label})` : ''}`);
  }
  return lines;
}

function buildSelectedEntityDossier(
  world: WorldState,
  age: AgeEra | null,
  selectedEntity: ChatSelectedEntityContext | null | undefined
): string {
  if (!selectedEntity) return '';
  const lines: string[] = [];

  if (age && selectedEntity.kind === 'unit') {
    const u = age.units.find((x) => x.id === selectedEntity.id);
    if (u) {
      const supply = resolveUnitFieldSupply(age, u);
      const groups = (age.groups || [])
        .filter((g) => g.members.some((m) => m.kind === 'unit' && m.id === u.id))
        .map((g) => g.name);
      lines.push(
        formatEntryLine([
          `[SELECTED UNIT] ${u.label}`,
          u.side && `side=${u.side}`,
          u.type && `type=${u.type}`,
          u.echelon && `echelon=${u.echelon}`,
          u.strength && `strength=${u.strength}`,
          u.numericStrength != null && `troops≈${u.numericStrength}`,
          u.posture && `posture=${u.posture}`,
          u.affiliation && `leaning=${u.affiliation}`,
          `${u.lat.toFixed(3)}°N, ${u.lon.toFixed(3)}°E`,
        ])
      );
      lines.push(
        `  Supply: ${
          supply.supplied
            ? `Supplied via ${supply.via} from ${supply.sourceLabel || 'hub'} (${supply.hops} hop${supply.hops === 1 ? '' : 's'})`
            : 'UNSUPPLIED / isolated'
        }`
      );
      if (groups.length > 0) lines.push(`  Formation/Group: ${groups.join(', ')}`);
      if (u.reviewStatus && u.reviewStatus !== 'canon') {
        lines.push(`  Canon status: ${u.reviewStatus}${u.reviewNote ? ` — ${u.reviewNote}` : ''}`);
      }
      if (u.notes?.trim()) lines.push(`  Notes: ${u.notes.trim()}`);
      const neighbors = formatGraphNeighbors(age, 'unit', u.id);
      if (neighbors.length > 0) {
        lines.push('  Relational Graph Connections:');
        lines.push(...neighbors);
      }
      return lines.join('\n');
    }
  }

  if (age && selectedEntity.kind === 'node') {
    const n = age.nodes.find((x) => x.id === selectedEntity.id);
    if (n) {
      const localPlan = n.localPlanId ? world.localPlans?.[n.localPlanId] : undefined;
      lines.push(
        formatEntryLine([
          `[SELECTED ${n.category.toUpperCase()}] ${n.name}`,
          n.faction && `side=${n.faction}`,
          n.subtype && `kind=${n.subtype}`,
          n.tier != null && `tier=${n.tier}`,
          n.year && `year=${n.year}`,
          n.basePop != null && `pop=${n.popOverride ?? n.basePop}k`,
          n.baseOutput != null && `output=${n.outputOverride ?? n.baseOutput}`,
          `${n.lat.toFixed(3)}°N, ${n.lon.toFixed(3)}°E`,
        ])
      );
      if (n.storyTitle) lines.push(`  Story Title: ${n.storyTitle}`);
      if (localPlan) {
        lines.push(
          `  Attached Tactical Local Plan: ${localPlan.name} (${localPlan.features.length} mapped features${localPlan.sub ? ` — ${localPlan.sub}` : ''})`
        );
      }
      if (n.reviewStatus && n.reviewStatus !== 'canon') {
        lines.push(`  Canon status: ${n.reviewStatus}${n.reviewNote ? ` — ${n.reviewNote}` : ''}`);
      }
      if (n.notes?.trim()) lines.push(`  Notes: ${n.notes.trim()}`);
      const neighbors = formatGraphNeighbors(age, 'node', n.id);
      if (neighbors.length > 0) {
        lines.push('  Relational Graph Connections:');
        lines.push(...neighbors);
      }
      return lines.join('\n');
    }
  }

  if (age && selectedEntity.kind === 'line') {
    const l = age.lines.find((x) => x.id === selectedEntity.id);
    if (l) {
      const lenKm = Math.round(polylineLengthKm(l.pts));
      lines.push(
        formatEntryLine([
          `[SELECTED LINE:${l.category}] ${l.label}`,
          l.side && `side=${l.side}`,
          l.subtype && `kind=${l.subtype}`,
          l.cadence && `cadence=${l.cadence}`,
          `length≈${lenKm} km (${l.pts.length} pts)`,
        ])
      );
      if (l.reviewStatus && l.reviewStatus !== 'canon') {
        lines.push(`  Canon status: ${l.reviewStatus}${l.reviewNote ? ` — ${l.reviewNote}` : ''}`);
      }
      if (l.notes?.trim()) lines.push(`  Notes: ${l.notes.trim()}`);
      return lines.join('\n');
    }
  }

  if (age && selectedEntity.kind === 'zone') {
    const z = age.zones.find((x) => x.id === selectedEntity.id);
    if (z) {
      lines.push(
        formatEntryLine([
          `[SELECTED ZONE:${z.category}] ${z.label}`,
          z.side && `side=${z.side}`,
          z.subtype && `kind=${z.subtype}`,
          z.center && `${z.center[1].toFixed(3)}°N, ${z.center[0].toFixed(3)}°E`,
        ])
      );
      if (z.notes?.trim()) lines.push(`  Notes: ${z.notes.trim()}`);
      const neighbors = formatGraphNeighbors(age, 'zone', z.id);
      if (neighbors.length > 0) {
        lines.push('  Relational Graph Connections:');
        lines.push(...neighbors);
      }
      return lines.join('\n');
    }
  }

  if (age && selectedEntity.kind === 'group') {
    const g = (age.groups || []).find((x) => x.id === selectedEntity.id);
    if (g) {
      const memberLabels = g.members
        .slice(0, 15)
        .map((m) => resolveEntityLabel(age, m.kind, m.id));
      lines.push(
        formatEntryLine([
          `[SELECTED GROUP:${g.kind}] ${g.name}`,
          g.side && `side=${g.side}`,
          `${g.members.length} members`,
        ])
      );
      if (memberLabels.length > 0) lines.push(`  Members: ${memberLabels.join(', ')}`);
      if (g.notes?.trim()) lines.push(`  Notes: ${g.notes.trim()}`);
      const neighbors = formatGraphNeighbors(age, 'group', g.id);
      if (neighbors.length > 0) {
        lines.push('  Relational Graph Connections:');
        lines.push(...neighbors);
      }
      return lines.join('\n');
    }
  }

  if (age && selectedEntity.kind === 'coupledFront') {
    const cf = (age.coupledFronts || []).find((x) => x.id === selectedEntity.id);
    if (cf) {
      const arcKm = Math.round(polylineLengthKm(cf.arcPts));
      lines.push(
        `[SELECTED COUPLED FRONT] ${cf.name} · ${cf.leftLabel} (${cf.leftSide}) vs ${cf.rightLabel} (${cf.rightSide}) · arc≈${arcKm} km`
      );
      if (cf.notes?.trim()) lines.push(`  Notes: ${cf.notes.trim()}`);
      return lines.join('\n');
    }
  }

  // Generic fallback (e.g. if year shifted to another Age)
  lines.push(
    formatEntryLine([
      `[SELECTED ${selectedEntity.kind.toUpperCase()}] ${selectedEntity.label}`,
      selectedEntity.lat != null &&
        selectedEntity.lon != null &&
        `${selectedEntity.lat.toFixed(3)}°N, ${selectedEntity.lon.toFixed(3)}°E`,
    ])
  );
  if (selectedEntity.summary?.trim()) {
    lines.push(`  Summary: ${selectedEntity.summary.trim()}`);
  }
  return lines.join('\n');
}

function buildStrategicSituationSummary(
  age: AgeEra | null,
  anchor: LonLat
): {
  text: string;
  chokePoints: ChokePointReport[];
  unlockedTechCount: number;
} {
  if (!age) {
    return { text: '', chokePoints: [], unlockedTechCount: 0 };
  }

  const lines: string[] = [];
  const chokePoints = analyzeNetworkBottlenecks(age, 6);
  const supply = analyzeSupplyNetwork(age);

  if (chokePoints.length > 0) {
    lines.push('Top Network Choke Points & Bottlenecks:');
    for (const cp of chokePoints) {
      const distKm = Math.round(haversineKm(anchor, [cp.lon, cp.lat]));
      lines.push(
        `- ${cp.label} [${cp.entityKind}] · criticality ${cp.criticalityScore} · ${distKm} km from anchor · ${cp.dependentUnits} dependent unit(s), ${cp.dependentNodes} node(s) — ${cp.reason}`
      );
    }
  }

  if (supply.supplyEdgeCount > 0 || supply.commandEdgeCount > 0) {
    lines.push(
      `Relational Logistics Graph: ${supply.suppliedUnitIds.size} graph-supplied unit(s), ${supply.unsuppliedUnitIds.size} relying on field/unlinked supply (${supply.supplyEdgeCount} supply edges, ${supply.commandEdgeCount} command edges).`
    );
  }

  // Tech unlocks & active builds from age.strategy
  let unlockedTechCount = 0;
  const strategy = age.strategy;
  if (strategy) {
    const techLines: string[] = [];
    for (const [faction, techIds] of Object.entries(strategy.unlockedTechs || {})) {
      if (!techIds || techIds.length === 0) continue;
      unlockedTechCount += techIds.length;
      const names = techIds.map((id) => getTechNode(id)?.name || id);
      techLines.push(`- ${faction}: ${names.join(', ')}`);
    }
    if (techLines.length > 0) {
      lines.push('Unlocked Doctrines & Technologies:');
      lines.push(...techLines);
    }

    const activeResearch = (strategy.researchProjects || []).filter((p) => p.progress < 100);
    if (activeResearch.length > 0) {
      lines.push('Active Research Programs:');
      for (const rp of activeResearch.slice(0, 6)) {
        const name = getTechNode(rp.techId)?.name || rp.techId;
        lines.push(`- ${rp.faction}: ${name} (${Math.round(rp.progress)}%, +${rp.pointsPerTurn}/turn)`);
      }
    }

    const activeBuilds = (strategy.buildQueue || []).filter(
      (b) => b.status === 'building' || b.status === 'planned'
    );
    if (activeBuilds.length > 0) {
      lines.push('Strategic Construction & Mobilization Queue:');
      for (const b of activeBuilds.slice(0, 6)) {
        const d = Math.round(haversineKm(anchor, [b.targetLon, b.targetLat]));
        lines.push(
          `- ${b.faction} · ${b.title} (${b.kind}, ${b.status}, ${b.turnsDone}/${b.turnsRequired} turns, ${d} km away)`
        );
      }
    }
  }

  // Major regional powers snapshot
  if ((age.powers || []).length > 0) {
    const topPowers = [...age.powers]
      .sort((a, b) => (b.out || 0) - (a.out || 0))
      .slice(0, 5);
    lines.push('Major Powers Balance:');
    for (const p of topPowers) {
      lines.push(
        `- ${p.n} (${p.side}): output=${p.out}, steel=${p.steel}, oil=${p.oil}, air=${p.planes}, armour=${p.tanks}${p.hulls ? `, fleet=${p.hulls}` : ''}`
      );
    }
  }

  return {
    text: lines.join('\n'),
    chokePoints,
    unlockedTechCount,
  };
}

export interface BuiltMapChatContext {
  resolved: ResolvedChatYear;
  placeName: string;
  guideText: string;
  yearText: string;
  placeText: string;
  timelineText: string;
  selectedEntityText: string;
  pinnedDocText: string;
  strategicText: string;
  memoryText: string;
  injectedMemoryCount: number;
  injectedMemories: WorldMemoryEntry[];
  systemPrompt: string;
  contextBlock: string;
  chokePointCount: number;
  unlockedTechCount: number;
  droppedCount: number;
  includedCount: number;
  recentMessages: MapChatMessage[];
  olderSummary: string;
  approxTokens: number;
  whatItSees: string;
}

const MAX_MEMORY_BODY_CHARS = 280;

function resolveSelectedEntityMeta(
  age: AgeEra | null,
  selectedEntity: ChatSelectedEntityContext | null | undefined
): { factionId?: string; entityCanonicalId?: string } {
  if (!age || !selectedEntity) return {};
  if (selectedEntity.kind === 'unit') {
    const u = age.units.find((x) => x.id === selectedEntity.id);
    return u ? { factionId: u.side, entityCanonicalId: u.canonicalId || u.id } : {};
  }
  if (selectedEntity.kind === 'node') {
    const n = age.nodes.find((x) => x.id === selectedEntity.id);
    return n ? { factionId: n.faction, entityCanonicalId: n.canonicalId || n.id } : {};
  }
  if (selectedEntity.kind === 'line') {
    const l = age.lines.find((x) => x.id === selectedEntity.id);
    return l ? { factionId: l.side, entityCanonicalId: l.canonicalId || l.id } : {};
  }
  if (selectedEntity.kind === 'zone') {
    const z = age.zones.find((x) => x.id === selectedEntity.id);
    return z ? { factionId: z.side, entityCanonicalId: z.canonicalId || z.id } : {};
  }
  if (selectedEntity.kind === 'group') {
    const g = (age.groups || []).find((x) => x.id === selectedEntity.id);
    return g ? { factionId: g.side, entityCanonicalId: g.canonicalId || g.id } : {};
  }
  return {};
}

function formatMemoryVaultBlock(memories: WorldMemoryEntry[]): string {
  if (memories.length === 0) return '';
  return memories
    .map((m) => {
      const lifecycleLabel = MEMORY_LIFECYCLE_META[m.lifecycle]?.label || m.lifecycle;
      const kindLabel = MEMORY_KIND_META[m.kind]?.short || m.kind;
      const compactBody = m.body.replace(/\s+/g, ' ').trim();
      const clippedBody =
        compactBody.length > MAX_MEMORY_BODY_CHARS
          ? `${compactBody.slice(0, MAX_MEMORY_BODY_CHARS - 1).trimEnd()}…`
          : compactBody;
      const tagsStr = m.tags && m.tags.length > 0 ? ` [${m.tags.slice(0, 4).join(', ')}]` : '';
      return `- [${lifecycleLabel} · ${kindLabel}] **${m.title}**: ${clippedBody}${tagsStr}`;
    })
    .join('\n');
}

export function buildMapChatContext(params: {
  world: WorldState;
  anchor: LonLat;
  targetYear: number;
  radiusKm: number;
  history: MapChatMessage[];
  olderSummary?: string;
  activeAgeId?: string;
  mode?: ChatWorkshopMode;
  voice?: InUniverseVoice;
  selectedEntity?: ChatSelectedEntityContext | null;
  includeSelectedEntity?: boolean;
  pinnedDoc?: ChatPinnedDocContext | null;
  includeStrategicTelemetry?: boolean;
  memoryEntries?: WorldMemoryEntry[];
  includeMemory?: boolean;
  queryText?: string;
  allowMapPatches?: boolean;
  pinnedJsonSnapshots?: Array<{ kind: string; id: string; label: string; json: string }>;
  customModes?: ChatModeDefinition[];
  customInstructions?: string;
  stylePrefs?: Partial<ChatStylePrefs>;
}): BuiltMapChatContext {
  const {
    world,
    anchor,
    targetYear,
    radiusKm,
    history,
    olderSummary = '',
    activeAgeId,
    mode = 'casual',
    voice = 'compact_command',
    selectedEntity = null,
    includeSelectedEntity = true,
    pinnedDoc = null,
    includeStrategicTelemetry = true,
    memoryEntries,
    includeMemory = true,
    queryText = '',
    allowMapPatches,
    pinnedJsonSnapshots = [],
    customModes,
    customInstructions,
    stylePrefs,
  } = params;

  const effectiveCustomModes = customModes ?? world.customChatModes;
  const effectiveCustomInstructions = customInstructions ?? world.chatCustomInstructions;
  const effectiveStylePrefs = stylePrefs ?? world.chatStylePrefs;
  const resolvedModeDef = resolveChatMode(mode, effectiveCustomModes);

  const resolved = resolveChatYearAge(world, targetYear, activeAgeId);
  const age = resolved.effectiveAge;
  const placeName = findNearestPlaceName(age, anchor);

  // 2. World guide — always whole from age-guide, fixed position for caching
  const guideAge = world.ages.find((a) => a.id === 'age-guide');
  const guideText = (guideAge?.meta?.notes || '').trim();

  // 3a. World Memory Vault (top-K relevant pinned/active/expiring memories, zero prompt bloat)
  const sourceMemories = memoryEntries ?? world.memoryEntries ?? [];
  const selectedMeta = includeSelectedEntity ? resolveSelectedEntityMeta(age, selectedEntity) : {};
  const recentUserQuery = history
    .filter((m) => m.role === 'user')
    .slice(-2)
    .map((m) => m.text)
    .join(' ');
  const combinedQueryText = [
    queryText,
    recentUserQuery,
    includeSelectedEntity ? selectedEntity?.label : '',
    placeName,
  ]
    .filter(Boolean)
    .join(' ');

  const injectedMemories = includeMemory
    ? retrieveRelevantMemories(
        sourceMemories,
        {
          ageId: resolved.startingAgeId || activeAgeId,
          factionId: selectedMeta.factionId,
          entityCanonicalId: selectedMeta.entityCanonicalId,
          anchor,
          queryText: combinedQueryText,
        },
        8
      )
    : [];
  const memoryText = formatMemoryVaultBlock(injectedMemories);
  const injectedMemoryCount = injectedMemories.length;

  // 3b. Selected Entity Dossier (when pinned)
  const selectedEntityText =
    includeSelectedEntity && selectedEntity
      ? buildSelectedEntityDossier(world, age, selectedEntity)
      : '';

  // 3b2. Explicit Pinned Entity JSON Snapshots (exact IDs & fields for editing/patching)
  const pinnedJsonText =
    pinnedJsonSnapshots.length > 0
      ? pinnedJsonSnapshots
          .slice(0, 8)
          .map((snap) => `// ${snap.kind.toUpperCase()} "${snap.label}" (id=${snap.id})\n${snap.json}`)
          .join('\n\n')
      : '';

  // 3c. Pinned Library Lore Document (when pinned)
  let pinnedDocText = '';
  if (pinnedDoc && pinnedDoc.body.trim()) {
    const trimmed = pinnedDoc.body.trim();
    const truncated = trimmed.length > MAX_PINNED_DOC_CHARS;
    const excerpt = truncated
      ? `${trimmed.slice(0, MAX_PINNED_DOC_CHARS)}\n\n[…trimmed at ${MAX_PINNED_DOC_CHARS.toLocaleString()} chars for context budget]`
      : trimmed;
    const docMeta = [
      pinnedDoc.title,
      pinnedDoc.category && `category=${pinnedDoc.category}`,
      pinnedDoc.yearTag && `era=${pinnedDoc.yearTag}`,
    ]
      .filter(Boolean)
      .join(' · ');
    pinnedDocText = `Document: ${docMeta}\n\n${excerpt}`;
  }

  // 3d. Strategic Situation Summary (choke points, supply graph, tech, builds, powers)
  const strategic = includeStrategicTelemetry
    ? buildStrategicSituationSummary(age, anchor)
    : { text: '', chokePoints: [], unlockedTechCount: 0 };

  // 4. Local ground within radiusKm, nearest first
  interface ScoredEntry {
    distKm: number;
    text: string;
  }
  const scored: ScoredEntry[] = [];

  if (age) {
    for (const u of age.units) {
      const d = haversineKm(anchor, [u.lon, u.lat]);
      if (d > radiusKm) continue;
      const isLocal =
        ['independent', 'tribes', 'guerrillas', 'pirates', 'gangs', 'rebels'].includes(u.side) ||
        ['tribe', 'guerrilla', 'pirate', 'gang'].includes(u.type);
      const lines = [
        formatEntryLine([
          isLocal ? `[LOCAL FORCE] ${u.label}` : `[UNIT] ${u.label}`,
          `id=${u.id}`,
          `@${u.lon.toFixed(2)},${u.lat.toFixed(2)}`,
          u.side && `side=${u.side}`,
          u.type && `type=${u.type}`,
          u.echelon && `echelon=${u.echelon}`,
          u.strength && `strength=${u.strength}`,
          u.posture && `posture=${u.posture}`,
          u.affiliation && `leaning=${u.affiliation}`,
          u.reviewStatus && u.reviewStatus !== 'canon' && `status=${u.reviewStatus}`,
          `${Math.round(d)} km`,
        ]),
        u.notes?.trim() && `  Notes: ${u.notes.trim()}`,
        u.reviewNote?.trim() && `  Review: ${u.reviewNote.trim()}`,
      ].filter(Boolean);
      scored.push({ distKm: d, text: lines.join('\n') });
    }

    for (const n of age.nodes as MapNode[]) {
      const d = haversineKm(anchor, [n.lon, n.lat]);
      if (d > radiusKm) continue;
      const lines = [
        formatEntryLine([
          `[${n.category.toUpperCase()}] ${n.name}`,
          `id=${n.id}`,
          `@${n.lon.toFixed(2)},${n.lat.toFixed(2)}`,
          n.faction && `side=${n.faction}`,
          n.subtype && `kind=${n.subtype}`,
          n.year && `year=${n.year}`,
          n.reviewStatus && n.reviewStatus !== 'canon' && `status=${n.reviewStatus}`,
          `${Math.round(d)} km`,
        ]),
        n.notes?.trim() && `  Notes: ${n.notes.trim()}`,
        n.reviewNote?.trim() && `  Review: ${n.reviewNote.trim()}`,
      ].filter(Boolean);
      scored.push({ distKm: d, text: lines.join('\n') });
    }

    for (const l of age.lines) {
      const d = minDistToPolylineKm(anchor, l.pts, false);
      if (d > radiusKm) continue;
      const lines = [
        formatEntryLine([
          `[LINE:${l.category}] ${l.label}`,
          `id=${l.id}`,
          l.side && `side=${l.side}`,
          l.subtype && `kind=${l.subtype}`,
          l.cadence && `cadence=${l.cadence}`,
          l.reviewStatus && l.reviewStatus !== 'canon' && `status=${l.reviewStatus}`,
          `nearest ${Math.round(d)} km`,
        ]),
        l.notes?.trim() && `  Notes: ${l.notes.trim()}`,
        l.reviewNote?.trim() && `  Review: ${l.reviewNote.trim()}`,
      ].filter(Boolean);
      scored.push({ distKm: d, text: lines.join('\n') });
    }

    for (const cf of age.coupledFronts || []) {
      const d = minDistToCoupledFrontKm(anchor, cf);
      if (d > radiusKm) continue;
      const lines = [
        formatEntryLine([
          `[FRONT] ${cf.name}`,
          `${cf.leftSide} vs ${cf.rightSide}`,
          cf.reviewStatus && cf.reviewStatus !== 'canon' && `status=${cf.reviewStatus}`,
          `nearest ${Math.round(d)} km`,
        ]),
        cf.notes?.trim() && `  Notes: ${cf.notes.trim()}`,
      ].filter(Boolean);
      scored.push({ distKm: d, text: lines.join('\n') });
    }

    for (const z of age.zones) {
      const d = minDistToZoneKm(anchor, z);
      if (d > radiusKm) continue;
      const lines = [
        formatEntryLine([
          `[ZONE:${z.category}] ${z.label}`,
          `id=${z.id}`,
          z.side && `side=${z.side}`,
          z.subtype && `kind=${z.subtype}`,
          z.reviewStatus && z.reviewStatus !== 'canon' && `status=${z.reviewStatus}`,
          d === 0 ? 'inside zone' : `nearest ${Math.round(d)} km`,
        ]),
        z.notes?.trim() && `  Notes: ${z.notes.trim()}`,
        z.reviewNote?.trim() && `  Review: ${z.reviewNote.trim()}`,
      ].filter(Boolean);
      scored.push({ distKm: d, text: lines.join('\n') });
    }
  }

  scored.sort((a, b) => a.distKm - b.distKm);

  const keptTexts: string[] = [];
  let charSum = 0;
  let droppedCount = 0;
  for (const item of scored) {
    if (charSum + item.text.length + 2 > MAX_PLACE_CHARS) {
      droppedCount++;
      continue;
    }
    keptTexts.push(item.text);
    charSum += item.text.length + 2;
  }

  const placeHeader = `Marked spot: ${placeName} (${anchor[1].toFixed(3)}°N, ${anchor[0].toFixed(3)}°E) · Radius: ${radiusKm} km · ${keptTexts.length} entries${
    droppedCount > 0 ? ` (${droppedCount} farthest dropped to stay within ~6,000 tokens)` : ''
  }`;
  const placeText =
    keptTexts.length > 0
      ? `${placeHeader}\n\n${keptTexts.join('\n')}`
      : `${placeHeader}\n(No map entries inside this radius.)`;

  // 5. Timeline events: targetYear - 10 to targetYear + 5
  const events: TimelineEvent[] = [...(world.timeline || [])]
    .filter((ev) => ev.year >= targetYear - 10 && ev.year <= targetYear + 5)
    .sort((a, b) => a.year - b.year);
  const timelineText =
    events.length > 0
      ? events
          .map(
            (ev) =>
              `- Year ${ev.year}${ev.season ? ` (${ev.season})` : ''} · ${ev.title} [${ev.category}]: ${ev.text}`
          )
          .join('\n')
      : `(No timeline events recorded between Year ${targetYear - 10} and Year ${targetYear + 5}.)`;

  // 6. Keep last 20 messages whole; earlier messages ride in olderSummary
  const recentMessages = history.slice(-MAP_CHAT_KEEP_LAST_MESSAGES);

  const systemPrompt = buildMapChatSystemPrompt({
    mode: resolvedModeDef.id,
    voice,
    pinnedDocTitle: pinnedDoc?.title,
    selectedEntityLabel: includeSelectedEntity ? selectedEntity?.label : undefined,
    worldTitle: world.title,
    memoryCount: injectedMemoryCount,
    allowMapPatches,
    pinnedJsonCount: pinnedJsonSnapshots.length,
    customModes: effectiveCustomModes,
    customInstructions: effectiveCustomInstructions,
    stylePrefs: effectiveStylePrefs,
  });

  const livingContextText = formatLivingOrganismChatContext(world.livingOrganism);

  const contextSections = [
    guideText ? `=== WORLD GUIDE ===\n${guideText}` : '',
    `=== YEAR & STARTING PAGE ===\n${resolved.yearHeader}`,
    livingContextText ? `=== LIVING WORLD STATE (DIRECTIVE, SITUATIONS & FACTIONS) ===\n${livingContextText}` : '',
    memoryText ? `=== WORLD MEMORY VAULT ===\n${memoryText}` : '',
    selectedEntityText ? `=== PINNED SELECTED ENTITY DOSSIER ===\n${selectedEntityText}` : '',
    pinnedJsonText ? `=== PINNED ENTITY JSON SNAPSHOTS (EXACT IDs FOR PATCHING) ===\n${pinnedJsonText}` : '',
    pinnedDocText ? `=== PINNED LIBRARY DOCUMENT ===\n${pinnedDocText}` : '',
    strategic.text ? `=== STRATEGIC TELEMETRY (CHOKE POINTS, TECH & POWERS) ===\n${strategic.text}` : '',
    `=== GROUND WITHIN ${radiusKm} KM ===\n${placeText}`,
    `=== TIMELINE (${targetYear - 10} TO ${targetYear + 5}) ===\n${timelineText}`,
    olderSummary ? `=== EARLIER CONVERSATION SUMMARY ===\n${olderSummary}` : '',
  ].filter(Boolean);

  const contextBlock = contextSections.join('\n\n');

  const whatItSeesParts = [
    `=== 1. SYSTEM DIRECTIVES (${resolvedModeDef.label}${resolvedModeDef.id === 'in_universe' ? ` · ${IN_UNIVERSE_VOICE_META[voice].shortLabel}` : ''}) ===\n${systemPrompt}`,
    guideText
      ? `=== 2. WORLD GUIDE (age-guide · ${guideText.length.toLocaleString()} chars) ===\n${guideText}`
      : `=== 2. WORLD GUIDE ===\n(No age-guide page found in this world.)`,
    `=== 3. YEAR & STARTING PAGE ===\n${resolved.yearHeader}`,
    livingContextText ? `=== 3.0. LIVING WORLD STATE ===\n${livingContextText}` : '',
    memoryText
      ? `=== 3A. WORLD MEMORY VAULT (${injectedMemoryCount} card${injectedMemoryCount === 1 ? '' : 's'}) ===\n${memoryText}`
      : '',
    selectedEntityText ? `=== 3B. SELECTED ENTITY DOSSIER ===\n${selectedEntityText}` : '',
    pinnedJsonText ? `=== 3B2. PINNED ENTITY JSON (${pinnedJsonSnapshots.length}) ===\n${pinnedJsonText}` : '',
    pinnedDocText ? `=== 3C. PINNED LIBRARY DOCUMENT ===\n${pinnedDocText}` : '',
    strategic.text ? `=== 3D. STRATEGIC CHOKE POINTS & TECH ===\n${strategic.text}` : '',
    `=== 4. GROUND WITHIN ${radiusKm} KM ===\n${placeText}`,
    `=== 5. TIMELINE (${targetYear - 10} TO ${targetYear + 5}) ===\n${timelineText}`,
    olderSummary ? `=== 6. EARLIER CONVERSATION SUMMARY ===\n${olderSummary}` : '',
  ].filter(Boolean);

  const whatItSees = whatItSeesParts.join('\n\n');
  const approxTokens = Math.round(whatItSees.length / 4);

  return {
    resolved,
    placeName,
    guideText,
    yearText: resolved.yearHeader,
    placeText,
    timelineText,
    selectedEntityText,
    pinnedDocText,
    strategicText: strategic.text,
    memoryText,
    injectedMemoryCount,
    injectedMemories,
    systemPrompt,
    contextBlock,
    chokePointCount: strategic.chokePoints.length,
    unlockedTechCount: strategic.unlockedTechCount,
    droppedCount,
    includedCount: keptTexts.length,
    recentMessages,
    olderSummary,
    approxTokens,
    whatItSees,
  };
}

// ---------------------------------------------------------------------------
// Offline Grounded Story Desk Generator (Zero API Key Required)
// ---------------------------------------------------------------------------

export interface OfflineStoryDeskParams {
  world: WorldState;
  anchor: LonLat;
  targetYear: number;
  radiusKm: number;
  mode: ChatWorkshopMode;
  voice?: InUniverseVoice;
  prompt: string;
  activeAgeId?: string;
  selectedEntity?: ChatSelectedEntityContext | null;
  pinnedDoc?: ChatPinnedDocContext | null;
  includeStrategicTelemetry?: boolean;
}

function prettyFaction(side?: string): string {
  if (!side) return 'Unaligned';
  const map: Record<string, string> = {
    compact: 'the Compact',
    turkey: 'Turkey',
    greece: 'Greece',
    spain: 'Spain',
    france: 'France',
    host: 'the Host',
    hungary: 'Hungary',
    vienna_linz: 'Vienna–Linz',
    rebels: 'local rebels',
    independent: 'independent locals',
    tribes: 'local tribes',
    guerrillas: 'irregular guerrillas',
    pirates: 'maritime raiders',
    gangs: 'syndicate crews',
    other: 'regional actors',
    plan: 'contingency planners',
  };
  return map[side] || side.replace(/_/g, ' ');
}

function titleCaseFaction(side?: string): string {
  const s = prettyFaction(side);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function extractMatchingReferenceSnippets(
  prompt: string,
  pinnedDoc?: ChatPinnedDocContext | null,
  guideText?: string
): Array<{ source: string; snippet: string }> {
  const stop = new Set([
    'about', 'after', 'around', 'before', 'between', 'could', 'draft', 'from', 'have', 'into',
    'like', 'make', 'more', 'near', 'note', 'scene', 'should', 'some', 'story', 'that', 'their',
    'there', 'these', 'they', 'this', 'what', 'when', 'where', 'which', 'while', 'with', 'would',
    'write', 'year', 'dispatch', 'debate', 'discuss',
  ]);
  const keywords = Array.from(
    new Set(
      prompt
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stop.has(w))
    )
  );

  const hits: Array<{ source: string; snippet: string; score: number }> = [];
  const scanText = (source: string, body: string) => {
    const paragraphs = body
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length >= 40 && !p.startsWith('#'));
    for (const p of paragraphs) {
      const lower = p.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 1;
      }
      if (score > 0 || (keywords.length === 0 && hits.length === 0)) {
        hits.push({
          source,
          snippet: p.length > 210 ? `${p.slice(0, 207).trimEnd()}…` : p,
          score,
        });
      }
    }
  };

  if (pinnedDoc?.body) scanText(pinnedDoc.title, pinnedDoc.body);
  if (guideText) scanText('World Guide', guideText);

  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, 2).map(({ source, snippet }) => ({ source, snippet }));
}

function seasonAtmosphere(seasonRaw: string, promptLower: string): {
  seasonLabel: string;
  weather: string;
  light: string;
  sound: string;
} {
  const s = (seasonRaw || 'autumn').toLowerCase();
  if (/rain|storm|mud|wet/.test(promptLower)) {
    return {
      seasonLabel: seasonRaw || 'Late Autumn',
      weather: 'a low wind-driven drizzle turning the unpaved verge to axle-deep clay',
      light: 'wet slate dusk under ragged storm cloud',
      sound: 'rain drumming on corrugated iron roofs and tarpaulin gun-covers',
    };
  }
  if (/night|midnight|dark|shadow|blackout/.test(promptLower)) {
    return {
      seasonLabel: seasonRaw || 'Autumn',
      weather: 'cold night air smelling of wet coal smoke and damp limestone',
      light: 'shuttered blackout lamps and the blue flicker of a signal torch',
      sound: 'distant shunting yards and the rhythmic click of field-telephone relays',
    };
  }
  if (s.includes('winter')) {
    return {
      seasonLabel: seasonRaw || 'Winter',
      weather: 'iron frost and biting north wind off the ridges',
      light: 'pale winter glare scraping low across iced telegraph wires',
      sound: 'crunching hobnails on frozen ballast and diesel engines idling to keep oil warm',
    };
  }
  if (s.includes('spring')) {
    return {
      seasonLabel: seasonRaw || 'Spring',
      weather: 'thaw-swollen streams and cool mist clinging to the low ground',
      light: 'washed silver morning light breaking through river fog',
      sound: 'pontoon timbers groaning in high water and lorry convoys shifting down on the grade',
    };
  }
  if (s.includes('summer')) {
    return {
      seasonLabel: seasonRaw || 'Summer',
      weather: 'dry heat shimmering over chalk roads and sun-baked rail sleepers',
      light: 'harsh amber late-afternoon sun throwing long dust plumes behind every column',
      sound: 'cicadas silenced by the low metallic rumble of engines along the highway',
    };
  }
  return {
    seasonLabel: seasonRaw || 'Autumn',
    weather: 'brisk grey mist carrying coal smoke, damp pine, and grease from the sidings',
    light: 'low pewter daylight fading early over the horizon',
    sound: 'couplings clanking on a supply siding and the steady mutter of a field wireless set',
  };
}

/**
 * Generates a rich, world-grounded local Narrative / Discussion / In-Universe / Co-Author draft
 * straight from live WorldState telemetry without needing an external LLM API key.
 */
export function generateOfflineStoryDeskDraft(params: OfflineStoryDeskParams): string {
  const {
    world,
    anchor,
    targetYear,
    radiusKm,
    mode,
    voice = 'compact_command',
    prompt,
    activeAgeId,
    selectedEntity,
    pinnedDoc,
    includeStrategicTelemetry = true,
  } = params;

  const resolved = resolveChatYearAge(world, targetYear, activeAgeId);
  const age = resolved.effectiveAge;
  const focusAnchor: LonLat =
    selectedEntity && typeof selectedEntity.lon === 'number' && typeof selectedEntity.lat === 'number'
      ? [selectedEntity.lon, selectedEntity.lat]
      : anchor;

  const placeName = findNearestPlaceName(age, focusAnchor);
  const cleanPlace = placeName.replace(/^Near\s+/i, '').replace(/\s*\(\d+\s*km\)$/i, '').trim() || placeName;
  const promptClean = prompt.trim();
  const promptLower = promptClean.toLowerCase();
  const guideText = (world.ages.find((a) => a.id === 'age-guide')?.meta?.notes || '').trim();

  // Gather live local ground
  const nearbyNodes = (age?.nodes || [])
    .map((n) => ({ node: n, distKm: haversineKm(focusAnchor, [n.lon, n.lat]) }))
    .filter((x) => x.distKm <= radiusKm)
    .sort((a, b) => a.distKm - b.distKm);

  const nearbyUnits = (age?.units || [])
    .map((u) => ({ unit: u, distKm: haversineKm(focusAnchor, [u.lon, u.lat]) }))
    .filter((x) => x.distKm <= radiusKm)
    .sort((a, b) => a.distKm - b.distKm);

  const nearbyLines = (age?.lines || [])
    .map((l) => ({ line: l, distKm: minDistToPolylineKm(focusAnchor, l.pts, false) }))
    .filter((x) => x.distKm <= radiusKm)
    .sort((a, b) => a.distKm - b.distKm);

  const nearbyFronts = (age?.coupledFronts || [])
    .map((cf) => ({ front: cf, distKm: minDistToCoupledFrontKm(focusAnchor, cf) }))
    .filter((x) => x.distKm <= radiusKm)
    .sort((a, b) => a.distKm - b.distKm);

  const nearbyEvents = [...(world.timeline || [])]
    .filter((ev) => ev.year >= targetYear - 10 && ev.year <= targetYear + 5)
    .sort((a, b) => Math.abs(a.year - targetYear) - Math.abs(b.year - targetYear));

  const chokePoints =
    age && includeStrategicTelemetry ? analyzeNetworkBottlenecks(age, 6) : [];
  const nearestChoke = [...chokePoints].sort(
    (a, b) => haversineKm(focusAnchor, [a.lon, a.lat]) - haversineKm(focusAnchor, [b.lon, b.lat])
  )[0];

  const factionCounts = new Map<string, number>();
  for (const { unit } of nearbyUnits) {
    factionCounts.set(unit.side, (factionCounts.get(unit.side) || 0) + 1);
  }
  const rankedFactions = Array.from(factionCounts.entries()).sort((a, b) => b[1] - a[1]);

  const leadUnit = nearbyUnits[0]?.unit;
  const opposingUnit = nearbyUnits.find((x) => leadUnit && x.unit.side !== leadUnit.side)?.unit;
  const irregularUnit = nearbyUnits.find(
    (x) =>
      ['independent', 'tribes', 'guerrillas', 'pirates', 'gangs', 'rebels'].includes(x.unit.side) ||
      ['tribe', 'guerrilla', 'pirate', 'gang'].includes(x.unit.type)
  )?.unit;

  const primaryPlaceNode =
    nearbyNodes.find((x) => x.node.category === 'place' || x.node.category === 'fort' || x.node.category === 'base')
      ?.node || nearbyNodes[0]?.node;
  const infraNode = nearbyNodes.find((x) =>
    ['depot', 'crossing', 'oil', 'industry', 'airfield', 'fort', 'base'].includes(x.node.category)
  )?.node;
  const fourthNode = nearbyNodes.find(
    (x) => x.node.category === 'fourthSeal' || x.node.category === 'housePost'
  )?.node;
  const primaryCorridor =
    nearbyLines.find((x) => ['rail', 'supply', 'oilFlow', 'route', 'front', 'axis'].includes(x.line.category))
      ?.line || nearbyLines[0]?.line;

  const unsureEntries = [
    ...nearbyUnits
      .filter((x) => x.unit.reviewStatus && x.unit.reviewStatus !== 'canon')
      .map((x) => `${x.unit.label} (${x.unit.reviewStatus})`),
    ...nearbyNodes
      .filter((x) => x.node.reviewStatus && x.node.reviewStatus !== 'canon')
      .map((x) => `${x.node.name} (${x.node.reviewStatus})`),
  ].slice(0, 4);

  const atmo = seasonAtmosphere(age?.meta?.season || 'Autumn', promptLower);
  const refSnippets = extractMatchingReferenceSnippets(promptClean, pinnedDoc, guideText);

  const formatProsePlace = (raw: string) =>
    /^[A-Z0-9\s\-']+$/.test(raw) && raw.length > 3
      ? raw.replace(/\b([A-Z])([A-Z']*)\b/g, (_m, a: string, b: string) => a + b.toLowerCase())
      : raw;
  const prosePlace = formatProsePlace(cleanPlace);
  const focusSubject = formatProsePlace(selectedEntity?.label || primaryPlaceNode?.name || cleanPlace);
  const seasonCap = atmo.seasonLabel.charAt(0).toUpperCase() + atmo.seasonLabel.slice(1);
  const coordStr = `${focusAnchor[1].toFixed(2)}°N, ${focusAnchor[0].toFixed(2)}°E`;
  const yearJumpNote = !resolved.exactYearMatch
    ? `> *Continuity anchor:* Year ${targetYear} has no dedicated map page yet — extrapolating from **${resolved.startingAgeName}** (Year ${resolved.startingYear}${resolved.startingTurnLabel ? `, ${resolved.startingTurnLabel}` : ''}).\n\n`
    : '';

  // ── 1. NARRATIVE / SCENE MODE ────────────────────────────────────────────
  if (mode === 'narrative') {
    const sceneTitle = selectedEntity
      ? `The Watch at ${selectedEntity.label}`
      : promptClean.length > 8 && promptClean.length <= 58
        ? promptClean.replace(/[.?!]+$/, '')
        : `Dispatches from ${prosePlace}`;

    const leadFactionName = titleCaseFaction(leadUnit?.side || primaryPlaceNode?.faction);
    const oppFactionName = opposingUnit ? prettyFaction(opposingUnit.side) : 'the far side of the frontier';
    const oppDist = opposingUnit ? Math.round(haversineKm(focusAnchor, [opposingUnit.lon, opposingUnit.lat])) : null;
    const oppBearing = opposingUnit ? compassBearing(focusAnchor, [opposingUnit.lon, opposingUnit.lat]) : 'beyond the ridge';

    const p1 = `${seasonCap} settled over **${focusSubject}** in ${atmo.weather}. Beneath ${atmo.light}, the sector looked deceptively ordinary until you listened past the wind: ${atmo.sound}. ${
      primaryCorridor
        ? `Along **${primaryCorridor.label}**, traffic moved in staggered, blackout-disciplined pulses—never fast enough to satisfy staff timetables, never quiet enough to let the town forget how close the line stood.`
        : `Every road into ${prosePlace} carried the quiet arithmetic of a mobilisation that had outlasted everyone's first optimistic calendar.`
    }`;

    const p2 = leadUnit
      ? `At the forward post, officers of **${leadUnit.label}** (${leadFactionName}${leadUnit.strength ? `, ${leadUnit.strength}` : ''}) worked over grease-pencilled acetate maps by lantern light. ${
          opposingUnit && oppDist != null
            ? `Roughly **${oppDist} km to the ${oppBearing}**, **${opposingUnit.label}** (${oppFactionName}) sat squarely across the approaches—close enough that every wireless intercept sounded like a clock winding tight.`
            : `No one pretended the quiet would hold past the next change in weather.`
        }${
          infraNode
            ? ` Everything depended on keeping **${infraNode.name}** (${infraNode.category}) open; lose that hinge, and every requisition chit in the district turned to scrap paper overnight.`
            : ''
        }`
      : `In the municipal clerk's back room, the local watch kept two ledgers: one stamped for visiting inspectors from ${leadFactionName}, and another in pencil listing the real tonnage of coal, flour, and lamp oil still left inside ${prosePlace}.`;

    const promptFocus = promptClean
      .replace(/^(write|draft|describe|create|tell|show me|give me)\s+(a|an|the)?\s*/i, '')
      .replace(/[.?!]+$/, '')
      .trim();

    const p3 =
      fourthNode || /fourth|seal|archive|ghost|anomaly|strange/.test(promptLower)
        ? `Just before the midnight relief, a junior surveyor laid an unlabelled grease-paper tracing beside the dispatch tray${
            fourthNode ? `—brought down from **${fourthNode.name}** without a counter-signature` : ''
          }. Nobody raised their voice. The bearings were off by half a kilometre against last decade's trigonometrical plates, and the barometer needle had refused to move since noon—small, dry discrepancies that men in this sector had learned not to enter into the main log.`
        : irregularUnit
          ? `Outside the sentry wire, word travelled faster than staff couriers. Scouts tied to **${irregularUnit.label}** (${irregularUnit.posture || 'local network'}) knew which siding was short of fuel and which bridge guard took silver over scrip. By first light, every whisper in the yard turned back to *${promptFocus.slice(0, 120)}*—the one hinge nobody wanted to test before the relief train arrived.`
          : `At the edge of the yard, a liaison runner stamped mud from his boots and handed over a folded dispatch regarding *${promptFocus.slice(0, 130)}*. Nobody answered immediately. Out beyond ${prosePlace}, a single locomotive whistle cut short into the damp air, leaving only the hum of the generator and the certainty that morning orders would redraw whatever truce tonight still held.`;

    return [
      `## ${sceneTitle}`,
      `> *Year ${targetYear}, ${atmo.seasonLabel} — ${placeName}*`,
      '',
      `${yearJumpNote}${p1}`,
      '',
      p2,
      '',
      p3,
    ].join('\n');
  }

  // ── 2. IN-UNIVERSE DESK MODE ─────────────────────────────────────────────
  if (mode === 'in_universe') {
    const vMeta = IN_UNIVERSE_VOICE_META[voice];
    const headerBlock = [
      `### ${vMeta.signatureHeader}`,
      `> **CALLSIGN:** \`${vMeta.callsign}\` · **DATE:** Year ${targetYear} (${atmo.seasonLabel}) · **SECTOR:** ${placeName} (\`${coordStr}\`)`,
      `> **SUBJECT:** ${promptClean.slice(0, 120)}`,
    ].join('\n');

    if (voice === 'compact_command') {
      const compactUnits = nearbyUnits.filter((x) => x.unit.side === 'compact').slice(0, 4);
      const nonCompactUnits = nearbyUnits.filter((x) => x.unit.side !== 'compact').slice(0, 4);
      const compactTechs = (age?.strategy?.unlockedTechs?.compact || [])
        .map((id) => getTechNode(id)?.short || id)
        .slice(0, 4);

      return [
        headerBlock,
        '',
        yearJumpNote +
          `1. **Operational Assessment.** Sector watch centred on **${focusSubject}** reports ${atmo.weather}. Within ${radiusKm} km of the marked grid, Directorate plots track **${compactUnits.length}** Compact formation(s) against **${nonCompactUnits.length}** external/opposing element(s).`,
        '',
        `2. **Order of Battle (Immediate Radius).**`,
        compactUnits.length > 0
          ? compactUnits
              .map(
                (x) =>
                  `- **Friendly:** ${x.unit.label} (${x.unit.echelon || x.unit.type}${x.unit.strength ? `, ${x.unit.strength}` : ''}) — ${Math.round(x.distKm)} km ${compassBearing(focusAnchor, [x.unit.lon, x.unit.lat])}`
              )
              .join('\n')
          : `- **Friendly:** No standing Compact brigades plotted inside ${radiusKm} km; sector relies on mobile reserve staging or rail transit.`,
        nonCompactUnits.length > 0
          ? nonCompactUnits
              .map(
                (x) =>
                  `- **Observed (${titleCaseFaction(x.unit.side)}):** ${x.unit.label} (${x.unit.type}) — ${Math.round(x.distKm)} km ${compassBearing(focusAnchor, [x.unit.lon, x.unit.lat])}`
              )
              .join('\n')
          : `- **Observed:** No opposing regular divisions confirmed within immediate radius; frontier patrol reporting remains thin.`,
        '',
        `3. **Logistics & Bottleneck Exposure.** ${
          nearestChoke
            ? `Critical dependency verified at **${nearestChoke.label}** (score \`${nearestChoke.criticalityScore}\`, ${Math.round(haversineKm(focusAnchor, [nearestChoke.lon, nearestChoke.lat]))} km). ${nearestChoke.reason}.`
            : primaryCorridor
              ? `Primary sustainment corridor runs along **${primaryCorridor.label}** (${primaryCorridor.category}).`
              : 'Local depot density is sparse; sustained offensive tempo will require pre-positioned fuel and railhead expansion.'
        }${compactTechs.length > 0 ? ` Active Compact doctrine assets available: \`${compactTechs.join('`, `')}\`.` : ''}`,
        '',
        `4. **Directive.** Maintain strict rail-timetable priority toward **${infraNode?.name || cleanPlace}**, verify doubtful dispositions${
          unsureEntries.length > 0 ? ` (specifically: ${unsureEntries.join('; ')})` : ''
        }, and submit updated frontage trace by 0600 hrs.`,
        '',
        `*— Filed by OPS-3 Desk, Compact Supreme Operations Directorate (Year ${targetYear})*`,
      ].join('\n');
    }

    if (voice === 'turkish_staff') {
      const turkishUnits = nearbyUnits.filter((x) => x.unit.side === 'turkey').slice(0, 4);
      const rivalUnits = nearbyUnits.filter((x) => x.unit.side !== 'turkey').slice(0, 4);
      const trTechs = (age?.strategy?.unlockedTechs?.turkey || [])
        .map((id) => getTechNode(id)?.short || id)
        .slice(0, 4);

      return [
        headerBlock,
        '',
        yearJumpNote +
          `**I. Strategic Appraisal.** Reviewing the **${focusSubject}** sector in light of recent desk queries (*${promptClean.slice(0, 110)}*). Terrain and ${atmo.seasonLabel.toLowerCase()} conditions favour prepared defence along river crossings and rail defiles, provided our artillery parks and coastal approaches are not outflanked.`,
        '',
        `**II. Force Correlation (${radiusKm} km Envelope).**`,
        turkishUnits.length > 0
          ? turkishUnits
              .map(
                (x) =>
                  `- **Republic Forces:** ${x.unit.label} (${x.unit.echelon || x.unit.type}${x.unit.strength ? `, ${x.unit.strength}` : ''}) at ${Math.round(x.distKm)} km`
              )
              .join('\n')
          : `- **Republic Forces:** Forward garrison presence is light inside this immediate circle; defensive depth depends on rapid rail reinforcement.`,
        rivalUnits.length > 0
          ? rivalUnits
              .map(
                (x) =>
                  `- **External Concentration (${titleCaseFaction(x.unit.side)}):** ${x.unit.label} (${Math.round(x.distKm)} km ${compassBearing(focusAnchor, [x.unit.lon, x.unit.lat])})`
              )
              .join('\n')
          : `- **External Concentration:** No hostile massing confirmed inside ${radiusKm} km, though reconnaissance sweeps must continue.`,
        '',
        `**III. Rail, Straits & Supply Vulnerability.** ${
          nearestChoke
            ? `Staff wargaming flags **${nearestChoke.label}** as the decisive hinge (${nearestChoke.dependentUnits} dependent unit(s), criticality \`${nearestChoke.criticalityScore}\`). Disruption here degrades theatre cohesion within 72 hours.`
            : `Sustainment hinges on protecting **${primaryCorridor?.label || 'the trunk railhead'}** and denying forward crossings near **${cleanPlace}**.`
        }${trTechs.length > 0 ? ` Doctrinal readiness incorporates \`${trTechs.join('`, `')}\`.` : ''}`,
        '',
        `**IV. Staff Recommendation.** Pre-stock ammunition forward of **${infraNode?.name || cleanPlace}**, restrict non-essential civilian freight during dusk movements, and keep one mobile counter-attack echelon clear of fixed trench lines.`,
      ].join('\n');
    }

    if (voice === 'correspondent') {
      return [
        headerBlock,
        '',
        yearJumpNote +
          `**${cleanPlace.toUpperCase()}, YEAR ${targetYear} —** By the time the afternoon dispatch train wheezed into the siding here, everybody on the platform already knew the official communique was three days behind the mud. Outside the telegraph shack, ${atmo.weather}, and soldiers from **${leadUnit?.label || 'the local garrison'}** stood collar-up beside stacked ammunition crates, trading dry tobacco for rumours from the rear.`,
        '',
        `Ask anyone along **${primaryCorridor?.label || `the ${cleanPlace} road`}** about *${promptClean.slice(0, 110)}* and you get two answers: the clipped one given within earshot of military police, and the honest one whispered once the kettle boils. ${
          opposingUnit
            ? `Everybody here knows **${opposingUnit.label}** sits barely ${Math.round(haversineKm(focusAnchor, [opposingUnit.lon, opposingUnit.lat]))} kilometres ${compassBearing(focusAnchor, [opposingUnit.lon, opposingUnit.lat])}, yet the baker on the square still opens his shutters at five.`
            : `Even without a barrage shaking the windowpanes, the price of lamp oil tells you everything the bulletin leaves out.`
        } Two paragraphs of my morning notes on **${infraNode?.name || focusSubject}** were struck cleanly through in blue pencil — \`[TWELVE LINES EXCISED BY FIELD CENSOR]\`.`,
        '',
        nearbyEvents[0]
          ? `Older hands compare the mood to Year ${nearbyEvents[0].year} (*${nearbyEvents[0].title}*), when the timetables broke down before the front ever moved. Whether headquarters admits it or not, the story of this season is being written right here in wet wool, ration tins, and half-empty rail cars.`
          : `For now the wire stays open, the coffee stays bitter, and the men on the siding wait for orders that nobody expects to arrive on time.`,
        '',
        `*ENDS — FILE PRIORITY PRESS COLLECT*`,
      ].join('\n');
    }

    if (voice === 'syndicate_broker') {
      const scripTrust = age?.meta?.scripTrust != null ? `${Math.round(age.meta.scripTrust * 100)}%` : 'volatile';
      const oilNodes = nearbyNodes.filter((x) => x.node.category === 'oil' || x.node.category === 'industry');
      return [
        headerBlock,
        '',
        yearJumpNote +
          `**CONFIDENTIAL TO PARTNERS.** Regarding client inquiry (*${promptClean.slice(0, 110)}*) across the **${focusSubject}** corridor. Official scrip confidence currently prints near **${scripTrust}**, though waterfront factors near **${cleanPlace}** are already demanding hard bullion or diesel chits for forward delivery.`,
        '',
        `### Risk & Freight Ledger (${radiusKm} km Radius)`,
        `- **Force Congestion:** ${nearbyUnits.length} armed formation(s) plotted nearby (${rankedFactions.map(([s, c]) => `${titleCaseFaction(s)}: ${c}`).join(', ') || 'light garrison footprint'}). Expect requisition delays on lorries and coastal coasters.`,
        `- **Corridor Exposure:** ${primaryCorridor ? `**${primaryCorridor.label}** (${primaryCorridor.category}) carries heavy military priority; private consignments should clear under split manifests.` : 'No primary trunk corridor mapped directly across anchor — overland cartage adds 14–18% surcharge.'}`,
        `- **Choke-Point Premium:** ${nearestChoke ? `Underwriters are adding +6.5% war-risk rider on cargoes transiting **${nearestChoke.label}** (criticality \`${nearestChoke.criticalityScore}\`).` : 'Standard regional war-risk schedules apply.'}`,
        oilNodes.length > 0
          ? `- **Industrial / Fuel Assets:** Active pricing leverage near ${oilNodes.slice(0, 3).map((x) => `**${x.node.name}** (${x.node.category})`).join(', ')}.`
          : `- **Fuel Market:** No refinery/oil node inside immediate radius; bunker reserves command a seller's premium.`,
        '',
        irregularUnit
          ? `> *Back-channel Note:* Factors affiliated with **${irregularUnit.label}** (${irregularUnit.affiliation || irregularUnit.posture || 'unofficial brokerage'}) are still moving night tonnage past customs pickets for 9% on invoice.`
          : `> *Clearing Advice:* Hold neutral-flagged bills of lading until the next staff turn clarifies frontage around **${cleanPlace}**.`,
      ].join('\n');
    }

    // fourth_archive
    return [
      headerBlock,
      '',
      yearJumpNote +
        `**FOLIO ENTRY — CROSS-REFERENCE ${targetYear}.${String(Math.abs(Math.round(focusAnchor[0] * 10))).padStart(3, '0')}.** Filed pursuant to inquiry: *"${promptClean.slice(0, 130)}"*.`,
      '',
      `1. **Physical Record.** Routine inspection of survey sheets around **${focusSubject}** (\`${coordStr}\`) confirms the expected military layer—${nearbyUnits.length} listed formation(s), ${nearbyNodes.length} registered site(s)${
        primaryCorridor ? `, and freight movement along **${primaryCorridor.label}**` : ''
      }. Nothing in the open staff ledger accounts for the three quiet marginal notes appended in pencil to the older cadastral plate.`,
      '',
      `2. **Anomalous Concordance.** ${
        fourthNode
          ? `Proximity to **${fourthNode.name}** (${fourthNode.category}, ${Math.round(haversineKm(focusAnchor, [fourthNode.lon, fourthNode.lat]))} km) correlates with two separate reports: field compasses drifting two degrees east after dusk, and railway clerks recording an extra night consist that never cleared the junction ledger.`
          : `Although no sealed house is publicly plotted inside this ${radiusKm} km ring, local watchmen around **${cleanPlace}** still observe an older curfew custom whenever ${atmo.weather.split(' ').slice(0, 5).join(' ')} rolls in.`
      }${
        refSnippets[0]
          ? ` Compare archival fragment (*${refSnippets[0].source}*): "${refSnippets[0].snippet}"`
          : ''
      }`,
      '',
      `3. **Marginalia Query.** ${
        nearbyEvents[0]
          ? `Cross-check whether the Year ${nearbyEvents[0].year} disruption (*${nearbyEvents[0].title}*) coincided with a change in custodianship at **${infraNode?.name || cleanPlace}**.`
          : `Do not issue an open inquiry through Army Signals. Verify local parish registers and bridge-keeper logs under routine hydrographic cover.`
      }`,
      '',
      `> *Seal Grade IV — Leave no copy outside the reading room.*`,
    ].join('\n');
  }

  // ── 3. CO-AUTHOR MODE ────────────────────────────────────────────────────
  if (mode === 'coauthor') {
    const offA: LonLat = [focusAnchor[0] + 0.14, focusAnchor[1] + 0.08];
    const offB: LonLat = [focusAnchor[0] - 0.16, focusAnchor[1] - 0.06];
    const dominantSide = rankedFactions[0]?.[0] || primaryPlaceNode?.faction || 'other';
    const rivalSide = rankedFactions[1]?.[0] || 'independent';

    return [
      `## Map Co-Author Sketch: ${focusSubject} (Year ${targetYear})`,
      `> Grounded around **${placeName}** (\`${coordStr}\`) · Radius \`${radiusKm} km\` · *Prompt:* ${promptClean.slice(0, 120)}`,
      '',
      `${yearJumpNote}### Existing Ground Snapshot`,
      `- **Mapped Density:** ${nearbyNodes.length} node(s), ${nearbyUnits.length} unit(s), ${nearbyLines.length} corridor/front line(s), and ${nearbyFronts.length} coupled front(s) within ${radiusKm} km.`,
      `- **Dominant Presence:** ${rankedFactions.length > 0 ? rankedFactions.map(([s, c]) => `${titleCaseFaction(s)} (${c})`).join(' · ') : 'Sparse/frontier zone — high creative freedom.'}`,
      unsureEntries.length > 0
        ? `- **Open / Unsure Items Nearby:** ${unsureEntries.join(', ')} — prime candidates to resolve or expand.`
        : `- **Canon Clarity:** No flagged \`unsure\` entries inside immediate radius.`,
      '',
      `### Concrete Canon Proposals (\`[Idea / unsure]\`)`,
      `1. **Forward Story Pin — "${cleanPlace} Night Siding"** (\`${focusAnchor[1].toFixed(3)}°N, ${focusAnchor[0].toFixed(3)}°E\`)`,
      `   - *Role:* Anchors the prompt (*${promptClean.slice(0, 80)}*) directly to **${focusSubject}** with a human-scale tension between ${prettyFaction(dominantSide)} requisition officers and local rail/port crews. Use **Stamp Story Pin** below to place it immediately.`,
      `2. **Logistics / Tactical Node — "${cleanPlace} Auxiliary Depot & Signal Post"** (\`${offA[1].toFixed(3)}°N, ${offA[0].toFixed(3)}°E\`, \`depot\`, side=\`${dominantSide}\`)`,
      `   - *Rationale:* ${
        nearestChoke
          ? `Relieves single-point dependency on **${nearestChoke.label}** (criticality \`${nearestChoke.criticalityScore}\`), creating a realistic secondary target for raids or sabotage.`
          : `Bridges local sustainment gap near **${primaryCorridor?.label || cleanPlace}** so forward units stay supplied during autumn/winter turns.`
      }`,
      `3. **Local Friction Element — "${cleanPlace} Watch / Irregular Cell"** (\`${offB[1].toFixed(3)}°N, ${offB[0].toFixed(3)}°E\`, \`guerrilla\` / \`local force\`, side=\`${rivalSide}\`)`,
      `   - *Rationale:* Introduces asymmetric reconnaissance, smuggling, or contested loyalty along the secondary roads off **${cleanPlace}**, keeping both major powers honest about rear-area security.`,
      `4. **Chronology Hook (Year ${targetYear}, ${atmo.seasonLabel})**`,
      `   - *Event:* *"Emergency Tariff & Rail Requisition at ${cleanPlace}"* — click **Add to Timeline** below to record the turn's political/logistical ripple in the world chronicle.`,
    ].join('\n');
  }

  // ── 4. WAR REPORT / SITREP MODE ──────────────────────────────────────────
  const normalizedMode = normalizeChatModeId(mode);
  const resolvedModeDef = resolveChatMode(normalizedMode, world.customChatModes);

  if (normalizedMode === 'war_report') {
    const activeBuildCount = (age?.strategy?.buildQueue || []).filter(
      (b) => b.status === 'building' || b.status === 'planned'
    ).length;
    const totalUnlockedTechs = Object.values(age?.strategy?.unlockedTechs || {}).reduce(
      (acc, list) => acc + (list?.length || 0),
      0
    );
    const threatLevel =
      nearbyFronts.length > 0 || (leadUnit && opposingUnit)
        ? 'ELEVATED — ACTIVE CONTACT'
        : nearestChoke
          ? 'GUARDED — LOGISTICS EXPOSURE'
          : 'ROUTINE — REAR / GARRISON WATCH';

    const unitLines =
      nearbyUnits.length > 0
        ? nearbyUnits.slice(0, 6).map((x) => {
            const bearing = compassBearing(focusAnchor, [x.unit.lon, x.unit.lat]);
            return `- **${x.unit.label}** (${titleCaseFaction(x.unit.side)} · ${x.unit.echelon || x.unit.type}${x.unit.strength ? ` · ${x.unit.strength}` : ''}) — ${Math.round(x.distKm)} km ${bearing}`;
          })
        : [`- No regular formations plotted inside ${radiusKm} km; sector covered by picket/militia screen.`];

    return [
      `## WAR REPORT // ${focusSubject.toUpperCase()} SECTOR`,
      `> **DTG:** Year ${targetYear} (${seasonCap}) · **GRID:** \`${coordStr}\` (${radiusKm} km envelope) · **STATUS:** \`${threatLevel}\``,
      '',
      `${yearJumpNote}**1. SITUATION & WEATHER**`,
      `Sector watch around **${focusSubject}** reports ${atmo.weather}. Plotted contact picture: **${nearbyUnits.length}** formation(s), **${nearbyNodes.length}** strategic site(s), **${nearbyLines.length}** corridor/front line(s), and **${nearbyFronts.length}** active coupled front(s).`,
      '',
      `**2. FORCE DISPOSITION (${rankedFactions.map(([s, c]) => `${titleCaseFaction(s)}: ${c}`).join(' vs. ') || 'Uncontested'})**`,
      ...unitLines,
      '',
      `**3. LOGISTICS, CHOKE POINTS & READINESS**`,
      nearestChoke
        ? `- **Critical Bottleneck:** **${nearestChoke.label}** (${Math.round(haversineKm(focusAnchor, [nearestChoke.lon, nearestChoke.lat]))} km · criticality \`${nearestChoke.criticalityScore}\` · ${nearestChoke.dependentUnits} dependent unit(s)) — ${nearestChoke.reason}.`
        : `- **Network Integrity:** No single-point graph bottleneck flagged in immediate radius.`,
      primaryCorridor
        ? `- **Primary Artery:** **${primaryCorridor.label}** (${primaryCorridor.category}) carries sector sustainment.`
        : `- **Primary Artery:** Secondary roads only — sustainment tempo degrades rapidly in wet weather.`,
      `- **Theatre Doctrine:** ${totalUnlockedTechs} unlocked tech doctrine(s), ${activeBuildCount} active build order(s).${unsureEntries.length > 0 ? ` Unverified intel: ${unsureEntries.join('; ')}.` : ''}`,
      '',
      `**4. COMMANDER OPTIONS (RE: "${promptClean.slice(0, 90)}")**`,
      `- **Hold & Reinforce:** Anchor reserves on **${infraNode?.name || cleanPlace}** and screen **${nearestChoke?.label || primaryCorridor?.label || 'trunk approaches'}**.`,
      opposingUnit
        ? `- **Spoiling Pressure:** Probe **${opposingUnit.label}** (${Math.round(haversineKm(focusAnchor, [opposingUnit.lon, opposingUnit.lat]))} km ${compassBearing(focusAnchor, [opposingUnit.lon, opposingUnit.lat])}) to pin opposing reserves before weather turns.`
        : `- **Forward Expansion:** Push reconnaissance and a forward depot outward while opposing deployment remains thin.`,
    ].join('\n');
  }

  // ── 5. CUSTOM USER MODE (if user authored a bespoke persona/mode) ────────
  if (resolvedModeDef.custom) {
    return [
      `${yearJumpNote}*(${resolvedModeDef.label} · ${resolvedModeDef.tone || 'Custom mode'})*`,
      '',
      `Looking at **${focusSubject}** in Year ${targetYear} (${atmo.seasonLabel}) around **${cleanPlace}** — with your prompt (*"${promptClean.slice(0, 120)}"*) in mind, the live map shows **${nearbyUnits.length}** unit(s) and **${nearbyNodes.length}** site(s) within ${radiusKm} km${
        leadUnit ? `, led nearby by **${leadUnit.label}** (${prettyFaction(leadUnit.side)})` : ''
      }${opposingUnit ? ` facing **${opposingUnit.label}** across the approaches` : ''}.`,
      '',
      nearestChoke
        ? `The biggest pressure point here is **${nearestChoke.label}** (${nearestChoke.reason.toLowerCase()}), which immediately shapes how things play out under your custom instructions. Connect a live AI key in Chat Settings to have an LLM follow your full custom prompt verbatim, or keep riffing offline here!`
        : primaryCorridor
          ? `Everything in this pocket flows along **${primaryCorridor.label}**, giving you a clean spine to build on. Connect a live AI key anytime for full LLM adherence to your custom mode instructions.`
          : `This sector is still fairly open on the map, so you have plenty of room to invent freely without stepping on existing canon.`,
    ].join('\n');
  }

  // ── 6. CASUAL CHAT MODE (DEFAULT — WARM, NATURAL, UN-FORMULAIC) ──────────
  const factionSummary =
    rankedFactions.length >= 2
      ? `${titleCaseFaction(rankedFactions[0][0])} and ${titleCaseFaction(rankedFactions[1][0])} are practically breathing down each other's necks here`
      : rankedFactions.length === 1
        ? `${titleCaseFaction(rankedFactions[0][0])} mostly has the run of this stretch right now`
        : `this part of the map is still wide open with no standing divisions parked nearby`;

  const p1 = `${yearJumpNote}Honestly, around **${focusSubject}** in Year ${targetYear}, ${factionSummary} — you've got ${
    nearbyUnits.length > 0 ? `${nearbyUnits.length} formation${nearbyUnits.length === 1 ? '' : 's'}` : 'no regular units yet'
  } and ${nearbyNodes.length} mapped place${nearbyNodes.length === 1 ? '' : 's'} within ${radiusKm} km.${
    leadUnit && opposingUnit
      ? ` Having **${leadUnit.label}** sitting only about ${Math.round(
          haversineKm([leadUnit.lon, leadUnit.lat], [opposingUnit.lon, opposingUnit.lat])
        )} km from **${opposingUnit.label}** gives this whole corner a really tense, coiled-spring energy.`
      : leadUnit
        ? ` **${leadUnit.label}** is the main presence holding things down right around here.`
        : ''
  }`;

  const p2 = nearestChoke
    ? `What really jumps out to me about your idea (*"${promptClean.slice(0, 110)}"*) is how much everything here hinges on **${nearestChoke.label}** — ${nearestChoke.reason.toLowerCase()}. If you tug on that thread, the whole ${cleanPlace} pocket starts reacting right away, from military timetables down to black-market prices in town.`
    : primaryCorridor
      ? `Thinking about *"${promptClean.slice(0, 110)}"* — since **${primaryCorridor.label}** is the main artery cutting through ${prosePlace}, any change you drop here ripples straight up and down the line.${
          nearbyEvents[0]
            ? ` Especially with everyone still remembering **${nearbyEvents[0].title}** from Year ${nearbyEvents[0].year}.`
            : ''
        }`
      : `For *"${promptClean.slice(0, 110)}"*, you've got great breathing room around ${prosePlace} — ${atmo.weather} sets a nice mood, and there's nothing overcrowded in the local canon to box you in.${
          nearbyEvents[0]
            ? ` You could easily echo **${nearbyEvents[0].title}** (Year ${nearbyEvents[0].year}) if you want it to feel tied into the wider history.`
            : ''
        }`;

  const p3 =
    unsureEntries.length > 0
      ? `By the way, ${unsureEntries[0]} is still marked as open/unsure nearby, so if you want to bend or reshape that piece to fit where this conversation goes, it's totally fair game.`
      : refSnippets[0]
        ? `That also meshes nicely with your notes in *${refSnippets[0].source}* — *"${refSnippets[0].snippet.slice(0, 140)}"*. Want to riff on the human side of it, or turn part of this into a map change?`
        : `If you want to push this further, we can just keep talking it through loosely, flip to **War Report** for a hard sitrep, or drop something straight onto the map when an idea clicks.`;

  return [p1, '', p2, '', p3].join('\n');
}

// ---------------------------------------------------------------------------
// Mode-Specific Smart Starter Prompts
// ---------------------------------------------------------------------------

export interface StarterPromptItem {
  label: string;
  prompt: string;
}

export function buildModeStarterPrompts(params: {
  world: WorldState;
  anchor: LonLat;
  targetYear: number;
  radiusKm: number;
  mode: ChatWorkshopMode;
  voice: InUniverseVoice;
  activeAgeId?: string;
  selectedEntity?: ChatSelectedEntityContext | null;
}): StarterPromptItem[] {
  const { world, anchor, targetYear, radiusKm, mode, voice, activeAgeId, selectedEntity } = params;
  const normMode = normalizeChatModeId(mode);
  const modeDef = resolveChatMode(normMode, world.customChatModes);
  const resolved = resolveChatYearAge(world, targetYear, activeAgeId);
  const age = resolved.effectiveAge;
  const placeRaw = findNearestPlaceName(age, anchor);
  const place = placeRaw.replace(/^Near\s+/i, '').replace(/\s*\(\d+\s*km\)$/i, '').trim() || placeRaw;
  const focus = selectedEntity?.label || place;

  const nearbyUnits = (age?.units || [])
    .map((u) => ({ u, d: haversineKm(anchor, [u.lon, u.lat]) }))
    .filter((x) => x.d <= radiusKm)
    .sort((a, b) => a.d - b.d);
  const leadUnit = nearbyUnits[0]?.u;
  const choke = age ? analyzeNetworkBottlenecks(age, 3)[0] : undefined;
  const nearEvent = [...(world.timeline || [])]
    .filter((ev) => Math.abs(ev.year - targetYear) <= 12)
    .sort((a, b) => Math.abs(a.year - targetYear) - Math.abs(b.year - targetYear))[0];

  if (normMode === 'war_report') {
    return [
      {
        label: `Sector Sitrep: ${focus}`,
        prompt: `Give me an urgent War Report / Sitrep on the ${focus} sector for Year ${targetYear} — force balance, readiness, supply strain, and immediate threats.`,
      },
      {
        label: `Bottleneck Threat Report`,
        prompt: `File a field intelligence estimate on what happens to the front if ${choke?.label || `the ${place} railhead`} is cut for 10 days.`,
      },
      {
        label: `Offensive Readiness Check`,
        prompt: `Assess whether ${leadUnit?.label || `our forces near ${place}`} can realistically mount a local offensive this season, with real distances and attrition risks.`,
      },
    ];
  }

  if (normMode === 'narrative') {
    return [
      {
        label: `Night scene at ${place}`,
        prompt: `Write a rain-soaked night scene near ${focus} in Year ${targetYear}${leadUnit ? ` as ${leadUnit.label} holds the line` : ''}, focused on quiet tension and sensory detail.`,
      },
      {
        label: `Checkpoint vignette`,
        prompt: `Write a short human vignette at a railway siding or checkpoint in ${focus} where military orders rub up against ordinary local life.`,
      },
      {
        label: `Overheard in a tavern`,
        prompt: `Write a lively, overheard conversation in a back-street cafe in ${place} during Year ${targetYear} about rumours from the front.`,
      },
    ];
  }

  if (normMode === 'in_universe') {
    const voiceSpecific: Record<InUniverseVoice, StarterPromptItem[]> = {
      compact_command: [
        {
          label: `Flash Ops Estimate: ${focus}`,
          prompt: `Issue a Compact High Command Flash Operations Assessment on the ${focus} sector for Year ${targetYear}, covering force correlation and rail vulnerability.`,
        },
        {
          label: `Choke-Point Contingency`,
          prompt: `Draft an eyes-only contingency directive if ${choke?.label || `the ${place} railhead`} is interdicted for 14 days.`,
        },
        {
          label: `Brigade Readiness Signal`,
          prompt: `Write a terse signal order to ${leadUnit?.label || `forward formations near ${place}`} clarifying ammunition rationing and defensive priorities.`,
        },
      ],
      turkish_staff: [
        {
          label: `Defensive Estimate: ${focus}`,
          prompt: `Draft a Turkish General Staff defensive memorandum assessing whether we can hold ${focus} if forward rail supply falters in Year ${targetYear}.`,
        },
        {
          label: `Straits & Flank Review`,
          prompt: `Assess coastal artillery coverage, reserve deployment, and counter-attack axes around ${place}.`,
        },
        {
          label: `Attrition & Reserve Note`,
          prompt: `Write a candid General Staff readiness estimate balancing manpower attrition against holding forward fortified lines.`,
        },
      ],
      correspondent: [
        {
          label: `Frontline wire from ${place}`,
          prompt: `File a frontline correspondent wire from a damp telegraph office near ${focus} in Year ${targetYear}, complete with eyewitness grit and censor cuts.`,
        },
        {
          label: `Troop train notebook`,
          prompt: `Write an eyewitness dispatch riding a night supply consist toward ${place}, listening to soldiers and railwaymen talk.`,
        },
        {
          label: `Town behind the line`,
          prompt: `Profile civilian daily life, rationing, and whispered rumours in ${place} just behind the front.`,
        },
      ],
      syndicate_broker: [
        {
          label: `War-risk freight circular`,
          prompt: `Circulate a Mediterranean Syndicate private risk & freight ledger pricing bunker oil, scrip trust, and corridor surcharges around ${focus} in Year ${targetYear}.`,
        },
        {
          label: `Smuggling & customs memo`,
          prompt: `Detail which back-channel routes, neutral flags, and port cranes near ${place} still move profitable cargo despite military checkpoints.`,
        },
        {
          label: `Arbitrage under siege`,
          prompt: `Advise syndicate partners how to hedge fuel and grain contracts if ${choke?.label || place} faces disruption next season.`,
        },
      ],
      fourth_archive: [
        {
          label: `Seal Grade IV marginalia`,
          prompt: `Draft a Fourth Archive marginalia folio on ${focus} in Year ${targetYear}, recording subtle survey discrepancies and quiet local customs without breaking restraint.`,
        },
        {
          label: `Cross-reference anomaly`,
          prompt: `Compile an encrypted archive note comparing official military logs near ${place} against older pre-Compact boundary records.`,
        },
        {
          label: `Quiet watch report`,
          prompt: `Write an archivist's field memorandum noting meteorological and ledger irregularities around ${place}${nearEvent ? ` since Year ${nearEvent.year}` : ''}.`,
        },
      ],
    };
    return voiceSpecific[voice];
  }

  if (normMode === 'coauthor') {
    return [
      {
        label: `3 canon additions near ${place}`,
        prompt: `Propose 3 concrete map additions (a supply depot or fort, a local irregular faction, and a story pin) with coordinates around ${focus} in Year ${targetYear}.`,
      },
      {
        label: `Author a growth law & dilemma`,
        prompt: `Create a new Living World growth law and progression dilemma tailored to ${focus} in Year ${targetYear}.`,
      },
      {
        label: `Resolve unsure entries`,
        prompt: `Audit nearby map entries within ${radiusKm} km of ${place} and propose concrete ways to tighten open/unsure placements into solid canon.`,
      },
    ];
  }

  if (modeDef.custom) {
    return [
      {
        label: `Explore ${focus}`,
        prompt: `Let's look at ${focus} in Year ${targetYear} through this "${modeDef.label}" lens — what stands out most here?`,
      },
      {
        label: `Riff on local tension`,
        prompt: `What's the most interesting tension or hidden story simmering around ${place} right now?`,
      },
    ];
  }

  // casual (default)
  return [
    {
      label: `Vibe-check ${focus}`,
      prompt: `Hey, what's the feel of ${focus} right now in Year ${targetYear}? What's working well on the map and what feels like it wants more life?`,
    },
    {
      label: `Kick around a what-if`,
      prompt: nearEvent
        ? `What if "${nearEvent.title}" (Year ${nearEvent.year}) had gone sideways — how weird would ${place} look by Year ${targetYear}?`
        : `Let's brainstorm a wild but believable twist that could shake up ${focus} over the next couple of seasons.`,
    },
    {
      label: `Everyday life in ${place}`,
      prompt: `Forget the grand strategy for a minute — what's everyday life actually like for someone living in ${place} right now?`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Helpers for Turning Assistant Replies Into World Canon
// ---------------------------------------------------------------------------

export function extractTitleAndExcerptFromMarkdown(
  markdown: string,
  fallbackTitle: string
): { title: string; excerpt: string; plainBody: string } {
  const lines = markdown
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  let title = '';
  for (const line of lines) {
    const h = line.match(/^#{1,4}\s+(.+)$/);
    if (h) {
      title = h[1]
        .replace(/\*\*|__|`/g, '')
        .replace(/\s*\/\/\s*/g, ' — ')
        .trim();
      break;
    }
  }
  if (!title) {
    const firstNonEmpty = lines.find((l) => l.length > 0 && !l.startsWith('>') && !/^---+$/.test(l));
    title = firstNonEmpty
      ? firstNonEmpty
          .replace(/^[-*•\d.)\s]+/, '')
          .replace(/\*\*|__|`/g, '')
          .slice(0, 64)
          .trim()
      : fallbackTitle;
  }
  if (title.length > 72) title = `${title.slice(0, 69).trimEnd()}…`;

  const plainBody = markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/^#{1,6}\s+.*$/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{2,}/g, '\n')
    .trim();

  const excerpt =
    plainBody.length > 360 ? `${plainBody.slice(0, 357).trimEnd()}…` : plainBody || title;

  return { title: title || fallbackTitle, excerpt, plainBody };
}

export function normalizeSeason(raw?: string): 'spring' | 'summer' | 'autumn' | 'winter' {
  const s = (raw || '').toLowerCase();
  if (s.includes('spring')) return 'spring';
  if (s.includes('summer')) return 'summer';
  if (s.includes('winter')) return 'winter';
  return 'autumn';
}

/**
 * Generates a concise plain-text Markdown briefing ("Export for a reader")
 * straight from the live WorldState so it always stays in step with edits.
 */
export function exportWorldReaderMarkdown(world: WorldState): string {
  const lines: string[] = [];
  lines.push(`# ${world.title} — Reader Copy`);
  if (world.description) lines.push(`\n${world.description}`);
  lines.push(`\nExported: ${new Date().toISOString().slice(0, 10)}`);

  const guide = world.ages.find((a) => a.id === 'age-guide');
  if (guide?.meta?.notes) {
    lines.push('\n---\n');
    lines.push(guide.meta.notes.trim());
  }

  lines.push('\n---\n\n# Ages on the Map\n');
  for (const age of world.ages) {
    if (age.id === 'age-guide') continue;
    lines.push(`## ${age.name} (Year ${age.meta.year}${age.meta.season ? `, ${age.meta.season}` : ''})`);
    if (age.summary) lines.push(age.summary);
    lines.push(
      `Units: ${age.units.length} · Places/Nodes: ${age.nodes.length} · Lines: ${age.lines.length} · Zones: ${age.zones.length} · Turns: ${age.turns?.length || 0}`
    );
    const noted = age.nodes.filter((n) => n.notes && n.notes.trim().length > 0 && n.category !== 'place');
    const flagged = [
      ...age.units
        .filter((u) => u.reviewStatus && u.reviewStatus !== 'canon')
        .map((u) => `- [UNIT:${u.reviewStatus}] ${u.label}: ${u.reviewNote || u.notes || ''}`),
      ...noted
        .slice(0, 25)
        .map(
          (n) =>
            `- [${n.category}${n.reviewStatus && n.reviewStatus !== 'canon' ? `:${n.reviewStatus}` : ''}] ${n.name}: ${n.notes!.replace(/\s+/g, ' ').slice(0, 180)}`
        ),
    ];
    if (flagged.length > 0) {
      lines.push('\nNotable & flagged entries:\n' + flagged.slice(0, 35).join('\n'));
    }
    lines.push('');
  }

  if (world.timeline.length > 0) {
    lines.push('---\n\n# Timeline\n');
    for (const ev of [...world.timeline].sort((a, b) => a.year - b.year)) {
      lines.push(
        `- **Year ${ev.year}**${ev.season ? ` (${ev.season})` : ''} — **${ev.title}** [${ev.category}]: ${ev.text}`
      );
    }
  }

  return lines.join('\n');
}

// --- Saved Talks Local Persistence (Stored beside the world, never inside exported JSON) ---

const TALKS_KEY_PREFIX = 'thrace_map_talks_v1_';

export function loadSavedTalks(worldId: string): SavedMapTalk[] {
  try {
    const raw = window.localStorage.getItem(`${TALKS_KEY_PREFIX}${worldId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedMapTalk[]) : [];
  } catch {
    return [];
  }
}

export function saveSavedTalks(worldId: string, talks: SavedMapTalk[]): void {
  try {
    window.localStorage.setItem(`${TALKS_KEY_PREFIX}${worldId}`, JSON.stringify(talks));
  } catch {
    // ignore storage quota errors
  }
}

export function formatTalkAsText(talk: SavedMapTalk, customModes?: ChatModeDefinition[]): string {
  const modeLabel = talk.mode ? resolveChatMode(talk.mode, customModes).label : undefined;
  const voiceLabel =
    talk.mode === 'in_universe' && talk.voice ? IN_UNIVERSE_VOICE_META[talk.voice]?.label : undefined;
  const header = [
    `# ${talk.title}`,
    talk.parentThreadTitle ? `Branched from: ${talk.parentThreadTitle}` : '',
    `Place: ${talk.placeName} (${talk.anchor[1].toFixed(3)}°N, ${talk.anchor[0].toFixed(3)}°E)`,
    `Year: ${talk.targetYear} (starting from ${talk.startingAgeName}, Year ${talk.startingYear}${talk.startingTurnLabel ? ` · ${talk.startingTurnLabel}` : ''})`,
    modeLabel ? `Mode: ${modeLabel}${voiceLabel ? ` (${voiceLabel})` : ''}` : '',
    `Radius: ${talk.radiusKm} km`,
    `Updated: ${talk.updatedAt}`,
    '',
  ]
    .filter((l, idx, arr) => l !== '' || idx === arr.length - 1)
    .join('\n');
  const body = talk.messages
    .map((m) => `**${m.role === 'user' ? 'Creator' : m.source === 'offline_desk' ? 'Story Desk (Local)' : 'Atlas Chat'}**:\n${m.text}`)
    .join('\n\n---\n\n');
  const held =
    talk.heldProposals.length > 0
      ? `\n\n## Held Proposals (for Year ${talk.targetYear})\n` +
        talk.heldProposals.map((p) => `- ${p.summary}: ${p.note}`).join('\n')
      : '';
  return header + body + held;
}

// --- Converters between Legacy SavedMapTalk and Persistent WorldState ChatThreadRecord ---

const VALID_IN_UNIVERSE_VOICES = new Set<InUniverseVoice>([
  'compact_command',
  'turkish_staff',
  'correspondent',
  'syndicate_broker',
  'fourth_archive',
]);

/**
 * Converts a legacy localStorage `SavedMapTalk` into a persistent `ChatThreadRecord`
 * that travels seamlessly inside `WorldState.chatThreads`, exports, and Library.
 */
export function talkToThreadRecord(talk: SavedMapTalk): ChatThreadRecord {
  const messages: ChatThreadMessage[] = (talk.messages || []).map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text,
    at: m.createdAt || talk.updatedAt,
    mode: m.mode,
    voice: m.voice,
    source: m.source === 'offline_desk' ? 'local' : m.source === 'live' ? 'ai' : undefined,
    modelLabel: m.modelLabel,
    editedAt: m.editedAt,
  }));

  const createdAt = messages[0]?.at || talk.updatedAt || new Date().toISOString();
  const startingVersion = talk.startingAgeName
    ? `${talk.startingAgeName} · Y${talk.startingYear}${talk.startingTurnLabel ? ` (${talk.startingTurnLabel})` : ''}`
    : undefined;

  return {
    id: talk.id,
    title: talk.title,
    createdAt,
    updatedAt: talk.updatedAt || createdAt,
    anchor: [talk.anchor[0], talk.anchor[1]],
    placeName: talk.placeName,
    targetYear: talk.targetYear,
    radiusKm: talk.radiusKm || 250,
    startingVersion,
    mode: talk.mode,
    voice: talk.voice,
    olderSummary: talk.olderSummary,
    parentThreadId: talk.parentThreadId,
    parentThreadTitle: talk.parentThreadTitle,
    branchedFromMessageId: talk.branchedFromMessageId,
    messages,
  };
}

/**
 * Converts a persistent `ChatThreadRecord` back into a `SavedMapTalk` shape
 * for backward-compatible map chat rendering and legacy localStorage fallback.
 */
export function threadRecordToTalk(thread: ChatThreadRecord, worldId: string): SavedMapTalk {
  const voice: InUniverseVoice | undefined =
    thread.voice && VALID_IN_UNIVERSE_VOICES.has(thread.voice as InUniverseVoice)
      ? (thread.voice as InUniverseVoice)
      : undefined;

  const messages: MapChatMessage[] = (thread.messages || []).map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text,
    createdAt: m.at || thread.updatedAt,
    anchor: thread.anchor,
    targetYear: thread.targetYear,
    mode: m.mode || thread.mode,
    voice:
      m.voice && VALID_IN_UNIVERSE_VOICES.has(m.voice as InUniverseVoice)
        ? (m.voice as InUniverseVoice)
        : undefined,
    source: m.source === 'local' ? 'offline_desk' : m.source === 'ai' ? 'live' : undefined,
    modelLabel: m.modelLabel,
    editedAt: m.editedAt,
  }));

  return {
    id: thread.id,
    worldId,
    title: thread.title,
    placeName: thread.placeName || `${thread.anchor[1].toFixed(2)}°N, ${thread.anchor[0].toFixed(2)}°E`,
    anchor: [thread.anchor[0], thread.anchor[1]],
    targetYear: thread.targetYear,
    radiusKm: thread.radiusKm || 250,
    startingAgeId: '',
    startingAgeName: thread.startingVersion || 'Atlas',
    startingYear: thread.targetYear,
    mode: thread.mode,
    voice,
    messages,
    olderSummary: thread.olderSummary,
    parentThreadId: thread.parentThreadId,
    parentThreadTitle: thread.parentThreadTitle,
    branchedFromMessageId: thread.branchedFromMessageId,
    heldProposals: [],
    updatedAt: thread.updatedAt || thread.createdAt,
  };
}

