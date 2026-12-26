import type { AgeEra, WorldState } from './types';

export type DiagnosticStatus = 'green' | 'amber' | 'red';

export interface SystemCheckItem {
  id: string;
  layer: 'backend' | 'assets' | 'ai' | 'external' | 'frontend';
  label: string;
  status: DiagnosticStatus;
  summary: string;
  detail?: string;
  location?: string;
  fixHint?: string;
  latencyMs?: number;
}

export interface DiskBackupSummary {
  id: string;
  bytes: number;
  updatedAt: string;
}

export interface SystemDiagnosticsReport {
  overallStatus: DiagnosticStatus;
  checkedAt: string;
  backendReachable: boolean;
  nodeVersion?: string;
  mode?: string;
  port?: number;
  uptimeSec?: number;
  checks: SystemCheckItem[];
  diskBackups: DiskBackupSummary[];
  counts: {
    green: number;
    amber: number;
    red: number;
  };
}

export type HubLaunchPref = 'hub' | 'last_world';

const HUB_LAUNCH_PREF_KEY = 'thrace_atlas_launch_pref_v1';
const SESSION_KEY_STORAGE = 'atlas_map_chat_session_v1';

export function loadHubLaunchPref(): HubLaunchPref {
  try {
    const raw = window.localStorage.getItem(HUB_LAUNCH_PREF_KEY);
    return raw === 'last_world' ? 'last_world' : 'hub';
  } catch {
    return 'hub';
  }
}

export function saveHubLaunchPref(pref: HubLaunchPref): void {
  try {
    window.localStorage.setItem(HUB_LAUNCH_PREF_KEY, pref);
  } catch {
    // Ignore storage failures in restricted iframes
  }
}

export interface HubSessionAiConfig {
  provider: '' | 'gemini' | 'claude' | 'openrouter';
  model: string;
  apiKey: string;
}

export function loadHubSessionAiConfig(): HubSessionAiConfig {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY_STORAGE);
    if (!raw) return { provider: '', model: '', apiKey: '' };
    const parsed = JSON.parse(raw) as Partial<HubSessionAiConfig>;
    const provider =
      parsed.provider === 'gemini' || parsed.provider === 'claude' || parsed.provider === 'openrouter'
        ? parsed.provider
        : '';
    return {
      provider,
      model: typeof parsed.model === 'string' ? parsed.model : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { provider: '', model: '', apiKey: '' };
  }
}

export function saveHubSessionAiConfig(cfg: HubSessionAiConfig): void {
  try {
    if (!cfg.apiKey.trim()) {
      window.sessionStorage.removeItem(SESSION_KEY_STORAGE);
    } else {
      window.sessionStorage.setItem(SESSION_KEY_STORAGE, JSON.stringify(cfg));
    }
  } catch {
    // Ignore sessionStorage restrictions
  }
}

async function probeIndexedDb(): Promise<{ ok: boolean; detail: string }> {
  if (typeof indexedDB === 'undefined') {
    return { ok: false, detail: 'IndexedDB API unavailable in this browser context.' };
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('atlas_studio_v2_db', 1);
      req.onsuccess = () => {
        try {
          req.result.close();
        } catch {
          // ignore
        }
        resolve({ ok: true, detail: 'IndexedDB atlas_studio_v2_db opened cleanly.' });
      };
      req.onerror = () => {
        resolve({ ok: false, detail: req.error?.message || 'IndexedDB open error.' });
      };
      req.onblocked = () => {
        resolve({ ok: false, detail: 'IndexedDB blocked by another tab.' });
      };
    } catch (err) {
      resolve({
        ok: false,
        detail: err instanceof Error ? err.message : 'IndexedDB restricted by browser privacy policy.',
      });
    }
  });
}

function probeLocalStorage(): boolean {
  try {
    const k = '__atlas_diag_test__';
    window.localStorage.setItem(k, '1');
    const v = window.localStorage.getItem(k);
    window.localStorage.removeItem(k);
    return v === '1';
  } catch {
    return false;
  }
}

function probeCanvas2D(): { ok: boolean; detail: string } {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, detail: 'HTML5 Canvas 2D context unavailable.' };
    ctx.fillStyle = '#8c7042';
    ctx.fillRect(0, 0, 16, 16);
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return { ok: true, detail: `Canvas 2D active · DPR ${dpr.toFixed(1)}×` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : 'Canvas probe failed.' };
  }
}

/**
 * Runs a complete end-to-end Backend + Frontend Greenlight/Redlight diagnostic sweep.
 * Every failure explicitly identifies the failing layer, location, and actionable fix.
 */
export async function runFullSystemDiagnostics(opts: {
  probeExternal?: boolean;
  world: WorldState;
  activeAge: AgeEra;
  projectsCount: number;
}): Promise<SystemDiagnosticsReport> {
  const checks: SystemCheckItem[] = [];
  let backendReachable = false;
  let nodeVersion: string | undefined;
  let mode: string | undefined;
  let port: number | undefined;
  let uptimeSec: number | undefined;
  let diskBackups: DiskBackupSummary[] = [];

  const sessionCfg = loadHubSessionAiConfig();
  const hasSessionKey = sessionCfg.apiKey.trim().length > 0;

  // 1. Probe Backend Diagnostics Endpoint
  const apiT0 = performance.now();
  try {
    const url = opts.probeExternal
      ? './api/system/diagnostics?probeExternal=1'
      : './api/system/diagnostics';
    const resp = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    const elapsed = Math.round(performance.now() - apiT0);
    if (!resp.ok) {
      checks.push({
        id: 'backend_api',
        layer: 'backend',
        label: 'Express Backend Server (/api/system/diagnostics)',
        status: 'red',
        summary: `Backend responded with HTTP ${resp.status}`,
        location: 'server.ts',
        fixHint:
          'Restart the local studio server via START_ATLAS_STUDIO or "npm start", then click Re-Run Checks.',
        latencyMs: elapsed,
      });
    } else {
      const data = (await resp.json()) as {
        nodeVersion?: string;
        mode?: string;
        port?: number;
        uptimeSec?: number;
        checks?: SystemCheckItem[];
        diskBackups?: DiskBackupSummary[];
      };
      backendReachable = true;
      nodeVersion = data.nodeVersion;
      mode = data.mode;
      port = data.port;
      uptimeSec = data.uptimeSec;
      diskBackups = Array.isArray(data.diskBackups) ? data.diskBackups : [];

      for (const bc of data.checks || []) {
        // Upgrade AI Chat check to green if user provided a live session key in browser
        if (bc.id === 'ai_chat_backend' && bc.status === 'amber' && hasSessionKey) {
          checks.push({
            ...bc,
            status: 'green',
            summary: `Session AI Key active (${sessionCfg.provider || 'auto'} · ${sessionCfg.model || 'default'})`,
            detail: 'Your session key is stored in browser sessionStorage only and works in both Hub Chat and Map Chat.',
          });
        } else {
          checks.push(bc);
        }
      }
    }
  } catch (err) {
    const elapsed = Math.round(performance.now() - apiT0);
    checks.push({
      id: 'backend_api',
      layer: 'backend',
      label: 'Express Backend Server (/api/system/diagnostics)',
      status: 'red',
      summary: 'Backend API unreachable — running in static/offline frontend mode',
      detail: err instanceof Error ? err.message : String(err),
      location: 'server.ts (port 3000)',
      fixHint:
        'Launch the app using START_ATLAS_STUDIO (.bat / .command / .sh) or "npm start" so /api routes (live AI, DEM terrain scan, disk backups) connect.',
      latencyMs: elapsed,
    });
  }

  // 2. Frontend End-to-End Asset Delivery Check
  const assetT0 = performance.now();
  try {
    const resp = await fetch('./assets/textures/parchment_folio.jpg', {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    const elapsed = Math.round(performance.now() - assetT0);
    if (resp.ok) {
      checks.push({
        id: 'frontend_asset_delivery',
        layer: 'frontend',
        label: 'Browser -> Server Asset Delivery',
        status: 'green',
        summary: 'Cartographic textures & studio assets loading cleanly (HTTP 200)',
        location: './assets/textures/parchment_folio.jpg',
        latencyMs: elapsed,
      });
    } else {
      checks.push({
        id: 'frontend_asset_delivery',
        layer: 'frontend',
        label: 'Browser -> Server Asset Delivery',
        status: 'red',
        summary: `Static asset probe returned HTTP ${resp.status}`,
        location: './assets/textures/parchment_folio.jpg',
        fixHint: 'Verify public/assets/ and dist/assets/ exist and restart the server.',
        latencyMs: elapsed,
      });
    }
  } catch (err) {
    checks.push({
      id: 'frontend_asset_delivery',
      layer: 'frontend',
      label: 'Browser -> Server Asset Delivery',
      status: 'red',
      summary: 'Could not fetch cartographic asset from server',
      detail: err instanceof Error ? err.message : String(err),
      location: './assets/textures/parchment_folio.jpg',
      fixHint: 'Ensure the server is running and serving dist/assets or public/assets.',
    });
  }

  // 3. Frontend Browser Storage (IndexedDB + localStorage)
  const storT0 = performance.now();
  const [idbRes, lsOk] = await Promise.all([probeIndexedDb(), Promise.resolve(probeLocalStorage())]);
  const storMs = Math.round(performance.now() - storT0);
  if (idbRes.ok && lsOk) {
    checks.push({
      id: 'frontend_storage',
      layer: 'frontend',
      label: 'Browser Persistence (IndexedDB + Prefs)',
      status: 'green',
      summary: `IndexedDB & localStorage verified · ${opts.projectsCount} world project${opts.projectsCount === 1 ? '' : 's'} stored`,
      detail: idbRes.detail,
      location: 'src/engine/storage.ts',
      latencyMs: storMs,
    });
  } else if (lsOk) {
    checks.push({
      id: 'frontend_storage',
      layer: 'frontend',
      label: 'Browser Persistence (IndexedDB + Prefs)',
      status: 'amber',
      summary: 'IndexedDB restricted; falling back to localStorage',
      detail: idbRes.detail,
      location: 'src/engine/storage.ts',
      fixHint: 'Allow site storage or use Export JSON / Local Disk Backup (.local_worlds/) for large worlds.',
      latencyMs: storMs,
    });
  } else {
    checks.push({
      id: 'frontend_storage',
      layer: 'frontend',
      label: 'Browser Persistence (IndexedDB + Prefs)',
      status: 'red',
      summary: 'Browser storage blocked (private iframe or strict privacy mode)',
      detail: idbRes.detail,
      location: 'Browser Storage Policy',
      fixHint: 'Open the studio in a normal browser tab or enable site storage so edits persist across reloads.',
      latencyMs: storMs,
    });
  }

  // 4. Frontend Canvas 2D Map Renderer Check
  const canvasRes = probeCanvas2D();
  checks.push({
    id: 'frontend_canvas',
    layer: 'frontend',
    label: 'High-Res Cartography Canvas Engine',
    status: canvasRes.ok ? 'green' : 'red',
    summary: canvasRes.ok ? canvasRes.detail : 'Canvas 2D renderer unavailable',
    detail: canvasRes.ok ? 'Procedural relief, painted terrain patches, and NATO counter rendering ready.' : canvasRes.detail,
    location: 'src/engine/mapRenderer.ts',
    fixHint: canvasRes.ok ? undefined : 'Enable hardware acceleration or try a modern Chromium/Firefox/Safari browser.',
  });

  // 5. Active World Integrity & Core Engine Check
  const ageCount = opts.world.ages?.length || 0;
  const unitCount = opts.activeAge?.units?.length || 0;
  const nodeCount = opts.activeAge?.nodes?.length || 0;
  const memCount = opts.world.memoryEntries?.length || 0;
  const chatCount = opts.world.chatThreads?.length || 0;
  const worldOk = Boolean(opts.world.id && ageCount > 0 && opts.activeAge);
  checks.push({
    id: 'frontend_world_state',
    layer: 'frontend',
    label: 'Active World & Layer 0 Invariant Core',
    status: worldOk ? 'green' : 'red',
    summary: worldOk
      ? `"${opts.world.title}" loaded (${ageCount} ages · ${nodeCount} nodes · ${unitCount} units · ${memCount} memories · ${chatCount} chats)`
      : 'World state failed hydration',
    location: 'src/hooks/useWorldStore.ts',
    fixHint: worldOk ? undefined : 'Use Worlds -> Reset to Baseline or restore a snapshot/disk backup.',
  });

  const counts = {
    green: checks.filter((c) => c.status === 'green').length,
    amber: checks.filter((c) => c.status === 'amber').length,
    red: checks.filter((c) => c.status === 'red').length,
  };

  const overallStatus: DiagnosticStatus =
    counts.red > 0 ? 'red' : counts.amber > 0 ? 'amber' : 'green';

  return {
    overallStatus,
    checkedAt: new Date().toISOString(),
    backendReachable,
    nodeVersion,
    mode,
    port,
    uptimeSec,
    checks,
    diskBackups,
    counts,
  };
}

export function formatDiagnosticsMarkdown(report: SystemDiagnosticsReport): string {
  const icon = (s: DiagnosticStatus) => (s === 'green' ? '[GREEN]' : s === 'amber' ? '[AMBER]' : '[RED]');
  const lines = [
    `# Thrace Situation Studio — System Diagnostics`,
    `- Overall Status: **${report.overallStatus.toUpperCase()}** (${report.counts.green} green, ${report.counts.amber} amber, ${report.counts.red} red)`,
    `- Checked At: ${report.checkedAt}`,
    `- Backend: ${report.backendReachable ? `Online (${report.mode || 'unknown'}, Node ${report.nodeVersion || '?'}, port ${report.port || '?'})` : 'Unreachable'}`,
    '',
    '## Subsystem Checks',
    ...report.checks.map(
      (c) =>
        `- ${icon(c.status)} **${c.label}** (${c.layer}${c.location ? ` · \`${c.location}\`` : ''}${c.latencyMs !== undefined ? ` · ${c.latencyMs}ms` : ''}): ${c.summary}${c.fixHint ? ` — *Fix: ${c.fixHint}*` : ''}`
    ),
  ];
  return lines.join('\n');
}
