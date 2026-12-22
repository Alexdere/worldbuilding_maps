import geography from '../data/geography.json';
import { FACTION_COLORS } from '../data/seedWorld';
import { lonLatToXY, makeId } from '../utils/geo';
import type {
  AgeEra,
  LocalFeatureKind,
  LocalPlanBackdrop,
  LocalPlanElevationGrid,
  LocalPlanFeature,
} from './types';

export type RealTileStyle = 'satellite' | 'topo' | 'osm';
export type ImportFeatureGroup = 'roads' | 'water' | 'forests' | 'buildings' | 'ports_air' | 'forts';

export interface ImportedMapItem {
  group: ImportFeatureGroup;
  k: string;
  n: string;
  at?: [number, number];
  pts?: [number, number][];
  poly?: [number, number][];
  w?: number;
  h?: number;
  strokeW?: number;
}

export interface LocalMapFeaturesResponse {
  lat: number;
  lon: number;
  widthM: number;
  heightM: number;
  osmDegraded: boolean;
  elevation: LocalPlanElevationGrid | null;
  counts: Record<ImportFeatureGroup, number>;
  items: ImportedMapItem[];
  sources: string[];
}

export const IMPORT_GROUP_META: Array<{ id: ImportFeatureGroup; label: string; hint: string }> = [
  { id: 'roads', label: 'Roads & Rail', hint: 'Highways, tracks & rail lines' },
  { id: 'water', label: 'Water & Coast', hint: 'Rivers, canals, lakes & shoreline' },
  { id: 'forests', label: 'Forests', hint: 'Woodland & tree cover' },
  { id: 'ports_air', label: 'Ports & Air', hint: 'Piers, breakwaters, runways & helipads' },
  { id: 'forts', label: 'Forts & Walls', hint: 'Historic forts, bunkers, walls & fences' },
  { id: 'buildings', label: 'Buildings', hint: 'Largest footprints & industrial pads' },
];

const TILE_SIZE = 256;

function lonToWorldX(lon: number, z: number): number {
  return ((lon + 180) / 360) * Math.pow(2, z) * TILE_SIZE;
}

function latToWorldY(lat: number, z: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    Math.pow(2, z) *
    TILE_SIZE
  );
}

/**
 * Picks the sharpest Web Mercator zoom level that keeps tile fetching fast (<= 30 tiles)
 * and renders roughly ~1000-1700px wide for crisp metre-scale planning.
 */
function pickOptimalZoom(lat: number, widthM: number, heightM: number): number {
  const targetWidthPx = 1280;
  const maxDim = Math.max(widthM, heightM);
  const metersPerPxDesired = maxDim / targetWidthPx;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const rawZ = Math.log2((156543.03392 * cosLat) / Math.max(0.3, metersPerPxDesired));
  const z = Math.max(10, Math.min(17, Math.round(rawZ)));
  return z;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Tile failed: ${url}`));
    img.src = url;
  });
}

/**
 * Stitches real-world Web Mercator tiles fetched via the same-origin `/api/local-map-tile` proxy
 * into a single CORS-safe, offline-persistent raster backdrop aligned 1:1 to `[widthM, heightM]`.
 */
export async function captureRealTileBackdrop(
  lat: number,
  lon: number,
  widthM: number,
  heightM: number,
  style: RealTileStyle,
  zoomOverride?: number
): Promise<LocalPlanBackdrop> {
  const mPerLat = 111320;
  const mPerLon = Math.max(15000, 111320 * Math.cos((lat * Math.PI) / 180));
  const dLat = heightM / 2 / mPerLat;
  const dLon = widthM / 2 / mPerLon;
  const north = lat + dLat;
  const south = lat - dLat;
  const west = lon - dLon;
  const east = lon + dLon;

  let z = zoomOverride ? Math.max(10, Math.min(17, Math.round(zoomOverride))) : pickOptimalZoom(lat, widthM, heightM);

  // Guard against excessive tile downloads (cap grid to <= 7x7)
  while (z > 10) {
    const x0 = Math.floor(lonToWorldX(west, z) / TILE_SIZE);
    const x1 = Math.floor(lonToWorldX(east, z) / TILE_SIZE);
    const y0 = Math.floor(latToWorldY(north, z) / TILE_SIZE);
    const y1 = Math.floor(latToWorldY(south, z) / TILE_SIZE);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 42) break;
    z--;
  }

  const pxWest = lonToWorldX(west, z);
  const pxEast = lonToWorldX(east, z);
  const pxNorth = latToWorldY(north, z);
  const pxSouth = latToWorldY(south, z);

  const tx0 = Math.floor(pxWest / TILE_SIZE);
  const tx1 = Math.floor(pxEast / TILE_SIZE);
  const ty0 = Math.floor(pxNorth / TILE_SIZE);
  const ty1 = Math.floor(pxSouth / TILE_SIZE);
  const maxTile = Math.pow(2, z);

  const spanX = Math.max(1, pxEast - pxWest);
  const spanY = Math.max(1, pxSouth - pxNorth);
  const maxOut = 1400;
  const scale = spanX >= spanY ? Math.min(1.6, maxOut / spanX) : Math.min(1.6, maxOut / spanY);
  const outW = Math.max(256, Math.round(spanX * scale));
  const outH = Math.max(256, Math.round(spanY * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create canvas context.');

  ctx.fillStyle = style === 'satellite' ? '#1c242b' : '#dfe6e8';
  ctx.fillRect(0, 0, outW, outH);

  const tasks: Array<{ tx: number; ty: number; dx: number; dy: number; dw: number; dh: number }> = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    if (ty < 0 || ty >= maxTile) continue;
    for (let tx = tx0; tx <= tx1; tx++) {
      const wrappedTx = ((tx % maxTile) + maxTile) % maxTile;
      const dx = (tx * TILE_SIZE - pxWest) * scale;
      const dy = (ty * TILE_SIZE - pxNorth) * scale;
      const dw = TILE_SIZE * scale;
      const dh = TILE_SIZE * scale;
      tasks.push({ tx: wrappedTx, ty, dx, dy, dw, dh });
    }
  }

  let loaded = 0;
  await Promise.all(
    tasks.map(async (t) => {
      try {
        const url = `/api/local-map-tile?style=${encodeURIComponent(style)}&z=${z}&x=${t.tx}&y=${t.ty}`;
        const img = await loadImage(url);
        ctx.drawImage(img, t.dx, t.dy, t.dw + 0.5, t.dh + 0.5);
        loaded++;
      } catch {
        // Leave individual missing tile neutral instead of failing entire stitch
      }
    })
  );

  if (loaded === 0) {
    throw new Error('Could not reach live map tile service. Try Atlas Slice or Upload Image instead.');
  }

  const attribution =
    style === 'satellite'
      ? `Esri World Imagery · z${z}`
      : style === 'topo'
        ? `© OpenTopoMap · OSM · z${z}`
        : `© OpenStreetMap · z${z}`;

  const dataUrl =
    style === 'satellite'
      ? canvas.toDataURL('image/jpeg', 0.86)
      : canvas.toDataURL('image/png');

  return {
    dataUrl,
    source: style,
    opacity: style === 'satellite' ? 0.92 : 0.82,
    visible: true,
    lat,
    lon,
    extentAtCapture: [widthM, heightM],
    attribution,
  };
}

/**
 * Fetches OSM vector features + 5x5 Copernicus DEM elevation grid inside `[widthM, heightM]` metres.
 */
export async function fetchLocalMapFeatures(
  lat: number,
  lon: number,
  widthM: number,
  heightM: number
): Promise<LocalMapFeaturesResponse> {
  const qs = new URLSearchParams({
    lat: lat.toFixed(6),
    lon: lon.toFixed(6),
    widthM: String(Math.round(widthM)),
    heightM: String(Math.round(heightM)),
  });
  const resp = await fetch(`/api/local-map-features?${qs.toString()}`);
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.error || `Vector import failed (HTTP ${resp.status})`);
  }
  return (await resp.json()) as LocalMapFeaturesResponse;
}

export function convertImportedItemsToFeatures(
  items: ImportedMapItem[],
  enabledGroups: Set<ImportFeatureGroup>
): LocalPlanFeature[] {
  const out: LocalPlanFeature[] = [];
  for (const it of items) {
    if (!enabledGroups.has(it.group)) continue;
    const base: LocalPlanFeature = {
      id: makeId('imp'),
      k: it.k as LocalFeatureKind,
      n: it.n,
    };
    if (it.at) base.at = it.at;
    if (it.pts) base.pts = it.pts;
    if (it.poly) base.poly = it.poly;
    if (it.w) base.w = it.w;
    if (it.h) base.h = it.h;
    if (it.strokeW) base.strokeW = it.strokeW;

    // Give rivers / streams / coastlines distinct clean colors so they read immediately
    if (it.group === 'water' && it.pts) {
      base.color = it.n === 'Coastline' ? '#5c5343' : '#4a85a6';
      base.dashed = false;
    } else if (it.group === 'buildings' && it.k === 'zone') {
      base.color = '#8e8474';
    }
    out.push(base);
  }
  return out;
}

/**
 * Captures a crisp offline vector crop directly from the app's own Atlas geography + activeAge
 * (landFine, lakes, rivers, borders, authored zones, lines, and nearby node labels).
 * Ideal for fictional worlds or offline drafting!
 */
export function captureAtlasVectorSlice(
  age: AgeEra,
  lon: number,
  lat: number,
  widthM: number,
  heightM: number
): LocalPlanBackdrop {
  const mPerLat = 111320;
  const mPerLon = Math.max(15000, 111320 * Math.cos((lat * Math.PI) / 180));
  const dLat = heightM / 2 / mPerLat;
  const dLon = widthM / 2 / mPerLon;

  const [x0, y0] = lonLatToXY(lon - dLon, lat + dLat);
  const [x1, y1] = lonLatToXY(lon + dLon, lat - dLat);
  const spanX = Math.max(0.001, x1 - x0);
  const spanY = Math.max(0.001, y1 - y0);

  const outW = 1200;
  const outH = Math.max(400, Math.min(1400, Math.round(outW * (heightM / Math.max(1, widthM)))));
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create Atlas slice canvas.');

  // Sea background
  ctx.fillStyle = '#8fa8b7';
  ctx.fillRect(0, 0, outW, outH);

  const sx = outW / spanX;
  const sy = outH / spanY;
  const strokeScale = 1 / Math.max(sx, sy);

  ctx.save();
  ctx.scale(sx, sy);
  ctx.translate(-x0, -y0);

  // Land polygons (world backdrop + high-res landFine)
  const worldPaths = (geography.world as string[]).map((d) => new Path2D(d));
  const landFinePaths = (geography.landFine as string[]).map((d) => new Path2D(d));
  const lakesPaths = (geography.lakes as string[]).map((d) => new Path2D(d));
  const riversPaths = (geography.rivers as string[]).map((d) => new Path2D(d));
  const bordersPaths = (geography.worldB as string[]).map((d) => new Path2D(d));

  ctx.fillStyle = '#e6dcc5';
  for (const p of worldPaths) ctx.fill(p);
  ctx.strokeStyle = '#6f624e';
  ctx.lineWidth = Math.max(strokeScale * 1.4, 0.002);
  for (const p of landFinePaths) {
    ctx.fill(p);
    ctx.stroke(p);
  }

  // Lakes & Rivers
  ctx.fillStyle = '#89a7ba';
  ctx.strokeStyle = '#4e6c7e';
  ctx.lineWidth = Math.max(strokeScale * 1.1, 0.0015);
  for (const l of lakesPaths) {
    ctx.fill(l);
    ctx.stroke(l);
  }
  ctx.strokeStyle = '#4b7e9c';
  ctx.lineWidth = Math.max(strokeScale * 1.6, 0.002);
  for (const r of riversPaths) ctx.stroke(r);

  // Borders
  ctx.strokeStyle = 'rgba(72, 60, 48, 0.5)';
  ctx.lineWidth = Math.max(strokeScale * 1.2, 0.0015);
  ctx.setLineDash([strokeScale * 6, strokeScale * 4]);
  for (const b of bordersPaths) ctx.stroke(b);
  ctx.setLineDash([]);

  // Authored zones
  for (const z of age.zones) {
    if (!z.pts || z.pts.length < 3) continue;
    ctx.beginPath();
    z.pts.forEach(([zlo, zla], i) => {
      const [px, py] = lonLatToXY(zlo, zla);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    const zColor = z.color || (z.side ? FACTION_COLORS[z.side] : '') || '#8c7042';
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = zColor;
    ctx.fill();
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = zColor;
    ctx.lineWidth = strokeScale * 1.8;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Authored lines (roads, rails, fronts, rivers)
  for (const l of age.lines) {
    if (l.pts.length < 2) continue;
    ctx.beginPath();
    l.pts.forEach(([llo, lla], i) => {
      const [px, py] = lonLatToXY(llo, lla);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = (l.side ? FACTION_COLORS[l.side] : '') || '#5a4e3c';
    ctx.lineWidth = strokeScale * (l.category === 'front' ? 3 : 2.2);
    if (l.category === 'rail') ctx.setLineDash([strokeScale * 8, strokeScale * 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();

  // Subtle compass tick + note for Atlas slice scale
  return {
    dataUrl: canvas.toDataURL('image/png'),
    source: 'atlas',
    opacity: 0.72,
    visible: true,
    lat,
    lon,
    extentAtCapture: [widthM, heightM],
    attribution: `Atlas Vector Slice (${(widthM / 1000).toFixed(1)}×${(heightM / 1000).toFixed(1)} km)`,
  };
}

/**
 * Reads & downscales a user-uploaded image (screenshot, sketch, historical map) for fast storage.
 */
export function readUploadedBackdropFile(
  file: File,
  lat?: number,
  lon?: number,
  extent?: [number, number]
): Promise<LocalPlanBackdrop> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('File is not a valid image.'));
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const outW = Math.max(64, Math.round(img.width * scale));
        const outH = Math.max(64, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image.'));
          return;
        }
        ctx.drawImage(img, 0, 0, outW, outH);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.85),
          source: 'upload',
          opacity: 0.75,
          visible: true,
          lat,
          lon,
          extentAtCapture: extent,
          attribution: `Uploaded: ${file.name}`,
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}
