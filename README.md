# Thrace — Year 124 Situation Studio

An interactive worldbuilding, cartography, and turn-based wargaming studio built with **React 19**, **Vite**, **Tailwind CSS**, **TypeScript**, and an **Express** backend (`server.ts`).

It combines a high-performance custom Canvas theater map engine with a metre-scale Local Plan Creation Studio (supporting real-world map backdrops & OpenStreetMap vector imports), a modular scenario wargame engine, relational supply/command graphs, Earth Scout integration, and separated world data files.

---

## Quick Start

### Prerequisites
- **Node.js 20+** (or Bun)
- Optional API keys for enhanced features (see `.env.example`)

### Install & Run

```bash
npm install
cp .env.example .env
# Edit .env with your keys if you want AI Co-Pilot (/api/kernel) or Earth Scout
npm run dev
```

The server starts on **`http://localhost:3000`** with Vite middlewares mounted automatically in development.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the full-stack dev server (`tsx server.ts`) on port 3000 |
| `npm run build` | Build the production client bundle into `dist/` |
| `npm run start` | Run the production Express server (`node server.ts`) |
| `npm run lint` | Type-check the entire project (`tsc --noEmit`) |
| `npm run clean` | Remove build artifacts (`dist`, `server.js`) |

---

## Environment Variables

Copy `.env.example` to `.env` (never commit real secrets):

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Optional | Enables the server-side AI Co-Pilot & adjudication endpoint (`POST /api/kernel`) |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional | Enables the live Google Maps **Earth Scout** view (`src/components/earth/EarthScoutStudio.tsx`) |
| `APP_URL` | Optional | Hosted base URL for self-referential links |

All core mapping, editing, local plan drafting, simulation, offline Atlas slicing, and IndexedDB persistence work without any API keys.

---

## Core Features

### 1. Theater Situation Map (`src/components/map/SituationMapCanvas.tsx`)
- High-resolution custom Canvas renderer with adaptive vector coastlines, borders, rivers, lakes, relief shading, and zoom-scaled detail overlays (`src/engine/mapRenderer.ts`).
- Multiple cartographic styles: **Tactical Slate**, **Admiralty Chart**, **Biomes & Weather**, **Resources & Trade**, and **Painted Folio**.
- Full editing for units, nodes (cities, forts, bases, airfields, depots, crossings, industry, oil, mines, sites), polylines (roads, rail, fronts, rivers), zones, coupled fronts, groups, and typed relational edges.
- **Supply & Command Visual Mode** highlighting logistics hubs, multi-hop supply paths, and command links.
- Multi-age timeline support with turn snapshots and full undo/redo history.

### 2. Verd-Bar Command & Tool Dock (`src/components/map/VerdBar.tsx`)
- Auto-minimizing toolbar with a **Lock** toggle and a vertical **More Actions** menu next to Measure (`7`).
- Instant deterministic commands (`src/engine/commands.ts`), optionally anchored to a clicked map point:
  - Force deployment: `add turkish brigade`, `deploy compact corps`, `add greek battlegroup`, etc.
  - Installations & units: `add depot`, `add fort`, `add airfield`, `place greek armor`, etc.
  - Local Plan Studio shortcuts: `plan`, `plan fob`, `plan fort`, `plan port`, `plan airfield`, `plan coastal`, `plan blank`.
  - Utility commands: `supply`, `repair`, `new turn`, `play`, `undo`, `redo`, `style maritime`.
- Falls through cleanly to the AI Co-Pilot (`/api/kernel`) for open-ended instructions when `GEMINI_API_KEY` is configured.

### 3. Local Plan Studio (`src/components/map/LocalPlanModal.tsx`)
- Full metre-scale tactical drafting studio attached to forts, bases, airfields, depots, towns, industry, oil sites, crossings, mines, and custom sites.
- **6 Starter Templates**: Forward Operating Base (FOB), Fortress / Citadel, Naval Port, Airfield / Strip, Coastal Headland Fort, and Blank Drafting Grid.
- **3 Canvas Themes**: Parchment, Blueprint, and Night Ops.
- **Categorized palettes** for defenses, buildings, maritime/air works, infrastructure lines, and terrain polygons with procedural symbols (HQ, barracks, warehouses, fuel berms, helipads, cranes, turrets, firing arcs, runways, rail ties, walls, trenches).
- Direct manipulation: drag works, drag polygon/line vertex knobs, insert midpoints, drag firing-arc aim/range handles, rect drag previews, grid snapping, local undo/redo, live length/area readouts, and PNG export.
- **Map Backdrop & Real-World Import (`Map / Bg` panel)**:
  - Same-origin tile stitching for **Satellite** (Esri World Imagery), **Topo** (OpenTopoMap), and **Streets** (OpenStreetMap), aligned 1:1 to plan metres.
  - **Atlas Slice**: captures an offline vector crop straight from the app's own geography and authored lines/zones.
  - **Upload Image**: imports any PNG/JPG/WebP screenshot or sketch with opacity & visibility controls.
  - **Scan Area (OSM + DEM)**: pulls real OpenStreetMap vector geometry (roads, rail, rivers, forests, piers, runways, forts, walls, buildings) as editable items plus a 5×5 Copernicus DEM elevation spot-height grid.

### 4. Scenario Wargame Player (`src/components/scenario/ScenarioPlayer.tsx`)
- Modular turn-based simulation engine (`src/engine/simulation.ts`) with movement/AP clamping, drag ghost previews, Click-to-Move toggle, supply resolution, combat resolution, and optional Auto-Play AI turns.

### 5. Worldbuilding Studios (`src/components/studios/`)
- **Powers & Tech** (`PowersTechStudio.tsx`): nation ledgers and technology tracks.
- **Regions & OOB** (`RegionsOobStudio.tsx`, `WorldLedgerSheet.tsx`): regional economics, populations, and order of battle.
- **Timeline** (`TimelineStudio.tsx`): chronological arcs, ages, and events.
- **Settings** (`SettingsStudio.tsx`): growth model tuning, runtime map quality settings, graph integrity audit/repair, and proposal queue.
- **Earth Scout** (`src/components/earth/EarthScoutStudio.tsx`): live real-world reconnaissance map synced with authored entities (requires `VITE_GOOGLE_MAPS_API_KEY`).

---

## Backend API Routes (`server.ts`)

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Basic server health check |
| `GET /api/gazetteer/search` | Real-world place search proxy (Nominatim) |
| `GET /api/terrain-intel` | 9-point Open-Meteo elevation profile + Overpass tactical feature summary |
| `GET /api/local-map-tile` | Allowlisted CORS-safe map tile proxy (`satellite`, `topo`, `osm`) for Local Plan Studio |
| `GET /api/local-map-features` | Overpass vector geometry (`out geom`) + 5×5 DEM elevation grid projected to plan metres |
| `POST /api/kernel` | Server-side Gemini AI Co-Pilot & adjudication endpoint (requires `GEMINI_API_KEY`) |

---

## Project Layout

```text
.
├── index.html                  # Vite HTML entry point
├── metadata.json               # App name, description & capabilities
├── package.json                # Dependencies and scripts
├── server.ts                   # Express backend + Vite dev middleware + proxy routes
├── tsconfig.json               # TypeScript configuration
├── vite.config.ts              # Vite build config
├── .env.example                # Environment variable template (no secrets)
├── public/                     # Static relief texture & reference world files
└── src/
    ├── App.tsx                 # Top-level shell, tab routing, modal orchestration
    ├── main.tsx                # React mount entry
    ├── index.css               # Tailwind CSS v4 entry & theme utilities
    ├── components/             # UI components (see src/components/README.md)
    ├── data/                   # Separated JSON/TS world data (see src/data/README.md)
    ├── engine/                 # Pure engine modules (see src/engine/README.md)
    ├── hooks/useWorldStore.ts  # Client state, undo/redo, persistence & CRUD actions
    ├── types/world.ts          # Barrel re-export of src/engine/types.ts
    └── utils/geo.ts            # Projection, geometry & ID helpers
```

---

## Data Persistence & Portability
- Projects, ages, snapshots, catalog items, and local plans persist automatically in the browser via **IndexedDB** (`src/engine/storage.ts`).
- Use the **World File** dialog (`WorldFileModal.tsx`) to switch between multiple worlds, save/restore named snapshots, upload a custom base map image, or export/import the entire world as JSON.
