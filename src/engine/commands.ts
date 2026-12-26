import { FACTION_LABELS } from '../data/seedWorld';
import { clampLonLat } from './invariants';
import type { KernelUiAction } from './kernel';
import { LAYER_ALIAS_MAP } from './terminal';
import type {
  FactionId,
  LayerKey,
  LensId,
  LocalPlanTemplateId,
  LonLat,
  MapNode,
  MapStyleId,
  MilitaryUnit,
  NodeCategory,
  RelationType,
  UnitType,
  WorkspaceTab,
} from './types';

export type ForceSize = 'battlegroup' | 'brigade' | 'division' | 'corps';

export interface CoherentForceSpec {
  groupName: string;
  side: FactionId;
  size: ForceSize;
  anchor: LonLat;
  depot: Omit<MapNode, 'id'>;
  units: Array<Omit<MilitaryUnit, 'id'>>;
  /** Indices into `units` and `'depot'` for wired relational edges */
  edges: Array<{
    from: 'depot' | number;
    to: number;
    relation: RelationType;
    label?: string;
  }>;
}

export type CanonWorkbenchTab = 'dedupe' | 'graph' | 'diff' | 'lint';

export type ParsedDeterministicCommand =
  | { kind: 'createForce'; label: string; spec: CoherentForceSpec }
  | { kind: 'placeUnit'; label: string; unit: Omit<MilitaryUnit, 'id'> }
  | { kind: 'placeNode'; label: string; node: Omit<MapNode, 'id'> }
  | { kind: 'toggleSupplyMode'; label: string; forceState?: boolean }
  | { kind: 'setLayers'; label: string; mode: 'show' | 'hide' | 'only'; keys: LayerKey[] }
  | { kind: 'repairIntegrity'; label: string }
  | { kind: 'openLocalPlan'; label: string; templateId?: LocalPlanTemplateId }
  | { kind: 'openCanonWorkbench'; label: string; initialTab?: CanonWorkbenchTab }
  | { kind: 'autoWireGraph'; label: string }
  | { kind: 'toggleSupplyFlows'; label: string; forceState?: boolean }
  | { kind: 'setAgeDiff'; label: string; fromYear?: number; toYear?: number; clear?: boolean }
  | { kind: 'saveDiskBackup'; label: string }
  | { kind: 'uiAction'; label: string; action: KernelUiAction };

const FACTION_KEYWORDS: Array<[RegExp, FactionId]> = [
  [/\b(turkey|turkish|ottoman|anatolia|ankara)\b/i, 'turkey'],
  [/\b(greece|greek|hellenic|athens)\b/i, 'greece'],
  [/\b(spain|spanish|iberia|madrid)\b/i, 'spain'],
  [/\b(france|french|paris)\b/i, 'france'],
  [/\b(compact|coalition|allied|west)\b/i, 'compact'],
  [/\b(other|neutral|local|independent)\b/i, 'other'],
];

const STYLE_KEYWORDS: Array<[RegExp, MapStyleId, string]> = [
  [/\b(imperial|strategy|grand\s+strategy|paradox|parchment|engraved)\b/i, 'imperial', 'Grand Strategy Folio'],
  [/\b(warroom|war\s+room|command\s+table|night\s+ops|hoi)\b/i, 'warroom', 'War Room Command'],
  [/\b(satellite_ops|satellite|sat|hd|high\s+res|real\s+map|imagery|aerial)\b/i, 'satellite_ops', 'High-Res Satellite'],
  [/\b(maritime|admiralty|nautical|sea)\b/i, 'maritime', 'Admiralty Chart'],
  [/\b(biome|biomes|weather|climate)\b/i, 'biome', 'Biomes & Weather'],
  [/\b(resource|resources|trade|oil\s+map)\b/i, 'resource', 'Resources & Trade'],
  [/\b(gallery|folio|painted|art)\b/i, 'gallery', 'Painted Folio'],
  [/\b(tactical|classic|war)\b/i, 'tactical', 'Tactical Slate'],
  [/\b(pastel_relief|dusk|pastel|relief|height|mountain|topo)\b/i, 'pastel_relief', 'Dusk Relief'],
];

export function detectFactionFromText(text: string, fallback: string): FactionId {
  for (const [re, fac] of FACTION_KEYWORDS) {
    if (re.test(text)) return fac;
  }
  const valid: FactionId[] = ['compact', 'turkey', 'greece', 'spain', 'france', 'other', 'plan'];
  return valid.includes(fallback as FactionId) ? (fallback as FactionId) : 'compact';
}

/**
 * Generates a doctrinally coherent, spatially arranged force package anchored at `[lon, lat]`
 * with pre-wired `commands` (HQ -> combat units) and `supplies` (Depot -> HQ & units) edges.
 */
export function buildCoherentForceSpec(
  size: ForceSize,
  side: FactionId,
  rawLon: number,
  rawLat: number
): CoherentForceSpec {
  const [lon, lat] = clampLonLat(rawLon, rawLat);
  const cosLat = Math.max(0.35, Math.cos((lat * Math.PI) / 180));
  // Tactical spacing (~26-38 km so counters remain visually crisp and linked at theater zoom)
  const dx = 0.34 / cosLat;
  const dy = 0.24;

  const sideName = (FACTION_LABELS[side] || side).split(' ')[0];
  const echelonMap: Record<ForceSize, { hq: string; line: string; title: string; infStr: string; mechStr: string; artyStr: string }> = {
    battlegroup: { hq: 'II', line: 'II', title: 'Battlegroup', infStr: '3,200', mechStr: '2,400', artyStr: '1,200' },
    brigade: { hq: 'X', line: 'X', title: 'Brigade', infStr: '4,800', mechStr: '3,600', artyStr: '1,800' },
    division: { hq: 'XX', line: 'X', title: 'Division', infStr: '11,000', mechStr: '7,500', artyStr: '3,400' },
    corps: { hq: 'XXX', line: 'XX', title: 'Corps', infStr: '16,000', mechStr: '11,500', artyStr: '5,200' },
  };
  const cfg = echelonMap[size];
  const groupName = `${sideName} ${cfg.title}`;

  const depotPos = clampLonLat(lon - dx * 0.9, lat - dy * 0.85);
  const hqPos = clampLonLat(lon, lat);
  const vanguard1 = clampLonLat(lon + dx * 0.85, lat + dy * 0.55);
  const vanguard2 = clampLonLat(lon + dx * 0.95, lat - dy * 0.45);
  const artyPos = clampLonLat(lon - dx * 0.55, lat + dy * 0.65);

  const depot: Omit<MapNode, 'id'> = {
    category: 'depot',
    name: `${sideName} Fwd Depot`,
    lon: depotPos[0],
    lat: depotPos[1],
    faction: side,
    tier: 2,
    radiusKm: 240,
    notes: `Logistics hub supporting ${groupName}.`,
    reviewStatus: 'canon',
  };

  const units: Array<Omit<MilitaryUnit, 'id'>> = [
    {
      side,
      type: 'hq',
      echelon: cfg.hq,
      label: `${sideName} ${cfg.title} HQ`,
      lon: hqPos[0],
      lat: hqPos[1],
      strength: size === 'corps' ? '4,500' : '1,800',
      rangeKm: 0,
      showRing: false,
      notes: `Command echelon for ${groupName}.`,
      isDraft: false,
      reviewStatus: 'canon',
    },
    {
      side,
      type: 'inf',
      echelon: cfg.line,
      label: `${sideName} 1st Inf`,
      lon: vanguard1[0],
      lat: vanguard1[1],
      strength: cfg.infStr,
      rangeKm: 0,
      showRing: false,
      notes: `Line infantry component of ${groupName}.`,
      isDraft: false,
      reviewStatus: 'canon',
    },
    {
      side,
      type: 'mech',
      echelon: cfg.line,
      label: `${sideName} Armor Det`,
      lon: vanguard2[0],
      lat: vanguard2[1],
      strength: cfg.mechStr,
      rangeKm: 0,
      showRing: false,
      notes: `Mobile armored element of ${groupName}.`,
      isDraft: false,
      reviewStatus: 'canon',
    },
    {
      side,
      type: 'arty',
      echelon: size === 'corps' ? 'X' : 'III',
      label: `${sideName} Fire Support`,
      lon: artyPos[0],
      lat: artyPos[1],
      strength: cfg.artyStr,
      rangeKm: 0,
      showRing: false,
      notes: `Artillery support battery of ${groupName}.`,
      isDraft: false,
      reviewStatus: 'canon',
    },
  ];

  // Corps adds a second infantry formation on the opposite flank + air cover
  if (size === 'corps') {
    const flankPos = clampLonLat(lon + dx * 0.1, lat + dy * 1.15);
    units.push({
      side,
      type: 'inf',
      echelon: 'XX',
      label: `${sideName} 2nd Inf`,
      lon: flankPos[0],
      lat: flankPos[1],
      strength: '14,500',
      rangeKm: 0,
      showRing: false,
      notes: `Flank infantry division of ${groupName}.`,
      isDraft: false,
      reviewStatus: 'canon',
    });
  }

  const edges: CoherentForceSpec['edges'] = [
    // Depot supplies HQ + Artillery directly, and HQ supplies vanguard units (multi-hop!)
    { from: 'depot', to: 0, relation: 'supplies', label: 'Primary Supply' },
    { from: 'depot', to: 3, relation: 'supplies', label: 'Ammo Supply' },
    { from: 0, to: 1, relation: 'commands' },
    { from: 0, to: 2, relation: 'commands' },
    { from: 0, to: 3, relation: 'commands' },
    { from: 0, to: 1, relation: 'supplies' },
    { from: 0, to: 2, relation: 'supplies' },
  ];

  if (size === 'corps') {
    edges.push(
      { from: 0, to: 4, relation: 'commands' },
      { from: 0, to: 4, relation: 'supplies' }
    );
  }

  return { groupName, side, size, anchor: [lon, lat], depot, units, edges };
}

/**
 * Parses fast, zero-latency deterministic commands from Verd-Bar.
 * Returns `null` when the prompt should fall through to fuzzy search or AI Co-Pilot.
 */
export function parseDeterministicCommand(
  rawInput: string,
  ctx: {
    anchor: LonLat | null;
    defaultFaction: string;
  }
): ParsedDeterministicCommand | null {
  const input = rawInput.trim();
  if (!input) return null;
  const lower = input.toLowerCase();

  // 1. Utility commands (no anchor required)
  // Living Supply Flows (checked before toggleSupplyMode & show/hide layers)
  if (/^(show|enable|on|start)\s+(?:supply\s+|living\s+)?(flows?|pulses?)$/.test(lower) || /^(?:supply\s+|living\s+)?(flows?|pulses?)\s+on$/.test(lower)) {
    return { kind: 'toggleSupplyFlows', label: 'Enable Living Supply Flows', forceState: true };
  }
  if (/^(hide|disable|off|stop)\s+(?:supply\s+|living\s+)?(flows?|pulses?)$/.test(lower) || /^(?:supply\s+|living\s+)?(flows?|pulses?)\s+off$/.test(lower)) {
    return { kind: 'toggleSupplyFlows', label: 'Hide Living Supply Flows', forceState: false };
  }
  if (/^(?:toggle\s+)?(?:living\s+|supply\s+)?(flows?|pulses?)$/.test(lower) || /^animate\s+(?:supply|flows?|pulses?)$/.test(lower)) {
    return { kind: 'toggleSupplyFlows', label: 'Toggle Living Supply Flows' };
  }

  // Canon Workbench & Identity/Dedupe/Lint/Graph modal
  const canonWorkbenchMatch = lower.match(
    /^(?:open\s+)?(dedupe|duplicates|deduplicate|identity|canon|lint|canon\s+lint|graph\s+workbench|graph\s+modal|chokepoints?\s+modal|bottlenecks?\s+modal|diff\s+workbench|diff\s+modal)(?:\s+(?:workbench|modal|panel))?$/
  );
  if (canonWorkbenchMatch) {
    const key = canonWorkbenchMatch[1].replace(/\s+/g, ' ');
    let initialTab: CanonWorkbenchTab | undefined;
    let label = 'Open Canon Workbench';
    if (key === 'dedupe' || key === 'duplicates' || key === 'deduplicate' || key === 'identity') {
      initialTab = 'dedupe';
      label = 'Open Canon Workbench (Dedupe & Identity)';
    } else if (key === 'lint' || key === 'canon lint') {
      initialTab = 'lint';
      label = 'Open Canon Workbench (Health Lint)';
    } else if (key.startsWith('graph') || key.startsWith('chokepoint') || key.startsWith('bottleneck')) {
      initialTab = 'graph';
      label = 'Open Canon Workbench (Graph & Choke Points)';
    } else if (key.startsWith('diff')) {
      initialTab = 'diff';
      label = 'Open Canon Workbench (Cross-Age Diff)';
    }
    return { kind: 'openCanonWorkbench', label, initialTab };
  }

  // Smart Auto-Wire Graph Links
  if (/^(?:auto[\s-]?(?:link|wire)(?:\s+(?:graph|supply|links|relations))?|wire\s+(?:supply|graph|links|relations))$/.test(lower)) {
    return { kind: 'autoWireGraph', label: 'Auto-Wire Supply & Command Graph' };
  }

  // Cross-Age Diff overlay control
  if (/^(?:diff\s+(?:off|clear|none|reset)|(?:clear|hide|close|stop|disable)\s+(?:age\s+)?diff)$/.test(lower)) {
    return { kind: 'setAgeDiff', label: 'Clear Cross-Age Diff Overlay', clear: true };
  }
  const diffYearsMatch = lower.match(
    /^(?:diff|compare)\s+(?:(?:year|yr|y)\s*)?(-?\d{1,4})(?:\s*(?:to|vs|and|->|→|-|,)\s*|\s+)(?:(?:year|yr|y)\s*)?(-?\d{1,4})$/
  );
  if (diffYearsMatch) {
    const fromYear = Number(diffYearsMatch[1]);
    const toYear = Number(diffYearsMatch[2]);
    return {
      kind: 'setAgeDiff',
      label: `Compare Ages: Yr ${fromYear} → Yr ${toYear}`,
      fromYear,
      toYear,
    };
  }

  // Local Disk Backup
  if (/^(?:save(?:\s+to)?\s+(?:disk|local|backup)|backup(?:\s+to)?\s+(?:disk|local)|sync(?:\s+to)?\s+(?:disk|local)|disk\s+backup|local\s+backup)$/.test(lower)) {
    return { kind: 'saveDiskBackup', label: 'Save Backup to Local Disk' };
  }

  if (/^(toggle\s+)?(supply|logistics|supply\s*mode|supply\s*view|cmd\s*view)$/.test(lower)) {
    return { kind: 'toggleSupplyMode', label: 'Toggle Supply & Command View' };
  }
  if (/^(show|enable|on)\s+(supply|logistics)/.test(lower)) {
    return { kind: 'toggleSupplyMode', label: 'Enable Supply & Command View', forceState: true };
  }
  if (/^(hide|disable|off)\s+(supply|logistics)/.test(lower)) {
    return { kind: 'toggleSupplyMode', label: 'Hide Supply & Command View', forceState: false };
  }
  if (/^(auto\s*repair|repair|fix\s*(graph|invariants|integrity)|audit\s*repair)$/.test(lower)) {
    return { kind: 'repairIntegrity', label: 'Auto-Repair Graph Invariants' };
  }
  if (/^(undo)$/.test(lower)) {
    return { kind: 'uiAction', label: 'Undo', action: { kind: 'undo', label: 'Undo' } };
  }
  if (/^(redo)$/.test(lower)) {
    return { kind: 'uiAction', label: 'Redo', action: { kind: 'redo', label: 'Redo' } };
  }
  if (/^(new\s*turn|create\s*turn|next\s*turn)$/.test(lower)) {
    return {
      kind: 'uiAction',
      label: 'Create New Turn',
      action: { kind: 'createTurn', label: 'Create Turn' },
    };
  }
  if (/^(play|scenario|wargame|play\s*scenario|open\s*scenario)$/.test(lower)) {
    return {
      kind: 'uiAction',
      label: 'Open Scenario Player',
      action: { kind: 'launchScenario', label: 'Scenario Player' },
    };
  }
  const planMatch = lower.match(/^(?:open\s+|new\s+|create\s+)?(?:local\s*)?(?:plan|blueprint|studio)(?:\s+(fob|fort|fortress|citadel|port|harbor|harbour|airfield|strip|coastal|blank))?$/);
  if (planMatch) {
    const rawTpl = planMatch[1];
    let templateId: LocalPlanTemplateId | undefined;
    let label = 'Open Local Plan Studio';
    if (rawTpl === 'fob') {
      templateId = 'fob';
      label = 'Open Local Plan Studio (FOB)';
    } else if (rawTpl === 'fort' || rawTpl === 'fortress' || rawTpl === 'citadel') {
      templateId = 'inland_fort';
      label = 'Open Local Plan Studio (Fortress)';
    } else if (rawTpl === 'port' || rawTpl === 'harbor' || rawTpl === 'harbour') {
      templateId = 'port';
      label = 'Open Local Plan Studio (Port)';
    } else if (rawTpl === 'airfield' || rawTpl === 'strip') {
      templateId = 'airfield';
      label = 'Open Local Plan Studio (Airfield)';
    } else if (rawTpl === 'coastal') {
      templateId = 'coastal_fort';
      label = 'Open Local Plan Studio (Coastal Fort)';
    } else if (rawTpl === 'blank') {
      templateId = 'blank';
      label = 'Open Local Plan Studio (Blank)';
    }
    return { kind: 'openLocalPlan', label, templateId };
  }
  if (/^(style|map)\s+/.test(lower)) {
    for (const [re, styleId, label] of STYLE_KEYWORDS) {
      if (re.test(lower)) {
        return {
          kind: 'uiAction',
          label: `Switch style to ${label}`,
          action: { kind: 'setMapStyle', label, mapStyle: styleId },
        };
      }
    }
  }

  // Studio Tab switching
  const tabMatch = lower.match(
    /^(?:tab|open|go\s+to)\s+(map|powers|tech|doctrine|doctrines|build\s*queue|regions|oob|timeline|transport|logistics|industry|resources|library|docs|lore|earth|scout|settings)$/
  );
  if (tabMatch) {
    const rawTab = tabMatch[1].replace(/\s+/g, ' ');
    const tabMap: Record<string, [WorkspaceTab, string]> = {
      map: ['map', 'Map Canvas'],
      transport: ['transport', 'Transport'],
      logistics: ['transport', 'Transport'],
      industry: ['industry', 'Industry'],
      resources: ['industry', 'Industry'],
      powers: ['powers', 'Powers & Tech'],
      tech: ['powers', 'Powers & Tech'],
      doctrine: ['powers', 'Powers & Tech'],
      doctrines: ['powers', 'Powers & Tech'],
      'build queue': ['powers', 'Powers & Tech'],
      buildqueue: ['powers', 'Powers & Tech'],
      regions: ['regions', 'Regions & OOB'],
      oob: ['regions', 'Regions & OOB'],
      timeline: ['timeline', 'Timeline'],
      library: ['library', 'Library'],
      docs: ['library', 'Library'],
      lore: ['library', 'Library'],
      earth: ['earth', 'Earth Scout'],
      scout: ['earth', 'Earth Scout'],
      settings: ['settings', 'Settings'],
    };
    const [tab, label] = tabMap[rawTab];
    return { kind: 'uiAction', label: `Open ${label}`, action: { kind: 'openTab', label, tab } };
  }

  // Cartographic Lens switching
  const lensMatch = lower.match(/^lens\s+(strategic|operational|economic|naval|rear|story|fourth|all|bare)$/);
  if (lensMatch) {
    const lens = lensMatch[1] as LensId;
    return { kind: 'uiAction', label: `Switch lens to ${lens}`, action: { kind: 'setLens', label: lens, lens } };
  }

  // Layer visibility control: show / hide / only <alias>
  const layerMatch = lower.match(/^(show|hide|only)\s+([a-z\s]+)$/);
  if (layerMatch) {
    const mode = layerMatch[1] as 'show' | 'hide' | 'only';
    const alias = layerMatch[2].trim();
    if (alias === 'all' && mode === 'show') {
      return { kind: 'uiAction', label: 'Show all layers', action: { kind: 'setLens', label: 'all', lens: 'all' } };
    }
    const found = LAYER_ALIAS_MAP[alias];
    if (found) {
      return {
        kind: 'setLayers',
        label: `${mode === 'hide' ? 'Hide' : mode === 'only' ? 'Isolate' : 'Show'} ${found.label}`,
        mode,
        keys: found.keys,
      };
    }
  }

  // 2. Placement / Force commands (require an anchor OR default to Thrace theater center 26.5, 41.2)
  const hasActionVerb = /\b(add|place|deploy|spawn|create|put|drop|build|stage)\b/.test(lower);
  if (!hasActionVerb) return null;

  // Reject clearly open-ended AI prompts ("add something realistic considering supply..." / "?")
  if (lower.includes('?') || lower.split(/\s+/).length > 9) return null;

  const targetCoord: LonLat = ctx.anchor ? clampLonLat(ctx.anchor[0], ctx.anchor[1]) : [26.5, 41.2];
  const side = detectFactionFromText(lower, ctx.defaultFaction);
  const sideName = (FACTION_LABELS[side] || side).split(' ')[0];

  // 2a. Coherent Force Packages
  if (/\b(coherent\s*force|force|task\s*force|battlegroup|battle\s*group|brigade|corps|division|army\s*group)\b/.test(lower)) {
    let size: ForceSize = 'brigade';
    if (/\bcorps\b/.test(lower)) size = 'corps';
    else if (/\bdivision\b/.test(lower)) size = 'division';
    else if (/\b(battlegroup|battle\s*group|task\s*force)\b/.test(lower)) size = 'battlegroup';
    const spec = buildCoherentForceSpec(size, side, targetCoord[0], targetCoord[1]);
    return {
      kind: 'createForce',
      label: `Deploy ${spec.groupName} (HQ + units + depot + links)`,
      spec,
    };
  }

  // 2b. Single Node Installations
  const nodeMatchers: Array<[RegExp, NodeCategory, string]> = [
    [/\b(depot|supply\s*hub|logistics|warehouse)\b/, 'depot', 'Supply Depot'],
    [/\b(fort|fortress|citadel|bunker|strongpoint)\b/, 'fort', 'Fortress'],
    [/\b(base|naval\s*base|port|harbor)\b/, 'base', 'Naval Base'],
    [/\b(airfield|airbase|airport|strip)\b/, 'airfield', 'Airfield'],
    [/\b(industry|factory|mill|steel|plant)\b/, 'industry', 'Industrial Complex'],
    [/\b(oil|refinery|pipeline|well)\b/, 'oil', 'Oil Facility'],
    [/\b(city|town|settlement|village|place)\b/, 'place', 'Settlement'],
    [/\b(crossing|bridge|ford)\b/, 'crossing', 'Crossing'],
  ];

  for (const [re, category, pretty] of nodeMatchers) {
    if (re.test(lower)) {
      return {
        kind: 'placeNode',
        label: `Place ${sideName} ${pretty}`,
        node: {
          category,
          name: `${sideName} ${pretty}`,
          lon: targetCoord[0],
          lat: targetCoord[1],
          faction: side,
          tier: category === 'place' ? 1 : 2,
          radiusKm: category === 'depot' || category === 'base' ? 240 : undefined,
          notes: 'Placed via Verd-Bar deterministic command.',
          reviewStatus: 'canon',
        },
      };
    }
  }

  // 2c. Single Unit Counters
  const unitMatchers: Array<[RegExp, UnitType, string, string, string]> = [
    [/\b(hq|headquarters|command)\b/, 'hq', 'XX', 'HQ', '2,000'],
    [/\b(mech|mechanized|armor|armored|tank|panzer)\b/, 'mech', 'X', 'Mech Bde', '4,200'],
    [/\b(arty|artillery|battery|howitzer|gun)\b/, 'arty', 'III', 'Artillery', '1,800'],
    [/\b(rocket|mlrs)\b/, 'rocket', 'III', 'Rocket Bn', '1,400'],
    [/\b(air|wing|squadron|fighter|bomber)\b/, 'air', 'X', 'Air Wing', '1,600'],
    [/\b(naval|fleet|ship|navy|squadron)\b/, 'naval', 'XX', 'Task Force', '3,500'],
    [/\b(marine|amphib)\b/, 'marine', 'X', 'Marine Bde', '4,000'],
    [/\b(garrison|guard|militia)\b/, 'garrison', 'II', 'Garrison', '3,200'],
    [/\b(unit|inf|infantry|troops|regiment)\b/, 'inf', 'X', 'Infantry', '5,000'],
  ];

  for (const [re, unitType, echelon, pretty, strength] of unitMatchers) {
    if (re.test(lower)) {
      return {
        kind: 'placeUnit',
        label: `Place ${sideName} ${pretty}`,
        unit: {
          side,
          type: unitType,
          echelon,
          label: `${sideName} ${pretty}`,
          lon: targetCoord[0],
          lat: targetCoord[1],
          strength,
          rangeKm: 0,
          showRing: false,
          notes: 'Placed via Verd-Bar deterministic command.',
          isDraft: false,
          reviewStatus: 'canon',
        },
      };
    }
  }

  return null;
}
