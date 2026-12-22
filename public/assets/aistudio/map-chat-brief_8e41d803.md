# Build brief: a chat inside the map

Paste this whole file to Gemini in AI Studio. It is written against an older copy of the app, so where a file or name differs, keep the current app's way and follow the intent.

## What it is

A chat panel in the map app. Elara marks a spot, sets a year, and talks about what is there. The chat already knows the world and that spot, and it remembers the conversation.

Example first message: "ok lets start in this area in 144, would it be hard here if Turkey supplies the Host through Crimea, and what could the Compact realistically do"

## Keep it small

- One new panel component, one new engine file that builds the context (pure functions, no React), and one new server route, `/api/chat`.
- Reuse the existing map anchor (`mapAnchor`) as the mark, and the existing proposal tray for saving.
- Leave `/api/kernel` and the Verd-Bar working as they are.
- Do not touch ages, seed data or existing entries. Do not add chat code to the big map canvas file.

## The mark

"Talk here" in the map's point menu opens the panel with a chip: place name, year, radius (default 250 km, adjustable). Clicking the map again while the panel is open moves the mark. The next message uses the new mark and the conversation continues.

## What each request carries

Build it in this order:

1. **House rules** (below), as the system instruction.
2. **The world guide.** The full `meta.notes` of the age with id `age-guide`, if that age exists. It is about 59,000 characters. Send it whole, in the same position every time, so provider caching can work.
3. **The year** (next section).
4. **The place.** Every unit, node, line, front and zone within the radius, nearest first, with its full notes, side, review status and distance. Test lines and zones by their nearest point, not by their first point. Leave out empty fields. If it passes about 6,000 tokens, drop the farthest entries first and say how many were dropped.
5. **Time.** Timeline events from 10 years before to 5 years after the chosen year.
6. **The conversation so far.** Keep the last 20 messages whole. When it grows longer, replace the older ones with a short summary.

A "What it sees" link in the panel shows this text exactly as sent.

## A year that has no page

- Use the latest age whose year is at or before the chosen year. For 144 that is 142.
- Never pick `age-guide` as a year. It carries the year 142 but it is only the guide.
- If the age has turns, start from its last turn: apply that turn's positions, strengths, lines and front arcs over the age, and include its notes.
- Tell the model the page's year, the chosen year, and that everything between them comes only from the timeline or is its own idea.
- If two ages share a year, use the active one if it matches, otherwise the first, and name it on the chip.
- If the year is before the first page, use the first page and say so on the chip.

## House rules for the system instruction

> You are exploring a world with its creator, Elara, who decides what is true. The world guide and the map entries are your ground.
> Elara writes in quick shorthand. Work out what is meant and build on it.
> Never ask questions and never end by offering choices. End on content.
> Answer what was asked, as long as it needs. Plain, warm, dense sentences.
> Play every side honestly, with real distances, supply, weather and cost.
> Where the guide lists versions that disagree, say in one line which one you are building on and what changes under the other. Never call one right.
> Look for what already exists before inventing. Say plainly when something is your own idea.
> Entries marked "unsure" are placements or open points, not settled facts.
> The supernatural stays implied. No story chapters unless a scene is asked for.
> If the chosen year has no page of its own, open with one line saying where you are starting from.

Do not add suggested follow-up buttons to this panel.

## The separate API

- Server settings: `CHAT_PROVIDER`, `CHAT_API_KEY`, `CHAT_MODEL`. In AI Studio they go in the Secrets panel. If they are empty, fall back to `GEMINI_API_KEY` and the model the app already uses.
- One small function per provider, all with the same shape: `send({ system, messages })` returns text. Start with Gemini and Claude. Adding another must not touch the panel.
- The key is read only on the server. It never goes to the browser, a `VITE_` variable, IndexedDB, a log or an exported world file.
- If the app is deployed at a public address, anyone who opens it can spend the key. Require a passcode (`CHAT_PASSCODE`, checked on the server) before `/api/chat` answers there.
- Show a clear message when the key is missing or the provider refuses. Keep the typed message so it is not lost.
- Raise the chat route's body size only if a request really needs it.

## Saving

- Talks are stored in the browser beside the world, not inside it, each with its mark, year and starting version. A small pin on the map reopens one. Talks can be exported as text.
- "Keep this" on a reply makes a second request that turns that reply into a short list of proposals in the existing tray. Use only commands the app already has.
- Each proposal is marked `unsure`, with author "AI chat", and its note says the year, the version it was built on and that it is the chat's idea.
- Nothing reaches the world until Elara accepts it. If the chosen year has no page, hold the proposals with the talk until that page exists. Never write them into the earlier page.
- Something with no location, such as a person or a doctrine, stays with the talk for now.

## Build it in this order

1. Panel, mark, route, house rules, guide and conversation memory.
2. Year handling and "What it sees".
3. Saved talks and their pins.
4. "Keep this".

## It works when

- Marking Perekop with the year 144 shows "144, starting from 142" and "What it sees" contains the Perekop notes and the 142 to 144 events.
- A second message such as "and in winter?" is understood without repeating the place.
- The reply ends on content, with no question.
- Moving the mark to Oran changes the place and keeps the conversation.
- Exporting the world and searching the file finds no key and no chat text.
- The 142 page is unchanged after a long talk set in 144.
