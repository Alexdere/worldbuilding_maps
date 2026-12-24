import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_WORLDS_DIR = path.resolve(__dirname, '.local_worlds');

interface CachedTile {
  buf: Buffer;
  contentType: string;
  cachedAt: number;
}
const tileMemoryCache = new Map<string, CachedTile>();
const MAX_TILE_CACHE = 450;

function safeWorldFilename(id: string): string | null {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length > 96) return null;
  return `${cleaned}.json`;
}

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

const KERNEL_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Concise, grounded cartographic or wargaming answer (2-4 sentences max).',
    },
    uiActions: {
      type: 'array',
      description: 'Optional immediate map/UI navigation or view actions to help the user.',
      items: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['flyTo', 'setMapStyle', 'setLens', 'openTab', 'launchScenario', 'toggleCleanArt'],
          },
          label: { type: 'string' },
          lon: { type: 'number' },
          lat: { type: 'number' },
          zoom: { type: 'number' },
          mapStyle: {
            type: 'string',
            enum: [
              'maritime',
              'biome',
              'resource',
              'gallery',
              'imperial',
              'warroom',
              'satellite_ops',
              'tactical',
              'pastel_relief',
            ],
          },
          lens: {
            type: 'string',
            enum: ['strategic', 'operational', 'economic', 'naval', 'rear', 'story', 'fourth', 'all', 'bare'],
          },
          tab: {
            type: 'string',
            enum: ['map', 'earth', 'transport', 'industry', 'powers', 'timeline', 'regions', 'library', 'settings'],
          },
          scenarioId: { type: 'string' },
          cleanArt: { type: 'boolean' },
        },
        required: ['kind', 'label'],
      },
    },
    proposals: {
      type: 'array',
      description:
        'Optional map edits (new military units, cities/nodes, or routes/frontlines) that the user can stage onto the map with 1 click.',
      items: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          actionType: {
            type: 'string',
            enum: ['PLACE_UNIT', 'PLACE_NODE', 'ADD_LINE'],
          },
          name: { type: 'string' },
          side: {
            type: 'string',
            enum: ['compact', 'turkey', 'greece', 'spain', 'france', 'other', 'plan'],
          },
          unitType: {
            type: 'string',
            enum: ['inf', 'mech', 'arty', 'rocket', 'hq', 'garrison', 'marine', 'air', 'naval'],
          },
          echelon: { type: 'string' },
          strength: { type: 'string' },
          nodeCategory: {
            type: 'string',
            enum: ['place', 'base', 'fort', 'airfield', 'industry', 'oil', 'depot', 'crossing', 'story', 'pin'],
          },
          lineCategory: {
            type: 'string',
            enum: ['front', 'axis', 'supply', 'border', 'rail', 'route'],
          },
          lon: { type: 'number' },
          lat: { type: 'number' },
          pts: {
            type: 'array',
            items: {
              type: 'array',
              items: { type: 'number' },
            },
          },
          notes: { type: 'string' },
        },
        required: ['summary', 'actionType', 'name'],
      },
    },
    followUps: {
      type: 'array',
      description: '2-3 short, actionable next-step prompts the user can click.',
      items: { type: 'string' },
    },
  },
  required: ['reply', 'uiActions', 'proposals', 'followUps'],
};

interface KernelRequestBody {
  prompt?: string;
  mode?: 'omnibar' | 'adjudicate';
  context?: Record<string, unknown>;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Open-data geographic coordinate lookup (OpenStreetMap Nominatim, ODbL)
  // Used exclusively for stamping real-world locations into the custom stylized canvas maps.
  app.get('/api/gazetteer/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q || q.length < 2) {
      res.json({ results: [] });
      return;
    }
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&q=${encodeURIComponent(
        q
      )}`;
      const upstream = await fetch(url, {
        headers: {
          'User-Agent': 'ThraceWorldAtlasStudio/1.0 (interactive cartography)',
          'Accept-Language': 'en',
        },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Open-data gazetteer temporarily unavailable.', results: [] });
        return;
      }
      const raw = (await upstream.json()) as Array<{
        place_id?: number;
        name?: string;
        display_name?: string;
        lat?: string;
        lon?: string;
        type?: string;
        category?: string;
      }>;
      const results = (Array.isArray(raw) ? raw : [])
        .map((r) => ({
          id: String(r.place_id || `${r.lat}_${r.lon}`),
          name: r.name || (r.display_name || '').split(',')[0] || q,
          displayName: r.display_name || r.name || q,
          lat: Number(r.lat),
          lon: Number(r.lon),
          kind: r.type || r.category || 'place',
          source: 'OpenStreetMap (ODbL)',
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
      res.json({ results });
    } catch (err) {
      console.error('[gazetteer] error:', err);
      res.status(502).json({ error: 'Could not reach open-data gazetteer.', results: [] });
    }
  });

  // Open-data Regional Terrain Intel & Fact Sheet endpoint
  // Combines Open-Meteo Copernicus DEM elevation sampling + OpenStreetMap Overpass physical features
  app.get('/api/terrain-intel', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const radiusKm = Math.max(2, Math.min(25, Number(req.query.radiusKm) || 10));

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
      res.status(400).json({ error: 'Valid lat and lon coordinates are required.' });
      return;
    }

    const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const dLatOuter = radiusKm / 111.32;
    const dLonOuter = radiusKm / (111.32 * cosLat);
    const dLatInner = dLatOuter * 0.4;
    const dLonInner = dLonOuter * 0.4;

    // 9-point compass grid: Center, N, E, S, W (inner 40%), NE, SE, SW, NW (outer 100%)
    const samplePts: Array<{ key: string; lat: number; lon: number; distKm: number }> = [
      { key: 'C', lat, lon, distKm: 0 },
      { key: 'N', lat: lat + dLatInner, lon, distKm: radiusKm * 0.4 },
      { key: 'E', lat, lon: lon + dLonInner, distKm: radiusKm * 0.4 },
      { key: 'S', lat: lat - dLatInner, lon, distKm: radiusKm * 0.4 },
      { key: 'W', lat, lon: lon - dLonInner, distKm: radiusKm * 0.4 },
      { key: 'NE', lat: lat + dLatOuter * 0.7, lon: lon + dLonOuter * 0.7, distKm: radiusKm },
      { key: 'SE', lat: lat - dLatOuter * 0.7, lon: lon + dLonOuter * 0.7, distKm: radiusKm },
      { key: 'SW', lat: lat - dLatOuter * 0.7, lon: lon - dLonOuter * 0.7, distKm: radiusKm },
      { key: 'NW', lat: lat + dLatOuter * 0.7, lon: lon - dLonOuter * 0.7, distKm: radiusKm },
    ];

    const haversineKm = (la1: number, lo1: number, la2: number, lo2: number) => {
      const toR = Math.PI / 180;
      const dLa = (la2 - la1) * toR;
      const dLo = (lo2 - lo1) * toR;
      const a =
        Math.sin(dLa / 2) ** 2 +
        Math.cos(la1 * toR) * Math.cos(la2 * toR) * Math.sin(dLo / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const bearingDir = (la1: number, lo1: number, la2: number, lo2: number) => {
      const y = (lo2 - lo1) * cosLat;
      const x = la2 - la1;
      const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      return dirs[Math.round(deg / 45) % 8];
    };

    // 1. Fetch 9-point Elevation Profile (Open-Meteo DEM)
    const elevationPromise = (async () => {
      try {
        const lats = samplePts.map((p) => p.lat.toFixed(5)).join(',');
        const lons = samplePts.map((p) => p.lon.toFixed(5)).join(',');
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const resp = await fetch(
          `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
          { signal: ctrl.signal }
        );
        clearTimeout(timer);
        if (!resp.ok) return null;
        const json = (await resp.json()) as { elevation?: number[] };
        if (!Array.isArray(json.elevation) || json.elevation.length < 9) return null;
        return json.elevation.map((v) => Math.round(Number(v) || 0));
      } catch {
        return null;
      }
    })();

    // 2. Fetch Pre-Filtered Physical & Strategic Features (OpenStreetMap Overpass API)
    const radiusM = Math.round(radiusKm * 1000);
    const overpassQuery = `
[out:json][timeout:8];
(
  way["waterway"~"^(river|canal)$"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  relation["waterway"="river"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  way["natural"~"^(water|wood|wetland|beach|ridge|cliff)$"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["natural"~"^(peak|saddle|bay|cape|strait)$"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  way["bridge"="yes"]["highway"~"^(motorway|trunk|primary|secondary)$"](around:${Math.min(radiusM, 12000)},${lat.toFixed(5)},${lon.toFixed(5)});
  way["highway"~"^(motorway|trunk|primary)$"](around:${Math.min(radiusM, 14000)},${lat.toFixed(5)},${lon.toFixed(5)});
  way["railway"="rail"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["railway"="station"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["aeroway"~"^(aerodrome|helipad)$"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["harbour"="yes"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["amenity"="ferry_terminal"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["historic"~"^(castle|fort|fortress|ruins)$"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
  node["place"~"^(city|town|village)$"]["name"](around:${radiusM},${lat.toFixed(5)},${lon.toFixed(5)});
);
out center 90;
`.trim();

    interface OsmElement {
      type: string;
      id: number;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }

    const overpassPromise = (async (): Promise<{ elements: OsmElement[]; degraded: boolean }> => {
      const endpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ];
      for (const ep of endpoints) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 7500);
          const resp = await fetch(ep, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'ThraceWorldAtlasStudio/1.0 (terrain-intel)',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!resp.ok) continue;
          const json = (await resp.json()) as { elements?: OsmElement[] };
          if (Array.isArray(json.elements)) {
            return { elements: json.elements, degraded: false };
          }
        } catch {
          // try fallback mirror
        }
      }
      return { elements: [], degraded: true };
    })();

    const [elevs, osm] = await Promise.all([elevationPromise, overpassPromise]);

    // Categorize & deduplicate OSM features cleanly
    type CatKey = 'hydrology' | 'landforms' | 'transport' | 'settlements';
    interface FeatureOut {
      id: string;
      category: CatKey;
      subtype: string;
      name: string;
      detail?: string;
      distanceKm: number;
      direction: string;
      lat: number;
      lon: number;
    }

    const seen = new Set<string>();
    const features: FeatureOut[] = [];
    let majorRoadCount = 0;
    let bridgeCount = 0;
    let railSegments = 0;
    let portAirCount = 0;
    let riverCount = 0;
    let forestWetlandCount = 0;

    for (const el of osm.elements) {
      const tags = el.tags || {};
      const elLat = el.lat ?? el.center?.lat;
      const elLon = el.lon ?? el.center?.lon;
      if (typeof elLat !== 'number' || typeof elLon !== 'number') continue;

      const dist = Number(haversineKm(lat, lon, elLat, elLon).toFixed(1));
      const dir = dist < 0.3 ? 'Center' : bearingDir(lat, lon, elLat, elLon);

      let category: CatKey | null = null;
      let subtype = '';
      let name = tags.name || tags['name:en'] || tags.ref || '';
      let detail = '';

      if (tags.bridge === 'yes' && tags.highway) {
        bridgeCount++;
        category = 'hydrology';
        subtype = 'Bridge';
        name = name || `${tags.ref || tags.highway} Bridge`;
      } else if (tags.waterway) {
        riverCount++;
        category = 'hydrology';
        subtype = tags.waterway === 'canal' ? 'Canal' : 'River';
      } else if (tags.natural === 'water' || tags.natural === 'bay' || tags.natural === 'strait') {
        category = 'hydrology';
        subtype = tags.natural.charAt(0).toUpperCase() + tags.natural.slice(1);
      } else if (tags.natural === 'peak' || tags.natural === 'saddle' || tags.natural === 'ridge' || tags.natural === 'cliff') {
        category = 'landforms';
        subtype = tags.natural === 'saddle' ? 'Mountain Pass' : tags.natural.charAt(0).toUpperCase() + tags.natural.slice(1);
        if (tags.ele) detail = `${tags.ele} m`;
      } else if (tags.natural === 'wood' || tags.natural === 'wetland' || tags.natural === 'beach' || tags.natural === 'cape') {
        forestWetlandCount++;
        category = 'landforms';
        subtype = tags.natural === 'wood' ? 'Forest / Woods' : tags.natural.charAt(0).toUpperCase() + tags.natural.slice(1);
      } else if (tags.highway) {
        majorRoadCount++;
        category = 'transport';
        subtype = tags.highway === 'motorway' ? 'Highway' : tags.highway === 'trunk' ? 'Trunk Road' : 'Primary Road';
        name = tags.ref ? `${tags.ref}${tags.name ? ` · ${tags.name}` : ''}` : name || `${subtype} Corridor`;
      } else if (tags.railway === 'station') {
        railSegments++;
        category = 'transport';
        subtype = 'Rail Station';
      } else if (tags.railway === 'rail') {
        railSegments++;
        category = 'transport';
        subtype = 'Rail Line';
        name = name || 'Regional Railway';
      } else if (tags.aeroway) {
        portAirCount++;
        category = 'transport';
        subtype = tags.aeroway === 'helipad' ? 'Helipad' : 'Airfield';
      } else if (tags.harbour === 'yes' || tags.amenity === 'ferry_terminal') {
        portAirCount++;
        category = 'transport';
        subtype = 'Port / Ferry';
      } else if (tags.historic) {
        category = 'settlements';
        subtype = tags.historic.charAt(0).toUpperCase() + tags.historic.slice(1);
      } else if (tags.place) {
        category = 'settlements';
        subtype = tags.place.charAt(0).toUpperCase() + tags.place.slice(1);
        if (tags.population) detail = `Pop ~${Number(tags.population).toLocaleString()}`;
      }

      if (!category || !name) continue;
      const dedupeKey = `${category}:${subtype}:${name.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      features.push({
        id: `${el.type}_${el.id}`,
        category,
        subtype,
        name,
        detail: detail || undefined,
        distanceKm: dist,
        direction: dir,
        lat: elLat,
        lon: elLon,
      });
    }

    features.sort((a, b) => a.distanceKm - b.distanceKm);

    // 3. Terrain & Wargame Scoring Algorithm
    const centerElev = elevs ? elevs[0] : 0;
    const minElev = elevs ? Math.min(...elevs) : 0;
    const maxElev = elevs ? Math.max(...elevs) : 0;
    const reliefM = Math.max(0, maxElev - minElev);

    // Average radial slope % across compass rays
    let slopeSum = 0;
    let maxGrad = -1;
    let dominantAspect = 'Level';
    if (elevs) {
      for (let i = 1; i < samplePts.length; i++) {
        const diff = Math.abs(elevs[i] - centerElev);
        const pct = (diff / (samplePts[i].distKm * 1000)) * 100;
        slopeSum += pct;
        if (elevs[i] - centerElev > maxGrad) {
          maxGrad = elevs[i] - centerElev;
          dominantAspect = `Rises toward ${samplePts[i].key}`;
        }
      }
      if (maxGrad < 18) dominantAspect = 'Mostly Level';
    }
    const avgSlopePct = elevs ? Number((slopeSum / 8).toFixed(1)) : 0;

    // Classify Terrain + Wargame Modifiers
    let terrainClass = 'Rolling Hills';
    let defenseBonus = 1;
    let armorMobility: 'Open' | 'Mixed' | 'Restricted' | 'Chokepoint' = 'Mixed';

    if (elevs && centerElev <= 2 && maxElev <= 12) {
      terrainClass = 'Open Water / Coastal Littoral';
      defenseBonus = 0;
      armorMobility = 'Chokepoint';
    } else if (reliefM >= 450 || centerElev >= 1100) {
      terrainClass = 'Mountain Ridge / High Pass';
      defenseBonus = 4;
      armorMobility = 'Chokepoint';
    } else if (reliefM >= 220 || avgSlopePct >= 4.2) {
      terrainClass = riverCount > 0 ? 'Steep River Valley' : 'Rugged Highlands';
      defenseBonus = 3;
      armorMobility = 'Restricted';
    } else if (reliefM >= 80 || avgSlopePct >= 1.8) {
      terrainClass = riverCount > 0 ? 'Hills & River Basin' : 'Rolling Hills';
      defenseBonus = 2;
      armorMobility = 'Mixed';
    } else if (centerElev >= 450) {
      terrainClass = 'Highland Plateau';
      defenseBonus = 1;
      armorMobility = 'Open';
    } else {
      terrainClass = riverCount > 0 ? 'Alluvial River Plain' : 'Open Lowland Plain';
      defenseBonus = riverCount > 0 ? 1 : 0;
      armorMobility = 'Open';
    }

    if (forestWetlandCount >= 2 && defenseBonus < 4) defenseBonus += 1;

    // Logistics Score (0..10)
    const rawLogistics =
      Math.min(3.5, majorRoadCount * 0.9) +
      Math.min(2.5, railSegments * 1.2) +
      Math.min(2.0, portAirCount * 1.5) +
      Math.min(1.0, bridgeCount * 0.5) +
      Math.min(1.5, features.filter((f) => f.category === 'settlements').length * 0.4);
    const logisticsScore = Math.max(1, Math.min(10, Math.round(rawLogistics)));

    const topRivers = features.filter((f) => f.category === 'hydrology').slice(0, 2).map((f) => f.name);
    const topTowns = features.filter((f) => f.category === 'settlements').slice(0, 2).map((f) => f.name);

    const briefParts = [
      `${terrainClass} at ${centerElev}m (${reliefM}m local relief, ${avgSlopePct}% avg grade).`,
      topRivers.length > 0 ? `Key water: ${topRivers.join(', ')}.` : '',
      topTowns.length > 0 ? `Near ${topTowns.join(', ')}.` : '',
      `Wargame profile: +${defenseBonus} defense, ${armorMobility.toLowerCase()} armor mobility, logistics ${logisticsScore}/10.`,
    ].filter(Boolean);

    const compassElevations: Record<string, number> = {};
    if (elevs) {
      samplePts.forEach((p, idx) => {
        compassElevations[p.key] = elevs[idx];
      });
    }

    res.json({
      lat,
      lon,
      radiusKm,
      elevationAvailable: Boolean(elevs),
      osmDegraded: osm.degraded,
      profile: {
        centerElevationM: centerElev,
        minElevationM: minElev,
        maxElevationM: maxElev,
        reliefM,
        avgSlopePct,
        dominantAspect,
        terrainClass,
        defenseBonus,
        armorMobility,
        logisticsScore,
        tacticalBrief: briefParts.join(' '),
        compassElevations,
      },
      counts: {
        hydrology: features.filter((f) => f.category === 'hydrology').length,
        landforms: features.filter((f) => f.category === 'landforms').length,
        transport: features.filter((f) => f.category === 'transport').length,
        settlements: features.filter((f) => f.category === 'settlements').length,
        bridges: bridgeCount,
        roads: majorRoadCount,
        rail: railSegments,
      },
      features: features.slice(0, 40),
      sources: ['Open-Meteo Elevation (Copernicus DEM)', 'OpenStreetMap Overpass (ODbL)'],
    });
  });

  // Safe allowlisted tile proxy for theater high-res underlay & Local Plan Studio backdrops (LRU cached, CORS-safe)
  app.get('/api/local-map-tile', async (req, res) => {
    const style = String(req.query.style || 'satellite');
    const z = Number(req.query.z);
    const x = Number(req.query.x);
    const y = Number(req.query.y);

    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 2 ||
      z > 18
    ) {
      res.status(400).json({ error: 'Invalid tile coordinates.' });
      return;
    }
    const maxTile = Math.pow(2, z);
    if (x < 0 || y < 0 || x >= maxTile || y >= maxTile) {
      res.status(400).json({ error: 'Tile index out of range.' });
      return;
    }

    const cacheKey = `${style}/${z}/${x}/${y}`;
    const hit = tileMemoryCache.get(cacheKey);
    if (hit) {
      res.setHeader('Content-Type', hit.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Tile-Cache', 'HIT');
      res.status(200).send(hit.buf);
      return;
    }

    let targetUrl: string;
    if (style === 'topo') {
      targetUrl = `https://tile.opentopomap.org/${z}/${x}/${y}.png`;
    } else if (style === 'osm') {
      targetUrl = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    } else if (style === 'satellite') {
      targetUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
    } else if (style === 'relief') {
      targetUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/${z}/${y}/${x}`;
    } else {
      res.status(400).json({ error: 'Unsupported tile style.' });
      return;
    }

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const resp = await fetch(targetUrl, {
        headers: {
          'User-Agent': 'ThraceAtlasStudio/1.0 (local-plan-backdrop)',
          Accept: 'image/png,image/jpeg,image/*;q=0.8',
        },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) {
        res.status(resp.status).json({ error: `Tile upstream HTTP ${resp.status}` });
        return;
      }
      const contentType = resp.headers.get('content-type') || 'image/png';
      const buf = Buffer.from(await resp.arrayBuffer());
      if (tileMemoryCache.size >= MAX_TILE_CACHE) {
        const oldest = tileMemoryCache.keys().next().value;
        if (oldest) tileMemoryCache.delete(oldest);
      }
      tileMemoryCache.set(cacheKey, { buf, contentType, cachedAt: Date.now() });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Tile-Cache', 'MISS');
      res.status(200).send(buf);
    } catch {
      res.status(502).json({ error: 'Failed to load map tile.' });
    }
  });

  // Optional local-disk world backup/sync (stores clean JSON files in .local_worlds/)
  app.get('/api/local-worlds', async (_req, res) => {
    try {
      await fs.mkdir(LOCAL_WORLDS_DIR, { recursive: true });
      const entries = await fs.readdir(LOCAL_WORLDS_DIR);
      const worlds: Array<{ id: string; title: string; updatedAt: string; sizeBytes: number }> = [];
      for (const file of entries) {
        if (!file.endsWith('.json')) continue;
        try {
          const full = path.join(LOCAL_WORLDS_DIR, file);
          const stat = await fs.stat(full);
          const raw = await fs.readFile(full, 'utf8');
          const parsed = JSON.parse(raw) as { id?: string; title?: string; updatedAt?: string };
          worlds.push({
            id: parsed.id || file.replace(/\.json$/, ''),
            title: parsed.title || file.replace(/\.json$/, ''),
            updatedAt: parsed.updatedAt || stat.mtime.toISOString(),
            sizeBytes: stat.size,
          });
        } catch {
          // skip unreadable files
        }
      }
      worlds.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      res.json({ worlds });
    } catch (err) {
      res.status(500).json({ error: 'Could not list local worlds.', detail: String(err) });
    }
  });

  app.get('/api/local-worlds/:id', async (req, res) => {
    const filename = safeWorldFilename(String(req.params.id || ''));
    if (!filename) {
      res.status(400).json({ error: 'Invalid world id.' });
      return;
    }
    try {
      const raw = await fs.readFile(path.join(LOCAL_WORLDS_DIR, filename), 'utf8');
      res.setHeader('Content-Type', 'application/json');
      res.status(200).send(raw);
    } catch {
      res.status(404).json({ error: 'World backup not found on disk.' });
    }
  });

  app.put('/api/local-worlds/:id', express.json({ limit: '25mb' }), async (req, res) => {
    const filename = safeWorldFilename(String(req.params.id || ''));
    if (!filename) {
      res.status(400).json({ error: 'Invalid world id.' });
      return;
    }
    try {
      await fs.mkdir(LOCAL_WORLDS_DIR, { recursive: true });
      const payload = JSON.stringify(req.body, null, 2);
      const fullPath = path.join(LOCAL_WORLDS_DIR, filename);
      await fs.writeFile(fullPath, payload, 'utf8');
      res.json({ ok: true, id: req.params.id, bytes: Buffer.byteLength(payload, 'utf8'), path: `.local_worlds/${filename}` });
    } catch (err) {
      res.status(500).json({ error: 'Failed to save world to disk.', detail: String(err) });
    }
  });

  // High-detail Overpass vector geometry + 5x5 Open-Meteo DEM grid projected directly to plan metres
  app.get('/api/local-map-features', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const widthM = Math.max(200, Math.min(12000, Number(req.query.widthM) || 1600));
    const heightM = Math.max(200, Math.min(12000, Number(req.query.heightM) || 1200));

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
      res.status(400).json({ error: 'Valid lat and lon coordinates are required.' });
      return;
    }

    const mPerLat = 111320;
    const mPerLon = Math.max(15000, 111320 * Math.cos((lat * Math.PI) / 180));
    const dLat = heightM / 2 / mPerLat;
    const dLon = widthM / 2 / mPerLon;
    const south = lat - dLat;
    const north = lat + dLat;
    const west = lon - dLon;
    const east = lon + dLon;

    const toPlanXY = (pLat: number, pLon: number): [number, number] => [
      Math.round((widthM / 2 + (pLon - lon) * mPerLon) * 10) / 10,
      Math.round((heightM / 2 - (pLat - lat) * mPerLat) * 10) / 10,
    ];

    // 1. 5x5 Elevation grid (25 points in one Open-Meteo call)
    const cols = 5;
    const rows = 5;
    const gridLats: number[] = [];
    const gridLons: number[] = [];
    for (let r = 0; r < rows; r++) {
      const fY = r / (rows - 1);
      const pLat = north - fY * (north - south);
      for (let c = 0; c < cols; c++) {
        const fX = c / (cols - 1);
        const pLon = west + fX * (east - west);
        gridLats.push(pLat);
        gridLons.push(pLon);
      }
    }

    const elevPromise = (async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${gridLats
          .map((v) => v.toFixed(5))
          .join(',')}&longitude=${gridLons.map((v) => v.toFixed(5)).join(',')}`;
        const resp = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!resp.ok) return null;
        const json = (await resp.json()) as { elevation?: number[] };
        if (!Array.isArray(json.elevation) || json.elevation.length < cols * rows) return null;
        const values = json.elevation.slice(0, cols * rows).map((v) => Math.round(Number(v) || 0));
        return {
          cols,
          rows,
          values,
          minM: Math.min(...values),
          maxM: Math.max(...values),
          visible: true,
        };
      } catch {
        return null;
      }
    })();

    // 2. Overpass vector geometry inside exact plan bounding box
    const bbox = `${south.toFixed(6)},${west.toFixed(6)},${north.toFixed(6)},${east.toFixed(6)}`;
    const overpassQuery = `
[out:json][timeout:10];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|track)$"](${bbox});
  way["railway"~"^(rail|light_rail)$"](${bbox});
  way["aeroway"~"^(runway|taxiway|apron)$"](${bbox});
  node["aeroway"="helipad"](${bbox});
  way["man_made"~"^(pier|breakwater|quay|groyne)$"](${bbox});
  way["waterway"~"^(river|canal|stream)$"](${bbox});
  way["natural"~"^(water|wood|coastline)$"](${bbox});
  way["landuse"~"^(forest|harbour|military|industrial)$"](${bbox});
  way["barrier"~"^(wall|city_wall|fence)$"](${bbox});
  way["historic"~"^(fort|castle|bunker)$"](${bbox});
  node["historic"~"^(fort|castle|bunker)$"](${bbox});
  way["building"](${bbox});
);
out geom 260;
`.trim();

    interface OsmGeomPt {
      lat: number;
      lon: number;
    }
    interface OsmGeomEl {
      type: 'node' | 'way' | 'relation';
      id: number;
      lat?: number;
      lon?: number;
      geometry?: OsmGeomPt[];
      tags?: Record<string, string>;
    }

    const osmPromise = (async (): Promise<{ elements: OsmGeomEl[]; degraded: boolean }> => {
      const endpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ];
      for (const ep of endpoints) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 9500);
          const resp = await fetch(ep, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'ThraceAtlasStudio/1.0 (local-plan-import)',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!resp.ok) continue;
          const json = (await resp.json()) as { elements?: OsmGeomEl[] };
          if (Array.isArray(json.elements)) {
            return { elements: json.elements, degraded: false };
          }
        } catch {
          // try fallback
        }
      }
      return { elements: [], degraded: true };
    })();

    const [elevation, osm] = await Promise.all([elevPromise, osmPromise]);

    const simplify = (pts: [number, number][], maxPts = 42): [number, number][] => {
      if (pts.length <= maxPts) return pts;
      const step = (pts.length - 1) / (maxPts - 1);
      const out: [number, number][] = [];
      for (let i = 0; i < maxPts; i++) out.push(pts[Math.round(i * step)]);
      return out;
    };

    type ImportGroup = 'roads' | 'water' | 'forests' | 'buildings' | 'ports_air' | 'forts';
    interface ImportedItem {
      group: ImportGroup;
      k: string;
      n: string;
      at?: [number, number];
      pts?: [number, number][];
      poly?: [number, number][];
      w?: number;
      h?: number;
      strokeW?: number;
    }

    const items: ImportedItem[] = [];
    const buildings: Array<{ area: number; item: ImportedItem }> = [];

    for (const el of osm.elements) {
      const tags = el.tags || {};
      const name = (tags.name || '').trim();

      if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
        const at = toPlanXY(el.lat, el.lon);
        if (tags.aeroway === 'helipad') {
          items.push({ group: 'ports_air', k: 'helipad', n: name || 'Helipad', at });
        } else if (tags.historic === 'bunker') {
          items.push({ group: 'forts', k: 'bunker', n: name || 'Bunker', at });
        } else if (tags.historic === 'fort' || tags.historic === 'castle') {
          items.push({ group: 'forts', k: 'hq', n: name || 'Historic Fort', at });
        }
        continue;
      }

      if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
      const rawPts = el.geometry.map((p) => toPlanXY(p.lat, p.lon));
      const first = el.geometry[0];
      const last = el.geometry[el.geometry.length - 1];
      const isClosed =
        el.geometry.length >= 4 &&
        Math.hypot(first.lat - last.lat, first.lon - last.lon) < 0.00015;

      if (tags.aeroway === 'runway') {
        items.push({
          group: 'ports_air',
          k: 'runway',
          n: name || 'Runway',
          pts: simplify(rawPts, 24),
          strokeW: 36,
        });
      } else if (tags.aeroway === 'taxiway') {
        items.push({
          group: 'ports_air',
          k: 'road',
          n: name || 'Taxiway',
          pts: simplify(rawPts, 24),
          strokeW: 16,
        });
      } else if (tags.aeroway === 'apron' && isClosed) {
        items.push({
          group: 'ports_air',
          k: 'zone',
          n: name || 'Apron',
          poly: simplify(rawPts.slice(0, -1), 36),
        });
      } else if (tags.man_made === 'pier' || tags.man_made === 'breakwater' || tags.man_made === 'quay' || tags.man_made === 'groyne') {
        items.push({
          group: 'ports_air',
          k: 'pier',
          n: name || (tags.man_made === 'breakwater' ? 'Breakwater' : 'Pier'),
          pts: simplify(rawPts, 32),
          strokeW: tags.man_made === 'breakwater' ? 20 : 18,
        });
      } else if (tags.railway === 'rail' || tags.railway === 'light_rail') {
        items.push({
          group: 'roads',
          k: 'rail',
          n: name || 'Rail Line',
          pts: simplify(rawPts, 40),
        });
      } else if (tags.highway) {
        const hw = tags.highway;
        const strokeW =
          hw === 'motorway' || hw === 'trunk'
            ? 20
            : hw === 'primary' || hw === 'secondary'
              ? 14
              : hw === 'tertiary' || hw === 'residential'
                ? 10
                : 7;
        items.push({
          group: 'roads',
          k: 'road',
          n: name || hw[0].toUpperCase() + hw.slice(1),
          pts: simplify(rawPts, 36),
          strokeW,
        });
      } else if (tags.barrier === 'wall' || tags.barrier === 'city_wall') {
        items.push({
          group: 'forts',
          k: 'wall',
          n: name || 'Wall',
          pts: simplify(rawPts, 36),
        });
      } else if (tags.barrier === 'fence') {
        items.push({
          group: 'forts',
          k: 'fence',
          n: name || 'Fence',
          pts: simplify(rawPts, 36),
        });
      } else if (tags.historic === 'fort' || tags.historic === 'castle') {
        if (isClosed) {
          items.push({
            group: 'forts',
            k: 'islandfort',
            n: name || 'Fort',
            poly: simplify(rawPts.slice(0, -1), 40),
          });
        } else {
          items.push({
            group: 'forts',
            k: 'wall',
            n: name || 'Fort Wall',
            pts: simplify(rawPts, 36),
          });
        }
      } else if (tags.natural === 'water' || tags.landuse === 'harbour') {
        if (isClosed) {
          items.push({
            group: 'water',
            k: 'water',
            n: name || (tags.landuse === 'harbour' ? 'Harbour Basin' : 'Water'),
            poly: simplify(rawPts.slice(0, -1), 44),
          });
        }
      } else if (tags.natural === 'coastline') {
        items.push({
          group: 'water',
          k: 'pier',
          n: 'Coastline',
          pts: simplify(rawPts, 48),
          strokeW: 5,
        });
      } else if (tags.waterway) {
        items.push({
          group: 'water',
          k: 'tunnel',
          n: name || tags.waterway[0].toUpperCase() + tags.waterway.slice(1),
          pts: simplify(rawPts, 42),
          strokeW: tags.waterway === 'river' ? 18 : tags.waterway === 'canal' ? 14 : 7,
        });
      } else if (tags.natural === 'wood' || tags.landuse === 'forest') {
        if (isClosed) {
          items.push({
            group: 'forests',
            k: 'forest',
            n: name || 'Woodland',
            poly: simplify(rawPts.slice(0, -1), 38),
          });
        }
      } else if ((tags.landuse === 'military' || tags.landuse === 'industrial') && isClosed) {
        items.push({
          group: 'buildings',
          k: 'zone',
          n: name || (tags.landuse === 'military' ? 'Military Area' : 'Industrial Yard'),
          poly: simplify(rawPts.slice(0, -1), 36),
        });
      } else if (tags.building && isClosed) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const [px, py] of rawPts) {
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
        const area = Math.max(0, (maxX - minX) * (maxY - minY));
        if (area >= 120) {
          buildings.push({
            area,
            item: {
              group: 'buildings',
              k: area > 2200 ? 'warehouse' : 'zone',
              n: name || 'Building',
              poly: simplify(rawPts.slice(0, -1), 16),
              at: [(minX + maxX) / 2, (minY + maxY) / 2],
              w: Math.max(18, Math.round(maxX - minX)),
              h: Math.max(14, Math.round(maxY - minY)),
            },
          });
        }
      }
    }

    // Keep largest 45 buildings as crisp polygons so the studio stays uncluttered
    buildings.sort((a, b) => b.area - a.area);
    for (const b of buildings.slice(0, 45)) {
      items.push({
        group: 'buildings',
        k: 'zone',
        n: b.item.n,
        poly: b.item.poly,
      });
    }

    const counts: Record<ImportGroup, number> = {
      roads: 0,
      water: 0,
      forests: 0,
      buildings: 0,
      ports_air: 0,
      forts: 0,
    };
    for (const it of items) counts[it.group]++;

    res.json({
      lat,
      lon,
      widthM,
      heightM,
      osmDegraded: osm.degraded,
      elevation,
      counts,
      items,
      sources: ['OpenStreetMap Overpass (ODbL)', 'Open-Meteo Copernicus DEM'],
    });
  });

  // High-resolution regional DEM + OSM ground-cover grid scanner for art-map terrain painting
  app.post('/api/regional-terrain-grid', async (req, res) => {
    const body = (req.body || {}) as {
      minLon?: number;
      minLat?: number;
      maxLon?: number;
      maxLat?: number;
      cols?: number;
      rows?: number;
    };
    const minLon = Number(body.minLon);
    const minLat = Number(body.minLat);
    const maxLon = Number(body.maxLon);
    const maxLat = Number(body.maxLat);
    if (
      !Number.isFinite(minLon) ||
      !Number.isFinite(minLat) ||
      !Number.isFinite(maxLon) ||
      !Number.isFinite(maxLat) ||
      maxLon <= minLon ||
      maxLat <= minLat
    ) {
      res.status(400).json({ error: 'Valid bounding box [minLon, minLat, maxLon, maxLat] is required.' });
      return;
    }

    const cols = Math.max(8, Math.min(28, Math.round(Number(body.cols) || 20)));
    const rows = Math.max(8, Math.min(28, Math.round(Number(body.rows) || 20)));
    const totalCells = cols * rows;

    // Build cell-center sample coordinates (row 0 = north -> row N-1 = south)
    const sampleLats: number[] = [];
    const sampleLons: number[] = [];
    for (let r = 0; r < rows; r++) {
      const lat = maxLat - ((r + 0.5) / rows) * (maxLat - minLat);
      for (let c = 0; c < cols; c++) {
        const lon = minLon + ((c + 0.5) / cols) * (maxLon - minLon);
        sampleLats.push(lat);
        sampleLons.push(lon);
      }
    }

    // 1. Batched Open-Meteo Copernicus DEM elevation lookup (<= 96 points per batch)
    const fetchElevations = async (): Promise<number[] | null> => {
      try {
        const chunkSize = 96;
        const out: number[] = new Array(totalCells).fill(0);
        for (let offset = 0; offset < totalCells; offset += chunkSize) {
          const sliceLats = sampleLats.slice(offset, offset + chunkSize).map((v) => v.toFixed(4)).join(',');
          const sliceLons = sampleLons.slice(offset, offset + chunkSize).map((v) => v.toFixed(4)).join(',');
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 5000);
          const resp = await fetch(
            `https://api.open-meteo.com/v1/elevation?latitude=${sliceLats}&longitude=${sliceLons}`,
            { signal: ctrl.signal }
          );
          clearTimeout(timer);
          if (!resp.ok) return null;
          const json = (await resp.json()) as { elevation?: number[] };
          if (!Array.isArray(json.elevation) || json.elevation.length === 0) return null;
          for (let i = 0; i < json.elevation.length && offset + i < totalCells; i++) {
            out[offset + i] = Math.round(Number(json.elevation[i]) || 0);
          }
        }
        return out;
      } catch {
        return null;
      }
    };

    // 2. Overpass OSM land-cover sampling (for bounding boxes up to ~8 deg span)
    type GroundKind =
      | 'water'
      | 'plain'
      | 'farmland'
      | 'forest'
      | 'hills'
      | 'mountain'
      | 'alpine'
      | 'marsh'
      | 'desert'
      | 'urban';

    interface OsmCenterEl {
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }

    const fetchOsmLandCover = async (): Promise<OsmCenterEl[]> => {
      const span = Math.max(maxLon - minLon, maxLat - minLat);
      if (span > 12) return [];
      const bbox = `${minLat.toFixed(4)},${minLon.toFixed(4)},${maxLat.toFixed(4)},${maxLon.toFixed(4)}`;
      const query = `
[out:json][timeout:7];
(
  way["natural"~"^(wood|wetland|water|sand|scree|bare_rock|heath|scrub)$"](${bbox});
  way["landuse"~"^(forest|farmland|orchard|vineyard|residential|industrial|meadow)$"](${bbox});
  node["natural"="peak"](${bbox});
  node["place"~"^(city|town)$"](${bbox});
);
out center 220;
`.trim();

      const endpoints = [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ];
      for (const ep of endpoints) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 6500);
          const resp = await fetch(ep, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'User-Agent': 'ThraceWorldAtlasStudio/1.0 (regional-terrain-painter)',
            },
            body: `data=${encodeURIComponent(query)}`,
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (!resp.ok) continue;
          const json = (await resp.json()) as { elements?: OsmCenterEl[] };
          if (Array.isArray(json.elements)) return json.elements;
        } catch {
          // try fallback
        }
      }
      return [];
    };

    const [elevations, osmEls] = await Promise.all([fetchElevations(), fetchOsmLandCover()]);

    if (!elevations) {
      // Return HTTP 200 cleanly so client seamlessly runs the deterministic procedural atlas synthesizer
      res.json({
        source: 'offline_fallback',
        degraded: true,
        cols,
        rows,
        elevations: [],
        groundCover: [],
      });
      return;
    }

    // Classify initial ground cover from elevation & latitude
    const groundCover: GroundKind[] = elevations.map((elev, idx) => {
      const lat = sampleLats[idx];
      if (elev <= 1) return 'water';
      if (elev >= 1950) return 'alpine';
      if (elev >= 1050) return 'mountain';
      if (elev >= 440) return 'hills';
      if (lat < 31.5 && elev < 700) return 'desert';
      return 'plain';
    });

    // Stamp OSM land-cover features into nearest cells
    for (const el of osmEls) {
      const tags = el.tags || {};
      const elLat = el.lat ?? el.center?.lat;
      const elLon = el.lon ?? el.center?.lon;
      if (typeof elLat !== 'number' || typeof elLon !== 'number') continue;
      const c = Math.floor(((elLon - minLon) / (maxLon - minLon)) * cols);
      const r = Math.floor(((maxLat - elLat) / (maxLat - minLat)) * rows);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      const idx = r * cols + c;
      if (groundCover[idx] === 'water') continue;

      let kind: GroundKind | null = null;
      if (tags.natural === 'wood' || tags.landuse === 'forest') kind = 'forest';
      else if (tags.natural === 'wetland') kind = 'marsh';
      else if (tags.natural === 'sand') kind = 'desert';
      else if (tags.natural === 'peak') kind = elevations[idx] > 1700 ? 'alpine' : 'mountain';
      else if (tags.landuse === 'farmland' || tags.landuse === 'orchard' || tags.landuse === 'vineyard') kind = 'farmland';
      else if (tags.landuse === 'residential' || tags.landuse === 'industrial' || tags.place === 'city' || tags.place === 'town') kind = 'urban';
      else if (tags.natural === 'water') kind = 'water';

      if (kind) {
        groundCover[idx] = kind;
      }
    }

    res.json({
      source: 'live_dem_osm',
      degraded: osmEls.length === 0,
      cols,
      rows,
      elevations,
      groundCover,
      osmFeatureCount: osmEls.length,
    });
  });

  app.post('/api/kernel', async (req, res) => {
    const body = (req.body || {}) as KernelRequestBody;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const mode = body.mode === 'adjudicate' ? 'adjudicate' : 'omnibar';

    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in the server environment.',
      });
      return;
    }

    const systemInstruction =
      mode === 'adjudicate'
        ? [
            'You are a grounded tabletop wargame referee & operational umpire for an interactive historical/worldbuilding atlas covering Europe, the Mediterranean, the Middle East, North/Sahel Africa, and the Atlantic.',
            'Given the active Scenario briefing, theater units, objectives, turn log, and the player orders, adjudicate the turn cleanly, fairly, and vividly in 2-4 concise sentences.',
            'Suggest any concrete map adjustments (proposals) or camera focus actions (uiActions) only if directly relevant, and provide 2-3 sharp tactical follow-up prompts.',
            'Always return valid JSON matching the exact schema.',
          ].join(' ')
        : [
            'You are the integrated Verd-Bar Interaction Kernel co-pilot inside a worldbuilding and tabletop wargame atlas spanning Europe, the Atlantic Ocean, the Mediterranean, the Middle East, and Africa (lon -18 to 60, lat 10 to 60).',
            'Help the creator every step of the way: navigate the map, switch between the 5 map styles (maritime/biome/resource/gallery/tactical), analyze supply lines, fronts, powers, climate/resources, or worldbuilding realism, and propose new units, cities, bases, or routes when asked.',
            'Use real geographic coordinates (lon, lat) within [-18..60, 10..60] for any flyTo or placement proposals. When context.mapAnchor is provided and the user says "here", "this point", or requests placing forces without naming another city, anchor proposals tightly around context.mapAnchor with clean tactical spacing and consider context.nearestToAnchor.',
            'Keep replies concise, insightful, and practical (2-4 sentences). Always include 2-3 helpful clickable followUps.',
            'Always return valid JSON matching the exact schema.',
          ].join(' ');

    const contextText = body.context ? JSON.stringify(body.context) : '{}';
    const userInput = `LIVE WORLD CONTEXT:\n${contextText}\n\nUSER REQUEST:\n${prompt}`;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userInput,
        system_instruction: systemInstruction,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: KERNEL_RESPONSE_SCHEMA,
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const rawText = interaction.output_text || '';
      if (!rawText) {
        res.status(502).json({ error: 'Model returned an empty response.' });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        parsed = JSON.parse(cleaned);
      }

      res.json(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to contact AI kernel.';
      console.error('[kernel] error:', message);
      res.status(502).json({ error: message });
    }
  });

  // --- Separate Map Chat API (/api/chat) ---
  // Provider, key, model, and optional passcode live strictly on the server.
  type ChatProviderName = 'gemini' | 'claude' | 'openrouter';
  interface ChatTurnMsg {
    role: 'user' | 'assistant';
    text: string;
  }
  interface ProviderSendArgs {
    system: string;
    contextBlock?: string;
    messages: ChatTurnMsg[];
    apiKey: string;
    model: string;
    jsonMode?: boolean;
  }

  const resolveChatConfig = (): {
    provider: ChatProviderName;
    apiKey: string;
    model: string;
    passcodeRequired: boolean;
  } => {
    const rawProv = (process.env.CHAT_PROVIDER || '').trim().toLowerCase();
    const rawModel = (process.env.CHAT_MODEL || '').trim();
    const customKey = (process.env.CHAT_API_KEY || '').trim();
    const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();

    let provider: ChatProviderName = 'gemini';
    if (
      rawProv === 'openrouter' ||
      (!rawProv && (openRouterKey || customKey.startsWith('sk-or-')))
    ) {
      provider = 'openrouter';
    } else if (
      rawProv === 'claude' ||
      rawProv === 'anthropic' ||
      (!rawProv && rawModel.toLowerCase().includes('claude'))
    ) {
      provider = 'claude';
    }

    const apiKey =
      provider === 'openrouter'
        ? customKey || openRouterKey
        : customKey || (provider === 'gemini' ? (process.env.GEMINI_API_KEY || '').trim() : '');

    const model =
      rawModel ||
      (provider === 'openrouter'
        ? (process.env.OPENROUTER_MODEL || '').trim() || 'openrouter/auto'
        : provider === 'claude'
          ? 'claude-sonnet-4-20250514'
          : 'gemini-helium');

    const passcodeRequired = Boolean((process.env.CHAT_PASSCODE || '').trim());
    return { provider, apiKey, model, passcodeRequired };
  };

  const verifyChatPasscode = (provided: string | undefined): boolean => {
    const expected = (process.env.CHAT_PASSCODE || '').trim();
    if (!expected) return true;
    if (!provided) return false;
    const a = Buffer.from(provided.trim(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  };

  const CHAT_PROVIDERS: Record<ChatProviderName, (args: ProviderSendArgs) => Promise<string>> = {
    gemini: async ({ system, contextBlock, messages, apiKey, model, jsonMode }) => {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const steps: Array<Record<string, unknown>> = [];
      if (contextBlock) {
        steps.push({ type: 'user_input', content: [{ type: 'text', text: contextBlock }] });
        steps.push({
          type: 'model_output',
          content: [{ type: 'text', text: 'Context loaded.' }],
        });
      }
      for (const m of messages) {
        if (m.role === 'user') {
          steps.push({ type: 'user_input', content: [{ type: 'text', text: m.text }] });
        } else {
          steps.push({ type: 'model_output', content: [{ type: 'text', text: m.text }] });
        }
      }
      const interaction = await ai.interactions.create({
        model,
        input: steps as unknown as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: system,
        ...(jsonMode
          ? {
              response_format: {
                type: 'text',
                mime_type: 'application/json',
              },
            }
          : {}),
        generation_config: {
          thinking_level: jsonMode ? 'low' : 'medium',
        },
        store: false,
      });
      return (interaction.output_text || '').trim();
    },

    claude: async ({ system, contextBlock, messages, apiKey, model }) => {
      const systemBlocks: Array<Record<string, unknown>> = [
        { type: 'text', text: system },
      ];
      if (contextBlock) {
        systemBlocks.push({
          type: 'text',
          text: contextBlock,
          cache_control: { type: 'ephemeral' },
        });
      }
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 3200,
          system: systemBlocks,
          messages: messages.map((m) => ({
            role: m.role,
            content: m.text,
          })),
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`Claude API returned HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}`);
      }
      const data = (await resp.json()) as { content?: Array<{ type: string; text?: string }> };
      return (data.content || [])
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('\n')
        .trim();
    },

    openrouter: async ({ system, contextBlock, messages, apiKey, model, jsonMode }) => {
      const openAiMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
        { role: 'system', content: contextBlock ? `${system}\n\n${contextBlock}` : system },
        ...messages.map((m) => ({ role: m.role, content: m.text })),
      ];
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'X-Title': 'Atlas Studio Map Chat',
      };
      const appUrl = (process.env.APP_URL || '').trim();
      if (appUrl && /^https?:\/\//i.test(appUrl)) {
        headers['HTTP-Referer'] = appUrl;
      }

      const sendRequest = async (withJsonFormat: boolean) => {
        const payload: Record<string, unknown> = {
          model,
          messages: openAiMessages,
          max_tokens: 3200,
        };
        if (withJsonFormat) {
          payload.response_format = { type: 'json_object' };
        }
        return fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
      };

      let resp = await sendRequest(Boolean(jsonMode));
      if (!resp.ok && jsonMode && resp.status === 400) {
        const errText = await resp.text().catch(() => '');
        if (/response_format|json_object/i.test(errText)) {
          resp = await sendRequest(false);
        } else {
          throw new Error(`OpenRouter API returned HTTP 400${errText ? `: ${errText.slice(0, 200)}` : ''}`);
        }
      }
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`OpenRouter API returned HTTP ${resp.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}`);
      }
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content === 'string') return content.trim();
      if (Array.isArray(content)) {
        return content
          .map((part) => (typeof part?.text === 'string' ? part.text : ''))
          .join('\n')
          .trim();
      }
      return '';
    },
  };

  app.get('/api/chat/status', (_req, res) => {
    const cfg = resolveChatConfig();
    res.json({
      configured: Boolean(cfg.apiKey),
      provider: cfg.provider,
      model: cfg.model,
      passcodeRequired: cfg.passcodeRequired,
    });
  });

  app.get('/api/system/diagnostics', async (req, res) => {
    const startedAt = Date.now();
    const probeExternal = req.query.probeExternal === '1' || req.query.probeExternal === 'true';

    interface BackendCheck {
      id: string;
      layer: 'backend' | 'assets' | 'ai' | 'external';
      label: string;
      status: 'green' | 'amber' | 'red';
      summary: string;
      detail?: string;
      location?: string;
      fixHint?: string;
      latencyMs?: number;
    }

    const checks: BackendCheck[] = [];

    // 1. Express Backend API
    checks.push({
      id: 'backend_api',
      layer: 'backend',
      label: 'Express Studio Server',
      status: 'green',
      summary: `Online on port ${PORT} (${isProd ? 'production bundle' : 'dev middleware'})`,
      detail: `Node ${process.version} · Uptime ${Math.round(process.uptime())}s`,
      location: 'server.ts',
      latencyMs: Date.now() - startedAt,
    });

    // 2. Frontend Bundle / Entrypoint
    const bundleT0 = Date.now();
    try {
      if (isProd) {
        const distIndex = path.resolve(__dirname, 'dist', 'index.html');
        const distAssetsDir = path.resolve(__dirname, 'dist', 'assets');
        await fs.access(distIndex);
        const assetFiles = await fs.readdir(distAssetsDir);
        const jsCount = assetFiles.filter((f) => f.endsWith('.js')).length;
        const cssCount = assetFiles.filter((f) => f.endsWith('.css')).length;
        if (jsCount > 0 && cssCount > 0) {
          checks.push({
            id: 'frontend_bundle',
            layer: 'assets',
            label: 'Compiled Frontend Bundle (dist/)',
            status: 'green',
            summary: `dist/index.html ready (${jsCount} JS, ${cssCount} CSS)`,
            location: 'dist/index.html',
            latencyMs: Date.now() - bundleT0,
          });
        } else {
          checks.push({
            id: 'frontend_bundle',
            layer: 'assets',
            label: 'Compiled Frontend Bundle (dist/)',
            status: 'red',
            summary: 'Missing compiled JS/CSS chunks in dist/assets/',
            location: 'dist/assets/',
            fixHint: 'Run "npm run build" (or re-run the auto-launcher) to rebuild dist/.',
            latencyMs: Date.now() - bundleT0,
          });
        }
      } else {
        await fs.access(path.resolve(__dirname, 'index.html'));
        await fs.access(path.resolve(__dirname, 'src', 'main.tsx'));
        checks.push({
          id: 'frontend_bundle',
          layer: 'assets',
          label: 'Vite Dev Entry (src/main.tsx)',
          status: 'green',
          summary: 'index.html and src/main.tsx verified',
          location: 'src/main.tsx',
          latencyMs: Date.now() - bundleT0,
        });
      }
    } catch (err) {
      checks.push({
        id: 'frontend_bundle',
        layer: 'assets',
        label: 'Frontend Bundle',
        status: 'red',
        summary: 'Frontend entry files missing or unreadable',
        detail: err instanceof Error ? err.message : String(err),
        location: isProd ? 'dist/index.html' : 'index.html',
        fixHint: 'Run "npm run build" to generate dist/index.html.',
        latencyMs: Date.now() - bundleT0,
      });
    }

    // 3. Cartography Textures, Studio Banners & Library Dossiers
    const assetsT0 = Date.now();
    try {
      const assetsRoot = isProd
        ? path.resolve(__dirname, 'dist', 'assets')
        : path.resolve(__dirname, 'public', 'assets');
      const [textures, images, docs] = await Promise.all([
        fs.readdir(path.join(assetsRoot, 'textures')).catch(() => [] as string[]),
        fs.readdir(path.join(assetsRoot, 'images')).catch(() => [] as string[]),
        fs.readdir(path.join(assetsRoot, 'aistudio')).catch(() => [] as string[]),
      ]);
      const mdCount = docs.filter((f) => f.endsWith('.md')).length;
      if (textures.length >= 3 && images.length >= 3 && mdCount >= 1) {
        checks.push({
          id: 'static_assets',
          layer: 'assets',
          label: 'Cartography Textures, Banners & Library Docs',
          status: 'green',
          summary: `${textures.length} textures · ${images.length} studio banners · ${mdCount} dossiers`,
          location: isProd ? 'dist/assets/' : 'public/assets/',
          latencyMs: Date.now() - assetsT0,
        });
      } else {
        checks.push({
          id: 'static_assets',
          layer: 'assets',
          label: 'Cartography Textures, Banners & Library Docs',
          status: 'amber',
          summary: `Partial assets (${textures.length} textures, ${images.length} banners, ${mdCount} dossiers)`,
          location: isProd ? 'dist/assets/' : 'public/assets/',
          fixHint: 'Ensure public/assets/{textures,images,aistudio} are present and rebuild dist/.',
          latencyMs: Date.now() - assetsT0,
        });
      }
    } catch (err) {
      checks.push({
        id: 'static_assets',
        layer: 'assets',
        label: 'Cartography Assets',
        status: 'red',
        summary: 'Asset directory unreadable',
        detail: err instanceof Error ? err.message : String(err),
        location: 'public/assets/',
        fixHint: 'Verify public/assets/ exists and has read permissions.',
        latencyMs: Date.now() - assetsT0,
      });
    }

    // 4. Local Disk Backup Directory (.local_worlds/)
    const diskT0 = Date.now();
    const diskBackups: Array<{ id: string; bytes: number; updatedAt: string }> = [];
    try {
      await fs.mkdir(LOCAL_WORLDS_DIR, { recursive: true });
      const probeFile = path.join(LOCAL_WORLDS_DIR, '.diag_probe');
      await fs.writeFile(probeFile, 'ok', 'utf8');
      await fs.unlink(probeFile);
      const files = await fs.readdir(LOCAL_WORLDS_DIR);
      for (const f of files) {
        if (!f.endsWith('.json')) continue;
        const st = await fs.stat(path.join(LOCAL_WORLDS_DIR, f));
        diskBackups.push({
          id: f.replace(/\.json$/i, ''),
          bytes: st.size,
          updatedAt: st.mtime.toISOString(),
        });
      }
      diskBackups.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      checks.push({
        id: 'disk_backup_store',
        layer: 'backend',
        label: 'Local Disk World Backups (.local_worlds/)',
        status: 'green',
        summary: `Read/Write verified · ${diskBackups.length} backup${diskBackups.length === 1 ? '' : 's'} on disk`,
        location: '.local_worlds/',
        latencyMs: Date.now() - diskT0,
      });
    } catch (err) {
      checks.push({
        id: 'disk_backup_store',
        layer: 'backend',
        label: 'Local Disk World Backups (.local_worlds/)',
        status: 'red',
        summary: 'Cannot write to .local_worlds/ folder',
        detail: err instanceof Error ? err.message : String(err),
        location: LOCAL_WORLDS_DIR,
        fixHint: 'Check folder write permissions; browser IndexedDB saves will still work.',
        latencyMs: Date.now() - diskT0,
      });
    }

    // 5. AI Chat Provider Configuration (never exposes secret values)
    const chatCfg = resolveChatConfig();
    if (chatCfg.apiKey) {
      checks.push({
        id: 'ai_chat_backend',
        layer: 'ai',
        label: 'AI Chat & Co-Pilot Provider',
        status: 'green',
        summary: `Connected (${chatCfg.provider} · ${chatCfg.model})${chatCfg.passcodeRequired ? ' · Passcode protected' : ''}`,
        location: '/api/chat',
      });
    } else {
      checks.push({
        id: 'ai_chat_backend',
        layer: 'ai',
        label: 'AI Chat & Co-Pilot Provider',
        status: 'amber',
        summary: 'Offline Local Story Desk active (optional AI key not set in .env)',
        detail: 'Built-in Grounded Story Desk works with zero keys. Add GEMINI_API_KEY / CHAT_API_KEY in .env or paste a session key in AI Chat Hub for live LLM replies.',
        location: '.env / Session Key',
      });
    }

    // 6. Optional Live External Geo / DEM Connectivity Probe
    if (probeExternal) {
      const geoT0 = Date.now();
      try {
        const resp = await fetch(
          'https://api.open-meteo.com/v1/elevation?latitude=41.67&longitude=26.56',
          { signal: AbortSignal.timeout(2500) }
        );
        if (resp.ok) {
          checks.push({
            id: 'external_geo',
            layer: 'external',
            label: 'External DEM & Terrain Scan APIs',
            status: 'green',
            summary: 'Live Open-Meteo elevation API reachable',
            location: '/api/regional-terrain-grid',
            latencyMs: Date.now() - geoT0,
          });
        } else {
          checks.push({
            id: 'external_geo',
            layer: 'external',
            label: 'External DEM & Terrain Scan APIs',
            status: 'amber',
            summary: `Upstream returned HTTP ${resp.status} — procedural atlas fallback active`,
            location: '/api/regional-terrain-grid',
            latencyMs: Date.now() - geoT0,
          });
        }
      } catch (err) {
        checks.push({
          id: 'external_geo',
          layer: 'external',
          label: 'External DEM & Terrain Scan APIs',
          status: 'amber',
          summary: 'Offline or blocked — built-in procedural relief fallback active',
          detail: err instanceof Error ? err.message : String(err),
          location: '/api/regional-terrain-grid',
          latencyMs: Date.now() - geoT0,
        });
      }
    } else {
      checks.push({
        id: 'external_geo',
        layer: 'external',
        label: 'External DEM & OSM Terrain Proxy',
        status: 'green',
        summary: 'Proxy endpoints mounted (click "Probe Live Web APIs" to test internet reachability)',
        location: '/api/terrain-intel & /api/regional-terrain-grid',
      });
    }

    const hasRed = checks.some((c) => c.status === 'red');
    const hasAmber = checks.some((c) => c.status === 'amber');
    const overallStatus: 'green' | 'amber' | 'red' = hasRed
      ? 'red'
      : hasAmber
        ? 'amber'
        : 'green';

    res.json({
      ok: !hasRed,
      overallStatus,
      checkedAt: new Date().toISOString(),
      nodeVersion: process.version,
      mode: isProd ? 'production' : 'development',
      port: PORT,
      uptimeSec: Math.round(process.uptime()),
      checks,
      diskBackups,
    });
  });

  app.post('/api/chat', async (req, res) => {
    const baseCfg = resolveChatConfig();
    const providedPass = typeof req.headers['x-chat-passcode'] === 'string'
      ? req.headers['x-chat-passcode']
      : undefined;
    if (!verifyChatPasscode(providedPass)) {
      res.status(401).json({
        error: 'A valid chat passcode is required on this server.',
        passcodeRequired: true,
      });
      return;
    }

    // Optional session-only key override from client (never stored server-side)
    const headerKey =
      typeof req.headers['x-chat-api-key'] === 'string' ? req.headers['x-chat-api-key'].trim() : '';
    const headerProv =
      typeof req.headers['x-chat-provider'] === 'string'
        ? req.headers['x-chat-provider'].trim().toLowerCase()
        : '';
    const headerModel =
      typeof req.headers['x-chat-model'] === 'string' ? req.headers['x-chat-model'].trim() : '';

    let effectiveProvider: ChatProviderName = baseCfg.provider;
    if (headerKey && (headerProv === 'gemini' || headerProv === 'claude' || headerProv === 'openrouter')) {
      effectiveProvider = headerProv;
    } else if (headerKey && headerKey.startsWith('sk-or-')) {
      effectiveProvider = 'openrouter';
    } else if (headerKey && headerKey.startsWith('sk-ant-')) {
      effectiveProvider = 'claude';
    }

    const effectiveApiKey = headerKey || baseCfg.apiKey;
    const effectiveModel =
      headerModel ||
      (headerKey
        ? effectiveProvider === 'openrouter'
          ? 'openrouter/auto'
          : effectiveProvider === 'claude'
            ? 'claude-sonnet-4-20250514'
            : 'gemini-helium'
        : baseCfg.model);

    const cfg = {
      provider: effectiveProvider,
      apiKey: effectiveApiKey,
      model: effectiveModel,
    };

    if (!cfg.apiKey) {
      res.status(503).json({
        error: `Chat API key is not configured for provider "${cfg.provider}". Set CHAT_API_KEY (or GEMINI_API_KEY) on the server, add a session key in Chat Settings, or use the offline Story Desk generator.`,
      });
      return;
    }

    const body = (req.body || {}) as {
      mode?: 'chat' | 'extract_proposals';
      system?: string;
      contextBlock?: string;
      messages?: Array<{ role?: string; text?: string }>;
      replyText?: string;
      targetYear?: number;
      startingVersion?: string;
      anchor?: [number, number];
    };

    try {
      const sendFn = CHAT_PROVIDERS[cfg.provider];
      if (body.mode === 'extract_proposals') {
        const replyText = typeof body.replyText === 'string' ? body.replyText.trim() : '';
        if (!replyText) {
          res.status(400).json({ error: 'replyText is required.' });
          return;
        }
        const extractSystem = [
          'Extract concrete, optional map proposals from the assistant reply as pure JSON.',
          'Return ONLY a JSON object with shape: { "proposals": [ { "summary": string, "actionType": "PLACE_UNIT"|"PLACE_NODE"|"ADD_LINE"|"NOTE_ONLY", "name": string, "side": "compact"|"turkey"|"greece"|"spain"|"france"|"host"|"hungary"|"vienna_linz"|"rebels"|"independent"|"tribes"|"guerrillas"|"pirates"|"gangs"|"other"|"plan", "unitType": "inf"|"mech"|"arty"|"rocket"|"hq"|"garrison"|"marine"|"air"|"naval"|"tribe"|"guerrilla"|"pirate"|"gang", "echelon": string, "strength": string, "nodeCategory": "place"|"base"|"fort"|"airfield"|"industry"|"oil"|"depot"|"crossing"|"story"|"pin", "lineCategory": "front"|"axis"|"supply"|"border"|"rail"|"route", "lon": number, "lat": number, "pts": [[number,number]], "notes": string } ] }.',
          'Keep it concise (at most 5 proposals). If an item has no map location (like a person, doctrine, or rule), use actionType "NOTE_ONLY".',
          `Context year: ${body.targetYear ?? 'unknown'}. Starting version: ${body.startingVersion || 'unknown'}. Anchor: ${JSON.stringify(body.anchor || null)}.`,
        ].join(' ');
        const raw = await sendFn({
          system: extractSystem,
          messages: [{ role: 'user', text: replyText }],
          apiKey: cfg.apiKey,
          model: cfg.model,
          jsonMode: true,
        });
        const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        let parsed: { proposals?: unknown[] } = { proposals: [] };
        try {
          parsed = JSON.parse(cleaned) as { proposals?: unknown[] };
        } catch {
          parsed = { proposals: [] };
        }
        res.json({
          proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
          provider: cfg.provider,
          model: cfg.model,
        });
        return;
      }

      const system = typeof body.system === 'string' && body.system.trim()
        ? body.system.trim()
        : 'You are exploring a worldbuilding atlas with its creator.';
      const contextBlock = typeof body.contextBlock === 'string' ? body.contextBlock : '';
      const rawMessages = Array.isArray(body.messages) ? body.messages : [];
      const messages: ChatTurnMsg[] = rawMessages
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim().length > 0)
        .slice(-24)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          text: m.text!.trim(),
        }));
      if (messages.length === 0) {
        res.status(400).json({ error: 'At least one message is required.' });
        return;
      }

      const reply = await sendFn({
        system,
        contextBlock,
        messages,
        apiKey: cfg.apiKey,
        model: cfg.model,
      });
      if (!reply) {
        res.status(502).json({ error: 'Chat provider returned an empty reply.' });
        return;
      }
      res.json({
        reply,
        provider: cfg.provider,
        model: cfg.model,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat provider request failed.';
      console.error('[chat] error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  if (!isProd) {
    app.use('/assets', express.static(path.resolve(__dirname, 'public/assets')));
    app.use('/src/assets', express.static(path.resolve(__dirname, 'src/assets')));
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Atlas Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
