# UI Components (`src/components/`)

Equippable **Layer 3 UI Heads** built cleanly atop the headless engines in `src/engine/`.

## Top-Level Hub (`src/components/hub/`)
| Component | Purpose |
| --- | --- |
| `AtlasMainMenu.tsx` | Pre-world Main Menu Hub & Creative OS landing app: Worlds & Campaigns Gallery, Standalone AI Chat Hub, System Health Greenlight Monitor, Knowledge & Universal Import/Export Hub, and Global Studio Settings |

## Map & Workbench (`src/components/map/`)
| Component | Purpose |
| --- | --- |
| `SituationMapCanvas.tsx` | Interactive pan/zoom Canvas viewport, entity picking/dragging, terrain painting brush tool, and tactical overlays |
| `UnderTheHoodModal.tsx` | 5-tab no-code Rulebook Workbench (Rulepacks & Strictness, Constants & Curves, Doctrines & Terrain, Combat Algorithm & Safe Formula Sandbox, IF-THEN Custom Rules) |
| `TerrainPainterPanel.tsx` | Regional Terrain Scanner & interactive high-res art map brush drawer |
| `CanonGraphModal.tsx` | Entity deduplication, stack linking, relational graph explorer, logistics route tracer, choke-point finder, and Age Diff workbench |
| `MapChatPanel.tsx` | Expandable spatial Narrative & Discussion Workshop with Memory Context Chip, Memory/Past Chats drawer, Pin to Memory, and Transcript Importer |
| `LocalPlanModal.tsx` | Metre-scale tactical drafting studio with clamped popovers, 6 templates, OSM/DEM scanning, and live readiness scoring |
| `VerdBar.tsx`, `AgeSwitcherBar.tsx`, `MapLeftRail.tsx`, `MapStyleSwitcher.tsx`, `EntityInspector.tsx`, `MapContextMenu.tsx`, `TerrainIntelCard.tsx`, `AtlasTourBar.tsx`, `VisibilityQuickPopover.tsx`, `MergeStageModal.tsx`, `CreateAgeModal.tsx`, `WorldGuideModal.tsx` | Map chrome, quick command bar, layer/style switchers, entity inspector, and tours |

## Wargame & Studios (`src/components/scenario/`, `src/components/studios/`, `src/components/earth/`)
| Component | Purpose |
| --- | --- |
| `scenario/ScenarioPlayer.tsx` | Overhauled turn-based wargame table with Instant vs Plan Orders, Undo Step, bottom Order-of-Battle (OOB) dock, Rulepack selector, and interactive `CalcTrace` Battle Breakdown Drawer |
| `studios/PowersTechStudio.tsx` | Constellation ledger, Grounded Tech Blueprints with live requirements & Proving Site Anchor, Custom Tech creator, World Progression Events, and Build Queue |
| `studios/LibraryStudio.tsx` | Dossiers, Previous Chats archive (`Resume on Map`, `Distill to Memory`), Memory Vault (lifecycle filters & expiry sweep), and Universal Import/Export Hub |
| `studios/TransportStudio.tsx` & `studios/IndustryStudio.tsx` | Visual **Play & Create Boards** paired with detailed logistics/industrial ledgers |
| `studios/RegionsOobStudio.tsx`, `studios/TimelineStudio.tsx`, `studios/SettingsStudio.tsx`, `studios/WorldLedgerSheet.tsx`, `studios/MarkdownArticle.tsx` | Regions & OOB editor, Timeline chronology, Settings, spreadsheet ledger, and safe pure-React Markdown renderer |
| `earth/EarthScoutStudio.tsx` | Live real-world reconnaissance map synced bidirectionally with the stylized atlas |
