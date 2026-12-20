import type {
  AgeEra,
  EntityGroup,
  GraphEdge,
  LonLat,
  MapLine,
  MilitaryUnit,
  PowerEntry,
  RegionEntry,
} from '../types/world';

function clone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

const UNIT_ENRICHMENTS: Record<string, { strength: string; notes: string; rangeKm?: number }> = {
  'I Legion': {
    strength: '48,000 · 3 heavy divs',
    notes: 'Primary Compact manoeuvre legion poised north of the Balkan crest for the spring thaw.',
  },
  'II Legion': {
    strength: '42,000 · combined arms',
    notes: 'Central Thrace assault corps holding the Dabovets–Valche Pole staging belt.',
  },
  'For. Legion': {
    strength: '24,000 · 2 veteran divs',
    notes: 'Contract-citizen assault divisions anchored along the Maritsa approach.',
  },
  'Mixed Mech': {
    strength: '7,400 · armoured recon',
    notes: 'Fast tracked vanguard tasked with exploiting the Tundzha valley toward Burgas.',
    rangeKm: 90,
  },
  'Death Corps': {
    strength: '8,500 · heavy assault',
    notes: 'Penal & shock establishment rotated up from the Libyan desert mortar parks.',
  },
  'Bulgarian Vol.': {
    strength: '18,000 · 2 light divs',
    notes: 'Allied Bulgarian territorial divisions screening the northern flank and rail bridges.',
  },
  'Rail Guns': {
    strength: '18 heavy barrels',
    notes: 'Long-range railway artillery dug into the eastern Balkan ridge spurs.',
    rangeKm: 55,
  },
  Ballistic: {
    strength: '12 launch batteries',
    notes: 'Strategic rocket group near Sofia targeting Turkish rail hubs and Marmara piers.',
    rangeKm: 280,
  },
  'Varna Def.': {
    strength: '9,200 · coastal fort',
    notes: 'Mine-boats, coastal guns, and harbour anti-aircraft guarding the Black Sea railhead.',
  },
  'Thrace Cmd': {
    strength: 'HQ · 155k theatre',
    notes: 'Joint Theatre Administration HQ coordinating I/II Legions, rail buildup, and air wings.',
  },
  '9 Flt — carriers': {
    strength: '2 CV · 4 CA · 12 DD',
    notes: 'Carrier strike group controlling the northern Aegean approaches and Limnos air corridor.',
    rangeKm: 260,
  },
  '7 Flt · Radič': {
    strength: '1 BB · 4 CA · 10 DD',
    notes: 'Central Aegean surface battle group denying Turkish sorties out of the Dardanelles.',
    rangeKm: 210,
  },
  '8 Flt · Kovač': {
    strength: '3 CA · 10 DD · S-boats',
    notes: 'Southern Aegean blockade and amphibious escort squadron off the Dodecanese.',
    rangeKm: 190,
  },
  '3rd Legion — Vidmar': {
    strength: '32,000 · air-mobile & jets',
    notes: 'Strategic theatre reserve based at Souda & Chania, ready for Dardanelles or İzmir.',
  },
  '1 Marine': {
    strength: '8,800 · amphibious bde',
    notes: 'Forward amphibious strike brigade staged at Limnos for strait or island lodgement.',
  },
  '1st Army': {
    strength: '82,000 · 6 inf divs',
    notes: 'Main Turkish field army entrenched across the Yambol–Strandzha defensive belt.',
  },
  'III Corps': {
    strength: '38,000 · 3 inf divs',
    notes: 'Forward holding corps anchoring the Tundzha bend and screening Edirne.',
  },
  'Edirne Gar.': {
    strength: '24,000 · fortified',
    notes: 'Besieged Turkish fortress garrison tying down the entire Greek field army.',
  },
  'Relief Force': {
    strength: '41,000 · 3 divs + arty',
    notes: 'Operational counter-stroke corps staged east of Edirne along the Lüleburgaz rail.',
  },
  Reserve: {
    strength: '16,000 · motorised',
    notes: 'Mobile mechanised reserve held near Çorlu to plug breakthroughs toward the Straits.',
    rangeKm: 80,
  },
  'Çanakkale Gar.': {
    strength: '22,000 · strait forts',
    notes: 'Heavy coastal batteries, minefields, and infantry sealing the Dardanelles.',
  },
  'Capital Res.': {
    strength: '48,000 · 4 divs',
    notes: 'İstanbul metropolitan reserve and Bosphorus ferry guards on interior lines.',
  },
  'Black Sea Flt': {
    strength: '2 BB · 3 CA · 10 DD',
    notes: 'Controls the western Black Sea and escorts nightly supply runs from İstanbul to Burgas.',
    rangeKm: 220,
  },
  'Marmara Flot.': {
    strength: '2 CL · 8 DD · mines',
    notes: 'Inner-sea gunboats, minelayers, and troop ferries protecting the Marmara lifeline.',
    rangeKm: 110,
  },
  'Rhodes NE': {
    strength: '4,200 · cut off',
    notes: 'Isolated Turkish coastal garrison clinging to northeastern Rhodes under naval blockade.',
  },
  'Siege Corps': {
    strength: '36,000 · 3 divs',
    notes: 'Greek main field army locked in siege lines around Edirne; ammunition-dependent on Compact rail.',
  },
  'North Wing': {
    strength: '14,000 · 1 div',
    notes: 'Northern flank division linking Greek siege works with the Compact Svilengrad railhead.',
  },
  'Doyran BH': {
    strength: '6,500 · bridgehead',
    notes: 'Southern Maritsa river bridgehead securing the road north from Alexandroupoli.',
  },
};

const ADDITIONAL_UNITS: Omit<MilitaryUnit, 'id'>[] = [
  // Compact Core, Adriatic, Alps & Danube
  {
    side: 'compact',
    type: 'naval',
    echelon: 'Flt',
    label: '1 Flt · Pula Home',
    lon: 13.42,
    lat: 44.58,
    strength: '2 BB · 4 CA · 14 DD',
    rangeKm: 240,
    showRing: false,
    notes: 'Pure-steel capital fleet based at Pula, guarding the Istrian combines and Adriatic.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'naval',
    echelon: 'Flt',
    label: '2 Flt · Taranto',
    lon: 17.32,
    lat: 39.88,
    strength: '1 CV · 3 CA · 11 DD',
    rangeKm: 220,
    showRing: false,
    notes: 'Ionian strike & convoy escort fleet out of Mar Piccolo, linking Italy to Greece and Libya.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'inf',
    echelon: 'XX',
    label: 'Brenner Alpine Corps',
    lon: 11.54,
    lat: 46.84,
    strength: '16,500 · mountain',
    rangeKm: 0,
    showRing: false,
    notes: 'Fortified alpine watch controlling the Brenner rail pass and hilltop gun network.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'mech',
    echelon: 'XXX',
    label: 'Osijek–Brod Corps',
    lon: 18.38,
    lat: 45.32,
    strength: '28,000 · river watch',
    rangeKm: 85,
    showRing: false,
    notes: 'Holds the Sava–Danube demarcation line opposite Hungary along the Brod works.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'mech',
    echelon: 'X',
    label: 'Ploiești Oil Guard',
    lon: 25.92,
    lat: 44.92,
    strength: '9,500 · motorised',
    rangeKm: 75,
    showRing: false,
    notes: 'Dedicated security brigade protecting the Romanian derricks and Danube railhead.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'inf',
    echelon: 'XXX',
    label: 'Po Valley Reserve',
    lon: 11.12,
    lat: 45.36,
    strength: '34,000 · rail mobile',
    rangeKm: 0,
    showRing: false,
    notes: 'Inner-hinterland strategic reserve centred on Verona–Milan rail yards.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // Central & Western Med (Compact)
  {
    side: 'compact',
    type: 'hq',
    echelon: 'XXXX',
    label: '2nd Legion — Syracuse',
    lon: 15.16,
    lat: 37.08,
    strength: '26,000 · Central Med',
    rangeKm: 0,
    showRing: false,
    notes: 'Central Mediterranean legion HQ overseeing Sicily, Malta, Sardinia, and Cap Bon.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'garrison',
    echelon: 'X',
    label: 'Malta Fortress Grp',
    lon: 14.51,
    lat: 35.89,
    strength: '11,000 · heavy guns',
    rangeKm: 110,
    showRing: false,
    notes: 'Grand Harbour fortress hinge and Malta Channel kill-box batteries.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'naval',
    echelon: 'Flt',
    label: '4 Flt · Sicily Strait',
    lon: 12.62,
    lat: 36.92,
    strength: '3 CA · 10 DD · S-boats',
    rangeKm: 180,
    showRing: false,
    notes: 'Patrols the Cap Bon–Trapani choke and escorts Libyan crude tankers west to Fos.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'inf',
    echelon: 'X',
    label: 'Sardinia Clearing Bde',
    lon: 9.16,
    lat: 40.06,
    strength: '8,200 · pacification',
    rangeKm: 0,
    showRing: false,
    notes: 'Final-stage internal clearing brigade securing the Sardinian interior & rail spine.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'garrison',
    echelon: 'X',
    label: 'Cap Bon Guarantee',
    lon: 10.95,
    lat: 36.84,
    strength: '7,500 · coastal watch',
    rangeKm: 60,
    showRing: false,
    notes: 'Joint Compact–Tunisian garrison anchoring the southern pillar of the Sicilian narrows.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'garrison',
    echelon: 'X',
    label: 'Cap de Creus Hinge',
    lon: 3.26,
    lat: 42.38,
    strength: '6,800 · fortress hinge',
    rangeKm: 65,
    showRing: false,
    notes: 'Westernmost Compact coastal hinge guarding the Gulf of Lion against Spanish thrusts.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // Africa & Levant (Compact)
  {
    side: 'compact',
    type: 'inf',
    echelon: 'XX',
    label: 'Tripoli Coastal Corps',
    lon: 13.38,
    lat: 32.78,
    strength: '15,500 + mortar park',
    rangeKm: 0,
    showRing: false,
    notes: 'Holds the Tripolitanian corridor head and maintains the 450-piece siege mortar reserve.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'mech',
    echelon: 'X',
    label: 'Zella Mech Group',
    lon: 17.52,
    lat: 28.62,
    strength: '6,200 · oilfield QRF',
    rangeKm: 130,
    showRing: false,
    notes: 'Mechanised desert battalion securing the Zillah and Awjila extraction basins.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'mech',
    echelon: 'II',
    label: 'Green Node Rangers',
    lon: 8.85,
    lat: 24.25,
    strength: '2,400 · long-range QRF',
    rangeKm: 180,
    showRing: false,
    notes: 'Deep-desert quick-reaction rangers guarding Green Node, FOB 37, and The Vault perimeter.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'garrison',
    echelon: 'XX',
    label: 'Alexandria Prot. Gar.',
    lon: 29.96,
    lat: 31.12,
    strength: '18,000 · delta & port',
    rangeKm: 0,
    showRing: false,
    notes: 'Light-touch protectorate garrison safeguarding grain piers, precision shops, and oil docks.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'garrison',
    echelon: 'X',
    label: 'Suez Canal Watch',
    lon: 32.42,
    lat: 30.28,
    strength: '8,500 · canal & Bardawil',
    rangeKm: 65,
    showRing: false,
    notes: 'Controls the Port Said–Ismailia–Suez locks and Sinai coastal approach.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'compact',
    type: 'mech',
    echelon: 'II',
    label: 'Tabuk Plateau Det.',
    lon: 36.55,
    lat: 28.4,
    strength: '3,200 · mobile scout',
    rangeKm: 110,
    showRing: false,
    notes: 'Easternmost Red Sea plateau outpost monitoring overland approaches from the interior.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // Turkey (Anatolia & Black Sea)
  {
    side: 'turkey',
    type: 'inf',
    echelon: 'XXXX',
    label: '2nd Army — Ankara',
    lon: 32.85,
    lat: 39.88,
    strength: '68,000 · plateau res.',
    rangeKm: 0,
    showRing: false,
    notes: 'Anatolian strategic reserve mobilised along the Eskişehir–Ankara–Konya rail triangle.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'turkey',
    type: 'inf',
    echelon: 'XXX',
    label: 'İzmir Coastal Corps',
    lon: 27.38,
    lat: 38.42,
    strength: '34,000 · Aegean guard',
    rangeKm: 0,
    showRing: false,
    notes: 'Defends the Anatolian Aegean shore against a 3rd Legion amphibious lodgement.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'turkey',
    type: 'naval',
    echelon: 'Flot',
    label: 'Sinop Black Sea Flot.',
    lon: 35.15,
    lat: 42.32,
    strength: '2 CL · 8 DD · mines',
    rangeKm: 180,
    showRing: false,
    notes: 'Eastern Black Sea patrol squadron watching Steppe traffic and coastal coal colliers.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'turkey',
    type: 'inf',
    echelon: 'XX',
    label: 'Taurus–Adana Corps',
    lon: 35.32,
    lat: 37.02,
    strength: '22,000 · southern watch',
    rangeKm: 0,
    showRing: false,
    notes: 'Guards the Cilician Gates and southern rail corridor against Levantine raids.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // Greece
  {
    side: 'greece',
    type: 'inf',
    echelon: 'XX',
    label: 'Komotini Reserve',
    lon: 25.4,
    lat: 41.12,
    strength: '14,500 · sole reserve',
    rangeKm: 0,
    showRing: false,
    notes: 'Last operational Greek reserve west of the Maritsa, backing up the Edirne siege.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'greece',
    type: 'garrison',
    echelon: 'X',
    label: 'Thessaloniki Gar.',
    lon: 22.96,
    lat: 40.64,
    strength: '7,500 · port & railhead',
    rangeKm: 0,
    showRing: false,
    notes: 'Secures the primary northern Greek port and rail throat feeding Thrace.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'greece',
    type: 'naval',
    echelon: 'Flot',
    label: 'Aegean Escort Flot.',
    lon: 23.85,
    lat: 37.55,
    strength: '1 CL · 6 DD · coasters',
    rangeKm: 130,
    showRing: false,
    notes: 'Protects Piraeus–Volos–Thessaloniki coastal shipping under Compact air umbrella.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // France
  {
    side: 'france',
    type: 'naval',
    echelon: 'Flt',
    label: 'Toulon Battle Fleet',
    lon: 5.92,
    lat: 42.82,
    strength: '2 BB · 4 CA · 12 DD',
    rangeKm: 230,
    showRing: false,
    notes: 'Main French Mediterranean battle fleet shielding Fos-sur-Mer refineries and Algiers lanes.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'france',
    type: 'mech',
    echelon: 'XXX',
    label: 'Rhône Corps — Lyon',
    lon: 4.86,
    lat: 45.72,
    strength: '34,000 · motorised',
    rangeKm: 90,
    showRing: false,
    notes: 'Secures the Fos–Lyon–Rhine refined fuel artery and southern alpine passes.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'france',
    type: 'naval',
    echelon: 'Sqn',
    label: 'Algiers Squadron',
    lon: 3.15,
    lat: 37.18,
    strength: '2 CA · 8 DD',
    rangeKm: 190,
    showRing: false,
    notes: 'Western Mediterranean cruiser squadron linking Algiers, Carloforte, and Toulon.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'france',
    type: 'naval',
    echelon: 'Flot',
    label: 'Bayonne Escort Flot.',
    lon: -2.35,
    lat: 43.78,
    strength: '1 CA · 6 DD · convoys',
    rangeKm: 200,
    showRing: false,
    notes: 'Escorts the Bayonne–Vigo–Lisbon supply convoys keeping Portugal in the field.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // Spain
  {
    side: 'spain',
    type: 'mech',
    echelon: 'XXX',
    label: 'Catalan Armoured',
    lon: 1.55,
    lat: 41.58,
    strength: '32,000 · 180 tanks',
    rangeKm: 95,
    showRing: false,
    notes: 'Spain’s premier armoured spearhead facing Cap de Creus and the Pyrenees corridor.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'spain',
    type: 'naval',
    echelon: 'Flt',
    label: 'Cartagena Armada',
    lon: -0.72,
    lat: 37.35,
    strength: '1 BB · 3 CA · 9 DD',
    rangeKm: 190,
    showRing: false,
    notes: 'Spanish Mediterranean squadron screening the Balearics and Cádiz–Tangier crossings.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'spain',
    type: 'naval',
    echelon: 'Flt',
    label: 'Ferrol Atlantic Flt',
    lon: -8.98,
    lat: 43.65,
    strength: '2 CA · 6 DD',
    rangeKm: 220,
    showRing: false,
    notes: 'Intact Atlantic half of the Spanish navy shadowing French Bayonne–Lisbon convoys.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  // Neutral / Partition Partners / Proxies
  {
    side: 'other',
    type: 'mech',
    echelon: 'XX',
    label: 'Tangier Proxy Force',
    lon: -5.82,
    lat: 35.58,
    strength: '14,000 · Spanish tanks',
    rangeKm: 80,
    showRing: false,
    notes: 'Moroccan armoured column equipped via Cádiz–Tangier shipments for deep-south thrusts.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'other',
    type: 'inf',
    echelon: 'XX',
    label: 'Lisbon Line Corps',
    lon: -9.02,
    lat: 38.82,
    strength: '18,000 · French-fed',
    rangeKm: 0,
    showRing: false,
    notes: 'Portuguese field corps holding the Tagus perimeter; entirely reliant on Bayonne convoys.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'other',
    type: 'inf',
    echelon: 'XXX',
    label: 'Hungarian Danube Corps',
    lon: 19.12,
    lat: 47.28,
    strength: '38,000 · Pannonian',
    rangeKm: 0,
    showRing: false,
    notes: 'Main Hungarian partition army holding the Great Plain and Danube river flotilla.',
    isDraft: false,
    reviewStatus: 'canon',
  },
  {
    side: 'other',
    type: 'inf',
    echelon: 'XX',
    label: 'Transylvanian Watch',
    lon: 23.62,
    lat: 46.75,
    strength: '22,000 · crest patrol',
    rangeKm: 0,
    showRing: false,
    notes: 'Hungarian garrison policing northern Romania along the Carpathian demarcation crest.',
    isDraft: false,
    reviewStatus: 'canon',
  },
];

// Re-routed water-accurate sea corridors & cargo lanes (no lines cutting across land!)
const RECONCILED_SEA_ROUTES: Record<string, LonLat[]> = {
  'Adriatic–Cyrenaica lifeline': [
    [13.85, 44.87], // Pula
    [15.85, 42.95], // Central Adriatic
    [18.85, 40.22], // Strait of Otranto
    [19.92, 39.62], // Corfu
    [20.75, 37.35], // Ionian Sea
    [22.45, 36.02], // West of Kythera
    [24.02, 35.51], // Chania
    [22.2, 33.85], // Libyan Sea
    [20.07, 32.12], // Benghazi
    [22.6, 33.05], // Off Cyrenaica
    [24.3, 32.3], // Off Tobruk
    [27.5, 31.65], // Off Marsa Matruh
    [29.92, 31.2], // Alexandria
  ],
  'Malta–Tripoli run': [
    [14.51, 35.9],
    [13.85, 34.45],
    [13.19, 32.89],
  ],
  'Taranto–Corfu': [
    [17.24, 40.47],
    [18.35, 39.75],
    [19.92, 39.62],
  ],
  'Aegean lane': [
    [24.02, 35.51],
    [24.95, 37.35],
    [25.25, 39.88],
    [25.87, 40.85],
  ],
  'Eastwater run': [
    [17.95, 40.63],
    [19.45, 41.32],
    [19.48, 40.46],
    [19.92, 39.62],
  ],
  'Sicily line': [
    [17.24, 40.47],
    [18.3, 39.68],
    [16.8, 38.05],
    [15.29, 37.07],
    [14.51, 35.9],
  ],
  'French oil run': [
    [4.94, 43.44], // Fos
    [7.2, 43.55], // Off Monaco
    [8.93, 44.41], // Genoa
  ],
  'Sardinia–Sicily lane': [
    [9.11, 39.22],
    [10.8, 38.55],
    [12.53, 38.02],
    [12.2, 37.3],
    [13.4, 36.45],
    [14.51, 35.9],
  ],
  'Western patrol lane': [
    [9.11, 39.22],
    [8.45, 38.6],
    [6.6, 37.7],
    [5.08, 36.75],
    [2.6, 37.1],
    [-0.64, 35.7],
  ],
  'Crude west — Fos refines it': [
    [20.07, 32.12], // Benghazi
    [17.3, 33.7], // Gulf of Sidra
    [14.51, 35.9], // Malta
    [11.95, 36.85], // Pantelleria
    [9.11, 39.05], // South Sardinia
    [7.75, 40.5], // West Sardinia
    [5.75, 42.45], // Gulf of Lion
    [4.94, 43.44], // Fos-sur-Mer
  ],
  'Workup run — Pula to Taranto': [
    [13.85, 44.87],
    [15.1, 43.9],
    [16.44, 43.51],
    [17.6, 41.65],
    [18.65, 40.25],
    [18.25, 39.7],
    [17.24, 40.47],
  ],
  'Second Squadron beat': [
    [9.11, 39.22],
    [8.31, 39.15],
    [9.15, 37.65],
    [9.87, 37.27],
    [7.76, 36.9],
    [5.08, 36.75],
  ],
  'Portuguese lifeline — Bayonne to Lisbon': [
    [-1.48, 43.49], // Bayonne
    [-4.8, 43.95], // Cantabrian Sea
    [-8.6, 43.8], // Off Ferrol
    [-9.55, 42.9], // Cape Finisterre
    [-9.15, 41.15], // Off Porto
    [-9.14, 38.72], // Lisbon
  ],
  'Red Sea trade — through middlemen, rising': [
    [32.55, 29.96], // Suez
    [33.35, 28.4], // Gulf of Suez
    [34.55, 27.45], // Strait of Tiran
    [35.4, 26.55], // Mid Red Sea
    [36.45, 26.24], // Al Wajh
    [37.45, 25.0],
    [38.05, 24.09], // Yanbu
  ],
};

const RECONCILED_CARGO_PATHS: Record<string, LonLat[]> = {
  'Crude west — Libya to Fos': [
    [20.07, 32.12],
    [17.2, 33.65],
    [14.51, 35.9],
    [11.95, 36.85],
    [9.11, 39.05],
    [7.75, 40.5],
    [5.75, 42.45],
    [4.94, 43.44],
  ],
  'Crude north — Egypt to Trieste': [
    [29.92, 31.2],
    [26.2, 34.15],
    [23.3, 35.15],
    [20.4, 37.45],
    [18.95, 40.18],
    [16.3, 42.6],
    [13.6, 44.75],
    [13.77, 45.65],
  ],
  'Grain up — the delta to the theatre': [
    [29.92, 31.2],
    [27.2, 34.4],
    [26.6, 35.8],
    [25.5, 37.8],
    [25.25, 39.88],
    [25.87, 40.85],
    [26.2, 41.76],
  ],
  'Ammunition — Taranto to the pier': [
    [17.24, 40.47],
    [18.4, 39.65],
    [20.2, 37.9],
    [22.45, 36.15],
    [23.5, 36.45],
    [24.85, 38.4],
    [25.25, 39.88],
    [25.87, 40.85],
  ],
  'Siege train — Libya to Thrace': [
    [13.19, 32.89],
    [14.51, 35.9],
    [17.2, 37.9],
    [17.24, 40.47],
    [18.65, 40.35],
    [19.45, 41.32],
    [21.45, 42.0],
    [23.32, 42.7],
    [25.63, 42.15],
    [26.03, 41.72],
  ],
  'Istrian coal & Elban ore to the yards': [
    [10.24, 42.77], // Elba
    [11.65, 41.05], // Tyrrhenian
    [15.62, 38.22], // Messina Strait
    [18.25, 39.65], // Ionian
    [18.9, 40.35], // Otranto
    [15.8, 42.9], // Mid-Adriatic
    [13.85, 44.87], // Pula
    [13.77, 45.65], // Trieste
  ],
  'Turkish sea line — İstanbul to Burgas': [
    [28.98, 41.02],
    [29.18, 41.38],
    [28.55, 42.08],
    [27.95, 42.42],
    [27.47, 42.5],
  ],
};

const EXTRA_TRADE_LINES: Omit<MapLine, 'id'>[] = [
  {
    category: 'cargo',
    label: 'Romanian crude — Ploiești to Varna & Danube',
    subtype: 'crude',
    cadence: 'daily tank trains',
    side: 'compact',
    pts: [
      [26.02, 44.94],
      [26.75, 44.22],
      [27.32, 43.68],
      [27.92, 43.21],
    ],
    persistent: true,
    reviewStatus: 'canon',
  },
  {
    category: 'cargo',
    label: 'Black Sea grain & coal — Steppe to İstanbul',
    subtype: 'grain',
    cadence: 'weekly convoys',
    side: 'turkey',
    pts: [
      [30.73, 46.48],
      [30.45, 44.4],
      [29.8, 42.45],
      [29.12, 41.24],
    ],
    persistent: true,
    reviewStatus: 'canon',
  },
  {
    category: 'cargo',
    label: 'French shuttle — Toulon to Algiers',
    subtype: 'general',
    cadence: 'twice weekly, escorted',
    side: 'france',
    pts: [
      [5.93, 43.1],
      [4.95, 40.8],
      [3.9, 38.6],
      [3.06, 36.75],
    ],
    persistent: true,
    reviewStatus: 'canon',
  },
  {
    category: 'cargo',
    label: 'Spanish armour & steel — Bilbao to Cartagena & Cádiz',
    subtype: 'arms',
    cadence: 'weekly rail',
    side: 'spain',
    pts: [
      [-2.93, 43.26],
      [-3.7, 40.42],
      [-5.98, 37.39],
      [-6.29, 36.53],
    ],
    persistent: true,
    reviewStatus: 'canon',
  },
  {
    category: 'route',
    label: 'Pula–Genoa overland steel & fuel rail',
    subtype: 'rail',
    side: 'compact',
    pts: [
      [8.93, 44.41],
      [9.19, 45.46],
      [10.99, 45.44],
      [12.33, 45.44],
      [13.77, 45.65],
      [13.85, 44.87],
    ],
    persistent: true,
    reviewStatus: 'canon',
  },
];

function buildReconciledPowers(): PowerEntry[] {
  return [
    {
      id: 'compact',
      n: 'THE COMPACT',
      side: 'compact',
      p: [14.1, 45.9],
      pop: 22.4,
      out: 100,
      steel: 9.8,
      oil: 265,
      yards: 11,
      planes: 640,
      tanks: 900,
      hulls: '~900 naval + 3,000 licensed',
      tech: { signals: 9, air: 9, naval: 9, armour: 8, engines: 9, chemistry: 8 },
      note: 'Nine fleets, three legion groups, the Comitat and the privateer flag. Pure-steel hulls launch from Pula and Trieste; oil from Libya, Romania, and Egypt feeds the Istrian and Albanian combines. Fortress hinges at Cap de Creus, Malta, and the Straits keep the war away from those plants.',
    },
    {
      id: 'france',
      n: 'FRANCE',
      side: 'france',
      p: [2.35, 48.86],
      pop: 16.5,
      out: 44,
      steel: 4.1,
      oil: 8,
      yards: 4,
      planes: 225,
      tanks: 270,
      hulls: '118 hulls — Toulon, Algiers, Bayonne',
      tech: { signals: 7, air: 7, naval: 6, armour: 6, engines: 7, chemistry: 7 },
      note: 'Ally, customer, and refiner. Takes Libyan crude at Fos-sur-Mer, sells refined fuel north to Germany, and keeps Portugal alive via Bayonne convoys.',
    },
    {
      id: 'germany',
      n: 'GERMANY',
      side: 'other',
      p: [13.4, 52.52],
      pop: 19.2,
      out: 42,
      steel: 4.9,
      oil: 4,
      yards: 4,
      planes: 195,
      tanks: 315,
      hulls: '94 hulls — Baltic & North Sea',
      tech: { signals: 7, air: 6, naval: 6, armour: 7, engines: 7, chemistry: 8 },
      note: 'North of the Alps and pre-occupied with maritime rivalries against what remains of Britain. Buys Compact oil through French pipes and Alpine rail contracts.',
    },
    {
      id: 'steppe',
      n: 'THE STEPPE',
      side: 'plan',
      p: [34.0, 49.5],
      pop: 26.0,
      out: 31,
      steel: 3.6,
      oil: 38,
      yards: 2,
      planes: 125,
      tanks: 290,
      hulls: '36 Black Sea & river craft',
      tech: { signals: 3, air: 3, naval: 2, armour: 5, engines: 4, chemistry: 4 },
      note: 'Estimated figures across Ukrainian and Russian basins — vast demography, heavy grain and coal exports down the Black Sea, and the reason older planners once armed Turkey.',
    },
    {
      id: 'spain',
      n: 'SPAIN',
      side: 'spain',
      p: [-3.7, 40.42],
      pop: 11.4,
      out: 28,
      steel: 2.8,
      oil: 6,
      yards: 3,
      planes: 110,
      tanks: 340,
      hulls: '72 hulls — Atlantic & Cartagena',
      tech: { signals: 4, air: 5, naval: 5, armour: 7, engines: 5, chemistry: 6 },
      note: 'Good steel, heavy tanks, weak signals. Poured industrial growth into armour and ships tanks through Cádiz–Tangier to arm proxies in the deep Sahara.',
    },
    {
      id: 'turkey',
      n: 'TURKEY',
      side: 'turkey',
      p: [32.85, 39.93],
      pop: 16.2,
      out: 24,
      steel: 1.4,
      oil: 22,
      yards: 3,
      planes: 85,
      tanks: 160,
      hulls: '64 hulls — Black Sea & Marmara',
      tech: { signals: 4, air: 4, naval: 4, armour: 4, engines: 4, chemistry: 5 },
      note: 'Massed west of İstanbul on the Yambol–Strandzha line with interior lines across the Straits and Black Sea supremacy. Does not need to conquer — only to endure past Year 128.',
    },
    {
      id: 'east',
      n: 'THE DEEP EAST',
      side: 'plan',
      p: [47.0, 33.5],
      pop: 18.5,
      out: 19,
      steel: 1.3,
      oil: 190,
      yards: 1,
      planes: 55,
      tanks: 120,
      hulls: '24 Persian Gulf sloops',
      tech: { signals: 3, air: 3, naval: 2, armour: 3, engines: 3, chemistry: 5 },
      note: 'Mesopotamian and Iranian plateau power bloc — immense petroleum reserves outside Compact control and growing trade links reaching the Red Sea and Levant.',
    },
    {
      id: 'egypt',
      n: 'EGYPT',
      side: 'compact',
      p: [31.24, 30.04],
      pop: 9.6,
      out: 16,
      steel: 0.45,
      oil: 48,
      yards: 2,
      planes: 24,
      tanks: 65,
      hulls: '38 coastal & river craft',
      tech: { signals: 4, air: 3, naval: 3, armour: 3, engines: 4, chemistry: 4 },
      note: 'The Compact’s demographic and agricultural scale layer. Feeds Thrace from the Nile Delta, refines Gulf of Suez crude, and assembles utility trucks in Alexandria.',
    },
    {
      id: 'hungary',
      n: 'HUNGARY',
      side: 'other',
      p: [19.04, 47.5],
      pop: 5.8,
      out: 13,
      steel: 1.5,
      oil: 14,
      yards: 0,
      planes: 42,
      tanks: 110,
      hulls: '16 Danube monitors',
      tech: { signals: 5, air: 5, naval: 2, armour: 5, engines: 5, chemistry: 5 },
      note: 'Partition partner rather than treaty ally. Holds the Pannonian plain and northern Romania across the Carpathian crest while watching the Osijek–Brod line.',
    },
    {
      id: 'britain',
      n: 'WHAT USED TO BE BRITAIN',
      side: 'other',
      p: [-1.5, 52.6],
      pop: 6.4,
      out: 12,
      steel: 1.1,
      oil: 0,
      yards: 2,
      planes: 44,
      tanks: 65,
      hulls: '52 hulls — Clyde & Severn',
      tech: { signals: 5, air: 5, naval: 6, armour: 4, engines: 5, chemistry: 5 },
      note: 'Fractured successor polity sparring with Germany across the North Sea. Clyde yards still launch seasoned seamen and ocean-going escorts.',
    },
    {
      id: 'greece',
      n: 'GREECE',
      side: 'greece',
      p: [23.73, 37.98],
      pop: 3.8,
      out: 8,
      steel: 0.4,
      oil: 0,
      yards: 1,
      planes: 28,
      tanks: 45,
      hulls: '22 escorts & coasters',
      tech: { signals: 5, air: 5, naval: 4, armour: 4, engines: 4, chemistry: 4 },
      note: 'Where the war’s political price is paid. Main field army invested at Edirne with only the Komotini division in reserve, steadily shifting from partner to dependent.',
    },
    {
      id: 'tunisia',
      n: 'TUNISIA',
      side: 'compact',
      p: [10.18, 36.81],
      pop: 3.4,
      out: 7,
      steel: 0.2,
      oil: 18,
      yards: 1,
      planes: 10,
      tanks: 35,
      hulls: '18 patrol & minesweepers',
      tech: { signals: 4, air: 3, naval: 3, armour: 3, engines: 3, chemistry: 3 },
      note: 'Guaranteed Compact ally controlling the southern jaw of the Sicilian Channel and the Gafsa–Tozeur tracks watching the Algerian border.',
    },
    {
      id: 'swiss',
      n: 'SWITZERLAND',
      side: 'plan',
      p: [7.45, 46.95],
      pop: 1.1,
      out: 7,
      steel: 0.25,
      oil: 0,
      yards: 0,
      planes: 12,
      tanks: 16,
      hulls: 'Lake patrol only',
      tech: { signals: 8, air: 5, naval: 1, armour: 4, engines: 8, chemistry: 7 },
      note: 'Neutral precision-engineering enclave and the diplomatic table where Compact, French, and German envoys settle scrip and fuel clearances.',
    },
    {
      id: 'portugal',
      n: 'PORTUGAL',
      side: 'other',
      p: [-9.14, 38.72],
      pop: 3.1,
      out: 5,
      steel: 0.3,
      oil: 0,
      yards: 1,
      planes: 14,
      tanks: 25,
      hulls: '14 coastal, French-supplied',
      tech: { signals: 4, air: 3, naval: 4, armour: 3, engines: 3, chemistry: 3 },
      note: 'Holds the Atlantic littoral against Madrid purely on the strength of French Bayonne–Lisbon convoys.',
    },
    {
      id: 'morocco',
      n: 'MOROCCO',
      side: 'other',
      p: [-6.84, 34.02],
      pop: 7.2,
      out: 4,
      steel: 0.15,
      oil: 2,
      yards: 0,
      planes: 8,
      tanks: 55,
      hulls: '6 coastal cutters',
      tech: { signals: 2, air: 2, naval: 1, armour: 4, engines: 3, chemistry: 2 },
      note: 'Spain’s proxy battleground. Receives ~55 Spanish-built tanks annually across the Cádiz–Tangier ferry, pushing down the Marrakesh–Tindouf road.',
    },
  ];
}

function buildReconciledRegions(): RegionEntry[] {
  return [
    {
      id: 'core',
      name: 'Compact Core',
      side: 'compact',
      p: [13.9, 45.9],
      pop: 1.4,
      forces: 110,
      econ: 10,
      note: 'Full citizens — Slovenia, Julian Alps, Istria, Trieste & Pula. Home of the 1st Fleet, Monfalcone/Istrian combines, and Tolmin sealed records.',
    },
    {
      id: 'inner',
      name: 'Inner Hinterland',
      side: 'compact',
      p: [15.8, 44.9],
      pop: 4.8,
      forces: 75,
      econ: 8,
      note: 'Po Valley, Venetian plain, Croatian corridor & Bosnian rail spine. Holds Po Reserve Army and Osijek–Brod Danube watch.',
    },
    {
      id: 'outer',
      name: 'Outer Hinterlands',
      side: 'compact',
      p: [14.6, 39.2],
      pop: 14.2,
      forces: 85,
      econ: 6,
      note: 'Peninsular Italy, Sicily, Sardinia & western Balkans — scrip economy, 2nd Legion HQ at Syracuse, Taranto fleet basin, and Malta fortress hinge.',
    },
    {
      id: 'thrace',
      name: 'Thrace Theatre',
      side: 'compact',
      p: [25.3, 42.8],
      pop: 3.6,
      forces: 155,
      econ: 5,
      note: 'Theatre administration across Bulgaria & Ploiești oil corridor. ~55k at the contact line, ~155k total in theatre along the Sofia–Svilengrad pink artery.',
    },
    {
      id: 'libya',
      name: 'Libya & Fezzan',
      side: 'compact',
      p: [16.5, 29.8],
      pop: 2.2,
      forces: 38,
      econ: 7,
      note: 'Primary petroleum basin (Zillah, Awjila) plus the Tripoli mortar park, Zella mechanised group, and Green Node deep-desert Ranger QRF.',
    },
    {
      id: 'egypt',
      name: 'Egypt Protectorate',
      side: 'compact',
      p: [30.8, 29.5],
      pop: 9.6,
      forces: 42,
      econ: 5,
      note: 'Demographic & grain scale layer under light oversight — Alexandria precision workshops, Nile grain barges, and Suez Canal watch.',
    },
    {
      id: 'tunisia',
      name: 'Tunisia & Cap Bon',
      side: 'compact',
      p: [10.1, 36.2],
      pop: 3.4,
      forces: 24,
      econ: 4,
      note: 'Guaranteed Compact ally anchoring Cap Bon, Bizerte naval anchorage, and the Gafsa–Tozeur southern desert screen.',
    },
    {
      id: 'levant',
      name: 'Crete, Levant & Red Sea',
      side: 'compact',
      p: [29.8, 34.0],
      pop: 2.8,
      forces: 34,
      econ: 4,
      note: '3rd Legion (Vidmar) jet & amphibious staging on Crete, Nicosia compound, Lebanon stop-line, and Tabuk Red Sea plateau access.',
    },
    {
      id: 'greece',
      name: 'Greece & North Aegean',
      side: 'greece',
      p: [22.8, 39.8],
      pop: 3.8,
      forces: 62,
      econ: 4,
      note: 'Field army invested at Edirne with Komotini reserve and Thessaloniki railhead. Growing financial & munitions dependency on Compact factors.',
    },
    {
      id: 'turkey-w',
      name: 'Turkish Thrace & Straits',
      side: 'turkey',
      p: [27.8, 41.5],
      pop: 3.4,
      forces: 205,
      econ: 5,
      note: '1st Army, III Corps, Edirne garrison & Relief Force entrenched from Yambol to the Dardanelles, fed by nightly Black Sea convoys.',
    },
    {
      id: 'turkey',
      name: 'Anatolia & Plateau',
      side: 'turkey',
      p: [32.8, 39.2],
      pop: 12.8,
      forces: 135,
      econ: 6,
      note: 'Mobilised Anatolian heartland behind the Straits — 2nd Army at Ankara, İzmir coastal corps, Taurus watch, and Sinop Black Sea flotilla.',
    },
    {
      id: 'france',
      name: 'France & Rhône',
      side: 'france',
      p: [4.2, 45.2],
      pop: 16.5,
      forces: 140,
      econ: 8,
      note: 'Fos-sur-Mer refining hub, Toulon battle fleet, Rhône mechanised corps, Algiers squadron, and Bayonne–Lisbon convoy lifeline.',
    },
    {
      id: 'spain',
      name: 'Spain & Iberia',
      side: 'spain',
      p: [-3.4, 40.2],
      pop: 11.4,
      forces: 125,
      econ: 7,
      note: 'Bilbao steel, Catalan Armoured Corps facing Cap de Creus, Cartagena & Ferrol fleets, and Cádiz–Tangier proxy arms pipeline.',
    },
    {
      id: 'hungary',
      name: 'Hungary & Danube Plain',
      side: 'other',
      p: [19.8, 47.1],
      pop: 5.8,
      forces: 68,
      econ: 5,
      note: 'Pannonian partition partner fielding Danube Watch and Transylvanian crest corps along the northern Romanian border.',
    },
  ];
}

export function buildIteration124Age(baseAge: AgeEra): AgeEra {
  const cloned = clone(baseAge);

  // 1) Enrich baseline units + append theatre-wide formations
  const enrichedUnits: MilitaryUnit[] = cloned.units.map((u) => {
    const patch = UNIT_ENRICHMENTS[u.label];
    if (!patch) return u;
    return {
      ...u,
      strength: patch.strength,
      notes: patch.notes,
      rangeKm: patch.rangeKm ?? u.rangeKm,
    };
  });

  ADDITIONAL_UNITS.forEach((u, idx) => {
    enrichedUnits.push({
      ...u,
      id: `unit-it2-${idx + 1}`,
    });
  });

  // 2) Reconcile maritime routes & cargo lanes so sea corridors follow water channels
  const reconciledLines: MapLine[] = cloned.lines.map((line) => {
    if (line.category === 'route' && RECONCILED_SEA_ROUTES[line.label]) {
      return { ...line, pts: RECONCILED_SEA_ROUTES[line.label] };
    }
    if (line.category === 'cargo' && RECONCILED_CARGO_PATHS[line.label]) {
      return { ...line, pts: RECONCILED_CARGO_PATHS[line.label] };
    }
    return line;
  });

  EXTRA_TRADE_LINES.forEach((l, idx) => {
    reconciledLines.push({
      ...l,
      id: `line-it2-${idx + 1}`,
    });
  });

  // 3) Reconciled Formation Groups
  const groups: EntityGroup[] = [...(cloned.groups || [])];
  const findUnitId = (label: string) => enrichedUnits.find((u) => u.label === label)?.id;

  const aegeanFleetIds = ['9 Flt — carriers', '7 Flt · Radič', '8 Flt · Kovač']
    .map(findUnitId)
    .filter(Boolean) as string[];
  if (aegeanFleetIds.length >= 2) {
    const grpId = 'grp-aegean-taskforce';
    groups.push({
      id: grpId,
      name: 'Aegean Naval Command (7th–9th Flts)',
      kind: 'formation',
      side: 'compact',
      members: aegeanFleetIds.map((id) => ({ kind: 'unit', id })),
      collapsed: false,
      notes: 'Carrier & cruiser blockade cordoning the Dardanelles and Dodecanese.',
      reviewStatus: 'canon',
    });
    for (const u of enrichedUnits) {
      if (aegeanFleetIds.includes(u.id)) u.groupId = grpId;
    }
  }

  const turkishFrontIds = ['1st Army', 'III Corps', 'Relief Force']
    .map(findUnitId)
    .filter(Boolean) as string[];
  if (turkishFrontIds.length >= 2) {
    const grpId = 'grp-turkey-thrace-front';
    groups.push({
      id: grpId,
      name: 'Turkish Western Army Group',
      kind: 'formation',
      side: 'turkey',
      members: turkishFrontIds.map((id) => ({ kind: 'unit', id })),
      collapsed: false,
      notes: 'Main Turkish field forces holding the Yambol–Strandzha–Lüleburgaz lines.',
      reviewStatus: 'canon',
    });
    for (const u of enrichedUnits) {
      if (turkishFrontIds.includes(u.id)) u.groupId = grpId;
    }
  }

  // 4) Additional Relational Supply & Command Links
  const edges: GraphEdge[] = [...(cloned.edges || [])];
  const syracuseId = findUnitId('2nd Legion — Syracuse');
  const maltaId = findUnitId('Malta Fortress Grp');
  const thraceCmdId = findUnitId('Thrace Cmd');
  const ploiestiGuardId = findUnitId('Ploiești Oil Guard');
  const alexGarId = findUnitId('Alexandria Prot. Gar.');
  const suezId = findUnitId('Suez Canal Watch');

  if (syracuseId && maltaId) {
    edges.push({
      id: 'edge-it2-1',
      relation: 'commands',
      fromKind: 'unit',
      fromId: syracuseId,
      toKind: 'unit',
      toId: maltaId,
      label: 'Central Med Hinge Command',
    });
  }
  if (ploiestiGuardId && thraceCmdId) {
    edges.push({
      id: 'edge-it2-2',
      relation: 'supplies',
      fromKind: 'unit',
      fromId: ploiestiGuardId,
      toKind: 'unit',
      toId: thraceCmdId,
      label: 'Romanian Fuel Lifeline',
      weight: 90,
    });
  }
  if (alexGarId && suezId) {
    edges.push({
      id: 'edge-it2-3',
      relation: 'supplies',
      fromKind: 'unit',
      fromId: alexGarId,
      toKind: 'unit',
      toId: suezId,
      label: 'Delta–Canal Logistics',
      weight: 85,
    });
  }

  return {
    ...cloned,
    id: 'age-y124-iter2',
    name: 'Spring, Year 124 — Iteration II',
    eraLabel: 'Y124 · Reconciled Atlas',
    summary:
      'Expanded & reconciled Spring Year 124 — water-routed sea corridors, complete Mediterranean–European forces (64 counters), and filled numeric stats across all 15 powers and 14 regions.',
    meta: {
      ...cloned.meta,
      title: 'Thrace — Year 124 (Iteration II)',
      turnLabel: 'Spring, Year 124 — Iteration II (Reconciled)',
      year: 124,
      season: 'spring',
      scripTrust: 8,
      notes:
        'Full cartographic reconciliation: sea lanes follow real maritime straits, all powers & regions carry consistent numeric baselines, and every theatre displays its active formations.',
    },
    units: enrichedUnits,
    lines: reconciledLines,
    groups,
    edges,
    powers: buildReconciledPowers(),
    regions: buildReconciledRegions(),
  };
}
