# Thrace — Year 124 Situation Studio & Atlas Hub

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25868399.svg)](https://doi.org/10.5281/zenodo.25868399)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)

An open, modular **worldbuilding, cartography, grand-strategy progression, and tabletop wargaming studio** built on an anti-bloat **Layer 0 Invariant Core + Headless Engines + Equippable UI Heads** architecture (**React 19**, **Vite 8**, **Tailwind CSS v4**, **TypeScript**, and **Express**).

---

## One-Click Zero-Terminal Quick Start (Recommended)

You do **not** need to open a terminal or pre-install Node.js manually:

- **Windows 10 / 11:** Double-click **`START_ATLAS_STUDIO.bat`**
- **macOS:** Double-click **`START_ATLAS_STUDIO.command`** *(if macOS Gatekeeper asks on first run: Right-Click → Open)*
- **Linux:** Double-click **`START_ATLAS_STUDIO.desktop`** or run `./START_ATLAS_STUDIO.sh`

### What the Auto-Launcher Does Automatically
1. Checks for **Node.js 20+**. If missing, automatically downloads a self-contained portable **Node.js LTS** runtime into `.runtime/node/` *(no admin rights or system changes required)*.
2. Copies `.env.example` → `.env` if not present and runs `npm install` on first launch.
3. Picks a free local port (starting at `3000`) and builds `dist/` if needed.
4. Runs a live **System Greenlight Readiness Check** across the backend Express server, compiled frontend JS/CSS bundle, cartography textures/banners/dossiers, `.local_worlds/` disk backup storage, and AI chat provider status — printing color-coded **`[GREEN]` / `[AMBER]` / `[RED]`** results with exact locations and fix hints if anything fails.
5. Automatically opens your web browser straight to the **Atlas Studio Main Menu Hub** (`/#hub`), where you can inspect live backend + frontend Greenlight diagnostics at any time.

### Manual Developer Commands (Optional)

| Command | Description |
| --- | --- |
| `npm run launch` | Run the smart production launcher + Greenlight preflight checker + auto-open browser |
| `npm run dev` | Start the live Vite + Express dev server (`tsx server.ts`) on port 3000 |
| `npm run build` | Build the production frontend bundle into `dist/` |
| `npm run start` | Run the production Express server (`tsx server.ts --prod`) |
| `npm run lint` | Type-check the entire TypeScript codebase (`tsc --noEmit`) |
| `npm test` | Run all **79** headless engine unit tests (`vitest run`) |

---

## Optional AI & Map Keys (`.env`)

Everything works **100% offline with zero API keys** (including the built-in Grounded Local Story Desk chat, procedural terrain relief fallback, full wargame simulation, and IndexedDB + local disk persistence).

To enable live LLM chat or Google Maps Earth Scout, edit `.env` (or enter a browser-only **Session API Key** inside the **AI Chat Hub** / **Map Chat**):

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Enables server-side Gemini AI Co-Pilot (`/api/kernel`) and default Map/Hub AI Chat |
| `CHAT_PROVIDER` / `CHAT_API_KEY` / `CHAT_MODEL` | Optional dedicated provider for Hub & Map Chat (`gemini`, `claude`, or `openrouter`) |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | Shortcut to route chat via OpenRouter |
| `CHAT_PASSCODE` | Optional server-side passcode gate for hosted instances |
| `VITE_GOOGLE_MAPS_API_KEY` | Enables Google Maps **Earth Scout** view |

---

## Core Modules & Studios

### 1. Atlas Main Menu Hub (`src/components/hub/AtlasMainMenu.tsx`)
Opens before entering a specific world (and reachable anytime via the top-left **Home** button):
- **Worlds & Campaigns Gallery:** Resume active world, jump straight into **Living World**, Studio Map, Wargame, Tech, or Library, switch worlds, fork starter templates (*Thrace Year 124 Copy*, *Blank Mediterranean*, *Blank Custom Canvas*), or import/export `.json`.
- **Living World Play Mode (`/#living`, `LivingOrganismShell.tsx`, `livingOrganism.ts`):** A calm, focused **Decisions-Only** mode entered from 4 defined starting runs (*Compact Directorate*, *Straits Watch*, *Aegean Syndicate*, *Chronicle Observer*) with optional **Safe Forked Branch** (canon untouched). Direct dragging and editing start locked — steer through **6 Realm Directives**, **4 one-click Grand Strategy Map Lenses** (`Atlas`, `Supply`, `Industry`, `Tension`), **multi-stage Situations** with map hotspot beacons & tipping points, **Faction Personas & Agendas** (with 1-click **War Report** chat), and a clickable seasonal **Chronicle**. Toggle **`Decisions Only` ↔ `Unlocked`** or jump to **`Full Studio`** anytime.
- **Standalone AI Chat Hub:** Chat casually, pull a frontline **War Report**, draft **Scene & Fiction**, write in-universe dispatches, or build canon **without opening the map first** — with full **Prompts & Modes** customization and message **Edit / Save & Re-Run / Regenerate / Branch / Delete**, synced seamlessly with Map Chat, Voice, Library, and the Memory Vault.
- **System Health & Greenlight Monitor:** Real-time **Green / Amber / Red** checks for Express Backend, Frontend Bundle, Static Assets, `.local_worlds/` disk backups, AI providers, IndexedDB, Canvas 2D, and optional live web DEM/OSM probe.
- **Knowledge & Universal Import Hub:** Manage Memory Vault lifecycles & expiry sweeps and import/export across **ChatGPT `conversations.json`**, **Claude exports**, **Obsidian Markdown (YAML frontmatter)**, **Atlas Knowledge Packs**, and raw transcripts.
- **Global Studio Settings:** Startup behavior (`Hub first` vs `Resume active world`), Dark/Light theme, Global UI Text Scale, Map Quality, Shared Session AI Key, and Under-the-Hood Rulebook access.

### 2. Zero-Lag Zoom-Sharp Cartography, Movable/Resizable/Minimizable Panels & Terrain Painter
- **Zero-Lag High-Zoom Art Maps (`mapRenderer.ts`, `tileUnderlay.ts`, `SituationMapCanvas.tsx`):** 9 cartographic styles backed by a 1.45× overscanned native-DPI offscreen high-zoom detail cache (crisp borders, deep-zoom topo sub-contours, survey graticule, riverbanks, and coastal ripples blitted smoothly during pan/zoom), sharper tile pyramids up to `z=15` with interaction-deferred fetching, pulsing Living World Situation hotspots, and zero-rerender DOM scale bars.
- **Unified Floating Studio Windows (`useFloatingWindow.ts`, `FloatingWindowHandles.tsx`):** All floating studio panels (`Layers`, `Entity Inspector`, `Terrain Painter`, `Terrain Intel`, `Unfold Dock`, `Living Chronicle`, `Atlas Voice`, and `Atlas Chat`) can be dragged to move, resized from edges/corners, minimized to compact draggable pills, focused by z-index, and double-click-header reset with persistent layouts.
- **Upgraded Layers Drawer (`MapLeftRail.tsx`):** One-click **`Show All`** and **`Base Only`** toggles, live per-layer entity counts, searchable groups with per-group `All`/`Off` toggles, dark-mode contrast polish, and persistent **Saved Custom Layer Sets** (`WorldState.customLayerPresets`) with 1-click Apply, Overwrite/Update, and Delete.
- **Regional Terrain Scanner & Art Painter (`TerrainPainterPanel.tsx`, `terrainPainter.ts`):** Mark any box or viewport, scan real elevation & ground cover (live DEM+OSM with deterministic procedural fallback), and paint high-res forest, farmland, hills, alpine, marsh, urban, or water terrain directly onto art maps — feeding live combat & movement modifiers into the wargame engine.
- **Identity, Deduplication & Relational Graph (`CanonGraphModal.tsx`, `identity.ts`, `graph.ts`):** Detect duplicate clusters, link co-located stacks, trace logistics routes, highlight network choke points, and compare Age Diffs across eras.

### 3. Open Under-the-Hood Rulebook & Wargame Overhaul
- **Under-the-Hood Workbench (`UnderTheHoodModal.tsx`, `registry.ts`, `requirements.ts`):** Inspect, tune, and extend every combat, movement, supply, strategy, and AI constant, unit doctrine table, terrain modifier, **4 combat algorithms** (`Operational Ratio`, `Lanchester`, `Tabletop CRT` with forced retreats, and zero-`eval` **`Custom Math Formula`** sandbox), and visual **IF-THEN Custom Rules** — zero programming required.
- **Overhauled Wargame Table (`ScenarioPlayer.tsx`, `simulation.ts`):** Instant vs Plan Orders batch execution, Undo Step, collapsible bottom **Order-of-Battle (OOB)** dock, quick Rulepack switcher, and clickable **`CalcTrace` Battle Breakdown Drawer** linking straight to any rule constant.

### 4. Grounded Tech Blueprints, Open Chat Studio & Cross-Pane Voice
- **Powers & Tech Studio (`PowersTechStudio.tsx`, `strategy.ts`):** All 18 tech blueprints grounded in real map, corridor, industry, and Local Plan requirements with `Hybrid` / `Strict` / `Sandbox` modes, Proving Site anchoring bonuses, zero-code **Custom Tech Blueprint** creator, and reactive **World Progression Events** that update `worldVars`, Chronicle Timeline, and pinned Memory Vault canon.
- **Visual Play & Create Studios (`TransportStudio.tsx`, `IndustryStudio.tsx`):** Visual corridor/hub and industrial theater boards alongside detailed spreadsheets and Local Plan metre-scale drafting (`LocalPlanModal.tsx`).
- **Open Atlas Chat, Custom Instructions, Custom Modes & Branching (`MapChatPanel.tsx`, `ChatPromptsManagerView.tsx`, `ChatPatchApprovalCard.tsx`, `ChatJsonInjectorView.tsx`, `chatPatchEngine.ts`):** Move, resize, and minimize to a pill; pick from 5 distinct built-in modes (**`Casual`** relaxed brainstorming, **`War Report`** crisp military sitrep/rapport, **`Scene`** pure fiction prose, **`In-Universe`** 5 character voices, **`Co-Author`** map & rule patch builder) or inspect/edit custom instructions, style prefs, and create your own custom modes right in the **`Prompts`** tab; **Edit** any message (`Save Only` or `Save & Re-Run`), **Regenerate** replies, **Branch** conversations from any point into linked saved threads, and **Delete / Trim** messages; plus direct entity JSON inspection/injection, **Box-Select / Lasso → Send to Chat**, world-system AI authoring, **`+ Auto-Link (N)`**, and **`Fork What-If`** Age branching.
- **Cross-Pane Persistent Voice Companion (`GlobalVoiceCompanion.tsx`, `voiceCompanion.ts`):** Movable, resizable, and minimizable (with clickable Mic even when minimized) across **all 9 studio panes** via the header **Mic** button or **`Alt+V`** — with inline chat mode switching (`Casual`, `War Report`, `Scene`, `Co-Author`, or custom modes), Web Speech API STT/TTS, hands-free commands, approval-gated AI patches, and shared chat thread syncing.

### 5. Living World Manifestation Engine & Unfold Dock (`worldManifest.ts`, `LivingWorldDock.tsx`)
- **Decisions Actually Appear on the Map:** Hover any dilemma choice in the **Unfold** dock or **Living Chronicle** to preview dashed amber ghosts directly on the map canvas; click to manifest real nodes, roads, rail spurs, garrisons, and agricultural belts with animated emerald bloom ripples, automatic layer reveal, and camera follow.
- **Watch the World Grow Season by Season:** Hit **Next Season** or **Unfold ▶** autoplay to advance seasons, auto-materialize completed strategic builds, and fire 11 open, data-driven **Living Growth Laws** (roads linking towns, market hamlets, rail spurs, frontier bastions, coastal watches, harbours, farmland, airfields) — either across the whole realm or focused where you are currently looking.
- **AI & Offline Spark Through the Engine:** Ask AI (or use the zero-key offline director) to turn a seasonal idea into open `ManifestRecipe[]` JSON; the deterministic terrain-aware siting engine places everything cleanly on land, coastlines, frontiers, or corridors with "why here" rationale text — never hallucinated coordinates.
- **Fully Open Under the Hood:** Inspect/edit any choice's manifestation JSON, toggle/reweight/edit/author custom Growth Laws, or reroll the siting seed without writing code.

---

## Project Directory Map

```text
.
├── START_ATLAS_STUDIO.bat      # Windows double-click auto-installer & launcher
├── START_ATLAS_STUDIO.command  # macOS double-click auto-installer & launcher
├── START_ATLAS_STUDIO.sh       # Linux auto-installer & launcher
├── START_ATLAS_STUDIO.desktop  # Linux desktop entry launcher
├── scripts/                    # Smart launcher, Windows bootstrapper & Greenlight checker (scripts/README.md)
├── docs/                       # Technical roadmap & Invariant Core blueprint (docs/README.md)
├── public/assets/              # Textures, studio banners, relief rasters & dossiers (public/assets/README.md)
├── server.ts                   # Express backend, diagnostics API, proxies & static/Vite server
├── src/
│   ├── App.tsx                 # Top-level Hub & World Studio orchestrator
│   ├── main.tsx                # React mount + StudioErrorBoundary recovery shell
│   ├── components/             # UI Heads, LivingWorldDock, GlobalVoiceCompanion & Main Menu Hub (src/components/README.md)
│   ├── data/                   # Canon world seed data & library index (src/data/README.md)
│   ├── engine/                 # Layer 0 Core & Layer 1 pure headless engines + 74 unit tests (src/engine/README.md)
│   └── hooks/                  # useWorldStore (IndexedDB + undo/redo) & useFloatingWindow (panel move/resize/minimize)
└── .env.example                # Optional API keys template (never commit real secrets)
```
