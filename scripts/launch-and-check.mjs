#!/usr/bin/env node
/**
 * Thrace — Situation Studio · Smart Launcher & Greenlight Pre-Flight Checker
 *
 * Used automatically by START_ATLAS_STUDIO (.bat / .command / .sh) or `npm run launch`:
 *   1. Picks an available local port (starting at 3000)
 *   2. Builds dist/ automatically if missing
 *   3. Starts the Express production server (server.ts --prod)
 *   4. Verifies Backend API, Compiled Frontend Bundle, Assets, Disk Backups, and AI status
 *   5. Prints a crisp [GREEN] / [AMBER] / [RED] flight-readiness report
 *   6. Opens your default web browser directly to the Atlas Main Menu Hub
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';

// ANSI color helpers (gracefully plain if NO_COLOR is set)
const useColor = !process.env.NO_COLOR;
const C = {
  reset: useColor ? '\x1b[0m' : '',
  bold: useColor ? '\x1b[1m' : '',
  dim: useColor ? '\x1b[2m' : '',
  green: useColor ? '\x1b[32m' : '',
  yellow: useColor ? '\x1b[33m' : '',
  red: useColor ? '\x1b[31m' : '',
  cyan: useColor ? '\x1b[36m' : '',
};

function badge(status) {
  if (status === 'green') return `${C.green}${C.bold}[GREEN]${C.reset}`;
  if (status === 'amber') return `${C.yellow}${C.bold}[AMBER]${C.reset}`;
  return `${C.red}${C.bold}[ RED ]${C.reset}`;
}

function checkPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '0.0.0.0');
  });
}

async function findFreePort(startPort = 3000, maxAttempts = 16) {
  for (let i = 0; i < maxAttempts; i++) {
    const port = startPort + i;
    if (await checkPortFree(port)) return port;
  }
  return startPort;
}

function openBrowser(url) {
  try {
    if (isWin) {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (isMac) {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    console.log(`${C.yellow}Could not auto-open browser — please open ${url} manually.${C.reset}`);
  }
}

async function waitForServerReady(baseUrl, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) return true;
    } catch {
      // keep polling until server boots
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function probeUrl(url, expectText = null) {
  const t0 = Date.now();
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const latencyMs = Date.now() - t0;
    if (!resp.ok) {
      return { ok: false, status: resp.status, latencyMs, error: `HTTP ${resp.status}` };
    }
    if (expectText) {
      const text = await resp.text();
      if (!text.includes(expectText)) {
        return { ok: false, status: resp.status, latencyMs, error: `Missing expected marker "${expectText}"` };
      }
      return { ok: true, status: resp.status, latencyMs, text };
    }
    return { ok: true, status: resp.status, latencyMs };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  console.log('');
  console.log(`${C.cyan}${C.bold}================================================================${C.reset}`);
  console.log(`${C.cyan}${C.bold}  THRACE SITUATION STUDIO — LOCAL LAUNCHER & GREENLIGHT CHECK   ${C.reset}`);
  console.log(`${C.cyan}${C.bold}================================================================${C.reset}`);
  console.log(`${C.dim}  Directory: ${ROOT_DIR}${C.reset}`);
  console.log(`${C.dim}  Node.js:   ${process.version}${C.reset}`);
  console.log('');

  // 1. Ensure dist/ bundle exists (auto-build if absent)
  const distIndex = path.join(ROOT_DIR, 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    console.log(`${C.yellow}Compiled frontend bundle (dist/) not found — building automatically...${C.reset}`);
    const npmCmd = isWin ? 'npm.cmd' : 'npm';
    const buildRes = spawnSync(npmCmd, ['run', 'build'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    if (buildRes.status !== 0) {
      console.error(`\n${badge('red')} Frontend build failed (vite build). Check the error output above.`);
      process.exit(1);
    }
    console.log(`${badge('green')} Production frontend built cleanly into dist/.\n`);
  }

  // 2. Find an open port
  const requestedPort = Number(process.env.PORT || 3000);
  const port = await findFreePort(requestedPort);
  if (port !== requestedPort) {
    console.log(
      `${badge('amber')} Port ${requestedPort} was already in use — automatically using port ${port} instead.`
    );
  }
  const baseUrl = `http://localhost:${port}`;

  // 3. Locate tsx runner inside node_modules
  const tsxBin = path.join(
    ROOT_DIR,
    'node_modules',
    '.bin',
    isWin ? 'tsx.cmd' : 'tsx'
  );
  if (!fs.existsSync(tsxBin)) {
    console.error(
      `${badge('red')} Missing local dependency runner (${tsxBin}). Re-run START_ATLAS_STUDIO or "npm install".`
    );
    process.exit(1);
  }

  console.log(`${C.dim}Starting Atlas Studio Express Server on ${baseUrl} ...${C.reset}`);
  const serverProc = spawn(tsxBin, ['server.ts', '--prod'], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });

  let serverExitedEarly = false;
  let lastServerErr = '';
  serverProc.stdout?.on('data', (chunk) => {
    const line = String(chunk).trim();
    if (line) console.log(`${C.dim}  [server] ${line}${C.reset}`);
  });
  serverProc.stderr?.on('data', (chunk) => {
    const line = String(chunk).trim();
    if (line) {
      lastServerErr = line;
      console.error(`${C.red}  [server err] ${line}${C.reset}`);
    }
  });
  serverProc.on('exit', (code) => {
    serverExitedEarly = true;
    if (code !== 0 && code !== null) {
      console.error(`\n${badge('red')} Server exited unexpectedly with code ${code}.`);
    }
  });

  // Clean shutdown when launcher closes
  const cleanup = () => {
    if (!serverProc.killed) {
      serverProc.kill('SIGTERM');
    }
  };
  process.on('SIGINT', () => {
    console.log('\nStopping Atlas Studio server…');
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  // 4. Wait for Express server to come online
  const up = await waitForServerReady(baseUrl, 20000);
  if (!up || serverExitedEarly) {
    console.error(`\n${badge('red')} Backend server failed to start on ${baseUrl}.`);
    if (lastServerErr) console.error(`  Location: server.ts -> ${lastServerErr}`);
    cleanup();
    process.exit(1);
  }

  // 5. Run Full End-to-End Backend + Frontend Greenlight Probes
  const results = [];

  // Backend diagnostics payload
  const diagT0 = Date.now();
  try {
    const resp = await fetch(`${baseUrl}/api/system/diagnostics`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      results.push({
        status: 'red',
        label: 'Backend Diagnostics API',
        location: '/api/system/diagnostics',
        summary: `Returned HTTP ${resp.status}`,
      });
    } else {
      const data = await resp.json();
      for (const c of data.checks || []) {
        results.push(c);
      }
    }
  } catch (err) {
    results.push({
      status: 'red',
      label: 'Backend Diagnostics API',
      location: '/api/system/diagnostics',
      summary: err instanceof Error ? err.message : String(err),
      latencyMs: Date.now() - diagT0,
    });
  }

  // Frontend HTML + compiled JS/CSS bundle probes
  const htmlProbe = await probeUrl(`${baseUrl}/`, '<div id="root"></div>');
  if (!htmlProbe.ok) {
    results.push({
      status: 'red',
      label: 'Frontend HTML Entry (/)',
      location: 'dist/index.html',
      summary: htmlProbe.error || 'Failed to load root HTML',
      latencyMs: htmlProbe.latencyMs,
    });
  } else {
    const jsMatch = htmlProbe.text?.match(/src="\.?\/(assets\/[^"]+\.js)"/);
    const cssMatch = htmlProbe.text?.match(/href="\.?\/(assets\/[^"]+\.css)"/);
    const jsProbe = jsMatch ? await probeUrl(`${baseUrl}/${jsMatch[1]}`) : { ok: false, error: 'JS tag missing' };
    const cssProbe = cssMatch ? await probeUrl(`${baseUrl}/${cssMatch[1]}`) : { ok: false, error: 'CSS tag missing' };
    if (jsProbe.ok && cssProbe.ok) {
      results.push({
        status: 'green',
        label: 'Frontend HTML + JS/CSS Bundle',
        location: `${jsMatch[1]} & ${cssMatch[1]}`,
        summary: 'Root HTML, React JS bundle, and Tailwind CSS delivered cleanly (HTTP 200)',
        latencyMs: htmlProbe.latencyMs + (jsProbe.latencyMs || 0),
      });
    } else {
      results.push({
        status: 'red',
        label: 'Frontend JS/CSS Delivery',
        location: !jsProbe.ok ? jsMatch?.[1] || 'JS bundle' : cssMatch?.[1] || 'CSS bundle',
        summary: !jsProbe.ok ? `JS failed: ${jsProbe.error}` : `CSS failed: ${cssProbe.error}`,
      });
    }
  }

  // Static Cartographic Textures, Banners & Library Dossier probe
  const [texProbe, imgProbe, docProbe] = await Promise.all([
    probeUrl(`${baseUrl}/assets/textures/parchment_folio.jpg`),
    probeUrl(`${baseUrl}/assets/images/horizon_powers_hall_1797789280311.jpg`),
    probeUrl(`${baseUrl}/assets/aistudio/00-README_862ac2fa.md`),
  ]);
  const failedAssets = [];
  if (!texProbe.ok) failedAssets.push(`textures/parchment_folio.jpg (${texProbe.error})`);
  if (!imgProbe.ok) failedAssets.push(`images/horizon_powers_hall (${imgProbe.error})`);
  if (!docProbe.ok) failedAssets.push(`aistudio/00-README (${docProbe.error})`);

  if (failedAssets.length === 0) {
    results.push({
      status: 'green',
      label: 'Frontend Static Assets (Textures, Banners & Docs)',
      location: '/assets/{textures,images,aistudio}',
      summary: 'All HTTP static asset probes returned 200 OK',
    });
  } else {
    results.push({
      status: 'red',
      label: 'Frontend Static Assets',
      location: failedAssets.join(', '),
      summary: `${failedAssets.length} static asset probe(s) failed`,
      fixHint: 'Run "npm run build" so public/assets/ copies cleanly into dist/assets/.',
    });
  }

  // 6. Print Flight-Readiness Report
  console.log('');
  console.log(`${C.bold}--- SYSTEM GREENLIGHT READINESS REPORT ---${C.reset}`);
  let greenCount = 0;
  let amberCount = 0;
  let redCount = 0;

  for (const r of results) {
    if (r.status === 'green') greenCount++;
    else if (r.status === 'amber') amberCount++;
    else redCount++;
    const loc = r.location ? ` ${C.dim}(${r.location})${C.reset}` : '';
    console.log(`  ${badge(r.status)} ${C.bold}${r.label}${C.reset}${loc}`);
    console.log(`          ${r.summary}`);
    if (r.fixHint && r.status !== 'green') {
      console.log(`          ${C.yellow}Fix: ${r.fixHint}${C.reset}`);
    }
  }

  console.log('');
  if (redCount === 0) {
    console.log(
      `${C.green}${C.bold}>>> GREENLIGHT PASSED (${greenCount} green, ${amberCount} optional amber, 0 red) <<<${C.reset}`
    );
  } else {
    console.log(
      `${C.red}${C.bold}>>> ATTENTION REQUIRED: ${redCount} RED CHECK(S) DETECTED ABOVE <<<${C.reset}`
    );
  }

  const targetUrl = redCount > 0 ? `${baseUrl}/#diagnostics` : `${baseUrl}/#hub`;
  console.log('');
  console.log(`${C.cyan}${C.bold}  Opening Browser: ${targetUrl}${C.reset}`);
  console.log(`${C.dim}  Keep this window open while using Atlas Studio. Press Ctrl+C or close to stop.${C.reset}`);
  console.log('');

  if (!process.env.NO_BROWSER_OPEN) {
    openBrowser(targetUrl);
  }
}

main().catch((err) => {
  console.error(`${badge('red')} Launcher crashed:`, err);
  process.exit(1);
});
