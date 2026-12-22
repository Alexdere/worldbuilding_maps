import rawPack from './ages110to155Pack.json';
import { cloneSafe } from '../engine/invariants';
import type { AgeEra, TimelineEvent, WargameScenario } from '../types/world';

interface DeltaPack {
  revision: string;
  ages: AgeEra[];
  timeline: TimelineEvent[];
  scenarios: WargameScenario[];
}

const PACK = rawPack as unknown as DeltaPack;

export const AGES_110_TO_155_REVISION = PACK.revision;
export const AGES_110_TO_155_AGE_IDS = new Set(PACK.ages.map((a) => a.id));

/**
 * Returns cloned copies of only the new data extracted from
 * compact-ages-110-to-155.world.json:
 *   - 5 Ages: Year 110, Year 134, Year 138, Year 142, Year 155
 *   - 20 Timeline events (tl-x-*)
 *   - 2 Year 142 Scenarios (scen-y142-perekop, scen-y142-oran)
 * Existing Year 124 ages and local plans are intentionally excluded.
 */
export function getAges110to155Pack(): {
  ages: AgeEra[];
  timeline: TimelineEvent[];
  scenarios: WargameScenario[];
} {
  return {
    ages: cloneSafe(PACK.ages),
    timeline: cloneSafe(PACK.timeline),
    scenarios: cloneSafe(PACK.scenarios),
  };
}

/**
 * Non-destructively merges missing Ages, Timeline events, and Scenarios
 * from the upgraded the-compact-v2-continuity delta pack without overwriting
 * existing entries or resurrecting items the user explicitly deleted.
 */
export function mergeAges110to155IntoArrays(params: {
  ages: AgeEra[];
  timeline: TimelineEvent[];
  scenarios: WargameScenario[];
  dismissed?: {
    ages?: string[];
    timeline?: string[];
    scenarios?: string[];
  };
}): {
  ages: AgeEra[];
  timeline: TimelineEvent[];
  scenarios: WargameScenario[];
  addedAges: number;
  addedTimeline: number;
} {
  const pack = getAges110to155Pack();
  const dismissedAges = new Set(params.dismissed?.ages || []);
  const dismissedTimeline = new Set(params.dismissed?.timeline || []);
  const dismissedScenarios = new Set(params.dismissed?.scenarios || []);

  const existingAgeIds = new Set(params.ages.map((a) => a.id));
  const missingAges = pack.ages.filter(
    (a) => !existingAgeIds.has(a.id) && !dismissedAges.has(a.id)
  );

  let ages = params.ages;
  if (missingAges.length > 0) {
    ages = [...params.ages, ...missingAges].sort((a, b) => {
      if (a.id === 'age-guide') return -1;
      if (b.id === 'age-guide') return 1;
      const dy = (a.meta?.year ?? 124) - (b.meta?.year ?? 124);
      if (dy !== 0) return dy;
      if (a.id === 'age-y124-iter2') return -1;
      if (b.id === 'age-y124-iter2') return 1;
      return 0;
    });
  }

  const existingTlIds = new Set(params.timeline.map((t) => t.id));
  const missingTimeline = pack.timeline.filter(
    (t) => !existingTlIds.has(t.id) && !dismissedTimeline.has(t.id)
  );
  const timeline =
    missingTimeline.length > 0
      ? [...params.timeline, ...missingTimeline].sort((a, b) => a.year - b.year)
      : params.timeline;

  const existingScenIds = new Set(params.scenarios.map((s) => s.id));
  const missingScenarios = pack.scenarios.filter(
    (s) => !existingScenIds.has(s.id) && !dismissedScenarios.has(s.id)
  );
  const scenarios =
    missingScenarios.length > 0
      ? [...params.scenarios, ...missingScenarios]
      : params.scenarios;

  return {
    ages,
    timeline,
    scenarios,
    addedAges: missingAges.length,
    addedTimeline: missingTimeline.length,
  };
}
