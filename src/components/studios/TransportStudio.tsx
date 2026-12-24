import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  CheckCircle2,
  Compass,
  Crosshair,
  Flame,
  GitBranch,
  LayoutGrid,
  Link2,
  MapPin,
  Network,
  Package,
  Play,
  Plus,
  RotateCcw,
  Route as RouteIcon,
  Search,
  ShieldAlert,
  Ship,
  Sparkles,
  Table2,
  Train,
  Truck,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import geography from '../../data/geography.json';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import {
  analyzeNetworkBottlenecks,
  analyzeSupplyNetwork,
  findLogisticsPath,
  type CorridorMode,
} from '../../engine/graph';
import { haversineKm, lonLatToXY, polylineKm as geoPolylineKm } from '../../utils/geo';
import type {
  AgeEra,
  FactionId,
  LineCategory,
  LonLat,
  MapLine,
  MapNode,
  SelectionTarget,
} from '../../types/world';

interface TransportStudioProps {
  age: AgeEra;
  onFocusOnMap: (lon: number, lat: number, zoom: number, sel?: SelectionTarget) => void;
  onOpenTransportMapView: () => void;
  onAddLine: (line: Omit<MapLine, 'id'>) => MapLine;
  onUpdateNode: (id: string, patch: Partial<MapNode>) => void;
  onHighlightPath?: (waypoints: LonLat[], label: string) => void;
  onOpenCanonGraph?: () => void;
}

type PrimaryMode = 'board' | 'ledger';
type BoardTool = 'inspect' | 'connect' | 'blockade';
type TransportModeFilter = 'all' | 'rail' | 'sea' | 'pipeline' | 'supply' | 'cargo';
type LedgerSubView = 'corridors' | 'hubs' | 'sandbox';
type SimMode = 'rail' | 'road' | 'sea' | 'barge';
type QuickLinkType = 'rail' | 'sea' | 'pipeline' | 'supply';

const NODE_SNAP_KM = 38;

const SIM_SPECS: Record<
  SimMode,
  {
    label: string;
    speedKmh: number;
    unitCapTonnes: number;
    unitName: string;
    fuelPer100tKm: number;
    lineCategory: LineCategory;
    subtype?: string;
    detourFactor: number;
  }
> = {
  rail: {
    label: 'Steam Rail',
    speedKmh: 36,
    unitCapTonnes: 420,
    unitName: 'freight trains',
    fuelPer100tKm: 1.4,
    lineCategory: 'rail',
    detourFactor: 1.24,
  },
  road: {
    label: 'Road Convoy',
    speedKmh: 26,
    unitCapTonnes: 20,
    unitName: '20t wagons/trucks',
    fuelPer100tKm: 4.8,
    lineCategory: 'supply',
    detourFactor: 1.28,
  },
  sea: {
    label: 'Coastal Steamer',
    speedKmh: 21,
    unitCapTonnes: 1800,
    unitName: 'freighters',
    fuelPer100tKm: 0.75,
    lineCategory: 'route',
    subtype: 'sea',
    detourFactor: 1.18,
  },
  barge: {
    label: 'River Barge',
    speedKmh: 11,
    unitCapTonnes: 650,
    unitName: 'barge tows',
    fuelPer100tKm: 0.5,
    lineCategory: 'route',
    subtype: 'sea',
    detourFactor: 1.32,
  },
};

const QUICK_LINK_SPECS: Record<
  QuickLinkType,
  {
    label: string;
    short: string;
    color: string;
    darkColor: string;
    lineCategory: LineCategory;
    subtype?: string;
    speedKmh: number;
    dailyCapTonnes: number;
    detour: number;
  }
> = {
  rail: {
    label: 'Rail Trunk',
    short: 'Rail',
    color: '#9c7838',
    darkColor: '#e2bd73',
    lineCategory: 'rail',
    speedKmh: 42,
    dailyCapTonnes: 4200,
    detour: 1.2,
  },
  sea: {
    label: 'Sea Lane',
    short: 'Sea',
    color: '#256c82',
    darkColor: '#67bfd6',
    lineCategory: 'route',
    subtype: 'sea',
    speedKmh: 22,
    dailyCapTonnes: 6800,
    detour: 1.16,
  },
  pipeline: {
    label: 'Oil Pipeline',
    short: 'Pipe',
    color: '#c47b2b',
    darkColor: '#f3ae5c',
    lineCategory: 'oilFlow',
    subtype: 'pipeline',
    speedKmh: 30,
    dailyCapTonnes: 5400,
    detour: 1.12,
  },
  supply: {
    label: 'Supply Road',
    short: 'Road',
    color: '#3c7a57',
    darkColor: '#6ad09c',
    lineCategory: 'supply',
    speedKmh: 28,
    dailyCapTonnes: 1900,
    detour: 1.26,
  },
};

const CORRIDOR_STYLE: Record<
  Exclude<TransportModeFilter, 'all'>,
  {
    label: string;
    strokeLight: string;
    strokeDark: string;
    speedKmh: number;
    baseWidth: number;
    dash: string;
    animSec: number;
    capacityTag: string;
  }
> = {
  rail: {
    label: 'Rail',
    strokeLight: '#8c6930',
    strokeDark: '#dfba70',
    speedKmh: 42,
    baseWidth: 2.8,
    dash: '10 8',
    animSec: 2.2,
    capacityTag: '4.2k t/d',
  },
  sea: {
    label: 'Sea',
    strokeLight: '#24667a',
    strokeDark: '#63bdd4',
    speedKmh: 22,
    baseWidth: 2.6,
    dash: '6 10',
    animSec: 3.1,
    capacityTag: '6.8k t/d',
  },
  pipeline: {
    label: 'Pipeline',
    strokeLight: '#c47a27',
    strokeDark: '#f5b15d',
    speedKmh: 30,
    baseWidth: 3.0,
    dash: '14 6',
    animSec: 1.8,
    capacityTag: '5.4k bbl/d',
  },
  supply: {
    label: 'Supply',
    strokeLight: '#3c7a57',
    strokeDark: '#6dd19e',
    speedKmh: 28,
    baseWidth: 2.1,
    dash: '5 7',
    animSec: 2.8,
    capacityTag: '1.9k t/d',
  },
  cargo: {
    label: 'Cargo',
    strokeLight: '#7b5b94',
    strokeDark: '#b894db',
    speedKmh: 24,
    baseWidth: 2.4,
    dash: '8 9',
    animSec: 2.7,
    capacityTag: '3.6k t/d',
  },
};

const CORRIDOR_MODE_META: Record<CorridorMode, { label: string; color: string }> = {
  rail: { label: 'Rail', color: '#9c7838' },
  sea: { label: 'Sea', color: '#2b6e82' },
  road: { label: 'Road', color: '#8a6443' },
  pipeline: { label: 'Pipeline', color: '#c47f2f' },
  supply: { label: 'Supply', color: '#3f7f5c' },
  edge: { label: 'Graph Link', color: '#7868a6' },
};

const ALL_CORRIDOR_MODES: CorridorMode[] = ['rail', 'sea', 'road', 'pipeline', 'supply', 'edge'];

function lineMid(pts: LonLat[]): LonLat {
  if (!pts.length) return [18, 40];
  return pts[Math.floor(pts.length / 2)];
}

function classifyCorridor(l: MapLine): Exclude<TransportModeFilter, 'all'> | null {
  if (l.category === 'rail') return 'rail';
  if (l.category === 'oilFlow') return 'pipeline';
  if (l.category === 'route') return 'sea';
  if (l.category === 'supply') return 'supply';
  if (l.category === 'cargo') return 'cargo';
  return null;
}

function isTransportHubNode(n: MapNode): boolean {
  return (
    n.category === 'crossing' ||
    n.category === 'depot' ||
    n.category === 'base' ||
    n.category === 'oil' ||
    n.subtype === 'port' ||
    n.subtype === 'pass' ||
    n.subtype === 'water' ||
    n.subtype === 'depot' ||
    (n.category === 'place' && (n.tier ?? 3) <= 1)
  );
}

function hubRole(n: MapNode): 'port' | 'depot' | 'crossing' | 'oil' | 'city' {
  if (n.category === 'oil') return 'oil';
  if (n.category === 'crossing' || n.subtype === 'pass') return 'crossing';
  if (n.category === 'depot' || n.subtype === 'depot') return 'depot';
  if (n.category === 'base' || n.subtype === 'port' || n.subtype === 'water') return 'port';
  return 'city';
}

function buildSvgPolylinePath(pts: LonLat[]): string {
  if (pts.length < 2) return '';
  const xy = pts.map(([lon, lat]) => lonLatToXY(lon, lat));
  if (xy.length === 2) {
    // Gentle cartographic arc between 2-point corridors so overlapping links stay legible
    const [x1, y1] = xy[0];
    const [x2, y2] = xy[1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return `M${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}`;
    const bulge = Math.min(28, dist * 0.11);
    const cx = (x1 + x2) / 2 - (dy / dist) * bulge;
    const cy = (y1 + y2) / 2 + (dx / dist) * bulge;
    return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return xy
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
}

function buildCurvedArc(a: LonLat, b: LonLat, curvature = 0.16): { path: string; mid: [number, number] } {
  const [x1, y1] = lonLatToXY(a[0], a[1]);
  const [x2, y2] = lonLatToXY(b[0], b[1]);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const bulge = Math.min(48, dist * curvature);
  const cx = (x1 + x2) / 2 - (dy / dist) * bulge;
  const cy = (y1 + y2) / 2 + (dx / dist) * bulge;
  // Midpoint on quadratic Bezier at t=0.5
  const mx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
  const my = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
  return {
    path: `M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`,
    mid: [mx, my],
  };
}

function corridorTouchesNode(pts: LonLat[], node: MapNode, radiusKm = NODE_SNAP_KM): boolean {
  const nc: LonLat = [node.lon, node.lat];
  for (let i = 0; i < pts.length; i++) {
    if (haversineKm(nc, pts[i]) <= radiusKm) return true;
  }
  return false;
}

const WORLD_PATHS = (geography.world || []) as string[];
const LAND_FINE_PATHS = (geography.landFine || []) as string[];

const StaticLandLayer = React.memo(function StaticLandLayer() {
  return (
    <g pointerEvents="none">
      {WORLD_PATHS.map((d, i) => (
        <path
          key={`w-${i}`}
          d={d}
          className="fill-[#e6decb] stroke-[#bcae90] dark:fill-[#1a2433] dark:stroke-[#2f4158]"
          strokeWidth={1.1}
        />
      ))}
      {LAND_FINE_PATHS.map((d, i) => (
        <path
          key={`lf-${i}`}
          d={d}
          className="fill-[#e2d8c2] stroke-[#a99878] dark:fill-[#1d293a] dark:stroke-[#3b516e]"
          strokeWidth={0.95}
        />
      ))}
    </g>
  );
});

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/18 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#1f2226] placeholder:text-[#787e85] focus:border-[#8c7042] focus:outline-none dark:border-[#b8cde4]/18 dark:bg-[#141c26] dark:text-[#e6edf5] dark:placeholder:text-[#738499] dark:focus:border-[#c9b07d]';

export const TransportStudio: React.FC<TransportStudioProps> = ({
  age,
  onFocusOnMap,
  onOpenTransportMapView,
  onAddLine,
  onUpdateNode,
  onHighlightPath,
  onOpenCanonGraph,
}) => {
  // Primary mode: graphical Play & Create Board by default, Detailed Ledger via segmented toggle
  const [primaryMode, setPrimaryMode] = useState<PrimaryMode>('board');

  // Board interactive state
  const [boardTool, setBoardTool] = useState<BoardTool>('inspect');
  const [boardFaction, setBoardFaction] = useState<string>('all');
  const [visibleModes, setVisibleModes] = useState<Record<Exclude<TransportModeFilter, 'all'>, boolean>>({
    rail: true,
    sea: true,
    pipeline: true,
    supply: true,
    cargo: true,
  });
  const [showAllBoardHubs, setShowAllBoardHubs] = useState(false);

  // Selection, hover, connect-builder, inspect-route, and blockade sandbox states
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [hoveredHubId, setHoveredHubId] = useState<string | null>(null);
  const [hoveredCorridorId, setHoveredCorridorId] = useState<string | null>(null);
  const [traceTargetHubId, setTraceTargetHubId] = useState<string | null>(null);
  const [armingTraceTarget, setArmingTraceTarget] = useState(false);

  // Connect Hubs (Build Link) state
  const [connectAId, setConnectAId] = useState<string | null>(null);
  const [connectBId, setConnectBId] = useState<string | null>(null);
  const [connectType, setConnectType] = useState<QuickLinkType>('rail');
  const [connectFaction, setConnectFaction] = useState<FactionId>('compact');
  const [connectLabel, setConnectLabel] = useState<string>('');
  const [recentlyCreatedId, setRecentlyCreatedId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Blockade / Disruption Sandbox (pure local simulation — never mutates canon!)
  const [blockedHubIds, setBlockedHubIds] = useState<string[]>([]);

  // Board SVG camera pan/zoom relative to auto-fit bounds
  const [zoomMul, setZoomMul] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<[number, number]>([0, 0]);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origPan: [number, number] } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Detailed Ledger state (preserves all existing views & filters)
  const [ledgerView, setLedgerView] = useState<LedgerSubView>('corridors');
  const [modeFilter, setModeFilter] = useState<TransportModeFilter>('all');
  const [factionFilter, setFactionFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Ledger Dispatch Sandbox & Shortest-Path Tracer state
  const [originId, setOriginId] = useState<string>('');
  const [destId, setDestId] = useState<string>('');
  const [simMode, setSimMode] = useState<SimMode>('rail');
  const [cargoTonnes, setCargoTonnes] = useState<number>(1200);
  const [cargoLabel, setCargoLabel] = useState<string>('Grain & Fuel');
  const [traceAllowedModes, setTraceAllowedModes] = useState<CorridorMode[]>(ALL_CORRIDOR_MODES);
  const [traceFactionOnly, setTraceFactionOnly] = useState<string>('all');

  const flashToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3600);
  }, []);

  // Spatial faction fallback map from Powers so nodes/corridors without explicit faction stay useful
  const powerAnchors = useMemo(
    () =>
      (age.powers || [])
        .filter((p) => Array.isArray(p.p) && p.p.length === 2 && p.side && p.side !== 'plan')
        .map((p) => ({ side: p.side, coord: p.p as LonLat })),
    [age.powers]
  );

  const inferFactionForCoord = useCallback(
    (coord: LonLat, explicit?: string): string | undefined => {
      if (explicit) return explicit;
      let bestSide: string | undefined;
      let bestDist = Infinity;
      for (const pa of powerAnchors) {
        const d = haversineKm(coord, pa.coord);
        if (d < bestDist && d < 620) {
          bestDist = d;
          bestSide = pa.side;
        }
      }
      return bestSide;
    },
    [powerAnchors]
  );

  // All transport corridors including rail, route(sea), oilFlow(pipeline), supply, cargo
  const corridors = useMemo(() => {
    return age.lines
      .map((l) => {
        const mode = classifyCorridor(l);
        if (!mode || !l.pts || l.pts.length < 2) return null;
        const km = Math.max(1, Math.round(geoPolylineKm(l.pts)));
        const style = CORRIDOR_STYLE[mode];
        const hours = Math.max(1, Math.round(km / style.speedKmh));
        const mid = lineMid(l.pts);
        const inferredSide = inferFactionForCoord(mid, l.side);
        return {
          line: l,
          mode,
          km,
          hours,
          days: (hours / 24).toFixed(1),
          mid,
          inferredSide,
          svgPath: buildSvgPolylinePath(l.pts),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.km - a.km);
  }, [age.lines, inferFactionForCoord]);

  // Logistics hubs for ledger
  const hubs = useMemo(() => {
    return age.nodes
      .filter(
        (n) =>
          n.category === 'crossing' ||
          n.category === 'depot' ||
          n.category === 'base' ||
          n.category === 'oil' ||
          n.subtype === 'port' ||
          n.subtype === 'pass' ||
          n.subtype === 'water' ||
          n.subtype === 'depot'
      )
      .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3) || a.name.localeCompare(b.name));
  }, [age.nodes]);

  const chokePoints = useMemo(() => analyzeNetworkBottlenecks(age, 8), [age]);
  const chokeByNodeId = useMemo(() => {
    const map = new Map<string, { rank: number; report: (typeof chokePoints)[number] }>();
    chokePoints.forEach((cp, idx) => {
      if (cp.entityKind === 'node') map.set(cp.entityId, { rank: idx + 1, report: cp });
    });
    return map;
  }, [chokePoints]);

  // Precompute corridor degree per node for smart board selection & HUD stats
  const nodeCorridorIndex = useMemo(() => {
    const map = new Map<string, typeof corridors>();
    const candidateNodes = age.nodes.filter(isTransportHubNode);
    for (const c of corridors) {
      let minLon = Infinity;
      let maxLon = -Infinity;
      let minLat = Infinity;
      let maxLat = -Infinity;
      for (const [lon, lat] of c.line.pts) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
      for (const n of candidateNodes) {
        if (
          n.lon < minLon - 0.6 ||
          n.lon > maxLon + 0.6 ||
          n.lat < minLat - 0.45 ||
          n.lat > maxLat + 0.45
        ) {
          continue;
        }
        if (corridorTouchesNode(c.line.pts, n, NODE_SNAP_KM)) {
          const list = map.get(n.id);
          if (list) list.push(c);
          else map.set(n.id, [c]);
        }
      }
    }
    return map;
  }, [age.nodes, corridors]);

  const factionsPresent = useMemo(() => {
    const s = new Set<string>();
    for (const p of age.powers || []) {
      if (p.side && p.side !== 'plan') s.add(p.side);
    }
    for (const c of corridors) if (c.line.side) s.add(c.line.side);
    for (const h of hubs) if (h.faction) s.add(h.faction);
    return Array.from(s).sort();
  }, [age.powers, corridors, hubs]);

  // Nodes plotted on the Play & Create Schematic Board
  const boardHubs = useMemo(() => {
    const candidates = age.nodes.filter(isTransportHubNode).filter((n) => {
      if (boardFaction === 'all') return true;
      const eff = n.faction || inferFactionForCoord([n.lon, n.lat]);
      return eff === boardFaction;
    });

    const scored = candidates.map((n) => {
      const deg = nodeCorridorIndex.get(n.id)?.length || 0;
      const choke = chokeByNodeId.get(n.id);
      const role = hubRole(n);
      const score =
        (choke ? 120 - choke.rank * 8 : 0) +
        deg * 16 +
        (n.tier === 0 ? 50 : n.tier === 1 ? 26 : 6) +
        (role === 'port' || role === 'crossing' ? 18 : role === 'depot' || role === 'oil' ? 14 : 0) +
        (n.localPlanId ? 15 : 0);
      const xy = lonLatToXY(n.lon, n.lat);
      return {
        node: n,
        xy,
        deg,
        choke,
        role,
        score,
        effFaction: n.faction || inferFactionForCoord([n.lon, n.lat]) || 'other',
      };
    });

    scored.sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name));
    const cap = showAllBoardHubs ? 140 : 62;
    // Always preserve selected, connectA/B, traceTarget, and blockaded hubs inside the visible list
    const mustInclude = new Set(
      [selectedHubId, connectAId, connectBId, traceTargetHubId, ...blockedHubIds].filter(Boolean) as string[]
    );
    const top = scored.slice(0, cap);
    const topIds = new Set(top.map((x) => x.node.id));
    for (const item of scored.slice(cap)) {
      if (mustInclude.has(item.node.id) && !topIds.has(item.node.id)) {
        top.push(item);
      }
    }
    return top;
  }, [
    age.nodes,
    boardFaction,
    inferFactionForCoord,
    nodeCorridorIndex,
    chokeByNodeId,
    showAllBoardHubs,
    selectedHubId,
    connectAId,
    connectBId,
    traceTargetHubId,
    blockedHubIds,
  ]);

  const boardHubById = useMemo(
    () => new Map(boardHubs.map((h) => [h.node.id, h])),
    [boardHubs]
  );

  // Corridors shown on the board
  const boardCorridors = useMemo(() => {
    return corridors.filter((c) => {
      if (!visibleModes[c.mode]) return false;
      if (boardFaction !== 'all') {
        const side = c.line.side || c.inferredSide;
        if (side !== boardFaction) return false;
      }
      return true;
    });
  }, [corridors, visibleModes, boardFaction]);

  // Base geographic ViewBox computed from active board hubs & corridors
  const baseViewBox = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const pushXY = (x: number, y: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    };

    for (const h of boardHubs) pushXY(h.xy[0], h.xy[1]);
    for (const c of boardCorridors) {
      for (const [lon, lat] of c.line.pts) {
        const [x, y] = lonLatToXY(lon, lat);
        pushXY(x, y);
      }
    }

    if (!Number.isFinite(minX)) {
      return { x: 420, y: 360, w: 1480, h: 920 };
    }

    const rawW = Math.max(240, maxX - minX);
    const rawH = Math.max(160, maxY - minY);
    const padX = Math.max(85, rawW * 0.1);
    const padY = Math.max(70, rawH * 0.12);
    const w = rawW + padX * 2;
    const h = rawH + padY * 2;
    return { x: minX - padX, y: minY - padY, w, h };
  }, [boardHubs, boardCorridors]);

  const activeViewBox = useMemo(() => {
    const w = baseViewBox.w / zoomMul;
    const h = baseViewBox.h / zoomMul;
    const cx = baseViewBox.x + baseViewBox.w / 2 + panOffset[0];
    const cy = baseViewBox.y + baseViewBox.h / 2 + panOffset[1];
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }, [baseViewBox, zoomMul, panOffset]);

  // Graticule lines inside active viewBox
  const graticules = useMemo(() => {
    const lons: Array<{ lon: number; x: number }> = [];
    const lats: Array<{ lat: number; y: number }> = [];
    for (let lon = -20; lon <= 60; lon += 5) {
      const [x] = lonLatToXY(lon, 40);
      if (x >= activeViewBox.x - 100 && x <= activeViewBox.x + activeViewBox.w + 100) {
        lons.push({ lon, x });
      }
    }
    for (let lat = 15; lat <= 60; lat += 5) {
      const [, y] = lonLatToXY(15, lat);
      if (y >= activeViewBox.y - 100 && y <= activeViewBox.y + activeViewBox.h + 100) {
        lats.push({ lat, y });
      }
    }
    return { lons, lats };
  }, [activeViewBox]);

  // Blockade / Disruption Sandbox Analysis (purely derived, zero mutation of canon)
  const blockedSet = useMemo(() => new Set(blockedHubIds), [blockedHubIds]);

  const blockadeImpact = useMemo(() => {
    if (blockedHubIds.length === 0) {
      return {
        severedCorridorIds: new Set<string>(),
        severedKm: 0,
        affectedHubIds: new Set<string>(),
        lostSupplyUnits: 0,
        detours: [] as Array<{
          from: MapNode;
          to: MapNode;
          baselineKm: number;
          afterKm: number | null;
          deltaKm: number | null;
          deltaHours: number | null;
          rerouteWaypoints: LonLat[];
        }>,
      };
    }

    const blockedNodes = age.nodes.filter((n) => blockedSet.has(n.id));
    const severedCorridorIds = new Set<string>();
    let severedKm = 0;

    for (const c of corridors) {
      const hit = blockedNodes.some((bn) => corridorTouchesNode(c.line.pts, bn, NODE_SNAP_KM));
      if (hit) {
        severedCorridorIds.add(c.line.id);
        severedKm += c.km;
      }
    }

    // Build virtual sandbox age without blockaded hubs & severed corridors
    const sandboxAge: AgeEra = {
      ...age,
      nodes: age.nodes.filter((n) => !blockedSet.has(n.id)),
      lines: age.lines.filter((l) => !severedCorridorIds.has(l.id)),
      edges: (age.edges || []).filter(
        (e) =>
          !(e.fromKind === 'node' && blockedSet.has(e.fromId)) &&
          !(e.toKind === 'node' && blockedSet.has(e.toId))
      ),
    };

    const baseSupply = analyzeSupplyNetwork(age);
    const postSupply = analyzeSupplyNetwork(sandboxAge);
    let lostSupplyUnits = 0;
    for (const uid of baseSupply.suppliedUnitIds) {
      if (!postSupply.suppliedUnitIds.has(uid)) lostSupplyUnits++;
    }

    // Collect neighbor hubs touching any severed corridor (not themselves blocked)
    const neighborHubs: MapNode[] = [];
    const seenNeighbor = new Set<string>();
    const severedLines = corridors.filter((c) => severedCorridorIds.has(c.line.id));
    for (const c of severedLines) {
      for (const bh of boardHubs) {
        if (blockedSet.has(bh.node.id) || seenNeighbor.has(bh.node.id)) continue;
        if (corridorTouchesNode(c.line.pts, bh.node, NODE_SNAP_KM)) {
          seenNeighbor.add(bh.node.id);
          neighborHubs.push(bh.node);
        }
      }
    }

    // Evaluate up to 4 most meaningful affected neighbor pairs via Dijkstra
    const detours: Array<{
      from: MapNode;
      to: MapNode;
      baselineKm: number;
      afterKm: number | null;
      deltaKm: number | null;
      deltaHours: number | null;
      rerouteWaypoints: LonLat[];
    }> = [];

    const pairTested = new Set<string>();
    for (let i = 0; i < neighborHubs.length && detours.length < 4; i++) {
      for (let j = i + 1; j < neighborHubs.length && detours.length < 4; j++) {
        const a = neighborHubs[i];
        const b = neighborHubs[j];
        const pk = `${a.id}|${b.id}`;
        if (pairTested.has(pk)) continue;
        pairTested.add(pk);
        const before = findLogisticsPath(age, a.id, b.id);
        if (!before.found) continue;
        // Check if baseline route actually relied on a severed corridor or blocked node
        const reliedOnCut =
          before.lineIds.some((lid) => severedCorridorIds.has(lid)) ||
          before.nodeChain.some((sn) => blockedSet.has(sn.id));
        if (!reliedOnCut) continue;

        const after = findLogisticsPath(sandboxAge, a.id, b.id);
        detours.push({
          from: a,
          to: b,
          baselineKm: Math.round(before.totalKm),
          afterKm: after.found ? Math.round(after.totalKm) : null,
          deltaKm: after.found ? Math.max(0, Math.round(after.totalKm - before.totalKm)) : null,
          deltaHours: after.found ? Math.max(0, Math.round(after.estHours - before.estHours)) : null,
          rerouteWaypoints: after.found ? after.waypoints : [],
        });
      }
    }

    return {
      severedCorridorIds,
      severedKm,
      affectedHubIds: seenNeighbor,
      lostSupplyUnits,
      detours,
    };
  }, [age, blockedHubIds, blockedSet, corridors, boardHubs]);

  // Board Inspect & Route live Dijkstra trace
  const boardTracedPath = useMemo(() => {
    if (!selectedHubId || !traceTargetHubId || selectedHubId === traceTargetHubId) return null;
    return findLogisticsPath(age, selectedHubId, traceTargetHubId);
  }, [age, selectedHubId, traceTargetHubId]);

  const boardTracedSvgPath = useMemo(() => {
    if (!boardTracedPath || !boardTracedPath.found || boardTracedPath.waypoints.length < 2) return '';
    return boardTracedPath.waypoints
      .map(([lon, lat], i) => {
        const [x, y] = lonLatToXY(lon, lat);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [boardTracedPath]);

  // Live preview metrics when connecting Hub A -> Hub B
  const connectHubA = useMemo(
    () => (connectAId ? age.nodes.find((n) => n.id === connectAId) || null : null),
    [age.nodes, connectAId]
  );
  const connectHubB = useMemo(
    () => (connectBId ? age.nodes.find((n) => n.id === connectBId) || null : null),
    [age.nodes, connectBId]
  );

  const connectPreview = useMemo(() => {
    if (!connectHubA || !connectHubB || connectHubA.id === connectHubB.id) return null;
    const spec = QUICK_LINK_SPECS[connectType];
    const directKm = Math.max(1, Math.round(haversineKm([connectHubA.lon, connectHubA.lat], [connectHubB.lon, connectHubB.lat])));
    const estKm = Math.round(directKm * spec.detour);
    const hours = Math.max(1, Math.round(estKm / spec.speedKmh));
    const arc = buildCurvedArc([connectHubA.lon, connectHubA.lat], [connectHubB.lon, connectHubB.lat]);
    return {
      directKm,
      estKm,
      hours,
      days: (hours / 24).toFixed(1),
      spec,
      arc,
    };
  }, [connectHubA, connectHubB, connectType]);

  // Auto-detected missing high-value links for Quick-Create Corridor Cards
  const suggestedLinks = useMemo(() => {
    const topNodes = boardHubs.slice(0, 26);
    const suggestions: Array<{
      id: string;
      from: MapNode;
      to: MapNode;
      km: number;
      type: QuickLinkType;
      faction: FactionId;
      reason: string;
      score: number;
    }> = [];

    const hasDirectCorridor = (a: MapNode, b: MapNode): boolean => {
      const aLines = nodeCorridorIndex.get(a.id);
      if (!aLines || aLines.length === 0) return false;
      const bSet = new Set((nodeCorridorIndex.get(b.id) || []).map((c) => c.line.id));
      return aLines.some((c) => bSet.has(c.line.id));
    };

    for (let i = 0; i < topNodes.length; i++) {
      for (let j = i + 1; j < topNodes.length; j++) {
        const a = topNodes[i];
        const b = topNodes[j];
        const km = Math.round(haversineKm([a.node.lon, a.node.lat], [b.node.lon, b.node.lat]));
        if (km < 90 || km > 920) continue;
        if (hasDirectCorridor(a.node, b.node)) continue;

        const sameFaction = a.effFaction === b.effFaction;
        if (!sameFaction && a.deg > 1 && b.deg > 1) continue;

        let type: QuickLinkType = 'rail';
        let reason = 'Missing trunk corridor';
        if (a.role === 'oil' || b.role === 'oil') {
          type = 'pipeline';
          reason = 'Direct crude / fuel lifeline';
        } else if (a.role === 'port' && b.role === 'port') {
          type = 'sea';
          reason = 'Direct maritime shipping lane';
        } else if (a.deg === 0 || b.deg === 0) {
          type = km > 420 ? 'sea' : 'rail';
          reason = `Connect isolated hub (${a.deg === 0 ? a.node.name : b.node.name})`;
        } else {
          type = 'rail';
          reason = 'Redundant inland rail bypass';
        }

        const score =
          (a.deg === 0 || b.deg === 0 ? 55 : 15) +
          (sameFaction ? 30 : 0) +
          (a.choke || b.choke ? 24 : 0) +
          Math.max(0, 35 - km / 28);

        suggestions.push({
          id: `${a.node.id}__${b.node.id}`,
          from: a.node,
          to: b.node,
          km,
          type,
          faction: (a.node.faction || a.effFaction || 'compact') as FactionId,
          reason,
          score,
        });
      }
    }

    suggestions.sort((x, y) => y.score - x.score);
    // Keep unique endpoints so recommendations span the theater
    const usedNodes = new Set<string>();
    const picked: typeof suggestions = [];
    for (const s of suggestions) {
      if (picked.length >= 5) break;
      if (usedNodes.has(s.from.id) && usedNodes.has(s.to.id)) continue;
      picked.push(s);
      usedNodes.add(s.from.id);
      usedNodes.add(s.to.id);
    }
    return picked;
  }, [boardHubs, nodeCorridorIndex]);

  // Network Health HUD stats
  const networkHealth = useMemo(() => {
    const activeCorridors = boardCorridors.length;
    const totalKm = boardCorridors.reduce((s, c) => s + c.km, 0);
    const connectedHubs = boardHubs.filter((h) => h.deg > 0).length;
    const vulnerableCount = chokePoints.filter((cp) => cp.entityKind === 'node').length;
    const avgLenKm = activeCorridors > 0 ? Math.round(totalKm / activeCorridors) : 0;
    const avgCost =
      activeCorridors > 0
        ? Math.round(
            boardCorridors.reduce((s, c) => {
              const weight = c.mode === 'rail' ? 0.55 : c.mode === 'pipeline' ? 0.6 : c.mode === 'sea' ? 0.65 : 1.0;
              return s + c.km * weight;
            }, 0) / activeCorridors
          )
        : 0;
    return {
      activeCorridors,
      totalKm,
      connectedHubs,
      totalBoardHubs: boardHubs.length,
      vulnerableCount,
      avgLenKm,
      avgCost,
    };
  }, [boardCorridors, boardHubs, chokePoints]);

  // Build corridor action (used by Connect Hubs and Quick-Create Cards)
  const buildCorridorBetween = useCallback(
    (from: MapNode, to: MapNode, type: QuickLinkType, faction: FactionId, customLabel?: string) => {
      const spec = QUICK_LINK_SPECS[type];
      const directKm = Math.max(1, Math.round(haversineKm([from.lon, from.lat], [to.lon, to.lat])));
      const estKm = Math.round(directKm * spec.detour);
      const hours = Math.max(1, Math.round(estKm / spec.speedKmh));
      const label = customLabel?.trim() || `${spec.label}: ${from.name} → ${to.name}`;

      const created = onAddLine({
        category: spec.lineCategory,
        subtype: spec.subtype,
        label,
        side: faction,
        pts: [
          [from.lon, from.lat],
          [to.lon, to.lat],
        ],
        notes: `Built via Transport Board · ~${estKm} km · ${hours}h transit · cap ~${spec.dailyCapTonnes.toLocaleString()} t/day.`,
        reviewStatus: 'canon',
        isDraft: false,
      });

      setRecentlyCreatedId(created.id);
      flashToast(`Built ${spec.label}: ${from.name} → ${to.name} (${estKm} km)`);
      return created;
    },
    [onAddLine, flashToast]
  );

  // Interactive Hub Click handler on Board
  const handleBoardHubClick = useCallback(
    (hub: MapNode) => {
      if (boardTool === 'blockade') {
        setBlockedHubIds((prev) =>
          prev.includes(hub.id) ? prev.filter((id) => id !== hub.id) : [...prev, hub.id]
        );
        return;
      }

      if (boardTool === 'connect') {
        if (!connectAId || (connectAId && connectBId)) {
          setConnectAId(hub.id);
          setConnectBId(null);
          setConnectLabel('');
          const fac = hub.faction || inferFactionForCoord([hub.lon, hub.lat]);
          if (fac) setConnectFaction(fac as FactionId);
          // Smart default type
          const r = hubRole(hub);
          if (r === 'oil') setConnectType('pipeline');
          else if (r === 'port') setConnectType('sea');
          else setConnectType('rail');
        } else if (connectAId === hub.id) {
          setConnectAId(null);
        } else {
          setConnectBId(hub.id);
          const aNode = age.nodes.find((n) => n.id === connectAId);
          if (aNode) {
            const ra = hubRole(aNode);
            const rb = hubRole(hub);
            if (ra === 'oil' || rb === 'oil') setConnectType('pipeline');
            else if (ra === 'port' && rb === 'port') setConnectType('sea');
          }
        }
        return;
      }

      // Inspect & Route mode
      if (armingTraceTarget && selectedHubId && hub.id !== selectedHubId) {
        setTraceTargetHubId(hub.id);
        setArmingTraceTarget(false);
        return;
      }
      setSelectedHubId(hub.id);
      if (traceTargetHubId === hub.id) setTraceTargetHubId(null);
    },
    [
      boardTool,
      connectAId,
      connectBId,
      inferFactionForCoord,
      age.nodes,
      armingTraceTarget,
      selectedHubId,
      traceTargetHubId,
    ]
  );

  // Board pan & zoom handlers
  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-hub-node="true"]')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPan: panOffset,
    };
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragRef.current?.active || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPx = e.clientX - dragRef.current.startX;
    const dyPx = e.clientY - dragRef.current.startY;
    const scaleX = activeViewBox.w / rect.width;
    const scaleY = activeViewBox.h / rect.height;
    setPanOffset([
      dragRef.current.origPan[0] - dxPx * scaleX,
      dragRef.current.origPan[1] - dyPx * scaleY,
    ]);
  };

  const handleSvgMouseUp = () => {
    if (dragRef.current) dragRef.current.active = false;
  };

  const handleResetBoardCamera = () => {
    setZoomMul(1);
    setPanOffset([0, 0]);
  };

  // Ledger totals & filters (preserved 100%)
  const totals = useMemo(() => {
    const rail = corridors.filter((c) => c.mode === 'rail');
    const sea = corridors.filter((c) => c.mode === 'sea');
    const pipe = corridors.filter((c) => c.mode === 'pipeline');
    const supply = corridors.filter((c) => c.mode === 'supply');
    const cargo = corridors.filter((c) => c.mode === 'cargo');
    const km = corridors.reduce((sum, c) => sum + c.km, 0);
    return {
      railCount: rail.length,
      railKm: rail.reduce((s, c) => s + c.km, 0),
      seaCount: sea.length,
      seaKm: sea.reduce((s, c) => s + c.km, 0),
      pipeCount: pipe.length,
      pipeKm: pipe.reduce((s, c) => s + c.km, 0),
      supplyCount: supply.length,
      cargoCount: cargo.length,
      totalKm: km,
    };
  }, [corridors]);

  const filteredCorridors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return corridors.filter((c) => {
      if (modeFilter !== 'all' && c.mode !== modeFilter) return false;
      if (factionFilter !== 'all' && c.line.side !== factionFilter && c.inferredSide !== factionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (c.line.label || '').toLowerCase().includes(q) ||
        (c.line.notes || '').toLowerCase().includes(q) ||
        (c.line.side || '').toLowerCase().includes(q)
      );
    });
  }, [corridors, modeFilter, factionFilter, search]);

  const filteredHubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hubs.filter((h) => {
      if (factionFilter !== 'all' && h.faction !== factionFilter) return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        (h.notes || '').toLowerCase().includes(q) ||
        (h.subtype || '').toLowerCase().includes(q)
      );
    });
  }, [hubs, factionFilter, search]);

  const hubIds = useMemo(() => new Set(hubs.map((h) => h.id)), [hubs]);

  const otherNodes = useMemo(
    () =>
      age.nodes
        .filter((n) => !hubIds.has(n.id))
        .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3) || a.name.localeCompare(b.name)),
    [age.nodes, hubIds]
  );

  const allSelectableNodes = useMemo(() => [...hubs, ...otherNodes], [hubs, otherNodes]);

  const originHub =
    allSelectableNodes.find((n) => n.id === originId) || allSelectableNodes[0] || null;
  const destHub =
    allSelectableNodes.find((n) => n.id === destId) ||
    allSelectableNodes[Math.min(1, allSelectableNodes.length - 1)] ||
    null;

  const tracedPath = useMemo(() => {
    if (!originHub || !destHub || originHub.id === destHub.id) return null;
    return findLogisticsPath(age, originHub.id, destHub.id, {
      allowedModes:
        traceAllowedModes.length === ALL_CORRIDOR_MODES.length ? undefined : traceAllowedModes,
      factionFilter: traceFactionOnly === 'all' ? undefined : traceFactionOnly,
    });
  }, [age, originHub, destHub, traceAllowedModes, traceFactionOnly]);

  const toggleTraceMode = (mode: CorridorMode) => {
    setTraceAllowedModes((prev) => {
      if (prev.includes(mode)) {
        const next = prev.filter((m) => m !== mode);
        return next.length > 0 ? next : prev;
      }
      return [...prev, mode];
    });
  };

  const handleTraceOnMap = (pathObj = tracedPath) => {
    if (!pathObj || !pathObj.found || pathObj.waypoints.length < 2) return;
    const label = `${pathObj.fromLabel} → ${pathObj.toLabel} (${Math.round(pathObj.totalKm)} km · ${Math.round(pathObj.estHours)}h)`;
    onHighlightPath?.(pathObj.waypoints, label);
    const mid = lineMid(pathObj.waypoints);
    onFocusOnMap(mid[0], mid[1], 1.7);
  };

  const simResult = useMemo(() => {
    if (!originHub || !destHub || originHub.id === destHub.id) return null;
    const spec = SIM_SPECS[simMode];
    const directKm = haversineKm([originHub.lon, originHub.lat], [destHub.lon, destHub.lat]);
    const estKm = Math.round(directKm * spec.detourFactor);
    const hours = estKm / spec.speedKmh;
    const unitsNeeded = Math.max(1, Math.ceil(cargoTonnes / spec.unitCapTonnes));
    const fuelUnits = Math.max(1, Math.round((cargoTonnes / 100) * (estKm / 100) * spec.fuelPer100tKm));
    return {
      directKm: Math.round(directKm),
      estKm,
      hours: Math.round(hours),
      days: (hours / 24).toFixed(1),
      unitsNeeded,
      unitName: spec.unitName,
      fuelUnits,
      spec,
    };
  }, [originHub, destHub, simMode, cargoTonnes]);

  const handlePlotSandboxRoute = () => {
    if (!originHub || !destHub || !simResult) return;
    const created = onAddLine({
      category: simResult.spec.lineCategory,
      subtype: simResult.spec.subtype,
      label: `${simResult.spec.label}: ${originHub.name} → ${destHub.name}`,
      side: (originHub.faction || 'compact') as FactionId,
      pts: [
        [originHub.lon, originHub.lat],
        [destHub.lon, destHub.lat],
      ],
      notes: `Planned dispatch: ${cargoTonnes.toLocaleString()} t (${cargoLabel}), est. ${simResult.estKm} km · ${simResult.days} days · ${simResult.unitsNeeded} ${simResult.unitName}.`,
      reviewStatus: 'unsure',
      isDraft: true,
    });
    const mid = lineMid(created.pts);
    onFocusOnMap(mid[0], mid[1], 1.8, { kind: 'line', id: created.id });
  };

  const selectedHubEntry = selectedHubId ? boardHubById.get(selectedHubId) || null : null;
  const selectedHubNode =
    selectedHubEntry?.node || (selectedHubId ? age.nodes.find((n) => n.id === selectedHubId) || null : null);
  const selectedHubCorridors = selectedHubNode ? nodeCorridorIndex.get(selectedHubNode.id) || [] : [];
  const hoveredHubEntry = hoveredHubId ? boardHubById.get(hoveredHubId) || null : null;
  const hoveredCorridor = hoveredCorridorId
    ? boardCorridors.find((c) => c.line.id === hoveredCorridorId) || null
    : null;

  // Dynamic SVG stroke scale so symbols stay crisp when zoomed
  const symScale = 1 / Math.sqrt(Math.max(0.6, zoomMul));

  return (
    <div className="flex h-full w-full flex-col bg-[#f3eee3] text-[#1f2226] dark:bg-[#0f151d] dark:text-[#e6edf5]">
      <style>{`
        @keyframes ts-flow-dash {
          from { stroke-dashoffset: 36; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes ts-pulse-ring {
          0% { transform: scale(0.92); opacity: 0.85; }
          65% { transform: scale(1.65); opacity: 0; }
          100% { transform: scale(1.65); opacity: 0; }
        }
        .ts-flow-anim {
          animation-name: ts-flow-dash;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        .ts-pulse-halo {
          transform-box: fill-box;
          transform-origin: center;
          animation: ts-pulse-ring 2.2s cubic-bezier(0.2, 0.7, 0.3, 1) infinite;
        }
      `}</style>

      {/* Top Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#2c2f33]/12 bg-[#faf7f0] px-4 py-2.5 dark:border-[#b8cde4]/14 dark:bg-[#151c26]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#2f5b69]/12 text-[#2f5b69] dark:bg-[#67bfd6]/15 dark:text-[#7cc6da]">
              <RouteIcon className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-semibold leading-tight text-[#1c2024] dark:text-[#eef3f8]">
                  Transport &amp; Logistics
                </h1>
                <span className="rounded-md bg-[#ece5d7] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5a5f66] dark:bg-[#222d3d] dark:text-[#9cb0c6]">
                  Y{age.meta.year}
                </span>
              </div>
            </div>
          </div>

          {/* Primary Segmented View Toggle: Play & Create Board vs Detailed Ledger */}
          <div className="inline-flex items-center rounded-xl border border-[#2c2f33]/14 bg-[#efe9db] p-0.5 dark:border-[#b8cde4]/16 dark:bg-[#0e141c]">
            <button
              type="button"
              onClick={() => setPrimaryMode('board')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                primaryMode === 'board'
                  ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-sm dark:bg-[#73a9ba] dark:text-[#0d151b]'
                  : 'text-[#4c5157] hover:bg-[#2c2f33]/8 dark:text-[#a7b6c7] dark:hover:bg-[#b8cde4]/10'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Play &amp; Create Board
            </button>
            <button
              type="button"
              onClick={() => setPrimaryMode('ledger')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                primaryMode === 'ledger'
                  ? 'bg-[#2c2f33] text-[#fbf9f4] shadow-sm dark:bg-[#73a9ba] dark:text-[#0d151b]'
                  : 'text-[#4c5157] hover:bg-[#2c2f33]/8 dark:text-[#a7b6c7] dark:hover:bg-[#b8cde4]/10'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Detailed Ledger
            </button>
          </div>

          {primaryMode === 'ledger' && (
            <div className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-0.5 dark:border-[#b8cde4]/14 dark:bg-[#111822]">
              {(
                [
                  { id: 'corridors', label: 'Corridors', count: corridors.length },
                  { id: 'hubs', label: 'Hubs & Ports', count: hubs.length },
                  { id: 'sandbox', label: 'Route Tracer & Dispatch', count: undefined },
                ] as const
              ).map((t) => {
                const active = ledgerView === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLedgerView(t.id)}
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? 'bg-[#8c7042] text-[#fbf9f4] dark:bg-[#c9b07d] dark:text-[#12161d]'
                        : 'text-[#4a4e53] hover:bg-[#2c2f33]/8 dark:text-[#9eb0c4] dark:hover:bg-[#b8cde4]/10'
                    }`}
                  >
                    <span>{t.label}</span>
                    {t.count !== undefined && (
                      <span className={`font-mono text-[10px] ${active ? 'opacity-85' : 'opacity-65'}`}>
                        {t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onOpenCanonGraph && (
            <button
              type="button"
              onClick={onOpenCanonGraph}
              className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-3 py-1.5 text-xs font-medium text-[#2c2f33] transition hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#1c2533] dark:text-[#dde6f0] dark:hover:bg-[#253142]"
            >
              <Network className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#d8be8a]" />
              Graph Workbench
            </button>
          )}
          <button
            type="button"
            onClick={onOpenTransportMapView}
            className="flex items-center gap-1.5 rounded-xl bg-[#2f5b69] px-3 py-1.5 text-xs font-semibold text-[#f8f5ef] transition hover:opacity-90 dark:bg-[#6ca3b4] dark:text-[#0d151b]"
          >
            <Compass className="h-3.5 w-3.5" />
            Focus Network on Map
          </button>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {toastMessage && (
        <div className="flex items-center justify-between gap-2 border-b border-[#2f7254]/25 bg-[#e6f3ec] px-4 py-1.5 text-xs font-medium text-[#1f593e] dark:border-[#5fd09d]/25 dark:bg-[#152d24] dark:text-[#86e3b6]">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {toastMessage}
          </span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ===================================================================
          MODE 1: PLAY & CREATE BOARD (Interactive Geographic Network Game Board)
         =================================================================== */}
      {primaryMode === 'board' && (
        <div className="flex flex-1 flex-col overflow-y-auto">
          {/* Live Network Health HUD */}
          <div className="grid grid-cols-2 gap-2 border-b border-[#2c2f33]/10 bg-[#f6f1e6] px-4 py-2.5 sm:grid-cols-4 dark:border-[#b8cde4]/12 dark:bg-[#131a23]">
            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center justify-between text-[10.5px] font-medium text-[#555c63] dark:text-[#96a7ba]">
                <span className="flex items-center gap-1.5">
                  <Train className="h-3.5 w-3.5 text-[#9c7838] dark:text-[#e2bd73]" />
                  Active Corridors
                </span>
                <span className="font-mono text-[10px] text-[#7c7f85] dark:text-[#788a9f]">
                  {networkHealth.totalKm.toLocaleString()} km
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-bold text-[#1d2126] dark:text-[#eef3f8]">
                <span>{networkHealth.activeCorridors}</span>
                <span className="text-[10px] font-normal text-[#62686f] dark:text-[#8ca0b5]">
                  {totals.railCount}R · {totals.seaCount}S · {totals.pipeCount}P · {totals.supplyCount + totals.cargoCount}L
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center justify-between text-[10.5px] font-medium text-[#555c63] dark:text-[#96a7ba]">
                <span className="flex items-center gap-1.5">
                  <Anchor className="h-3.5 w-3.5 text-[#256c82] dark:text-[#67bfd6]" />
                  Connected Hubs
                </span>
                <span className="font-mono text-[10px] text-[#2f7254] dark:text-[#71d6a5]">
                  {networkHealth.totalBoardHubs > 0
                    ? `${Math.round((networkHealth.connectedHubs / networkHealth.totalBoardHubs) * 100)}%`
                    : '0%'}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-bold text-[#1d2126] dark:text-[#eef3f8]">
                <span>
                  {networkHealth.connectedHubs} / {networkHealth.totalBoardHubs}
                </span>
                <span className="text-[10px] font-normal text-[#62686f] dark:text-[#8ca0b5]">
                  plotted nodes
                </span>
              </div>
            </div>

            <div
              className={`rounded-xl border px-3 py-2 ${
                blockedHubIds.length > 0
                  ? 'border-[#b83f33]/40 bg-[#faeae7] dark:border-[#e86e62]/45 dark:bg-[#2d181a]'
                  : 'border-[#2c2f33]/12 bg-[#faf7f0] dark:border-[#b8cde4]/14 dark:bg-[#18212d]'
              }`}
            >
              <div className="flex items-center justify-between text-[10.5px] font-medium text-[#555c63] dark:text-[#96a7ba]">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle
                    className={`h-3.5 w-3.5 ${
                      blockedHubIds.length > 0
                        ? 'text-[#b83f33] dark:text-[#f2857b]'
                        : 'text-[#b5741f] dark:text-[#f0bc68]'
                    }`}
                  />
                  {blockedHubIds.length > 0 ? 'Simulated Blockade' : 'Vulnerable Choke Points'}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-bold text-[#1d2126] dark:text-[#eef3f8]">
                {blockedHubIds.length > 0 ? (
                  <>
                    <span className="text-[#a8352a] dark:text-[#f58a80]">
                      {blockedHubIds.length} cut · {blockadeImpact.severedCorridorIds.size} severed
                    </span>
                  </>
                ) : (
                  <>
                    <span>{networkHealth.vulnerableCount}</span>
                    <span className="text-[10px] font-normal text-[#62686f] dark:text-[#8ca0b5]">
                      amber pulse rings
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center justify-between text-[10.5px] font-medium text-[#555c63] dark:text-[#96a7ba]">
                <span className="flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 text-[#3c7a57] dark:text-[#6dd19e]" />
                  Avg Route Cost
                </span>
                <span className="font-mono text-[10px] text-[#7c7f85] dark:text-[#788a9f]">
                  ~{networkHealth.avgLenKm} km avg
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-bold text-[#1d2126] dark:text-[#eef3f8]">
                <span>{networkHealth.avgCost} idx</span>
                <span className="text-[10px] font-normal text-[#62686f] dark:text-[#8ca0b5]">
                  weighted effort
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Board Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/10 bg-[#faf7f0]/90 px-4 py-2 dark:border-[#b8cde4]/12 dark:bg-[#151d28]">
            {/* 3 Playful Interaction Modes */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'inspect' as const,
                    label: 'Inspect & Route',
                    icon: Crosshair,
                    activeCls:
                      'bg-[#2f5b69] text-[#fbf9f4] border-[#2f5b69] dark:bg-[#6ca3b4] dark:text-[#0d151b] dark:border-[#6ca3b4]',
                  },
                  {
                    id: 'connect' as const,
                    label: 'Connect Hubs (Build Link)',
                    icon: Link2,
                    activeCls:
                      'bg-[#8c7042] text-[#fbf9f4] border-[#8c7042] dark:bg-[#d8be8a] dark:text-[#12161d] dark:border-[#d8be8a]',
                  },
                  {
                    id: 'blockade' as const,
                    label: 'Simulate Blockade / Disruption',
                    icon: ShieldAlert,
                    activeCls:
                      'bg-[#a83b31] text-[#fbf9f4] border-[#a83b31] dark:bg-[#e27268] dark:text-[#180d0d] dark:border-[#e27268]',
                  },
                ] as const
              ).map((tool) => {
                const Icon = tool.icon;
                const active = boardTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      setBoardTool(tool.id);
                      setArmingTraceTarget(false);
                    }}
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? `${tool.activeCls} shadow-sm`
                        : 'border-[#2c2f33]/15 bg-[#fbf9f4] text-[#3a3f45] hover:bg-[#ece4d4] dark:border-[#b8cde4]/16 dark:bg-[#1b2432] dark:text-[#c5d2e0] dark:hover:bg-[#243042]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tool.label}</span>
                    {tool.id === 'blockade' && blockedHubIds.length > 0 && (
                      <span className="rounded-full bg-black/20 px-1.5 py-0.2 font-mono text-[10px]">
                        {blockedHubIds.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Filters & Layer Toggles */}
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={boardFaction}
                onChange={(e) => {
                  setBoardFaction(e.target.value);
                  handleResetBoardCamera();
                }}
                className="rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1 text-xs font-medium text-[#1f2226] dark:border-[#b8cde4]/18 dark:bg-[#1b2432] dark:text-[#e6edf5]"
              >
                <option value="all">All Powers</option>
                {factionsPresent.map((f) => (
                  <option key={f} value={f}>
                    {FACTION_LABELS[f] || f}
                  </option>
                ))}
              </select>

              <div className="hidden items-center gap-1 md:flex">
                {(['rail', 'sea', 'pipeline', 'supply'] as const).map((m) => {
                  const active = visibleModes[m];
                  const st = CORRIDOR_STYLE[m];
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setVisibleModes((prev) => ({ ...prev, [m]: !prev[m] }))}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                        active
                          ? 'border-[#2c2f33]/20 bg-[#f1eadc] text-[#1f2226] dark:border-[#b8cde4]/25 dark:bg-[#222f40] dark:text-[#eef3f8]'
                          : 'border-[#2c2f33]/10 bg-transparent text-[#7d838a] opacity-60 hover:opacity-90 dark:border-[#b8cde4]/10 dark:text-[#6f8196]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: st.strokeLight }}
                      />
                      {st.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowAllBoardHubs((v) => !v)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  showAllBoardHubs
                    ? 'border-[#8c7042]/45 bg-[#8c7042]/15 text-[#6b522a] dark:border-[#d8be8a]/45 dark:bg-[#d8be8a]/15 dark:text-[#e4cb96]'
                    : 'border-[#2c2f33]/14 bg-[#fbf9f4] text-[#555b62] hover:bg-[#ece4d4] dark:border-[#b8cde4]/16 dark:bg-[#1b2432] dark:text-[#9db0c4] dark:hover:bg-[#253244]'
                }`}
                title="Show more secondary hubs on the board"
              >
                {showAllBoardHubs ? 'All Hubs' : 'Top Hubs'}
              </button>
            </div>
          </div>

          {/* Main Board + Tactical Side Dock */}
          <div className="grid flex-1 gap-3 p-3.5 lg:grid-cols-12">
            {/* LEFT: Geographic Schematic Network SVG Board (8 cols) */}
            <div className="flex flex-col gap-3 lg:col-span-8">
              <div className="relative overflow-hidden rounded-2xl border border-[#2c2f33]/16 bg-[#d9e5ea] shadow-inner dark:border-[#b8cde4]/16 dark:bg-[#0c141f]">
                {/* Mode Hint Banner floating top-left */}
                <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
                  <div className="rounded-xl border border-[#2c2f33]/16 bg-[#faf7f0]/92 px-2.5 py-1 text-[11px] font-medium text-[#22262a] shadow-sm backdrop-blur-sm dark:border-[#b8cde4]/18 dark:bg-[#141d29]/92 dark:text-[#e4ecf4]">
                    {boardTool === 'inspect' && (
                      <span>
                        {armingTraceTarget
                          ? 'Click a destination hub to trace the shortest corridor route'
                          : 'Click any hub to inspect corridors, trace routes, or fly to map'}
                      </span>
                    )}
                    {boardTool === 'connect' && (
                      <span>
                        {!connectAId
                          ? 'Step 1: Click Origin Hub A on the board'
                          : !connectBId
                            ? `Step 2: Click Destination Hub B to link from ${connectHubA?.name}`
                            : `Ready to build ${QUICK_LINK_SPECS[connectType].label}: ${connectHubA?.name} → ${connectHubB?.name}`}
                      </span>
                    )}
                    {boardTool === 'blockade' && (
                      <span className="text-[#9e3328] dark:text-[#f28a80]">
                        Sandbox Mode: Click any hub or choke point to toggle BLOCKADED (canon stays untouched)
                      </span>
                    )}
                  </div>
                </div>

                {/* Zoom / Pan Controls floating top-right */}
                <div className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-xl border border-[#2c2f33]/16 bg-[#faf7f0]/92 p-1 shadow-sm backdrop-blur-sm dark:border-[#b8cde4]/18 dark:bg-[#141d29]/92">
                  <button
                    type="button"
                    onClick={() => setZoomMul((z) => Math.min(3.5, Number((z * 1.28).toFixed(2))))}
                    title="Zoom in"
                    className="rounded-lg p-1 text-[#2c2f33] hover:bg-[#e9e1d1] dark:text-[#d7e2ee] dark:hover:bg-[#233042]"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomMul((z) => Math.max(0.75, Number((z / 1.28).toFixed(2))))}
                    title="Zoom out"
                    className="rounded-lg p-1 text-[#2c2f33] hover:bg-[#e9e1d1] dark:text-[#d7e2ee] dark:hover:bg-[#233042]"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetBoardCamera}
                    title="Fit full theater"
                    className="rounded-lg p-1 text-[#2c2f33] hover:bg-[#e9e1d1] dark:text-[#d7e2ee] dark:hover:bg-[#233042]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Interactive SVG Cartographic Network */}
                <svg
                  ref={svgRef}
                  viewBox={`${activeViewBox.x} ${activeViewBox.y} ${activeViewBox.w} ${activeViewBox.h}`}
                  onMouseDown={handleSvgMouseDown}
                  onMouseMove={handleSvgMouseMove}
                  onMouseUp={handleSvgMouseUp}
                  onMouseLeave={handleSvgMouseUp}
                  className="h-[430px] w-full cursor-grab select-none active:cursor-grabbing sm:h-[490px]"
                  preserveAspectRatio="xMidYMid meet"
                >
                  <defs>
                    <filter id="ts-glow" x="-25%" y="-25%" width="150%" height="150%">
                      <feGaussianBlur stdDeviation="2.6" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {/* Cartographic Sea Backdrop */}
                  <rect
                    x={activeViewBox.x - 400}
                    y={activeViewBox.y - 400}
                    width={activeViewBox.w + 800}
                    height={activeViewBox.h + 800}
                    className="fill-[#d7e4ea] dark:fill-[#0c141f]"
                  />

                  {/* Subtle Lat/Lon Graticule Grid */}
                  <g pointerEvents="none" opacity={0.55}>
                    {graticules.lons.map((g) => (
                      <line
                        key={`lon-${g.lon}`}
                        x1={g.x}
                        y1={activeViewBox.y - 50}
                        x2={g.x}
                        y2={activeViewBox.y + activeViewBox.h + 50}
                        className="stroke-[#8ca7b5]/45 dark:stroke-[#2b3f57]/60"
                        strokeWidth={0.8 * symScale}
                        strokeDasharray="4 6"
                      />
                    ))}
                    {graticules.lats.map((g) => (
                      <line
                        key={`lat-${g.lat}`}
                        x1={activeViewBox.x - 50}
                        y1={g.y}
                        x2={activeViewBox.x + activeViewBox.w + 50}
                        y2={g.y}
                        className="stroke-[#8ca7b5]/45 dark:stroke-[#2b3f57]/60"
                        strokeWidth={0.8 * symScale}
                        strokeDasharray="4 6"
                      />
                    ))}
                  </g>

                  {/* Stylized Real Landmasses */}
                  <StaticLandLayer />

                  {/* Existing Logistics Corridors (Base + Live Animated Flowing Cargo Dashes) */}
                  <g>
                    {boardCorridors.map((c) => {
                      const st = CORRIDOR_STYLE[c.mode];
                      const isSevered = blockadeImpact.severedCorridorIds.has(c.line.id);
                      const isHovered = hoveredCorridorId === c.line.id;
                      const isJustBuilt = recentlyCreatedId === c.line.id;
                      const isConnectedToSelected =
                        selectedHubNode && selectedHubCorridors.some((sc) => sc.line.id === c.line.id);
                      const baseW = (isHovered || isJustBuilt ? st.baseWidth + 1.4 : isConnectedToSelected ? st.baseWidth + 0.8 : st.baseWidth) * symScale;

                      const strokeCls = isSevered
                        ? 'stroke-[#c93b2e] dark:stroke-[#f26f63]'
                        : c.mode === 'rail'
                          ? 'stroke-[#8c6930] dark:stroke-[#dfba70]'
                          : c.mode === 'sea'
                            ? 'stroke-[#24667a] dark:stroke-[#63bdd4]'
                            : c.mode === 'pipeline'
                              ? 'stroke-[#c47a27] dark:stroke-[#f5b15d]'
                              : c.mode === 'supply'
                                ? 'stroke-[#3c7a57] dark:stroke-[#6dd19e]'
                                : 'stroke-[#7b5b94] dark:stroke-[#b894db]';

                      return (
                        <g
                          key={c.line.id}
                          onMouseEnter={() => setHoveredCorridorId(c.line.id)}
                          onMouseLeave={() => setHoveredCorridorId((cur) => (cur === c.line.id ? null : cur))}
                          onClick={() => {
                            if (boardTool === 'inspect') {
                              onFocusOnMap(c.mid[0], c.mid[1], 1.8, { kind: 'line', id: c.line.id });
                            }
                          }}
                          className={boardTool === 'inspect' ? 'cursor-pointer' : 'cursor-default'}
                        >
                          {/* Invisible wide hit-area */}
                          <path
                            d={c.svgPath}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={12 * symScale}
                          />
                          {/* Base corridor glow / track */}
                          <path
                            d={c.svgPath}
                            fill="none"
                            className={strokeCls}
                            strokeWidth={baseW}
                            strokeOpacity={isSevered ? 0.88 : isHovered || isJustBuilt || isConnectedToSelected ? 0.92 : 0.42}
                            strokeDasharray={isSevered ? `${6 * symScale} ${5 * symScale}` : undefined}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            filter={isJustBuilt || isSevered ? 'url(#ts-glow)' : undefined}
                          />
                          {/* Live Animated Cargo Flow Pulse Overlay (hidden if severed) */}
                          {!isSevered && (
                            <path
                              d={c.svgPath}
                              fill="none"
                              className={`ts-flow-anim ${strokeCls}`}
                              strokeWidth={Math.max(1.4, baseW * 0.72)}
                              strokeOpacity={isHovered || isJustBuilt || isConnectedToSelected ? 1 : 0.78}
                              strokeDasharray={`${5 * symScale} ${13 * symScale}`}
                              strokeLinecap="round"
                              style={{ animationDuration: `${st.animSec}s` }}
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>

                  {/* Blockade Reroute Alternate Paths (shown in bright amber when simulating blockade) */}
                  {boardTool === 'blockade' &&
                    blockadeImpact.detours
                      .filter((d) => d.rerouteWaypoints.length >= 2)
                      .map((d, idx) => {
                        const pathStr = d.rerouteWaypoints
                          .map(([lon, lat], i) => {
                            const [x, y] = lonLatToXY(lon, lat);
                            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ');
                        return (
                          <path
                            key={`detour-${idx}`}
                            d={pathStr}
                            fill="none"
                            className="ts-flow-anim stroke-[#d48b20] dark:stroke-[#f7c565]"
                            strokeWidth={3.4 * symScale}
                            strokeDasharray={`${8 * symScale} ${7 * symScale}`}
                            strokeLinecap="round"
                            style={{ animationDuration: '1.6s' }}
                            filter="url(#ts-glow)"
                            pointerEvents="none"
                          />
                        );
                      })}

                  {/* Active Traced Dijkstra Path in Inspect & Route Mode */}
                  {boardTool === 'inspect' && boardTracedSvgPath && (
                    <g pointerEvents="none">
                      <path
                        d={boardTracedSvgPath}
                        fill="none"
                        className="stroke-[#0d9488] dark:stroke-[#4ef0dc]"
                        strokeWidth={5.2 * symScale}
                        strokeOpacity={0.32}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        filter="url(#ts-glow)"
                      />
                      <path
                        d={boardTracedSvgPath}
                        fill="none"
                        className="ts-flow-anim stroke-[#0f766e] dark:stroke-[#67f8e6]"
                        strokeWidth={3.1 * symScale}
                        strokeDasharray={`${9 * symScale} ${7 * symScale}`}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ animationDuration: '1.2s' }}
                      />
                    </g>
                  )}

                  {/* Live Preview Arc in Connect Hubs Mode */}
                  {boardTool === 'connect' && connectPreview && (
                    <g pointerEvents="none">
                      <path
                        d={connectPreview.arc.path}
                        fill="none"
                        stroke={connectPreview.spec.color}
                        strokeWidth={6 * symScale}
                        strokeOpacity={0.28}
                        filter="url(#ts-glow)"
                      />
                      <path
                        d={connectPreview.arc.path}
                        fill="none"
                        stroke={connectPreview.spec.darkColor}
                        strokeWidth={3.2 * symScale}
                        strokeDasharray={`${9 * symScale} ${7 * symScale}`}
                        strokeLinecap="round"
                        className="ts-flow-anim"
                        style={{ animationDuration: '1.1s' }}
                      />
                      <g
                        transform={`translate(${connectPreview.arc.mid[0]}, ${connectPreview.arc.mid[1]})`}
                      >
                        <rect
                          x={-54 * symScale}
                          y={-13 * symScale}
                          width={108 * symScale}
                          height={24 * symScale}
                          rx={8 * symScale}
                          className="fill-[#1d2228]/92 stroke-[#d8be8a] dark:fill-[#0e1520]/95"
                          strokeWidth={1.2 * symScale}
                        />
                        <text
                          textAnchor="middle"
                          y={3 * symScale}
                          fontSize={10.5 * symScale}
                          fontWeight="700"
                          className="fill-[#fbf9f4] font-mono"
                        >
                          {connectPreview.estKm} km · {connectPreview.spec.short}
                        </text>
                      </g>
                    </g>
                  )}

                  {/* Interactive Logistics Hub Nodes */}
                  <g>
                    {boardHubs.map((h) => {
                      const [x, y] = h.xy;
                      const facCol = FACTION_COLORS[h.effFaction] || '#6b5c42';
                      const isSelected = selectedHubId === h.node.id;
                      const isTraceTarget = traceTargetHubId === h.node.id;
                      const isConnectA = connectAId === h.node.id;
                      const isConnectB = connectBId === h.node.id;
                      const isBlocked = blockedSet.has(h.node.id);
                      const isHovered = hoveredHubId === h.node.id;
                      const isChoke = Boolean(h.choke);
                      const isAffected = blockadeImpact.affectedHubIds.has(h.node.id);

                      const r =
                        (isSelected || isConnectA || isConnectB || isBlocked
                          ? 8.5
                          : isChoke || h.node.tier === 0
                            ? 7.0
                            : h.deg >= 2
                              ? 5.8
                              : 4.7) * symScale;

                      const showLabel =
                        isSelected ||
                        isHovered ||
                        isConnectA ||
                        isConnectB ||
                        isTraceTarget ||
                        isBlocked ||
                        (isChoke && h.choke!.rank <= 5) ||
                        h.node.tier === 0 ||
                        zoomMul >= 1.65;

                      return (
                        <g
                          key={h.node.id}
                          data-hub-node="true"
                          transform={`translate(${x}, ${y})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleBoardHubClick(h.node);
                          }}
                          onMouseEnter={() => setHoveredHubId(h.node.id)}
                          onMouseLeave={() =>
                            setHoveredHubId((cur) => (cur === h.node.id ? null : cur))
                          }
                          className="cursor-pointer"
                        >
                          {/* Pulsing Choke-Point Amber Halo */}
                          {isChoke && !isBlocked && (
                            <circle
                              r={r + 5.5 * symScale}
                              fill="none"
                              className="ts-pulse-halo stroke-[#d9871e] dark:stroke-[#f6be58]"
                              strokeWidth={2.2 * symScale}
                            />
                          )}

                          {/* Pulsing Crimson Blockade Ring */}
                          {isBlocked && (
                            <>
                              <circle
                                r={r + 7 * symScale}
                                fill="none"
                                className="ts-pulse-halo stroke-[#cf3428] dark:stroke-[#f87166]"
                                strokeWidth={2.6 * symScale}
                              />
                              <circle
                                r={r + 3.5 * symScale}
                                className="fill-[#cf3428]/25 stroke-[#cf3428] dark:fill-[#f87166]/25 dark:stroke-[#f87166]"
                                strokeWidth={1.8 * symScale}
                              />
                            </>
                          )}

                          {/* Selection / Connect A-B Ring */}
                          {(isSelected || isConnectA || isConnectB || isTraceTarget || isAffected) && !isBlocked && (
                            <circle
                              r={r + 4 * symScale}
                              fill="none"
                              stroke={
                                isConnectA || isConnectB
                                  ? '#e0b354'
                                  : isTraceTarget
                                    ? '#14b8a6'
                                    : isAffected
                                      ? '#e07d2b'
                                      : '#2f8299'
                              }
                              strokeWidth={2.2 * symScale}
                            />
                          )}

                          {/* Role-distinct Hub Marker Shape */}
                          {h.role === 'port' ? (
                            <polygon
                              points={`0,${-r * 1.15} ${r * 1.15},0 0,${r * 1.15} ${-r * 1.15},0`}
                              fill={isBlocked ? '#b83227' : facCol}
                              className="stroke-[#faf7f0] dark:stroke-[#0f1621]"
                              strokeWidth={1.7 * symScale}
                            />
                          ) : h.role === 'depot' ? (
                            <rect
                              x={-r * 0.9}
                              y={-r * 0.9}
                              width={r * 1.8}
                              height={r * 1.8}
                              rx={2 * symScale}
                              fill={isBlocked ? '#b83227' : facCol}
                              className="stroke-[#faf7f0] dark:stroke-[#0f1621]"
                              strokeWidth={1.7 * symScale}
                            />
                          ) : h.role === 'crossing' ? (
                            <polygon
                              points={`0,${-r * 1.2} ${r * 1.1},${r * 0.9} ${-r * 1.1},${r * 0.9}`}
                              fill={isBlocked ? '#b83227' : facCol}
                              className="stroke-[#faf7f0] dark:stroke-[#0f1621]"
                              strokeWidth={1.7 * symScale}
                            />
                          ) : (
                            <circle
                              r={r}
                              fill={isBlocked ? '#b83227' : h.role === 'oil' ? '#c98624' : facCol}
                              className="stroke-[#faf7f0] dark:stroke-[#0f1621]"
                              strokeWidth={1.7 * symScale}
                            />
                          )}

                          {/* Connect A / B Endpoint Badge */}
                          {(isConnectA || isConnectB) && boardTool === 'connect' && (
                            <g transform={`translate(${r + 5 * symScale}, ${-r - 1 * symScale})`} pointerEvents="none">
                              <circle
                                r={6.5 * symScale}
                                className="fill-[#8c7042] stroke-[#faf7f0] dark:fill-[#e2c68a] dark:stroke-[#0f1621]"
                                strokeWidth={1.3 * symScale}
                              />
                              <text
                                textAnchor="middle"
                                y={2.8 * symScale}
                                fontSize={8.5 * symScale}
                                fontWeight="800"
                                className="fill-white dark:fill-[#12161d] font-mono"
                              >
                                {isConnectA ? 'A' : 'B'}
                              </text>
                            </g>
                          )}

                          {/* Center Dot or Blockade X */}
                          {isBlocked ? (
                            <g stroke="#ffffff" strokeWidth={2 * symScale} strokeLinecap="round">
                              <line x1={-3.5 * symScale} y1={-3.5 * symScale} x2={3.5 * symScale} y2={3.5 * symScale} />
                              <line x1={3.5 * symScale} y1={-3.5 * symScale} x2={-3.5 * symScale} y2={3.5 * symScale} />
                            </g>
                          ) : (
                            <circle r={Math.max(1.5, r * 0.3)} fill="#faf7f0" opacity={0.9} />
                          )}

                          {/* Crisp High-Contrast Pill Label */}
                          {showLabel && (
                            <g transform={`translate(0, ${-r - 6 * symScale})`} pointerEvents="none">
                              <text
                                textAnchor="middle"
                                fontSize={(isSelected || isHovered ? 13.2 : 11.8) * symScale}
                                fontWeight={isSelected || isChoke || isBlocked ? '700' : '600'}
                                className="fill-[#faf7f0] stroke-[#faf7f0] dark:fill-[#0c141f] dark:stroke-[#0c141f]"
                                strokeWidth={3.8 * symScale}
                                strokeLinejoin="round"
                              >
                                {h.node.name}
                              </text>
                              <text
                                textAnchor="middle"
                                fontSize={(isSelected || isHovered ? 13.2 : 11.8) * symScale}
                                fontWeight={isSelected || isChoke || isBlocked ? '700' : '600'}
                                className={
                                  isBlocked
                                    ? 'fill-[#a3291e] dark:fill-[#ff988f]'
                                    : isChoke
                                      ? 'fill-[#8f520a] dark:fill-[#f9cc70]'
                                      : 'fill-[#1b2025] dark:fill-[#eef4fa]'
                                }
                              >
                                {h.node.name}
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}
                  </g>

                  {/* Cartographic Compass Rose in Bottom-Right of ViewBox */}
                  <g
                    transform={`translate(${activeViewBox.x + activeViewBox.w - 46 * symScale}, ${activeViewBox.y + activeViewBox.h - 46 * symScale}) scale(${symScale})`}
                    pointerEvents="none"
                    opacity={0.78}
                  >
                    <circle
                      r={24}
                      className="fill-[#faf7f0]/80 stroke-[#2c2f33]/30 dark:fill-[#141d29]/85 dark:stroke-[#9eb7d4]/30"
                      strokeWidth={1.1}
                    />
                    <polygon points="0,-19 4,-4 0,-7 -4,-4" className="fill-[#8c7042] dark:fill-[#d8be8a]" />
                    <polygon points="0,19 4,4 0,7 -4,4" className="fill-[#555c63] dark:fill-[#73879e]" />
                    <polygon points="19,0 4,4 7,0 4,-4" className="fill-[#555c63] dark:fill-[#73879e]" />
                    <polygon points="-19,0 -4,4 -7,0 -4,-4" className="fill-[#555c63] dark:fill-[#73879e]" />
                    <text
                      y={-21}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight="700"
                      className="fill-[#2c2f33] dark:fill-[#dce6f2]"
                    >
                      N
                    </text>
                  </g>
                </svg>

                {/* Hover Tooltip & Board Legend Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2c2f33]/12 bg-[#faf7f0]/95 px-3 py-1.5 text-[11px] dark:border-[#b8cde4]/14 dark:bg-[#141c26]/95">
                  <div className="flex flex-wrap items-center gap-3 text-[#4b5158] dark:text-[#a4b4c6]">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rotate-45 bg-[#256c82] dark:bg-[#67bfd6]" />
                      Port/Base
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#6d4f9c] dark:bg-[#9c80cc]" />
                      Depot
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#c98624]" />
                      Oil Hub
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full border-2 border-[#d9871e] dark:border-[#f6be58]" />
                      Choke Point
                    </span>
                  </div>

                  <div className="font-mono text-[10.5px] text-[#3a4046] dark:text-[#bfd0e2]">
                    {hoveredHubEntry ? (
                      <span>
                        <strong>{hoveredHubEntry.node.name}</strong> · {hoveredHubEntry.role} ·{' '}
                        {hoveredHubEntry.deg} link{hoveredHubEntry.deg === 1 ? '' : 's'}
                        {hoveredHubEntry.choke ? ` · Choke #${hoveredHubEntry.choke.rank}` : ''}
                      </span>
                    ) : hoveredCorridor ? (
                      <span>
                        <strong>{hoveredCorridor.line.label}</strong> · {hoveredCorridor.mode.toUpperCase()} ·{' '}
                        {hoveredCorridor.km} km ({CORRIDOR_STYLE[hoveredCorridor.mode].capacityTag})
                      </span>
                    ) : (
                      <span>Drag to pan · Click hub to interact</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick-Create Corridor Suggestions Strip (1-Click Empire Building!) */}
              <div className="rounded-2xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5 dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#8c7042] dark:text-[#d8be8a]" />
                    <h2 className="font-display text-sm font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                      Quick-Create Missing Corridors
                    </h2>
                    <span className="text-[11px] text-[#60666d] dark:text-[#8ea0b5]">
                      Auto-detected unlinked hubs ready for 1-click construction
                    </span>
                  </div>
                </div>

                {suggestedLinks.length > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {suggestedLinks.map((s) => {
                      const spec = QUICK_LINK_SPECS[s.type];
                      return (
                        <div
                          key={s.id}
                          className="flex flex-col justify-between gap-2 rounded-xl border border-[#2c2f33]/12 bg-[#f5f0e5] p-2.5 transition hover:border-[#8c7042]/45 dark:border-[#b8cde4]/14 dark:bg-[#1b2533] dark:hover:border-[#d8be8a]/40"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-1.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-white"
                                style={{ backgroundColor: spec.color }}
                              >
                                {s.type === 'rail' && <Train className="h-2.5 w-2.5" />}
                                {s.type === 'sea' && <Ship className="h-2.5 w-2.5" />}
                                {s.type === 'pipeline' && <Flame className="h-2.5 w-2.5" />}
                                {s.type === 'supply' && <Truck className="h-2.5 w-2.5" />}
                                {spec.short}
                              </span>
                              <span className="font-mono text-[10px] text-[#5c6269] dark:text-[#96a9be]">
                                ~{s.km} km
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                              <span className="truncate">{s.from.name}</span>
                              <ArrowRight className="h-3 w-3 shrink-0 text-[#7d848b] dark:text-[#7e93ab]" />
                              <span className="truncate">{s.to.name}</span>
                            </div>
                            <div className="mt-0.5 text-[10.5px] text-[#5e646b] dark:text-[#94a6ba]">
                              {s.reason}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => buildCorridorBetween(s.from, s.to, s.type, s.faction)}
                              className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#2c2f33] px-2 py-1 text-[11px] font-semibold text-[#fbf9f4] transition hover:opacity-90 dark:bg-[#c9b07d] dark:text-[#12161d]"
                            >
                              <Plus className="h-3 w-3" />
                              Build 1-Click
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBoardTool('connect');
                                setConnectAId(s.from.id);
                                setConnectBId(s.to.id);
                                setConnectType(s.type);
                                setConnectFaction(s.faction);
                                setConnectLabel('');
                              }}
                              className="rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece4d4] dark:border-[#b8cde4]/18 dark:bg-[#141c26] dark:text-[#d5e0ec] dark:hover:bg-[#233042]"
                            >
                              Edit
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#2c2f33]/10 bg-[#f4efe4] px-3 py-4 text-center text-xs text-[#60666d] dark:border-[#b8cde4]/12 dark:bg-[#121923] dark:text-[#8ea0b5]">
                    All major hubs in the active view are directly linked! Switch to Connect Hubs to add custom corridors.
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: Contextual Tactical Action Dock (4 cols) */}
            <div className="flex flex-col gap-3 lg:col-span-4">
              {/* --- DOCK 1: INSPECT & ROUTE --- */}
              {boardTool === 'inspect' && (
                <div className="flex flex-1 flex-col gap-3 rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4 dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Crosshair className="h-4 w-4 text-[#2f5b69] dark:text-[#75bfd4]" />
                      <h2 className="font-display text-sm font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                        Hub Inspector &amp; Route Tracer
                      </h2>
                    </div>
                  </div>

                  {selectedHubNode ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-[#2c2f33]/12 bg-[#f4efe4] p-3 dark:border-[#b8cde4]/14 dark:bg-[#1b2533]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{
                                  backgroundColor:
                                    FACTION_COLORS[selectedHubEntry?.effFaction || selectedHubNode.faction || 'other'] ||
                                    '#6b5c42',
                                }}
                              />
                              <h3 className="truncate text-sm font-bold text-[#1a1e22] dark:text-[#f0f5fa]">
                                {selectedHubNode.name}
                              </h3>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                              <span className="rounded bg-[#e6dfd0] px-1.5 py-0.5 font-mono uppercase text-[#474d54] dark:bg-[#263345] dark:text-[#b6c6d8]">
                                {selectedHubNode.subtype || selectedHubNode.category}
                              </span>
                              <span className="font-mono text-[#62686f] dark:text-[#91a4b8]">
                                {selectedHubNode.faction
                                  ? FACTION_LABELS[selectedHubNode.faction] || selectedHubNode.faction
                                  : 'regional'}
                                {' · '}T{selectedHubNode.tier ?? 2}
                              </span>
                              {selectedHubNode.localPlanId && (
                                <span className="rounded-md bg-[#2f7254]/16 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#235c42] dark:bg-[#4fd19b]/18 dark:text-[#7ce3b6]">
                                  Local Plan Linked
                                </span>
                              )}
                              {chokeByNodeId.has(selectedHubNode.id) && (
                                <span className="rounded-md bg-[#c97c1e]/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#8c520d] dark:bg-[#f0b95e]/20 dark:text-[#f7cb79]">
                                  Choke #{chokeByNodeId.get(selectedHubNode.id)!.rank}
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onFocusOnMap(selectedHubNode.lon, selectedHubNode.lat, 2.8, {
                                kind: 'node',
                                id: selectedHubNode.id,
                              })
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#2f5b69] px-2.5 py-1 text-[11px] font-semibold text-[#fbf9f4] hover:opacity-90 dark:bg-[#6ca3b4] dark:text-[#0d151b]"
                          >
                            <MapPin className="h-3 w-3" />
                            Fly to Map
                          </button>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setArmingTraceTarget((v) => !v)}
                            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                              armingTraceTarget
                                ? 'border-[#0f766e] bg-[#0f766e] text-white dark:border-[#4fd1c5] dark:bg-[#4fd1c5] dark:text-[#0d1a1a]'
                                : 'border-[#2c2f33]/16 bg-[#fbf9f4] text-[#22262b] hover:bg-[#ece4d4] dark:border-[#b8cde4]/18 dark:bg-[#141c26] dark:text-[#dce6f2] dark:hover:bg-[#233042]'
                            }`}
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            {armingTraceTarget ? 'Click Target Hub on Board…' : 'Trace Path To…'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBoardTool('connect');
                              setConnectAId(selectedHubNode.id);
                              setConnectBId(null);
                              if (selectedHubNode.faction) setConnectFaction(selectedHubNode.faction);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#8c7042]/35 bg-[#8c7042]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#6e542a] hover:bg-[#8c7042]/20 dark:border-[#d8be8a]/35 dark:bg-[#d8be8a]/15 dark:text-[#e6cd98]"
                          >
                            <Link2 className="h-3 w-3" />
                            Build Link
                          </button>
                        </div>

                        {/* Quick Destination Selector for Route Trace */}
                        <div className="mt-2">
                          <select
                            value={traceTargetHubId || ''}
                            onChange={(e) => {
                              setTraceTargetHubId(e.target.value || null);
                              setArmingTraceTarget(false);
                            }}
                            className={inputCls}
                          >
                            <option value="">Or pick destination hub to trace…</option>
                            {boardHubs
                              .filter((b) => b.node.id !== selectedHubNode.id)
                              .map((b) => (
                                <option key={b.node.id} value={b.node.id}>
                                  → {b.node.name} ({b.role})
                                </option>
                              ))}
                          </select>
                        </div>

                        {/* Inline Editable Throughput Notes */}
                        <textarea
                          value={selectedHubNode.notes || ''}
                          onChange={(e) => onUpdateNode(selectedHubNode.id, { notes: e.target.value })}
                          rows={2}
                          placeholder="Throughput, garrison, or railway gauge notes..."
                          className={`${inputCls} mt-2 resize-none text-[11px]`}
                        />
                      </div>

                      {/* Traced Route Result Card */}
                      {boardTracedPath && (
                        <div className="rounded-xl border border-[#0f766e]/30 bg-[#eaf5f3] p-3 text-xs dark:border-[#4fd1c5]/30 dark:bg-[#132929]">
                          {boardTracedPath.found ? (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#115e59] dark:text-[#72ede0]">
                                  {boardTracedPath.fromLabel} → {boardTracedPath.toLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleTraceOnMap(boardTracedPath)}
                                  className="rounded-lg bg-[#0f766e] px-2 py-0.5 text-[10.5px] font-semibold text-white hover:opacity-90 dark:bg-[#52d9cb] dark:text-[#0d1c1b]"
                                >
                                  Show on Map
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#1f3b3a] dark:text-[#c7ece8]">
                                <span>{Math.round(boardTracedPath.totalKm)} km</span>
                                <span>·</span>
                                <span>{Math.round(boardTracedPath.estHours)} hrs</span>
                                <span>·</span>
                                <span>{boardTracedPath.nodeChain.length} hops</span>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {boardTracedPath.modes.map((m) => (
                                  <span
                                    key={m}
                                    className="rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-white"
                                    style={{ backgroundColor: CORRIDOR_MODE_META[m].color }}
                                  >
                                    {CORRIDOR_MODE_META[m].label}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2 text-[#8f4222] dark:text-[#f2a885]">
                              <div className="flex items-center gap-1.5 font-semibold">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                No connected route between {boardTracedPath.fromLabel} and {boardTracedPath.toLabel}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setBoardTool('connect');
                                  setConnectAId(selectedHubNode.id);
                                  setConnectBId(traceTargetHubId);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#8c7042] px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-[#d8be8a] dark:text-[#12161d]"
                              >
                                <Plus className="h-3 w-3" />
                                Build Missing Link Now
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Connected Corridors List */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[#5c6269] dark:text-[#91a4b8]">
                          <span>Connected Corridors ({selectedHubCorridors.length})</span>
                        </div>
                        <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                          {selectedHubCorridors.length > 0 ? (
                            selectedHubCorridors.map((c) => (
                              <button
                                key={c.line.id}
                                type="button"
                                onClick={() =>
                                  onFocusOnMap(c.mid[0], c.mid[1], 1.8, { kind: 'line', id: c.line.id })
                                }
                                className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#2c2f33]/12 bg-[#f5f0e5] px-2.5 py-1.5 text-left text-xs transition hover:bg-[#ebe3d2] dark:border-[#b8cde4]/14 dark:bg-[#1b2533] dark:hover:bg-[#243144]"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-[#1d2126] dark:text-[#e6edf5]">
                                    {c.line.label}
                                  </div>
                                  <div className="font-mono text-[10px] text-[#60666d] dark:text-[#8ea0b5]">
                                    {c.mode.toUpperCase()} · {c.km} km · {CORRIDOR_STYLE[c.mode].capacityTag}
                                  </div>
                                </div>
                                <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#2f5b69] dark:text-[#75bfd4]" />
                              </button>
                            ))
                          ) : (
                            <div className="rounded-xl border border-dashed border-[#2c2f33]/20 p-3 text-center text-[11px] text-[#636970] dark:border-[#b8cde4]/20 dark:text-[#8fa1b5]">
                              Isolated hub — no authored corridors within 38 km. Click <strong>Build Link</strong> to connect it!
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs leading-relaxed text-[#555c63] dark:text-[#9cb0c4]">
                        Click any port, depot, crossing, or capital on the board to inspect its throughput, edit logistics notes, and trace multi-modal routes.
                      </p>
                      <div>
                        <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#8c520d] dark:text-[#f0bc68]">
                          Top Network Choke Points
                        </div>
                        <div className="space-y-1.5">
                          {chokePoints
                            .filter((cp) => cp.entityKind === 'node')
                            .slice(0, 5)
                            .map((cp, i) => (
                              <button
                                key={cp.entityId}
                                type="button"
                                onClick={() => setSelectedHubId(cp.entityId)}
                                className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#c97c1e]/25 bg-[#fbf4e6] px-3 py-2 text-left text-xs transition hover:bg-[#f4e7ce] dark:border-[#f0bc68]/25 dark:bg-[#221e17] dark:hover:bg-[#2c261c]"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono text-[10px] font-bold text-[#a65d0e] dark:text-[#f5c469]">
                                      #{i + 1}
                                    </span>
                                    <span className="truncate font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                                      {cp.label}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 truncate text-[10.5px] text-[#655d4e] dark:text-[#b2a792]">
                                    {cp.reason}
                                  </div>
                                </div>
                                <span className="shrink-0 font-mono text-[10px] font-semibold text-[#7d5015] dark:text-[#f0bc68]">
                                  deg {cp.degree}
                                </span>
                              </button>
                            ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* --- DOCK 2: CONNECT HUBS (BUILD LINK) --- */}
              {boardTool === 'connect' && (
                <div className="flex flex-1 flex-col justify-between gap-3 rounded-2xl border border-[#8c7042]/35 bg-[#faf7f0] p-4 dark:border-[#d8be8a]/30 dark:bg-[#161e29]">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Link2 className="h-4 w-4 text-[#8c7042] dark:text-[#d8be8a]" />
                        <h2 className="font-display text-sm font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                          Connect Hubs Builder
                        </h2>
                      </div>
                      {(connectAId || connectBId) && (
                        <button
                          type="button"
                          onClick={() => {
                            setConnectAId(null);
                            setConnectBId(null);
                            setConnectLabel('');
                          }}
                          className="text-[11px] font-medium text-[#646a72] hover:underline dark:text-[#96a9be]"
                        >
                          Reset
                        </button>
                      )}
                    </div>

                    {/* Hub A & Hub B Slots */}
                    <div className="grid grid-cols-1 gap-2">
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                          Hub A (Origin — click on board or pick)
                        </label>
                        <select
                          value={connectAId || ''}
                          onChange={(e) => setConnectAId(e.target.value || null)}
                          className={inputCls}
                        >
                          <option value="">Select Origin Hub A…</option>
                          {boardHubs.map((h) => (
                            <option key={h.node.id} value={h.node.id}>
                              {h.node.name} ({h.role})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                          Hub B (Destination — click on board or pick)
                        </label>
                        <select
                          value={connectBId || ''}
                          onChange={(e) => setConnectBId(e.target.value || null)}
                          className={inputCls}
                        >
                          <option value="">Select Destination Hub B…</option>
                          {boardHubs
                            .filter((h) => h.node.id !== connectAId)
                            .map((h) => (
                              <option key={h.node.id} value={h.node.id}>
                                {h.node.name} ({h.role})
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    {/* Visual Corridor Type Pills */}
                    <div>
                      <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                        Corridor Type
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'rail' as const, icon: Train },
                            { id: 'sea' as const, icon: Ship },
                            { id: 'pipeline' as const, icon: Flame },
                            { id: 'supply' as const, icon: Truck },
                          ] as const
                        ).map(({ id, icon: Icon }) => {
                          const spec = QUICK_LINK_SPECS[id];
                          const active = connectType === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setConnectType(id)}
                              className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition ${
                                active
                                  ? 'border-[#2c2f33] bg-[#2c2f33] text-[#fbf9f4] shadow-sm dark:border-[#d8be8a] dark:bg-[#d8be8a] dark:text-[#12161d]'
                                  : 'border-[#2c2f33]/14 bg-[#f5f0e5] text-[#353a40] hover:bg-[#ebe3d2] dark:border-[#b8cde4]/14 dark:bg-[#1b2533] dark:text-[#cbd7e4] dark:hover:bg-[#243144]'
                              }`}
                            >
                              <span
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
                                style={{ backgroundColor: spec.color }}
                              >
                                <Icon className="h-3.5 w-3.5" />
                              </span>
                              <div className="min-w-0">
                                <div className="truncate leading-tight">{spec.label}</div>
                                <div className="font-mono text-[9.5px] opacity-75">
                                  {(spec.dailyCapTonnes / 1000).toFixed(1)}k t/d
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Faction & Optional Name */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                          Operator Faction
                        </label>
                        <select
                          value={connectFaction}
                          onChange={(e) => setConnectFaction(e.target.value as FactionId)}
                          className={inputCls}
                        >
                          {factionsPresent.map((f) => (
                            <option key={f} value={f}>
                              {FACTION_LABELS[f] || f}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[#5b6168] dark:text-[#93a6ba]">
                          Corridor Name
                        </label>
                        <input
                          value={connectLabel}
                          onChange={(e) => setConnectLabel(e.target.value)}
                          placeholder="Auto-named..."
                          className={inputCls}
                        />
                      </div>
                    </div>

                    {/* Live Preview Telemetry */}
                    {connectPreview && connectHubA && connectHubB ? (
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#8c7042]/28 bg-[#f4efe2] p-2.5 font-mono text-xs dark:border-[#d8be8a]/25 dark:bg-[#1d2531]">
                        <div>
                          <div className="text-[9.5px] text-[#646a71] dark:text-[#91a4b8]">Distance</div>
                          <div className="font-bold text-[#1d2126] dark:text-[#eef3f8]">
                            {connectPreview.estKm} km
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-[#646a71] dark:text-[#91a4b8]">Transit</div>
                          <div className="font-bold text-[#1d2126] dark:text-[#eef3f8]">
                            {connectPreview.hours < 36
                              ? `${connectPreview.hours}h`
                              : `${connectPreview.days}d`}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-[#646a71] dark:text-[#91a4b8]">Capacity</div>
                          <div className="font-bold text-[#2f7254] dark:text-[#71d6a5]">
                            {(connectPreview.spec.dailyCapTonnes / 1000).toFixed(1)}k t/d
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-[#8c7042]/35 bg-[#f7f2e8] p-3 text-center text-[11px] text-[#665b46] dark:border-[#d8be8a]/30 dark:bg-[#1a222e] dark:text-[#c7b999]">
                        Click two hubs on the board to see live arc distance, capacity &amp; transit time.
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!connectPreview || !connectHubA || !connectHubB}
                    onClick={() => {
                      if (!connectHubA || !connectHubB) return;
                      buildCorridorBetween(
                        connectHubA,
                        connectHubB,
                        connectType,
                        connectFaction,
                        connectLabel
                      );
                      setConnectAId(null);
                      setConnectBId(null);
                      setConnectLabel('');
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#8c7042] px-4 py-2.5 text-xs font-bold text-[#fbf9f4] shadow-sm transition hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#d8be8a] dark:text-[#12161d]"
                  >
                    <Plus className="h-4 w-4" />
                    Build Corridor on Map
                  </button>
                </div>
              )}

              {/* --- DOCK 3: SIMULATE BLOCKADE / DISRUPTION --- */}
              {boardTool === 'blockade' && (
                <div className="flex flex-1 flex-col gap-3 rounded-2xl border border-[#b83f33]/35 bg-[#faf7f0] p-4 dark:border-[#e86e62]/35 dark:bg-[#161e29]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[#b83f33] dark:text-[#f2857b]" />
                      <h2 className="font-display text-sm font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                        Blockade &amp; Disruption Lab
                      </h2>
                    </div>
                    {blockedHubIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBlockedHubIds([])}
                        className="rounded-lg border border-[#b83f33]/30 bg-[#faeae7] px-2 py-0.5 text-[10.5px] font-semibold text-[#9c3127] hover:bg-[#f5d8d3] dark:border-[#f2857b]/30 dark:bg-[#2d181a] dark:text-[#f59d95]"
                      >
                        Clear All
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] leading-relaxed text-[#5c6269] dark:text-[#9bb0c4]">
                    Click any hub on the board (or pick a choke point below) to simulate cutting it off. Your canon map stays untouched!
                  </p>

                  {/* 1-Click Choke Point Stress Tests */}
                  <div className="flex flex-wrap gap-1.5">
                    {chokePoints
                      .filter((cp) => cp.entityKind === 'node')
                      .slice(0, 5)
                      .map((cp) => {
                        const active = blockedSet.has(cp.entityId);
                        return (
                          <button
                            key={cp.entityId}
                            type="button"
                            onClick={() =>
                              setBlockedHubIds((prev) =>
                                prev.includes(cp.entityId)
                                  ? prev.filter((id) => id !== cp.entityId)
                                  : [...prev, cp.entityId]
                              )
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                              active
                                ? 'border-[#b83f33] bg-[#b83f33] text-white dark:border-[#e27268] dark:bg-[#e27268] dark:text-[#180d0d]'
                                : 'border-[#2c2f33]/15 bg-[#f5f0e5] text-[#2c2f33] hover:bg-[#ebe3d2] dark:border-[#b8cde4]/16 dark:bg-[#1b2533] dark:text-[#d5e0ec] dark:hover:bg-[#243144]'
                            }`}
                          >
                            {active ? <X className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3 text-[#b83f33] dark:text-[#f2857b]" />}
                            {cp.label}
                          </button>
                        );
                      })}
                  </div>

                  {/* Live Disruption Impact Card */}
                  {blockedHubIds.length > 0 ? (
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-[#b83f33]/35 bg-[#f9e3df] px-3 py-2 text-[11.5px] font-semibold text-[#8c241b] dark:border-[#e86e62]/35 dark:bg-[#31191b] dark:text-[#ffb0a8]">
                        Cutting{' '}
                        {blockedHubIds
                          .map((id) => age.nodes.find((n) => n.id === id)?.name || id)
                          .slice(0, 3)
                          .join(' + ')}
                        {blockedHubIds.length > 3 ? ` (+${blockedHubIds.length - 3})` : ''} disrupts{' '}
                        {blockadeImpact.severedCorridorIds.size} corridor
                        {blockadeImpact.severedCorridorIds.size === 1 ? '' : 's'}
                        {blockadeImpact.detours.find((d) => d.deltaKm !== null)
                          ? ` · Alternate detour +${blockadeImpact.detours.find((d) => d.deltaKm !== null)!.deltaKm} km`
                          : blockadeImpact.detours.some((d) => d.afterKm === null)
                            ? ' · Theater split (no bypass!)'
                            : ''}
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#b83f33]/30 bg-[#faeae7] p-2.5 font-mono text-xs dark:border-[#e86e62]/30 dark:bg-[#2a1719]">
                        <div>
                          <div className="text-[9.5px] text-[#7c352e] dark:text-[#e6a49d]">Corridors Cut</div>
                          <div className="text-sm font-bold text-[#9c2a20] dark:text-[#ff9c94]">
                            {blockadeImpact.severedCorridorIds.size}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-[#7c352e] dark:text-[#e6a49d]">Disrupted Hubs</div>
                          <div className="text-sm font-bold text-[#9c2a20] dark:text-[#ff9c94]">
                            {blockadeImpact.affectedHubIds.size}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9.5px] text-[#7c352e] dark:text-[#e6a49d]">Supply Lost</div>
                          <div className="text-sm font-bold text-[#9c2a20] dark:text-[#ff9c94]">
                            {blockadeImpact.lostSupplyUnits}u
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#62686f] dark:text-[#96a9be]">
                          Route Rerouting &amp; Detour Impact
                        </div>
                        {blockadeImpact.detours.length > 0 ? (
                          blockadeImpact.detours.map((d, i) => (
                            <div
                              key={i}
                              className="rounded-xl border border-[#2c2f33]/12 bg-[#f5f0e5] p-2.5 text-xs dark:border-[#b8cde4]/14 dark:bg-[#1b2533]"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#1d2126] dark:text-[#eef3f8]">
                                  {d.from.name} → {d.to.name}
                                </span>
                                {d.afterKm !== null ? (
                                  <span className="rounded bg-[#c97c1e]/18 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#8c520d] dark:bg-[#f0b95e]/20 dark:text-[#f8cb77]">
                                    +{d.deltaKm} km detour
                                  </span>
                                ) : (
                                  <span className="rounded bg-[#b83f33]/18 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#9e2b21] dark:bg-[#f27c72]/22 dark:text-[#ff9b92]">
                                    SEVERED
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px] text-[#5c6269] dark:text-[#9bb0c4]">
                                {d.afterKm !== null ? (
                                  <span>
                                    Baseline {d.baselineKm} km → Detour {d.afterKm} km (+{d.deltaHours}h)
                                  </span>
                                ) : (
                                  <span>No alternate corridor available!</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBoardTool('connect');
                                    setConnectAId(d.from.id);
                                    setConnectBId(d.to.id);
                                    setConnectType('rail');
                                  }}
                                  className="shrink-0 font-semibold text-[#2f5b69] hover:underline dark:text-[#7cc6da]"
                                >
                                  Build Bypass →
                                </button>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="rounded-xl border border-[#2c2f33]/12 bg-[#f5f0e5] p-3 text-[11px] text-[#5c6269] dark:border-[#b8cde4]/14 dark:bg-[#1b2533] dark:text-[#9bb0c4]">
                            Severed {blockadeImpact.severedCorridorIds.size} corridor(s) totaling{' '}
                            <strong>{blockadeImpact.severedKm.toLocaleString()} km</strong>. Click another choke point to test compound blockades.
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[#b83f33]/30 bg-[#fbf5f4] p-4 text-center text-xs text-[#7c3d37] dark:border-[#e86e62]/30 dark:bg-[#211517] dark:text-[#e3a39c]">
                      Select any hub on the map or click a choke point chip above to simulate cutting supply lines.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          MODE 2: DETAILED LEDGER (Deep Corridors / Hubs / Dijkstra Sandbox)
         =================================================================== */}
      {primaryMode === 'ledger' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Compact Metric Cards */}
          <div className="grid grid-cols-2 gap-2 border-b border-[#2c2f33]/10 bg-[#f6f1e6] px-5 py-3 sm:grid-cols-4 dark:border-[#b8cde4]/12 dark:bg-[#131a23]">
            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f] dark:text-[#96a8bc]">
                <Train className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#e2bd73]" />
                Rail Network
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                {totals.railCount} lines · {totals.railKm.toLocaleString()} km
              </div>
            </div>
            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f] dark:text-[#96a8bc]">
                <Ship className="h-3.5 w-3.5 text-[#2f5b69] dark:text-[#67bfd6]" />
                Sea &amp; Barge Lanes
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                {totals.seaCount} lanes · {totals.seaKm.toLocaleString()} km
              </div>
            </div>
            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f] dark:text-[#96a8bc]">
                <Truck className="h-3.5 w-3.5 text-[#7c5c3e] dark:text-[#f0b95e]" />
                Pipelines, Supply &amp; Cargo
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                {totals.pipeCount} pipe · {totals.supplyCount} road · {totals.cargoCount} cargo
              </div>
            </div>
            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2 dark:border-[#b8cde4]/14 dark:bg-[#18212d]">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f] dark:text-[#96a8bc]">
                <Anchor className="h-3.5 w-3.5 text-[#5e4a28] dark:text-[#d8be8a]" />
                Hubs &amp; Crossings
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                {hubs.length} nodes · {totals.totalKm.toLocaleString()} km total
              </div>
            </div>
          </div>

          {/* Network Choke Points Alert Strip */}
          {chokePoints.length > 0 && (
            <div className="border-b border-[#9c493e]/20 bg-[#f6efe2] px-5 py-2.5 dark:border-[#e86e62]/22 dark:bg-[#1c1a1c]">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8f382d] dark:text-[#f2958b]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>Network Choke Points (Top {Math.min(5, chokePoints.length)} Critical Hubs)</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPrimaryMode('board');
                      setBoardTool('blockade');
                      const topNode = chokePoints.find((c) => c.entityKind === 'node');
                      if (topNode) setBlockedHubIds([topNode.entityId]);
                    }}
                    className="text-[10.5px] font-semibold text-[#9c3b30] hover:underline dark:text-[#f2958b]"
                  >
                    Stress-Test on Board →
                  </button>
                  {onOpenCanonGraph && (
                    <button
                      type="button"
                      onClick={onOpenCanonGraph}
                      className="text-[10.5px] font-medium text-[#2f5b69] hover:underline dark:text-[#7cc6da]"
                    >
                      Open Full Bottleneck Report →
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {chokePoints.slice(0, 5).map((cp, idx) => (
                  <div
                    key={`${cp.entityKind}:${cp.entityId}`}
                    title={cp.reason}
                    className="flex items-center gap-2 rounded-xl border border-[#9c493e]/22 bg-[#faf7f0] px-2.5 py-1 text-[11px] dark:border-[#e86e62]/25 dark:bg-[#181d25]"
                  >
                    <span className="font-mono text-[10px] font-bold text-[#9c493e] dark:text-[#f2958b]">
                      #{idx + 1}
                    </span>
                    <span className="max-w-[140px] truncate font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                      {cp.label}
                    </span>
                    <span className="font-mono text-[10px] text-[#64696e] dark:text-[#96a9be]">
                      {cp.dependentUnits > 0 ? `${cp.dependentUnits}u · ` : ''}deg {cp.degree} ·{' '}
                      {cp.criticalityScore}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onFocusOnMap(cp.lon, cp.lat, 2.8, {
                          kind: cp.entityKind,
                          id: cp.entityId,
                        } as SelectionTarget)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-1.5 py-0.5 text-[10px] font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#202a38] dark:text-[#dce6f2] dark:hover:bg-[#2a3749]"
                    >
                      <Crosshair className="h-2.5 w-2.5" />
                      Locate
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filters (Corridors & Hubs) */}
          {ledgerView !== 'sandbox' && (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#2c2f33]/10 bg-[#f3eee3] px-5 py-2.5 dark:border-[#b8cde4]/12 dark:bg-[#111821]">
              <div className="relative min-w-[200px] max-w-sm flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e] dark:text-[#8699ae]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    ledgerView === 'corridors'
                      ? 'Search railways, ferries, pipelines, roads...'
                      : 'Search ports, passes, depots, oil hubs...'
                  }
                  className={`${inputCls} pl-8`}
                />
              </div>
              {ledgerView === 'corridors' && (
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'rail', label: 'Rail' },
                      { id: 'sea', label: 'Sea & Barge' },
                      { id: 'pipeline', label: 'Pipelines' },
                      { id: 'supply', label: 'Supply Roads' },
                      { id: 'cargo', label: 'Cargo' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setModeFilter(m.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        modeFilter === m.id
                          ? 'bg-[#2c2f33] text-[#f6f3ec] dark:bg-[#73a9ba] dark:text-[#0d151b]'
                          : 'border border-[#2c2f33]/14 bg-[#fbf9f4] text-[#4a4e53] hover:bg-[#ece3d1] dark:border-[#b8cde4]/16 dark:bg-[#18212d] dark:text-[#b4c3d4] dark:hover:bg-[#233042]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
              <select
                value={factionFilter}
                onChange={(e) => setFactionFilter(e.target.value)}
                className="rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#2c2f33] dark:border-[#b8cde4]/18 dark:bg-[#18212d] dark:text-[#e6edf5]"
              >
                <option value="all">All factions</option>
                {factionsPresent.map((f) => (
                  <option key={f} value={f}>
                    {FACTION_LABELS[f] || f}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Ledger Content */}
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {ledgerView === 'corridors' && (
              <div className="mx-auto max-w-6xl overflow-hidden rounded-2xl border border-[#2c2f33]/12 bg-[#faf7f0] dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#2c2f33]/12 bg-[#f1ebde] text-[10.5px] uppercase tracking-wider text-[#555a5f] dark:border-[#b8cde4]/14 dark:bg-[#1c2635] dark:text-[#9ab0c7]">
                      <th className="px-3.5 py-2.5 font-semibold">Corridor</th>
                      <th className="px-3 py-2.5 font-semibold">Mode</th>
                      <th className="px-3 py-2.5 font-semibold">Operator</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Length</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Est. Transit</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Map</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCorridors.map((c) => {
                      const effSide = c.line.side || c.inferredSide;
                      const col = (effSide && FACTION_COLORS[effSide]) || '#6b5c42';
                      return (
                        <tr
                          key={c.line.id}
                          className="border-b border-[#2c2f33]/8 last:border-b-0 hover:bg-[#efe8d8] dark:border-[#b8cde4]/10 dark:hover:bg-[#1f2b3b]"
                        >
                          <td className="px-3.5 py-2.5">
                            <div className="font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {c.line.label || c.line.category}
                            </div>
                            {c.line.notes && (
                              <div className="mt-0.5 line-clamp-1 text-[11px] text-[#555a5f] dark:text-[#96a9be]">
                                {c.line.notes}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white"
                              style={{ backgroundColor: CORRIDOR_STYLE[c.mode].strokeLight }}
                            >
                              {c.mode}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#2c2f33] dark:text-[#d2dde9]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: col }}
                              />
                              {c.line.side
                                ? FACTION_LABELS[c.line.side] || c.line.side
                                : effSide
                                  ? `${FACTION_LABELS[effSide] || effSide} (area)`
                                  : 'neutral'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-[11px] text-[#1f2226] dark:text-[#e6edf5]">
                            {c.km.toLocaleString()} km
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-[11px] text-[#555a5f] dark:text-[#9bb0c4]">
                            {c.hours < 36 ? `${c.hours} h` : `${c.days} d`}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                onFocusOnMap(c.mid[0], c.mid[1], 1.8, { kind: 'line', id: c.line.id })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#1c2533] dark:text-[#dce6f2] dark:hover:bg-[#273447]"
                            >
                              <Crosshair className="h-3 w-3" />
                              Fly
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredCorridors.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#64696e] dark:text-[#8ea0b5]">
                          No corridors match the active filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {ledgerView === 'hubs' && (
              <div className="mx-auto grid max-w-6xl gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredHubs.slice(0, 180).map((h) => {
                  const col = (h.faction && FACTION_COLORS[h.faction]) || '#6b5c42';
                  return (
                    <div
                      key={h.id}
                      className="flex flex-col justify-between rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5 dark:border-[#b8cde4]/14 dark:bg-[#161e29]"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: col }}
                            />
                            <h3 className="truncate text-xs font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {h.name}
                            </h3>
                          </div>
                          <span className="shrink-0 rounded bg-[#efe8d8] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#555a5f] dark:bg-[#222d3e] dark:text-[#a8bbd0]">
                            {h.subtype || h.category}
                          </span>
                        </div>
                        <textarea
                          value={h.notes || ''}
                          onChange={(e) => onUpdateNode(h.id, { notes: e.target.value })}
                          rows={2}
                          placeholder="Demand / throughput notes..."
                          className={`${inputCls} mt-2 resize-none text-[11px] leading-snug`}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px]">
                        <span className="font-mono text-[#64696e] dark:text-[#93a6ba]">
                          {h.faction ? FACTION_LABELS[h.faction] || h.faction : 'neutral'} · T{h.tier ?? 3}
                        </span>
                        <button
                          type="button"
                          onClick={() => onFocusOnMap(h.lon, h.lat, 2.8, { kind: 'node', id: h.id })}
                          className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-0.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#1c2533] dark:text-[#dce6f2] dark:hover:bg-[#273447]"
                        >
                          <Crosshair className="h-3 w-3" />
                          Fly
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {ledgerView === 'sandbox' && (
              <div className="mx-auto max-w-5xl space-y-4">
                {/* Real Corridor Shortest-Path Tracer */}
                <div className="space-y-3.5 rounded-2xl border border-[#2f5b69]/25 bg-[#faf7f0] p-4 dark:border-[#6ca3b4]/25 dark:bg-[#161e29]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-[#2f5b69] dark:text-[#75bfd4]" />
                      <div>
                        <h2 className="font-display text-base font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                          Real Corridor Shortest-Path Tracer
                        </h2>
                        <p className="text-[11px] text-[#555a5f] dark:text-[#96a9be]">
                          Dijkstra multi-modal routing across authored rail, sea, road, pipeline, and relational supply links.
                        </p>
                      </div>
                    </div>
                    <select
                      value={traceFactionOnly}
                      onChange={(e) => setTraceFactionOnly(e.target.value)}
                      className="rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1 text-xs text-[#2c2f33] dark:border-[#b8cde4]/18 dark:bg-[#1b2432] dark:text-[#e6edf5]"
                    >
                      <option value="all">All factions corridors</option>
                      {factionsPresent.map((f) => (
                        <option key={f} value={f}>
                          {FACTION_LABELS[f] || f} only
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f] dark:text-[#96a9be]">
                        Origin Hub / City
                      </label>
                      <select
                        value={originHub?.id || ''}
                        onChange={(e) => setOriginId(e.target.value)}
                        className={inputCls}
                      >
                        {hubs.length > 0 && (
                          <optgroup label="Logistics Hubs, Ports & Depots">
                            {hubs.map((h) => (
                              <option key={h.id} value={h.id}>
                                {h.name} ({h.subtype || h.category})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {otherNodes.length > 0 && (
                          <optgroup label="Cities & Other Sites">
                            {otherNodes.map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.name} ({n.category})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f] dark:text-[#96a9be]">
                        Destination Hub / City
                      </label>
                      <select
                        value={destHub?.id || ''}
                        onChange={(e) => setDestId(e.target.value)}
                        className={inputCls}
                      >
                        {hubs.length > 0 && (
                          <optgroup label="Logistics Hubs, Ports & Depots">
                            {hubs.map((h) => (
                              <option key={h.id} value={h.id}>
                                {h.name} ({h.subtype || h.category})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {otherNodes.length > 0 && (
                          <optgroup label="Cities & Other Sites">
                            {otherNodes.map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.name} ({n.category})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Allowed Corridor Modes */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f] dark:text-[#96a9be]">
                      Allowed Modes:
                    </span>
                    {ALL_CORRIDOR_MODES.map((m) => {
                      const active = traceAllowedModes.includes(m);
                      const meta = CORRIDOR_MODE_META[m];
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => toggleTraceMode(m)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#2c2f33] bg-[#2c2f33] text-[#f6f3ec] dark:border-[#73a9ba] dark:bg-[#73a9ba] dark:text-[#0d151b]'
                              : 'border-[#2c2f33]/14 bg-[#fbf9f4] text-[#555a5f] opacity-70 hover:opacity-100 dark:border-[#b8cde4]/16 dark:bg-[#1b2432] dark:text-[#9bb0c4]'
                          }`}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: meta.color }}
                          />
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Shortest-Path Readout */}
                  {tracedPath ? (
                    tracedPath.found ? (
                      <div className="space-y-3 rounded-xl border border-[#2f5b69]/25 bg-[#f4efe4] p-3.5 dark:border-[#6ca3b4]/25 dark:bg-[#1b2533]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {Math.round(tracedPath.totalKm).toLocaleString()} km
                            </span>
                            <span className="text-[#64696e] dark:text-[#7f93a8]">·</span>
                            <span className="font-mono font-semibold text-[#2f5b69] dark:text-[#78c3d7]">
                              {tracedPath.estHours < 36
                                ? `${tracedPath.estHours.toFixed(1)} hrs`
                                : `${(tracedPath.estHours / 24).toFixed(1)} days (${Math.round(tracedPath.estHours)} h)`}
                            </span>
                            <span className="text-[#64696e] dark:text-[#7f93a8]">·</span>
                            <span className="font-mono text-[11px] text-[#555a5f] dark:text-[#9db0c4]">
                              {tracedPath.lineIds.length} corridor{tracedPath.lineIds.length === 1 ? '' : 's'} · cost{' '}
                              {Math.round(tracedPath.effectiveCost)}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleTraceOnMap(tracedPath)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2f5b69] px-3 py-1.5 text-xs font-semibold text-[#f6f3ec] hover:opacity-90 dark:bg-[#6ca3b4] dark:text-[#0d151b]"
                          >
                            <Compass className="h-3.5 w-3.5" />
                            Trace on Map
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] text-[#555a5f] dark:text-[#96a9be]">Modes:</span>
                          {tracedPath.modes.map((m) => (
                            <span
                              key={m}
                              className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white"
                              style={{ backgroundColor: CORRIDOR_MODE_META[m].color }}
                            >
                              {CORRIDOR_MODE_META[m].label}
                            </span>
                          ))}
                        </div>

                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#555a5f] dark:text-[#96a9be]">
                            Hop-by-Hop Breakdown ({tracedPath.nodeChain.length} stops)
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {tracedPath.nodeChain.map((stop, idx) => (
                              <React.Fragment key={stop.id}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onFocusOnMap(stop.lon, stop.lat, 2.8, { kind: 'node', id: stop.id })
                                  }
                                  className="rounded-lg border border-[#2c2f33]/14 bg-[#faf7f0] px-2 py-0.5 text-[11px] font-medium text-[#1f2226] hover:bg-[#ece3d1] dark:border-[#b8cde4]/18 dark:bg-[#141c26] dark:text-[#e6edf5] dark:hover:bg-[#233042]"
                                >
                                  {stop.name}
                                </button>
                                {idx < tracedPath.nodeChain.length - 1 && (
                                  <ArrowRight className="h-3 w-3 text-[#64696e] dark:text-[#7f93a8]" />
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-xl border border-[#a8742a]/30 bg-[#f6efe2] px-3 py-2.5 text-xs text-[#7a5219] dark:border-[#f0bc68]/30 dark:bg-[#261f16] dark:text-[#f3c678]">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>
                          No connected multi-modal corridor links <strong>{originHub?.name}</strong> and{' '}
                          <strong>{destHub?.name}</strong> under the active mode/faction filters. Use the Dispatch Planner below to sketch a new draft corridor.
                        </span>
                      </div>
                    )
                  ) : (
                    <div className="rounded-xl border border-[#2c2f33]/10 bg-[#f4efe4] px-3 py-2.5 text-xs text-[#64696e] dark:border-[#b8cde4]/12 dark:bg-[#1b2533] dark:text-[#96a9be]">
                      Pick two distinct hubs or cities above to trace the shortest real corridor path.
                    </div>
                  )}
                </div>

                {/* Hypothetical Dispatch & Draft Corridor Planner */}
                <div className="grid gap-4 lg:grid-cols-5">
                  <div className="space-y-3 rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4 lg:col-span-3 dark:border-[#b8cde4]/14 dark:bg-[#161e29]">
                    <div className="flex items-center gap-2">
                      <Play className="h-4 w-4 text-[#2f5b69] dark:text-[#75bfd4]" />
                      <h2 className="font-display text-base font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                        Hypothetical Dispatch &amp; Consist Planner
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-[#555a5f] dark:text-[#96a9be]">
                      Estimate rolling stock, transit time, and fuel burn for a shipment between{' '}
                      <strong className="text-[#1f2226] dark:text-[#eef3f8]">{originHub?.name || 'Origin'}</strong> and{' '}
                      <strong className="text-[#1f2226] dark:text-[#eef3f8]">{destHub?.name || 'Destination'}</strong> before plotting a draft corridor.
                    </p>

                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {(Object.keys(SIM_SPECS) as SimMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSimMode(m)}
                          className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                            simMode === m
                              ? 'border-[#2c2f33] bg-[#2c2f33] text-[#f6f3ec] dark:border-[#73a9ba] dark:bg-[#73a9ba] dark:text-[#0d151b]'
                              : 'border-[#2c2f33]/14 bg-[#fbf9f4] text-[#4a4e53] hover:bg-[#ece3d1] dark:border-[#b8cde4]/16 dark:bg-[#1b2432] dark:text-[#c5d2e0] dark:hover:bg-[#243144]'
                          }`}
                        >
                          {SIM_SPECS[m].label}
                        </button>
                      ))}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f] dark:text-[#96a9be]">
                          <span>Cargo Load</span>
                          <span className="font-mono text-[#1f2226] dark:text-[#eef3f8]">
                            {cargoTonnes.toLocaleString()} t
                          </span>
                        </label>
                        <input
                          type="range"
                          min={100}
                          max={10000}
                          step={100}
                          value={cargoTonnes}
                          onChange={(e) => setCargoTonnes(Number(e.target.value))}
                          className="brass-slider w-full"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f] dark:text-[#96a9be]">
                          Manifest / Goods
                        </label>
                        <input
                          value={cargoLabel}
                          onChange={(e) => setCargoLabel(e.target.value)}
                          placeholder="Grain, coal, shells, timber..."
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-[#2c2f33]/14 bg-[#f4efe4] p-4 lg:col-span-2 dark:border-[#b8cde4]/14 dark:bg-[#1b2432]">
                    {simResult && originHub && destHub ? (
                      <div className="space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                          <Package className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#d8be8a]" />
                          <span className="truncate">{originHub.name}</span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-[#64696e] dark:text-[#8699ae]" />
                          <span className="truncate">{destHub.name}</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                          <div className="rounded-xl bg-[#faf7f0] p-2.5 dark:bg-[#141c26]">
                            <div className="text-[10px] text-[#64696e] dark:text-[#8ea0b5]">Est. Route</div>
                            <div className="text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {simResult.estKm.toLocaleString()} km
                            </div>
                            <div className="text-[9.5px] text-[#64696e] dark:text-[#7e91a6]">
                              {simResult.directKm.toLocaleString()} km direct
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#faf7f0] p-2.5 dark:bg-[#141c26]">
                            <div className="text-[10px] text-[#64696e] dark:text-[#8ea0b5]">Transit Time</div>
                            <div className="text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {simResult.days} days
                            </div>
                            <div className="text-[9.5px] text-[#64696e] dark:text-[#7e91a6]">
                              ~{simResult.hours} hrs @ {simResult.spec.speedKmh} km/h
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#faf7f0] p-2.5 dark:bg-[#141c26]">
                            <div className="text-[10px] text-[#64696e] dark:text-[#8ea0b5]">Fleet / Consist</div>
                            <div className="text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {simResult.unitsNeeded}
                            </div>
                            <div className="text-[9.5px] text-[#64696e] dark:text-[#7e91a6]">
                              {simResult.unitName}
                            </div>
                          </div>
                          <div className="rounded-xl bg-[#faf7f0] p-2.5 dark:bg-[#141c26]">
                            <div className="text-[10px] text-[#64696e] dark:text-[#8ea0b5]">Fuel / Coal Est.</div>
                            <div className="text-sm font-semibold text-[#1f2226] dark:text-[#eef3f8]">
                              {simResult.fuelUnits.toLocaleString()} u
                            </div>
                            <div className="text-[9.5px] text-[#64696e] dark:text-[#7e91a6]">
                              for {cargoLabel || 'cargo'}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="py-8 text-center text-xs text-[#64696e] dark:text-[#8ea0b5]">
                        Select two different hubs to estimate route time, consist size, and fuel burn.
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={!simResult}
                      onClick={handlePlotSandboxRoute}
                      className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-2 text-xs font-semibold text-[#f6f3ec] hover:opacity-90 disabled:opacity-40 dark:bg-[#c9b07d] dark:text-[#12161d]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Plot Draft Corridor on Map
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
