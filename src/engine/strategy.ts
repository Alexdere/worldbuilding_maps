import { areFactionsAllied } from '../data/seedWorld';
import { clampLonLat } from './invariants';
import { DEFAULT_RULEBOOK_CONFIG, getParam } from './registry';
import {
  evaluateCustomRulesForHook,
  evaluateRequirementPredicate,
  evaluateRequirementRules,
  type RequirementEvalContext,
  type RequirementSuiteEvaluation,
} from './requirements';
import { makeId } from '../utils/geo';
import type {
  ActiveResearchProject,
  AgeEra,
  AgeStrategyState,
  CalcTrace,
  CalcTraceStep,
  CustomTechBlueprint,
  FactionId,
  LocalPlan,
  MapLine,
  MapNode,
  MilitaryUnit,
  PowerEntry,
  PowerTech,
  RequirementRule,
  StrategicBuildKind,
  StrategicBuildOrder,
  TimelineEvent,
  WorldProgressionEvent,
  WorldRulebookConfig,
} from './types';

export type TechBranchKey = keyof PowerTech;

export interface TechNodeModifiers {
  attackBonus?: number;
  defenseBonus?: number;
  moveBonus?: number;
  mechAttackBonus?: number;
  mechDefenseBonus?: number;
  mechMoveBonus?: number;
  airAttackBonus?: number;
  airDefenseBonus?: number;
  airMoveBonus?: number;
  navalAttackBonus?: number;
  navalDefenseBonus?: number;
  navalMoveBonus?: number;
  artyAttackBonus?: number;
  artyRangeBonus?: number;
  railMoveBonus?: number;
  amphibiousBonus?: number;
  fortDefenseBonus?: number;
  supplyReachBonusKm?: number;
  reconRadiusBonusKm?: number;
  industryOutputBonus?: number;
  seaSupplyBonus?: number;
  breakthroughBonus?: number;
}

export interface TechTreeNode {
  id: string;
  branch: TechBranchKey;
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
  modifiers: TechNodeModifiers;
  requirements: RequirementRule[];
  unlocksBuilds?: StrategicBuildKind[];
  custom?: boolean;
}

export interface StrategyEvalOptions {
  localPlans?: Record<string, LocalPlan>;
  timeline?: TimelineEvent[];
  worldVars?: Record<string, number | string | boolean>;
  rulebook?: WorldRulebookConfig;
  customTechs?: CustomTechBlueprint[];
  provingNodeId?: string;
  powerOverride?: PowerEntry | null;
}

export interface TechBlueprintEvaluation {
  tech: TechTreeNode;
  unlocked: boolean;
  activeProject: ActiveResearchProject | null;
  evaluation: RequirementSuiteEvaluation;
  effectiveRatePerTurn: number;
  estTurns: number;
  speedTrace: CalcTrace;
}

export const TECH_BRANCH_META: Record<
  TechBranchKey,
  { label: string; short: string; color: string; description: string }
> = {
  signals: {
    label: 'Signals & Recon',
    short: 'SIG',
    color: '#5a7899',
    description: 'Wireless command nets, coastal radar chains, and signals intelligence.',
  },
  air: {
    label: 'Aviation Doctrine',
    short: 'AIR',
    color: '#4e808a',
    description: 'Forward strips, tactical close air support, and long-range maritime patrol.',
  },
  naval: {
    label: 'Naval & Amphibious',
    short: 'NAV',
    color: '#2f6d9e',
    description: 'Convoy screening, carrier task groups, and amphibious landing craft.',
  },
  armour: {
    label: 'Armour & Maneuver',
    short: 'ARM',
    color: '#8f6c2e',
    description: 'Combined-arms spearheads, heavy sloped plating, and deep operations.',
  },
  engines: {
    label: 'Engines & Logistics',
    short: 'ENG',
    color: '#6e6556',
    description: 'Military rail gauges, motorized columns, and high-output marine turbines.',
  },
  chemistry: {
    label: 'Chemistry & Ordnance',
    short: 'CHM',
    color: '#9c493e',
    description: 'Synthetic fuel crackers, reinforced concrete bastions, and rocket propellants.',
  },
};

/**
 * 18 interwar / near-modern technologies across the 6 PowerTech branches (3 tiers each),
 * grounded in physical facilities, logistics corridors, resource capacity, and Local Plans.
 */
export const TECH_TREE_CATALOG: TechTreeNode[] = [
  // ── SIGNALS ──────────────────────────────────────────────────────────────
  {
    id: 'sig-wireless',
    branch: 'signals',
    tier: 1,
    name: 'Field Wireless Nets',
    short: 'Wireless Nets',
    eraHint: 'Y118–125 Interwar Signals',
    prereqIds: [],
    minBranchLevel: 3,
    researchCost: 40,
    summary:
      'Encrypted regiment-level radio sets replace dispatch riders, tightening combined-arms coordination and frontline spotting.',
    conceptualPremise:
      'Transitioning from heliographs and motorcycle couriers to portable valve transceivers demands standardized frequency allocation and dry-cell battery supply across every regiment. Commanders gain hours on the decision cycle, at the cost of exposing maneuver intent to enemy listening posts whenever cipher discipline slips.',
    effectLabels: ['+15% command & recon efficiency', '+25 km recon', '+6% attack/defense'],
    modifiers: {
      attackBonus: 0.06,
      defenseBonus: 0.06,
      reconRadiusBonusKm: 25,
    },
    unlocksBuilds: ['depot'],
    requirements: [
      {
        id: 'req-sig-wireless-branch',
        label: 'Signals Directorate Cadre (Lv 3+)',
        gate: 'hard',
        predicate: { kind: 'branch_level', branch: 'signals', min: 3 },
      },
      {
        id: 'req-sig-wireless-hub',
        label: 'Active Command Site (Fort, Base, or Depot)',
        gate: 'soft',
        softBonusMul: 1.25,
        softPenaltyMul: 0.85,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'depot', minCount: 1 },
            { kind: 'controls_node_category', category: 'fort', minCount: 1 },
            { kind: 'controls_node_category', category: 'base', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-sig-wireless-graph',
        label: 'Mapped Command or Supply Graph Links',
        gate: 'soft',
        softBonusMul: 1.25,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'graph_relation', relation: 'commands', minEdges: 1 },
            { kind: 'graph_relation', relation: 'supplies', minEdges: 2 },
          ],
        },
      },
    ],
  },
  {
    id: 'sig-radar',
    branch: 'signals',
    tier: 2,
    name: 'Coastal Radar Chains',
    short: 'Radar Chains',
    eraHint: 'Y124–130 Headland Early Warning',
    prereqIds: ['sig-wireless'],
    minBranchLevel: 6,
    researchCost: 75,
    summary:
      'Elevated headland early-warning arrays detect approaching bombers and surface raiders long before visual contact.',
    conceptualPremise:
      'High-wattage metric-wave masts bolted onto limestone headlands turn coastal darkness into legible geometry, buying interceptor wings twenty precious minutes of climb. Yet fixed towers are conspicuous targets and consume generator fuel and copper windings faster than minor provinces can replace them.',
    effectLabels: ['+45 km recon radius', '+10% air defense', '+5% defense'],
    modifiers: {
      reconRadiusBonusKm: 45,
      airDefenseBonus: 0.1,
      defenseBonus: 0.05,
    },
    unlocksBuilds: ['fort', 'airfield'],
    requirements: [
      {
        id: 'req-sig-radar-prereq',
        label: 'Adopted Field Wireless Nets',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'sig-wireless' },
      },
      {
        id: 'req-sig-radar-headland',
        label: 'Controls Coastal Fort or Naval Base Headland',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'fort', minCount: 1 },
            { kind: 'controls_node_category', category: 'base', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-sig-radar-plan',
        label: 'Hardened Site Local Plan (Defense ≥ 55)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.75,
        predicate: { kind: 'has_local_plan_readiness', minDefense: 55 },
      },
    ],
  },
  {
    id: 'sig-sigint',
    branch: 'signals',
    tier: 3,
    name: 'Signals Intelligence Corps',
    short: 'SIGINT Corps',
    eraHint: 'Y128–136 Theater Cryptanalysis',
    prereqIds: ['sig-radar'],
    minBranchLevel: 8,
    researchCost: 115,
    summary:
      'Dedicated direction-finding bureaus and cipher teams intercept enemy movement orders across the entire theater.',
    conceptualPremise:
      'Cross-bearing goniometer rings linked by buried telegraph trunks let a central bureau read enemy deployment shifts before rail timetables even execute. Maintaining secrecy requires a ruthless institutional firewall: acting too obviously on decrypted traffic exposes the compromise and blinds the network overnight.',
    effectLabels: ['+12% attack & defense insight', '+35 km recon radius'],
    modifiers: {
      attackBonus: 0.12,
      defenseBonus: 0.12,
      reconRadiusBonusKm: 35,
    },
    requirements: [
      {
        id: 'req-sig-sigint-prereq',
        label: 'Adopted Coastal Radar Chains',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'sig-radar' },
      },
      {
        id: 'req-sig-sigint-stations',
        label: '2+ Fortified or Maritime Listening Stations',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'fort', minCount: 2 },
            { kind: 'controls_node_category', category: 'base', minCount: 2 },
          ],
        },
      },
      {
        id: 'req-sig-sigint-bureau',
        label: 'Bureau Output (≥ 40) & Command Links',
        gate: 'soft',
        softBonusMul: 1.3,
        softPenaltyMul: 0.75,
        predicate: {
          kind: 'all',
          items: [
            { kind: 'resource_capacity', resource: 'output', min: 40 },
            { kind: 'graph_relation', relation: 'commands', minEdges: 2 },
          ],
        },
      },
    ],
  },

  // ── AIR ──────────────────────────────────────────────────────────────────
  {
    id: 'air-strips',
    branch: 'air',
    tier: 1,
    name: 'Forward Air Strips',
    short: 'Forward Strips',
    eraHint: 'Y120–126 Expeditionary Aviation',
    prereqIds: [],
    minBranchLevel: 3,
    researchCost: 40,
    summary:
      'Prefabricated pierced-steel matting and mobile fuel bowsers push fighter and recon squadrons right behind the front.',
    conceptualPremise:
      'Pierced-steel plank runways and collapsible avgas bladders free tactical squadrons from stone-built peacetime aerodromes, letting air cover leapfrog alongside advancing corps. The engineering trade-off is brutal airframe wear on dusty strips and heavy motor-fuel haulage over unpaved provincial roads.',
    effectLabels: ['+18% air range', '+15 km recon'],
    modifiers: {
      airMoveBonus: 0.18,
      reconRadiusBonusKm: 15,
    },
    unlocksBuilds: ['airfield'],
    requirements: [
      {
        id: 'req-air-strips-site',
        label: 'Controls Airfield or Staging Base',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'airfield', minCount: 1 },
            { kind: 'controls_node_category', category: 'base', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-air-strips-oil',
        label: 'Aviation Fuel Flow (Oil ≥ 15 kbbl/d)',
        gate: 'soft',
        softBonusMul: 1.25,
        softPenaltyMul: 0.8,
        predicate: { kind: 'resource_capacity', resource: 'oil', min: 15 },
      },
      {
        id: 'req-air-strips-corridor',
        label: 'Rail or Supply Feeder Corridor',
        gate: 'soft',
        softBonusMul: 1.25,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'corridor_network', lineCategory: 'supply', minCount: 1 },
            { kind: 'corridor_network', lineCategory: 'rail', minCount: 1 },
          ],
        },
      },
    ],
  },
  {
    id: 'air-cas',
    branch: 'air',
    tier: 2,
    name: 'Close Air Support Doctrine',
    short: 'CAS Doctrine',
    eraHint: 'Y124–131 Combined Air-Ground',
    prereqIds: ['air-strips'],
    minBranchLevel: 6,
    researchCost: 80,
    summary:
      'Air liaison officers embedded with ground columns direct dive-bombers onto enemy strongpoints and artillery parks.',
    conceptualPremise:
      'Embedding trained flight controllers inside spearhead battalions converts dive-bombers into flying artillery capable of cracking casemates beyond cannon reach. Without disciplined radio nets and unmistakable recognition panels, however, close support devolves into fratricide and exhausted airframes.',
    effectLabels: ['+15% air attack', '+6% theater attack'],
    modifiers: {
      airAttackBonus: 0.15,
      attackBonus: 0.06,
    },
    unlocksBuilds: ['unit_air'],
    requirements: [
      {
        id: 'req-air-cas-prereq',
        label: 'Adopted Forward Air Strips',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'air-strips' },
      },
      {
        id: 'req-air-cas-airfields',
        label: 'Controls 2+ Operational Airfields',
        gate: 'hard',
        predicate: { kind: 'controls_node_category', category: 'airfield', minCount: 2 },
      },
      {
        id: 'req-air-cas-wireless',
        label: 'Wireless Liaison Net or Signals Lv 5+',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.75,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'has_tech', techId: 'sig-wireless' },
            { kind: 'branch_level', branch: 'signals', min: 5 },
          ],
        },
      },
    ],
  },
  {
    id: 'air-maritime',
    branch: 'air',
    tier: 3,
    name: 'Long-Range Maritime Patrol',
    short: 'Maritime Patrol',
    eraHint: 'Y127–135 Basin-Wide Sea Recon',
    prereqIds: ['air-cas'],
    minBranchLevel: 8,
    researchCost: 120,
    summary:
      'Multi-engine flying boats and patrol bombers sweep sea lanes, guiding surface fleets and hunting commerce raiders.',
    conceptualPremise:
      'Twin-hull flying boats operating from rock-cut seaplane caves and sheltered anchorages stitch the entire sea basin into a continuous search grid. Extending endurance beyond 900 km forces designers to trade defensive armament for auxiliary fuel tanks and coastal tender ships.',
    effectLabels: ['+25% air range', '+20% naval recon (+40 km)', '+8% naval defense'],
    modifiers: {
      airMoveBonus: 0.25,
      reconRadiusBonusKm: 40,
      navalDefenseBonus: 0.08,
    },
    unlocksBuilds: ['unit_air', 'airfield'],
    requirements: [
      {
        id: 'req-air-maritime-prereq',
        label: 'Adopted Close Air Support Doctrine',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'air-cas' },
      },
      {
        id: 'req-air-maritime-network',
        label: 'Controls Naval Base & 2+ Airfields',
        gate: 'hard',
        predicate: {
          kind: 'all',
          items: [
            { kind: 'controls_node_category', category: 'base', minCount: 1 },
            { kind: 'controls_node_category', category: 'airfield', minCount: 2 },
          ],
        },
      },
      {
        id: 'req-air-maritime-plan',
        label: 'Coastal Operations Local Plan (Def ≥ 50, Supply ≥ 40)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.75,
        predicate: { kind: 'has_local_plan_readiness', minDefense: 50, minPower: 40 },
      },
    ],
  },

  // ── NAVAL ────────────────────────────────────────────────────────────────
  {
    id: 'nav-escort',
    branch: 'naval',
    tier: 1,
    name: 'Convoy Escort Screening',
    short: 'Convoy Escorts',
    eraHint: 'Y119–126 Sea-Lane Security',
    prereqIds: [],
    minBranchLevel: 3,
    researchCost: 45,
    summary:
      'Standardized destroyer screens, hydrophone sweeps, and merchant routing keep maritime supply lifelines open under threat.',
    conceptualPremise:
      'Standardizing fast corvettes, paravane sweeps, and hydrophone drills transforms ad-hoc merchant sailings into disciplined convoys that survive privateer and submarine ambushes. Sailing at the speed of the slowest collier sacrifices port turnaround in exchange for predictable theater logistics.',
    effectLabels: ['+15% naval defense', '+20% sea supply', '+25 km supply reach'],
    modifiers: {
      navalDefenseBonus: 0.15,
      seaSupplyBonus: 0.2,
      supplyReachBonusKm: 25,
    },
    unlocksBuilds: ['base'],
    requirements: [
      {
        id: 'req-nav-escort-base',
        label: 'Controls a Coastal Naval Base',
        gate: 'hard',
        predicate: { kind: 'controls_node_category', category: 'base', minCount: 1 },
      },
      {
        id: 'req-nav-escort-steel',
        label: 'Shipyard Steel Allotment (≥ 1.0 Mt)',
        gate: 'soft',
        softBonusMul: 1.25,
        softPenaltyMul: 0.8,
        predicate: { kind: 'resource_capacity', resource: 'steel', min: 1.0 },
      },
      {
        id: 'req-nav-escort-lanes',
        label: 'Active Maritime Routes or Cargo Lanes',
        gate: 'soft',
        softBonusMul: 1.3,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'corridor_network', lineCategory: 'route', minCount: 1 },
            { kind: 'corridor_network', lineCategory: 'cargo', minCount: 1 },
          ],
        },
      },
    ],
  },
  {
    id: 'nav-carrier',
    branch: 'naval',
    tier: 2,
    name: 'Carrier Task Doctrine',
    short: 'Carrier Doctrine',
    eraHint: 'Y125–132 Fleet Aviation Projection',
    prereqIds: ['nav-escort'],
    minBranchLevel: 6,
    researchCost: 85,
    summary:
      'Concentrated deck-launch strike wings project fleet firepower over the horizon against both warships and coastal ports.',
    conceptualPremise:
      'Concentrating flight decks, arresting wires, and underway replenishment oilers turns the battlefleet from a gunnery line into a mobile floating airfield. Constructing pure-steel hangar hulls ties up drydock slips for years, demanding a decisive political commitment over coastal defense monitors.',
    effectLabels: ['+20% naval attack', '+5% theater attack', '+20 km recon'],
    modifiers: {
      navalAttackBonus: 0.2,
      attackBonus: 0.05,
      reconRadiusBonusKm: 20,
    },
    unlocksBuilds: ['unit_naval'],
    requirements: [
      {
        id: 'req-nav-carrier-prereq',
        label: 'Adopted Convoy Escort Screening',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'nav-escort' },
      },
      {
        id: 'req-nav-carrier-yards',
        label: 'Controls 2+ Major Naval Bases',
        gate: 'hard',
        predicate: { kind: 'controls_node_category', category: 'base', minCount: 2 },
      },
      {
        id: 'req-nav-carrier-air-steel',
        label: 'Aviation Lv 5+ & Hull Steel (≥ 2.0 Mt)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.7,
        predicate: {
          kind: 'all',
          items: [
            { kind: 'branch_level', branch: 'air', min: 5 },
            { kind: 'resource_capacity', resource: 'steel', min: 2.0 },
          ],
        },
      },
    ],
  },
  {
    id: 'nav-amphib',
    branch: 'naval',
    tier: 3,
    name: 'Amphibious Assault Craft',
    short: 'Amphibious Craft',
    eraHint: 'Y128–136 Contested Littoral Landings',
    prereqIds: ['nav-carrier'],
    minBranchLevel: 8,
    researchCost: 120,
    summary:
      'Bow-ramp landing ships and beachhead logistics enable marines and infantry brigades to storm defended coastlines.',
    conceptualPremise:
      'Shallow-draft bow-ramp barges and floating pontoon causeways allow mechanized brigades to land across open shingle beaches without seizing an intact commercial port first. Every assault remains a razor-edge logistical race between naval gunfire suppression and the defenders’ coastal rail reserves.',
    effectLabels: ['+20% amphibious embarkation & assault', '+10% naval mobility'],
    modifiers: {
      amphibiousBonus: 0.2,
      navalMoveBonus: 0.1,
    },
    unlocksBuilds: ['unit_naval', 'base'],
    requirements: [
      {
        id: 'req-nav-amphib-prereq',
        label: 'Adopted Carrier Task Doctrine',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'nav-carrier' },
      },
      {
        id: 'req-nav-amphib-infra',
        label: '2+ Naval Bases & Heavy Industry Combine',
        gate: 'hard',
        predicate: {
          kind: 'all',
          items: [
            { kind: 'controls_node_category', category: 'base', minCount: 2 },
            { kind: 'controls_node_category', category: 'industry', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-nav-amphib-plan',
        label: 'Staging Port Local Plan (Supply ≥ 50%)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.75,
        predicate: { kind: 'has_local_plan_readiness', minPower: 50 },
      },
    ],
  },

  // ── ARMOUR ───────────────────────────────────────────────────────────────
  {
    id: 'arm-spearhead',
    branch: 'armour',
    tier: 1,
    name: 'Combined-Arms Spearheads',
    short: 'Spearheads',
    eraHint: 'Y121–127 Mechanized Shock Groups',
    prereqIds: [],
    minBranchLevel: 3,
    researchCost: 45,
    summary:
      'Synchronized tank battalions, half-track infantry, and self-propelled guns punch cleanly through static field lines.',
    conceptualPremise:
      'Pairing medium tanks directly with half-track sappers and self-propelled field guns cures the old folly of unsupported armor charging into anti-tank screens. The real hurdle is institutional: infantry and cavalry general staffs must surrender separate command chains to mixed divisional commanders.',
    effectLabels: ['+15% mech attack', '+15% mech move', '+5% attack'],
    modifiers: {
      mechAttackBonus: 0.15,
      mechMoveBonus: 0.15,
      attackBonus: 0.05,
    },
    unlocksBuilds: ['unit_armor'],
    requirements: [
      {
        id: 'req-arm-spear-ind',
        label: 'Heavy Industry Site or Steel ≥ 1.2 Mt',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'industry', minCount: 1 },
            { kind: 'resource_capacity', resource: 'steel', min: 1.2 },
          ],
        },
      },
      {
        id: 'req-arm-spear-oil',
        label: 'Mechanized Fuel Capacity (Oil ≥ 20 kbbl/d)',
        gate: 'soft',
        softBonusMul: 1.25,
        softPenaltyMul: 0.8,
        predicate: { kind: 'resource_capacity', resource: 'oil', min: 20 },
      },
      {
        id: 'req-arm-spear-depot',
        label: 'Forward Maintenance & Supply Depot',
        gate: 'soft',
        softBonusMul: 1.25,
        predicate: { kind: 'controls_node_category', category: 'depot', minCount: 1 },
      },
    ],
  },
  {
    id: 'arm-sloped',
    branch: 'armour',
    tier: 2,
    name: 'Sloped Heavy Armor',
    short: 'Sloped Armor',
    eraHint: 'Y124–131 Ballistic Metallurgy',
    prereqIds: ['arm-spearhead'],
    minBranchLevel: 6,
    researchCost: 80,
    summary:
      'Cast turrets and angled glacis plates dramatically increase effective armor thickness against anti-tank guns.',
    conceptualPremise:
      'Casting rounded turrets and welding sharply angled face-hardened glacis plates multiplies ballistic deflection without crushing provincial bridges under forty-ton hulls. Achieving uniform alloy hardness demands electric-arc furnaces and chrome-manganese imports that easily bottleneck wartime assembly lines.',
    effectLabels: ['+18% mech defense', '+6% defense'],
    modifiers: {
      mechDefenseBonus: 0.18,
      defenseBonus: 0.06,
    },
    unlocksBuilds: ['unit_armor'],
    requirements: [
      {
        id: 'req-arm-sloped-prereq',
        label: 'Adopted Combined-Arms Spearheads',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'arm-spearhead' },
      },
      {
        id: 'req-arm-sloped-ind',
        label: 'Controls Heavy Industry Combine',
        gate: 'hard',
        predicate: { kind: 'controls_node_category', category: 'industry', minCount: 1 },
      },
      {
        id: 'req-arm-sloped-steel',
        label: 'Armor-Plate Steel Capacity (≥ 2.5 Mt)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.7,
        predicate: { kind: 'resource_capacity', resource: 'steel', min: 2.5 },
      },
    ],
  },
  {
    id: 'arm-deepops',
    branch: 'armour',
    tier: 3,
    name: 'Deep Operation Corps',
    short: 'Deep Operations',
    eraHint: 'Y128–136 Operational Encirclement',
    prereqIds: ['arm-sloped'],
    minBranchLevel: 8,
    researchCost: 125,
    summary:
      'Echeloned mechanized exploitation groups race behind enemy fronts to sever depots, railheads, and command links.',
    conceptualPremise:
      'Echeloned mechanized shock armies bypass fortified pockets to paralyze rail junctions, telegraph exchanges, and corps headquarters sixty kilometers behind the line. Success depends entirely on synchronized air recon and motorized fuel columns; an outrun spearhead with dry tanks becomes an instant hostage.',
    effectLabels: ['+20% mech move', '+12% breakthrough', '+10% attack'],
    modifiers: {
      mechMoveBonus: 0.2,
      breakthroughBonus: 0.12,
      attackBonus: 0.1,
    },
    unlocksBuilds: ['unit_armor', 'depot'],
    requirements: [
      {
        id: 'req-arm-deep-prereq',
        label: 'Adopted Sloped Heavy Armor',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'arm-sloped' },
      },
      {
        id: 'req-arm-deep-cap',
        label: 'Output ≥ 25 & Active Forward Depot',
        gate: 'hard',
        predicate: {
          kind: 'all',
          items: [
            { kind: 'resource_capacity', resource: 'output', min: 25 },
            { kind: 'controls_node_category', category: 'depot', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-arm-deep-synergy',
        label: 'Motorized Columns or Field Wireless Adopted',
        gate: 'soft',
        softBonusMul: 1.4,
        softPenaltyMul: 0.7,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'has_tech', techId: 'eng-motor' },
            { kind: 'has_tech', techId: 'sig-wireless' },
          ],
        },
      },
    ],
  },

  // ── ENGINES ──────────────────────────────────────────────────────────────
  {
    id: 'eng-rail',
    branch: 'engines',
    tier: 1,
    name: 'Heavy Military Rail Gauges',
    short: 'Military Rail',
    eraHint: 'Y118–125 Strategic Rail Trunks',
    prereqIds: [],
    minBranchLevel: 3,
    researchCost: 40,
    summary:
      'Reinforced ballasting, double-track sidings, and heavy freight locomotives accelerate theater redeployment and depot flow.',
    conceptualPremise:
      'Upgrading provincial track beds with crushed-granite ballast, double passing sidings, and heavy freight locomotives turns regional trunk lines into armored mobilization arteries. Standardizing gauges across allied borders triggers fierce customs politics, yet doubles daily tonnage to the front.',
    effectLabels: ['+22% rail movement', '+40 km supply reach', '+6% industry output'],
    modifiers: {
      railMoveBonus: 0.22,
      supplyReachBonusKm: 40,
      industryOutputBonus: 0.06,
    },
    unlocksBuilds: ['rail', 'depot'],
    requirements: [
      {
        id: 'req-eng-rail-corridor',
        label: 'Controls Rail Corridor or Heavy Industry',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'corridor_network', lineCategory: 'rail', minCount: 1 },
            { kind: 'controls_node_category', category: 'industry', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-eng-rail-steel',
        label: 'Rail Rolling Steel Supply (≥ 1.2 Mt)',
        gate: 'soft',
        softBonusMul: 1.3,
        softPenaltyMul: 0.8,
        predicate: { kind: 'resource_capacity', resource: 'steel', min: 1.2 },
      },
      {
        id: 'req-eng-rail-graph',
        label: 'Connected Supply Graph (2+ Links)',
        gate: 'soft',
        softBonusMul: 1.25,
        predicate: { kind: 'graph_relation', relation: 'supplies', minEdges: 2 },
      },
    ],
  },
  {
    id: 'eng-motor',
    branch: 'engines',
    tier: 2,
    name: 'Motorized Logistics Columns',
    short: 'Motor Columns',
    eraHint: 'Y123–130 Off-Rail Sustainment',
    prereqIds: ['eng-rail'],
    minBranchLevel: 6,
    researchCost: 75,
    summary:
      'Standardized six-wheel cargo trucks and mobile repair workshops keep armies advancing far beyond the railhead.',
    conceptualPremise:
      'Interchangeable six-wheel cargo chassis, mobile tire vulcanizers, and standardized spare-parts crates decouple operational tempo from fixed railheads. Every motorized division adds a permanent thirst for refined diesel and rubber, shifting logistical vulnerability from rail bridges to refineries.',
    effectLabels: ['+18% land move', '+30 km supply reach'],
    modifiers: {
      moveBonus: 0.18,
      supplyReachBonusKm: 30,
    },
    unlocksBuilds: ['depot', 'unit_brigade'],
    requirements: [
      {
        id: 'req-eng-motor-prereq',
        label: 'Adopted Heavy Military Rail Gauges',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'eng-rail' },
      },
      {
        id: 'req-eng-motor-corridors',
        label: '2+ Rail or Supply Corridors',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'corridor_network', lineCategory: 'rail', minCount: 2 },
            { kind: 'corridor_network', lineCategory: 'supply', minCount: 2 },
          ],
        },
      },
      {
        id: 'req-eng-motor-fuel',
        label: 'Fuel Supply (Oil ≥ 20) & Theater Depot',
        gate: 'soft',
        softBonusMul: 1.3,
        softPenaltyMul: 0.75,
        predicate: {
          kind: 'all',
          items: [
            { kind: 'resource_capacity', resource: 'oil', min: 20 },
            { kind: 'controls_node_category', category: 'depot', minCount: 1 },
          ],
        },
      },
    ],
  },
  {
    id: 'eng-turbines',
    branch: 'engines',
    tier: 3,
    name: 'High-Output Marine Turbines',
    short: 'Marine Turbines',
    eraHint: 'Y127–135 Superheated Propulsion',
    prereqIds: ['eng-motor'],
    minBranchLevel: 8,
    researchCost: 115,
    summary:
      'High-pressure geared steam turbines give cruisers, carriers, and fast transports decisive strategic reach across seas.',
    conceptualPremise:
      'Precision-hobbed double-reduction gears and high-pressure water-tube boilers squeeze 32-knot flank speed from escort cruisers without sacrificing patrol endurance. Only dockyards equipped with climate-controlled gear-cutting halls can hold micron tolerances under wartime surge quotas.',
    effectLabels: ['+20% naval move', '+10% sea supply'],
    modifiers: {
      navalMoveBonus: 0.2,
      seaSupplyBonus: 0.1,
    },
    unlocksBuilds: ['base', 'unit_naval'],
    requirements: [
      {
        id: 'req-eng-turb-prereq',
        label: 'Adopted Motorized Logistics Columns',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'eng-motor' },
      },
      {
        id: 'req-eng-turb-yards',
        label: 'Controls Naval Base & Heavy Industry',
        gate: 'hard',
        predicate: {
          kind: 'all',
          items: [
            { kind: 'controls_node_category', category: 'base', minCount: 1 },
            { kind: 'controls_node_category', category: 'industry', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-eng-turb-res',
        label: 'Fuel Oil (≥ 40) & Turbine Steel (≥ 2.0 Mt)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.75,
        predicate: {
          kind: 'all',
          items: [
            { kind: 'resource_capacity', resource: 'oil', min: 40 },
            { kind: 'resource_capacity', resource: 'steel', min: 2.0 },
          ],
        },
      },
    ],
  },

  // ── CHEMISTRY ────────────────────────────────────────────────────────────
  {
    id: 'chm-synfuel',
    branch: 'chemistry',
    tier: 1,
    name: 'Synthetic Fuel Cracker Plants',
    short: 'Synfuel Crackers',
    eraHint: 'Y120–127 Petrochemical Autonomy',
    prereqIds: [],
    minBranchLevel: 3,
    researchCost: 45,
    summary:
      'Catalytic cracking and coal-to-liquid combines safeguard high-octane aviation spirit and diesel reserves during blockade.',
    conceptualPremise:
      'High-pressure catalytic cracking and coal-hydrogenation towers wring aviation spirit, lubricants, and explosives precursors out of low-grade domestic lignite and shale. The capital cost is staggering and plants are fragile fireballs under air raid, but they break a blockade’s stranglehold on mobility.',
    effectLabels: ['+25% oil security & industry output', '+25 km supply resilience'],
    modifiers: {
      industryOutputBonus: 0.25,
      supplyReachBonusKm: 25,
    },
    unlocksBuilds: ['oil', 'industry'],
    requirements: [
      {
        id: 'req-chm-syn-site',
        label: 'Controls Oil Combine or Heavy Industry',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'oil', minCount: 1 },
            { kind: 'controls_node_category', category: 'industry', minCount: 1 },
          ],
        },
      },
      {
        id: 'req-chm-syn-out',
        label: 'Chemical Engineering Base (Output ≥ 20)',
        gate: 'soft',
        softBonusMul: 1.3,
        softPenaltyMul: 0.8,
        predicate: { kind: 'resource_capacity', resource: 'output', min: 20 },
      },
      {
        id: 'req-chm-syn-flow',
        label: 'Oil Flow Line or Production Graph Link',
        gate: 'soft',
        softBonusMul: 1.25,
        predicate: {
          kind: 'any',
          items: [
            { kind: 'corridor_network', lineCategory: 'oilFlow', minCount: 1 },
            { kind: 'graph_relation', relation: 'produces_for', minEdges: 1 },
          ],
        },
      },
    ],
  },
  {
    id: 'chm-concrete',
    branch: 'chemistry',
    tier: 2,
    name: 'Reinforced Concrete Bastions',
    short: 'Concrete Bastions',
    eraHint: 'Y123–130 Fortress Hinge Works',
    prereqIds: ['chm-synfuel'],
    minBranchLevel: 6,
    researchCost: 80,
    summary:
      'High-density steel-reinforced casemates and blast-baffled magazines shrug off sustained siege artillery bombardment.',
    conceptualPremise:
      'Pozzolanic sea-grade cements poured over dense rebar lattices and blast-baffled subterranean magazines allow coastal hinges like Cap de Creus and the Straits to absorb days of heavy plunging fire. Pouring monolithic works ties up cement kilns and rail cars needed for peacetime expansion.',
    effectLabels: ['+22% fort defense', '+6% defense'],
    modifiers: {
      fortDefenseBonus: 0.22,
      defenseBonus: 0.06,
    },
    unlocksBuilds: ['fort'],
    requirements: [
      {
        id: 'req-chm-conc-prereq',
        label: 'Adopted Synthetic Fuel Cracker Plants',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'chm-synfuel' },
      },
      {
        id: 'req-chm-conc-fort',
        label: 'Controls a Fortification Site',
        gate: 'hard',
        predicate: { kind: 'controls_node_category', category: 'fort', minCount: 1 },
      },
      {
        id: 'req-chm-conc-plan',
        label: 'Fortress Local Plan Blueprint (Defense ≥ 60)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.75,
        predicate: { kind: 'has_local_plan_readiness', category: 'fort', minDefense: 60 },
      },
    ],
  },
  {
    id: 'chm-propellants',
    branch: 'chemistry',
    tier: 3,
    name: 'High-Explosive Rocket Propellants',
    short: 'HE Propellants',
    eraHint: 'Y128–136 Standoff Ordnance',
    prereqIds: ['chm-concrete'],
    minBranchLevel: 8,
    researchCost: 120,
    summary:
      'Double-base smokeless charges and solid-fuel rocket boosters extend bombardment range and lethality across the theater.',
    conceptualPremise:
      'Stabilized double-base nitro-cellulose grains and extruded solid-fuel rocket charges let mobile batteries saturate fortified belts from beyond counter-battery range. Strict temperature curing and acid-plant purity standards punish any arsenal that cuts corners during wartime surges.',
    effectLabels: ['+18% arty/rocket attack', '+15% arty/rocket range', '+5% attack'],
    modifiers: {
      artyAttackBonus: 0.18,
      artyRangeBonus: 0.15,
      attackBonus: 0.05,
    },
    unlocksBuilds: ['industry', 'fort'],
    requirements: [
      {
        id: 'req-chm-prop-prereq',
        label: 'Adopted Reinforced Concrete Bastions',
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: 'chm-concrete' },
      },
      {
        id: 'req-chm-prop-combines',
        label: '2+ Industrial Combines (or Industry + Oil Combine)',
        gate: 'hard',
        predicate: {
          kind: 'any',
          items: [
            { kind: 'controls_node_category', category: 'industry', minCount: 2 },
            {
              kind: 'all',
              items: [
                { kind: 'controls_node_category', category: 'industry', minCount: 1 },
                { kind: 'controls_node_category', category: 'oil', minCount: 1 },
              ],
            },
          ],
        },
      },
      {
        id: 'req-chm-prop-cap',
        label: 'Arsenal Output (≥ 35) & Steel (≥ 2.0 Mt)',
        gate: 'soft',
        softBonusMul: 1.35,
        softPenaltyMul: 0.7,
        predicate: {
          kind: 'all',
          items: [
            { kind: 'resource_capacity', resource: 'output', min: 35 },
            { kind: 'resource_capacity', resource: 'steel', min: 2.0 },
          ],
        },
      },
    ],
  },
];

export const TECH_BY_ID = new Map<string, TechTreeNode>(TECH_TREE_CATALOG.map((t) => [t.id, t]));

function toTechTreeNode(c: CustomTechBlueprint): TechTreeNode {
  return {
    id: c.id,
    branch: c.branch,
    tier: c.tier,
    name: c.name,
    short: c.short || c.name.slice(0, 18),
    eraHint: c.eraHint,
    prereqIds: Array.isArray(c.prereqIds) ? c.prereqIds : [],
    minBranchLevel: typeof c.minBranchLevel === 'number' ? c.minBranchLevel : 1,
    researchCost: Math.max(10, Number(c.researchCost) || 50),
    summary: c.summary || '',
    conceptualPremise: c.conceptualPremise,
    effectLabels: Array.isArray(c.effectLabels) ? c.effectLabels : [],
    modifiers: (c.modifiers || {}) as TechNodeModifiers,
    requirements: Array.isArray(c.requirements) ? c.requirements : [],
    unlocksBuilds: c.unlocksBuilds,
    custom: c.custom ?? true,
  };
}

/**
 * Returns the full ordered catalog of built-in TechTreeNodes layered with any user-authored customTechs.
 */
export function getAllTechBlueprints(customTechs?: CustomTechBlueprint[]): TechTreeNode[] {
  if (!customTechs || customTechs.length === 0) return TECH_TREE_CATALOG;
  const map = new Map<string, TechTreeNode>();
  for (const t of TECH_TREE_CATALOG) map.set(t.id, t);
  for (const c of customTechs) {
    if (!c?.id) continue;
    map.set(c.id, toTechTreeNode(c));
  }
  return Array.from(map.values());
}

/**
 * Resolves a TechTreeNode by ID across both the built-in catalog and optional user-authored customTechs.
 */
export function getTechNode(
  techId: string,
  customTechs?: CustomTechBlueprint[]
): TechTreeNode | undefined {
  if (customTechs && customTechs.length > 0) {
    const customHit = customTechs.find((c) => c.id === techId);
    if (customHit) return toTechTreeNode(customHit);
  }
  return TECH_BY_ID.get(techId);
}

/**
 * Grounded world requirements for every StrategicBuildKind (used in Build Queue & Layer 0 evaluation).
 */
export const STRATEGIC_BUILD_REQUIREMENTS: Record<StrategicBuildKind, RequirementRule[]> = {
  fort: [
    {
      id: 'bld-fort-steel',
      label: 'Rebar & Plate Steel (≥ 1.0 Mt)',
      gate: 'soft',
      softBonusMul: 1.25,
      softPenaltyMul: 0.8,
      predicate: { kind: 'resource_capacity', resource: 'steel', min: 1.0 },
    },
    {
      id: 'bld-fort-doctrine',
      label: 'Concrete Bastions Tech or Chemistry Lv 5+',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: {
        kind: 'any',
        items: [
          { kind: 'has_tech', techId: 'chm-concrete' },
          { kind: 'branch_level', branch: 'chemistry', min: 5 },
        ],
      },
    },
  ],
  depot: [
    {
      id: 'bld-depot-corridor',
      label: 'Connected Rail or Supply Corridor',
      gate: 'soft',
      softBonusMul: 1.25,
      softPenaltyMul: 0.85,
      predicate: {
        kind: 'any',
        items: [
          { kind: 'corridor_network', lineCategory: 'rail', minCount: 1 },
          { kind: 'corridor_network', lineCategory: 'supply', minCount: 1 },
        ],
      },
    },
    {
      id: 'bld-depot-out',
      label: 'Quartermaster Output (≥ 12)',
      gate: 'soft',
      softBonusMul: 1.2,
      predicate: { kind: 'resource_capacity', resource: 'output', min: 12 },
    },
  ],
  rail: [
    {
      id: 'bld-rail-out',
      label: 'Industrial Construction Base (Output ≥ 10)',
      gate: 'hard',
      predicate: { kind: 'resource_capacity', resource: 'output', min: 10 },
    },
    {
      id: 'bld-rail-steel',
      label: 'Rail-Grade Steel Rolling (≥ 1.2 Mt)',
      gate: 'soft',
      softBonusMul: 1.3,
      softPenaltyMul: 0.75,
      predicate: { kind: 'resource_capacity', resource: 'steel', min: 1.2 },
    },
    {
      id: 'bld-rail-tech',
      label: 'Heavy Military Rail Gauges Adopted',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: { kind: 'has_tech', techId: 'eng-rail' },
    },
  ],
  oil: [
    {
      id: 'bld-oil-base',
      label: 'Existing Industry or Oil Combine',
      gate: 'soft',
      softBonusMul: 1.3,
      softPenaltyMul: 0.8,
      predicate: {
        kind: 'any',
        items: [
          { kind: 'controls_node_category', category: 'industry', minCount: 1 },
          { kind: 'controls_node_category', category: 'oil', minCount: 1 },
        ],
      },
    },
    {
      id: 'bld-oil-chem',
      label: 'Synfuel Crackers Tech or Chemistry Lv 5+',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: {
        kind: 'any',
        items: [
          { kind: 'has_tech', techId: 'chm-synfuel' },
          { kind: 'branch_level', branch: 'chemistry', min: 5 },
        ],
      },
    },
  ],
  industry: [
    {
      id: 'bld-ind-cap',
      label: 'Steel ≥ 1.0 Mt or Output ≥ 15',
      gate: 'hard',
      predicate: {
        kind: 'any',
        items: [
          { kind: 'resource_capacity', resource: 'steel', min: 1.0 },
          { kind: 'resource_capacity', resource: 'output', min: 15 },
        ],
      },
    },
    {
      id: 'bld-ind-rail',
      label: 'Active Rail Freight Trunk',
      gate: 'soft',
      softBonusMul: 1.25,
      softPenaltyMul: 0.8,
      predicate: { kind: 'corridor_network', lineCategory: 'rail', minCount: 1 },
    },
  ],
  airfield: [
    {
      id: 'bld-air-oil',
      label: 'Aviation Spirit Stockpile (Oil ≥ 10 kbbl/d)',
      gate: 'soft',
      softBonusMul: 1.25,
      softPenaltyMul: 0.8,
      predicate: { kind: 'resource_capacity', resource: 'oil', min: 10 },
    },
    {
      id: 'bld-air-tech',
      label: 'Forward Air Strips Adopted',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: { kind: 'has_tech', techId: 'air-strips' },
    },
  ],
  base: [
    {
      id: 'bld-base-steel',
      label: 'Drydock & Crane Steel (≥ 1.5 Mt)',
      gate: 'soft',
      softBonusMul: 1.3,
      softPenaltyMul: 0.75,
      predicate: { kind: 'resource_capacity', resource: 'steel', min: 1.5 },
    },
    {
      id: 'bld-base-nav',
      label: 'Naval Engineering Cadre (Lv 4+)',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: { kind: 'branch_level', branch: 'naval', min: 4 },
    },
  ],
  unit_brigade: [
    {
      id: 'bld-brig-pop',
      label: 'Mobilization Pool (Pop ≥ 2.0M)',
      gate: 'hard',
      predicate: { kind: 'resource_capacity', resource: 'pop', min: 2.0 },
    },
    {
      id: 'bld-brig-depot',
      label: 'Active Theater Supply Depot',
      gate: 'soft',
      softBonusMul: 1.25,
      softPenaltyMul: 0.85,
      predicate: { kind: 'controls_node_category', category: 'depot', minCount: 1 },
    },
  ],
  unit_armor: [
    {
      id: 'bld-arm-ind',
      label: 'Controls Heavy Industry Combine',
      gate: 'hard',
      predicate: { kind: 'controls_node_category', category: 'industry', minCount: 1 },
    },
    {
      id: 'bld-arm-steel',
      label: 'Armor Steel Capacity (≥ 1.5 Mt)',
      gate: 'soft',
      softBonusMul: 1.3,
      softPenaltyMul: 0.75,
      predicate: { kind: 'resource_capacity', resource: 'steel', min: 1.5 },
    },
    {
      id: 'bld-arm-oil',
      label: 'Mechanized Fuel Supply (Oil ≥ 15 kbbl/d)',
      gate: 'soft',
      softBonusMul: 1.25,
      softPenaltyMul: 0.8,
      predicate: { kind: 'resource_capacity', resource: 'oil', min: 15 },
    },
  ],
  unit_air: [
    {
      id: 'bld-uair-field',
      label: 'Controls Operational Airfield',
      gate: 'hard',
      predicate: { kind: 'controls_node_category', category: 'airfield', minCount: 1 },
    },
    {
      id: 'bld-uair-oil',
      label: 'High-Octane Fuel (Oil ≥ 15 kbbl/d)',
      gate: 'soft',
      softBonusMul: 1.3,
      softPenaltyMul: 0.75,
      predicate: { kind: 'resource_capacity', resource: 'oil', min: 15 },
    },
    {
      id: 'bld-uair-branch',
      label: 'Aviation Doctrine Lv 5+',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: { kind: 'branch_level', branch: 'air', min: 5 },
    },
  ],
  unit_naval: [
    {
      id: 'bld-unav-base',
      label: 'Controls Coastal Naval Base',
      gate: 'hard',
      predicate: { kind: 'controls_node_category', category: 'base', minCount: 1 },
    },
    {
      id: 'bld-unav-steel',
      label: 'Pure-Steel Hull Capacity (≥ 2.0 Mt)',
      gate: 'soft',
      softBonusMul: 1.3,
      softPenaltyMul: 0.7,
      predicate: { kind: 'resource_capacity', resource: 'steel', min: 2.0 },
    },
    {
      id: 'bld-unav-branch',
      label: 'Naval Doctrine Lv 5+',
      gate: 'soft',
      softBonusMul: 1.25,
      predicate: { kind: 'branch_level', branch: 'naval', min: 5 },
    },
  ],
};

export interface FactionDoctrineModifiers {
  attackMul: number;
  defenseMul: number;
  moveMul: number;
  mechMoveMul: number;
  airMoveMul: number;
  navalMoveMul: number;
  fortDefenseMul: number;
  supplyReachBonusKm: number;
  reconRadiusBonusKm: number;
  industryOutputMul: number;
  unlockedIds: string[];
  avgTech: number;
  researchRatePerTurn: number;
  // Granular branch/domain multipliers consumed by simulation
  mechAttackMul: number;
  mechDefenseMul: number;
  airAttackMul: number;
  airDefenseMul: number;
  navalAttackMul: number;
  navalDefenseMul: number;
  artyAttackMul: number;
  artyRangeMul: number;
  railMoveBonus: number;
  amphibiousBonus: number;
  breakthroughBonus: number;
  industrialSlots: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clampMul(n: number, min = 0.72, max = 2.4): number {
  return round3(Math.max(min, Math.min(max, n)));
}

function resolveActiveProvingNode(
  age: AgeEra,
  faction: FactionId,
  provingNodeId?: string
): MapNode | null {
  if (!provingNodeId) return null;
  const node = (age.nodes || []).find((n) => n.id === provingNodeId);
  if (!node) return null;
  if (!node.faction) return null;
  if (node.faction === faction || areFactionsAllied(node.faction, faction)) {
    return node;
  }
  return null;
}

function buildEffectiveTechRequirements(
  tech: TechTreeNode,
  customTechs?: CustomTechBlueprint[]
): RequirementRule[] {
  const rules: RequirementRule[] = [];
  const existing = Array.isArray(tech.requirements) ? tech.requirements : [];

  const hasBranchCheck = existing.some(
    (r) => r.predicate.kind === 'branch_level' && r.predicate.branch === tech.branch
  );
  if (tech.minBranchLevel > 1 && !hasBranchCheck) {
    rules.push({
      id: `auto-branch-${tech.id}`,
      label: `${TECH_BRANCH_META[tech.branch].label} Level ${tech.minBranchLevel}+`,
      gate: 'hard',
      predicate: { kind: 'branch_level', branch: tech.branch, min: tech.minBranchLevel },
    });
  }

  for (const preId of tech.prereqIds || []) {
    const alreadyChecked = existing.some(
      (r) => r.predicate.kind === 'has_tech' && r.predicate.techId === preId
    );
    if (!alreadyChecked) {
      const preNode = getTechNode(preId, customTechs);
      rules.push({
        id: `auto-prereq-${tech.id}-${preId}`,
        label: `Adopted ${preNode ? preNode.name : preId}`,
        gate: 'hard',
        predicate: { kind: 'has_tech', techId: preId },
      });
    }
  }

  return [...rules, ...existing];
}

/**
 * Selects the primary PowerEntry for a FactionId (prefers exact id match, else highest industrial output on that side).
 */
export function resolvePrimaryPowerForFaction(
  powers: PowerEntry[],
  faction: FactionId
): PowerEntry | null {
  if (!powers || powers.length === 0) return null;
  const exact = powers.find((p) => p.id === faction);
  if (exact) return exact;
  const sideMatches = powers.filter((p) => p.side === faction);
  if (sideMatches.length === 0) return null;
  return sideMatches.reduce((best, cur) => ((Number(cur.out) || 0) > (Number(best.out) || 0) ? cur : best));
}

/**
 * Computes live Grand Strategy & Wargame modifiers directly from a PowerEntry + unlocked tech IDs.
 * Smooth baseline scaling ensures dragging any radar slider immediately shifts combat/economy modifiers!
 */
export function computePowerModifiers(
  power: PowerEntry | null | undefined,
  unlockedTechIds: string[] = [],
  customTechs?: CustomTechBlueprint[],
  rulebook?: WorldRulebookConfig
): FactionDoctrineModifiers {
  const tech: PowerTech = power?.tech || {
    signals: 5,
    air: 5,
    naval: 5,
    armour: 5,
    engines: 5,
    chemistry: 5,
  };

  const signals = Number(tech.signals) || 5;
  const air = Number(tech.air) || 5;
  const naval = Number(tech.naval) || 5;
  const armour = Number(tech.armour) || 5;
  const engines = Number(tech.engines) || 5;
  const chemistry = Number(tech.chemistry) || 5;

  const avgTech = Number(((signals + air + naval + armour + engines + chemistry) / 6).toFixed(2));
  const out = Math.max(0, Number(power?.out) || 20);

  // Baseline smooth scaling centered at level 5 (1.0x)
  let attackMul = 1 + (armour - 5) * 0.025 + (air - 5) * 0.015 + (signals - 5) * 0.015;
  let defenseMul = 1 + (chemistry - 5) * 0.02 + (signals - 5) * 0.02 + (armour - 5) * 0.01;
  let moveMul = 1 + (engines - 5) * 0.03;
  let mechMoveMul = 1 + (engines - 5) * 0.025 + (armour - 5) * 0.025;
  let airMoveMul = 1 + (air - 5) * 0.035 + (engines - 5) * 0.015;
  let navalMoveMul = 1 + (naval - 5) * 0.03 + (engines - 5) * 0.02;
  let fortDefenseMul = 1 + (chemistry - 5) * 0.03;
  let supplyReachBonusKm = Math.max(0, Math.round((engines - 4) * 8 + (signals - 4) * 4));
  let reconRadiusBonusKm = Math.max(0, Math.round((signals - 4) * 10 + (air - 4) * 5));
  let industryOutputMul = 1 + (chemistry - 5) * 0.025 + (engines - 5) * 0.02;

  let mechAttackMul = 1 + (armour - 5) * 0.025;
  let mechDefenseMul = 1 + (armour - 5) * 0.02;
  let airAttackMul = 1 + (air - 5) * 0.025;
  let airDefenseMul = 1 + (signals - 5) * 0.015 + (air - 5) * 0.015;
  let navalAttackMul = 1 + (naval - 5) * 0.025;
  let navalDefenseMul = 1 + (naval - 5) * 0.02;
  let artyAttackMul = 1 + (chemistry - 5) * 0.025;
  let artyRangeMul = 1 + (chemistry - 5) * 0.015;
  let railMoveBonus = Math.max(0, (engines - 5) * 0.02);
  let amphibiousBonus = 0;
  let breakthroughBonus = 0;

  const uniqueUnlocked: string[] = [];
  const seen = new Set<string>();
  for (const id of unlockedTechIds) {
    if (seen.has(id)) continue;
    const node = getTechNode(id, customTechs);
    if (!node) continue;
    seen.add(id);
    uniqueUnlocked.push(id);
    const m = node.modifiers;
    if (m.attackBonus) attackMul += m.attackBonus;
    if (m.defenseBonus) defenseMul += m.defenseBonus;
    if (m.moveBonus) moveMul += m.moveBonus;
    if (m.mechMoveBonus) mechMoveMul += m.mechMoveBonus;
    if (m.airMoveBonus) airMoveMul += m.airMoveBonus;
    if (m.navalMoveBonus) navalMoveMul += m.navalMoveBonus;
    if (m.fortDefenseBonus) fortDefenseMul += m.fortDefenseBonus;
    if (m.supplyReachBonusKm) supplyReachBonusKm += m.supplyReachBonusKm;
    if (m.reconRadiusBonusKm) reconRadiusBonusKm += m.reconRadiusBonusKm;
    if (m.industryOutputBonus) industryOutputMul += m.industryOutputBonus;
    if (m.mechAttackBonus) mechAttackMul += m.mechAttackBonus;
    if (m.mechDefenseBonus) mechDefenseMul += m.mechDefenseBonus;
    if (m.airAttackBonus) airAttackMul += m.airAttackBonus;
    if (m.airDefenseBonus) airDefenseMul += m.airDefenseBonus;
    if (m.navalAttackBonus) navalAttackMul += m.navalAttackBonus;
    if (m.navalDefenseBonus) navalDefenseMul += m.navalDefenseBonus;
    if (m.artyAttackBonus) artyAttackMul += m.artyAttackBonus;
    if (m.artyRangeBonus) artyRangeMul += m.artyRangeBonus;
    if (m.railMoveBonus) railMoveBonus += m.railMoveBonus;
    if (m.amphibiousBonus) amphibiousBonus += m.amphibiousBonus;
    if (m.breakthroughBonus) breakthroughBonus += m.breakthroughBonus;
  }

  const researchRatePerTurn = Math.max(
    8,
    Math.round(10 + Math.sqrt(out) * 2.4 + avgTech * 1.6)
  );
  const slotDivisor = Math.max(5, getParam(rulebook, 'strategy.industrialSlotDivisor'));
  const maxSlots = slotDivisor < 25 ? 8 : 5;
  const industrialSlots = Math.max(1, Math.min(maxSlots, Math.floor(1 + out / slotDivisor)));

  return {
    attackMul: clampMul(attackMul),
    defenseMul: clampMul(defenseMul),
    moveMul: clampMul(moveMul),
    mechMoveMul: clampMul(mechMoveMul),
    airMoveMul: clampMul(airMoveMul),
    navalMoveMul: clampMul(navalMoveMul),
    fortDefenseMul: clampMul(fortDefenseMul),
    supplyReachBonusKm: Math.max(0, Math.round(supplyReachBonusKm)),
    reconRadiusBonusKm: Math.max(0, Math.round(reconRadiusBonusKm)),
    industryOutputMul: clampMul(industryOutputMul),
    unlockedIds: uniqueUnlocked,
    avgTech,
    researchRatePerTurn,
    mechAttackMul: clampMul(mechAttackMul),
    mechDefenseMul: clampMul(mechDefenseMul),
    airAttackMul: clampMul(airAttackMul),
    airDefenseMul: clampMul(airDefenseMul),
    navalAttackMul: clampMul(navalAttackMul),
    navalDefenseMul: clampMul(navalDefenseMul),
    artyAttackMul: clampMul(artyAttackMul),
    artyRangeMul: clampMul(artyRangeMul),
    railMoveBonus: round3(Math.max(0, railMoveBonus)),
    amphibiousBonus: round3(Math.max(0, amphibiousBonus)),
    breakthroughBonus: round3(Math.max(0, breakthroughBonus)),
    industrialSlots,
  };
}

/**
 * Computes combined Tech & Doctrine modifiers for a faction inside an AgeEra.
 */
export function computeFactionModifiers(
  age: AgeEra,
  faction: FactionId,
  opts?: { customTechs?: CustomTechBlueprint[]; rulebook?: WorldRulebookConfig }
): FactionDoctrineModifiers {
  const power = resolvePrimaryPowerForFaction(age.powers || [], faction);
  const unlocked = age.strategy?.unlockedTechs?.[faction] || [];
  return computePowerModifiers(power, unlocked, opts?.customTechs, opts?.rulebook);
}

/**
 * Pure Layer 0 Blueprint Evaluator: evaluates live world requirements, proving-ground bonus,
 * rulebook scale, and custom research_speed rules with a full clickable CalcTrace.
 */
export function evaluateTechBlueprint(
  techId: string,
  age: AgeEra,
  faction: FactionId,
  opts?: StrategyEvalOptions
): TechBlueprintEvaluation | null {
  const tech = getTechNode(techId, opts?.customTechs);
  if (!tech) return null;

  const effectiveRulebook = opts?.rulebook ?? DEFAULT_RULEBOOK_CONFIG;
  const strategy = ensureAgeStrategy(age);
  const unlocked = (strategy.unlockedTechs[faction] || []).includes(tech.id);
  const activeProject =
    strategy.researchProjects.find((r) => r.faction === faction && r.techId === tech.id) || null;

  // Ensure powerOverride (if editing a secondary power on the same side) is visible to branch/resource predicates
  const ageForEval: AgeEra = opts?.powerOverride
    ? {
        ...age,
        powers: [
          opts.powerOverride,
          ...(age.powers || []).filter((p) => p.id !== opts.powerOverride!.id),
        ],
      }
    : age;

  const ctx: RequirementEvalContext = {
    age: ageForEval,
    faction,
    localPlans: opts?.localPlans,
    timeline: opts?.timeline,
    worldVars: opts?.worldVars,
    season: age.meta?.season,
  };

  const rules = buildEffectiveTechRequirements(tech, opts?.customTechs);
  const evaluation = evaluateRequirementRules(
    rules,
    ctx,
    effectiveRulebook.strictness,
    `${tech.name} Requirements`
  );

  const mods = opts?.powerOverride
    ? computePowerModifiers(
        opts.powerOverride,
        strategy.unlockedTechs[faction] || [],
        opts?.customTechs,
        effectiveRulebook
      )
    : computeFactionModifiers(age, faction, {
        customTechs: opts?.customTechs,
        rulebook: effectiveRulebook,
      });

  const baseRate = mods.researchRatePerTurn;
  const steps: CalcTraceStep[] = [
    {
      label: 'Base Faction R&D Rate',
      value: baseRate,
      op: 'base',
      note: 'Derived from industrial output & average tech level',
    },
    {
      label: 'World Soft Requirements',
      value: evaluation.speedMultiplier,
      op: 'mul',
      note: `${evaluation.softPassedCount}/${evaluation.softTotalCount} soft accelerators met`,
    },
  ];

  const provingId = opts?.provingNodeId ?? activeProject?.provingNodeId;
  const provingBonusParam = getParam(effectiveRulebook, 'strategy.provingGroundBonus');
  const activeProvingNode = resolveActiveProvingNode(age, faction, provingId);
  let provingMul = 1.0;

  if (activeProvingNode) {
    provingMul = Number((1 + provingBonusParam).toFixed(2));
    steps.push({
      label: `Proving Site (${activeProvingNode.name})`,
      value: provingMul,
      op: 'mul',
      paramKey: 'strategy.provingGroundBonus',
      note: `+${Math.round(provingBonusParam * 100)}% prototype field-trial bonus`,
    });
  } else if (provingId) {
    steps.push({
      label: 'Anchored Proving Site Contested',
      value: 1.0,
      op: 'check',
      paramKey: 'strategy.provingGroundBonus',
      note: 'Site no longer friendly/allied — bonus suspended',
    });
  }

  const rateScale = getParam(effectiveRulebook, 'strategy.researchRateScale');
  steps.push({
    label: 'Rulebook Research Speed Scale',
    value: Number(rateScale.toFixed(2)),
    op: 'mul',
    paramKey: 'strategy.researchRateScale',
    note: 'Global tempo parameter from Open Rulebook',
  });

  const hookRes = evaluateCustomRulesForHook(
    effectiveRulebook.customRules,
    'research_speed',
    ctx
  );
  if (hookRes.triggered.length > 0) {
    for (const trig of hookRes.triggered) {
      steps.push({
        label: trig.name,
        value: trig.effectSummary,
        op: 'rule',
        ruleId: trig.ruleId,
        note: 'Custom research_speed rule',
      });
    }
  }

  const rawRate =
    baseRate * evaluation.speedMultiplier * provingMul * rateScale * hookRes.multiplier +
    hookRes.additiveBonus;
  const effectiveRatePerTurn = Math.max(1, Math.round(rawRate));

  const remainingPts = activeProject
    ? Math.max(0, tech.researchCost * (1 - activeProject.progress / 100))
    : tech.researchCost;
  const estTurns = unlocked ? 0 : Math.max(1, Math.ceil(remainingPts / effectiveRatePerTurn));

  const speedTrace: CalcTrace = {
    label: `${tech.short} Research Speed`,
    result: effectiveRatePerTurn,
    unit: 'pts/turn',
    formula: 'baseRate × softReqMul × provingMul × researchRateScale',
    steps,
  };

  return {
    tech,
    unlocked,
    activeProject,
    evaluation,
    effectiveRatePerTurn,
    estTurns,
    speedTrace,
  };
}

/**
 * Pure Layer 0 Evaluator for Strategic Build orders against real world infrastructure & resources.
 */
export function evaluateBuildBlueprint(
  kind: StrategicBuildKind,
  age: AgeEra,
  faction: FactionId,
  opts?: {
    localPlans?: Record<string, LocalPlan>;
    timeline?: TimelineEvent[];
    worldVars?: Record<string, number | string | boolean>;
    rulebook?: WorldRulebookConfig;
    powerOverride?: PowerEntry | null;
  }
): RequirementSuiteEvaluation {
  const effectiveRulebook = opts?.rulebook ?? DEFAULT_RULEBOOK_CONFIG;
  const ageForEval: AgeEra = opts?.powerOverride
    ? {
        ...age,
        powers: [
          opts.powerOverride,
          ...(age.powers || []).filter((p) => p.id !== opts.powerOverride!.id),
        ],
      }
    : age;

  const ctx: RequirementEvalContext = {
    age: ageForEval,
    faction,
    localPlans: opts?.localPlans,
    timeline: opts?.timeline,
    worldVars: opts?.worldVars,
    season: age.meta?.season,
  };

  const rules = STRATEGIC_BUILD_REQUIREMENTS[kind] || [];
  const meta = STRATEGIC_BUILD_CATALOG[kind];
  return evaluateRequirementRules(
    rules,
    ctx,
    effectiveRulebook.strictness,
    `${meta?.label || kind} Requirements`
  );
}

/**
 * Normalizes and clones an Age's optional AgeStrategyState without mutating input.
 */
export function ensureAgeStrategy(age?: AgeEra | null): AgeStrategyState {
  const raw = age?.strategy;
  const unlockedTechs: Record<string, string[]> = {};
  if (raw?.unlockedTechs) {
    for (const [k, list] of Object.entries(raw.unlockedTechs)) {
      unlockedTechs[k] = Array.isArray(list) ? [...list] : [];
    }
  }
  return {
    unlockedTechs,
    buildQueue: Array.isArray(raw?.buildQueue) ? raw.buildQueue.map((b) => ({ ...b })) : [],
    researchProjects: Array.isArray(raw?.researchProjects)
      ? raw.researchProjects.map((r) => ({ ...r }))
      : [],
  };
}

/**
 * Checks whether a faction meets prerequisites, branch level, and world requirements to research a tech node.
 */
export function canResearchTech(
  age: AgeEra,
  faction: FactionId,
  techId: string,
  powerOverride?: PowerEntry | null,
  opts?: StrategyEvalOptions
): { allowed: boolean; alreadyUnlocked: boolean; reasons: string[] } {
  const node = getTechNode(techId, opts?.customTechs);
  if (!node) {
    return { allowed: false, alreadyUnlocked: false, reasons: ['Unknown technology ID.'] };
  }
  const unlocked = new Set(age.strategy?.unlockedTechs?.[faction] || []);
  if (unlocked.has(techId)) {
    return { allowed: false, alreadyUnlocked: true, reasons: ['Already unlocked.'] };
  }

  // If Layer 0 options are supplied, delegate cleanly to evaluateTechBlueprint so strictness is respected
  if (opts && (opts.rulebook || opts.localPlans || opts.timeline || opts.worldVars || opts.customTechs)) {
    const evalRes = evaluateTechBlueprint(techId, age, faction, {
      ...opts,
      powerOverride: powerOverride ?? opts.powerOverride,
    });
    if (evalRes) {
      const strictness = opts.rulebook?.strictness ?? 'hybrid';
      const failed = evalRes.evaluation.checks.filter((c) =>
        strictness === 'strict' ? !c.passed : c.gate === 'hard' && !c.passed
      );
      return {
        allowed: evalRes.evaluation.canStart,
        alreadyUnlocked: false,
        reasons: failed.map((c) => `${c.label} (${c.detail})`),
      };
    }
  }

  const reasons: string[] = [];
  for (const pre of node.prereqIds) {
    if (!unlocked.has(pre)) {
      const preNode = getTechNode(pre, opts?.customTechs);
      reasons.push(`Requires ${preNode ? preNode.name : pre}`);
    }
  }
  const power = powerOverride ?? resolvePrimaryPowerForFaction(age.powers || [], faction);
  const branchLvl = Number(power?.tech?.[node.branch]) || 5;
  if (branchLvl < node.minBranchLevel) {
    reasons.push(
      `Requires ${TECH_BRANCH_META[node.branch].label} level ${node.minBranchLevel} (current ${branchLvl})`
    );
  }
  return {
    allowed: reasons.length === 0,
    alreadyUnlocked: false,
    reasons,
  };
}

/**
 * Pure helper: immediately unlocks a tech for a faction (GM/Theorize mode) and clears matching active research.
 */
export function unlockFactionTech(
  strategy: AgeStrategyState | undefined,
  faction: FactionId,
  techId: string,
  customTechs?: CustomTechBlueprint[]
): AgeStrategyState {
  const next: AgeStrategyState = {
    unlockedTechs: { ...(strategy?.unlockedTechs || {}) },
    buildQueue: (strategy?.buildQueue || []).map((b) => ({ ...b })),
    researchProjects: (strategy?.researchProjects || []).map((r) => ({ ...r })),
  };
  const current = new Set(next.unlockedTechs[faction] || []);
  const validTech =
    Boolean(getTechNode(techId, customTechs)) ||
    (!customTechs && techId.trim().startsWith('custom-'));
  if (validTech) {
    current.add(techId);
  }
  next.unlockedTechs[faction] = Array.from(current);
  next.researchProjects = next.researchProjects.filter(
    (r) => !(r.faction === faction && r.techId === techId)
  );
  return next;
}

/**
 * Pure helper: starts (or replaces / re-anchors) an active research project for a faction.
 * Honors `provingNodeId` and Rulebook `strictness` unless `forceOverride` is true.
 */
export function startResearchProject(
  age: AgeEra,
  faction: FactionId,
  techId: string,
  opts?: {
    provingNodeId?: string;
    localPlans?: Record<string, LocalPlan>;
    timeline?: TimelineEvent[];
    worldVars?: Record<string, number | string | boolean>;
    rulebook?: WorldRulebookConfig;
    customTechs?: CustomTechBlueprint[];
    forceOverride?: boolean;
  }
): AgeStrategyState {
  const base = ensureAgeStrategy(age);
  const node = getTechNode(techId, opts?.customTechs);
  if (!node) return base;
  const alreadyUnlocked = (base.unlockedTechs[faction] || []).includes(techId);
  if (alreadyUnlocked) return base;

  const evalRes = evaluateTechBlueprint(techId, age, faction, opts);
  if (!opts?.forceOverride && evalRes && !evalRes.evaluation.canStart) {
    return base;
  }

  const existing = base.researchProjects.find((r) => r.faction === faction && r.techId === techId);
  const rate =
    evalRes?.effectiveRatePerTurn ??
    computeFactionModifiers(age, faction, {
      customTechs: opts?.customTechs,
      rulebook: opts?.rulebook,
    }).researchRatePerTurn;

  const provingNode = resolveActiveProvingNode(age, faction, opts?.provingNodeId);

  if (existing) {
    // Allow re-anchoring an active project to a new proving site cleanly
    if (opts?.provingNodeId !== undefined && opts.provingNodeId !== existing.provingNodeId) {
      return {
        ...base,
        researchProjects: base.researchProjects.map((r) =>
          r.faction === faction && r.techId === techId
            ? {
                ...r,
                provingNodeId: opts.provingNodeId || undefined,
                pointsPerTurn: rate,
                stage: provingNode || r.progress >= 25 ? 'prototype' : 'concept',
              }
            : r
        ),
      };
    }
    return base;
  }

  const project: ActiveResearchProject = {
    techId,
    faction,
    progress: 0,
    pointsPerTurn: rate,
    ...(opts?.provingNodeId ? { provingNodeId: opts.provingNodeId } : {}),
    stage: provingNode ? 'prototype' : 'concept',
    startedAt: new Date().toISOString(),
  };

  // Replace existing active project for the same faction (one focused research track per faction)
  return {
    ...base,
    researchProjects: [
      ...base.researchProjects.filter((r) => r.faction !== faction),
      project,
    ],
  };
}

// ── LONG-TERM STRATEGIC BUILD & THEORIZE QUEUE ─────────────────────────────

export interface StrategicBuildMeta {
  label: string;
  categoryLabel: string;
  costOut: number;
  costSteel: number;
  costOil: number;
  turnsRequired: number;
  description: string;
}

export const STRATEGIC_BUILD_CATALOG: Record<StrategicBuildKind, StrategicBuildMeta> = {
  fort: {
    label: 'Fortress Bastion',
    categoryLabel: 'Fortification',
    costOut: 18,
    costSteel: 1.2,
    costOil: 4,
    turnsRequired: 3,
    description: 'Hardened concrete casemates and strongpoints anchoring a strategic chokepoint.',
  },
  depot: {
    label: 'Theater Supply Depot',
    categoryLabel: 'Logistics',
    costOut: 14,
    costSteel: 0.6,
    costOil: 6,
    turnsRequired: 2,
    description: 'Forward ammunition, rations, and fuel marshalling yard extending army supply reach.',
  },
  rail: {
    label: 'Military Rail Link',
    categoryLabel: 'Infrastructure',
    costOut: 24,
    costSteel: 1.8,
    costOil: 5,
    turnsRequired: 4,
    description: 'Heavy-gauge steel railway corridor accelerating strategic movement and freight flow.',
  },
  oil: {
    label: 'Oil Refinery & Cracker',
    categoryLabel: 'Energy & Industry',
    costOut: 22,
    costSteel: 1.4,
    costOil: 2,
    turnsRequired: 4,
    description: 'Distillation & synthetic fuel combine bolstering theater fuel autonomy.',
  },
  industry: {
    label: 'Heavy Arsenal Combine',
    categoryLabel: 'Energy & Industry',
    costOut: 28,
    costSteel: 2.0,
    costOil: 8,
    turnsRequired: 5,
    description: 'Ordnance foundry and heavy workshops expanding long-term output capacity.',
  },
  airfield: {
    label: 'Forward Airfield Strip',
    categoryLabel: 'Aviation',
    costOut: 16,
    costSteel: 0.8,
    costOil: 10,
    turnsRequired: 2,
    description: 'Graded runway, revetments, and avgas tanks projecting reconnaissance and air power.',
  },
  base: {
    label: 'Naval Base & Dockyard',
    categoryLabel: 'Maritime',
    costOut: 26,
    costSteel: 2.2,
    costOil: 12,
    turnsRequired: 4,
    description: 'Protected piers, drydock cranes, and harbour booms supporting fleet operations.',
  },
  unit_brigade: {
    label: 'Infantry Brigade',
    categoryLabel: 'Mobilization',
    costOut: 12,
    costSteel: 0.5,
    costOil: 4,
    turnsRequired: 2,
    description: 'Raise, equip, and muster a fresh 8k frontline infantry brigade at the target staging area.',
  },
  unit_armor: {
    label: 'Mechanized / Armored Corps',
    categoryLabel: 'Mobilization',
    costOut: 22,
    costSteel: 1.6,
    costOil: 14,
    turnsRequired: 3,
    description: 'Assemble a mobile 12k armored & mechanized spearhead formation for breakthrough ops.',
  },
  unit_air: {
    label: 'Tactical Air Wing',
    categoryLabel: 'Mobilization',
    costOut: 20,
    costSteel: 1.0,
    costOil: 16,
    turnsRequired: 3,
    description: 'Commission a multi-squadron tactical air wing for reconnaissance and close air support.',
  },
  unit_naval: {
    label: 'Naval Task Group',
    categoryLabel: 'Mobilization',
    costOut: 30,
    costSteel: 2.6,
    costOil: 18,
    turnsRequired: 4,
    description: 'Commission a surface escort and strike flotilla at a coastal anchorage.',
  },
};

export function createBuildOrder(params: {
  faction: FactionId;
  kind: StrategicBuildKind;
  title: string;
  targetLon: number;
  targetLat: number;
  endLon?: number;
  endLat?: number;
  notes?: string;
}): StrategicBuildOrder {
  const spec = STRATEGIC_BUILD_CATALOG[params.kind];
  const [lon, lat] = clampLonLat(params.targetLon, params.targetLat);
  let endLon = params.endLon;
  let endLat = params.endLat;
  if (typeof endLon === 'number' && typeof endLat === 'number') {
    const [eLon, eLat] = clampLonLat(endLon, endLat);
    endLon = eLon;
    endLat = eLat;
  }
  return {
    id: makeId('bld'),
    faction: params.faction,
    kind: params.kind,
    title: params.title.trim() || spec.label,
    targetLon: lon,
    targetLat: lat,
    ...(typeof endLon === 'number' && typeof endLat === 'number' ? { endLon, endLat } : {}),
    costOut: spec.costOut,
    costSteel: spec.costSteel,
    costOil: spec.costOil,
    turnsRequired: spec.turnsRequired,
    turnsDone: 0,
    status: 'planned',
    notes: params.notes?.trim() || undefined,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Pure turn advancement for the Grand Strategy layer:
 * - Advances every active research project scaled by rulebook `strategy.researchRateScale`,
 *   grounded soft requirements `speedMultiplier`, and `strategy.provingGroundBonus` if `provingNodeId` is friendly/allied
 * - Auto-starts `planned` build orders up to each faction's industrial slot cap (honoring `strategy.industrialSlotDivisor`)
 * - Advances active `building` orders by 1 turn and returns all newly completed techs & builds
 */
export function advanceStrategyTurn(
  age: AgeEra,
  opts?: {
    localPlans?: Record<string, LocalPlan>;
    timeline?: TimelineEvent[];
    worldVars?: Record<string, number | string | boolean>;
    rulebook?: WorldRulebookConfig;
    customTechs?: CustomTechBlueprint[];
  }
): {
  strategy: AgeStrategyState;
  completedBuilds: StrategicBuildOrder[];
  completedTechs: Array<{ faction: FactionId; techId: string; name: string }>;
} {
  const base = ensureAgeStrategy(age);
  const completedBuilds: StrategicBuildOrder[] = [];
  const completedTechs: Array<{ faction: FactionId; techId: string; name: string }> = [];

  // 1. Advance active research projects
  const remainingResearch: ActiveResearchProject[] = [];
  for (const proj of base.researchProjects) {
    const node = getTechNode(proj.techId, opts?.customTechs);
    if (!node) continue;

    const currentUnlocked = base.unlockedTechs[proj.faction] || [];
    if (currentUnlocked.includes(proj.techId)) continue;

    const evalRes = evaluateTechBlueprint(proj.techId, age, proj.faction, {
      ...opts,
      provingNodeId: proj.provingNodeId,
    });
    const fallbackMods = computeFactionModifiers(age, proj.faction, {
      customTechs: opts?.customTechs,
      rulebook: opts?.rulebook,
    });
    const rate = Math.max(
      1,
      evalRes ? evalRes.effectiveRatePerTurn : proj.pointsPerTurn || fallbackMods.researchRatePerTurn
    );
    const deltaPct = (rate / Math.max(1, node.researchCost)) * 100;
    const nextProgress = Math.min(100, Number((proj.progress + deltaPct).toFixed(1)));
    const hasProving = Boolean(resolveActiveProvingNode(age, proj.faction, proj.provingNodeId));

    if (nextProgress >= 100) {
      base.unlockedTechs[proj.faction] = [...currentUnlocked, proj.techId];
      completedTechs.push({ faction: proj.faction, techId: node.id, name: node.name });
    } else {
      remainingResearch.push({
        ...proj,
        pointsPerTurn: rate,
        progress: nextProgress,
        stage: nextProgress >= 25 || hasProving ? 'prototype' : 'concept',
      });
    }
  }

  // 2. Count currently active 'building' orders per faction
  const activeCountByFaction = new Map<string, number>();
  for (const order of base.buildQueue) {
    if (order.status === 'building') {
      activeCountByFaction.set(order.faction, (activeCountByFaction.get(order.faction) || 0) + 1);
    }
  }

  const slotCapCache = new Map<string, number>();
  const getSlots = (faction: FactionId): number => {
    const cached = slotCapCache.get(faction);
    if (cached !== undefined) return cached;
    const mods = computeFactionModifiers(age, faction, {
      customTechs: opts?.customTechs,
      rulebook: opts?.rulebook,
    });
    slotCapCache.set(faction, mods.industrialSlots);
    return mods.industrialSlots;
  };

  // 3. Auto-start 'planned' orders up to industrial slot cap, then advance all 'building' orders by +1 turn
  const nextQueue: StrategicBuildOrder[] = base.buildQueue.map((order) => {
    const copy: StrategicBuildOrder = { ...order };

    if (copy.status === 'planned') {
      const active = activeCountByFaction.get(copy.faction) || 0;
      const cap = getSlots(copy.faction);
      if (active < cap) {
        copy.status = 'building';
        activeCountByFaction.set(copy.faction, active + 1);
      }
    }

    if (copy.status === 'building') {
      copy.turnsDone = Math.min(copy.turnsRequired, copy.turnsDone + 1);
      if (copy.turnsDone >= copy.turnsRequired) {
        copy.status = 'completed';
        completedBuilds.push(copy);
      }
    }

    return copy;
  });

  return {
    strategy: {
      unlockedTechs: base.unlockedTechs,
      buildQueue: nextQueue,
      researchProjects: remainingResearch,
    },
    completedBuilds,
    completedTechs,
  };
}

/**
 * Pure materializer: turns a completed StrategicBuildOrder into a real MapNode, MapLine, or MilitaryUnit
 * inside the AgeEra and marks the order `status: 'committed'`.
 */
export function materializeBuildOrder(
  age: AgeEra,
  orderId: string
): {
  age: AgeEra;
  createdKind: 'node' | 'unit' | 'line';
  createdId: string;
  summary: string;
} | null {
  const strategy = ensureAgeStrategy(age);
  const idx = strategy.buildQueue.findIndex((b) => b.id === orderId);
  if (idx === -1) return null;
  const order = strategy.buildQueue[idx];
  if (order.status !== 'completed') return null;

  const [lon, lat] = clampLonLat(order.targetLon, order.targetLat);
  const baseNote =
    order.notes || `Constructed via Strategic Build Queue (${STRATEGIC_BUILD_CATALOG[order.kind].label}).`;

  let nextNodes = age.nodes;
  let nextLines = age.lines;
  let nextUnits = age.units;
  let createdKind: 'node' | 'unit' | 'line';
  let createdId: string;
  let summary: string;

  if (order.kind === 'rail') {
    const [endLon, endLat] = clampLonLat(
      typeof order.endLon === 'number' ? order.endLon : lon + 1.4,
      typeof order.endLat === 'number' ? order.endLat : lat + 0.3
    );
    createdKind = 'line';
    createdId = makeId('line-bld');
    const newLine: MapLine = {
      id: createdId,
      category: 'rail',
      label: order.title,
      side: order.faction,
      pts: [
        [lon, lat],
        [endLon, endLat],
      ],
      notes: baseNote,
      reviewStatus: 'canon',
    };
    nextLines = [...age.lines, newLine];
    summary = `Deployed rail corridor "${newLine.label}" onto the map.`;
  } else if (
    order.kind === 'unit_brigade' ||
    order.kind === 'unit_armor' ||
    order.kind === 'unit_air' ||
    order.kind === 'unit_naval'
  ) {
    createdKind = 'unit';
    createdId = makeId('unit-bld');
    const unitPreset: Record<
      'unit_brigade' | 'unit_armor' | 'unit_air' | 'unit_naval',
      { type: MilitaryUnit['type']; echelon: string; strength: string; numericStrength: number }
    > = {
      unit_brigade: { type: 'inf', echelon: 'X', strength: '8k', numericStrength: 8 },
      unit_armor: { type: 'mech', echelon: 'XXX', strength: '12k', numericStrength: 12 },
      unit_air: { type: 'air', echelon: 'Wing', strength: '6k · 90 ac', numericStrength: 6 },
      unit_naval: { type: 'naval', echelon: 'TF', strength: '10k · Task Group', numericStrength: 10 },
    };
    const preset = unitPreset[order.kind];
    const newUnit: MilitaryUnit = {
      id: createdId,
      side: order.faction,
      type: preset.type,
      echelon: preset.echelon,
      label: order.title,
      lon,
      lat,
      strength: preset.strength,
      numericStrength: preset.numericStrength,
      notes: baseNote,
      reviewStatus: 'canon',
    };
    nextUnits = [...age.units, newUnit];
    summary = `Mobilized ${newUnit.label} (${preset.strength}) onto the theater map.`;
  } else {
    createdKind = 'node';
    createdId = makeId('node-bld');
    const radiusByKind: Partial<Record<StrategicBuildKind, number>> = {
      fort: 60,
      depot: 220,
      airfield: 260,
      base: 180,
    };
    const outputByKind: Partial<Record<StrategicBuildKind, number>> = {
      industry: 18,
      oil: 14,
      base: 8,
    };
    const newNode: MapNode = {
      id: createdId,
      category: order.kind,
      name: order.title,
      faction: order.faction,
      lon,
      lat,
      tier: 1,
      radiusKm: radiusByKind[order.kind],
      baseOutput: outputByKind[order.kind],
      anchorYear: age.meta.year,
      notes: baseNote,
      reviewStatus: 'canon',
    };
    nextNodes = [...age.nodes, newNode];
    summary = `Commissioned ${newNode.name} (${STRATEGIC_BUILD_CATALOG[order.kind].label}) onto the map.`;
  }

  const nextQueue = strategy.buildQueue.map((b, i) =>
    i === idx
      ? {
          ...b,
          status: 'committed' as const,
          committedEntityId: createdId,
        }
      : b
  );

  const nextAge: AgeEra = {
    ...age,
    nodes: nextNodes,
    lines: nextLines,
    units: nextUnits,
    strategy: {
      ...strategy,
      buildQueue: nextQueue,
    },
  };

  return {
    age: nextAge,
    createdKind,
    createdId,
    summary,
  };
}

// ── EXPLORATORY WORLD PROGRESSION EVENTS ───────────────────────────────────

export interface EvaluatedProgressionEvent {
  event: WorldProgressionEvent;
  triggered: boolean;
  resolved: boolean;
  triggerDetail: string;
}

/**
 * 6 grounded world-progression milestones and crises tailored to the Mediterranean/Thracian theater,
 * each triggered by real Layer 0 predicates and yielding persistent worldVar, Chronicle, and Memory impacts.
 */
export const BUILTIN_PROGRESSION_EVENTS: WorldProgressionEvent[] = [
  {
    id: 'evt-headland-radar-commissioning',
    title: 'Headland Radar Array Commissioning',
    category: 'tech',
    summary:
      'Coastal signals engineers atop the maritime fortress hinges have achieved clean metric-wave echoes off ships at 80 km. High command must decide whether to pour copper and turbines into permanent hinge chains or build mobile frontier warning trucks.',
    trigger: {
      kind: 'any',
      items: [
        { kind: 'has_tech', techId: 'sig-radar' },
        {
          kind: 'all',
          items: [
            { kind: 'controls_node_category', category: 'fort', minCount: 1 },
            { kind: 'branch_level', branch: 'signals', min: 5 },
          ],
        },
      ],
    },
    choices: [
      {
        id: 'hinge-radar-chain',
        label: 'Harden the Maritime Hinge Chain',
        description:
          'Anchor permanent high-mast arrays at Cap de Creus, Malta, and Straits casemates for uninterrupted sea-lane warning.',
        varUpdates: { radar_doctrine: 'hinge_chain', coastal_warning_tier: 2 },
        timelineTitle: 'Headland Radar Chain Commissioned',
        timelineText:
          'Permanent metric-wave towers were bolted into the maritime fortress hinges, extending early warning across the narrows.',
        memoryNote:
          'Maritime hinges operate an integrated fixed headland radar chain (coastal_warning_tier = 2).',
      },
      {
        id: 'mobile-frontier-pickets',
        label: 'Field Mobile Frontier Goniometers',
        description:
          'Sacrifice peak coastal range to mount ruggedized directional arrays on motor columns supporting Thracian land fronts.',
        varUpdates: { radar_doctrine: 'mobile_picket', coastal_warning_tier: 1, land_recon_active: true },
        timelineTitle: 'Mobile Signal Picket Companies Formed',
        timelineText:
          'Truck-mounted directional warning sets entered service behind the overland fronts, trading fixed range for tactical survivability.',
        memoryNote:
          'Signals corps prioritizes mobile truck-borne goniometer pickets over fixed coastal masts.',
      },
      {
        id: 'allied-warning-grid',
        label: 'Issue Allied Wavelength Charter',
        description:
          'Share synchronized warning channels with partner states, boosting theater coverage while accepting tighter counter-espionage risk.',
        varUpdates: { radar_doctrine: 'allied_grid', allied_signals_trust: 2 },
        timelineTitle: 'Allied Early-Warning Charter Signed',
        timelineText:
          'Regional partners linked coastal watch stations onto a shared coded warning frequency despite admiralty security reservations.',
        memoryNote:
          'Allied coastal stations share standardized radar reporting frequencies under joint cipher protocols.',
      },
    ],
  },
  {
    id: 'evt-rail-gauge-standardization',
    title: 'The Great Rail Gauge Standardization Debate',
    category: 'economic',
    summary:
      'Freight queues at border transshipment yards have erupted into a policy struggle between theater quartermasters demanding unified heavy-ballast military gauges and provincial syndicates defending their customs break-of-gauge privileges.',
    trigger: {
      kind: 'any',
      items: [
        { kind: 'has_tech', techId: 'eng-rail' },
        { kind: 'corridor_network', lineCategory: 'rail', minCount: 2 },
      ],
    },
    choices: [
      {
        id: 'mandate-unified-gauge',
        label: 'Decree Unified Military Gauge',
        description:
          'Re-lay trunk lines onto heavy standardized steel track, maximizing corps redeployment at the cost of provincial political friction.',
        varUpdates: { rail_gauge_policy: 'unified', rail_throughput_tier: 2, provincial_friction: 1 },
        timelineTitle: 'Unified Military Rail Gauge Enacted',
        timelineText:
          'Central transport inspectors began re-gauging cross-border trunks to eliminate break-of-gauge delays before mobilization.',
        memoryNote:
          'Heavy trunk corridors standardized onto unified military gauge despite syndicate objections.',
      },
      {
        id: 'dual-gauge-bogie-yards',
        label: 'Construct Dual-Gauge Bogie Yards',
        description:
          'Keep local gauges intact while building electrified axle-swap yards at major junctions to balance politics and logistics.',
        varUpdates: { rail_gauge_policy: 'dual_bogie', rail_throughput_tier: 1, provincial_friction: 0 },
        timelineTitle: 'Automated Bogie-Swap Yards Opened',
        timelineText:
          'Compromise dual-gauge marshalling yards eased frontier freight jams without dismantling provincial railway charters.',
        memoryNote:
          'Frontier rail hubs rely on dual-gauge axle-swap yards to preserve regional railway autonomy.',
      },
      {
        id: 'syndicate-charter-bonds',
        label: 'Guarantee Syndicate Charters for Credit',
        description:
          'Preserve local gauges in return for private railway syndicates underwriting wartime scrip loans and rolling-stock leases.',
        varUpdates: { rail_gauge_policy: 'syndicate', scrip_backing_bonus: 1 },
        timelineTitle: 'Railway Syndicate Credit Concordat',
        timelineText:
          'Provincial rail houses pledged hard-asset backing for treasury scrip in exchange for permanent charter protection.',
        memoryNote:
          'Provincial railway syndicates remain autonomous financiers backing state scrip notes.',
      },
    ],
  },
  {
    id: 'evt-synfuel-vs-maritime-oil',
    title: 'Synthetic Fuel Drive vs. Maritime Oil Charter',
    category: 'economic',
    summary:
      'Rising aviation and mechanized consumption has exposed how heavily the Istrian and Albanian combines depend on exposed sea-tanker lanes from North Africa. Treasury and admiralty planners are split over where to commit scarce steel.',
    trigger: {
      kind: 'any',
      items: [
        { kind: 'has_tech', techId: 'chm-synfuel' },
        { kind: 'resource_capacity', resource: 'oil', min: 20 },
      ],
    },
    choices: [
      {
        id: 'inland-synfuel-drive',
        label: 'Crash Inland Synthetic Cracker Drive',
        description:
          'Channel steel and chemists into inland coal-hydrogenation towers immune to maritime interdiction.',
        varUpdates: { fuel_doctrine: 'synfuel_autarky', blockade_resilience: 2 },
        timelineTitle: 'Inland Synthetic Fuel Combine Program Launched',
        timelineText:
          'Heavy chemical foundries broke ground on catalytic coal-to-liquid crackers to insulate military fuel reserves from sea blockade.',
        memoryNote:
          'Energy policy prioritizes costly inland synthetic fuel autonomy over exposed crude imports.',
      },
      {
        id: 'maritime-oil-charter',
        label: 'Double Down on Escorted Tanker Charters',
        description:
          'Keep refineries fed with cheap North African crude while funding pure-steel escort hulls and fortified unloading jetties.',
        varUpdates: { fuel_doctrine: 'maritime_charter', sea_supply_priority: 2 },
        timelineTitle: 'Mediterranean Tanker Escort Charter Ratified',
        timelineText:
          'Admiralty yards expanded fast tanker and corvette laydowns, anchoring wartime mobility to unbroken sea-lane control.',
        memoryNote:
          'Refineries rely on heavily escorted North African tanker convoys backed by Pula steel hulls.',
      },
      {
        id: 'subterranean-reserve-pool',
        label: 'Carve Subterranean Strategic Fuel Vaults',
        description:
          'Ration peacetime commercial motoring to fill bomb-proof rock-cut storage galleries behind the major hinges.',
        varUpdates: { fuel_doctrine: 'strategic_vaults', fuel_reserve_months: 6 },
        timelineTitle: 'Subterranean Strategic Oil Vaults Sealed',
        timelineText:
          'Six months of refined aviation spirit and diesel were pumped into rock-cut coastal galleries under strict quota rationing.',
        memoryNote:
          'Six-month emergency fuel reserves are cached inside fortified subterranean coastal galleries.',
      },
    ],
  },
  {
    id: 'evt-forward-airfield-logistics-surge',
    title: 'Forward Airfield Logistics Surge',
    category: 'military',
    summary:
      'Soil-core surveys along frontier plateaus such as Valche Pole show heavy fighter-bomber strips can be graded in one dry season — an unmistakable message to opposing general staffs before mobilization even begins.',
    trigger: {
      kind: 'any',
      items: [
        { kind: 'controls_node_category', category: 'airfield', minCount: 1 },
        { kind: 'has_tech', techId: 'air-strips' },
      ],
    },
    choices: [
      {
        id: 'grade-heavy-aprons',
        label: 'Pour Permanent Forward Concrete Aprons',
        description:
          'Build all-weather heavy bomber strips openly as a deliberate strategic signal across the border.',
        varUpdates: { air_basing_posture: 'heavy_forward', frontier_tension: 2 },
        timelineTitle: 'Heavy Forward Airfields Graded Near Frontier',
        timelineText:
          'Engineers laid permanent concrete aprons and avgas revetments along forward plateaus, putting neighboring capitals within range.',
        memoryNote:
          'Heavy concrete forward airfields stand openly ready on the frontier plateau, raising deterrence and tension.',
      },
      {
        id: 'dispersed-mat-strips',
        label: 'Prepare Concealed Steel-Mat Dispersal Strips',
        description:
          'Store pierced-steel planking at rail depots for rapid night assembly, preserving surprise at the cost of heavy payload capacity.',
        varUpdates: { air_basing_posture: 'concealed_dispersal', air_surprise_ready: true },
        timelineTitle: 'Dispersed Steel-Mat Airfield Kits Stockpiled',
        timelineText:
          'Quartermasters pre-positioned prefabricated runway matting in concealed depots rather than telegraphing permanent base works.',
        memoryNote:
          'Aviation staff favors concealed rapid-lay steel-matting strips over visible permanent frontier aerodromes.',
      },
    ],
  },
  {
    id: 'evt-industrial-mobilization-scrip-strain',
    title: 'Industrial Mobilization & Scrip Strain',
    category: 'political',
    summary:
      'Simultaneous shipyard laydowns, concrete bastion pours, and arsenal shifts have stretched clearing-house notes thin across protectorates. Governors warn that forcing industrial output higher without hard backing will shake Scrip Trust.',
    trigger: {
      kind: 'any',
      items: [
        { kind: 'resource_capacity', resource: 'output', min: 20 },
        { kind: 'year_range', minYear: 124 },
      ],
    },
    choices: [
      {
        id: 'sovereign-defense-bonds',
        label: 'Float Sovereign Defense Bonds',
        description:
          'Mop up excess scrip with long-dated patriotic bonds and civil consumption quotas to keep currency confidence steady.',
        varUpdates: { fiscal_policy: 'defense_bonds', scrip_trust_delta: 1, industry_tempo: 1 },
        timelineTitle: 'Sovereign Defense Bond Drive Subscribed',
        timelineText:
          'Treasury clearing houses stabilized scrip circulation through mandatory syndicate bond subscriptions and civil rationing.',
        memoryNote:
          'Wartime mobilization is financed through sovereign defense bonds preserving clearing-house scrip trust.',
      },
      {
        id: 'direct-arsenal-requisition',
        label: 'Invoke Emergency Arsenal Requisitioning',
        description:
          'Override commercial clearing prices to maximize immediate steel and ordnance throughput, risking inflationary distrust.',
        varUpdates: { fiscal_policy: 'requisition', scrip_trust_delta: -1, industry_tempo: 2 },
        timelineTitle: 'Emergency Industrial Requisition Decreed',
        timelineText:
          'Commanding arsenals bypassed scrip markets to seize steel and machine-tool quotas directly, straining protectorate confidence.',
        memoryNote:
          'Direct state requisitioning accelerated heavy production at the price of frayed scrip confidence.',
      },
      {
        id: 'capped-neutral-crude-clearing',
        label: 'Expand Capped Neutral Crude Clearing',
        description:
          'Sell strictly metered low-grade crude allocations to neutral powers to anchor foreign exchange and deter rival sponsorship.',
        varUpdates: { fiscal_policy: 'crude_clearing', scrip_trust_delta: 2, neutral_leverage: true },
        timelineTitle: 'Capped Crude Clearing Treaties Renewed',
        timelineText:
          'Metered low-grade fuel exports to uncommitted states shored up treasury reserves while keeping potential adversaries dependent.',
        memoryNote:
          'Capped low-grade crude sales stabilize currency reserves and bind neutral powers economically.',
      },
    ],
  },
  {
    id: 'evt-fourth-archive-anomaly-survey',
    title: 'Fourth Archive Cartographic Anomaly Survey',
    category: 'lore',
    summary:
      'Surveyors cross-referencing Fezzan deep-door logs, Carpathian cave rubbings, and Dalmatian acoustic bearings have plotted matching non-geological gradients across three quadrants. Tolmin’s sealed directorate awaits orders.',
    trigger: {
      kind: 'any',
      items: [
        { kind: 'controls_node_category', category: 'fourthSeal', minCount: 1 },
        { kind: 'controls_node_category', category: 'story', minCount: 1 },
        { kind: 'year_range', minYear: 120 },
      ],
    },
    choices: [
      {
        id: 'tolmin-sealed-protocol',
        label: 'Enforce Tolmin Sealed Protocol',
        description:
          'Classify all survey folios under screened directorate custody and quietly cordon anomalous wells and shafts.',
        varUpdates: { fourth_archive_policy: 'sealed_tolmin', anomaly_secrecy: 2 },
        timelineTitle: 'Tolmin Directorate Enforces Archive Seal',
        timelineText:
          'Survey notebooks from Fezzan and the Carpathian passages were withdrawn into Tolmin custody under standing silence orders.',
        memoryNote:
          'Fourth Archive anomalies remain strictly sealed under Tolmin directorate security protocols.',
      },
      {
        id: 'technical-acoustic-commission',
        label: 'Convene Screened Instrumentation Commission',
        description:
          'Grant top signals and chemistry theorists controlled access to the gradient logs to pursue novel detection instruments.',
        varUpdates: { fourth_archive_policy: 'technical_study', anomaly_research_yield: 2, anomaly_secrecy: 0 },
        timelineTitle: 'Screened Gradient Instrumentation Commission Formed',
        timelineText:
          'Selected signals and chemistry teams began calibrating field instruments against the repeating Carpathian and Dalmatian gradients.',
        memoryNote:
          'Screened technical teams actively study Fourth Archive gradients for signals and instrumentation breakthroughs.',
      },
      {
        id: 'frontier-survey-cordon',
        label: 'Deploy Garrisoned Survey Stations',
        description:
          'Establish fortified field posts along key desert and mountain corridors to map every anomaly before rival powers intervene.',
        varUpdates: { fourth_archive_policy: 'garrison_survey', frontier_survey_posts: 2 },
        timelineTitle: 'Fortified Archive Survey Posts Established',
        timelineText:
          'Detached QRF survey garrisons occupied deep-corridor monitoring sites to secure anomalous junctions against rival expeditions.',
        memoryNote:
          'Armed survey garrisons monitor deep-corridor Fourth Archive sites across the southern and mountain frontiers.',
      },
    ],
  },
];

/**
 * Pure Layer 0 evaluator for World Progression Events against the living world state.
 */
export function evaluateProgressionEvents(
  events: WorldProgressionEvent[],
  age: AgeEra,
  faction: FactionId,
  opts?: {
    localPlans?: Record<string, LocalPlan>;
    timeline?: TimelineEvent[];
    worldVars?: Record<string, number | string | boolean>;
  }
): EvaluatedProgressionEvent[] {
  const ctx: RequirementEvalContext = {
    age,
    faction,
    localPlans: opts?.localPlans,
    timeline: opts?.timeline,
    worldVars: opts?.worldVars,
    season: age.meta?.season,
  };

  return (events || []).map((event) => {
    const res = evaluateRequirementPredicate(event.trigger, ctx);
    const resolved = Boolean(event.resolvedChoiceId && !event.repeatable);
    return {
      event,
      triggered: res.passed,
      resolved,
      triggerDetail: res.detail,
    };
  });
}
