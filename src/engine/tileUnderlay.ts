import { lonLatToXY, PROJ, xyToLonLat } from '../utils/geo';

export type UnderlayTileStyle = 'satellite' | 'topo' | 'relief' | 'osm';

interface TileCacheEntry {
  key: string;
  status: 'loading' | 'ready' | 'error';
  img?: HTMLImageElement;
  lastUsed: number;
  failedAt?: number;
}

const MAX_CLIENT_TILES = 220;
const MAX_CONCURRENT = 8;
const OFFLINE_BACKOFF_MS = 30_000;
const MIN_TILE_ZOOM = 3;
const MAX_TILE_ZOOM = 15;
const MAX_VIEWPORT_TILES = 64;
const MAX_MERCATOR_LAT = 85.05112878;

const tileCache = new Map<string, TileCacheEntry>();
let lruClock = 0;
let inFlightCount = 0;
let consecutiveErrors = 0;
let tileServerOffline = false;
let offlineUntilMs = 0;
let cacheGeneration = 0;

function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

function tileYToLat(z: number, ty: number): number {
  const n = Math.pow(2, z);
  const mercN = Math.PI * (1 - (2 * ty) / n);
  return (Math.atan(Math.sinh(mercN)) * 180) / Math.PI;
}

/**
 * Converts geographic [lon, lat] into continuous Web Mercator slippy tile coordinates (x, y) at zoom z.
 */
export function lonLatToTileFloat(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = Math.pow(2, z);
  const clampedLon = Math.max(-180, Math.min(180, lon));
  const clampedLat = clampLat(lat);
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((clampedLon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

/**
 * Returns the exact geographic [west, north, east, south] bounds of slippy tile (z, x, y).
 */
export function tileToLonLatBounds(
  z: number,
  x: number,
  y: number
): { west: number; north: number; east: number; south: number } {
  const n = Math.pow(2, z);
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = tileYToLat(z, y);
  const south = tileYToLat(z, y + 1);
  return { west, north, east, south };
}

function makeTileKey(style: UnderlayTileStyle, z: number, x: number, y: number): string {
  return `${style}/${z}/${x}/${y}`;
}

function evictIfNeeded(): void {
  if (tileCache.size < MAX_CLIENT_TILES) return;

  let oldestKey: string | null = null;
  let oldestUsed = Infinity;
  let oldestAnyKey: string | null = null;
  let oldestAnyUsed = Infinity;

  for (const [key, entry] of tileCache) {
    if (entry.lastUsed < oldestAnyUsed) {
      oldestAnyUsed = entry.lastUsed;
      oldestAnyKey = key;
    }
    if (entry.status !== 'loading' && entry.lastUsed < oldestUsed) {
      oldestUsed = entry.lastUsed;
      oldestKey = key;
    }
  }

  const victim = oldestKey ?? oldestAnyKey;
  if (victim) {
    tileCache.delete(victim);
  }
}

function refreshOfflineState(now: number): boolean {
  if (!tileServerOffline) return false;
  if (now < offlineUntilMs) return true;

  // Backoff window expired — allow retries and clear stale error entries.
  tileServerOffline = false;
  consecutiveErrors = 0;
  offlineUntilMs = 0;
  for (const [key, entry] of tileCache) {
    if (entry.status === 'error') {
      tileCache.delete(key);
    }
  }
  return false;
}

function requestTile(
  style: UnderlayTileStyle,
  z: number,
  x: number,
  y: number,
  onTileReady: () => void
): void {
  if (typeof Image === 'undefined') return;
  if (tileServerOffline || inFlightCount >= MAX_CONCURRENT) return;

  const key = makeTileKey(style, z, x, y);
  const existing = tileCache.get(key);
  if (existing && (existing.status === 'ready' || existing.status === 'loading')) {
    existing.lastUsed = ++lruClock;
    return;
  }
  if (existing && existing.status === 'error') {
    if (existing.failedAt && Date.now() - existing.failedAt < OFFLINE_BACKOFF_MS) {
      return;
    }
    tileCache.delete(key);
  }

  evictIfNeeded();

  const gen = cacheGeneration;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';

  const entry: TileCacheEntry = {
    key,
    status: 'loading',
    img,
    lastUsed: ++lruClock,
  };
  tileCache.set(key, entry);
  inFlightCount++;

  const markFailure = () => {
    entry.status = 'error';
    entry.img = undefined;
    entry.failedAt = Date.now();
    consecutiveErrors++;
    if (consecutiveErrors >= 3) {
      const wasOffline = tileServerOffline;
      tileServerOffline = true;
      offlineUntilMs = Date.now() + OFFLINE_BACKOFF_MS;
      if (!wasOffline) onTileReady();
    }
  };

  img.onload = () => {
    if (gen !== cacheGeneration) return;
    inFlightCount = Math.max(0, inFlightCount - 1);
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      entry.status = 'ready';
      entry.lastUsed = ++lruClock;
      consecutiveErrors = 0;
      tileServerOffline = false;
      offlineUntilMs = 0;
      onTileReady();
    } else {
      markFailure();
    }
  };

  img.onerror = () => {
    if (gen !== cacheGeneration) return;
    inFlightCount = Math.max(0, inFlightCount - 1);
    markFailure();
  };

  img.src = `/api/local-map-tile?style=${encodeURIComponent(style)}&z=${z}&x=${x}&y=${y}`;
}

function worldToScreen(
  wx: number,
  wy: number,
  width: number,
  height: number,
  cam: { x: number; y: number; k: number }
): [number, number] {
  return [(wx - cam.x) * cam.k + width / 2, (wy - cam.y) * cam.k + height / 2];
}

/**
 * Draws a Web Mercator tile (or sub-rectangle from a cached parent tile) onto the equirectangular
 * canvas using horizontal Mercator-corrected strips at low zoom levels so coastlines align cleanly
 * with vector geography without subpixel gaps.
 */
function drawProjectedTileImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  srcNormX: number,
  srcNormY: number,
  srcNormW: number,
  srcNormH: number,
  z: number,
  tx: number,
  ty: number,
  width: number,
  height: number,
  cam: { x: number; y: number; k: number }
): void {
  const { west, east } = tileToLonLatBounds(z, tx, ty);
  const [wx0] = lonLatToXY(west, 0);
  const [wx1] = lonLatToXY(east, 0);
  const [sx0] = worldToScreen(wx0, 0, width, height, cam);
  const [sx1] = worldToScreen(wx1, 0, width, height, cam);
  const dw = sx1 - sx0;
  if (dw <= 0.1) return;

  const natW = img.naturalWidth || 256;
  const natH = img.naturalHeight || 256;
  const sxImg = srcNormX * natW;
  const swImg = srcNormW * natW;

  // At z <= 6 a single tile spans several degrees of latitude; slicing vertically
  // removes Web Mercator vs. equirectangular vertical curvature drift.
  const slices = z <= 4 ? 8 : z <= 6 ? 4 : 1;
  const seamPad = 0.65;

  for (let i = 0; i < slices; i++) {
    const f0 = i / slices;
    const f1 = (i + 1) / slices;
    const latTop = tileYToLat(z, ty + f0);
    const latBot = tileYToLat(z, ty + f1);

    const [, wy0] = lonLatToXY(west, latTop);
    const [, wy1] = lonLatToXY(west, latBot);
    const [, sy0] = worldToScreen(0, wy0, width, height, cam);
    const [, sy1] = worldToScreen(0, wy1, width, height, cam);
    const dh = sy1 - sy0;
    if (dh <= 0.1) continue;

    const syImg = (srcNormY + f0 * srcNormH) * natH;
    const shImg = (srcNormH / slices) * natH;

    ctx.drawImage(
      img,
      sxImg,
      syImg,
      swImg,
      shImg,
      sx0,
      sy0,
      dw + seamPad,
      dh + seamPad
    );
  }
}

function findReadyAncestor(
  style: UnderlayTileStyle,
  z: number,
  tx: number,
  ty: number
): { entry: TileCacheEntry; subX: number; subY: number; subW: number; subH: number } | null {
  const minAncestorZ = Math.max(MIN_TILE_ZOOM, z - 4);
  for (let pz = z - 1; pz >= minAncestorZ; pz--) {
    const shift = z - pz;
    const scale = 1 << shift;
    const ptx = Math.floor(tx / scale);
    const pty = Math.floor(ty / scale);
    const pKey = makeTileKey(style, pz, ptx, pty);
    const pEntry = tileCache.get(pKey);
    if (pEntry && pEntry.status === 'ready' && pEntry.img) {
      pEntry.lastUsed = ++lruClock;
      return {
        entry: pEntry,
        subX: (tx - ptx * scale) / scale,
        subY: (ty - pty * scale) / scale,
        subW: 1 / scale,
        subH: 1 / scale,
      };
    }
  }
  return null;
}

/**
 * Streams and renders cached Web Mercator map tiles onto the 2D canvas in screen space,
 * with parent-tile fallbacks for zero flashing and automatic 30s offline backoff.
 */
export function drawTileUnderlay(params: {
  ctx: CanvasRenderingContext2D;
  style: UnderlayTileStyle;
  width: number;
  height: number;
  cam: { x: number; y: number; k: number };
  alpha?: number;
  deferFetch?: boolean;
  onTileReady: () => void;
}): { drawnTiles: number; pendingTiles: number; zoomZ: number; offline: boolean } {
  const { ctx, style, width, height, cam, alpha = 1, deferFetch = false, onTileReady } = params;
  const now = Date.now();
  const offline = refreshOfflineState(now);

  if (width <= 0 || height <= 0 || cam.k <= 0) {
    return { drawnTiles: 0, pendingTiles: 0, zoomZ: MIN_TILE_ZOOM, offline };
  }

  // Visible geographic bounds from current camera
  const [rawMinLon, rawMaxLat] = xyToLonLat(
    cam.x - width / (2 * cam.k),
    cam.y - height / (2 * cam.k)
  );
  const [rawMaxLon, rawMinLat] = xyToLonLat(
    cam.x + width / (2 * cam.k),
    cam.y + height / (2 * cam.k)
  );

  const minLon = Math.max(-179.999, Math.min(179.999, rawMinLon));
  const maxLon = Math.max(-179.999, Math.min(179.999, rawMaxLon));
  const minLat = clampLat(Math.min(rawMinLat, rawMaxLat));
  const maxLat = clampLat(Math.max(rawMinLat, rawMaxLat));

  if (maxLon <= minLon || maxLat <= minLat) {
    return { drawnTiles: 0, pendingTiles: 0, zoomZ: MIN_TILE_ZOOM, offline };
  }

  // Pick sharp slippy zoom based on screen px per longitude degree (+0.35 crisp high-DPI bias)
  const pxPerLonDeg = PROJ.kx * PROJ.sc * cam.k;
  const idealZ = Math.round(Math.log2(Math.max(1e-3, (pxPerLonDeg * 360) / 256)) + 0.35);
  let z = Math.max(MIN_TILE_ZOOM, Math.min(MAX_TILE_ZOOM, idealZ));

  // Ensure viewport tile count stays well within LRU budget
  let txMin = 0;
  let txMax = 0;
  let tyMin = 0;
  let tyMax = 0;
  while (true) {
    const maxIdx = Math.pow(2, z) - 1;
    const tl = lonLatToTileFloat(minLon, maxLat, z);
    const br = lonLatToTileFloat(maxLon, minLat, z);
    txMin = Math.max(0, Math.min(maxIdx, Math.floor(tl.x)));
    txMax = Math.max(0, Math.min(maxIdx, Math.floor(br.x)));
    tyMin = Math.max(0, Math.min(maxIdx, Math.floor(tl.y)));
    tyMax = Math.max(0, Math.min(maxIdx, Math.floor(br.y)));

    const tileCount = (txMax - txMin + 1) * (tyMax - tyMin + 1);
    if (tileCount <= MAX_VIEWPORT_TILES || z <= MIN_TILE_ZOOM) break;
    z--;
  }

  const centerTile = lonLatToTileFloat((minLon + maxLon) / 2, (minLat + maxLat) / 2, z);
  const toFetch: Array<{ tx: number; ty: number; distSq: number }> = [];

  let drawnTiles = 0;
  let pendingTiles = 0;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (let ty = tyMin; ty <= tyMax; ty++) {
    for (let tx = txMin; tx <= txMax; tx++) {
      const key = makeTileKey(style, z, tx, ty);
      const entry = tileCache.get(key);

      if (entry && entry.status === 'ready' && entry.img) {
        entry.lastUsed = ++lruClock;
        drawProjectedTileImage(ctx, entry.img, 0, 0, 1, 1, z, tx, ty, width, height, cam);
        drawnTiles++;
        continue;
      }

      // Zero-flash fallback: render already-cached parent tile (or children if zooming out)
      const ancestor = findReadyAncestor(style, z, tx, ty);
      if (ancestor && ancestor.entry.img) {
        drawProjectedTileImage(
          ctx,
          ancestor.entry.img,
          ancestor.subX,
          ancestor.subY,
          ancestor.subW,
          ancestor.subH,
          z,
          tx,
          ty,
          width,
          height,
          cam
        );
        drawnTiles++;
      } else if (z < MAX_TILE_ZOOM) {
        let childDrawn = false;
        const cz = z + 1;
        for (let dy = 0; dy <= 1; dy++) {
          for (let dx = 0; dx <= 1; dx++) {
            const cKey = makeTileKey(style, cz, tx * 2 + dx, ty * 2 + dy);
            const cEntry = tileCache.get(cKey);
            if (cEntry && cEntry.status === 'ready' && cEntry.img) {
              cEntry.lastUsed = ++lruClock;
              drawProjectedTileImage(
                ctx,
                cEntry.img,
                0,
                0,
                1,
                1,
                cz,
                tx * 2 + dx,
                ty * 2 + dy,
                width,
                height,
                cam
              );
              childDrawn = true;
            }
          }
        }
        if (childDrawn) drawnTiles++;
      }

      if (!offline) {
        if (entry && entry.status === 'loading') {
          entry.lastUsed = ++lruClock;
          pendingTiles++;
        } else if (!entry || (entry.status === 'error' && (!entry.failedAt || now - entry.failedAt >= OFFLINE_BACKOFF_MS))) {
          const dx = tx + 0.5 - centerTile.x;
          const dy = ty + 0.5 - centerTile.y;
          toFetch.push({ tx, ty, distSq: dx * dx + dy * dy });
          pendingTiles++;
        }
      }
    }
  }

  ctx.restore();

  // Prioritize fetching tiles closest to the viewport center once camera slows/settles
  if (!deferFetch && toFetch.length > 0 && !tileServerOffline) {
    toFetch.sort((a, b) => a.distSq - b.distSq);
    for (const item of toFetch) {
      if (inFlightCount >= MAX_CONCURRENT || tileServerOffline) break;
      requestTile(style, z, item.tx, item.ty, onTileReady);
    }
  }

  return {
    drawnTiles,
    pendingTiles,
    zoomZ: z,
    offline: tileServerOffline,
  };
}

export function clearTileUnderlayCache(): void {
  cacheGeneration++;
  tileCache.clear();
  inFlightCount = 0;
  consecutiveErrors = 0;
  tileServerOffline = false;
  offlineUntilMs = 0;
}

export function getTileUnderlayStats(): {
  cached: number;
  ready: number;
  loading: number;
  errors: number;
  inFlight: number;
  offline: boolean;
  maxTiles: number;
} {
  let ready = 0;
  let loading = 0;
  let errors = 0;
  for (const entry of tileCache.values()) {
    if (entry.status === 'ready') ready++;
    else if (entry.status === 'loading') loading++;
    else errors++;
  }
  return {
    cached: tileCache.size,
    ready,
    loading,
    errors,
    inFlight: inFlightCount,
    offline: tileServerOffline,
    maxTiles: MAX_CLIENT_TILES,
  };
}
