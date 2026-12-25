import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import { isPointOnLand } from '../simulation';
import {
  applyManifestPlan,
  BUILTIN_CHOICE_MANIFESTS,
  BUILTIN_GROWTH_LAWS,
  getEffectiveGrowthLaws,
  nextSeason,
  parseAiManifestRecipes,
  planLivingWorldPulse,
  planManifestation,
  resolveChoiceManifest,
} from '../worldManifest';
import { BUILTIN_PROGRESSION_EVENTS } from '../strategy';

const world = buildSeedWorld();
const age = world.ages.find((a) => a.id === world.activeAgeId) || world.ages[0];

describe('worldManifest — Living World manifestation engine', () => {
  it('has a built-in manifest for every built-in dilemma choice', () => {
    for (const ev of BUILTIN_PROGRESSION_EVENTS) {
      for (const ch of ev.choices) {
        expect(BUILTIN_CHOICE_MANIFESTS[ch.id], ch.id).toBeTruthy();
      }
    }
  });

  it('sites nodes deterministically on land with a why-trace', () => {
    const recipes = BUILTIN_CHOICE_MANIFESTS['direct-arsenal-requisition'];
    const a = planManifestation(age, 'compact', recipes, 42);
    const b = planManifestation(age, 'compact', recipes, 42);
    expect(a.items.length).toBeGreaterThan(0);
    expect(a.items.map((i) => [i.lon, i.lat, i.label])).toEqual(b.items.map((i) => [i.lon, i.lat, i.label]));
    for (const it of a.items) {
      expect(isPointOnLand(it.lon, it.lat)).toBe(true);
      expect(it.why.length).toBeGreaterThan(5);
      expect(it.node?.faction).toBe('compact');
    }
  });

  it('connects unlinked friendly towns with new roads/rail', () => {
    const plan = planManifestation(age, 'compact', BUILTIN_CHOICE_MANIFESTS['mandate-unified-gauge'], 7);
    expect(plan.items.length).toBeGreaterThan(0);
    const line = plan.items[0];
    expect(line.kind).toBe('line');
    expect(line.pts && line.pts.length).toBeGreaterThanOrEqual(2);
    expect(line.line?.category).toBe('rail');
  });

  it('applies a plan into the age and logs every item', () => {
    const plan = planManifestation(age, 'compact', BUILTIN_CHOICE_MANIFESTS['hinge-radar-chain'], 3);
    const res = applyManifestPlan(age, plan, { source: 'choice', sourceLabel: 'Test', faction: 'compact' });
    expect(res.entry.items.length).toBe(plan.items.length);
    expect(res.age.nodes.length).toBe(age.nodes.length + plan.items.filter((i) => i.kind === 'node').length);
    for (const it of res.entry.items) {
      const found =
        res.age.nodes.some((n) => n.id === it.id) ||
        res.age.lines.some((l) => l.id === it.id) ||
        res.age.units.some((u) => u.id === it.id) ||
        res.age.zones.some((z) => z.id === it.id);
      expect(found).toBe(true);
    }
  });

  it('pulse grows the world respecting intensity and world-var gated laws', () => {
    const quiet = planLivingWorldPulse({ age, faction: 'compact', laws: BUILTIN_GROWTH_LAWS, intensity: 0, seed: 1 });
    expect(quiet.plan.items.length).toBe(0);
    const lively = planLivingWorldPulse({ age, faction: 'compact', laws: BUILTIN_GROWTH_LAWS, intensity: 3, seed: 9 });
    expect(lively.plan.items.length).toBeGreaterThan(0);
    expect(lively.plan.items.length).toBeLessThanOrEqual(3);
    const tensionLaw = lively.eligible.find((e) => e.lawId === 'law-frontier-fort');
    expect(tensionLaw?.passed).toBe(false);
    const tense = planLivingWorldPulse({
      age,
      faction: 'compact',
      laws: BUILTIN_GROWTH_LAWS,
      intensity: 2,
      seed: 9,
      worldVars: { frontier_tension: 2 },
    });
    expect(tense.eligible.find((e) => e.lawId === 'law-frontier-fort')?.passed).toBe(true);
  });

  it('custom growth laws override built-ins by id', () => {
    const laws = getEffectiveGrowthLaws([{ ...BUILTIN_GROWTH_LAWS[0], enabled: false }]);
    expect(laws.find((l) => l.id === BUILTIN_GROWTH_LAWS[0].id)?.enabled).toBe(false);
    expect(laws.length).toBe(BUILTIN_GROWTH_LAWS.length);
  });

  it('per-world overrides and fallbacks resolve choice recipes', () => {
    const ev = BUILTIN_PROGRESSION_EVENTS[0];
    const ch = ev.choices[0];
    const override = [{ ...BUILTIN_CHOICE_MANIFESTS[ch.id][0], count: 1, label: 'Custom' }];
    expect(resolveChoiceManifest(ev, ch, { [ch.id]: override })[0].label).toBe('Custom');
    const custom = resolveChoiceManifest({ category: 'military' }, { id: 'x', label: 'Hold the Pass', description: '' });
    expect(custom[0].nodeCategory).toBe('fort');
  });

  it('advances seasons and rolls the year after winter', () => {
    expect(nextSeason('Spring', 124)).toEqual({ season: 'Summer', year: 124 });
    expect(nextSeason('winter', 124)).toEqual({ season: 'spring', year: 125 });
  });

  it('sanitizes AI recipe replies (no raw coordinates, clamped counts)', () => {
    const txt = 'Sure!\n```json\n[{"label":"Salt Works","entity":"node","nodeCategory":"industry","count":9,"anchor":"coast"},{"label":"Bad","entity":"line","lineCategory":"teleport"}]\n```';
    const recipes = parseAiManifestRecipes(txt);
    expect(recipes.length).toBe(2);
    expect(recipes[0].count).toBe(3);
    expect(recipes[0].siting.anchor).toBe('coast');
    expect(recipes[1].lineCategory).toBe('route');
    expect(parseAiManifestRecipes('no json here')).toEqual([]);
  });
});
