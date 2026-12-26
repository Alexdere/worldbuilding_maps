import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  CheckCircle2,
  Compass,
  Cpu,
  Crosshair,
  Droplets,
  Factory,
  Flame,
  Fuel,
  Gauge,
  Hammer,
  LayoutGrid,
  MapPin,
  Mountain,
  Package,
  Plus,
  Search,
  Shield,
  Sparkles,
  Table2,
  Warehouse,
  Wheat,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import { analyzeSupplyNetwork } from '../../engine/graph';
import { RESOURCE_PROVINCES } from '../../engine/mapRenderer';
import {
  computeFactionModifiers,
  getTechNode,
  resolvePrimaryPowerForFaction,
  STRATEGIC_BUILD_CATALOG,
} from '../../engine/strategy';
import { haversineKm } from '../../utils/geo';
import type {
  AgeEra,
  FactionId,
  LonLat,
  MapNode,
  NodeCategory,
  SelectionTarget,
  StrategicBuildKind,
  StrategicBuildOrder,
} from '../../types/world';

interface IndustryStudioProps {
  age: AgeEra;
  onFocusOnMap: (lon: number, lat: number, zoom: number, sel?: SelectionTarget) => void;
  onOpenResourceMapView: () => void;
  onUpdateNode: (id: string, patch: Partial<MapNode>) => void;
  onOpenPowersTech?: () => void;
  onAddBuildOrder?: (order: Omit<StrategicBuildOrder, 'id' | 'createdAt'>) => void;
  onQuickPlaceNode?: (node: Omit<MapNode, 'id'>) => void;
}

type PrimaryMode = 'board' | 'ledger';
type EconomyStance = 'peacetime' | 'rearmament' | 'total_war';
type StageNodeId =
  | 'ext_oil'
  | 'ext_ore'
  | 'ext_agri'
  | 'ref_fuel'
  | 'ref_steel'
  | 'ref_arms'
  | 'out_fuel'
  | 'out_arms'
  | 'out_supply';

type FacilityBlueprintId =
  | 'refinery'
  | 'steelworks'
  | 'arsenal'
  | 'depot'
  | 'powerplant'
  | 'dockyard';

type SectorId =
  | 'all'
  | 'oil'
  | 'steel'
  | 'power'
  | 'ore'
  | 'chem'
  | 'arms'
  | 'food'
  | 'materials'
  | 'depot';

type LedgerSubView = 'sites' | 'basins' | 'balance';

type FlowHealth = 'surplus' | 'tight' | 'bottleneck';

interface FacilityBlueprint {
  id: FacilityBlueprintId;
  title: string;
  shortTitle: string;
  buildKind: StrategicBuildKind;
  nodeCategory: NodeCategory;
  nodeSubtype: string;
  accentColor: string;
  impactBadges: string[];
  summary: string;
  baseOutput: number;
  radiusKm?: number;
  fixesStages: StageNodeId[];
  icon: React.ComponentType<{ className?: string }>;
}

const FACILITY_BLUEPRINTS: FacilityBlueprint[] = [
  {
    id: 'refinery',
    title: 'Oil Refinery & Cracking Plant',
    shortTitle: 'Oil Refinery',
    buildKind: 'oil',
    nodeCategory: 'oil',
    nodeSubtype: 'combine',
    accentColor: '#c47b27',
    impactBadges: ['+Fuel', '+Refined', '+14 Output'],
    summary: 'Distillation & synthetic fuel combine relieving theater fuel shortages.',
    baseOutput: 75,
    fixesStages: ['ext_oil', 'ref_fuel', 'out_fuel'],
    icon: Flame,
  },
  {
    id: 'steelworks',
    title: 'Heavy Steel & Foundry Works',
    shortTitle: 'Steel Works',
    buildKind: 'industry',
    nodeCategory: 'industry',
    nodeSubtype: 'iron',
    accentColor: '#5b7691',
    impactBadges: ['+Steel', '+Heavy Industry', '+18 Output'],
    summary: 'Blast furnaces and rolling mills feeding armor plates, rails, and hulls.',
    baseOutput: 85,
    fixesStages: ['ext_ore', 'ref_steel', 'out_arms'],
    icon: Factory,
  },
  {
    id: 'arsenal',
    title: 'Munitions & Ordnance Arsenal',
    shortTitle: 'Ordnance Arsenal',
    buildKind: 'industry',
    nodeCategory: 'industry',
    nodeSubtype: 'arms',
    accentColor: '#5f7350',
    impactBadges: ['+Arms', '+War Output', '+20 Munitions'],
    summary: 'Shell filling, gun barrels, and vehicle assembly supporting active fronts.',
    baseOutput: 90,
    fixesStages: ['ref_arms', 'out_arms'],
    icon: Shield,
  },
  {
    id: 'depot',
    title: 'Strategic Supply Depot',
    shortTitle: 'Supply Depot',
    buildKind: 'depot',
    nodeCategory: 'depot',
    nodeSubtype: 'depot',
    accentColor: '#3f7a66',
    impactBadges: ['+Logistics Capacity', '+220 km Reach'],
    summary: 'Forward marshalling yards, bunkers, and fuel dumps extending army supply.',
    baseOutput: 45,
    radiusKm: 220,
    fixesStages: ['ext_agri', 'out_supply'],
    icon: Warehouse,
  },
  {
    id: 'powerplant',
    title: 'Power & Grid Station',
    shortTitle: 'Power Station',
    buildKind: 'industry',
    nodeCategory: 'industry',
    nodeSubtype: 'pow',
    accentColor: '#2f7285',
    impactBadges: ['+Industrial Multiplier', '+Grid Load'],
    summary: 'Hydroelectric or coal-fired turbine station multiplying regional factory throughput.',
    baseOutput: 70,
    fixesStages: ['ref_steel', 'ref_fuel'],
    icon: Zap,
  },
  {
    id: 'dockyard',
    title: 'Naval Dockyard / Port Works',
    shortTitle: 'Naval Dockyard',
    buildKind: 'base',
    nodeCategory: 'base',
    nodeSubtype: 'yard',
    accentColor: '#385c8a',
    impactBadges: ['+Maritime Lift', '+Fleet Support', '+180 km Sea'],
    summary: 'Drydock cranes, slips, and deep-water piers expanding shipbuilding & sea supply.',
    baseOutput: 65,
    radiusKm: 180,
    fixesStages: ['ref_arms', 'out_supply', 'out_fuel'],
    icon: Anchor,
  },
];

const STANCE_PRESETS: Record<
  EconomyStance,
  {
    label: string;
    short: string;
    mobPct: number;
    steelArmsMul: number;
    fuelBurnMul: number;
    civilianStrain: number;
    tagline: string;
    badgeText: string;
  }
> = {
  peacetime: {
    label: 'Peacetime Growth',
    short: 'Peacetime',
    mobPct: 35,
    steelArmsMul: 0.78,
    fuelBurnMul: 0.65,
    civilianStrain: 14,
    tagline: 'Low fuel burn · High civic stability · Surplus stockpiling',
    badgeText: '-35% Fuel Burn',
  },
  rearmament: {
    label: 'Balanced Rearmament',
    short: 'Rearmament',
    mobPct: 65,
    steelArmsMul: 1.0,
    fuelBurnMul: 1.0,
    civilianStrain: 38,
    tagline: 'Steady arms conversion · Sustainable refinery load',
    badgeText: 'Balanced Baseline',
  },
  total_war: {
    label: 'Total War Mobilization',
    short: 'Total War',
    mobPct: 100,
    steelArmsMul: 1.35,
    fuelBurnMul: 1.55,
    civilianStrain: 78,
    tagline: 'Factories at max shift · High fuel burn & civilian strain',
    badgeText: '+35% Arms · +55% Fuel Burn',
  },
};

const SECTOR_META: Record<Exclude<SectorId, 'all'>, { label: string; color: string }> = {
  oil: { label: 'Oil & Fuel', color: '#c48f3d' },
  steel: { label: 'Iron & Steel', color: '#6b7e92' },
  power: { label: 'Coal & Power', color: '#4d7c8a' },
  ore: { label: 'Copper & Bauxite', color: '#b06d54' },
  chem: { label: 'Chemicals', color: '#7a6594' },
  arms: { label: 'Arms & Yards', color: '#5f6b56' },
  food: { label: 'Grain, Fish & Salt', color: '#7d8e52' },
  materials: { label: 'Timber & Cement', color: '#8c7042' },
  depot: { label: 'Depots & Stores', color: '#52606e' },
};

function classifySector(n: MapNode): Exclude<SectorId, 'all'> | null {
  if (n.category === 'oil') return 'oil';
  if (n.category === 'depot') return 'depot';
  if (n.category === 'mine') return 'ore';
  if (n.category === 'base' && (n.subtype === 'yard' || n.subtype === 'yards')) return 'arms';
  if (n.category !== 'industry' && n.subtype !== 'ind' && n.subtype !== 'depot') return null;
  const s = (n.subtype || '').toLowerCase();
  if (s === 'oil' || s === 'fuel' || s === 'ref' || s === 'combine' || s === 'inter') return 'oil';
  if (s === 'iron' || s === 'steel') return 'steel';
  if (s === 'coal' || s === 'pow' || s === 'power') return 'power';
  if (s === 'cu' || s === 'bx' || s === 'ore' || s === 'sul' || s === 'hg') return 'ore';
  if (s === 'chem') return 'chem';
  if (s === 'arms' || s === 'yard' || s === 'yards') return 'arms';
  if (s === 'grain' || s === 'fish' || s === 'salt') return 'food';
  if (s === 'wood' || s === 'cem') return 'materials';
  if (s === 'depot') return 'depot';
  return 'materials';
}

function stanceFromPct(pct: number): EconomyStance {
  if (pct <= 48) return 'peacetime';
  if (pct <= 82) return 'rearmament';
  return 'total_war';
}

function healthStatus(supply: number, demand: number): FlowHealth {
  if (demand <= 0) return supply > 0 ? 'surplus' : 'tight';
  const ratio = supply / demand;
  if (ratio >= 1.12) return 'surplus';
  if (ratio >= 0.88) return 'tight';
  return 'bottleneck';
}

function healthColors(h: FlowHealth): {
  stroke: string;
  strokeCls: string;
  fillCls: string;
  badgeCls: string;
  barCls: string;
  label: string;
} {
  if (h === 'surplus') {
    return {
      stroke: '#2e8b61',
      strokeCls: 'stroke-[#2b875e] dark:stroke-[#54d69c]',
      fillCls: 'fill-[#2b875e] dark:fill-[#54d69c]',
      badgeCls:
        'bg-[#e1f3ea] text-[#1e6343] border-[#2e8b61]/30 dark:bg-[#143025] dark:text-[#78e0ae] dark:border-[#4fd19b]/35',
      barCls: 'bg-[#2e8b61] dark:bg-[#58d29a]',
      label: 'Surplus',
    };
  }
  if (h === 'tight') {
    return {
      stroke: '#c98225',
      strokeCls: 'stroke-[#c98225] dark:stroke-[#f3be62]',
      fillCls: 'fill-[#c98225] dark:fill-[#f3be62]',
      badgeCls:
        'bg-[#fbf1df] text-[#8a530d] border-[#c98225]/35 dark:bg-[#2c2214] dark:text-[#f6c56e] dark:border-[#f0bc68]/35',
      barCls: 'bg-[#c98225] dark:bg-[#f0bc68]',
      label: 'Tight',
    };
  }
  return {
    stroke: '#c23f33',
    strokeCls: 'stroke-[#c23f33] dark:stroke-[#f57a6f]',
    fillCls: 'fill-[#c23f33] dark:fill-[#f57a6f]',
    badgeCls:
      'bg-[#fce8e6] text-[#9b2b21] border-[#c23f33]/35 dark:bg-[#311819] dark:text-[#ff9990] dark:border-[#f27c72]/40',
    barCls: 'bg-[#c23f33] dark:bg-[#f27c72]',
    label: 'Bottleneck',
  };
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/18 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#1f2226] placeholder:text-[#787e85] focus:border-[#8c7042] focus:outline-none dark:border-[#b8cde4]/18 dark:bg-[#141c26] dark:text-[#e6edf5] dark:placeholder:text-[#738499] dark:focus:border-[#c9b07d]';

export const IndustryStudio: React.FC<IndustryStudioProps> = ({
  age,
  onFocusOnMap,
  onOpenResourceMapView,
  onUpdateNode,
  onOpenPowersTech,
  onAddBuildOrder,
  onQuickPlaceNode,
}) => {
  const [primaryMode, setPrimaryMode] = useState<PrimaryMode>('board');
  const [ledgerView, setLedgerView] = useState<LedgerSubView>('sites');
  const [sectorFilter, setSectorFilter] = useState<SectorId>('all');
  const [factionFilter, setFactionFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [mobilizationPct, setMobilizationPct] = useState<number>(65);

  // Interactive Board state
  const [selectedStage, setSelectedStage] = useState<StageNodeId | null>(null);
  const [highlightedBlueprint, setHighlightedBlueprint] = useState<FacilityBlueprintId | null>(null);
  const [anchorCityId, setAnchorCityId] = useState<string>('');
  const [commissionFaction, setCommissionFaction] = useState<FactionId>('compact');
  const [customFacilityName, setCustomFacilityName] = useState<string>('');
  const [localQueuedOrders, setLocalQueuedOrders] = useState<StrategicBuildOrder[]>([]);
  const [localPlacedCount, setLocalPlacedCount] = useState<number>(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const buildDeskRef = useRef<HTMLDivElement | null>(null);

  const flashToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3800);
  }, []);

  const activeStance = stanceFromPct(mobilizationPct);

  // Smoothly interpolate steel/arms surge, fuel burn multiplier, and civilian strain from mobilizationPct
  const stanceCurve = useMemo(() => {
    const t = Math.max(0, Math.min(1, (mobilizationPct - 25) / 75));
    // At 35% -> ~0.78 arms, ~0.65 fuel; at 65% -> ~1.0 arms, ~1.0 fuel; at 100% -> 1.35 arms, 1.55 fuel
    const steelArmsMul = Number((0.72 + t * 0.63).toFixed(2));
    const fuelBurnMul = Number((0.55 + t * t * 1.0).toFixed(2));
    const civilianStrain = Math.round(8 + t * t * 74);
    const preset = STANCE_PRESETS[activeStance];
    return { steelArmsMul, fuelBurnMul, civilianStrain, preset };
  }, [mobilizationPct, activeStance]);

  // Spatial faction attribution helper (for industry/oil nodes lacking explicit faction in seedWorld)
  const powerAnchors = useMemo(
    () =>
      (age.powers || [])
        .filter((p) => Array.isArray(p.p) && p.p.length === 2 && p.side && p.side !== 'plan')
        .map((p) => ({ side: p.side, coord: p.p as LonLat, power: p })),
    [age.powers]
  );

  const inferNodeFaction = useCallback(
    (n: MapNode): string => {
      if (n.faction) return n.faction;
      let bestSide = 'other';
      let bestDist = Infinity;
      const nc: LonLat = [n.lon, n.lat];
      for (const pa of powerAnchors) {
        const d = haversineKm(nc, pa.coord);
        if (d < bestDist && d < 650) {
          bestDist = d;
          bestSide = pa.side;
        }
      }
      return bestSide;
    },
    [powerAnchors]
  );

  const sites = useMemo(() => {
    return age.nodes
      .map((n) => {
        const sector = classifySector(n);
        if (!sector) return null;
        return { node: n, sector, effFaction: inferNodeFaction(n) };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.node.name.localeCompare(b.node.name));
  }, [age.nodes, inferNodeFaction]);

  const sectorCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of sites) map[s.sector] = (map[s.sector] || 0) + 1;
    return map;
  }, [sites]);

  const factionsPresent = useMemo(() => {
    const s = new Set<string>();
    for (const p of age.powers || []) {
      if (p.side && p.side !== 'plan') s.add(p.side);
    }
    for (const item of sites) if (item.node.faction) s.add(item.node.faction);
    return Array.from(s).sort();
  }, [age.powers, sites]);

  const strategyFactions = useMemo(() => {
    const s = new Set<string>(factionsPresent);
    for (const p of age.powers || []) {
      if (p.side && p.side !== 'plan') s.add(p.side);
    }
    return Array.from(s).sort();
  }, [factionsPresent, age.powers]);

  const factionTechCards = useMemo(() => {
    return strategyFactions.map((fac) => {
      const mods = computeFactionModifiers(age, fac as FactionId);
      const power = resolvePrimaryPowerForFaction(age.powers || [], fac as FactionId);
      const enginesLvl = Number(power?.tech?.engines ?? 5);
      const chemLvl = Number(power?.tech?.chemistry ?? 5);
      const indTechLabels = mods.unlockedIds
        .map((id) => getTechNode(id))
        .filter((n): n is NonNullable<typeof n> => Boolean(n && n.modifiers.industryOutputBonus))
        .map((n) => n.short);
      return {
        id: fac,
        label: FACTION_LABELS[fac] || fac,
        color: FACTION_COLORS[fac] || '#6b5c42',
        mods,
        enginesLvl,
        chemLvl,
        indTechLabels,
      };
    });
  }, [strategyFactions, age]);

  // Combined Build Queue (world strategy queue + local sandbox fallback queue)
  const buildQueueSummary = useMemo(() => {
    const worldQueue = age.strategy?.buildQueue || [];
    const merged = [...localQueuedOrders, ...worldQueue];
    const active = merged.filter((b) => b.status === 'building' || b.status === 'planned');
    const ready = merged.filter((b) => b.status === 'completed');
    const committed = merged.filter((b) => b.status === 'committed');
    return { total: merged.length, all: merged, active, ready, committed };
  }, [age.strategy?.buildQueue, localQueuedOrders]);

  // Supply network coverage from graph engine
  const supplyNet = useMemo(() => analyzeSupplyNetwork(age), [age]);

  // -------------------------------------------------------------------------
  // 3-STAGE PRODUCTION CHAIN TELEMETRY (Reacts Live to Faction + Mobilization!)
  // -------------------------------------------------------------------------
  const chainModel = useMemo(() => {
    const inScope = (fac: string | undefined, coord?: LonLat): boolean => {
      if (factionFilter === 'all') return true;
      if (fac) return fac === factionFilter;
      if (coord) {
        let bestSide = 'other';
        let bestDist = Infinity;
        for (const pa of powerAnchors) {
          const d = haversineKm(coord, pa.coord);
          if (d < bestDist && d < 650) {
            bestDist = d;
            bestSide = pa.side;
          }
        }
        return bestSide === factionFilter;
      }
      return false;
    };

    const scopedSites = sites.filter((s) =>
      factionFilter === 'all' ? true : s.effFaction === factionFilter
    );
    const scopedAgriZones = age.zones.filter(
      (z) => z.category === 'agri' && inScope(z.side, z.center || z.pts?.[0])
    );
    const scopedUnits = age.units.filter((u) =>
      factionFilter === 'all' ? true : u.side === factionFilter
    );
    const scopedPowers = (age.powers || []).filter((p) =>
      factionFilter === 'all' ? p.side !== 'plan' : p.side === factionFilter
    );

    // Tech industry output multiplier
    const avgTechMul =
      factionFilter !== 'all'
        ? computeFactionModifiers(age, factionFilter as FactionId).industryOutputMul
        : factionTechCards.length > 0
          ? Number(
              (
                factionTechCards.reduce((s, c) => s + c.mods.industryOutputMul, 0) /
                factionTechCards.length
              ).toFixed(2)
            )
          : 1;

    // Power-level baseline stats (adds realistic geopolitical scale from POWDEF)
    const powerOilBase = scopedPowers.reduce((s, p) => s + (Number(p.oil) || 0), 0);
    const powerSteelBase = scopedPowers.reduce((s, p) => s + (Number(p.steel) || 0), 0);
    const powerOutBase = scopedPowers.reduce((s, p) => s + (Number(p.out) || 0), 0);

    // Stage 1: Extraction & Feedstocks
    const oilFields = scopedSites.filter(
      (s) =>
        s.sector === 'oil' &&
        s.node.subtype !== 'combine' &&
        s.node.subtype !== 'inter' &&
        s.node.subtype !== 'ref'
    );
    const oreMines = scopedSites.filter(
      (s) =>
        s.sector === 'ore' ||
        s.sector === 'materials' ||
        (s.sector === 'power' && s.node.subtype === 'coal') ||
        (s.sector === 'steel' && s.node.category === 'mine')
    );
    const foodSites = scopedSites.filter((s) => s.sector === 'food');

    const crudeOut = Math.round(oilFields.length * 22 + powerOilBase * 0.48);
    const oreOut = Math.round(oreMines.length * 14 + powerSteelBase * 7.5 + 16);
    const agriOut = Math.round(foodSites.length * 10 + scopedAgriZones.length * 20 + 24);

    // Stage 2: Refining, Power & Heavy Works
    const refineries = scopedSites.filter(
      (s) =>
        (s.sector === 'oil' &&
          (s.node.subtype === 'combine' || s.node.subtype === 'inter' || s.node.subtype === 'ref')) ||
        s.sector === 'chem'
    );
    const steelPowerSites = scopedSites.filter(
      (s) => s.sector === 'steel' || (s.sector === 'power' && s.node.subtype !== 'coal')
    );
    const arsenalSites = scopedSites.filter((s) => s.sector === 'arms');

    const refiningCapacity = Math.round(
      (refineries.length * 19 + powerOilBase * 0.34 + 14) * avgTechMul
    );
    const refinedOut = Math.round(Math.min(refiningCapacity, crudeOut * 1.15 + 18));

    const steelPowerOut = Math.round(
      (steelPowerSites.length * 14 + powerSteelBase * 8.5 + powerOutBase * 0.32 + 18) *
        avgTechMul *
        (0.82 + (stanceCurve.steelArmsMul - 0.72) * 0.65)
    );
    const armsOut = Math.round(
      (arsenalSites.length * 15 + powerOutBase * 0.45 + 14) *
        avgTechMul *
        stanceCurve.steelArmsMul
    );

    // Stage 3: War Output & Field Logistics Demand
    const mechAirNavalCount = scopedUnits.filter(
      (u) => u.type === 'mech' || u.type === 'air' || u.type === 'naval'
    ).length;
    const otherUnitsCount = Math.max(0, scopedUnits.length - mechAirNavalCount);

    const fuelDemand = Math.round(
      (mechAirNavalCount * 9.5 + otherUnitsCount * 2.4 + Math.max(8, steelPowerSites.length * 1.8)) *
        stanceCurve.fuelBurnMul
    );
    const armsDemand = Math.round(
      (scopedUnits.length * 5.2 + mechAirNavalCount * 3.8 + 18) *
        (0.7 + (mobilizationPct / 100) * 0.68)
    );

    const depotNodes = age.nodes.filter(
      (n) =>
        (n.category === 'depot' || n.category === 'base' || n.subtype === 'depot') &&
        inScope(n.faction, [n.lon, n.lat])
    );
    const suppliedUnitsInScope = scopedUnits.filter((u) => supplyNet.suppliedUnitIds.has(u.id)).length;
    const supplyCapacity = Math.round(depotNodes.length * 16 + suppliedUnitsInScope * 4 + 18);
    const supplyDemand = Math.round(
      (scopedUnits.length * 4.4 + 16) * (0.78 + (mobilizationPct / 100) * 0.45)
    );

    const fuelNet = refinedOut - fuelDemand;
    const armsNet = armsOut - armsDemand;
    const supplyNetVal = supplyCapacity - supplyDemand;

    // Health evaluation per stage & inter-stage flow ribbon
    const crudeToRefHealth = healthStatus(crudeOut, Math.max(1, refiningCapacity * 0.85));
    const oreToSteelHealth = healthStatus(oreOut, Math.max(1, steelPowerOut * 0.75));
    const agriHealth = healthStatus(agriOut, Math.max(1, supplyDemand * 0.85 + stanceCurve.civilianStrain));

    const refHealth = healthStatus(refinedOut, Math.max(1, fuelDemand));
    const steelHealth = healthStatus(steelPowerOut, Math.max(1, armsOut * 0.85));
    const armsHealth = healthStatus(armsOut, Math.max(1, armsDemand));

    const fuelOutHealth = healthStatus(refinedOut, Math.max(1, fuelDemand));
    const armsOutHealth = healthStatus(armsOut, Math.max(1, armsDemand));
    const logisticsHealth = healthStatus(supplyCapacity, Math.max(1, supplyDemand));

    const stageDetails: Record<
      StageNodeId,
      {
        id: StageNodeId;
        stageCol: 1 | 2 | 3;
        title: string;
        subtitle: string;
        primaryMetric: string;
        secondaryMetric: string;
        health: FlowHealth;
        ratioPct: number;
        netLabel: string;
        diagnosis: string;
        recommendedBlueprint: FacilityBlueprintId;
        sites: MapNode[];
      }
    > = {
      ext_oil: {
        id: 'ext_oil',
        stageCol: 1,
        title: 'Oil Wells & Crude',
        subtitle: `${oilFields.length} fields · ${Math.round(powerOilBase)} strategic reserve`,
        primaryMetric: `${crudeOut} crude`,
        secondaryMetric: `Feeds ${refineries.length} refineries`,
        health: crudeToRefHealth,
        ratioPct: Math.min(100, Math.round((crudeOut / Math.max(1, refiningCapacity)) * 75)),
        netLabel: crudeToRefHealth === 'bottleneck' ? 'Crude Shortfall' : 'Wells Flowing',
        diagnosis:
          crudeToRefHealth === 'bottleneck'
            ? `Crude extraction (${crudeOut}) trails refinery demand (${refiningCapacity}). Commission a synthetic cracker or expand oil fields.`
            : `Crude extraction (${crudeOut}) steadily supplies regional distillation & petrochemical crackers.`,
        recommendedBlueprint: 'refinery',
        sites: oilFields.map((s) => s.node),
      },
      ext_ore: {
        id: 'ext_ore',
        stageCol: 1,
        title: 'Mines, Coal & Ore',
        subtitle: `${oreMines.length} mines & pits · ${powerSteelBase.toFixed(1)}Mt ore base`,
        primaryMetric: `${oreOut} feedstock`,
        secondaryMetric: `Feeds ${steelPowerSites.length} mills`,
        health: oreToSteelHealth,
        ratioPct: Math.min(100, Math.round((oreOut / Math.max(1, steelPowerOut)) * 78)),
        netLabel: oreToSteelHealth === 'bottleneck' ? 'Ore Tight' : 'Feedstock Ready',
        diagnosis:
          oreToSteelHealth === 'bottleneck'
            ? `Raw ore & coal input (${oreOut}) is straining heavy mill throughput (${steelPowerOut}). Add foundry efficiency or power stations.`
            : `Iron, coal, copper, and bauxite mines keep furnaces supplied with healthy reserves.`,
        recommendedBlueprint: 'steelworks',
        sites: oreMines.map((s) => s.node),
      },
      ext_agri: {
        id: 'ext_agri',
        stageCol: 1,
        title: 'Breadbaskets & Agri',
        subtitle: `${foodSites.length} sites · ${scopedAgriZones.length} agri basins`,
        primaryMetric: `${agriOut} rations`,
        secondaryMetric: `Civilian strain ${stanceCurve.civilianStrain}%`,
        health: agriHealth,
        ratioPct: Math.min(
          100,
          Math.round((agriOut / Math.max(1, supplyDemand + stanceCurve.civilianStrain)) * 85)
        ),
        netLabel:
          stanceCurve.civilianStrain >= 65
            ? 'Rationing Strain'
            : agriHealth === 'surplus'
              ? 'Granaries Full'
              : 'Steady Harvest',
        diagnosis:
          agriHealth === 'bottleneck'
            ? `High mobilization (${mobilizationPct}%) pushes civilian strain to ${stanceCurve.civilianStrain}%. Expand supply depots or dial back stance.`
            : `Agricultural basins and fisheries sustain urban centers and garrison rations cleanly.`,
        recommendedBlueprint: 'depot',
        sites: foodSites.map((s) => s.node),
      },
      ref_fuel: {
        id: 'ref_fuel',
        stageCol: 2,
        title: 'Refineries & Petrochem',
        subtitle: `${refineries.length} combines & chem works · ×${avgTechMul.toFixed(2)} tech`,
        primaryMetric: `${refinedOut} refined`,
        secondaryMetric: `Cap ${refiningCapacity} vs ${fuelDemand} burn`,
        health: refHealth,
        ratioPct: Math.min(100, Math.round((refinedOut / Math.max(1, fuelDemand)) * 65)),
        netLabel: fuelNet >= 0 ? `+${fuelNet} net` : `${fuelNet} deficit`,
        diagnosis:
          refHealth === 'bottleneck'
            ? `${stanceCurve.preset.label} pushes fuel burn to ${fuelDemand} vs ${refinedOut} refined output (${fuelNet} deficit). Build an Oil Refinery & Cracking Plant!`
            : `Refining and chemical combines convert crude cleanly at ×${avgTechMul.toFixed(2)} doctrine efficiency.`,
        recommendedBlueprint: 'refinery',
        sites: refineries.map((s) => s.node),
      },
      ref_steel: {
        id: 'ref_steel',
        stageCol: 2,
        title: 'Steel, Foundries & Power',
        subtitle: `${steelPowerSites.length} mills & grid stations · ×${avgTechMul.toFixed(2)} tech`,
        primaryMetric: `${steelPowerOut} steel`,
        secondaryMetric: `Drives ${arsenalSites.length} arsenals`,
        health: steelHealth,
        ratioPct: Math.min(100, Math.round((steelPowerOut / Math.max(1, armsOut)) * 70)),
        netLabel: steelHealth === 'surplus' ? 'Grid Surplus' : steelHealth === 'tight' ? 'Near Cap' : 'Power / Steel Cap',
        diagnosis:
          steelHealth === 'bottleneck'
            ? `Heavy steel & power grid (${steelPowerOut}) is bottlenecking arsenal surge (${armsOut}). Build Heavy Steel Works or a Power Station.`
            : `Smelters, cement works, and power grids hold steady throughput across the industrial heartland.`,
        recommendedBlueprint: 'steelworks',
        sites: steelPowerSites.map((s) => s.node),
      },
      ref_arms: {
        id: 'ref_arms',
        stageCol: 2,
        title: 'Arsenals & Naval Yards',
        subtitle: `${arsenalSites.length} arsenals/yards · ×${stanceCurve.steelArmsMul.toFixed(2)} stance`,
        primaryMetric: `${armsOut} war out`,
        secondaryMetric: `${Math.round((stanceCurve.steelArmsMul - 1) * 100) >= 0 ? '+' : ''}${Math.round((stanceCurve.steelArmsMul - 1) * 100)}% stance shift`,
        health: armsHealth,
        ratioPct: Math.min(100, Math.round((armsOut / Math.max(1, armsDemand)) * 68)),
        netLabel: armsNet >= 0 ? `+${armsNet} net` : `${armsNet} deficit`,
        diagnosis:
          armsHealth === 'bottleneck'
            ? `Ordnance & dockyard output (${armsOut}) lags army demand (${armsDemand}). Raise mobilization stance or commission a Munitions Arsenal.`
            : `Arsenals and shipyards meet active theater replacement schedules (${armsOut} vs ${armsDemand}).`,
        recommendedBlueprint: 'arsenal',
        sites: arsenalSites.map((s) => s.node),
      },
      out_fuel: {
        id: 'out_fuel',
        stageCol: 3,
        title: 'Fuel Reserves & Burn',
        subtitle: `${mechAirNavalCount} mech/air/naval · ${otherUnitsCount} inf units`,
        primaryMetric: `${fuelNet >= 0 ? '+' : ''}${fuelNet} net`,
        secondaryMetric: `${refinedOut} supply / ${fuelDemand} burn`,
        health: fuelOutHealth,
        ratioPct: Math.min(100, Math.round((refinedOut / Math.max(1, fuelDemand)) * 58)),
        netLabel: fuelNet >= 0 ? 'Reserves Growing' : 'Fuel Deficit!',
        diagnosis:
          fuelNet < 0
            ? `Active fleets, air wings, and mechanized columns burn ${fuelDemand} fuel under ${stanceCurve.preset.label} against ${refinedOut} refined supply. Build an Oil Refinery or ease mobilization.`
            : `Fuel depots enjoy a +${fuelNet} surplus margin for offensive operations.`,
        recommendedBlueprint: 'refinery',
        sites: refineries.map((s) => s.node),
      },
      out_arms: {
        id: 'out_arms',
        stageCol: 3,
        title: 'Munitions & War Output',
        subtitle: `${scopedUnits.length} field units · ${powerOutBase} base output`,
        primaryMetric: `${armsNet >= 0 ? '+' : ''}${armsNet} net`,
        secondaryMetric: `${armsOut} output / ${armsDemand} demand`,
        health: armsOutHealth,
        ratioPct: Math.min(100, Math.round((armsOut / Math.max(1, armsDemand)) * 58)),
        netLabel: armsNet >= 0 ? 'Stockpiling' : 'Shell Shortage!',
        diagnosis:
          armsNet < 0
            ? `Field armies require ${armsDemand} war materiel while factories produce ${armsOut}. Shift toward Rearmament/Total War or commission an Ordnance Arsenal.`
            : `Munitions & heavy replacements exceed field upkeep by +${armsNet}.`,
        recommendedBlueprint: 'arsenal',
        sites: arsenalSites.map((s) => s.node),
      },
      out_supply: {
        id: 'out_supply',
        stageCol: 3,
        title: 'Depots & Field Logistics',
        subtitle: `${depotNodes.length} depots/bases · ${suppliedUnitsInScope}/${scopedUnits.length} graph-linked`,
        primaryMetric: `${supplyNetVal >= 0 ? '+' : ''}${supplyNetVal} lift`,
        secondaryMetric: `Strain ${stanceCurve.civilianStrain}% · ${supplyCapacity}/${supplyDemand}`,
        health: logisticsHealth,
        ratioPct: Math.min(100, Math.round((supplyCapacity / Math.max(1, supplyDemand)) * 60)),
        netLabel: logisticsHealth === 'bottleneck' ? 'Depot Overload' : 'Supply Holding',
        diagnosis:
          logisticsHealth === 'bottleneck'
            ? `Forward depots & bases (${supplyCapacity}) are overloaded by theater demand (${supplyDemand}). Commission a Strategic Supply Depot or Naval Dockyard.`
            : `Depots and ports sustain theater lift cleanly (${depotNodes.length} active staging hubs).`,
        recommendedBlueprint: 'depot',
        sites: depotNodes,
      },
    };

    const bottlenecks = Object.values(stageDetails).filter((s) => s.health === 'bottleneck');
    const tightStages = Object.values(stageDetails).filter((s) => s.health === 'tight');
    const topPriorityStage =
      bottlenecks[0] || tightStages[0] || stageDetails.out_fuel;

    return {
      avgTechMul,
      crudeOut,
      refinedOut,
      fuelDemand,
      fuelNet,
      steelPowerOut,
      armsOut,
      armsDemand,
      armsNet,
      supplyCapacity,
      supplyDemand,
      supplyNetVal,
      stageDetails,
      bottlenecks,
      topPriorityStage,
      ribbons12: [
        { id: 'r12-oil', fromY: 56, toY: 56, health: crudeToRefHealth, weight: 6, targetStage: 'ref_fuel' as StageNodeId, label: 'Crude → Refining' },
        { id: 'r12-ore-st', fromY: 180, toY: 180, health: oreToSteelHealth, weight: 6, targetStage: 'ref_steel' as StageNodeId, label: 'Ore & Coal → Steel' },
        { id: 'r12-ore-ar', fromY: 192, toY: 298, health: steelHealth, weight: 3.5, targetStage: 'ref_arms' as StageNodeId, label: 'Alloys → Arsenals' },
        { id: 'r12-agri', fromY: 304, toY: 194, health: agriHealth, weight: 3.5, targetStage: 'ext_agri' as StageNodeId, label: 'Workforce & Rations' },
      ],
      ribbons23: [
        { id: 'r23-fuel', fromY: 56, toY: 56, health: fuelOutHealth, weight: 6.5, targetStage: 'out_fuel' as StageNodeId, label: 'Refined → Fuel Reserves' },
        { id: 'r23-st-ar', fromY: 174, toY: 180, health: steelHealth, weight: 5, targetStage: 'out_arms' as StageNodeId, label: 'Steel → Munitions' },
        { id: 'r23-ar-out', fromY: 298, toY: 192, health: armsOutHealth, weight: 6, targetStage: 'out_arms' as StageNodeId, label: 'Arsenals → Field Armies' },
        { id: 'r23-sup', fromY: 308, toY: 304, health: logisticsHealth, weight: 4.5, targetStage: 'out_supply' as StageNodeId, label: 'Yards → Depots & Lift' },
      ],
    };
  }, [age, sites, factionFilter, powerAnchors, factionTechCards, stanceCurve, mobilizationPct, supplyNet]);

  // Anchor cities/ports available in Commission Desk dropdown
  const anchorCities = useMemo(() => {
    const places = age.nodes
      .filter((n) => n.category === 'place' || n.category === 'base' || n.category === 'depot')
      .filter((n) => {
        if (factionFilter === 'all') return true;
        return inferNodeFaction(n) === factionFilter;
      })
      .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3) || a.name.localeCompare(b.name));
    return places.length > 0
      ? places.slice(0, 80)
      : age.nodes.slice(0, 40);
  }, [age.nodes, factionFilter, inferNodeFaction]);

  const activeAnchorCity =
    anchorCities.find((c) => c.id === anchorCityId) || anchorCities[0] || null;

  const effectiveCommissionFaction: FactionId = useMemo(() => {
    if (factionFilter !== 'all') return factionFilter as FactionId;
    if (commissionFaction) return commissionFaction;
    if (activeAnchorCity) return inferNodeFaction(activeAnchorCity) as FactionId;
    return 'compact';
  }, [factionFilter, commissionFaction, activeAnchorCity, inferNodeFaction]);

  // Clean small deterministic offset around anchor city so new sites don't stack on top of the city pin
  const computePlacementCoord = useCallback(
    (anchor: MapNode | null, blueprintIdx: number): LonLat => {
      const baseLon = anchor?.lon ?? 15.0;
      const baseLat = anchor?.lat ?? 42.5;
      const angle = ((blueprintIdx * 67 + localPlacedCount * 53) % 360) * (Math.PI / 180);
      const distDeg = 0.22;
      return [
        Number((baseLon + Math.cos(angle) * distDeg * 1.25).toFixed(3)),
        Number((baseLat + Math.sin(angle) * distDeg).toFixed(3)),
      ];
    },
    [localPlacedCount]
  );

  const handleQueueFacility = (bp: FacilityBlueprint, idx: number) => {
    const [lon, lat] = computePlacementCoord(activeAnchorCity, idx);
    const spec = STRATEGIC_BUILD_CATALOG[bp.buildKind];
    const title =
      customFacilityName.trim() ||
      (activeAnchorCity ? `${activeAnchorCity.name} ${bp.shortTitle}` : bp.title);

    const payload: Omit<StrategicBuildOrder, 'id' | 'createdAt'> = {
      faction: effectiveCommissionFaction,
      kind: bp.buildKind,
      title,
      targetLon: lon,
      targetLat: lat,
      costOut: spec.costOut,
      costSteel: spec.costSteel,
      costOil: spec.costOil,
      turnsRequired: spec.turnsRequired,
      turnsDone: 0,
      status: 'planned',
      notes: `Commissioned via Industry Board near ${activeAnchorCity?.name || 'theater anchor'} (${bp.impactBadges.join(', ')}).`,
    };

    if (onAddBuildOrder) {
      onAddBuildOrder(payload);
      flashToast(`Queued Strategic Build: "${title}" (${spec.turnsRequired}t)`);
    } else {
      // Graceful fallback so button works smoothly even before Wave 2 wires App.tsx callback
      setLocalQueuedOrders((prev) => [
        {
          ...payload,
          id: `local-bld-${Date.now()}-${idx}`,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      flashToast(
        `Staged "${title}" in Industry Queue (${spec.turnsRequired}t) — open Powers & Tech Queue to advance turns.`
      );
    }
    setLocalPlacedCount((c) => c + 1);
    setCustomFacilityName('');
  };

  const handleQuickPlaceFacility = (bp: FacilityBlueprint, idx: number) => {
    const [lon, lat] = computePlacementCoord(activeAnchorCity, idx);
    const name =
      customFacilityName.trim() ||
      (activeAnchorCity ? `${activeAnchorCity.name} ${bp.shortTitle}` : bp.title);

    const nodePayload: Omit<MapNode, 'id'> = {
      category: bp.nodeCategory,
      subtype: bp.nodeSubtype,
      name,
      faction: effectiveCommissionFaction,
      lon,
      lat,
      tier: 1,
      baseOutput: bp.baseOutput,
      radiusKm: bp.radiusKm,
      anchorYear: age.meta.year,
      localMod: 1,
      persistent: true,
      notes: `${bp.summary} (${bp.impactBadges.join(' · ')})`,
      reviewStatus: 'canon',
    };

    setLocalPlacedCount((c) => c + 1);
    setCustomFacilityName('');

    if (onQuickPlaceNode) {
      onQuickPlaceNode(nodePayload);
      flashToast(`Placed "${name}" directly onto the Atlas map!`);
      onFocusOnMap(lon, lat, 2.4);
    } else {
      flashToast(`Focused map near ${activeAnchorCity?.name || 'site'} for "${name}" placement.`);
      onFocusOnMap(lon, lat, 2.4);
    }
  };

  // Ledger filtering & faction balance (preserved 100%)
  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((s) => {
      if (sectorFilter !== 'all' && s.sector !== sectorFilter) return false;
      if (factionFilter !== 'all' && s.node.faction !== factionFilter && s.effFaction !== factionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.node.name.toLowerCase().includes(q) ||
        (s.node.notes || '').toLowerCase().includes(q) ||
        (s.node.subtype || '').toLowerCase().includes(q)
      );
    });
  }, [sites, sectorFilter, factionFilter, search]);

  const factionBalance = useMemo(() => {
    return factionsPresent
      .map((fac) => {
        const fSites = sites.filter((s) => s.effFaction === fac);
        const oil = fSites.filter((s) => s.sector === 'oil').length;
        const heavy = fSites.filter(
          (s) => s.sector === 'steel' || s.sector === 'arms' || s.sector === 'ore' || s.sector === 'chem'
        ).length;
        const power = fSites.filter((s) => s.sector === 'power').length;
        const depots = fSites.filter((s) => s.sector === 'depot').length;
        const food = fSites.filter((s) => s.sector === 'food').length;
        const powerStat = age.powers.find(
          (p) => p.id === fac || p.n.toLowerCase() === (FACTION_LABELS[fac] || fac).toLowerCase()
        );
        const mods = computeFactionModifiers(age, fac as FactionId);
        const baseIndex = heavy * 3 + oil * 4 + power * 2 + depots * 1.5 + food;
        const effectiveOut = Math.round(
          baseIndex * (mobilizationPct / 100) * mods.industryOutputMul * stanceCurve.steelArmsMul
        );
        const upkeepDemand = Math.round(
          age.units.filter((u) => u.side === fac).length * (0.8 + mobilizationPct / 100)
        );
        return {
          id: fac,
          label: FACTION_LABELS[fac] || fac,
          color: FACTION_COLORS[fac] || '#6b5c42',
          total: fSites.length,
          oil,
          heavy,
          power,
          depots,
          food,
          powerStat,
          industryOutputMul: mods.industryOutputMul,
          industrialSlots: mods.industrialSlots,
          effectiveOut,
          upkeepDemand,
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [factionsPresent, sites, age, mobilizationPct, stanceCurve.steelArmsMul]);

  const inspectedStage =
    (selectedStage ? chainModel.stageDetails[selectedStage] : chainModel.topPriorityStage) ||
    chainModel.stageDetails.out_fuel;

  const ribbonAnimSec = activeStance === 'total_war' ? '1.2s' : activeStance === 'rearmament' ? '2.1s' : '3.2s';

  const renderStageCard = (
    stageId: StageNodeId,
    Icon: React.ComponentType<{ className?: string }>,
    accentHex: string
  ) => {
    const info = chainModel.stageDetails[stageId];
    const hc = healthColors(info.health);
    const isSelected = inspectedStage.id === stageId;
    const isBottleneck = info.health === 'bottleneck';

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => setSelectedStage(stageId)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedStage(stageId);
          }
        }}
        className={`group flex h-[112px] cursor-pointer flex-col justify-between rounded-2xl border p-3 transition ${
          isSelected
            ? 'border-[#8c7042] bg-[#fffdf8] ring-2 ring-[#8c7042]/25 dark:border-[#d8be8a] dark:bg-[#1e2938] dark:ring-[#d8be8a]/25'
            : isBottleneck
              ? 'border-[#c23f33]/45 bg-[#fdf5f4] hover:border-[#c23f33]/75 dark:border-[#f27c72]/45 dark:bg-[#23181c] dark:hover:border-[#f27c72]/75'
              : 'border-[#2c2f33]/14 bg-[#faf7f0] hover:border-[#8c7042]/45 dark:border-[#b8cde4]/14 dark:bg-[#17202c] dark:hover:border-[#d8be8a]/40'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
              style={{ backgroundColor: accentHex }}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-[#1d2126] dark:text-[#eef3f8]">
                {info.title}
              </div>
              <div className="truncate text-[10px] text-[#5e656c] dark:text-[#93a6ba]">
                {info.subtitle}
              </div>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${hc.badgeCls} ${
              isBottleneck ? 'ind-alert-pulse' : ''
            }`}
          >
            {info.netLabel}
          </span>
        </div>

        {/* Live Gauge Bar + Metrics */}
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 font-mono text-[11px]">
            <span className="font-bold text-[#1d2126] dark:text-[#eef3f8]">{info.primaryMetric}</span>
            <span className="truncate text-[10px] text-[#60676e] dark:text-[#8fa3b8]">
              {info.secondaryMetric}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2c2f33]/12 dark:bg-[#b8cde4]/14">
            <div
              className={`h-full rounded-full transition-all duration-300 ${hc.barCls}`}
              style={{ width: `${Math.max(8, Math.min(100, info.ratioPct))}%` }}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#f3eee3] text-[#1f2226] dark:bg-[#0f151d] dark:text-[#e6edf5]">
      <style>{`
        @keyframes ind-ribbon-flow {
          from { stroke-dashoffset: 32; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes ind-alert-glow {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.62; }
        }
        .ind-ribbon-anim {
          animation-name: ind-ribbon-flow;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        .ind-alert-pulse {
          animation: ind-alert-glow 1.8s ease-in-out infinite;
        }
      `}</style>

      {/* Top Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#2c2f33]/12 bg-[#faf7f0] px-4 py-2.5 dark:border-[#b8cde4]/14 dark:bg-[#151c26]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#8c7042]/15 text-[#8c7042] dark:bg-[#d8be8a]/16 dark:text-[#e2c994]">
              <Factory className="h-4 w-4" />
            </span>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base font-semibold leading-tight text-[#1c2024] dark:text-[#eef3f8]">
                Industry &amp; Economy
              </h1>
              <span className="rounded-md bg-[#ece5d7] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5a5f66] dark:bg-[#222d3d] dark:text-[#9cb0c6]">
                Y{age.meta.year}
              </span>
            </div>
          </div>

          {/* Primary Segmented View Toggle: Play & Create Board vs Detailed Ledger */}
          <div className="inline-flex items-center rounded-xl border border-[#2c2f33]/14 bg-[#efe9db] p-0.5 dark:border-[#b8cde4]/16 dark:bg-[#0e141c]">
            <button
              type="button"
              onClick={() => setPrimaryMode('board')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                primaryMode === 'board'
                  ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-sm dark:bg-[#d8be8a] dark:text-[#12161d]'
                  : 'text-[#4c5157] hover:bg-[#2c2f33]/8 dark:text-[#a7b6c7] dark:hover:bg-[#b8cde4]/10'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Play &amp; Create Board
            </button>
            <button
              type="button"
              onClick={() => setPrimaryMode('ledger')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                primaryMode === 'ledger'
                  ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-sm dark:bg-[#d8be8a] dark:text-[#12161d]'
                  : 'text-[#4c5157] hover:bg-[#2c2f33]/8 dark:text-[#a7b6c7] dark:hover:bg-[#b8cde4]/10'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Detailed Ledger
            </button>
          </div>

          {primaryMode === 'ledger' && (
            <div className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-0.5 dark:border-[#b8cde4]/14 dark:bg-[#111822]">
              {(
                [
                  { id: 'sites', label: 'Sites & Works', count: sites.length },
                  { id: 'basins', label: 'Resource Basins', count: RESOURCE_PROVINCES.length },
                  { id: 'balance', label: 'Balance Preview', count: undefined },
                ] as const
              ).map((t) => {
                const active = ledgerView === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLedgerView(t.id)}
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? 'bg-[#8c7042] text-[#fbf9f4] dark:bg-[#c9b07d] dark:text-[#12161d]'
                        : 'text-[#4a4e53] hover:bg-[#2c2f33]/8 dark:text-[#9eb0c4] dark:hover:bg-[#b8cde4]/10'
                    }`}
                  >
                    <span>{t.label}</span>
                    {t.count !== undefined && (
                      <span className={`font-mono text-[10px] ${active ? 'opacity-85' : 'opacity-65'}`}>
                        {t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onOpenPowersTech && (
            <button
              type="button"
              onClick={onOpenPowersTech}
              className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-3 py-1.5 text-xs font-medium text-[#2c2f33] transition hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#1c2533] dark:text-[#dde6f0] dark:hover:bg-[#253142]"
            >
              <Hammer className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#d8be8a]" />
              Powers &amp; Tech Build Queue
              {buildQueueSummary.active.length + buildQueueSummary.ready.length > 0 && (
                <span className="rounded bg-[#8c7042]/18 px-1.5 py-0.2 font-mono text-[10px] font-bold text-[#755a2e] dark:bg-[#d8be8a]/22 dark:text-[#f0d9a3]">
                  {buildQueueSummary.active.length + buildQueueSummary.ready.length}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenResourceMapView}
            className="flex items-center gap-1.5 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-semibold text-[#fbf9f4] transition hover:opacity-90 dark:bg-[#c9b07d] dark:text-[#12161d]"
          >
            <Compass className="h-3.5 w-3.5" />
            Focus Resources on Map
          </button>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {toastMessage && (
        <div className="flex items-center justify-between gap-2 border-b border-[#2f7254]/25 bg-[#e6f3ec] px-4 py-1.5 text-xs font-medium text-[#1f593e] dark:border-[#5fd09d]/25 dark:bg-[#152d24] dark:text-[#86e3b6]">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {toastMessage}
          </span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ===================================================================
          MODE 1: PLAY & CREATE BOARD (Visual 3-Stage Economy & Commission Desk)
         =================================================================== */}
      {primaryMode === 'board' && (
        <div className="flex-1 overflow-y-auto px-4 py-3.5">
          <div className="mx-auto max-w-7xl space-y-4">
            {/* TOP CONTROL DECK: Faction Filter + Live "What-If" Economy Stance Dial */}
            <div className="grid gap-3 rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-3.5 lg:grid-cols-12 dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
              {/* Faction Selector Pills (5 cols) */}
              <div className="space-y-2 lg:col-span-5">
                <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[#5c6269] dark:text-[#96a9be]">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#d8be8a]" />
                    Theater / Power Focus
                  </span>
                  <span className="font-mono text-[#7c6135] dark:text-[#e2c994]">
                    Tech ×{chainModel.avgTechMul.toFixed(2)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFactionFilter('all')}
                    className={`rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                      factionFilter === 'all'
                        ? 'border-[#2c2f33] bg-[#2c2f33] text-[#fbf9f4] dark:border-[#d8be8a] dark:bg-[#d8be8a] dark:text-[#12161d]'
                        : 'border-[#2c2f33]/14 bg-[#f4efe4] text-[#454b52] hover:bg-[#e9e0ce] dark:border-[#b8cde4]/16 dark:bg-[#1b2533] dark:text-[#c2cfde] dark:hover:bg-[#253346]'
                    }`}
                  >
                    All Powers
                  </button>
                  {factionTechCards.map((card) => {
                    const active = factionFilter === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => {
                          setFactionFilter(active ? 'all' : card.id);
                          if (!active) setCommissionFaction(card.id as FactionId);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition ${
                          active
                            ? 'border-[#8c7042] bg-[#2c2f33] text-[#fbf9f4] dark:border-[#d8be8a] dark:bg-[#d8be8a] dark:text-[#12161d]'
                            : 'border-[#2c2f33]/14 bg-[#f4efe4] text-[#353b42] hover:bg-[#e9e0ce] dark:border-[#b8cde4]/16 dark:bg-[#1b2533] dark:text-[#cad7e5] dark:hover:bg-[#253346]'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: card.color }}
                        />
                        <span>{card.label}</span>
                        <span
                          className={`font-mono text-[10px] ${
                            active ? 'opacity-85' : 'text-[#6c552d] dark:text-[#d8be8a]'
                          }`}
                        >
                          ×{card.mods.industryOutputMul.toFixed(2)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live What-If Economy Stance & Mobilization Dial (7 cols) */}
              <div className="space-y-2 border-t border-[#2c2f33]/10 pt-3 lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0 dark:border-[#b8cde4]/12">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#5c6269] dark:text-[#96a9be]">
                    <Gauge className="h-3.5 w-3.5 text-[#c47b27] dark:text-[#f0bc68]" />
                    <span>&ldquo;What-If&rdquo; Economy Stance &amp; Mobilization Dial</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="rounded-md bg-[#ece5d7] px-1.5 py-0.5 font-semibold text-[#1d2126] dark:bg-[#243143] dark:text-[#eef3f8]">
                      Arms ×{stanceCurve.steelArmsMul.toFixed(2)}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-semibold ${
                        stanceCurve.fuelBurnMul > 1.25
                          ? 'bg-[#fce8e6] text-[#9b2b21] dark:bg-[#311819] dark:text-[#ff9990]'
                          : 'bg-[#e6f3ec] text-[#1e6343] dark:bg-[#143025] dark:text-[#78e0ae]'
                      }`}
                    >
                      Fuel Burn ×{stanceCurve.fuelBurnMul.toFixed(2)}
                    </span>
                    <span className="rounded-md bg-[#f6ecd9] px-1.5 py-0.5 font-semibold text-[#855211] dark:bg-[#2c2214] dark:text-[#f6c56e]">
                      Strain {stanceCurve.civilianStrain}%
                    </span>
                  </div>
                </div>

                {/* 3 Tactile Stance Pills */}
                <div className="grid grid-cols-3 gap-1.5">
                  {(['peacetime', 'rearmament', 'total_war'] as EconomyStance[]).map((st) => {
                    const meta = STANCE_PRESETS[st];
                    const active = activeStance === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setMobilizationPct(meta.mobPct)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition ${
                          active
                            ? st === 'total_war'
                              ? 'border-[#b83f33] bg-[#b83f33] text-white shadow-sm dark:border-[#e27268] dark:bg-[#e27268] dark:text-[#180d0d]'
                              : st === 'peacetime'
                                ? 'border-[#2f7254] bg-[#2f7254] text-white shadow-sm dark:border-[#62cf9d] dark:bg-[#62cf9d] dark:text-[#0d1c15]'
                                : 'border-[#8c7042] bg-[#8c7042] text-white shadow-sm dark:border-[#d8be8a] dark:bg-[#d8be8a] dark:text-[#12161d]'
                            : 'border-[#2c2f33]/14 bg-[#f4efe4] text-[#353b42] hover:bg-[#e9e0ce] dark:border-[#b8cde4]/15 dark:bg-[#1b2533] dark:text-[#c7d4e2] dark:hover:bg-[#243245]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs font-bold">
                          <span className="truncate">{meta.label}</span>
                          <span className="font-mono text-[10px] opacity-85">{meta.mobPct}%</span>
                        </div>
                        <div
                          className={`mt-0.5 truncate text-[10px] ${
                            active ? 'opacity-90' : 'text-[#62686f] dark:text-[#90a3b8]'
                          }`}
                        >
                          {meta.badgeText}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Smooth Fine-Tune Mobilization Slider */}
                <div className="flex items-center gap-3 pt-0.5">
                  <span className="text-[10.5px] font-medium text-[#5f666d] dark:text-[#96a9be]">
                    Fine-tune shift:
                  </span>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={5}
                    value={mobilizationPct}
                    onChange={(e) => setMobilizationPct(Number(e.target.value))}
                    className="brass-slider flex-1"
                  />
                  <span className="w-10 text-right font-mono text-xs font-bold text-[#1d2126] dark:text-[#eef3f8]">
                    {mobilizationPct}%
                  </span>
                </div>
              </div>
            </div>

            {/* ===============================================================
                VISUAL 3-STAGE ANIMATED PRODUCTION CHAIN DIAGRAM
               =============================================================== */}
            <div className="rounded-2xl border border-[#2c2f33]/14 bg-[#f7f2e8] p-4 dark:border-[#b8cde4]/14 dark:bg-[#131a24]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#8c7042] dark:text-[#d8be8a]" />
                  <h2 className="font-display text-sm font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                    Live Production Chain Flow
                  </h2>
                  <span className="text-[11px] text-[#60676e] dark:text-[#8fa3b8]">
                    Click any stage card or animated ribbon to inspect bottlenecks &amp; commission fixes
                  </span>
                </div>

                <div className="flex items-center gap-3 text-[10.5px] font-medium">
                  <span className="inline-flex items-center gap-1 text-[#1e6343] dark:text-[#78e0ae]">
                    <span className="h-2 w-2 rounded-full bg-[#2e8b61] dark:bg-[#58d29a]" />
                    Surplus
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#8a530d] dark:text-[#f6c56e]">
                    <span className="h-2 w-2 rounded-full bg-[#c98225] dark:bg-[#f0bc68]" />
                    Tight
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#9b2b21] dark:text-[#ff9990]">
                    <span className="h-2 w-2 rounded-full bg-[#c23f33] dark:bg-[#f27c72]" />
                    Bottleneck ({chainModel.bottlenecks.length})
                  </span>
                </div>
              </div>

              {/* 5-Track Desktop Chain Grid: Col1 | SVG Flow 1->2 | Col2 | SVG Flow 2->3 | Col3 */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)_72px_minmax(0,1fr)] lg:gap-0">
                {/* COLUMN 1: EXTRACTION & FEEDSTOCKS */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-[#62686f] dark:text-[#8ea1b7]">
                    <span>1 · Extraction &amp; Feedstocks</span>
                    <Droplets className="h-3.5 w-3.5 text-[#c47b27] dark:text-[#f0bc68]" />
                  </div>
                  <div className="space-y-3">
                    {renderStageCard('ext_oil', Flame, '#c47b27')}
                    {renderStageCard('ext_ore', Mountain, '#8c6548')}
                    {renderStageCard('ext_agri', Wheat, '#6d8a4b')}
                  </div>
                </div>

                {/* Narrow-screen directional flow hint 1->2 */}
                <div className="flex items-center justify-center gap-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#62686f] lg:hidden dark:text-[#8ea1b7]">
                  <span>↓ Feeds Refining &amp; Heavy Works ↓</span>
                </div>

                {/* ANIMATED SVG FLOW RIBBONS: STAGE 1 -> STAGE 2 */}
                <div className="hidden pt-[26px] lg:block">
                  <svg
                    viewBox="0 0 100 360"
                    preserveAspectRatio="none"
                    className="h-[360px] w-full overflow-visible"
                  >
                    {chainModel.ribbons12.map((rb) => {
                      const hc = healthColors(rb.health);
                      const isCritical = rb.health === 'bottleneck';
                      const d = `M 2,${rb.fromY} C 48,${rb.fromY} 52,${rb.toY} 98,${rb.toY}`;
                      return (
                        <g
                          key={rb.id}
                          onClick={() => setSelectedStage(rb.targetStage)}
                          className="cursor-pointer"
                        >
                          <title>{rb.label} — click to inspect</title>
                          <path d={d} fill="none" stroke="transparent" strokeWidth={18} />
                          <path
                            d={d}
                            fill="none"
                            strokeWidth={rb.weight + 2.5}
                            strokeOpacity={isCritical ? 0.36 : 0.22}
                            strokeLinecap="round"
                            className={`${hc.strokeCls} ${isCritical ? 'ind-alert-pulse' : ''}`}
                          />
                          <path
                            d={d}
                            fill="none"
                            strokeWidth={rb.weight * 0.65}
                            strokeDasharray="8 8"
                            strokeLinecap="round"
                            className={`ind-ribbon-anim ${hc.strokeCls}`}
                            style={{ animationDuration: ribbonAnimSec }}
                          />
                          <circle cx={2} cy={rb.fromY} r={3} className={hc.fillCls} />
                          <circle cx={98} cy={rb.toY} r={3} className={hc.fillCls} />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* COLUMN 2: REFINING, POWER & HEAVY WORKS */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-[#62686f] dark:text-[#8ea1b7]">
                    <span>2 · Refining, Power &amp; Heavy Works</span>
                    <Factory className="h-3.5 w-3.5 text-[#5b7691] dark:text-[#8bb2d6]" />
                  </div>
                  <div className="space-y-3">
                    {renderStageCard('ref_fuel', Fuel, '#b56e28')}
                    {renderStageCard('ref_steel', Zap, '#4d738a')}
                    {renderStageCard('ref_arms', Wrench, '#5b7050')}
                  </div>
                </div>

                {/* Narrow-screen directional flow hint 2->3 */}
                <div className="flex items-center justify-center gap-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#62686f] lg:hidden dark:text-[#8ea1b7]">
                  <span>↓ Feeds War Output &amp; Field Logistics ↓</span>
                </div>

                {/* ANIMATED SVG FLOW RIBBONS: STAGE 2 -> STAGE 3 */}
                <div className="hidden pt-[26px] lg:block">
                  <svg
                    viewBox="0 0 100 360"
                    preserveAspectRatio="none"
                    className="h-[360px] w-full overflow-visible"
                  >
                    {chainModel.ribbons23.map((rb) => {
                      const hc = healthColors(rb.health);
                      const isCritical = rb.health === 'bottleneck';
                      const d = `M 2,${rb.fromY} C 48,${rb.fromY} 52,${rb.toY} 98,${rb.toY}`;
                      return (
                        <g
                          key={rb.id}
                          onClick={() => setSelectedStage(rb.targetStage)}
                          className="cursor-pointer"
                        >
                          <title>{rb.label} — click to inspect</title>
                          <path d={d} fill="none" stroke="transparent" strokeWidth={18} />
                          <path
                            d={d}
                            fill="none"
                            strokeWidth={rb.weight + 2.5}
                            strokeOpacity={isCritical ? 0.38 : 0.22}
                            strokeLinecap="round"
                            className={`${hc.strokeCls} ${isCritical ? 'ind-alert-pulse' : ''}`}
                          />
                          <path
                            d={d}
                            fill="none"
                            strokeWidth={rb.weight * 0.65}
                            strokeDasharray="8 8"
                            strokeLinecap="round"
                            className={`ind-ribbon-anim ${hc.strokeCls}`}
                            style={{ animationDuration: ribbonAnimSec }}
                          />
                          <circle cx={2} cy={rb.fromY} r={3} className={hc.fillCls} />
                          <circle cx={98} cy={rb.toY} r={3} className={hc.fillCls} />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* COLUMN 3: WAR OUTPUT & FIELD LOGISTICS */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-[#62686f] dark:text-[#8ea1b7]">
                    <span>3 · War Output &amp; Field Logistics</span>
                    <Shield className="h-3.5 w-3.5 text-[#3c7a57] dark:text-[#6dd19e]" />
                  </div>
                  <div className="space-y-3">
                    {renderStageCard('out_fuel', Fuel, '#b56e28')}
                    {renderStageCard('out_arms', Shield, '#5f7350')}
                    {renderStageCard('out_supply', Warehouse, '#3f7a66')}
                  </div>
                </div>
              </div>

              {/* INLINE "INSPECT & FIX THIS BOTTLENECK" PANEL */}
              <div
                className={`mt-4 flex flex-wrap items-start justify-between gap-3 rounded-2xl border p-3.5 ${
                  inspectedStage.health === 'bottleneck'
                    ? 'border-[#c23f33]/35 bg-[#fdf2f0] dark:border-[#f27c72]/35 dark:bg-[#26171a]'
                    : inspectedStage.health === 'tight'
                      ? 'border-[#c98225]/35 bg-[#fbf5e8] dark:border-[#f0bc68]/30 dark:bg-[#231e15]'
                      : 'border-[#2e8b61]/30 bg-[#eef7f2] dark:border-[#4fd19b]/30 dark:bg-[#13251f]'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {inspectedStage.health === 'bottleneck' ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[#b8362a] dark:text-[#ff948a]" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#267350] dark:text-[#6dd6a4]" />
                    )}
                    <span className="text-xs font-bold text-[#1d2126] dark:text-[#eef3f8]">
                      Stage Diagnostic: {inspectedStage.title}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold ${healthColors(inspectedStage.health).badgeCls}`}
                    >
                      {healthColors(inspectedStage.health).label} · {inspectedStage.netLabel}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#3e444a] dark:text-[#c7d5e4]">
                    {inspectedStage.diagnosis}
                  </p>

                  {/* Clickable top existing sites in this stage */}
                  {inspectedStage.sites.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10.5px] font-semibold text-[#5d646b] dark:text-[#96a9be]">
                        Active sites ({inspectedStage.sites.length}):
                      </span>
                      {inspectedStage.sites.slice(0, 6).map((site) => (
                        <button
                          key={site.id}
                          type="button"
                          onClick={() =>
                            onFocusOnMap(site.lon, site.lat, 2.7, { kind: 'node', id: site.id })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/14 bg-[#faf7f0] px-2 py-0.5 text-[10.5px] font-medium text-[#22262b] hover:bg-[#ece4d4] dark:border-[#b8cde4]/18 dark:bg-[#18212d] dark:text-[#dce6f2] dark:hover:bg-[#233144]"
                        >
                          <MapPin className="h-2.5 w-2.5 text-[#8c7042] dark:text-[#d8be8a]" />
                          {site.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHighlightedBlueprint(inspectedStage.recommendedBlueprint);
                      buildDeskRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-2 text-xs font-semibold text-[#fbf9f4] shadow-xs transition hover:opacity-90 dark:bg-[#d8be8a] dark:text-[#12161d]"
                  >
                    <Hammer className="h-3.5 w-3.5" />
                    {inspectedStage.health === 'bottleneck' ? 'Fix This Bottleneck' : 'Expand This Stage'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[10px] text-[#60676e] dark:text-[#90a3b8]">
                    Suggests:{' '}
                    {
                      FACILITY_BLUEPRINTS.find((b) => b.id === inspectedStage.recommendedBlueprint)
                        ?.shortTitle
                    }
                  </span>
                </div>
              </div>
            </div>

            {/* ===============================================================
                VISUAL "COMMISSION NEW FACILITY" BUILD DESK (PLAY & CREATE!)
               =============================================================== */}
            <div
              ref={buildDeskRef}
              className="rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4 dark:border-[#b8cde4]/14 dark:bg-[#161e29]"
            >
              <div className="mb-3.5 flex flex-wrap items-end justify-between gap-3 border-b border-[#2c2f33]/10 pb-3 dark:border-[#b8cde4]/12">
                <div>
                  <div className="flex items-center gap-2">
                    <Hammer className="h-4 w-4 text-[#8c7042] dark:text-[#d8be8a]" />
                    <h2 className="font-display text-sm font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                      Commission New Industrial &amp; Logistics Facility
                    </h2>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#5c636a] dark:text-[#96a9be]">
                    Pick a target city anchor, then either queue a multi-turn Strategic Build or place the facility directly onto the map.
                  </p>
                </div>

                {/* Anchor City + Faction + Optional Name Picker */}
                <div className="grid w-full gap-2 sm:grid-cols-3 lg:w-auto lg:min-w-[540px]">
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                      Target City / Region Anchor
                    </label>
                    <select
                      value={activeAnchorCity?.id || ''}
                      onChange={(e) => setAnchorCityId(e.target.value)}
                      className={inputCls}
                    >
                      {anchorCities.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.lat.toFixed(1)}°, {c.lon.toFixed(1)}°)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                      Owner Faction
                    </label>
                    <select
                      value={effectiveCommissionFaction}
                      onChange={(e) => {
                        setCommissionFaction(e.target.value as FactionId);
                        if (factionFilter !== 'all') setFactionFilter(e.target.value);
                      }}
                      className={inputCls}
                    >
                      {factionsPresent.map((f) => (
                        <option key={f} value={f}>
                          {FACTION_LABELS[f] || f}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                      Custom Name (optional)
                    </label>
                    <input
                      value={customFacilityName}
                      onChange={(e) => setCustomFacilityName(e.target.value)}
                      placeholder={
                        activeAnchorCity ? `${activeAnchorCity.name} Works...` : 'Facility name...'
                      }
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              {/* 6 Tactile Strategy Build Cards */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {FACILITY_BLUEPRINTS.map((bp, idx) => {
                  const Icon = bp.icon;
                  const spec = STRATEGIC_BUILD_CATALOG[bp.buildKind];
                  const isHighlighted = highlightedBlueprint === bp.id;
                  const fixesActiveBottleneck = chainModel.bottlenecks.some((b) =>
                    bp.fixesStages.includes(b.id)
                  );

                  return (
                    <div
                      key={bp.id}
                      className={`flex flex-col justify-between rounded-2xl border p-3.5 transition ${
                        isHighlighted
                          ? 'border-[#8c7042] bg-[#fffdf8] ring-2 ring-[#8c7042]/30 dark:border-[#d8be8a] dark:bg-[#1f2b3a] dark:ring-[#d8be8a]/30'
                          : fixesActiveBottleneck
                            ? 'border-[#c98225]/45 bg-[#fcf8ef] dark:border-[#f0bc68]/40 dark:bg-[#1e232c]'
                            : 'border-[#2c2f33]/12 bg-[#f5f0e5] hover:border-[#8c7042]/45 dark:border-[#b8cde4]/14 dark:bg-[#1a2432] dark:hover:border-[#d8be8a]/40'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                              style={{ backgroundColor: bp.accentColor }}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <div>
                              <h3 className="text-xs font-bold leading-snug text-[#1c2024] dark:text-[#eef3f8]">
                                {bp.title}
                              </h3>
                              <div className="font-mono text-[10px] text-[#60676e] dark:text-[#91a4b8]">
                                {spec.turnsRequired} turns · {spec.costOut} Out · {spec.costSteel} Steel · {spec.costOil} Oil
                              </div>
                            </div>
                          </div>

                          {fixesActiveBottleneck && (
                            <span className="shrink-0 rounded-md bg-[#c23f33]/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#9c2a20] dark:bg-[#f27c72]/20 dark:text-[#ff9c94]">
                              Fixes Bottleneck
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] leading-relaxed text-[#525860] dark:text-[#9cb0c4]">
                          {bp.summary}
                        </p>

                        <div className="flex flex-wrap gap-1">
                          {bp.impactBadges.map((badge) => (
                            <span
                              key={badge}
                              className="rounded-md border border-[#2c2f33]/12 bg-[#faf7f0] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#31373d] dark:border-[#b8cde4]/16 dark:bg-[#131b25] dark:text-[#cbd8e6]"
                            >
                              {badge}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleQueueFacility(bp, idx)}
                          className="flex items-center justify-center gap-1 rounded-xl bg-[#8c7042] px-2.5 py-1.5 text-[11px] font-semibold text-[#fbf9f4] transition hover:opacity-90 dark:bg-[#d8be8a] dark:text-[#12161d]"
                        >
                          <Hammer className="h-3 w-3" />
                          Queue Build
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickPlaceFacility(bp, idx)}
                          className="flex items-center justify-center gap-1 rounded-xl border border-[#2c2f33]/18 bg-[#faf7f0] px-2.5 py-1.5 text-[11px] font-semibold text-[#1f2226] transition hover:bg-[#eae2d1] dark:border-[#b8cde4]/20 dark:bg-[#131b25] dark:text-[#e2eaf2] dark:hover:bg-[#233144]"
                        >
                          <Plus className="h-3 w-3" />
                          Place on Map
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Active Build Queue Strip */}
              {buildQueueSummary.total > 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#2c2f33]/10 pt-3 text-xs dark:border-[#b8cde4]/12">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                      <Hammer className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#d8be8a]" />
                      Build Queue:
                    </span>
                    <span className="font-mono text-[11px] text-[#5c636a] dark:text-[#96a9be]">
                      {buildQueueSummary.active.length} active · {buildQueueSummary.ready.length} ready ·{' '}
                      {buildQueueSummary.committed.length} built
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[...buildQueueSummary.ready, ...buildQueueSummary.active].slice(0, 5).map((order) => (
                        <button
                          key={order.id}
                          type="button"
                          onClick={() => onFocusOnMap(order.targetLon, order.targetLat, 2.4)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[10.5px] transition ${
                            order.status === 'completed'
                              ? 'border-[#2f7254]/35 bg-[#e6f3ec] text-[#1e5c3e] dark:border-[#5fd09d]/35 dark:bg-[#152d24] dark:text-[#86e3b6]'
                              : 'border-[#2c2f33]/14 bg-[#f4efe4] text-[#22262b] hover:bg-[#e8dfcd] dark:border-[#b8cde4]/16 dark:bg-[#1b2533] dark:text-[#dce6f2] dark:hover:bg-[#243245]'
                          }`}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[order.faction] || '#6b5c42' }}
                          />
                          <span className="max-w-[140px] truncate font-medium">{order.title}</span>
                          <span className="font-mono text-[9.5px] opacity-80">
                            {order.status === 'completed'
                              ? 'READY'
                              : `${order.turnsDone}/${order.turnsRequired}t`}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {onOpenPowersTech && (
                    <button
                      type="button"
                      onClick={onOpenPowersTech}
                      className="text-[11px] font-semibold text-[#2f5b69] hover:underline dark:text-[#7cc6da]"
                    >
                      Manage Queue →
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          MODE 2: DETAILED LEDGER (Sites / Basins / Faction Balance Preview)
         =================================================================== */}
      {primaryMode === 'ledger' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Faction Industrial & Tech Output Modifiers + Strategic Build Queue Banner */}
          {(factionTechCards.length > 0 || buildQueueSummary.total > 0) && (
            <div className="space-y-2 border-b border-[#2c2f33]/10 bg-[#f6efe2] px-5 py-2.5 dark:border-[#b8cde4]/12 dark:bg-[#131a23]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5e4a28] dark:text-[#d8be8a]">
                  <Cpu className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#d8be8a]" />
                  <span>Faction Industrial &amp; Tech Output Modifiers</span>
                  <span className="font-normal text-[#64696e] dark:text-[#8ea0b5]">
                    (Engines, Chemistry &amp; unlocked doctrines)
                  </span>
                </div>
                {onOpenPowersTech && (
                  <button
                    type="button"
                    onClick={onOpenPowersTech}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2f5b69] hover:underline dark:text-[#7cc6da]"
                  >
                    <span>Open Powers &amp; Tech Build Queue →</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {factionTechCards.map((card) => {
                  const pctDelta = Math.round((card.mods.industryOutputMul - 1) * 100);
                  const isSelected = factionFilter === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() =>
                        setFactionFilter((prev) => (prev === card.id ? 'all' : card.id))
                      }
                      title={`Engines ${card.enginesLvl} · Chemistry ${card.chemLvl} · ${card.mods.industrialSlots} build slot(s) · ${card.mods.unlockedIds.length} unlocked tech(s)`}
                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-1 text-[11px] transition-colors ${
                        isSelected
                          ? 'border-[#8c7042] bg-[#2c2f33] text-[#f6f3ec] dark:border-[#d8be8a] dark:bg-[#d8be8a] dark:text-[#12161d]'
                          : 'border-[#2c2f33]/12 bg-[#faf7f0] text-[#2c2f33] hover:bg-[#ece3d1] dark:border-[#b8cde4]/14 dark:bg-[#1a2330] dark:text-[#dce6f2] dark:hover:bg-[#233042]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: card.color }}
                      />
                      <span className="font-semibold">{card.label}</span>
                      <span
                        className={`font-mono text-[10.5px] font-bold ${
                          isSelected
                            ? 'text-[#f0d399] dark:text-[#12161d]'
                            : pctDelta > 0
                              ? 'text-[#28704d] dark:text-[#78e0ae]'
                              : pctDelta < 0
                                ? 'text-[#9c493e] dark:text-[#f2958b]'
                                : 'text-[#555a5f] dark:text-[#96a9be]'
                        }`}
                      >
                        ×{card.mods.industryOutputMul.toFixed(2)} ({pctDelta >= 0 ? '+' : ''}
                        {pctDelta}%)
                      </span>
                      <span
                        className={`font-mono text-[9.5px] ${isSelected ? 'opacity-80' : 'text-[#64696e] dark:text-[#8ea0b5]'}`}
                      >
                        ENG {card.enginesLvl} · CHM {card.chemLvl} · {card.mods.industrialSlots}sl
                      </span>
                      {card.indTechLabels.length > 0 && (
                        <span className="rounded bg-[#8c7042]/16 px-1.5 py-0.2 text-[9.5px] font-medium text-[#755a2e] dark:bg-[#d8be8a]/20 dark:text-[#edd6a1]">
                          {card.indTechLabels.join(', ')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Clickable Sector Summary Strip */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#2c2f33]/10 bg-[#f6f1e6] px-5 py-2.5 dark:border-[#b8cde4]/12 dark:bg-[#111821]">
            <button
              type="button"
              onClick={() => setSectorFilter('all')}
              className={`rounded-xl px-2.5 py-1 text-[11px] font-medium transition ${
                sectorFilter === 'all'
                  ? 'bg-[#2c2f33] text-[#f6f3ec] dark:bg-[#d8be8a] dark:text-[#12161d]'
                  : 'border border-[#2c2f33]/14 bg-[#faf7f0] text-[#4a4e53] hover:bg-[#ece3d1] dark:border-[#b8cde4]/16 dark:bg-[#18212d] dark:text-[#b4c3d4] dark:hover:bg-[#233042]'
              }`}
            >
              All ({sites.length})
            </button>
            {(Object.keys(SECTOR_META) as Exclude<SectorId, 'all'>[]).map((sec) => {
              const count = sectorCounts[sec] || 0;
              if (count === 0) return null;
              const meta = SECTOR_META[sec];
              const active = sectorFilter === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSectorFilter(active ? 'all' : sec)}
                  className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#2c2f33] text-[#f6f3ec] dark:bg-[#d8be8a] dark:text-[#12161d]'
                      : 'border border-[#2c2f33]/14 bg-[#faf7f0] text-[#4a4e53] hover:bg-[#ece3d1] dark:border-[#b8cde4]/16 dark:bg-[#18212d] dark:text-[#b4c3d4] dark:hover:bg-[#233042]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span>{meta.label}</span>
                  <span className="font-mono text-[10px] opacity-75">{count}</span>
                </button>
              );
            })}
          </div>

          {ledgerView === 'sites' && (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#2c2f33]/10 bg-[#f3eee3] px-5 py-2 dark:border-[#b8cde4]/12 dark:bg-[#0f151d]">
              <div className="relative min-w-[200px] max-w-sm flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e] dark:text-[#8699ae]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search mines, yards, power dams, silos..."
                  className={`${inputCls} pl-8`}
                />
              </div>
              <select
                value={factionFilter}
                onChange={(e) => setFactionFilter(e.target.value)}
                className="rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#2c2f33] dark:border-[#b8cde4]/18 dark:bg-[#18212d] dark:text-[#e6edf5]"
              >
                <option value="all">All factions</option>
                {factionsPresent.map((f) => (
                  <option key={f} value={f}>
                    {FACTION_LABELS[f] || f}
                  </option>
                ))}
              </select>
              <span className="ml-auto font-mono text-[11px] text-[#64696e] dark:text-[#8ea0b5]">
                {filteredSites.length} sites
              </span>
            </div>
          )}

          {/* Ledger Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {ledgerView === 'sites' && (
              <div className="mx-auto grid max-w-6xl gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSites.slice(0, 180).map(({ node, sector, effFaction }) => {
                  const secMeta = SECTOR_META[sector];
                  const facCol = (effFaction && FACTION_COLORS[effFaction]) || '#6b5c42';
                  return (
                    <div
                      key={node.id}
                      className="flex flex-col justify-between rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5 dark:border-[#b8cde4]/14 dark:bg-[#161e29]"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="truncate text-xs font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                            {node.name}
                          </h3>
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-white"
                            style={{ backgroundColor: secMeta.color }}
                          >
                            {node.subtype || secMeta.label}
                          </span>
                        </div>
                        <textarea
                          value={node.notes || ''}
                          onChange={(e) => onUpdateNode(node.id, { notes: e.target.value })}
                          rows={2}
                          placeholder="Output, bottleneck, or stockpile note..."
                          className={`${inputCls} mt-2 resize-none text-[11px] leading-snug`}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px]">
                        <span className="inline-flex items-center gap-1.5 text-[#555a5f] dark:text-[#96a9be]">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: facCol }}
                          />
                          {node.faction
                            ? FACTION_LABELS[node.faction] || node.faction
                            : `${FACTION_LABELS[effFaction] || effFaction} (area)`}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onFocusOnMap(node.lon, node.lat, 2.8, { kind: 'node', id: node.id })
                          }
                          className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-0.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#1c2533] dark:text-[#dce6f2] dark:hover:bg-[#273447]"
                        >
                          <Crosshair className="h-3 w-3" />
                          Fly
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {ledgerView === 'basins' && (
              <div className="mx-auto grid max-w-6xl gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {RESOURCE_PROVINCES.map((p) => {
                  const Icon =
                    p.kind === 'oil'
                      ? Flame
                      : p.kind === 'mineral'
                        ? Mountain
                        : p.kind === 'grain'
                          ? Wheat
                          : Package;
                  const col =
                    p.kind === 'oil'
                      ? '#c48f3d'
                      : p.kind === 'mineral'
                        ? '#6283a2'
                        : p.kind === 'grain'
                          ? '#6d8d59'
                          : '#4d7a69';
                  return (
                    <div
                      key={p.name}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5 dark:border-[#b8cde4]/14 dark:bg-[#161e29]"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: col }}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                            {p.name}
                          </div>
                          <div className="font-mono text-[10px] uppercase text-[#64696e] dark:text-[#91a4b8]">
                            {p.kind} basin · {p.lat.toFixed(1)}, {p.lon.toFixed(1)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onFocusOnMap(p.lon, p.lat, 1.6)}
                        className="flex shrink-0 items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#1c2533] dark:text-[#dce6f2] dark:hover:bg-[#273447]"
                      >
                        <Crosshair className="h-3 w-3" />
                        Map
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {ledgerView === 'balance' && (
              <div className="mx-auto max-w-5xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4 dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
                  <div className="flex items-center gap-2.5">
                    <Gauge className="h-4 w-4 text-[#8c7042] dark:text-[#d8be8a]" />
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                        Mobilization &amp; Output Balance Ledger
                      </h2>
                      <p className="text-[11px] text-[#555a5f] dark:text-[#96a9be]">
                        Comparing industrial base, doctrine tech modifiers, and mobilization stance against active unit upkeep for Year {age.meta.year}.
                      </p>
                    </div>
                  </div>
                  <div className="flex min-w-[220px] items-center gap-2">
                    <Zap className="h-3.5 w-3.5 text-[#c48f3d] dark:text-[#f0bc68]" />
                    <input
                      type="range"
                      min={25}
                      max={100}
                      step={5}
                      value={mobilizationPct}
                      onChange={(e) => setMobilizationPct(Number(e.target.value))}
                      className="brass-slider flex-1"
                    />
                    <span className="w-11 text-right font-mono text-xs font-bold text-[#1f2226] dark:text-[#eef3f8]">
                      {mobilizationPct}%
                    </span>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-[#2c2f33]/12 bg-[#faf7f0] dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#2c2f33]/12 bg-[#f1ebde] text-[10.5px] uppercase tracking-wider text-[#555a5f] dark:border-[#b8cde4]/14 dark:bg-[#1c2635] dark:text-[#9ab0c7]">
                        <th className="px-3.5 py-2.5 font-semibold">Faction</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Oil</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Heavy</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Power</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Food</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Depots</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Tech Mod</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">Output vs Upkeep</th>
                      </tr>
                    </thead>
                    <tbody>
                      {factionBalance.map((row) => {
                        const ratio =
                          row.upkeepDemand > 0
                            ? Math.min(100, Math.round((row.effectiveOut / row.upkeepDemand) * 50))
                            : 100;
                        const surplus = row.effectiveOut >= row.upkeepDemand;
                        return (
                          <tr
                            key={row.id}
                            className="border-b border-[#2c2f33]/8 last:border-b-0 hover:bg-[#efe8d8] dark:border-[#b8cde4]/10 dark:hover:bg-[#1f2b3b]"
                          >
                            <td className="px-3.5 py-2.5 font-medium text-[#1f2226] dark:text-[#eef3f8]">
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: row.color }}
                                />
                                {row.label}
                              </span>
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[#22262b] dark:text-[#dce6f2]">
                              {row.oil}
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[#22262b] dark:text-[#dce6f2]">
                              {row.heavy}
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[#22262b] dark:text-[#dce6f2]">
                              {row.power}
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[#22262b] dark:text-[#dce6f2]">
                              {row.food}
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[#22262b] dark:text-[#dce6f2]">
                              {row.depots}
                            </td>
                            <td className="px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-[#7b6137] dark:text-[#e2c994]">
                              ×{row.industryOutputMul.toFixed(2)}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center justify-end gap-2">
                                <div className="h-2 w-24 overflow-hidden rounded-full bg-[#2c2f33]/12 dark:bg-[#b8cde4]/16">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${ratio}%`,
                                      backgroundColor: surplus ? '#4ca37b' : '#d4665b',
                                    }}
                                  />
                                </div>
                                <span className="w-16 text-right font-mono text-[10.5px] text-[#4a4e53] dark:text-[#b4c3d4]">
                                  {row.effectiveOut} / {row.upkeepDemand}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
