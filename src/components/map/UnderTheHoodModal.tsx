import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Download,
  FileJson,
  Layers,
  Plus,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  BUILTIN_RULEPACK_PRESETS,
  COMBAT_ALGORITHM_META,
  COMBAT_FORMULA_VARIABLES,
  DEFAULT_ATTACK_FORMULA,
  DEFAULT_DEFENSE_FORMULA,
  DEFAULT_TERRAIN_COMBAT_MODS,
  DEFAULT_UNIT_DOCTRINE,
  getEffectiveTerrainMod,
  getEffectiveUnitDoctrine,
  getParam,
  PARAMETER_SCHEMA,
  validateSafeFormula,
  type ParameterSchemaEntry,
} from '../../engine/registry';
import { TERRAIN_GROUND_META } from '../../engine/terrainPainter';
import type {
  CombatAlgorithmId,
  CustomRuleCard,
  NodeCategory,
  RequirementPredicate,
  RuleHook,
  TerrainGroundKind,
  UnitType,
  WorldRulebookConfig,
} from '../../types/world';
import { makeId } from '../../utils/geo';

export type UnderTheHoodTab = 'presets' | 'constants' | 'doctrines' | 'algorithms' | 'rules';

export interface UnderTheHoodModalProps {
  open: boolean;
  rulebook: WorldRulebookConfig;
  initialTab?: UnderTheHoodTab;
  focusParamKey?: string | null;
  scopeLabel?: string;
  onChangeRulebook: (next: WorldRulebookConfig) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

const PARAM_GROUPS: Array<{ id: 'all' | ParameterSchemaEntry['group']; label: string }> = [
  { id: 'all', label: 'All Constants' },
  { id: 'combat', label: 'Combat' },
  { id: 'movement', label: 'Movement' },
  { id: 'supply', label: 'Supply & Attrition' },
  { id: 'strategy', label: 'Strategy & Tech' },
  { id: 'ai', label: 'AI Commander' },
];

const UNIT_TYPE_LIST: UnitType[] = [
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
];

const TERRAIN_KIND_LIST: TerrainGroundKind[] = [
  'plain',
  'farmland',
  'forest',
  'hills',
  'mountain',
  'alpine',
  'marsh',
  'desert',
  'urban',
  'water',
];

const RULE_HOOK_META: Record<RuleHook, { label: string; desc: string }> = {
  combat_attack: { label: 'On Combat Attack', desc: 'Modifies attacker power during combat resolution' },
  combat_defense: { label: 'On Combat Defense', desc: 'Modifies defender power during combat resolution' },
  move_range: { label: 'On Unit Movement', desc: 'Modifies operational movement range (km)' },
  supply_reach: { label: 'On Supply Check', desc: 'Modifies supply distance or reach' },
  research_speed: { label: 'On Tech Research', desc: 'Modifies tech progress per turn' },
  turn_start: { label: 'On Round Start', desc: 'Applies morale, strength, or VP shifts each round' },
};

const EFFECT_KIND_META: Record<CustomRuleCard['effectKind'], { label: string; unit: string }> = {
  mul: { label: 'Multiply Factor', unit: '×' },
  add: { label: 'Add Flat Bonus', unit: '+' },
  morale_delta: { label: 'Morale Shift', unit: 'pts' },
  strength_delta: { label: 'Strength Shift', unit: 'k' },
  vp_delta: { label: 'Victory Points', unit: 'VP' },
  log: { label: 'Chronicle Log Only', unit: '' },
};

type SimpleConditionKind =
  | 'season_is'
  | 'terrain_is'
  | 'unit_supplied'
  | 'has_tech'
  | 'year_range'
  | 'controls_node_category'
  | 'world_var';

function describePredicatePlain(pred: RequirementPredicate): string {
  switch (pred.kind) {
    case 'all':
      return pred.items.map(describePredicatePlain).join(' AND ');
    case 'any':
      return pred.items.map(describePredicatePlain).join(' OR ');
    case 'not':
      return `NOT (${describePredicatePlain(pred.item)})`;
    case 'season_is':
      return `Season is ${pred.season}`;
    case 'terrain_is':
      return `Terrain is ${TERRAIN_GROUND_META[pred.terrain]?.label || pred.terrain}`;
    case 'unit_supplied':
      return pred.expected ? 'Unit is supplied' : 'Unit is unsupplied';
    case 'has_tech':
      return `Faction has tech "${pred.techId}"`;
    case 'branch_level':
      return `${pred.branch.toUpperCase()} level ≥ ${pred.min}`;
    case 'controls_node_category':
      return `Controls ≥ ${pred.minCount} ${pred.category} site(s)`;
    case 'controls_named_site':
      return `Controls "${pred.query}"`;
    case 'has_local_plan_readiness':
      return `Local Plan readiness (Def ≥ ${pred.minDefense ?? 0})`;
    case 'corridor_network':
      return `≥ ${pred.minCount} ${pred.lineCategory} corridor(s)`;
    case 'resource_capacity':
      return `${pred.resource.toUpperCase()} ≥ ${pred.min}`;
    case 'year_range':
      return `Year ${pred.minYear ?? 'any'}–${pred.maxYear ?? 'any'}`;
    case 'timeline_event_tag':
      return `Timeline mentions "${pred.keyword}"`;
    case 'graph_relation':
      return `≥ ${pred.minEdges} "${pred.relation}" link(s)`;
    case 'world_var':
      return `World var "${pred.key}" ${pred.op} ${String(pred.value)}`;
  }
}

const SAMPLE_ATTACK_VARS = {
  strength: 12,
  docFactor: 1.35,
  supplyMul: 1.0,
  moraleMul: 0.92,
  supportBonus: 0.15,
  fortMul: 1.0,
  terrainMul: 1.0,
  techMul: 1.12,
};

const SAMPLE_DEFENSE_VARS = {
  strength: 10,
  docFactor: 1.2,
  supplyMul: 1.0,
  moraleMul: 0.95,
  supportBonus: 0,
  fortMul: 1.28,
  terrainMul: 1.25,
  techMul: 1.06,
};

export const UnderTheHoodModal: React.FC<UnderTheHoodModalProps> = ({
  open,
  rulebook,
  initialTab = 'presets',
  focusParamKey = null,
  scopeLabel = 'World Rulebook',
  onChangeRulebook,
  onResetDefaults,
  onClose,
}) => {
  const [tab, setTab] = useState<UnderTheHoodTab>(initialTab);
  const [paramGroup, setParamGroup] = useState<'all' | ParameterSchemaEntry['group']>('all');
  const [paramSearch, setParamSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [activeFormulaField, setActiveFormulaField] = useState<'attack' | 'defense'>('attack');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // No-code IF-THEN Rule Builder state
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleHook, setRuleHook] = useState<RuleHook>('combat_defense');
  const [condKind, setCondKind] = useState<SimpleConditionKind>('terrain_is');
  const [condSeason, setCondSeason] = useState('winter');
  const [condTerrain, setCondTerrain] = useState<TerrainGroundKind>('forest');
  const [condSupplied, setCondSupplied] = useState<boolean>(false);
  const [condTechId, setCondTechId] = useState('sig-wireless');
  const [condYear, setCondYear] = useState(124);
  const [condNodeCat, setCondNodeCat] = useState<NodeCategory>('fort');
  const [condNodeMin, setCondNodeMin] = useState(1);
  const [condVarKey, setCondVarKey] = useState('war_economy');
  const [condVarVal, setCondVarVal] = useState('true');
  const [effectKind, setEffectKind] = useState<CustomRuleCard['effectKind']>('mul');
  const [effectValue, setEffectValue] = useState<number>(1.2);
  const [ruleLogMsg, setRuleLogMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    if (focusParamKey) {
      setTab('constants');
      const schema = PARAMETER_SCHEMA.find((p) => p.key === focusParamKey);
      if (schema) setParamGroup(schema.group);
    } else {
      setTab(initialTab);
    }
  }, [open, initialTab, focusParamKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const overrideCount = useMemo(() => {
    const pCount = Object.keys(rulebook.paramOverrides || {}).length;
    const dCount = Object.keys(rulebook.unitDoctrineOverrides || {}).length;
    const tCount = Object.keys(rulebook.terrainOverrides || {}).length;
    const rCount = (rulebook.customRules || []).filter((r) => r.enabled).length;
    return { pCount, dCount, tCount, rCount };
  }, [rulebook]);

  const filteredParams = useMemo(() => {
    const q = paramSearch.trim().toLowerCase();
    return PARAMETER_SCHEMA.filter((p) => {
      if (paramGroup !== 'all' && p.group !== paramGroup) return false;
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) ||
        p.key.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [paramGroup, paramSearch]);

  const attackFormulaEval = useMemo(
    () =>
      validateSafeFormula(
        rulebook.customAttackFormula || DEFAULT_ATTACK_FORMULA,
        SAMPLE_ATTACK_VARS
      ),
    [rulebook.customAttackFormula]
  );

  const defenseFormulaEval = useMemo(
    () =>
      validateSafeFormula(
        rulebook.customDefenseFormula || DEFAULT_DEFENSE_FORMULA,
        SAMPLE_DEFENSE_VARS
      ),
    [rulebook.customDefenseFormula]
  );

  if (!open) return null;

  const flash = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 3200);
  };

  const setParamValue = (key: string, val: number) => {
    const schema = PARAMETER_SCHEMA.find((p) => p.key === key);
    const nextOverrides = { ...(rulebook.paramOverrides || {}) };
    if (schema && Math.abs(val - schema.defaultValue) < 1e-6) {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = Number(val.toFixed(3));
    }
    onChangeRulebook({ ...rulebook, paramOverrides: nextOverrides });
  };

  const updateDoctrineField = (
    type: UnitType,
    field: 'moveKm' | 'attackRangeKm' | 'attackFactor' | 'defenseFactor',
    val: number
  ) => {
    if (!Number.isFinite(val)) return;
    const nextOv = { ...(rulebook.unitDoctrineOverrides || {}) };
    const cur = { ...(nextOv[type] || {}) };
    cur[field] = val;
    nextOv[type] = cur;
    onChangeRulebook({ ...rulebook, unitDoctrineOverrides: nextOv });
  };

  const resetDoctrineRow = (type: UnitType) => {
    const nextOv = { ...(rulebook.unitDoctrineOverrides || {}) };
    delete nextOv[type];
    onChangeRulebook({ ...rulebook, unitDoctrineOverrides: nextOv });
  };

  const updateTerrainField = (
    ground: TerrainGroundKind,
    field: 'defenseBonus' | 'moveCostMul' | 'attritionPerTurn',
    val: number
  ) => {
    if (!Number.isFinite(val)) return;
    const nextOv = { ...(rulebook.terrainOverrides || {}) };
    const cur = { ...(nextOv[ground] || {}) };
    cur[field] = val;
    nextOv[ground] = cur;
    onChangeRulebook({ ...rulebook, terrainOverrides: nextOv });
  };

  const resetTerrainRow = (ground: TerrainGroundKind) => {
    const nextOv = { ...(rulebook.terrainOverrides || {}) };
    delete nextOv[ground];
    onChangeRulebook({ ...rulebook, terrainOverrides: nextOv });
  };

  const handleEquipPreset = (presetId: string) => {
    const preset = BUILTIN_RULEPACK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeRulebook({
      ...rulebook,
      strictness: preset.config.strictness ?? rulebook.strictness,
      combatAlgorithm: preset.config.combatAlgorithm ?? rulebook.combatAlgorithm,
      paramOverrides: { ...(preset.config.paramOverrides || {}) },
    });
    flash(`Equipped "${preset.name}" rulepack`);
  };

  const handleExportRulebook = () => {
    const payload = JSON.stringify(
      { schema: 'atlas-rulebook-v1', exportedAt: new Date().toISOString(), rulebook },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `atlas-rulebook-${scopeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash('Exported Rulebook JSON');
  };

  const handleImportRulebook = (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as { rulebook?: Partial<WorldRulebookConfig> } & Partial<WorldRulebookConfig>;
      const rb = parsed.rulebook || parsed;
      onChangeRulebook({
        ...rulebook,
        ...(rb.strictness ? { strictness: rb.strictness } : {}),
        ...(rb.combatAlgorithm ? { combatAlgorithm: rb.combatAlgorithm } : {}),
        ...(rb.customAttackFormula ? { customAttackFormula: rb.customAttackFormula } : {}),
        ...(rb.customDefenseFormula ? { customDefenseFormula: rb.customDefenseFormula } : {}),
        paramOverrides: { ...(rb.paramOverrides || {}) },
        unitDoctrineOverrides: { ...(rb.unitDoctrineOverrides || {}) },
        terrainOverrides: { ...(rb.terrainOverrides || {}) },
        customRules: Array.isArray(rb.customRules) ? rb.customRules : rulebook.customRules,
      });
      setImportOpen(false);
      setImportText('');
      flash('Imported Rulebook successfully');
    } catch {
      flash('Invalid Rulebook JSON format');
    }
  };

  const handleCreateCustomRule = () => {
    let condition: RequirementPredicate;
    if (condKind === 'season_is') {
      condition = { kind: 'season_is', season: condSeason };
    } else if (condKind === 'terrain_is') {
      condition = { kind: 'terrain_is', terrain: condTerrain };
    } else if (condKind === 'unit_supplied') {
      condition = { kind: 'unit_supplied', expected: condSupplied };
    } else if (condKind === 'has_tech') {
      condition = { kind: 'has_tech', techId: condTechId.trim() || 'sig-wireless' };
    } else if (condKind === 'year_range') {
      condition = { kind: 'year_range', minYear: condYear };
    } else if (condKind === 'controls_node_category') {
      condition = { kind: 'controls_node_category', category: condNodeCat, minCount: Math.max(1, condNodeMin) };
    } else {
      const parsedVal: number | string | boolean =
        condVarVal === 'true'
          ? true
          : condVarVal === 'false'
            ? false
            : Number.isFinite(Number(condVarVal)) && condVarVal.trim() !== ''
              ? Number(condVarVal)
              : condVarVal;
      condition = { kind: 'world_var', key: condVarKey.trim() || 'war_economy', op: '==', value: parsedVal };
    }

    const created: CustomRuleCard = {
      id: makeId('rule'),
      name: ruleName.trim() || `${RULE_HOOK_META[ruleHook].label} Rule`,
      enabled: true,
      hook: ruleHook,
      priority: (rulebook.customRules?.length || 0) * 10 + 10,
      condition,
      effectKind,
      effectValue,
      logMessage: ruleLogMsg.trim() || undefined,
      description: ruleDesc.trim() || describePredicatePlain(condition),
    };

    onChangeRulebook({
      ...rulebook,
      customRules: [...(rulebook.customRules || []), created],
    });
    setRuleName('');
    setRuleDesc('');
    setRuleLogMsg('');
    flash(`Added custom rule "${created.name}"`);
  };

  const insertFormulaVar = (varName: string) => {
    if (activeFormulaField === 'attack') {
      const cur = rulebook.customAttackFormula || DEFAULT_ATTACK_FORMULA;
      onChangeRulebook({
        ...rulebook,
        combatAlgorithm: 'custom_formula',
        customAttackFormula: `${cur} * ${varName}`,
      });
    } else {
      const cur = rulebook.customDefenseFormula || DEFAULT_DEFENSE_FORMULA;
      onChangeRulebook({
        ...rulebook,
        combatAlgorithm: 'custom_formula',
        customDefenseFormula: `${cur} * ${varName}`,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#2c2f33]/18 bg-[#f7f4ed] text-[#232629] shadow-2xl dark:border-[#94a8bd]/22 dark:bg-[#111821] dark:text-[#e6edf5]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2c2f33]/12 bg-[#efeae0] px-5 py-3.5 dark:border-slate-700/60 dark:bg-[#16202c]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#8c7042]/18 text-[#7b6137] dark:bg-[#c99f57]/20 dark:text-[#e8c47a]">
              <Wrench className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold tracking-tight text-[#212529] dark:text-[#eef3f8]">
                  Under-the-Hood Rule &amp; Formula Workbench
                </h2>
                <span className="rounded-full border border-[#8c7042]/30 bg-[#8c7042]/12 px-2 py-0.5 text-[10px] font-semibold text-[#7b6137] dark:border-[#c99f57]/35 dark:bg-[#c99f57]/15 dark:text-[#e8c47a]">
                  {scopeLabel}
                </span>
              </div>
              <p className="text-[11px] text-[#5e6266] dark:text-slate-400">
                Inspect, tune, and extend every constant, unit doctrine, terrain modifier, combat algorithm, and IF-THEN rule live — zero programming required.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {statusMsg && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="h-3 w-3" />
                {statusMsg}
              </span>
            )}
            <button
              type="button"
              onClick={handleExportRulebook}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/15 bg-white/70 px-2.5 py-1.5 text-[11px] font-medium text-[#2c2f33] hover:bg-white dark:border-slate-600/60 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/15 bg-white/70 px-2.5 py-1.5 text-[11px] font-medium text-[#2c2f33] hover:bg-white dark:border-slate-600/60 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5" />
              Import
            </button>
            <button
              type="button"
              onClick={() => {
                onResetDefaults();
                flash('Reset all overrides to invariant defaults');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-[#5e6266] hover:bg-black/10 hover:text-[#212529] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              title="Close Workbench"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Optional Import Drawer */}
        {importOpen && (
          <div className="border-b border-[#2c2f33]/12 bg-[#f2ede2] px-5 py-3 dark:border-slate-700/60 dark:bg-[#192330]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[#232629] dark:text-slate-100">
                Import Rulebook JSON Pack
              </span>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    f.text().then((txt) => handleImportRulebook(txt));
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#8c7042]/40 bg-[#8c7042]/12 px-2.5 py-1 text-[11px] font-medium text-[#7b6137] dark:text-[#e8c47a]"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  Load .json File
                </button>
              </div>
            </div>
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='Paste exported Rulebook JSON here...'
                className="flex-1 rounded-xl border border-[#2c2f33]/18 bg-white/85 px-3 py-1.5 font-mono text-[11px] text-[#232629] focus:border-[#8c7042] focus:outline-none dark:border-slate-600 dark:bg-slate-900/90 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={!importText.trim()}
                onClick={() => handleImportRulebook(importText)}
                className="rounded-xl bg-[#2c2f33] px-4 py-1.5 text-xs font-semibold text-[#faf7f0] disabled:opacity-40 dark:bg-[#c99f57] dark:text-[#141210]"
              >
                Apply JSON
              </button>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-[#2c2f33]/12 bg-[#f3eee4] px-5 pt-2 dark:border-slate-700/60 dark:bg-[#141d28]">
          {[
            { id: 'presets' as const, label: 'Rulepacks & Mode', Icon: Sparkles },
            {
              id: 'constants' as const,
              label: `Constants (${overrideCount.pCount} tuned)`,
              Icon: Sliders,
            },
            {
              id: 'doctrines' as const,
              label: `Doctrines & Terrain (${overrideCount.dCount + overrideCount.tCount})`,
              Icon: Shield,
            },
            { id: 'algorithms' as const, label: 'Combat Algorithm & Formula', Icon: Code2 },
            {
              id: 'rules' as const,
              label: `IF-THEN Rules (${overrideCount.rCount} active)`,
              Icon: Zap,
            },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                tab === id
                  ? 'border-[#8c7042] text-[#212529] dark:border-[#e0b86b] dark:text-[#f2e8d4]'
                  : 'border-transparent text-[#64686c] hover:text-[#212529] dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* TAB 1: RULEPACK PRESETS & STRICTNESS */}
          {tab === 'presets' && (
            <>
              <div className="rounded-2xl border border-[#2c2f33]/14 bg-white/75 p-4 dark:border-slate-700/60 dark:bg-[#17212e]">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b]">
                      World Requirement Strictness (Tech, Builds &amp; Events)
                    </h3>
                    <p className="text-[11px] text-[#5e6266] dark:text-slate-400 mt-0.5">
                      Controls whether real-world geography/industry gates block projects strictly, apply soft speed friction, or allow free author unlocks.
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl border border-[#2c2f33]/15 bg-[#f2ede2] p-1 dark:border-slate-600/60 dark:bg-[#0f1620]">
                    {(
                      [
                        { id: 'hybrid', label: 'Hybrid (Default)' },
                        { id: 'strict', label: 'Strict Simulation' },
                        { id: 'sandbox', label: 'Sandbox Override' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeRulebook({ ...rulebook, strictness: opt.id })}
                        className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                          rulebook.strictness === opt.id
                            ? 'bg-[#2c2f33] text-[#faf7f0] shadow-sm dark:bg-[#c99f57] dark:text-[#141210]'
                            : 'text-[#5e6266] hover:text-[#232629] dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2.5 dark:border-slate-700/50 dark:bg-[#121a24]">
                    <div className="font-semibold text-[#232629] dark:text-slate-100">Hybrid</div>
                    <p className="text-[#5e6266] dark:text-slate-400 mt-0.5">
                      Hard physical gates (ports, airfields, prereq techs) apply; soft gates speed up or slow down research without soft-locking.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2.5 dark:border-slate-700/50 dark:bg-[#121a24]">
                    <div className="font-semibold text-[#232629] dark:text-slate-100">Strict Simulation</div>
                    <p className="text-[#5e6266] dark:text-slate-400 mt-0.5">
                      Both hard AND soft requirements must be met on the map before starting a blueprint or strategic build.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#faf7f0] p-2.5 dark:border-slate-700/50 dark:bg-[#121a24]">
                    <div className="font-semibold text-[#232629] dark:text-slate-100">Sandbox Override</div>
                    <p className="text-[#5e6266] dark:text-slate-400 mt-0.5">
                      Pure creative worldbuilding: every tech and build can start freely while soft accelerators still reward map infrastructure.
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b] mb-2.5">
                  One-Click Open Rulepack Presets
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {BUILTIN_RULEPACK_PRESETS.map((preset) => {
                    const isActive =
                      rulebook.combatAlgorithm === (preset.config.combatAlgorithm ?? 'operational') &&
                      rulebook.strictness === (preset.config.strictness ?? 'hybrid');
                    return (
                      <div
                        key={preset.id}
                        className={`flex flex-col justify-between rounded-2xl border p-4 transition-all ${
                          isActive
                            ? 'border-[#8c7042] bg-[#8c7042]/10 dark:border-[#c99f57] dark:bg-[#c99f57]/12'
                            : 'border-[#2c2f33]/14 bg-white/75 dark:border-slate-700/60 dark:bg-[#17212e]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-[#212529] dark:text-slate-100">
                              {preset.name}
                            </h4>
                            <span className="rounded-full bg-[#2c2f33]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#494d52] dark:bg-slate-700/80 dark:text-slate-200">
                              {COMBAT_ALGORITHM_META[preset.config.combatAlgorithm || 'operational'].short}
                            </span>
                          </div>
                          <div className="text-[11px] font-medium text-[#7b6137] dark:text-[#e0b86b] mt-0.5">
                            {preset.tagline}
                          </div>
                          <p className="text-xs text-[#52575b] dark:text-slate-300 mt-2 leading-relaxed">
                            {preset.description}
                          </p>
                        </div>
                        <div className="mt-3 flex items-center justify-between border-t border-[#2c2f33]/10 pt-2.5 dark:border-slate-700/50">
                          <span className="text-[10px] text-[#64686c] dark:text-slate-400">
                            {Object.keys(preset.config.paramOverrides || {}).length} custom constants
                          </span>
                          <button
                            type="button"
                            onClick={() => handleEquipPreset(preset.id)}
                            className="rounded-xl bg-[#2c2f33] px-3 py-1.5 text-[11px] font-semibold text-[#faf7f0] hover:bg-[#3d4146] dark:bg-[#c99f57] dark:text-[#141210] dark:hover:bg-[#ddb874]"
                          >
                            Equip Rulepack
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* TAB 2: CONSTANTS & CURVES */}
          {tab === 'constants' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {PARAM_GROUPS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setParamGroup(g.id)}
                      className={`rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        paramGroup === g.id
                          ? 'bg-[#2c2f33] text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]'
                          : 'border border-[#2c2f33]/14 bg-white/70 text-[#52575b] hover:text-[#212529] dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={paramSearch}
                  onChange={(e) => setParamSearch(e.target.value)}
                  placeholder="Filter constants..."
                  className="w-52 rounded-xl border border-[#2c2f33]/16 bg-white/85 px-3 py-1.5 text-xs text-[#232629] focus:border-[#8c7042] focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredParams.map((schema) => {
                  const cur = getParam(rulebook, schema.key);
                  const isOverridden = Object.prototype.hasOwnProperty.call(
                    rulebook.paramOverrides || {},
                    schema.key
                  );
                  const isFocused = focusParamKey === schema.key;
                  return (
                    <div
                      key={schema.key}
                      className={`rounded-2xl border p-3.5 transition-all ${
                        isFocused
                          ? 'border-[#8c7042] ring-2 ring-[#8c7042]/35 bg-[#8c7042]/10 dark:border-[#e0b86b] dark:bg-[#c99f57]/12'
                          : isOverridden
                            ? 'border-[#8c7042]/50 bg-[#faf7f0] dark:border-[#c99f57]/45 dark:bg-[#192432]'
                            : 'border-[#2c2f33]/12 bg-white/75 dark:border-slate-700/60 dark:bg-[#17212e]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#212529] dark:text-slate-100">
                              {schema.label}
                            </span>
                            {isOverridden && (
                              <span className="rounded-full bg-[#8c7042]/18 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#7b6137] dark:bg-[#c99f57]/20 dark:text-[#e8c47a]">
                                Tuned
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-[#6a6f73] dark:text-slate-400">
                            {schema.key}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#7b6137] dark:text-[#e8c47a]">
                            {cur}
                            {schema.unit}
                          </span>
                          {isOverridden && (
                            <button
                              type="button"
                              onClick={() => setParamValue(schema.key, schema.defaultValue)}
                              title={`Reset to default (${schema.defaultValue})`}
                              className="rounded-md p-1 text-[#64686c] hover:bg-black/10 dark:text-slate-400 dark:hover:bg-white/10"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#5e6266] dark:text-slate-400">
                        {schema.description}
                      </p>
                      <div className="mt-2.5 flex items-center gap-2.5">
                        <input
                          type="range"
                          min={schema.min}
                          max={schema.max}
                          step={schema.step}
                          value={cur}
                          onChange={(e) => setParamValue(schema.key, Number(e.target.value))}
                          className="flex-1 accent-[#8c7042] dark:accent-[#c99f57]"
                        />
                        <input
                          type="number"
                          min={schema.min}
                          max={schema.max}
                          step={schema.step}
                          value={cur}
                          onChange={(e) => setParamValue(schema.key, Number(e.target.value))}
                          className="w-16 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 text-right font-mono text-[11px] text-[#232629] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: UNIT DOCTRINES & TERRAIN MATRIX */}
          {tab === 'doctrines' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#2c2f33]/14 bg-white/80 p-4 dark:border-slate-700/60 dark:bg-[#17212e]">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b] flex items-center gap-1.5">
                      <Swords className="h-3.5 w-3.5" />
                      Unit Doctrine Table (All 13 Formation Classes)
                    </h3>
                    <p className="text-[11px] text-[#5e6266] dark:text-slate-400">
                      Edit movement radius, weapon range, and combat factors directly. Changes apply live to every wargame preview and AI decision.
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2c2f33]/12 text-[10px] uppercase tracking-wider text-[#64686c] dark:border-slate-700 dark:text-slate-400">
                        <th className="py-2 pr-3">Class</th>
                        <th className="py-2 px-2">Domain</th>
                        <th className="py-2 px-2">Move (km)</th>
                        <th className="py-2 px-2">Range (km)</th>
                        <th className="py-2 px-2">Attack ×</th>
                        <th className="py-2 px-2">Defense ×</th>
                        <th className="py-2 pl-2 text-right">Reset</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2c2f33]/8 dark:divide-slate-800">
                      {UNIT_TYPE_LIST.map((uType) => {
                        const eff = getEffectiveUnitDoctrine(rulebook, uType);
                        const hasOv = Boolean(rulebook.unitDoctrineOverrides?.[uType]);
                        return (
                          <tr
                            key={uType}
                            className={hasOv ? 'bg-[#8c7042]/8 dark:bg-[#c99f57]/10' : ''}
                          >
                            <td className="py-1.5 pr-3 font-medium text-[#212529] dark:text-slate-100">
                              {eff.label}{' '}
                              <span className="font-mono text-[10px] text-[#6a6f73] dark:text-slate-400">
                                ({uType})
                              </span>
                            </td>
                            <td className="py-1.5 px-2">
                              <span className="rounded-md bg-[#2c2f33]/10 px-1.5 py-0.5 text-[10px] uppercase font-semibold text-[#494d52] dark:bg-slate-800 dark:text-slate-300">
                                {eff.domain}
                              </span>
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                step={5}
                                min={10}
                                max={600}
                                value={eff.moveKm}
                                onChange={(e) =>
                                  updateDoctrineField(uType, 'moveKm', Number(e.target.value))
                                }
                                className="w-20 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                step={5}
                                min={10}
                                max={500}
                                value={eff.attackRangeKm}
                                onChange={(e) =>
                                  updateDoctrineField(uType, 'attackRangeKm', Number(e.target.value))
                                }
                                className="w-20 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                step={0.05}
                                min={0.1}
                                max={4}
                                value={eff.attackFactor}
                                onChange={(e) =>
                                  updateDoctrineField(uType, 'attackFactor', Number(e.target.value))
                                }
                                className="w-16 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                step={0.05}
                                min={0.1}
                                max={4}
                                value={eff.defenseFactor}
                                onChange={(e) =>
                                  updateDoctrineField(uType, 'defenseFactor', Number(e.target.value))
                                }
                                className="w-16 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </td>
                            <td className="py-1.5 pl-2 text-right">
                              {hasOv ? (
                                <button
                                  type="button"
                                  onClick={() => resetDoctrineRow(uType)}
                                  className="rounded-lg p-1 text-[#7b6137] hover:bg-black/10 dark:text-[#e8c47a] dark:hover:bg-white/10"
                                  title={`Reset to default (${DEFAULT_UNIT_DOCTRINE[uType].moveKm}km)`}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <span className="text-[10px] text-[#8a8e93]">default</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border border-[#2c2f33]/14 bg-white/80 p-4 dark:border-slate-700/60 dark:bg-[#17212e]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b] flex items-center gap-1.5 mb-1">
                  <Layers className="h-3.5 w-3.5" />
                  Terrain &amp; Painted Art-Patch Combat Modifiers
                </h3>
                <p className="text-[11px] text-[#5e6266] dark:text-slate-400 mb-3">
                  Whenever you scan or paint forests, mountains, alpine peaks, marshes, or cities on the Art Map, the wargame simulation reads these exact modifiers live!
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2c2f33]/12 text-[10px] uppercase tracking-wider text-[#64686c] dark:border-slate-700 dark:text-slate-400">
                        <th className="py-2 pr-3">Ground Cover</th>
                        <th className="py-2 px-2">Defense Bonus (0..1.0)</th>
                        <th className="py-2 px-2">Move Speed × (0.3..1.2)</th>
                        <th className="py-2 px-2">Round Attrition (k)</th>
                        <th className="py-2 pl-2 text-right">Reset</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2c2f33]/8 dark:divide-slate-800">
                      {TERRAIN_KIND_LIST.map((ground) => {
                        const eff = getEffectiveTerrainMod(rulebook, ground);
                        const meta = TERRAIN_GROUND_META[ground];
                        const hasOv = Boolean(rulebook.terrainOverrides?.[ground]);
                        return (
                          <tr
                            key={ground}
                            className={hasOv ? 'bg-[#8c7042]/8 dark:bg-[#c99f57]/10' : ''}
                          >
                            <td className="py-1.5 pr-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-3 w-3 rounded-sm border border-black/20"
                                  style={{ backgroundColor: meta.color }}
                                />
                                <span className="font-medium text-[#212529] dark:text-slate-100">
                                  {meta.label}
                                </span>
                              </div>
                            </td>
                            <td className="py-1.5 px-2">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  step={0.05}
                                  min={0}
                                  max={1.2}
                                  value={eff.defenseBonus}
                                  onChange={(e) =>
                                    updateTerrainField(ground, 'defenseBonus', Number(e.target.value))
                                  }
                                  className="w-20 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                                />
                                <span className="text-[10px] text-[#64686c] dark:text-slate-400">
                                  (+{Math.round(eff.defenseBonus * 100)}%)
                                </span>
                              </div>
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                step={0.05}
                                min={0.3}
                                max={1.3}
                                value={eff.moveCostMul}
                                onChange={(e) =>
                                  updateTerrainField(ground, 'moveCostMul', Number(e.target.value))
                                }
                                className="w-20 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                step={0.05}
                                min={0}
                                max={2}
                                value={eff.attritionPerTurn ?? 0}
                                onChange={(e) =>
                                  updateTerrainField(
                                    ground,
                                    'attritionPerTurn',
                                    Number(e.target.value)
                                  )
                                }
                                className="w-20 rounded-lg border border-[#2c2f33]/16 bg-white/90 px-2 py-1 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </td>
                            <td className="py-1.5 pl-2 text-right">
                              {hasOv ? (
                                <button
                                  type="button"
                                  onClick={() => resetTerrainRow(ground)}
                                  className="rounded-lg p-1 text-[#7b6137] hover:bg-black/10 dark:text-[#e8c47a] dark:hover:bg-white/10"
                                  title={`Reset to default (+${Math.round(
                                    DEFAULT_TERRAIN_COMBAT_MODS[ground].defenseBonus * 100
                                  )}%)`}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <span className="text-[10px] text-[#8a8e93]">default</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: COMBAT ALGORITHM & SAFE FORMULA EDITOR */}
          {tab === 'algorithms' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Object.keys(COMBAT_ALGORITHM_META) as CombatAlgorithmId[]).map((algId) => {
                  const meta = COMBAT_ALGORITHM_META[algId];
                  const selected = rulebook.combatAlgorithm === algId;
                  return (
                    <button
                      key={algId}
                      type="button"
                      onClick={() => onChangeRulebook({ ...rulebook, combatAlgorithm: algId })}
                      className={`text-left rounded-2xl border p-4 transition-all ${
                        selected
                          ? 'border-[#8c7042] bg-[#8c7042]/12 ring-2 ring-[#8c7042]/25 dark:border-[#c99f57] dark:bg-[#c99f57]/15'
                          : 'border-[#2c2f33]/14 bg-white/75 hover:border-[#8c7042]/50 dark:border-slate-700/60 dark:bg-[#17212e]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#212529] dark:text-slate-100">
                          {meta.label}
                        </span>
                        {selected && (
                          <span className="rounded-full bg-[#2c2f33] px-2 py-0.5 text-[10px] font-bold text-[#faf7f0] dark:bg-[#c99f57] dark:text-[#141210]">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs text-[#52575b] dark:text-slate-300 leading-relaxed">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Safe Algebraic Formula Sandbox */}
              <div className="rounded-2xl border border-[#2c2f33]/14 bg-white/80 p-4 dark:border-slate-700/60 dark:bg-[#17212e] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b]">
                      Safe Live Combat Formula Sandbox (Zero eval)
                    </h3>
                    <p className="text-[11px] text-[#5e6266] dark:text-slate-400">
                      Edit attack &amp; defense equations with `+ - * / ^`, `min()`, `max()`, `sqrt()`, `clamp()`. Click any variable pill to insert into the focused equation.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeRulebook({
                        ...rulebook,
                        customAttackFormula: DEFAULT_ATTACK_FORMULA,
                        customDefenseFormula: DEFAULT_DEFENSE_FORMULA,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/16 px-2.5 py-1 text-[11px] font-medium text-[#52575b] hover:text-[#212529] dark:border-slate-600 dark:text-slate-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Equations
                  </button>
                </div>

                {/* Clickable variable chips */}
                <div className="flex flex-wrap gap-1.5">
                  {COMBAT_FORMULA_VARIABLES.map((v) => (
                    <button
                      key={v.name}
                      type="button"
                      onClick={() => insertFormulaVar(v.name)}
                      title={v.desc}
                      className="rounded-lg border border-[#8c7042]/30 bg-[#8c7042]/10 px-2 py-1 font-mono text-[11px] font-semibold text-[#7b6137] hover:bg-[#8c7042]/20 dark:border-[#c99f57]/35 dark:bg-[#c99f57]/15 dark:text-[#e8c47a]"
                    >
                      {v.name}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#232629] dark:text-slate-200 mb-1">
                      Attack Power Equation
                    </label>
                    <textarea
                      rows={3}
                      onFocus={() => setActiveFormulaField('attack')}
                      value={rulebook.customAttackFormula || DEFAULT_ATTACK_FORMULA}
                      onChange={(e) =>
                        onChangeRulebook({
                          ...rulebook,
                          combatAlgorithm: 'custom_formula',
                          customAttackFormula: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-[#2c2f33]/18 bg-[#faf7f0] p-2.5 font-mono text-xs text-[#212529] focus:border-[#8c7042] focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="mt-1.5 text-[11px]">
                      {attackFormulaEval.valid ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                          <Check className="h-3.5 w-3.5" />
                          Valid · Sample 12k Mech Attack Power ={' '}
                          <strong>{attackFormulaEval.sampleResult}</strong>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {attackFormulaEval.error}
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#232629] dark:text-slate-200 mb-1">
                      Defense Power Equation
                    </label>
                    <textarea
                      rows={3}
                      onFocus={() => setActiveFormulaField('defense')}
                      value={rulebook.customDefenseFormula || DEFAULT_DEFENSE_FORMULA}
                      onChange={(e) =>
                        onChangeRulebook({
                          ...rulebook,
                          combatAlgorithm: 'custom_formula',
                          customDefenseFormula: e.target.value,
                        })
                      }
                      className="w-full rounded-xl border border-[#2c2f33]/18 bg-[#faf7f0] p-2.5 font-mono text-xs text-[#212529] focus:border-[#8c7042] focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="mt-1.5 text-[11px]">
                      {defenseFormulaEval.valid ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                          <Check className="h-3.5 w-3.5" />
                          Valid · Sample 10k Fortified Inf Defense ={' '}
                          <strong>{defenseFormulaEval.sampleResult}</strong>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {defenseFormulaEval.error}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {attackFormulaEval.valid && defenseFormulaEval.valid && (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
                    <span>
                      Sandbox Preview (12k Mech w/ Arty Support vs. 10k Fortified Mountain Infantry)
                    </span>
                    <span className="font-mono font-bold">
                      Odds:{' '}
                      {(
                        (attackFormulaEval.sampleResult || 0) /
                        Math.max(0.1, defenseFormulaEval.sampleResult || 1)
                      ).toFixed(2)}
                      :1
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: VISUAL NO-CODE IF-THEN CUSTOM RULES */}
          {tab === 'rules' && (
            <div className="space-y-5">
              {/* Active Rules List */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b]">
                  Installed Relational Rules ({(rulebook.customRules || []).length})
                </h3>
                {(rulebook.customRules || []).length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#2c2f33]/20 p-6 text-center text-xs text-[#64686c] dark:border-slate-700 dark:text-slate-400">
                    No custom rules yet — build your first IF-THEN rule below!
                  </div>
                ) : (
                  (rulebook.customRules || []).map((r) => (
                    <div
                      key={r.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 ${
                        r.enabled
                          ? 'border-[#2c2f33]/14 bg-white/80 dark:border-slate-700/60 dark:bg-[#17212e]'
                          : 'border-[#2c2f33]/10 bg-[#f2ede2]/50 opacity-65 dark:border-slate-800 dark:bg-[#121923]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="checkbox"
                            checked={r.enabled}
                            onChange={() =>
                              onChangeRulebook({
                                ...rulebook,
                                customRules: (rulebook.customRules || []).map((x) =>
                                  x.id === r.id ? { ...x, enabled: !x.enabled } : x
                                ),
                              })
                            }
                            className="h-3.5 w-3.5 accent-[#8c7042]"
                          />
                          <span className="text-xs font-semibold text-[#212529] dark:text-slate-100">
                            {r.name}
                          </span>
                          <span className="rounded-full bg-[#2f5b69]/12 px-2 py-0.5 text-[10px] font-semibold text-[#244c59] dark:bg-sky-500/15 dark:text-sky-300">
                            WHEN: {RULE_HOOK_META[r.hook]?.label || r.hook}
                          </span>
                          <span className="rounded-full bg-[#8c7042]/14 px-2 py-0.5 font-mono text-[10px] font-bold text-[#7b6137] dark:bg-[#c99f57]/20 dark:text-[#e8c47a]">
                            THEN: {EFFECT_KIND_META[r.effectKind].label} {r.effectValue}
                            {EFFECT_KIND_META[r.effectKind].unit}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#52575b] dark:text-slate-300">
                          <strong>IF:</strong> {describePredicatePlain(r.condition)}
                          {r.description ? ` — ${r.description}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeRulebook({
                            ...rulebook,
                            customRules: (rulebook.customRules || []).filter((x) => x.id !== r.id),
                          })
                        }
                        className="rounded-xl p-1.5 text-[#64686c] hover:bg-rose-500/15 hover:text-rose-700 dark:text-slate-400 dark:hover:text-rose-300"
                        title="Delete Rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* No-Code Visual Rule Builder */}
              <div className="rounded-2xl border border-[#8c7042]/35 bg-[#faf7f0] p-4 dark:border-[#c99f57]/35 dark:bg-[#16202c] space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#7b6137] dark:text-[#e0b86b] flex items-center gap-1.5">
                  <Plus className="h-3.5 w-3.5" />
                  Add New IF-THEN Rule (Zero Code)
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                      Rule Name
                    </label>
                    <input
                      type="text"
                      value={ruleName}
                      onChange={(e) => setRuleName(e.target.value)}
                      placeholder="e.g. Forest Ambush Bonus"
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-white/90 px-3 py-1.5 text-xs text-[#232629] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                      WHEN (Hook)
                    </label>
                    <select
                      value={ruleHook}
                      onChange={(e) => setRuleHook(e.target.value as RuleHook)}
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-white/90 px-3 py-1.5 text-xs text-[#232629] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {(Object.keys(RULE_HOOK_META) as RuleHook[]).map((hk) => (
                        <option key={hk} value={hk}>
                          {RULE_HOOK_META[hk].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* IF Condition Row */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-[#2c2f33]/10 bg-white/70 p-3 dark:border-slate-700/60 dark:bg-[#111821]">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                      IF Condition Type
                    </label>
                    <select
                      value={condKind}
                      onChange={(e) => setCondKind(e.target.value as SimpleConditionKind)}
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 text-xs text-[#232629] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="terrain_is">Terrain Ground Cover is…</option>
                      <option value="season_is">Season is…</option>
                      <option value="unit_supplied">Unit Supply State is…</option>
                      <option value="has_tech">Faction has Tech ID…</option>
                      <option value="controls_node_category">Controls Map Facilities…</option>
                      <option value="year_range">Year is at least…</option>
                      <option value="world_var">World Variable equals…</option>
                    </select>
                  </div>

                  <div className="md:col-span-2 flex flex-wrap items-end gap-2">
                    {condKind === 'terrain_is' && (
                      <div className="flex-1 min-w-[160px]">
                        <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                          Ground Cover
                        </label>
                        <select
                          value={condTerrain}
                          onChange={(e) => setCondTerrain(e.target.value as TerrainGroundKind)}
                          className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {TERRAIN_KIND_LIST.map((g) => (
                            <option key={g} value={g}>
                              {TERRAIN_GROUND_META[g].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {condKind === 'season_is' && (
                      <div className="flex-1 min-w-[160px]">
                        <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                          Season
                        </label>
                        <select
                          value={condSeason}
                          onChange={(e) => setCondSeason(e.target.value)}
                          className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="spring">Spring</option>
                          <option value="summer">Summer</option>
                          <option value="autumn">Autumn</option>
                          <option value="winter">Winter</option>
                        </select>
                      </div>
                    )}
                    {condKind === 'unit_supplied' && (
                      <div className="flex-1 min-w-[160px]">
                        <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                          Supply Status
                        </label>
                        <select
                          value={condSupplied ? 'yes' : 'no'}
                          onChange={(e) => setCondSupplied(e.target.value === 'yes')}
                          className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="no">Cut Off / Unsupplied</option>
                          <option value="yes">Cleanly Supplied</option>
                        </select>
                      </div>
                    )}
                    {condKind === 'has_tech' && (
                      <div className="flex-1 min-w-[160px]">
                        <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                          Tech ID
                        </label>
                        <input
                          type="text"
                          value={condTechId}
                          onChange={(e) => setCondTechId(e.target.value)}
                          placeholder="e.g. sig-radar or arm-spearhead"
                          className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}
                    {condKind === 'year_range' && (
                      <div className="flex-1 min-w-[160px]">
                        <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                          Minimum Year
                        </label>
                        <input
                          type="number"
                          value={condYear}
                          onChange={(e) => setCondYear(Number(e.target.value))}
                          className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}
                    {condKind === 'controls_node_category' && (
                      <>
                        <div className="flex-1 min-w-[120px]">
                          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                            Facility Category
                          </label>
                          <select
                            value={condNodeCat}
                            onChange={(e) => setCondNodeCat(e.target.value as NodeCategory)}
                            className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="fort">Fort</option>
                            <option value="base">Naval Base</option>
                            <option value="airfield">Airfield</option>
                            <option value="industry">Industry</option>
                            <option value="oil">Oil / Refinery</option>
                            <option value="depot">Depot</option>
                          </select>
                        </div>
                        <div className="w-24">
                          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                            Min Count
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={condNodeMin}
                            onChange={(e) => setCondNodeMin(Number(e.target.value))}
                            className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </>
                    )}
                    {condKind === 'world_var' && (
                      <>
                        <div className="flex-1 min-w-[120px]">
                          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                            Variable Key
                          </label>
                          <input
                            type="text"
                            value={condVarKey}
                            onChange={(e) => setCondVarKey(e.target.value)}
                            className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div className="w-28">
                          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                            Value
                          </label>
                          <input
                            type="text"
                            value={condVarVal}
                            onChange={(e) => setCondVarVal(e.target.value)}
                            className="w-full rounded-xl border border-[#2c2f33]/16 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* THEN Effect Row */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                      THEN Effect
                    </label>
                    <select
                      value={effectKind}
                      onChange={(e) =>
                        setEffectKind(e.target.value as CustomRuleCard['effectKind'])
                      }
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-white/90 px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {(Object.keys(EFFECT_KIND_META) as CustomRuleCard['effectKind'][]).map(
                        (ek) => (
                          <option key={ek} value={ek}>
                            {EFFECT_KIND_META[ek].label}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                      Effect Value ({EFFECT_KIND_META[effectKind].unit || 'n/a'})
                    </label>
                    <input
                      type="number"
                      step={effectKind === 'mul' || effectKind === 'add' ? 0.05 : 1}
                      value={effectValue}
                      onChange={(e) => setEffectValue(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-white/90 px-2.5 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#5e6266] dark:text-slate-400 mb-1">
                      Optional Log Note
                    </label>
                    <input
                      type="text"
                      value={ruleLogMsg}
                      onChange={(e) => setRuleLogMsg(e.target.value)}
                      placeholder="Chronicle message when triggered…"
                      className="w-full rounded-xl border border-[#2c2f33]/16 bg-white/90 px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <input
                    type="text"
                    value={ruleDesc}
                    onChange={(e) => setRuleDesc(e.target.value)}
                    placeholder="Short human explanation (optional)…"
                    className="w-2/3 rounded-xl border border-[#2c2f33]/16 bg-white/90 px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleCreateCustomRule}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-4 py-2 text-xs font-semibold text-[#faf7f0] hover:bg-[#3d4146] dark:bg-[#c99f57] dark:text-[#141210] dark:hover:bg-[#ddb874]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Custom Rule
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
