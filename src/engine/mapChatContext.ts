import { haversineKm } from '../utils/geo';
import type {
  AgeEra,
  CoupledFront,
  LonLat,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  TimelineEvent,
  WorldState,
} from './types';

export const MAP_CHAT_HOUSE_RULES = [
  'You are exploring a world with its creator, Elara, who decides what is true. The world guide and the map entries are your ground.',
  'Elara writes in quick shorthand. Work out what is meant and build on it.',
  'Never ask questions and never end by offering choices. End on content.',
  'Answer what was asked, as long as it needs. Plain, warm, dense sentences.',
  'Play every side honestly, with real distances, supply, weather and cost.',
  'Where the guide lists versions that disagree, say in one line which one you are building on and what changes under the other. Never call one right.',
  'Look for what already exists before inventing. Say plainly when something is your own idea.',
  'Entries marked "unsure" are placements or open points, not settled facts.',
  'The supernatural stays implied. No story chapters unless a scene is asked for.',
  'If the chosen year has no page of its own, open with one line saying where you are starting from.',
].join('\n');

export const MAP_CHAT_KEEP_LAST_MESSAGES = 20;
const MAX_PLACE_CHARS = 24000; // ~6,000 tokens cap for local ground entries

export interface MapChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  anchor?: LonLat;
  targetYear?: number;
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
  messages: MapChatMessage[];
  olderSummary?: string;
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
    `Starting map page: ${chosen.name} (Year ${startingYear}${lastTurnLabel ? `, final turn: ${lastTurnLabel}` : ''})`,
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

export interface BuiltMapChatContext {
  resolved: ResolvedChatYear;
  placeName: string;
  guideText: string;
  yearText: string;
  placeText: string;
  timelineText: string;
  droppedCount: number;
  includedCount: number;
  recentMessages: MapChatMessage[];
  olderSummary: string;
  approxTokens: number;
  whatItSees: string;
}

export function buildMapChatContext(params: {
  world: WorldState;
  anchor: LonLat;
  targetYear: number;
  radiusKm: number;
  history: MapChatMessage[];
  olderSummary?: string;
  activeAgeId?: string;
}): BuiltMapChatContext {
  const { world, anchor, targetYear, radiusKm, history, olderSummary = '', activeAgeId } = params;
  const resolved = resolveChatYearAge(world, targetYear, activeAgeId);
  const age = resolved.effectiveAge;
  const placeName = findNearestPlaceName(age, anchor);

  // 2. World guide — always whole from age-guide, fixed position for caching
  const guideAge = world.ages.find((a) => a.id === 'age-guide');
  const guideText = (guideAge?.meta?.notes || '').trim();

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
  const placeText = keptTexts.length > 0 ? `${placeHeader}\n\n${keptTexts.join('\n')}` : `${placeHeader}\n(No map entries inside this radius.)`;

  // 5. Timeline events: targetYear - 10 to targetYear + 5
  const events: TimelineEvent[] = [...(world.timeline || [])]
    .filter((ev) => ev.year >= targetYear - 10 && ev.year <= targetYear + 5)
    .sort((a, b) => a.year - b.year);
  const timelineText =
    events.length > 0
      ? events
          .map((ev) => `- Year ${ev.year}${ev.season ? ` (${ev.season})` : ''} · ${ev.title} [${ev.category}]: ${ev.text}`)
          .join('\n')
      : `(No timeline events recorded between Year ${targetYear - 10} and Year ${targetYear + 5}.)`;

  // 6. Keep last 20 messages whole; earlier messages ride in olderSummary
  const recentMessages = history.slice(-MAP_CHAT_KEEP_LAST_MESSAGES);

  const whatItSeesParts = [
    `=== 1. HOUSE RULES (SYSTEM) ===\n${MAP_CHAT_HOUSE_RULES}`,
    guideText
      ? `=== 2. WORLD GUIDE (age-guide · ${guideText.length.toLocaleString()} chars) ===\n${guideText}`
      : `=== 2. WORLD GUIDE ===\n(No age-guide page found in this world.)`,
    `=== 3. YEAR & STARTING PAGE ===\n${resolved.yearHeader}`,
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
    droppedCount,
    includedCount: keptTexts.length,
    recentMessages,
    olderSummary,
    approxTokens,
    whatItSees,
  };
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
      ...age.units.filter((u) => u.reviewStatus && u.reviewStatus !== 'canon').map((u) => `- [UNIT:${u.reviewStatus}] ${u.label}: ${u.reviewNote || u.notes || ''}`),
      ...noted.slice(0, 25).map((n) => `- [${n.category}${n.reviewStatus && n.reviewStatus !== 'canon' ? `:${n.reviewStatus}` : ''}] ${n.name}: ${n.notes!.replace(/\s+/g, ' ').slice(0, 180)}`),
    ];
    if (flagged.length > 0) {
      lines.push('\nNotable & flagged entries:\n' + flagged.slice(0, 35).join('\n'));
    }
    lines.push('');
  }

  if (world.timeline.length > 0) {
    lines.push('---\n\n# Timeline\n');
    for (const ev of [...world.timeline].sort((a, b) => a.year - b.year)) {
      lines.push(`- **Year ${ev.year}**${ev.season ? ` (${ev.season})` : ''} — **${ev.title}** [${ev.category}]: ${ev.text}`);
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

export function formatTalkAsText(talk: SavedMapTalk): string {
  const header = [
    `# ${talk.title}`,
    `Place: ${talk.placeName} (${talk.anchor[1].toFixed(3)}°N, ${talk.anchor[0].toFixed(3)}°E)`,
    `Year: ${talk.targetYear} (starting from ${talk.startingAgeName}, Year ${talk.startingYear}${talk.startingTurnLabel ? ` · ${talk.startingTurnLabel}` : ''})`,
    `Radius: ${talk.radiusKm} km`,
    `Updated: ${talk.updatedAt}`,
    '',
  ].join('\n');
  const body = talk.messages
    .map((m) => `**${m.role === 'user' ? 'Elara' : 'Map Chat'}**:\n${m.text}`)
    .join('\n\n---\n\n');
  const held =
    talk.heldProposals.length > 0
      ? `\n\n## Held Proposals (for Year ${talk.targetYear})\n` +
        talk.heldProposals.map((p) => `- ${p.summary}: ${p.note}`).join('\n')
      : '';
  return header + body + held;
}
