# Launch & Pre-Flight Scripts (`scripts/`)

These scripts power the **zero-terminal one-click launchers** at the root of the project (`START_ATLAS_STUDIO.bat`, `START_ATLAS_STUDIO.command`, `START_ATLAS_STUDIO.sh`, `START_ATLAS_STUDIO.desktop`).

| File | Purpose |
| --- | --- |
| `bootstrap-windows.ps1` | Invoked by `START_ATLAS_STUDIO.bat`. Checks for Node.js 20+, downloads portable Node.js LTS into `.runtime/node/` if missing (no admin rights required), creates `.env` from `.env.example`, runs `npm install` when needed, and delegates to `launch-and-check.mjs`. |
| `launch-and-check.mjs` | Cross-platform Node smart launcher used by Windows, macOS, and Linux. Automatically finds a free local port (starting at `3000`), builds `dist/` if missing, boots `server.ts --prod`, probes backend APIs, frontend HTML/JS/CSS bundles, static assets, disk backups, and AI provider config, prints a color-coded `[GREEN]` / `[AMBER]` / `[RED]` readiness table, and auto-opens your default browser to the **Atlas Main Menu Hub**. |

## Troubleshooting

- **Port 3000 already busy?** `launch-and-check.mjs` automatically increments to `3001`, `3002`, etc.
- **No Node.js installed on your computer?** The launchers automatically download an isolated portable Node.js LTS runtime inside `.runtime/node/` without changing system settings or requiring admin privileges.
- **Any `[RED]` check shown?** Look at the printed `Location:` and `Fix:` lines — and the browser opens directly to `/#diagnostics` so you can inspect and re-run every backend and frontend check interactively.
