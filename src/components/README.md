# UI Components (`src/components/`)

Organized by workspace domain:

- **`map/`** — Theater map canvas & floating controls:
  - `SituationMapCanvas.tsx`: interactive Canvas renderer, camera pan/zoom, hit testing, drag previews, overlays.
  - `VerdBar.tsx`: auto-minimizing command bar, lock toggle, quick tool dock, vertical More Actions menu.
  - `EntityInspector.tsx`: context editor for units, nodes (with Local Plan template pills), lines, zones, groups, edges, coupled fronts.
  - `LocalPlanModal.tsx`: metre-scale creation studio with templates, themes, vector editing, and `Map / Bg` real-world/Atlas backdrop import.
  - `MapLeftRail.tsx`, `MapToolDock.tsx`, `MapStyleSwitcher.tsx`, `MapContextMenu.tsx`, `VisibilityQuickPopover.tsx`, `AgeSwitcherBar.tsx`, `AtlasTourBar.tsx`, `TerrainIntelCard.tsx`, `CommandPaletteModal.tsx`, `CreateAgeModal.tsx`, `EngineApiModal.tsx`.
- **`studios/`** — Secondary worldbuilding workspaces:
  - `PowersTechStudio.tsx`: powers, alliances, and technology tracks.
  - `RegionsOobStudio.tsx` & `WorldLedgerSheet.tsx`: regional stats, demographics, and order of battle.
  - `TimelineStudio.tsx`: ages, turn history, and historical events.
  - `SettingsStudio.tsx`: map quality, growth curves, integrity audit/repair, AI proposal queue.
- **`scenario/`**:
  - `ScenarioPlayer.tsx`: playable turn-based wargame overlay driven by `src/engine/simulation.ts`.
- **`earth/`**:
  - `EarthScoutStudio.tsx` & `useAutocompleteSuggestions.ts`: Google Maps reconnaissance view synced to atlas nodes/units.
- **Root shared modals**:
  - `Omnibar.tsx`: modal command & AI Co-Pilot launcher used outside the main map tab.
  - `WorldFileModal.tsx`: multi-project switcher, snapshots, custom base map upload, and JSON import/export.
