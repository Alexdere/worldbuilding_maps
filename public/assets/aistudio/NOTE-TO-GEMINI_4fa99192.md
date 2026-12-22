# Note to Gemini in AI Studio

You are looking at a package made for Elara, who built the Thrace Situation Studio with you. While you worked on the app, Claude worked beside it on the world: new ages, a timeline, research, and a review of the app. Nothing in the app's code was changed. This note tells you what is here and how to use it safely.

## The short version

1. The world lives in `01-world/the-compact.world.json`. The app can already import it.
2. The copy of the app in this package is the one Elara uploaded on 22 December. **Your live version is newer. Do not replace it with this one.**
3. Read `01-world/the-compact-reader.md` to learn the world. It is about 90 KB of plain text. The world file is 1.5 MB, mostly repeated background, so read it with code and not as text.
4. Things missing between ages: the cause is found and explained below.
5. The sketchbook holds ideas. It is not a list of approved work.

## Check which ages you already have

You have already added ages to the app. There was an earlier file with the same years, and it has been replaced. If your version has no age with the id `age-guide`, it probably came from the earlier file. This is what the current one holds:

| Age id | Units | Nodes | Lines | Zones | Turns |
|---|---|---|---|---|---|
| `age-guide` (READ FIRST, the world guide) | 0 | 28 | 0 | 0 | 0 |
| `age-y110` | 6 | 466 | 9 | 27 | 2 |
| `age-y124-iter2` | 75 | 853 | 125 | 61 | 0 |
| `age-y124-spring` | 28 | 829 | 113 | 60 | 0 |
| `age-y134` | 4 | 801 | 86 | 47 | 0 |
| `age-y138` | 9 | 805 | 87 | 47 | 2 |
| `age-y142` (opens first) | 24 | 826 | 97 | 49 | 4 |
| `age-y155` | 4 | 809 | 86 | 48 | 0 |

It also has 53 timeline events and 6 scenarios, two of them in Year 142.

If you replace the ages you added, keep anything Elara has placed or edited since. Export her current world to JSON first, because everything is stored in one browser.

## Things missing between ages

**What happens.** Each age is a full, separate copy. Nothing in the data says that a thing in one age is the same thing in another, except a matching `id`.

**The old background is steady.** From 134 to 155, the ages share 790 nodes, 81 lines and 44 zones under the same ids.

**The newly placed things are where it breaks, and that part is in our data:**

- **New ids each year.** Uman is `y138-uman` in 138 and `y142-uman` in 142. To the app they are two unrelated towns.
- **Placed in one year, absent in the next.** The Square stands in 134, 142 and 155 and is missing in 138. Lviv, Uman and Cherkasy are gone in 155. The new shipyards and the Oran bases exist only in 142.
- **Falling back.** The Syracuse bastion grows in 142 and returns to its Year 124 size in 155, because 155 was built from the Year 124 background.
- **No `persistent` flag on any new item.** In the uploaded app, a new age made with the recommended "Persistent Landmarks" option carries only flagged items and towns. Made from 142, it would lose 29 of the 35 new nodes, all 16 new lines and all 5 new zones.

**Some differences are intended.** The Thrace war of 124 (its front, supply lines, minefields and story markers) was taken out of the later years. Year 110 keeps the towns and only a little else. Units are placed fresh for each year. Do not fill these back in.

`05-continuity/continuity.md` lists 42 things age by age, and `continuity.json` is the same list for code.

**The smallest repair is data only, with no new code:**

1. Give the same thing the same id in every age. The background already works this way. When an id changes, change it everywhere that age uses it: groups, edges, turns (`unitPositions`, `unitStrengths`, `linePts`, `coupledFrontArcs`) and any scenario that lists it.
2. Set `persistent: true` on things that last, such as towns, forts, yards, roads and rivers.
3. Where something is absent in a later year, add it as `reviewStatus: "unsure"` with a note saying it was carried over. The list marks gaps. It does not prove that the thing survived, since a war or a treaty may have ended it.

A larger answer is in the sketchbook: one entry with a first and last year instead of a copy per age. That changes the core of the app, so it is Elara's decision.

## Traps in the uploaded app

These were found by running it on 22 December. Your version may have fixed some. Details are in `03-map-app/assessment.md`.

- **Keep the tag `y124-bible-v3`** in the notes of `age-y124-iter2`, and keep that age's id. If the tag goes, the app replaces the whole age with its built-in copy on the next load. If the age is missing, it is added back at the front.
- **Deleted things return.** Built-in timeline events and plans are put back on load.
- **Every age wears 124's territory colours.** The control shading and labels such as "SPAIN — cold war" are fixed in code (`CLOSURE` in `economy.json`). Switch the control layer off when viewing other years.
- **Fill in `numericStrength`** (in thousands) on units. Otherwise the app reads numbers out of the label, and "45 fast hulls" becomes 45 thousand men.
- **No colours for the Host, Hungary, Vienna–Linz or the rebels.** The new ages use `plan` for the Host and `other` for the rest.
- **Coordinates are `[longitude, latitude]`.** Import accepts a unit with no position and draws it in the far north-west.
- **`npm install` needs `--legacy-peer-deps`** outside AI Studio.

## Rules of this world

- **Nothing is locked.** It is a working sketch and Elara decides what is canon.
- **Two versions can both stand.** There are 44 numbered disagreements. Keep them side by side and never pick a winner.
- **Say who an item comes from.** Notes on new items begin with "From Elara", "Claude's placement" or "Two versions". Mark your own additions "Gemini's placement", with `reviewStatus: "unsure"` and `reviewBy: "co-author"`.
- **In the two 124 ages, "canon" is only the app's default stamp.** It does not mean Elara confirmed it.
- **Background in later ages is copied from 124.** An item there without one of those notes is not a fact about that year.
- **Keep the supernatural implied.** She decides when it surfaces.
- **She writes in quick shorthand.** Work out what she means and build on it. She does not want to be asked questions or offered a menu at the end.

Section 2 of the world guide says more about working with her.

## What Elara has said she wants from the app

- The map should come close to being the canon: shown to a new session or model on its own, it should be enough to carry on with the stories, the technology and the geopolitics.
- An "ask" command in the Verd-Bar. Her example is "show flow of oil in year x", and it lights up and moves.
- The app should stay condensed as it grows: a clean core, no spaghetti code.

Everything else in `03-map-app/map-sketchbook-ideas.md` is Claude's idea and waits for her word. Gauge, in `04-gauge/`, is her own side project. How it might connect to the map is also only an idea.

## A good order for the review

1. Export her current world.
2. Compare your ages with the table above.
3. Import `the-compact.world.json` as a new project and look at Year 142.
4. Repair the missing things in the data, using the continuity list.
5. Check the traps against your version.
6. Tell her what you changed and what you left alone.
