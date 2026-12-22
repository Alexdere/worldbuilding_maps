import { lonLatToXY, PROJ } from '../utils/geo';
import { QUALITY_WIDTH_PX, type BaseMapQuality } from './config';
import type { LonLat, MapStyleId } from './types';

export interface CompiledGeoData {
  land: Path2D[];
  landCombined: Path2D;
  landFine: Path2D[];
  lakes: Path2D[];
  rivers: Path2D[];
  ranges: { path: Path2D; name: string }[];
  world: Path2D[];
  worldCombined: Path2D;
  worldB: Path2D[];
  worldN: [string, number, number][];
  reliefRect: [number, number, number, number];
}

// World-canvas padding margins covering expanded Europe, Atlantic, Sahel, Horn, Caspian & Urals
export const BAKE_PAD_X = 380;
export const BAKE_PAD_Y = 300;
export const BAKE_WORLD_W = PROJ.vw + BAKE_PAD_X * 2;
export const BAKE_WORLD_H = PROJ.vh + BAKE_PAD_Y * 2;

export interface ResourceProvince {
  name: string;
  kind: 'oil' | 'mineral' | 'grain' | 'timber';
  lon: number;
  lat: number;
  rx: number;
  ry: number;
  rot?: number;
}

export const RESOURCE_PROVINCES: ResourceProvince[] = [
  // Oil & Gas Basins
  { name: 'Persian Gulf Crude', kind: 'oil', lon: 49.5, lat: 28.5, rx: 5.5, ry: 3.4, rot: -0.4 },
  { name: 'Baku & Caspian Oil', kind: 'oil', lon: 49.8, lat: 40.4, rx: 3.2, ry: 2.0, rot: -0.2 },
  { name: 'Kirkuk–Mosul', kind: 'oil', lon: 43.8, lat: 35.6, rx: 2.5, ry: 1.5, rot: -0.3 },
  { name: 'Sirte Oil Basin', kind: 'oil', lon: 19.2, lat: 29.2, rx: 4.0, ry: 2.2, rot: 0.1 },
  { name: 'Ploiești Oil', kind: 'oil', lon: 26.0, lat: 45.0, rx: 1.9, ry: 1.1, rot: 0 },
  { name: 'Hassi Messaoud', kind: 'oil', lon: 6.0, lat: 31.6, rx: 3.6, ry: 2.1, rot: 0.2 },
  { name: 'North Sea Shelf', kind: 'oil', lon: 2.2, lat: 57.2, rx: 3.2, ry: 2.4, rot: -0.15 },
  // Iron, Coal & Heavy Metallurgy
  { name: 'Ruhr–Lorraine Steel', kind: 'mineral', lon: 7.2, lat: 50.8, rx: 3.4, ry: 1.8, rot: 0.1 },
  { name: 'Silesian Coal', kind: 'mineral', lon: 18.8, lat: 50.4, rx: 2.6, ry: 1.4, rot: -0.1 },
  { name: 'Donbas Coal & Iron', kind: 'mineral', lon: 37.8, lat: 48.2, rx: 3.4, ry: 1.7, rot: 0.05 },
  { name: 'Atlas Phosphates', kind: 'mineral', lon: -6.2, lat: 32.6, rx: 3.5, ry: 1.6, rot: -0.35 },
  { name: 'Anatolian Chrome', kind: 'mineral', lon: 31.8, lat: 39.2, rx: 3.4, ry: 1.6, rot: 0.05 },
  { name: 'Asturias & Bilbao Iron', kind: 'mineral', lon: -4.2, lat: 43.1, rx: 2.5, ry: 1.1, rot: 0 },
  // Strategic Breadbaskets & River Agriculture
  { name: 'Black Earth Grain', kind: 'grain', lon: 31.8, lat: 48.6, rx: 6.2, ry: 2.6, rot: -0.05 },
  { name: 'Danubian Plain', kind: 'grain', lon: 22.8, lat: 45.2, rx: 4.4, ry: 1.7, rot: 0.1 },
  { name: 'Po Valley', kind: 'grain', lon: 10.6, lat: 45.1, rx: 2.6, ry: 1.1, rot: 0.05 },
  { name: 'Nile Delta & Valley', kind: 'grain', lon: 31.1, lat: 29.2, rx: 1.7, ry: 3.4, rot: -0.1 },
  { name: 'Paris Basin Wheat', kind: 'grain', lon: 2.4, lat: 48.3, rx: 3.6, ry: 1.9, rot: 0 },
  { name: 'Tigris–Euphrates', kind: 'grain', lon: 44.6, lat: 32.4, rx: 2.4, ry: 2.6, rot: -0.5 },
  // Timber & Northern Watersheds
  { name: 'Nordic Timber', kind: 'timber', lon: 15.0, lat: 60.5, rx: 5.5, ry: 2.4, rot: 0.2 },
  { name: 'Carpathian Timber', kind: 'timber', lon: 24.4, lat: 47.4, rx: 2.6, ry: 1.6, rot: -0.4 },
];

export interface WeatherStream {
  label: string;
  kind: 'warm_current' | 'cold_current' | 'wind_west' | 'wind_trade' | 'wind_etesian';
  pts: LonLat[];
}

export const WEATHER_STREAMS: WeatherStream[] = [
  {
    label: 'North Atlantic Drift',
    kind: 'warm_current',
    pts: [[-20, 44], [-14, 48], [-9, 52], [-4, 57], [3, 60]],
  },
  {
    label: 'Canary Current',
    kind: 'cold_current',
    pts: [[-11, 41], [-12.5, 35], [-15.5, 29], [-18.5, 22], [-20, 15]],
  },
  {
    label: 'Atlantic Westerlies',
    kind: 'wind_west',
    pts: [[-18, 49], [-8, 50], [4, 51], [16, 52], [28, 51]],
  },
  {
    label: 'Etesian Meltemi',
    kind: 'wind_etesian',
    pts: [[27, 44], [25.5, 40.5], [25.2, 36.8], [26.8, 33.2]],
  },
  {
    label: 'Sahara Harmattan',
    kind: 'wind_trade',
    pts: [[24, 24], [15, 21.5], [5, 19.5], [-6, 17.5], [-16, 15.5]],
  },
  {
    label: 'Red Sea Monsoon',
    kind: 'wind_trade',
    pts: [[56, 15], [49, 13.5], [43, 13.8], [39, 19.5]],
  },
  {
    label: 'Mediterranean Drift',
    kind: 'warm_current',
    pts: [[-5.5, 36.0], [2.0, 37.6], [10.5, 37.8], [18.5, 35.6], [28.0, 34.8], [34.5, 35.4]],
  },
];

interface CacheEntry {
  key: string;
  canvas: HTMLCanvasElement;
  bakeMs: number;
  width: number;
  height: number;
}

const MAX_CACHE_ENTRIES = 6;
const cacheMap = new Map<string, CacheEntry>();
let totalBakeCount = 0;

export function clearBaseMapCache(): void {
  cacheMap.clear();
}

export function getBaseMapCacheStats() {
  return {
    entries: cacheMap.size,
    totalBakes: totalBakeCount,
  };
}

let cachedGrainPattern: CanvasPattern | null = null;
function getTerrainGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (cachedGrainPattern) return cachedGrainPattern;
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 650; i++) {
    const x = rand() * 128;
    const y = rand() * 128;
    const r = rand() < 0.8 ? 0.7 : 1.2;
    tctx.fillStyle = rand() > 0.45 ? 'rgba(232, 224, 214, 0.055)' : 'rgba(12, 16, 24, 0.08)';
    tctx.fillRect(x, y, r, r);
  }
  cachedGrainPattern = ctx.createPattern(tile, 'repeat');
  return cachedGrainPattern;
}

function drawOceanBackground(
  ctx: CanvasRenderingContext2D,
  style: MapStyleId,
  w: number,
  h: number,
  darkMode = false
) {
  if (style === 'pastel_relief') {
    // Always soft dark dusk ocean with gentle pastel steel-indigo depth
    const g = ctx.createRadialGradient(w * 0.46, h * 0.48, w * 0.06, w * 0.5, h * 0.5, w * 0.82);
    g.addColorStop(0, '#223142');
    g.addColorStop(0.55, '#1b2634');
    g.addColorStop(1, '#141c27');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (darkMode) {
    if (style === 'maritime') {
      const g = ctx.createRadialGradient(w * 0.48, h * 0.48, w * 0.05, w * 0.5, h * 0.5, w * 0.78);
      g.addColorStop(0, '#182330');
      g.addColorStop(0.6, '#131c27');
      g.addColorStop(1, '#0e151e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    if (style === 'resource') {
      const g = ctx.createRadialGradient(w * 0.45, h * 0.46, w * 0.05, w * 0.5, h * 0.5, w * 0.75);
      g.addColorStop(0, '#141e29');
      g.addColorStop(0.65, '#101822');
      g.addColorStop(1, '#0b1118');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    if (style === 'biome') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#172633');
      g.addColorStop(0.45, '#1b2e3d');
      g.addColorStop(1, '#13222e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    if (style === 'gallery') {
      const g = ctx.createRadialGradient(w * 0.48, h * 0.48, w * 0.08, w * 0.5, h * 0.5, w * 0.78);
      g.addColorStop(0, '#1e2c38');
      g.addColorStop(0.6, '#17222c');
      g.addColorStop(1, '#111a22');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return;
    }
    // tactical night
    ctx.fillStyle = '#151d26';
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (style === 'maritime') {
    ctx.fillStyle = '#f2f2ea';
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (style === 'resource') {
    const g = ctx.createRadialGradient(w * 0.45, h * 0.46, w * 0.05, w * 0.5, h * 0.5, w * 0.72);
    g.addColorStop(0, '#364958');
    g.addColorStop(0.6, '#2b3b48');
    g.addColorStop(1, '#212e39');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (style === 'biome') {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#5a849e');
    g.addColorStop(0.42, '#6997b2');
    g.addColorStop(0.75, '#598ba8');
    g.addColorStop(1, '#4b7b98');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (style === 'gallery') {
    const g = ctx.createRadialGradient(w * 0.48, h * 0.48, w * 0.08, w * 0.5, h * 0.5, w * 0.75);
    g.addColorStop(0, '#96b5c4');
    g.addColorStop(0.55, '#7e9fb1');
    g.addColorStop(1, '#68879a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  // tactical
  ctx.fillStyle = '#9bb0bd';
  ctx.fillRect(0, 0, w, h);
}

/**
 * Renders and caches the entire continental base map (Europe, Atlantic, Med, Middle East, Africa)
 * onto an offscreen canvas with ZERO rectangular seam between the Mediterranean and the rest of the world!
 */
export function getBakedBaseMap(params: {
  geo: CompiledGeoData;
  style: MapStyleId;
  quality: BaseMapQuality;
  reliefImg: HTMLImageElement | null;
  showRelief: boolean;
  showHydro: boolean;
  showWorldBorders: boolean;
  cleanShowcase: boolean;
  darkMode?: boolean;
}): {
  canvas: HTMLCanvasElement;
  cacheHit: boolean;
  bakeMs: number;
  key: string;
  width: number;
  height: number;
} {
  const {
    geo,
    style,
    quality,
    reliefImg,
    showRelief,
    showHydro,
    showWorldBorders,
    cleanShowcase,
    darkMode = false,
  } = params;

  const targetW = QUALITY_WIDTH_PX[quality];
  const scale = targetW / BAKE_WORLD_W;
  const targetH = Math.round(BAKE_WORLD_H * scale);

  const key = [
    style,
    darkMode ? 'dm1' : 'dm0',
    quality,
    reliefImg ? 'r1' : 'r0',
    showRelief ? '1' : '0',
    showHydro ? '1' : '0',
    showWorldBorders ? '1' : '0',
    cleanShowcase ? 'cs1' : 'cs0',
  ].join('|');

  const existing = cacheMap.get(key);
  if (existing) {
    return {
      canvas: existing.canvas,
      cacheHit: true,
      bakeMs: existing.bakeMs,
      key,
      width: existing.width,
      height: existing.height,
    };
  }

  const t0 = performance.now();
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;

  // 1. Ocean Base
  drawOceanBackground(ctx, style, targetW, targetH, darkMode);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(BAKE_PAD_X, BAKE_PAD_Y);

  // 2. Unified Coastal Shelf / Bathymetry Halo (single seamless 50m world path — zero rectangular seam!)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (style === 'pastel_relief') {
    ctx.strokeStyle = 'rgba(138, 178, 198, 0.14)';
    ctx.lineWidth = 22;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(176, 206, 218, 0.18)';
    ctx.lineWidth = 8;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(206, 218, 224, 0.16)';
    ctx.lineWidth = 2.5;
    ctx.stroke(geo.worldCombined);
  } else if (darkMode) {
    if (style === 'maritime') {
      ctx.strokeStyle = 'rgba(118, 158, 186, 0.16)';
      ctx.lineWidth = 18;
      ctx.stroke(geo.worldCombined);
      ctx.strokeStyle = 'rgba(148, 186, 212, 0.2)';
      ctx.lineWidth = 6;
      ctx.stroke(geo.worldCombined);
    } else if (style === 'biome') {
      ctx.strokeStyle = 'rgba(116, 174, 188, 0.2)';
      ctx.lineWidth = 20;
      ctx.stroke(geo.worldCombined);
    } else if (style === 'gallery') {
      ctx.strokeStyle = 'rgba(156, 188, 204, 0.16)';
      ctx.lineWidth = 16;
      ctx.stroke(geo.worldCombined);
    } else if (style === 'resource') {
      ctx.strokeStyle = 'rgba(110, 148, 178, 0.16)';
      ctx.lineWidth = 14;
      ctx.stroke(geo.worldCombined);
    }
  } else if (style === 'maritime') {
    ctx.strokeStyle = 'rgba(116, 152, 174, 0.24)';
    ctx.lineWidth = 18;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(104, 144, 168, 0.34)';
    ctx.lineWidth = 7;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'biome') {
    ctx.strokeStyle = 'rgba(148, 206, 219, 0.34)';
    ctx.lineWidth = 22;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(196, 232, 234, 0.32)';
    ctx.lineWidth = 8;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'gallery') {
    ctx.strokeStyle = 'rgba(218, 232, 234, 0.38)';
    ctx.lineWidth = 16;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(240, 245, 242, 0.32)';
    ctx.lineWidth = 6;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'resource') {
    ctx.strokeStyle = 'rgba(104, 142, 168, 0.2)';
    ctx.lineWidth = 14;
    ctx.stroke(geo.worldCombined);
  }
  ctx.restore();

  // 3. SEAMLESS UNIFIED CONTINENT FILL
  const seamlessLandPath = geo.worldCombined;

  ctx.save();
  if (style === 'biome') {
    const [, yNorth] = lonLatToXY(15, 62);
    const [, ySouth] = lonLatToXY(15, 10);
    const biomeGrad = ctx.createLinearGradient(0, yNorth, 0, ySouth);
    if (darkMode) {
      // Muted Dark Pastel Biomes — zero bright glare, distinct ecological zones
      biomeGrad.addColorStop(0.0, '#25342d'); // Dusk boreal pine
      biomeGrad.addColorStop(0.24, '#2c3d35'); // Dark pastel sage forest
      biomeGrad.addColorStop(0.42, '#353e34'); // Mediterranean dusky olive
      biomeGrad.addColorStop(0.54, '#3f3b32'); // Anatolian / Maghreb dry slate-ochre
      biomeGrad.addColorStop(0.67, '#473e33'); // Muted Sahara warm taupe
      biomeGrad.addColorStop(0.86, '#43382e'); // Deep dune basins
      biomeGrad.addColorStop(1.0, '#363b30'); // Sahel dusk savanna
    } else {
      biomeGrad.addColorStop(0.0, '#7c9674');
      biomeGrad.addColorStop(0.24, '#95ad83');
      biomeGrad.addColorStop(0.42, '#b6be95');
      biomeGrad.addColorStop(0.54, '#d3c292');
      biomeGrad.addColorStop(0.67, '#e0bc86');
      biomeGrad.addColorStop(0.86, '#d6a972');
      biomeGrad.addColorStop(1.0, '#b5ae7a');
    }
    ctx.fillStyle = biomeGrad;
    ctx.fill(seamlessLandPath);

    ctx.clip(seamlessLandPath);
    const drawBiomeBlob = (lon: number, lat: number, rxDeg: number, ryDeg: number, color: string) => {
      const [cx, cy] = lonLatToXY(lon, lat);
      const rx = rxDeg * PROJ.kx * PROJ.sc;
      const ry = ryDeg * PROJ.sc;
      const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
      rg.addColorStop(0, color);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    if (darkMode) {
      drawBiomeBlob(31.2, 29.5, 2.2, 3.8, 'rgba(98, 152, 114, 0.34)'); // Nile
      drawBiomeBlob(44.5, 33.0, 3.2, 3.6, 'rgba(104, 142, 108, 0.24)'); // Mesopotamia
      drawBiomeBlob(10.0, 46.5, 4.5, 2.0, 'rgba(148, 174, 198, 0.28)'); // Alps
      drawBiomeBlob(43.5, 42.5, 4.2, 1.8, 'rgba(148, 174, 198, 0.24)'); // Caucasus
      drawBiomeBlob(49.5, 33.5, 4.8, 3.5, 'rgba(148, 122, 98, 0.22)'); // Zagros
      drawBiomeBlob(2.0, 23.0, 12.0, 5.5, 'rgba(144, 116, 86, 0.22)'); // Western Sahara
      drawBiomeBlob(46.0, 22.5, 8.5, 5.2, 'rgba(148, 116, 86, 0.24)'); // Arabia
    } else {
      drawBiomeBlob(31.2, 29.5, 2.2, 3.8, 'rgba(92, 138, 86, 0.5)');
      drawBiomeBlob(44.5, 33.0, 3.2, 3.6, 'rgba(118, 146, 94, 0.34)');
      drawBiomeBlob(10.0, 46.5, 4.5, 2.0, 'rgba(240, 240, 236, 0.52)');
      drawBiomeBlob(43.5, 42.5, 4.2, 1.8, 'rgba(232, 232, 228, 0.48)');
      drawBiomeBlob(49.5, 33.5, 4.8, 3.5, 'rgba(182, 148, 108, 0.35)');
      drawBiomeBlob(2.0, 23.0, 12.0, 5.5, 'rgba(218, 168, 102, 0.34)');
      drawBiomeBlob(46.0, 22.5, 8.5, 5.2, 'rgba(216, 162, 98, 0.38)');
    }
  } else if (style === 'resource') {
    ctx.fillStyle = darkMode ? '#1e252f' : '#474c51';
    ctx.fill(seamlessLandPath);
    ctx.clip(seamlessLandPath);

    const resPalette: Record<ResourceProvince['kind'], [string, string]> = darkMode
      ? {
          oil: ['rgba(214, 168, 96, 0.34)', 'rgba(214, 168, 96, 0.0)'],
          mineral: ['rgba(130, 174, 214, 0.32)', 'rgba(130, 174, 214, 0.0)'],
          grain: ['rgba(124, 176, 136, 0.28)', 'rgba(124, 176, 136, 0.0)'],
          timber: ['rgba(94, 154, 134, 0.28)', 'rgba(94, 154, 134, 0.0)'],
        }
      : {
          oil: ['rgba(232, 174, 72, 0.42)', 'rgba(232, 174, 72, 0.0)'],
          mineral: ['rgba(124, 168, 206, 0.38)', 'rgba(124, 168, 206, 0.0)'],
          grain: ['rgba(128, 184, 126, 0.34)', 'rgba(128, 184, 126, 0.0)'],
          timber: ['rgba(88, 148, 118, 0.34)', 'rgba(88, 148, 118, 0.0)'],
        };
    for (const p of RESOURCE_PROVINCES) {
      const [cx, cy] = lonLatToXY(p.lon, p.lat);
      const rx = p.rx * PROJ.kx * PROJ.sc;
      const ry = p.ry * PROJ.sc;
      const rMax = Math.max(rx, ry);
      const [c0, c1] = resPalette[p.kind];
      ctx.save();
      ctx.translate(cx, cy);
      if (p.rot) ctx.rotate(p.rot);
      ctx.scale(rx / rMax, ry / rMax);
      const rg = ctx.createRadialGradient(0, 0, rMax * 0.12, 0, 0, rMax);
      rg.addColorStop(0, c0);
      rg.addColorStop(1, c1);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rMax, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (style === 'gallery') {
    const [, yNorth] = lonLatToXY(15, 62);
    const [, ySouth] = lonLatToXY(15, 10);
    const vellumGrad = ctx.createLinearGradient(0, yNorth, 0, ySouth);
    if (darkMode) {
      vellumGrad.addColorStop(0, '#252c36');
      vellumGrad.addColorStop(0.55, '#29303b');
      vellumGrad.addColorStop(1, '#2d3138');
    } else {
      vellumGrad.addColorStop(0, '#ebe3d0');
      vellumGrad.addColorStop(0.55, '#f0e7d4');
      vellumGrad.addColorStop(1, '#eadbc0');
    }
    ctx.fillStyle = vellumGrad;
    ctx.fill(seamlessLandPath);
  } else if (style === 'pastel_relief') {
    // Soft Dark Pastel Terrain: sage-slate north, dusty plum-slate Med, muted warm-taupe deserts
    const [, yNorth] = lonLatToXY(15, 62);
    const [, ySouth] = lonLatToXY(15, 10);
    const duskGrad = ctx.createLinearGradient(0, yNorth, 0, ySouth);
    duskGrad.addColorStop(0.0, '#2e3a42'); // Dusk boreal blue-sage
    duskGrad.addColorStop(0.28, '#364147'); // Muted slate sage
    duskGrad.addColorStop(0.46, '#3f3f48'); // Soft plum-slate Mediterranean
    duskGrad.addColorStop(0.62, '#494240'); // Warm dusty taupe plateaus
    duskGrad.addColorStop(0.84, '#4c433e'); // Soft Sahara terracotta-ash
    duskGrad.addColorStop(1.0, '#3e423f'); // Sahel muted olive-slate
    ctx.fillStyle = duskGrad;
    ctx.fill(seamlessLandPath);

    ctx.clip(seamlessLandPath);
    // Subtle pastel regional elevation/ecological washes
    const drawPastelGlow = (lon: number, lat: number, rxDeg: number, ryDeg: number, color: string) => {
      const [cx, cy] = lonLatToXY(lon, lat);
      const rx = rxDeg * PROJ.kx * PROJ.sc;
      const ry = ryDeg * PROJ.sc;
      const rMax = Math.max(rx, ry);
      const rg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rMax);
      rg.addColorStop(0, color);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(rx / rMax, ry / rMax);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rMax, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawPastelGlow(10.0, 46.5, 5.2, 2.2, 'rgba(202, 188, 198, 0.28)'); // Alps dusty pearl-lavender
    drawPastelGlow(43.5, 42.5, 5.0, 2.1, 'rgba(202, 188, 198, 0.24)'); // Caucasus
    drawPastelGlow(25.2, 46.2, 3.6, 2.6, 'rgba(182, 166, 178, 0.2)'); // Carpathians
    drawPastelGlow(21.5, 41.2, 4.0, 3.2, 'rgba(186, 168, 160, 0.18)'); // Balkans & Pindus
    drawPastelGlow(33.5, 39.2, 6.2, 2.8, 'rgba(206, 178, 160, 0.2)'); // Anatolian Plateau
    drawPastelGlow(50.5, 32.8, 6.5, 4.0, 'rgba(204, 172, 154, 0.22)'); // Zagros & Iran
    drawPastelGlow(-4.2, 32.5, 6.0, 2.4, 'rgba(198, 166, 152, 0.22)'); // Atlas
    drawPastelGlow(31.2, 29.5, 2.0, 3.6, 'rgba(136, 178, 154, 0.22)'); // Nile sage
    drawPastelGlow(39.0, 9.0, 6.0, 4.5, 'rgba(192, 172, 162, 0.2)'); // Ethiopian Highlands
    drawPastelGlow(14.5, 61.5, 6.5, 4.0, 'rgba(176, 196, 206, 0.2)'); // Scandinavian uplands

    // Tactile micro-grain so flat lowlands read like soft printed chart paper
    const grain = getTerrainGrainPattern(ctx);
    if (grain) {
      ctx.fillStyle = grain;
      ctx.fill(seamlessLandPath);
    }
  } else if (style === 'maritime') {
    ctx.fillStyle = darkMode ? '#222b36' : '#e3dac5';
    ctx.fill(seamlessLandPath);
  } else {
    // tactical: clean neutral cool-stone parchment / night slate
    ctx.fillStyle = darkMode ? '#222933' : '#e3dfd6';
    ctx.fill(seamlessLandPath);
  }
  ctx.restore();

  // 4. Feathered Multi-Pass Shaded Relief (height shadows + sunlit ridge lift for Dusk Relief & boosted terrain clarity)
  if (showRelief && reliefImg && style !== 'maritime') {
    ctx.save();
    ctx.clip(seamlessLandPath);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const [rx, ry, rw, rh] = geo.reliefRect;

    if (style === 'pastel_relief') {
      // Pass A: crisp shadow valleys (multiply)
      ctx.globalAlpha = 0.62;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);

      // Pass B: gentle warm pastel sunlit ridges (soft-light lift)
      ctx.globalAlpha = 0.28;
      ctx.globalCompositeOperation = 'soft-light';
      ctx.drawImage(reliefImg, rx - 1.5, ry - 1.5, rw, rh);

      // Pass C: second subtle contrast sculpt so mountains clearly pop on soft dark slate
      ctx.globalAlpha = 0.26;
      ctx.globalCompositeOperation = 'overlay';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);
    } else {
      const reliefAlpha = darkMode
        ? style === 'biome'
          ? 0.44
          : 0.36
        : style === 'biome'
        ? 0.72
        : style === 'resource'
        ? 0.42
        : style === 'gallery'
        ? 0.64
        : 0.6;
      ctx.globalAlpha = reliefAlpha;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);

      // Light ridge lift for crispness on light & dark terrain maps
      ctx.globalAlpha = darkMode ? 0.14 : 0.16;
      ctx.globalCompositeOperation = 'soft-light';
      ctx.drawImage(reliefImg, rx - 1, ry - 1, rw, rh);
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const edgeFeather = 80;
    const landTone =
      style === 'pastel_relief'
        ? 'rgba(54, 65, 71, 0.9)'
        : darkMode
        ? 'rgba(34, 41, 51, 0.92)'
        : style === 'resource'
        ? 'rgba(71, 76, 81, 0.85)'
        : style === 'gallery'
        ? 'rgba(240, 231, 212, 0.82)'
        : style === 'tactical'
        ? 'rgba(227, 223, 214, 0.82)'
        : 'rgba(182, 190, 149, 0.55)';

    const topF = ctx.createLinearGradient(rx, ry, rx, ry + edgeFeather);
    topF.addColorStop(0, landTone);
    topF.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topF;
    ctx.fillRect(rx, ry, rw, edgeFeather);

    const botF = ctx.createLinearGradient(rx, ry + rh, rx, ry + rh - edgeFeather);
    botF.addColorStop(0, landTone);
    botF.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = botF;
    ctx.fillRect(rx, ry + rh - edgeFeather, rw, edgeFeather);

    const leftF = ctx.createLinearGradient(rx, ry, rx + edgeFeather, ry);
    leftF.addColorStop(0, landTone);
    leftF.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = leftF;
    ctx.fillRect(rx, ry, edgeFeather, rh);

    const rightF = ctx.createLinearGradient(rx + rw, ry, rx + rw - edgeFeather, ry);
    rightF.addColorStop(0, landTone);
    rightF.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rightF;
    ctx.fillRect(rx + rw - edgeFeather, ry, edgeFeather, rh);
    ctx.restore();
  }

  // 5. Mountain Range Brushwork & Topographic Contour Accents
  if (style !== 'maritime') {
    ctx.save();
    if (style === 'pastel_relief') {
      // Soft multi-step elevation rings around mountain ranges so height reads instantly
      ctx.fillStyle = 'rgba(196, 178, 172, 0.11)';
      for (const r of geo.ranges) {
        ctx.fill(r.path);
      }
      ctx.strokeStyle = 'rgba(218, 198, 188, 0.24)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(24, 30, 40, 0.28)';
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.25;
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
    } else {
      ctx.fillStyle = darkMode
        ? 'rgba(11, 15, 22, 0.36)'
        : style === 'biome'
        ? 'rgba(112, 92, 68, 0.28)'
        : style === 'resource'
        ? 'rgba(24, 28, 34, 0.26)'
        : style === 'gallery'
        ? 'rgba(142, 118, 86, 0.22)'
        : 'rgba(118, 108, 94, 0.22)';
      for (const r of geo.ranges) {
        ctx.fill(r.path);
      }
      // Subtle contour edge for clearer highland boundaries
      ctx.strokeStyle = darkMode ? 'rgba(196, 206, 218, 0.14)' : 'rgba(92, 78, 60, 0.18)';
      ctx.lineWidth = 1;
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
    }
    ctx.restore();
  }

  // 6. Inland Seas & Lakes (always rendered so Caspian Sea, Aral Sea, Lake Chad, Victoria stay water)
  ctx.save();
  if (style === 'pastel_relief') {
    ctx.fillStyle = '#203142';
    ctx.strokeStyle = '#6d9ab2';
    ctx.lineWidth = 0.9;
  } else if (darkMode) {
    ctx.fillStyle = style === 'maritime' ? '#141e2a' : style === 'biome' ? '#182b39' : '#1b2e3f';
    ctx.strokeStyle = '#3b6482';
    ctx.lineWidth = 0.85;
  } else {
    ctx.fillStyle =
      style === 'biome'
        ? '#5b8fa9'
        : style === 'resource'
        ? '#2d4150'
        : style === 'maritime'
        ? '#e5ebea'
        : style === 'gallery'
        ? '#88a8b8'
        : '#9ab0bd';
    ctx.strokeStyle =
      style === 'biome' ? '#3c7294' : style === 'resource' ? '#4a6a80' : '#637c8b';
    ctx.lineWidth = 0.85;
  }
  for (const l of geo.lakes) {
    ctx.fill(l);
    ctx.stroke(l);
  }
  ctx.restore();

  // 7. Rivers (seamless 50m network across Europe, Steppe, Nile, Tigris-Euphrates & Sahel)
  if (showHydro || style === 'biome' || style === 'gallery' || style === 'pastel_relief') {
    ctx.save();
    ctx.strokeStyle =
      style === 'pastel_relief'
        ? '#7ca8be'
        : darkMode
        ? style === 'biome'
          ? '#4f85a8'
          : '#3d6684'
        : style === 'biome'
        ? '#3f7ea3'
        : style === 'resource'
        ? '#4c7088'
        : style === 'gallery'
        ? '#6b8ea1'
        : '#628092';
    ctx.lineWidth = style === 'biome' || style === 'pastel_relief' ? 1.25 : 0.95;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rv of geo.rivers) {
      ctx.stroke(rv);
    }
    ctx.restore();
  }

  // 8. International Borders
  if (showWorldBorders || style === 'gallery' || style === 'resource' || style === 'pastel_relief') {
    ctx.save();
    ctx.strokeStyle =
      style === 'pastel_relief'
        ? 'rgba(208, 198, 214, 0.28)'
        : darkMode
        ? 'rgba(186, 208, 232, 0.2)'
        : style === 'resource'
        ? 'rgba(218, 224, 232, 0.22)'
        : style === 'biome'
        ? 'rgba(66, 62, 52, 0.26)'
        : 'rgba(78, 68, 54, 0.3)';
    ctx.lineWidth = 0.95;
    ctx.setLineDash([5, 4]);
    for (const b of geo.worldB) {
      ctx.stroke(b);
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 9. Unified Crisp Coastlines (identical color & stroke weight for world + Med so ZERO contrast jump!)
  ctx.save();
  ctx.strokeStyle =
    style === 'pastel_relief'
      ? '#8da6b8'
      : darkMode
      ? style === 'maritime'
        ? '#7c9ab4'
        : style === 'gallery'
        ? '#8e8473'
        : style === 'biome'
        ? '#6b8278'
        : '#647b92'
      : style === 'resource'
      ? '#7c8d9c'
      : style === 'maritime'
      ? '#55636b'
      : style === 'biome'
      ? '#5b6c5c'
      : style === 'gallery'
      ? '#83725a'
      : '#746c60';
  ctx.lineWidth = style === 'pastel_relief' ? 1.15 : 1.0;
  ctx.stroke(geo.worldCombined);
  ctx.restore();

  ctx.restore();

  const bakeMs = Number((performance.now() - t0).toFixed(1));
  totalBakeCount++;

  if (cacheMap.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey) cacheMap.delete(oldestKey);
  }
  cacheMap.set(key, { key, canvas, bakeMs, width: targetW, height: targetH });

  return {
    canvas,
    cacheHit: false,
    bakeMs,
    key,
    width: targetW,
    height: targetH,
  };
}
