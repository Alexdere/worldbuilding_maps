import { FACTION_LABELS } from '../data/seedWorld';
import { haversineKm, polylineKm } from '../utils/geo';
import {
  analyzeGroupRelations,
  analyzeNetworkBottlenecks,
  analyzeRelationalGraph,
  analyzeSupplyNetwork,
  findLogisticsPath,
  resolveEntityAnchor,
  type CorridorMode,
} from './graph';
import {
  detectDuplicateClusters,
  diffAges,
  lintAgeCanon,
  normalizeEntityName,
} from './identity';
import { computeNodeMetrics, DEFAULT_GROWTH_CONFIG, formatPopulationK, parseNumericStrength } from './math';
import {
  computeFactionModifiers,
  getTechNode,
  resolvePrimaryPowerForFaction,
  STRATEGIC_BUILD_CATALOG,
  TECH_TREE_CATALOG,
} from './strategy';
import type { KernelUiAction } from './kernel';
import type {
  AgeEra,
  FactionId,
  LayerKey,
  LineCategory,
  LonLat,
  MapNode,
  NodeCategory,
  SelectionTarget,
  WorldState,
} from './types';

export type CanonTabId = 'dedupe' | 'graph' | 'diff' | 'lint';

export interface TerminalRowAction {
  id: string;
  title: string;
  subtitle: string;
  badge?: string;
  badgeTone?: 'ok' | 'warn' | 'muted' | 'accent';
  lon?: number;
  lat?: number;
  zoom?: number;
  select?: SelectionTarget;
  openPlanId?: string;
  actionKind?:
    | 'highlightPath'
    | 'openCanonWorkbench'
    | 'autoWireGraph'
    | 'setAgeDiff'
    | 'toggleSupplyFlows';
  waypoints?: LonLat[];
  actionTitle?: string;
  tab?: CanonTabId;
  fromAgeId?: string;
  toAgeId?: string;
}

export interface TerminalActionChip {
  label: string;
  kind:
    | 'ui'
    | 'layer'
    | 'supplyMode'
    | 'openPlan'
    | 'createScene'
    | 'switchAge'
    | 'runCommand'
    | 'askAi'
    | 'highlightPath'
    | 'openCanonWorkbench'
    | 'autoWireGraph'
    | 'setAgeDiff'
    | 'toggleSupplyFlows';
  uiAction?: KernelUiAction;
  layersOn?: LayerKey[];
  layersOff?: LayerKey[];
  supplyMode?: boolean;
  planId?: string;
  sceneName?: string;
  sceneFocus?: 'anchor' | 'oil' | 'front';
  ageId?: string;
  commandText?: string;
  aiPrompt?: string;
  waypoints?: LonLat[];
  title?: string;
  tab?: CanonTabId;
  fromAgeId?: string;
  toAgeId?: string;
  forceState?: boolean;
}

export interface TerminalReport {
  id: string;
  title: string;
  badge?: string;
  summary: string;
  metrics?: Array<{ label: string; value: string }>;
  rows: TerminalRowAction[];
  actions: TerminalActionChip[];
  followUps: string[];
  autoLayersOn?: LayerKey[];
  autoSupplyMode?: boolean;
  autoSwitchAgeId?: string;
}

export interface TerminalHelperItem {
  label: string;
  cmd: string;
  /** If true, inserts into the bar for editing instead of running immediately */
  template?: boolean;
  hint: string;
}

export interface TerminalHelperGroup {
  title: string;
  items: TerminalHelperItem[];
}

export const TERMINAL_HELPER_GROUPS: TerminalHelperGroup[] = [
  {
    title: 'Explore & Ask',
    items: [
      { label: 'Logistics Path', cmd: 'path ', template: true, hint: 'Shortest multi-modal route (e.g. path Istanbul to Athens)' },
      { label: 'Choke Points', cmd: 'chokepoints', hint: 'Top network bottlenecks & graph topology' },
      { label: 'Oil Routes', cmd: 'oil routes', hint: 'Show all oilfields & pipelines with status' },
      { label: 'Oil in Year X', cmd: 'oil status year ', template: true, hint: 'Project oil output & status for any year' },
      { label: 'Supply Audit', cmd: 'supply status', hint: 'Check multi-hop supplied vs cut-off units' },
      { label: 'Forces (OOB)', cmd: 'oob', hint: 'Total manpower & formations by faction' },
      { label: 'Rail Network', cmd: 'rail', hint: 'All rail corridors & total km' },
      { label: 'Frontlines', cmd: 'fronts', hint: 'Active fronts & coupled fronts' },
      { label: 'Forts & Plans', cmd: 'forts', hint: 'Fortresses & attached Local Plans' },
      { label: 'World Status', cmd: 'status', hint: 'Summary of active year, forces & layers' },
    ],
  },
  {
    title: 'Canon, Graph & Strategy',
    items: [
      { label: 'Canon Audit', cmd: 'canon audit', hint: 'Detect duplicates, multi-role stacks & lint warnings' },
      { label: 'Canon Workbench', cmd: 'canon', hint: 'Open Dedupe, Graph, Diff & Lint modal' },
      { label: 'Compare Ages', cmd: 'diff ', template: true, hint: 'Cross-age diff (e.g. diff 124 142)' },
      { label: 'Tech & Doctrine', cmd: 'tech', hint: 'Combat/logistics tech modifiers & unlocked doctrines' },
      { label: 'Build Queue', cmd: 'build queue', hint: 'Active strategic construction & mobilization queue' },
      { label: 'Auto-Wire Graph', cmd: 'autowire', hint: 'Auto-wire missing supply, command & defense edges' },
      { label: 'Living Flows', cmd: 'flows', hint: 'Toggle animated supply flow pulses on map' },
      { label: 'Save Disk Backup', cmd: 'save disk', hint: 'Backup current world archive to local disk' },
    ],
  },
  {
    title: 'Build & Deploy',
    items: [
      { label: 'Deploy Force Here', cmd: 'add force here', hint: 'Coherent HQ + infantry + armor + arty + depot' },
      { label: 'Turkish Corps', cmd: 'add turkish corps', hint: 'Large multi-unit corps at anchor' },
      { label: 'Add Depot', cmd: 'add depot', hint: 'Logistics supply hub at anchor' },
      { label: 'Add Fort', cmd: 'add fort', hint: 'Fortress node at anchor' },
      { label: 'Add Airfield', cmd: 'add airfield', hint: 'Airbase node at anchor' },
      { label: 'New FOB Plan', cmd: 'plan fob', hint: 'Open metre-scale Local Plan Studio (FOB)' },
      { label: 'New Port Plan', cmd: 'plan port', hint: 'Open Local Plan Studio (Naval Port)' },
      { label: 'Auto-Repair', cmd: 'auto repair', hint: 'Fix dangling graph & scenario refs' },
    ],
  },
  {
    title: 'Scenes & Time',
    items: [
      { label: 'Setup Scene Here', cmd: 'setup scene ', template: true, hint: 'Create & launch a playable wargame scene' },
      { label: 'Oil Crisis Scene', cmd: 'setup scene oil corridor', hint: 'Stage a playable scenario around oil routes' },
      { label: 'Open Wargame', cmd: 'play', hint: 'Launch the Scenario Player' },
      { label: 'Jump Year', cmd: 'year ', template: true, hint: 'Switch to matching Age or project year X' },
      { label: 'New Turn', cmd: 'new turn', hint: 'Snapshot current positions into a new turn' },
      { label: 'List Ages', cmd: 'ages', hint: 'Show all Ages & turn snapshots' },
    ],
  },
  {
    title: 'Views & Studios',
    items: [
      { label: 'Imperial Folio', cmd: 'style imperial', hint: 'Switch to Grand Strategy Folio parchment style' },
      { label: 'War Room Style', cmd: 'style warroom', hint: 'Switch to dark War Room Command table' },
      { label: 'Satellite HD', cmd: 'style satellite', hint: 'Switch to High-Res Satellite imagery underlay' },
      { label: 'Resource Style', cmd: 'style resource', hint: 'Switch to Resources & Trade map style' },
      { label: 'Maritime Style', cmd: 'style maritime', hint: 'Switch to Admiralty nautical chart' },
      { label: 'Economic Lens', cmd: 'lens economic', hint: 'Focus on trade, rail, oil & industry' },
      { label: 'Powers Studio', cmd: 'tab powers', hint: 'Open Powers & Tech ledger' },
      { label: 'Regions & OOB', cmd: 'tab regions', hint: 'Open Regions & OOB sheets' },
      { label: 'Timeline Studio', cmd: 'tab timeline', hint: 'Open Timeline editor' },
      { label: 'Earth Scout', cmd: 'tab earth', hint: 'Open real-world Google Maps scout' },
    ],
  },
];

export const LAYER_ALIAS_MAP: Record<string, { keys: LayerKey[]; label: string }> = {
  oil: { keys: ['oil'], label: 'Oil & Pipelines' },
  energy: { keys: ['oil', 'ind'], label: 'Energy & Industry' },
  fuel: { keys: ['oil'], label: 'Oil & Fuel' },
  rail: { keys: ['rail'], label: 'Rail Network' },
  train: { keys: ['rail'], label: 'Rail Network' },
  trade: { keys: ['routes', 'cargo'], label: 'Trade & Cargo Routes' },
  route: { keys: ['routes'], label: 'Routes' },
  routes: { keys: ['routes'], label: 'Routes' },
  cargo: { keys: ['cargo'], label: 'Cargo Lanes' },
  supply: { keys: ['supply', 'serv', 'links'], label: 'Supply & Logistics' },
  logistics: { keys: ['supply', 'serv', 'links'], label: 'Supply & Logistics' },
  links: { keys: ['links'], label: 'Relational Links' },
  front: { keys: ['fronts', 'coupledFronts'], label: 'Frontlines' },
  fronts: { keys: ['fronts', 'coupledFronts'], label: 'Frontlines' },
  frontlines: { keys: ['fronts', 'coupledFronts'], label: 'Frontlines' },
  units: { keys: ['units'], label: 'Military Units' },
  forces: { keys: ['units'], label: 'Military Units' },
  forts: { keys: ['forts'], label: 'Fortresses' },
  fort: { keys: ['forts'], label: 'Fortresses' },
  bases: { keys: ['bases'], label: 'Naval Bases' },
  ports: { keys: ['bases'], label: 'Naval Bases' },
  air: { keys: ['air', 'airRings'], label: 'Airfields & Range Rings' },
  airfields: { keys: ['air', 'airRings'], label: 'Airfields & Range Rings' },
  industry: { keys: ['ind'], label: 'Industry' },
  ind: { keys: ['ind'], label: 'Industry' },
  cities: { keys: ['places'], label: 'Settlements' },
  places: { keys: ['places'], label: 'Settlements' },
  borders: { keys: ['borders', 'worldBorders'], label: 'Borders' },
  relief: { keys: ['relief'], label: 'Terrain Relief' },
  groups: { keys: ['groups'], label: 'Groups' },
  flags: { keys: ['reviewFlags'], label: 'Review Flags' },
  mines: { keys: ['mines'], label: 'Mines' },
  depots: { keys: ['serv', 'depotRings'], label: 'Depots & Rings' },
};

const FACTION_DETECT: Array<[RegExp, FactionId]> = [
  [/\b(turkey|turkish|ottoman|ankara)\b/i, 'turkey'],
  [/\b(greece|greek|hellenic|athens)\b/i, 'greece'],
  [/\b(spain|spanish|iberia|madrid)\b/i, 'spain'],
  [/\b(france|french|paris)\b/i, 'france'],
  [/\b(compact|coalition|allied|west)\b/i, 'compact'],
  [/\b(hungary|hungarian|budapest)\b/i, 'hungary'],
  [/\b(vienna|linz|vienna[\s–-]linz)\b/i, 'vienna_linz'],
  [/\b(the\s+host)\b/i, 'host'],
  [/\b(other|neutral|independent)\b/i, 'other'],
];

function extractYear(text: string): number | null {
  const m = text.match(/\b(?:year|yr|y)\s*(-?\d{1,4})\b/i);
  if (m) return Number(m[1]);
  const bare = text.match(/\b(1[0-9]{2}|2[0-9]{2}|19[0-9]{2}|20[0-9]{2})\b/);
  if (bare && /\b(in|at|by|for|year|status|oil|rail|trade|front|age|compare)\b/i.test(text)) {
    return Number(bare[1]);
  }
  return null;
}

function detectFaction(text: string): FactionId | null {
  for (const [re, fac] of FACTION_DETECT) {
    if (re.test(text)) return fac;
  }
  return null;
}

function lineMidpoint(pts: LonLat[]): [number, number] | null {
  if (!pts.length) return null;
  const mid = pts[Math.floor(pts.length / 2)];
  return mid ? [mid[0], mid[1]] : null;
}

function resolveAgeForYear(
  world: WorldState,
  activeAge: AgeEra,
  targetYear: number | null
): { age: AgeEra; exactMatch: boolean; projectedYear: number } {
  if (targetYear === null) {
    return { age: activeAge, exactMatch: true, projectedYear: activeAge.meta.year };
  }
  const exact = world.ages.find((a) => a.meta.year === targetYear);
  if (exact) {
    return { age: exact, exactMatch: true, projectedYear: exact.meta.year };
  }
  return { age: activeAge, exactMatch: false, projectedYear: targetYear };
}

function assessCorridorStatus(
  line: AgeEra['lines'][number],
  age: AgeEra
): { label: string; tone: 'ok' | 'warn' | 'muted' } {
  if (line.isDraft) return { label: 'Draft', tone: 'muted' };
  if (line.reviewStatus === 'rework' || line.reviewStatus === 'out_of_place') {
    return { label: 'Needs Review', tone: 'warn' };
  }
  if (line.reviewStatus === 'unsure') return { label: 'Uncertain', tone: 'warn' };

  // Rough proximity check against coupled fronts to flag potentially contested routes
  for (const cf of age.coupledFronts || []) {
    for (const pt of line.pts) {
      for (const fpt of cf.arcPts || []) {
        if (Math.hypot(pt[0] - fpt[0], pt[1] - fpt[1]) < 0.75) {
          return { label: 'Near Front', tone: 'warn' };
        }
      }
    }
  }
  return { label: 'Active', tone: 'ok' };
}

const PREFERRED_PATH_NODE_CATEGORIES = new Set<NodeCategory>([
  'place',
  'base',
  'depot',
  'crossing',
  'oil',
  'industry',
  'fort',
  'airfield',
]);

function bigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a.includes(b) || b.includes(a) ? 0.6 : 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = bigramsA.get(bg) || 0;
    if (cnt > 0) {
      overlap++;
      bigramsA.set(bg, cnt - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

function scoreNodeFuzzy(node: MapNode, normQ: string, qTokens: string[]): number {
  if (!normQ) return 0;
  const normName = normalizeEntityName(node.name);
  const normAliases = (node.aliases || []).map((a) => normalizeEntityName(a)).filter(Boolean);

  let base = 0;
  if (normName === normQ) {
    base = 1000;
  } else if (normAliases.includes(normQ)) {
    base = 950;
  } else if (normName.startsWith(normQ)) {
    base = 820 - Math.min(80, normName.length - normQ.length);
  } else if (normAliases.some((a) => a.startsWith(normQ))) {
    base = 770;
  } else if (
    qTokens.length > 0 &&
    qTokens.every((t) => normName.includes(t) || normAliases.some((a) => a.includes(t)))
  ) {
    base = 660 - Math.min(60, Math.abs(normName.length - normQ.length));
  } else if (normName.includes(normQ)) {
    base = 540 - Math.min(60, normName.length - normQ.length);
  } else if (normAliases.some((a) => a.includes(normQ))) {
    base = 500;
  } else if (normName.length >= 3 && normQ.includes(normName)) {
    base = 420 + Math.min(60, normName.length * 4);
  } else {
    let bestSim = bigramSimilarity(normQ, normName);
    for (const a of normAliases) {
      const s = bigramSimilarity(normQ, a);
      if (s > bestSim) bestSim = s;
    }
    if (bestSim >= 0.45) {
      base = Math.round(bestSim * 360);
    }
  }

  if (base === 0) return 0;

  // Prefer major cities, depots, bases & crossings when names tie
  if (PREFERRED_PATH_NODE_CATEGORIES.has(node.category)) base += 18;
  if (node.category === 'place') base += 8;
  if (typeof node.tier === 'number') base += Math.max(0, 4 - node.tier) * 4;
  return base;
}

function fuzzyMatchNode(nodes: MapNode[], rawQuery: string, excludeId?: string): MapNode | null {
  const normQ = normalizeEntityName(rawQuery);
  if (!normQ) return null;
  const qTokens = normQ.split(' ').filter(Boolean);
  let bestNode: MapNode | null = null;
  let bestScore = 0;

  for (const n of nodes) {
    if (excludeId && n.id === excludeId) continue;
    const score = scoreNodeFuzzy(n, normQ, qTokens);
    if (score > bestScore || (score === bestScore && score > 0 && n.id < (bestNode?.id || ''))) {
      bestScore = score;
      bestNode = n;
    }
  }
  return bestScore >= 160 ? bestNode : null;
}

function suggestSimilarNodes(nodes: MapNode[], rawQuery: string, limit = 5): MapNode[] {
  const normQ = normalizeEntityName(rawQuery);
  const qTokens = normQ.split(' ').filter(Boolean);
  const scored: Array<{ node: MapNode; score: number }> = [];
  for (const n of nodes) {
    const score = normQ ? scoreNodeFuzzy(n, normQ, qTokens) : PREFERRED_PATH_NODE_CATEGORIES.has(n.category) ? 200 - (n.tier ?? 2) * 20 : 50;
    if (score > 0) scored.push({ node: n, score });
  }
  scored.sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name));
  return scored.slice(0, limit).map((s) => s.node);
}

function resolveAgeByYearNearest(
  world: WorldState,
  targetYear: number
): { age: AgeEra; exact: boolean } | null {
  if (!world.ages.length) return null;
  const exact = world.ages.find((a) => a.meta.year === targetYear);
  if (exact) return { age: exact, exact: true };
  let best = world.ages[0];
  let bestDelta = Math.abs(best.meta.year - targetYear);
  for (const a of world.ages) {
    const d = Math.abs(a.meta.year - targetYear);
    if (d < bestDelta) {
      bestDelta = d;
      best = a;
    }
  }
  return { age: best, exact: false };
}

function formatPctDelta(mul: number): string {
  const pct = Math.round((mul - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

export function parseAndRunTerminalQuery(
  rawInput: string,
  world: WorldState,
  activeAge: AgeEra,
  ctx: { mapAnchor: LonLat | null }
): TerminalReport | null {
  const input = rawInput.trim();
  if (!input) return null;
  const lower = input.toLowerCase();

  // Ignore clear creation/placement verbs unless asking to "setup scene", "new scenario", or "build queue"
  if (
    /^(add|place|deploy|spawn|put|drop|build|stage)\b/.test(lower) &&
    !/\b(scene|scenario|queue)\b/.test(lower)
  ) {
    return null;
  }

  const reqYear = extractYear(lower);
  const { age: targetAge, exactMatch, projectedYear } = resolveAgeForYear(world, activeAge, reqYear);
  const yearBadge = exactMatch
    ? `${targetAge.name} · Yr ${projectedYear}`
    : `Projected Yr ${projectedYear} (from Yr ${activeAge.meta.year})`;
  const growth = targetAge.growth || DEFAULT_GROWTH_CONFIG;
  const facFilter = detectFaction(lower);

  // 0A. LOGISTICS SHORTEST PATH (`path <A> to <B>` / `route from <A> to <B>`)
  const pathMatch = input.match(
    /^(?:find\s+)?(?:logistics\s+|shortest\s+)?(?:path|route)\s+(?:from\s+)?(.+?)\s+(?:to|->|→)\s+(.+)$/i
  );
  if (pathMatch) {
    const rawA = pathMatch[1].trim();
    let rawB = pathMatch[2].trim();
    let allowedModes: CorridorMode[] | undefined;

    const modeTail = rawB.match(/\s+(?:by|via)\s+(rail|sea|road|pipeline|pipe|supply|edge)$/i);
    if (modeTail) {
      rawB = rawB.slice(0, modeTail.index).trim();
      const m = modeTail[1].toLowerCase();
      if (m === 'pipe' || m === 'pipeline') allowedModes = ['pipeline'];
      else if (m === 'rail' || m === 'sea' || m === 'road' || m === 'supply' || m === 'edge') {
        allowedModes = [m];
      }
    }

    const nodeA = fuzzyMatchNode(targetAge.nodes, rawA);
    const nodeB = fuzzyMatchNode(targetAge.nodes, rawB, nodeA?.id);

    if (!nodeA || !nodeB) {
      const missingLabel = !nodeA && !nodeB ? `"${rawA}" and "${rawB}"` : !nodeA ? `"${rawA}"` : `"${rawB}"`;
      const hints = [
        ...(!nodeA ? suggestSimilarNodes(targetAge.nodes, rawA, 4) : [nodeA]),
        ...(!nodeB ? suggestSimilarNodes(targetAge.nodes, rawB, 4) : [nodeB]),
      ].filter((n, idx, arr) => arr.findIndex((x) => x.id === n.id) === idx);

      const sampleA = hints[0]?.name || targetAge.nodes[0]?.name || 'Istanbul';
      const sampleB = hints[1]?.name || targetAge.nodes[1]?.name || 'Athens';

      return {
        id: `path-miss-${Date.now()}`,
        title: 'Logistics Path — Node Not Found',
        badge: yearBadge,
        summary: `Could not match ${missingLabel} in ${targetAge.name}. Click a node below or try exact settlement/hub names.`,
        rows: hints.slice(0, 8).map((n) => ({
          id: n.id,
          title: n.name,
          subtitle: `${n.faction ? FACTION_LABELS[n.faction] || n.faction : 'Neutral'} · ${n.category}`,
          badge: n.category,
          badgeTone: 'muted',
          lon: n.lon,
          lat: n.lat,
          zoom: 4.5,
          select: { kind: 'node', id: n.id },
        })),
        actions: [
          { label: 'Show Rail & Routes', kind: 'layer', layersOn: ['rail', 'routes', 'supply', 'places'] },
          { label: 'Check Choke Points', kind: 'runCommand', commandText: 'chokepoints' },
        ],
        followUps: [`path ${sampleA} to ${sampleB}`, 'rail', 'chokepoints'],
      };
    }

    const pathRes = findLogisticsPath(
      targetAge,
      nodeA.id,
      nodeB.id,
      allowedModes ? { allowedModes } : undefined
    );

    if (!pathRes.found) {
      const directKm = Math.round(haversineKm([nodeA.lon, nodeA.lat], [nodeB.lon, nodeB.lat]));
      return {
        id: `path-none-${Date.now()}`,
        title: `No Logistics Route: ${nodeA.name} → ${nodeB.name}`,
        badge: `${directKm} km direct`,
        summary: `No connected ${allowedModes ? allowedModes.join('/') : 'rail, sea, road, pipeline, or supply-edge'} corridor links ${nodeA.name} to ${nodeB.name} in ${targetAge.name} (straight-line distance: ${directKm} km).`,
        metrics: [
          { label: 'Direct Dist', value: `${directKm} km` },
          { label: 'Origin', value: nodeA.name },
          { label: 'Destination', value: nodeB.name },
          { label: 'Status', value: 'Disconnected' },
        ],
        rows: [nodeA, nodeB].map((n, i) => ({
          id: n.id,
          title: n.name,
          subtitle: `${i === 0 ? 'Origin' : 'Destination'} · ${n.category}${n.faction ? ` · ${FACTION_LABELS[n.faction] || n.faction}` : ''}`,
          badge: i === 0 ? 'Start' : 'Dest',
          badgeTone: 'warn',
          lon: n.lon,
          lat: n.lat,
          zoom: 4.5,
          select: { kind: 'node', id: n.id },
        })),
        actions: [
          { label: 'Auto-Wire Links', kind: 'autoWireGraph' },
          { label: 'Show Rail & Routes', kind: 'layer', layersOn: ['rail', 'routes', 'supply', 'cargo', 'oil'] },
          { label: 'Open Graph Workbench', kind: 'openCanonWorkbench', tab: 'graph' },
          {
            label: 'Ask AI Route Plan',
            kind: 'askAi',
            aiPrompt: `Design a realistic logistics corridor connecting ${nodeA.name} to ${nodeB.name} (${directKm} km apart) in year ${projectedYear}.`,
          },
        ],
        followUps: ['autowire', 'chokepoints', 'rail', 'supply status'],
        autoLayersOn: ['rail', 'routes', 'supply'],
      };
    }

    const modesLabel = pathRes.modes.length
      ? pathRes.modes.map((m) => m.toUpperCase()).join(' · ')
      : 'DIRECT';
    const timeLabel =
      pathRes.estHours >= 24
        ? `~${(pathRes.estHours / 24).toFixed(1)}d (${Math.round(pathRes.estHours)}h)`
        : `~${pathRes.estHours.toFixed(1)} h`;

    const hopRows: TerminalRowAction[] = pathRes.nodeChain.slice(0, 14).map((hop, idx) => {
      const nodeObj = targetAge.nodes.find((n) => n.id === hop.id);
      const isStart = idx === 0;
      const isEnd = idx === pathRes.nodeChain.length - 1;
      return {
        id: `hop-${hop.id}-${idx}`,
        title: hop.name,
        subtitle: `${nodeObj?.category || 'hub'}${nodeObj?.faction ? ` · ${FACTION_LABELS[nodeObj.faction] || nodeObj.faction}` : ''} · ${hop.lat.toFixed(2)}°N, ${hop.lon.toFixed(2)}°E`,
        badge: isStart ? 'Origin' : isEnd ? 'Dest' : `Hop ${idx + 1}`,
        badgeTone: isStart || isEnd ? 'accent' : 'ok',
        lon: hop.lon,
        lat: hop.lat,
        zoom: 4.4,
        select: { kind: 'node', id: hop.id },
      };
    });

    return {
      id: `path-${Date.now()}`,
      title: `Logistics Path: ${pathRes.fromLabel} → ${pathRes.toLabel}`,
      badge: `${Math.round(pathRes.totalKm)} km · ${timeLabel}`,
      summary: `Optimal multi-modal route spans ${Math.round(pathRes.totalKm)} km (${timeLabel}) via ${modesLabel} across ${pathRes.nodeChain.length} node hop(s) and ${pathRes.lineIds.length} corridor segment(s).`,
      metrics: [
        { label: 'Total Distance', value: `${Math.round(pathRes.totalKm)} km` },
        { label: 'Est. Transit', value: timeLabel },
        { label: 'Modes', value: modesLabel },
        { label: 'Node Hops', value: String(pathRes.nodeChain.length) },
      ],
      rows: hopRows,
      actions: [
        {
          kind: 'highlightPath',
          label: 'Highlight Path on Map',
          waypoints: pathRes.waypoints,
          title: `${pathRes.fromLabel} → ${pathRes.toLabel}`,
        },
        { kind: 'toggleSupplyFlows', label: 'Toggle Living Flows' },
        { kind: 'layer', label: 'Show Corridors', layersOn: ['rail', 'routes', 'supply', 'cargo', 'oil'] },
        { kind: 'runCommand', label: 'Choke Points', commandText: 'chokepoints' },
      ],
      followUps: ['chokepoints', 'flows', 'supply status', 'rail'],
      autoLayersOn: ['rail', 'routes', 'supply'],
    };
  }

  // 0B. CROSS-AGE DIFF QUERY (`diff <yearA> <yearB>` / `changes between <A> and <B>`)
  const diffMatch =
    lower.match(
      /^(?:diff|compare|age\s+diff)\s+(?:(?:year|yr|y)\s*)?(-?\d{1,4})(?:\s*(?:to|vs|and|->|→|-|,)\s*|\s+)(?:(?:year|yr|y)\s*)?(-?\d{1,4})$/i
    ) ||
    lower.match(
      /^(?:changes?|diff|compare|what\s+changed)\s+(?:between|from)\s+(?:(?:year|yr|y)\s*)?(-?\d{1,4})\s+(?:and|to|vs|->|→)\s+(?:(?:year|yr|y)\s*)?(-?\d{1,4})\??$/i
    );
  const bareDiffQuery = /^(?:diff|compare\s+ages?|age\s+diff|changes\s+between\s+ages?)$/i.test(lower);

  if (diffMatch || bareDiffQuery) {
    let ageA: AgeEra | null = null;
    let ageB: AgeEra | null = null;
    let approxNote = '';

    if (diffMatch) {
      const yA = Number(diffMatch[1]);
      const yB = Number(diffMatch[2]);
      const rA = resolveAgeByYearNearest(world, yA);
      const rB = resolveAgeByYearNearest(world, yB);
      ageA = rA?.age || null;
      ageB = rB?.age || null;
      if (rA && !rA.exact) approxNote += ` (Yr ${yA} → nearest Yr ${rA.age.meta.year})`;
      if (rB && !rB.exact) approxNote += ` (Yr ${yB} → nearest Yr ${rB.age.meta.year})`;
    } else if (world.ages.length >= 2) {
      const sortedAges = [...world.ages].sort((a, b) => a.meta.year - b.meta.year);
      const curIdx = sortedAges.findIndex((a) => a.id === activeAge.id);
      if (curIdx > 0) {
        ageA = sortedAges[curIdx - 1];
        ageB = sortedAges[curIdx];
      } else {
        ageA = sortedAges[0];
        ageB = sortedAges[1];
      }
    }

    if (!ageA || !ageB || ageA.id === ageB.id) {
      const yearsList = world.ages
        .slice()
        .sort((a, b) => a.meta.year - b.meta.year)
        .map((a) => `Yr ${a.meta.year} (${a.name})`)
        .join(', ');
      return {
        id: `diff-single-${Date.now()}`,
        title: 'Cross-Age Diff — Need Two Distinct Ages',
        badge: `${world.ages.length} Age(s)`,
        summary: `Available Ages: ${yearsList || 'none'}. Specify two distinct years, e.g. "diff 124 142".`,
        rows: [],
        actions: [
          { kind: 'openCanonWorkbench', label: 'Open Diff Workbench', tab: 'diff' },
          { kind: 'runCommand', label: 'List Ages', commandText: 'ages' },
        ],
        followUps: ['ages', 'status'],
      };
    }

    const diff = diffAges(ageA, ageB);
    const statusPriority: Record<'moved' | 'added' | 'changed' | 'removed', number> = {
      moved: 0,
      added: 1,
      changed: 2,
      removed: 3,
    };
    const kindPriority: Record<'unit' | 'node' | 'line' | 'zone', number> = {
      unit: 0,
      node: 1,
      line: 2,
      zone: 3,
    };

    const notable = [...diff.entries]
      .sort((a, b) => {
        if (statusPriority[a.status] !== statusPriority[b.status]) {
          return statusPriority[a.status] - statusPriority[b.status];
        }
        if (a.status === 'moved' && b.status === 'moved') {
          const distDelta = (b.distanceKm || 0) - (a.distanceKm || 0);
          if (Math.abs(distDelta) > 0.1) return distDelta;
        }
        if (kindPriority[a.kind] !== kindPriority[b.kind]) {
          return kindPriority[a.kind] - kindPriority[b.kind];
        }
        return a.label.localeCompare(b.label);
      })
      .slice(0, 14);

    const rows: TerminalRowAction[] = notable.map((entry, idx) => {
      const coord = entry.toLonLat || entry.fromLonLat;
      const badge =
        entry.status === 'added'
          ? '+Added'
          : entry.status === 'removed'
            ? '-Removed'
            : entry.status === 'moved'
              ? `~${Math.round(entry.distanceKm || 0)}km`
              : 'ΔChanged';
      const badgeTone: TerminalRowAction['badgeTone'] =
        entry.status === 'added'
          ? 'ok'
          : entry.status === 'removed'
            ? 'warn'
            : entry.status === 'moved'
              ? 'accent'
              : 'muted';

      const canSelectInActive =
        (ageB!.id === activeAge.id && entry.status !== 'removed') ||
        (ageA!.id === activeAge.id && entry.status === 'removed');

      return {
        id: `diff-${entry.status}-${entry.kind}-${entry.id}-${idx}`,
        title: entry.label,
        subtitle: `${entry.kind}${entry.faction ? ` · ${FACTION_LABELS[entry.faction] || entry.faction}` : ''} · ${entry.changes.slice(0, 2).join('; ')}`,
        badge,
        badgeTone,
        lon: coord?.[0],
        lat: coord?.[1],
        zoom: 4.4,
        select: canSelectInActive ? { kind: entry.kind, id: entry.id } : undefined,
      };
    });

    const actions: TerminalActionChip[] = [
      {
        kind: 'setAgeDiff',
        label: 'Show Diff on Map',
        fromAgeId: ageA.id,
        toAgeId: ageB.id,
      },
      { kind: 'openCanonWorkbench', label: 'Open Diff Workbench', tab: 'diff' },
    ];
    if (ageB.id !== activeAge.id) {
      actions.push({ kind: 'switchAge', label: `Switch to ${ageB.name}`, ageId: ageB.id });
    }
    if (ageA.id !== activeAge.id) {
      actions.push({ kind: 'switchAge', label: `Switch to ${ageA.name}`, ageId: ageA.id });
    }

    return {
      id: `diff-${Date.now()}`,
      title: `Cross-Age Diff: Yr ${ageA.meta.year} → Yr ${ageB.meta.year}`,
      badge: `${ageA.name} → ${ageB.name}`,
      summary: `Found +${diff.counts.added} added, ~${diff.counts.moved} moved, Δ${diff.counts.changed} changed, and -${diff.counts.removed} removed (${diff.counts.unchanged} unchanged)${approxNote}.`,
      metrics: [
        { label: '+ Added', value: `+${diff.counts.added}` },
        { label: '~ Moved', value: `~${diff.counts.moved}` },
        { label: 'Δ Changed', value: `Δ${diff.counts.changed}` },
        { label: '- Removed', value: `-${diff.counts.removed}` },
      ],
      rows,
      actions,
      followUps: ['diff off', 'ages', 'canon audit', 'status'],
    };
  }

  // 0C. NETWORK CHOKE POINTS & GRAPH TOPOLOGY (`chokepoints` / `bottlenecks` / `graph` / `network`)
  if (
    /^(?:chokepoints?|choke\s*points?|bottlenecks?|graph(?:\s+topology)?|topology|network(?:\s+(?:topology|graph|audit|chokepoints?|bottlenecks?))?)(?:\s+.*)?$/i.test(
      lower
    ) ||
    /\b(chokepoints?|choke\s*points?|bottlenecks?|relational\s+graph|graph\s+topology|network\s+topology|network\s+audit|single\s+point\s+of\s+failure)\b/i.test(
      lower
    )
  ) {
    const bottlenecks = analyzeNetworkBottlenecks(targetAge, 8);
    const topo = analyzeRelationalGraph(targetAge);
    const groupRels = analyzeGroupRelations(targetAge);

    const rows: TerminalRowAction[] = bottlenecks.map((cp) => ({
      id: `cp-${cp.entityKind}-${cp.entityId}`,
      title: cp.label,
      subtitle: `${cp.reason} · deg ${cp.degree}${cp.dependentUnits ? ` · ${cp.dependentUnits} dep. units` : ''}${cp.dependentNodes ? ` · ${cp.dependentNodes} dep. nodes` : ''}`,
      badge: cp.dependentUnits > 0 ? `${cp.dependentUnits} units · ${Math.round(cp.criticalityScore)}` : `Score ${Math.round(cp.criticalityScore)}`,
      badgeTone: cp.dependentUnits >= 2 || cp.criticalityScore >= 50 ? 'warn' : 'accent',
      lon: cp.lon,
      lat: cp.lat,
      zoom: 4.5,
      select: { kind: cp.entityKind, id: cp.entityId },
    }));

    for (const gr of groupRels.slice(0, Math.max(0, 12 - rows.length))) {
      const anchor = resolveEntityAnchor(targetAge, 'group', gr.fromGroupId);
      rows.push({
        id: `gr-${gr.fromGroupId}-${gr.toGroupId}`,
        title: `${gr.fromName} → ${gr.toName}`,
        subtitle: `Inter-formation link · ${gr.relations.join(', ')}`,
        badge: `${gr.edgeCount} edge${gr.edgeCount === 1 ? '' : 's'}`,
        badgeTone: 'muted',
        lon: anchor?.[0],
        lat: anchor?.[1],
        zoom: 3.6,
        select: { kind: 'group', id: gr.fromGroupId },
      });
    }

    const topAlert =
      bottlenecks.length > 0
        ? ` Top bottleneck: ${bottlenecks[0].label} (${bottlenecks[0].dependentUnits} dependent unit(s), score ${bottlenecks[0].criticalityScore}).`
        : ' No single-point-of-failure bottlenecks detected yet — run Auto-Wire Links to connect formations.';

    return {
      id: `graph-${Date.now()}`,
      title: 'Network Choke Points & Graph Topology',
      badge: yearBadge,
      summary: `${topo.nodeCount} connected entity node(s) across ${topo.edgeCount} edge(s), ${topo.componentCount} component(s), ${topo.commandRoots.length} command root(s), and ${groupRels.length} inter-formation relation(s)${topo.contestedCount ? ` (${topo.contestedCount} contested)` : ''}.${topAlert}`,
      metrics: [
        { label: 'Choke Points', value: String(bottlenecks.length) },
        { label: 'Graph Edges', value: String(topo.edgeCount) },
        { label: 'Components', value: String(topo.componentCount) },
        { label: 'Group Links', value: String(groupRels.length) },
      ],
      rows,
      actions: [
        { kind: 'autoWireGraph', label: 'Auto-Wire Links' },
        { kind: 'toggleSupplyFlows', label: 'Toggle Living Flows' },
        { kind: 'openCanonWorkbench', label: 'Open Graph Workbench', tab: 'graph' },
        { kind: 'supplyMode', label: 'Enable Supply View', supplyMode: true },
      ],
      followUps: ['supply status', 'autowire', 'flows', 'canon audit'],
      autoLayersOn: ['links', 'serv'],
    };
  }

  // 0D. DEDUPLICATION & CANON HEALTH (`dedupe` / `duplicates` / `canon audit` / `contradictions`)
  if (
    /\b(dedupe|deduplicate|duplicates?|canon\s+audit|canon\s+health|canon\s+lint|canon\s+check|contradictions?|lint\s+canon|co-?located\s+stacks?)\b/i.test(
      lower
    ) ||
    /^(?:lint|audit)$/i.test(lower)
  ) {
    const clusters = detectDuplicateClusters(targetAge);
    const lintIssues = lintAgeCanon(targetAge);

    const mergeClusters = clusters.filter((c) => c.suggestedAction === 'merge');
    const stackClusters = clusters.filter((c) => c.suggestedAction === 'link_same_place');
    const unlinkedStacks = stackClusters.filter((c) => !c.alreadyLinked);
    const errorCount = lintIssues.filter((i) => i.severity === 'error').length;
    const warnCount = lintIssues.filter((i) => i.severity === 'warn').length;

    const rows: TerminalRowAction[] = [];

    for (const c of mergeClusters.slice(0, 6)) {
      rows.push({
        id: `dup-${c.id}`,
        title: `${c.memberNames[0]} (${c.memberIds.length} ${c.kind}s)`,
        subtitle: `${c.reason === 'exact_name_near' ? 'Exact/near duplicate' : 'Co-located same category'} · ${c.distanceKm} km · ${c.memberNames.slice(0, 3).join(' / ')}`,
        badge: 'Merge Dup',
        badgeTone: 'warn',
        lon: c.lon,
        lat: c.lat,
        zoom: 5.0,
        select: { kind: c.kind, id: c.primaryId },
      });
    }

    for (const c of unlinkedStacks.slice(0, 4)) {
      rows.push({
        id: `stack-${c.id}`,
        title: `Co-located Stack: ${c.memberNames[0]}`,
        subtitle: `${c.categories.join(' + ')} within ${c.distanceKm} km · ${c.memberNames.slice(0, 3).join(', ')}`,
        badge: 'Link Stack',
        badgeTone: 'accent',
        lon: c.lon,
        lat: c.lat,
        zoom: 5.0,
        select: { kind: 'node', id: c.primaryId },
      });
    }

    const nonDupLint = lintIssues.filter((i) => i.code !== 'duplicate_cluster');
    for (const issue of nonDupLint.slice(0, Math.max(0, 14 - rows.length))) {
      rows.push({
        id: issue.id,
        title: issue.title,
        subtitle: issue.detail,
        badge: issue.severity.toUpperCase(),
        badgeTone: issue.severity === 'error' || issue.severity === 'warn' ? 'warn' : 'muted',
        lon: issue.lonLat?.[0],
        lat: issue.lonLat?.[1],
        zoom: 4.6,
        select: issue.entityRef,
      });
    }

    return {
      id: `canon-${Date.now()}`,
      title: 'Deduplication & Canon Health Audit',
      badge: yearBadge,
      summary:
        mergeClusters.length === 0 && lintIssues.length === 0
          ? `Canon health is clean in ${targetAge.name}: 0 duplicate clusters and 0 lint warnings.`
          : `Detected ${mergeClusters.length} exact/near duplicate cluster(s), ${stackClusters.length} co-located multi-role stack(s) (${unlinkedStacks.length} unlinked), and ${lintIssues.length} total canon lint item(s) (${errorCount} error, ${warnCount} warn).`,
      metrics: [
        { label: 'Duplicates', value: String(mergeClusters.length) },
        { label: 'Multi-Role Stacks', value: `${unlinkedStacks.length}/${stackClusters.length}` },
        { label: 'Errors / Warns', value: `${errorCount} / ${warnCount}` },
        { label: 'Total Findings', value: String(lintIssues.length) },
      ],
      rows,
      actions: [
        {
          kind: 'openCanonWorkbench',
          label: 'Open Canon Workbench',
          tab: mergeClusters.length > 0 || unlinkedStacks.length > 0 ? 'dedupe' : 'lint',
        },
        { kind: 'openCanonWorkbench', label: 'Lint Report', tab: 'lint' },
        { kind: 'runCommand', label: 'Auto-Repair Graph', commandText: 'auto repair' },
        { kind: 'autoWireGraph', label: 'Auto-Wire Links' },
      ],
      followUps: ['chokepoints', 'auto repair', 'autowire', 'supply status'],
    };
  }

  // 0E. TECH & DOCTRINE READINESS (`tech` / `doctrine <faction>` / `build queue`)
  if (
    /^(?:tech|technology|technologies|doctrine|doctrines|research|build\s*queue|production\s*queue|strategy|readiness)(?:\s+.*)?$/i.test(
      lower
    ) ||
    /\b(tech\s+status|tech\s+readiness|doctrine\s+readiness|build\s+queue|research\s+projects?)\b/i.test(
      lower
    )
  ) {
    const isBuildQueueFocus = /\b(build\s*queue|production\s*queue|queue)\b/i.test(lower);
    const buildQueue = (targetAge.strategy?.buildQueue || []).filter(
      (b) => !facFilter || b.faction === facFilter
    );
    const researchProjects = (targetAge.strategy?.researchProjects || []).filter(
      (r) => !facFilter || r.faction === facFilter
    );

    const buildRows: TerminalRowAction[] = buildQueue.slice(0, 8).map((b) => {
      const meta = STRATEGIC_BUILD_CATALOG[b.kind];
      return {
        id: `bq-${b.id}`,
        title: `${b.title} (${FACTION_LABELS[b.faction] || b.faction})`,
        subtitle: `${meta?.label || b.kind} · ${b.turnsDone}/${b.turnsRequired} turns · Cost ${b.costOut} Out / ${b.costSteel} Steel / ${b.costOil} Oil`,
        badge: b.status.toUpperCase(),
        badgeTone: b.status === 'completed' || b.status === 'committed' ? 'ok' : b.status === 'building' ? 'accent' : 'muted',
        lon: b.targetLon,
        lat: b.targetLat,
        zoom: 4.8,
      };
    });

    if (facFilter) {
      const mods = computeFactionModifiers(targetAge, facFilter);
      const power = resolvePrimaryPowerForFaction(targetAge.powers || [], facFilter);
      const facLabel = FACTION_LABELS[facFilter] || facFilter;

      const doctrineRows: TerminalRowAction[] = mods.unlockedIds.map((tid) => {
        const node = getTechNode(tid);
        return {
          id: `doc-${tid}`,
          title: node ? `${node.name} (Tier ${node.tier})` : tid,
          subtitle: node ? node.effectLabels.join(' · ') : 'Unlocked doctrine',
          badge: 'Unlocked',
          badgeTone: 'ok',
          lon: power?.p[0],
          lat: power?.p[1],
          zoom: 3.0,
        };
      });

      const researchRows: TerminalRowAction[] = researchProjects.map((rp) => {
        const node = getTechNode(rp.techId);
        return {
          id: `res-${rp.faction}-${rp.techId}`,
          title: `Researching: ${node?.name || rp.techId}`,
          subtitle: `${Math.round(rp.progress)}% complete · +${rp.pointsPerTurn} pts/turn`,
          badge: `${Math.round(rp.progress)}%`,
          badgeTone: 'accent',
          lon: power?.p[0],
          lat: power?.p[1],
          zoom: 3.0,
        };
      });

      const combinedRows = isBuildQueueFocus
        ? [...buildRows, ...researchRows, ...doctrineRows]
        : [...researchRows, ...doctrineRows, ...buildRows];

      return {
        id: `tech-${Date.now()}`,
        title: `${facLabel} — Tech & Doctrine Readiness`,
        badge: yearBadge,
        summary: `Avg tech ${mods.avgTech.toFixed(1)}/10 · Atk ${formatPctDelta(mods.attackMul)}, Def ${formatPctDelta(mods.defenseMul)}, Move ${formatPctDelta(mods.moveMul)}, Supply +${mods.supplyReachBonusKm} km, Recon +${mods.reconRadiusBonusKm} km, Industry ${formatPctDelta(mods.industryOutputMul)} (${mods.industrialSlots} build slot(s)). ${mods.unlockedIds.length} unlocked doctrine(s), ${researchProjects.length} active research, ${buildQueue.length} build order(s).`,
        metrics: [
          { label: 'Atk / Def', value: `${formatPctDelta(mods.attackMul)} / ${formatPctDelta(mods.defenseMul)}` },
          { label: 'Move / Ind', value: `${formatPctDelta(mods.moveMul)} / ${formatPctDelta(mods.industryOutputMul)}` },
          { label: 'Sup / Recon', value: `+${mods.supplyReachBonusKm}km / +${mods.reconRadiusBonusKm}km` },
          { label: 'Doctrines', value: `${mods.unlockedIds.length}/${TECH_TREE_CATALOG.length}` },
        ],
        rows: combinedRows.slice(0, 14),
        actions: [
          {
            kind: 'ui',
            label: 'Open Powers & Tech',
            uiAction: { kind: 'openTab', label: 'Powers & Tech', tab: 'powers' },
          },
          { kind: 'runCommand', label: `${facLabel} OOB`, commandText: `oob ${facFilter}` },
          { kind: 'runCommand', label: 'Supply Audit', commandText: 'supply status' },
        ],
        followUps: ['tech', 'build queue', 'oob', 'supply status'],
      };
    }

    // All major factions overview
    const powerSides = Array.from(new Set((targetAge.powers || []).map((p) => p.side)));
    const factions: FactionId[] =
      powerSides.length > 0 ? powerSides : ['compact', 'turkey', 'greece', 'spain', 'france'];

    let totalUnlocked = 0;
    const factionRows: TerminalRowAction[] = factions.map((f) => {
      const mods = computeFactionModifiers(targetAge, f);
      const power = resolvePrimaryPowerForFaction(targetAge.powers || [], f);
      totalUnlocked += mods.unlockedIds.length;
      const unlockedNames = mods.unlockedIds
        .slice(0, 2)
        .map((id) => getTechNode(id)?.short || id)
        .join(', ');
      return {
        id: `fac-tech-${f}`,
        title: `${FACTION_LABELS[f] || f} · Avg Tech ${mods.avgTech.toFixed(1)}`,
        subtitle: `Atk ${formatPctDelta(mods.attackMul)} · Def ${formatPctDelta(mods.defenseMul)} · Mov ${formatPctDelta(mods.moveMul)} · Sup +${mods.supplyReachBonusKm}km · Recon +${mods.reconRadiusBonusKm}km${unlockedNames ? ` · ${unlockedNames}` : ''}`,
        badge: `${mods.unlockedIds.length} doc`,
        badgeTone: mods.unlockedIds.length > 0 ? 'ok' : 'muted',
        lon: power?.p[0],
        lat: power?.p[1],
        zoom: 2.8,
      };
    });

    const combinedRows = isBuildQueueFocus
      ? [...buildRows, ...factionRows]
      : [...factionRows, ...buildRows];

    return {
      id: `tech-all-${Date.now()}`,
      title: isBuildQueueFocus ? 'Strategic Build Queue & Mobilization' : 'Tech & Doctrine Readiness',
      badge: yearBadge,
      summary: isBuildQueueFocus
        ? `${buildQueue.length} strategic build order(s) and ${researchProjects.length} active research track(s) across ${factions.length} major power(s).`
        : `Readiness across ${factions.length} major power(s): ${totalUnlocked} unlocked doctrine(s), ${researchProjects.length} active research project(s), and ${buildQueue.length} build queue order(s).`,
      metrics: [
        { label: 'Powers', value: String(factions.length) },
        { label: 'Unlocked Techs', value: String(totalUnlocked) },
        { label: 'Active Research', value: String(researchProjects.length) },
        { label: 'Build Queue', value: String(buildQueue.length) },
      ],
      rows: combinedRows.slice(0, 14),
      actions: [
        {
          kind: 'ui',
          label: 'Open Powers & Tech',
          uiAction: { kind: 'openTab', label: 'Powers & Tech', tab: 'powers' },
        },
        { kind: 'runCommand', label: 'Theater OOB', commandText: 'oob' },
        { kind: 'runCommand', label: 'Supply Audit', commandText: 'supply status' },
      ],
      followUps: ['doctrine compact', 'doctrine turkey', 'build queue', 'oob'],
    };
  }

  // 1. OIL ROUTES, PIPELINES & ENERGY STATUS
  if (/\b(oil|pipeline|pipelines|fuel\s+route|crude|petrol|energy)\b/.test(lower) && !/\b(scene|scenario)\b/.test(lower)) {
    const oilLines = targetAge.lines.filter(
      (l) =>
        l.category === 'oilFlow' ||
        /oil|pipe|crude|fuel/i.test(l.label) ||
        /oil|pipe|crude|fuel/i.test(l.subtype || '')
    );
    const oilNodes = targetAge.nodes.filter(
      (n) => n.category === 'oil' || /oil|refin|tank|hassi|petrol/i.test(n.name)
    );
    const filteredLines = facFilter ? oilLines.filter((l) => l.side === facFilter) : oilLines;
    const filteredNodes = facFilter ? oilNodes.filter((n) => n.faction === facFilter) : oilNodes;

    let totalKm = 0;
    let totalOutput = 0;
    let contestedCount = 0;

    const rows: TerminalRowAction[] = [];
    for (const l of filteredLines) {
      const km = polylineKm(l.pts);
      totalKm += km;
      const st = assessCorridorStatus(l, targetAge);
      if (st.tone === 'warn') contestedCount++;
      const mid = lineMidpoint(l.pts);
      rows.push({
        id: l.id,
        title: l.label,
        subtitle: `${l.side ? FACTION_LABELS[l.side] : 'Unaligned'} · ${Math.round(km)} km${l.cadence ? ` · ${l.cadence}` : ''}${l.notes ? ` · ${l.notes.slice(0, 60)}` : ''}`,
        badge: st.label,
        badgeTone: st.tone,
        lon: mid?.[0],
        lat: mid?.[1],
        zoom: 2.8,
        select: { kind: 'line', id: l.id },
      });
    }

    for (const n of filteredNodes) {
      const metrics = computeNodeMetrics(n, projectedYear, growth);
      if (metrics.effectiveOutput) totalOutput += metrics.effectiveOutput;
      rows.push({
        id: n.id,
        title: n.name,
        subtitle: `${n.faction ? FACTION_LABELS[n.faction] : 'Neutral'} · ${n.category === 'oil' ? 'Oilfield' : n.category}${metrics.effectiveOutput !== null ? ` · Out ${metrics.effectiveOutput} (${exactMatch ? 'base' : `yr ${projectedYear}`})` : ''}`,
        badge: n.localPlanId ? 'Has Plan' : n.reviewStatus === 'unsure' ? 'Unsure' : 'Field',
        badgeTone: n.localPlanId ? 'accent' : n.reviewStatus === 'unsure' ? 'warn' : 'ok',
        lon: n.lon,
        lat: n.lat,
        zoom: 4.5,
        select: { kind: 'node', id: n.id },
        openPlanId: n.localPlanId || undefined,
      });
    }

    const actions: TerminalActionChip[] = [
      { label: 'Show Oil Layer', kind: 'layer', layersOn: ['oil', 'ind'] },
      { label: 'Resource Map Style', kind: 'ui', uiAction: { kind: 'setMapStyle', label: 'Resources & Trade', mapStyle: 'resource' } },
      { label: 'Stage Oil Crisis Scene', kind: 'createScene', sceneName: `Oil Corridor Crisis (Yr ${projectedYear})`, sceneFocus: 'oil' },
      { label: 'Ask AI Strategy', kind: 'askAi', aiPrompt: `Analyze vulnerabilities and strategic status of oil routes and fields in year ${projectedYear}.` },
    ];
    if (reqYear !== null && exactMatch && targetAge.id !== activeAge.id) {
      actions.unshift({ label: `Switch to ${targetAge.name}`, kind: 'switchAge', ageId: targetAge.id });
    }

    return {
      id: `oil-${Date.now()}`,
      title: facFilter ? `${FACTION_LABELS[facFilter]} Oil Network` : 'Oil Routes & Fields',
      badge: yearBadge,
      summary:
        rows.length > 0
          ? `Found ${filteredLines.length} oil route(s) (${Math.round(totalKm)} km) and ${filteredNodes.length} oil facility node(s)${contestedCount ? ` · ${contestedCount} flagged or near front` : ' · all corridors clear'}.`
          : 'No oil routes or oilfield nodes matched in this year. You can add one with "add oil" or ask AI to design a corridor.',
      metrics: [
        { label: 'Routes', value: String(filteredLines.length) },
        { label: 'Length', value: `${Math.round(totalKm)} km` },
        { label: 'Fields', value: String(filteredNodes.length) },
        { label: 'Proj. Output', value: totalOutput ? String(totalOutput) : '—' },
      ],
      rows: rows.slice(0, 14),
      actions,
      followUps: ['supply status', 'rail', `oil status year ${projectedYear + 5}`, 'setup scene oil corridor'],
      autoLayersOn: ['oil'],
    };
  }

  // 2. SUPPLY & LOGISTICS NETWORK AUDIT
  if (/\b(supply\s+status|unsupplied|cut\s*off|check\s+supply|supply\s+audit|logistics\s+status|who\s+is\s+supplied|out\s+of\s+supply)\b/.test(lower)) {
    const net = analyzeSupplyNetwork(targetAge);
    const unsupplied = targetAge.units.filter((u) => net.unsuppliedUnitIds.has(u.id));
    const filteredUnsupplied = facFilter ? unsupplied.filter((u) => u.side === facFilter) : unsupplied;
    const rows: TerminalRowAction[] = filteredUnsupplied.slice(0, 12).map((u) => ({
      id: u.id,
      title: u.label,
      subtitle: `${FACTION_LABELS[u.side] || u.side} · ${u.type.toUpperCase()} · ${u.strength || '—'}`,
      badge: 'Unsupplied',
      badgeTone: 'warn',
      lon: u.lon,
      lat: u.lat,
      zoom: 4.5,
      select: { kind: 'unit', id: u.id },
    }));

    return {
      id: `sup-${Date.now()}`,
      title: 'Supply & Command Network Audit',
      badge: yearBadge,
      summary: `${net.suppliedUnitIds.size} unit(s) connected to supply hubs, ${net.unsuppliedUnitIds.size} unsupplied across ${net.supplyEdgeCount} supply link(s) and ${net.commandEdgeCount} command link(s).`,
      metrics: [
        { label: 'Supplied', value: String(net.suppliedUnitIds.size) },
        { label: 'Unsupplied', value: String(net.unsuppliedUnitIds.size) },
        { label: 'Supply Edges', value: String(net.supplyEdgeCount) },
        { label: 'Cmd Edges', value: String(net.commandEdgeCount) },
      ],
      rows,
      actions: [
        { label: 'Enable Supply View', kind: 'supplyMode', supplyMode: true },
        { label: 'Show Links Layer', kind: 'layer', layersOn: ['links', 'serv', 'units'] },
        { label: 'Auto-Repair Graph', kind: 'runCommand', commandText: 'auto repair' },
      ],
      followUps: ['oil routes', 'oob', 'add depot', 'rail'],
      autoLayersOn: ['links', 'serv'],
      autoSupplyMode: true,
    };
  }

  // 3. CORRIDOR QUERIES (Rail, Trade/Cargo, Fronts, Borders, Axis)
  const corridorRules: Array<{
    re: RegExp;
    title: string;
    cats: LineCategory[];
    layers: LayerKey[];
  }> = [
    { re: /\b(rail|railways?|railroads?|trains?)\b/, title: 'Rail Network', cats: ['rail'], layers: ['rail'] },
    { re: /\b(trade|cargo|shipping|sea\s+lanes?)\b/, title: 'Trade & Cargo Corridors', cats: ['route', 'cargo'], layers: ['routes', 'cargo'] },
    { re: /\b(fronts?|frontlines?|battle\s*lines?)\b/, title: 'Active Frontlines', cats: ['front', 'axis'], layers: ['fronts', 'coupledFronts'] },
    { re: /\b(borders?|frontiers?)\b/, title: 'Borders & Frontiers', cats: ['border'], layers: ['borders'] },
  ];

  for (const rule of corridorRules) {
    if (rule.re.test(lower) && !/^(show|hide|only)\s+/.test(lower) && !/\b(scene|scenario)\b/.test(lower)) {
      const matched = targetAge.lines.filter(
        (l) => rule.cats.includes(l.category) && (!facFilter || l.side === facFilter)
      );
      let totalKm = 0;
      const rows: TerminalRowAction[] = matched.slice(0, 14).map((l) => {
        const km = polylineKm(l.pts);
        totalKm += km;
        const st = assessCorridorStatus(l, targetAge);
        const mid = lineMidpoint(l.pts);
        return {
          id: l.id,
          title: l.label,
          subtitle: `${l.side ? FACTION_LABELS[l.side] : 'Neutral'} · ${l.category} · ${Math.round(km)} km`,
          badge: st.label,
          badgeTone: st.tone,
          lon: mid?.[0],
          lat: mid?.[1],
          zoom: 2.6,
          select: { kind: 'line', id: l.id },
        };
      });

      // Also include coupled fronts when querying fronts
      if (rule.cats.includes('front')) {
        for (const cf of targetAge.coupledFronts || []) {
          const mid = lineMidpoint(cf.arcPts || []);
          rows.unshift({
            id: cf.id,
            title: cf.name,
            subtitle: `${FACTION_LABELS[cf.leftSide] || cf.leftSide} vs ${FACTION_LABELS[cf.rightSide] || cf.rightSide} · Coupled Front`,
            badge: 'Coupled',
            badgeTone: 'accent',
            lon: mid?.[0],
            lat: mid?.[1],
            zoom: 3.0,
            select: { kind: 'coupledFront', id: cf.id },
          });
        }
      }

      return {
        id: `cor-${Date.now()}`,
        title: facFilter ? `${FACTION_LABELS[facFilter]} ${rule.title}` : rule.title,
        badge: yearBadge,
        summary: `Showing ${rows.length} corridor(s) totaling ${Math.round(totalKm)} km across ${targetAge.name}.`,
        metrics: [
          { label: 'Corridors', value: String(matched.length) },
          { label: 'Total Length', value: `${Math.round(totalKm)} km` },
          ...(rule.cats.includes('front') ? [{ label: 'Coupled Fronts', value: String((targetAge.coupledFronts || []).length) }] : []),
        ],
        rows: rows.slice(0, 14),
        actions: [
          { label: `Show ${rule.title}`, kind: 'layer', layersOn: rule.layers },
          ...(rule.cats.includes('front')
            ? [{ label: 'Stage Frontline Scene', kind: 'createScene' as const, sceneName: `Frontline Clash (Yr ${projectedYear})`, sceneFocus: 'front' as const }]
            : []),
        ],
        followUps: ['oil routes', 'supply status', 'oob', 'status'],
        autoLayersOn: rule.layers,
      };
    }
  }

  // 4. FORCES / ORDER OF BATTLE (OOB)
  if (/\b(oob|order\s+of\s+battle|list\s+units|forces|how\s+many\s+units|army|strength|troops)\b/.test(lower)) {
    const units = facFilter ? targetAge.units.filter((u) => u.side === facFilter) : targetAge.units;
    const totalStr = units.reduce((acc, u) => acc + parseNumericStrength(u), 0);
    const bySide = new Map<string, { count: number; str: number }>();
    for (const u of units) {
      const prev = bySide.get(u.side) || { count: 0, str: 0 };
      prev.count++;
      prev.str += parseNumericStrength(u);
      bySide.set(u.side, prev);
    }

    const sorted = [...units].sort((a, b) => parseNumericStrength(b) - parseNumericStrength(a));
    const rows: TerminalRowAction[] = sorted.slice(0, 12).map((u) => ({
      id: u.id,
      title: u.label,
      subtitle: `${FACTION_LABELS[u.side] || u.side} · ${u.type.toUpperCase()} (${u.echelon})`,
      badge: u.strength || '—',
      badgeTone: 'muted',
      lon: u.lon,
      lat: u.lat,
      zoom: 4.2,
      select: { kind: 'unit', id: u.id },
    }));

    return {
      id: `oob-${Date.now()}`,
      title: facFilter ? `${FACTION_LABELS[facFilter]} Order of Battle` : 'Theater Order of Battle',
      badge: yearBadge,
      summary: `${units.length} active unit(s) totaling ~${totalStr.toLocaleString()} personnel across ${bySide.size} faction(s).`,
      metrics: [
        { label: 'Units', value: String(units.length) },
        { label: 'Personnel', value: totalStr.toLocaleString() },
        { label: 'Factions', value: String(bySide.size) },
      ],
      rows,
      actions: [
        { label: 'Show Units Layer', kind: 'layer', layersOn: ['units'] },
        { label: 'Open Regions & OOB', kind: 'ui', uiAction: { kind: 'openTab', label: 'Regions & OOB', tab: 'regions' } },
        { label: 'Check Supply', kind: 'runCommand', commandText: 'supply status' },
      ],
      followUps: ['supply status', 'forts', 'add force here', 'play'],
      autoLayersOn: ['units'],
    };
  }

  // 5. INSTALLATIONS & LOCAL PLANS
  const nodeRules: Array<{ re: RegExp; title: string; cats: NodeCategory[]; layer: LayerKey }> = [
    { re: /\b(local\s+plans?|blueprints?|plans\s+list)\b/, title: 'Local Plans', cats: [], layer: 'forts' },
    { re: /\b(forts?|fortresses?|citadels?)\b/, title: 'Fortresses', cats: ['fort'], layer: 'forts' },
    { re: /\b(bases?|ports?|harbou?rs?)\b/, title: 'Naval Bases & Ports', cats: ['base'], layer: 'bases' },
    { re: /\b(airfields?|airbases?|airports?)\b/, title: 'Airfields', cats: ['airfield'], layer: 'air' },
    { re: /\b(depots?|supply\s+hubs?)\b/, title: 'Supply Depots', cats: ['depot'], layer: 'serv' },
    { re: /\b(cities|towns?|settlements?|places)\b/, title: 'Key Settlements', cats: ['place'], layer: 'places' },
    { re: /\b(industry|factories|industrial|mines?)\b/, title: 'Industry & Mines', cats: ['industry', 'mine'], layer: 'ind' },
  ];

  for (const nr of nodeRules) {
    if (nr.re.test(lower) && !/^(show|hide|only|plan)\s+/.test(lower)) {
      const isPlansQuery = nr.cats.length === 0;
      const nodes = targetAge.nodes.filter((n) => {
        if (facFilter && n.faction !== facFilter) return false;
        return isPlansQuery ? Boolean(n.localPlanId) : nr.cats.includes(n.category);
      });

      const rows: TerminalRowAction[] = nodes.slice(0, 14).map((n) => {
        const m = computeNodeMetrics(n, projectedYear, growth);
        return {
          id: n.id,
          title: n.name,
          subtitle: `${n.faction ? FACTION_LABELS[n.faction] : 'Neutral'} · ${n.category}${m.effectivePop ? ` · Pop ${formatPopulationK(m.effectivePop)}` : ''}${m.effectiveOutput ? ` · Out ${m.effectiveOutput}` : ''}`,
          badge: n.localPlanId ? 'Open Plan' : n.category,
          badgeTone: n.localPlanId ? 'accent' : 'muted',
          lon: n.lon,
          lat: n.lat,
          zoom: 4.8,
          select: { kind: 'node', id: n.id },
          openPlanId: n.localPlanId || undefined,
        };
      });

      const withPlans = nodes.filter((n) => n.localPlanId).length;
      return {
        id: `nodes-${Date.now()}`,
        title: facFilter ? `${FACTION_LABELS[facFilter]} ${nr.title}` : nr.title,
        badge: yearBadge,
        summary: `Found ${nodes.length} site(s)${withPlans ? ` (${withPlans} with metre-scale Local Plans)` : ''}.`,
        metrics: [
          { label: 'Sites', value: String(nodes.length) },
          { label: 'With Plans', value: String(withPlans) },
        ],
        rows,
        actions: [
          { label: `Show ${nr.title}`, kind: 'layer', layersOn: [nr.layer] },
          { label: 'New FOB Plan', kind: 'runCommand', commandText: 'plan fob' },
        ],
        followUps: ['oil routes', 'supply status', 'plan port', 'oob'],
        autoLayersOn: [nr.layer],
      };
    }
  }

  // 6. AGES / TURNS / WORLD STATUS / YEAR PROJECTION
  if (/^(status|overview|summary|world|info|ages|years|turns)$/.test(lower) || /^(year|yr)\s+(-?\d{1,4})$/.test(lower)) {
    const net = analyzeSupplyNetwork(targetAge);
    const oilCount = targetAge.lines.filter((l) => l.category === 'oilFlow').length + targetAge.nodes.filter((n) => n.category === 'oil').length;
    const planCount = Object.keys(world.localPlans || {}).length;
    const scenCount = (world.scenarios || []).length;

    let totalPopK = 0;
    for (const n of targetAge.nodes) {
      const m = computeNodeMetrics(n, projectedYear, growth);
      if (m.effectivePop) totalPopK += m.effectivePop;
    }

    const rows: TerminalRowAction[] = [];
    const actions: TerminalActionChip[] = [
      { label: 'Oil Routes', kind: 'runCommand', commandText: `oil status year ${projectedYear}` },
      { label: 'Supply Audit', kind: 'runCommand', commandText: 'supply status' },
      { label: 'Forces (OOB)', kind: 'runCommand', commandText: 'oob' },
      { label: 'Timeline Studio', kind: 'ui', uiAction: { kind: 'openTab', label: 'Timeline', tab: 'timeline' } },
    ];

    if (lower === 'ages' || lower === 'years' || /^year\b/.test(lower)) {
      for (const a of world.ages) {
        actions.push({
          label: `${a.name} (Yr ${a.meta.year})`,
          kind: 'switchAge',
          ageId: a.id,
        });
      }
    }

    return {
      id: `status-${Date.now()}`,
      title: reqYear !== null ? `World Projection — Year ${projectedYear}` : `${world.title} — Status`,
      badge: yearBadge,
      summary: `${exactMatch ? `Active Age "${targetAge.name}"` : `No dedicated Age for Year ${projectedYear}; showing growth-adjusted metrics from "${activeAge.name}"`}. ${targetAge.units.length} units (${net.suppliedUnitIds.size} supplied), ${targetAge.nodes.length} sites, ${oilCount} oil assets, ${planCount} local plans, ${scenCount} scenario(s).`,
      metrics: [
        { label: 'Units', value: String(targetAge.units.length) },
        { label: 'Sites', value: String(targetAge.nodes.length) },
        { label: 'Proj. Pop', value: totalPopK ? formatPopulationK(totalPopK) : '—' },
        { label: 'Local Plans', value: String(planCount) },
      ],
      rows,
      actions: actions.slice(0, 8),
      followUps: ['oil routes', 'rail', 'fronts', 'forts', 'play'],
      autoSwitchAgeId: reqYear !== null && exactMatch && targetAge.id !== activeAge.id ? targetAge.id : undefined,
    };
  }

  // 7. SCENE / SCENARIO SETUP
  const sceneMatch = lower.match(/^(?:setup|create|new|stage|build)\s+(?:a\s+)?(?:scene|scenario|operation|clash)(?:\s+(.*))?$/);
  if (sceneMatch) {
    const topic = (sceneMatch[1] || '').trim();
    const focus: 'anchor' | 'oil' | 'front' = /\b(oil|pipe|energy|fuel)\b/.test(topic)
      ? 'oil'
      : /\b(front|border|clash|war)\b/.test(topic)
        ? 'front'
        : 'anchor';
    const prettyName = topic
      ? topic.replace(/\b\w/g, (c) => c.toUpperCase())
      : focus === 'oil'
        ? `Oil Corridor Crisis (Yr ${projectedYear})`
        : ctx.mapAnchor
          ? `Sector Action (${ctx.mapAnchor[1].toFixed(1)}°N, ${ctx.mapAnchor[0].toFixed(1)}°E)`
          : `Operation Thrace (Yr ${projectedYear})`;

    return {
      id: `scene-${Date.now()}`,
      title: `Ready to Stage Scene: ${prettyName}`,
      badge: focus === 'oil' ? 'Oil Corridor Focus' : focus === 'front' ? 'Frontline Focus' : 'Anchor Sector',
      summary: `Creates a playable turn-based scenario focused on ${focus === 'oil' ? 'all oilfields & pipelines' : focus === 'front' ? 'the active frontline sector' : ctx.mapAnchor ? 'your clicked map anchor' : 'the active theater'} and opens the Scenario Player.`,
      rows: [],
      actions: [
        {
          label: `Create & Launch "${prettyName}"`,
          kind: 'createScene',
          sceneName: prettyName,
          sceneFocus: focus,
        },
        {
          label: 'Ask AI to Brief Scene',
          kind: 'askAi',
          aiPrompt: `Design a concise briefing and objectives for a wargame scenario named "${prettyName}" in year ${projectedYear}.`,
        },
      ],
      followUps: ['play', 'oil routes', 'add force here'],
    };
  }

  return null;
}

export type AutocompleteCategory = 'QUERY' | 'STYLE' | 'COMMAND' | 'PLACE' | 'UNIT';

export interface AutocompleteOption {
  text: string;
  desc: string;
  runImmediately?: boolean;
  category?: AutocompleteCategory;
  select?: SelectionTarget;
  lon?: number;
  lat?: number;
}

const STYLE_AUTOCOMPLETES: Array<{ key: string; aliases: string; name: string }> = [
  { key: 'imperial', aliases: 'imperial strategy grand strategy paradox parchment engraved', name: 'Grand Strategy Folio' },
  { key: 'warroom', aliases: 'warroom war room command table night ops hoi', name: 'War Room Command' },
  { key: 'satellite', aliases: 'satellite sat hd high res real map imagery aerial satellite_ops', name: 'High-Res Satellite' },
  { key: 'maritime', aliases: 'maritime admiralty nautical sea chart', name: 'Admiralty Chart' },
  { key: 'biome', aliases: 'biome biomes weather climate', name: 'Biomes & Weather' },
  { key: 'resource', aliases: 'resource resources trade oil map', name: 'Resources & Trade' },
  { key: 'gallery', aliases: 'gallery folio painted art clean', name: 'Painted Folio' },
  { key: 'tactical', aliases: 'tactical classic slate', name: 'Tactical Slate' },
  { key: 'dusk', aliases: 'dusk pastel relief height mountain topo pastel_relief', name: 'Dusk Relief' },
];

function fuzzyMatchScore(query: string, target: string, extra = ''): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = target.toLowerCase();
  const e = extra.toLowerCase();
  if (t === q) return 1000;
  if (t.startsWith(q)) return 850 - Math.min(80, t.length - q.length);
  if (t.includes(` ${q}`)) return 720;
  if (t.includes(q)) return 600 - Math.min(60, t.length - q.length);
  if (e.includes(q)) return 460;
  // Ordered character subsequence match (fast fuzzy matching like VS Code / Raycast)
  let qi = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }
  if (qi === q.length && q.length >= 2) {
    return 260 + maxConsecutive * 25 - Math.min(80, t.length - q.length);
  }
  return 0;
}

export function getTerminalAutocompletes(
  rawInput: string,
  world: WorldState,
  activeAge: AgeEra
): AutocompleteOption[] {
  const q = rawInput.trim().toLowerCase();
  if (!q) return [];

  const out: AutocompleteOption[] = [];
  if (q === '/' || q === '?') {
    return [
      { text: '/help', desc: 'Open interactive command helper', runImmediately: true, category: 'COMMAND' },
      { text: 'path ', desc: 'Shortest rail/sea/road path between two nodes', category: 'QUERY' },
      { text: 'chokepoints', desc: 'Network bottlenecks & graph topology', runImmediately: true, category: 'QUERY' },
      { text: 'canon audit', desc: 'Duplicate clusters & canon lint health', runImmediately: true, category: 'QUERY' },
      { text: 'tech', desc: 'Tech & doctrine readiness + build queue', runImmediately: true, category: 'QUERY' },
      { text: 'oil routes', desc: 'Show oilfields & pipelines', runImmediately: true, category: 'QUERY' },
      { text: 'supply status', desc: 'Audit supplied vs cut-off units', runImmediately: true, category: 'QUERY' },
      { text: 'autowire', desc: 'Auto-wire supply & command graph links', runImmediately: true, category: 'COMMAND' },
    ];
  }

  // Smart logistics path completions: `path <A>` -> `path <A> to `, and `path <A> to <B>`
  const pathPrefix = rawInput.trim().match(/^(path|route(?:\s+from)?)\s*(.*)$/i);
  if (pathPrefix) {
    const verb = pathPrefix[1].toLowerCase().startsWith('route') ? 'route from' : 'path';
    const rest = pathPrefix[2] || '';
    const toSplit = rest.match(/^(.+?)\s+(?:to|->|→)\s*(.*)$/i);

    if (toSplit) {
      const originRaw = toSplit[1].trim();
      const destRaw = toSplit[2].trim();
      const originNode = fuzzyMatchNode(activeAge.nodes, originRaw);
      const originLabel = originNode ? originNode.name : originRaw;
      const candidates = suggestSimilarNodes(
        activeAge.nodes.filter((n) => !originNode || n.id !== originNode.id),
        destRaw,
        6
      );
      return candidates.map((n) => ({
        text: `${verb} ${originLabel} to ${n.name}`,
        desc: `Shortest logistics path → ${n.name} (${n.category})`,
        runImmediately: true,
        category: 'QUERY',
      }));
    }

    const candidates = suggestSimilarNodes(activeAge.nodes, rest, 6);
    return candidates.map((n) => ({
      text: `${verb} ${n.name} to `,
      desc: `Start route at ${n.name} (${n.category})`,
      runImmediately: false,
      category: 'PLACE',
    }));
  }

  // Smart cross-age diff completions
  if (/^(diff|compare)\b/.test(q)) {
    const sortedAges = [...world.ages].sort((a, b) => a.meta.year - b.meta.year);
    const items: AutocompleteOption[] = [];
    for (let i = 0; i < sortedAges.length; i++) {
      for (let j = i + 1; j < sortedAges.length; j++) {
        const a = sortedAges[i];
        const b = sortedAges[j];
        const cmd = `diff ${a.meta.year} ${b.meta.year}`;
        if (q === 'diff' || q === 'compare' || cmd.includes(q.replace(/^compare/, 'diff'))) {
          items.push({
            text: cmd,
            desc: `Compare ${a.name} (Yr ${a.meta.year}) → ${b.name} (Yr ${b.meta.year})`,
            runImmediately: true,
            category: 'QUERY',
          });
        }
        if (items.length >= 5) break;
      }
      if (items.length >= 5) break;
    }
    items.push({
      text: 'diff off',
      desc: 'Clear cross-age diff overlay from map',
      runImmediately: true,
      category: 'COMMAND',
    });
    return items.slice(0, 6);
  }

  // Smart doctrine / tech completions
  if (/^(doctrine|doctrines|tech)\b/.test(q)) {
    const rest = q.replace(/^(?:doctrines?|tech)\s*/, '');
    const items: AutocompleteOption[] = [
      { text: 'tech', desc: 'All powers tech & doctrine readiness', runImmediately: true, category: 'QUERY' },
      { text: 'build queue', desc: 'Strategic construction & mobilization queue', runImmediately: true, category: 'QUERY' },
      { text: 'open tech', desc: 'Jump to Powers & Tech Studio', runImmediately: true, category: 'COMMAND' },
      ...(['compact', 'turkey', 'greece', 'spain', 'france'] as const).map((f) => ({
        text: `doctrine ${f}`,
        desc: `${FACTION_LABELS[f] || f} combat/logistics modifiers & doctrines`,
        runImmediately: true,
        category: 'QUERY' as const,
      })),
    ];
    return items
      .filter((it) => !rest || it.text.includes(rest) || it.desc.toLowerCase().includes(rest))
      .slice(0, 7);
  }

  if (/^(show|hide|only)\s+/.test(q)) {
    const verb = q.split(/\s+/)[0];
    const rest = q.slice(verb.length).trim();
    if ((verb === 'show' || verb === 'hide') && (!rest || 'flows'.startsWith(rest) || 'pulses'.startsWith(rest))) {
      out.push({
        text: `${verb} flows`,
        desc: `${verb === 'show' ? 'Enable' : 'Hide'} animated living supply flows`,
        runImmediately: true,
        category: 'COMMAND',
      });
    }
    for (const [alias, meta] of Object.entries(LAYER_ALIAS_MAP)) {
      if (!rest || alias.startsWith(rest) || meta.label.toLowerCase().includes(rest)) {
        out.push({
          text: `${verb} ${alias}`,
          desc: `${verb} ${meta.label}`,
          runImmediately: true,
          category: 'COMMAND',
        });
      }
      if (out.length >= 7) break;
    }
    return out;
  }

  if (q.startsWith('style') || q.startsWith('map ')) {
    const rest = q.replace(/^(?:style|map)\s*/, '');
    const scored = STYLE_AUTOCOMPLETES.map((s) => ({
      opt: {
        text: `style ${s.key}`,
        desc: `Switch map style to ${s.name}`,
        runImmediately: true,
        category: 'STYLE' as const,
      },
      score: rest ? fuzzyMatchScore(rest, s.key, `${s.name} ${s.aliases}`) : 100,
    }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    return scored.slice(0, 9).map((x) => x.opt);
  }

  if (q.startsWith('lens')) {
    const rest = q.replace(/^lens\s*/, '');
    const opts = ['strategic', 'operational', 'economic', 'naval', 'rear', 'story', 'all', 'bare'];
    for (const l of opts) {
      if (!rest || l.startsWith(rest)) {
        out.push({ text: `lens ${l}`, desc: `Switch lens to ${l}`, runImmediately: true, category: 'STYLE' });
      }
    }
    return out.slice(0, 7);
  }

  if (q.startsWith('tab') || q.startsWith('open ')) {
    const prefix = q.startsWith('open ') ? 'open' : 'tab';
    const rest = q.replace(/^(?:tab|open)\s*/, '');
    const opts: Array<[string, string]> = [
      ['map', 'Map Canvas'],
      ['powers', 'Powers & Tech'],
      ['tech', 'Powers & Tech'],
      ['doctrine', 'Powers & Tech (Doctrines)'],
      ['build queue', 'Powers & Tech (Build Queue)'],
      ['regions', 'Regions & OOB'],
      ['timeline', 'Timeline'],
      ['transport', 'Transport & Logistics'],
      ['industry', 'Industry & Resources'],
      ['library', 'Library & Lore'],
      ['earth', 'Earth Scout'],
      ['settings', 'Settings'],
    ];
    for (const [t, label] of opts) {
      if (!rest || t.startsWith(rest) || label.toLowerCase().includes(rest)) {
        out.push({
          text: `${prefix} ${t}`,
          desc: `Open ${label}`,
          runImmediately: true,
          category: 'COMMAND',
        });
      }
      if (out.length >= 7) break;
    }
    return out;
  }

  if (q.startsWith('plan')) {
    return [
      { text: 'plan fob', desc: 'Open FOB Local Plan', runImmediately: true, category: 'COMMAND' },
      { text: 'plan port', desc: 'Open Naval Port Plan', runImmediately: true, category: 'COMMAND' },
      { text: 'plan fort', desc: 'Open Fortress Plan', runImmediately: true, category: 'COMMAND' },
      { text: 'plan airfield', desc: 'Open Airfield Plan', runImmediately: true, category: 'COMMAND' },
      { text: 'plan coastal', desc: 'Open Coastal Fort Plan', runImmediately: true, category: 'COMMAND' },
      { text: 'plan blank', desc: 'Open Blank Drafting Grid', runImmediately: true, category: 'COMMAND' },
    ];
  }

  if (q.startsWith('year') || q.startsWith('yr')) {
    return world.ages.slice(0, 6).map((a) => ({
      text: `year ${a.meta.year}`,
      desc: `Switch to ${a.name}`,
      runImmediately: true,
      category: 'QUERY',
    }));
  }

  if (q.startsWith('add') || q.startsWith('deploy') || q.startsWith('place')) {
    return [
      { text: 'add force here', desc: 'HQ + Inf + Armor + Arty + Depot', runImmediately: true, category: 'COMMAND' },
      { text: 'add turkish corps', desc: 'Full corps package at anchor', runImmediately: true, category: 'COMMAND' },
      { text: 'add greek brigade', desc: 'Brigade package at anchor', runImmediately: true, category: 'COMMAND' },
      { text: 'add depot', desc: 'Supply depot node', runImmediately: true, category: 'COMMAND' },
      { text: 'add oil', desc: 'Oilfield node', runImmediately: true, category: 'COMMAND' },
      { text: 'add fort', desc: 'Fortress node', runImmediately: true, category: 'COMMAND' },
      { text: 'add airfield', desc: 'Airfield node', runImmediately: true, category: 'COMMAND' },
    ];
  }

  // General live fuzzy autocomplete across queries, commands, all 9 styles, places, and units
  const catalog: Array<AutocompleteOption & { extra?: string }> = [
    // New Wave 1B Power Queries
    { text: 'path ', desc: 'Shortest rail/sea/road path between two nodes', category: 'QUERY', extra: 'route shortest logistics dijkstra' },
    { text: 'chokepoints', desc: 'Top network bottlenecks & graph topology', runImmediately: true, category: 'QUERY', extra: 'bottlenecks graph network spof' },
    { text: 'canon audit', desc: 'Duplicate clusters, stacks & canon lint warnings', runImmediately: true, category: 'QUERY', extra: 'contradictions duplicates health' },
    { text: 'diff ', desc: 'Compare two Ages (e.g. diff 124 142)', category: 'QUERY', extra: 'compare ages changes between' },
    { text: 'tech', desc: 'Tech & doctrine combat/logistics readiness', runImmediately: true, category: 'QUERY', extra: 'doctrine research powers' },
    { text: 'build queue', desc: 'Active strategic construction & mobilization queue', runImmediately: true, category: 'QUERY', extra: 'production strategy powers' },
    // New Wave 1B Commands
    { text: 'canon', desc: 'Open Canon & Graph Workbench modal', runImmediately: true, category: 'COMMAND', extra: 'dedupe identity lint workbench' },
    { text: 'dedupe', desc: 'Open Dedupe & Identity Workbench', runImmediately: true, category: 'COMMAND', extra: 'duplicates merge stacks' },
    { text: 'lint', desc: 'Open Canon Health Lint Workbench', runImmediately: true, category: 'COMMAND', extra: 'health warnings audit' },
    { text: 'graph workbench', desc: 'Open Graph & Choke Points Workbench', runImmediately: true, category: 'COMMAND', extra: 'chokepoints modal network' },
    { text: 'autowire', desc: 'Auto-wire missing supply, command & defense links', runImmediately: true, category: 'COMMAND', extra: 'autolink auto wire supply graph' },
    { text: 'flows', desc: 'Toggle animated living supply flows', runImmediately: true, category: 'COMMAND', extra: 'pulses living flows animate supply' },
    { text: 'save disk', desc: 'Save local disk backup archive', runImmediately: true, category: 'COMMAND', extra: 'backup disk save local sync disk' },
    // Core Queries & Commands
    { text: 'oil routes', desc: 'Find oilfields & pipelines + status', runImmediately: true, category: 'QUERY' },
    { text: `oil status year ${activeAge.meta.year}`, desc: 'Oil output projection', runImmediately: true, category: 'QUERY' },
    { text: 'supply status', desc: 'Audit supplied vs cut-off units', runImmediately: true, category: 'QUERY' },
    { text: 'oob', desc: 'Forces & personnel breakdown', runImmediately: true, category: 'QUERY' },
    { text: 'rail', desc: 'Rail corridors & km', runImmediately: true, category: 'QUERY' },
    { text: 'fronts', desc: 'Active & coupled frontlines', runImmediately: true, category: 'QUERY' },
    { text: 'forts', desc: 'Fortresses & attached plans', runImmediately: true, category: 'QUERY' },
    { text: 'status', desc: 'World overview & metrics', runImmediately: true, category: 'QUERY' },
    { text: 'setup scene ', desc: 'Build a playable scenario', category: 'QUERY' },
    { text: 'auto repair', desc: 'Fix graph & ref invariants', runImmediately: true, category: 'COMMAND' },
    // All 9 Map Styles
    ...STYLE_AUTOCOMPLETES.map((s) => ({
      text: `style ${s.key}`,
      desc: `Map Style: ${s.name}`,
      runImmediately: true,
      category: 'STYLE' as const,
      extra: `${s.name} ${s.aliases}`,
    })),
  ];

  const scored: Array<{ opt: AutocompleteOption; score: number }> = [];
  for (const item of catalog) {
    const score = fuzzyMatchScore(q, item.text, `${item.desc} ${item.extra || ''}`);
    if (score > 0) {
      scored.push({
        opt: {
          text: item.text,
          desc: item.desc,
          runImmediately: item.runImmediately,
          category: item.category,
        },
        score,
      });
    }
  }

  // Quick Place & Unit fuzzy completions when query is >= 2 chars
  if (q.length >= 2) {
    let placesAdded = 0;
    for (const n of activeAge.nodes) {
      const sc = fuzzyMatchScore(q, n.name, `${n.category} ${(n.aliases || []).join(' ')}`);
      if (sc >= 500) {
        scored.push({
          opt: {
            text: n.name,
            desc: `${n.category}${n.faction ? ` · ${FACTION_LABELS[n.faction] || n.faction}` : ''}`,
            runImmediately: true,
            category: 'PLACE',
            select: { kind: 'node', id: n.id },
            lon: n.lon,
            lat: n.lat,
          },
          score: sc - 85,
        });
        placesAdded++;
        if (placesAdded >= 3) break;
      }
    }

    let unitsAdded = 0;
    for (const u of activeAge.units) {
      const sc = fuzzyMatchScore(q, u.label, `${FACTION_LABELS[u.side] || u.side} ${u.type}`);
      if (sc >= 540) {
        scored.push({
          opt: {
            text: u.label,
            desc: `${FACTION_LABELS[u.side] || u.side} · ${u.type.toUpperCase()} ${u.echelon}`,
            runImmediately: true,
            category: 'UNIT',
            select: { kind: 'unit', id: u.id },
            lon: u.lon,
            lat: u.lat,
          },
          score: sc - 105,
        });
        unitsAdded++;
        if (unitsAdded >= 2) break;
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.opt.text.localeCompare(b.opt.text));
  const seenText = new Set<string>();
  for (const s of scored) {
    if (seenText.has(s.opt.text)) continue;
    seenText.add(s.opt.text);
    out.push(s.opt);
    if (out.length >= 8) break;
  }
  return out;
}
