# Map sketchbook: improvements and ideas

22\. des. 2026 · @Elara

A loose sketchbook. Nothing here has been changed in the app, and nothing here is canon by being written down. App details come from reading its code and from the app assessment, which ran it and tried things out.

## What the map already is

The app is further along than “early” suggests. Its best idea is already in the bones: a world is a stack of ages, each with its own units, borders, industry and powers.

- **Ages and turns.** An age is a full world state. Turns are light layers on top that record moved units, changed strengths and bent fronts.
- **Coupled fronts.** One shared line; push it and one side grows as the other shrinks.
- **Links.** Supplies, commands, defends, produces for, allied with, contested by.
- **Local plans.** Metre-scale drawings of forts, ports and camps, hung on a point on the map.
- **A wargame** that plays on a copy, so a match never touches the world.
- **Review marks.** Canon, unsure, out of place, rework. This is the seed of the map we actually need.

## Improvements to the app

Three of these would change the most: keep the world safe from its own updates, give everything a first and last year, and let one event hold two versions.

### Keep the world safe from itself

- **The Year 124 page can be overwritten.** It carries a small marker, `[y124-bible-v3]`, in its Campaign & Weather Notes. If that text is cleared, or the app ships a newer version of 124, the next load swaps the whole page for the built-in one. A new version could arrive as its own page beside the old one instead.
- **Deleted things come back.** Remove a built-in timeline event, or that Year 124 page, and it returns on the next load. The app could remember what was thrown away.
- **Sketches arrive as canon.** Nearly every built-in item is stamped “canon”, even the seals the map itself calls “suspected”. “Sketch” could be the default, with canon as a mark that only you give.
- **Snapshots stop at 15.** The oldest drops off quietly. A few could be locked.

* **One click removes an age.** There is no “are you sure”, and undo is gone after a reload.

### Let time flow

- **First year, last year.** Give every fort, road, unit and border a span. Then the ages become stops on one slider, and you can drag from 107 to 142 and watch the desert fill in.
- **Turns where things are born and lost.** A turn can move a unit, but cannot raise one, sink one or found a depot.
- **Growth that differs by place.** One rate, 0.9% a year, covers every city, which gives about 1.18× from 124 to 142. A core with four children to a family runs nearer 1.6×. The powers table does not grow at all: a new age copies the old numbers.
- **Ghosts.** Lay one age faintly over another, so the 124 line shows under the 142 one.
- **Story scenes in their own year.** Scenes from 107 and 110 currently sit on the Year 124 map beside the present day.

* **Land shading per age.** The Year 124 territory colours and commentary labels show in every age, so 142 still wears 124’s borders underneath. Each age should own its shading.

- **Towns that change hands.** Because turns only move things, a town cannot fall on the turn it falls, and an arrow cannot appear when the attack begins.
- **An age that opens its own way.** The first view hides roads, borders, zones and stories, so a new age looks half empty. Each age could remember which layers and which corner of the map to open on.
- **A timeline that opens at now.** It starts at Year 0, far from the age you are in.

### Let two truths stand

An event today has one year and one text. It could hold several versions, each with its year, its place and the source it came from, and none marked as the right one. On the map they appear as twin outlines joined by a thin thread.

Two good first cases:

- **Blue-X.** The app puts it at 24.5°N, 9.6°E and has it breached in 108. The September board moved it to the Tassili near Illizi and dated the breach to 110.
- **Oran.** One telling lands there in 129. Another takes it around 141 to 143.

* **Green Node, Ern, Gary’s Bar and Fort Gardel.** Each has one place or year in the app and another in the September notes. They could all go in as twins on day one.

### Give the map more ground

*Diagram: The road to the southern sea runs off the bottom of the map (map extent · fine ground, edge, and the southern road (route is a sketch))*

+ What the app can draw today, against where Year 142 is going
+ Cherkasy · Tamanrasset · Agadez · Kano · Perekop
  + Oran · fine ground: relief, rivers, coast
+ the sea, about 400 km past the edge
+ map edge, 10°N
+ East
+ Rivers stop at 48°N, so
+ the Dnieper is missing
+ right at Cherkasy.
+ Gulf
+ On the map, but only
+ as rough coast.
+ South
+ The Hoggar and the Aïr
+ have no relief, and the
+ road has no end.

The app holds Europe, the Mediterranean and the Sahara down to 10°N. The rich detail is a smaller box, and the finest coast covers only the Aegean and Thrace.

### Make the wargame feel the ground

- **Water should stop an army.** In a test match an infantry unit walked 71 km out to sea and the carrier fleet sailed 190 km inland. Only distance limits a move.
- **Use the terrain card.** The app already works out slope, chokepoints and a defence bonus for real ground. Matches never read it.
- **Fuel beside supply.** Units are supplied or not. A tank force that counts litres would play like the eastern war.
- **More kinds of counter.** There are nine. Engineers, recon, fuel columns, recovery and rescue are missing.
- **A mark for who owns it.** Navy, army, dynasty, Rangers, Brotherhood, company guards. Hide one and see what is left holding a region.

* **Allies who stay allies.** The computer’s Compact attacks the Greeks, and in one match its fleet took Alexandroupoli from them. A small table of who is with whom would fix it, with room for the sour, half-trusting kind of alliance Greece really is.
* **Strength as a number.** The app reads strength out of the label, so “45 fast hulls” becomes 45 thousand. A separate number and unit (men, hulls, tanks) would make the totals mean something.

### Smaller things

- **The co-pilot sees through a keyhole.** It gets the first 14 units, the first 8 powers and the few things nearest your click. It could get what is on screen.
- **Bring the older board home.** The September situation map had a 45-entry timeline, an institution filter and a southern circuit layer. Most of that timeline has not made the crossing.
- **Side views for local plans.** Plans look straight down. Some places only make sense cut open.

* **A clean install.** The plain install command fails on a version clash and needs `--legacy-peer-deps`. One line in the project’s package file would settle it.
* **Checks on import.** A unit with no position is accepted without a word. A short list of what looked odd would help.

- **Town sizes are upside down.** Towns with no size set get a default by label rank. Polski Gradets comes out at 680 thousand and İstanbul at 54 thousand.
- **Room to breathe around Thrace.** Labels, counters and group boxes pile up there. They could fold into one badge per formation until you lean in.
- **One place, one marker.** Green Node, the Vault and Blue-X each appear three or more times on the same spot. One marker could carry all its roles.
- **Notes on places.** 741 of 853 places and sites have none, which leaves a lot of doors to open.

* **Colours for new powers.** The Host, Hungary, Vienna–Linz and the rebels have none, and any side the app does not know is drawn in Compact purple. Sides could become data, each with a name, a colour and its friends, which also fixes the allies in the wargame.
* **Fronts that keep their shape.** When a front line moves far, its rear edge stays put and the shading can cross itself.
* **Doubt on powers and regions.** Neither has a review mark, so an estimate looks like a fact.
* **Short names on the age bar.** Seven ages already crowd it. The year alone could do, with the full name on hover.

## Ask the map

Elara’s idea: type “ask” in the Verd-Bar, say “flow of oil in year 142”, and the oil lights up and moves.

Every question becomes the same small recipe: **what, who, where, when, and how to show it**. The map dims, the matching things light up, and one line under the bar says what you are seeing. Esc puts it all back.

| You type | What lights up | Ready today? |
| --- | --- | --- |
| ask oil in 124 | Crude and refined routes flowing from field to port, faster where the cadence is higher | Yes, the lines exist and many carry a cadence. The 134, 138, 142 and 155 pages have oil lines too |
| ask what feeds Thrace | Every supply chain that ends there, link by link | Yes, from the supply links |
| ask cut Taranto | The same picture with one place gone, and whatever goes dark behind it | Mostly, from the same links |
| ask what changed 124 to 142 | New things bright, lost things as ghosts | Both pages exist now, the comparing does not |
| ask who can reach Oran in two days | A glow spreading at rail, road and sea speed | Speeds exist, reach does not |
| ask where the sources disagree | Twins, joined by a thread | Needs events that hold two versions |
| ask scrip, grain, arms, water | The same movement in another colour | Grain and arms yes, scrip and water need data |

Three habits keep it honest:

- **It only looks.** A question can never change the world.
- **It says what it lacks.** “No page for 131. Showing 124” is better than a pretty guess.
- **The AI only translates.** It turns loose words into the recipe. The answer always comes from the map’s own data, so common questions work with no AI at all.

A good question can be saved by name, and a string of saved questions is a guided tour.

## Growing without the spaghetti

The core knows four things: **things, links, time and sources**. Everything else reads from it.

| Ring | What lives there | Rule |
| --- | --- | --- |
| Core | Things, links, years, sources, the ask recipe | Changes rarely, and knows nothing about the rings outside |
| Looks | Map styles, flows, glows, ghosts | Draw what they are handed, store nothing |
| Rooms | Local plans, wargame, timeline, Earth Scout | Can be removed whole without the map noticing |

Before anything new is built, it goes down this ladder and stops at the first step that fits:

1. Is it only new data? Add rows, no code.
2. Is it a question? Save a recipe, no code.
3. Is it a new way to draw? Add one look, in one file.
4. Is it a whole activity? It earns a room.
5. Does the core have to change? Then it should serve at least three ideas already in this book.

Most of this sketchbook lands on the first three steps. The fuel map, the Gorica Herald’s map and “follow one thing” stop being features and become saved questions with a look.

### First tidying, before growing

- **Split the map file.** One file of 4,243 lines draws everything and handles every click. Each layer could be its own small file that signs itself in on one list.
- **One door for commands.** Typed commands, buttons and the AI could all go through the command system that already exists.
- **A few standing checks.** The app’s source has no tests. Ten saved questions with known answers would catch most breakage.
- **One in, one folded.** When a panel arrives, an older one becomes a saved question or goes.

## The map as the whole world

Elara’s goal: hand only the map to a new session or another LLM, and it can carry on with the stories, the tech and the geopolitics.

The places are nearly there. What is missing is everything that has no coordinates, and a version of the file small enough to read.

### Say each thing once

Today’s world file, with all seven ages, is about 400,000 tokens. Most of that is repetition, because every age is a full copy. The same units, places, lines and zones, each written once with their notes, come to roughly 22,000 tokens (both are estimates from character counts). So the world can fit in one read, with room for what is missing.

This is the “first year, last year” idea again. One entry with a span replaces seven copies.

### A home for what has no place

The core stays the same four things. One rule loosens: **a thing may have no location**. People, tech, doctrine, institutions and customs then become ordinary entries that can link to places, years and each other.

| Shelf | What goes there | On the map itself, before the guide |
| --- | --- | --- |
| People | Lodi, Varg, Elak, and who they answer to | Varg and Lodi were missing from 124; Lodi now has an entry in 110 |
| Tech and industry | Type 9, muleguns, solenoid chips, who builds what | Scattered through place notes |
| Doctrine and institutions | Rangers, Brotherhood, recovery, the rescue branch | Mostly missing |
| Money and daily life | Scrip, purses, ration cylinders, marriage, food | One scrip-trust number |
| How the world behaves | Security is a gradient, the strange stays implied | Missing |
| Open threads | Hooks left hanging, with where and when | Missing |

### Every entry says where it came from

Canon or not is too blunt for this world. Three marks would do: **Elara’s words**, **from the project files**, **Claude’s idea**. Voice riffs stay out of the file. An entry can hold several versions side by side, none marked as the right one.

```
Perekop, the wall
when    142
where   the isthmus into Crimea
what    The 23rd took the old wall and held it against a larger Host push
        than intel expected. 13 tanks down, 23 injured, 11 dead.   [Elara]
size    The push was perhaps 150 to 250 tanks.                     [Claude]
links   23rd Heavy · the Seconds · the Host · Kherson crossing
open    One shared memorial wall, or two
```

### Three sizes of hand-over

| Packet | What is in it | Target size |
| --- | --- | --- |
| The door | How to read the world, its tone, who holds what, where we are, what is open | 2 pages |
| One slice | The door, plus a year, a region or a theme with everything it links to | About 15,000 tokens |
| The whole world | Everything, each thing once | Under 100,000 tokens |

A slice is just a saved question from “Ask the map”, written as text instead of light. One feature does both jobs.

**The door page** matters most. It carries the way of working too: expand rather than interrogate, treat files as sketches, let contradictions stand, keep the strange implied, start from what is happening now.

### The way back in

The app already has a tray where an AI’s proposals wait to be accepted, but the AI can only suggest a unit, a place or a line. It could take any kind of entry. A new session explores, hands back a short list of new entries marked as its own idea, and Elara keeps the ones she likes. The world grows from conversations, and nothing slips in unseen.

### The cold start test

Give a fresh session only the packet and ten questions, such as:

- Who holds Oran in 142, and what worries them?
- What does a gunner in the 23rd earn, and what happens to it if he dies?
- Why does a Sahel ruler accept paper money?
- Where do two tellings of Blue-X differ?
- What would feel wrong in a scene set here?

Whatever it gets wrong or invents is the list of entries to write next. That keeps the filling-in guided by need, and it shows plainly when the map has become enough.

### The first version exists

The newest world file opens with a written world guide: how to read it, power, money, tech, forces, daily life, neighbours, and the disagreements side by side. A plain-text reader copy sits beside it at about 21,000 tokens, small enough to hand to most models today.

It also shows where the app gets in the way:

- **The guide has no page.** It lives in the notes box of a first age called “READ FIRST”, tucked away in Settings. It wants to be the front door.
- **The world’s own description never shows.** It is saved and exported, but no screen displays it.
- **The reader copy is made by hand.** A script wrote it from the map. “Export for a reader” would keep the two in step.
- **Old and new look alike.** Things carried over from 124 look the same as things placed for 142. With spans of years, that difference shows by itself.

### What this adds to the app

Three changes to the core: a thing may have no location, a thing has a span of years, and a thing carries its sources and versions. One new look, which is text. Everything else is data.

## Gauge: the small engine under the big map

Gauge is Elara’s side project, a one-page base builder made to find a light, unchanging core for a strategy game. It fits the map in two ways: as a room where scenes are played, and as the pattern the map’s own code could follow.

### What it already proves

Its rules were lifted out and run on their own, with no browser and no graphics:

- **The core stands alone.** Nothing in it touches the screen.
- **It repeats exactly.** The same seed and the same orders gave the same world, down to the last character.
- **It is light.** About 21,000 steps with some 30 buildings placed took 0.6 seconds. A small base saves to about 20 KB.
- **Cutting works.** Remove a relay and the extractor behind it goes dark for lack of power.
- **Moving nearly works.** Changing a relay’s position by hand made its field follow. There is no order for it yet.

### The pattern worth stealing

Gauge has four parts: definitions as data, a core of rules, one door where orders go in and events come out, and a head that only draws. It already has two heads on one core, the isometric view and a text view.

That is “Growing without the spaghetti”, already built small. The text view matters most: a session that reads text and sends orders could **play a scenario**, not only read about one.

### As a room on the map

1. Click a place and choose a year. The map hands down terrain, supply, season and who is there.
2. Play the scene in Gauge.
3. Gauge hands back what happened as a proposal. The world changes only if Elara keeps it.

Because it repeats exactly, a whole battle can be kept as a seed and a list of orders. Several endings of one night can sit side by side, like any other disagreement in this world.

**Scale is free.** The board is 52 cells across. At 20 metres a cell it is a camp. At 2 km a cell it is about 100 km, enough for a whole supply corridor.

### First slice: the road behind Perekop

The 23rd is at the wall. The Seconds have to keep the road open until the main force arrives.

| In Gauge now | On the corridor |
| --- | --- |
| Command core | The Dnieper crossing, where fuel arrives |
| Relay pylon | A junction post with a Seconds squadron |
| Territory field | Road that is held |
| Power field | Reach of fuel and radio |
| Heat field | Pressure from the Host brigade |
| Ore on the links | Fuel, flowing outward to the wall |

If one step is ten minutes, a 72-hour hold is 432 steps, about a minute and a half at normal speed. You lose when the wall runs dry, and the score is what it cost to keep it wet.

### What stands in the way

- **No enemy, no damage, no orders to move.** Buildings have hit points, but nothing takes them away.
- **Supply runs the wrong way.** Everything flows inward to one core, and factories draw from a shared pool. A front needs fuel going outward and running out locally.
- **Some names are baked in.** The rules mention the command core, ore, alloy and heat directly. Turning those into data is what would make the core truly unchanging.
- **Switched off still counts.** A paused building keeps projecting its field, so a knocked-out post would still hold the road.
- **Reach and links disagree.** The core lets you build a little farther out than it can connect, so a relay can stand in friendly ground and still be cut off. That is a bug in a factory and a very good rule in a war.

### Where it does not fit

- **Not as the map itself.** The map is about knowing, across years. Gauge is about one place, minute by minute.
- **Not beside a second wargame forever.** The map’s wargame ignores sea, terrain and alliances. If Gauge plays one slice well, it could take over that job, and one engine goes away.

## A chat inside the map

Mark a spot, set a year, and talk. The chat already knows the world and that ground, and it remembers what was said.

Half of it exists. In the uploaded copy, the Verd-Bar already sends the marked point to an AI on the server. But each question starts from nothing, replies are held to 2 to 4 sentences, and every reply must end with follow-up prompts. It gets the names of the six nearest things without their notes, and it never sees the world guide.

### What travels with a mark

- **The world guide**, whole, as standing knowledge. About 15,000 tokens.
- **The ground:** everything within 250 km, with its notes. Around Perekop the 142 page has 17 places and units and 5 lines, only about 500 tokens. The notes on the map have plenty of room to grow.
- **The time:** events from ten years before to five years after.
- **The conversation so far.**

A “What it sees” link shows the exact text the chat was given. When an answer is odd, the missing piece shows up there, and that is also the list of what to write on the map next.

### Starting in a year with no page

144 has no page. The chat takes the last page before it, 142, at its final turn, and adds the dated events since. Then it says in one line where it is starting from.

That line matters because the second eastern war has two versions. In one, Perekop fell in 142 and 144 is two years into a held line. In the other, the war starts in 144. The same question about Crimea becomes two different situations, so the chat names the one it builds on and what changes under the other.

A talk set in 144 never writes into the 142 page. If it grows enough, it is the first draft of a 144 page.

### How it talks

It follows the way of working already written in the guide: no questions back, no menu of choices at the end, both sides played honestly, and its own ideas named as its own. The follow-up buttons stay out of this panel.

### Its own API

The provider, key and model are three settings on the server, so Gemini, Claude or another can sit behind the same panel. The key never reaches the browser or an exported world. If the app is ever opened to the public, a passcode keeps strangers from spending it.

### Keeping a good talk

Talks live beside the world, each pinned to its spot and year. “Keep this” turns one reply into proposals in the tray that already exists, marked unsure. Two talks on the same spot can go different ways, and both pins stay.

### Where it sits

It is a room on the ladder: one panel, one file that gathers the context, one server route. That gathering file is the same “slice” that “ask” and the hand-over need, so building the chat builds the first piece of both.

The brief to paste into Gemini is in the project files as map-studio/map-chat-brief.md.

## Ideas from the world itself

The Compact runs on things ordinary maps leave out: trust, fuel, reach, stories. Each could be a way of looking at the same ground.

### New ways to look

- **Hours until the answer comes.** Security is a gradient, never a line. Touch a Compact citizen anywhere and the answer arrives; distance only changes the travel time. The app already has speeds for columns, rail, convoys and aircraft, so it could shade the world by how long the wrath takes.
- **Where scrip is believed.** Bright where a beer costs a scrip, dimmer where chiefs still want gold, dark where it is refused. Mark each place false coin turns up and Spain’s payment network slowly draws itself.
- **The fuel map.** Pipelines, tank farms, bowser roads, and how far a heavy regiment gets before it runs dry. In 142 the last 100 to 200 km is where offensives are decided.
- **Water and wells.** In the south this is the real political map. Wells, foggaras and drop fields first, borders last.
- **What people say happened.** The Agadez raid grows with every telling. A layer of rumour could spread out from the airhead, year by year, and stop matching the truth somewhere around the third market town.
- **Where the money and the men go.** Rail, settlers, war cohorts and purses flowing outward, with crude and gold flowing back.

### Maps that exist inside the world

The same ground, printed by different hands. Each one leaves something out, and what is missing tells you who made it.

- **The trade-office claims map, 70s and 80s.** Grey for closed, coloured for claimed, white for open, corrected by hand from the radio.
- **The Gorica Herald map.** Large and confident in the west, almost empty in the east and south.
- **The Ranger sheet.** Wells that went bad, roads that bend for no reason, places with a date and no explanation. The app labels those places outright today. This sheet would only show the bend in the road.
- **The Spanish staff map.** Compact depots as Madrid believes them to be, half of them wrong.
- **The regiment’s map.** Bridges by the weight they carry.

### Places that deserve a close-up

| Place | Year | What the plan would show |
| --- | --- | --- |
| The Square | 142 | A cutaway: gallery over the dune, citadel in the rock, tunnel road running north |
| The rebel belt west of Oran | 142 | Strongpoints, ditch and mined wadi mouths, with howitzer pads across from them |
| A Sahel city | 142 | Three layers: living mud-brick core, dead concrete ring, small lit Compact quarter |
| The wall at Perekop | 142 | Ditch, hull-down tanks, and the corridor road behind them |
| The 23rd’s park | 142 | Sidings, workshop halls, range, fuel farm, chapel |
| The southern ridge camp | open | The one we built in Roblox, drawn from the same layout |

### Scenarios waiting to be played

- **The Perekop dash.** Take the wall, hold 72 hours, keep one road open.
- **The convoy to Oran.** Four guns to a ship, mines off Cap Falcon.
- **One night at Agadez.** A raid at the very end of its fuel, where the way home is the hard part.

### Years that want their own page

The app ships with two pages, both spring 124. A separate world file now adds 110, 134, 138, 142 and 155.

| Year | Why it earns a page |
| --- | --- |
| 0 | One valley, 3,000 people, and the rest of the map dark |
| 70s to 80s | The land rush: railways, new towns, ghost towns |
| 107 to 110 | Tripoli, the door, and what came after |
| 138 | The line at Cherkasy, with no peace signed |
| 142 | Placed: the coast and the wall |
| 156 | Elak and the Moot |
| Deep time | The same coast with the names worn down |

## Loose threads and wild ideas

- **History as a braid.** The older board already forked: from May 124 it carried five futures called Strait, Deal, Break, Long Spring and Two Weeks. Ages could branch the same way, split, run side by side, and sometimes meet again at 156.
- **Names that wear down.** A town carries its name from age to age and loses a syllable each time. By deep time you read the map by its coastline.
- **Follow one thing.** Pick the tonne of gold, a brass ration cylinder or a forged certificate, and the map draws only its journey.
- **The night map.** Turn off everything except electric light. The Core blazes, the Sahel has one lit office per city, and some places are darker than they should be.
- **A radio dial.** Drag across the map and hear who is talking there: convoy nets, the Brotherhood’s evening ledger batch, a Spanish station, long stretches of hiss.
- **Stand here.** Click a point and get one paragraph at eye level: the season, the hour, the smell of the place, who walks past.
- **The edge as a place.** Where the ground runs out, the map could fade to hand-drawn lines and travellers’ notes instead of stopping at a clean border.
- **Repeat or don’t exist.** Hold a shape, such as a siege, a road or a ring of forts, and ask the map where else it occurs, in any age. The Compact’s own signature might show up somewhere it shouldn’t, which is how a good analyst in Tolmin gets promoted or disappears.
