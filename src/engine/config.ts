import type { AgeEra } from './types';

export type BaseMapQuality = 'performance' | 'balanced' | 'ultra';
export type LabelDensity = 'minimal' | 'balanced' | 'dense';

/**
 * Single Source of Truth for Engine Invariants & Performance Constants.
 * Shared by SituationMapCanvas, mapRenderer offscreen cache, VerdBar, and Settings Debug/Optimize.
 */
export interface RuntimeConfig {
  /** Offscreen pre-baked base-map canvas width: performance=1536, balanced=2304, ultra=3200 */
  baseMapQuality: BaseMapQuality;
  /** Cap canvas backing-store DPR to prevent Retina/4K fill-rate lag */
  maxDpr: 1 | 1.5 | 2;
  /** Zoom scale (cam.k) above which crisp native-DPI fine vector coastlines & rivers overlay the cache */
  detailVectorZoom: number;
  /** Controls map label decluttering across cities, capitals, countries, and seas */
  labelDensity: LabelDensity;
  /** Subtle live wind & ocean current flow animation in Biome/Water/Weather map */
  animateWeatherFlows: boolean;
  /** Pointer picking hit radius in screen pixels for counters, nodes, and vertices */
  hitRadiusPx: number;
  /** Mouse-wheel zoom multiplier per tick */
  zoomSensitivity: number;
  /** Minimum zoom-out scale (allows full Europe-Atlantic-Africa-Middle East view) */
  minZoom: number;
  /** Maximum tactical zoom-in scale */
  maxZoom: number;
  /** Default Scenario Player Fog-of-War recon spotting radius (km) */
  defaultReconRadiusKm: number;
  /** Show live FPS / frame-time / cache HUD badge on map */
  showPerfOverlay: boolean;
}

export interface PerfTelemetry {
  fps: number;
  frameMs: number;
  cacheKey: string;
  cacheWidth: number;
  cacheHeight: number;
  cacheBakes: number;
  lastBakeMs: number;
  renderedEntities: number;
}

export const QUALITY_WIDTH_PX: Record<BaseMapQuality, number> = {
  performance: 1536,
  balanced: 2304,
  ultra: 3200,
};

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = {
  baseMapQuality: 'balanced',
  maxDpr: 1.5,
  detailVectorZoom: 3.2,
  labelDensity: 'balanced',
  animateWeatherFlows: true,
  hitRadiusPx: 14,
  zoomSensitivity: 1.18,
  minZoom: 0.26,
  maxZoom: 90,
  defaultReconRadiusKm: 180,
  showPerfOverlay: false,
};

export const RUNTIME_PRESETS: Record<
  'performance' | 'balanced' | 'ultra',
  { label: string; desc: string; patch: Partial<RuntimeConfig> }
> = {
  performance: {
    label: '60 FPS Performance',
    desc: '1x DPR, compact offscreen cache, minimal weather animation — silky smooth on any laptop.',
    patch: {
      baseMapQuality: 'performance',
      maxDpr: 1,
      detailVectorZoom: 4.5,
      labelDensity: 'minimal',
      animateWeatherFlows: false,
    },
  },
  balanced: {
    label: 'Balanced Studio',
    desc: '1.5x DPR, 2304px cached base map, subtle weather flows & crisp zoom-in vectors.',
    patch: {
      baseMapQuality: 'balanced',
      maxDpr: 1.5,
      detailVectorZoom: 3.2,
      labelDensity: 'balanced',
      animateWeatherFlows: true,
    },
  },
  ultra: {
    label: 'Ultra Cartography',
    desc: '2x Retina DPR, 3200px ultra offscreen bake, early vector sharpening & dense labels.',
    patch: {
      baseMapQuality: 'ultra',
      maxDpr: 2,
      detailVectorZoom: 2.2,
      labelDensity: 'dense',
      animateWeatherFlows: true,
    },
  },
};

const CONFIG_STORAGE_KEY = 'thrace_runtime_config_v1';

export function loadRuntimeConfig(): RuntimeConfig {
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RUNTIME_CONFIG };
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;
    return {
      ...DEFAULT_RUNTIME_CONFIG,
      ...parsed,
      maxDpr: parsed.maxDpr === 1 || parsed.maxDpr === 1.5 || parsed.maxDpr === 2 ? parsed.maxDpr : 1.5,
      minZoom: Math.max(0.18, Math.min(0.6, Number(parsed.minZoom ?? DEFAULT_RUNTIME_CONFIG.minZoom))),
      maxZoom: Math.max(20, Math.min(120, Number(parsed.maxZoom ?? DEFAULT_RUNTIME_CONFIG.maxZoom))),
      hitRadiusPx: Math.max(8, Math.min(28, Number(parsed.hitRadiusPx ?? DEFAULT_RUNTIME_CONFIG.hitRadiusPx))),
      zoomSensitivity: Math.max(
        1.05,
        Math.min(1.45, Number(parsed.zoomSensitivity ?? DEFAULT_RUNTIME_CONFIG.zoomSensitivity))
      ),
    };
  } catch {
    return { ...DEFAULT_RUNTIME_CONFIG };
  }
}

export function saveRuntimeConfig(cfg: RuntimeConfig): void {
  try {
    window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export interface IntegrityReport {
  orphanEdgeIds: string[];
  brokenGroupMemberCount: number;
  outOfBoundsUnits: number;
  outOfBoundsNodes: number;
  totalEntities: number;
}

/**
 * Shared Core Invariant Auditor: checks relational graph edges, group memberships,
 * and geographic coordinate bounds for the active Age.
 */
export function auditAgeIntegrity(age: AgeEra): IntegrityReport {
  const unitIds = new Set(age.units.map((u) => u.id));
  const nodeIds = new Set(age.nodes.map((n) => n.id));
  const groupIds = new Set((age.groups || []).map((g) => g.id));
  const zoneIds = new Set(age.zones.map((z) => z.id));

  const exists = (kind: string, id: string) => {
    if (kind === 'unit') return unitIds.has(id);
    if (kind === 'node') return nodeIds.has(id);
    if (kind === 'group') return groupIds.has(id);
    if (kind === 'zone') return zoneIds.has(id);
    return false;
  };

  const orphanEdgeIds: string[] = [];
  for (const e of age.edges || []) {
    if (!exists(e.fromKind, e.fromId) || !exists(e.toKind, e.toId)) {
      orphanEdgeIds.push(e.id);
    }
  }

  let brokenGroupMemberCount = 0;
  for (const g of age.groups || []) {
    for (const m of g.members) {
      if (!exists(m.kind, m.id)) brokenGroupMemberCount++;
    }
  }

  let outOfBoundsUnits = 0;
  for (const u of age.units) {
    if (u.lon < -30 || u.lon > 70 || u.lat < 5 || u.lat > 68) outOfBoundsUnits++;
  }

  let outOfBoundsNodes = 0;
  for (const n of age.nodes) {
    if (n.lon < -30 || n.lon > 70 || n.lat < 5 || n.lat > 68) outOfBoundsNodes++;
  }

  return {
    orphanEdgeIds,
    brokenGroupMemberCount,
    outOfBoundsUnits,
    outOfBoundsNodes,
    totalEntities:
      age.units.length +
      age.nodes.length +
      age.lines.length +
      age.zones.length +
      (age.groups || []).length +
      (age.coupledFronts || []).length,
  };
}
