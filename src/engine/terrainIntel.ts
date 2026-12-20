export type TerrainCategoryKey = 'hydrology' | 'landforms' | 'transport' | 'settlements';

export interface GeoBox {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

export interface TerrainFeatureItem {
  id: string;
  category: TerrainCategoryKey;
  subtype: string;
  name: string;
  detail?: string;
  distanceKm: number;
  direction: string;
  lat: number;
  lon: number;
}

export interface TerrainIntelReport {
  lat: number;
  lon: number;
  radiusKm: number;
  elevationAvailable: boolean;
  osmDegraded: boolean;
  profile: {
    centerElevationM: number;
    minElevationM: number;
    maxElevationM: number;
    reliefM: number;
    avgSlopePct: number;
    dominantAspect: string;
    terrainClass: string;
    defenseBonus: number;
    armorMobility: 'Open' | 'Mixed' | 'Restricted' | 'Chokepoint';
    logisticsScore: number;
    tacticalBrief: string;
    compassElevations: Record<string, number>;
  };
  counts: {
    hydrology: number;
    landforms: number;
    transport: number;
    settlements: number;
    bridges: number;
    roads: number;
    rail: number;
  };
  features: TerrainFeatureItem[];
  sources: string[];
}

export async function fetchTerrainIntel(
  lat: number,
  lon: number,
  radiusKm = 10
): Promise<TerrainIntelReport> {
  const url = `/api/terrain-intel?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&radiusKm=${radiusKm}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Terrain intel scan failed.');
  }
  return (await resp.json()) as TerrainIntelReport;
}

export function formatTerrainFactSheetNotes(report: TerrainIntelReport): string {
  const p = report.profile;
  const byCat = (cat: TerrainCategoryKey) =>
    report.features
      .filter((f) => f.category === cat)
      .slice(0, 4)
      .map((f) => `${f.name}${f.detail ? ` (${f.detail})` : ''}`)
      .join(', ');

  const lines = [
    `[Terrain Intel · ${report.lat.toFixed(3)}°N, ${report.lon.toFixed(3)}°E · ${report.radiusKm}km scan]`,
    `Class: ${p.terrainClass} | Elev: ${p.centerElevationM}m (Range ${p.minElevationM}–${p.maxElevationM}m, Slope ${p.avgSlopePct}%)`,
    `Wargame: +${p.defenseBonus} Defense · Mobility: ${p.armorMobility} · Logistics: ${p.logisticsScore}/10`,
  ];

  const hydro = byCat('hydrology');
  const land = byCat('landforms');
  const trans = byCat('transport');
  const sites = byCat('settlements');
  if (hydro) lines.push(`Water/Crossings: ${hydro}`);
  if (land) lines.push(`Landforms: ${land}`);
  if (trans) lines.push(`Roads/Rail/Ports: ${trans}`);
  if (sites) lines.push(`Nearby Sites: ${sites}`);

  return lines.join('\n');
}

export function computeGeoBoxDimensionsKm(box: GeoBox): {
  widthKm: number;
  heightKm: number;
  centerLon: number;
  centerLat: number;
  suggestedScanRadiusKm: number;
} {
  const centerLat = (box.minLat + box.maxLat) / 2;
  const centerLon = (box.minLon + box.maxLon) / 2;
  const heightKm = Math.abs(box.maxLat - box.minLat) * 111.32;
  const widthKm =
    Math.abs(box.maxLon - box.minLon) * 111.32 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));
  const diagRadius = Math.hypot(widthKm, heightKm) / 2;
  return {
    widthKm,
    heightKm,
    centerLon,
    centerLat,
    suggestedScanRadiusKm: Math.max(3, Math.min(25, Math.round(diagRadius))),
  };
}
