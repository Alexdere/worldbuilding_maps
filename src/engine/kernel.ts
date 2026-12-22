import { BOOKMARKS, FACTION_LABELS, MAP_STYLE_META } from '../data/seedWorld';
import type {
  AgeEra,
  AtlasCommand,
  FactionId,
  LensId,
  LineCategory,
  LonLat,
  MapStyleId,
  NodeCategory,
  SelectionTarget,
  UnitType,
  WargameScenario,
  WorkspaceTab,
  WorldState,
} from './types';

export type KernelUiAction =
  | { kind: 'flyTo'; label: string; lon: number; lat: number; zoom?: number }
  | { kind: 'setMapStyle'; label: string; mapStyle: MapStyleId }
  | { kind: 'setLens'; label: string; lens: LensId }
  | { kind: 'openTab'; label: string; tab: WorkspaceTab }
  | { kind: 'launchScenario'; label: string; scenarioId?: string }
  | { kind: 'toggleCleanArt'; label: string; cleanArt?: boolean }
  | { kind: 'selectEntity'; label: string; target: SelectionTarget }
  | { kind: 'createTurn'; label: string }
  | { kind: 'undo'; label: string }
  | { kind: 'redo'; label: string };

export interface KernelSuggestion {
  id: string;
  category: 'Jump' | 'Style' | 'Scenario' | 'Entity' | 'Action' | 'AI';
  title: string;
  subtitle: string;
  action?: KernelUiAction;
  aiPrompt?: string;
}

export interface RawAiProposal {
  summary: string;
  actionType: 'PLACE_UNIT' | 'PLACE_NODE' | 'ADD_LINE';
  name: string;
  side?: FactionId;
  unitType?: UnitType;
  echelon?: string;
  strength?: string;
  nodeCategory?: NodeCategory;
  lineCategory?: LineCategory;
  lon?: number;
  lat?: number;
  pts?: number[][];
  notes?: string;
}

export interface KernelAiResult {
  reply: string;
  uiActions: KernelUiAction[];
  proposals: { summary: string; command: AtlasCommand }[];
  followUps: string[];
}

export function buildCompactWorldContext(
  world: WorldState,
  activeAge: AgeEra,
  opts: {
    mapStyle: MapStyleId;
    activeTab: WorkspaceTab;
    selection: SelectionTarget;
    activeScenario?: WargameScenario | null;
    mapAnchor?: LonLat | null;
  }
) {
  let selectedSummary: Record<string, unknown> | null = null;
  if (opts.selection) {
    if (opts.selection.kind === 'unit') {
      const u = activeAge.units.find((x) => x.id === opts.selection!.id);
      if (u) selectedSummary = { kind: 'unit', label: u.label, side: u.side, type: u.type, lon: u.lon, lat: u.lat, strength: u.strength };
    } else if (opts.selection.kind === 'node') {
      const n = activeAge.nodes.find((x) => x.id === opts.selection!.id);
      if (n) selectedSummary = { kind: 'node', name: n.name, category: n.category, faction: n.faction, lon: n.lon, lat: n.lat };
    } else if (opts.selection.kind === 'coupledFront') {
      const cf = activeAge.coupledFronts.find((x) => x.id === opts.selection!.id);
      if (cf) selectedSummary = { kind: 'coupledFront', name: cf.name, leftSide: cf.leftSide, rightSide: cf.rightSide };
    }
  }

  const anchor = opts.mapAnchor
    ? { lon: Number(opts.mapAnchor[0].toFixed(3)), lat: Number(opts.mapAnchor[1].toFixed(3)) }
    : null;

  const nearestEntities = opts.mapAnchor
    ? [
        ...activeAge.units.map((u) => ({
          kind: 'unit',
          label: u.label,
          side: u.side,
          type: u.type,
          lon: Number(u.lon.toFixed(2)),
          lat: Number(u.lat.toFixed(2)),
          distDeg: Math.hypot(u.lon - opts.mapAnchor![0], u.lat - opts.mapAnchor![1]),
        })),
        ...activeAge.nodes.map((n) => ({
          kind: 'node',
          label: n.name,
          side: n.faction || 'other',
          type: n.category,
          lon: Number(n.lon.toFixed(2)),
          lat: Number(n.lat.toFixed(2)),
          distDeg: Math.hypot(n.lon - opts.mapAnchor![0], n.lat - opts.mapAnchor![1]),
        })),
      ]
        .sort((a, b) => a.distDeg - b.distDeg)
        .slice(0, 6)
        .map(({ distDeg: _d, ...rest }) => rest)
    : [];

  return {
    worldTitle: world.title,
    activeAge: {
      name: activeAge.name,
      year: activeAge.meta.year,
      season: activeAge.meta.season,
      turnIndex: activeAge.activeTurnIndex,
      unitCount: activeAge.units.length,
      nodeCount: activeAge.nodes.length,
      coupledFrontCount: activeAge.coupledFronts.length,
    },
    mapStyle: opts.mapStyle,
    activeTab: opts.activeTab,
    mapAnchor: anchor,
    nearestToAnchor: nearestEntities,
    selected: selectedSummary,
    keyPowers: activeAge.powers.slice(0, 8).map((p) => ({
      name: p.n,
      side: p.side,
      popM: p.pop,
      output: p.out,
      lon: p.p[0],
      lat: p.p[1],
    })),
    sampleUnits: activeAge.units.slice(0, 14).map((u) => ({
      label: u.label,
      side: u.side,
      type: u.type,
      lon: Number(u.lon.toFixed(2)),
      lat: Number(u.lat.toFixed(2)),
      strength: u.strength,
    })),
    coupledFronts: activeAge.coupledFronts.map((f) => ({
      name: f.name,
      leftSide: f.leftSide,
      rightSide: f.rightSide,
    })),
    ages: world.ages.map((a) => ({
      name: a.name,
      year: a.meta.year,
      season: a.meta.season,
      units: a.units.length,
      nodes: a.nodes.length,
    })),
    oilRoutes: activeAge.lines
      .filter((l) => l.category === 'oilFlow' || /oil|pipe|crude|fuel/i.test(l.label))
      .slice(0, 12)
      .map((l) => ({
        label: l.label,
        side: l.side,
        cadence: l.cadence,
        status: l.isDraft ? 'draft' : l.reviewStatus || 'canon',
        ptsCount: l.pts.length,
      })),
    oilFields: activeAge.nodes
      .filter((n) => n.category === 'oil' || /oil|refin|hassi/i.test(n.name))
      .slice(0, 12)
      .map((n) => ({
        name: n.name,
        side: n.faction,
        baseOutput: n.baseOutput,
        lon: Number(n.lon.toFixed(2)),
        lat: Number(n.lat.toFixed(2)),
      })),
    localPlanCount: Object.keys(world.localPlans || {}).length,
    scenarios: (world.scenarios || []).map((s) => ({
      id: s.id,
      name: s.name,
      factions: s.includedFactions,
      turn: s.turnNumber,
      phase: s.phase,
    })),
    activeScenario: opts.activeScenario
      ? {
          id: opts.activeScenario.id,
          name: opts.activeScenario.name,
          briefing: opts.activeScenario.briefing,
          turnNumber: opts.activeScenario.turnNumber,
          phase: opts.activeScenario.phase,
          playerFaction: opts.activeScenario.playerFaction,
          fogOfWar: opts.activeScenario.fogOfWar,
          objectives: opts.activeScenario.objectives.map((o) => ({
            title: o.title,
            controlSide: o.controlSide,
            completed: o.completed,
            lon: o.lon,
            lat: o.lat,
          })),
          recentLog: opts.activeScenario.turnLog.slice(-4),
        }
      : null,
  };
}

export function convertRawProposalToCommand(raw: RawAiProposal): AtlasCommand | null {
  const clampLon = (v: number | undefined) => Math.max(-24, Math.min(62, Number(v ?? 26)));
  const clampLat = (v: number | undefined) => Math.max(10, Math.min(61, Number(v ?? 40.5)));

  if (raw.actionType === 'PLACE_UNIT') {
    return {
      type: 'PLACE_UNIT',
      payload: {
        side: raw.side || 'compact',
        type: raw.unitType || 'inf',
        echelon: raw.echelon || 'XX',
        label: raw.name || 'Proposed Unit',
        lon: clampLon(raw.lon),
        lat: clampLat(raw.lat),
        strength: raw.strength || '10,000',
        notes: raw.notes || raw.summary,
        isDraft: false,
        reviewStatus: 'unsure',
        reviewNote: 'Proposed via Omnibar Kernel',
        reviewBy: 'co-author',
      },
    };
  }

  if (raw.actionType === 'PLACE_NODE') {
    return {
      type: 'PLACE_NODE',
      payload: {
        category: raw.nodeCategory || 'place',
        name: raw.name || 'Proposed Landmark',
        lon: clampLon(raw.lon),
        lat: clampLat(raw.lat),
        faction: raw.side || 'other',
        tier: 1,
        notes: raw.notes || raw.summary,
        reviewStatus: 'unsure',
        reviewNote: 'Proposed via Omnibar Kernel',
        reviewBy: 'co-author',
      },
    };
  }

  if (raw.actionType === 'ADD_LINE') {
    const pts: LonLat[] = Array.isArray(raw.pts) && raw.pts.length >= 2
      ? raw.pts.map((p) => [clampLon(p[0]), clampLat(p[1])] as LonLat)
      : [
          [clampLon(raw.lon), clampLat(raw.lat)],
          [clampLon((raw.lon ?? 26) + 2.2), clampLat((raw.lat ?? 40.5) + 0.8)],
        ];
    return {
      type: 'ADD_LINE',
      payload: {
        category: raw.lineCategory || 'route',
        label: raw.name || 'Proposed Corridor',
        side: raw.side || 'compact',
        pts,
        notes: raw.notes || raw.summary,
        reviewStatus: 'unsure',
        reviewNote: 'Proposed via Omnibar Kernel',
        reviewBy: 'co-author',
      },
    };
  }

  return null;
}

export async function queryAiKernel(params: {
  prompt: string;
  mode?: 'omnibar' | 'adjudicate';
  context: Record<string, unknown>;
}): Promise<KernelAiResult> {
  const res = await fetch('/api/kernel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      mode: params.mode || 'omnibar',
      context: params.context,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    reply?: string;
    uiActions?: KernelUiAction[];
    proposals?: RawAiProposal[];
    followUps?: string[];
  };

  if (!res.ok) {
    throw new Error(data.error || `AI kernel returned status ${res.status}`);
  }

  const proposals: { summary: string; command: AtlasCommand }[] = [];
  for (const raw of data.proposals || []) {
    const cmd = convertRawProposalToCommand(raw);
    if (cmd) {
      proposals.push({ summary: raw.summary || raw.name, command: cmd });
    }
  }

  return {
    reply: data.reply || 'Done.',
    uiActions: Array.isArray(data.uiActions) ? data.uiActions : [],
    proposals,
    followUps: Array.isArray(data.followUps) ? data.followUps : [],
  };
}

/**
 * Zero-latency local Interaction Kernel:
 * Computes live contextual suggestions & fuzzy matches across bookmarks, styles, scenarios,
 * units, cities, coupled fronts, and instant commands.
 */
export function buildLocalKernelSuggestions(
  query: string,
  world: WorldState,
  age: AgeEra,
  selection: SelectionTarget
): KernelSuggestion[] {
  const q = query.trim().toLowerCase();
  const out: KernelSuggestion[] = [];

  // Contextual next-step helpers when input is empty
  if (!q) {
    if (selection?.kind === 'unit') {
      const u = age.units.find((x) => x.id === selection.id);
      if (u) {
        out.push({
          id: 'ctx-ai-unit',
          category: 'AI',
          title: `Assess tactical position of ${u.label}`,
          subtitle: `Ask AI to evaluate supply, threats & flanking options for ${FACTION_LABELS[u.side] || u.side}`,
          aiPrompt: `Assess the tactical position, supply vulnerability, and best next operational move for ${u.label} (${u.side}) at ${u.lon.toFixed(2)}E, ${u.lat.toFixed(2)}N.`,
        });
      }
    } else if (selection?.kind === 'node') {
      const n = age.nodes.find((x) => x.id === selection.id);
      if (n) {
        out.push({
          id: 'ctx-ai-node',
          category: 'AI',
          title: `Develop lore & defenses around ${n.name}`,
          subtitle: 'Ask AI to propose nearby outposts, logistics routes, or local worldbuilding notes',
          aiPrompt: `Suggest strategic significance, logistics connections, and one proposed outpost or supply route supporting ${n.name} (${n.lon.toFixed(2)}E, ${n.lat.toFixed(2)}N).`,
        });
      }
    }

    out.push(
      {
        id: 'quick-wider',
        category: 'Jump',
        title: 'Zoom out to Wider World (Europe · Atlantic · Africa · Middle East)',
        subtitle: 'Shortcut: 0 · Frame the full continental canvas',
        action: { kind: 'flyTo', label: 'Wider World', lon: 18.0, lat: 36.5, zoom: 0.65 },
      },
      {
        id: 'quick-biome',
        category: 'Style',
        title: 'Switch to Biomes, Water & Weather Map',
        subtitle: MAP_STYLE_META.biome.subtitle,
        action: { kind: 'setMapStyle', label: 'Biomes & Weather', mapStyle: 'biome' },
      },
      {
        id: 'quick-resource',
        category: 'Style',
        title: 'Switch to Resources & Trade Atlas',
        subtitle: MAP_STYLE_META.resource.subtitle,
        action: { kind: 'setMapStyle', label: 'Resources & Trade', mapStyle: 'resource' },
      },
      {
        id: 'quick-admiralty',
        category: 'Style',
        title: 'Switch to Admiralty Chart',
        subtitle: MAP_STYLE_META.maritime.subtitle,
        action: { kind: 'setMapStyle', label: 'Admiralty Chart', mapStyle: 'maritime' },
      },
      {
        id: 'quick-play',
        category: 'Scenario',
        title: 'Open Focused Wargame Scenario Player (Key: P)',
        subtitle: 'Isolate one theater & faction set with turns, objectives & fog of war',
        action: {
          kind: 'launchScenario',
          label: 'Scenario Player',
          scenarioId: world.scenarios[0]?.id,
        },
      },
      {
        id: 'quick-ai-brief',
        category: 'AI',
        title: 'Ask AI: Brief me on this theater & propose 2 reinforcements',
        subtitle: 'Uses live map state to analyze fronts and stage ghost proposals',
        aiPrompt:
          'Give me a sharp strategic briefing on the current Age situation and propose 2 realistic units or logistics hubs we could stage on the map.',
      }
    );
    return out;
  }

  // Style matches
  for (const style of Object.values(MAP_STYLE_META)) {
    if (
      style.name.toLowerCase().includes(q) ||
      style.id.includes(q) ||
      q.includes('style') ||
      q.includes('map')
    ) {
      out.push({
        id: `style-${style.id}`,
        category: 'Style',
        title: `Map Style: ${style.name}`,
        subtitle: style.subtitle,
        action: { kind: 'setMapStyle', label: style.name, mapStyle: style.id },
      });
    }
  }

  if ('clean art showcase minimal folio'.includes(q) || q.includes('clean')) {
    out.push({
      id: 'act-clean',
      category: 'Style',
      title: 'Toggle Painted Folio Clean Art Showcase',
      subtitle: 'Soften operational overlays to admire pure cartography',
      action: { kind: 'toggleCleanArt', label: 'Toggle Clean Art' },
    });
  }

  // Scenarios
  for (const sc of world.scenarios || []) {
    if (
      sc.name.toLowerCase().includes(q) ||
      sc.subtitle.toLowerCase().includes(q) ||
      'play scenario wargame'.includes(q)
    ) {
      out.push({
        id: `scen-${sc.id}`,
        category: 'Scenario',
        title: `Play Scenario: ${sc.name}`,
        subtitle: sc.subtitle,
        action: { kind: 'launchScenario', label: sc.name, scenarioId: sc.id },
      });
    }
  }

  // Bookmarks
  for (const bm of BOOKMARKS) {
    if (bm.label.toLowerCase().includes(q) || bm.id.toLowerCase().includes(q)) {
      out.push({
        id: `bm-${bm.id}`,
        category: 'Jump',
        title: bm.label,
        subtitle: `Fly to ${bm.lat.toFixed(1)}°N, ${bm.lon.toFixed(1)}°E`,
        action: { kind: 'flyTo', label: bm.label, lon: bm.lon, lat: bm.lat, zoom: bm.zoom },
      });
    }
  }

  // Units
  for (const u of age.units) {
    if (
      u.label.toLowerCase().includes(q) ||
      (FACTION_LABELS[u.side] || u.side).toLowerCase().includes(q) ||
      (u.notes || '').toLowerCase().includes(q)
    ) {
      out.push({
        id: `u-${u.id}`,
        category: 'Entity',
        title: u.label,
        subtitle: `${FACTION_LABELS[u.side] || u.side} · ${u.type.toUpperCase()} ${u.echelon}`,
        action: { kind: 'selectEntity', label: u.label, target: { kind: 'unit', id: u.id } },
      });
    }
    if (out.length > 14) break;
  }

  // Nodes
  for (const n of age.nodes) {
    if (n.name.toLowerCase().includes(q) || (n.notes || '').toLowerCase().includes(q)) {
      out.push({
        id: `n-${n.id}`,
        category: 'Entity',
        title: n.name,
        subtitle: `${n.category}${n.faction ? ` · ${FACTION_LABELS[n.faction] || n.faction}` : ''}`,
        action: { kind: 'selectEntity', label: n.name, target: { kind: 'node', id: n.id } },
      });
    }
    if (out.length > 18) break;
  }

  // Workspace studios
  const studioMatches: { id: WorkspaceTab; name: string; keys: string }[] = [
    { id: 'transport', name: 'Transport & Logistics Network', keys: 'transport logistics rail sea routes shipping supply cargo' },
    { id: 'industry', name: 'Industry & Resources', keys: 'industry resources oil coal iron steel mines depots power' },
    { id: 'powers', name: 'Powers & Tech Observatory', keys: 'powers tech radar ledger industry' },
    { id: 'timeline', name: 'Horizon Chronicle Timeline', keys: 'timeline history chronicle events' },
    { id: 'regions', name: 'Regional Constellation & OOB', keys: 'regions oob theater order of battle' },
    { id: 'library', name: 'Library & Lore Dossiers', keys: 'library lore docs markdown factions tolmin rangers notes' },
    { id: 'settings', name: 'Studio Settings & API', keys: 'settings config growth api' },
  ];
  for (const st of studioMatches) {
    if (st.keys.includes(q) || st.name.toLowerCase().includes(q)) {
      out.push({
        id: `tab-${st.id}`,
        category: 'Action',
        title: `Open ${st.name}`,
        subtitle: 'Switch studio view',
        action: { kind: 'openTab', label: st.name, tab: st.id },
      });
    }
  }

  if ('undo'.startsWith(q)) {
    out.push({
      id: 'act-undo',
      category: 'Action',
      title: 'Undo Last Edit',
      subtitle: 'Revert previous world change',
      action: { kind: 'undo', label: 'Undo' },
    });
  }
  if ('redo'.startsWith(q)) {
    out.push({
      id: 'act-redo',
      category: 'Action',
      title: 'Redo Edit',
      subtitle: 'Re-apply undone change',
      action: { kind: 'redo', label: 'Redo' },
    });
  }

  return out.slice(0, 12);
}
