import { FACTION_LABELS } from '../data/seedWorld';
import { polylineKm } from '../utils/geo';
import { analyzeSupplyNetwork } from './graph';
import { computeNodeMetrics, DEFAULT_GROWTH_CONFIG, formatPopulationK, parseNumericStrength } from './math';
import type { KernelUiAction } from './kernel';
import type {
  AgeEra,
  FactionId,
  LayerKey,
  LineCategory,
  LonLat,
  NodeCategory,
  SelectionTarget,
  WorldState,
} from './types';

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
}

export interface TerminalActionChip {
  label: string;
  kind: 'ui' | 'layer' | 'supplyMode' | 'openPlan' | 'createScene' | 'switchAge' | 'runCommand' | 'askAi';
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
      { label: 'Show Oil Layer', cmd: 'show oil', hint: 'Turn on oil & energy overlays' },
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

export function parseAndRunTerminalQuery(
  rawInput: string,
  world: WorldState,
  activeAge: AgeEra,
  ctx: { mapAnchor: LonLat | null }
): TerminalReport | null {
  const input = rawInput.trim();
  if (!input) return null;
  const lower = input.toLowerCase();

  // Ignore clear creation/placement verbs unless asking to "setup scene" / "new scenario"
  if (/^(add|place|deploy|spawn|put|drop|build|stage)\b/.test(lower) && !/\b(scene|scenario)\b/.test(lower)) {
    return null;
  }

  const reqYear = extractYear(lower);
  const { age: targetAge, exactMatch, projectedYear } = resolveAgeForYear(world, activeAge, reqYear);
  const yearBadge = exactMatch
    ? `${targetAge.name} · Yr ${projectedYear}`
    : `Projected Yr ${projectedYear} (from Yr ${activeAge.meta.year})`;
  const growth = targetAge.growth || DEFAULT_GROWTH_CONFIG;
  const facFilter = detectFaction(lower);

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

export interface AutocompleteOption {
  text: string;
  desc: string;
  runImmediately?: boolean;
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
      { text: '/help', desc: 'Open interactive command helper', runImmediately: true },
      { text: 'oil routes', desc: 'Show oilfields & pipelines', runImmediately: true },
      { text: 'supply status', desc: 'Audit supplied vs cut-off units', runImmediately: true },
      { text: 'add force here', desc: 'Deploy coherent force at anchor', runImmediately: true },
      { text: 'setup scene ', desc: 'Create a playable wargame scene' },
      { text: 'plan fob', desc: 'Open Local Plan Studio (FOB)', runImmediately: true },
      { text: 'status', desc: 'Active year & theater overview', runImmediately: true },
    ];
  }

  if (/^(show|hide|only)\s+/.test(q)) {
    const verb = q.split(/\s+/)[0];
    const rest = q.slice(verb.length).trim();
    for (const [alias, meta] of Object.entries(LAYER_ALIAS_MAP)) {
      if (!rest || alias.startsWith(rest)) {
        out.push({ text: `${verb} ${alias}`, desc: `${verb} ${meta.label}`, runImmediately: true });
      }
      if (out.length >= 7) break;
    }
    return out;
  }

  if (q.startsWith('style')) {
    const opts = ['tactical', 'maritime', 'biome', 'resource', 'gallery'];
    for (const s of opts) out.push({ text: `style ${s}`, desc: `Switch map style to ${s}`, runImmediately: true });
    return out.slice(0, 6);
  }

  if (q.startsWith('lens')) {
    const opts = ['strategic', 'operational', 'economic', 'naval', 'rear', 'story', 'all', 'bare'];
    for (const l of opts) out.push({ text: `lens ${l}`, desc: `Switch lens to ${l}`, runImmediately: true });
    return out.slice(0, 6);
  }

  if (q.startsWith('tab')) {
    const opts = ['map', 'powers', 'regions', 'timeline', 'earth', 'settings'];
    for (const t of opts) out.push({ text: `tab ${t}`, desc: `Open ${t} studio`, runImmediately: true });
    return out;
  }

  if (q.startsWith('plan')) {
    return [
      { text: 'plan fob', desc: 'Open FOB Local Plan', runImmediately: true },
      { text: 'plan port', desc: 'Open Naval Port Plan', runImmediately: true },
      { text: 'plan fort', desc: 'Open Fortress Plan', runImmediately: true },
      { text: 'plan airfield', desc: 'Open Airfield Plan', runImmediately: true },
      { text: 'plan coastal', desc: 'Open Coastal Fort Plan', runImmediately: true },
      { text: 'plan blank', desc: 'Open Blank Drafting Grid', runImmediately: true },
    ];
  }

  if (q.startsWith('year') || q.startsWith('yr')) {
    return world.ages.slice(0, 6).map((a) => ({
      text: `year ${a.meta.year}`,
      desc: `Switch to ${a.name}`,
      runImmediately: true,
    }));
  }

  if (q.startsWith('add') || q.startsWith('deploy') || q.startsWith('place')) {
    return [
      { text: 'add force here', desc: 'HQ + Inf + Armor + Arty + Depot', runImmediately: true },
      { text: 'add turkish corps', desc: 'Full corps package at anchor', runImmediately: true },
      { text: 'add greek brigade', desc: 'Brigade package at anchor', runImmediately: true },
      { text: 'add depot', desc: 'Supply depot node', runImmediately: true },
      { text: 'add oil', desc: 'Oilfield node', runImmediately: true },
      { text: 'add fort', desc: 'Fortress node', runImmediately: true },
      { text: 'add airfield', desc: 'Airfield node', runImmediately: true },
    ];
  }

  // Fallback prefix matches against common quick queries
  const starters: AutocompleteOption[] = [
    { text: 'oil routes', desc: 'Find oilfields & pipelines + status', runImmediately: true },
    { text: `oil status year ${activeAge.meta.year}`, desc: 'Oil output projection', runImmediately: true },
    { text: 'supply status', desc: 'Audit supplied vs cut-off units', runImmediately: true },
    { text: 'oob', desc: 'Forces & personnel breakdown', runImmediately: true },
    { text: 'rail', desc: 'Rail corridors & km', runImmediately: true },
    { text: 'fronts', desc: 'Active & coupled frontlines', runImmediately: true },
    { text: 'forts', desc: 'Fortresses & attached plans', runImmediately: true },
    { text: 'status', desc: 'World overview & metrics', runImmediately: true },
    { text: 'setup scene ', desc: 'Build a playable scenario' },
    { text: 'auto repair', desc: 'Fix graph & ref invariants', runImmediately: true },
  ];
  for (const s of starters) {
    if (s.text.startsWith(q) || s.desc.toLowerCase().includes(q)) {
      out.push(s);
    }
    if (out.length >= 6) break;
  }
  return out;
}
