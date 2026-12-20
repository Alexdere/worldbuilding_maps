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
      n.category === 'site'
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
    if (l.category === 'front' || l.category === 'axis' || l.category === 'supply' || l.category === 'rail' || l.category === 'route') {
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
    if (z.category === 'fourthZone' || z.category === 'agri') return false;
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
      subtitle: 'Focused Operational Set · Compact vs. Turkey & Greece',
      briefing:
        'Only the Thrace & North Aegean theater is loaded. Compact mechanized spearheads face Turkish river-line fortifications along the Maritsa while Greek flank detachments guard the coastal rail. Use Fog of War to play from one faction’s seat or run as GM.',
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
          description: 'Prevent flanking landings across the Gallipoli narrows.',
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
          summary: 'Theater initialized — Maritsa line quiet before dawn; forward depots stocked.',
        },
      ],
      updatedAt: now,
    },
    {
      id: 'scen-west-med-escort',
      name: 'Western Med & Atlantic Gate',
      subtitle: 'Maritime & Escort Set · Spain, France & The Compact',
      briefing:
        'A clean naval and coastal theater stretching from the Atlantic approaches outside Gibraltar across Cap de Creus to the Tyrrhenian Sea. Ideal for convoy escort wargaming, naval pickets, and air-range duels without Eastern front clutter.',
      ageId,
      bounds: [-10.5, 33.5, 16.5, 45.5],
      defaultView: { lon: 2.5, lat: 39.2, zoom: 2.3 },
      includedFactions: ['compact', 'spain', 'france'] as FactionId[],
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
          title: 'Control the Strait of Gibraltar',
          description: 'Maintain Atlantic convoy passage through the western narrows.',
          lon: -5.35,
          lat: 36.14,
          controlSide: 'spain',
          completed: false,
        },
        {
          id: 'obj-capdecreus',
          title: 'Defend Cap de Creus Fortress',
          description: 'Keep the subterranean submarine galleries operational.',
          lon: 3.31,
          lat: 42.32,
          controlSide: 'compact',
          completed: false,
        },
        {
          id: 'obj-sicily',
          title: 'Hold the Sicilian Narrows',
          description: 'Anchor the central Mediterranean shipping screen.',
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
          summary: 'Atlantic escort group approaching Gibraltar; western coastal pickets on alert.',
        },
      ],
      updatedAt: now,
    },
  ];
}
