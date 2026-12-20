import { haversineKm } from '../utils/geo';
import type { AgeEra, FactionId, LonLat, WargameScenario } from './types';

function inBounds(lon: number, lat: number, bounds: [number, number, number, number]): boolean {
  const [minLon, minLat, maxLon, maxLat] = bounds;
  return lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat;
}

function polylineIntersectsBounds(pts: LonLat[], bounds: [number, number, number, number]): boolean {
  return pts.some(([lon, lat]) => inBounds(lon, lat, bounds));
}

/**
 * Projects a full AgeEra down to ONLY the subset brought into a focused WargameScenario:
 * - Filters units, nodes, lines, coupled fronts, zones, groups, and edges to the scenario's theater & factions.
 * - Optionally enforces Fog of War: when `playerFaction !== 'gm'` and `fogOfWar` is enabled,
 *   opposing units outside `reconRadiusKm` of any friendly unit or friendly base/airfield/place are hidden.
 */
export function buildScenarioAgeSlice(
  age: AgeEra,
  scenario: WargameScenario
): {
  slicedAge: AgeEra;
  hiddenEnemyCount: number;
  totalTheaterUnits: number;
} {
  const factionSet = new Set<string>(scenario.includedFactions);
  const explicitUnits = new Set(scenario.includedUnitIds || []);
  const explicitNodes = new Set(scenario.includedNodeIds || []);
  const explicitFronts = new Set(scenario.includedFrontIds || []);
  const explicitLines = new Set(scenario.includedLineIds || []);

  // 1. Units in scenario scope
  const theaterUnits = age.units.filter((u) => {
    if (explicitUnits.size > 0) return explicitUnits.has(u.id);
    const matchesFaction = factionSet.size === 0 || factionSet.has(u.side);
    return matchesFaction && inBounds(u.lon, u.lat, scenario.bounds);
  });

  // 2. Nodes in scenario scope
  const theaterNodes = age.nodes.filter((n) => {
    if (explicitNodes.size > 0) return explicitNodes.has(n.id);
    if (!inBounds(n.lon, n.lat, scenario.bounds)) return false;
    if (n.category === 'place') return (n.tier ?? 2) <= 2;
    if (
      n.category === 'base' ||
      n.category === 'fort' ||
      n.category === 'airfield' ||
      n.category === 'depot' ||
      n.category === 'crossing' ||
      n.category === 'site' ||
      n.category === 'oil'
    ) {
      return !n.faction || factionSet.size === 0 || factionSet.has(n.faction);
    }
    return false;
  });

  // 3. Optional Fog of War spotting filter for opposing units
  let visibleUnits = theaterUnits;
  let hiddenEnemyCount = 0;

  if (scenario.fogOfWar && scenario.playerFaction !== 'gm') {
    const friendlyAnchors: LonLat[] = [];
    for (const u of theaterUnits) {
      if (u.side === scenario.playerFaction) friendlyAnchors.push([u.lon, u.lat]);
    }
    for (const n of theaterNodes) {
      if (n.faction === scenario.playerFaction) friendlyAnchors.push([n.lon, n.lat]);
    }

    const radius = Math.max(40, scenario.reconRadiusKm || 180);
    visibleUnits = theaterUnits.filter((u) => {
      if (u.side === scenario.playerFaction) return true;
      if (friendlyAnchors.length === 0) return false;
      const spotted = friendlyAnchors.some(
        ([alon, alat]) => haversineKm([alon, alat], [u.lon, u.lat]) <= radius
      );
      if (!spotted) hiddenEnemyCount++;
      return spotted;
    });
  }

  const visibleUnitIds = new Set(visibleUnits.map((u) => u.id));
  const visibleNodeIds = new Set(theaterNodes.map((n) => n.id));

  // 4. Lines & Coupled Fronts in scope
  const theaterLines = age.lines.filter((l) => {
    if (explicitLines.size > 0) return explicitLines.has(l.id);
    if (!polylineIntersectsBounds(l.pts, scenario.bounds)) return false;
    if (
      l.category === 'front' ||
      l.category === 'axis' ||
      l.category === 'supply' ||
      l.category === 'rail' ||
      l.category === 'route' ||
      l.category === 'border' ||
      l.category === 'draftLine'
    ) {
      return !l.side || factionSet.size === 0 || factionSet.has(l.side);
    }
    return false;
  });

  const theaterFronts = (age.coupledFronts || []).filter((cf) => {
    if (explicitFronts.size > 0) return explicitFronts.has(cf.id);
    return polylineIntersectsBounds(cf.arcPts, scenario.bounds);
  });

  // 5. Groups & Graph edges whose members are inside the scenario slice
  const theaterGroups = (age.groups || []).filter((g) =>
    g.members.some((m) =>
      m.kind === 'unit' ? visibleUnitIds.has(m.id) : visibleNodeIds.has(m.id)
    )
  );
  const visibleGroupIds = new Set(theaterGroups.map((g) => g.id));

  const theaterEdges = (age.edges || []).filter((e) => {
    const hasFrom =
      (e.fromKind === 'unit' && visibleUnitIds.has(e.fromId)) ||
      (e.fromKind === 'node' && visibleNodeIds.has(e.fromId)) ||
      (e.fromKind === 'group' && visibleGroupIds.has(e.fromId));
    const hasTo =
      (e.toKind === 'unit' && visibleUnitIds.has(e.toId)) ||
      (e.toKind === 'node' && visibleNodeIds.has(e.toId)) ||
      (e.toKind === 'group' && visibleGroupIds.has(e.toId));
    return hasFrom && hasTo;
  });

  // 6. Zones intersecting bounds (clean subset — exclude lore clutter)
  const theaterZones = age.zones.filter((z) => {
    if (z.category === 'agri') return false;
    if (z.pts && z.pts.length >= 3) return polylineIntersectsBounds(z.pts, scenario.bounds);
    return false;
  });

  return {
    slicedAge: {
      ...age,
      units: visibleUnits,
      nodes: theaterNodes,
      lines: theaterLines,
      coupledFronts: theaterFronts,
      groups: theaterGroups,
      edges: theaterEdges,
      zones: theaterZones,
      regions: age.regions.filter((r) => inBounds(r.p[0], r.p[1], scenario.bounds)),
      powers: age.powers.filter((p) => inBounds(p.p[0], p.p[1], scenario.bounds)),
    },
    hiddenEnemyCount,
    totalTheaterUnits: theaterUnits.length,
  };
}

export function createStarterScenarios(ageId: string): WargameScenario[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'scen-thrace-thaw',
      name: 'Thrace Frontier — The Spring Thaw',
      subtitle: 'Focused Operational Set · Strelci Armies vs. Turkish 1st Army',
      briefing:
        'Only the Thrace & North Aegean theater is loaded. 1st Strelci Army, 2nd Strelci Corps, Contract Regiments (F.L.), and 3rd Naval Legion carriers (Bora, Jugo, Tramontana) poise against entrenched Turkish divisions along the Maritsa–Strandzha front.',
      ageId,
      bounds: [21.5, 38.2, 31.2, 43.2],
      defaultView: { lon: 26.4, lat: 41.0, zoom: 5.4 },
      includedFactions: ['compact', 'turkey', 'greece'] as FactionId[],
      includedUnitIds: [],
      includedNodeIds: [],
      includedFrontIds: [],
      includedLineIds: [],
      playerFaction: 'gm',
      fogOfWar: false,
      reconRadiusKm: 165,
      turnNumber: 1,
      phase: 'briefing',
      objectives: [
        {
          id: 'obj-edirne',
          title: 'Hold the Maritsa Crossings (Edirne)',
          description: 'Control the railhead and river approaches west of Istanbul.',
          lon: 26.56,
          lat: 41.68,
          controlSide: 'turkey',
          completed: false,
        },
        {
          id: 'obj-alex',
          title: 'Secure Alexandroupolis Port',
          description: 'Keep the Aegean maritime supply corridor open.',
          lon: 25.87,
          lat: 40.85,
          controlSide: 'greece',
          completed: false,
        },
        {
          id: 'obj-straits',
          title: 'Guard the Dardanelles Hinge',
          description: 'Prevent flanking landings by 3rd Naval Legion across Gallipoli.',
          lon: 26.41,
          lat: 40.15,
          controlSide: 'turkey',
          completed: false,
        },
      ],
      turnLog: [
        {
          id: 'tlog-init-1',
          turn: 1,
          phase: 'briefing',
          timestamp: now,
          summary: 'Theater initialized — Maritsa line quiet before dawn; Strelci rail depots stocked.',
        },
      ],
      updatedAt: now,
    },
    {
      id: 'scen-biskra-ring',
      name: 'Operation Biskra — The Containment Ring',
      subtitle: 'Sahara Lattice & Kabyle Littoral · The Dux, France & Aurès Rim',
      briefing:
        'Focused desert-and-littoral theater covering the Biskra octagonal road fort, Junction 3/38 (12,444), Hassi Messaoud oilfield, Ghadames Fwd HQ, and French coastal holdings from Dellys to Skikda. Decide whether to commit the contingency relief column along the proposed Biskra–Béjaïa line.',
      ageId,
      bounds: [1.5, 29.0, 14.5, 37.8],
      defaultView: { lon: 7.4, lat: 33.4, zoom: 3.4 },
      includedFactions: ['compact', 'france', 'other'] as FactionId[],
      includedUnitIds: [],
      includedNodeIds: [],
      includedFrontIds: [],
      includedLineIds: [],
      playerFaction: 'gm',
      fogOfWar: false,
      reconRadiusKm: 190,
      turnNumber: 1,
      phase: 'briefing',
      objectives: [
        {
          id: 'obj-biskra',
          title: 'Hold Biskra Containment Octagon',
          description: 'Keep the axial bushplane runway and counter-mortar rings operational (double-click fort to view blueprint).',
          lon: 5.73,
          lat: 34.72,
          controlSide: 'compact',
          completed: false,
        },
        {
          id: 'obj-j338',
          title: 'Protect Junction 3/38 & Hassi Messaoud',
          description: 'Safeguard the Lattice convoy switchyard and crude pipelines.',
          lon: 6.05,
          lat: 31.65,
          controlSide: 'compact',
          completed: false,
        },
        {
          id: 'obj-bejaia',
          title: 'Link to French Béjaïa Coast',
          description: 'Coordinate with Dellys–Skikda Coastal Corps to close the Aurès corridor.',
          lon: 5.08,
          lat: 36.75,
          controlSide: 'france',
          completed: false,
        },
      ],
      turnLog: [
        {
          id: 'tlog-init-biskra',
          turn: 1,
          phase: 'briefing',
          timestamp: now,
          summary: 'Dux Fwd HQ at Ghadames signals rising Aurès pressure; Biskra–Béjaïa contingency column stands by.',
        },
      ],
      updatedAt: now,
    },
    {
      id: 'scen-southern-picket',
      name: 'The Southern Picket — Deep Fezzan Sweep',
      subtitle: 'Fog-of-War Recon Set · Rangers, Gary’s DISA & Ghat Massing',
      briefing:
        'Fog of War is ENABLED from the Compact seat (230 km spotting radius). Long-range Rangers at Fort Gardel and DISA intercepts from Gary’s Neon Bar monitor Dynastic militia and bush aircraft massing near Ghat while keeping The Dynasty’s Compound sealed.',
      ageId,
      bounds: [5.5, 22.8, 16.0, 29.8],
      defaultView: { lon: 10.4, lat: 25.8, zoom: 4.1 },
      includedFactions: ['compact', 'other'] as FactionId[],
      includedUnitIds: [],
      includedNodeIds: [],
      includedFrontIds: [],
      includedLineIds: [],
      playerFaction: 'compact',
      fogOfWar: true,
      reconRadiusKm: 230,
      turnNumber: 1,
      phase: 'orders',
      objectives: [
        {
          id: 'obj-gardel',
          title: 'Hold Fort Gardel Picket Bastion',
          description: 'Prevent infiltrators from bypassing the Tassili escarpment.',
          lon: 9.45,
          lat: 24.55,
          controlSide: 'compact',
          completed: false,
        },
        {
          id: 'obj-ghat',
          title: 'Scout Ghat Airfield & Militia Massing',
          description: 'Push Ranger recon within spotting range to confirm Dynastic aircraft count.',
          lon: 10.18,
          lat: 24.96,
          controlSide: 'other',
          completed: false,
        },
        {
          id: 'obj-garys',
          title: 'Keep Gary’s Neon Bar (DISA) Online',
          description: 'Protect the Fezzan signals relay and Sharara fuel road.',
          lon: 11.2,
          lat: 26.8,
          controlSide: 'compact',
          completed: false,
        },
      ],
      turnLog: [
        {
          id: 'tlog-init-picket',
          turn: 1,
          phase: 'orders',
          timestamp: now,
          summary: 'Gary’s Neon Bar intercepts unscheduled bushplane takeoffs south of Ghat; Rangers deploy from Fort Gardel.',
        },
      ],
      updatedAt: now,
    },
    {
      id: 'scen-west-med-escort',
      name: 'Western Med & Atlantic Gate',
      subtitle: 'Maritime & Escort Set · Spain, France & 2nd Naval Legion',
      briefing:
        'A clean naval and coastal theater stretching from Ferrol and Lisbon across Sevilla’s tank works, Cap de Creus, Fos-sur-Mer, and Syracuse. Ideal for convoy escort wargaming, Pyrenees armour standoffs, and Cádiz–Tangier interdiction.',
      ageId,
      bounds: [-10.5, 33.5, 16.5, 45.5],
      defaultView: { lon: 2.5, lat: 39.2, zoom: 2.3 },
      includedFactions: ['compact', 'spain', 'france', 'other'] as FactionId[],
      includedUnitIds: [],
      includedNodeIds: [],
      includedFrontIds: [],
      includedLineIds: [],
      playerFaction: 'gm',
      fogOfWar: false,
      reconRadiusKm: 260,
      turnNumber: 1,
      phase: 'briefing',
      objectives: [
        {
          id: 'obj-gibraltar',
          title: 'Control the Cádiz–Tangier Pipeline',
          description: 'Interdict or escort Sevilla armour shipments crossing to Morocco.',
          lon: -5.82,
          lat: 35.9,
          controlSide: 'spain',
          completed: false,
        },
        {
          id: 'obj-capdecreus',
          title: 'Defend Cap de Creus Fortress Hinge',
          description: 'Anchor the Gulf of Lion against Spain’s Catalan Armoured Corps.',
          lon: 3.26,
          lat: 42.38,
          controlSide: 'compact',
          completed: false,
        },
        {
          id: 'obj-sicily',
          title: 'Hold the Sicilian Narrows (2nd Naval Legion)',
          description: 'Anchor Malta and Syracuse to keep Libyan crude flowing to Fos.',
          lon: 14.51,
          lat: 35.9,
          controlSide: 'compact',
          completed: false,
        },
      ],
      turnLog: [
        {
          id: 'tlog-init-2',
          turn: 1,
          phase: 'briefing',
          timestamp: now,
          summary: 'Bayonne escort group bound for Lisbon; Ferrol cruisers shadowing offshore.',
        },
      ],
      updatedAt: now,
    },
  ];
}
