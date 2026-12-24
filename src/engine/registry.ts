import type {
  CombatAlgorithmId,
  CustomRuleCard,
  TerrainCombatMod,
  TerrainGroundKind,
  UnitDoctrineOverride,
  UnitType,
  WorldRulebookConfig,
} from './types';

export interface ParameterSchemaEntry {
  key: string;
  group: 'combat' | 'movement' | 'supply' | 'strategy' | 'ai';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  description: string;
}

/**
 * Single Source of Truth for every tunable simulation, logistics, strategy, and AI constant.
 * Nothing is hidden in code — any UI Head (or Under-the-Hood Workbench) reads this schema directly.
 */
export const PARAMETER_SCHEMA: ParameterSchemaEntry[] = [
  // Combat
  {
    key: 'combat.unsuppliedAttackMul',
    group: 'combat',
    label: 'Unsupplied Attack Multiplier',
    unit: '×',
    min: 0.25,
    max: 1.0,
    step: 0.05,
    defaultValue: 0.7,
    description: 'Combat effectiveness multiplier for an attacker operating out of supply.',
  },
  {
    key: 'combat.unsuppliedDefenseMul',
    group: 'combat',
    label: 'Unsupplied Defense Multiplier',
    unit: '×',
    min: 0.25,
    max: 1.0,
    step: 0.05,
    defaultValue: 0.72,
    description: 'Combat effectiveness multiplier for a defender cut off from supply.',
  },
  {
    key: 'combat.moraleFloor',
    group: 'combat',
    label: 'Morale Multiplier Floor',
    unit: '×',
    min: 0.2,
    max: 0.9,
    step: 0.05,
    defaultValue: 0.6,
    description: 'Minimum combat multiplier at 0 morale (scales linearly to 1.0 at 100 morale).',
  },
  {
    key: 'combat.fortBaseBonus',
    group: 'combat',
    label: 'Fortification Defense Bonus',
    unit: '+%',
    min: 0.0,
    max: 0.8,
    step: 0.04,
    defaultValue: 0.28,
    description: 'Flat defense bonus when entrenched or defending near a standard fort/base without a custom Local Plan.',
  },
  {
    key: 'combat.entrenchLocalPlanBonus',
    group: 'combat',
    label: 'Entrench Bonus on Local Plan',
    unit: '+%',
    min: 0.0,
    max: 0.4,
    step: 0.02,
    defaultValue: 0.12,
    description: 'Additional defense bonus when dug in atop a modeled Local Plan fortification.',
  },
  {
    key: 'combat.fortDefenseRadiusKm',
    group: 'combat',
    label: 'Fortification Coverage Radius',
    unit: 'km',
    min: 15,
    max: 140,
    step: 5,
    defaultValue: 55,
    description: 'Distance from a friendly fort or base within which defenders receive fortification cover.',
  },
  {
    key: 'combat.supportBonusCap',
    group: 'combat',
    label: 'Combined-Arms Support Cap',
    unit: '+%',
    min: 0.1,
    max: 1.0,
    step: 0.05,
    defaultValue: 0.45,
    description: 'Maximum combined-arms firepower bonus from supporting artillery, air, and adjacent formations.',
  },
  {
    key: 'combat.rangedReturnFireFactor',
    group: 'combat',
    label: 'Ranged Counter-Battery Factor',
    unit: '×',
    min: 0.0,
    max: 0.6,
    step: 0.02,
    defaultValue: 0.18,
    description: 'Fraction of return casualties taken by artillery, rockets, or air striking from standoff distance.',
  },
  {
    key: 'combat.defenderLossScale',
    group: 'combat',
    label: 'Defender Casualty Scale',
    unit: '×',
    min: 0.08,
    max: 0.55,
    step: 0.02,
    defaultValue: 0.24,
    description: 'Base lethality coefficient translating attacker power into defender losses.',
  },
  {
    key: 'combat.attackerLossScale',
    group: 'combat',
    label: 'Attacker Casualty Scale',
    unit: '×',
    min: 0.06,
    max: 0.45,
    step: 0.02,
    defaultValue: 0.19,
    description: 'Base counter-fire lethality translating defender power into attacker losses.',
  },
  {
    key: 'combat.rngVarianceSpread',
    group: 'combat',
    label: 'Combat Roll Variance',
    unit: '±%',
    min: 0.0,
    max: 0.35,
    step: 0.05,
    defaultValue: 0.15,
    description: 'Deterministic RNG spread around expected casualties (0 = pure deterministic chess).',
  },
  {
    key: 'combat.lanchesterExponent',
    group: 'combat',
    label: 'Lanchester Concentration Exponent',
    unit: '^',
    min: 1.0,
    max: 2.0,
    step: 0.1,
    defaultValue: 1.35,
    description: 'Exponent used when Combat Algorithm is set to Lanchester Square Law.',
  },
  {
    key: 'combat.retreatDistanceKm',
    group: 'combat',
    label: 'Retreat Pushback Distance',
    unit: 'km',
    min: 10,
    max: 90,
    step: 5,
    defaultValue: 32,
    description: 'Distance a defeated defender falls back on a CRT Retreat (DR) or decisive breakthrough.',
  },

  // Movement & Objectives
  {
    key: 'movement.objectiveCaptureKm',
    group: 'movement',
    label: 'Objective Capture Radius',
    unit: 'km',
    min: 20,
    max: 140,
    step: 4,
    defaultValue: 68,
    description: 'Proximity required for a formation to seize or contest a scenario VP objective.',
  },
  {
    key: 'movement.corridorProximityKm',
    group: 'movement',
    label: 'Rail / Corridor Snap Radius',
    unit: 'km',
    min: 10,
    max: 90,
    step: 5,
    defaultValue: 35,
    description: 'Distance from a friendly rail or logistics line that grants strategic transit speed.',
  },
  {
    key: 'movement.railSpeedBonus',
    group: 'movement',
    label: 'Rail Corridor Speed Bonus',
    unit: '+%',
    min: 0.0,
    max: 0.9,
    step: 0.05,
    defaultValue: 0.25,
    description: 'Base operational movement multiplier when starting near a rail trunk.',
  },
  {
    key: 'movement.amphibiousPortRadiusKm',
    group: 'movement',
    label: 'Amphibious Embarkation Radius',
    unit: 'km',
    min: 15,
    max: 120,
    step: 5,
    defaultValue: 45,
    description: 'Distance from a friendly port/base allowing sea transit hops for land forces.',
  },
  {
    key: 'movement.unsuppliedMoveMul',
    group: 'movement',
    label: 'Unsupplied Movement Multiplier',
    unit: '×',
    min: 0.35,
    max: 1.0,
    step: 0.05,
    defaultValue: 0.65,
    description: 'Movement speed factor for formations operating without field supply.',
  },

  // Supply & Attrition
  {
    key: 'supply.unsuppliedAttritionK',
    group: 'supply',
    label: 'Unsupplied Strength Attrition',
    unit: 'k/rd',
    min: 0.0,
    max: 3.0,
    step: 0.1,
    defaultValue: 0.4,
    description: 'Round-end manpower loss when a formation remains cut off from supply.',
  },
  {
    key: 'supply.unsuppliedMoraleLoss',
    group: 'supply',
    label: 'Unsupplied Morale Drop',
    unit: 'pts/rd',
    min: 0,
    max: 25,
    step: 1,
    defaultValue: 8,
    description: 'Morale lost per round while isolated from a supply hub or corridor.',
  },
  {
    key: 'supply.suppliedMoraleRecovery',
    group: 'supply',
    label: 'Supplied Morale Recovery',
    unit: 'pts/rd',
    min: 0,
    max: 15,
    step: 1,
    defaultValue: 4,
    description: 'Morale regained at the end of a round when cleanly supplied.',
  },

  // Strategy & Tech Progression
  {
    key: 'strategy.researchRateScale',
    group: 'strategy',
    label: 'Research Speed Multiplier',
    unit: '×',
    min: 0.4,
    max: 3.0,
    step: 0.1,
    defaultValue: 1.0,
    description: 'Global multiplier applied to all faction research progress per turn.',
  },
  {
    key: 'strategy.provingGroundBonus',
    group: 'strategy',
    label: 'Proving Site Research Bonus',
    unit: '+%',
    min: 0.0,
    max: 0.75,
    step: 0.05,
    defaultValue: 0.25,
    description: 'Extra research speed when a project is anchored to an active friendly facility or Local Plan.',
  },
  {
    key: 'strategy.industrialSlotDivisor',
    group: 'strategy',
    label: 'Output per Build Slot',
    unit: 'out',
    min: 10,
    max: 60,
    step: 5,
    defaultValue: 25,
    description: 'Industrial output required per concurrent strategic construction slot.',
  },

  // AI Commander Weights
  {
    key: 'ai.attackOddsThreshold',
    group: 'ai',
    label: 'AI Min Attack Odds',
    unit: ':1',
    min: 0.5,
    max: 2.0,
    step: 0.05,
    defaultValue: 0.9,
    description: 'Lowest combat odds ratio at which AI commanders launch assaults (lower = aggressive).',
  },
  {
    key: 'ai.artyTargetBonus',
    group: 'ai',
    label: 'AI Counter-Battery Priority',
    unit: 'wt',
    min: 0.0,
    max: 2.0,
    step: 0.1,
    defaultValue: 0.6,
    description: 'Targeting score bonus AI adds to enemy artillery and rocket batteries.',
  },
];

export const PARAMETER_BY_KEY = new Map<string, ParameterSchemaEntry>(
  PARAMETER_SCHEMA.map((p) => [p.key, p])
);

export interface UnitDoctrineSpec {
  moveKm: number;
  attackRangeKm: number;
  attackFactor: number;
  defenseFactor: number;
  domain: 'land' | 'air' | 'naval';
  label: string;
}

export const DEFAULT_UNIT_DOCTRINE: Record<UnitType, UnitDoctrineSpec> = {
  inf: { moveKm: 75, attackRangeKm: 48, attackFactor: 1.0, defenseFactor: 1.2, domain: 'land', label: 'Infantry' },
  mech: { moveKm: 135, attackRangeKm: 55, attackFactor: 1.35, defenseFactor: 1.15, domain: 'land', label: 'Mechanized' },
  arty: { moveKm: 60, attackRangeKm: 120, attackFactor: 1.15, defenseFactor: 0.75, domain: 'land', label: 'Artillery' },
  rocket: { moveKm: 65, attackRangeKm: 170, attackFactor: 1.25, defenseFactor: 0.65, domain: 'land', label: 'Rocket / SSM' },
  hq: { moveKm: 90, attackRangeKm: 35, attackFactor: 0.45, defenseFactor: 0.9, domain: 'land', label: 'HQ' },
  garrison: { moveKm: 28, attackRangeKm: 55, attackFactor: 0.7, defenseFactor: 1.55, domain: 'land', label: 'Garrison' },
  marine: { moveKm: 105, attackRangeKm: 55, attackFactor: 1.2, defenseFactor: 1.05, domain: 'land', label: 'Marine' },
  air: { moveKm: 360, attackRangeKm: 260, attackFactor: 1.45, defenseFactor: 0.7, domain: 'air', label: 'Air Wing' },
  naval: { moveKm: 220, attackRangeKm: 155, attackFactor: 1.3, defenseFactor: 1.2, domain: 'naval', label: 'Naval Group' },
  tribe: { moveKm: 95, attackRangeKm: 32, attackFactor: 0.65, defenseFactor: 1.15, domain: 'land', label: 'Local Tribe' },
  guerrilla: { moveKm: 85, attackRangeKm: 38, attackFactor: 0.85, defenseFactor: 1.35, domain: 'land', label: 'Guerrilla Band' },
  pirate: { moveKm: 190, attackRangeKm: 75, attackFactor: 0.75, defenseFactor: 0.7, domain: 'naval', label: 'Corsairs / Pirates' },
  gang: { moveKm: 65, attackRangeKm: 26, attackFactor: 0.55, defenseFactor: 0.9, domain: 'land', label: 'Local Gang' },
};

export const DEFAULT_TERRAIN_COMBAT_MODS: Record<TerrainGroundKind, TerrainCombatMod> = {
  water: { defenseBonus: 0, moveCostMul: 1.0, attritionPerTurn: 0 },
  plain: { defenseBonus: 0, moveCostMul: 1.0, attritionPerTurn: 0 },
  farmland: { defenseBonus: 0.05, moveCostMul: 0.98, attritionPerTurn: 0 },
  forest: { defenseBonus: 0.18, moveCostMul: 0.82, attritionPerTurn: 0 },
  hills: { defenseBonus: 0.16, moveCostMul: 0.84, attritionPerTurn: 0 },
  mountain: { defenseBonus: 0.28, moveCostMul: 0.7, attritionPerTurn: 0.15 },
  alpine: { defenseBonus: 0.42, moveCostMul: 0.55, attritionPerTurn: 0.35 },
  marsh: { defenseBonus: 0.22, moveCostMul: 0.68, attritionPerTurn: 0.2 },
  desert: { defenseBonus: 0.04, moveCostMul: 0.86, attritionPerTurn: 0.25 },
  urban: { defenseBonus: 0.35, moveCostMul: 0.78, attritionPerTurn: 0 },
};

export const DEFAULT_ATTACK_FORMULA =
  'strength * docFactor * supplyMul * moraleMul * (1 + supportBonus) * techMul';

export const DEFAULT_DEFENSE_FORMULA =
  'strength * docFactor * supplyMul * moraleMul * fortMul * terrainMul * techMul';

export const COMBAT_FORMULA_VARIABLES = [
  { name: 'strength', desc: 'Active unit strength (thousands)' },
  { name: 'docFactor', desc: 'Unit doctrine attack or defense factor' },
  { name: 'supplyMul', desc: '1.0 if supplied, else unsupplied multiplier' },
  { name: 'moraleMul', desc: 'Scaled morale factor (floor..1.0)' },
  { name: 'supportBonus', desc: 'Combined-arms support bonus (attacker)' },
  { name: 'fortMul', desc: 'Fortification / Local Plan multiplier (defender)' },
  { name: 'terrainMul', desc: 'Terrain defense multiplier (defender)' },
  { name: 'techMul', desc: 'Faction technology & doctrine multiplier' },
] as const;

export const DEFAULT_RULEBOOK_CONFIG: WorldRulebookConfig = {
  strictness: 'hybrid',
  combatAlgorithm: 'operational',
  customAttackFormula: DEFAULT_ATTACK_FORMULA,
  customDefenseFormula: DEFAULT_DEFENSE_FORMULA,
  paramOverrides: {},
  unitDoctrineOverrides: {},
  terrainOverrides: {},
  customRules: [
    {
      id: 'rule-winter-mountain-defense',
      name: 'Winter Highland Defense',
      enabled: true,
      hook: 'combat_defense',
      priority: 10,
      condition: {
        kind: 'all',
        items: [
          { kind: 'season_is', season: 'winter' },
          { kind: 'terrain_is', terrain: 'mountain' },
        ],
      },
      effectKind: 'mul',
      effectValue: 1.15,
      description: 'Defenders dug into mountains during winter gain +15% defensive power.',
    },
    {
      id: 'rule-isolated-winter-attrition',
      name: 'Winter Isolation Attrition',
      enabled: true,
      hook: 'turn_start',
      priority: 20,
      condition: {
        kind: 'all',
        items: [
          { kind: 'season_is', season: 'winter' },
          { kind: 'unit_supplied', expected: false },
        ],
      },
      effectKind: 'morale_delta',
      effectValue: -5,
      logMessage: 'Winter freeze erodes morale of isolated formations (-5 morale).',
      description: 'Unsupplied formations lose extra morale each winter round.',
    },
  ],
  aiWeights: {
    attackOddsThreshold: 0.9,
    objectiveWeight: 1.0,
    entrenchBias: 1.0,
    artyFocus: 0.6,
  },
};

export interface RulepackPreset {
  id: string;
  name: string;
  tagline: string;
  description: string;
  config: Partial<WorldRulebookConfig>;
}

export const BUILTIN_RULEPACK_PRESETS: RulepackPreset[] = [
  {
    id: 'operational_standard',
    name: 'Operational Standard',
    tagline: 'Balanced combined-arms theater wargame',
    description:
      'Continuous operational ratio combat, Hybrid world requirements, realistic supply/terrain weight, and moderate RNG spread.',
    config: {
      strictness: 'hybrid',
      combatAlgorithm: 'operational',
      paramOverrides: {},
    },
  },
  {
    id: 'lanchester_blitz',
    name: 'Lanchester Firepower Concentration',
    tagline: 'Massed spearheads crush piecemeal defenses',
    description:
      'Uses Lanchester Square concentration exponent (^1.45), higher mechanized leverage, and faster corridor transit for dramatic encirclements.',
    config: {
      strictness: 'hybrid',
      combatAlgorithm: 'lanchester',
      paramOverrides: {
        'combat.lanchesterExponent': 1.45,
        'movement.railSpeedBonus': 0.35,
        'combat.rngVarianceSpread': 0.1,
      },
    },
  },
  {
    id: 'tabletop_crt',
    name: 'Classic Tabletop CRT (Odds & Retreats)',
    tagline: 'Hex-and-counter odds brackets with forced retreats',
    description:
      'Resolves battles via classic 1:2 → 4:1+ tabletop odds bands (AE / AR / EX / DR / DE), forcing beaten defenders to fall back along the front.',
    config: {
      strictness: 'hybrid',
      combatAlgorithm: 'crt',
      paramOverrides: {
        'combat.retreatDistanceKm': 40,
        'combat.rngVarianceSpread': 0.15,
      },
    },
  },
  {
    id: 'gritty_logistics',
    name: 'Gritty Attrition & Strict Logistics',
    tagline: 'Supply lines and winter decide campaigns',
    description:
      'Harsh unsupplied penalties, heavy fortification bonuses, strict world requirements for tech/builds, and punishing isolation attrition.',
    config: {
      strictness: 'strict',
      combatAlgorithm: 'operational',
      paramOverrides: {
        'combat.unsuppliedAttackMul': 0.5,
        'combat.unsuppliedDefenseMul': 0.55,
        'combat.fortBaseBonus': 0.38,
        'supply.unsuppliedAttritionK': 0.9,
        'supply.unsuppliedMoraleLoss': 14,
      },
    },
  },
];

export const COMBAT_ALGORITHM_META: Record<
  CombatAlgorithmId,
  { label: string; short: string; description: string }
> = {
  operational: {
    label: 'Operational Ratio',
    short: 'Ratio',
    description: 'Continuous attacker/defender power ratio with proportional casualties and variance.',
  },
  lanchester: {
    label: 'Lanchester Square Law',
    short: 'Lanchester',
    description: 'Concentrated firepower deals exponentially greater losses against outnumbered foes.',
  },
  crt: {
    label: 'Tabletop CRT (Odds & Retreats)',
    short: 'CRT Table',
    description: 'Classic wargame odds table (1:2 to 4:1+) producing Exchange, Retreat, or Shatter results.',
  },
  custom_formula: {
    label: 'Custom Math Formula',
    short: 'Custom',
    description: 'User-edited safe algebraic expressions evaluated live with zero code required.',
  },
};

export function resolveEffectiveRulebook(
  worldRulebook?: Partial<WorldRulebookConfig> | null,
  scenarioOverrides?: Partial<WorldRulebookConfig> | null,
  scriptedTriggers?: CustomRuleCard[]
): WorldRulebookConfig {
  const base = DEFAULT_RULEBOOK_CONFIG;
  const w = worldRulebook || {};
  const s = scenarioOverrides || {};

  const mergedRulesMap = new Map<string, CustomRuleCard>();
  for (const r of w.customRules ?? base.customRules) {
    mergedRulesMap.set(r.id, r);
  }
  for (const r of s.customRules || []) {
    mergedRulesMap.set(r.id, r);
  }
  for (const r of scriptedTriggers || []) {
    mergedRulesMap.set(r.id, r);
  }

  return {
    strictness: s.strictness ?? w.strictness ?? base.strictness,
    combatAlgorithm: s.combatAlgorithm ?? w.combatAlgorithm ?? base.combatAlgorithm,
    customAttackFormula: s.customAttackFormula ?? w.customAttackFormula ?? base.customAttackFormula,
    customDefenseFormula: s.customDefenseFormula ?? w.customDefenseFormula ?? base.customDefenseFormula,
    paramOverrides: {
      ...(w.paramOverrides || {}),
      ...(s.paramOverrides || {}),
    },
    unitDoctrineOverrides: {
      ...(w.unitDoctrineOverrides || {}),
      ...(s.unitDoctrineOverrides || {}),
    },
    terrainOverrides: {
      ...(w.terrainOverrides || {}),
      ...(s.terrainOverrides || {}),
    },
    customRules: Array.from(mergedRulesMap.values()).sort((a, b) => a.priority - b.priority),
    aiWeights: {
      ...(base.aiWeights || {}),
      ...(w.aiWeights || {}),
      ...(s.aiWeights || {}),
    },
  };
}

export function getParam(rulebook: WorldRulebookConfig | undefined, key: string): number {
  const override = rulebook?.paramOverrides?.[key];
  if (typeof override === 'number' && Number.isFinite(override)) return override;
  const schema = PARAMETER_BY_KEY.get(key);
  return schema ? schema.defaultValue : 1;
}

export function getEffectiveUnitDoctrine(
  rulebook: WorldRulebookConfig | undefined,
  type: UnitType
): UnitDoctrineSpec {
  const base = DEFAULT_UNIT_DOCTRINE[type] || DEFAULT_UNIT_DOCTRINE.inf;
  const ov: UnitDoctrineOverride | undefined = rulebook?.unitDoctrineOverrides?.[type];
  if (!ov) return base;
  return {
    moveKm: typeof ov.moveKm === 'number' && Number.isFinite(ov.moveKm) ? ov.moveKm : base.moveKm,
    attackRangeKm:
      typeof ov.attackRangeKm === 'number' && Number.isFinite(ov.attackRangeKm)
        ? ov.attackRangeKm
        : base.attackRangeKm,
    attackFactor:
      typeof ov.attackFactor === 'number' && Number.isFinite(ov.attackFactor)
        ? ov.attackFactor
        : base.attackFactor,
    defenseFactor:
      typeof ov.defenseFactor === 'number' && Number.isFinite(ov.defenseFactor)
        ? ov.defenseFactor
        : base.defenseFactor,
    domain: ov.domain || base.domain,
    label: ov.label?.trim() || base.label,
  };
}

export function getEffectiveTerrainMod(
  rulebook: WorldRulebookConfig | undefined,
  ground: TerrainGroundKind
): TerrainCombatMod {
  const base = DEFAULT_TERRAIN_COMBAT_MODS[ground] || DEFAULT_TERRAIN_COMBAT_MODS.plain;
  const ov = rulebook?.terrainOverrides?.[ground];
  if (!ov) return base;
  return {
    defenseBonus:
      typeof ov.defenseBonus === 'number' && Number.isFinite(ov.defenseBonus)
        ? ov.defenseBonus
        : base.defenseBonus,
    moveCostMul:
      typeof ov.moveCostMul === 'number' && Number.isFinite(ov.moveCostMul)
        ? ov.moveCostMul
        : base.moveCostMul,
    attritionPerTurn:
      typeof ov.attritionPerTurn === 'number' && Number.isFinite(ov.attritionPerTurn)
        ? ov.attritionPerTurn
        : base.attritionPerTurn ?? 0,
  };
}

// ── SAFE RECURSIVE-DESCENT MATH EXPRESSION EVALUATOR (ZERO eval / Function) ──

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

function tokenizeExpr(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dots = 0;
      while (j < expr.length && /[0-9.]/.test(expr[j])) {
        if (expr[j] === '.') dots++;
        if (dots > 1) throw new Error(`Invalid number near "${expr.slice(i, j + 1)}"`);
        j++;
      }
      const val = Number(expr.slice(i, j));
      if (!Number.isFinite(val)) throw new Error(`Invalid number "${expr.slice(i, j)}"`);
      tokens.push({ type: 'num', value: val });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[a-zA-Z0-9_]/.test(expr[j])) j++;
      tokens.push({ type: 'id', value: expr.slice(i, j) });
      i = j;
      continue;
    }
    throw new Error(`Unexpected character "${ch}" at position ${i + 1}`);
  }
  return tokens;
}

const ALLOWED_MATH_FUNCS: Record<string, (...args: number[]) => number> = {
  min: (...a) => (a.length > 0 ? Math.min(...a) : 0),
  max: (...a) => (a.length > 0 ? Math.max(...a) : 0),
  abs: (x = 0) => Math.abs(x),
  sqrt: (x = 0) => Math.sqrt(Math.max(0, x)),
  round: (x = 0) => Math.round(x),
  clamp: (x = 0, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x)),
};

/**
 * Evaluates a safe algebraic expression against `vars` using a deterministic recursive-descent parser.
 * Never uses `eval()` or `new Function()`.
 */
export function evaluateSafeFormula(
  expr: string,
  vars: Record<string, number>
): { ok: true; value: number } | { ok: false; error: string } {
  try {
    const trimmed = (expr || '').trim();
    if (!trimmed) return { ok: false, error: 'Formula is empty.' };
    if (trimmed.length > 400) return { ok: false, error: 'Formula exceeds 400 character limit.' };

    const tokens = tokenizeExpr(trimmed);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
        const op = (consume() as { type: 'op'; value: '+' | '-' }).value;
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseMulDiv = (): number => {
      let left = parsePow();
      while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[*/]$/)) {
        const op = (consume() as { type: 'op'; value: '*' | '/' }).value;
        const right = parsePow();
        if (op === '/') {
          left = right === 0 ? left / 0.0001 : left / right;
        } else {
          left *= right;
        }
      }
      return left;
    };

    const parsePow = (): number => {
      let base = parseUnary();
      if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
        consume();
        const exp = parsePow();
        base = Math.pow(Math.max(0, base), Math.max(-4, Math.min(4, exp)));
      }
      return base;
    };

    const parseUnary = (): number => {
      const tok = peek();
      if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const v = parseUnary();
        return tok.value === '-' ? -v : v;
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of formula.');
      if (tok.type === 'num') {
        consume();
        return tok.value;
      }
      if (tok.type === 'lparen') {
        consume();
        const v = parseAddSub();
        if (peek()?.type !== 'rparen') throw new Error('Missing closing parenthesis ")".');
        consume();
        return v;
      }
      if (tok.type === 'id') {
        consume();
        if (peek()?.type === 'lparen') {
          const fn = ALLOWED_MATH_FUNCS[tok.value];
          if (!fn) throw new Error(`Unknown function "${tok.value}()".`);
          consume();
          const args: number[] = [];
          if (peek()?.type !== 'rparen') {
            args.push(parseAddSub());
            while (peek()?.type === 'comma') {
              consume();
              args.push(parseAddSub());
            }
          }
          if (peek()?.type !== 'rparen') throw new Error(`Missing ")" after ${tok.value}(...)`);
          consume();
          return fn(...args);
        }
        if (Object.prototype.hasOwnProperty.call(vars, tok.value)) {
          return Number(vars[tok.value]) || 0;
        }
        throw new Error(`Unknown variable "${tok.value}".`);
      }
      throw new Error('Unexpected token in formula.');
    };

    const result = parseAddSub();
    if (pos < tokens.length) throw new Error('Unexpected trailing tokens.');
    if (!Number.isFinite(result)) return { ok: false, error: 'Formula produced a non-finite result.' };
    return { ok: true, value: result };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid formula.' };
  }
}

export function validateSafeFormula(
  expr: string,
  sampleVars: Record<string, number>
): { valid: boolean; error?: string; sampleResult?: number } {
  const res = evaluateSafeFormula(expr, sampleVars);
  if (!res.ok) return { valid: false, error: res.error };
  return { valid: true, sampleResult: Number(res.value.toFixed(2)) };
}
