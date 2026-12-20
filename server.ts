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
            enum: ['map', 'powers', 'timeline', 'regions', 'settings'],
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
