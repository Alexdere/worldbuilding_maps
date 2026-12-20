import type { LensId, MapStyleId } from '../types/world';

export type TourActionKind =
  | { type: 'openPlan'; planId: string; label: string }
  | { type: 'launchScenario'; scenarioId: string; label: string }
  | { type: 'openSpreadsheet'; sheet: 'units' | 'powers' | 'regions' | 'nodes' | 'lines'; label: string }
  | { type: 'openTimeline'; label: string }
  | { type: 'openVisibility'; label: string };

export interface AtlasTourStop {
  id: string;
  shortTitle: string;
  title: string;
  eyebrow: string;
  body: string;
  engineNote: string;
  lon: number;
  lat: number;
  zoom: number;
  mapStyle: MapStyleId;
  lens: LensId;
  action?: TourActionKind;
}

export const ATLAS_TOUR_STOPS: AtlasTourStop[] = [
  {
    id: 'tour-wider-world',
    shortTitle: 'Wider World',
    title: 'Spring, Year 124 — The Compact & Its Horizon',
    eyebrow: 'Hemisphere Overview · 15 Powers · 15 Regions',
    body:
      'From the Julian Alps to the Tassili escarpment and Al Wajh on the Red Sea, the atlas now models the full Europe–Mediterranean–Africa–Middle East canvas. Three Naval Legions hold the sea; land armies are Strelci (~200k standing, capped at 5× navy, Praetorians & Rangers). Thirty-two years ahead waits the fixed horizon: Year 156, when Elak Vander dissolves the Moot.',
    engineNote:
      'Country economy plaques are rendered translucent with proportional output hairlines; right-click anywhere to scout real terrain.',
    lon: 15.5,
    lat: 37.5,
    zoom: 0.72,
    mapStyle: 'maritime',
    lens: 'strategic',
    action: { type: 'openTimeline', label: 'View Year 0–156 Timeline' },
  },
  {
    id: 'tour-alpine-core',
    shortTitle: 'Alpine Core',
    title: 'The Core (5.5M) — Tolmin, Rotunda, Steklarna & Pula',
    eyebrow: 'Julian Alps & Upper Adriatic · Full Citizens',
    body:
      'Born from a Year 0 cell of 3,000 in Tolmin, the Core now numbers ~5.5M full citizens backed by 5.8M in directly held hinterlands. Tolmin Records archives contracts on write-once glass disks; the Moot meets in Nova Gorica’s Central Rotunda; Steklarna builds solenoid chips and luminous phosphor; Pula launches pure-steel hulls for the 1st Naval Legion.',
    engineNote:
      'Notice the directed Supply & Command graph arrows linking Steklarna and the Rotunda out to fleet and theatre HQs.',
    lon: 13.78,
    lat: 45.62,
    zoom: 5.2,
    mapStyle: 'maritime',
    lens: 'operational',
  },
  {
    id: 'tour-thrace-front',
    shortTitle: 'Thrace Front',
    title: 'Thrace — Before the Spring Thaw',
    eyebrow: '1st Strelci Army · 2nd Strelci Corps · Contract Regts (F.L.)',
    body:
      'North of the Maritsa, 1st Strelci Army, 2nd Strelci Corps, exempt Contract Regiments (F.L.), PSG Mechanised, and the Death Corps of Krieg face Turkish 1st Army and III Corps across the Yambol–Strandzha line while Greek Siege Corps invests Edirne. Zoom in or drag vertices along the shared Coupled Front to bend both sides simultaneously.',
    engineNote:
      'Demonstrates Shared-Arc Coupled Fronts, Collapsible Army Groups, Turn Deltas, and Railway/Ballistic range rings.',
    lon: 26.45,
    lat: 41.88,
    zoom: 5.6,
    mapStyle: 'tactical',
    lens: 'operational',
    action: {
      type: 'launchScenario',
      scenarioId: 'scen-thrace-thaw',
      label: 'Play Thrace Scenario',
    },
  },
  {
    id: 'tour-aegean-vidmar',
    shortTitle: '3rd Naval Legion',
    title: '3rd Naval Legion — Vidmar & the Carriers',
    eyebrow: 'Crete · Limnos · Cyprus · Red Sea Bridgehead',
    body:
      '“Legion” is strictly a naval word. Admiral Vidmar’s 3rd Naval Legion commands 7th, 8th, and 9th Fleets — including carriers Bora, Jugo, and Tramontana — sealing the Dardanelles while Cyprus hosts a forward jet wing and 3rd M-Expeditionary holds Al Wajh down the Red Sea.',
    engineNote:
      'Admiralty Chart + Naval lens highlights maritime control zones, minefields, naval pickets, and carrier strike radii.',
    lon: 25.8,
    lat: 36.8,
    zoom: 3.1,
    mapStyle: 'maritime',
    lens: 'naval',
  },
  {
    id: 'tour-oil-arbitrage',
    shortTitle: 'Oil & Trade',
    title: 'Hydrocarbons, Arbitrage & Water-Routed Sea Lanes',
    eyebrow: 'Resources & Trade Atlas · Blackwater Nero · Eastwater',
    body:
      'Crude from Libya, Romania’s Ploiești, and Egypt feeds Istrian combines and French refineries at Fos-sur-Mer via true sea channels (no straight lines cutting across Italy or Greece). Trans-Trade stations on Pag, Ithaki, Malta, and Carloforte stitch the privateer and brokerage network together.',
    engineNote:
      'Edit every unit, power, region, and trade corridor in bulk inside the Excel-style Spreadsheet Ledger with CSV import/export.',
    lon: 16.4,
    lat: 37.6,
    zoom: 1.55,
    mapStyle: 'resource',
    lens: 'economic',
    action: {
      type: 'openSpreadsheet',
      sheet: 'powers',
      label: 'Open Spreadsheet Ledger',
    },
  },
  {
    id: 'tour-tripoli-dux',
    shortTitle: 'Tripoli & Dux',
    title: 'Tripoli — Colonial Capital & Africa Command',
    eyebrow: '17 Years Rebuilt · The Dux · Malta–Tripoli Bridge',
    body:
      'Seventeen years after the Year 107 rebuilding began, Tripoli serves as The Dux’s Africa HQ and supply funnel into both the Algerian hydrocarbon Lattice and the deep Fezzan spine. Just inland sit the mortar parks and the long road southwest to Ghadames.',
    engineNote:
      'Painted Folio mode showcases seamless sunlit vellum & teal seas — toggle Clean Art in the top-right style picker for pure cartography.',
    lon: 13.25,
    lat: 33.1,
    zoom: 3.5,
    mapStyle: 'gallery',
    lens: 'operational',
  },
  {
    id: 'tour-biskra-lattice',
    shortTitle: 'Biskra & Lattice',
    title: 'The Sahara Lattice & Biskra Road Fort',
    eyebrow: 'Junction 3/38 (12,444) · Hassi Messaoud · Biskra–Béjaïa Draft',
    body:
      'Junction 3/38 stages Corridor MPs beside the Hassi Messaoud and Berkine oil camps, linked north to the Biskra Containment Fort — a two-ring octagonal earth-and-gabion road fort whose axial highway doubles as a bushplane runway. North of Biskra sits the amber-flagged Draft Line proposing a link to French Béjaïa.',
    engineNote:
      'Click below (or double-click Biskra Fort on the map) to open its full metre-scale Local Works Blueprint!',
    lon: 6.45,
    lat: 33.55,
    zoom: 3.8,
    mapStyle: 'tactical',
    lens: 'operational',
    action: {
      type: 'openPlan',
      planId: 'biskra-fort',
      label: 'Inspect Biskra Fort Blueprint',
    },
  },
  {
    id: 'tour-tero-circuit',
    shortTitle: 'Tero’s Circuit',
    title: 'Tero Lon’s Circuit & the Rumor of Ern',
    eyebrow: 'Marjetica · Tripoli · Derj · Ghadames · Tin Abunda · Aghrem',
    body:
      'Switch to the Story lens to trace Tero Lon’s entire Year 124 path: sailing south on the Marjetica (Rijeka → Pag → Ithaki → Syracuse → Malta → Tripoli), receiving the Night Book from Oset, hearing whispers of the lost terraced city of Ern at Derj’s Dry Dock, checking Tin Abunda’s camel ledger, and facing the sealed foggara water hearing at Aghrem.',
    engineNote:
      'Biomes & Weather style renders Sahara sand seas, alpine snow, watersheds, and live wind/ocean currents beneath the narrative.',
    lon: 10.6,
    lat: 31.0,
    zoom: 3.0,
    mapStyle: 'biome',
    lens: 'story',
  },
  {
    id: 'tour-southern-picket',
    shortTitle: 'Southern Picket',
    title: 'Fort Gardel, Gary’s Neon Bar & Ghat Massing',
    eyebrow: 'Deep Fezzan · DISA Listening Post · Sealed Zone',
    body:
      'Along the Adrar–Tassili–Tadrart–Ghat picket line, Rangers at Fort Gardel screen The Dynasty’s Compound while Gary’s Neon Bar — glowing with Steklarna Luminous Pink phosphor — acts as an open-secret DISA listening post tracking Dynastic militia and improvised bush aircraft massing at Ghat.',
    engineNote:
      'Try the Fog-of-War Southern Picket scenario to experience live 230 km Ranger recon spotting against hidden Ghat forces.',
    lon: 10.05,
    lat: 25.45,
    zoom: 4.3,
    mapStyle: 'tactical',
    lens: 'fourth',
    action: {
      type: 'launchScenario',
      scenarioId: 'scen-southern-picket',
      label: 'Play Fog-of-War Picket Scenario',
    },
  },
  {
    id: 'tour-west-workbench',
    shortTitle: 'West Gate & Tools',
    title: 'Western Gate — Iberia, Proxy Armour & Studio Tools',
    eyebrow: 'Sevilla Tanks · Ferrol Hulls · Cap de Creus · Visibility',
    body:
      'In the west, Spain builds armour in Sevilla and steel hulls in Ferrol, ferrying tanks across Cádiz–Tangier while Catalan Armour faces Cap de Creus and French Bayonne escorts keep Lisbon alive. You’re ready to build, play scenarios, scout real terrain via right-click, or resize map text anytime with the Aa control.',
    engineNote:
      'Use hotkeys 1–7 for tools, M to cycle map styles, T to reopen this tour, P for Scenario Player, and Esc to exit.',
    lon: -1.6,
    lat: 39.4,
    zoom: 2.15,
    mapStyle: 'maritime',
    lens: 'operational',
    action: {
      type: 'launchScenario',
      scenarioId: 'scen-biskra-ring',
      label: 'Launch Operation Biskra',
    },
  },
];
