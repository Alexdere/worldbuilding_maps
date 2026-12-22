# Thrace Situation Studio: assessment

*Tested 22 December 2026 in Chrome on the untouched app, in a separate copy. Nothing in the app was changed.*

**In short:** the app is a strong base. Ages, editing, local plans, export and import all work, with no crashes in anything tried. Three things matter before serious work goes into it: some edits are silently undone on reload, the Year 124 territory shading and labels show in every age, and the seed content comes from an older state of the board, so several fixes made in late September are missing.

## 1. Running it, and how ages and world files work

### Run it

```
unzip thrace-year-124-situation-studio.zip -d app && cd app
npm install --legacy-peer-deps     # plain `npm install` FAILS (see below)
npm run dev                        # http://localhost:3000
```

- Plain `npm install` stops with ERESOLVE: package.json pins `esbuild ^0.25`, while the Vite 8 it resolves wants `^0.27 || ^0.28`. `--legacy-peer-deps` gets past it.
- With that flag, the type check and the production build both pass clean.
- No API keys are needed for the map, editing, ages, local plans or import/export. Without `GEMINI_API_KEY` the AI co-pilot is off; without `VITE_GOOGLE_MAPS_API_KEY` Earth Scout is off.

### Where a world lives

World → Ages → Turns. Everything is one `WorldState` JSON object saved in the browser (IndexedDB `atlas_studio_v2_db`, store `worlds`). Nothing is saved on the server, so another browser or a cleared profile starts from the seed again. Types: `src/engine/types.ts`. Seed: `src/data/seedWorld.ts` builds the baseline age from the JSON files, then `src/data/iteration124.ts` layers the "Iteration II" age over it.

`seed.world.json`, beside this file, is the untouched seed exported as a world file (two ages, both spring Year 124: `age-y124-iter2`, the active one, and `age-y124-spring`). It is the easiest base to build on.

### Shape of an age (`AgeEra`)

`id, name, eraLabel, summary, meta{title,turnLabel,year,season,scripTrust,notes}, growth{anchorYear,annualRatePct,baseMultiplier,secondaryMultiplier,secondaryLabel}, turns[], activeTurnIndex, units[], nodes[], lines[], zones[], groups[], edges[], coupledFronts[], powers[], regions[]`

- Coordinates are `[lon, lat]`, longitude first. The base geography is projected from 18°W, 60°N; the app's audit flags anything outside lon -30..70, lat 5..68.
- **Each age is a full copy of its own.** Editing one age never changes another.
- `node.category`: place, base, fort, airfield, industry, oil, depot, site, crossing, mine, story, fourthSeal, housePost, pin.
- `unit.type`: inf, mech, arty, rocket, hq, garrison, marine, air, naval.
- `line.category`: front, axis, supply, border, rail, route, cargo, oilFlow, fourthPack, houseLine, draftLine.
- `zone.category`: tier, agri, zone, legion, fourthZone. Polygons use `pts`; `agri` uses a `center` point.
- Subtypes already in use:
  - depot: fuel, ammo, depot, med, sig
  - industry: chem, arms, iron, cem, yard, grain, salt, wood, bx, coal, sul, oil, pow, fish, cu
  - oil: main, trickle, secure, future, combine, inter
  - site: gun, rk, air, moat, seat, ind, port, oil, neut
  - route: sea, rail, road, roadwip
  - cargo: crude, refined, grain, ammo, arms, ore, general
  - tier zones: full, inner, outer, prot, fiat, war
  - fourthZone: acute, chronic, rumor, dormant
- `reviewStatus` (canon, unsure, out_of_place, rework) plus `reviewNote` is built in and shows as flags on the map. It suits proposed placements: mark them `unsure`.
- `powers` and `regions` are per age. `timeline`, `localPlans`, `catalog` and `scenarios` belong to the whole world, shared by every age. A timeline `anchor` is `[lon, lat, zoom]`.
- Populations are in thousands. `basePop` grows from `anchorYear` by the age's growth rate, so an age for 142 on the seed's 0.9 % rate scales a place by about 1.17. `popOverride` pins an exact number. Power and region figures do **not** scale; write them for the year.

### Making a new age

- **In the app:** the "+" on the age bar, then a source age and a carry mode. `full` copies everything. `persistent` drops all units, keeps every place and only lines, zones, nodes and fronts flagged `persistent`, and drops groups and links. `blank` keeps places only. All three keep powers and regions at the source year's numbers.
- **As a file:** add an age to `ages[]` in `seed.world.json`, set `activeAgeId`, then import it.

### Importing: what the code does

World file dialog → JSON Files & Snapshots → import, with "as new project" ticked by default.

1. A file with a non-empty `ages[]` is loaded as a multi-age world. Without `ages`, it is read as an old single-age file, and any missing part is filled from the seed.
2. Missing age fields get safe defaults. There is no other validation: a unit without coordinates is accepted and drawn in the far north-west corner, and `{"hello":1}` imports as a fresh copy of the seed.
3. On the Mediterranean map (`baseMap.preset: "thrace_med"`), if the file has no age with id `age-y124-iter2`, the seed's Iteration II age is **added back at the front**.
4. If that age is there but its `meta.notes` does not contain the text `y124-bible-v3`, the whole age is **replaced by the seed copy**. Keep the text in that field.
5. Seed timeline events whose ids are missing are added back, as are the seed local plans.

Steps 3 to 5 were confirmed in the running app, for import and for ordinary reloads. An added Year 142 age survived import and reload.

So: keep `age-y124-iter2` and its notes intact, give every new age, node, unit and event a fresh unique id, and import as a new project.

### What every age shares, whatever its data says

These are fixed in the code, so an age file cannot change them:

- **Territory shading** for the Compact, Turkey and Greece around Thrace (`CLOSURE` in `economy.json`, the `control` layer). Year 142 shows Turkey's Year 124 salient.
- **Commentary labels** such as "SPAIN — cold war, growing steel", "ROMANIA — split by agreement", "MOROCCO — Spain's proxy ground".
- The Aegean picket line, and the wider world's capital names.

Until the app changes, a non-124 age reads best with the **control** layer off and its own zones and coupled fronts carrying territory.

## 2. What works

| Area | Result |
| --- | --- |
| Map | Pans and zooms smoothly (about 50 frames a second here, no graphics card). Five map styles and dark mode. |
| Editing | Placing, drawing lines and zones, measuring with travel times, undo and redo all work. Lines and zones finish on double-click or the Finish button; Enter does nothing. |
| Typed commands | "add turkish brigade", "deploy compact corps", "add fort", "new turn", "plan fob" all work without an AI key. Force commands create a whole group with a depot and supply links. |
| Ages and turns | New ages open at once and stay separate. |
| Local plans | The best part of the app. "plan fob" gives a complete metre-scale base with towers, firing arcs, gates and stores, ready to edit. |
| Powers, Regions, spreadsheet | Load and display cleanly. The spreadsheet covers units, regions, powers, sites and lines, with CSV in and out (buttons seen, not exercised). |
| Tour | Ten stops, opens and reads well. |
| Export and import | The exported file holds both ages complete and imports again. |

**Not tested:** Earth Scout and the AI co-pilot (no keys), and place search, terrain readings, map tiles and the real-world area scan (their services are blocked from the test machine). These may work normally.

## 3. What breaks

### Loses work

1. **Editing the campaign notes wipes the main age.** In Settings, change the "Campaign & Weather Notes" of Iteration II so the `[y124-bible-v3]` tag goes, then reload: the whole age returns to the seed. A town added beforehand vanished.
2. **Deleted things come back.** The Iteration II age and a seed timeline event both reappeared after a reload. By the code, the seed local plans and starter scenarios do the same.
3. **An age is removed with one click and no confirmation.** Undo exists, but only until the page is reloaded.
4. Everything lives in one browser. Export a JSON after any real session.

### Gives wrong answers

5. **Town populations are upside down.** Towns with no size set fall back to a default by label rank. Polski Gradets gets 680 thousand, as do Shtit and Kotronia, while İstanbul has 54, Tripoli and Athens 44 and Edirne 18.
6. **Unit strength is misread from its text.** "8,500" counts as 8 thousand, "3 CV · 4 CA · 12 DD" as 3 thousand men, "45 fast hulls" as 45 thousand, and "HQ · 155k theatre" as 155 thousand. Group totals and the wargame both use this. Filling `numericStrength` (in thousands) avoids it.
7. **In the wargame, allies are enemies.** The computer's Compact attacks the Greeks: 3 to 4 attacks on them in each of three simulated matches. In a played match its fleet seized Alexandroupoli from Greece.
8. **The wargame ignores land and sea.** An infantry unit moved 71 km onto open sea, and the carrier fleet 190 km inland. Only distance limits a move.
9. **Terrain does not count in combat.** The terrain card shows a defence bonus that no combat rule reads. With its data services unreachable, the server still answers "Open Lowland Plain", +0.
10. Wargame matches end fast: the simulated ones finished in round 2 or 3.

### Rough edges

- Plain `npm install` fails (section 1).
- The old map's edge shows as a hard rectangle across France, the Black Sea and the Sahara. Coast and river detail drops outside it.
- Around Thrace, labels, counters and group boxes pile up until they are hard to read. Supply and command tags cover the lines they describe.
- The timeline is to scale, so its nine events leave long empty stretches; the opening view shows only Year 0.
- On a phone-sized screen the top bar runs off the right edge. The map still draws.

## 4. The map content

The active age holds 75 units, 853 places and sites, 125 lines, 61 zones, 3 movable fronts, 5 formations, 20 links, 15 powers and 15 regions. The world has 9 timeline events and 2 local plans.

**Rich:** the Thrace front, the Aegean, the Adriatic core, Italy's industry and rail, the Balkans' supply lines, and trade routes.

**Everything looks confirmed.** 1,101 of 1,114 units, sites, lines and zones are marked canon, including things the world overview itself lists as proposals. Only 13 are flagged unsure. 741 of the 853 places and sites have no note.

### Differs from the later board notes (late September)

The app appears to be seeded from an earlier board. Both versions are listed; neither is marked as the right one.

| Item | On this map | In the board notes |
| --- | --- | --- |
| Guarantee line | Drawn as "garrisoned, flagged, answered" | Retired: security is a gradient. Tunisian "guarantee" names kept for the Tunis deal |
| Green Node | 8.80 E, 24.20 N | 9.30 E, 26.10 N, east of Illizi |
| Blue-X | 9.60 E, 24.50 N; breached 108 | 8.75 E, 25.90 N; breached 110 |
| Vault story | Year 109 | Year 110 |
| Fort Gardel | Planted in 107 (timeline) | After the creature war, about 110 |
| Ern | 9.85 E, 29.45 N, near Derj | 9.90 E, 27.30 N, with a Ranger cordon |
| Gary's Bar | 11.20 E, 26.80 N | 11.25 E, 28.20 N |
| Counters | 75 | 179 |
| Timeline | 9 events | 45 events, Year 40 to 156 |

### Odd inside its own data

- The dynasty's forces at Ghat are coloured neutral, and DISA's listening post is linked to them as "contested". DISA is the dynasty's own intelligence arm.
- A Year 125 scene (Loren at the Encalladora) sits in the spring 124 age.
- Green Node, the Vault and Blue-X each appear three or more times on one spot, as place, base, site, story or seal.

### Thin or missing

- **Year 124:** Glaven, Matochina, the golden city and the other inland boom towns, Djanet, the Greek works of 120, any Turkish or Greek air unit, and a counter at the Volos hydrogen-ram site (the site itself is there).
- **The east:** Odessa, Kherson and Kyiv are bare dots. Nothing at Uman, Cherkasy or Perekop, and no eastern Host as a power, only "The Steppe".
- **The west:** Oran is a bare dot, Nador is missing, and Morocco is one proxy force and one route.
- **Romania and the north:** no Brașov, Onești, Timișoara or Deva; Prague is only a background label.
- **The far south:** nothing at Kano or on a road to the Niger; Agadez is one trading post. The Square is absent, as expected for 124.
- **Arabia:** Tabuk and Yanbu are there; Medina, Unaizah, Jubail and the Gulf road are not.
- **People:** no Varg or Lodi anywhere on the map.

For Year 142, the biggest gaps are the eastern front, the Oran coast and the southern line with its road to the Niger. All three are nearly blank today.
