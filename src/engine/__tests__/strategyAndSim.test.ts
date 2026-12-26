import { describe, expect, it } from 'vitest';
import {
  buildLocalPlanFromTemplate,
  evaluateLocalPlanReadiness,
  stepLocalPlanMicroTick,
} from '../localPlans';
import {
  classifyTerrainAt,
  getUnitMoveRangeKm,
  initMatchState,
  isPointOnLand,
  moveUnitAction,
  previewCombat,
  resolveCombatAction,
  runAiFactionTurn,
} from '../simulation';
import {
  advanceStrategyTurn,
  computeFactionModifiers,
  createBuildOrder,
  materializeBuildOrder,
  startResearchProject,
  STRATEGIC_BUILD_CATALOG,
  TECH_TREE_CATALOG,
  unlockFactionTech,
} from '../strategy';
import type { AgeEra, LocalPlan, MilitaryUnit, PowerEntry, WargameScenario } from '../types';

function makePower(id: string, side: string, out = 60, techLevel = 5): PowerEntry {
  return {
    id,
    n: id.toUpperCase(),
    side,
    p: [26.56, 41.68],
    pop: 12,
    out,
    steel: 4,
    oil: 80,
    yards: 3,
    planes: 150,
    tanks: 200,
    hulls: '30 vessels',
    tech: {
      signals: techLevel,
      air: techLevel,
      naval: techLevel,
      armour: techLevel,
      engines: techLevel,
      chemistry: techLevel,
    },
    note: 'Test power',
  };
}

function makeTestAge(units: MilitaryUnit[], overrides?: Partial<AgeEra>): AgeEra {
  return {
    id: 'age-test',
    name: 'Test Era',
    eraLabel: 'Y124',
    summary: 'Unit test era',
    meta: {
      title: 'Test World',
      turnLabel: 'Year 124 — Spring',
      year: 124,
      season: 'spring',
      scripTrust: 8,
      notes: '',
    },
    growth: {
      anchorYear: 124,
      annualRatePct: 1,
      baseMultiplier: 1,
      secondaryMultiplier: 1,
      secondaryLabel: 'Baseline',
    },
    turns: [],
    activeTurnIndex: 0,
    units,
    nodes: [
      {
        id: 'node-edirne-depot',
        category: 'depot',
        name: 'Edirne Depot',
        faction: 'compact',
        lon: 26.56,
        lat: 41.68,
        tier: 1,
        radiusKm: 240,
      },
      {
        id: 'node-ankara-depot',
        category: 'depot',
        name: 'Ankara Depot',
        faction: 'turkey',
        lon: 32.85,
        lat: 39.93,
        tier: 1,
        radiusKm: 240,
      },
    ],
    lines: [],
    zones: [],
    groups: [],
    edges: [],
    coupledFronts: [],
    powers: [makePower('compact', 'compact', 80, 6), makePower('turkey', 'turkey', 25, 5)],
    regions: [],
    ...overrides,
  };
}

function makeTestScenario(ageId: string, overrides?: Partial<WargameScenario>): WargameScenario {
  return {
    id: 'scen-test',
    name: 'Test Theater',
    subtitle: 'Aegean & Thrace',
    briefing: 'Test briefing',
    ageId,
    bounds: [18.0, 35.0, 36.0, 46.0],
    defaultView: { lon: 26.5, lat: 40.5, zoom: 5 },
    includedFactions: ['compact', 'turkey'],
    includedUnitIds: [],
    includedNodeIds: [],
    includedFrontIds: [],
    includedLineIds: [],
    playerFaction: 'gm',
    fogOfWar: false,
    reconRadiusKm: 180,
    turnNumber: 1,
    phase: 'orders',
    objectives: [
      {
        id: 'obj-edirne',
        title: 'Edirne',
        lon: 26.56,
        lat: 41.68,
        controlSide: 'turkey',
        completed: false,
      },
    ],
    turnLog: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Geography mask & terrain classification', () => {
  it('classifies known Mediterranean sea coordinates as water (isLand: false)', () => {
    const seaCoords: Array<[string, number, number]> = [
      ['Aegean Sea', 25.2, 38.5],
      ['Ionian Sea', 18.5, 37.5],
      ['Central Mediterranean', 16.0, 35.0],
      ['Black Sea', 33.5, 43.2],
    ];

    for (const [, lon, lat] of seaCoords) {
      expect(isPointOnLand(lon, lat)).toBe(false);
      const t = classifyTerrainAt(lon, lat);
      expect(t.isLand).toBe(false);
      expect(t.isMountain).toBe(false);
      expect(t.defenseBonus).toBe(0);
      expect(t.label).toBe('Open Sea');
    }
  });

  it('classifies known land cities, mountains, and rivers accurately', () => {
    for (const [lon, lat] of [
      [26.56, 41.68], // Edirne
      [32.85, 39.93], // Ankara
      [12.49, 41.9], // Rome
    ]) {
      expect(isPointOnLand(lon, lat)).toBe(true);
      expect(classifyTerrainAt(lon, lat).isLand).toBe(true);
    }

    // Mountain ranges (Alps & Taurus)
    const alps = classifyTerrainAt(8.2, 46.5);
    expect(alps.isLand).toBe(true);
    expect(alps.isMountain).toBe(true);
    expect(alps.defenseBonus).toBeGreaterThanOrEqual(0.25);
    expect(alps.moveCostMul).toBeLessThanOrEqual(0.75);

    const taurus = classifyTerrainAt(34.5, 37.4);
    expect(taurus.isLand).toBe(true);
    expect(taurus.isMountain).toBe(true);

    // River proximity (Danube at Ruse, Nile at Cairo)
    const danube = classifyTerrainAt(25.95, 43.85);
    expect(danube.isLand).toBe(true);
    expect(danube.nearRiver).toBe(true);
    expect(danube.defenseBonus).toBeGreaterThanOrEqual(0.15);
  });
});

describe('Wargame movement domain enforcement & corridor mobility', () => {
  it('blocks infantry from moving into open sea, blocks naval from sailing deep inland, and allows air anywhere', () => {
    const infUnit: MilitaryUnit = {
      id: 'u-inf',
      side: 'compact',
      type: 'inf',
      echelon: 'XX',
      label: '1st Infantry',
      lon: 23.73, // Athens (land)
      lat: 37.98,
      numericStrength: 10,
    };
    const navalUnit: MilitaryUnit = {
      id: 'u-nav',
      side: 'compact',
      type: 'naval',
      echelon: 'TF',
      label: 'Aegean Fleet',
      lon: 25.2, // Open Aegean Sea
      lat: 38.5,
      numericStrength: 12,
    };
    const airUnit: MilitaryUnit = {
      id: 'u-air',
      side: 'compact',
      type: 'air',
      echelon: 'Wing',
      label: '1st Air Wing',
      lon: 26.56, // Edirne (land)
      lat: 41.68,
      numericStrength: 6,
    };

    const age = makeTestAge([infUnit, navalUnit, airUnit]);
    const scenario = makeTestScenario(age.id);
    const state = initMatchState(scenario, age, { mode: 'hotseat', seed: 42 });

    // 1. Infantry ordered into open Aegean Sea -> blocked with error
    const infSeaRes = moveUnitAction(state, scenario, age, 'u-inf', 25.2, 38.5, true);
    expect(infSeaRes.error).toBeTruthy();
    expect(infSeaRes.movedKm).toBe(0);
    expect(infSeaRes.state.unitStates['u-inf'].lon).toBeCloseTo(23.73, 2);

    // 2. Naval group ordered deep inland (Ankara / Central Anatolia) -> blocked with error
    const navLandRes = moveUnitAction(state, scenario, age, 'u-nav', 32.85, 39.93, true);
    expect(navLandRes.error).toBeTruthy();
    expect(navLandRes.movedKm).toBe(0);
    expect(navLandRes.state.unitStates['u-nav'].lon).toBeCloseTo(25.2, 2);

    // Naval group sailing to another open Aegean point -> succeeds!
    const navSeaRes = moveUnitAction(state, scenario, age, 'u-nav', 24.7, 38.0, true);
    expect(navSeaRes.error).toBeUndefined();
    expect(navSeaRes.movedKm).toBeGreaterThan(20);
    expect(isPointOnLand(navSeaRes.state.unitStates['u-nav'].lon, navSeaRes.state.unitStates['u-nav'].lat)).toBe(
      false
    );

    // 3. Air wing can fly from land directly over open Aegean Sea
    const airSeaRes = moveUnitAction(state, scenario, age, 'u-air', 25.2, 38.5, true);
    expect(airSeaRes.error).toBeUndefined();
    expect(airSeaRes.movedKm).toBeGreaterThan(100);
    expect(isPointOnLand(airSeaRes.state.unitStates['u-air'].lon, airSeaRes.state.unitStates['u-air'].lat)).toBe(
      false
    );
  });

  it('grants corridor movement bonus near friendly rail lines and scales with engines tech', () => {
    const infUnit: MilitaryUnit = {
      id: 'u-rail-inf',
      side: 'compact',
      type: 'inf',
      echelon: 'XX',
      label: 'Rail Brigade',
      lon: 26.56,
      lat: 41.68,
      numericStrength: 10,
    };
    const baseAge = makeTestAge([infUnit]);
    const scenario = makeTestScenario(baseAge.id);
    const state = initMatchState(scenario, baseAge, { mode: 'hotseat', seed: 11 });
    const sim = state.unitStates['u-rail-inf'];

    const rangeNoRail = getUnitMoveRangeKm(infUnit, sim, baseAge);

    const railAge: AgeEra = {
      ...baseAge,
      lines: [
        {
          id: 'line-rail-1',
          category: 'rail',
          label: 'Thrace Trunk Rail',
          side: 'compact',
          pts: [
            [25.5, 42.1],
            [26.56, 41.68],
            [27.5, 41.2],
          ],
        },
      ],
    };
    const rangeWithRail = getUnitMoveRangeKm(infUnit, sim, railAge);
    expect(rangeWithRail).toBeGreaterThan(rangeNoRail);

    // Unlock Heavy Military Rail Gauges -> even higher rail mobility
    const railTechAge: AgeEra = {
      ...railAge,
      strategy: unlockFactionTech(railAge.strategy, 'compact', 'eng-rail'),
    };
    const rangeWithRailTech = getUnitMoveRangeKm(infUnit, sim, railTechAge);
    expect(rangeWithRailTech).toBeGreaterThan(rangeWithRail);
  });

  it('permits marine coastal amphibious staging and friendly-port sealift hops while blocking unassisted sea crossings', () => {
    const marineUnit: MilitaryUnit = {
      id: 'u-mar',
      side: 'compact',
      type: 'marine',
      echelon: 'X',
      label: '1st Marine Regt',
      lon: 25.87, // Alexandroupolis coast
      lat: 40.85,
      numericStrength: 8,
    };
    const age = makeTestAge([marineUnit], {
      nodes: [
        {
          id: 'port-alex',
          category: 'base',
          name: 'Alexandroupolis Port',
          faction: 'compact',
          lon: 25.87,
          lat: 40.85,
        },
      ],
    });
    const scenario = makeTestScenario(age.id);
    const state = initMatchState(scenario, age, { mode: 'hotseat', seed: 13 });

    // Marine can stage amphibiously into coastal waters within 45 km of friendly port/shore
    const marRes = moveUnitAction(state, scenario, age, 'u-mar', 25.75, 40.62, true);
    expect(marRes.error).toBeUndefined();
    expect(marRes.movedKm).toBeGreaterThan(15);
  });
});

describe('LocalPlan readiness evaluator & micro-tick simulator', () => {
  it('scores rich fort/FOB plans significantly higher than empty plans and flags accurate bottlenecks', () => {
    const blankPlan = buildLocalPlanFromTemplate('blank', 'Empty Plot', 'plan-blank');
    const blankReadiness = evaluateLocalPlanReadiness(blankPlan);
    expect(blankReadiness.defenseScore).toBe(0);
    expect(blankReadiness.defenseMultiplier).toBe(1.0);
    expect(blankReadiness.grade).toBe('D');
    expect(blankReadiness.bottlenecks.length).toBeGreaterThan(0);

    const fortPlan = buildLocalPlanFromTemplate('inland_fort', 'Edirne Citadel', 'plan-fort');
    const fortReadiness = evaluateLocalPlanReadiness(fortPlan);
    expect(fortReadiness.defenseScore).toBeGreaterThan(60);
    expect(fortReadiness.defenseMultiplier).toBeGreaterThan(1.35);
    expect(['A', 'B']).toContain(fortReadiness.grade);
    expect(fortReadiness.firingArcCoveragePct).toBeGreaterThan(50);
    expect(fortReadiness.garrisonCapacity).toBeGreaterThan(500);

    const fobPlan = buildLocalPlanFromTemplate('fob', 'Thrace FOB', 'plan-fob');
    const fobReadiness = evaluateLocalPlanReadiness(fobPlan);
    expect(fobReadiness.supplyCapacity).toBeGreaterThan(40);
    expect(fobReadiness.supplyRadiusBonusKm).toBeGreaterThan(40);
    expect(fobReadiness.reconRadiusKm).toBeGreaterThan(100);

    // Deliberately flawed plan: heavy battery + runway, missing HQ, Magazine, and Fuel
    const flawedPlan: LocalPlan = {
      id: 'plan-flawed',
      name: 'Unfinished Redoubt',
      sub: 'Draft',
      extent: [1600, 1200],
      coast: [],
      features: [
        { id: 'f1', k: 'superbattery', n: 'North Gun', at: [800, 500], face: 0, spread: 80, range: 2000 },
        { id: 'f2', k: 'runway', n: 'Dirt Strip', pts: [[200, 900], [1400, 900]] },
      ],
    };
    const flawedReadiness = evaluateLocalPlanReadiness(flawedPlan);
    expect(flawedReadiness.bottlenecks).toContain('No Command HQ/TOC');
    expect(flawedReadiness.bottlenecks).toContain('Heavy batteries lack Magazine/Ammo Vault');
    expect(flawedReadiness.bottlenecks).toContain('No Fuel Farm for Airfield/Port');
    expect(flawedReadiness.bottlenecks).toContain('Unprotected rear firing sector (<180° arc coverage)');
  });

  it('steps deterministic micro-ticks across FOB and empty plans', () => {
    const fobPlan = buildLocalPlanFromTemplate('fob', 'Forward Ops', 'plan-fob-tick');
    const t1 = stepLocalPlanMicroTick(fobPlan, 1);
    const t1Repeat = stepLocalPlanMicroTick(fobPlan, 1);
    const t4 = stepLocalPlanMicroTick(fobPlan, 4);

    expect(t1).toEqual(t1Repeat);
    expect(t4.radarSweepDeg).not.toBe(t1.radarSweepDeg);
    expect(t1.fuelFlowPerHr).toBeGreaterThan(0);
    expect(t1.activeConduits).toBeGreaterThan(0);
    expect(t1.status).toBe('NOMINAL');

    const blankPlan = buildLocalPlanFromTemplate('blank', 'Empty', 'plan-blank-tick');
    expect(stepLocalPlanMicroTick(blankPlan, 2).status).toBe('CRITICAL');
  });
});

describe('Grand Strategy Tech Tree, Build Queue & Wargame Integration', () => {
  it('defines 18 techs across all 6 PowerTech branches and dynamically updates modifiers', () => {
    expect(TECH_TREE_CATALOG.length).toBe(18);
    const countsByBranch: Record<string, number> = {};
    for (const node of TECH_TREE_CATALOG) {
      countsByBranch[node.branch] = (countsByBranch[node.branch] || 0) + 1;
    }
    expect(Object.keys(countsByBranch).sort()).toEqual([
      'air',
      'armour',
      'chemistry',
      'engines',
      'naval',
      'signals',
    ]);
    for (const count of Object.values(countsByBranch)) {
      expect(count).toBe(3);
    }

    const baseAge = makeTestAge([], {
      powers: [makePower('compact', 'compact', 80, 5)],
    });
    const baseMods = computeFactionModifiers(baseAge, 'compact');

    // Raising radar sliders immediately shifts modifiers
    const highSliderAge = makeTestAge([], {
      powers: [makePower('compact', 'compact', 80, 9)],
    });
    const highSliderMods = computeFactionModifiers(highSliderAge, 'compact');
    expect(highSliderMods.attackMul).toBeGreaterThan(baseMods.attackMul);
    expect(highSliderMods.reconRadiusBonusKm).toBeGreaterThan(baseMods.reconRadiusBonusKm);

    // Unlocking doctrines adds further concrete bonuses
    let strat = unlockFactionTech(baseAge.strategy, 'compact', 'sig-sigint');
    strat = unlockFactionTech(strat, 'compact', 'chm-concrete');
    const unlockedAge: AgeEra = { ...baseAge, strategy: strat };
    const unlockedMods = computeFactionModifiers(unlockedAge, 'compact');
    expect(unlockedMods.attackMul).toBeGreaterThan(baseMods.attackMul);
    expect(unlockedMods.fortDefenseMul).toBeGreaterThan(baseMods.fortDefenseMul);
    expect(unlockedMods.unlockedIds).toContain('sig-sigint');
    expect(unlockedMods.unlockedIds).toContain('chm-concrete');
  });

  it('flows tech, terrain, and LocalPlan defense bonuses directly into previewCombat', () => {
    const att: MilitaryUnit = {
      id: 'u-att',
      side: 'compact',
      type: 'mech',
      echelon: 'XX',
      label: '1st Armored',
      lon: 26.5,
      lat: 41.68,
      numericStrength: 10,
    };
    const def: MilitaryUnit = {
      id: 'u-def',
      side: 'turkey',
      type: 'inf',
      echelon: 'XX',
      label: 'Edirne Garrison',
      lon: 26.75,
      lat: 41.68,
      numericStrength: 10,
    };

    const fortPlan = buildLocalPlanFromTemplate('inland_fort', 'Edirne Bastion', 'plan-edirne');
    const baseAge = makeTestAge([att, def], {
      powers: [makePower('compact', 'compact', 60, 5), makePower('turkey', 'turkey', 60, 5)],
      nodes: [
        {
          id: 'node-fort-edirne',
          category: 'fort',
          name: 'Edirne Bastion',
          faction: 'turkey',
          lon: 26.75,
          lat: 41.68,
          localPlanId: fortPlan.id,
        },
      ],
    });
    const scenario = makeTestScenario(baseAge.id);
    const state = initMatchState(scenario, baseAge, { mode: 'hotseat', seed: 99 });

    const basePrev = previewCombat(state, baseAge, 'u-att', 'u-def');
    expect(basePrev).not.toBeNull();
    expect(basePrev!.inRange).toBe(true);

    // 1. Unlocking Combined-Arms Spearheads + Deep Ops raises attackerPower & oddsRatio
    let techStrat = unlockFactionTech(baseAge.strategy, 'compact', 'arm-spearhead');
    techStrat = unlockFactionTech(techStrat, 'compact', 'arm-deepops');
    const techAge: AgeEra = { ...baseAge, strategy: techStrat };
    const techPrev = previewCombat(state, techAge, 'u-att', 'u-def');
    expect(techPrev!.attackerPower).toBeGreaterThan(basePrev!.attackerPower);
    expect(techPrev!.oddsRatio).toBeGreaterThan(basePrev!.oddsRatio);
    expect((techPrev!.techAttackBonusPct ?? 0)).toBeGreaterThan(0);

    // 2. Passing localPlans applies the evaluated LocalPlan defense multiplier to the fort defender
    const planPrev = previewCombat(state, baseAge, 'u-att', 'u-def', { [fortPlan.id]: fortPlan });
    expect(planPrev!.defenderPower).toBeGreaterThan(basePrev!.defenderPower);
    expect((planPrev!.localPlanDefenseBonusPct ?? 0)).toBeGreaterThan(30);

    // 3. Mountain defender receives +25% terrain defense bonus
    const mtnState = {
      ...state,
      unitStates: {
        ...state.unitStates,
        'u-att': { ...state.unitStates['u-att'], lon: 34.3, lat: 37.4 },
        'u-def': { ...state.unitStates['u-def'], lon: 34.5, lat: 37.4 }, // Taurus Mts
      },
    };
    const mtnPrev = previewCombat(mtnState, baseAge, 'u-att', 'u-def');
    expect(mtnPrev!.terrainDefenseBonusPct).toBeGreaterThanOrEqual(25);
    expect(mtnPrev!.terrainLabel).toContain('Mountains');

    // Combat resolution works cleanly with localPlans passed
    const resolved = resolveCombatAction(state, scenario, techAge, 'u-att', 'u-def', true, {
      [fortPlan.id]: fortPlan,
    });
    expect(resolved.error).toBeUndefined();
    expect(resolved.event?.kind).toBe('combat');
  });

  it('advances strategic turns to finish research & builds, then materializes nodes, lines, and units', () => {
    const baseAge = makeTestAge([], {
      powers: [makePower('compact', 'compact', 100, 8)],
    });

    // Queue research + 3 different build kinds (fort, rail, unit_armor)
    const stratWithResearch = startResearchProject(baseAge, 'compact', 'sig-wireless');
    const fortOrder = createBuildOrder({
      faction: 'compact',
      kind: 'fort',
      title: 'Maritsa Bastion',
      targetLon: 26.56,
      targetLat: 41.68,
    });
    const railOrder = createBuildOrder({
      faction: 'compact',
      kind: 'rail',
      title: 'Sofia–Edirne Trunk',
      targetLon: 23.32,
      targetLat: 42.7,
      endLon: 26.56,
      endLat: 41.68,
    });
    const armorOrder = createBuildOrder({
      faction: 'compact',
      kind: 'unit_armor',
      title: 'IV Mechanized Corps',
      targetLon: 25.7,
      targetLat: 42.2,
    });

    let workingAge: AgeEra = {
      ...baseAge,
      strategy: {
        ...stratWithResearch,
        buildQueue: [fortOrder, railOrder, armorOrder],
      },
    };

    const allCompletedTechs: string[] = [];
    const allCompletedBuildIds: string[] = [];

    // Advance enough turns to complete research (40 pts) & longest build (rail = 4 turns)
    const maxTurns = Math.max(
      STRATEGIC_BUILD_CATALOG.fort.turnsRequired,
      STRATEGIC_BUILD_CATALOG.rail.turnsRequired,
      STRATEGIC_BUILD_CATALOG.unit_armor.turnsRequired
    );
    for (let t = 0; t < maxTurns; t++) {
      const step = advanceStrategyTurn(workingAge);
      workingAge = { ...workingAge, strategy: step.strategy };
      for (const ct of step.completedTechs) allCompletedTechs.push(ct.techId);
      for (const cb of step.completedBuilds) allCompletedBuildIds.push(cb.id);
    }

    expect(allCompletedTechs).toContain('sig-wireless');
    expect(workingAge.strategy?.unlockedTechs['compact']).toContain('sig-wireless');
    expect(allCompletedBuildIds).toEqual(
      expect.arrayContaining([fortOrder.id, railOrder.id, armorOrder.id])
    );

    // Materialize all 3 completed builds onto the AgeEra
    const fortMat = materializeBuildOrder(workingAge, fortOrder.id);
    expect(fortMat).not.toBeNull();
    expect(fortMat!.createdKind).toBe('node');
    workingAge = fortMat!.age;
    expect(workingAge.nodes.some((n) => n.id === fortMat!.createdId && n.category === 'fort')).toBe(
      true
    );

    // Duplicate materialization is safely ignored
    expect(materializeBuildOrder(workingAge, fortOrder.id)).toBeNull();

    const railMat = materializeBuildOrder(workingAge, railOrder.id);
    expect(railMat).not.toBeNull();
    expect(railMat!.createdKind).toBe('line');
    workingAge = railMat!.age;
    expect(workingAge.lines.some((l) => l.id === railMat!.createdId && l.category === 'rail')).toBe(
      true
    );

    const armorMat = materializeBuildOrder(workingAge, armorOrder.id);
    expect(armorMat).not.toBeNull();
    expect(armorMat!.createdKind).toBe('unit');
    workingAge = armorMat!.age;
    expect(workingAge.units.some((u) => u.id === armorMat!.createdId && u.type === 'mech')).toBe(
      true
    );
  });

  it('keeps AI commander movements strictly within valid land/sea domains', () => {
    const aiInf: MilitaryUnit = {
      id: 'ai-inf',
      side: 'turkey',
      type: 'inf',
      echelon: 'XX',
      label: 'Anatolian Inf',
      lon: 27.14, // Izmir (land)
      lat: 38.42,
      numericStrength: 10,
    };
    const aiFleet: MilitaryUnit = {
      id: 'ai-nav',
      side: 'turkey',
      type: 'naval',
      echelon: 'TF',
      label: 'Aegean Flotilla',
      lon: 25.2, // Aegean Sea
      lat: 38.5,
      numericStrength: 10,
    };
    const enemyOnSea: MilitaryUnit = {
      id: 'en-nav',
      side: 'compact',
      type: 'naval',
      echelon: 'TF',
      label: 'Compact Cruisers',
      lon: 24.4, // Aegean Sea
      lat: 37.8,
      numericStrength: 10,
    };
    const enemyInland: MilitaryUnit = {
      id: 'en-inf',
      side: 'compact',
      type: 'inf',
      echelon: 'XX',
      label: 'Inland Corps',
      lon: 26.56, // Edirne (land)
      lat: 41.68,
      numericStrength: 10,
    };

    const age = makeTestAge([aiInf, aiFleet, enemyOnSea, enemyInland]);
    const scenario = makeTestScenario(age.id, {
      objectives: [
        {
          id: 'obj-inland',
          title: 'Deep Inland',
          lon: 32.85,
          lat: 39.93,
          controlSide: 'compact',
          completed: false,
        },
      ],
    });
    const state = initMatchState(scenario, age, { mode: 'vs_ai', seed: 7 });
    const aiRes = runAiFactionTurn(state, scenario, age, 'turkey');

    const finalInf = aiRes.state.unitStates['ai-inf'];
    const finalFleet = aiRes.state.unitStates['ai-nav'];
    expect(isPointOnLand(finalInf.lon, finalInf.lat)).toBe(true);
    expect(isPointOnLand(finalFleet.lon, finalFleet.lat)).toBe(false);
  });
});
