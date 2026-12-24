import type { LibraryDocCategory } from '../types/world';

export interface BuiltinLibraryDoc {
  id: string;
  title: string;
  category: LibraryDocCategory;
  summary: string;
  url: string;
  yearTag?: string;
  isNew?: boolean;
}

export const LIBRARY_CATEGORY_LABELS: Record<LibraryDocCategory, string> = {
  lore: 'Lore & Dossiers',
  faction: 'Factions',
  chronology: 'Chronology',
  reference: 'Reference & Logs',
  note: 'My Notes',
};

export const BUILTIN_LIBRARY_DOCS: BuiltinLibraryDoc[] = [
  {
    id: 'builtin-tolmin-rangers-west',
    title: 'Tolmin, the Rangers, the Fleet & the West',
    category: 'lore',
    yearTag: 'Y142',
    isNew: true,
    summary: 'Closed Tolmin country, Ranger orders & houses, western hook & Taza, supply roads, fleet, and vehicles.',
    url: './assets/aistudio/Tolmin__the_Rangers__the_fleet_and_the_west_c2964a1a.md',
  },
  {
    id: 'builtin-compact-overview-124',
    title: 'The Compact — World Overview (Year 124)',
    category: 'lore',
    yearTag: 'Y124',
    summary: 'High-level baseline snapshot of the Compact, neighbours, economy, and standing forces.',
    url: './assets/aistudio/The_Compact___World_Overview__Year_124_6152ddb1.md',
  },
  {
    id: 'builtin-year-142',
    title: 'Year 142 Theatre Dossier',
    category: 'lore',
    yearTag: 'Y142',
    summary: 'Deep look at Year 142 fronts, garrisons, pressures, and unsettled items.',
    url: './assets/aistudio/02-year-142_0e9f5afa.md',
  },
  {
    id: 'builtin-places-forces-people',
    title: 'Places, Forces & People',
    category: 'lore',
    summary: 'Directory of named settlements, commands, outfits, and key figures across the atlas.',
    url: './assets/aistudio/04-places-forces-people_a3a62a70.md',
  },
  {
    id: 'builtin-compact-reader',
    title: 'The Compact Reader',
    category: 'lore',
    summary: 'Long-form compiled reader gathering world history, themes, and notes in one place.',
    url: './assets/aistudio/the-compact-reader_582dd558.md',
  },
  {
    id: 'builtin-guide',
    title: 'World Guide',
    category: 'lore',
    summary: 'Guide companion to the READ FIRST map view and open worldbuilding questions.',
    url: './assets/aistudio/guide_87f09d2e.md',
  },
  {
    id: 'builtin-objective-timeline',
    title: 'The Objective Timeline',
    category: 'chronology',
    summary: 'Consolidated chronological spine from early decades through Year 155+.',
    url: './assets/aistudio/the-objective-timeline_1ecf802d.md',
  },
  {
    id: 'builtin-dated-events',
    title: 'Dated Events',
    category: 'chronology',
    summary: 'Events anchored to specific years and seasons.',
    url: './assets/aistudio/01-dated-events_ee2dff27.md',
  },
  {
    id: 'builtin-undated-events',
    title: 'Undated Events',
    category: 'chronology',
    summary: 'Canon or draft episodes awaiting a firm year.',
    url: './assets/aistudio/05-undated-events_f35c71ba.md',
  },
  {
    id: 'builtin-contradictions',
    title: 'Contradictions & Open Forks',
    category: 'chronology',
    summary: 'Where older files, notes, and drafts disagree so nothing gets quietly flattened.',
    url: './assets/aistudio/03-contradictions_cc1f13ae.md',
  },
  {
    id: 'builtin-continuity',
    title: 'Continuity Notes',
    category: 'chronology',
    summary: 'Cross-age continuity audit and rules for keeping eras coherent.',
    url: './assets/aistudio/continuity_cc59870a.md',
  },
  {
    id: 'builtin-dates',
    title: 'Dates Index',
    category: 'chronology',
    summary: 'Compact lookup table of dates and era anchors.',
    url: './assets/aistudio/dates_ac0f7985.md',
  },
  {
    id: 'builtin-chains',
    title: 'Causal Chains',
    category: 'chronology',
    summary: 'Cause-and-effect chains linking wars, infrastructure, and doctrine.',
    url: './assets/aistudio/chains_834296b6.md',
  },
  {
    id: 'builtin-forks',
    title: 'Scenario Forks',
    category: 'chronology',
    summary: 'Branching possibilities and alternate readings across the corpus.',
    url: './assets/aistudio/forks_185c99ad.md',
  },
  {
    id: 'builtin-verbatim-ledger',
    title: 'Old Board Ledger (Verbatim)',
    category: 'reference',
    summary: 'Raw historical ledger preserved verbatim for cross-checking.',
    url: './assets/aistudio/09-old-board-ledger-verbatim_71da6222.md',
  },
  {
    id: 'builtin-what-was-placed',
    title: 'What Was Placed (Marker Log)',
    category: 'reference',
    summary: 'Notes on how earlier markers and positions were placed on the map.',
    url: './assets/aistudio/what-was-placed_caacbb54.md',
  },
  {
    id: 'builtin-assessment',
    title: 'World Assessment',
    category: 'reference',
    summary: 'Strengths, gaps, and realism checks across the world corpus.',
    url: './assets/aistudio/assessment_e9076fc3.md',
  },
  {
    id: 'builtin-map-chat-brief',
    title: 'Map Chat Brief',
    category: 'reference',
    summary: 'Design brief for running anchored map chats against world history.',
    url: './assets/aistudio/map-chat-brief_8e41d803.md',
  },
  {
    id: 'builtin-sketchbook-ideas',
    title: 'Map Sketchbook Ideas',
    category: 'reference',
    summary: 'Cartographic polish and feature notes for the atlas.',
    url: './assets/aistudio/map-sketchbook-ideas_1100bbbf.md',
  },
  {
    id: 'builtin-cold-test',
    title: 'Cold Test Notes',
    category: 'reference',
    summary: 'Readability and onboarding check from a fresh-eyes reading.',
    url: './assets/aistudio/cold-test_b921b3d1.md',
  },
];
