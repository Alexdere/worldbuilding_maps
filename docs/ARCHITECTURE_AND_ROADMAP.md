# `worldbuilding_maps` — Technical & Conceptual Architecture Review

**Repository:** `/home/antigravity/Alexdere/worldbuilding_maps`  
**Snapshot analyzed:** Commit `b4586e0` (`feat: expand world studio features and dark theme contrast`)  
**Scale:** ~67,700 lines across `src/`, `server.ts`, `index.html`, and config files · ~2.1 MB static JSON in `src/data/` · standalone prototype pack in `public/assets/aistudio/` (including the 2,879-line `GAUGE // v0.1` micro-grid base builder).

---

## 1. Executive Overview & System Architecture

`worldbuilding_maps` has evolved from a single-age Mediterranean situation map into a **four-in-one worldbuilding workbench**: a custom Canvas 2D cartographic atlas, a multi-era database/ledger, a metre-scale tactical base drafter, and an operational turn-based wargame — joined in `public/assets/aistudio/` by **GAUGE // v0.1**, a clean experimental micro-grid simulation prototype.

```mermaid
flowchart TD
    subgraph UI["Browser UI Layer (React 19 + Tailwind v4)"]
        App["App.tsx (2,323 LOC) — 9 Tabs + Modal Shell"]
        Tabs["Map · Earth Scout · Transport · Industry · Powers · Timeline · Regions · Library · Settings"]
        Modals["LocalPlanModal · ScenarioPlayer · MergeStageModal · MapChatPanel · WorldGuideModal · WorldFileModal"]
        Canvas["SituationMapCanvas.tsx (4,547 LOC) — RAF Overlay & Input"]
        App --> Tabs
        App --> Modals
        App --> Canvas
    end

    subgraph State["State & Client Persistence"]
        Store["useWorldStore.ts (2,060 LOC) — Single WorldState + JSON Undo (MAX 40)"]
        Storage["storage.ts — IndexedDB (atlas_studio_v2_db) + localStorage Fallback"]
        Store --> Storage
    end

    subgraph Engine["Pure Engine Layer (src/engine/)"]
        Render["mapRenderer.ts — Baked Offscreen Basemap"]
        Sim["simulation.ts — Wargame Rules & Heuristic AI"]
        Graph["graph.ts & topology.ts — Supply/Command & Coupled Fronts"]
        Merge["merge.ts & invariants.ts — Selective Merge & Integrity Repair"]
        Cmd["commands.ts · commandBus.ts · terminal.ts — Deterministic Parser"]
        AI["kernel.ts & mapChatContext.ts — AI Context Builders"]
        Local["localPlans.ts & localBackdrop.ts — Metre-Scale Drafting & Import"]
        Math["math.ts — Growth Curves & Strength Parsing"]
    end

    subgraph Data["Bundled Static Data (src/data/ ~2.1 MB)"]
        Seed["seedWorld.ts · iteration124.ts · ages110to155.ts"]
        JSON["geography.json · places · military · economy · powers · lore · ages110to155Pack.json (1.4 MB)"]
        Seed --> JSON
    end

    subgraph Server["Stateless Express Backend (server.ts, 1,388 LOC)"]
        API["/api/health · /api/gazetteer/search · /api/terrain-intel · /api/local-map-tile · /api/local-map-features · /api/kernel · /api/chat · /api/chat/status"]
        Vite["Vite Dev Middleware / Static dist/"]
    end

    subgraph Ext["External Services (Optional / Live)"]
        OSM["Nominatim · Open-Meteo · Overpass OSM"]
        Tiles["Esri Imagery · OpenTopoMap · OSM Tiles"]
        LLM["Gemini · Claude · OpenRouter"]
        GMaps["Google Maps JS API (Earth Scout)"]
    end

    UI --> Store
    UI --> Engine
    Store --> Engine
    Store --> Data
    Engine --> API
    Tabs --> GMaps
    API --> OSM
    API --> Tiles
    API --> LLM
```

---

## 2. How It Is Built So Far (Technical & Conceptual Anatomy)

### 2.1 Conceptual Core: Unified "Living Atlas + Studio + Wargame"
Most worldbuilding stacks split lore (wiki/Markdown), cartography (GIS/Wonderdraft), base layouts (CAD/draw.io), and campaigning (VTT/spreadsheets) across disconnected tools. This repository deliberately unifies all four over a single typed `WorldState` schema:
- **Strategic theater layer:** Mediterranean-to-Europe/Africa situation map with factions, zones, fronts, supply links, and parametric growth curves.
- **Database & ledger layer:** Spreadsheet-style editing (`WorldLedgerSheet.tsx`), regional/power stats, industry, transport, timeline, and a bundled Markdown reader (`LibraryStudio.tsx`).
- **Tactical micro layer:** Metre-scale base/fort/port blueprints attached directly to map nodes (`LocalPlanModal.tsx`).
- **Interactive play layer:** Turn-based scenario player (`ScenarioPlayer.tsx`) running directly on the authored map entities.

### 2.2 Data Model (`src/engine/types.ts`, `src/data/`)
- **Hierarchy:** `WorldState` → `ages: AgeEra[]` → `turns[]` + full per-age arrays of `units`, `nodes`, `lines`, `zones`, `groups`, `edges`, `coupledFronts`, `powers`, and `regions`.
- **World-scoped registries:** `timeline`, `localPlans`, `catalog`, `scenarios`, `snapshots`, `proposals`, `libraryDocs`, `dismissedSeedIds`, and `appliedAddonIds`.
- **Seed assembly:** [seedWorld.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/seedWorld.ts) combines `geography.json` (265 KB), `places.json`, `forts.json`, `military.json`, `economy.json`, `powers.json`, `lore.json`, and `localPlans.json`, layers [iteration124.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/iteration124.ts), merges [ages110to155Pack.json](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/ages110to155Pack.json) (1.4 MB) via [ages110to155.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/ages110to155.ts), and runs idempotent migrations via [markerAddons.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/markerAddons.ts).

### 2.3 State Management & Persistence (`useWorldStore.ts`, `storage.ts`)
- **Client state:** [useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts) (2,060 LOC) holds the active world in React `useState<WorldState>`.
- **Persistence:** [storage.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/storage.ts) persists complete serialized worlds in browser IndexedDB (`atlas_studio_v2_db`, object store `worlds`) via a **350 ms debounced save** ([useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts#L338-L350)), with `localStorage` fallback.
- **Undo/Redo:** `commit()` ([useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts#L352-L364)) pushes `JSON.stringify(stripSnapshots(prev))` strings into a bounded stack (`MAX_HISTORY = 40` at [useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts#L75)).
- **Notable `b4586e0` hardening already landed:**
  - `normalizeWorld()` ([useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts#L122-L219)) tracks `dismissedSeedIds` so deleted seed ages, timeline events, scenarios, and local plans no longer resurrect on reload.
  - Editing `age-y124-iter2`'s `meta.notes` no longer triggers a silent overwrite from the seed.
  - [merge.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/merge.ts) + [MergeStageModal.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/MergeStageModal.tsx) introduce selective stage merging by entity category, geo-box scope, and `id_only` or `id_or_geo` matching.

### 2.4 Two-Tier Map Renderer (`mapRenderer.ts`, `SituationMapCanvas.tsx`, `geo.ts`)
- **Projection:** [geo.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/utils/geo.ts#L7-L13) uses a fast linear plate-carrée projection (`lonLatToXY` / `xyToLonLat`) with fixed `PROJ.lon0`, `PROJ.lat1`, `PROJ.kx`, and `PROJ.sc` tuned to the Mediterranean.
- **Tier 1 (Baked offscreen basemap):** [`getBakedBaseMap`](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/mapRenderer.ts#L256-L310) renders the continental land/water/border/river/relief raster (`world-relief.jpg` + `geography.json`) once per key (`style | darkMode | quality | relief | hydro | borders | cleanShowcase`), eliminating the old rectangular Mediterranean seam.
- **Tier 2 (Dynamic `requestAnimationFrame` overlay):** [SituationMapCanvas.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/SituationMapCanvas.tsx) draws territory washes, zones, coupled fronts, lines, nodes, units, edges, groups, wargame vectors, and labels with greedy box-collision decluttering.
  - **Already improved in `b4586e0`:** `CLOSURE_POLYS` territory wash is now gated to `isThrace124` ([SituationMapCanvas.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/SituationMapCanvas.tsx#L1425-L1465)), deriving territory wash dynamically from active age zones and coupled fronts for all other ages. `COMMENTARY_LABELS_Y124` is gated to `bm.preset === 'thrace_med' && A.meta.year === 124` ([SituationMapCanvas.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/SituationMapCanvas.tsx#L2046-L2052)).

### 2.5 Local Plan Creation Studio (`LocalPlanModal.tsx`, `localPlans.ts`, `localBackdrop.ts`)
- Metre-scale drafting environment attached to forts, bases, airfields, depots, towns, and ports ([LocalPlanModal.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/LocalPlanModal.tsx), 2,710 LOC).
- Supports 6 starter templates, 3 themes (Parchment, Blueprint, Night Ops), 31 procedural feature kinds ([localPlans.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/localPlans.ts)), vertex/arc handle manipulation, offline Atlas slicing, PNG export, same-origin CORS-safe tile stitching (`/api/local-map-tile`), and OSM Overpass vector + 5×5 Copernicus DEM import (`/api/local-map-features`).

### 2.6 Wargame Simulation Engine (`simulation.ts`, `ScenarioPlayer.tsx`)
- Pure headless functions in [simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts) (923 LOC) driving `gm`, `hotseat`, and `vs_ai` modes inside [ScenarioPlayer.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/scenario/ScenarioPlayer.tsx) (1,684 LOC).
- Uses a `UNIT_DOCTRINE` table (`land`, `air`, `naval` domains, move/attack km, attack/defense factors at [simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts#L33-L46)), AP clamping, objective capture, entrenchment (+25% defense), graph-backed supply resolution, and a deterministic heuristic AI.
- **Already improved in `b4586e0`:** AI targeting and objective capture now respect `areFactionsAllied()` ([simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts#L773)).

### 2.7 Command, Query & AI Layer (`commands.ts`, `terminal.ts`, `kernel.ts`, `mapChatContext.ts`, `server.ts`)
- **Zero-latency deterministic path:** [commands.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/commands.ts), [commandBus.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/commandBus.ts), and [terminal.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/terminal.ts) parse placements, oil/route queries, supply audits, OOB summaries, and view toggles with no API key required.
- **LLM path via stateless Express server ([server.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/server.ts)):**
  - `POST /api/kernel` (L961): structured AI Co-Pilot returning map navigation actions and editable proposals.
  - `GET /api/chat/status` (L1249) & `POST /api/chat` (L1259): multi-provider lore/map chat (`gemini`, `claude`, `openrouter`, optional passcode) backed by [mapChatContext.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/mapChatContext.ts) and [MapChatPanel.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/MapChatPanel.tsx).
  - External proxy routes: `/api/health` (L117), `/api/gazetteer/search` (L123), `/api/terrain-intel` (L172), `/api/local-map-tile` (L530), `/api/local-map-features` (L590).

### 2.8 GAUGE // v0.1 (`public/assets/aistudio/gauge_v0_1_headless_micro_grid_base_builder_d9dd897a.html`)
A standalone 2,879-line prototype demonstrating an exceptionally clean **4-layer simulation architecture**:
1. **Headless Core (L858):** Fixed-tick (`BASE_TICKS_PER_SEC = 5`) deterministic simulation with zero DOM/rendering dependencies.
2. **Membrane (L1514):** Strict boundary accepting commands in and emitting events + read-only snapshots out.
3. **Hybrid Head — 5-Layer Isometric 2.5D Pipeline (L1556):** Static L1 terrain slab cache (L1811) + L2 fields/shadows cache (L1924) + L3 painter's-order solids + L4 elevated animated flow conduits + L5 crisp screen-space terminal billboards.
4. **Alternate ASCII Terminal Head:** Proves the exact same simulation core can render through completely different front-ends.

---

## 3. Current Technical Limits & Architectural Walls

> [!NOTE]
> Several issues flagged in the earlier December 22 [assessment_e9076fc3.md](file:///home/antigravity/Alexdere/worldbuilding_maps/public/assets/aistudio/assessment_e9076fc3.md) (seed resurrection on delete, `y124-bible-v3` notes wipe, global `CLOSURE_POLYS` bleed, global commentary labels, and allies attacking allies) have **already been fixed** in `b4586e0`. The walls below reflect what **still remains** in the current code.

### Wall 1 — Full-Copy Multi-Age Data Model (No Cross-Age Identity)
- Every `AgeEra` duplicates full arrays of ~800+ nodes, ~100+ lines, and ~50+ zones. There is no shared `canonicalId`, base-layer inheritance, or delta-overlay format.
- Fixing a town's coordinates or typo in Year 124 does **not** carry into Years 134, 138, 142, or 155; [merge.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/merge.ts) provides a manual repair workflow rather than structural identity.
- **Data math quirk still live:** [`parseNumericStrength`](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/math.ts#L102-L114) uses `raw.match(/(\d+(?:\.\d+)?)\s*(k|m)?/i)`, which stops at the first comma or space: `"8,500"` parses as `8` (8k), and `"3 CV · 4 CA · 12 DD"` parses as `3` (3k men). Meanwhile, `powers` and `regions` figures do not scale with `age.growth`.

### Wall 2 — Monolithic React State, Full-JSON Undo & Storage Quotas
- [useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts) (2,060 LOC) and [App.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/App.tsx) (2,323 LOC) funnel the entire `WorldState` plus 40+ UI `useState` hooks through one root tree, inviting broad re-renders and heavy prop drilling.
- Every undoable mutation runs `JSON.stringify(stripSnapshots(prev))` up to `MAX_HISTORY = 40` times ([useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts#L75)), holding tens of megabytes of duplicate serialized strings in RAM and creating GC spikes on large multi-age worlds.
- Auto-save writes the **entire** world blob to IndexedDB on every 350 ms idle tick. Inline base64 custom base maps or Local Plan backdrop images inflate both undo strings and IndexedDB records toward browser quota limits.

### Wall 3 — Browser-Only Persistence & Zero Collaboration
- [server.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/server.ts) stores zero world data on disk. Clearing browser storage or switching machines loses unexported work. There is no Git-trackable local folder sync, no multi-user editing, and no read-only shareable link mode.

### Wall 4 — Canvas 2D Scaling, Linear Scans & Fixed Projection Ceiling
- [SituationMapCanvas.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/SituationMapCanvas.tsx) (4,547 LOC) combines camera math, tool state machines, hit-testing, vector rendering, label decluttering, and wargame overlays in one file.
- Entity loops are linear $O(N)$ and greedy label collision checks are $O(L^2)$, which will noticeably slow past a few thousand dynamic entities.
- The single baked continental basemap blurs when zoomed tightly onto individual straits or cities (no pyramidal tile pyramid or live vector fallback at high zoom).
- The fixed `kx` equirectangular projection ([geo.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/utils/geo.ts#L7-L13)) distorts shapes outside Mediterranean mid-latitudes.
- ~2.1 MB of JSON in `src/data/` (including the 1.4 MB [ages110to155Pack.json](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/ages110to155Pack.json)) is eagerly imported into the client JS bundle.

### Wall 5 — Wargame Reality Gap (Domain, Terrain & Pathfinding)
- `UNIT_DOCTRINE` specifies `domain: 'land' | 'air' | 'naval'` ([simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts#L33-L46)), yet [`moveUnitAction`](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts#L302-L382) only clamps straight-line Haversine distance and scenario bounding box — land formations can march straight across open sea, and fleets can sail inland.
- Combat resolution ([simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts#L496)) computes `defenderPower = strengthK * defenseFactor * defSupMul * defMoraleMul * fortMul`. It ignores terrain elevation, rivers, mountain passes, and `/api/terrain-intel` defense bonuses.
- Movement and logistics do not follow authored `rail`, `route`, or `sea` lines (no pathfinding or choke-point cutting).

### Wall 6 — Maintainability, Packaging & Zero Automated Tests
- Seven source files exceed 1,670 lines (`SituationMapCanvas.tsx` 4,547 · `LocalPlanModal.tsx` 2,710 · `App.tsx` 2,323 · `useWorldStore.ts` 2,060 · `WorldLedgerSheet.tsx` 1,796 · `ScenarioPlayer.tsx` 1,684 · `VerdBar.tsx` 1,672), plus `EntityInspector.tsx` (1,400) and `server.ts` (1,388).
- **Zero automated test runner** (`vitest`, `jest`, or `playwright`) exists in [package.json](file:///home/antigravity/Alexdere/worldbuilding_maps/package.json).
- **Install friction:** `package.json` pins `esbuild@^0.25.0` while `vite@^8.3.0` resolves `vite@8.4.5` with `peerOptional esbuild@"^0.27.0 || ^0.28.0"`, causing plain `npm install` to fail with `ERESOLVE` (requiring `--legacy-peer-deps`), and `bun.lock` uses lockfile version 2 which fails on Bun 1.2.x.
- Public proxy routes (Overpass, Nominatim, Open-Meteo) have no persistent disk cache or explicit offline indicator metadata; Map Chat relies on static context packing ([mapChatContext.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/mapChatContext.ts)) rather than indexed retrieval over `LibraryStudio` documents.

---

## 4. What Can Be Done Within the Current Architecture

| Tier | Initiative | Effort | Impact | Key Files |
| --- | --- | --- | --- | --- |
| **1 — Stabilize** | Align `esbuild` constraint (`package.json`) & add `vitest` unit tests for pure engines | Low | High | `package.json`, `src/engine/*` |
| **1 — Stabilize** | Fix `parseNumericStrength` (comma stripping + separate hull/air count parsing) | Low | Medium | [math.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/math.ts#L102-L114) |
| **1 — Stabilize** | Dynamic-import `ages110to155Pack.json` & `geography.json` to shrink initial JS bundle | Low | High | [ages110to155.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/data/ages110to155.ts) |
| **1 — Stabilize** | Optional local-disk persistence (`GET/PUT /api/worlds/:id`) writing Git-trackable JSON | Medium | Very High | [server.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/server.ts), [storage.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/storage.ts) |
| **2 — Refactor** | Structural-sharing / patch-diff undo + separate IndexedDB `blobs` store for images | Medium | High | [useWorldStore.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/hooks/useWorldStore.ts), [storage.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/storage.ts) |
| **2 — Refactor** | Decompose `SituationMapCanvas.tsx` into pure layer renderers + spatial grid/RBush index | High | Very High | [SituationMapCanvas.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/SituationMapCanvas.tsx) |
| **2 — Refactor** | Split UI state out of `App.tsx` via Zustand or segmented contexts | Medium | Medium | [App.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/App.tsx) |
| **3 — Deepen** | **Domain enforcement**: land/sea masks via `geography.json` + [`pointInPolygon`](file:///home/antigravity/Alexdere/worldbuilding_maps/src/utils/geo.ts#L69-L81) | Medium | Very High | [simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts) |
| **3 — Deepen** | **Graph A\* movement & supply**: route along `rail`/`route`/`sea` lines with choke points | High | Very High | [graph.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/graph.ts), [simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts) |
| **3 — Deepen** | **Terrain-aware combat**: river/mountain modifiers + cached `/api/terrain-intel` | Medium | High | [simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts), [server.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/server.ts) |
| **3 — Deepen** | **Cross-Age Identity (`canonicalId`)**, Age Diff overlay, and "Propagate forward" action | Medium | Very High | [types.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/types.ts), [merge.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/merge.ts), [EntityInspector.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/EntityInspector.tsx) |
| **4 — Fuse** | Embed **GAUGE's** headless tick-sim + membrane as a *"Simulate Base"* tab in Local Plan Studio | Medium–High | Very High | [LocalPlanModal.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/LocalPlanModal.tsx), [localPlans.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/localPlans.ts) |

### Boundary: Incremental Upgrade vs. v2 Rewrite

| Goal | Fits Current Architecture? | Path |
| --- | --- | --- |
| 1,000–5,000 entities at 60 FPS | **Yes** | Spatial grid/RBush + layer splitting in Canvas 2D |
| Continental theater (Med / Europe / Sahara / Levant) | **Yes** | Existing projection + higher-res cached vector zoom pass |
| Single-user + Git-versioned backups | **Yes** | Add optional `GET/PUT /api/worlds/:id` filesystem adapter |
| Realistic land/sea/rail/terrain wargaming | **Yes** | Pure TypeScript additions inside `simulation.ts` & `graph.ts` |
| Cross-age identity & visual diffs | **Yes** | Add optional `canonicalId` + provenance metadata |
| Live base logistics simulation | **Yes** | Port GAUGE's headless core + membrane into `src/engine/` |
| True planet-to-street spherical zoom | **No (v2)** | MapLibre GL / Deck.gl + vector tile server |
| 50,000+ animated dynamic entities | **No (v2)** | WebGL / WebGPU instanced renderer |
| Real-time multi-user co-editing | **No (v2)** | CRDTs (Yjs/Automerge) + WebSocket/Postgres backend |
| Fully bi-temporal relational database | **No (v2)** | SQL/event-sourced timeline store replacing full-copy ages |

---

## 5. Conceptual & Creative Upgrades (More Useful & More Fun)

1. **In-Universe Intelligence Desks ("Fog of War Mode")**  
   Switch the atlas perspective (*Compact High Command*, *Turkish General Staff*, *Merchant Syndicate*). Filter unconfirmed enemy units, swap in-universe labels/notes, show "last seen" ghost markers, and export printable intelligence briefing dossiers.
2. **Animated Living Logistics & Choke-Point Pulses**  
   Borrow GAUGE's animated Layer 4 conduit pulses for the strategic map: watch crude oil, grain, ore, and ammo packets flow along active corridors, and dynamically light up single-point-of-failure bottlenecks (straits, refineries, bridges, rail junctions).
3. **Interactive Chronicle / Story Playback**  
   Turn `TimelineStudio` + `LibraryStudio` into a playable documentary: stepping through events smoothly flies the camera, swaps the active Age and visual lens, highlights referenced units/nodes, and displays the narrative card.
4. **Canon Health & Contradiction Linter**  
   Automate the manual review work currently tracked in `03-contradictions`: flag co-located duplicate entities, orphaned supply lines, undated or out-of-range events, `unsure` canon items, and cross-age coordinate jumps in a single triage panel.
5. **"What-If" Campaign Forking**  
   Fork any Age or Turn into an isolated alternate-history branch, play out a scenario or war with zero risk to canon, then selectively cherry-pick surviving changes back into main canon using `MergeStageModal`.
6. **Seamless Macro-to-Micro Zoom (`Theater ↔ Local Plan`)**  
   Badge every node on the theater map that has an attached Local Plan; zooming past a threshold (or clicking the badge) smoothly transitions into `LocalPlanModal` — and running GAUGE's tick simulator inside it lets your drawn forts, fuel berms, radar, and ports *actually operate* under load or attack.
