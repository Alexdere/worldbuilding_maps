import { makeId } from '../utils/geo';
import { clampLonLat } from './invariants';
import { computeNodeMetrics, DEFAULT_GROWTH_CONFIG } from './math';
import { resolveEffectiveRulebook } from './registry';
import { analyzeCoupledFront } from './topology';
import type {
  AgeEra,
  AtlasCommand,
  EntityGroup,
  GraphEdge,
  LonLat,
  MapLine,
  MapNode,
  MapZone,
  MilitaryUnit,
  WorldState,
} from './types';

export function describeCommand(cmd: AtlasCommand): string {
  switch (cmd.type) {
    case 'PLACE_UNIT':
      return `Place unit "${cmd.payload.label}" (${cmd.payload.side})`;
    case 'MOVE_UNIT':
      return `Move unit ${cmd.payload.id} to ${cmd.payload.lon.toFixed(2)}, ${cmd.payload.lat.toFixed(2)}`;
    case 'UPDATE_UNIT': {
      const fields = Object.keys(cmd.payload.patch || {}).join(', ');
      return `Update unit ${cmd.payload.id}${fields ? ` (${fields})` : ''}`;
    }
    case 'PLACE_NODE':
      return `Place ${cmd.payload.category} "${cmd.payload.name}"`;
    case 'MOVE_NODE':
      return `Move node ${cmd.payload.id} to ${cmd.payload.lon.toFixed(2)}, ${cmd.payload.lat.toFixed(2)}`;
    case 'UPDATE_NODE': {
      const fields = Object.keys(cmd.payload.patch || {}).join(', ');
      return `Update node ${cmd.payload.id}${fields ? ` (${fields})` : ''}`;
    }
    case 'ADD_LINE':
      return `Draw ${cmd.payload.category} "${cmd.payload.label}"`;
    case 'UPDATE_LINE': {
      const fields = Object.keys(cmd.payload.patch || {}).join(', ');
      return `Update line ${cmd.payload.id}${fields ? ` (${fields})` : ''}`;
    }
    case 'ADD_ZONE':
      return `Draw ${cmd.payload.category} "${cmd.payload.label}"`;
    case 'UPDATE_ZONE': {
      const fields = Object.keys(cmd.payload.patch || {}).join(', ');
      return `Update zone ${cmd.payload.id}${fields ? ` (${fields})` : ''}`;
    }
    case 'DELETE_ENTITY':
      return `Remove ${cmd.payload.kind} ${cmd.payload.id}`;
    case 'ADD_EDGE':
      return `Link ${cmd.payload.fromId} → (${cmd.payload.relation}) → ${cmd.payload.toId}`;
    case 'CREATE_GROUP':
      return `Create group "${cmd.payload.name}" (${cmd.payload.members.length} members)`;
    case 'PUSH_COUPLED_FRONT':
      return `Push coupled front ${cmd.payload.id} (${cmd.payload.arcPts.length} vertices)`;
    case 'TAG_REVIEW':
      return `Flag ${cmd.payload.kind} ${cmd.payload.id} as ${cmd.payload.status}`;
    case 'SET_AGE_GROWTH':
      return `Update Age growth formula`;
    case 'ADD_GROWTH_LAW':
      return `Install Living Growth Law "${cmd.payload.label}"`;
    case 'ADD_PROGRESSION_EVENT':
      return `Author Progression Dilemma "${cmd.payload.title}"`;
    case 'ADD_CUSTOM_TECH':
      return `Author Tech Blueprint "${cmd.payload.name}" (${cmd.payload.branch})`;
    case 'ADD_CUSTOM_RULE':
      return `Install Wargame IF-THEN Rule "${cmd.payload.name}"`;
    case 'FLY_TO':
      return `Navigate camera to ${cmd.payload.lon.toFixed(2)}, ${cmd.payload.lat.toFixed(2)} (z${cmd.payload.zoom})`;
  }
}

function updateActiveAgeInWorld(
  world: WorldState,
  fn: (age: AgeEra) => AgeEra
): WorldState {
  return {
    ...world,
    updatedAt: new Date().toISOString(),
    ages: world.ages.map((a) => (a.id === world.activeAgeId ? fn(a) : a)),
  };
}

/**
 * Pure, deterministic Command Bus reducer.
 * Both UI actions and External/AI API commands execute through this exact function.
 */
export function applyAtlasCommand(
  world: WorldState,
  cmd: AtlasCommand
): { world: WorldState; createdId?: string } {
  switch (cmd.type) {
    case 'PLACE_UNIT': {
      const [lon, lat] = clampLonLat(cmd.payload.lon, cmd.payload.lat);
      const created: MilitaryUnit = { ...cmd.payload, lon, lat, id: makeId('unit') };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          units: [...a.units, created],
        })),
        createdId: created.id,
      };
    }
    case 'MOVE_UNIT': {
      const [lon, lat] = clampLonLat(cmd.payload.lon, cmd.payload.lat);
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          units: a.units.map((u) => (u.id === cmd.payload.id ? { ...u, lon, lat } : u)),
        })),
      };
    }
    case 'UPDATE_UNIT': {
      const rawPatch = { ...(cmd.payload.patch || {}) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          units: a.units.map((u) => {
            if (u.id !== cmd.payload.id) return u;
            const merged = { ...u, ...rawPatch, id: u.id };
            if (typeof rawPatch.lon === 'number' || typeof rawPatch.lat === 'number') {
              const [lon, lat] = clampLonLat(merged.lon, merged.lat);
              merged.lon = lon;
              merged.lat = lat;
            }
            return merged;
          }),
        })),
      };
    }
    case 'PLACE_NODE': {
      const [lon, lat] = clampLonLat(cmd.payload.lon, cmd.payload.lat);
      const created: MapNode = { ...cmd.payload, lon, lat, id: makeId(cmd.payload.category) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          nodes: [...a.nodes, created],
        })),
        createdId: created.id,
      };
    }
    case 'MOVE_NODE': {
      const [lon, lat] = clampLonLat(cmd.payload.lon, cmd.payload.lat);
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          nodes: a.nodes.map((n) => (n.id === cmd.payload.id ? { ...n, lon, lat } : n)),
        })),
      };
    }
    case 'UPDATE_NODE': {
      const rawPatch = { ...(cmd.payload.patch || {}) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          nodes: a.nodes.map((n) => {
            if (n.id !== cmd.payload.id) return n;
            const merged = { ...n, ...rawPatch, id: n.id };
            if (typeof rawPatch.lon === 'number' || typeof rawPatch.lat === 'number') {
              const [lon, lat] = clampLonLat(merged.lon, merged.lat);
              merged.lon = lon;
              merged.lat = lat;
            }
            return merged;
          }),
        })),
      };
    }
    case 'ADD_LINE': {
      const created: MapLine = { ...cmd.payload, id: makeId(cmd.payload.category) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          lines: [...a.lines, created],
        })),
        createdId: created.id,
      };
    }
    case 'UPDATE_LINE': {
      const rawPatch = { ...(cmd.payload.patch || {}) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          lines: a.lines.map((l) => (l.id === cmd.payload.id ? { ...l, ...rawPatch, id: l.id } : l)),
        })),
      };
    }
    case 'ADD_ZONE': {
      const created: MapZone = { ...cmd.payload, id: makeId(cmd.payload.category) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          zones: [...a.zones, created],
        })),
        createdId: created.id,
      };
    }
    case 'UPDATE_ZONE': {
      const rawPatch = { ...(cmd.payload.patch || {}) };
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          zones: a.zones.map((z) => (z.id === cmd.payload.id ? { ...z, ...rawPatch, id: z.id } : z)),
        })),
      };
    }
    case 'DELETE_ENTITY': {
      const { kind, id } = cmd.payload;
      return {
        world: updateActiveAgeInWorld(world, (a) => {
          const nextEdges = (a.edges || []).filter(
            (e) =>
              !(e.fromKind === kind && e.fromId === id) &&
              !(e.toKind === kind && e.toId === id)
          );
          const nextGroups = (a.groups || []).map((g) => ({
            ...g,
            members: g.members.filter((m) => !(m.kind === kind && m.id === id)),
          }));
          if (kind === 'unit') {
            return { ...a, units: a.units.filter((u) => u.id !== id), edges: nextEdges, groups: nextGroups };
          }
          if (kind === 'node') {
            return { ...a, nodes: a.nodes.filter((n) => n.id !== id), edges: nextEdges, groups: nextGroups };
          }
          if (kind === 'line') {
            return { ...a, lines: a.lines.filter((l) => l.id !== id), edges: nextEdges };
          }
          return { ...a, zones: a.zones.filter((z) => z.id !== id), edges: nextEdges };
        }),
      };
    }
    case 'ADD_EDGE': {
      // Reject self-loops and exact duplicates to preserve relational graph invariants
      if (cmd.payload.fromKind === cmd.payload.toKind && cmd.payload.fromId === cmd.payload.toId) {
        return { world };
      }
      const created: GraphEdge = { ...cmd.payload, id: makeId('edge') };
      return {
        world: updateActiveAgeInWorld(world, (a) => {
          const dup = (a.edges || []).some(
            (e) =>
              e.relation === created.relation &&
              e.fromKind === created.fromKind &&
              e.fromId === created.fromId &&
              e.toKind === created.toKind &&
              e.toId === created.toId
          );
          if (dup) return a;
          return { ...a, edges: [...(a.edges || []), created] };
        }),
        createdId: created.id,
      };
    }
    case 'CREATE_GROUP': {
      const created: EntityGroup = { ...cmd.payload, id: makeId('grp') };
      const unitIds = new Set(
        created.members.filter((m) => m.kind === 'unit').map((m) => m.id)
      );
      const nodeIds = new Set(
        created.members.filter((m) => m.kind === 'node').map((m) => m.id)
      );
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          groups: [...(a.groups || []), created],
          units: a.units.map((u) => (unitIds.has(u.id) ? { ...u, groupId: created.id } : u)),
          nodes: a.nodes.map((n) => (nodeIds.has(n.id) ? { ...n, groupId: created.id } : n)),
        })),
        createdId: created.id,
      };
    }
    case 'PUSH_COUPLED_FRONT': {
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          coupledFronts: (a.coupledFronts || []).map((cf) =>
            cf.id === cmd.payload.id ? { ...cf, arcPts: cmd.payload.arcPts } : cf
          ),
        })),
      };
    }
    case 'TAG_REVIEW': {
      const patch = {
        reviewStatus: cmd.payload.status,
        reviewNote: cmd.payload.note ?? '',
        reviewBy: cmd.payload.by ?? ('co-author' as const),
      };
      return {
        world: updateActiveAgeInWorld(world, (a) => {
          if (cmd.payload.kind === 'unit') {
            return {
              ...a,
              units: a.units.map((u) => (u.id === cmd.payload.id ? { ...u, ...patch } : u)),
            };
          }
          if (cmd.payload.kind === 'node') {
            return {
              ...a,
              nodes: a.nodes.map((n) => (n.id === cmd.payload.id ? { ...n, ...patch } : n)),
            };
          }
          if (cmd.payload.kind === 'line') {
            return {
              ...a,
              lines: a.lines.map((l) => (l.id === cmd.payload.id ? { ...l, ...patch } : l)),
            };
          }
          if (cmd.payload.kind === 'zone') {
            return {
              ...a,
              zones: a.zones.map((z) => (z.id === cmd.payload.id ? { ...z, ...patch } : z)),
            };
          }
          if (cmd.payload.kind === 'group') {
            return {
              ...a,
              groups: (a.groups || []).map((g) =>
                g.id === cmd.payload.id ? { ...g, ...patch } : g
              ),
            };
          }
          return {
            ...a,
            coupledFronts: (a.coupledFronts || []).map((cf) =>
              cf.id === cmd.payload.id ? { ...cf, ...patch } : cf
            ),
          };
        }),
      };
    }
    case 'SET_AGE_GROWTH': {
      return {
        world: updateActiveAgeInWorld(world, (a) => ({
          ...a,
          growth: { ...(a.growth || DEFAULT_GROWTH_CONFIG), ...cmd.payload },
        })),
      };
    }
    case 'ADD_GROWTH_LAW': {
      const law = cmd.payload;
      const existing = world.growthLaws || [];
      const next = [...existing.filter((l) => l.id !== law.id), law];
      return {
        world: { ...world, updatedAt: new Date().toISOString(), growthLaws: next },
        createdId: law.id,
      };
    }
    case 'ADD_PROGRESSION_EVENT': {
      const ev = cmd.payload;
      const existing = world.progressionEvents || [];
      const next = [...existing.filter((e) => e.id !== ev.id), { ...ev, custom: true }];
      return {
        world: { ...world, updatedAt: new Date().toISOString(), progressionEvents: next },
        createdId: ev.id,
      };
    }
    case 'ADD_CUSTOM_TECH': {
      const tech = cmd.payload;
      const existing = world.customTechs || [];
      const next = [...existing.filter((t) => t.id !== tech.id), tech];
      return {
        world: { ...world, updatedAt: new Date().toISOString(), customTechs: next },
        createdId: tech.id,
      };
    }
    case 'ADD_CUSTOM_RULE': {
      const rule = cmd.payload;
      const rb = resolveEffectiveRulebook(world.rulebook);
      const nextRules = [...(rb.customRules || []).filter((r) => r.id !== rule.id), rule];
      return {
        world: {
          ...world,
          updatedAt: new Date().toISOString(),
          rulebook: { ...rb, customRules: nextRules },
        },
        createdId: rule.id,
      };
    }
    case 'FLY_TO':
      return { world };
  }
}

/**
 * Public headless controller interface mounted at `window.__ATLAS_API__`
 * so external scripts, MCP servers, or future AI co-authors can inspect,
 * navigate, and propose/commit structured map edits cleanly.
 */
export interface AtlasControllerAPI {
  version: string;
  getWorldSummary: () => {
    id: string;
    title: string;
    activeAgeId: string;
    activeAgeName: string;
    activeYear: number;
    activeTurnIndex: number;
    counts: {
      ages: number;
      units: number;
      nodes: number;
      lines: number;
      zones: number;
      groups: number;
      edges: number;
      coupledFronts: number;
      proposals: number;
    };
  };
  queryRegion: (bbox: [number, number, number, number]) => {
    units: MilitaryUnit[];
    nodes: Array<MapNode & { effectivePopK: number | null; effectiveOutput: number | null }>;
  };
  listFlagged: () => Array<{ kind: string; id: string; name: string; status: string; note: string }>;
  analyzeFronts: () => Array<{
    id: string;
    name: string;
    leftLabel: string;
    rightLabel: string;
    leftAreaKm2: number;
    rightAreaKm2: number;
    leftNodeCount: number;
    rightNodeCount: number;
  }>;
  flyTo: (lon: number, lat: number, zoom?: number) => void;
  propose: (command: AtlasCommand, author?: string, summary?: string) => string;
  dispatch: (command: AtlasCommand) => { ok: boolean; createdId?: string };
}

export function buildQueryRegionResult(
  age: AgeEra,
  bbox: [number, number, number, number]
): {
  units: MilitaryUnit[];
  nodes: Array<MapNode & { effectivePopK: number | null; effectiveOutput: number | null }>;
} {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const units = age.units.filter(
    (u) => u.lon >= minLon && u.lon <= maxLon && u.lat >= minLat && u.lat <= maxLat
  );
  const nodes = age.nodes
    .filter((n) => n.lon >= minLon && n.lon <= maxLon && n.lat >= minLat && n.lat <= maxLat)
    .map((n) => {
      const m = computeNodeMetrics(n, age.meta.year, age.growth || DEFAULT_GROWTH_CONFIG);
      return { ...n, effectivePopK: m.effectivePop, effectiveOutput: m.effectiveOutput };
    });
  return { units, nodes };
}

export function buildFrontSummaries(age: AgeEra) {
  return (age.coupledFronts || []).map((cf) => {
    const res = analyzeCoupledFront(cf, age.nodes, age.units);
    return {
      id: cf.id,
      name: cf.name,
      leftLabel: cf.leftLabel,
      rightLabel: cf.rightLabel,
      leftAreaKm2: res.leftAreaKm2,
      rightAreaKm2: res.rightAreaKm2,
      leftNodeCount: res.leftNodes.length,
      rightNodeCount: res.rightNodes.length,
    };
  });
}

export const SAMPLE_API_COMMANDS: { label: string; command: AtlasCommand }[] = [
  {
    label: 'Propose Flanking Reserve Division',
    command: {
      type: 'PLACE_UNIT',
      payload: {
        side: 'compact',
        type: 'mech',
        echelon: 'XX',
        label: 'Proposed 4th Mobile Res.',
        lon: 25.45,
        lat: 41.85,
        strength: '14k · 90 tanks',
        numericStrength: 14,
        notes: 'Staged mobile reserve behind Plovdiv–Haskovo corridor.',
        reviewStatus: 'unsure',
        reviewNote: 'Proposed via Atlas API — verify rail capacity.',
        reviewBy: 'co-author',
      },
    },
  },
  {
    label: 'Propose Forward Railhead Depot',
    command: {
      type: 'PLACE_NODE',
      payload: {
        category: 'depot',
        name: 'Proposed Svilengrad Forward Dump',
        lon: 26.2,
        lat: 41.76,
        faction: 'compact',
        subtype: 'depot',
        radiusKm: 90,
        baseOutput: 65,
        anchorYear: 124,
        persistent: false,
        notes: 'Forward ammunition and fuel transfer point.',
        reviewStatus: 'unsure',
        reviewNote: 'Proposed via Atlas API — check range to Edirne.',
        reviewBy: 'co-author',
      },
    },
  },
  {
    label: 'Fly Camera to Thrace Front',
    command: {
      type: 'FLY_TO',
      payload: { lon: 26.55, lat: 41.75, zoom: 11 },
    },
  },
];

export type ProposalLocationPreview = {
  id: string;
  label: string;
  lon?: number;
  lat?: number;
  pts?: LonLat[];
};
