import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import {
  advanceLivingOrganismTick,
  applyDirectiveToGrowthLaws,
  computeLivingPulse,
  createInitialLivingOrganismState,
  formatLivingOrganismChatContext,
  LIVING_RUN_PRESETS,
  resolveLivingSituationChoice,
} from '../livingOrganism';
import { buildMapChatContext } from '../mapChatContext';
import { BUILTIN_GROWTH_LAWS } from '../worldManifest';

describe('Living Organism Play Mode Engine', () => {
  it('initializes coupled realm pulse, 4 multi-stage situations, faction personas, and chronicle', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const state = createInitialLivingOrganismState(age, 'compact', 'rail_and_industry', 'Test Run');

    expect(LIVING_RUN_PRESETS).toHaveLength(4);
    expect(state.rulesLocked).toBe(true);
    expect(state.activeDirective).toBe('rail_and_industry');
    expect(state.situations.length).toBeGreaterThanOrEqual(4);
    expect(state.factions).toHaveLength(4);
    expect(state.chronicle).toHaveLength(1);
    expect(state.pulse.stability).toBeGreaterThanOrEqual(0);
    expect(state.pulse.stability).toBeLessThanOrEqual(100);
    expect(state.pulse.supplyHealth).toBeGreaterThanOrEqual(0);
    expect(state.pulse.supplyHealth).toBeLessThanOrEqual(100);
  });

  it('weights growth laws dynamically from the active Realm Directive', () => {
    const railWeighted = applyDirectiveToGrowthLaws(BUILTIN_GROWTH_LAWS, 'rail_and_industry');
    const railLaw = railWeighted.find((l) => l.id === 'law-rail')!;
    const baseRailLaw = BUILTIN_GROWTH_LAWS.find((l) => l.id === 'law-rail')!;
    expect(railLaw.weight).toBeGreaterThan(baseRailLaw.weight);

    const quietWeighted = applyDirectiveToGrowthLaws(BUILTIN_GROWTH_LAWS, 'quiet_observation');
    const quietFort = quietWeighted.find((l) => l.id === 'law-frontier-fort')!;
    const baseFort = BUILTIN_GROWTH_LAWS.find((l) => l.id === 'law-frontier-fort')!;
    expect(quietFort.weight).toBeLessThan(baseFort.weight);
  });

  it('resolves multi-stage Situation choices, updates faction trust, and returns map recipes & memory note', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const initial = createInitialLivingOrganismState(age, 'compact', 'rail_and_industry');
    const sit = initial.situations.find((s) => s.id === 'sit-straits-coal')!;
    const beforeSyndicate = initial.factions.find((f) => f.faction === 'syndicate')!.trust;

    const res = resolveLivingSituationChoice({
      state: initial,
      situationId: sit.id,
      choiceId: 'coal-charter-barges',
      seasonLabel: 'Summer Y124',
    });

    expect(res.recipes.length).toBeGreaterThan(0);
    expect(res.worldVarPatch.sea_supply_priority).toBe(1);
    expect(res.memoryNote).not.toBeNull();
    expect(res.state.chronicle[0].kind).toBe('decision');
    const afterSyndicate = res.state.factions.find((f) => f.faction === 'syndicate')!.trust;
    expect(afterSyndicate).toBeGreaterThan(beforeSyndicate);
    const updatedSit = res.state.situations.find((s) => s.id === sit.id)!;
    expect(updatedSit.stage).toBe(2);
    expect(updatedSit.progress).toBeLessThan(sit.progress);
  });

  it('advances seasonal ticks, recomputes pulse from graph state, and fires tipping-point autoRecipes at 100%', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const initial = createInitialLivingOrganismState(age, 'compact', 'fortify_frontiers');
    const nearTip = {
      ...initial,
      situations: initial.situations.map((s) =>
        s.id === 'sit-maritsa-frontier' ? { ...s, progress: 97 } : s
      ),
    };

    const ticked = advanceLivingOrganismTick({
      age,
      state: nearTip,
      seasonLabel: 'Autumn Y124',
      manifestEntries: [],
    });

    const maritsa = ticked.state.situations.find((s) => s.id === 'sit-maritsa-frontier')!;
    expect(maritsa.status).toBe('tipped');
    expect(maritsa.progress).toBe(100);
    expect(ticked.state.pulse.seasonLabel).toBe('Autumn Y124');
    expect(ticked.state.chronicle.some((c) => c.headline.includes('Situation Tipped'))).toBe(true);

    const recomputed = computeLivingPulse(age, ticked.state.pulse, 'civic_consolidation', ticked.state.situations);
    expect(recomputed.totalNodes).toBe(age.nodes.length);
  });

  it('injects active Living World state automatically into buildMapChatContext', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const lo = createInitialLivingOrganismState(age, 'compact', 'maritime_trade', 'Aegean Playtest');
    const withLiving = { ...world, livingOrganism: lo };

    const snippet = formatLivingOrganismChatContext(lo);
    expect(snippet).toContain('Aegean Playtest');
    expect(snippet).toContain('LOCKED (decisions only)');
    expect(snippet).toContain('Faction Personas & Agendas');

    const ctx = buildMapChatContext({
      world: withLiving,
      activeAgeId: age.id,
      anchor: [26.55, 41.35],
      targetYear: age.meta.year,
      radiusKm: 250,
      history: [],
      mode: 'war_report',
    });
    expect(ctx.contextBlock).toContain('=== LIVING WORLD STATE');
    expect(ctx.contextBlock).toContain('Aegean Playtest');
  });
});
