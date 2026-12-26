# Worldbuilding Atlas Engine — Invariant Core, Grounded Progression, Open Simulation & Memory Blueprint

> [!IMPORTANT]
> **Guiding Philosophy:** Never let new modes bloat or tangle the engine. Every domain lives as a **headless, invariant module** driven by open, inspectable data packs and transparent rules. Every UI screen (Map, Play Board, Detailed Ledger, Wargame Table, Tech Blueprint, Narrative Studio, Under-the-Hood Rule Workbench) is a swappable **Head** equipped on top of those modules. Nothing is locked behind code; anything under the hood can be opened, explained, tuned, extended, and saved in-game without programming knowledge.

---

## 1. The Big Picture — Invariant Core, Invariant Modules & Equippable Heads

Right now, the project already has strong domain engines ([identity.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/identity.ts), [graph.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/graph.ts), [strategy.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/strategy.ts), [simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts), [localPlans.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/localPlans.ts), [terrainPainter.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/terrainPainter.ts)), but orchestration bloat is accumulating at the shell edges ([App.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/App.tsx) at ~2,880 lines and [SituationMapCanvas.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/SituationMapCanvas.tsx) at ~4,900 lines), while simulation constants and tech rules remain locked inside TypeScript files.

To let the studio grow cleanly for years without collapsing under its own weight, we enforce a strict **4-Layer Headless-First Architecture**:

```mermaid
flowchart TD
    subgraph L3["Layer 3 · Equippable Heads (Thin UI Views & Interaction Modes)"]
        H1["Atlas Map Canvas & Art Painter"]
        H2["Play & Create Boards / Ledgers"]
        H3["Wargame & Scripted Scenario Table"]
        H4["Progression & Tech Blueprint Studio"]
        H5["Under-the-Hood Rule & Formula Workbench"]
        H6["Narrative Chat & Library Memory Desk"]
    end

    subgraph L2["Layer 2 · Open Data Packs (User-Editable JSON, Zero Code)"]
        D1["Rulepacks & Constants (Combat, Supply, AI)"]
        D2["Tech & World Progression Blueprints"]
        D3["Event Decks, Reforms & Trigger Scripts"]
        D4["Memory Vaults & Imported Archives"]
    end

    subgraph L1["Layer 1 · Headless Invariant Modules (Pure TS, Emit CalcTrace)"]
        M1["Cartography & Terrain Field"]
        M2["Logistics & Relational Graph"]
        M3["Progression, Economy & Tech Engine"]
        M4["Local Works Micro-Sim (GAUGE-Style)"]
        M5["Wargame & Rule Execution Engine"]
        M6["Narrative Context & Memory Engine"]
    end

    subgraph L0["Layer 0 · Invariant Core (Tiny, Immutable Contracts)"]
        C1["Canonical World Graph (IDs, Lineage, Ages, Turns)"]
        C2["Universal Predicate & Requirement Evaluator"]
        C3["Open Parameter, Safe Formula & Audit Trace Registry"]
        C4["Reversible Command / Patch Bus"]
        C5["Unified Knowledge & Memory Ledger"]
    end

    L3 --> L1
    L2 --> C3
    L2 --> C2
    L1 --> L0
```

### Non-Negotiable Anti-Bloat Invariants
1. **Modules Never Import UI:** Nothing inside `src/engine/*` may import React or UI components. Every engine function is pure, deterministic, testable in Node/Vitest, and returns `{ nextState, events, trace }`.
2. **One Core, Many Heads:** Adding a new gameplay mode (e.g., *Diplomacy Desk*, *Naval Blockade Campaign*, *4X Exploratory Era Runner*, *Tactical Siege*) NEVER forks `WorldState` or duplicates core entities. It reads the exact same canonical entities, registers its own Parameter Schema + Rules into Layer 0, and equips a UI Head in Layer 3.
3. **Overlay State, Never Corrupted Canon:** Sandbox simulations (wargame matches, blockade what-ifs, economy stances, exploratory branch timelines) run on **ephemeral/versioned overlay slices** with explicit **Commit to Canon / Fork as New Age / Discard** transitions.
4. **Explainability Is Mandatory:** Every computed number (combat odds, movement km, tech speed, requirement pass/fail, industrial surplus, supply reach) returns a lightweight `CalcTrace` object. That single primitive powers tooltips, battle breakdowns, requirement checklists, AND the Under-the-Hood Inspector automatically.
5. **Open Defaults + Override Layer:** Every engine ships with sensible defaults in code, layered underneath `WorldState.rulebookOverrides` (per-world) and `Scenario.ruleOverrides` (per-scenario). Removing an override cleanly snaps back to the invariant default.

---

## 2. Honest Audit: What We Have So Far vs. Current Walls

| Subsystem | What Exists Today (Grounded in Code) | Hard Walls & Limitations Right Now |
| :--- | :--- | :--- |
| **Tech & Progression** ([strategy.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/strategy.ts)) | 18 techs across 6 `PowerTech` branches, 11 `StrategicBuildKind` items, `computeFactionModifiers`, `advanceStrategyTurn`, `materializeBuildOrder`. | Techs only check `prereqIds` + `minBranchLevel` — disconnected from the actual map, industry, sites, Local Plans, or events. `costSteel`/`costOil` are displayed on builds but never checked or consumed. No exploratory milestones, no loose era progression events, and no in-game tech/requirement editor. |
| **Wargame Simulation** ([simulation.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/simulation.ts)) | 13 unit doctrines (`UNIT_DOCTRINE`), `geography.json` land/sea/mountain/river classifier, amphibious port hops, corridor speed bonus, `LocalPlanReadiness` defense link, tech combat bonuses, deterministic seeded RNG, VP capture, heuristic AI (`runAiFactionTurn`). | **Every constant & formula is locked in TS** (`OBJECTIVE_CAPTURE_KM = 68`, `FORT_DEFENSE_RADIUS_KM = 55`, mountain `+25%`/`×0.72`, supply `0.70`, artillery return-fire `0.18`, casualty factors `0.24`/`0.19`, variance `0.85..1.15`). `TerrainArtPatch` high-res ground cover (`forest`, `marsh`, `urban`, `alpine`) is NOT fed into `classifyTerrainAt` yet. No custom IF/THEN rules, no pluggable combat formulas, no explainable calculation tree. |
| **Scenario UI** ([ScenarioPlayer.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/scenario/ScenarioPlayer.tsx)) | Isolated scenario map, GM / Hotseat / vs-AI modes, drag-to-move preview, click-to-attack preview, AI referee/deterministic umpire, sync-to-canon. | Single narrow right tray (`play / brief / orders / composer`). No Order-of-Battle tactical roster strip, no clickable "Why this odds ratio?" battle inspector, no round undo/replay scrubber, no simultaneous-orders planning mode, no live rulebook/constants panel, no terrain/supply heatmap overlay. |
| **Local Works & Logistics** ([localPlans.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/localPlans.ts), [graph.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/graph.ts)) | GAUGE-style `LocalPlanReadiness` (power/fuel/ammo/defense), multi-modal Dijkstra logistics routing, choke-point criticality, auto-wiring. | Readiness weights and corridor speed/capacity weights are hardcoded constants. Local Plans feed combat defense, but don't yet gate or accelerate tech blueprints, industrial output, or naval repair. |
| **Chat Memory & Library** ([mapChatContext.ts](file:///home/antigravity/Alexdere/worldbuilding_maps/src/engine/mapChatContext.ts), [MapChatPanel.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/map/MapChatPanel.tsx), [LibraryStudio.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/studios/LibraryStudio.tsx)) | 4 narrative/discussion modes, 5 voices, expandable Workshop, Markdown renderer, 1-click Save to Library / Stamp Story Pin / Add to Timeline, local `SavedMapTalk` list. | `SavedMapTalk[]` lives ONLY in `localStorage` (`atlas_map_chat_talks_v1_*`) — **not inside `WorldState`**, so chats are lost across world exports/backups! No cross-chat Memory Ledger (facts/decisions/arcs), no Library browser for past chats, no memory expiration/compaction/pinning, and no import from external chats (ChatGPT/Claude/Obsidian/Markdown). |

---

## 3. Conceptual Blueprint: Loose Exploratory World-Progression, Tech Blueprints & Universal Requirements

### 3.1 The Design Problem: "Grounded, Not Arbitrary — Loose, Not Railroading"
Pure grand-strategy click-trees feel detached ("click Radar -> magically get Radar in 3 turns"), while overly strict spreadsheets stifle worldbuilding ("you can't write that reform because you're missing 0.2 steel").

We solve this by introducing two core primitives shared across **every** progression system (Tech, Strategic Builds, World Events, Institutional Reforms, Doctrines, and Scenario Triggers):

#### Primitive A — Universal Requirement Predicate Engine (`src/engine/requirements.ts`)
A tiny, pure, data-driven predicate evaluator inside Layer 0 that inspects the **actual living world** (`WorldState` + `AgeEra` + `LocalPlans` + `Graph` + `Memory`):

```ts
export type RequirementGate = 'hard' | 'soft'; // 'hard' blocks; 'soft' allows with speed/cost penalty & warning

export type RequirementPredicate =
  | { kind: 'all'; items: RequirementPredicate[] }
  | { kind: 'any'; items: RequirementPredicate[] }
  | { kind: 'not'; item: RequirementPredicate }
  | { kind: 'has_tech'; techId: string }
  | { kind: 'branch_level'; branch: TechBranchKey; min: number }
  | { kind: 'controls_node_category'; category: NodeCategory; minCount: number; nearSea?: boolean }
  | { kind: 'controls_named_site'; canonicalIdOrName: string }
  | { kind: 'has_local_plan_readiness'; category?: NodeCategory; minDefense?: number; minPower?: number }
  | { kind: 'corridor_network'; lineCategory: LineCategory; minCount: number; connectedToCapital?: boolean }
  | { kind: 'resource_capacity'; resource: 'steel' | 'oil' | 'output' | 'pop'; min: number }
  | { kind: 'year_range'; minYear?: number; maxYear?: number }
  | { kind: 'timeline_event_tag'; tagOrKeyword: string }
  | { kind: 'graph_relation'; relation: RelationType; minEdges: number }
  | { kind: 'world_var'; key: string; op: '>=' | '<=' | '==' | '!='; value: number | string | boolean };

export interface RequirementRule {
  id: string;
  label: string;              // Plain-English label shown in UI checklist
  gate: RequirementGate;      // 'hard' = prerequisite; 'soft' = accelerator/bottleneck
  softPenaltyMul?: number;    // e.g. 0.55x research speed if unmet (never softlocks storytelling!)
  predicate: RequirementPredicate;
}
```

> [!TIP]
> **Why `hard` vs. `soft` requirements is magic for worldbuilding:**
> - **Hard requirements** enforce physical reality (you cannot build a *Carrier Task Group* without at least 1 coastal `base` / dockyard).
> - **Soft requirements** represent historical friction & acceleration (e.g., *Coastal Radar Chains* requires `sig-wireless` [hard], and is **accelerated +40%** if you have a Coastal Fort Local Plan with Power >= 70% [soft], or **slowed -35%** if you lack Electronics/Industry capacity [soft]). A creator can ALWAYS toggle **"Author Sandbox Override"** to ignore gates when theorizing!

#### Primitive B — The 3-Stage Exploratory Tech & World Blueprint Lifecycle
Instead of instant magical unlocks, each Tech / Concept / Doctrine node has a rich **Conceptual Blueprint Card** stored as editable data:

1. **Stage 0 — Concept / Theoretical Blueprint** *(Explore & Theorize)*
   - What is the idea? Historical/worldbuilding premise, design trade-offs, key factions pushing it, and **World Prerequisites** (live green/amber/red checklist evaluated against your actual map!).
   - Players/authors can **invent brand-new custom Tech/Doctrine Blueprints right inside the UI** (name, branch, era, requirements, flavor, and parameter modifiers!).
2. **Stage 1 — Prototype / Field Trial** *(Active Project + Emergent Events)*
   - Researching a blueprint doesn't just tick a progress bar: it can be **anchored to a real map facility or Local Plan** (e.g., an arsenal, proving ground, shipyard, or coastal fort!).
   - If that proving site gets raided, cut off from supply, or loses power in a wargame or blockade, research stalls — tying **Map Geography ↔ Industry ↔ Tech ↔ Wargame** into one living loop!
   - Reaching 50% or 100% can automatically emit a **World Progression Event Card** (e.g., *"Prototype Radar Trial on Gallipoli Headland — Choose: (A) Integrate with Air Defense Grid, (B) Keep Classified under Naval Staff, or (C) Export to Compact Allies"*), logging directly into the **Timeline** and **Memory Ledger**!
3. **Stage 2 — Adopted Doctrine / Rollout** *(Live Systemic Effect)*
   - Applies inspectable modifiers into the Open Parameter Registry (combat, logistics, industry, recon, build unlocks) and opens **follow-on blueprints** AND **event/crisis possibilities** (e.g., adopting *Synthetic Fuel Crackers* cuts oil vulnerability by 30% but triggers coal/industrial strain!).

#### Example: Grounding Our Existing Tech Tree + New Exploratory Tracks
| Blueprint | Hard World Requirements | Soft Accelerators / Friction | World Event & Systemic Payoff |
| :--- | :--- | :--- | :--- |
| **Coastal Radar Chains** (`sig-radar`) | `has_tech: sig-wireless`, `controls_node_category: fort/base (nearSea >= 1)` | `+35%` speed if a coastal `LocalPlan` has Power >= 70% & Tower/Radar work | Unlocks coastal early warning (`+45 km` recon, `+10%` air def) + triggers *"Headland Array Commissioning"* timeline event |
| **Military Rail Gauge Standardization** (`eng-rail`) | `corridor_network: rail >= 3`, `resource_capacity: steel >= 2.0` | `+30%` speed if >= 2 depots are rail-linked (`graph_relation: supplies`) | `+25%` corridor movement in Wargame, unlocks heavy rail build discount, cuts choke-point congestion |
| **Synthetic Fuel Crackers** (`chm-synfuel`) | `controls_node_category: industry >= 2`, `branch_level: chemistry >= 5` | `+40%` urgency/speed if faction has net Oil deficit in `IndustryStudio` | Grants virtual fuel output per industrial site, reduces blockade collapse risk |
| **Forward Air Strips** (`air-strips`) | `controls_node_category: airfield >= 1` | `+25%` speed if any airfield has a `LocalPlan` with runway + fuel farm | Unlocks rapid air redeployment + extended CAS range in Scenario mode |
| **NEW Track: Civic, Doctrinal & Era Blueprints** | E.g., *Emergency War Economy*, *Merchant Convoy Charter*, *Autonomous Frontier Militias*, *Fourth Archive Survey* | Driven by year, timeline events, scrip trust, or faction control | Lets you play the **"loose exploratory world-progression"** mode — advancing eras, triggering crises, shifting alliances, and watching institutions evolve across Ages! |

#### Same Blueprint & Requirement Engine Across ALL Other Modes
Because Layer 0 owns `evaluateRequirements(world, age, faction, rules)`:
- **Strategic Builds** ([IndustryStudio.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/studios/IndustryStudio.tsx) / [PowersTechStudio.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/studios/PowersTechStudio.tsx)): Builds actually check resource/facility prerequisites (e.g., *Naval Task Group* needs a coastal `base` + steel; *Armored Corps* needs `arm-spearhead` or mechanized industry).
- **Dynamic World Events & Crises** ([TimelineStudio.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/studios/TimelineStudio.tsx)): Create data-driven Event Blueprints (`trigger: RequirementPredicate`, `choices: [ { label, effects: AtlasCommand[], memoryNote } ]`) that fire organically as you advance years/turns!
- **Wargame Scenario Victory & Reinforcements** ([ScenarioPlayer.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/scenario/ScenarioPlayer.tsx)): Scenario objectives, triggered reinforcements, and special operations ("*If Turkey loses Gallipoli AND Round >= 4 -> Spawn Relief Brigade at Bursa*") use the **exact same predicate grammar**!

---

## 4. Open, No-Code "Under-the-Hood" Workbench (Constants, Rules & Algorithms)

How far can we push an **open, inspectable, editable-in-game simulation** without requiring programming knowledge? **Very far — cleanly split into 3 progressive tiers** (so casual users adjust sliders in 5 seconds, while deep tinkerers can reshape combat formulas and add relational rules!).

```mermaid
flowchart LR
    T1["Tier 1 · Open Constants & Curves\n(Sliders, Tables, Unit Doctrine Cards)"] --> REG["Open Simulation Registry\n(Defaults + World/Scenario Overrides)"]
    T2["Tier 2 · Visual IF-THEN Rule Cards\n(Triggers on Graph, Terrain, Tech, Season)"] --> REG
    T3["Tier 3 · Pluggable Algorithms & Safe Formula Editor\n(Lanchester / CRT / Custom Math AST — Zero eval)"] --> REG
    REG --> SIM["Headless Simulation & Strategy Engines"]
    SIM --> TRACE["CalcTrace Explainer\n(Click any number in UI -> see & edit its inputs!)"]
    TRACE -. "1-Click Tweak" .-> T1
```

### Tier 1 — Live Tunable Parameter & Doctrine Registry (Instant, Zero Learning Curve)
Every hardcoded number currently scattered across `simulation.ts`, `strategy.ts`, `graph.ts`, and `localPlans.ts` moves into a typed **Schema Registry** (`src/engine/registry.ts`) with `{ key, group, label, unit, min, max, step, defaultValue, description }`:
- **Unit Doctrine Table:** Open any of the 13 unit types (`Infantry`, `Mechanized`, `Artillery`, `Naval`, `Air`, `Guerrilla`, etc.) and tweak `moveKm`, `attackRangeKm`, `attackFactor`, `defenseFactor`, `domain`, or **clone/create a brand-new custom unit class** (e.g., *Railway Gun*, *Zeppelin Scout*, *River Monitor*)!
- **Terrain & High-Res Patch Matrix:** Directly link `TerrainArtPatch` ground cover (`plain`, `farmland`, `forest`, `hills`, `mountain`, `alpine`, `marsh`, `desert`, `urban`) into wargame terrain modifiers — editable right in a clean matrix (`Defense %`, `Movement Speed ×`, `Supply Attrition %`).
- **Logistics, Supply & Economy Constants:** `OBJECTIVE_CAPTURE_KM`, `FORT_DEFENSE_RADIUS_KM`, `CORRIDOR_SPEED_BONUS`, `UNSUPPLIED_ATTACK_MUL`, `MORALE_FLOOR`, `RESEARCH_SPEED_SCALE`, `INDUSTRIAL_SLOT_DIVISOR`, `AI_AGGRESSION_THRESHOLD`.

### Tier 2 — Visual Relational Rule Builder (No-Code IF → THEN Cards)
Users can inspect built-in rules AND add their own custom rules via clean visual pill builders (no syntax errors possible):
- **WHEN (Trigger Hook):** `On Combat Preview/Resolve` | `On Unit Move` | `On Supply Check` | `On Turn Start` | `On Tech Completed` | `On Objective Captured`
- **IF (Conditions using Universal Predicates):**
  - *Example 1 (Terrain + Season):* `Season == winter` **AND** `Defender Terrain == mountain` **AND** `Attacker Supplied == false`
  - *Example 2 (Relational Graph):* `Unit has Graph Edge 'supplied_by' -> Node` **AND** `Node LocalPlan Readiness < 40%`
  - *Example 3 (Tech + Geography):* `Attacker Faction has Tech 'nav-amphib'` **AND** `Crossing Sea`
- **THEN (Actions / Modifiers):**
  - Multiply combat factor (`×0.75` or `+20%`), modify movement AP, apply morale/strength attrition, grant VP, spawn a narrative log entry, set a world variable, or unlock a blueprint!
- Every rule has an **Enable/Disable toggle**, **Priority order**, **Human explanation string**, and **Export/Import JSON** so you can share or swap entire Rulepacks (*"Gritty Logistics"*, *"Fast Arcade Wargame"*, *"Narrative First"*, *"Total War Economy"*).

### Tier 3 — Pluggable Algorithms & Safe Formula Sandbox (Deep Under-the-Hood Power)
Instead of locking one combat equation forever, key algorithmic subsystems expose **selectable Algorithm Modules + an inspectable Safe Math Expression Editor** (powered by a ~200-line deterministic recursive-descent math parser — **zero `eval()` / `Function()` security risk**, instant live validation, variable autocomplete chips!):
- **Combat Resolution Presets (Swappable in 1 Click):**
  1. `Operational Ratio (Current Default)` — continuous strength × doctrine × supply × terrain × fort × tech with tunable RNG band.
  2. `Lanchester Square Law (Firepower Concentration)` — superior local mass deals disproportionate losses (`(attPower^1.4) / defPower`).
  3. `Classic Hex-and-Counter CRT (Odds Table)` — maps odds (`1:2`, `1:1`, `2:1`, `3:1`, `4:1+`) onto an editable tabletop Combat Results Table (`AE`, `AR`, `EX`, `DR`, `DE` with retreat hex/km pushback!).
  4. `Custom Formula Mode` — open the exact live equation (`attackerPower = strength * docAttack * supplyMul * moraleMul * (1 + support) * techMul`), click variables from a palette, test it live against a sandbox preview pair, and save as a named preset!
- **AI Commander Personalities (Swappable per Faction):**
  - Expose AI weights (`objectiveWeight`, `attackOddsThreshold`, `entrenchBias`, `supplyPreservation`, `artilleryFocus`) and named doctrine presets (`Cautious Defender`, `Blitz Spearhead`, `Attrition Bombard`, `Partisan Raider`).

### The Killer UX Bridge: Click-Any-Number `CalcTrace` Inspector
Whenever the user hovers or clicks **any** calculated value anywhere in the app (a `1.84:1` combat odds badge, a `142 km` movement range, a `4 turns` research timer, or a `-18 Oil` industry deficit), a crisp popover opens showing the exact breakdown tree:
- `Base Strength (12.0k) × Mech Doctrine (1.35) × Supplied (1.00) × Morale 82% (0.93) × Artillery Support (+0.15) × Armour Tech (+0.18) = 20.4`
- Right beside each line: a tiny **wrench icon ("Edit Constant / Rule")** that jumps directly to that exact parameter in the Under-the-Hood drawer so you can tune it and watch the preview update in real time!

---

## 5. Wargame & Scenario Mode Overhaul (UI, Interaction & Scripted Play)

Right now [ScenarioPlayer.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/scenario/ScenarioPlayer.tsx) works as a proof of concept, but feels cramped and rigid compared to a modern strategy tabletop. Here is the overhaul plan — implemented as a **clean Head over the headless `simulation.ts` + Registry**:

1. **Spatial Tabletop Layout (More Map, Better Control):**
   - **Slim Top Operations Bar:** Active Scenario switcher, Round & Turn Order faction pips (clickable in GM mode), Score / VP bar, Play Mode (`GM` | `Hotseat` | `vs AI` | `Spectate AI vs AI`), **Undo Step / Round Rewind**, **Under-the-Hood Rulebook** button, and **Sync / Branch to Canon**.
   - **Bottom Collapsible Order-of-Battle (OOB) Dock:** Visual unit counter cards for the active faction showing AP bar, Morale bar, Supply status icon (green/amber/cut), Strength, and 1-click camera focus — so you never hunt across the map to find which units haven't moved yet!
   - **Floating Tactical Action Bar (Contextual on Selected Unit):** Big tactile buttons right above the unit/bottom dock: `Move` (drag OR click), `Attack Target` (highlights all valid enemies with live odds pills directly on the map!), `Entrench (+25%)`, `Inspect Supply Line` (lights up exact depot corridor), `Open Local Plan` (if defending a fort/base), and `Next Ready Unit (Tab)`.
2. **Interactive Battle Breakdown & Retreat Mechanics:**
   - Selecting an attack target opens a rich **Side-by-Side Tactical Engagement Card** comparing Attacker vs. Defender with full `CalcTrace` modifier chips (Terrain from both `geography.json` AND any scanned `TerrainArtPatch`!, Local Plan readiness, Tech, Support, Supply), predicted casualty ranges, **Retreat / Breakthrough** preview, and a **"Tweak Rules"** link!
3. **Two Interaction Styles (Both Supported!):**
   - **Immediate IGOUGO (Tactical Play):** Drag/click to move & resolve instantly.
   - **Orders / Planning Phase (WEGO / Tabletop Wargame):** Draw multi-unit movement & attack arrows onto the map as planned orders first, preview combined-arms support overlaps, then click **Execute Phase** to watch all orders resolve sequentially with animated vectors and a readable Battle Chronicle!
4. **In-Game Scenario & Scripted Event Composer:**
   - Instead of just picking a preset bounding box, let creators **draw scenario bounds directly on the map**, place/edit **VP Objectives**, attach **Scenario-Specific Rules & Scripted Triggers** (reinforcements on Round X, weather shifts, morale shocks, ceasefire triggers), choose the **Rulepack** (`Operational`, `CRT Tabletop`, `Lanchester`, or custom), and save/export reusable Scenario JSON bundles!

---

## 6. Chat Memory, Previous Chats in Library & External Import/Export

Right now `SavedMapTalk[]` lives isolated in `localStorage` and cannot feed long-term world continuity, appear in the Library, or move cleanly between tools. Here is the clean **Unified Knowledge & Memory Ledger** inside Layer 0 (`WorldState`):

```mermaid
flowchart LR
    EXT["External Sources\n(ChatGPT JSON, Claude Export,\nObsidian / Markdown, Raw Text)"] -- "Smart Importer" --> K
    CHAT["Narrative & Discussion Chat\n(Active Thread + History)"] <--> K
    LIB["Library Studio\n(Docs + Previous Chats + Memory Vault)"] <--> K

    subgraph K["Invariant Knowledge Ledger (Stored in WorldState + .local_worlds/)"]
        K1["chatThreads: ChatThread[]\n(Full searchable conversation archive)"]
        K2["memoryEntries: WorldMemoryEntry[]\n(Atomic facts, arcs, rules, decisions)"]
        K3["libraryDocs: LibraryDocument[]\n(Essays, dispatches, canon articles)"]
    end

    K -- "Portable Exporter\n(Markdown / Obsidian / JSON)" --> OUT["Portable Files & Disk Backups"]
```

### 6.1 Three-Layer Memory Model (Zero Context Bloat!)
1. **Layer A — Persistent Previous Chats (`world.chatThreads`):**
   - Automatically migrates existing `localStorage` talks into `WorldState` (so they travel inside `.local_worlds/` disk backups, JSON exports, and snapshots!).
   - Searchable by keyword, Age, anchor region, pinned entity, or mode (`Discuss`, `Narrative`, `In-Universe`, `Co-Author`) — accessible from BOTH the **Chat History Drawer** AND a dedicated **"Chats & Transcripts"** tab inside [LibraryStudio.tsx](file:///home/antigravity/Alexdere/worldbuilding_maps/src/components/studios/LibraryStudio.tsx)!
   - Fork any previous chat at any message, resume it in the map drawer, or promote a thread directly into a formatted Library article.
2. **Layer B — Structured World Memory Vault (`world.memoryEntries`):**
   - Instead of stuffing 40 old chat transcripts into every prompt (which causes bloat and degrades quality!), users (or an optional 1-click **"Distill Memory"** button) store crisp, atomic **Memory Cards**:
     - `kind`: `'canon_fact' | 'character_arc' | 'political_tension' | 'world_law' | 'open_question' | 'working_note'`
     - `scope`: `'world' | 'age' | 'faction' | 'entity' | 'region'` (with optional `ageId`, `factionId`, `entityCanonicalId`, `lonLat`, `tags`)
     - **Lifecycle / Expiration / Pinning Policy:**
       - `pinned` (**Permanent Canon** — never expires, always eligible for retrieval when relevant to the current anchor/entity/age).
       - `active` (**Active Thread Memory** — surfaces automatically in matching region/age contexts).
       - `expiring` (**Working Scratchpad with TTL / Review Date** — e.g., expires after `N` turns/days or archives cleanly into `archived` so stale brainstorms don't pollute live canon unless promoted!).
       - `archived` (**Cold Archive** — searchable in Library anytime, excluded from live prompt injection to prevent context bloat!).
   - **Smart Retrieval:** `buildMapChatContext` dynamically injects ONLY the top-K most relevant `pinned` + `active` Memory Cards matching the current anchor radius, Age, selected entity, or prompt keywords — keeping prompts lean and sharp even with 500+ memories!
3. **Layer C — Universal Export & Import Bridge (`src/engine/knowledgeIO.ts`):**
   - **Export Formats (Single Item or Full Archive):**
     - **Markdown with YAML Frontmatter** (100% Obsidian-compatible, preserving tags, year, coordinates, canonical entity links `[[Entity Name]]`, and memory status!).
     - **Portable World Knowledge Pack (`.json`)** (threads + memory entries + library docs so you can move lore/memory between World Projects cleanly!).
     - **Clean Readable Script / Chronicle (`.md` / `.txt`)** for sharing stories or discussions.
   - **Import Formats (From Other Places):**
     - **ChatGPT export (`conversations.json`)** — lets you pick which conversations to import as `chatThreads` or `libraryDocs`!
     - **Claude export (`conversations.json`)** — same selective picker!
     - **Markdown / Obsidian `.md` files (single or multi-file drop)** — parses YAML frontmatter (`tags`, `year`, `category`, `coords`), links matching map entities automatically, and imports straight into Library or Memory!
     - **Raw Pasted Chat / Lore Transcript** — auto-splits `User:` / `Assistant:` turns (or imports as a Library doc) and offers 1-click **"Extract Memory Cards"**!

---

## 7. Phased Implementation Roadmap (Zero Bloat, Incremental Value)

Each phase delivers a complete, tested, usable vertical slice **without ever breaking existing worlds or polluting the core**:

| Phase | Core Engine Modules (Headless, Tested) | Equippable UI Heads & User Payoff |
| :--- | :--- | :--- |
| **Phase 1 — Invariant Core: Registry, Requirements & Grounded Tech Blueprints** | `src/engine/registry.ts` (Open Parameter Registry + `CalcTrace`), `src/engine/requirements.ts` (Universal Predicate Evaluator), upgrade `src/engine/strategy.ts` (Tech Blueprint cards with hard/soft world requirements, proving-site anchoring, custom tech authoring, & loose exploratory world milestones/events). | Upgrade **Powers & Tech Studio** with **Blueprint Inspector**, live green/amber/red world-requirement checklists, **"Create Custom Tech / Doctrine"**, proving-site assignment, and an **Exploratory Progression / Events** strip! |
| **Phase 2 — Open Under-the-Hood Workbench & Wargame Overhaul** | Wire `simulation.ts` to read ALL constants, terrain patch modifiers (`TerrainArtPatch`), custom IF-THEN Rule Cards (`src/engine/rulesEngine.ts`), and selectable Combat Algorithms (Operational / Lanchester / Tabletop CRT / Safe Math Formula Parser) from the Registry + emit full `CalcTrace`. | Overhaul **ScenarioPlayer** (bottom OOB dock, contextual tactical bar, clickable Battle Breakdown with `CalcTrace`, Planning/WEGO orders toggle, round undo/rewind, Scenario Rulepack & Trigger Composer) + equip the **Under-the-Hood Workbench** modal/tab! |
| **Phase 3 — Unified Chat Memory, Library Archive & Import/Export** | Move `chatThreads` & `memoryEntries` (with lifecycle/expiration/pinning & smart top-K retrieval) into `WorldState` + build `src/engine/knowledgeIO.ts` (Markdown/Obsidian/JSON export + ChatGPT/Claude/Markdown/Transcript importer). | Upgrade **MapChatPanel** (Memory Vault drawer, persistent searchable Previous Chats, 1-click Distill to Memory) + upgrade **LibraryStudio** with **Previous Chats**, **Memory Vault (Active / Pinned / Expiring / Archived)**, and **Import / Export Hub**! |
| **Phase 4 — Shell De-Bloating & Modular Head Extraction** | Extract reusable map layer plugins & command dispatch bridges so `App.tsx` and `SituationMapCanvas.tsx` stay slim orchestrators rather than monoliths. | Faster builds, effortless addition of future modes (Diplomacy, Trade, Naval Campaigns, Custom Era Generators) by equipping new Heads onto the same invariant core! |

---

### Open Design Decisions for Your Feedback
Before we start building Phase 1, let me know your preferences on these three design choices:
1. **Requirement Strictness Default:** Should Tech & Build world requirements default to **Hybrid** (*physical gates like needing a coastal port are hard; economic/readiness factors are soft speed multipliers*) with a 1-click **"Author Free-Unlock"** toggle, or **Strict Simulation** by default?
2. **Wargame Combat Formula Default:** Would you like to keep the current **Operational Ratio** as default with **Lanchester Square**, **Tabletop CRT (Odds Table with retreats)**, and **Custom Formula** available as 1-click rulepack presets inside the Under-the-Hood Workbench?
3. **Build Order:** Should we start immediately with **Phase 1 (Open Registry + Grounded Tech Blueprints & Requirements)**, or would you prefer to tackle **Phase 3 (Chat Memory + Library Archive + Import/Export)** or **Phase 2 (Wargame Overhaul + Under-the-Hood Workbench)** first (or run Phases 1 + 3 in parallel)?
