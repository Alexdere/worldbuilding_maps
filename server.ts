import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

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
            enum: ['maritime', 'biome', 'resource', 'gallery', 'tactical'],
          },
          lens: {
            type: 'string',
            enum: ['strategic', 'operational', 'economic', 'naval', 'rear', 'story', 'fourth', 'all', 'bare'],
          },
          tab: {
            type: 'string',
            enum: ['map', 'earth', 'powers', 'timeline', 'regions', 'settings'],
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
            'Use real geographic coordinates (lon, lat) within [-18..60, 10..60] for any flyTo or placement proposals.',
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

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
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
