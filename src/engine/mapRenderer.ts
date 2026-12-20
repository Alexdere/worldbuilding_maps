import { CLOSURE_POLYS, FACTION_COLORS } from '../data/seedWorld';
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

// World-canvas padding margins so Atlantic archipelagos & Scandinavia bake cleanly without clipping
export const BAKE_PAD_X = 320;
export const BAKE_PAD_Y = 260;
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

function drawOceanBackground(
  ctx: CanvasRenderingContext2D,
  style: MapStyleId,
  w: number,
  h: number,
  darkMode = false
) {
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
  showControl: boolean;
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
    showControl,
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
    showControl && !cleanShowcase ? 'c1' : 'c0',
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

  // 2. Unified Coastal Shelf / Bathymetry Halo (applied uniformly to BOTH world & landCombined so zero contrast seam!)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (darkMode) {
    if (style === 'maritime') {
      ctx.strokeStyle = 'rgba(118, 158, 186, 0.16)';
      ctx.lineWidth = 18;
      ctx.stroke(geo.worldCombined);
      ctx.stroke(geo.landCombined);
      ctx.strokeStyle = 'rgba(148, 186, 212, 0.2)';
      ctx.lineWidth = 6;
      ctx.stroke(geo.worldCombined);
      ctx.stroke(geo.landCombined);
    } else if (style === 'biome') {
      ctx.strokeStyle = 'rgba(116, 174, 188, 0.2)';
      ctx.lineWidth = 20;
      ctx.stroke(geo.worldCombined);
      ctx.stroke(geo.landCombined);
    } else if (style === 'gallery') {
      ctx.strokeStyle = 'rgba(156, 188, 204, 0.16)';
      ctx.lineWidth = 16;
      ctx.stroke(geo.worldCombined);
      ctx.stroke(geo.landCombined);
    } else if (style === 'resource') {
      ctx.strokeStyle = 'rgba(110, 148, 178, 0.16)';
      ctx.lineWidth = 14;
      ctx.stroke(geo.worldCombined);
      ctx.stroke(geo.landCombined);
    }
  } else if (style === 'maritime') {
    ctx.strokeStyle = 'rgba(116, 152, 174, 0.24)';
    ctx.lineWidth = 18;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
    ctx.strokeStyle = 'rgba(104, 144, 168, 0.34)';
    ctx.lineWidth = 7;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
  } else if (style === 'biome') {
    ctx.strokeStyle = 'rgba(148, 206, 219, 0.34)';
    ctx.lineWidth = 22;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
    ctx.strokeStyle = 'rgba(196, 232, 234, 0.32)';
    ctx.lineWidth = 8;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
  } else if (style === 'gallery') {
    ctx.strokeStyle = 'rgba(218, 232, 234, 0.38)';
    ctx.lineWidth = 16;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
    ctx.strokeStyle = 'rgba(240, 245, 242, 0.32)';
    ctx.lineWidth = 6;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
  } else if (style === 'resource') {
    ctx.strokeStyle = 'rgba(104, 142, 168, 0.2)';
    ctx.lineWidth = 14;
    ctx.stroke(geo.worldCombined);
    ctx.stroke(geo.landCombined);
  }
  ctx.restore();

  // 3. SEAMLESS UNIFIED CONTINENT FILL (Exact same fill on geo.worldCombined AND geo.landCombined!)
  const seamlessLandPath = new Path2D();
  seamlessLandPath.addPath(geo.worldCombined);
  seamlessLandPath.addPath(geo.landCombined);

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
  } else if (style === 'maritime') {
    ctx.fillStyle = darkMode ? '#222b36' : '#e3dac5';
    ctx.fill(seamlessLandPath);
  } else {
    // tactical: clean neutral cool-stone parchment / night slate
    ctx.fillStyle = darkMode ? '#222933' : '#e3dfd6';
    ctx.fill(seamlessLandPath);
  }
  ctx.restore();

  // 4. Feathered Shaded Relief (softly blended inside unified land so no sharp rectangular Med box!)
  if (showRelief && reliefImg && style !== 'maritime') {
    ctx.save();
    ctx.clip(seamlessLandPath);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const [rx, ry, rw, rh] = geo.reliefRect;

    const reliefAlpha = darkMode
      ? style === 'biome'
        ? 0.24
        : 0.18
      : style === 'biome'
      ? 0.42
      : style === 'resource'
      ? 0.24
      : style === 'gallery'
      ? 0.32
      : 0.34;
    ctx.globalAlpha = reliefAlpha;
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(reliefImg, rx, ry, rw, rh);

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const edgeFeather = 70;
    const landTone = darkMode
      ? 'rgba(34, 41, 51, 0.55)'
      : style === 'resource'
      ? 'rgba(71, 76, 81, 0.45)'
      : style === 'gallery'
      ? 'rgba(240, 231, 212, 0.38)'
      : style === 'tactical'
      ? 'rgba(227, 223, 214, 0.38)'
      : 'rgba(182, 190, 149, 0.22)';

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

  // 5. Mountain Range Brushwork
  if (style !== 'maritime') {
    ctx.save();
    ctx.fillStyle = darkMode
      ? 'rgba(11, 15, 22, 0.34)'
      : style === 'biome'
      ? 'rgba(116, 98, 72, 0.24)'
      : style === 'resource'
      ? 'rgba(24, 28, 34, 0.26)'
      : style === 'gallery'
      ? 'rgba(148, 124, 90, 0.16)'
      : 'rgba(128, 118, 102, 0.16)';
    for (const r of geo.ranges) {
      ctx.fill(r.path);
    }
    ctx.restore();
  }

  // 6. Optional Faction Control Wash (clamped cleanly inside land)
  if (showControl && !cleanShowcase && style !== 'biome') {
    ctx.save();
    ctx.clip(seamlessLandPath);
    const drawClosure = (key: string, color: string) => {
      const poly = CLOSURE_POLYS[key];
      if (!poly?.length) return;
      ctx.beginPath();
      poly.forEach((pt, idx) => {
        const [x, y] = lonLatToXY(pt[0], pt[1]);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = darkMode
        ? 0.22
        : style === 'resource'
        ? 0.2
        : style === 'gallery'
        ? 0.1
        : 0.14;
      ctx.fill();
    };
    drawClosure('turkey', FACTION_COLORS.turkey);
    drawClosure('compact', FACTION_COLORS.compact);
    drawClosure('greece', FACTION_COLORS.greece);
    ctx.restore();
  }

  // 7. Rivers & Lakes
  if (showHydro || style === 'biome' || style === 'gallery') {
    ctx.save();
    if (darkMode) {
      ctx.fillStyle = '#1c3244';
      ctx.strokeStyle = '#3b6482';
      ctx.lineWidth = 0.85;
      for (const l of geo.lakes) {
        ctx.fill(l);
        ctx.stroke(l);
      }
      ctx.strokeStyle = style === 'biome' ? '#4f85a8' : '#3d6684';
      ctx.lineWidth = style === 'biome' ? 1.3 : 0.95;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
    } else {
      ctx.fillStyle =
        style === 'biome'
          ? '#588fb0'
          : style === 'resource'
          ? '#2d4150'
          : style === 'maritime'
          ? '#dce6eb'
          : '#8ca7b6';
      ctx.strokeStyle =
        style === 'biome' ? '#3c7294' : style === 'resource' ? '#4a6a80' : '#5e7c8f';
      ctx.lineWidth = 0.8;
      for (const l of geo.lakes) {
        ctx.fill(l);
        ctx.stroke(l);
      }
      ctx.strokeStyle =
        style === 'biome'
          ? '#3f7ea3'
          : style === 'resource'
          ? '#4c7088'
          : style === 'gallery'
          ? '#6b8ea1'
          : '#628092';
      ctx.lineWidth = style === 'biome' ? 1.35 : 0.95;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
    }
    ctx.restore();
  }

  // 8. International Borders
  if (showWorldBorders || style === 'gallery' || style === 'resource') {
    ctx.save();
    ctx.strokeStyle = darkMode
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
  ctx.strokeStyle = darkMode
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
  ctx.lineWidth = 1.0;
  ctx.stroke(geo.worldCombined);
  ctx.stroke(geo.landCombined);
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
