# The generator

These scripts and texts made the new ages. You do not need them to use the world file.

- `ages.ts` places everything and writes the world file.
- `guide.md`, `forks.md`, `dates.md` and `chains.md` are the text of the world guide. `guide.ts` joins them.
- `reader.py` and `n.py` write the plain-text copy and the list of placements.
- `convert.py` and `forks2.py` turned the research and the timeline into those texts.

They are kept as a record and were not run again for this package. They expect the app unpacked at `/tmp/studio` and these files in `/tmp/build`, so change those paths first. A few working files they read, such as `doc.txt`, were not kept.

The new ids and the missing `persistent` flags described in the note to Gemini come from the small `B` class at the top of `ages.ts`.
