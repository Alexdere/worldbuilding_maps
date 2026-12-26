import { lonLatToXY, PROJ, xyToLonLat } from '../utils/geo';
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

// --- Bespoke Seamless Art Texture Loader ---

type ArtTextureKey = 'parchment' | 'ocean' | 'warroom';

const ART_TEXTURE_URLS: Record<ArtTextureKey, string> = {
  parchment: './assets/textures/parchment_folio.jpg',
  ocean: './assets/textures/ocean_engraved.jpg',
  warroom: './assets/textures/warroom_linen.jpg',
};

const artTextures: Record<ArtTextureKey, HTMLImageElement | null> = {
  parchment: null,
  ocean: null,
  warroom: null,
};

const artTextureStarted: Record<ArtTextureKey, boolean> = {
  parchment: false,
  ocean: false,
  warroom: false,
};

const artTextureListeners = new Set<() => void>();

/**
 * Lazily preloads our bespoke 512x512 seamless cartographic art textures once in the browser.
 * Clears the baked basemap cache when each texture finishes decoding and invokes `onLoaded`.
 */
export function preloadMapArtTextures(onLoaded?: () => void): void {
  if (onLoaded) {
    artTextureListeners.add(onLoaded);
  }
  if (typeof Image === 'undefined') return;

  const keys: ArtTextureKey[] = ['parchment', 'ocean', 'warroom'];
  for (const key of keys) {
    if (artTextureStarted[key]) continue;
    artTextureStarted[key] = true;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        artTextures[key] = img;
        clearBaseMapCache();
        for (const cb of artTextureListeners) {
          try {
            cb();
          } catch {
            // isolate listener errors
          }
        }
      }
    };
    img.onerror = () => {
      // Fall back gracefully to procedural textures/gradients
    };
    img.src = ART_TEXTURE_URLS[key];
  }
}

export function getLoadedArtTextures(): {
  parchment: HTMLImageElement | null;
  ocean: HTMLImageElement | null;
  warroom: HTMLImageElement | null;
} {
  return {
    parchment: artTextures.parchment,
    ocean: artTextures.ocean,
    warroom: artTextures.warroom,
  };
}

/**
 * Returns true when a map style renders with a dark background (either intrinsically dark
 * styles like War Room / Dusk Relief / Resources / Satellite, or when UI darkMode is active).
 */
export function isDarkMapStyle(style: MapStyleId, darkMode: boolean): boolean {
  return (
    darkMode ||
    style === 'warroom' ||
    style === 'pastel_relief' ||
    style === 'resource' ||
    style === 'satellite_ops'
  );
}

// --- Offscreen Base Map Bake Cache ---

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

interface ViewportDetailCacheEntry {
  styleKey: string;
  canvas: HTMLCanvasElement;
  worldX0: number;
  worldY0: number;
  worldW: number;
  worldH: number;
  camK: number;
  dpr: number;
}

let viewportDetailCache: ViewportDetailCacheEntry | null = null;
let viewportDetailGeneration = 0;

export function clearBaseMapCache(): void {
  cacheMap.clear();
  viewportDetailCache = null;
  viewportDetailGeneration++;
}

export function getBaseMapCacheStats() {
  return {
    entries: cacheMap.size,
    totalBakes: totalBakeCount,
  };
}

let cachedGrainCanvas: HTMLCanvasElement | null = null;
function getTerrainGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (!cachedGrainCanvas) {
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
    cachedGrainCanvas = tile;
  }
  return ctx.createPattern(cachedGrainCanvas, 'repeat');
}

function createScaledPattern(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  scaleFactor: number
): CanvasPattern | null {
  const pat = ctx.createPattern(img, 'repeat');
  if (!pat) return null;
  if (
    scaleFactor !== 1 &&
    typeof DOMMatrix !== 'undefined' &&
    typeof pat.setTransform === 'function'
  ) {
    pat.setTransform(new DOMMatrix().scale(scaleFactor, scaleFactor));
  }
  return pat;
}

function overlayPattern(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  scaleFactor: number,
  compositeOp: GlobalCompositeOperation,
  alpha: number,
  drawTarget: () => void
): boolean {
  if (!img) return false;
  const pat = createScaledPattern(ctx, img, scaleFactor);
  if (!pat) return false;
  ctx.save();
  ctx.globalCompositeOperation = compositeOp;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pat;
  drawTarget();
  ctx.restore();
  return true;
}

/**
 * Renders crisp hollow concentric seaward bands around the coastline onto a temporary canvas
 * using strictly nested `source-over` / `destination-out` strokes so each ripple keeps its
 * exact line weight and graduated ink alpha without obscuring the engraved ocean texture beneath.
 */
function drawConcentricCoastalRings(
  ctx: CanvasRenderingContext2D,
  landPath: Path2D,
  targetW: number,
  targetH: number,
  scale: number,
  bands: Array<{ width: number; thickness: number; color: string }>
): void {
  const ringCanvas = document.createElement('canvas');
  ringCanvas.width = targetW;
  ringCanvas.height = targetH;
  const rctx = ringCanvas.getContext('2d');
  if (!rctx) return;

  rctx.save();
  rctx.scale(scale, scale);
  rctx.translate(BAKE_PAD_X, BAKE_PAD_Y);
  rctx.lineJoin = 'round';
  rctx.lineCap = 'round';

  for (const band of bands) {
    rctx.globalCompositeOperation = 'source-over';
    rctx.strokeStyle = band.color;
    rctx.lineWidth = band.width;
    rctx.stroke(landPath);

    const innerErase = Math.max(0.4, band.width - band.thickness * 2);
    rctx.globalCompositeOperation = 'destination-out';
    rctx.strokeStyle = 'rgba(0, 0, 0, 1)';
    rctx.lineWidth = innerErase;
    rctx.stroke(landPath);
  }

  // Mask out interior land so only seaward rings remain
  rctx.globalCompositeOperation = 'destination-out';
  rctx.fillStyle = 'rgba(0, 0, 0, 1)';
  rctx.fill(landPath);
  rctx.restore();

  ctx.drawImage(ringCanvas, -BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H);
}

function drawOceanBackground(
  ctx: CanvasRenderingContext2D,
  style: MapStyleId,
  w: number,
  h: number,
  darkMode = false
) {
  const pxTexScale = Math.max(0.55, w / 3072);

  if (style === 'imperial') {
    if (darkMode) {
      const g = ctx.createRadialGradient(w * 0.47, h * 0.48, w * 0.06, w * 0.5, h * 0.5, w * 0.8);
      g.addColorStop(0, '#223846');
      g.addColorStop(0.52, '#172834');
      g.addColorStop(0.84, '#111e28');
      g.addColorStop(1, '#0c161e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      overlayPattern(ctx, artTextures.ocean, 0.85 * pxTexScale, 'multiply', 0.42, () =>
        ctx.fillRect(0, 0, w, h)
      );
      overlayPattern(ctx, artTextures.ocean, 0.85 * pxTexScale, 'soft-light', 0.24, () =>
        ctx.fillRect(0, 0, w, h)
      );
    } else {
      // Rich antique Prussian-teal / slate-aqua folio ocean
      const g = ctx.createRadialGradient(w * 0.47, h * 0.48, w * 0.06, w * 0.5, h * 0.5, w * 0.8);
      g.addColorStop(0, '#6e96a3');
      g.addColorStop(0.46, '#537b8a');
      g.addColorStop(0.82, '#3d6170');
      g.addColorStop(1, '#2f4e5c');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // Authentic vintage copperplate-engraved ocean wave wash
      overlayPattern(ctx, artTextures.ocean, 0.85 * pxTexScale, 'multiply', 0.34, () =>
        ctx.fillRect(0, 0, w, h)
      );
      overlayPattern(ctx, artTextures.ocean, 0.85 * pxTexScale, 'soft-light', 0.36, () =>
        ctx.fillRect(0, 0, w, h)
      );
    }
    // Subtle aged atlas folio perimeter vignette
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.32, w * 0.5, h * 0.5, w * 0.72);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, darkMode ? 'rgba(6, 10, 14, 0.34)' : 'rgba(28, 38, 42, 0.22)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (style === 'warroom') {
    // Always deep midnight naval steel operational command table
    const g = ctx.createRadialGradient(w * 0.47, h * 0.48, w * 0.05, w * 0.5, h * 0.5, w * 0.82);
    g.addColorStop(0, '#112030');
    g.addColorStop(0.48, '#0d1824');
    g.addColorStop(1, '#09111a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // Faint woven command-table cloth texture unifying sea and land
    overlayPattern(ctx, artTextures.warroom, 0.65 * pxTexScale, 'overlay', 0.1, () =>
      ctx.fillRect(0, 0, w, h)
    );
    return;
  }

  if (style === 'satellite_ops') {
    // Deep satellite bathymetric ocean fallback
    const g = ctx.createRadialGradient(w * 0.48, h * 0.48, w * 0.06, w * 0.5, h * 0.5, w * 0.82);
    g.addColorStop(0, '#18344c');
    g.addColorStop(0.55, '#13293d');
    g.addColorStop(1, '#0c1c2c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }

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
    // Whisper of rag-paper chart grain on the ivory Admiralty sea
    overlayPattern(ctx, artTextures.parchment, 0.75 * pxTexScale, 'multiply', 0.09, () =>
      ctx.fillRect(0, 0, w, h)
    );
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

  // Ensure art textures start loading passively if not yet preloaded
  if (
    (style === 'imperial' ||
      style === 'warroom' ||
      style === 'gallery' ||
      style === 'maritime') &&
    (!artTextureStarted.parchment || !artTextureStarted.ocean || !artTextureStarted.warroom)
  ) {
    preloadMapArtTextures();
  }

  const targetW = QUALITY_WIDTH_PX[quality];
  const scale = targetW / BAKE_WORLD_W;
  const targetH = Math.round(BAKE_WORLD_H * scale);

  const texReadySuffix = [
    artTextures.parchment ? 'p1' : 'p0',
    artTextures.ocean ? 'o1' : 'o0',
    artTextures.warroom ? 'w1' : 'w0',
  ].join('');

  const key = [
    style,
    darkMode ? 'dm1' : 'dm0',
    quality,
    reliefImg ? 'r1' : 'r0',
    showRelief ? '1' : '0',
    showHydro ? '1' : '0',
    showWorldBorders ? '1' : '0',
    cleanShowcase ? 'cs1' : 'cs0',
    texReadySuffix,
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
  if (style === 'imperial') {
    // Soft luminous shallow-water shelf wash beneath the engraved copperplate ripples
    ctx.strokeStyle = darkMode ? 'rgba(112, 168, 186, 0.12)' : 'rgba(214, 232, 224, 0.24)';
    ctx.lineWidth = 26;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = darkMode ? 'rgba(148, 198, 214, 0.16)' : 'rgba(238, 242, 228, 0.30)';
    ctx.lineWidth = 10;
    ctx.stroke(geo.worldCombined);

    // 5-band concentric engraved copperplate coastal wave-hatching halo
    drawConcentricCoastalRings(
      ctx,
      geo.worldCombined,
      targetW,
      targetH,
      scale,
      darkMode
        ? [
            { width: 27.0, thickness: 0.72, color: 'rgba(142, 194, 212, 0.14)' },
            { width: 21.0, thickness: 0.74, color: 'rgba(150, 200, 216, 0.21)' },
            { width: 15.4, thickness: 0.78, color: 'rgba(158, 206, 220, 0.30)' },
            { width: 10.4, thickness: 0.82, color: 'rgba(168, 214, 226, 0.40)' },
            { width: 5.8, thickness: 0.88, color: 'rgba(182, 224, 234, 0.52)' },
          ]
        : [
            { width: 27.0, thickness: 0.72, color: 'rgba(34, 62, 72, 0.14)' },
            { width: 21.0, thickness: 0.74, color: 'rgba(34, 62, 72, 0.22)' },
            { width: 15.4, thickness: 0.78, color: 'rgba(36, 60, 68, 0.32)' },
            { width: 10.4, thickness: 0.82, color: 'rgba(38, 56, 62, 0.43)' },
            { width: 5.8, thickness: 0.88, color: 'rgba(42, 54, 56, 0.56)' },
          ]
    );
  } else if (style === 'warroom') {
    // Tactical bathymetry outer glow + crisp cyan-steel naval shelf rings
    ctx.strokeStyle = 'rgba(78, 146, 192, 0.18)';
    ctx.lineWidth = 22;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(92, 162, 206, 0.14)';
    ctx.lineWidth = 10;
    ctx.stroke(geo.worldCombined);
    drawConcentricCoastalRings(ctx, geo.worldCombined, targetW, targetH, scale, [
      { width: 16.0, thickness: 0.78, color: 'rgba(86, 162, 208, 0.26)' },
      { width: 6.6, thickness: 0.88, color: 'rgba(128, 204, 240, 0.42)' },
    ]);
  } else if (style === 'satellite_ops') {
    ctx.strokeStyle = 'rgba(42, 108, 138, 0.28)';
    ctx.lineWidth = 24;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(68, 146, 174, 0.30)';
    ctx.lineWidth = 10;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(116, 184, 202, 0.28)';
    ctx.lineWidth = 3.5;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'pastel_relief') {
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
      ctx.strokeStyle = 'rgba(116, 174, 188, 0.22)';
      ctx.lineWidth = 20;
      ctx.stroke(geo.worldCombined);
      ctx.strokeStyle = 'rgba(154, 204, 214, 0.24)';
      ctx.lineWidth = 6;
      ctx.stroke(geo.worldCombined);
    } else if (style === 'gallery') {
      ctx.strokeStyle = 'rgba(156, 188, 204, 0.18)';
      ctx.lineWidth = 16;
      ctx.stroke(geo.worldCombined);
      ctx.strokeStyle = 'rgba(192, 214, 224, 0.22)';
      ctx.lineWidth = 5;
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
    ctx.strokeStyle = 'rgba(148, 206, 219, 0.36)';
    ctx.lineWidth = 22;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(196, 232, 234, 0.38)';
    ctx.lineWidth = 8.5;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(66, 114, 132, 0.28)';
    ctx.lineWidth = 3.2;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'gallery') {
    ctx.strokeStyle = 'rgba(218, 232, 234, 0.40)';
    ctx.lineWidth = 17;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(244, 247, 240, 0.38)';
    ctx.lineWidth = 6.5;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = 'rgba(98, 126, 138, 0.28)';
    ctx.lineWidth = 2.8;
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
  if (style === 'imperial') {
    const [, yNorth] = lonLatToXY(15, 62);
    const [, ySouth] = lonLatToXY(15, 10);
    const parchmentGrad = ctx.createLinearGradient(0, yNorth, 0, ySouth);
    if (darkMode) {
      // Deep smoky gilded vellum
      parchmentGrad.addColorStop(0.0, '#2a261f');
      parchmentGrad.addColorStop(0.5, '#26231d');
      parchmentGrad.addColorStop(1.0, '#201c16');
    } else {
      // Illuminated warm antique parchment
      parchmentGrad.addColorStop(0.0, '#efe4cb');
      parchmentGrad.addColorStop(0.52, '#e5d3b0');
      parchmentGrad.addColorStop(1.0, '#d9be94');
    }
    ctx.fillStyle = parchmentGrad;
    ctx.fill(seamlessLandPath);

    ctx.clip(seamlessLandPath);

    // Subtle illuminated central folio warmth
    const [medX, medY] = lonLatToXY(22, 40);
    const glow = ctx.createRadialGradient(medX, medY, 40, medX, medY, 1350);
    glow.addColorStop(
      0,
      darkMode ? 'rgba(204, 174, 118, 0.09)' : 'rgba(255, 249, 232, 0.26)'
    );
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H);

    // Bespoke hand-painted parchment paper grain texture
    const appliedArt = overlayPattern(
      ctx,
      artTextures.parchment,
      0.58,
      darkMode ? 'soft-light' : 'multiply',
      darkMode ? 0.24 : 0.42,
      () => ctx.fillRect(-BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H)
    );
    if (!appliedArt) {
      const grain = getTerrainGrainPattern(ctx);
      if (grain) {
        ctx.fillStyle = grain;
        ctx.fill(seamlessLandPath);
      }
    }
  } else if (style === 'warroom') {
    const [, yNorth] = lonLatToXY(15, 62);
    const [, ySouth] = lonLatToXY(15, 10);
    const clothGrad = ctx.createLinearGradient(0, yNorth, 0, ySouth);
    clothGrad.addColorStop(0.0, '#1f2827');
    clothGrad.addColorStop(0.52, '#262d2a');
    clothGrad.addColorStop(1.0, '#2c2a24');
    ctx.fillStyle = clothGrad;
    ctx.fill(seamlessLandPath);

    ctx.clip(seamlessLandPath);

    // Authentic woven war-room linen fabric texture
    const appliedLinen = overlayPattern(ctx, artTextures.warroom, 0.48, 'overlay', 0.32, () =>
      ctx.fillRect(-BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H)
    );
    if (appliedLinen) {
      overlayPattern(ctx, artTextures.warroom, 0.48, 'soft-light', 0.12, () =>
        ctx.fillRect(-BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H)
      );
    } else {
      const grain = getTerrainGrainPattern(ctx);
      if (grain) {
        ctx.fillStyle = grain;
        ctx.fill(seamlessLandPath);
      }
    }
  } else if (style === 'satellite_ops') {
    const [, yNorth] = lonLatToXY(15, 62);
    const [, ySouth] = lonLatToXY(15, 10);
    const satGrad = ctx.createLinearGradient(0, yNorth, 0, ySouth);
    satGrad.addColorStop(0.0, '#293e2e'); // Northern boreal pine
    satGrad.addColorStop(0.24, '#364d36'); // Temperate European woodland
    satGrad.addColorStop(0.42, '#4c563b'); // Mediterranean olive & uplands
    satGrad.addColorStop(0.56, '#6d5e43'); // Anatolian & Maghreb semi-arid
    satGrad.addColorStop(0.72, '#826b4b'); // Sahara & Arabian sandstone
    satGrad.addColorStop(0.88, '#725b40'); // Deep desert ergs
    satGrad.addColorStop(1.0, '#4d5439'); // Sahel dry savanna
    ctx.fillStyle = satGrad;
    ctx.fill(seamlessLandPath);

    ctx.clip(seamlessLandPath);
    const drawSatBlob = (lon: number, lat: number, rxDeg: number, ryDeg: number, color: string) => {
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
    drawSatBlob(31.2, 29.5, 2.2, 3.8, 'rgba(62, 118, 66, 0.55)'); // Nile Delta & Valley
    drawSatBlob(44.5, 33.0, 3.0, 3.4, 'rgba(84, 114, 68, 0.36)'); // Mesopotamia
    drawSatBlob(10.0, 46.5, 4.4, 2.0, 'rgba(206, 214, 220, 0.42)'); // Alps snowpack
    drawSatBlob(43.5, 42.5, 4.0, 1.8, 'rgba(198, 206, 212, 0.36)'); // Caucasus peaks
    drawSatBlob(2.0, 23.0, 12.0, 5.5, 'rgba(162, 126, 82, 0.32)'); // Western Sahara
    drawSatBlob(46.0, 22.5, 8.5, 5.2, 'rgba(164, 124, 80, 0.34)'); // Arabian Desert
    drawSatBlob(25.0, 50.0, 7.0, 3.5, 'rgba(54, 82, 50, 0.30)'); // Eastern European plain

    const grain = getTerrainGrainPattern(ctx);
    if (grain) {
      ctx.fillStyle = grain;
      ctx.fill(seamlessLandPath);
    }
  } else if (style === 'biome') {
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

    // Subtle sunlit parchment paper grain for Painted Folio craft
    ctx.clip(seamlessLandPath);
    overlayPattern(
      ctx,
      artTextures.parchment,
      0.62,
      darkMode ? 'soft-light' : 'multiply',
      darkMode ? 0.1 : 0.24,
      () => ctx.fillRect(-BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H)
    );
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
    if (!darkMode) {
      ctx.clip(seamlessLandPath);
      overlayPattern(ctx, artTextures.parchment, 0.65, 'multiply', 0.2, () =>
        ctx.fillRect(-BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H)
      );
    }
  } else {
    // tactical: clean neutral cool-stone parchment / night slate
    ctx.fillStyle = darkMode ? '#222933' : '#e3dfd6';
    ctx.fill(seamlessLandPath);
  }
  ctx.restore();

  // 4. Feathered Multi-Pass Shaded Relief (height shadows + sunlit ridge lift for terrain clarity)
  if (showRelief && reliefImg && style !== 'maritime') {
    ctx.save();
    ctx.clip(seamlessLandPath);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const [rx, ry, rw, rh] = geo.reliefRect;

    if (style === 'imperial') {
      // Multi-pass sculpted imperial folio relief: deep valley shadows + warm golden ridge lift
      ctx.globalAlpha = darkMode ? 0.52 : 0.68;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);

      ctx.globalAlpha = darkMode ? 0.22 : 0.3;
      ctx.globalCompositeOperation = 'soft-light';
      ctx.drawImage(reliefImg, rx - 1.4, ry - 1.4, rw, rh);

      if (!darkMode) {
        ctx.globalAlpha = 0.14;
        ctx.globalCompositeOperation = 'overlay';
        ctx.drawImage(reliefImg, rx, ry, rw, rh);
      }
    } else if (style === 'warroom') {
      // High-contrast operational topographic relief sculpt
      ctx.globalAlpha = 0.72;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);

      ctx.globalAlpha = 0.24;
      ctx.globalCompositeOperation = 'soft-light';
      ctx.drawImage(reliefImg, rx - 1.2, ry - 1.2, rw, rh);

      ctx.globalAlpha = 0.18;
      ctx.globalCompositeOperation = 'overlay';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);
    } else if (style === 'satellite_ops') {
      ctx.globalAlpha = 0.7;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);

      ctx.globalAlpha = 0.24;
      ctx.globalCompositeOperation = 'soft-light';
      ctx.drawImage(reliefImg, rx - 1.2, ry - 1.2, rw, rh);

      ctx.globalAlpha = 0.16;
      ctx.globalCompositeOperation = 'overlay';
      ctx.drawImage(reliefImg, rx, ry, rw, rh);
    } else if (style === 'pastel_relief') {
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
      style === 'imperial'
        ? darkMode
          ? 'rgba(38, 35, 29, 0.90)'
          : 'rgba(229, 211, 176, 0.84)'
        : style === 'warroom'
        ? 'rgba(38, 45, 42, 0.92)'
        : style === 'satellite_ops'
        ? 'rgba(76, 86, 59, 0.72)'
        : style === 'pastel_relief'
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
    if (style === 'imperial') {
      // Engraved sepia-umber shadow brushwork + fine highland contour strokes
      ctx.fillStyle = darkMode ? 'rgba(14, 11, 8, 0.44)' : 'rgba(116, 84, 50, 0.25)';
      for (const r of geo.ranges) {
        ctx.fill(r.path);
      }
      // Subtle warm sunlit northwest ridge highlight
      ctx.save();
      ctx.translate(-1.2, -1.2);
      ctx.strokeStyle = darkMode ? 'rgba(218, 190, 134, 0.16)' : 'rgba(255, 246, 222, 0.34)';
      ctx.lineWidth = 1.4;
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
      ctx.restore();

      // Fine sepia highland contour ink
      ctx.strokeStyle = darkMode ? 'rgba(196, 170, 122, 0.24)' : 'rgba(92, 62, 34, 0.32)';
      ctx.lineWidth = 1.05;
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
      ctx.strokeStyle = darkMode ? 'rgba(196, 170, 122, 0.14)' : 'rgba(92, 62, 34, 0.18)';
      ctx.lineWidth = 0.7;
      ctx.setLineDash([3, 2.5]);
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
      ctx.setLineDash([]);
    } else if (style === 'warroom') {
      // Deep mountain shadow + crisp pale brass operational contour accents
      ctx.fillStyle = 'rgba(10, 14, 18, 0.34)';
      for (const r of geo.ranges) {
        ctx.fill(r.path);
      }
      ctx.strokeStyle = 'rgba(218, 194, 142, 0.24)';
      ctx.lineWidth = 1.35;
      ctx.setLineDash([5, 3]);
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(218, 194, 142, 0.12)';
      ctx.lineWidth = 0.75;
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
    } else if (style === 'satellite_ops') {
      ctx.fillStyle = 'rgba(22, 20, 16, 0.24)';
      for (const r of geo.ranges) {
        ctx.fill(r.path);
      }
      ctx.strokeStyle = 'rgba(220, 214, 198, 0.16)';
      ctx.lineWidth = 0.95;
      for (const r of geo.ranges) {
        ctx.stroke(r.path);
      }
    } else if (style === 'pastel_relief') {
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
  if (style === 'imperial') {
    ctx.fillStyle = darkMode ? '#1b303d' : '#4a7b90';
    ctx.strokeStyle = darkMode ? '#4e839c' : '#2e5568';
    ctx.lineWidth = 0.95;
  } else if (style === 'warroom') {
    ctx.fillStyle = '#0f1d2b';
    ctx.strokeStyle = '#3a6e8c';
    ctx.lineWidth = 1.0;
  } else if (style === 'satellite_ops') {
    ctx.fillStyle = '#142c40';
    ctx.strokeStyle = '#4b809e';
    ctx.lineWidth = 0.95;
  } else if (style === 'pastel_relief') {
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
  if (
    showHydro ||
    style === 'biome' ||
    style === 'gallery' ||
    style === 'pastel_relief' ||
    style === 'imperial' ||
    style === 'warroom' ||
    style === 'satellite_ops'
  ) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (style === 'imperial') {
      // Soft illuminated bank halo + antique cobalt-teal ink river network
      ctx.strokeStyle = darkMode ? 'rgba(28, 48, 60, 0.45)' : 'rgba(246, 236, 212, 0.36)';
      ctx.lineWidth = 2.15;
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
      ctx.strokeStyle = darkMode ? '#4e849e' : '#3f6f85';
      ctx.lineWidth = 1.15;
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
    } else if (style === 'warroom') {
      // Glowing muted steel-cyan hydrological channels
      ctx.strokeStyle = 'rgba(58, 110, 140, 0.28)';
      ctx.lineWidth = 2.5;
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
      ctx.strokeStyle = '#3a6e8c';
      ctx.lineWidth = 1.1;
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
    } else if (style === 'satellite_ops') {
      ctx.strokeStyle = '#3f7ea2';
      ctx.lineWidth = 1.15;
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
    } else {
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
      for (const rv of geo.rivers) {
        ctx.stroke(rv);
      }
    }
    ctx.restore();
  }

  // 8. International Borders
  if (
    showWorldBorders ||
    style === 'gallery' ||
    style === 'resource' ||
    style === 'pastel_relief' ||
    style === 'imperial' ||
    style === 'warroom' ||
    style === 'satellite_ops'
  ) {
    ctx.save();
    if (style === 'imperial') {
      // Subtle antique border-wash + crisp historical dotted sepia boundaries
      ctx.strokeStyle = darkMode ? 'rgba(182, 148, 96, 0.08)' : 'rgba(138, 92, 52, 0.09)';
      ctx.lineWidth = 3.2;
      for (const b of geo.worldB) {
        ctx.stroke(b);
      }
      ctx.strokeStyle = darkMode ? 'rgba(210, 186, 144, 0.30)' : 'rgba(72, 48, 28, 0.36)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2.2, 3.0]);
      for (const b of geo.worldB) {
        ctx.stroke(b);
      }
      ctx.setLineDash([]);
    } else if (style === 'warroom') {
      ctx.strokeStyle = 'rgba(212, 196, 158, 0.26)';
      ctx.lineWidth = 1.0;
      ctx.setLineDash([6, 4]);
      for (const b of geo.worldB) {
        ctx.stroke(b);
      }
      ctx.setLineDash([]);
    } else if (style === 'satellite_ops') {
      ctx.strokeStyle = 'rgba(220, 228, 236, 0.24)';
      ctx.lineWidth = 0.95;
      ctx.setLineDash([5, 4]);
      for (const b of geo.worldB) {
        ctx.stroke(b);
      }
      ctx.setLineDash([]);
    } else {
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
    }
    ctx.restore();
  }

  // 9. Unified Crisp Coastlines (identical color & stroke weight for world + Med so ZERO contrast jump!)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (style === 'imperial') {
    // Double-engraved coastline: warm hand-tinted inner shore bevel + cream inner highlight + dark burnt-umber ink
    ctx.save();
    ctx.clip(geo.worldCombined);
    ctx.strokeStyle = darkMode ? 'rgba(14, 11, 8, 0.34)' : 'rgba(136, 98, 58, 0.16)';
    ctx.lineWidth = 6.5;
    ctx.stroke(geo.worldCombined);
    ctx.strokeStyle = darkMode ? 'rgba(206, 182, 134, 0.26)' : 'rgba(252, 245, 228, 0.65)';
    ctx.lineWidth = 2.6;
    ctx.stroke(geo.worldCombined);
    ctx.restore();

    ctx.strokeStyle = darkMode ? '#9a8768' : '#4a3723';
    ctx.lineWidth = 1.25;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'warroom') {
    // Subtle dark inner command-cloth bevel + razor-sharp cyan-steel coastal outline
    ctx.save();
    ctx.clip(geo.worldCombined);
    ctx.strokeStyle = 'rgba(7, 13, 20, 0.45)';
    ctx.lineWidth = 3.6;
    ctx.stroke(geo.worldCombined);
    ctx.restore();

    ctx.strokeStyle = '#7fa6bd';
    ctx.lineWidth = 1.2;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'satellite_ops') {
    ctx.strokeStyle = '#7aa4b8';
    ctx.lineWidth = 1.05;
    ctx.stroke(geo.worldCombined);
  } else if (style === 'gallery' || style === 'biome') {
    // Crisp double-tone coastal shelf stroke so coastlines read with sharper definition
    ctx.save();
    ctx.clip(geo.worldCombined);
    ctx.strokeStyle = darkMode
      ? 'rgba(182, 206, 218, 0.18)'
      : style === 'gallery'
      ? 'rgba(255, 250, 238, 0.46)'
      : 'rgba(232, 240, 218, 0.30)';
    ctx.lineWidth = 2.4;
    ctx.stroke(geo.worldCombined);
    ctx.restore();

    ctx.strokeStyle = darkMode
      ? style === 'gallery'
        ? '#948a78'
        : '#738b80'
      : style === 'gallery'
      ? '#6d5c45'
      : '#4a5c4c';
    ctx.lineWidth = 1.15;
    ctx.stroke(geo.worldCombined);
  } else {
    ctx.strokeStyle =
      style === 'pastel_relief'
        ? '#8da6b8'
        : darkMode
        ? style === 'maritime'
          ? '#7c9ab4'
          : '#647b92'
        : style === 'resource'
        ? '#7c8d9c'
        : style === 'maritime'
        ? '#55636b'
        : '#746c60';
    ctx.lineWidth = style === 'pastel_relief' ? 1.15 : 1.0;
    ctx.stroke(geo.worldCombined);
  }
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

// --- High-Zoom Native-DPI Cartographic Art Detail Pass ---

let cachedMicroPaperLight: HTMLCanvasElement | null = null;
let cachedMicroPaperDark: HTMLCanvasElement | null = null;
let rippleScratchCanvas: HTMLCanvasElement | null = null;

function getMicroPaperGrainTile(isDark: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (isDark && cachedMicroPaperDark) return cachedMicroPaperDark;
  if (!isDark && cachedMicroPaperLight) return cachedMicroPaperLight;

  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  let seed = isDark ? 9137 : 6421;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Fine horizontal & vertical rag-paper / woven-linen micro fibers
  tctx.lineWidth = 0.65;
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 9;
    const horiz = rand() > 0.42;
    const bright = rand() > 0.5;
    tctx.strokeStyle = isDark
      ? bright
        ? 'rgba(218, 228, 240, 0.14)'
        : 'rgba(6, 10, 16, 0.22)'
      : bright
      ? 'rgba(255, 250, 238, 0.18)'
      : 'rgba(84, 62, 38, 0.15)';
    tctx.beginPath();
    tctx.moveTo(x, y);
    tctx.lineTo(x + (horiz ? len : (rand() - 0.5) * 2), y + (horiz ? (rand() - 0.5) * 1.5 : len));
    tctx.stroke();
  }

  // Fine mineral paper grain stipple
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = rand() < 0.78 ? 0.75 : 1.15;
    tctx.fillStyle = isDark
      ? rand() > 0.48
        ? 'rgba(220, 230, 242, 0.10)'
        : 'rgba(5, 8, 14, 0.16)'
      : rand() > 0.45
      ? 'rgba(255, 252, 244, 0.14)'
      : 'rgba(72, 52, 32, 0.13)';
    tctx.fillRect(x, y, r, r);
  }

  if (isDark) cachedMicroPaperDark = tile;
  else cachedMicroPaperLight = tile;
  return tile;
}

function getRippleScratchCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cw = Math.max(1, Math.ceil(w));
  const ch = Math.max(1, Math.ceil(h));
  if (!rippleScratchCanvas) {
    rippleScratchCanvas = document.createElement('canvas');
  }
  if (rippleScratchCanvas.width !== cw || rippleScratchCanvas.height !== ch) {
    rippleScratchCanvas.width = cw;
    rippleScratchCanvas.height = ch;
  }
  return rippleScratchCanvas;
}

function smoothstep01(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

/**
 * Crisp native-DPI screen-space detail pass for zoomed-in art maps (cam.k >= 1.35).
 * Smoothly fades in with zero pop-in:
 *  1) World-anchored 1:1 DPI micro paper/linen grain so magnified art maps stay tactile, never blurry.
 *  2) Razor-sharp seaward micro coastal wave ripples masked cleanly outside land.
 *  3) High-zoom relief micro-hachures, sunlit ridge highlights & deep-zoom inner topo contours (k >= 2.0).
 *  4) Deep-zoom cartographic survey graticule ticks & fine coordinate hairlines (k >= 3.2).
 *  5) Crisp fine-vector borders (worldB), coastlines (landFine, land, worldCombined), lakes & rivers in style-matched ink.
 */
export function drawHighZoomArtDetailOverlay(
  ctx: CanvasRenderingContext2D,
  mapStyle: MapStyleId,
  darkMode: boolean,
  cam: { x: number; y: number; k: number },
  width: number,
  height: number,
  compiledGeo: CompiledGeoData,
  opts?: { showWorldBorders?: boolean; showHydro?: boolean; minZoom?: number }
): void {
  const minZoom = opts?.minZoom ?? 1.35;
  if (cam.k < minZoom || width <= 0 || height <= 0) return;

  const fade = smoothstep01((cam.k - minZoom) / 1.85);
  if (fade <= 0.005) return;

  const showWorldBorders = opts?.showWorldBorders ?? true;
  const showHydro = opts?.showHydro ?? true;
  const isDark = isDarkMapStyle(mapStyle, darkMode);
  const invK = 1 / cam.k;
  const tx = width / 2 - cam.x * cam.k;
  const ty = height / 2 - cam.y * cam.k;

  // --- 1. Zoom-Sharp Screen-Space Cartographic Micro-Texture (World-Anchored 1:1 DPI) ---
  if (mapStyle !== 'satellite_ops') {
    let texSource: HTMLImageElement | HTMLCanvasElement | null = null;
    let patScale = 1;
    let compositeOp: GlobalCompositeOperation = isDark ? 'overlay' : 'multiply';
    let grainAlpha = 0.1;

    if (mapStyle === 'imperial') {
      texSource = artTextures.parchment || getMicroPaperGrainTile(isDark);
      patScale = artTextures.parchment ? 0.5 : 1;
      compositeOp = isDark ? 'soft-light' : 'multiply';
      grainAlpha = isDark ? 0.13 : 0.14;
    } else if (mapStyle === 'warroom') {
      texSource = artTextures.warroom || getMicroPaperGrainTile(true);
      patScale = artTextures.warroom ? 0.45 : 1;
      compositeOp = 'overlay';
      grainAlpha = 0.13;
    } else if (mapStyle === 'gallery') {
      texSource = artTextures.parchment || getMicroPaperGrainTile(isDark);
      patScale = artTextures.parchment ? 0.52 : 1;
      compositeOp = isDark ? 'soft-light' : 'multiply';
      grainAlpha = isDark ? 0.1 : 0.12;
    } else if (mapStyle === 'maritime') {
      texSource = artTextures.parchment || getMicroPaperGrainTile(isDark);
      patScale = artTextures.parchment ? 0.55 : 1;
      compositeOp = isDark ? 'soft-light' : 'multiply';
      grainAlpha = isDark ? 0.085 : 0.09;
    } else {
      texSource = getMicroPaperGrainTile(isDark);
      patScale = 1;
      compositeOp = isDark ? 'overlay' : 'multiply';
      grainAlpha = mapStyle === 'pastel_relief' ? 0.11 : 0.09;
    }

    if (texSource) {
      const pat = ctx.createPattern(texSource, 'repeat');
      if (pat) {
        const tileW =
          'naturalWidth' in texSource
            ? Math.max(64, texSource.naturalWidth * patScale)
            : texSource.width * patScale;
        const tileH =
          'naturalHeight' in texSource
            ? Math.max(64, texSource.naturalHeight * patScale)
            : texSource.height * patScale;
        const ox = ((tx % tileW) + tileW) % tileW;
        const oy = ((ty % tileH) + tileH) % tileH;

        ctx.save();
        ctx.globalCompositeOperation = compositeOp;
        ctx.globalAlpha = grainAlpha * fade;
        if (typeof DOMMatrix !== 'undefined' && typeof pat.setTransform === 'function') {
          pat.setTransform(new DOMMatrix().translate(ox, oy).scale(patScale, patScale));
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, width, height);
        } else {
          ctx.translate(ox - tileW, oy - tileH);
          ctx.scale(patScale, patScale);
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, (width + tileW * 2) / patScale, (height + tileH * 2) / patScale);
        }
        ctx.restore();
      }
    }
  }

  // --- 2. High-Zoom Seaward Micro Coastal Ripples (Native Screen Resolution) ---
  if (
    fade > 0.04 &&
    (mapStyle === 'imperial' ||
      mapStyle === 'gallery' ||
      mapStyle === 'warroom' ||
      mapStyle === 'maritime' ||
      mapStyle === 'biome' ||
      mapStyle === 'pastel_relief')
  ) {
    const scratch = getRippleScratchCanvas(width, height);
    const rctx = scratch?.getContext('2d');
    if (scratch && rctx) {
      rctx.clearRect(0, 0, scratch.width, scratch.height);
      rctx.save();
      rctx.translate(tx, ty);
      rctx.scale(cam.k, cam.k);
      rctx.lineJoin = 'round';
      rctx.lineCap = 'round';

      let outerColor = 'rgba(38, 58, 66, 0.24)';
      let innerColor = 'rgba(42, 60, 66, 0.40)';
      if (mapStyle === 'imperial') {
        outerColor = darkMode ? 'rgba(154, 206, 222, 0.20)' : 'rgba(34, 58, 66, 0.26)';
        innerColor = darkMode ? 'rgba(176, 222, 236, 0.36)' : 'rgba(38, 56, 62, 0.44)';
      } else if (mapStyle === 'warroom') {
        outerColor = 'rgba(84, 162, 210, 0.22)';
        innerColor = 'rgba(128, 208, 244, 0.38)';
      } else if (mapStyle === 'gallery') {
        outerColor = darkMode ? 'rgba(166, 198, 214, 0.16)' : 'rgba(92, 122, 134, 0.22)';
        innerColor = darkMode ? 'rgba(196, 220, 232, 0.28)' : 'rgba(96, 124, 136, 0.34)';
      } else if (mapStyle === 'biome') {
        outerColor = darkMode ? 'rgba(122, 184, 196, 0.18)' : 'rgba(66, 126, 144, 0.20)';
        innerColor = darkMode ? 'rgba(158, 212, 218, 0.28)' : 'rgba(54, 114, 134, 0.32)';
      } else if (mapStyle === 'pastel_relief') {
        outerColor = 'rgba(158, 192, 212, 0.16)';
        innerColor = 'rgba(196, 216, 228, 0.26)';
      } else if (mapStyle === 'maritime') {
        outerColor = darkMode ? 'rgba(132, 174, 204, 0.18)' : 'rgba(92, 130, 152, 0.22)';
        innerColor = darkMode ? 'rgba(162, 200, 226, 0.28)' : 'rgba(76, 112, 134, 0.34)';
      }

      // Outer micro-wave ring (~5px seaward, ~0.8px crisp stroke)
      rctx.globalCompositeOperation = 'source-over';
      rctx.strokeStyle = outerColor;
      rctx.lineWidth = 10.6 * invK;
      rctx.stroke(compiledGeo.worldCombined);
      for (const fp of compiledGeo.landFine) rctx.stroke(fp);

      rctx.globalCompositeOperation = 'destination-out';
      rctx.strokeStyle = 'rgba(0, 0, 0, 1)';
      rctx.lineWidth = 9.0 * invK;
      rctx.stroke(compiledGeo.worldCombined);
      for (const fp of compiledGeo.landFine) rctx.stroke(fp);

      // Inner crisp coastal ripple (~2.4px seaward, ~0.75px crisp stroke)
      rctx.globalCompositeOperation = 'source-over';
      rctx.strokeStyle = innerColor;
      rctx.lineWidth = 5.0 * invK;
      rctx.stroke(compiledGeo.worldCombined);
      for (const fp of compiledGeo.landFine) rctx.stroke(fp);

      rctx.globalCompositeOperation = 'destination-out';
      rctx.strokeStyle = 'rgba(0, 0, 0, 1)';
      rctx.lineWidth = 3.5 * invK;
      rctx.stroke(compiledGeo.worldCombined);
      for (const fp of compiledGeo.landFine) rctx.stroke(fp);

      // Mask interior land strictly out so ripples exist ONLY over sea
      rctx.globalCompositeOperation = 'destination-out';
      rctx.fillStyle = 'rgba(0, 0, 0, 1)';
      rctx.fill(compiledGeo.worldCombined);
      for (const fp of compiledGeo.landFine) rctx.fill(fp);
      rctx.restore();

      ctx.save();
      ctx.globalAlpha = fade * 0.85;
      ctx.drawImage(scratch, 0, 0, width, height);
      ctx.restore();
    }
  }

  // --- 3, 4 & 5. World-Space Native-DPI Vector Detail Pass ---
  ctx.save();
  ctx.translate(tx, ty);
  ctx.scale(cam.k, cam.k);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // --- 3. High-Zoom Relief Micro-Hachures, Ridge Highlights & Deep-Zoom Topo Contours (cam.k >= 2.0) ---
  if (cam.k >= 2.0 && mapStyle !== 'maritime' && mapStyle !== 'satellite_ops' && compiledGeo.ranges.length > 0) {
    const ridgeFade = smoothstep01((cam.k - 2.0) / 1.8);
    if (ridgeFade > 0.01) {
      ctx.save();
      ctx.clip(compiledGeo.worldCombined);

      const ridgeHighlight =
        mapStyle === 'imperial'
          ? darkMode
            ? 'rgba(228, 200, 142, 0.24)'
            : 'rgba(255, 248, 226, 0.42)'
          : mapStyle === 'warroom'
          ? 'rgba(224, 202, 152, 0.22)'
          : mapStyle === 'pastel_relief'
          ? 'rgba(230, 214, 206, 0.26)'
          : isDark
          ? 'rgba(208, 220, 232, 0.18)'
          : 'rgba(255, 250, 236, 0.34)';

      const ridgeShadow =
        mapStyle === 'imperial'
          ? darkMode
            ? 'rgba(10, 8, 6, 0.42)'
            : 'rgba(92, 62, 34, 0.28)'
          : mapStyle === 'warroom'
          ? 'rgba(8, 12, 18, 0.44)'
          : isDark
          ? 'rgba(8, 12, 18, 0.38)'
          : 'rgba(86, 68, 48, 0.24)';

      const contourInk =
        mapStyle === 'imperial'
          ? darkMode
            ? 'rgba(204, 178, 128, 0.28)'
            : 'rgba(88, 58, 30, 0.32)'
          : mapStyle === 'warroom'
          ? 'rgba(148, 202, 232, 0.26)'
          : mapStyle === 'pastel_relief'
          ? 'rgba(218, 202, 198, 0.26)'
          : mapStyle === 'biome'
          ? darkMode
            ? 'rgba(154, 188, 166, 0.22)'
            : 'rgba(78, 86, 58, 0.26)'
          : isDark
          ? 'rgba(188, 206, 224, 0.22)'
          : 'rgba(94, 78, 58, 0.24)';

      // Sunlit NW ridge crest
      ctx.save();
      ctx.globalAlpha = ridgeFade;
      ctx.translate(-1.15 * invK, -1.15 * invK);
      ctx.strokeStyle = ridgeHighlight;
      ctx.lineWidth = 1.35 * invK;
      for (const r of compiledGeo.ranges) ctx.stroke(r.path);
      ctx.restore();

      // Shaded SE slope edge
      ctx.save();
      ctx.globalAlpha = ridgeFade;
      ctx.translate(1.25 * invK, 1.25 * invK);
      ctx.strokeStyle = ridgeShadow;
      ctx.lineWidth = 1.65 * invK;
      for (const r of compiledGeo.ranges) ctx.stroke(r.path);
      ctx.restore();

      // Engraved cross-hatch hachure ticks along range contour
      ctx.globalAlpha = ridgeFade * 0.72;
      ctx.strokeStyle = contourInk;
      ctx.lineWidth = 3.2 * invK;
      ctx.setLineDash([1.3 * invK, 2.7 * invK]);
      for (const r of compiledGeo.ranges) ctx.stroke(r.path);

      // Fine solid elevation contour ring
      ctx.globalAlpha = ridgeFade * 0.85;
      ctx.lineWidth = 0.85 * invK;
      ctx.setLineDash([]);
      for (const r of compiledGeo.ranges) ctx.stroke(r.path);

      // Stepped outer foothill contour dashes (and secondary inner contour at deep zoom k >= 4.5)
      ctx.globalAlpha = ridgeFade * 0.55;
      ctx.lineWidth = 0.7 * invK;
      ctx.setLineDash([4.2 * invK, 3.2 * invK]);
      for (const r of compiledGeo.ranges) ctx.stroke(r.path);
      if (cam.k >= 4.5) {
        ctx.save();
        ctx.translate(-0.6 * invK, 0.6 * invK);
        ctx.globalAlpha = ridgeFade * 0.42;
        ctx.lineWidth = 0.55 * invK;
        ctx.setLineDash([2.0 * invK, 2.4 * invK]);
        for (const r of compiledGeo.ranges) ctx.stroke(r.path);
        ctx.restore();
      }
      ctx.setLineDash([]);

      ctx.restore();
    }
  }

  // --- 4. Deep-Zoom Cartographic Survey Graticule (Fine Lat/Lon Ticks for k >= 3.2) ---
  if (cam.k >= 3.2 && mapStyle !== 'satellite_ops') {
    const gratFade = smoothstep01((cam.k - 3.2) / 2.2);
    if (gratFade > 0.02) {
      const [lonMinRaw, latMaxRaw] = xyToLonLat(cam.x - width / (2 * cam.k), cam.y - height / (2 * cam.k));
      const [lonMaxRaw, latMinRaw] = xyToLonLat(cam.x + width / (2 * cam.k), cam.y + height / (2 * cam.k));
      const lonMin = Math.max(-180, Math.min(lonMinRaw, lonMaxRaw));
      const lonMax = Math.min(180, Math.max(lonMinRaw, lonMaxRaw));
      const latMin = Math.max(-80, Math.min(latMinRaw, latMaxRaw));
      const latMax = Math.min(80, Math.max(latMinRaw, latMaxRaw));
      const stepDeg = cam.k >= 16 ? 0.25 : cam.k >= 7.5 ? 0.5 : 1.0;

      ctx.save();
      ctx.globalAlpha = gratFade * (mapStyle === 'warroom' || mapStyle === 'maritime' ? 0.24 : 0.14);
      ctx.strokeStyle =
        mapStyle === 'warroom'
          ? '#82bddc'
          : isDark
          ? '#a8c2d8'
          : '#5a4a34';
      ctx.lineWidth = 0.65 * invK;
      ctx.setLineDash([3 * invK, 5 * invK]);

      const firstLon = Math.ceil(lonMin / stepDeg) * stepDeg;
      for (let lon = firstLon; lon <= lonMax; lon += stepDeg) {
        const [xTop, yTop] = lonLatToXY(lon, latMax);
        const [xBot, yBot] = lonLatToXY(lon, latMin);
        ctx.beginPath();
        ctx.moveTo(xTop, yTop);
        ctx.lineTo(xBot, yBot);
        ctx.stroke();
      }
      const firstLat = Math.ceil(latMin / stepDeg) * stepDeg;
      for (let lat = firstLat; lat <= latMax; lat += stepDeg) {
        const [xL, yL] = lonLatToXY(lonMin, lat);
        const [xR, yR] = lonLatToXY(lonMax, lat);
        ctx.beginPath();
        ctx.moveTo(xL, yL);
        ctx.lineTo(xR, yR);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // --- 5a. Crisp Native-DPI Country Borders (worldB) ---
  if (
    showWorldBorders ||
    mapStyle === 'gallery' ||
    mapStyle === 'resource' ||
    mapStyle === 'imperial' ||
    mapStyle === 'warroom'
  ) {
    ctx.save();
    ctx.globalAlpha = Math.max(0.45, fade);
    ctx.strokeStyle =
      mapStyle === 'warroom'
        ? 'rgba(188, 214, 232, 0.30)'
        : mapStyle === 'imperial'
        ? darkMode
          ? 'rgba(214, 186, 134, 0.34)'
          : 'rgba(72, 48, 26, 0.34)'
        : isDark
        ? 'rgba(186, 208, 232, 0.24)'
        : mapStyle === 'resource'
        ? 'rgba(218, 224, 232, 0.24)'
        : 'rgba(78, 68, 54, 0.28)';
    ctx.lineWidth = (mapStyle === 'imperial' ? 1.05 : 0.9) * invK;
    ctx.setLineDash([5 * invK, 4 * invK]);
    for (const b of compiledGeo.worldB) ctx.stroke(b);
    ctx.setLineDash([]);
    ctx.restore();
  }

  // --- 5b. Inner Shoreline Bevel & Engraved Double-Shoreline Clipped to Land ---
  if (mapStyle !== 'satellite_ops') {
    ctx.save();
    ctx.clip(compiledGeo.worldCombined);
    ctx.globalAlpha = fade;

    const innerHighlight =
      mapStyle === 'imperial'
        ? darkMode
          ? 'rgba(218, 192, 140, 0.24)'
          : 'rgba(255, 248, 230, 0.52)'
        : mapStyle === 'warroom'
        ? 'rgba(118, 198, 236, 0.22)'
        : mapStyle === 'gallery'
        ? darkMode
          ? 'rgba(192, 212, 224, 0.20)'
          : 'rgba(255, 250, 238, 0.44)'
        : mapStyle === 'biome'
        ? darkMode
          ? 'rgba(130, 192, 156, 0.22)'
          : 'rgba(226, 242, 212, 0.34)'
        : mapStyle === 'pastel_relief'
        ? 'rgba(214, 224, 234, 0.22)'
        : isDark
        ? 'rgba(164, 196, 220, 0.16)'
        : 'rgba(252, 248, 238, 0.30)';

    ctx.strokeStyle = innerHighlight;
    ctx.lineWidth = 2.2 * invK;
    ctx.stroke(compiledGeo.worldCombined);
    for (const fp of compiledGeo.landFine) ctx.stroke(fp);

    if (mapStyle === 'imperial' || mapStyle === 'gallery') {
      ctx.strokeStyle = darkMode ? 'rgba(200, 174, 128, 0.18)' : 'rgba(84, 56, 30, 0.22)';
      ctx.lineWidth = 0.65 * invK;
      ctx.setLineDash([2.8 * invK, 2.2 * invK]);
      ctx.stroke(compiledGeo.worldCombined);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // --- 5c. Crisp Native-DPI Lakes & Rivers ---
  if (
    showHydro ||
    mapStyle === 'biome' ||
    mapStyle === 'gallery' ||
    mapStyle === 'imperial' ||
    mapStyle === 'warroom'
  ) {
    ctx.save();
    ctx.globalAlpha = fade * (mapStyle === 'satellite_ops' ? 0.55 : 0.92);

    const hydroColor =
      mapStyle === 'imperial'
        ? darkMode
          ? '#5894b0'
          : '#36687f'
        : mapStyle === 'warroom'
        ? '#4d8fb5'
        : mapStyle === 'biome'
        ? darkMode
          ? '#5694b8'
          : '#35779c'
        : mapStyle === 'pastel_relief'
        ? '#88b6cc'
        : mapStyle === 'gallery'
        ? darkMode
          ? '#5484a0'
          : '#5c8499'
        : mapStyle === 'satellite_ops'
        ? 'rgba(126, 188, 218, 0.6)'
        : isDark
        ? '#4e7ea0'
        : '#53768a';

    const bankGlow =
      mapStyle === 'imperial'
        ? darkMode
          ? 'rgba(24, 44, 56, 0.32)'
          : 'rgba(248, 238, 214, 0.38)'
        : mapStyle === 'warroom'
        ? 'rgba(72, 138, 178, 0.22)'
        : null;

    if (bankGlow) {
      ctx.strokeStyle = bankGlow;
      ctx.lineWidth = 2.15 * invK;
      for (const rv of compiledGeo.rivers) ctx.stroke(rv);
    }

    ctx.strokeStyle = hydroColor;
    ctx.lineWidth = 0.9 * invK;
    for (const lk of compiledGeo.lakes) ctx.stroke(lk);

    ctx.lineWidth = (mapStyle === 'imperial' || mapStyle === 'biome' ? 1.15 : 0.95) * invK;
    for (const rv of compiledGeo.rivers) ctx.stroke(rv);
    ctx.restore();
  }

  // --- 5d. Crisp Native-DPI Fine Coastlines (landFine, land, worldCombined) ---
  ctx.save();
  ctx.globalAlpha = fade * (mapStyle === 'satellite_ops' ? 0.52 : 0.96);

  const coastInk =
    mapStyle === 'imperial'
      ? darkMode
        ? '#c2a87e'
        : '#44301c'
      : mapStyle === 'warroom'
      ? '#8cc0de'
      : mapStyle === 'gallery'
      ? darkMode
        ? '#a49884'
        : '#65533d'
      : mapStyle === 'biome'
      ? darkMode
        ? '#7ca892'
        : '#3a5743'
      : mapStyle === 'pastel_relief'
      ? '#9db9cc'
      : mapStyle === 'maritime'
      ? darkMode
        ? '#8cb0cc'
        : '#445660'
      : mapStyle === 'resource'
      ? '#8ea4b6'
      : mapStyle === 'satellite_ops'
      ? 'rgba(232, 222, 196, 0.48)'
      : isDark
      ? '#7c98b2'
      : '#595043';

  ctx.strokeStyle = coastInk;
  ctx.lineWidth = (mapStyle === 'imperial' || mapStyle === 'warroom' ? 1.25 : 1.05) * invK;
  ctx.stroke(compiledGeo.worldCombined);
  for (const p of compiledGeo.land) ctx.stroke(p);
  for (const fp of compiledGeo.landFine) ctx.stroke(fp);
  ctx.restore();

  ctx.restore();
}

/**
 * High-performance overscanned offscreen cache for zoomed-in cartography detail.
 *
 * Eliminates per-frame vector rasterization lag across ALL 9 map styles:
 *  - Renders coastlines, borders, rivers, wave ripples, ridge hachures, micro-textures,
 *    and deep-zoom survey graticules ONCE into a 1.45× overscanned native-DPI offscreen buffer.
 *  - During active pan/zoom/fly animations or idle supply/weather flow frames, composites
 *    the cached high-DPI layer in a single <0.5ms GPU `drawImage` blit!
 *  - Automatically refreshes crisp native pixels as soon as the camera settles.
 */
export function drawCachedHighZoomArtDetail(params: {
  ctx: CanvasRenderingContext2D;
  mapStyle: MapStyleId;
  darkMode: boolean;
  cam: { x: number; y: number; k: number };
  width: number;
  height: number;
  dpr: number;
  compiledGeo: CompiledGeoData;
  showWorldBorders: boolean;
  showHydro: boolean;
  minZoom?: number;
  isInteracting?: boolean;
}): { cacheHit: boolean; active: boolean } {
  const {
    ctx,
    mapStyle,
    darkMode,
    cam,
    width,
    height,
    dpr,
    compiledGeo,
    showWorldBorders,
    showHydro,
    minZoom = 1.35,
    isInteracting = false,
  } = params;

  if (cam.k < minZoom || width <= 0 || height <= 0 || typeof document === 'undefined') {
    return { cacheHit: false, active: false };
  }

  const styleKey = `${viewportDetailGeneration}|${mapStyle}|${darkMode ? 1 : 0}|${showWorldBorders ? 1 : 0}|${showHydro ? 1 : 0}|${minZoom.toFixed(2)}`;
  const viewHalfW = width / (2 * cam.k);
  const viewHalfH = height / (2 * cam.k);
  const viewX0 = cam.x - viewHalfW;
  const viewY0 = cam.y - viewHalfH;
  const viewX1 = cam.x + viewHalfW;
  const viewY1 = cam.y + viewHalfH;

  const entry = viewportDetailCache;
  const sameStyle = Boolean(entry && entry.styleKey === styleKey);
  const zoomRatio = entry ? cam.k / entry.camK : 99;
  const coversViewport = Boolean(
    entry &&
      viewX0 >= entry.worldX0 - 0.001 &&
      viewY0 >= entry.worldY0 - 0.001 &&
      viewX1 <= entry.worldX0 + entry.worldW + 0.001 &&
      viewY1 <= entry.worldY0 + entry.worldH + 0.001
  );

  // Instant GPU blit when settled cache still covers viewport & matches zoom tightly,
  // OR while actively panning/zooming to keep 60 FPS butter-smooth!
  const canReuseExact = sameStyle && coversViewport && zoomRatio >= 0.88 && zoomRatio <= 1.14;
  const canReuseWhileMoving =
    isInteracting && sameStyle && zoomRatio >= 0.42 && zoomRatio <= 2.35;

  if (entry && (canReuseExact || canReuseWhileMoving)) {
    ctx.save();
    ctx.translate(width / 2 - cam.x * cam.k, height / 2 - cam.y * cam.k);
    ctx.scale(cam.k, cam.k);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = isInteracting ? 'medium' : 'high';
    ctx.drawImage(entry.canvas, entry.worldX0, entry.worldY0, entry.worldW, entry.worldH);
    ctx.restore();
    return { cacheHit: true, active: true };
  }

  // While moving with no compatible cache yet, skip heavy vector bake until camera settles (~100ms)
  if (isInteracting) {
    return { cacheHit: false, active: false };
  }

  // Re-render ONCE into a 1.45× overscanned native-DPI offscreen canvas
  const overscan = 1.45;
  const cssW = Math.max(64, Math.ceil(width * overscan));
  const cssH = Math.max(64, Math.ceil(height * overscan));
  const detailDpr = Math.max(1, Math.min(dpr, cam.k >= 2.2 ? 2 : 1.5));
  const pixW = Math.min(4096, Math.round(cssW * detailDpr));
  const pixH = Math.min(4096, Math.round(cssH * detailDpr));
  const actualScaleX = pixW / cssW;
  const actualScaleY = pixH / cssH;

  const offCanvas =
    viewportDetailCache?.canvas && viewportDetailCache.canvas.width === pixW && viewportDetailCache.canvas.height === pixH
      ? viewportDetailCache.canvas
      : document.createElement('canvas');
  if (offCanvas.width !== pixW || offCanvas.height !== pixH) {
    offCanvas.width = pixW;
    offCanvas.height = pixH;
  }

  const octx = offCanvas.getContext('2d');
  if (!octx) {
    drawHighZoomArtDetailOverlay(ctx, mapStyle, darkMode, cam, width, height, compiledGeo, {
      showWorldBorders,
      showHydro,
      minZoom,
    });
    return { cacheHit: false, active: true };
  }

  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, pixW, pixH);
  octx.save();
  octx.scale(actualScaleX, actualScaleY);
  drawHighZoomArtDetailOverlay(octx, mapStyle, darkMode, cam, cssW, cssH, compiledGeo, {
    showWorldBorders,
    showHydro,
    minZoom,
  });
  octx.restore();

  const worldW = cssW / cam.k;
  const worldH = cssH / cam.k;
  const worldX0 = cam.x - worldW / 2;
  const worldY0 = cam.y - worldH / 2;

  viewportDetailCache = {
    styleKey,
    canvas: offCanvas,
    worldX0,
    worldY0,
    worldW,
    worldH,
    camK: cam.k,
    dpr: detailDpr,
  };

  ctx.save();
  ctx.translate(width / 2 - cam.x * cam.k, height / 2 - cam.y * cam.k);
  ctx.scale(cam.k, cam.k);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(offCanvas, worldX0, worldY0, worldW, worldH);
  ctx.restore();
  return { cacheHit: false, active: true };
}

