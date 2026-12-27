/**
 * Living Organism Engine (Layer 1 — pure, headless, deterministic)
 * ================================================================
 * Powers the focused "Living World" play mode entered from the Atlas Main Menu Hub.
 *
 * Unlike sandbox editing, the creator plays through high-level Realm Directives,
 * multi-stage unfolding Situations, and Faction Agendas while the engine couples
 * graph logistics (supply & choke points), industry, seasonal growth laws, and
 * physical map manifestation into a single living loop.
 */
import { makeId } from '../utils/geo';
import { analyzeNetworkBottlenecks, analyzeSupplyNetwork } from './graph';
import type {
  AgeEra,
  FactionId,
  LivingChronicleEntry,
  LivingDirectiveId,
  LivingFactionAgenda,
  LivingGrowthLaw,
  LivingOrganismPulse,
  LivingOrganismState,
  LivingSituation,
  ManifestLogEntry,
  ManifestRecipe,
  WorldMemoryEntry,
} from './types';

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function postureFromTrust(trust: number): LivingFactionAgenda['posture'] {
  if (trust >= 68) return 'cooperative';
  if (trust >= 46) return 'watchful';
  if (trust >= 28) return 'strained';
  return 'hostile';
}

export interface LivingDirectiveMeta {
  id: LivingDirectiveId;
  label: string;
  shortLabel: string;
  summary: string;
  effectHint: string;
  lawBoosts: Record<string, number>;
}

export const LIVING_DIRECTIVE_META: Record<LivingDirectiveId, LivingDirectiveMeta> = {
  fortify_frontiers: {
    id: 'fortify_frontiers',
    label: 'Fortify Frontiers',
    shortLabel: 'Fortify',
    summary: 'Harden border approaches, raise watch stations, and stock forward fuel reserves.',
    effectHint: 'Boosts forts, watch stations & depots · raises border tension slightly',
    lawBoosts: {
      'law-frontier-fort': 2.6,
      'law-coastal-watch': 2.0,
      'law-fuel-depot': 1.8,
      'law-hamlet': 0.7,
    },
  },
  rail_and_industry: {
    id: 'rail_and_industry',
    label: 'Rail & Heavy Industry',
    shortLabel: 'Industry',
    summary: 'Prioritize trunk railways, marshalling yards, and industrial works between key towns.',
    effectHint: 'Boosts railways, industry & roads · eases logistics crises',
    lawBoosts: {
      'law-rail': 2.8,
      'law-industry': 2.5,
      'law-roads': 1.7,
      'law-fuel-depot': 1.4,
    },
  },
  maritime_trade: {
    id: 'maritime_trade',
    label: 'Maritime Trade & Straits',
    shortLabel: 'Maritime',
    summary: 'Expand Aegean harbours, coastal watch posts, and sea-supplied port corridors.',
    effectHint: 'Boosts harbours, coastal watches & trade hubs',
    lawBoosts: {
      'law-harbour': 2.8,
      'law-coastal-watch': 2.2,
      'law-fuel-depot': 1.4,
      'law-roads': 1.2,
    },
  },
  civic_consolidation: {
    id: 'civic_consolidation',
    label: 'Civic Consolidation',
    shortLabel: 'Civic',
    summary: 'Reclaim farmland, connect provincial villages, and calm local morale across the realm.',
    effectHint: 'Boosts settlements, farmland & roads · lowers tension',
    lawBoosts: {
      'law-hamlet': 2.5,
      'law-farmland': 2.6,
      'law-roads': 2.2,
      'law-frontier-fort': 0.6,
    },
  },
  tech_horizon: {
    id: 'tech_horizon',
    label: 'Technical Horizon',
    shortLabel: 'Tech',
    summary: 'Grade forward airstrips, push survey posts outward, and cluster experimental works.',
    effectHint: 'Boosts airstrips, survey posts & industry',
    lawBoosts: {
      'law-airstrip': 2.8,
      'law-survey': 2.5,
      'law-industry': 1.9,
      'law-rail': 1.4,
    },
  },
  quiet_observation: {
    id: 'quiet_observation',
    label: 'Quiet Observation',
    shortLabel: 'Observe',
    summary: 'Let the world breathe gently with minimal intervention while you watch & write.',
    effectHint: 'Gentle organic drift · keeps crises slow and reflective',
    lawBoosts: {
      'law-roads': 1.0,
      'law-hamlet': 0.9,
      'law-farmland': 1.0,
      'law-frontier-fort': 0.5,
      'law-rail': 0.6,
      'law-industry': 0.6,
      'law-harbour': 0.6,
      'law-airstrip': 0.4,
    },
  },
};

export const LIVING_DIRECTIVE_LIST: LivingDirectiveMeta[] = [
  LIVING_DIRECTIVE_META.rail_and_industry,
  LIVING_DIRECTIVE_META.fortify_frontiers,
  LIVING_DIRECTIVE_META.maritime_trade,
  LIVING_DIRECTIVE_META.civic_consolidation,
  LIVING_DIRECTIVE_META.tech_horizon,
  LIVING_DIRECTIVE_META.quiet_observation,
];

export interface LivingRunPreset {
  id: string;
  title: string;
  subtitle: string;
  faction: FactionId;
  directive: LivingDirectiveId;
  camera: [number, number, number]; // [lon, lat, zoom]
  premise: string;
  badge: string;
}

export const LIVING_RUN_PRESETS: LivingRunPreset[] = [
  {
    id: 'compact_y124',
    title: 'Compact Directorate — Year 124',
    subtitle: 'Hold the Maritsa frontier, feed the depots, and weave rail across Thrace.',
    faction: 'compact',
    directive: 'rail_and_industry',
    camera: [26.55, 41.35, 5.8],
    premise: 'Spring opens with stretched rail lines and restless border councils. Every choice raises real works on the map.',
    badge: 'Recommended',
  },
  {
    id: 'turkish_straits',
    title: 'Straits Watch — Turkish Staff',
    subtitle: 'Guard the Gallipoli approaches, stabilize Anatolian supply, and watch sea lanes.',
    faction: 'turkish',
    directive: 'fortify_frontiers',
    camera: [27.3, 40.55, 5.8],
    premise: 'Command from the Straits desk as coastal shipping tightens and rail bottlenecks test mobilization.',
    badge: 'Strategic',
  },
  {
    id: 'syndicate_aegean',
    title: 'Aegean Syndicate — Sea & Smugglers',
    subtitle: 'Balance merchant harbour charters against customs pressure and wartime risk.',
    faction: 'syndicate',
    directive: 'maritime_trade',
    camera: [25.6, 39.8, 5.6],
    premise: 'Keep the coves, tankers, and clearing desks solvent while empires glare across the water.',
    badge: 'Maritime',
  },
  {
    id: 'chronicle_observer',
    title: 'Chronicle Observer — Slow Living Atlas',
    subtitle: 'Step back, hit Unfold, and let the realm evolve season by season as living lore.',
    faction: 'compact',
    directive: 'quiet_observation',
    camera: [26.1, 41.1, 4.4],
    premise: 'Low-pressure storytelling run: watch towns link up, respond when crises interest you, and discuss events in Chat.',
    badge: 'Relaxed',
  },
];

export function computeLivingPulse(
  age: AgeEra,
  prev?: Partial<LivingOrganismPulse> | null,
  directive: LivingDirectiveId = 'quiet_observation',
  situations: LivingSituation[] = []
): LivingOrganismPulse {
  const supply = analyzeSupplyNetwork(age);
  const bottlenecks = analyzeNetworkBottlenecks(age, 8);

  const totalUnits = age.units.length;
  const suppliedCount = supply.suppliedUnitIds.size;
  const starvedUnits = supply.unsuppliedUnitIds.size;

  const railCount = age.lines.filter((l) => l.category === 'rail').length;
  const routeCount = age.lines.filter((l) => l.category === 'route' || l.category === 'supply').length;
  const industryCount = age.nodes.filter((n) => n.category === 'industry' || n.category === 'oil' || n.category === 'mine').length;
  const depotCount = age.nodes.filter((n) => n.category === 'depot' || n.category === 'base').length;
  const connectedNodes = Math.min(age.nodes.length, Math.max(0, supply.supplyEdgeCount + supply.commandEdgeCount + railCount + routeCount));

  const activeSits = situations.filter((s) => s.status === 'active');
  const avgSitPressure = activeSits.length
    ? activeSits.reduce((sum, s) => sum + s.progress, 0) / activeSits.length
    : 22;

  const unitSupplyRatio = totalUnits > 0 ? suppliedCount / totalUnits : 0.72;
  const computedSupply = clampPct(
    unitSupplyRatio * 68 +
      Math.min(26, depotCount * 2.2 + railCount * 1.3) -
      Math.min(22, bottlenecks.length * 2.2) +
      (directive === 'rail_and_industry' || directive === 'maritime_trade' ? 5 : 0)
  );

  const computedIndustry = clampPct(
    28 +
      Math.min(48, industryCount * 3.1 + railCount * 1.6 + routeCount * 0.7) +
      (directive === 'rail_and_industry' ? 8 : directive === 'tech_horizon' ? 5 : 0)
  );

  const computedStability = clampPct(
    76 -
      avgSitPressure * 0.34 -
      Math.min(18, starvedUnits * 1.8) +
      (directive === 'civic_consolidation' ? 7 : directive === 'fortify_frontiers' ? 3 : 0)
  );

  const computedMorale = clampPct(
    64 +
      (computedSupply - 55) * 0.35 +
      (directive === 'civic_consolidation' ? 9 : directive === 'quiet_observation' ? 4 : -1) -
      Math.max(0, avgSitPressure - 45) * 0.35
  );

  // Smooth gently against previous pulse when available so numbers feel alive, not jumpy
  const blend = (next: number, old?: number) =>
    typeof old === 'number' && Number.isFinite(old) ? clampPct(old * 0.45 + next * 0.55) : next;

  const stability = blend(computedStability, prev?.stability);
  const supplyHealth = blend(computedSupply, prev?.supplyHealth);
  const industrialPulse = blend(computedIndustry, prev?.industrialPulse);
  const civicMorale = blend(computedMorale, prev?.civicMorale);

  const seasonLabel = `${age.meta.season || 'Spring'} Y${age.meta.year}`;
  const summaryParts: string[] = [];
  if (supplyHealth < 45) summaryParts.push(`${starvedUnits} formations report strained supply`);
  else if (supplyHealth >= 72) summaryParts.push('corridors are flowing smoothly');
  else summaryParts.push('logistics hold under watch');

  if (bottlenecks.length >= 4) summaryParts.push(`${bottlenecks.length} choke points under pressure`);
  if (activeSits.length > 0) summaryParts.push(`${activeSits.length} active situation${activeSits.length === 1 ? '' : 's'}`);
  if (summaryParts.length === 0) summaryParts.push('steady seasonal equilibrium');

  return {
    seasonLabel,
    stability,
    supplyHealth,
    industrialPulse,
    civicMorale,
    chokepointCount: bottlenecks.length,
    starvedUnits,
    connectedNodes,
    totalNodes: age.nodes.length,
    summary: summaryParts.join(' · '),
  };
}

function findAnchorNear(
  age: AgeEra,
  preferredTerms: string[],
  fallback: [number, number],
  fallbackPlace: string
): { anchor: [number, number]; placeName: string } {
  const lowered = preferredTerms.map((t) => t.toLowerCase());
  const match = age.nodes.find((n) =>
    lowered.some((t) => n.name.toLowerCase().includes(t))
  );
  if (match) return { anchor: [match.lon, match.lat], placeName: match.name };
  const place = age.nodes.find((n) => n.category === 'place');
  if (place) return { anchor: [place.lon, place.lat], placeName: place.name };
  return { anchor: fallback, placeName: fallbackPlace };
}

function seedRecipe(
  id: string,
  label: string,
  entity: ManifestRecipe['entity'],
  anchor: ManifestRecipe['siting']['anchor'],
  opts: {
    nodeCategory?: ManifestRecipe['nodeCategory'];
    lineCategory?: ManifestRecipe['lineCategory'];
    unitType?: ManifestRecipe['unitType'];
    zoneCategory?: ManifestRecipe['zoneCategory'];
    nearCategories?: ManifestRecipe['siting']['nearCategories'];
    subtype?: string;
    nameTemplate?: string;
    minKm?: number;
    maxKm?: number;
    notes?: string;
  }
): ManifestRecipe {
  return {
    id,
    label,
    entity,
    count: 1,
    siting: {
      anchor,
      nearCategories: opts.nearCategories,
      minKm: opts.minKm ?? 18,
      maxKm: opts.maxKm ?? 90,
      spacingKm: 18,
    },
    nodeCategory: opts.nodeCategory,
    lineCategory: opts.lineCategory,
    unitType: opts.unitType,
    zoneCategory: opts.zoneCategory,
    subtype: opts.subtype,
    nameTemplate: opts.nameTemplate,
    notes: opts.notes,
  };
}

export function createInitialLivingOrganismState(
  age: AgeEra,
  faction: FactionId = 'compact',
  directive: LivingDirectiveId = 'rail_and_industry',
  runLabel?: string
): LivingOrganismState {
  const seasonLabel = `${age.meta.season || 'Spring'} Y${age.meta.year}`;
  const straits = findAnchorNear(age, ['gallipoli', 'istanbul', 'bosphorus', 'dardanelles', 'straits', 'çanakkale'], [26.8, 40.3], 'The Straits');
  const maritsa = findAnchorNear(age, ['adrianople', 'edirne', 'maritsa', 'evros', 'burgas'], [26.56, 41.67], 'Maritsa Crossing');
  const aegean = findAnchorNear(age, ['thessaloniki', 'izmir', 'aegean', 'kavala', 'alexandroupoli', 'smyrna'], [25.85, 40.82], 'Aegean Littoral');
  const archive = findAnchorNear(age, ['monastery', 'plovdiv', 'sofia', 'kherson', 'malta', 'biskra'], [25.5, 41.9], 'Inner Reach');

  const situations: LivingSituation[] = [
    {
      id: 'sit-straits-coal',
      title: 'The Straits Coal & Rail Crunch',
      category: 'logistics',
      summary: 'Freight locomotives wait at the sidings while winter stockpiles dwindle. Without relief, industrial output will stall and depots will ration fuel.',
      stage: 1,
      maxStage: 3,
      progress: 42,
      status: 'active',
      anchor: straits.anchor,
      placeName: straits.placeName,
      faction,
      historyLog: [`${seasonLabel}: Dispatch clerks warn that coal trains face multi-day delays.`],
      choices: [
        {
          id: 'coal-rail-spur',
          label: 'Lay an Emergency Rail Spur',
          subtitle: 'Builds a rail link & depot · eases supply crunch',
          tensionDelta: -26,
          supplyDelta: 12,
          industryDelta: 8,
          factionDeltas: { compact: 8, syndicate: 4, turkish: -2 },
          recipes: [
            seedRecipe('sit-coal-rail', 'Relief Rail Spur', 'line', 'between_friendly', {
              lineCategory: 'rail',
              nearCategories: ['place', 'depot', 'industry'],
              minKm: 40,
              maxKm: 180,
              nameTemplate: '{a}–{b} Coal Spur',
              notes: 'Laid under Living World relief decree to bypass siding bottlenecks.',
            }),
            seedRecipe('sit-coal-depot', 'Reserve Coal Depot', 'node', 'friendly_node', {
              nodeCategory: 'depot',
              subtype: 'fuel',
              nearCategories: ['base', 'depot', 'industry'],
              nameTemplate: '{near} Reserve Yard',
            }),
          ],
          worldVarPatch: { rail_throughput_tier: 1 },
          consequenceText: 'Gangs spike a new relief spur across the valley and stock a reserve yard. Train turnarounds stabilize.',
        },
        {
          id: 'coal-charter-barges',
          label: 'Charter Private Sea Barges',
          subtitle: 'Expands harbour capacity · wins Syndicate trust',
          tensionDelta: -18,
          supplyDelta: 9,
          moraleDelta: 4,
          factionDeltas: { syndicate: 14, turkish: -3 },
          recipes: [
            seedRecipe('sit-coal-harbour', 'Charter Wharf', 'node', 'coast', {
              nodeCategory: 'base',
              subtype: 'harbour',
              nearCategories: ['place', 'base'],
              minKm: 10,
              maxKm: 60,
              nameTemplate: '{near} Charter Wharf',
              notes: 'Emergency private coal landing leased from maritime brokers.',
            }),
          ],
          worldVarPatch: { sea_supply_priority: 1 },
          consequenceText: 'Merchant colliers beat the rail jam along the littoral, though brokers tighten their lease terms.',
        },
        {
          id: 'coal-ration-stock',
          label: 'Impose Strict Rationing',
          subtitle: 'Preserves reserves · lowers civic morale',
          tensionDelta: -8,
          stabilityDelta: 4,
          moraleDelta: -7,
          factionDeltas: { compact: 5, other: -10 },
          worldVarPatch: { fuel_reserve_months: 1 },
          consequenceText: 'Depots padlock their gates and issue coal coupons. Quarters stay dark, but strategic reserves hold.',
        },
      ],
    },
    {
      id: 'sit-maritsa-frontier',
      title: 'Maritsa Frontier Garrison Strain',
      category: 'military',
      summary: 'Forward detachments trade signals across the river mist. Border patrols ask whether to dig in, reinforce with troops, or quietly pull back to cool tempers.',
      stage: 1,
      maxStage: 3,
      progress: 38,
      status: 'active',
      anchor: maritsa.anchor,
      placeName: maritsa.placeName,
      faction: 'turkish',
      historyLog: [`${seasonLabel}: Night pickets report doubled lantern traffic on the opposite bank.`],
      choices: [
        {
          id: 'maritsa-bastion',
          label: 'Raise a Frontier Bastion',
          subtitle: 'Constructs a fort · hardens defense, raises tension',
          tensionDelta: 12,
          stabilityDelta: 6,
          factionDeltas: { compact: 10, turkish: -12 },
          recipes: [
            seedRecipe('sit-maritsa-fort', 'Frontier Bastion', 'node', 'frontier', {
              nodeCategory: 'fort',
              minKm: 18,
              maxKm: 65,
              nameTemplate: '{near} Redoubt',
              notes: 'Masonry and earthwork redoubt raised during frontier standoff.',
            }),
          ],
          worldVarPatch: { frontier_tension: 1 },
          consequenceText: 'Engineers pour casemates above the ford. Staff officers cheer while rival observers sharpen their maps.',
        },
        {
          id: 'maritsa-garrison-detachment',
          label: 'Dispatch a Mobile Screening Unit',
          subtitle: 'Deploys a unit · flexible response',
          tensionDelta: 4,
          supplyDelta: -4,
          factionDeltas: { compact: 6, turkish: -4 },
          recipes: [
            seedRecipe('sit-maritsa-unit', 'Frontier Screen', 'unit', 'frontier', {
              unitType: 'inf',
              minKm: 18,
              maxKm: 75,
              nameTemplate: '{near} Screening Bn',
              notes: 'Light mobile detachment watching river crossings.',
            }),
          ],
          consequenceText: 'A fresh screening battalion takes up bivouac behind the bridges, calming jittery town councils.',
        },
        {
          id: 'maritsa-deescalate',
          label: 'Open Quiet River Protocols',
          subtitle: 'Eases tension · improves rival posture & morale',
          tensionDelta: -24,
          moraleDelta: 6,
          stabilityDelta: 4,
          factionDeltas: { turkish: 11, other: 7, compact: -4 },
          consequenceText: 'Crossing captains agree on lantern signals and timber schedules. For a season, the banks breathe easier.',
        },
      ],
    },
    {
      id: 'sit-aegean-smugglers',
      title: 'Aegean Charter & Coastal Watch',
      category: 'maritime',
      summary: 'Unregistered launches slip between coves carrying spare parts, letters, and rumors. Should you build coastal watch stations or co-opt the brokers?',
      stage: 1,
      maxStage: 3,
      progress: 29,
      status: 'active',
      anchor: aegean.anchor,
      placeName: aegean.placeName,
      faction: 'syndicate',
      historyLog: [`${seasonLabel}: Harbor masters logged three unmanifested night arrivals.`],
      choices: [
        {
          id: 'aegean-watch-station',
          label: 'Erect Coastal Watch Stations',
          subtitle: 'Places a coastal watch site · clamps smuggling',
          tensionDelta: -14,
          stabilityDelta: 5,
          factionDeltas: { compact: 7, syndicate: -9 },
          recipes: [
            seedRecipe('sit-aegean-watch', 'Coastal Watch Station', 'node', 'coast', {
              nodeCategory: 'site',
              subtype: 'radar',
              nearCategories: ['place', 'base'],
              minKm: 12,
              maxKm: 70,
              nameTemplate: '{near} Signal Post',
            }),
          ],
          worldVarPatch: { coastal_warning_tier: 1 },
          consequenceText: 'Signal masts and searchlight towers rise above the headlands, restoring tariff oversight.',
        },
        {
          id: 'aegean-coopt-syndicate',
          label: 'Grant a Licensed Clearing Charter',
          subtitle: 'Turns gray trade into civic works & industry',
          tensionDelta: -22,
          industryDelta: 7,
          moraleDelta: 5,
          factionDeltas: { syndicate: 15, other: 4, compact: -3 },
          recipes: [
            seedRecipe('sit-aegean-works', 'Licensed Wharf Works', 'node', 'friendly_node', {
              nodeCategory: 'industry',
              nearCategories: ['place', 'base'],
              minKm: 10,
              maxKm: 55,
              nameTemplate: '{near} Clearing Works',
            }),
          ],
          worldVarPatch: { industry_tempo: 1 },
          consequenceText: 'Smugglers trade false flags for stamped manifests. Customs loses pride, yet workshops hum.',
        },
      ],
    },
    {
      id: 'sit-fourth-archive',
      title: 'Whispers from the Inner Survey',
      category: 'archive',
      summary: 'Field surveyors brought back conflicting bearings and sealed brass markers from an inland ridge. Funding a formal survey could yield breakthroughs or unsettle the provinces.',
      stage: 1,
      maxStage: 3,
      progress: 24,
      status: 'active',
      anchor: archive.anchor,
      placeName: archive.placeName,
      faction: 'other',
      historyLog: [`${seasonLabel}: Local clerks requested a sealed ledger courier for the ridge charts.`],
      choices: [
        {
          id: 'archive-survey-post',
          label: 'Charter a Garrisoned Survey Post',
          subtitle: 'Adds a survey site & feeds future Tech breakthroughs',
          tensionDelta: -10,
          industryDelta: 5,
          factionDeltas: { compact: 4, other: 6 },
          recipes: [
            seedRecipe('sit-archive-survey', 'Survey Post', 'node', 'frontier', {
              nodeCategory: 'site',
              subtype: 'survey',
              minKm: 20,
              maxKm: 80,
              nameTemplate: '{near} Survey Station',
            }),
          ],
          worldVarPatch: { frontier_survey_posts: 1 },
          consequenceText: 'Triangulation tripods and locked map chests appear on the ridge, drawing quiet scholars from across the realm.',
        },
        {
          id: 'archive-rural-fields',
          label: 'Invest in Provincial Roads & Fields',
          subtitle: 'Builds farmland & road · reassures local towns',
          tensionDelta: -20,
          moraleDelta: 8,
          stabilityDelta: 5,
          factionDeltas: { other: 12 },
          recipes: [
            seedRecipe('sit-archive-farm', 'Reclaimed Valley Fields', 'zone', 'friendly_node', {
              zoneCategory: 'agri',
              nearCategories: ['place'],
              minKm: 12,
              maxKm: 45,
              nameTemplate: '{near} Commons',
            }),
            seedRecipe('sit-archive-road', 'Provincial Road', 'line', 'between_friendly', {
              lineCategory: 'route',
              nearCategories: ['place'],
              minKm: 30,
              maxKm: 140,
              nameTemplate: '{a}–{b} Road',
            }),
          ],
          consequenceText: 'Surveys wait another year while plows and macadam gangs earn genuine gratitude in the valleys.',
        },
      ],
    },
  ];

  const factions: LivingFactionAgenda[] = [
    {
      faction: 'compact',
      name: 'Compact High Command',
      traits: ['Rail-Minded', 'Institutional', 'Cautious'],
      agendaTitle: 'Redundant Rail & Forward Depots',
      agendaDetail: 'Wants uninterrupted rail spurs feeding border brigades without single-bridge fragility.',
      trust: faction === 'compact' ? 72 : 52,
      posture: faction === 'compact' ? 'cooperative' : 'watchful',
      lastReaction: 'Ready to execute seasonal decrees.',
    },
    {
      faction: 'turkish',
      name: 'Turkish General Staff',
      traits: ['Disciplined', 'Straits-Focused', 'Unsentimental'],
      agendaTitle: 'Secure Gallipoli & River Approaches',
      agendaDetail: 'Watches frontier fortifications closely and rewards restraint along contested crossings.',
      trust: faction === 'turkish' ? 74 : 42,
      posture: faction === 'turkish' ? 'cooperative' : 'strained',
      lastReaction: 'Monitoring night lantern traffic along the border.',
    },
    {
      faction: 'syndicate',
      name: 'Aegean Merchant Syndicate',
      traits: ['Pragmatic', 'Opportunistic', 'Seaborne'],
      agendaTitle: 'Keep Harbours & Charter Trade Open',
      agendaDetail: 'Thrives on coastal wharves and clearing licenses; chafes under tight customs crackdowns.',
      trust: faction === 'syndicate' ? 76 : 54,
      posture: faction === 'syndicate' ? 'cooperative' : 'watchful',
      lastReaction: 'Coal colliers await wharf contracts.',
    },
    {
      faction: 'other',
      name: 'Provincial Councils',
      traits: ['Localist', 'Agrarian', 'Weary of War'],
      agendaTitle: 'Protect Roads, Harvests & Calm',
      agendaDetail: 'Supports quiet civic consolidation, reclaimed farmland, and low-friction rationing.',
      trust: 58,
      posture: 'watchful',
      lastReaction: 'Spring markets are opening cautiously.',
    },
  ];

  const pulse = computeLivingPulse(age, null, directive, situations);
  const chronicle: LivingChronicleEntry[] = [
    {
      id: makeId('chr'),
      seasonLabel,
      headline: runLabel ? `Run Opened: ${runLabel}` : `Living World Opened (${seasonLabel})`,
      detail: `Directive set to ${LIVING_DIRECTIVE_META[directive].label}. ${pulse.summary}. Direct edits are ${'locked'} so choices steer the map.`,
      kind: 'growth',
      anchor: maritsa.anchor,
    },
  ];

  return {
    activeDirective: directive,
    rulesLocked: true,
    startingFaction: faction,
    runStartedAt: new Date().toISOString(),
    runLabel: runLabel || `${seasonLabel} Living Chronicle`,
    pulse,
    situations,
    factions,
    chronicle,
  };
}

export function applyDirectiveToGrowthLaws(
  laws: LivingGrowthLaw[],
  directive: LivingDirectiveId
): LivingGrowthLaw[] {
  const meta = LIVING_DIRECTIVE_META[directive];
  if (!meta) return laws;
  const globalScale = directive === 'quiet_observation' ? 0.65 : 1.0;
  return laws.map((law) => {
    const mult = meta.lawBoosts[law.id] ?? 1.0;
    return {
      ...law,
      weight: Math.max(0.2, Number((law.weight * mult * globalScale).toFixed(2))),
    };
  });
}

export function advanceLivingOrganismTick(params: {
  age: AgeEra;
  state: LivingOrganismState;
  seasonLabel: string;
  manifestEntries?: ManifestLogEntry[];
}): {
  state: LivingOrganismState;
  autoRecipes: Array<{ sourceLabel: string; faction: FactionId; recipes: ManifestRecipe[] }>;
} {
  const { age, state, seasonLabel, manifestEntries = [] } = params;
  const nextChronicle = [...state.chronicle];
  const autoRecipes: Array<{ sourceLabel: string; faction: FactionId; recipes: ManifestRecipe[] }> = [];

  // Recompute pulse from actual map graph state first
  const prePulse = computeLivingPulse(age, state.pulse, state.activeDirective, state.situations);

  // Advance active situations based on live map strain & directive
  const nextSituations = state.situations.map((sit) => {
    if (sit.status !== 'active') return sit;
    let delta = 5;
    if (sit.category === 'logistics') {
      if (prePulse.starvedUnits > 0) delta += 5;
      if (prePulse.chokepointCount >= 3) delta += 4;
      if (state.activeDirective === 'rail_and_industry') delta -= 4;
    } else if (sit.category === 'military') {
      if (state.activeDirective === 'fortify_frontiers') delta += 3;
      if (state.activeDirective === 'civic_consolidation') delta -= 5;
    } else if (sit.category === 'maritime') {
      if (state.activeDirective === 'maritime_trade') delta -= 3;
    } else if (sit.category === 'archive') {
      if (state.activeDirective === 'tech_horizon') delta += 4;
    }
    if (state.activeDirective === 'quiet_observation') {
      delta = Math.max(1, Math.round(delta * 0.5));
    }

    const nextProgress = clampPct(sit.progress + delta);
    if (nextProgress >= 100) {
      const fallbackChoice = sit.choices[sit.choices.length - 1];
      if (fallbackChoice?.recipes?.length) {
        autoRecipes.push({
          sourceLabel: `Tipped: ${sit.title}`,
          faction: sit.faction || state.startingFaction,
          recipes: fallbackChoice.recipes,
        });
      }
      const outcome = `Tipped in ${seasonLabel} — events forced "${fallbackChoice?.label || 'an improvised settlement'}" onto the map.`;
      nextChronicle.unshift({
        id: makeId('chr'),
        seasonLabel,
        headline: `Situation Tipped: ${sit.title}`,
        detail: outcome,
        kind: 'situation',
        anchor: sit.anchor,
      });
      return {
        ...sit,
        progress: 100,
        stage: sit.maxStage,
        status: 'tipped' as const,
        resolvedOutcome: outcome,
        historyLog: [...sit.historyLog, `${seasonLabel}: ${outcome}`],
      };
    }

    const nextStage = Math.min(sit.maxStage, Math.max(sit.stage, Math.ceil(nextProgress / 34)));
    return {
      ...sit,
      progress: nextProgress,
      stage: nextStage,
    };
  });

  // Gentle faction drift reflecting active directive & supply health
  const nextFactions = state.factions.map((fac) => {
    let delta = 0;
    if (fac.faction === 'compact' && state.activeDirective === 'rail_and_industry') delta += 2;
    if (fac.faction === 'compact' && state.activeDirective === 'fortify_frontiers') delta += 2;
    if (fac.faction === 'syndicate' && state.activeDirective === 'maritime_trade') delta += 3;
    if (fac.faction === 'other' && state.activeDirective === 'civic_consolidation') delta += 3;
    if (fac.faction === 'turkish' && state.activeDirective === 'fortify_frontiers') delta -= 2;
    if (prePulse.supplyHealth < 40) delta -= 1;
    const trust = clampPct(fac.trust + delta);
    return {
      ...fac,
      trust,
      posture: postureFromTrust(trust),
    };
  });

  const manifestCount = manifestEntries.reduce((sum, e) => sum + e.items.length, 0);
  if (manifestCount > 0) {
    const firstItem = manifestEntries[0]?.items[0];
    nextChronicle.unshift({
      id: makeId('chr'),
      seasonLabel,
      headline: `${manifestCount} new map feature${manifestCount === 1 ? '' : 's'} took root`,
      detail: manifestEntries
        .flatMap((e) => e.items.map((i) => i.label))
        .slice(0, 4)
        .join(', '),
      kind: 'growth',
      anchor: firstItem ? [firstItem.lon, firstItem.lat] : undefined,
    });
  } else {
    nextChronicle.unshift({
      id: makeId('chr'),
      seasonLabel,
      headline: `${seasonLabel} passed quietly`,
      detail: prePulse.summary,
      kind: 'logistics',
    });
  }

  const finalPulse = computeLivingPulse(age, prePulse, state.activeDirective, nextSituations);
  return {
    state: {
      ...state,
      pulse: { ...finalPulse, seasonLabel },
      situations: nextSituations,
      factions: nextFactions,
      chronicle: nextChronicle.slice(0, 80),
    },
    autoRecipes,
  };
}

export function resolveLivingSituationChoice(params: {
  state: LivingOrganismState;
  situationId: string;
  choiceId: string;
  seasonLabel: string;
}): {
  state: LivingOrganismState;
  recipes: ManifestRecipe[];
  worldVarPatch: Record<string, string | number | boolean>;
  memoryNote: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'> | null;
  appliedLabel: string;
} {
  const { state, situationId, choiceId, seasonLabel } = params;
  const sit = state.situations.find((s) => s.id === situationId);
  if (!sit) {
    return { state, recipes: [], worldVarPatch: {}, memoryNote: null, appliedLabel: '' };
  }
  const choice = sit.choices.find((c) => c.id === choiceId);
  if (!choice) {
    return { state, recipes: [], worldVarPatch: {}, memoryNote: null, appliedLabel: '' };
  }

  const nextProgress = clampPct(sit.progress + choice.tensionDelta);
  const nextStage = Math.min(sit.maxStage, sit.stage + 1);
  const shouldResolve = nextProgress <= 14 || nextStage >= sit.maxStage || sit.stage >= sit.maxStage;

  const nextSituations = state.situations.map((s) => {
    if (s.id !== situationId) return s;
    return {
      ...s,
      progress: shouldResolve && nextProgress <= 14 ? nextProgress : Math.max(8, nextProgress),
      stage: nextStage,
      status: shouldResolve ? ('resolved' as const) : ('active' as const),
      resolvedOutcome: shouldResolve ? `${choice.label}: ${choice.consequenceText}` : s.resolvedOutcome,
      historyLog: [...s.historyLog, `${seasonLabel} — ${choice.label}: ${choice.consequenceText}`],
    };
  });

  const nextFactions = state.factions.map((fac) => {
    const d = choice.factionDeltas?.[fac.faction];
    if (!d) return fac;
    const trust = clampPct(fac.trust + d);
    return {
      ...fac,
      trust,
      posture: postureFromTrust(trust),
      lastReaction: `${d > 0 ? 'Welcomed' : 'Resented'} "${choice.label}" (${d > 0 ? '+' : ''}${d} trust).`,
    };
  });

  const nextPulse: LivingOrganismPulse = {
    ...state.pulse,
    seasonLabel,
    stability: clampPct(state.pulse.stability + (choice.stabilityDelta ?? 0)),
    supplyHealth: clampPct(state.pulse.supplyHealth + (choice.supplyDelta ?? 0)),
    industrialPulse: clampPct(state.pulse.industrialPulse + (choice.industryDelta ?? 0)),
    civicMorale: clampPct(state.pulse.civicMorale + (choice.moraleDelta ?? 0)),
  };

  const entry: LivingChronicleEntry = {
    id: makeId('chr'),
    seasonLabel,
    headline: `${sit.title}: ${choice.label}`,
    detail: choice.consequenceText,
    kind: 'decision',
    anchor: sit.anchor,
  };

  const memoryNote: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'> = {
    title: `${sit.title} — ${choice.label} (${seasonLabel})`,
    body: choice.consequenceText,
    kind: 'canon_fact',
    lifecycle: 'active',
    scope: 'region',
    lonLat: [sit.anchor[0], sit.anchor[1]],
    tags: ['living-world', sit.category, sit.placeName.toLowerCase()],
  };

  return {
    state: {
      ...state,
      pulse: nextPulse,
      situations: nextSituations,
      factions: nextFactions,
      chronicle: [entry, ...state.chronicle].slice(0, 80),
    },
    recipes: choice.recipes || [],
    worldVarPatch: choice.worldVarPatch || {},
    memoryNote,
    appliedLabel: `${sit.title} · ${choice.label}`,
  };
}

export function formatLivingOrganismChatContext(state?: LivingOrganismState | null): string {
  if (!state) return '';
  const dir = LIVING_DIRECTIVE_META[state.activeDirective];
  const activeSits = state.situations.filter((s) => s.status === 'active');
  const lines: string[] = [
    `Run: ${state.runLabel || 'Living Chronicle'} · Rules ${state.rulesLocked ? 'LOCKED (decisions only)' : 'UNLOCKED'} · Directive: ${dir.label} — ${dir.summary}`,
    `Realm Pulse (${state.pulse.seasonLabel}): Stability ${state.pulse.stability}/100 · Supply ${state.pulse.supplyHealth}/100 · Industry ${state.pulse.industrialPulse}/100 · Morale ${state.pulse.civicMorale}/100 · ${state.pulse.chokepointCount} choke points · ${state.pulse.starvedUnits} strained units`,
  ];
  if (activeSits.length > 0) {
    lines.push('Active Multi-Stage Situations:');
    for (const s of activeSits.slice(0, 5)) {
      lines.push(`- ${s.title} (${s.placeName}, Stage ${s.stage}/${s.maxStage}, ${s.progress}% tension): ${s.summary}`);
    }
  }
  if (state.factions.length > 0) {
    lines.push('Faction Personas & Agendas:');
    for (const f of state.factions) {
      lines.push(`- ${f.name} [${f.posture}, trust ${f.trust}/100, traits: ${f.traits.join(', ')}]: Agenda "${f.agendaTitle}"`);
    }
  }
  return lines.join('\n');
}
