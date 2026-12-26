import { haversineKm } from '../utils/geo';
import { clampLonLat } from './invariants';
import type {
  AgeEra,
  AtlasCommand,
  CustomRuleCard,
  CustomTechBlueprint,
  FactionId,
  GraphEntityKind,
  LineCategory,
  LivingGrowthLaw,
  LonLat,
  ManifestRecipe,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  NodeCategory,
  PowerTech,
  ProgressionEventChoice,
  RelationType,
  ReviewStatus,
  RuleHook,
  UnitType,
  WorldProgressionEvent,
  ZoneCategory,
} from './types';
import { hashSeed, parseAiManifestRecipes, planManifestation } from './worldManifest';

export interface PinnedChatEntity {
  kind: 'unit' | 'node' | 'line' | 'zone';
  id: string;
  label: string;
}

export interface PatchFieldDiff {
  field: string;
  before: string;
  after: string;
}

export interface ChatPatchOp {
  /** Local stable key for UI selection checkboxes */
  opId: string;
  action: 'create' | 'update' | 'move' | 'delete' | 'link' | 'manifest' | 'system';
  entityKind: 'unit' | 'node' | 'line' | 'zone' | 'edge' | 'group' | 'recipe' | 'law' | 'event' | 'tech' | 'rule';
  targetId?: string;
  label: string;
  summary: string;
  diffs?: PatchFieldDiff[];
  previewCoord?: { lon: number; lat: number; pts?: LonLat[] };
  why?: string;
  warnings?: string[];
  command?: AtlasCommand;
  recipes?: ManifestRecipe[];
  rawJson: unknown;
}

export interface ParsedPatchResult {
  ops: ChatPatchOp[];
  errors: string[];
  normalizedJson: string;
}

export interface ExtractedChatPatches {
  /** Markdown with `atlas-patch` blocks stripped so prose reads cleanly above the approval card */
  displayMarkdown: string;
  ops: ChatPatchOp[];
  rawBlocks: string[];
  errors: string[];
}

export interface JsonPatchTemplate {
  id: string;
  label: string;
  description: string;
  json: string;
}

const VALID_UNIT_TYPES = new Set<UnitType>([
  'inf',
  'mech',
  'arty',
  'rocket',
  'hq',
  'garrison',
  'marine',
  'air',
  'naval',
  'tribe',
  'guerrilla',
  'pirate',
  'gang',
]);

const VALID_NODE_CATS = new Set<NodeCategory>([
  'place',
  'base',
  'fort',
  'airfield',
  'industry',
  'oil',
  'depot',
  'site',
  'crossing',
  'mine',
  'story',
  'fourthSeal',
  'housePost',
  'pin',
]);

const VALID_LINE_CATS = new Set<LineCategory>([
  'front',
  'axis',
  'supply',
  'border',
  'rail',
  'route',
  'cargo',
  'oilFlow',
  'fourthPack',
  'houseLine',
  'draftLine',
]);

const VALID_ZONE_CATS = new Set<ZoneCategory>(['tier', 'agri', 'zone', 'legion', 'fourthZone']);

const VALID_RELATIONS = new Set<RelationType>([
  'supplies',
  'commands',
  'defends',
  'produces_for',
  'allied_with',
  'contested_by',
  'garrisons',
  'controls',
  'part_of',
  'same_place',
]);

function asNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function asStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

function fmtVal(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'string') return v.length > 48 ? `${v.slice(0, 45)}…` : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.length} items]`;
  return JSON.stringify(v).slice(0, 48);
}

function computeFieldDiffs(
  beforeObj: Record<string, unknown>,
  patchObj: Record<string, unknown>
): PatchFieldDiff[] {
  const diffs: PatchFieldDiff[] = [];
  for (const [key, nextVal] of Object.entries(patchObj)) {
    if (key === 'id' || nextVal === undefined) continue;
    const prevVal = beforeObj[key];
    if (JSON.stringify(prevVal) === JSON.stringify(nextVal)) continue;
    diffs.push({
      field: key,
      before: fmtVal(prevVal),
      after: fmtVal(nextVal),
    });
  }
  return diffs;
}

function findUnit(age: AgeEra, idOrLabel: string): MilitaryUnit | undefined {
  const byId = age.units.find((u) => u.id === idOrLabel);
  if (byId) return byId;
  const low = idOrLabel.trim().toLowerCase();
  return age.units.find((u) => u.label.trim().toLowerCase() === low);
}

function findNode(age: AgeEra, idOrName: string): MapNode | undefined {
  const byId = age.nodes.find((n) => n.id === idOrName);
  if (byId) return byId;
  const low = idOrName.trim().toLowerCase();
  return age.nodes.find((n) => n.name.trim().toLowerCase() === low);
}

function findLine(age: AgeEra, idOrLabel: string): MapLine | undefined {
  const byId = age.lines.find((l) => l.id === idOrLabel);
  if (byId) return byId;
  const low = idOrLabel.trim().toLowerCase();
  return age.lines.find((l) => l.label.trim().toLowerCase() === low);
}

function findZone(age: AgeEra, idOrLabel: string): MapZone | undefined {
  const byId = age.zones.find((z) => z.id === idOrLabel);
  if (byId) return byId;
  const low = idOrLabel.trim().toLowerCase();
  return age.zones.find((z) => z.label.trim().toLowerCase() === low);
}

function sanitizePts(raw: unknown): LonLat[] {
  if (!Array.isArray(raw)) return [];
  const out: LonLat[] = [];
  for (const pt of raw) {
    if (Array.isArray(pt) && pt.length >= 2) {
      const lon = asNum(pt[0]);
      const lat = asNum(pt[1]);
      if (lon !== undefined && lat !== undefined) out.push(clampLonLat(lon, lat));
    } else if (pt && typeof pt === 'object') {
      const o = pt as Record<string, unknown>;
      const lon = asNum(o.lon ?? o.lng);
      const lat = asNum(o.lat);
      if (lon !== undefined && lat !== undefined) out.push(clampLonLat(lon, lat));
    }
  }
  return out;
}

function centroidOfPts(pts: LonLat[], fallback: LonLat): { lon: number; lat: number } {
  if (!pts.length) return { lon: fallback[0], lat: fallback[1] };
  const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return { lon, lat };
}

function buildUnitPayload(
  raw: Record<string, unknown>,
  fallbackAnchor: LonLat,
  defaultFaction: FactionId
): { payload: Omit<MilitaryUnit, 'id'>; warnings: string[] } {
  const warnings: string[] = [];
  const rawLon = asNum(raw.lon ?? raw.lng);
  const rawLat = asNum(raw.lat);
  const [lon, lat] = clampLonLat(rawLon ?? fallbackAnchor[0], rawLat ?? fallbackAnchor[1]);
  if (rawLon === undefined || rawLat === undefined) {
    warnings.push('No coordinates supplied — defaulted to current map anchor.');
  }
  const typeRaw = String(raw.type || 'inf').toLowerCase() as UnitType;
  const type: UnitType = VALID_UNIT_TYPES.has(typeRaw) ? typeRaw : 'inf';
  const side = (asStr(raw.side ?? raw.faction) || defaultFaction) as FactionId;
  const reviewRaw = asStr(raw.reviewStatus) as ReviewStatus | undefined;

  const payload: Omit<MilitaryUnit, 'id'> = {
    side,
    type,
    label: asStr(raw.label ?? raw.name) || 'New Formation',
    echelon: asStr(raw.echelon) || 'Brigade',
    strength: asStr(raw.strength) || '100%',
    lon,
    lat,
    notes: asStr(raw.notes) || '',
    affiliation: asStr(raw.affiliation),
    posture: (asStr(raw.posture) as MilitaryUnit['posture']) || undefined,
    rangeKm: asNum(raw.rangeKm ?? raw.operatingRadiusKm),
    reviewStatus: reviewRaw || 'unsure',
    reviewNote: asStr(raw.reviewNote) || 'Injected via AI Chat / JSON',
    reviewBy: 'co-author',
  };
  return { payload, warnings };
}

function buildNodePayload(
  raw: Record<string, unknown>,
  fallbackAnchor: LonLat,
  defaultFaction: FactionId
): { payload: Omit<MapNode, 'id'>; warnings: string[] } {
  const warnings: string[] = [];
  const rawLon = asNum(raw.lon ?? raw.lng);
  const rawLat = asNum(raw.lat);
  const [lon, lat] = clampLonLat(rawLon ?? fallbackAnchor[0], rawLat ?? fallbackAnchor[1]);
  if (rawLon === undefined || rawLat === undefined) {
    warnings.push('No coordinates supplied — defaulted to current map anchor.');
  }
  const catRaw = String(raw.category || 'site') as NodeCategory;
  const category: NodeCategory = VALID_NODE_CATS.has(catRaw) ? catRaw : 'site';
  const reviewRaw = asStr(raw.reviewStatus) as ReviewStatus | undefined;

  const payload: Omit<MapNode, 'id'> = {
    category,
    name: asStr(raw.name ?? raw.label) || 'New Site',
    lon,
    lat,
    faction: (asStr(raw.faction ?? raw.side) || defaultFaction) as FactionId,
    tier: asNum(raw.tier) ?? 2,
    popWeight: asNum(raw.popWeight),
    baseOutput: asNum(raw.baseOutput ?? raw.output),
    radiusKm: asNum(raw.radiusKm),
    subtype: asStr(raw.subtype),
    year: asStr(raw.year),
    notes: asStr(raw.notes) || '',
    pinned: typeof raw.pinned === 'boolean' ? raw.pinned : true,
    persistent: typeof raw.persistent === 'boolean' ? raw.persistent : true,
    reviewStatus: reviewRaw || 'unsure',
    reviewNote: asStr(raw.reviewNote) || 'Injected via AI Chat / JSON',
    reviewBy: 'co-author',
  };
  return { payload, warnings };
}

function buildUnitPatch(raw: Record<string, unknown>): Partial<Omit<MilitaryUnit, 'id'>> {
  const patch: Partial<Omit<MilitaryUnit, 'id'>> = {};
  if (raw.label !== undefined || raw.name !== undefined) {
    const s = asStr(raw.label ?? raw.name);
    if (s) patch.label = s;
  }
  if (raw.side !== undefined || raw.faction !== undefined) {
    const s = asStr(raw.side ?? raw.faction);
    if (s) patch.side = s as FactionId;
  }
  if (raw.type !== undefined) {
    const t = String(raw.type).toLowerCase() as UnitType;
    if (VALID_UNIT_TYPES.has(t)) patch.type = t;
  }
  if (raw.echelon !== undefined) patch.echelon = String(raw.echelon);
  if (raw.strength !== undefined) patch.strength = String(raw.strength);
  if (raw.notes !== undefined) patch.notes = String(raw.notes);
  if (raw.affiliation !== undefined) patch.affiliation = String(raw.affiliation);
  if (raw.posture !== undefined) patch.posture = String(raw.posture) as MilitaryUnit['posture'];
  if (raw.lon !== undefined || raw.lng !== undefined) {
    const n = asNum(raw.lon ?? raw.lng);
    if (n !== undefined) patch.lon = n;
  }
  if (raw.lat !== undefined) {
    const n = asNum(raw.lat);
    if (n !== undefined) patch.lat = n;
  }
  if (raw.rangeKm !== undefined || raw.operatingRadiusKm !== undefined) {
    const n = asNum(raw.rangeKm ?? raw.operatingRadiusKm);
    if (n !== undefined) patch.rangeKm = n;
  }
  if (raw.reviewStatus !== undefined) patch.reviewStatus = String(raw.reviewStatus) as ReviewStatus;
  if (raw.reviewNote !== undefined) patch.reviewNote = String(raw.reviewNote);
  return patch;
}

function buildNodePatch(raw: Record<string, unknown>): Partial<Omit<MapNode, 'id'>> {
  const patch: Partial<Omit<MapNode, 'id'>> = {};
  if (raw.name !== undefined || raw.label !== undefined) {
    const s = asStr(raw.name ?? raw.label);
    if (s) patch.name = s;
  }
  if (raw.category !== undefined) {
    const c = String(raw.category) as NodeCategory;
    if (VALID_NODE_CATS.has(c)) patch.category = c;
  }
  if (raw.faction !== undefined || raw.side !== undefined) {
    const s = asStr(raw.faction ?? raw.side);
    if (s) patch.faction = s as FactionId;
  }
  if (raw.tier !== undefined) {
    const n = asNum(raw.tier);
    if (n !== undefined) patch.tier = n;
  }
  if (raw.popWeight !== undefined) {
    const n = asNum(raw.popWeight);
    if (n !== undefined) patch.popWeight = n;
  }
  if (raw.baseOutput !== undefined || raw.output !== undefined) {
    const n = asNum(raw.baseOutput ?? raw.output);
    if (n !== undefined) patch.baseOutput = n;
  }
  if (raw.radiusKm !== undefined) {
    const n = asNum(raw.radiusKm);
    if (n !== undefined) patch.radiusKm = n;
  }
  if (raw.subtype !== undefined) patch.subtype = String(raw.subtype);
  if (raw.year !== undefined) patch.year = String(raw.year);
  if (raw.notes !== undefined) patch.notes = String(raw.notes);
  if (raw.lon !== undefined || raw.lng !== undefined) {
    const n = asNum(raw.lon ?? raw.lng);
    if (n !== undefined) patch.lon = n;
  }
  if (raw.lat !== undefined) {
    const n = asNum(raw.lat);
    if (n !== undefined) patch.lat = n;
  }
  if (typeof raw.pinned === 'boolean') patch.pinned = raw.pinned;
  if (typeof raw.persistent === 'boolean') patch.persistent = raw.persistent;
  if (raw.reviewStatus !== undefined) patch.reviewStatus = String(raw.reviewStatus) as ReviewStatus;
  if (raw.reviewNote !== undefined) patch.reviewNote = String(raw.reviewNote);
  return patch;
}

function normalizeSingleItem(
  item: unknown,
  idx: number,
  age: AgeEra,
  fallbackAnchor: LonLat,
  defaultFaction: FactionId
): { op?: ChatPatchOp; error?: string } {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return { error: `Item #${idx + 1} is not a JSON object.` };
  }
  const obj = item as Record<string, unknown>;
  const opId = `op-${idx}-${Date.now().toString(36)}`;

  // 1. Living World Recipe (coordinate-free terrain siting!)
  if (obj.recipe && typeof obj.recipe === 'object') {
    const recipes = parseAiManifestRecipes(JSON.stringify([obj.recipe]));
    if (!recipes.length) return { error: `Item #${idx + 1}: invalid ManifestRecipe.` };
    const plan = planManifestation(age, defaultFaction, recipes, hashSeed(124, idx, recipes[0].label));
    const first = plan.items[0];
    return {
      op: {
        opId,
        action: 'manifest',
        entityKind: 'recipe',
        label: first ? first.label : recipes[0].label,
        summary: first
          ? `Terrain-site ${recipes[0].label} → ${first.label}`
          : `Terrain-site ${recipes[0].label} (no open slot found)`,
        why: first?.why,
        previewCoord: first ? { lon: first.lon, lat: first.lat, pts: first.pts } : undefined,
        warnings: first ? undefined : ['Terrain engine found no clear site in this realm.'],
        recipes,
        rawJson: obj,
      },
    };
  }
  if (obj.siting && typeof obj.siting === 'object' && obj.entity) {
    const flat = {
      ...obj,
      ...(obj.siting as Record<string, unknown>),
    };
    const recipes = parseAiManifestRecipes(JSON.stringify([flat]));
    if (recipes.length) {
      const plan = planManifestation(age, defaultFaction, recipes, hashSeed(124, idx, recipes[0].label));
      const first = plan.items[0];
      return {
        op: {
          opId,
          action: 'manifest',
          entityKind: 'recipe',
          label: first ? first.label : recipes[0].label,
          summary: first ? `Terrain-site ${first.label}` : `Terrain-site ${recipes[0].label}`,
          why: first?.why,
          previewCoord: first ? { lon: first.lon, lat: first.lat, pts: first.pts } : undefined,
          recipes,
          rawJson: obj,
        },
      };
    }
  }

  // 2. Explicit AtlasCommand (`{ type: '...', payload: { ... } }`)
  const cmdType = typeof obj.type === 'string' ? obj.type.toUpperCase() : '';
  const payloadObj =
    obj.payload && typeof obj.payload === 'object' ? (obj.payload as Record<string, unknown>) : null;

  if (cmdType === 'PLACE_UNIT' && payloadObj) {
    const { payload, warnings } = buildUnitPayload(payloadObj, fallbackAnchor, defaultFaction);
    return {
      op: {
        opId,
        action: 'create',
        entityKind: 'unit',
        label: payload.label,
        summary: `Create ${payload.side} ${payload.type.toUpperCase()} "${payload.label}" (${payload.echelon})`,
        previewCoord: { lon: payload.lon, lat: payload.lat },
        warnings: warnings.length ? warnings : undefined,
        command: { type: 'PLACE_UNIT', payload },
        rawJson: obj,
      },
    };
  }

  if ((cmdType === 'UPDATE_UNIT' || cmdType === 'MOVE_UNIT') && payloadObj) {
    const rawId = asStr(payloadObj.id ?? payloadObj.targetId ?? payloadObj.label);
    if (!rawId) return { error: `Item #${idx + 1} (${cmdType}): missing target unit id.` };
    const existing = findUnit(age, rawId);
    const targetId = existing?.id || rawId;
    const warnings: string[] = [];
    if (!existing) warnings.push(`Unit "${rawId}" was not found in the active age.`);

    if (cmdType === 'MOVE_UNIT') {
      const lon = asNum(payloadObj.lon ?? payloadObj.lng);
      const lat = asNum(payloadObj.lat);
      if (lon === undefined || lat === undefined) {
        return { error: `Item #${idx + 1} (MOVE_UNIT): missing lon/lat.` };
      }
      const [clon, clat] = clampLonLat(lon, lat);
      const distKm = existing ? Math.round(haversineKm([existing.lon, existing.lat], [clon, clat])) : null;
      return {
        op: {
          opId,
          action: 'move',
          entityKind: 'unit',
          targetId,
          label: existing?.label || rawId,
          summary: `Move unit "${existing?.label || rawId}"${distKm !== null ? ` (${distKm} km)` : ''}`,
          diffs: existing
            ? [
                {
                  field: 'position',
                  before: `${existing.lat.toFixed(2)}°N, ${existing.lon.toFixed(2)}°E`,
                  after: `${clat.toFixed(2)}°N, ${clon.toFixed(2)}°E`,
                },
              ]
            : undefined,
          previewCoord: { lon: clon, lat: clat },
          warnings: warnings.length ? warnings : undefined,
          command: { type: 'MOVE_UNIT', payload: { id: targetId, lon: clon, lat: clat } },
          rawJson: obj,
        },
      };
    }

    const patchSrc =
      payloadObj.patch && typeof payloadObj.patch === 'object'
        ? (payloadObj.patch as Record<string, unknown>)
        : payloadObj;
    const patch = buildUnitPatch(patchSrc);
    const diffs = existing
      ? computeFieldDiffs(existing as unknown as Record<string, unknown>, patch as Record<string, unknown>)
      : Object.entries(patch).map(([field, val]) => ({ field, before: '?', after: fmtVal(val) }));
    const nextLon = patch.lon ?? existing?.lon ?? fallbackAnchor[0];
    const nextLat = patch.lat ?? existing?.lat ?? fallbackAnchor[1];
    return {
      op: {
        opId,
        action: 'update',
        entityKind: 'unit',
        targetId,
        label: existing?.label || patch.label || rawId,
        summary: `Update unit "${existing?.label || rawId}" (${diffs.length} field${diffs.length === 1 ? '' : 's'})`,
        diffs,
        previewCoord: { lon: nextLon, lat: nextLat },
        warnings: warnings.length ? warnings : undefined,
        command: { type: 'UPDATE_UNIT', payload: { id: targetId, patch } },
        rawJson: obj,
      },
    };
  }

  if (cmdType === 'PLACE_NODE' && payloadObj) {
    const { payload, warnings } = buildNodePayload(payloadObj, fallbackAnchor, defaultFaction);
    return {
      op: {
        opId,
        action: 'create',
        entityKind: 'node',
        label: payload.name,
        summary: `Create ${payload.category} "${payload.name}" (${payload.faction || defaultFaction})`,
        previewCoord: { lon: payload.lon, lat: payload.lat },
        warnings: warnings.length ? warnings : undefined,
        command: { type: 'PLACE_NODE', payload },
        rawJson: obj,
      },
    };
  }

  if ((cmdType === 'UPDATE_NODE' || cmdType === 'MOVE_NODE') && payloadObj) {
    const rawId = asStr(payloadObj.id ?? payloadObj.targetId ?? payloadObj.name);
    if (!rawId) return { error: `Item #${idx + 1} (${cmdType}): missing target node id.` };
    const existing = findNode(age, rawId);
    const targetId = existing?.id || rawId;
    const warnings: string[] = [];
    if (!existing) warnings.push(`Node "${rawId}" was not found in the active age.`);

    if (cmdType === 'MOVE_NODE') {
      const lon = asNum(payloadObj.lon ?? payloadObj.lng);
      const lat = asNum(payloadObj.lat);
      if (lon === undefined || lat === undefined) {
        return { error: `Item #${idx + 1} (MOVE_NODE): missing lon/lat.` };
      }
      const [clon, clat] = clampLonLat(lon, lat);
      const distKm = existing ? Math.round(haversineKm([existing.lon, existing.lat], [clon, clat])) : null;
      return {
        op: {
          opId,
          action: 'move',
          entityKind: 'node',
          targetId,
          label: existing?.name || rawId,
          summary: `Move node "${existing?.name || rawId}"${distKm !== null ? ` (${distKm} km)` : ''}`,
          diffs: existing
            ? [
                {
                  field: 'position',
                  before: `${existing.lat.toFixed(2)}°N, ${existing.lon.toFixed(2)}°E`,
                  after: `${clat.toFixed(2)}°N, ${clon.toFixed(2)}°E`,
                },
              ]
            : undefined,
          previewCoord: { lon: clon, lat: clat },
          warnings: warnings.length ? warnings : undefined,
          command: { type: 'MOVE_NODE', payload: { id: targetId, lon: clon, lat: clat } },
          rawJson: obj,
        },
      };
    }

    const patchSrc =
      payloadObj.patch && typeof payloadObj.patch === 'object'
        ? (payloadObj.patch as Record<string, unknown>)
        : payloadObj;
    const patch = buildNodePatch(patchSrc);
    const diffs = existing
      ? computeFieldDiffs(existing as unknown as Record<string, unknown>, patch as Record<string, unknown>)
      : Object.entries(patch).map(([field, val]) => ({ field, before: '?', after: fmtVal(val) }));
    const nextLon = patch.lon ?? existing?.lon ?? fallbackAnchor[0];
    const nextLat = patch.lat ?? existing?.lat ?? fallbackAnchor[1];
    return {
      op: {
        opId,
        action: 'update',
        entityKind: 'node',
        targetId,
        label: existing?.name || patch.name || rawId,
        summary: `Update node "${existing?.name || rawId}" (${diffs.length} field${diffs.length === 1 ? '' : 's'})`,
        diffs,
        previewCoord: { lon: nextLon, lat: nextLat },
        warnings: warnings.length ? warnings : undefined,
        command: { type: 'UPDATE_NODE', payload: { id: targetId, patch } },
        rawJson: obj,
      },
    };
  }

  if (cmdType === 'ADD_LINE' && payloadObj) {
    const pts = sanitizePts(payloadObj.pts);
    if (pts.length < 2) return { error: `Item #${idx + 1} (ADD_LINE): needs at least 2 [lon, lat] points.` };
    const catRaw = String(payloadObj.category || 'route') as LineCategory;
    const category: LineCategory = VALID_LINE_CATS.has(catRaw) ? catRaw : 'route';
    const label = asStr(payloadObj.label ?? payloadObj.name) || 'New Corridor';
    const payload: Omit<MapLine, 'id'> = {
      category,
      label,
      pts,
      side: (asStr(payloadObj.side ?? payloadObj.faction) || defaultFaction) as FactionId,
      notes: asStr(payloadObj.notes) || '',
      reviewStatus: (asStr(payloadObj.reviewStatus) as ReviewStatus) || 'unsure',
      reviewNote: asStr(payloadObj.reviewNote) || 'Injected via AI Chat / JSON',
      reviewBy: 'co-author',
    };
    const c = centroidOfPts(pts, fallbackAnchor);
    return {
      op: {
        opId,
        action: 'create',
        entityKind: 'line',
        label,
        summary: `Draw ${category} "${label}" (${pts.length} pts)`,
        previewCoord: { lon: c.lon, lat: c.lat, pts },
        command: { type: 'ADD_LINE', payload },
        rawJson: obj,
      },
    };
  }

  if (cmdType === 'UPDATE_LINE' && payloadObj) {
    const rawId = asStr(payloadObj.id ?? payloadObj.label);
    if (!rawId) return { error: `Item #${idx + 1} (UPDATE_LINE): missing target line id.` };
    const existing = findLine(age, rawId);
    const targetId = existing?.id || rawId;
    const patchSrc =
      payloadObj.patch && typeof payloadObj.patch === 'object'
        ? (payloadObj.patch as Record<string, unknown>)
        : payloadObj;
    const patch: Partial<Omit<MapLine, 'id'>> = {};
    if (patchSrc.label !== undefined) patch.label = String(patchSrc.label);
    if (patchSrc.notes !== undefined) patch.notes = String(patchSrc.notes);
    if (patchSrc.side !== undefined || patchSrc.faction !== undefined) {
      patch.side = String(patchSrc.side ?? patchSrc.faction) as FactionId;
    }
    if (patchSrc.pts !== undefined) {
      const pts = sanitizePts(patchSrc.pts);
      if (pts.length >= 2) patch.pts = pts;
    }
    const pts = patch.pts || existing?.pts || [];
    const c = centroidOfPts(pts, fallbackAnchor);
    return {
      op: {
        opId,
        action: 'update',
        entityKind: 'line',
        targetId,
        label: existing?.label || patch.label || rawId,
        summary: `Update line "${existing?.label || rawId}"`,
        diffs: existing
          ? computeFieldDiffs(existing as unknown as Record<string, unknown>, patch as Record<string, unknown>)
          : undefined,
        previewCoord: { lon: c.lon, lat: c.lat, pts: pts.length >= 2 ? pts : undefined },
        warnings: existing ? undefined : [`Line "${rawId}" was not found in the active age.`],
        command: { type: 'UPDATE_LINE', payload: { id: targetId, patch } },
        rawJson: obj,
      },
    };
  }

  if (cmdType === 'ADD_ZONE' && payloadObj) {
    const pts = sanitizePts(payloadObj.pts);
    if (pts.length < 3) return { error: `Item #${idx + 1} (ADD_ZONE): needs at least 3 [lon, lat] polygon points.` };
    const catRaw = String(payloadObj.category || 'zone') as ZoneCategory;
    const category: ZoneCategory = VALID_ZONE_CATS.has(catRaw) ? catRaw : 'zone';
    const label = asStr(payloadObj.label ?? payloadObj.name) || 'New Zone';
    const payload: Omit<MapZone, 'id'> = {
      category,
      label,
      pts,
      side: (asStr(payloadObj.side ?? payloadObj.faction) || defaultFaction) as FactionId,
      notes: asStr(payloadObj.notes) || '',
      reviewStatus: (asStr(payloadObj.reviewStatus) as ReviewStatus) || 'unsure',
      reviewNote: asStr(payloadObj.reviewNote) || 'Injected via AI Chat / JSON',
      reviewBy: 'co-author',
    };
    const c = centroidOfPts(pts, fallbackAnchor);
    return {
      op: {
        opId,
        action: 'create',
        entityKind: 'zone',
        label,
        summary: `Draw ${category} zone "${label}"`,
        previewCoord: { lon: c.lon, lat: c.lat, pts },
        command: { type: 'ADD_ZONE', payload },
        rawJson: obj,
      },
    };
  }

  if (cmdType === 'ADD_EDGE' && payloadObj) {
    const fromId = asStr(payloadObj.fromId);
    const toId = asStr(payloadObj.toId);
    if (!fromId || !toId) return { error: `Item #${idx + 1} (ADD_EDGE): missing fromId or toId.` };
    const relRaw = String(payloadObj.relation || 'defends') as RelationType;
    const relation: RelationType = VALID_RELATIONS.has(relRaw) ? relRaw : 'defends';
    const parseGraphKind = (raw: string | undefined, fallbackId: string): GraphEntityKind => {
      if (raw === 'unit' || raw === 'node' || raw === 'group' || raw === 'zone') return raw;
      return findUnit(age, fallbackId) ? 'unit' : 'node';
    };
    const fromKind = parseGraphKind(asStr(payloadObj.fromKind), fromId);
    const toKind = parseGraphKind(asStr(payloadObj.toKind), toId);
    const resolvedFrom = (fromKind === 'unit' ? findUnit(age, fromId)?.id : findNode(age, fromId)?.id) || fromId;
    const resolvedTo = (toKind === 'unit' ? findUnit(age, toId)?.id : findNode(age, toId)?.id) || toId;
    return {
      op: {
        opId,
        action: 'link',
        entityKind: 'edge',
        label: `${resolvedFrom} → ${resolvedTo}`,
        summary: `Link ${resolvedFrom} —(${relation})→ ${resolvedTo}`,
        command: {
          type: 'ADD_EDGE',
          payload: {
            fromKind,
            fromId: resolvedFrom,
            toKind,
            toId: resolvedTo,
            relation,
            label: asStr(payloadObj.label),
            notes: asStr(payloadObj.notes),
          },
        },
        rawJson: obj,
      },
    };
  }

  if (cmdType === 'DELETE_ENTITY' && payloadObj) {
    const rawId = asStr(payloadObj.id);
    if (!rawId) return { error: `Item #${idx + 1} (DELETE_ENTITY): missing id.` };
    const kindRaw = asStr(payloadObj.kind) as 'unit' | 'node' | 'line' | 'zone' | undefined;
    const u = kindRaw === 'unit' || !kindRaw ? findUnit(age, rawId) : undefined;
    const n = kindRaw === 'node' || (!kindRaw && !u) ? findNode(age, rawId) : undefined;
    const l = kindRaw === 'line' || (!kindRaw && !u && !n) ? findLine(age, rawId) : undefined;
    const z = kindRaw === 'zone' || (!kindRaw && !u && !n && !l) ? findZone(age, rawId) : undefined;
    const kind = kindRaw || (u ? 'unit' : n ? 'node' : l ? 'line' : z ? 'zone' : 'node');
    const targetId = u?.id || n?.id || l?.id || z?.id || rawId;
    const label = u?.label || n?.name || l?.label || z?.label || rawId;
    const coord = u
      ? { lon: u.lon, lat: u.lat }
      : n
        ? { lon: n.lon, lat: n.lat }
        : l
          ? centroidOfPts(l.pts, fallbackAnchor)
          : z
            ? centroidOfPts(z.pts || (z.center ? [z.center] : []), fallbackAnchor)
            : undefined;
    return {
      op: {
        opId,
        action: 'delete',
        entityKind: kind,
        targetId,
        label,
        summary: `Remove ${kind} "${label}"`,
        previewCoord: coord,
        warnings: u || n || l || z ? undefined : [`${kind} "${rawId}" was not found in active age.`],
        command: { type: 'DELETE_ENTITY', payload: { kind, id: targetId } },
        rawJson: obj,
      },
    };
  }

  // 2b. World-System Authoring Commands (Living Growth Law, Progression Dilemma, Tech Blueprint, Wargame IF-THEN Rule)
  const lawSrc =
    cmdType === 'ADD_GROWTH_LAW' && payloadObj
      ? payloadObj
      : obj.growthLaw && typeof obj.growthLaw === 'object'
        ? (obj.growthLaw as Record<string, unknown>)
        : null;
  if (lawSrc) {
    const label = asStr(lawSrc.label) || 'Custom Growth Law';
    const rawRecipe = lawSrc.recipe && typeof lawSrc.recipe === 'object' ? (lawSrc.recipe as Record<string, unknown>) : null;
    const flatRecipe = rawRecipe
      ? {
          ...rawRecipe,
          ...((rawRecipe.siting && typeof rawRecipe.siting === 'object'
            ? (rawRecipe.siting as Record<string, unknown>)
            : {}) as Record<string, unknown>),
        }
      : { label, entity: 'node', nodeCategory: 'site', count: 1, anchor: 'friendly_node' };
    const parsedRec = parseAiManifestRecipes(JSON.stringify([flatRecipe]))[0];
    const law: LivingGrowthLaw = {
      id: asStr(lawSrc.id) || `law-ai-${Date.now().toString(36)}-${idx}`,
      label,
      description: asStr(lawSrc.description) || `Seasonal growth law authored in chat: ${label}.`,
      weight: Math.max(1, Math.min(5, Math.round(asNum(lawSrc.weight) ?? 2))),
      enabled: typeof lawSrc.enabled === 'boolean' ? lawSrc.enabled : true,
      condition:
        lawSrc.condition && typeof lawSrc.condition === 'object'
          ? (lawSrc.condition as LivingGrowthLaw['condition'])
          : { kind: 'all', items: [] },
      recipe: parsedRec,
    };
    return {
      op: {
        opId,
        action: 'system',
        entityKind: 'law',
        targetId: law.id,
        label: law.label,
        summary: `Install Living Growth Law "${law.label}" (weight ${law.weight} · +${law.recipe.count} ${law.recipe.label})`,
        command: { type: 'ADD_GROWTH_LAW', payload: law },
        rawJson: obj,
      },
    };
  }

  const eventSrc =
    cmdType === 'ADD_PROGRESSION_EVENT' && payloadObj
      ? payloadObj
      : obj.progressionEvent && typeof obj.progressionEvent === 'object'
        ? (obj.progressionEvent as Record<string, unknown>)
        : null;
  if (eventSrc) {
    const title = asStr(eventSrc.title) || 'New World Dilemma';
    const rawCat = asStr(eventSrc.category);
    const category: WorldProgressionEvent['category'] =
      rawCat === 'tech' || rawCat === 'political' || rawCat === 'economic' || rawCat === 'military' || rawCat === 'lore'
        ? rawCat
        : 'political';
    const rawChoices = Array.isArray(eventSrc.choices) ? eventSrc.choices : [];
    const choices: ProgressionEventChoice[] =
      rawChoices.length > 0
        ? rawChoices.slice(0, 4).map((c, ci) => {
            const co = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
            const manifest = Array.isArray(co.manifest)
              ? parseAiManifestRecipes(
                  JSON.stringify(
                    co.manifest.map((mr) => {
                      const m = (mr && typeof mr === 'object' ? mr : {}) as Record<string, unknown>;
                      return {
                        ...m,
                        ...((m.siting && typeof m.siting === 'object' ? m.siting : {}) as Record<string, unknown>),
                      };
                    })
                  )
                )
              : undefined;
            return {
              id: asStr(co.id) || `ch-ai-${Date.now().toString(36)}-${ci}`,
              label: asStr(co.label) || `Option ${ci + 1}`,
              description: asStr(co.description) || 'Shape how the realm responds.',
              varUpdates:
                co.varUpdates && typeof co.varUpdates === 'object'
                  ? (co.varUpdates as Record<string, number | string | boolean>)
                  : undefined,
              timelineTitle: asStr(co.timelineTitle),
              timelineText: asStr(co.timelineText),
              memoryNote: asStr(co.memoryNote),
              manifest: manifest && manifest.length ? manifest : undefined,
            };
          })
        : [
            {
              id: `ch-ai-${Date.now().toString(36)}-a`,
              label: 'Commit Resources & Expand',
              description: 'Invest immediately and manifest works on the map.',
            },
            {
              id: `ch-ai-${Date.now().toString(36)}-b`,
              label: 'Hold Reserves & Consolidate',
              description: 'Conserve strength for later seasons.',
            },
          ];
    const ev: WorldProgressionEvent = {
      id: asStr(eventSrc.id) || `ev-ai-${Date.now().toString(36)}-${idx}`,
      title,
      category,
      summary: asStr(eventSrc.summary) || 'A reactive milestone authored from your worldbuilding session.',
      trigger:
        eventSrc.trigger && typeof eventSrc.trigger === 'object'
          ? (eventSrc.trigger as WorldProgressionEvent['trigger'])
          : { kind: 'all', items: [] },
      choices,
      custom: true,
    };
    return {
      op: {
        opId,
        action: 'system',
        entityKind: 'event',
        targetId: ev.id,
        label: ev.title,
        summary: `Author ${ev.category} dilemma "${ev.title}" (${ev.choices.length} choices)`,
        command: { type: 'ADD_PROGRESSION_EVENT', payload: ev },
        rawJson: obj,
      },
    };
  }

  const techSrc =
    cmdType === 'ADD_CUSTOM_TECH' && payloadObj
      ? payloadObj
      : obj.customTech && typeof obj.customTech === 'object'
        ? (obj.customTech as Record<string, unknown>)
        : null;
  if (techSrc) {
    const name = asStr(techSrc.name) || 'Custom Doctrine Blueprint';
    const rawBranch = asStr(techSrc.branch);
    const branch: keyof PowerTech =
      rawBranch === 'signals' ||
      rawBranch === 'air' ||
      rawBranch === 'naval' ||
      rawBranch === 'armour' ||
      rawBranch === 'engines' ||
      rawBranch === 'chemistry'
        ? rawBranch
        : 'signals';
    const tierNum = Math.max(1, Math.min(3, Math.round(asNum(techSrc.tier) ?? 2))) as 1 | 2 | 3;
    const tech: CustomTechBlueprint = {
      id: asStr(techSrc.id) || `tech-ai-${Date.now().toString(36)}-${idx}`,
      branch,
      tier: tierNum,
      name,
      short: asStr(techSrc.short) || name.slice(0, 18),
      eraHint: asStr(techSrc.eraHint) || 'Year 124+',
      prereqIds: Array.isArray(techSrc.prereqIds) ? techSrc.prereqIds.map(String) : [],
      minBranchLevel: Math.max(1, Math.min(10, Math.round(asNum(techSrc.minBranchLevel) ?? 4))),
      researchCost: Math.max(20, Math.min(400, Math.round(asNum(techSrc.researchCost) ?? 90))),
      summary: asStr(techSrc.summary) || 'Custom doctrine blueprint authored via AI Chat.',
      conceptualPremise: asStr(techSrc.conceptualPremise),
      effectLabels: Array.isArray(techSrc.effectLabels)
        ? techSrc.effectLabels.map(String)
        : ['+10% operational readiness'],
      modifiers:
        techSrc.modifiers && typeof techSrc.modifiers === 'object'
          ? (techSrc.modifiers as Record<string, number>)
          : { supplyReachMul: 1.08 },
      requirements: Array.isArray(techSrc.requirements)
        ? (techSrc.requirements as CustomTechBlueprint['requirements'])
        : [],
      custom: true,
    };
    return {
      op: {
        opId,
        action: 'system',
        entityKind: 'tech',
        targetId: tech.id,
        label: tech.name,
        summary: `Author Tier ${tech.tier} ${tech.branch} tech "${tech.name}" (cost ${tech.researchCost})`,
        command: { type: 'ADD_CUSTOM_TECH', payload: tech },
        rawJson: obj,
      },
    };
  }

  const ruleSrc =
    cmdType === 'ADD_CUSTOM_RULE' && payloadObj
      ? payloadObj
      : obj.customRule && typeof obj.customRule === 'object'
        ? (obj.customRule as Record<string, unknown>)
        : null;
  if (ruleSrc) {
    const name = asStr(ruleSrc.name) || 'Custom Wargame Rule';
    const rawHook = asStr(ruleSrc.hook);
    const validHooks: RuleHook[] = [
      'combat_attack',
      'combat_defense',
      'move_range',
      'supply_reach',
      'research_speed',
      'turn_start',
    ];
    const hook: RuleHook = validHooks.includes(rawHook as RuleHook) ? (rawHook as RuleHook) : 'combat_defense';
    const rawEff = asStr(ruleSrc.effectKind);
    const effectKind: CustomRuleCard['effectKind'] =
      rawEff === 'mul' ||
      rawEff === 'add' ||
      rawEff === 'morale_delta' ||
      rawEff === 'strength_delta' ||
      rawEff === 'vp_delta' ||
      rawEff === 'log'
        ? rawEff
        : 'mul';
    const rule: CustomRuleCard = {
      id: asStr(ruleSrc.id) || `rule-ai-${Date.now().toString(36)}-${idx}`,
      name,
      enabled: typeof ruleSrc.enabled === 'boolean' ? ruleSrc.enabled : true,
      hook,
      priority: Math.round(asNum(ruleSrc.priority) ?? 50),
      condition:
        ruleSrc.condition && typeof ruleSrc.condition === 'object'
          ? (ruleSrc.condition as CustomRuleCard['condition'])
          : { kind: 'all', items: [] },
      effectKind,
      effectValue: asNum(ruleSrc.effectValue) ?? (effectKind === 'mul' ? 1.15 : 5),
      logMessage: asStr(ruleSrc.logMessage) || `Custom rule "${name}" triggered`,
      description: asStr(ruleSrc.description) || 'Authored via AI Chat.',
    };
    return {
      op: {
        opId,
        action: 'system',
        entityKind: 'rule',
        targetId: rule.id,
        label: rule.name,
        summary: `Install IF-THEN Rule "${rule.name}" on ${rule.hook} (${rule.effectKind} ${rule.effectValue})`,
        command: { type: 'ADD_CUSTOM_RULE', payload: rule },
        rawJson: obj,
      },
    };
  }

  // 3. Forgiving shorthand (`{ op?, entity?, id?, ...entityFields }`)
  const opHint = asStr(obj.op ?? obj.action)?.toLowerCase();
  const entHint = asStr(obj.entity ?? obj.kind)?.toLowerCase();
  const explicitId = asStr(obj.id);

  // Shorthand delete
  if (opHint === 'delete' || opHint === 'remove') {
    if (!explicitId) return { error: `Item #${idx + 1}: delete requires an "id".` };
    return normalizeSingleItem(
      { type: 'DELETE_ENTITY', payload: { kind: entHint, id: explicitId } },
      idx,
      age,
      fallbackAnchor,
      defaultFaction
    );
  }

  // Detect entity type from explicit hint or raw fields
  const looksLikeLine =
    entHint === 'line' ||
    entHint === 'corridor' ||
    (Array.isArray(obj.pts) && VALID_LINE_CATS.has(String(obj.category || '') as LineCategory));
  const looksLikeZone =
    entHint === 'zone' ||
    (Array.isArray(obj.pts) && VALID_ZONE_CATS.has(String(obj.category || '') as ZoneCategory));
  const looksLikeUnit =
    entHint === 'unit' ||
    (typeof obj.type === 'string' && VALID_UNIT_TYPES.has(obj.type.toLowerCase() as UnitType)) ||
    obj.echelon !== undefined ||
    obj.strength !== undefined ||
    (explicitId ? Boolean(findUnit(age, explicitId)) : false);
  const looksLikeNode =
    entHint === 'node' ||
    (typeof obj.category === 'string' && VALID_NODE_CATS.has(obj.category as NodeCategory)) ||
    obj.popWeight !== undefined ||
    obj.output !== undefined ||
    (explicitId ? Boolean(findNode(age, explicitId)) : false) ||
    typeof obj.name === 'string';

  if (looksLikeLine) {
    const existing = explicitId ? findLine(age, explicitId) : undefined;
    if (existing || opHint === 'update') {
      return normalizeSingleItem(
        { type: 'UPDATE_LINE', payload: { id: explicitId || obj.label, patch: obj } },
        idx,
        age,
        fallbackAnchor,
        defaultFaction
      );
    }
    return normalizeSingleItem(
      { type: 'ADD_LINE', payload: obj },
      idx,
      age,
      fallbackAnchor,
      defaultFaction
    );
  }

  if (looksLikeZone) {
    return normalizeSingleItem(
      { type: 'ADD_ZONE', payload: obj },
      idx,
      age,
      fallbackAnchor,
      defaultFaction
    );
  }

  if (looksLikeUnit) {
    const existing = explicitId ? findUnit(age, explicitId) : undefined;
    if (existing || opHint === 'update') {
      return normalizeSingleItem(
        { type: 'UPDATE_UNIT', payload: { id: explicitId || obj.label, patch: obj } },
        idx,
        age,
        fallbackAnchor,
        defaultFaction
      );
    }
    return normalizeSingleItem(
      { type: 'PLACE_UNIT', payload: obj },
      idx,
      age,
      fallbackAnchor,
      defaultFaction
    );
  }

  if (looksLikeNode) {
    const existing = explicitId ? findNode(age, explicitId) : undefined;
    if (existing || opHint === 'update') {
      return normalizeSingleItem(
        { type: 'UPDATE_NODE', payload: { id: explicitId || obj.name, patch: obj } },
        idx,
        age,
        fallbackAnchor,
        defaultFaction
      );
    }
    return normalizeSingleItem(
      { type: 'PLACE_NODE', payload: obj },
      idx,
      age,
      fallbackAnchor,
      defaultFaction
    );
  }

  return {
    error: `Item #${idx + 1}: could not recognize as a unit, node, line, zone, AtlasCommand, or ManifestRecipe.`,
  };
}

/**
 * Parse flexible JSON (single entity, entity array, AtlasCommand, or bundle `{ units, nodes, operations }`)
 * into validated, diffed `ChatPatchOp[]` ready for map ghost preview & user approval.
 */
export function parseFlexiblePatchJson(
  input: string,
  age: AgeEra,
  fallbackAnchor: LonLat,
  defaultFaction: FactionId = 'compact'
): ParsedPatchResult {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    return { ops: [], errors: [], normalizedJson: '' };
  }

  // Allow users to paste markdown-fenced JSON directly into the injector
  const fenceMatch = trimmed.match(/^```(?:atlas-patch|json)?\s*([\s\S]*?)```$/i);
  const rawText = fenceMatch ? fenceMatch[1].trim() : trimmed;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ops: [],
      errors: [err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.'],
      normalizedJson: '',
    };
  }

  const rawItems: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawItems.push(...parsed);
  } else if (parsed && typeof parsed === 'object') {
    const root = parsed as Record<string, unknown>;
    const list = root.operations ?? root.commands ?? root.patch ?? root.ops;
    if (Array.isArray(list)) {
      rawItems.push(...list);
    } else if (
      Array.isArray(root.units) ||
      Array.isArray(root.nodes) ||
      Array.isArray(root.lines) ||
      Array.isArray(root.zones)
    ) {
      if (Array.isArray(root.units)) {
        for (const u of root.units) rawItems.push({ entity: 'unit', ...(u as Record<string, unknown>) });
      }
      if (Array.isArray(root.nodes)) {
        for (const n of root.nodes) rawItems.push({ entity: 'node', ...(n as Record<string, unknown>) });
      }
      if (Array.isArray(root.lines)) {
        for (const l of root.lines) rawItems.push({ entity: 'line', ...(l as Record<string, unknown>) });
      }
      if (Array.isArray(root.zones)) {
        for (const z of root.zones) rawItems.push({ entity: 'zone', ...(z as Record<string, unknown>) });
      }
    } else {
      rawItems.push(root);
    }
  } else {
    return { ops: [], errors: ['Top-level JSON must be an object or array.'], normalizedJson: '' };
  }

  const ops: ChatPatchOp[] = [];
  const errors: string[] = [];
  rawItems.slice(0, 40).forEach((item, idx) => {
    const res = normalizeSingleItem(item, idx, age, fallbackAnchor, defaultFaction);
    if (res.op) ops.push(res.op);
    if (res.error) errors.push(res.error);
  });

  const normalizedCommands = ops.map((o) => o.command || (o.recipes ? { recipe: o.recipes[0] } : o.rawJson));
  return {
    ops,
    errors,
    normalizedJson: normalizedCommands.length ? JSON.stringify(normalizedCommands, null, 2) : '',
  };
}

/**
 * Extract approval-gated `atlas-patch` (or valid map-entity `json`) fenced blocks from an AI message.
 */
export function extractPatchBlocksFromMarkdown(
  text: string,
  age: AgeEra,
  fallbackAnchor: LonLat,
  defaultFaction: FactionId = 'compact'
): ExtractedChatPatches {
  if (!text) return { displayMarkdown: '', ops: [], rawBlocks: [], errors: [] };

  const fenceRe = /```(atlas-patch|json)\s*\n([\s\S]*?)```/gi;
  const ops: ChatPatchOp[] = [];
  const rawBlocks: string[] = [];
  const errors: string[] = [];
  const stripSpans: Array<[number, number]> = [];

  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(text)) !== null) {
    const lang = match[1].toLowerCase();
    const body = match[2].trim();
    const parsed = parseFlexiblePatchJson(body, age, fallbackAnchor, defaultFaction);
    if (parsed.ops.length > 0) {
      ops.push(...parsed.ops.map((o, i) => ({ ...o, opId: `${o.opId}-b${rawBlocks.length}-${i}` })));
      rawBlocks.push(body);
      if (lang === 'atlas-patch') {
        stripSpans.push([match.index, match.index + match[0].length]);
      }
    } else if (lang === 'atlas-patch' && parsed.errors.length > 0) {
      errors.push(...parsed.errors);
      rawBlocks.push(body);
    }
  }

  // Strip `atlas-patch` code fences from prose so the interactive Approval Card stands cleanly
  let displayMarkdown = text;
  for (let i = stripSpans.length - 1; i >= 0; i--) {
    const [s, e] = stripSpans[i];
    displayMarkdown = `${displayMarkdown.slice(0, s).trimEnd()}\n\n${displayMarkdown.slice(e).trimStart()}`;
  }
  displayMarkdown = displayMarkdown.replace(/\n{3,}/g, '\n\n').trim();

  return { displayMarkdown, ops, rawBlocks, errors };
}

/** Pretty-print an existing unit/node/line/zone JSON snapshot ready to inspect, pin, or edit */
export function exportEntityToJson(
  age: AgeEra,
  kind: 'unit' | 'node' | 'line' | 'zone',
  id: string
): string | null {
  if (kind === 'unit') {
    const u = age.units.find((x) => x.id === id);
    if (!u) return null;
    return JSON.stringify(
      {
        id: u.id,
        label: u.label,
        side: u.side,
        type: u.type,
        echelon: u.echelon,
        strength: u.strength,
        lon: Number(u.lon.toFixed(4)),
        lat: Number(u.lat.toFixed(4)),
        posture: u.posture || undefined,
        affiliation: u.affiliation || undefined,
        notes: u.notes || '',
        reviewStatus: u.reviewStatus || 'canon',
      },
      null,
      2
    );
  }
  if (kind === 'node') {
    const n = age.nodes.find((x) => x.id === id);
    if (!n) return null;
    return JSON.stringify(
      {
        id: n.id,
        name: n.name,
        category: n.category,
        faction: n.faction || 'compact',
        lon: Number(n.lon.toFixed(4)),
        lat: Number(n.lat.toFixed(4)),
        tier: n.tier ?? 2,
        popWeight: n.popWeight,
        baseOutput: n.baseOutput,
        subtype: n.subtype || undefined,
        notes: n.notes || '',
        reviewStatus: n.reviewStatus || 'canon',
      },
      null,
      2
    );
  }
  if (kind === 'line') {
    const l = age.lines.find((x) => x.id === id);
    if (!l) return null;
    return JSON.stringify(
      {
        id: l.id,
        label: l.label,
        category: l.category,
        side: l.side || 'compact',
        pts: l.pts.map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))]),
        notes: l.notes || '',
      },
      null,
      2
    );
  }
  const z = age.zones.find((x) => x.id === id);
  if (!z) return null;
  return JSON.stringify(
    {
      id: z.id,
      label: z.label,
      category: z.category,
      side: z.side || 'compact',
      pts: (z.pts || []).map(([lon, lat]) => [Number(lon.toFixed(4)), Number(lat.toFixed(4))]),
      notes: z.notes || '',
    },
    null,
    2
  );
}

/** Starter JSON templates for the manual JSON Injector */
export function buildJsonPatchTemplates(
  anchor: LonLat,
  age: AgeEra,
  selected?: { kind: string; id: string } | null
): JsonPatchTemplate[] {
  const lon = Number(anchor[0].toFixed(3));
  const lat = Number(anchor[1].toFixed(3));
  const templates: JsonPatchTemplate[] = [];

  if (selected && (selected.kind === 'unit' || selected.kind === 'node' || selected.kind === 'line' || selected.kind === 'zone')) {
    const exported = exportEntityToJson(age, selected.kind, selected.id);
    if (exported) {
      templates.push({
        id: 'edit-selected',
        label: 'Edit Selected',
        description: 'Live JSON of the currently selected map entity — edit any field and inject',
        json: exported,
      });
    }
  }

  templates.push(
    {
      id: 'new-unit',
      label: '+ Unit',
      description: 'Inject a new military formation at the current map anchor',
      json: JSON.stringify(
        {
          type: 'PLACE_UNIT',
          payload: {
            label: '4th Frontier Guard Brigade',
            side: 'compact',
            type: 'inf',
            echelon: 'Brigade',
            strength: '95%',
            lon,
            lat,
            posture: 'defend',
            notes: 'Rapid-response infantry brigade covering the forward rail approaches.',
          },
        },
        null,
        2
      ),
    },
    {
      id: 'new-node',
      label: '+ Node',
      description: 'Inject a new fort, depot, town, airfield, or industrial site',
      json: JSON.stringify(
        {
          type: 'PLACE_NODE',
          payload: {
            name: 'Forward Signal & Supply Depot',
            category: 'depot',
            faction: 'compact',
            lon: Number((lon + 0.12).toFixed(3)),
            lat: Number((lat + 0.08).toFixed(3)),
            tier: 2,
            notes: 'Munitions, coal, and field-telegraph relay servicing the sector.',
          },
        },
        null,
        2
      ),
    },
    {
      id: 'terrain-recipe',
      label: '✦ Auto-Site',
      description: 'Coordinate-free Living World recipe — terrain engine picks the best spot',
      json: JSON.stringify(
        {
          recipe: {
            label: 'Coastal Watch Mast',
            entity: 'node',
            nodeCategory: 'site',
            count: 1,
            anchor: 'coast',
            minKm: 20,
            maxKm: 95,
            nameTemplate: '{near} Watch Mast',
            notes: 'Sited automatically on open land near the sea.',
          },
        },
        null,
        2
      ),
    },
    {
      id: 'batch-sector',
      label: '+ Batch (Unit+Fort+Road)',
      description: 'Inject a coordinated outpost, garrison, and linking supply road at once',
      json: JSON.stringify(
        [
          {
            type: 'PLACE_NODE',
            payload: {
              name: 'Ridge Redoubt',
              category: 'fort',
              faction: 'compact',
              lon,
              lat,
              tier: 2,
              notes: 'Concrete casemate battery overlooking the valley.',
            },
          },
          {
            type: 'PLACE_UNIT',
            payload: {
              label: 'Ridge Fortress Garrison',
              side: 'compact',
              type: 'garrison',
              echelon: 'Regiment',
              strength: '100%',
              lon: Number((lon + 0.06).toFixed(3)),
              lat: Number((lat - 0.04).toFixed(3)),
              notes: 'Assigned to hold Ridge Redoubt.',
            },
          },
          {
            type: 'ADD_LINE',
            payload: {
              label: 'Redoubt Supply Road',
              category: 'route',
              faction: 'compact',
              pts: [
                [lon, lat],
                [Number((lon - 0.35).toFixed(3)), Number((lat - 0.18).toFixed(3))],
              ],
              notes: 'All-weather gravel feeder track.',
            },
          },
        ],
        null,
        2
      ),
    },
    {
      id: 'new-growth-law',
      label: '+ Growth Law',
      description: 'Install a new seasonal Living World Growth Law',
      json: JSON.stringify(
        {
          type: 'ADD_GROWTH_LAW',
          payload: {
            label: 'Mountain Relay Towers',
            description: 'Automatically grows signal watch stations near high-ground towns each season.',
            weight: 2,
            enabled: true,
            recipe: {
              label: 'Signal Relay',
              entity: 'node',
              nodeCategory: 'site',
              count: 1,
              anchor: 'friendly_node',
              minKm: 20,
              maxKm: 85,
              nameTemplate: '{near} Signal Relay',
            },
          },
        },
        null,
        2
      ),
    },
    {
      id: 'new-dilemma',
      label: '+ Dilemma',
      description: 'Author a World Progression Dilemma whose choices appear on the map',
      json: JSON.stringify(
        {
          type: 'ADD_PROGRESSION_EVENT',
          payload: {
            title: 'Border Garrison Charter',
            category: 'military',
            summary: 'Frontier commanders request permanent concrete redoubts or mobile motorized brigades.',
            choices: [
              {
                label: 'Pour Concrete Casemates',
                description: 'Build permanent forts along the frontier.',
                manifest: [
                  { label: 'Frontier Casemate', entity: 'node', nodeCategory: 'fort', count: 2, anchor: 'frontier', minKm: 20, maxKm: 85 },
                ],
              },
              {
                label: 'Raise Mobile Brigades',
                description: 'Deploy mechanized columns ready to counterattack.',
                manifest: [
                  { label: 'Mobile Counterattack Column', entity: 'unit', unitType: 'mech', count: 1, anchor: 'frontier', minKm: 25, maxKm: 90 },
                ],
              },
            ],
          },
        },
        null,
        2
      ),
    }
  );

  return templates;
}

/**
 * Relational Graph Auto-Linker: inspects newly created units/nodes in a patch and proposes
 * typed `ADD_EDGE` links (`defends`, `garrisons`, `supplies`, `produces_for`, `commands`)
 * connecting them to other items in the same patch or the nearest friendly map hub.
 */
export function suggestRelationalAutoLinks(ops: ChatPatchOp[], age: AgeEra): ChatPatchOp[] {
  const existingKeys = new Set<string>();
  for (const op of ops) {
    if (op.command?.type === 'ADD_EDGE') {
      existingKeys.add(`${op.command.payload.fromId}->${op.command.payload.toId}:${op.command.payload.relation}`);
    }
  }

  const batchUnits: Array<{ label: string; side: FactionId; type: UnitType; lon: number; lat: number }> = [];
  const batchNodes: Array<{ name: string; faction: FactionId; category: NodeCategory; lon: number; lat: number }> = [];
  for (const op of ops) {
    if (op.command?.type === 'PLACE_UNIT') {
      const p = op.command.payload;
      batchUnits.push({ label: p.label, side: p.side, type: p.type, lon: p.lon, lat: p.lat });
    } else if (op.command?.type === 'PLACE_NODE') {
      const p = op.command.payload;
      batchNodes.push({
        name: p.name,
        faction: (p.faction || 'compact') as FactionId,
        category: p.category,
        lon: p.lon,
        lat: p.lat,
      });
    }
  }

  const out: ChatPatchOp[] = [];
  const pushEdge = (
    fromKind: GraphEntityKind,
    fromId: string,
    fromLabel: string,
    toKind: GraphEntityKind,
    toId: string,
    toLabel: string,
    relation: RelationType,
    coord: { lon: number; lat: number },
    distKm: number
  ) => {
    if (fromKind === toKind && fromId === toId) return;
    const key = `${fromId}->${toId}:${relation}`;
    if (existingKeys.has(key)) return;
    existingKeys.add(key);
    out.push({
      opId: `autolink-${out.length}-${Date.now().toString(36)}`,
      action: 'link',
      entityKind: 'edge',
      label: `${fromLabel} → ${toLabel}`,
      summary: `Auto-link "${fromLabel}" —(${relation})→ "${toLabel}" (${Math.round(distKm)} km)`,
      previewCoord: coord,
      command: {
        type: 'ADD_EDGE',
        payload: {
          fromKind,
          fromId,
          toKind,
          toId,
          relation,
          notes: 'Suggested by relational graph auto-linker',
        },
      },
      rawJson: { type: 'ADD_EDGE', payload: { fromKind, fromId, toKind, toId, relation } },
    });
  };

  // 1. Link newly placed units to batch forts/bases first, else nearest friendly fort/base/place
  for (const u of batchUnits) {
    const batchFort = batchNodes.find(
      (n) => (n.category === 'fort' || n.category === 'base') && haversineKm([u.lon, u.lat], [n.lon, n.lat]) <= 120
    );
    if (batchFort) {
      pushEdge(
        'unit',
        u.label,
        u.label,
        'node',
        batchFort.name,
        batchFort.name,
        u.type === 'garrison' ? 'garrisons' : 'defends',
        { lon: u.lon, lat: u.lat },
        haversineKm([u.lon, u.lat], [batchFort.lon, batchFort.lat])
      );
      continue;
    }

    const nearNode = age.nodes
      .filter((n) => (!n.faction || n.faction === u.side) && ['fort', 'base', 'place', 'depot'].includes(n.category))
      .map((n) => ({ n, km: haversineKm([u.lon, u.lat], [n.lon, n.lat]) }))
      .filter((x) => x.km <= 220)
      .sort((a, b) => a.km - b.km)[0];
    if (nearNode) {
      pushEdge(
        'unit',
        u.label,
        u.label,
        'node',
        nearNode.n.id,
        nearNode.n.name,
        u.type === 'hq' ? 'commands' : 'defends',
        { lon: u.lon, lat: u.lat },
        nearNode.km
      );
    }
  }

  // 2. Link newly placed depots/industries/forts to nearest friendly unit or town/hub
  for (const n of batchNodes) {
    if (n.category === 'depot' || n.category === 'oil') {
      const batchUnit = batchUnits[0];
      if (batchUnit && haversineKm([n.lon, n.lat], [batchUnit.lon, batchUnit.lat]) <= 150) {
        pushEdge(
          'node',
          n.name,
          n.name,
          'unit',
          batchUnit.label,
          batchUnit.label,
          'supplies',
          { lon: n.lon, lat: n.lat },
          haversineKm([n.lon, n.lat], [batchUnit.lon, batchUnit.lat])
        );
        continue;
      }
      const nearUnit = age.units
        .filter((u) => u.side === n.faction)
        .map((u) => ({ u, km: haversineKm([n.lon, n.lat], [u.lon, u.lat]) }))
        .filter((x) => x.km <= 220)
        .sort((a, b) => a.km - b.km)[0];
      if (nearUnit) {
        pushEdge(
          'node',
          n.name,
          n.name,
          'unit',
          nearUnit.u.id,
          nearUnit.u.label,
          'supplies',
          { lon: n.lon, lat: n.lat },
          nearUnit.km
        );
      }
    } else if (n.category === 'industry' || n.category === 'mine') {
      const nearHub = age.nodes
        .filter((h) => (!h.faction || h.faction === n.faction) && (h.category === 'place' || h.category === 'depot'))
        .map((h) => ({ h, km: haversineKm([n.lon, n.lat], [h.lon, h.lat]) }))
        .filter((x) => x.km <= 220)
        .sort((a, b) => a.km - b.km)[0];
      if (nearHub) {
        pushEdge(
          'node',
          n.name,
          n.name,
          'node',
          nearHub.h.id,
          nearHub.h.name,
          'produces_for',
          { lon: n.lon, lat: n.lat },
          nearHub.km
        );
      }
    } else if (n.category === 'fort' || n.category === 'airfield') {
      const nearTown = age.nodes
        .filter((h) => (!h.faction || h.faction === n.faction) && h.category === 'place')
        .map((h) => ({ h, km: haversineKm([n.lon, n.lat], [h.lon, h.lat]) }))
        .filter((x) => x.km <= 220)
        .sort((a, b) => a.km - b.km)[0];
      if (nearTown) {
        pushEdge(
          'node',
          n.name,
          n.name,
          'node',
          nearTown.h.id,
          nearTown.h.name,
          'defends',
          { lon: n.lon, lat: n.lat },
          nearTown.km
        );
      }
    }
  }

  return out;
}

/**
 * Offline Co-Author Patch Synthesizer: when the user asks to create, expand, move, or update
 * entities (or author world systems like growth laws, dilemmas, techs, or rules) in Offline Story Desk mode,
 * draft an approval-gated `atlas-patch` block grounded in pinned entities and the current map anchor.
 */
export function buildOfflineCoAuthorPatch(params: {
  prompt: string;
  age: AgeEra | null;
  anchor: LonLat;
  placeName: string;
  pinnedEntities: PinnedChatEntity[];
  defaultFaction?: FactionId;
}): string | null {
  const { prompt, age, anchor, placeName, pinnedEntities, defaultFaction = 'compact' } = params;
  if (!age) return null;
  const cleanPlace =
    placeName
      .replace(/^near\s+/i, '')
      .replace(/\s*\(\d+\s*km\)$/i, '')
      .trim() || 'Sector';
  const low = prompt.toLowerCase();

  // Check world-system authoring requests first (growth law, dilemma, tech blueprint, wargame rule)
  const wantsSystem =
    /\b(growth law|living law|dilemma|progression event|world event|tech blueprint|custom tech|wargame rule|if-then rule|combat rule)\b/.test(
      low
    );
  const wantsPatch =
    wantsSystem ||
    /^\/(expand|patch)\b/.test(low) ||
    /\b(add|place|create|deploy|spawn|inject|build|fortify|expand|update|upgrade|rename|strengthen|reinforce|redeploy|move|change|modify|patch|remove|delete)\b.*\b(unit|brigade|division|corps|garrison|fleet|army|node|fort|depot|town|base|airfield|rail|road|corridor|radar|factory|mine|map|sector|pinned|selected|entity)\b/.test(
      low
    ) ||
    /\b(json|atlas-patch)\b/.test(low);

  if (!wantsPatch) return null;

  const commands: unknown[] = [];
  const bullets: string[] = [];

  if (wantsSystem) {
    if (/\bgrowth law|living law\b/.test(low)) {
      commands.push({
        type: 'ADD_GROWTH_LAW',
        payload: {
          label: `${cleanPlace} Outpost Expansion`,
          description: `Each passing season, grows a watch outpost or depot near ${cleanPlace} frontier hubs.`,
          weight: 2,
          enabled: true,
          recipe: {
            label: 'Watch Outpost',
            entity: 'node',
            nodeCategory: 'site',
            count: 1,
            anchor: 'friendly_node',
            minKm: 20,
            maxKm: 90,
            nameTemplate: '{near} Outpost',
          },
        },
      });
      bullets.push(`New Living World Growth Law: **${cleanPlace} Outpost Expansion**.`);
    }
    if (/\bdilemma|progression event|world event\b/.test(low)) {
      commands.push({
        type: 'ADD_PROGRESSION_EVENT',
        payload: {
          title: `The ${cleanPlace} Charter`,
          category: 'political',
          summary: `Local authorities around ${cleanPlace} petition high command to choose between fortress works or rail-trade investment.`,
          choices: [
            {
              label: 'Fortify the Approaches',
              description: 'Pour concrete bastions and garrison the border crossings.',
              manifest: [
                { label: 'Frontier Bastion', entity: 'node', nodeCategory: 'fort', count: 2, anchor: 'frontier', minKm: 20, maxKm: 85 },
              ],
            },
            {
              label: 'Fund Commercial Rail & Markets',
              description: 'Link nearby towns by rail and open a regional depot.',
              manifest: [
                { label: 'Regional Rail Spur', entity: 'line', lineCategory: 'rail', count: 1, anchor: 'between_friendly', minKm: 35, maxKm: 240 },
                { label: 'Trade Depot', entity: 'node', nodeCategory: 'depot', count: 1, anchor: 'friendly_node', minKm: 15, maxKm: 65 },
              ],
            },
          ],
        },
      });
      bullets.push(`New World Progression Dilemma: **The ${cleanPlace} Charter** (2 map-manifesting choices).`);
    }
    if (/\btech blueprint|custom tech\b/.test(low)) {
      commands.push({
        type: 'ADD_CUSTOM_TECH',
        payload: {
          name: `${cleanPlace} Field Telemetry`,
          short: 'Field Telemetry',
          branch: 'signals',
          tier: 2,
          minBranchLevel: 4,
          researchCost: 85,
          summary: `Forward acoustic and radio range-finding pioneered in the ${cleanPlace} theater.`,
          effectLabels: ['+12% defensive readiness', '+10% supply coordination'],
          modifiers: { defenseMul: 1.12, supplyReachMul: 1.1 },
        },
      });
      bullets.push(`New Custom Tech Blueprint: **${cleanPlace} Field Telemetry** (Signals Tier 2).`);
    }
    if (/\bwargame rule|if-then rule|combat rule\b/.test(low)) {
      commands.push({
        type: 'ADD_CUSTOM_RULE',
        payload: {
          name: `${cleanPlace} Prepared Entrenchments`,
          hook: 'combat_defense',
          effectKind: 'mul',
          effectValue: 1.18,
          description: `Grants +18% defensive bonus to fortified garrisons around ${cleanPlace}.`,
          logMessage: `${cleanPlace} Prepared Entrenchments (+18% defense)`,
        },
      });
      bullets.push(`New Wargame IF-THEN Rule: **${cleanPlace} Prepared Entrenchments** (+18% defense).`);
    }
    if (commands.length > 0) {
      return [
        `## Proposed World System — ${cleanPlace}`,
        `I authored **${commands.length}** open world-system rule${commands.length === 1 ? '' : 's'} for your review. Inspect or edit the JSON below, then click **Approve & Inject** to install live:`,
        '',
        ...bullets.map((b) => `- ${b}`),
        '',
        '```atlas-patch',
        JSON.stringify(commands, null, 2),
        '```',
      ].join('\n');
    }
  }

  // 1. If the user asked to modify/upgrade/reinforce/move pinned entities, emit UPDATE patches by exact ID!
  const wantsModify = /\b(update|upgrade|strengthen|reinforce|redeploy|move|change|modify|boost|rename|refit)\b/.test(
    low
  );
  if (wantsModify && pinnedEntities.length > 0) {
    for (const pe of pinnedEntities.slice(0, 4)) {
      if (pe.kind === 'unit') {
        const u = age.units.find((x) => x.id === pe.id);
        if (!u) continue;
        const patch: Record<string, unknown> = {
          strength: '100%',
          notes: `${u.notes ? `${u.notes.trim()} ` : ''}[Co-Author refit: reinforced & re-supplied near ${cleanPlace}.]`.trim(),
        };
        if (/\bmove|redeploy|shift\b/.test(low)) {
          patch.lon = Number(anchor[0].toFixed(3));
          patch.lat = Number(anchor[1].toFixed(3));
        }
        if (/\bmech|armor|armour|tank\b/.test(low)) patch.type = 'mech';
        if (/\bdefend|fortif|dig in\b/.test(low)) patch.posture = 'defend';
        commands.push({ type: 'UPDATE_UNIT', payload: { id: u.id, patch } });
        bullets.push(`Updated **${u.label}** (\`${u.id}\`) with reinforced readiness and updated notes.`);
      } else if (pe.kind === 'node') {
        const n = age.nodes.find((x) => x.id === pe.id);
        if (!n) continue;
        const patch: Record<string, unknown> = {
          tier: Math.max(1, (n.tier ?? 2) - 1),
          notes: `${n.notes ? `${n.notes.trim()} ` : ''}[Expanded infrastructure & garrison works near ${cleanPlace}.]`.trim(),
        };
        if (typeof n.baseOutput === 'number') patch.baseOutput = Math.round(n.baseOutput * 1.25);
        commands.push({ type: 'UPDATE_NODE', payload: { id: n.id, patch } });
        bullets.push(`Upgraded **${n.name}** (\`${n.id}\`) with expanded capacity & updated canon notes.`);
      }
    }
  }

  // 2. Otherwise (or additionally if asked to add/expand/fortify), generate grounded additions near the anchor
  if (commands.length === 0 || /\b(add|place|create|deploy|build|expand|fortify|spawn)\b/.test(low)) {
    const lon = Number(anchor[0].toFixed(3));
    const lat = Number(anchor[1].toFixed(3));

    if (/\bfort|bastion|redoubt|defen|bunker\b/.test(low)) {
      commands.push({
        type: 'PLACE_NODE',
        payload: {
          name: `${cleanPlace} Forward Redoubt`,
          category: 'fort',
          faction: defaultFaction,
          lon: Number((lon + 0.08).toFixed(3)),
          lat: Number((lat + 0.05).toFixed(3)),
          tier: 2,
          notes: `Field-engineered strongpoint covering ${cleanPlace} approaches.`,
        },
      });
      bullets.push(`**${cleanPlace} Forward Redoubt** (fort) guarding the approaches.`);
    }
    if (/\bdepot|supply|fuel|logistics\b/.test(low)) {
      commands.push({
        type: 'PLACE_NODE',
        payload: {
          name: `${cleanPlace} Supply Depot`,
          category: 'depot',
          faction: defaultFaction,
          lon: Number((lon - 0.09).toFixed(3)),
          lat: Number((lat - 0.04).toFixed(3)),
          tier: 2,
          notes: `Forward ammunition, coal, and rolling-stock dump serving ${cleanPlace}.`,
        },
      });
      bullets.push(`**${cleanPlace} Supply Depot** (depot) to sustain local formations.`);
    }
    if (/\bairfield|airstrip|airbase\b/.test(low)) {
      commands.push({
        type: 'PLACE_NODE',
        payload: {
          name: `${cleanPlace} Forward Airfield`,
          category: 'airfield',
          faction: defaultFaction,
          lon: Number((lon + 0.11).toFixed(3)),
          lat: Number((lat - 0.07).toFixed(3)),
          tier: 2,
          notes: `Graded tactical strip for reconnaissance and interception.`,
        },
      });
      bullets.push(`**${cleanPlace} Forward Airfield** for tactical air cover.`);
    }
    if (/\bunit|brigade|division|corps|garrison|armor|armour|mech|inf|fleet|expand\b/.test(low) || commands.length === 0) {
      const unitType: UnitType = /\barmor|armour|mech|tank\b/.test(low)
        ? 'mech'
        : /\bnavy|fleet|naval\b/.test(low)
          ? 'naval'
          : /\bgarrison\b/.test(low)
            ? 'garrison'
            : 'inf';
      commands.push({
        type: 'PLACE_UNIT',
        payload: {
          label: `${cleanPlace} ${unitType === 'mech' ? 'Mobile Column' : unitType === 'naval' ? 'Patrol Flotilla' : 'Reserve Brigade'}`,
          side: defaultFaction,
          type: unitType,
          echelon: 'Brigade',
          strength: '95%',
          lon,
          lat,
          notes: `Staged via Chat Co-Author around ${cleanPlace} (${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E).`,
        },
      });
      bullets.push(`New **${cleanPlace}** formation (${unitType.toUpperCase()}) positioned at the anchor.`);
    }
    if (/\bexpand|rail|road|corridor\b/.test(low)) {
      commands.push({
        recipe: {
          label: /\brail\b/.test(low) ? 'Feeder Rail Spur' : 'Sector Feeder Road',
          entity: 'line',
          lineCategory: /\brail\b/.test(low) ? 'rail' : 'route',
          count: 1,
          anchor: 'between_friendly',
          minKm: 25,
          maxKm: 240,
          nameTemplate: /\brail\b/.test(low) ? '{a}–{b} Rail Spur' : '{a}–{b} Road',
          notes: `Automatically routed between nearby friendly hubs around ${cleanPlace}.`,
        },
      });
      bullets.push(`Terrain-routed corridor linking nearby friendly hubs.`);
    }
  }

  return [
    `## Proposed Map Patch — ${cleanPlace}`,
    `I drafted **${commands.length}** concrete map change${commands.length === 1 ? '' : 's'} for your review. Hover **Preview** below to see amber ghosts on the canvas, edit any JSON field if you like, or click **Approve & Inject** to commit them (1-click Undo supported):`,
    '',
    ...bullets.map((b) => `- ${b}`),
    '',
    '```atlas-patch',
    JSON.stringify(commands, null, 2),
    '```',
  ].join('\n');
}
