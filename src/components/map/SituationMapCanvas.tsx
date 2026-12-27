import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import geography from '../../data/geography.json';
import {
  CARGO_COLORS,
  CLOSURE_POLYS,
  COMMENTARY_LABELS_Y124,
  EXTENDED_SEAS,
  FACTION_COLORS,
  FOURTH_STYLES,
  HOUSE_COLORS,
  IND_COLORS,
  ISLANDS,
  isNonAlignedFaction,
  OIL_COLORS,
  PICKET_KEYS,
  PLACES_LOOKUP,
  REVIEW_STATUS_META,
  SEAL_COLORS,
  SEAS,
  SERV_COLORS,
  TIER_STYLES,
  WIDER_WORLD_CAPITALS,
} from '../../data/seedWorld';
import {
  DEFAULT_RUNTIME_CONFIG,
  type PerfTelemetry,
  type RuntimeConfig,
} from '../../engine/config';
import {
  analyzeSupplyNetwork,
  getConnectedEntityIds,
  RELATION_META,
  resolveEntityAnchor,
  resolveUnitFieldSupply,
} from '../../engine/graph';
import {
  BAKE_PAD_X,
  BAKE_PAD_Y,
  BAKE_WORLD_H,
  BAKE_WORLD_W,
  drawCachedHighZoomArtDetail,
  getBakedBaseMap,
  getBaseMapCacheStats,
  isDarkMapStyle,
  preloadMapArtTextures,
  RESOURCE_PROVINCES,
  WEATHER_STREAMS,
  type CompiledGeoData,
} from '../../engine/mapRenderer';
import type { AgeDiffReport } from '../../engine/identity';
import { drawTerrainArtPatches } from '../../engine/terrainPainter';
import { drawTileUnderlay } from '../../engine/tileUnderlay';
import {
  computeGroupSummary,
  computeNodeMetrics,
  DEFAULT_GROWTH_CONFIG,
  formatPopulationK,
} from '../../engine/math';
import { computeGeoBoxDimensionsKm, type GeoBox } from '../../engine/terrainIntel';
import { buildCoupledFrontPolygons } from '../../engine/topology';
import type {
  AgeEra,
  CatalogItem,
  EntityRef,
  GraphEntityKind,
  LayerKey,
  LineCategory,
  LonLat,
  MapNode,
  MapStyleId,
  MapTool,
  MilitaryUnit,
  NodeCategory,
  PendingProposal,
  RelationType,
  ReviewStatus,
  SelectionTarget,
  TerrainArtPatch,
  WorldBaseMap,
  ZoneCategory,
} from '../../types/world';
import {
  computeTravelEstimates,
  distToSegmentSq,
  formatCoord,
  haversineKm,
  lonLatToXY,
  pointInPolygon,
  polygonCentroid,
  polylineKm,
  PROJ,
  PX_PER_KM,
  xyToLonLat,
} from '../../utils/geo';

export interface SituationMapHandle {
  flyTo: (lon: number, lat: number, zoom: number) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  exportPng: () => void;
  finishActiveDrawing: () => void;
  cancelActiveDrawing: () => void;
  clearMeasurement: () => void;
  getViewportBounds: () => GeoBox | null;
  getCamera: () => { lon: number; lat: number; k: number };
  setCameraImmediate: (lon: number, lat: number, k: number) => void;
}

export type CanvasDropPayload =
  | { source: 'catalog'; catalogId: string }
  | { source: 'age'; sourceAgeId: string; kind: 'unit' | 'node' | 'line' | 'zone'; entityId: string };

export interface CanvasContextMenuPayload {
  clientX: number;
  clientY: number;
  lon: number;
  lat: number;
  hitTarget: SelectionTarget;
  hitLabel?: string;
  hitFlagged?: boolean;
  inActiveBox: boolean;
}

export interface WargameOverlayData {
  objectives: Array<{
    id: string;
    title: string;
    lon: number;
    lat: number;
    owner?: string | null;
  }>;
  moveRing?: { lon: number; lat: number; radiusKm: number; color?: string } | null;
  attackRing?: { lon: number; lat: number; radiusKm: number; color?: string } | null;
  actionVectors?: Array<{
    from: LonLat;
    to: LonLat;
    kind: 'move' | 'combat';
    color?: string;
  }>;
}

/** Living World: something that just appeared and should visibly "bloom" into existence */
export interface ManifestBloom {
  id: string;
  lon: number;
  lat: number;
  label: string;
  kind: 'node' | 'line' | 'unit' | 'zone';
  pts?: LonLat[];
  /** Date.now() when the bloom started */
  startedAt: number;
}

/** Living World: dashed preview of what a pending choice would create */
export interface ManifestGhost {
  lon: number;
  lat: number;
  label: string;
  kind: 'node' | 'line' | 'unit' | 'zone';
  pts?: LonLat[];
}

export interface LivingHotspot {
  id: string;
  lon: number;
  lat: number;
  label: string;
  progress: number;
  category: string;
}

const BLOOM_MS = 7000;

interface SituationMapCanvasProps {
  age: AgeEra;
  manifestBlooms?: ManifestBloom[];
  manifestGhosts?: ManifestGhost[] | null;
  lockDirectEditing?: boolean;
  livingHotspots?: LivingHotspot[];
  baseMap: WorldBaseMap;
  mapStyle?: MapStyleId;
  galleryClean?: boolean;
  darkMode?: boolean;
  scenarioBounds?: [number, number, number, number] | null;
  wargameOverlay?: WargameOverlayData | null;
  ageDiffOverlay?: AgeDiffReport | null;
  highlightedLogisticsPath?: { waypoints: LonLat[]; label: string } | null;
  chokepointIds?: string[];
  onUnitMoveEnd?: (id: string, lon: number, lat: number) => void;
  supplyVisualMode?: boolean;
  mapAnchor?: LonLat | null;
  onMapAnchor?: (lon: number, lat: number) => void;
  onMapClick?: (lon: number, lat: number) => void;
  runtimeConfig?: RuntimeConfig;
  cacheEpoch?: number;
  onPerfSample?: (sample: PerfTelemetry) => void;
  activeGeoBox?: GeoBox | null;
  onChangeGeoBox?: (box: GeoBox | null) => void;
  intelPin?: { lat: number; lon: number; radiusKm: number } | null;
  onCanvasContextMenu?: (payload: CanvasContextMenuPayload) => void;
  proposals: PendingProposal[];
  layers: Record<LayerKey, boolean>;
  tool: MapTool;
  placeKind: NodeCategory | 'unit';
  activeStampItem: CatalogItem | null;
  drawLineCategory: LineCategory;
  drawZoneCategory: ZoneCategory;
  drawCoupledFrontMode: boolean;
  linkRelation: RelationType;
  drawFaction: string;
  selection: SelectionTarget;
  multiSelection: EntityRef[];
  highlightFlaggedOnly: boolean;
  onSelect: (sel: SelectionTarget) => void;
  onMultiSelect: (refs: EntityRef[]) => void;
  onPlaceAt: (lon: number, lat: number) => void;
  onStampAt: (lon: number, lat: number) => void;
  onDropPayloadAt: (payload: CanvasDropPayload, lon: number, lat: number) => void;
  onCommitLine: (pts: LonLat[]) => void;
  onCommitZone: (pts: LonLat[]) => void;
  onCommitLink: (
    fromKind: GraphEntityKind,
    fromId: string,
    toKind: GraphEntityKind,
    toId: string
  ) => void;
  onMoveUnit: (id: string, lon: number, lat: number) => void;
  onMoveNode: (id: string, lon: number, lat: number) => void;
  onMoveGroupBy: (id: string, dLon: number, dLat: number) => void;
  onToggleGroupCollapsed: (id: string) => void;
  onUpdateLinePts: (id: string, pts: LonLat[]) => void;
  onUpdateZonePts: (id: string, pts: LonLat[]) => void;
  onUpdateCoupledFrontArc: (id: string, arcPts: LonLat[]) => void;
  onPushHistory: () => void;
  onOpenLocalPlan: (planId: string) => void;
  terrainPatches?: TerrainArtPatch[];
  activeTerrainPatchId?: string | null;
  terrainPainterOpen?: boolean;
  onPaintTerrainAt?: (lon: number, lat: number) => void;
  onExitDrawTool?: () => void;
}

type CompiledGeo = CompiledGeoData;

interface Camera {
  x: number;
  y: number;
  k: number; // screen pixels per map unit (0.42 up to 90!)
}

interface HoverInfo {
  title: string;
  subtitle: string;
  reviewNote?: string;
  reviewStatus?: ReviewStatus;
  x: number;
  y: number;
}

// Extra Atlantic archipelagos & Southern Scandinavia so the wider-world vista never feels clipped
const EXTENDED_LAND_POLYS: LonLat[][] = [
  // Denmark (Jutland)
  [[8.1, 54.8], [8.6, 56.9], [10.6, 57.7], [10.9, 56.2], [9.9, 55.0], [8.5, 54.7]],
  // Southern Norway & Sweden (Scandinavian rim)
  [[5.1, 59.0], [6.2, 62.1], [10.4, 63.6], [14.5, 64.2], [20.5, 63.8], [21.5, 60.4], [18.5, 59.2], [16.5, 56.2], [13.0, 55.4], [11.6, 57.7], [10.7, 59.1], [7.8, 58.0]],
  // Finland southern rim
  [[21.2, 60.5], [22.2, 63.4], [29.8, 63.8], [30.2, 60.4], [26.8, 60.3], [22.8, 59.8]],
  // Canary Islands
  [[-16.9, 28.4], [-16.1, 28.5], [-16.4, 28.0]],
  [[-15.8, 28.1], [-15.3, 28.1], [-15.6, 27.7]],
  [[-14.4, 28.7], [-13.8, 28.8], [-14.2, 28.1]],
  // Madeira
  [[-17.2, 32.8], [-16.6, 32.8], [-16.9, 32.6]],
  // Cape Verde
  [[-24.2, 16.9], [-23.4, 16.7], [-23.8, 16.4]],
  [[-23.8, 15.3], [-23.4, 15.1], [-23.7, 14.9]],
  // Azores hint
  [[-25.9, 37.9], [-25.1, 37.8], [-25.5, 37.6]],
];

const POLITICAL_MINERAL_TINTS = [
  '#e7dfd1',
  '#dfd9cc',
  '#e5dad1',
  '#dde1d6',
  '#e2d9dc',
  '#e6e1ce',
  '#d8dfe0',
  '#e4ddd5',
];

function drawCompassRose(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  strokeColor: string,
  accentColor: string,
  drawRhumbLines: boolean,
  viewportW: number,
  viewportH: number
) {
  ctx.save();
  ctx.translate(cx, cy);

  if (drawRhumbLines) {
    const reach = Math.hypot(viewportW, viewportH);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.65;
    ctx.globalAlpha = 0.24;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * radius * 0.9, Math.sin(a) * radius * 0.9);
      ctx.lineTo(Math.cos(a) * reach, Math.sin(a) * reach);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Outer double ring
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.84, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point star
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const tip = i % 2 === 0 ? radius * 1.12 : radius * 0.72;
    const wing = radius * 0.16;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - 0.35) * wing, Math.sin(a - 0.35) * wing);
    ctx.lineTo(Math.cos(a) * tip, Math.sin(a) * tip);
    ctx.closePath();
    ctx.fillStyle = i === 0 ? accentColor : strokeColor;
    ctx.globalAlpha = i % 2 === 0 ? 0.62 : 0.32;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a + 0.35) * wing, Math.sin(a + 0.35) * wing);
    ctx.lineTo(Math.cos(a) * tip, Math.sin(a) * tip);
    ctx.closePath();
    ctx.strokeStyle = strokeColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }

  // N marker
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = accentColor;
  ctx.font = '600 9px "Fraunces", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, -radius * 1.18);
  ctx.restore();
}

let cachedCompiledGeo: CompiledGeo | null = null;
function getCompiledGeo(): CompiledGeo {
  if (cachedCompiledGeo) return cachedCompiledGeo;
  const land = (geography.land as string[]).map((d) => new Path2D(d));
  const landCombined = new Path2D();
  for (const p of land) landCombined.addPath(p);

  const world = (geography.world as string[]).map((d) => new Path2D(d));
  for (const poly of EXTENDED_LAND_POLYS) {
    const p = new Path2D();
    poly.forEach(([lon, lat], idx) => {
      const [x, y] = lonLatToXY(lon, lat);
      if (idx === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    });
    p.closePath();
    world.push(p);
  }
  const worldCombined = new Path2D();
  for (const p of world) worldCombined.addPath(p);

  cachedCompiledGeo = {
    land,
    landCombined,
    landFine: (geography.landFine as string[]).map((d) => new Path2D(d)),
    lakes: (geography.lakes as string[]).map((d) => new Path2D(d)),
    rivers: (geography.rivers as string[]).map((d) => new Path2D(d)),
    ranges: (geography.ranges as [string, string][]).map(([d, name]) => ({
      path: new Path2D(d),
      name,
    })),
    world,
    worldCombined,
    worldB: (geography.worldB as string[]).map((d) => new Path2D(d)),
    worldN: geography.worldN as [string, number, number][],
    reliefRect: geography.reliefRect as [number, number, number, number],
  };
  return cachedCompiledGeo;
}

function drawStarPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  points = 8
) {
  const innerR = outerR * 0.48;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawReviewBadge(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  status: ReviewStatus | undefined
) {
  if (!status || status === 'canon') return;
  const meta = REVIEW_STATUS_META[status];
  const glyph = status === 'unsure' ? '?' : status === 'out_of_place' ? '!' : '~';

  ctx.save();
  ctx.beginPath();
  ctx.arc(sx, sy, 7, 0, Math.PI * 2);
  ctx.fillStyle = meta.color;
  ctx.fill();
  ctx.strokeStyle = '#141210';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = '#141210';
  ctx.font = '800 9.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, sx, sy + 0.5);
  ctx.restore();
}

function scaleFontSpec(font: string, factor: number): string {
  if (Math.abs(factor - 1) < 0.01) return font;
  return font.replace(/(\d+(?:\.\d+)?)px/, (_, px) => `${(Number(px) * factor).toFixed(1)}px`);
}

function drawNatoCounter(
  ctx: CanvasRenderingContext2D,
  u: MilitaryUnit,
  sx: number,
  sy: number,
  selected: boolean,
  dimmed: boolean,
  showReview: boolean,
  markerScale = 1,
  textScale = 1,
  isDarkStyle = false
) {
  const w = 26 * markerScale;
  const h = 18 * markerScale;
  const color = FACTION_COLORS[u.side] || '#6d4f9c';

  ctx.save();
  ctx.translate(sx, sy);

  if (dimmed) ctx.globalAlpha = 0.28;
  else if (u.isDraft) ctx.globalAlpha = 0.72;

  const isLocalIrregular =
    isNonAlignedFaction(u.side) ||
    u.type === 'tribe' ||
    u.type === 'guerrilla' ||
    u.type === 'pirate' ||
    u.type === 'gang';

  if (selected) {
    ctx.strokeStyle = '#e5be74';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8);
  }

  if (isLocalIrregular) {
    // Distinct rounded dashed badge so local tribes, guerrillas, pirates & gangs read separately from great polities
    const r = 6 * markerScale;
    const drawRoundedBadge = (ox: number, oy: number) => {
      const x = -w / 2 + ox;
      const y = -h / 2 + oy;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    };
    drawRoundedBadge(1.2, 1.8);
    ctx.fillStyle = 'rgba(20, 18, 16, 0.28)';
    ctx.fill();

    drawRoundedBadge(0, 0);
    ctx.fillStyle = isDarkStyle
      ? u.isDraft
        ? '#202935'
        : '#232d3a'
      : u.isDraft
      ? '#f2e8d4'
      : '#f5efe2';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? 2.2 : 1.7;
    ctx.setLineDash([4, 2.5]);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.fillStyle = isDarkStyle ? 'rgba(8, 12, 18, 0.48)' : 'rgba(20, 18, 16, 0.35)';
    ctx.fillRect(-w / 2 + 1.5, -h / 2 + 2, w, h);

    ctx.fillStyle = isDarkStyle
      ? u.isDraft
        ? '#202935'
        : '#242e3b'
      : u.isDraft
      ? '#f3ead5'
      : '#f7f1e3';
    ctx.fillRect(-w / 2, -h / 2, w, h);

    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? 2.2 : 1.8;
    if (u.isDraft) ctx.setLineDash([3, 2]);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.setLineDash([]);
  }

  if (u.echelon) {
    ctx.fillStyle = isDarkStyle ? '#e4ecf5' : '#1b1815';
    ctx.font = scaleFontSpec('700 8.5px "JetBrains Mono", monospace', Math.max(0.85, textScale));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (isDarkStyle) {
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(13, 19, 27, 0.9)';
      ctx.strokeText(u.echelon, 0, -h / 2 - 2);
    }
    ctx.fillText(u.echelon, 0, -h / 2 - 2);
  }

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.4;
  switch (u.type) {
    case 'inf':
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.moveTo(w / 2, -h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.stroke();
      break;
    case 'mech':
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.moveTo(w / 2, -h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 0.3, h * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'arty':
      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'rocket':
      ctx.beginPath();
      ctx.moveTo(-4.5, 4.5);
      ctx.lineTo(0, -4.5);
      ctx.lineTo(4.5, 4.5);
      ctx.moveTo(0, -4.5);
      ctx.lineTo(0, 5.5);
      ctx.stroke();
      break;
    case 'hq':
      ctx.beginPath();
      ctx.moveTo(-w / 2, h / 2);
      ctx.lineTo(-w / 2, h / 2 + 11);
      ctx.stroke();
      ctx.font = '700 8px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HQ', 0, 0.5);
      break;
    case 'garrison':
      ctx.font = '700 9px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GAR', 0, 0.5);
      break;
    case 'marine':
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.moveTo(w / 2, -h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 4, 3.5, 0, Math.PI);
      ctx.stroke();
      break;
    case 'air':
      ctx.beginPath();
      ctx.moveTo(-7, -3);
      ctx.lineTo(7, 3);
      ctx.moveTo(-7, 3);
      ctx.lineTo(7, -3);
      ctx.stroke();
      break;
    case 'naval':
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, 5);
      ctx.moveTo(-4, -2);
      ctx.lineTo(4, -2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 1.5, 4.5, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      break;
    case 'tribe':
      // Camp / clan tent peak
      ctx.beginPath();
      ctx.moveTo(-6, 4.5);
      ctx.lineTo(0, -5);
      ctx.lineTo(6, 4.5);
      ctx.moveTo(-2.5, 4.5);
      ctx.lineTo(0, 0.5);
      ctx.lineTo(2.5, 4.5);
      ctx.stroke();
      break;
    case 'guerrilla':
      // Irregular lightning / skirmisher slash
      ctx.beginPath();
      ctx.moveTo(-6, 4);
      ctx.lineTo(-1, -4);
      ctx.lineTo(1.5, 1.5);
      ctx.lineTo(6, -4.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 4.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'pirate':
      // Crossed cutlasses / corsair hull mark
      ctx.beginPath();
      ctx.moveTo(-6, -4);
      ctx.lineTo(6, 4);
      ctx.moveTo(6, -4);
      ctx.lineTo(-6, 4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -4.5, 2.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'gang':
      // Offset double-bar irregular badge
      ctx.beginPath();
      ctx.moveTo(-6.5, -2.5);
      ctx.lineTo(4.5, -2.5);
      ctx.moveTo(-4.5, 2.5);
      ctx.lineTo(6.5, 2.5);
      ctx.stroke();
      break;
  }

  if (u.label) {
    ctx.font = scaleFontSpec('600 10px "Plus Jakarta Sans", sans-serif', textScale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 3;
    ctx.strokeStyle = isDarkStyle ? 'rgba(15, 21, 29, 0.9)' : 'rgba(242, 234, 218, 0.92)';
    ctx.strokeText(u.label, 0, h / 2 + 3);
    ctx.fillStyle = isDarkStyle ? '#d8e0ea' : '#1f1a15';
    ctx.fillText(u.label, 0, h / 2 + 3);
  }

  ctx.restore();

  if (showReview && u.reviewStatus && u.reviewStatus !== 'canon') {
    drawReviewBadge(ctx, sx + w / 2 + 2, sy - h / 2 - 2, u.reviewStatus);
  }
}

export const SituationMapCanvas = forwardRef<SituationMapHandle, SituationMapCanvasProps>(
  function SituationMapCanvas(
    {
      age,
      baseMap,
      mapStyle = 'maritime',
      galleryClean = false,
      darkMode = false,
      scenarioBounds = null,
      wargameOverlay = null,
      ageDiffOverlay = null,
      manifestBlooms = [],
      manifestGhosts = null,
      lockDirectEditing = false,
      livingHotspots = [],
      highlightedLogisticsPath = null,
      chokepointIds = [],
      onUnitMoveEnd,
      supplyVisualMode = false,
      mapAnchor = null,
      onMapAnchor,
      onMapClick,
      runtimeConfig = DEFAULT_RUNTIME_CONFIG,
      cacheEpoch = 0,
      onPerfSample,
      proposals,
      layers,
      tool,
      placeKind,
      activeStampItem,
      drawLineCategory,
      drawZoneCategory,
      drawCoupledFrontMode,
      linkRelation,
      drawFaction,
      selection,
      multiSelection,
      highlightFlaggedOnly,
      onSelect,
      onMultiSelect,
      onPlaceAt,
      onStampAt,
      onDropPayloadAt,
      onCommitLine,
      onCommitZone,
      onCommitLink,
      onMoveUnit,
      onMoveNode,
      onMoveGroupBy,
      onToggleGroupCollapsed,
      onUpdateLinePts,
      onUpdateZonePts,
      onUpdateCoupledFrontArc,
      onPushHistory,
      onOpenLocalPlan,
      activeGeoBox = null,
      onChangeGeoBox,
      intelPin = null,
      onCanvasContextMenu,
      terrainPatches = [],
      activeTerrainPatchId = null,
      terrainPainterOpen = false,
      onPaintTerrainAt,
      onExitDrawTool,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const reliefImgRef = useRef<HTMLImageElement | null>(null);
    const customImgRef = useRef<HTMLImageElement | null>(null);

    const [initialX, initialY] = lonLatToXY(16.0, 38.2);
    const camRef = useRef<Camera>({ x: initialX, y: initialY, k: 0.72 });
    const animRef = useRef<{
      from: Camera;
      to: Camera;
      start: number;
      dur: number;
    } | null>(null);

    const ageRef = useRef(age);
    ageRef.current = age;
    const baseMapRef = useRef(baseMap);
    baseMapRef.current = baseMap;
    const mapStyleRef = useRef<MapStyleId>(mapStyle);
    mapStyleRef.current = mapStyle;
    const galleryCleanRef = useRef(galleryClean);
    galleryCleanRef.current = galleryClean;
    const darkModeRef = useRef(darkMode);
    darkModeRef.current = darkMode;
    const scenarioBoundsRef = useRef(scenarioBounds);
    scenarioBoundsRef.current = scenarioBounds;
    const wargameOverlayRef = useRef<WargameOverlayData | null>(wargameOverlay);
    wargameOverlayRef.current = wargameOverlay;
    const ageDiffOverlayRef = useRef<AgeDiffReport | null>(ageDiffOverlay);
    ageDiffOverlayRef.current = ageDiffOverlay;
    const manifestBloomsRef = useRef<ManifestBloom[]>(manifestBlooms);
    manifestBloomsRef.current = manifestBlooms;
    const manifestGhostsRef = useRef<ManifestGhost[] | null>(manifestGhosts);
    manifestGhostsRef.current = manifestGhosts;
    const livingHotspotsRef = useRef<LivingHotspot[]>(livingHotspots);
    livingHotspotsRef.current = livingHotspots;
    const lockDirectEditingRef = useRef<boolean>(lockDirectEditing);
    lockDirectEditingRef.current = lockDirectEditing;
    const highlightedLogisticsPathRef = useRef<{ waypoints: LonLat[]; label: string } | null>(
      highlightedLogisticsPath
    );
    highlightedLogisticsPathRef.current = highlightedLogisticsPath;
    const chokepointIdsRef = useRef<string[]>(chokepointIds);
    chokepointIdsRef.current = chokepointIds;
    const onUnitMoveEndRef = useRef(onUnitMoveEnd);
    onUnitMoveEndRef.current = onUnitMoveEnd;
    const supplyVisualModeRef = useRef(supplyVisualMode);
    supplyVisualModeRef.current = supplyVisualMode;
    const mapAnchorRef = useRef<LonLat | null>(mapAnchor);
    mapAnchorRef.current = mapAnchor;
    const onMapAnchorRef = useRef(onMapAnchor);
    onMapAnchorRef.current = onMapAnchor;
    const onMapClickRef = useRef(onMapClick);
    onMapClickRef.current = onMapClick;
    const unitDragTargetRef = useRef<{ id: string; origin: LonLat; target: LonLat } | null>(null);
    const runtimeConfigRef = useRef<RuntimeConfig>(runtimeConfig);
    runtimeConfigRef.current = runtimeConfig;
    const onPerfSampleRef = useRef(onPerfSample);
    onPerfSampleRef.current = onPerfSample;
    const activeGeoBoxRef = useRef<GeoBox | null>(activeGeoBox);
    activeGeoBoxRef.current = activeGeoBox;
    const intelPinRef = useRef<{ lat: number; lon: number; radiusKm: number } | null>(intelPin);
    intelPinRef.current = intelPin;
    const terrainPatchesRef = useRef<TerrainArtPatch[]>(terrainPatches);
    terrainPatchesRef.current = terrainPatches;
    const activeTerrainPatchIdRef = useRef<string | null>(activeTerrainPatchId);
    activeTerrainPatchIdRef.current = activeTerrainPatchId;
    const terrainPainterOpenRef = useRef<boolean>(terrainPainterOpen);
    terrainPainterOpenRef.current = terrainPainterOpen;
    const onPaintTerrainAtRef = useRef(onPaintTerrainAt);
    onPaintTerrainAtRef.current = onPaintTerrainAt;
    const lastPaintStampRef = useRef<number>(0);
    const proposalsRef = useRef(proposals);
    proposalsRef.current = proposals;
    const layersRef = useRef(layers);
    layersRef.current = layers;
    const selectionRef = useRef(selection);
    selectionRef.current = selection;
    const multiSelectionRef = useRef(multiSelection);
    multiSelectionRef.current = multiSelection;
    const toolRef = useRef(tool);
    toolRef.current = tool;
    const highlightFlaggedRef = useRef(highlightFlaggedOnly);
    highlightFlaggedRef.current = highlightFlaggedOnly;

    const draftPtsRef = useRef<LonLat[]>([]);
    const measurePtsRef = useRef<LonLat[]>([]);
    const pointerLonLatRef = useRef<LonLat | null>(null);
    const marqueeRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
    const linkStartRef = useRef<{ kind: GraphEntityKind; id: string; label: string } | null>(null);
    const perfTrackRef = useRef<{
      frames: number;
      lastSec: number;
      fps: number;
      frameMs: number;
      lastReport: number;
    }>({ frames: 0, lastSec: performance.now(), fps: 60, frameMs: 2, lastReport: 0 });

    const [cursorReadout, setCursorReadout] = useState<string>('');
    const [perfBadge, setPerfBadge] = useState<{ fps: number; ms: number; cache: string } | null>(
      null
    );
    const scaleBarDomRef = useRef<HTMLDivElement | null>(null);
    const scaleLabelDomRef = useRef<HTMLSpanElement | null>(null);
    const zoomLabelDomRef = useRef<HTMLSpanElement | null>(null);
    const lastHudReadoutRef = useRef<{ px: number; label: string; zStr: string }>({
      px: 90,
      label: '200 km',
      zStr: '0.7×',
    });
    const prevDrawnCamRef = useRef<{ x: number; y: number; k: number }>({ x: 0, y: 0, k: 0 });
    const lastCamMoveAtRef = useRef<number>(0);
    const lastAmbientDrawAtRef = useRef<number>(0);
    const settleTimerRef = useRef<number | null>(null);
    const warroomVignetteCacheRef = useRef<{ w: number; h: number; grad: CanvasGradient } | null>(
      null
    );
    const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
    const [measurePts, setMeasurePts] = useState<LonLat[]>([]);
    const [draftCount, setDraftCount] = useState(0);
    const [linkSourceLabel, setLinkSourceLabel] = useState<string | null>(null);
    const [reliefLoaded, setReliefLoaded] = useState(false);
    const [customImgLoaded, setCustomImgLoaded] = useState(0);
    const [isDragOver, setIsDragOver] = useState(false);

    const dragRef = useRef<
      | { mode: 'pan'; startX: number; startY: number; startCamX: number; startCamY: number; moved: boolean }
      | { mode: 'marquee'; startX: number; startY: number; moved: boolean }
      | { mode: 'paintTerrain'; moved: boolean }
      | { mode: 'unit'; id: string; moved: boolean }
      | { mode: 'node'; id: string; moved: boolean }
      | { mode: 'group'; id: string; lastLon: number; lastLat: number; moved: boolean }
      | { mode: 'lineVertex'; id: string; idx: number; moved: boolean }
      | { mode: 'zoneVertex'; id: string; idx: number; moved: boolean }
      | { mode: 'coupledVertex'; id: string; idx: number; moved: boolean }
      | null
    >(null);

    const needsDrawRef = useRef(true);
    const requestDraw = () => {
      needsDrawRef.current = true;
    };

    useEffect(() => {
      preloadMapArtTextures(() => {
        requestDraw();
      });
      const img = new Image();
      img.src = geography.reliefUrl;
      img.onload = () => {
        reliefImgRef.current = img;
        setReliefLoaded(true);
        requestDraw();
      };
    }, []);

    useEffect(() => {
      if (!baseMap.customImageUrl) {
        customImgRef.current = null;
        requestDraw();
        return;
      }
      const img = new Image();
      img.src = baseMap.customImageUrl;
      img.onload = () => {
        customImgRef.current = img;
        setCustomImgLoaded((c) => c + 1);
        requestDraw();
      };
    }, [baseMap.customImageUrl]);

    useEffect(() => {
      requestDraw();
    }, [
      age,
      baseMap,
      mapStyle,
      galleryClean,
      darkMode,
      scenarioBounds,
      wargameOverlay,
      ageDiffOverlay,
      manifestBlooms,
      manifestGhosts,
      highlightedLogisticsPath,
      chokepointIds,
      supplyVisualMode,
      mapAnchor,
      runtimeConfig,
      cacheEpoch,
      activeGeoBox,
      intelPin,
      terrainPatches,
      activeTerrainPatchId,
      terrainPainterOpen,
      proposals,
      layers,
      selection,
      multiSelection,
      tool,
      placeKind,
      activeStampItem,
      drawLineCategory,
      drawZoneCategory,
      drawCoupledFrontMode,
      linkRelation,
      drawFaction,
      highlightFlaggedOnly,
      reliefLoaded,
      customImgLoaded,
    ]);

    useEffect(() => {
      if (tool !== 'drawLine' && tool !== 'drawZone') {
        draftPtsRef.current = [];
        setDraftCount(0);
      }
      if (tool !== 'measure') {
        measurePtsRef.current = [];
        setMeasurePts([]);
      }
      if (tool !== 'link') {
        linkStartRef.current = null;
        setLinkSourceLabel(null);
      }
      requestDraw();
    }, [tool]);

    const screenToWorld = (sx: number, sy: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return [0, 0] as [number, number];
      const rect = canvas.getBoundingClientRect();
      const cam = camRef.current;
      const wx = cam.x + (sx - rect.width / 2) / cam.k;
      const wy = cam.y + (sy - rect.height / 2) / cam.k;
      return [wx, wy] as [number, number];
    };

    const worldToScreen = (wx: number, wy: number, width: number, height: number, cam: Camera) => {
      return [
        (wx - cam.x) * cam.k + width / 2,
        (wy - cam.y) * cam.k + height / 2,
      ] as [number, number];
    };

    useImperativeHandle(ref, () => ({
      flyTo: (lon: number, lat: number, zoom: number) => {
        const [tx, ty] = lonLatToXY(lon, lat);
        const targetK = Math.max(0.28, Math.min(85, zoom * 0.58));
        animRef.current = {
          from: { ...camRef.current },
          to: { x: tx, y: ty, k: targetK },
          start: performance.now(),
          dur: 280,
        };
        requestDraw();
      },
      zoomBy: (factor: number) => {
        const cam = camRef.current;
        const minK = runtimeConfigRef.current?.minZoom ?? 0.19;
        const maxK = runtimeConfigRef.current?.maxZoom ?? 90;
        const nextK = Math.max(minK, Math.min(maxK, cam.k * factor));
        animRef.current = {
          from: { ...cam },
          to: { x: cam.x, y: cam.y, k: nextK },
          start: performance.now(),
          dur: 160,
        };
        requestDraw();
      },
      resetView: () => {
        const [tx, ty] = lonLatToXY(16.0, 38.2);
        animRef.current = {
          from: { ...camRef.current },
          to: { x: tx, y: ty, k: 0.72 },
          start: performance.now(),
          dur: 280,
        };
        requestDraw();
      },
      exportPng: () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const out = document.createElement('canvas');
        out.width = canvas.width;
        out.height = canvas.height;
        const ctx = out.getContext('2d')!;
        ctx.drawImage(canvas, 0, 0);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.fillStyle = 'rgba(20, 18, 16, 0.88)';
        ctx.fillRect(18, 18, 340, 54);
        ctx.strokeStyle = 'rgba(201, 159, 87, 0.6)';
        ctx.lineWidth = 1;
        ctx.strokeRect(18, 18, 340, 54);
        ctx.fillStyle = '#ebe3d5';
        ctx.font = '600 15px "Fraunces", Georgia, serif';
        ctx.fillText(ageRef.current.name, 30, 40);
        ctx.fillStyle = '#c99f57';
        ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(ageRef.current.meta.turnLabel, 30, 58);
        ctx.restore();

        const url = out.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `thrace-${ageRef.current.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
        a.click();
      },
      finishActiveDrawing: () => {
        const pts = draftPtsRef.current;
        if (toolRef.current === 'drawLine' && pts.length >= 2) onCommitLine([...pts]);
        else if (toolRef.current === 'drawZone' && pts.length >= 3) onCommitZone([...pts]);
        draftPtsRef.current = [];
        setDraftCount(0);
        requestDraw();
      },
      cancelActiveDrawing: () => {
        draftPtsRef.current = [];
        setDraftCount(0);
        requestDraw();
      },
      clearMeasurement: () => {
        measurePtsRef.current = [];
        setMeasurePts([]);
        requestDraw();
      },
      getViewportBounds: () => {
        const c = canvasRef.current;
        if (!c) return null;
        const w = c.clientWidth || 1200;
        const h = c.clientHeight || 800;
        const cam = camRef.current;
        const [minLon, maxLat] = xyToLonLat(cam.x - w / (2 * cam.k), cam.y - h / (2 * cam.k));
        const [maxLon, minLat] = xyToLonLat(cam.x + w / (2 * cam.k), cam.y + h / (2 * cam.k));
        return {
          minLon: Math.min(minLon, maxLon),
          maxLon: Math.max(minLon, maxLon),
          minLat: Math.min(minLat, maxLat),
          maxLat: Math.max(minLat, maxLat),
        };
      },
      getCamera: () => {
        const cam = camRef.current;
        const [lon, lat] = xyToLonLat(cam.x, cam.y);
        return { lon, lat, k: cam.k };
      },
      setCameraImmediate: (lon: number, lat: number, k: number) => {
        const [tx, ty] = lonLatToXY(lon, lat);
        const minK = runtimeConfigRef.current?.minZoom ?? 0.19;
        const maxK = runtimeConfigRef.current?.maxZoom ?? 90;
        animRef.current = null;
        camRef.current = { x: tx, y: ty, k: Math.max(minK, Math.min(maxK, k)) };
        requestDraw();
      },
    }));

    // Main render loop — TRUE NATIVE-DPI VECTOR RENDERING (zero blur/grain even at 90x zoom!)
    useEffect(() => {
      let rafId = 0;

      const drawFrame = (now: number) => {
        rafId = requestAnimationFrame(drawFrame);

        const cfg = runtimeConfigRef.current;
        const styleNow = mapStyleRef.current;
        const animateBiome = styleNow === 'biome' && cfg.animateWeatherFlows;
        const animateSupply =
          Boolean(cfg.animateSupplyFlows) ||
          Boolean(supplyVisualModeRef.current) ||
          Boolean(highlightedLogisticsPathRef.current) ||
          (chokepointIdsRef.current?.length ?? 0) > 0;

        if (animRef.current) {
          const { from, to, start, dur } = animRef.current;
          const t = Math.min(1, (now - start) / dur);
          const ease = 1 - Math.pow(1 - t, 3);
          camRef.current = {
            x: from.x + (to.x - from.x) * ease,
            y: from.y + (to.y - from.y) * ease,
            k: from.k + (to.k - from.k) * ease,
          };
          needsDrawRef.current = true;
          if (t >= 1) animRef.current = null;
        }

        const nowMs = Date.now();
        const animateBlooms = manifestBloomsRef.current.some((b) => nowMs - b.startedAt < BLOOM_MS);
        const animateGhosts = Boolean(manifestGhostsRef.current && manifestGhostsRef.current.length);
        const hasInteractiveWork = Boolean(needsDrawRef.current || animRef.current || animateBlooms || animateGhosts);
        if (!hasInteractiveWork) {
          if (!animateBiome && !animateSupply) return;
          // Cap passive ambient flow pulses to a smooth 30fps so idle CPU stays low
          if (now - lastAmbientDrawAtRef.current < 32) return;
          lastAmbientDrawAtRef.current = now;
        }
        needsDrawRef.current = false;

        const frameStart = performance.now();

        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return;

        const width = container.clientWidth;
        const height = container.clientHeight;
        if (!width || !height) return;

        const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
        if (
          canvas.width !== Math.round(width * dpr) ||
          canvas.height !== Math.round(height * dpr)
        ) {
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
        }

        const ctx = canvas.getContext('2d')!;
        ctx.save();
        ctx.scale(dpr, dpr);

        const cam = camRef.current;
        const prevCam = prevDrawnCamRef.current;
        if (cam.x !== prevCam.x || cam.y !== prevCam.y || cam.k !== prevCam.k) {
          prevDrawnCamRef.current = { x: cam.x, y: cam.y, k: cam.k };
          lastCamMoveAtRef.current = now;
          if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = window.setTimeout(() => {
            settleTimerRef.current = null;
            needsDrawRef.current = true;
          }, 110);
        }
        const isInteracting =
          Boolean(animRef.current) ||
          dragRef.current?.mode === 'pan' ||
          now - lastCamMoveAtRef.current < 95;

        const L = layersRef.current;
        const A = ageRef.current;
        const sel = selectionRef.current;
        const flagFocus = highlightFlaggedRef.current;
        const geo = getCompiledGeo();

        // Scale bar + zoom indicator updated directly via DOM refs (zero React re-renders while zooming!)
        const pxPerKmScreen = PX_PER_KM * cam.k;
        const niceKms = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
        let chosenKm = 200;
        for (const km of niceKms) {
          if (km * pxPerKmScreen >= 68) {
            chosenKm = km;
            break;
          }
        }
        const barPx = Math.round(chosenKm * pxPerKmScreen);
        const scaleLbl = `${chosenKm} km`;
        const zStr = `${cam.k >= 10 ? Math.round(cam.k) : cam.k.toFixed(1)}×`;
        const lastHud = lastHudReadoutRef.current;
        if (lastHud.px !== barPx || lastHud.label !== scaleLbl) {
          lastHud.px = barPx;
          lastHud.label = scaleLbl;
          if (scaleBarDomRef.current) {
            scaleBarDomRef.current.style.width = `${Math.min(140, Math.max(40, barPx))}px`;
          }
          if (scaleLabelDomRef.current) {
            scaleLabelDomRef.current.textContent = scaleLbl;
          }
        }
        if (lastHud.zStr !== zStr) {
          lastHud.zStr = zStr;
          if (zoomLabelDomRef.current) {
            zoomLabelDomRef.current.textContent = zStr;
          }
        }

        // 1 & 2. HIGH-SPEED OFFSCREEN-CACHED BASE MAP (1 GPU drawImage blit = locked 60 FPS!)
        const bm = baseMapRef.current;
        const style = styleNow;
        const isDarkTheme = darkModeRef.current;
        const cleanShowcase = (style === 'gallery' || style === 'imperial') && galleryCleanRef.current;
        let bakedMeta = { key: 'blank', width: 0, height: 0, bakeMs: 0 };

        if (bm.preset === 'blank_canvas') {
          ctx.fillStyle = isDarkTheme
            ? '#131a23'
            : style === 'resource'
            ? '#2c3944'
            : style === 'maritime'
            ? '#f2f2ea'
            : '#ebe4d6';
          ctx.fillRect(0, 0, width, height);
          if (customImgRef.current) {
            ctx.save();
            ctx.translate(width / 2 - cam.x * cam.k, height / 2 - cam.y * cam.k);
            ctx.scale(cam.k, cam.k);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = isInteracting ? 'medium' : 'high';
            ctx.drawImage(customImgRef.current, 0, 0, PROJ.vw, PROJ.vh);
            ctx.restore();
          }
        } else {
          // Outer ocean backdrop beyond baked canvas edges so zooming super far out stays seamless
          ctx.fillStyle =
            style === 'warroom'
              ? '#09111a'
              : style === 'satellite_ops'
              ? '#102233'
              : style === 'pastel_relief'
              ? '#141c27'
              : isDarkTheme
              ? style === 'maritime'
                ? '#0e151e'
                : style === 'resource'
                ? '#0b1118'
                : style === 'biome'
                ? '#13222e'
                : style === 'imperial'
                ? '#13222b'
                : style === 'gallery'
                ? '#111a22'
                : '#151d26'
              : style === 'imperial'
              ? '#3d6373'
              : style === 'maritime'
              ? '#f2f2ea'
              : style === 'resource'
              ? '#212e39'
              : style === 'biome'
              ? '#5a849e'
              : style === 'gallery'
              ? '#6e8ea1'
              : '#9bb0bd';
          ctx.fillRect(0, 0, width, height);

          const baked = getBakedBaseMap({
            geo,
            style,
            quality: cfg.baseMapQuality,
            reliefImg: reliefImgRef.current,
            showRelief: L.relief,
            showHydro: L.hydro,
            showWorldBorders: L.worldBorders,
            cleanShowcase,
            darkMode: isDarkTheme,
          });
          bakedMeta = {
            key: baked.key,
            width: baked.width,
            height: baked.height,
            bakeMs: baked.bakeMs,
          };

          // Single high-res blit of the seamless continent
          ctx.save();
          ctx.translate(width / 2 - cam.x * cam.k, height / 2 - cam.y * cam.k);
          ctx.scale(cam.k, cam.k);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = isInteracting ? 'medium' : 'high';
          ctx.drawImage(baked.canvas, -BAKE_PAD_X, -BAKE_PAD_Y, BAKE_WORLD_W, BAKE_WORLD_H);
          ctx.restore();

          // Live High-Res Satellite / Topo / Relief Tile Underlay for satellite_ops (defers network fetches during fast pan/zoom)
          if (style === 'satellite_ops') {
            drawTileUnderlay({
              ctx,
              style: cfg.satelliteUnderlayLayer || 'satellite',
              width,
              height,
              cam,
              alpha: 0.94,
              deferFetch: isInteracting,
              onTileReady: () => {
                needsDrawRef.current = true;
              },
            });
          }

          // Regional High-Res Painted Terrain Art Patches (DEM + OSM / Atlas Relief + user brush)
          const tPatches = terrainPatchesRef.current;
          if (tPatches && tPatches.length > 0) {
            ctx.save();
            ctx.translate(width / 2 - cam.x * cam.k, height / 2 - cam.y * cam.k);
            ctx.scale(cam.k, cam.k);
            drawTerrainArtPatches(
              ctx,
              tPatches,
              style,
              isDarkTheme,
              lonLatToXY,
              cam,
              activeTerrainPatchIdRef.current,
              Boolean(terrainPainterOpenRef.current)
            );
            ctx.restore();
          }

          // Unified Overscanned Native-DPI Zoom Detail Cache (1:1 paper/linen grain, wave ripples,
          // ridge hachures, deep-zoom survey graticules, borders, rivers & fine coastlines).
          // Renders ONCE per settled viewport and GPU-blits at 60 FPS during pan/zoom/animation!
          drawCachedHighZoomArtDetail({
            ctx,
            mapStyle: style,
            darkMode: isDarkTheme,
            cam,
            width,
            height,
            dpr,
            compiledGeo: geo,
            showWorldBorders: L.worldBorders,
            showHydro: L.hydro,
            minZoom: Math.min(cfg.detailVectorZoom, 1.35),
            isInteracting,
          });

          // Style-specific lightweight screen-space overlays:
          // A. Admiralty Chart, Painted Folio & Grand Strategy Folio Compass Roses / Rhumb Lines
          if (style === 'maritime' || style === 'gallery' || style === 'imperial') {
            const roses: [number, number, number][] = [
              [-13.8, 34.5, 34], // North Atlantic Rose
              [18.8, 35.2, 24], // Central Mediterranean Rose
              [55.5, 19.2, 26], // Arabian Sea Rose
            ];
            for (const [rlon, rlat, rad] of roses) {
              const [wx, wy] = lonLatToXY(rlon, rlat);
              const [rx, ry] = worldToScreen(wx, wy, width, height, cam);
              if (rx < -200 || rx > width + 200 || ry < -200 || ry > height + 200) continue;
              drawCompassRose(
                ctx,
                rx,
                ry,
                rad,
                style === 'maritime' ? '#496a7d' : style === 'imperial' ? '#8c6936' : '#63533d',
                style === 'maritime' ? '#2c5268' : style === 'imperial' ? '#c99b49' : '#9c783e',
                style === 'maritime' || style === 'imperial',
                width,
                height
              );
            }
          }

          // A2. War Room Command: Cached Subtle Operational Table Vignette
          if (style === 'warroom') {
            let vig = warroomVignetteCacheRef.current;
            if (!vig || vig.w !== width || vig.h !== height) {
              const grad = ctx.createRadialGradient(
                width * 0.5,
                height * 0.5,
                Math.min(width, height) * 0.34,
                width * 0.5,
                height * 0.5,
                Math.max(width, height) * 0.72
              );
              grad.addColorStop(0, 'rgba(0,0,0,0)');
              grad.addColorStop(1, 'rgba(4, 8, 14, 0.42)');
              vig = { w: width, h: height, grad };
              warroomVignetteCacheRef.current = vig;
            }
            ctx.fillStyle = vig.grad;
            ctx.fillRect(0, 0, width, height);
          }

          // B. Biomes, Water & Weather: Ocean Currents & Prevailing Wind Streamlines
          if (style === 'biome') {
            ctx.save();
            const dashShift = animateBiome ? -(now * 0.018) % 24 : 0;
            for (const st of WEATHER_STREAMS) {
              const spts = st.pts.map(([lon, lat]) => {
                const [wx, wy] = lonLatToXY(lon, lat);
                return worldToScreen(wx, wy, width, height, cam);
              });
              ctx.beginPath();
              spts.forEach(([sx, sy], i) => {
                if (i === 0) ctx.moveTo(sx, sy);
                else {
                  const [px, py] = spts[i - 1];
                  ctx.quadraticCurveTo(px, py, (px + sx) / 2, (py + sy) / 2);
                }
              });
              const last = spts[spts.length - 1];
              ctx.lineTo(last[0], last[1]);

              const isWarm = st.kind === 'warm_current';
              const isCold = st.kind === 'cold_current';
              ctx.strokeStyle = isWarm
                ? 'rgba(232, 168, 108, 0.56)'
                : isCold
                ? 'rgba(176, 224, 242, 0.56)'
                : 'rgba(248, 245, 236, 0.48)';
              ctx.lineWidth = isWarm || isCold ? 2.2 : 1.5;
              ctx.setLineDash(isWarm || isCold ? [14, 10] : [8, 10]);
              ctx.lineDashOffset = dashShift;
              ctx.stroke();
              ctx.setLineDash([]);

              // Directional arrowhead at end
              if (spts.length >= 2) {
                const prev = spts[spts.length - 2];
                const ang = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
                ctx.beginPath();
                ctx.moveTo(last[0], last[1]);
                ctx.lineTo(last[0] - 8 * Math.cos(ang - 0.45), last[1] - 8 * Math.sin(ang - 0.45));
                ctx.lineTo(last[0] - 8 * Math.cos(ang + 0.45), last[1] - 8 * Math.sin(ang + 0.45));
                ctx.closePath();
                ctx.fillStyle = ctx.strokeStyle;
                ctx.fill();
              }

              // Subtle current/wind label
              if (cam.k < 2.4 && cfg.labelDensity !== 'minimal') {
                const mid = spts[Math.floor(spts.length / 2)];
                ctx.font = 'italic 600 9.5px "Plus Jakarta Sans", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillStyle = isWarm
                  ? 'rgba(255, 236, 210, 0.84)'
                  : 'rgba(244, 250, 252, 0.78)';
                ctx.fillText(st.label, mid[0], mid[1] - 6);
              }
            }
            ctx.restore();
          }

          // C. Resources & Trade: Province Callouts (Oil, Iron/Coal, Grain, Timber)
          if (style === 'resource' && cam.k < 4.5) {
            ctx.save();
            const resColors: Record<string, string> = {
              oil: '#e8b352',
              mineral: '#8ab8df',
              grain: '#92c98c',
              timber: '#6eb592',
            };
            for (const p of RESOURCE_PROVINCES) {
              const [wx, wy] = lonLatToXY(p.lon, p.lat);
              const [sx, sy] = worldToScreen(wx, wy, width, height, cam);
              if (sx < -90 || sx > width + 90 || sy < -30 || sy > height + 30) continue;
              const col = resColors[p.kind];
              ctx.beginPath();
              ctx.moveTo(sx, sy - 4);
              ctx.lineTo(sx + 4, sy);
              ctx.lineTo(sx, sy + 4);
              ctx.lineTo(sx - 4, sy);
              ctx.closePath();
              ctx.fillStyle = col;
              ctx.fill();

              if (cfg.labelDensity !== 'minimal' || cam.k >= 0.85) {
                ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillStyle = col;
                ctx.fillText(p.name, sx, sy + 6);
              }
            }
            ctx.restore();
          }
        }

        const toScr = (lon: number, lat: number) => {
          const [wx, wy] = lonLatToXY(lon, lat);
          return worldToScreen(wx, wy, width, height, cam);
        };

        // 3. Adaptive Graticule (refines from 5° -> 1° -> 0.25° as you zoom deep!)
        if (L.graticule) {
          const step = cam.k > 24 ? 0.25 : cam.k > 8 ? 1 : cam.k > 2.5 ? 2 : 5;
          ctx.save();
          ctx.strokeStyle = 'rgba(48, 39, 28, 0.14)';
          ctx.lineWidth = 0.75;
          const [minLon, maxLat] = xyToLonLat(
            cam.x - width / (2 * cam.k),
            cam.y - height / (2 * cam.k)
          );
          const [maxLon, minLat] = xyToLonLat(
            cam.x + width / (2 * cam.k),
            cam.y + height / (2 * cam.k)
          );
          const startLon = Math.floor(minLon / step) * step;
          const startLat = Math.floor(minLat / step) * step;
          ctx.beginPath();
          for (let lon = startLon; lon <= maxLon + step; lon += step) {
            const [sx] = toScr(lon, 40);
            ctx.moveTo(sx, 0);
            ctx.lineTo(sx, height);
          }
          for (let lat = startLat; lat <= maxLat + step; lat += step) {
            const [, sy] = toScr(15, lat);
            ctx.moveTo(0, sy);
            ctx.lineTo(width, sy);
          }
          ctx.stroke();
          ctx.restore();
        }

        // 3b. Dynamic Age-Aware Faction Control Shading (never freezes Year 124 onto other Ages!)
        if (L.control && !cleanShowcase && style !== 'biome') {
          const baseAlpha = isDarkTheme
            ? 0.22
            : style === 'resource'
            ? 0.2
            : style === 'gallery'
            ? 0.1
            : 0.14;
          const isThrace124 = bm.preset === 'thrace_med' && A.meta.year === 124;

          ctx.save();
          if (bm.preset !== 'blank_canvas') {
            ctx.translate(width / 2 - cam.x * cam.k, height / 2 - cam.y * cam.k);
            ctx.scale(cam.k, cam.k);
            const landClip = new Path2D();
            landClip.addPath(geo.worldCombined);
            landClip.addPath(geo.landCombined);
            ctx.clip(landClip);
          }

          const fillWorldPoly = (pts: LonLat[], color: string, alpha: number) => {
            if (pts.length < 3) return;
            ctx.beginPath();
            if (bm.preset !== 'blank_canvas') {
              pts.forEach((pt, idx) => {
                const [wx, wy] = lonLatToXY(pt[0], pt[1]);
                if (idx === 0) ctx.moveTo(wx, wy);
                else ctx.lineTo(wx, wy);
              });
            } else {
              pts.forEach((pt, idx) => {
                const [sx, sy] = toScr(pt[0], pt[1]);
                if (idx === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
              });
            }
            ctx.closePath();
            ctx.fillStyle = color;
            ctx.globalAlpha = style === 'imperial' ? Math.min(0.32, alpha * 1.45) : style === 'warroom' ? Math.min(0.28, alpha * 1.35) : alpha;
            ctx.fill();
            // Grand Strategy Folio & War Room double-lined political borders
            if (style === 'imperial' || style === 'warroom') {
              const invK = bm.preset !== 'blank_canvas' ? 1 / Math.max(0.2, cam.k) : 1;
              ctx.strokeStyle = color;
              ctx.globalAlpha = style === 'imperial' ? 0.58 : 0.72;
              ctx.lineWidth = (style === 'imperial' ? 4.2 : 3.2) * invK;
              ctx.stroke();
              ctx.globalAlpha = style === 'imperial' ? 0.92 : 0.96;
              ctx.lineWidth = 1.25 * invK;
              ctx.stroke();
            }
          };

          if (isThrace124) {
            for (const key of ['turkey', 'compact', 'greece'] as const) {
              const poly = CLOSURE_POLYS[key];
              if (poly?.length) fillWorldPoly(poly, FACTION_COLORS[key], baseAlpha);
            }
          } else {
            // Derive territory wash strictly from the active Age's tiers, sided zones & coupled fronts
            for (const z of A.zones) {
              if (!z.pts || z.pts.length < 3) continue;
              if (z.category === 'tier') {
                const tierWeight =
                  z.subtype === 'full'
                    ? 1.0
                    : z.subtype === 'inner'
                    ? 0.7
                    : z.subtype === 'outer'
                    ? 0.45
                    : 0.3;
                fillWorldPoly(z.pts, FACTION_COLORS.compact, baseAlpha * tierWeight);
              } else if (z.side && z.side !== 'plan') {
                fillWorldPoly(z.pts, z.color || FACTION_COLORS[z.side] || '#6d4f9c', baseAlpha);
              }
            }
            for (const cf of A.coupledFronts || []) {
              const { leftPoly, rightPoly } = buildCoupledFrontPolygons(cf);
              if (leftPoly.length >= 3 && cf.leftSide) {
                fillWorldPoly(
                  leftPoly,
                  FACTION_COLORS[cf.leftSide] || '#6d4f9c',
                  cf.leftSide === 'plan' ? baseAlpha * 0.45 : baseAlpha * 0.9
                );
              }
              if (rightPoly.length >= 3 && cf.rightSide) {
                fillWorldPoly(
                  rightPoly,
                  FACTION_COLORS[cf.rightSide] || '#b8502b',
                  cf.rightSide === 'plan' ? baseAlpha * 0.45 : baseAlpha * 0.9
                );
              }
            }
          }
          ctx.restore();
        }

        const isDarkStyle = isDarkMapStyle(style, isDarkTheme);

        // 4. Zones (softened / hidden in Painted Folio Clean Art mode)
        if (!cleanShowcase) for (const z of A.zones) {
          if (z.category === 'tier' && !L.tiers) continue;
          if (z.category === 'legion' && !L.legions) continue;
          if (z.category === 'zone' && !L.zones) continue;
          if (z.category === 'fourthZone' && !L.fourth) continue;
          if (z.category === 'agri' && !L.agri) continue;

          const isSel = sel?.kind === 'zone' && sel.id === z.id;
          const isFlagged = Boolean(z.reviewStatus && z.reviewStatus !== 'canon');
          const dimmed = flagFocus && !isFlagged && !isSel;

          if (z.category === 'agri' && z.center) {
            const [sx, sy] = toScr(z.center[0], z.center[1]);
            if (sx < -150 || sx > width + 150 || sy < -100 || sy > height + 100) continue;
            ctx.save();
            if (dimmed) ctx.globalAlpha = 0.2;
            ctx.fillStyle = isSel ? 'rgba(201, 159, 87, 0.3)' : 'rgba(98, 128, 64, 0.16)';
            ctx.strokeStyle = isSel ? '#c99f57' : 'rgba(72, 102, 46, 0.48)';
            ctx.lineWidth = isSel ? 2 : 1;
            ctx.beginPath();
            ctx.ellipse(
              sx,
              sy,
              Math.max(22, Math.min(180, 18 * cam.k)),
              Math.max(12, Math.min(100, 10 * cam.k)),
              -0.15,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.stroke();
            if (cam.k >= 0.9) {
              ctx.fillStyle = '#364d24';
              ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(z.label, sx, sy);
            }
            ctx.restore();
            if (L.reviewFlags && isFlagged) drawReviewBadge(ctx, sx + 18, sy - 10, z.reviewStatus);
            continue;
          }

          if (!z.pts || z.pts.length < 3) continue;
          const spts = z.pts.map((p) => toScr(p[0], p[1]));
          ctx.save();
          ctx.beginPath();
          spts.forEach(([sx, sy], i) => {
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.closePath();

          if (z.category === 'tier') {
            const st = TIER_STYLES[z.subtype || 'outer'] || { o: 0.16, c: '#7a63a8' };
            ctx.fillStyle = st.c;
            ctx.globalAlpha = dimmed ? 0.05 : isSel ? Math.min(0.45, st.o + 0.14) : st.o;
            ctx.fill();
            ctx.globalAlpha = dimmed ? 0.12 : isSel ? 0.95 : 0.45;
            ctx.strokeStyle = isSel ? '#c99f57' : st.c;
            ctx.lineWidth = isSel ? 2 : 1;
            ctx.stroke();
          } else if (z.category === 'legion') {
            const col = z.color || '#5a4a86';
            ctx.fillStyle = col;
            ctx.globalAlpha = dimmed ? 0.03 : isSel ? 0.2 : 0.08;
            ctx.fill();
            ctx.globalAlpha = dimmed ? 0.15 : 0.78;
            ctx.strokeStyle = isSel ? '#c99f57' : col;
            ctx.lineWidth = isSel ? 2.4 : 1.5;
            ctx.setLineDash([7, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          } else if (z.category === 'fourthZone') {
            const st = FOURTH_STYLES[z.subtype || 'chronic'] || {
              o: 0.14,
              c: '#6a1a2a',
              s: '#8a2a3a',
            };
            ctx.fillStyle = st.c;
            ctx.globalAlpha = dimmed ? 0.04 : isSel ? 0.34 : st.o + 0.06;
            ctx.fill();
            ctx.globalAlpha = dimmed ? 0.2 : 0.85;
            ctx.strokeStyle = isSel ? '#c99f57' : st.s;
            ctx.lineWidth = isSel ? 2.2 : 1.3;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          } else if (z.subtype === 'operating_area' || isNonAlignedFaction(z.side)) {
            // Soft diagonal hatched operating area for tribes, guerrillas, pirates & local gangs
            const opCol = z.color || (z.side ? FACTION_COLORS[z.side] : undefined) || '#7c5c3e';
            ctx.fillStyle = opCol;
            ctx.globalAlpha = dimmed ? 0.03 : isSel ? 0.2 : isDarkStyle ? 0.14 : 0.08;
            ctx.fill();

            ctx.save();
            ctx.clip();
            let minX = Infinity,
              minY = Infinity,
              maxX = -Infinity,
              maxY = -Infinity;
            for (const [px, py] of spts) {
              if (px < minX) minX = px;
              if (px > maxX) maxX = px;
              if (py < minY) minY = py;
              if (py > maxY) maxY = py;
            }
            const span = maxY - minY;
            const step = 10;
            ctx.strokeStyle = opCol;
            ctx.lineWidth = 1.05;
            ctx.globalAlpha = dimmed ? 0.08 : isSel ? 0.45 : isDarkStyle ? 0.34 : 0.26;
            ctx.beginPath();
            for (let x = minX - span; x <= maxX + span; x += step) {
              ctx.moveTo(x, minY);
              ctx.lineTo(x + span, maxY);
            }
            ctx.stroke();
            ctx.restore();

            ctx.globalAlpha = dimmed ? 0.2 : isSel ? 0.95 : 0.78;
            ctx.strokeStyle = isSel ? '#d4b16e' : opCol;
            ctx.lineWidth = isSel ? 2.2 : 1.5;
            ctx.setLineDash([6, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            ctx.fillStyle = '#38576b';
            ctx.globalAlpha = dimmed ? 0.04 : isSel ? 0.26 : 0.11;
            ctx.fill();
            ctx.globalAlpha = dimmed ? 0.18 : 0.72;
            ctx.strokeStyle = isSel ? '#c99f57' : '#314f63';
            ctx.lineWidth = isSel ? 2 : 1.2;
            ctx.setLineDash([5, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          const cLonLat = polygonCentroid(z.pts);
          const [cx, cy] = toScr(cLonLat[0], cLonLat[1]);
          if (cam.k >= 0.72 && cx >= -80 && cx <= width + 80 && cy >= -40 && cy <= height + 40) {
            ctx.globalAlpha = dimmed ? 0.25 : 0.94;
            ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3;
            ctx.strokeStyle = isDarkStyle
              ? 'rgba(15, 21, 29, 0.88)'
              : 'rgba(235, 226, 208, 0.86)';
            ctx.strokeText(z.label, cx, cy);
            ctx.fillStyle = isDarkStyle
              ? z.category === 'fourthZone'
                ? '#e39aa6'
                : '#dfd8ca'
              : z.category === 'fourthZone'
              ? '#5c1828'
              : '#2a241c';
            ctx.fillText(z.label, cx, cy);
          }
          ctx.restore();

          if (L.reviewFlags && isFlagged) {
            drawReviewBadge(ctx, cx, cy - 15, z.reviewStatus);
          }
        }

        // 4b. Shared-Arc Coupled Frontlines (One drag expands one side & pulls the opposing side!)
        if (L.coupledFronts && (A.coupledFronts || []).length > 0) {
          for (const cf of A.coupledFronts) {
            const { leftPoly, rightPoly } = buildCoupledFrontPolygons(cf);
            const isSel = sel?.kind === 'coupledFront' && sel.id === cf.id;
            const isFlagged = Boolean(cf.reviewStatus && cf.reviewStatus !== 'canon');
            const dimmed = flagFocus && !isFlagged && !isSel;

            const drawSector = (poly: LonLat[], side: string, label: string) => {
              if (poly.length < 3) return;
              const spts = poly.map((p) => toScr(p[0], p[1]));
              const col = FACTION_COLORS[side] || '#6d4f9c';
              ctx.save();
              ctx.beginPath();
              spts.forEach(([sx, sy], i) => {
                if (i === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
              });
              ctx.closePath();
              ctx.fillStyle = col;
              ctx.globalAlpha = dimmed ? 0.04 : isSel ? 0.22 : 0.13;
              ctx.fill();
              ctx.strokeStyle = col;
              ctx.globalAlpha = dimmed ? 0.12 : 0.4;
              ctx.lineWidth = 1;
              ctx.setLineDash([4, 4]);
              ctx.stroke();
              ctx.setLineDash([]);

              if (cam.k >= 1.35) {
                const c = polygonCentroid(poly);
                const [cx, cy] = toScr(c[0], c[1]);
                ctx.globalAlpha = dimmed ? 0.25 : 0.85;
                ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineWidth = 2.8;
                ctx.strokeStyle = 'rgba(240, 232, 215, 0.88)';
                ctx.strokeText(label, cx, cy);
                ctx.fillStyle = col;
                ctx.fillText(label, cx, cy);
              }
              ctx.restore();
            };

            drawSector(leftPoly, cf.leftSide, cf.leftLabel);
            drawSector(rightPoly, cf.rightSide, cf.rightLabel);

            // Bold shared front seam
            if (cf.arcPts.length >= 2) {
              const arcScr = cf.arcPts.map((p) => toScr(p[0], p[1]));
              ctx.save();
              if (dimmed) ctx.globalAlpha = 0.25;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';

              if (isSel) {
                ctx.strokeStyle = 'rgba(229, 190, 116, 0.85)';
                ctx.lineWidth = 8.5;
                ctx.beginPath();
                arcScr.forEach(([sx, sy], i) => (i === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy)));
                ctx.stroke();
              }

              ctx.strokeStyle = '#1b1815';
              ctx.lineWidth = 4.4;
              ctx.beginPath();
              arcScr.forEach(([sx, sy], i) => (i === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy)));
              ctx.stroke();

              ctx.strokeStyle = '#e5be74';
              ctx.lineWidth = 2;
              ctx.setLineDash([7, 4]);
              ctx.beginPath();
              arcScr.forEach(([sx, sy], i) => (i === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy)));
              ctx.stroke();
              ctx.setLineDash([]);

              // Always show subtle draggable knot handles along the shared seam when zoomed in or selected
              if (isSel || cam.k >= 1.8) {
                arcScr.forEach(([sx, sy], idx) => {
                  ctx.fillStyle = isSel ? '#e5be74' : '#f4ebd9';
                  ctx.strokeStyle = '#141210';
                  ctx.lineWidth = 1.6;
                  ctx.beginPath();
                  ctx.arc(sx, sy, isSel ? 5.5 : 3.8, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();

                  if (isSel && idx < arcScr.length - 1) {
                    const [nx, ny] = arcScr[idx + 1];
                    if (Math.hypot(nx - sx, ny - sy) > 26) {
                      ctx.fillStyle = 'rgba(20, 18, 16, 0.8)';
                      ctx.strokeStyle = '#e5be74';
                      ctx.lineWidth = 1.1;
                      ctx.beginPath();
                      ctx.arc((sx + nx) / 2, (sy + ny) / 2, 3.6, 0, Math.PI * 2);
                      ctx.fill();
                      ctx.stroke();
                    }
                  }
                });
              }

              const mid = arcScr[Math.floor(arcScr.length / 2)];
              if (L.reviewFlags && isFlagged) {
                drawReviewBadge(ctx, mid[0], mid[1] - 12, cf.reviewStatus);
              }
              ctx.restore();
            }
          }
        }

        // 5. Aegean Picket (Mediterranean preset only; active chain gated to Thrace era or minefields)
        if (L.picket && bm.preset === 'thrace_med') {
          ctx.save();
          if (flagFocus) ctx.globalAlpha = 0.25;
          ctx.fillStyle = 'rgba(130, 114, 86, 0.4)';
          ctx.strokeStyle = '#5c4d39';
          ctx.lineWidth = 0.9;
          for (const [key, rxDeg, ryDeg] of ISLANDS) {
            const coord = PLACES_LOOKUP[key];
            if (!coord) continue;
            const [sx, sy] = toScr(coord[0], coord[1]);
            const rx = Math.max(3, rxDeg * PROJ.kx * PROJ.sc * cam.k * 0.45);
            const ry = Math.max(2, ryDeg * PROJ.sc * cam.k * 0.45);
            ctx.beginPath();
            ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          const hasActivePicketEra =
            A.meta.year >= 120 || A.nodes.some((n) => n.category === 'mine');
          if (hasActivePicketEra) {
            const picketPts = PICKET_KEYS.map((k) => PLACES_LOOKUP[k]).filter(Boolean);
            if (picketPts.length >= 2) {
              ctx.beginPath();
              picketPts.forEach((p, idx) => {
                const [sx, sy] = toScr(p[0], p[1]);
                if (idx === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
              });
              ctx.strokeStyle = '#2d5b76';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([6, 4]);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }
          ctx.restore();
        }

        // 6. Range Rings
        if (L.airRings) {
          ctx.save();
          ctx.strokeStyle = 'rgba(46, 97, 134, 0.34)';
          ctx.fillStyle = 'rgba(46, 97, 134, 0.04)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          for (const n of A.nodes) {
            if (n.category !== 'airfield') continue;
            const [sx, sy] = toScr(n.lon, n.lat);
            const r = (n.radiusKm || 100) * pxPerKmScreen;
            if (sx + r < 0 || sx - r > width || sy + r < 0 || sy - r > height) continue;
            ctx.beginPath();
            ctx.arc(sx, sy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }

        if (L.depotRings) {
          ctx.save();
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          for (const n of A.nodes) {
            if (n.category !== 'depot') continue;
            const [sx, sy] = toScr(n.lon, n.lat);
            const r = (n.radiusKm || 90) * pxPerKmScreen;
            if (sx + r < 0 || sx - r > width || sy + r < 0 || sy - r > height) continue;
            ctx.strokeStyle = SERV_COLORS[n.subtype || 'depot'] || '#6a5a3a';
            ctx.globalAlpha = 0.42;
            ctx.beginPath();
            ctx.arc(sx, sy, r, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }

        if (L.units) {
          ctx.save();
          for (const u of A.units) {
            if (u.isDraft && !L.drafts) continue;
            if (!u.showRing || !u.rangeKm) continue;
            const [sx, sy] = toScr(u.lon, u.lat);
            const r = u.rangeKm * pxPerKmScreen;
            const col = FACTION_COLORS[u.side] || '#6d4f9c';
            ctx.strokeStyle = col;
            ctx.fillStyle = col;
            ctx.globalAlpha = 0.07;
            ctx.beginPath();
            ctx.arc(sx, sy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 0.65;
            ctx.lineWidth = 1.25;
            ctx.setLineDash([5, 3]);
            ctx.stroke();
          }
          ctx.restore();
        }

        const tScale = cfg.textScale ?? 1.0;
        const mScale = cfg.markerScale ?? 1.0;
        const lScale = cfg.lineWidthScale ?? 1.0;
        const ovAlpha = cfg.overlayOpacity ?? 1.0;

        // 7. Lines
        for (const l of A.lines) {
          if (l.pts.length < 2) continue;
          if (l.category === 'front' && !L.fronts) continue;
          if (l.category === 'axis' && !L.axis) continue;
          if (l.category === 'supply' && !L.supply) continue;
          if (l.category === 'border' && !L.borders) continue;
          if (l.category === 'rail' && !L.rail) continue;
          if (l.category === 'route' && !L.routes) continue;
          if (l.category === 'cargo' && !L.cargo) continue;
          if (l.category === 'oilFlow' && !L.oil) continue;
          if (l.category === 'fourthPack' && !L.fourth) continue;
          if (l.category === 'houseLine' && !L.houses) continue;
          if (l.category === 'draftLine' && !L.drafts) continue;

          const spts = l.pts.map((p) => toScr(p[0], p[1]));
          const isSel = sel?.kind === 'line' && sel.id === l.id;
          const isFlagged = Boolean(l.reviewStatus && l.reviewStatus !== 'canon');
          const dimmed = flagFocus && !isFlagged && !isSel;

          ctx.save();
          if (dimmed) ctx.globalAlpha = 0.2;
          else ctx.globalAlpha = Math.max(0.3, ovAlpha);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          const strokePath = () => {
            ctx.beginPath();
            spts.forEach(([sx, sy], i) => {
              if (i === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            });
            ctx.stroke();
          };

          if (isSel) {
            ctx.strokeStyle = 'rgba(229, 190, 116, 0.78)';
            ctx.lineWidth = 7 * lScale;
            strokePath();
          }

          if (l.category === 'front') {
            ctx.strokeStyle = FACTION_COLORS[l.side || 'turkey'] || '#b8502b';
            ctx.lineWidth = 2.8 * lScale;
            strokePath();
          } else if (l.category === 'axis') {
            const col = FACTION_COLORS[l.side || 'compact'] || '#6d4f9c';
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.4 * lScale;
            ctx.setLineDash([9, 4]);
            strokePath();
            ctx.setLineDash([]);
            const [x1, y1] = spts[spts.length - 2];
            const [x2, y2] = spts[spts.length - 1];
            const ang = Math.atan2(y2 - y1, x2 - x1);
            ctx.fillStyle = col;
            const head = 11 * Math.max(0.85, Math.sqrt(lScale));
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - head * Math.cos(ang - 0.42), y2 - head * Math.sin(ang - 0.42));
            ctx.lineTo(x2 - head * Math.cos(ang + 0.42), y2 - head * Math.sin(ang + 0.42));
            ctx.closePath();
            ctx.fill();
          } else if (l.category === 'supply') {
            ctx.strokeStyle = '#c44b84';
            ctx.lineWidth = 2.4 * lScale;
            ctx.setLineDash([6, 4]);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'border') {
            ctx.strokeStyle = isDarkStyle ? '#9db0c4' : '#473623';
            ctx.lineWidth = 1.9 * lScale;
            ctx.setLineDash([8, 4, 2, 4]);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'rail') {
            ctx.strokeStyle = isDarkStyle ? '#9aa9ba' : '#3b3329';
            ctx.lineWidth = 1.5 * lScale;
            strokePath();
            ctx.lineWidth = 4.2 * lScale;
            ctx.setLineDash([1.2, 6]);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'route') {
            const isSea = l.subtype === 'sea';
            ctx.strokeStyle = isSea ? (isDarkStyle ? '#6da9cc' : '#285a7a') : (isDarkStyle ? '#cfa269' : '#855a2c');
            ctx.lineWidth = (isSea ? 1.5 : 1.7) * lScale;
            ctx.setLineDash(isSea ? [6, 5] : l.subtype === 'build' ? [2, 4] : []);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'cargo') {
            ctx.strokeStyle = CARGO_COLORS[l.subtype || 'crude'] || '#5b5224';
            ctx.lineWidth = 2.2 * lScale;
            ctx.setLineDash([10, 4]);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'oilFlow') {
            ctx.strokeStyle = OIL_COLORS.flow || '#916d22';
            ctx.lineWidth = 2 * lScale;
            ctx.setLineDash([7, 4]);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'fourthPack') {
            ctx.strokeStyle = '#7b2236';
            ctx.lineWidth = 1.8 * lScale;
            ctx.setLineDash([3, 4]);
            strokePath();
            ctx.setLineDash([]);
          } else if (l.category === 'houseLine') {
            ctx.strokeStyle =
              l.subtype === 'column' ? '#8c3128' : l.subtype === 'quiet' ? '#49526e' : '#9c6c36';
            ctx.lineWidth = (l.subtype === 'guarantee' ? 2.2 : 1.7) * lScale;
            ctx.setLineDash(l.subtype === 'quiet' ? [2, 5] : [7, 3]);
            strokePath();
            ctx.setLineDash([]);
          } else {
            ctx.strokeStyle = '#c99f57';
            ctx.lineWidth = 2.4 * lScale;
            ctx.setLineDash([6, 4]);
            strokePath();
            ctx.setLineDash([]);
          }

          const mid = spts[Math.floor(spts.length / 2)];
          if ((cam.k >= 1.8 || isSel || isFlagged) && l.label) {
            ctx.font = scaleFontSpec('600 9.5px "Plus Jakarta Sans", sans-serif', tScale);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineWidth = 3;
            ctx.strokeStyle = isDarkStyle ? 'rgba(13, 19, 27, 0.92)' : 'rgba(240, 232, 215, 0.88)';
            ctx.strokeText(l.label, mid[0], mid[1] - 5);
            ctx.fillStyle = isDarkStyle ? '#dde6f0' : '#241e18';
            ctx.fillText(l.label, mid[0], mid[1] - 5);
          }
          ctx.restore();

          if (L.reviewFlags && isFlagged) {
            drawReviewBadge(ctx, mid[0], mid[1] + 8, l.reviewStatus);
          }

          // GAUGE-inspired Living Logistics Flow Pulses along active logistics corridors
          if (
            animateSupply &&
            !cleanShowcase &&
            !dimmed &&
            (l.category === 'oilFlow' ||
              l.category === 'supply' ||
              l.category === 'cargo' ||
              (l.category === 'rail' && (supplyVisualModeRef.current || style === 'warroom')))
          ) {
            let totalPx = 0;
            const segLens: number[] = [];
            for (let i = 1; i < spts.length; i++) {
              const len = Math.hypot(spts[i][0] - spts[i - 1][0], spts[i][1] - spts[i - 1][1]);
              segLens.push(len);
              totalPx += len;
            }
            if (totalPx > 24) {
              const spacing = 84;
              const speedPx = l.category === 'rail' ? 0.045 : l.category === 'oilFlow' ? 0.032 : 0.038;
              const offset = (now * speedPx) % spacing;
              const pulseColor =
                l.category === 'oilFlow'
                  ? '#f5bd4f'
                  : l.category === 'supply'
                  ? '#f07eb0'
                  : l.category === 'rail'
                  ? '#7cd1ff'
                  : '#6be3a6';
              ctx.save();
              for (let d = offset; d < totalPx; d += spacing) {
                let acc = 0;
                for (let i = 0; i < segLens.length; i++) {
                  const sl = segLens[i];
                  if (acc + sl >= d && sl > 0.01) {
                    const frac = (d - acc) / sl;
                    const px = spts[i][0] + (spts[i + 1][0] - spts[i][0]) * frac;
                    const py = spts[i][1] + (spts[i + 1][1] - spts[i][1]) * frac;
                    if (px >= -12 && px <= width + 12 && py >= -12 && py <= height + 12) {
                      ctx.fillStyle = pulseColor;
                      ctx.globalAlpha = 0.28;
                      ctx.beginPath();
                      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
                      ctx.fill();
                      ctx.globalAlpha = 0.94;
                      ctx.beginPath();
                      ctx.arc(px, py, 2.3, 0, Math.PI * 2);
                      ctx.fill();
                    }
                    break;
                  }
                  acc += sl;
                }
              }
              ctx.restore();
            }
          }
        }

        // 8. Sea, Ocean, Desert, Country & Wider-World Capital labels with automatic collision decluttering
        const baseLabelBoxes: [number, number, number, number][] = [];
        const tryReserveBox = (x: number, y: number, w: number, h: number): boolean => {
          const x1 = x + w;
          const y1 = y + h;
          for (const [bx, by, bx1, by1] of baseLabelBoxes) {
            if (x < bx1 && x1 > bx && y < by1 && y1 > by) return false;
          }
          baseLabelBoxes.push([x, y, x1, y1]);
          return true;
        };

        // Extended Oceans & Continental Regions (highest legibility priority when zoomed out)
        if (bm.preset !== 'blank_canvas') {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const [name, coord, sz] of EXTENDED_SEAS) {
            const [sx, sy] = toScr(coord[0], coord[1]);
            if (sx < -140 || sx > width + 140 || sy < -40 || sy > height + 40) continue;
            const isDesert = name === 'SAHARA' || name === 'ARABIAN DESERT' || name === 'SAHEL';
            const fontPx = Math.max(9, Math.min(16, sz * Math.sqrt(Math.max(0.55, cam.k)))) * tScale;
            ctx.font = `italic 500 ${fontPx.toFixed(1)}px "Fraunces", Georgia, serif`;
            const tw = ctx.measureText(name).width;
            if (!tryReserveBox(sx - tw / 2 - 4, sy - fontPx / 2 - 2, tw + 8, fontPx + 4)) continue;
            ctx.fillStyle = isDarkStyle
              ? isDesert
                ? 'rgba(214, 198, 168, 0.34)'
                : 'rgba(156, 186, 206, 0.42)'
              : isDesert
              ? 'rgba(130, 102, 64, 0.46)'
              : style === 'maritime'
              ? 'rgba(54, 88, 108, 0.54)'
              : 'rgba(36, 62, 78, 0.48)';
            ctx.fillText(name, sx, sy);
          }

          ctx.font = scaleFontSpec('italic 500 11px "Fraunces", Georgia, serif', tScale);
          ctx.fillStyle = isDarkStyle
            ? 'rgba(158, 190, 210, 0.48)'
            : style === 'maritime'
            ? 'rgba(48, 82, 102, 0.62)'
            : 'rgba(38, 62, 78, 0.54)';
          for (const [name, coord] of SEAS) {
            const [sx, sy] = toScr(coord[0], coord[1]);
            if (sx < -90 || sx > width + 90 || sy < -30 || sy > height + 30) continue;
            const tw = ctx.measureText(name).width;
            if (cam.k < 1.15 && !tryReserveBox(sx - tw / 2 - 2, sy - 6, tw + 4, 12)) continue;
            ctx.fillText(name, sx, sy);
          }
          if (bm.preset === 'thrace_med' && A.meta.year === 124) {
            for (const [name, coord] of COMMENTARY_LABELS_Y124) {
              const [sx, sy] = toScr(coord[0], coord[1]);
              if (sx < -90 || sx > width + 90 || sy < -30 || sy > height + 30) continue;
              ctx.fillText(name, sx, sy);
            }
          }
          ctx.restore();
        }

        // Country Labels (decluttered cleanly when zoomed out)
        if (bm.preset !== 'blank_canvas' && (L.worldBorders || style === 'gallery' || style === 'resource' || style === 'pastel_relief') && cam.k < 3.6 && cfg.labelDensity !== 'minimal') {
          ctx.save();
          ctx.font = scaleFontSpec('500 10px "Fraunces", Georgia, serif', tScale);
          ctx.fillStyle = isDarkStyle
            ? 'rgba(216, 222, 228, 0.44)'
            : 'rgba(78, 65, 48, 0.52)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const [name, lon, lat] of geo.worldN) {
            const [sx, sy] = toScr(lon, lat);
            if (sx < -40 || sx > width + 40 || sy < -20 || sy > height + 20) continue;
            const label = name.toUpperCase();
            const tw = ctx.measureText(label).width;
            if (cam.k < 1.4 && !tryReserveBox(sx - tw / 2 - 4, sy - 7, tw + 8, 14)) continue;
            ctx.fillText(label, sx, sy);
          }
          ctx.restore();
        }

        // Wider-World Capitals Gazetteer (major first, collision-checked so labels stay crisp)
        if (bm.preset !== 'blank_canvas' && (L.places || style === 'gallery' || style === 'resource' || style === 'pastel_relief') && cam.k < 4.2) {
          ctx.save();
          const orderedCaps = [...WIDER_WORLD_CAPITALS].sort(
            (a, b) => Number(Boolean(b.major)) - Number(Boolean(a.major))
          );
          for (const cap of orderedCaps) {
            if (!cap.major && (cfg.labelDensity === 'minimal' || cam.k < 0.72)) continue;
            if (cfg.labelDensity === 'minimal' && cam.k < 0.55) continue;
            const [sx, sy] = toScr(cap.lon, cap.lat);
            if (sx < -60 || sx > width + 60 || sy < -20 || sy > height + 20) continue;

            ctx.font = scaleFontSpec(
              cap.major
                ? '500 10px "Plus Jakarta Sans", sans-serif'
                : '500 9px "Plus Jakarta Sans", sans-serif',
              tScale
            );
            const tw = ctx.measureText(cap.name).width;
            const lx = sx + 5.5 * mScale;
            if (cam.k < 1.35 && !tryReserveBox(lx - 2, sy - 7, tw + 4, 14)) continue;

            ctx.beginPath();
            ctx.arc(sx, sy, (cap.major ? 2.4 : 1.7) * mScale, 0, Math.PI * 2);
            ctx.fillStyle = isDarkStyle ? '#d4dbe4' : '#5c5243';
            ctx.fill();
            ctx.strokeStyle = isDarkStyle ? 'rgba(18, 25, 34, 0.9)' : 'rgba(244, 238, 226, 0.85)';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 2.8;
            ctx.strokeStyle = isDarkStyle ? 'rgba(16, 22, 30, 0.88)' : 'rgba(240, 233, 220, 0.86)';
            ctx.strokeText(cap.name, lx, sy);
            ctx.fillStyle = isDarkStyle ? '#d8e0ea' : '#3f382e';
            ctx.fillText(cap.name, lx, sy);
          }
          ctx.restore();
        }

        // Scenario Theater Framing Mask (soft misty curtain outside focused scenario bounds)
        const sBounds = scenarioBoundsRef.current;
        if (sBounds) {
          const [minLon, minLat, maxLon, maxLat] = sBounds;
          const [x1, y1] = toScr(minLon, maxLat);
          const [x2, y2] = toScr(maxLon, minLat);
          const rx = Math.min(x1, x2);
          const ry = Math.min(y1, y2);
          const rw = Math.abs(x2 - x1);
          const rh = Math.abs(y2 - y1);

          ctx.save();
          ctx.fillStyle = isDarkStyle ? 'rgba(11, 15, 22, 0.62)' : 'rgba(236, 232, 224, 0.54)';
          ctx.beginPath();
          ctx.rect(0, 0, width, height);
          ctx.rect(rx, ry, rw, rh);
          ctx.fill('evenodd');

          ctx.strokeStyle = isDarkStyle ? 'rgba(204, 178, 126, 0.78)' : 'rgba(140, 112, 66, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([7, 5]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Modular Wargame Simulation Overlay (movement/attack rings, action vectors, objectives)
        const wg = wargameOverlayRef.current;
        if (wg) {
          ctx.save();
          // 1. Movement & attack rings for active selected unit
          const drawGeoRing = (
            centerLon: number,
            centerLat: number,
            radiusKm: number,
            stroke: string,
            fill: string,
            dash: number[]
          ) => {
            if (radiusKm <= 1) return;
            const dLat = radiusKm / 111.32;
            const dLon = radiusKm / (111.32 * Math.max(0.2, Math.cos((centerLat * Math.PI) / 180)));
            ctx.beginPath();
            const steps = 48;
            for (let i = 0; i <= steps; i++) {
              const ang = (i / steps) * Math.PI * 2;
              const [px, py] = toScr(centerLon + Math.cos(ang) * dLon, centerLat + Math.sin(ang) * dLat);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.6;
            ctx.setLineDash(dash);
            ctx.stroke();
            ctx.setLineDash([]);
          };

          if (wg.moveRing) {
            drawGeoRing(
              wg.moveRing.lon,
              wg.moveRing.lat,
              wg.moveRing.radiusKm,
              wg.moveRing.color || 'rgba(56, 148, 102, 0.85)',
              'rgba(56, 148, 102, 0.11)',
              [6, 4]
            );
          }
          if (wg.attackRing) {
            drawGeoRing(
              wg.attackRing.lon,
              wg.attackRing.lat,
              wg.attackRing.radiusKm,
              wg.attackRing.color || 'rgba(196, 68, 56, 0.82)',
              'rgba(196, 68, 56, 0.06)',
              [3, 4]
            );
          }

          // 2. Recent move & combat vectors
          for (const vec of wg.actionVectors || []) {
            const [x1, y1] = toScr(vec.from[0], vec.from[1]);
            const [x2, y2] = toScr(vec.to[0], vec.to[1]);
            const col = vec.color || (vec.kind === 'combat' ? '#c94336' : '#3a8b68');
            ctx.strokeStyle = col;
            ctx.lineWidth = vec.kind === 'combat' ? 2.4 : 1.9;
            if (vec.kind === 'move') ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.setLineDash([]);
            const ang = Math.atan2(y2 - y1, x2 - x1);
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - 9 * Math.cos(ang - 0.42), y2 - 9 * Math.sin(ang - 0.42));
            ctx.lineTo(x2 - 9 * Math.cos(ang + 0.42), y2 - 9 * Math.sin(ang + 0.42));
            ctx.closePath();
            ctx.fill();
          }

          // 3. Objective control beacons
          for (const obj of wg.objectives || []) {
            const [ox, oy] = toScr(obj.lon, obj.lat);
            const col = obj.owner ? FACTION_COLORS[obj.owner] || '#8c7042' : '#7b7f82';
            ctx.beginPath();
            ctx.arc(ox, oy, 11, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 252, 245, 0.9)';
            ctx.fill();
            ctx.lineWidth = 2.6;
            ctx.strokeStyle = col;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(ox, oy, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();

            ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            const shortTitle = obj.title.length > 26 ? `${obj.title.slice(0, 24)}…` : obj.title;
            ctx.lineWidth = 3;
            ctx.strokeStyle = isDarkStyle ? 'rgba(14, 18, 24, 0.9)' : 'rgba(248, 244, 236, 0.92)';
            ctx.strokeText(shortTitle, ox, oy + 14);
            ctx.fillStyle = isDarkStyle ? '#f3ede0' : '#24272b';
            ctx.fillText(shortTitle, ox, oy + 14);
          }

          // 4. Live Drag Ghost Preview (when dragging a unit in turn-based Scenario mode)
          const dragPreview = unitDragTargetRef.current;
          if (dragPreview) {
            const [ox, oy] = toScr(dragPreview.origin[0], dragPreview.origin[1]);
            let tLon = dragPreview.target[0];
            let tLat = dragPreview.target[1];
            let distKm = haversineKm(dragPreview.origin, dragPreview.target);
            const maxKm = wg.moveRing?.radiusKm;
            let clamped = false;
            if (typeof maxKm === 'number' && maxKm > 0 && distKm > maxKm) {
              const ratio = maxKm / distKm;
              tLon = dragPreview.origin[0] + (tLon - dragPreview.origin[0]) * ratio;
              tLat = dragPreview.origin[1] + (tLat - dragPreview.origin[1]) * ratio;
              distKm = maxKm;
              clamped = true;
            }
            const [tx, ty] = toScr(tLon, tLat);
            const col = clamped ? '#d48b28' : '#2f9e6b';
            ctx.strokeStyle = col;
            ctx.lineWidth = 2.4;
            ctx.setLineDash([6, 5]);
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.beginPath();
            ctx.arc(tx, ty, 12, 0, Math.PI * 2);
            ctx.fillStyle = clamped ? 'rgba(212, 139, 40, 0.2)' : 'rgba(47, 158, 107, 0.2)';
            ctx.fill();
            ctx.strokeStyle = col;
            ctx.lineWidth = 2;
            ctx.stroke();

            const label = clamped
              ? `${Math.round(distKm)} km (max)`
              : `${Math.round(distKm)} km`;
            ctx.font = '700 10px "JetBrains Mono", monospace';
            const tw = ctx.measureText(label).width + 12;
            ctx.fillStyle = 'rgba(20, 22, 26, 0.88)';
            ctx.beginPath();
            ctx.roundRect(tx - tw / 2, ty - 28, tw, 17, 5);
            ctx.fill();
            ctx.fillStyle = clamped ? '#f6cf8a' : '#8ef0bf';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, tx, ty - 19.5);
          }

          ctx.restore();
        }

        // Map Anchor Crosshair Pin (for map-anchored Verd-Bar commands like "add coherent force here")
        const anchorPt = mapAnchorRef.current;
        if (anchorPt && !wg) {
          const [ax, ay] = toScr(anchorPt[0], anchorPt[1]);
          if (ax >= -40 && ax <= width + 40 && ay >= -40 && ay <= height + 40) {
            ctx.save();
            const gold = isDarkStyle ? '#e8c47a' : '#9c732e';
            ctx.strokeStyle = gold;
            ctx.fillStyle = isDarkStyle ? 'rgba(232, 196, 122, 0.16)' : 'rgba(156, 115, 46, 0.14)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(ax, ay, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(ax - 18, ay);
            ctx.lineTo(ax - 7, ay);
            ctx.moveTo(ax + 7, ay);
            ctx.lineTo(ax + 18, ay);
            ctx.moveTo(ax, ay - 18);
            ctx.lineTo(ax, ay - 7);
            ctx.moveTo(ax, ay + 7);
            ctx.lineTo(ax, ay + 18);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(ax, ay, 2.8, 0, Math.PI * 2);
            ctx.fillStyle = gold;
            ctx.fill();
            ctx.restore();
          }
        }

        // Soft Painterly Vignette for Painted Folio Showcase Style
        if (style === 'gallery') {
          ctx.save();
          const vig = ctx.createRadialGradient(
            width * 0.5,
            height * 0.5,
            Math.min(width, height) * 0.38,
            width * 0.5,
            height * 0.5,
            Math.max(width, height) * 0.78
          );
          vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
          vig.addColorStop(1, isDarkStyle ? 'rgba(6, 10, 16, 0.36)' : 'rgba(62, 54, 42, 0.16)');
          ctx.fillStyle = vig;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }

        // Screen-Space Label Decluttering registry (shared by country plaques + cities/nodes)
        const placedBoxes: [number, number, number, number][] = [];

        // 9. Regions & Refined Cartographic Country Economy Plaques
        if (L.regions) {
          ctx.save();
          ctx.globalAlpha = ovAlpha;
          for (const r of A.regions) {
            const [sx, sy] = toScr(r.p[0], r.p[1]);
            if (sx < -100 || sx > width + 100 || sy < -40 || sy > height + 40) continue;
            const col = FACTION_COLORS[r.side] || '#6b5c42';
            ctx.font = scaleFontSpec('700 11px "Fraunces", Georgia, serif', tScale);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3.2;
            ctx.strokeStyle = isDarkStyle
              ? 'rgba(15, 21, 29, 0.92)'
              : 'rgba(238, 229, 211, 0.88)';
            ctx.strokeText(r.name.toUpperCase(), sx, sy);
            ctx.fillStyle = isDarkStyle ? '#dbe4ee' : col;
            ctx.fillText(r.name.toUpperCase(), sx, sy);
            const stats = [
              r.pop ? `${r.pop}M` : null,
              r.forces ? `${r.forces}k` : null,
              r.econ ? `Econ ${r.econ}` : null,
            ]
              .filter(Boolean)
              .join(' · ');
            if (stats) {
              ctx.font = scaleFontSpec('600 9px "JetBrains Mono", monospace', tScale);
              ctx.strokeText(stats, sx, sy + 13 * tScale);
              ctx.fillStyle = isDarkStyle ? '#b4c3d4' : '#332b20';
              ctx.fillText(stats, sx, sy + 13 * tScale);
            }
          }
          ctx.restore();
        }

        if (L.powers) {
          ctx.save();
          ctx.globalAlpha = ovAlpha;
          const maxOut = Math.max(1, ...A.powers.map((x) => Number(x.out) || 0));
          for (const pw of A.powers) {
            const [sx, sy] = toScr(pw.p[0], pw.p[1]);
            if (sx < -120 || sx > width + 120 || sy < -45 || sy > height + 45) continue;
            const col = FACTION_COLORS[pw.side] || '#7c8a96';
            const titleName = pw.n
              .toLowerCase()
              .replace(/\b\w/g, (ch) => ch.toUpperCase());
            const popTxt = typeof pw.pop === 'number' ? `${pw.pop}M` : String(pw.pop || '—');
            const outNum = Number(pw.out) || 0;
            const outTxt = outNum > 0 ? `Idx ${outNum}` : String(pw.out || '—');
            const steelTxt = typeof pw.steel === 'number' ? `${pw.steel}Mt` : String(pw.steel || '—');
            const sub = `${popTxt} · ${outTxt} · ${steelTxt}`;

            const titleFont = scaleFontSpec('600 10.5px "Fraunces", Georgia, serif', tScale);
            const subFont = scaleFontSpec('500 8.5px "JetBrains Mono", monospace', tScale);
            ctx.font = titleFont;
            const w1 = ctx.measureText(titleName).width + 10 * tScale;
            ctx.font = subFont;
            const w2 = ctx.measureText(sub).width;
            const bw = Math.max(w1, w2) + 18 * tScale;
            const bh = 31 * tScale;
            const bx = sx - bw / 2;
            const by = sy - bh / 2;

            let overlaps = false;
            for (const [ox, oy, ow, oh] of placedBoxes) {
              if (bx < ox + ow + 4 && bx + bw + 4 > ox && by < oy + oh + 4 && by + bh + 4 > oy) {
                overlaps = true;
                break;
              }
            }
            if (overlaps && cam.k < 1.3) continue;
            placedBoxes.push([bx, by, bw, bh]);

            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, 7);
            ctx.fillStyle = isDarkStyle
              ? 'rgba(20, 27, 36, 0.78)'
              : 'rgba(248, 244, 236, 0.78)';
            ctx.fill();
            ctx.strokeStyle = isDarkStyle
              ? 'rgba(180, 200, 222, 0.22)'
              : 'rgba(64, 58, 48, 0.22)';
            ctx.lineWidth = 0.85;
            ctx.stroke();

            const barW = Math.max(8, (bw - 14) * Math.min(1, outNum / maxOut));
            ctx.fillStyle = col;
            ctx.globalAlpha = (isDarkStyle ? 0.62 : 0.48) * ovAlpha;
            ctx.beginPath();
            ctx.roundRect(bx + 7, by + bh - 4 * tScale, barW, 2 * tScale, 1);
            ctx.fill();
            ctx.globalAlpha = ovAlpha;

            ctx.font = titleFont;
            const measuredTitle = ctx.measureText(titleName).width;
            const dotX = sx - measuredTitle / 2 - 5 * tScale;
            ctx.beginPath();
            ctx.arc(dotX, by + 9.5 * tScale, 2.3 * tScale, 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();

            ctx.fillStyle = isDarkStyle ? '#e6edf5' : '#26292d';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(titleName, sx + 3 * tScale, by + 4 * tScale);

            ctx.fillStyle = isDarkStyle ? '#9db2c7' : '#655c4d';
            ctx.font = subFont;
            ctx.fillText(sub, sx, by + 16.5 * tScale);
          }
          ctx.restore();
        }

        // 10. Map Nodes + Fast Screen-Space Label Decluttering
        const tryPlaceLabel = (
          text: string,
          x: number,
          y: number,
          font: string,
          color: string,
          align: CanvasTextAlign = 'left',
          force = false
        ) => {
          const scaledFont = scaleFontSpec(font, tScale);
          ctx.font = scaledFont;
          const tw = ctx.measureText(text).width + 4 * tScale;
          const th = 12 * tScale;
          const bx = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
          const by = y - th / 2;
          if (!force) {
            for (const [ox, oy, ow, oh] of placedBoxes) {
              if (bx < ox + ow && bx + tw > ox && by < oy + oh && by + th > oy) {
                return false;
              }
            }
          }
          placedBoxes.push([bx, by, tw, th]);
          ctx.textAlign = align;
          ctx.textBaseline = 'middle';
          ctx.lineWidth = Math.max(2.6, 2.8 * tScale);
          ctx.strokeStyle = isDarkStyle
            ? 'rgba(15, 21, 29, 0.92)'
            : 'rgba(238, 229, 211, 0.9)';
          ctx.strokeText(text, x, y);
          // Automatically lift dark ink labels to soft dark-pastel legibility on dark maps
          let resolvedColor = color;
          if (isDarkStyle) {
            if (color === '#7d221c' || color === '#5c1828') resolvedColor = '#e09a92';
            else if (color === '#1f3b52') resolvedColor = '#93bdd8';
            else if (color === '#4f3518' || color === '#4d2b1d') resolvedColor = '#d7bd8e';
            else resolvedColor = '#dfe7f0';
          }
          ctx.fillStyle = resolvedColor;
          ctx.fillText(text, x, y);
          return true;
        };

        const isNodeVisible = (n: MapNode): boolean => {
          switch (n.category) {
            case 'place': return L.places;
            case 'base': return L.bases;
            case 'fort': return L.forts;
            case 'airfield': return L.air;
            case 'industry': return L.ind;
            case 'oil': return L.oil;
            case 'depot': return L.serv;
            case 'site': return L.sites;
            case 'crossing': return L.cross;
            case 'mine': return L.mines;
            case 'story': return L.story;
            case 'fourthSeal': return L.fourth;
            case 'housePost': return L.houses;
            case 'pin': return L.pins;
          }
        };

        const visiblePlaces: { node: MapNode; sx: number; sy: number }[] = [];

        for (const n of A.nodes) {
          const isFlagged = Boolean(n.reviewStatus && n.reviewStatus !== 'canon');
          if (!isNodeVisible(n) && !(flagFocus && isFlagged)) continue;
          const [sx, sy] = toScr(n.lon, n.lat);
          if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;

          if (n.category === 'place') {
            visiblePlaces.push({ node: n, sx, sy });
            continue;
          }

          const isSel = sel?.kind === 'node' && sel.id === n.id;
          const dimmed = flagFocus && !isFlagged && !isSel;

          ctx.save();
          if (dimmed) ctx.globalAlpha = 0.22;
          if (isSel) {
            ctx.strokeStyle = '#e5be74';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.arc(sx, sy, 12, 0, Math.PI * 2);
            ctx.stroke();
          }

          switch (n.category) {
            case 'fort': {
              const r = n.isBig ? 10 : 7.5;
              drawStarPolygon(ctx, sx, sy, r, 8);
              ctx.fillStyle = n.localPlanId ? '#c99f57' : '#80694b';
              ctx.fill();
              ctx.strokeStyle = '#1f1a15';
              ctx.lineWidth = 1.2;
              ctx.stroke();
              if (n.localPlanId) {
                ctx.beginPath();
                ctx.arc(sx, sy, r + 4, 0, Math.PI * 2);
                ctx.strokeStyle = '#9c6e24';
                ctx.lineWidth = 1.3;
                ctx.setLineDash([2.5, 2]);
                ctx.stroke();
                ctx.setLineDash([]);
              }
              tryPlaceLabel(
                n.localPlanId ? `${n.name} [Plan]` : n.name,
                sx + r + 5,
                sy,
                '700 10.5px "Plus Jakarta Sans", sans-serif',
                '#292014',
                'left',
                Boolean(n.isBig || isSel || isFlagged)
              );
              break;
            }
            case 'base': {
              ctx.fillStyle = '#332d4a';
              ctx.strokeStyle = '#f5eedf';
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(sx, sy - 6);
              ctx.lineTo(sx + 6, sy + 5);
              ctx.lineTo(sx - 6, sy + 5);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              if (cam.k >= 1.3 || isSel || isFlagged) {
                tryPlaceLabel(
                  n.name,
                  sx + 8,
                  sy,
                  '600 9.5px "Plus Jakarta Sans", sans-serif',
                  '#2a2240',
                  'left',
                  isSel || isFlagged
                );
              }
              break;
            }
            case 'airfield': {
              const col = FACTION_COLORS[n.faction || 'compact'] || '#2f6d9e';
              ctx.fillStyle = col;
              ctx.beginPath();
              ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = '#f7f1e3';
              ctx.lineWidth = 1;
              ctx.stroke();
              if (cam.k >= 2.1 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 7, sy, '500 9px "Plus Jakarta Sans", sans-serif', '#1f3b52');
              }
              break;
            }
            case 'industry': {
              if ((n.tier ?? 2) > 2 && cam.k < 1.9 && !isSel && !isFlagged) break;
              ctx.fillStyle = IND_COLORS[n.subtype || 'iron'] || '#5a5a62';
              ctx.fillRect(sx - 4, sy - 4, 8, 8);
              ctx.strokeStyle = '#f4ecdb';
              ctx.lineWidth = 0.9;
              ctx.strokeRect(sx - 4, sy - 4, 8, 8);
              if (cam.k >= 2.2 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 7, sy, '500 9px "Plus Jakarta Sans", sans-serif', '#332b20');
              }
              break;
            }
            case 'oil': {
              const isCombine = n.subtype === 'combine';
              ctx.fillStyle = OIL_COLORS[n.subtype || 'main'] || '#3a3410';
              ctx.beginPath();
              ctx.arc(sx, sy, isCombine ? 6 : 4.6, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = isCombine ? '#e5be74' : '#f4ecdb';
              ctx.lineWidth = isCombine ? 1.8 : 1;
              ctx.stroke();
              if (cam.k >= 1.2 || isCombine || isSel || isFlagged) {
                tryPlaceLabel(
                  n.name,
                  sx + 8,
                  sy,
                  '600 9.5px "Plus Jakarta Sans", sans-serif',
                  '#3a2d12',
                  'left',
                  isCombine || isSel || isFlagged
                );
              }
              break;
            }
            case 'depot': {
              ctx.fillStyle = SERV_COLORS[n.subtype || 'depot'] || '#6a5a3a';
              ctx.fillRect(sx - 4.5, sy - 3.5, 9, 7);
              ctx.strokeStyle = '#f4ecdb';
              ctx.lineWidth = 1;
              ctx.strokeRect(sx - 4.5, sy - 3.5, 9, 7);
              if (cam.k >= 2.2 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 7, sy, '500 9px "Plus Jakarta Sans", sans-serif', '#3d301e');
              }
              break;
            }
            case 'site': {
              ctx.fillStyle = '#75412b';
              ctx.beginPath();
              ctx.moveTo(sx, sy - 5.5);
              ctx.lineTo(sx + 5.5, sy);
              ctx.lineTo(sx, sy + 5.5);
              ctx.lineTo(sx - 5.5, sy);
              ctx.closePath();
              ctx.fill();
              ctx.strokeStyle = '#f7f1e3';
              ctx.lineWidth = 1;
              ctx.stroke();
              if (cam.k >= 2.0 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 8, sy, '500 9px "Plus Jakarta Sans", sans-serif', '#4d2b1d');
              }
              break;
            }
            case 'crossing': {
              ctx.strokeStyle = '#473623';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.moveTo(sx - 5, sy - 3);
              ctx.lineTo(sx + 5, sy - 3);
              ctx.moveTo(sx - 5, sy + 3);
              ctx.lineTo(sx + 5, sy + 3);
              ctx.stroke();
              if (cam.k >= 2.4 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 8, sy, '500 9px "Plus Jakarta Sans", sans-serif', '#3d2e1e');
              }
              break;
            }
            case 'mine': {
              ctx.strokeStyle = '#9c2d25';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
              ctx.moveTo(sx - 6, sy);
              ctx.lineTo(sx + 6, sy);
              ctx.moveTo(sx, sy - 6);
              ctx.lineTo(sx, sy + 6);
              ctx.stroke();
              if (cam.k >= 1.7 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 8, sy, '600 9px "Plus Jakarta Sans", sans-serif', '#7d221c');
              }
              break;
            }
            case 'story': {
              ctx.fillStyle = '#a66b28';
              ctx.strokeStyle = '#fff8ea';
              ctx.lineWidth = 1.3;
              ctx.beginPath();
              ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              if (cam.k >= 1.1 || isSel || isFlagged) {
                tryPlaceLabel(
                  n.storyTitle ? `${n.storyTitle}` : n.name,
                  sx + 8,
                  sy,
                  'italic 600 9.5px "Fraunces", Georgia, serif',
                  '#593610',
                  'left',
                  isSel || isFlagged
                );
              }
              break;
            }
            case 'fourthSeal': {
              ctx.fillStyle = SEAL_COLORS[n.subtype || 'confirmed'] || '#8a3a3a';
              ctx.beginPath();
              ctx.moveTo(sx, sy - 6.5);
              ctx.lineTo(sx + 5.5, sy);
              ctx.lineTo(sx, sy + 6.5);
              ctx.lineTo(sx - 5.5, sy);
              ctx.closePath();
              ctx.fill();
              ctx.strokeStyle = '#f2e6dc';
              ctx.lineWidth = 1.1;
              ctx.stroke();
              if (cam.k >= 1.2 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 8, sy, '600 9.5px "Plus Jakarta Sans", sans-serif', '#5c1828');
              }
              break;
            }
            case 'housePost': {
              ctx.fillStyle = HOUSE_COLORS[n.subtype || 'post'] || '#a0703a';
              ctx.fillRect(sx - 4.5, sy - 4.5, 9, 9);
              ctx.strokeStyle = '#f8f2e4';
              ctx.lineWidth = 1.1;
              ctx.strokeRect(sx - 4.5, sy - 4.5, 9, 9);
              if (cam.k >= 1.2 || isSel || isFlagged) {
                tryPlaceLabel(n.name, sx + 8, sy, '600 9.5px "Plus Jakarta Sans", sans-serif', '#4f3518');
              }
              break;
            }
            case 'pin': {
              ctx.fillStyle = '#c99f57';
              ctx.strokeStyle = '#1b1815';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.arc(sx, sy - 4, 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(sx, sy + 1.5);
              ctx.lineTo(sx, sy + 9);
              ctx.stroke();
              tryPlaceLabel(
                n.name,
                sx + 8,
                sy - 4,
                '600 10px "Plus Jakarta Sans", sans-serif',
                '#292014',
                'left',
                true
              );
              break;
            }
          }
          ctx.restore();

          if (cfg.showPlanBadges && n.localPlanId && n.category !== 'fort') {
            ctx.save();
            ctx.fillStyle = '#c99f57';
            ctx.strokeStyle = '#181c24';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(sx + 7, sy - 7, 4.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#181c24';
            ctx.font = '700 6.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('P', sx + 7, sy - 6.8);
            ctx.restore();
          }

          if (L.reviewFlags && isFlagged) {
            drawReviewBadge(ctx, sx - 8, sy - 8, n.reviewStatus);
          }
        }

        // Places
        if (visiblePlaces.length) {
          visiblePlaces.sort((a, b) => {
            if (a.node.pinned !== b.node.pinned) return a.node.pinned ? -1 : 1;
            const ta = a.node.tier ?? 2;
            const tb = b.node.tier ?? 2;
            if (ta !== tb) return ta - tb;
            return (b.node.popWeight ?? 0) - (a.node.popWeight ?? 0);
          });

          for (const { node, sx, sy } of visiblePlaces) {
            const tier = node.tier ?? 2;
            const isSel = sel?.kind === 'node' && sel.id === node.id;
            const isFlagged = Boolean(node.reviewStatus && node.reviewStatus !== 'canon');
            const dimmed = flagFocus && !isFlagged && !isSel;
            if (!node.pinned && !isSel && !isFlagged) {
              if (tier >= 3 && cam.k < 2.2) continue;
              if (tier === 2 && cam.k < 1.1) continue;
            }

            ctx.save();
            if (dimmed) ctx.globalAlpha = 0.25;
            const dotR = tier === 0 ? 3.5 : tier === 1 ? 2.6 : 1.9;
            ctx.beginPath();
            ctx.arc(sx, sy, isSel ? dotR + 2 : dotR, 0, Math.PI * 2);
            ctx.fillStyle = isSel
              ? '#d4b472'
              : isDarkStyle
              ? tier === 0
                ? '#e4ecf5'
                : '#b7c7d8'
              : tier === 0
              ? '#2b2218'
              : '#4a3e2e';
            ctx.fill();
            if (tier === 0 || isSel) {
              ctx.strokeStyle = isDarkStyle ? '#111720' : '#f5eedf';
              ctx.lineWidth = 1;
              ctx.stroke();
            }

            const font =
              tier === 0
                ? '700 10.5px "Plus Jakarta Sans", sans-serif'
                : tier === 1
                  ? '600 9.5px "Plus Jakarta Sans", sans-serif'
                  : '500 9px "Plus Jakarta Sans", sans-serif';
            tryPlaceLabel(
              node.name,
              sx + dotR + 4,
              sy,
              font,
              tier === 0 ? '#1b1610' : '#3a3024',
              'left',
              Boolean(node.pinned || isSel || isFlagged)
            );
            ctx.restore();

            if (L.reviewFlags && isFlagged) {
              drawReviewBadge(ctx, sx - 7, sy - 7, node.reviewStatus);
            }
          }
        }

        // 10b. Relational Graph Links (Supplies / Commands / Defends / Produces)
        const activeConnected =
          sel && (sel.kind === 'unit' || sel.kind === 'node' || sel.kind === 'group' || sel.kind === 'zone')
            ? getConnectedEntityIds(A, sel.kind, sel.id)
            : null;

        if (L.links && (A.edges || []).length > 0) {
          for (const edge of A.edges) {
            const p1 = resolveEntityAnchor(A, edge.fromKind, edge.fromId);
            const p2 = resolveEntityAnchor(A, edge.toKind, edge.toId);
            if (!p1 || !p2) continue;
            const [x1, y1] = toScr(p1[0], p1[1]);
            const [x2, y2] = toScr(p2[0], p2[1]);
            const meta = RELATION_META[edge.relation] || RELATION_META.supplies;
            const isSel = sel?.kind === 'edge' && sel.id === edge.id;
            const isRelated =
              activeConnected &&
              (activeConnected.has(`${edge.fromKind}:${edge.fromId}`) &&
                activeConnected.has(`${edge.toKind}:${edge.toId}`));

            // Curved quadratic arc so overlapping edges stay readable
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const dx = x2 - x1;
            const dy = y2 - y1;
            const dist = Math.hypot(dx, dy) || 1;
            const bend = Math.min(36, dist * 0.16);
            const cx = mx - (dy / dist) * bend;
            const cy = my + (dx / dist) * bend;

            ctx.save();
            ctx.globalAlpha = flagFocus ? 0.2 : isSel || isRelated ? 0.96 : 0.68;
            ctx.strokeStyle = isSel ? '#f0d399' : meta.color;
            ctx.lineWidth = isSel ? 3 : isRelated ? 2.4 : 1.7;
            if (meta.dashed) ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.quadraticCurveTo(cx, cy, x2, y2);
            ctx.stroke();
            ctx.setLineDash([]);

            // Directional arrowhead near target
            const ang = Math.atan2(y2 - cy, x2 - cx);
            const tipX = x2 - Math.cos(ang) * 14;
            const tipY = y2 - Math.sin(ang) * 14;
            ctx.fillStyle = isSel ? '#f0d399' : meta.color;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.lineTo(tipX - 8 * Math.cos(ang - 0.42), tipY - 8 * Math.sin(ang - 0.42));
            ctx.lineTo(tipX - 8 * Math.cos(ang + 0.42), tipY - 8 * Math.sin(ang + 0.42));
            ctx.closePath();
            ctx.fill();

            // Mid-curve relation badge when zoomed in or selected
            if (cam.k >= 1.4 || isSel || isRelated) {
              const bx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
              const by = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
              ctx.fillStyle = 'rgba(20, 18, 16, 0.88)';
              ctx.strokeStyle = meta.color;
              ctx.lineWidth = 1;
              ctx.fillRect(bx - 16, by - 7, 32, 14);
              ctx.strokeRect(bx - 16, by - 7, 32, 14);
              ctx.fillStyle = meta.color;
              ctx.font = '700 8px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(meta.short, bx, by + 0.5);
            }
            ctx.restore();
          }
        }

        // Determine collapsed group members so we hide cluttered individual counters when aggregated
        const collapsedUnitIds = new Set<string>();
        const collapsedNodeIds = new Set<string>();
        if (L.groups && (A.groups || []).length > 0) {
          for (const g of A.groups) {
            const autoCollapse = g.collapsed || (g.kind === 'formation' && cam.k < 1.35);
            if (!autoCollapse) continue;
            for (const m of g.members) {
              if (m.kind === 'unit') collapsedUnitIds.add(m.id);
              else collapsedNodeIds.add(m.id);
            }
          }
        }

        const multiSet = new Set(multiSelectionRef.current.map((m) => `${m.kind}:${m.id}`));

        // Supply/Command Visual Mode analyzer (multi-hop graph + proximity fallback)
        const supplyVisOn = supplyVisualModeRef.current;
        const supplyNet = supplyVisOn ? analyzeSupplyNetwork(A) : null;
        if (supplyVisOn && supplyNet) {
          ctx.save();
          // Determine focus chain(s): if a unit/node/group is selected, highlight its multi-hop chain strongly
          const focusedUnitIds = new Set<string>();
          if (sel?.kind === 'unit') {
            focusedUnitIds.add(sel.id);
          } else if (sel?.kind === 'node') {
            for (const [uid, res] of supplyNet.unitPaths.entries()) {
              if (res.chain.includes(`node:${sel.id}`)) focusedUnitIds.add(uid);
            }
          } else if (sel?.kind === 'group') {
            const grp = (A.groups || []).find((g) => g.id === sel.id);
            if (grp) {
              for (const m of grp.members) {
                if (m.kind === 'unit') focusedUnitIds.add(m.id);
              }
            }
          }

          const drawChainSegments = (chain: string[], color: string, widthPx: number, alpha: number, dashed: boolean) => {
            if (chain.length < 2) return;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = color;
            ctx.lineWidth = widthPx;
            if (dashed) ctx.setLineDash([6, 4]);
            for (let i = 0; i < chain.length - 1; i++) {
              const [fk, fid] = chain[i].split(':') as [GraphEntityKind, string];
              const [tk, tid] = chain[i + 1].split(':') as [GraphEntityKind, string];
              const p1 = resolveEntityAnchor(A, fk, fid);
              const p2 = resolveEntityAnchor(A, tk, tid);
              if (!p1 || !p2) continue;
              const [x1, y1] = toScr(p1[0], p1[1]);
              const [x2, y2] = toScr(p2[0], p2[1]);
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              const dx = x2 - x1;
              const dy = y2 - y1;
              const dist = Math.hypot(dx, dy) || 1;
              const bend = Math.min(28, dist * 0.14);
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.quadraticCurveTo(mx - (dy / dist) * bend, my + (dx / dist) * bend, x2, y2);
              ctx.stroke();
            }
            ctx.setLineDash([]);
            ctx.restore();
          };

          for (const u of A.units) {
            const res = resolveUnitFieldSupply(A, u, supplyNet);
            if (!res.supplied || res.chain.length < 2) continue;
            const isFocus = focusedUnitIds.size === 0 || focusedUnitIds.has(u.id);
            const col = res.via === 'graph' ? '#33b87d' : '#5aa6b8';
            drawChainSegments(
              res.chain,
              col,
              isFocus && focusedUnitIds.size > 0 ? 3.2 : 1.9,
              isFocus ? (focusedUnitIds.size > 0 ? 0.96 : 0.62) : 0.16,
              res.via === 'proximity'
            );
          }
          ctx.restore();
        }

        // 11. Military NATO Counters
        if (L.units || flagFocus) {
          for (const u of A.units) {
            const isFlagged = Boolean(u.reviewStatus && u.reviewStatus !== 'canon');
            if (!L.units && !isFlagged) continue;
            if (u.isDraft && !L.drafts && !isFlagged) continue;
            if (collapsedUnitIds.has(u.id) && !(sel?.kind === 'unit' && sel.id === u.id)) continue;
            const [sx, sy] = toScr(u.lon, u.lat);
            if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;
            const isSel = (sel?.kind === 'unit' && sel.id === u.id) || multiSet.has(`unit:${u.id}`);
            const dimmed = flagFocus && !isFlagged && !isSel;
            drawNatoCounter(ctx, u, sx, sy, isSel, dimmed, L.reviewFlags, mScale, tScale, isDarkStyle);

            // Supply status halo/badge when Supply/Command Visual Mode is active
            if (supplyVisOn && supplyNet) {
              const res = resolveUnitFieldSupply(A, u, supplyNet);
              ctx.save();
              if (!res.supplied) {
                ctx.strokeStyle = '#d9483b';
                ctx.lineWidth = 2.2;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.arc(sx, sy, 20 * mScale, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = '#c43629';
                ctx.beginPath();
                ctx.roundRect(sx - 21, sy - 27 * mScale, 42, 12, 4);
                ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.font = '700 7.5px "JetBrains Mono", monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('NO SUP', sx, sy - 21 * mScale);
              } else {
                ctx.fillStyle = res.via === 'graph' ? '#2c9e6b' : '#4a8f9f';
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.arc(sx + 15 * mScale, sy - 11 * mScale, 4.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              }
              ctx.restore();
            }
          }
        }

        // Multi-selection halo on selected nodes too
        if (multiSelectionRef.current.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#e5be74';
          ctx.lineWidth = 2;
          for (const refItem of multiSelectionRef.current) {
            if (refItem.kind !== 'node') continue;
            const nd = A.nodes.find((n) => n.id === refItem.id);
            if (!nd) continue;
            const [sx, sy] = toScr(nd.lon, nd.lat);
            ctx.beginPath();
            ctx.arc(sx, sy, 11, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 11b. Hierarchical Groups / Formations (Aggregate High-Level Nodes or Expanded Frames)
        if (L.groups && (A.groups || []).length > 0) {
          for (const g of A.groups) {
            const summary = computeGroupSummary(g, A);
            if (!summary.centroid) continue;
            const [gx, gy] = toScr(summary.centroid[0], summary.centroid[1]);
            const isSel = sel?.kind === 'group' && sel.id === g.id;
            const isFlagged = Boolean(g.reviewStatus && g.reviewStatus !== 'canon');
            const isCollapsed = g.collapsed || (g.kind === 'formation' && cam.k < 1.35);
            const col = FACTION_COLORS[g.side || 'compact'] || '#c99f57';

            ctx.save();
            if (!isCollapsed && summary.memberCoords.length >= 2) {
              // Expanded dashed group hull frame
              const scrPts = summary.memberCoords.map(([lo, la]) => toScr(lo, la));
              let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
              for (const [px, py] of scrPts) {
                if (px < minX) minX = px;
                if (px > maxX) maxX = px;
                if (py < minY) minY = py;
                if (py > maxY) maxY = py;
              }
              const pad = 26;
              ctx.strokeStyle = isSel ? '#f0d399' : col;
              ctx.fillStyle = col;
              ctx.globalAlpha = isSel ? 0.1 : 0.05;
              ctx.fillRect(minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2);
              ctx.globalAlpha = isSel ? 0.95 : 0.65;
              ctx.lineWidth = isSel ? 2 : 1.3;
              ctx.setLineDash([6, 4]);
              ctx.strokeRect(minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2);
              ctx.setLineDash([]);

              // Top group header bar (draggable!)
              const headerX = (minX + maxX) / 2;
              const headerY = minY - pad - 12;
              ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
              const tagText = `${g.name} (${g.members.length})`;
              const tw = Math.max(96, ctx.measureText(tagText).width + 18);
              ctx.fillStyle = isSel ? '#c99f57' : '#181512';
              ctx.strokeStyle = isSel ? '#f5e1b5' : col;
              ctx.lineWidth = 1.4;
              ctx.fillRect(headerX - tw / 2, headerY - 9, tw, 18);
              ctx.strokeRect(headerX - tw / 2, headerY - 9, tw, 18);
              ctx.fillStyle = isSel ? '#141210' : '#f3ead9';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(tagText, headerX, headerY + 0.5);
            } else {
              // Collapsed Higher-Level Aggregate Counter!
              const w = 128;
              const h = 34;
              if (isSel) {
                ctx.strokeStyle = '#f0d399';
                ctx.lineWidth = 2.5;
                ctx.strokeRect(gx - w / 2 - 4, gy - h / 2 - 4, w + 8, h + 8);
              }
              ctx.fillStyle = 'rgba(20, 18, 16, 0.94)';
              ctx.strokeStyle = col;
              ctx.lineWidth = 2;
              ctx.fillRect(gx - w / 2, gy - h / 2, w, h);
              ctx.strokeRect(gx - w / 2, gy - h / 2, w, h);

              // Top faction stripe
              ctx.fillStyle = col;
              ctx.fillRect(gx - w / 2, gy - h / 2, w, 4);

              ctx.fillStyle = '#f5eedf';
              ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(
                g.name.length > 18 ? `${g.name.slice(0, 17)}…` : g.name,
                gx,
                gy - 3
              );

              const statLine = [
                summary.unitCount > 0 ? `${summary.unitCount} units · ~${summary.totalStrengthK}k` : null,
                summary.nodeCount > 0 ? `${summary.nodeCount} nodes` : null,
                summary.totalPopK > 0 ? formatPopulationK(summary.totalPopK) : null,
              ]
                .filter(Boolean)
                .join(' · ');
              ctx.fillStyle = '#c99f57';
              ctx.font = '600 8.5px "JetBrains Mono", monospace';
              ctx.fillText(statLine || `${g.members.length} members`, gx, gy + 10);
            }
            ctx.restore();

            if (L.reviewFlags && isFlagged) {
              drawReviewBadge(ctx, gx + 58, gy - 14, g.reviewStatus);
            }
          }
        }

        // 11c. Staged API / AI Proposal Ghosts (Translucent Cyan/Gold preview before accepting!)
        if (proposalsRef.current.length > 0) {
          ctx.save();
          for (const prop of proposalsRef.current) {
            const cmd = prop.command;
            if (cmd.type === 'PLACE_UNIT' || cmd.type === 'PLACE_NODE') {
              const [sx, sy] = toScr(cmd.payload.lon, cmd.payload.lat);
              const label =
                cmd.type === 'PLACE_UNIT' ? cmd.payload.label : cmd.payload.name;
              ctx.strokeStyle = '#58d5d5';
              ctx.fillStyle = 'rgba(88, 213, 213, 0.16)';
              ctx.lineWidth = 2;
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.arc(sx, sy, 14, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);

              ctx.fillStyle = '#141210';
              ctx.fillRect(sx - 44, sy - 30, 88, 15);
              ctx.strokeStyle = '#58d5d5';
              ctx.lineWidth = 1;
              ctx.strokeRect(sx - 44, sy - 30, 88, 15);
              ctx.fillStyle = '#7deaea';
              ctx.font = '700 8.5px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(
                `PROPOSED: ${label.slice(0, 10)}`,
                sx,
                sy - 22.5
              );
            }
          }
          ctx.restore();
        }

        // 12. Selected Line / Zone Vertex Handles
        if (sel && (sel.kind === 'line' || sel.kind === 'zone')) {
          const pts =
            sel.kind === 'line'
              ? A.lines.find((l) => l.id === sel.id)?.pts
              : A.zones.find((z) => z.id === sel.id)?.pts;
          if (pts && pts.length) {
            ctx.save();
            pts.forEach((p, idx) => {
              const [sx, sy] = toScr(p[0], p[1]);
              ctx.fillStyle = '#c99f57';
              ctx.strokeStyle = '#141210';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.arc(sx, sy, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();

              const next = pts[(idx + 1) % pts.length];
              if (sel.kind === 'zone' || idx < pts.length - 1) {
                const [nx, ny] = toScr(next[0], next[1]);
                const mx = (sx + nx) / 2;
                const my = (sy + ny) / 2;
                if (Math.hypot(nx - sx, ny - sy) > 26) {
                  ctx.fillStyle = 'rgba(20, 18, 16, 0.72)';
                  ctx.strokeStyle = '#c99f57';
                  ctx.lineWidth = 1;
                  ctx.beginPath();
                  ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
                  ctx.fill();
                  ctx.stroke();
                }
              }
            });
            ctx.restore();
          }
        }

        // 13. Active Drawing Preview
        if (
          (toolRef.current === 'drawLine' || toolRef.current === 'drawZone') &&
          draftPtsRef.current.length > 0
        ) {
          const pts = draftPtsRef.current;
          ctx.save();
          ctx.strokeStyle = '#c99f57';
          ctx.fillStyle = 'rgba(201, 159, 87, 0.16)';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          pts.forEach((p, i) => {
            const [sx, sy] = toScr(p[0], p[1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          if (pointerLonLatRef.current) {
            const [px, py] = toScr(pointerLonLatRef.current[0], pointerLonLatRef.current[1]);
            ctx.lineTo(px, py);
          }
          if (toolRef.current === 'drawZone' && pts.length >= 2) {
            ctx.closePath();
            ctx.fill();
          }
          ctx.stroke();
          ctx.setLineDash([]);
          for (const p of pts) {
            const [sx, sy] = toScr(p[0], p[1]);
            ctx.fillStyle = '#c99f57';
            ctx.strokeStyle = '#141210';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }

        // 14. Active Measure Path
        if (toolRef.current === 'measure' && measurePtsRef.current.length > 0) {
          const pts = measurePtsRef.current;
          ctx.save();
          ctx.strokeStyle = '#1b1815';
          ctx.lineWidth = 4;
          ctx.beginPath();
          pts.forEach((p, i) => {
            const [sx, sy] = toScr(p[0], p[1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.stroke();

          ctx.strokeStyle = '#ddb874';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.setLineDash([]);

          pts.forEach((p, i) => {
            const [sx, sy] = toScr(p[0], p[1]);
            ctx.fillStyle = '#ddb874';
            ctx.strokeStyle = '#141210';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            if (i > 0) {
              const segKm = polylineKm([pts[i - 1], p]);
              const [px, py] = toScr(pts[i - 1][0], pts[i - 1][1]);
              const mx = (px + sx) / 2;
              const my = (py + sy) / 2;
              ctx.font = '600 10px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              ctx.lineWidth = 3;
              ctx.strokeStyle = 'rgba(20, 18, 16, 0.9)';
              ctx.strokeText(`${Math.round(segKm)} km`, mx, my - 5);
              ctx.fillStyle = '#f5e7c8';
              ctx.fillText(`${Math.round(segKm)} km`, mx, my - 5);
            }
          });
          ctx.restore();
        }

        // 15. Active Link Rubber-Band Preview
        if (toolRef.current === 'link' && linkStartRef.current && pointerLonLatRef.current) {
          const fromPt = resolveEntityAnchor(A, linkStartRef.current.kind, linkStartRef.current.id);
          if (fromPt) {
            const [x1, y1] = toScr(fromPt[0], fromPt[1]);
            const [x2, y2] = toScr(pointerLonLatRef.current[0], pointerLonLatRef.current[1]);
            ctx.save();
            ctx.strokeStyle = '#58b88a';
            ctx.lineWidth = 2.2;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }
        }

        // 16. Active Persistent Geographic Selection Box (stays visible even if 0 items selected!)
        const gBox = activeGeoBoxRef.current;
        if (gBox && !marqueeRef.current) {
          const [wx1, wy1] = lonLatToXY(gBox.minLon, gBox.maxLat);
          const [wx2, wy2] = lonLatToXY(gBox.maxLon, gBox.minLat);
          const [sx1, sy1] = worldToScreen(wx1, wy1, width, height, cam);
          const [sx2, sy2] = worldToScreen(wx2, wy2, width, height, cam);
          const rx = Math.min(sx1, sx2);
          const ry = Math.min(sy1, sy2);
          const rw = Math.abs(sx2 - sx1);
          const rh = Math.abs(sy2 - sy1);
          if (rw > 4 && rh > 4) {
            const dims = computeGeoBoxDimensionsKm(gBox);
            ctx.save();
            ctx.fillStyle = 'rgba(201, 159, 87, 0.13)';
            ctx.strokeStyle = 'rgba(214, 174, 96, 0.92)';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([6, 4]);
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeRect(rx, ry, rw, rh);
            ctx.setLineDash([]);

            // Crisp corner brackets
            const br = Math.min(12, rw * 0.25, rh * 0.25);
            ctx.strokeStyle = '#f2d394';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(rx, ry + br);
            ctx.lineTo(rx, ry);
            ctx.lineTo(rx + br, ry);
            ctx.moveTo(rx + rw - br, ry);
            ctx.lineTo(rx + rw, ry);
            ctx.lineTo(rx + rw, ry + br);
            ctx.moveTo(rx, ry + rh - br);
            ctx.lineTo(rx, ry + rh);
            ctx.lineTo(rx + br, ry + rh);
            ctx.moveTo(rx + rw - br, ry + rh);
            ctx.lineTo(rx + rw, ry + rh);
            ctx.lineTo(rx + rw, ry + rh - br);
            ctx.stroke();

            // Dimension + right-click hint label
            const badgeText = `${Math.round(dims.widthKm)} × ${Math.round(dims.heightKm)} km · Right-click box`;
            ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
            const tw = ctx.measureText(badgeText).width + 14;
            const bx = rx;
            const by = Math.max(8, ry - 22);
            ctx.fillStyle = 'rgba(28, 31, 36, 0.86)';
            ctx.beginPath();
            ctx.roundRect(bx, by, tw, 18, 6);
            ctx.fill();
            ctx.fillStyle = '#f5e7c9';
            ctx.fillText(badgeText, bx + 7, by + 12.5);
            ctx.restore();
          }
        }

        // 16b. Active Terrain Intel Scan Radius Ring
        const ip = intelPinRef.current;
        if (ip) {
          const [wx, wy] = lonLatToXY(ip.lon, ip.lat);
          const [sx, sy] = worldToScreen(wx, wy, width, height, cam);
          const rPx = Math.max(12, ip.radiusKm * PX_PER_KM * cam.k);
          ctx.save();
          ctx.fillStyle = 'rgba(59, 122, 140, 0.12)';
          ctx.strokeStyle = 'rgba(59, 122, 140, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#d4a042';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 16c. Highlighted Logistics Shortest Path (from Verd-Bar / Transport Studio)
        const hlPath = highlightedLogisticsPathRef.current;
        if (hlPath && hlPath.waypoints.length >= 2) {
          const pts = hlPath.waypoints.map(([lon, lat]) => toScr(lon, lat));
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          // Outer glow
          ctx.strokeStyle = 'rgba(62, 240, 155, 0.32)';
          ctx.lineWidth = 9;
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.stroke();
          // Crisp animated dashed route
          ctx.strokeStyle = '#3ef09b';
          ctx.lineWidth = 3;
          ctx.setLineDash([10, 6]);
          ctx.lineDashOffset = -(now * 0.045) % 16;
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.stroke();
          ctx.setLineDash([]);
          // Origin & destination markers
          [pts[0], pts[pts.length - 1]].forEach(([px, py], idx) => {
            ctx.fillStyle = idx === 0 ? '#3ef09b' : '#f5bd4f';
            ctx.strokeStyle = '#0f161f';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(px, py, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          });
          // Midpoint badge
          const midPt = pts[Math.floor(pts.length / 2)];
          if (hlPath.label) {
            ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
            const tw = ctx.measureText(hlPath.label).width + 16;
            ctx.fillStyle = 'rgba(13, 20, 29, 0.9)';
            ctx.strokeStyle = '#3ef09b';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect(midPt[0] - tw / 2, midPt[1] - 26, tw, 20, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#d8f8e8';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(hlPath.label, midPt[0], midPt[1] - 16);
          }
          ctx.restore();
        }

        // 16d. Network Choke-Point Warning Beacons
        const cpIds = chokepointIdsRef.current;
        if (cpIds && cpIds.length > 0) {
          const cpSet = new Set(cpIds);
          const pulseR = 13 + Math.sin(now * 0.006) * 4;
          ctx.save();
          for (const n of A.nodes) {
            if (!cpSet.has(n.id)) continue;
            const [sx, sy] = toScr(n.lon, n.lat);
            if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;
            ctx.strokeStyle = 'rgba(245, 166, 62, 0.85)';
            ctx.fillStyle = 'rgba(245, 166, 62, 0.16)';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(sx, sy, pulseR, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = 'rgba(20, 16, 12, 0.9)';
            ctx.font = '700 8.5px "JetBrains Mono", monospace';
            const tag = 'CHOKE';
            const tw = ctx.measureText(tag).width + 8;
            ctx.beginPath();
            ctx.roundRect(sx - tw / 2, sy - pulseR - 14, tw, 13, 4);
            ctx.fill();
            ctx.fillStyle = '#ffbe55';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(tag, sx, sy - pulseR - 7.5);
          }
          ctx.restore();
        }

        // 16e. Cross-Age Visual Diff Overlay (Added / Moved / Changed / Removed)
        const diffRep = ageDiffOverlayRef.current;
        if (diffRep && diffRep.entries.length > 0) {
          ctx.save();
          for (const entry of diffRep.entries) {
            if (entry.status === 'moved' && entry.fromLonLat && entry.toLonLat) {
              const [x1, y1] = toScr(entry.fromLonLat[0], entry.fromLonLat[1]);
              const [x2, y2] = toScr(entry.toLonLat[0], entry.toLonLat[1]);
              if (
                Math.max(x1, x2) < -40 ||
                Math.min(x1, x2) > width + 40 ||
                Math.max(y1, y2) < -40 ||
                Math.min(y1, y2) > height + 40
              ) {
                continue;
              }
              ctx.strokeStyle = '#f5a63e';
              ctx.lineWidth = 2;
              ctx.setLineDash([5, 4]);
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.stroke();
              ctx.setLineDash([]);
              // Old ghost dot + arrowhead
              ctx.fillStyle = 'rgba(245, 166, 62, 0.45)';
              ctx.beginPath();
              ctx.arc(x1, y1, 4.5, 0, Math.PI * 2);
              ctx.fill();
              const ang = Math.atan2(y2 - y1, x2 - x1);
              ctx.fillStyle = '#f5a63e';
              ctx.beginPath();
              ctx.moveTo(x2, y2);
              ctx.lineTo(x2 - 9 * Math.cos(ang - 0.4), y2 - 9 * Math.sin(ang - 0.4));
              ctx.lineTo(x2 - 9 * Math.cos(ang + 0.4), y2 - 9 * Math.sin(ang + 0.4));
              ctx.closePath();
              ctx.fill();
            } else if (entry.status === 'added' && entry.toLonLat) {
              const [sx, sy] = toScr(entry.toLonLat[0], entry.toLonLat[1]);
              if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;
              ctx.strokeStyle = '#34d399';
              ctx.fillStyle = 'rgba(52, 211, 153, 0.18)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(sx, sy, 10, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else if (entry.status === 'removed' && entry.fromLonLat) {
              const [sx, sy] = toScr(entry.fromLonLat[0], entry.fromLonLat[1]);
              if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;
              ctx.strokeStyle = '#f43f5e';
              ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
              ctx.lineWidth = 1.6;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.arc(sx, sy, 9.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.setLineDash([]);
              if (cam.k >= 1.4) {
                ctx.fillStyle = '#fda4af';
                ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
                ctx.fillText(`− ${entry.label}`, sx + 12, sy + 3);
              }
            } else if (entry.status === 'changed' && (entry.toLonLat || entry.fromLonLat)) {
              const pt = entry.toLonLat || entry.fromLonLat!;
              const [sx, sy] = toScr(pt[0], pt[1]);
              if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(sx, sy, 9, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        // 16f. Living World — ghost previews (dashed) of what a hovered choice would create
        const ghosts = manifestGhostsRef.current;
        if (ghosts && ghosts.length) {
          const pulse = 0.55 + 0.45 * Math.sin(now / 320);
          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.lineDashOffset = -now / 60;
          for (const g of ghosts) {
            if (g.pts && g.pts.length >= 2) {
              ctx.strokeStyle = `rgba(250, 204, 21, ${0.55 + 0.35 * pulse})`;
              ctx.lineWidth = 2.4;
              ctx.beginPath();
              g.pts.forEach((p, i) => {
                const [x, y] = toScr(p[0], p[1]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              });
              if (g.kind === 'zone') ctx.closePath();
              ctx.stroke();
            }
            const [gx, gy] = toScr(g.lon, g.lat);
            if (gx < -60 || gx > width + 60 || gy < -60 || gy > height + 60) continue;
            ctx.strokeStyle = `rgba(250, 204, 21, ${0.7 + 0.3 * pulse})`;
            ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(gx, gy, 9 + 3 * pulse, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const gText = `? ${g.label}`;
            const tw = ctx.measureText(gText).width;
            ctx.fillStyle = 'rgba(20, 18, 12, 0.78)';
            ctx.fillRect(gx + 13, gy - 8, tw + 10, 16);
            ctx.fillStyle = '#fde68a';
            ctx.fillText(gText, gx + 18, gy);
            ctx.setLineDash([5, 4]);
          }
          ctx.restore();
        }

        // 16f2. Living Organism — pulsing Situation hotspot beacons
        const hotspots = livingHotspotsRef.current;
        if (hotspots && hotspots.length) {
          const pulse = 0.5 + 0.5 * Math.sin(now / 420);
          ctx.save();
          for (const hs of hotspots) {
            const [hx, hy] = toScr(hs.lon, hs.lat);
            if (hx < -90 || hx > width + 90 || hy < -90 || hy > height + 90) continue;
            const urgent = hs.progress >= 70;
            const ringColor = urgent ? 'rgba(244, 63, 94,' : 'rgba(245, 158, 11,';
            const fillHex = urgent ? '#fda4af' : '#fde68a';
            const rOuter = 13 + 7 * pulse;
            ctx.beginPath();
            ctx.arc(hx, hy, rOuter, 0, Math.PI * 2);
            ctx.strokeStyle = `${ringColor}${0.55 - 0.3 * pulse})`;
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(hx, hy, 7.5, 0, Math.PI * 2);
            ctx.fillStyle = `${ringColor}0.24)`;
            ctx.fill();
            ctx.strokeStyle = `${ringColor}0.92)`;
            ctx.lineWidth = 1.6;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(hx, hy, 2.8, 0, Math.PI * 2);
            ctx.fillStyle = fillHex;
            ctx.fill();

            const short = hs.label.length > 26 ? `${hs.label.slice(0, 24)}…` : hs.label;
            const badge = `${short} · ${Math.round(hs.progress)}%`;
            ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
            const bw = ctx.measureText(badge).width + 12;
            const bx = hx + 14;
            const by = hy - 9;
            ctx.fillStyle = darkMode ? 'rgba(15, 22, 32, 0.86)' : 'rgba(26, 22, 16, 0.82)';
            ctx.strokeStyle = `${ringColor}0.55)`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, 18, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = fillHex;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(badge, bx + 6, by + 9.5);
          }
          ctx.restore();
        }

        // 16g. Living World — newly manifested things "bloom" into existence
        const blooms = manifestBloomsRef.current;
        if (blooms.length) {
          ctx.save();
          for (const b of blooms) {
            const age = nowMs - b.startedAt;
            if (age < 0 || age > BLOOM_MS) continue;
            const t = age / BLOOM_MS;
            const fade = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
            // Lines draw themselves progressively along their path
            if (b.pts && b.pts.length >= 2) {
              const grow = Math.min(1, age / 1600);
              const scr = b.pts.map((p) => toScr(p[0], p[1]));
              let total = 0;
              for (let i = 1; i < scr.length; i++) total += Math.hypot(scr[i][0] - scr[i - 1][0], scr[i][1] - scr[i - 1][1]);
              let remain = total * grow;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(scr[0][0], scr[0][1]);
              for (let i = 1; i < scr.length && remain > 0; i++) {
                const seg = Math.hypot(scr[i][0] - scr[i - 1][0], scr[i][1] - scr[i - 1][1]);
                if (seg <= remain) {
                  ctx.lineTo(scr[i][0], scr[i][1]);
                  remain -= seg;
                } else {
                  const f = remain / Math.max(1e-6, seg);
                  ctx.lineTo(scr[i - 1][0] + (scr[i][0] - scr[i - 1][0]) * f, scr[i - 1][1] + (scr[i][1] - scr[i - 1][1]) * f);
                  remain = 0;
                }
              }
              if (b.kind === 'zone' && grow >= 1) ctx.closePath();
              ctx.strokeStyle = `rgba(52, 211, 153, ${0.28 * fade})`;
              ctx.lineWidth = 10;
              ctx.stroke();
              ctx.strokeStyle = `rgba(52, 211, 153, ${0.95 * fade})`;
              ctx.lineWidth = 3.5;
              ctx.stroke();
            }
            const [bx, by] = toScr(b.lon, b.lat);
            if (bx < -80 || bx > width + 80 || by < -80 || by > height + 80) continue;
            // Expanding ripples
            for (let r = 0; r < 3; r++) {
              const phase = ((age / 1400) + r / 3) % 1;
              ctx.strokeStyle = `rgba(52, 211, 153, ${(1 - phase) * 0.75 * fade})`;
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(bx, by, 6 + phase * 34, 0, Math.PI * 2);
              ctx.stroke();
            }
            // Core glow
            const pop = Math.min(1, age / 450);
            const grad = ctx.createRadialGradient(bx, by, 0, bx, by, 16 * pop + 1);
            grad.addColorStop(0, `rgba(209, 250, 229, ${0.95 * fade})`);
            grad.addColorStop(1, 'rgba(52, 211, 153, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(bx, by, 16 * pop + 1, 0, Math.PI * 2);
            ctx.fill();
            // Caption
            if (age > 300) {
              ctx.globalAlpha = fade * Math.min(1, (age - 300) / 500);
              ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              const text = `✦ ${b.label}`;
              const tw = ctx.measureText(text).width;
              ctx.fillStyle = 'rgba(6, 40, 30, 0.82)';
              ctx.fillRect(bx + 16, by - 20, tw + 12, 18);
              ctx.fillStyle = '#d1fae5';
              ctx.fillText(text, bx + 22, by - 11);
              ctx.globalAlpha = 1;
            }
          }
          ctx.restore();
        }

        // 17. Live Marquee Drag Rectangle
        if (marqueeRef.current) {
          const { x1, y1, x2, y2 } = marqueeRef.current;
          const rx = Math.min(x1, x2);
          const ry = Math.min(y1, y2);
          const rw = Math.abs(x2 - x1);
          const rh = Math.abs(y2 - y1);
          ctx.save();
          ctx.fillStyle = 'rgba(201, 159, 87, 0.16)';
          ctx.strokeStyle = '#e5be74';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 3]);
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);
          ctx.restore();
        }

        ctx.restore();

        // Lightweight performance & cache telemetry sampling
        const frameMs = performance.now() - frameStart;
        const pt = perfTrackRef.current;
        pt.frames++;
        pt.frameMs = pt.frameMs * 0.8 + frameMs * 0.2;
        if (now - pt.lastSec >= 600) {
          pt.fps = Math.min(120, Math.round((pt.frames * 1000) / Math.max(1, now - pt.lastSec)));
          pt.frames = 0;
          pt.lastSec = now;
        }
        if (now - pt.lastReport >= 500) {
          pt.lastReport = now;
          const stats = getBaseMapCacheStats();
          const entityCount = A.units.length + A.nodes.length + A.lines.length + A.zones.length;
          if (cfg.showPerfOverlay) {
            setPerfBadge({
              fps: pt.fps,
              ms: Number(pt.frameMs.toFixed(1)),
              cache: `${bakedMeta.width}px`,
            });
          }
          onPerfSampleRef.current?.({
            fps: pt.fps,
            frameMs: Number(pt.frameMs.toFixed(1)),
            cacheKey: bakedMeta.key,
            cacheWidth: bakedMeta.width,
            cacheHeight: bakedMeta.height,
            cacheBakes: stats.totalBakes,
            lastBakeMs: bakedMeta.bakeMs,
            renderedEntities: entityCount,
          });
        }
      };

      rafId = requestAnimationFrame(drawFrame);
      return () => {
        cancelAnimationFrame(rafId);
        if (settleTimerRef.current) {
          window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const ro = new ResizeObserver(() => requestDraw());
      ro.observe(container);
      return () => ro.disconnect();
    }, []);

    const hitTest = (sx: number, sy: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const cam = camRef.current;
      const A = ageRef.current;
      const L = layersRef.current;
      const sel = selectionRef.current;

      const toScr = (lon: number, lat: number) => {
        const [wx, wy] = lonLatToXY(lon, lat);
        return worldToScreen(wx, wy, width, height, cam);
      };

      // 0. Coupled Front shared-arc vertices (draggable directly even if zoomed in!)
      if (L.coupledFronts && (A.coupledFronts || []).length > 0) {
        for (const cf of A.coupledFronts) {
          const isSel = sel?.kind === 'coupledFront' && sel.id === cf.id;
          if (!isSel && cam.k < 1.8) continue;
          const pts = cf.arcPts || [];
          for (let i = 0; i < pts.length; i++) {
            const [vx, vy] = toScr(pts[i][0], pts[i][1]);
            if (Math.hypot(sx - vx, sy - vy) <= 9) {
              return { type: 'coupledVertex' as const, id: cf.id, idx: i };
            }
          }
          if (isSel) {
            for (let i = 0; i < pts.length - 1; i++) {
              const [x1, y1] = toScr(pts[i][0], pts[i][1]);
              const [x2, y2] = toScr(pts[i + 1][0], pts[i + 1][1]);
              if (Math.hypot(sx - (x1 + x2) / 2, sy - (y1 + y2) / 2) <= 8) {
                return { type: 'coupledMidpoint' as const, id: cf.id, afterIdx: i };
              }
            }
          }
        }
      }

      if (sel && (sel.kind === 'line' || sel.kind === 'zone')) {
        const pts =
          sel.kind === 'line'
            ? A.lines.find((l) => l.id === sel.id)?.pts
            : A.zones.find((z) => z.id === sel.id)?.pts;
        if (pts) {
          for (let i = 0; i < pts.length; i++) {
            const [vx, vy] = toScr(pts[i][0], pts[i][1]);
            if (Math.hypot(sx - vx, sy - vy) <= 9) {
              return { type: 'vertex' as const, kind: sel.kind, id: sel.id, idx: i };
            }
          }
          for (let i = 0; i < pts.length; i++) {
            if (sel.kind === 'line' && i === pts.length - 1) continue;
            const next = pts[(i + 1) % pts.length];
            const [x1, y1] = toScr(pts[i][0], pts[i][1]);
            const [x2, y2] = toScr(next[0], next[1]);
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            if (Math.hypot(sx - mx, sy - my) <= 8) {
              return { type: 'midpoint' as const, kind: sel.kind, id: sel.id, afterIdx: i };
            }
          }
        }
      }

      // Groups hit-test (collapsed aggregate badge OR expanded top header bar)
      if (L.groups && (A.groups || []).length > 0) {
        for (let i = A.groups.length - 1; i >= 0; i--) {
          const g = A.groups[i];
          const summary = computeGroupSummary(g, A);
          if (!summary.centroid) continue;
          const isCollapsed = g.collapsed || (g.kind === 'formation' && cam.k < 1.35);
          if (isCollapsed) {
            const [gx, gy] = toScr(summary.centroid[0], summary.centroid[1]);
            if (Math.abs(sx - gx) <= 66 && Math.abs(sy - gy) <= 18) {
              return { type: 'group' as const, group: g };
            }
          } else if (summary.memberCoords.length >= 2) {
            const scrPts = summary.memberCoords.map(([lo, la]) => toScr(lo, la));
            let minX = Infinity, maxX = -Infinity, minY = Infinity;
            for (const [px, py] of scrPts) {
              if (px < minX) minX = px;
              if (px > maxX) maxX = px;
              if (py < minY) minY = py;
            }
            const headerX = (minX + maxX) / 2;
            const headerY = minY - 38;
            if (Math.abs(sx - headerX) <= 75 && Math.abs(sy - headerY) <= 12) {
              return { type: 'group' as const, group: g };
            }
          }
        }
      }

      if (L.units) {
        for (let i = A.units.length - 1; i >= 0; i--) {
          const u = A.units[i];
          if (u.isDraft && !L.drafts) continue;
          const [ux, uy] = toScr(u.lon, u.lat);
          if (Math.abs(sx - ux) <= 16 && Math.abs(sy - uy) <= 12) {
            return { type: 'unit' as const, unit: u };
          }
        }
      }

      const checkNodeVisible = (n: MapNode) => {
        switch (n.category) {
          case 'place': return L.places;
          case 'base': return L.bases;
          case 'fort': return L.forts;
          case 'airfield': return L.air;
          case 'industry': return L.ind;
          case 'oil': return L.oil;
          case 'depot': return L.serv;
          case 'site': return L.sites;
          case 'crossing': return L.cross;
          case 'mine': return L.mines;
          case 'story': return L.story;
          case 'fourthSeal': return L.fourth;
          case 'housePost': return L.houses;
          case 'pin': return L.pins;
        }
      };

      for (const pass of ['special', 'place'] as const) {
        for (let i = A.nodes.length - 1; i >= 0; i--) {
          const n = A.nodes[i];
          if (pass === 'special' && n.category === 'place') continue;
          if (pass === 'place' && n.category !== 'place') continue;
          if (!checkNodeVisible(n)) continue;
          const [nx, ny] = toScr(n.lon, n.lat);
          const hitR = n.category === 'fort' ? 13 : n.category === 'place' ? 8 : 10;
          if (Math.hypot(sx - nx, sy - ny) <= hitR) {
            return { type: 'node' as const, node: n };
          }
        }
      }

      // Graph Edges hit-test (midpoint badge)
      if (L.links && (A.edges || []).length > 0) {
        for (let i = A.edges.length - 1; i >= 0; i--) {
          const edge = A.edges[i];
          const p1 = resolveEntityAnchor(A, edge.fromKind, edge.fromId);
          const p2 = resolveEntityAnchor(A, edge.toKind, edge.toId);
          if (!p1 || !p2) continue;
          const [x1, y1] = toScr(p1[0], p1[1]);
          const [x2, y2] = toScr(p2[0], p2[1]);
          const dx = x2 - x1;
          const dy = y2 - y1;
          const dist = Math.hypot(dx, dy) || 1;
          const bend = Math.min(36, dist * 0.16);
          const cx = (x1 + x2) / 2 - (dy / dist) * bend;
          const cy = (y1 + y2) / 2 + (dx / dist) * bend;
          const bx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
          const by = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
          if (Math.abs(sx - bx) <= 18 && Math.abs(sy - by) <= 10) {
            return { type: 'edge' as const, edge };
          }
        }
      }

      // Coupled Front seam hit-test
      if (L.coupledFronts && (A.coupledFronts || []).length > 0) {
        for (let i = A.coupledFronts.length - 1; i >= 0; i--) {
          const cf = A.coupledFronts[i];
          for (let j = 1; j < cf.arcPts.length; j++) {
            const [x1, y1] = toScr(cf.arcPts[j - 1][0], cf.arcPts[j - 1][1]);
            const [x2, y2] = toScr(cf.arcPts[j][0], cf.arcPts[j][1]);
            if (distToSegmentSq(sx, sy, x1, y1, x2, y2) <= 64) {
              return { type: 'coupledFront' as const, front: cf };
            }
          }
        }
      }

      for (let i = A.lines.length - 1; i >= 0; i--) {
        const l = A.lines[i];
        if (l.pts.length < 2) continue;
        if (l.category === 'front' && !L.fronts) continue;
        if (l.category === 'axis' && !L.axis) continue;
        if (l.category === 'supply' && !L.supply) continue;
        if (l.category === 'border' && !L.borders) continue;
        if (l.category === 'rail' && !L.rail) continue;
        if (l.category === 'route' && !L.routes) continue;
        if (l.category === 'cargo' && !L.cargo) continue;
        if (l.category === 'oilFlow' && !L.oil) continue;
        if (l.category === 'fourthPack' && !L.fourth) continue;
        if (l.category === 'houseLine' && !L.houses) continue;
        if (l.category === 'draftLine' && !L.drafts) continue;

        for (let j = 1; j < l.pts.length; j++) {
          const [x1, y1] = toScr(l.pts[j - 1][0], l.pts[j - 1][1]);
          const [x2, y2] = toScr(l.pts[j][0], l.pts[j][1]);
          if (distToSegmentSq(sx, sy, x1, y1, x2, y2) <= 49) {
            return { type: 'line' as const, line: l };
          }
        }
      }

      for (let i = A.zones.length - 1; i >= 0; i--) {
        const z = A.zones[i];
        if (z.category === 'tier' && !L.tiers) continue;
        if (z.category === 'legion' && !L.legions) continue;
        if (z.category === 'zone' && !L.zones) continue;
        if (z.category === 'fourthZone' && !L.fourth) continue;
        if (z.category === 'agri' && !L.agri) continue;

        if (z.category === 'agri' && z.center) {
          const [cx, cy] = toScr(z.center[0], z.center[1]);
          if (Math.hypot(sx - cx, sy - cy) <= 24) return { type: 'zone' as const, zone: z };
          continue;
        }
        if (z.pts && z.pts.length >= 3) {
          const poly = z.pts.map((p) => toScr(p[0], p[1]));
          if (pointInPolygon(sx, sy, poly)) {
            return { type: 'zone' as const, zone: z };
          }
        }
      }

      return null;
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wx, wy] = screenToWorld(sx, sy);
      const [lon, lat] = xyToLonLat(wx, wy);

      if (lockDirectEditingRef.current) {
        const hitLocked = hitTest(sx, sy);
        if (hitLocked) {
          onMultiSelect([]);
          if (hitLocked.type === 'group') onSelect({ kind: 'group', id: hitLocked.group.id });
          else if (hitLocked.type === 'unit') onSelect({ kind: 'unit', id: hitLocked.unit.id });
          else if (hitLocked.type === 'node') onSelect({ kind: 'node', id: hitLocked.node.id });
          else if (hitLocked.type === 'edge') onSelect({ kind: 'edge', id: hitLocked.edge.id });
          else if (hitLocked.type === 'coupledFront') onSelect({ kind: 'coupledFront', id: hitLocked.front.id });
          else if (hitLocked.type === 'line') onSelect({ kind: 'line', id: hitLocked.line.id });
          else if (hitLocked.type === 'zone') onSelect({ kind: 'zone', id: hitLocked.zone.id });
        }
        // Always allow dragging to pan even over units/nodes while rules are locked
        dragRef.current = {
          mode: 'pan',
          startX: sx,
          startY: sy,
          startCamX: camRef.current.x,
          startCamY: camRef.current.y,
          moved: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (tool === 'paintTerrain') {
        dragRef.current = { mode: 'paintTerrain', moved: false };
        lastPaintStampRef.current = performance.now();
        onPaintTerrainAtRef.current?.(lon, lat);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (tool === 'place') {
        onPlaceAt(lon, lat);
        return;
      }

      if (tool === 'stamp') {
        onStampAt(lon, lat);
        return;
      }

      if (tool === 'drawLine' || tool === 'drawZone') {
        draftPtsRef.current = [...draftPtsRef.current, [lon, lat]];
        setDraftCount(draftPtsRef.current.length);
        requestDraw();
        return;
      }

      if (tool === 'measure') {
        measurePtsRef.current = [...measurePtsRef.current, [lon, lat]];
        setMeasurePts([...measurePtsRef.current]);
        requestDraw();
        return;
      }

      if (tool === 'link') {
        const hit = hitTest(sx, sy);
        let picked: { kind: GraphEntityKind; id: string; label: string } | null = null;
        if (hit?.type === 'unit') picked = { kind: 'unit', id: hit.unit.id, label: hit.unit.label };
        else if (hit?.type === 'node') picked = { kind: 'node', id: hit.node.id, label: hit.node.name };
        else if (hit?.type === 'group') picked = { kind: 'group', id: hit.group.id, label: hit.group.name };
        else if (hit?.type === 'zone') picked = { kind: 'zone', id: hit.zone.id, label: hit.zone.label };

        if (!picked) {
          linkStartRef.current = null;
          setLinkSourceLabel(null);
          requestDraw();
          return;
        }
        if (!linkStartRef.current) {
          linkStartRef.current = picked;
          setLinkSourceLabel(picked.label);
          requestDraw();
        } else {
          if (!(linkStartRef.current.kind === picked.kind && linkStartRef.current.id === picked.id)) {
            onCommitLink(linkStartRef.current.kind, linkStartRef.current.id, picked.kind, picked.id);
          }
          linkStartRef.current = null;
          setLinkSourceLabel(null);
          requestDraw();
        }
        return;
      }

      if (tool === 'boxSelect' || (tool === 'select' && e.shiftKey)) {
        marqueeRef.current = { x1: sx, y1: sy, x2: sx, y2: sy };
        dragRef.current = { mode: 'marquee', startX: sx, startY: sy, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        requestDraw();
        return;
      }

      const hit = hitTest(sx, sy);

      if (hit?.type === 'coupledVertex') {
        onSelect({ kind: 'coupledFront', id: hit.id });
        if (e.altKey) {
          const cf = (age.coupledFronts || []).find((f) => f.id === hit.id);
          if (cf && cf.arcPts.length > 2) {
            onPushHistory();
            onUpdateCoupledFrontArc(hit.id, cf.arcPts.filter((_, idx) => idx !== hit.idx));
          }
          return;
        }
        onPushHistory();
        dragRef.current = { mode: 'coupledVertex', id: hit.id, idx: hit.idx, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (hit?.type === 'coupledMidpoint') {
        const cf = (age.coupledFronts || []).find((f) => f.id === hit.id);
        if (cf) {
          onPushHistory();
          const next = [...cf.arcPts];
          next.splice(hit.afterIdx + 1, 0, [lon, lat]);
          onUpdateCoupledFrontArc(hit.id, next);
          dragRef.current = { mode: 'coupledVertex', id: hit.id, idx: hit.afterIdx + 1, moved: true };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }

      if (hit?.type === 'vertex') {
        if (e.altKey) {
          onPushHistory();
          if (hit.kind === 'line') {
            const target = age.lines.find((l) => l.id === hit.id);
            if (target && target.pts.length > 2) {
              onUpdateLinePts(hit.id, target.pts.filter((_, idx) => idx !== hit.idx));
            }
          } else {
            const target = age.zones.find((z) => z.id === hit.id);
            if (target?.pts && target.pts.length > 3) {
              onUpdateZonePts(hit.id, target.pts.filter((_, idx) => idx !== hit.idx));
            }
          }
          return;
        }
        onPushHistory();
        dragRef.current = {
          mode: hit.kind === 'line' ? 'lineVertex' : 'zoneVertex',
          id: hit.id,
          idx: hit.idx,
          moved: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (hit?.type === 'midpoint') {
        onPushHistory();
        if (hit.kind === 'line') {
          const target = age.lines.find((l) => l.id === hit.id);
          if (target) {
            const next = [...target.pts];
            next.splice(hit.afterIdx + 1, 0, [lon, lat]);
            onUpdateLinePts(hit.id, next);
            dragRef.current = {
              mode: 'lineVertex',
              id: hit.id,
              idx: hit.afterIdx + 1,
              moved: true,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        } else {
          const target = age.zones.find((z) => z.id === hit.id);
          if (target?.pts) {
            const next = [...target.pts];
            next.splice(hit.afterIdx + 1, 0, [lon, lat]);
            onUpdateZonePts(hit.id, next);
            dragRef.current = {
              mode: 'zoneVertex',
              id: hit.id,
              idx: hit.afterIdx + 1,
              moved: true,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }
        return;
      }

      if (hit?.type === 'group') {
        onMultiSelect([]);
        onSelect({ kind: 'group', id: hit.group.id });
        onPushHistory();
        dragRef.current = { mode: 'group', id: hit.group.id, lastLon: lon, lastLat: lat, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (hit?.type === 'unit') {
        onMultiSelect([]);
        onSelect({ kind: 'unit', id: hit.unit.id });
        onPushHistory();
        dragRef.current = { mode: 'unit', id: hit.unit.id, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }

      if (hit?.type === 'node') {
        onMultiSelect([]);
        onSelect({ kind: 'node', id: hit.node.id });
        if (hit.node.category !== 'place') {
          onPushHistory();
          dragRef.current = { mode: 'node', id: hit.node.id, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return;
      }

      if (hit?.type === 'edge') {
        onMultiSelect([]);
        onSelect({ kind: 'edge', id: hit.edge.id });
        return;
      }

      if (hit?.type === 'coupledFront') {
        onMultiSelect([]);
        onSelect({ kind: 'coupledFront', id: hit.front.id });
        return;
      }

      if (hit?.type === 'line') {
        onMultiSelect([]);
        onSelect({ kind: 'line', id: hit.line.id });
        return;
      }

      if (hit?.type === 'zone') {
        onMultiSelect([]);
        onSelect({ kind: 'zone', id: hit.zone.id });
        return;
      }

      dragRef.current = {
        mode: 'pan',
        startX: sx,
        startY: sy,
        startCamX: camRef.current.x,
        startCamY: camRef.current.y,
        moved: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wx, wy] = screenToWorld(sx, sy);
      const [lon, lat] = xyToLonLat(wx, wy);
      pointerLonLatRef.current = [lon, lat];
      setCursorReadout(formatCoord(lon, lat));

      if (tool === 'drawLine' || tool === 'drawZone' || (tool === 'link' && linkStartRef.current)) {
        requestDraw();
      }

      const d = dragRef.current;
      if (d) {
        if (d.mode === 'paintTerrain') {
          d.moved = true;
          const nowTs = performance.now();
          if (nowTs - lastPaintStampRef.current >= 32) {
            lastPaintStampRef.current = nowTs;
            onPaintTerrainAtRef.current?.(lon, lat);
          }
        } else if (d.mode === 'marquee') {
          d.moved = true;
          marqueeRef.current = { x1: d.startX, y1: d.startY, x2: sx, y2: sy };
          requestDraw();
        } else if (d.mode === 'pan') {
          const dx = sx - d.startX;
          const dy = sy - d.startY;
          if (Math.hypot(dx, dy) > 3) d.moved = true;
          const cam = camRef.current;
          cam.x = Math.max(-100, Math.min(PROJ.vw + 100, d.startCamX - dx / cam.k));
          cam.y = Math.max(-100, Math.min(PROJ.vh + 100, d.startCamY - dy / cam.k));
          animRef.current = null;
          requestDraw();
        } else if (d.mode === 'unit') {
          d.moved = true;
          if (!onUnitMoveEndRef.current) {
            onMoveUnit(d.id, lon, lat);
          } else {
            const u = ageRef.current.units.find((x) => x.id === d.id);
            if (u) {
              unitDragTargetRef.current = { id: d.id, origin: [u.lon, u.lat], target: [lon, lat] };
              requestDraw();
            }
          }
        } else if (d.mode === 'node') {
          d.moved = true;
          onMoveNode(d.id, lon, lat);
        } else if (d.mode === 'group') {
          const dLon = lon - d.lastLon;
          const dLat = lat - d.lastLat;
          if (Math.abs(dLon) > 0.0005 || Math.abs(dLat) > 0.0005) {
            d.moved = true;
            d.lastLon = lon;
            d.lastLat = lat;
            onMoveGroupBy(d.id, dLon, dLat);
          }
        } else if (d.mode === 'coupledVertex') {
          d.moved = true;
          const cf = (ageRef.current.coupledFronts || []).find((f) => f.id === d.id);
          if (cf) {
            const next = [...cf.arcPts];
            next[d.idx] = [lon, lat];
            onUpdateCoupledFrontArc(d.id, next);
          }
        } else if (d.mode === 'lineVertex') {
          d.moved = true;
          const line = ageRef.current.lines.find((l) => l.id === d.id);
          if (line) {
            const next = [...line.pts];
            next[d.idx] = [lon, lat];
            onUpdateLinePts(d.id, next);
          }
        } else if (d.mode === 'zoneVertex') {
          d.moved = true;
          const zone = ageRef.current.zones.find((z) => z.id === d.id);
          if (zone?.pts) {
            const next = [...zone.pts];
            next[d.idx] = [lon, lat];
            onUpdateZonePts(d.id, next);
          }
        }
        setHoverInfo(null);
        return;
      }

      if (tool === 'select' || tool === 'link') {
        const hit = hitTest(sx, sy);
        if (hit?.type === 'group') {
          const sum = computeGroupSummary(hit.group, ageRef.current);
          setHoverInfo({
            title: hit.group.name,
            subtitle: `Group (${hit.group.kind}) · ${sum.unitCount} units, ${sum.nodeCount} nodes · Double-click to ${hit.group.collapsed ? 'expand' : 'collapse'}`,
            reviewStatus: hit.group.reviewStatus,
            reviewNote: hit.group.reviewNote,
            x: sx,
            y: sy,
          });
        } else if (hit?.type === 'unit') {
          setHoverInfo({
            title: hit.unit.label,
            subtitle: `${hit.unit.side} · ${hit.unit.echelon || hit.unit.type}${hit.unit.strength ? ` · ${hit.unit.strength}` : ''}`,
            reviewStatus: hit.unit.reviewStatus,
            reviewNote: hit.unit.reviewNote,
            x: sx,
            y: sy,
          });
        } else if (hit?.type === 'node') {
          const m = computeNodeMetrics(
            hit.node,
            ageRef.current.meta.year,
            ageRef.current.growth || DEFAULT_GROWTH_CONFIG
          );
          const popTag = m.effectivePop ? ` · Pop ${formatPopulationK(m.effectivePop)}` : '';
          setHoverInfo({
            title: hit.node.name,
            subtitle: hit.node.localPlanId
              ? `${hit.node.category}${popTag} · Double-click for Local Plan`
              : `${hit.node.storyTitle || hit.node.subtype || hit.node.category}${popTag}`,
            reviewStatus: hit.node.reviewStatus,
            reviewNote: hit.node.reviewNote,
            x: sx,
            y: sy,
          });
        } else if (hit?.type === 'coupledFront' || hit?.type === 'coupledVertex') {
          const cf =
            hit.type === 'coupledFront'
              ? hit.front
              : (ageRef.current.coupledFronts || []).find((f) => f.id === hit.id);
          if (cf) {
            setHoverInfo({
              title: cf.name,
              subtitle: `Coupled Front (${cf.leftLabel} ↔ ${cf.rightLabel}) · Drag knots to push/pull both sectors`,
              reviewStatus: cf.reviewStatus,
              reviewNote: cf.reviewNote,
              x: sx,
              y: sy,
            });
          }
        } else if (hit?.type === 'edge') {
          setHoverInfo({
            title: hit.edge.label || RELATION_META[hit.edge.relation]?.label || hit.edge.relation,
            subtitle: `Relational Link · ${hit.edge.relation}`,
            x: sx,
            y: sy,
          });
        } else if (hit?.type === 'line') {
          setHoverInfo({
            title: hit.line.label,
            subtitle: `${hit.line.category} · ${Math.round(polylineKm(hit.line.pts))} km`,
            reviewStatus: hit.line.reviewStatus,
            reviewNote: hit.line.reviewNote,
            x: sx,
            y: sy,
          });
        } else if (hit?.type === 'zone') {
          setHoverInfo({
            title: hit.zone.label,
            subtitle: hit.zone.notes || hit.zone.category,
            reviewStatus: hit.zone.reviewStatus,
            reviewNote: hit.zone.reviewNote,
            x: sx,
            y: sy,
          });
        } else {
          setHoverInfo(null);
        }
      } else {
        setHoverInfo(null);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const d = dragRef.current;
      if (d?.mode === 'marquee' && marqueeRef.current && canvasRef.current) {
        const { x1, y1, x2, y2 } = marqueeRef.current;
        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        const minY = Math.min(y1, y2);
        const maxY = Math.max(y1, y2);
        const width = canvasRef.current.clientWidth;
        const height = canvasRef.current.clientHeight;
        const cam = camRef.current;
        const A = ageRef.current;
        const L = layersRef.current;

        const picked: EntityRef[] = [];
        const hasRealDrag = Math.abs(x2 - x1) > 8 && Math.abs(y2 - y1) > 8;
        if (hasRealDrag) {
          if (L.units) {
            for (const u of A.units) {
              if (u.isDraft && !L.drafts) continue;
              const [wx, wy] = lonLatToXY(u.lon, u.lat);
              const [sx, sy] = worldToScreen(wx, wy, width, height, cam);
              if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
                picked.push({ kind: 'unit', id: u.id });
              }
            }
          }
          for (const n of A.nodes) {
            if (n.category === 'place' && !L.places) continue;
            if (n.category === 'fort' && !L.forts) continue;
            if (n.category === 'base' && !L.bases) continue;
            if (n.category === 'depot' && !L.serv) continue;
            if (n.category === 'industry' && !L.ind) continue;
            if (n.category === 'oil' && !L.oil) continue;
            const [wx, wy] = lonLatToXY(n.lon, n.lat);
            const [sx, sy] = worldToScreen(wx, wy, width, height, cam);
            if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
              picked.push({ kind: 'node', id: n.id });
            }
          }
          // Persist the drawn geographic box even when 0 entities are inside!
          const [wxA, wyA] = screenToWorld(minX, minY);
          const [wxB, wyB] = screenToWorld(maxX, maxY);
          const [lonA, latA] = xyToLonLat(wxA, wyA);
          const [lonB, latB] = xyToLonLat(wxB, wyB);
          onChangeGeoBox?.({
            minLon: Math.min(lonA, lonB),
            maxLon: Math.max(lonA, lonB),
            minLat: Math.min(latA, latB),
            maxLat: Math.max(latA, latB),
          });
        } else {
          onChangeGeoBox?.(null);
        }
        marqueeRef.current = null;
        if (picked.length === 1) {
          onMultiSelect([]);
          onSelect(picked[0]);
        } else {
          onSelect(null);
          onMultiSelect(picked);
        }
        requestDraw();
      } else if (d?.mode === 'unit' && d.moved && onUnitMoveEndRef.current && canvasRef.current) {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const [wx, wy] = screenToWorld(sx, sy);
        const [dropLon, dropLat] = xyToLonLat(wx, wy);
        unitDragTargetRef.current = null;
        requestDraw();
        onUnitMoveEndRef.current(d.id, dropLon, dropLat);
      } else if (d?.mode === 'pan' && !d.moved) {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const [wx, wy] = screenToWorld(sx, sy);
        const [clickLon, clickLat] = xyToLonLat(wx, wy);
        if (onMapClickRef.current) {
          onMapClickRef.current(clickLon, clickLat);
        } else {
          onSelect(null);
          onMultiSelect([]);
          onChangeGeoBox?.(null);
        }
        onMapAnchorRef.current?.(clickLon, clickLat);
      }
      unitDragTargetRef.current = null;
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    };

    const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      if (!onCanvasContextMenu) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wx, wy] = screenToWorld(sx, sy);
      const [lon, lat] = xyToLonLat(wx, wy);

      const hit = hitTest(sx, sy);
      let hitTarget: SelectionTarget = null;
      let hitLabel: string | undefined;
      let hitFlagged = false;

      if (hit?.type === 'unit') {
        hitTarget = { kind: 'unit', id: hit.unit.id };
        hitLabel = `${hit.unit.label} (${hit.unit.echelon})`;
        hitFlagged = Boolean(hit.unit.reviewStatus && hit.unit.reviewStatus !== 'canon');
      } else if (hit?.type === 'node') {
        hitTarget = { kind: 'node', id: hit.node.id };
        hitLabel = hit.node.name;
        hitFlagged = Boolean(hit.node.reviewStatus && hit.node.reviewStatus !== 'canon');
      } else if (hit?.type === 'group') {
        hitTarget = { kind: 'group', id: hit.group.id };
        hitLabel = hit.group.name;
      } else if (hit?.type === 'line') {
        hitTarget = { kind: 'line', id: hit.line.id };
        hitLabel = hit.line.label || hit.line.category;
        hitFlagged = Boolean(hit.line.reviewStatus && hit.line.reviewStatus !== 'canon');
      } else if (hit?.type === 'zone') {
        hitTarget = { kind: 'zone', id: hit.zone.id };
        hitLabel = hit.zone.label || hit.zone.category;
        hitFlagged = Boolean(hit.zone.reviewStatus && hit.zone.reviewStatus !== 'canon');
      } else if (hit?.type === 'coupledFront') {
        hitTarget = { kind: 'coupledFront', id: hit.front.id };
        hitLabel = hit.front.name;
      }

      const gBox = activeGeoBoxRef.current;
      const inActiveBox = Boolean(
        gBox &&
          lon >= gBox.minLon &&
          lon <= gBox.maxLon &&
          lat >= gBox.minLat &&
          lat <= gBox.maxLat
      );

      onCanvasContextMenu({
        clientX: e.clientX,
        clientY: e.clientY,
        lon,
        lat,
        hitTarget,
        hitLabel,
        hitFlagged,
        inActiveBox,
      });
    };

    const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (tool === 'drawLine' && draftPtsRef.current.length >= 2) {
        onCommitLine([...draftPtsRef.current]);
        draftPtsRef.current = [];
        setDraftCount(0);
        requestDraw();
        return;
      }
      if (tool === 'drawZone' && draftPtsRef.current.length >= 3) {
        onCommitZone([...draftPtsRef.current]);
        draftPtsRef.current = [];
        setDraftCount(0);
        requestDraw();
        return;
      }
      if (tool === 'select') {
        const rect = e.currentTarget.getBoundingClientRect();
        const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
        if (hit?.type === 'group') {
          onToggleGroupCollapsed(hit.group.id);
        } else if (hit?.type === 'node' && hit.node.localPlanId) {
          onOpenLocalPlan(hit.node.localPlanId);
        }
      }
    };

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const onWheelNative = (e: WheelEvent) => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const cam = camRef.current;
        const [wxBefore, wyBefore] = screenToWorld(sx, sy);

        const cfg = runtimeConfigRef.current;
        const factor = e.deltaY < 0 ? cfg.zoomSensitivity : 1 / cfg.zoomSensitivity;
        const nextK = Math.max(cfg.minZoom, Math.min(cfg.maxZoom, cam.k * factor));
        cam.k = nextK;
        cam.x = wxBefore - (sx - rect.width / 2) / nextK;
        cam.y = wyBefore - (sy - rect.height / 2) / nextK;
        animRef.current = null;
        requestDraw();
      };
      canvas.addEventListener('wheel', onWheelNative, { passive: false });
      return () => {
        canvas.removeEventListener('wheel', onWheelNative);
      };
    }, [screenToWorld, requestDraw]);

    // Drag & Drop from Entity Catalog or Other Ages directly onto the map!
    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      if (e.dataTransfer.types.includes('application/x-thrace-entity')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragOver(true);
      }
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      setIsDragOver(false);
      const raw = e.dataTransfer.getData('application/x-thrace-entity');
      if (!raw || !canvasRef.current) return;
      e.preventDefault();
      try {
        const payload = JSON.parse(raw) as CanvasDropPayload;
        const rect = canvasRef.current.getBoundingClientRect();
        const [wx, wy] = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        const [lon, lat] = xyToLonLat(wx, wy);
        onDropPayloadAt(payload, lon, lat);
      } catch {
        // ignore invalid payload
      }
    };

    const totalMeasKm = polylineKm(measurePts);
    const travel = computeTravelEstimates(totalMeasKm);

    return (
      <div
        ref={containerRef}
        onDragOver={handleDragOver}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`relative h-full w-full overflow-hidden select-none bg-[#879eab] ${
          isDragOver ? 'ring-2 ring-inset ring-[#c99f57]' : ''
        }`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
          className={`h-full w-full block ${
            tool === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
          }`}
        />

        {/* Drop target cue */}
        {isDragOver && (
          <div className="glass-panel pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-2xl px-4 py-2 text-xs font-medium text-[#7b6137]">
            Drop to place into {age.name}
          </div>
        )}

        {/* Active Link Mode Banner */}
        {tool === 'link' && (
          <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-2xl px-4 py-2 text-xs text-[#2c2f33]">
            <span>
              {linkSourceLabel ? (
                <>
                  Linking <strong className="text-[#51686a]">{linkSourceLabel}</strong> ({linkRelation})
                  → click target entity on the map
                </>
              ) : (
                <>
                  Relational Link ({linkRelation}): click a source unit, depot, city, or group
                </>
              )}
            </span>
          </div>
        )}

        {/* Active Box Select Banner */}
        {tool === 'boxSelect' && (
          <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-2xl px-4 py-2 text-xs text-[#2c2f33]">
            Drag a box over units or cities to multi-select and group them (or hold Shift+Drag anytime)
          </div>
        )}

        {/* Stamp mode active banner */}
        {tool === 'stamp' && activeStampItem && (
          <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-2xl px-4 py-2 text-xs text-[#2c2f33]">
            <span>
              Stamp:{' '}
              <strong className="text-[#7b6137]">{activeStampItem.name}</strong> · Click map to
              drop copies · Esc to finish
            </span>
          </div>
        )}

        {/* Hover tooltip */}
        {hoverInfo && (
          <div
            className="glass-panel pointer-events-none absolute z-20 max-w-[260px] rounded-xl px-3 py-1.5"
            style={{
              left: Math.min(hoverInfo.x + 14, (containerRef.current?.clientWidth || 1000) - 270),
              top: Math.max(10, hoverInfo.y - 54),
            }}
          >
            <div className="text-xs font-semibold text-[#272a2e] leading-snug">{hoverInfo.title}</div>
            <div className="text-[11px] text-[#5f6367] capitalize">{hoverInfo.subtitle}</div>
            {hoverInfo.reviewStatus && hoverInfo.reviewStatus !== 'canon' && (
              <div
                className="mt-1 border-t border-[#2c2f33]/10 pt-1 text-[11px] font-medium"
                style={{ color: REVIEW_STATUS_META[hoverInfo.reviewStatus].color }}
              >
                {REVIEW_STATUS_META[hoverInfo.reviewStatus].label}
                {hoverInfo.reviewNote ? ` · ${hoverInfo.reviewNote}` : ''}
              </div>
            )}
          </div>
        )}

        {/* Terrain Art Brush Active Banner */}
        {tool === 'paintTerrain' && (
          <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-2xl px-4 py-2 text-xs text-[#2c2f33] max-w-[calc(100vw-24px)]">
            <span>
              <strong>Terrain Art Brush:</strong> Click or drag inside any scanned terrain patch to paint elevation &amp; ground cover
            </span>
            <button
              type="button"
              onClick={() => onExitDrawTool?.()}
              className="rounded-xl bg-[#2c2f33] px-3 py-1 text-[11px] font-medium text-[#fbf9f4] whitespace-nowrap shrink-0"
            >
              Done
            </button>
          </div>
        )}

        {/* Active drawing banner */}
        {(tool === 'drawLine' || tool === 'drawZone') && (
          <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-2xl px-4 py-2 text-xs text-[#2c2f33] max-w-[calc(100vw-24px)]">
            <span>
              {tool === 'drawLine' ? 'Drawing line' : 'Drawing zone'} ·{' '}
              <span className="font-mono-num font-semibold text-[#7b6137]">{draftCount} pts</span> ·
              Click to add vertices, double-click to finish
            </span>
            <button
              type="button"
              onClick={() => {
                const pts = draftPtsRef.current;
                if (tool === 'drawLine' && pts.length >= 2) onCommitLine([...pts]);
                if (tool === 'drawZone' && pts.length >= 3) onCommitZone([...pts]);
                draftPtsRef.current = [];
                setDraftCount(0);
                requestDraw();
              }}
              disabled={tool === 'drawLine' ? draftCount < 2 : draftCount < 3}
              className="rounded-xl bg-[#2c2f33] px-3 py-1 text-[11px] font-medium text-[#fbf9f4] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Finish
            </button>
            <button
              type="button"
              onClick={() => {
                draftPtsRef.current = [];
                setDraftCount(0);
                requestDraw();
                onExitDrawTool?.();
              }}
              className="rounded-xl border border-[#2c2f33]/15 px-2.5 py-1 text-[11px] text-[#5f6367] hover:text-[#2c2f33] whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Measure Banner */}
        {tool === 'measure' && (
          <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-4 rounded-2xl px-4 py-2 text-xs text-[#2c2f33]">
            {measurePts.length < 2 ? (
              <span className="text-[#5f6367]">
                Click points along a route to measure distance &amp; travel time.
              </span>
            ) : (
              <>
                <span className="font-mono-num font-semibold text-[#7b6137]">
                  {Math.round(totalMeasKm).toLocaleString()} km
                </span>
                <span className="text-[#5f6367]">
                  March <strong className="font-mono-num text-[#2c2f33]">{travel.marchDays.toFixed(1)}d</strong>
                </span>
                <span className="text-[#5f6367]">
                  Motor <strong className="font-mono-num text-[#2c2f33]">{travel.motorHours.toFixed(1)}h</strong>
                </span>
                <span className="text-[#5f6367]">
                  Rail <strong className="font-mono-num text-[#2c2f33]">{travel.railHours.toFixed(1)}h</strong>
                </span>
                <span className="text-[#5f6367]">
                  Convoy <strong className="font-mono-num text-[#2c2f33]">{travel.convoyHours.toFixed(1)}h</strong>
                </span>
                <span className="text-[#5f6367]">
                  Air <strong className="font-mono-num text-[#2c2f33]">{Math.round(travel.airMinutes)}m</strong>
                </span>
              </>
            )}
            {measurePts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  measurePtsRef.current = [];
                  setMeasurePts([]);
                  requestDraw();
                }}
                className="rounded-xl border border-[#2c2f33]/15 px-2.5 py-0.5 text-[11px] text-[#5f6367] hover:text-[#2c2f33] whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {/* Quiet Frosted Scale Bar & Coordinate Readout */}
        <div className="glass-panel-soft pointer-events-none absolute bottom-4 left-4 z-10 flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[11px] text-[#4a4f54]">
          <div className="flex items-center gap-2">
            <div
              ref={scaleBarDomRef}
              className="h-1.5 border-x border-b border-[#6c7074]"
              style={{ width: '90px' }}
            />
            <span ref={scaleLabelDomRef} className="font-mono-num">
              200 km
            </span>
          </div>
          <span className="text-[#2c2f33]/25">·</span>
          <span ref={zoomLabelDomRef} className="font-mono-num font-medium text-[#7b6137]">
            0.7×
          </span>
          {cursorReadout && (
            <>
              <span className="text-[#2c2f33]/25">·</span>
              <span className="font-mono-num text-[#64686c]">{cursorReadout}</span>
            </>
          )}
          {runtimeConfig.showPerfOverlay && perfBadge && (
            <>
              <span className="text-[#2c2f33]/25">·</span>
              <span className="font-mono-num text-[#2f5b69]">
                {perfBadge.fps}fps · {perfBadge.ms}ms · {perfBadge.cache}
              </span>
            </>
          )}
        </div>
      </div>
    );
  }
);
