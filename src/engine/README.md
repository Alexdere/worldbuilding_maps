# Engine Modules (`src/engine/`)

Pure TypeScript **Layer 0 Invariant Core** and **Layer 1 Headless Engines** — 100% decoupled from React UI components and verified by Vitest (`src/engine/__tests__/`).

## Layer 0 — Invariant Core

| File | Responsibility |
| --- | --- |
| `types.ts` | Canonical `WorldState`, `AgeEra`, `MapNode`, `MilitaryUnit`, `LocalPlan`, `TerrainArtPatch`, `CalcTrace`, `WorldRulebookConfig`, `RequirementPredicate`, `CustomRuleCard`, `WorldProgressionEvent`, `ChatThreadRecord`, and `WorldMemoryEntry` contracts |
| `registry.ts` | Single source of truth for all tunable constants (`PARAMETER_SCHEMA`), unit doctrines, terrain combat/movement/attrition tables, 4 Rulepack presets, layered rulebook resolution, and zero-`eval` recursive-descent safe formula evaluator |
| `requirements.ts` | Universal predicate evaluator (`all`/`any`/`not`, techs, branch levels, controlled sites, corridors, resources, Local Plan readiness, years, seasons, terrain, `worldVars`), `hybrid`/`strict`/`sandbox` requirement suite evaluator with `CalcTrace`, and IF-THEN custom rule hook engine |
| `invariants.ts` | Coordinate clamping, safe cloning, dangling-reference pruning, and full age integrity repair |
| `config.ts` | Runtime map quality settings, cache resolutions, DPR caps, UI text scale, and label decluttering presets |

## Layer 1 — Headless Domain Engines

| File | Responsibility |
| --- | --- |
| `strategy.ts` | Grounded 18-tech blueprint catalog, custom tech blueprint evaluator, proving-site bonus math, strategic build queue & materializer, and 6 reactive World Progression Events |
| `worldManifest.ts` | Living World manifestation engine: open `ManifestRecipe[]` schema, deterministic terrain-aware siting (`planManifestation`) with coastal/frontier/corridor placement and rationale text, `applyManifestPlan`, built-in choice recipes, 11 data-driven `LivingGrowthLaw` rules, seasonal unfolding pulses, and AI recipe prompt/sanitizer |
| `livingOrganism.ts` | Focused Living World Play Mode engine: 4 defined starting runs, 6 Realm Directives that dynamically weight growth laws, coupled Realm Pulse (`analyzeSupplyNetwork` + bottlenecks + industry + morale), multi-stage Situations with tension/tipping points & map-manifesting choices, 4 Faction Personas & Agendas, and automatic Chat context formatting |
| `simulation.ts` | Open turn-based wargame engine integrating painted `TerrainArtPatch` cells, 4 combat algorithms (`operational`, `lanchester`, `crt` with retreat pushback, `custom_formula`), IF-THEN custom rules, `CalcTrace` battle breakdowns, supply, and AI turns |
| `knowledgeIO.ts` | Memory Vault expiration & archival lifecycle, top-K relevance retrieval, chat-to-memory distillation, Obsidian Markdown & Atlas Knowledge Pack JSON exporters, and universal auto-detecting importer (ChatGPT, Claude, Obsidian, transcripts) |
| `mapChatContext.ts` | Spatial + chronological + memory-injected + Living World state chat context builder (exposing exact entity IDs & pinned JSON snapshots), 5 open editable built-in modes (`Casual`, `War Report`, `Scene`, `In-Universe`, `Co-Author`) + custom user modes, global custom instructions, style preferences (`freeform`, `verbosity`, `includeGroundRules`), thread branch lineage conversion, and grounded Offline Story Desk |
| `chatPatchEngine.ts` | Forgiving JSON patch parser (single entity, `AtlasCommand[]`, `{ units, nodes }`, terrain-sited `ManifestRecipe`, plus world-system authoring for Growth Laws, Dilemmas, Custom Techs & Wargame Rules), relational auto-link suggester (`suggestRelationalAutoLinks`), field-by-field diffing, markdown `atlas-patch` extractor, entity JSON exporter, and offline co-author patch synthesizer |
| `voiceCompanion.ts` | Cross-pane Voice Companion core: Web Speech API STT/TTS capability detection, persistent voice preferences, markdown-to-speech sanitizer (`markdownToSpokenText`), and hands-free studio/pane navigation intent parser (`parseVoiceIntent`) |
| `hubDiagnostics.ts` | Live Backend + Frontend Greenlight/Amber/Red health diagnostic runner, browser storage/Canvas probes, and hub launch preferences |
| `identity.ts` | Canonical entity ID assignment, duplicate cluster detection & lossless merging, co-located stack linking, cross-age propagation, and Age Diff computation |
| `graph.ts` | Typed relational edges (`commands`, `supplies`, `allied`, etc.), Dijkstra corridor pathfinding, network choke-point bottleneck detection, and auto-wiring |
| `terrainPainter.ts` | Regional elevation + ground-cover scanner (`/api/regional-terrain-grid` with procedural atlas fallback) and interactive terrain brush painting |
| `mapRenderer.ts` | High-res Canvas cartography renderer (9 map styles, 1.45× overscanned native-DPI cached high-zoom art detail overlay with crisp borders/topo sub-contours/survey graticule, textures, terrain patches, animated supply flows, age diffs) |
| `tileUnderlay.ts` | High-zoom (`z<=15`, 220-tile LRU, interaction-deferred fetching) Satellite / Topo / Relief tile pyramid manager |
| `localPlans.ts` & `localBackdrop.ts` | Metre-scale Local Plan Studio geometry, readiness scoring (fed directly into wargame fort defense), templates, and OSM/DEM imports |
| `commands.ts`, `commandBus.ts`, `kernel.ts` | Fast deterministic Verd-Bar parser, unified command dispatcher (entities + world-system laws/dilemmas/techs/rules), and AI Co-Pilot client |
| `topology.ts`, `math.ts`, `scenarios.ts`, `storage.ts`, `merge.ts` | Coupled frontline geometry, growth curves, starter scenarios, IndexedDB multi-world persistence, and selective stage merging |

## Unit Tests (`src/engine/__tests__/`)
- `livingOrganism.test.ts`: Living World Play Mode pulse coupling, directive law weighting, multi-stage Situations, tipping points, and chat context injection
- `coreSystemsV2.test.ts`: Registry, safe formula parser, universal requirements, grounded tech blueprints, progression events, open wargame algorithms + painted terrain, memory expiration & universal knowledge IO
- `worldManifest.test.ts`: Deterministic siting, land/coast/frontier placement, choice manifests, living growth laws, seasonal pulses, and AI recipe sanitization
- `chatPatchEngine.test.ts`: Extended command bus mutations/deletes & world-system authoring, relational auto-link suggestions, entity JSON round-trips & diffs, markdown `atlas-patch` extraction, offline co-author patches, and pinned JSON chat context
- `voiceCompanion.test.ts`: Markdown-to-speech sanitization and hands-free cross-pane voice intent routing
- `identityAndGraph.test.ts`: Deduplication, lineage, Age Diff, pathfinding, choke points, auto-wire
- `strategyAndSim.test.ts`: Tech modifiers, build materialization, simulation rules
- `terrainAndChat.test.ts`: Regional terrain grids, painting, 5 built-in + custom chat modes, custom instructions & style prefs, War Report/Casual/Scene offline drafts, and thread branch lineage round-trips
