import type { AgeEra } from './types';

export type BaseMapQuality = 'performance' | 'balanced' | 'ultra';
export type LabelDensity = 'minimal' | 'balanced' | 'dense';
export type UiTextScale = 'normal' | 'comfortable' | 'large';

/**
 * Single Source of Truth for Engine Invariants, Visibility & Performance Constants.
 * Shared by SituationMapCanvas, mapRenderer offscreen cache, VerdBar, and Settings Studio.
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
  /** Map label text size multiplier (0.75x to 1.85x) — read comfortably without browser zoom */
  textScale: number;
  /** Map marker & NATO counter scale multiplier (0.75x to 1.6x) */
  markerScale: number;
  /** Map route, front, rail & supply line thickness multiplier (0.65x to 2.0x) */
  lineWidthScale: number;
  /** Map plaque, tier & zone overlay opacity multiplier (0.35 to 1.0) */
  overlayOpacity: number;
  /** Global Studio UI text scale */
  uiScale: UiTextScale;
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
  textScale: 1.0,
  markerScale: 1.0,
  lineWidthScale: 1.0,
  overlayOpacity: 1.0,
  uiScale: 'normal',
  animateWeatherFlows: true,
  hitRadiusPx: 14,
  zoomSensitivity: 1.18,
  minZoom: 0.26,
  maxZoom: 90,
  defaultReconRadiusKm: 180,
  showPerfOverlay: false,
};

export const VISIBILITY_PRESETS: Record<
  'standard' | 'large_print' | 'wargame_bold' | 'clean_cartography',
  { label: string; desc: string; patch: Partial<RuntimeConfig> }
> = {
  standard: {
    label: 'Standard Atlas',
    desc: '1.0× text, markers, and lines — balanced cartographic clarity.',
    patch: {
      textScale: 1.0,
      markerScale: 1.0,
      lineWidthScale: 1.0,
      overlayOpacity: 1.0,
      labelDensity: 'balanced',
      uiScale: 'normal',
    },
  },
  large_print: {
    label: 'Large Print (No Zoom Needed)',
    desc: '1.45× map labels, 1.25× counters & comfortable UI text for effortless scanning.',
    patch: {
      textScale: 1.45,
      markerScale: 1.25,
      lineWidthScale: 1.25,
      overlayOpacity: 0.95,
      labelDensity: 'balanced',
      uiScale: 'comfortable',
    },
  },
  wargame_bold: {
    label: 'Bold Wargame Table',
    desc: '1.3× NATO counters, 1.45× bold fronts & supply lines, dense tactical labels.',
    patch: {
      textScale: 1.2,
      markerScale: 1.32,
      lineWidthScale: 1.45,
      overlayOpacity: 1.0,
      labelDensity: 'dense',
      uiScale: 'normal',
    },
  },
  clean_cartography: {
    label: 'Minimalist Wall Map',
    desc: 'Soft translucent overlays, refined hairlines, and minimal decluttered labels.',
    patch: {
      textScale: 1.05,
      markerScale: 0.85,
      lineWidthScale: 0.8,
      overlayOpacity: 0.58,
      labelDensity: 'minimal',
      uiScale: 'normal',
    },
  },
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
    const uiScale: UiTextScale =
      parsed.uiScale === 'comfortable' || parsed.uiScale === 'large' ? parsed.uiScale : 'normal';
    return {
      ...DEFAULT_RUNTIME_CONFIG,
      ...parsed,
      maxDpr: parsed.maxDpr === 1 || parsed.maxDpr === 1.5 || parsed.maxDpr === 2 ? parsed.maxDpr : 1.5,
      textScale: Math.max(0.75, Math.min(1.85, Number(parsed.textScale ?? DEFAULT_RUNTIME_CONFIG.textScale))),
      markerScale: Math.max(0.75, Math.min(1.6, Number(parsed.markerScale ?? DEFAULT_RUNTIME_CONFIG.markerScale))),
      lineWidthScale: Math.max(
        0.65,
        Math.min(2.0, Number(parsed.lineWidthScale ?? DEFAULT_RUNTIME_CONFIG.lineWidthScale))
      ),
      overlayOpacity: Math.max(
        0.35,
        Math.min(1.0, Number(parsed.overlayOpacity ?? DEFAULT_RUNTIME_CONFIG.overlayOpacity))
      ),
      uiScale,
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
