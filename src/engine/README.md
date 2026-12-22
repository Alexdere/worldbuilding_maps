# Engine Modules (`src/engine/`)

Pure TypeScript core logic decoupled from React UI components.

| File | Responsibility |
| --- | --- |
| `types.ts` | Canonical world, age, node, unit, line, zone, graph, local plan, backdrop, scenario, and command types |
| `config.ts` | Runtime map quality settings, cache resolutions, DPR caps, and label decluttering presets |
| `invariants.ts` | Coordinate clamping, safe cloning, dangling-reference pruning, and full age integrity repair |
| `graph.ts` | Typed relational edges (`commands`, `supplies`, `allied`, etc.), entity lookup, and multi-hop traversal |
| `topology.ts` | Coupled frontline geometry analysis and generation from arcs |
| `math.ts` | Growth projection curves, node metric calculations, group summaries, and population formatting |
| `simulation.ts` | Modular turn-based wargame rules (movement/AP, supply state, combat adjudication, AI turns) |
| `scenarios.ts` | Starter scenario builders and scenario state helpers |
| `commands.ts` | Fast zero-latency deterministic parser for Verd-Bar (force packages, placements, `plan` shortcuts, view toggles) |
| `commandBus.ts` | Unified command executor, front summaries, region queries, and command descriptions |
| `kernel.ts` | AI Co-Pilot context builder, local fuzzy suggestions, and `/api/kernel` client |
| `localPlans.ts` | Local Plan Studio feature metadata (31 kinds), themes, 6 templates, and metre-scale geometry helpers |
| `localBackdrop.ts` | Tile stitcher, Overpass/DEM vector importer, offline Atlas vector slicer, and uploaded image resizer |
| `mapRenderer.ts` | Shared Canvas basemap rendering pipeline (land, borders, lakes, rivers, relief, tinting) |
| `terrainIntel.ts` | Client types and helpers for `/api/terrain-intel` |
| `storage.ts` | IndexedDB persistence layer for multi-world projects and legacy `localStorage` migration |
