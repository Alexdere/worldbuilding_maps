import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Gauge,
  Globe2,
  ImagePlus,
  LandPlot,
  Layers,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Mountain,
  MousePointer2,
  Pause,
  Pentagon,
  Play,
  Plus,
  Radio,
  Redo2,
  RotateCcw,
  Ruler,
  Shield,
  SkipForward,
  Spline,
  Square,
  Trash2,
  Truck,
  Undo2,
  Users,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
  MapPin,
} from 'lucide-react';
import {
  captureAtlasVectorSlice,
  captureRealTileBackdrop,
  convertImportedItemsToFeatures,
  fetchLocalMapFeatures,
  IMPORT_GROUP_META,
  readUploadedBackdropFile,
  type ImportFeatureGroup,
  type LocalMapFeaturesResponse,
  type RealTileStyle,
} from '../../engine/localBackdrop';
import {
  buildLocalPlanFromTemplate,
  distToSegM,
  evaluateLocalPlanReadiness,
  LINE_KINDS,
  LOCAL_FEATURE_META,
  LOCAL_PLAN_THEMES,
  LOCAL_TEMPLATE_META,
  POINT_KINDS,
  POLY_KINDS,
  polyCentroid,
  polylineLengthM,
  rectToPoly,
  snapMetre,
  stepLocalPlanMicroTick,
} from '../../engine/localPlans';
import type {
  AgeEra,
  LocalFeatureKind,
  LocalPlan,
  LocalPlanFeature,
  LocalPlanTemplateId,
  LocalPlanTheme,
  MapNode,
} from '../../types/world';
import { makeId, pointInPolygon } from '../../utils/geo';

interface LocalPlanModalProps {
  plan: LocalPlan;
  age?: AgeEra;
  originNode?: MapNode | null;
  onClose: () => void;
  onUpdatePlan: (updater: (p: LocalPlan) => LocalPlan, recordHistory?: boolean) => void;
  onAddFeature: (feat: Omit<LocalPlanFeature, 'id'>) => LocalPlanFeature;
}

type StudioTool = 'select' | 'point' | 'line' | 'poly' | 'rect' | 'coast' | 'measure';

const COLOR_SWATCHES = [
  '#9c3d2d',
  '#b56e28',
  '#8f6c2e',
  '#5c6b57',
  '#3f7687',
  '#34617a',
  '#6d5e48',
  '#454a50',
  '#c9bfab',
  '#5f7d52',
];

const SNAP_OPTIONS = [0, 25, 50, 100, 250];
const TEMPLATE_IDS: LocalPlanTemplateId[] = [
  'fob',
  'inland_fort',
  'port',
  'airfield',
  'coastal_fort',
  'blank',
];

function computePolyAreaM2(poly: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

function getEffectiveTheme(plan: LocalPlan): LocalPlanTheme {
  return plan.theme && LOCAL_PLAN_THEMES[plan.theme] ? plan.theme : 'parchment';
}

function getEffectiveBg(plan: LocalPlan): 'sea' | 'land' {
  if (plan.bgMode) return plan.bgMode;
  return plan.coast.length > 0 ? 'sea' : 'land';
}

export const LocalPlanModal: React.FC<LocalPlanModalProps> = ({
  plan,
  age,
  originNode = null,
  onClose,
  onUpdatePlan,
  onAddFeature,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backdropImgRef = useRef<{ url: string; img: HTMLImageElement } | null>(null);
  const [backdropReadySeq, setBackdropReadySeq] = useState(0);

  const [leftTab, setLeftTab] = useState<'build' | 'works'>('build');
  const [tool, setTool] = useState<StudioTool>('select');
  const [pointKind, setPointKind] = useState<LocalFeatureKind>('hq');
  const [lineKind, setLineKind] = useState<LocalFeatureKind>('wall');
  const [polyKind, setPolyKind] = useState<LocalFeatureKind>('zone');
  const [selectedId, setSelectedId] = useState<string | null>(plan.features[0]?.id || null);
  const [selectedCoastIdx, setSelectedCoastIdx] = useState<number | null>(null);
  const [showArcs, setShowArcs] = useState(true);
  const [snapStep, setSnapStep] = useState<number>(plan.gridStep && plan.gridStep <= 100 ? 25 : 50);
  const [cursorMetres, setCursorMetres] = useState('');
  const [zoomPct, setZoomPct] = useState(100);
  const [draftPts, setDraftPts] = useState<[number, number][]>([]);
  const [measurePts, setMeasurePts] = useState<[number, number][]>([]);
  const [rectPreview, setRectPreview] = useState<{ a: [number, number]; b: [number, number] } | null>(null);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const templatesBtnRef = useRef<HTMLButtonElement>(null);
  const templatesMenuRef = useRef<HTMLDivElement>(null);
  const bgBtnRef = useRef<HTMLButtonElement>(null);
  const bgMenuRef = useRef<HTMLDivElement>(null);
  const [templateMenuPos, setTemplateMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const [bgMenuPos, setBgMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const computeClampedMenuPos = (
    btn: HTMLElement | null,
    preferredWidth: number,
    preferredMaxH = 520
  ) => {
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(preferredWidth, vw - 24);
    const left = Math.max(12, Math.min(vw - width - 12, rect.left));
    const maxH = Math.min(vh - 24, preferredMaxH);
    const top = Math.max(12, Math.min(vh - maxH - 12, rect.bottom + 6));
    const maxHeight = Math.max(160, vh - top - 16);
    return { top, left, width, maxHeight };
  };

  // GAUGE-Inspired Live Base Readiness & Micro-Simulation HUD
  const [simHudOpen, setSimHudOpen] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simTick, setSimTick] = useState(0);

  const readiness = useMemo(() => evaluateLocalPlanReadiness(plan), [plan]);
  const microTick = useMemo(() => stepLocalPlanMicroTick(plan, simTick), [plan, simTick]);

  useEffect(() => {
    if (!simHudOpen || !simRunning) return;
    const timer = window.setInterval(() => {
      setSimTick((t) => t + 1);
    }, 200);
    return () => window.clearInterval(timer);
  }, [simHudOpen, simRunning]);

  const jumpToBottleneckFix = (tip: string) => {
    const lower = tip.toLowerCase();
    setLeftTab('build');
    setDraftPts([]);
    if (lower.includes('hq') || lower.includes('toc')) {
      setPointKind('hq');
      setTool('point');
    } else if (lower.includes('magazine') || lower.includes('ammo')) {
      setPointKind('magazine');
      setTool('point');
    } else if (lower.includes('fuel') || lower.includes('deficit')) {
      setPointKind('fuel');
      setTool('point');
    } else if (lower.includes('barracks') || lower.includes('garrison')) {
      setPointKind('barracks');
      setTool('point');
    } else if (lower.includes('firing') || lower.includes('arc')) {
      setPointKind('battery');
      setTool('point');
    }
  };

  // Map Backdrop & Real-World Feature Import Studio
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const defaultLon = plan.anchor?.[0] ?? plan.backdrop?.lon ?? originNode?.lon ?? 26.5;
  const defaultLat = plan.anchor?.[1] ?? plan.backdrop?.lat ?? originNode?.lat ?? 41.2;
  const [anchorLatInput, setAnchorLatInput] = useState<string>(defaultLat.toFixed(5));
  const [anchorLonInput, setAnchorLonInput] = useState<string>(defaultLon.toFixed(5));
  const [bgBusy, setBgBusy] = useState<string | null>(null);
  const [bgStatus, setBgStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [scanResult, setScanResult] = useState<LocalMapFeaturesResponse | null>(null);
  const [enabledGroups, setEnabledGroups] = useState<Set<ImportFeatureGroup>>(
    () => new Set<ImportFeatureGroup>(['roads', 'water', 'forests', 'ports_air', 'forts'])
  );

  // Keep fixed Templates & Map/Bg popovers viewport-clamped, with click-outside & Escape close
  useEffect(() => {
    if (!templateMenuOpen && !bgMenuOpen) return;

    const syncPositions = () => {
      if (templateMenuOpen) {
        setTemplateMenuPos(computeClampedMenuPos(templatesBtnRef.current, 280, 440));
      }
      if (bgMenuOpen) {
        setBgMenuPos(computeClampedMenuPos(bgBtnRef.current, 340, 560));
      }
    };

    syncPositions();

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        templateMenuOpen &&
        !templatesMenuRef.current?.contains(target) &&
        !templatesBtnRef.current?.contains(target)
      ) {
        setTemplateMenuOpen(false);
      }
      if (
        bgMenuOpen &&
        !bgMenuRef.current?.contains(target) &&
        !bgBtnRef.current?.contains(target)
      ) {
        setBgMenuOpen(false);
      }
    };

    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setTemplateMenuOpen(false);
        setBgMenuOpen(false);
      }
    };

    window.addEventListener('resize', syncPositions);
    window.addEventListener('scroll', syncPositions, true);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyCapture, true);
    return () => {
      window.removeEventListener('resize', syncPositions);
      window.removeEventListener('scroll', syncPositions, true);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyCapture, true);
    };
  }, [templateMenuOpen, bgMenuOpen]);

  useEffect(() => {
    const url = plan.backdrop?.dataUrl;
    if (!url) {
      backdropImgRef.current = null;
      return;
    }
    if (backdropImgRef.current?.url === url) return;
    const img = new Image();
    img.onload = () => {
      backdropImgRef.current = { url, img };
      setBackdropReadySeq((n) => n + 1);
    };
    img.src = url;
  }, [plan.backdrop?.dataUrl]);

  // Keep coordinate inputs synced if plan changes node/anchor externally
  useEffect(() => {
    const lo = plan.anchor?.[0] ?? plan.backdrop?.lon ?? originNode?.lon;
    const la = plan.anchor?.[1] ?? plan.backdrop?.lat ?? originNode?.lat;
    if (typeof la === 'number' && Number.isFinite(la)) setAnchorLatInput(la.toFixed(5));
    if (typeof lo === 'number' && Number.isFinite(lo)) setAnchorLonInput(lo.toFixed(5));
  }, [plan.id, originNode?.id]);

  // Local undo/redo stack for fast studio sculpting without polluting theater undo per pixel
  const [past, setPast] = useState<LocalPlan[]>([]);
  const [future, setFuture] = useState<LocalPlan[]>([]);

  const pushSnapshot = (snapshot: LocalPlan) => {
    setPast((p) => [...p.slice(-29), JSON.parse(JSON.stringify(snapshot))]);
    setFuture([]);
  };

  const applyPlanEdit = (updater: (p: LocalPlan) => LocalPlan, record = true) => {
    if (record) pushSnapshot(plan);
    onUpdatePlan(updater, false);
  };

  const handleUndo = () => {
    if (!past.length) return;
    const prev = past[past.length - 1];
    setFuture((f) => [JSON.parse(JSON.stringify(plan)), ...f.slice(0, 29)]);
    setPast((p) => p.slice(0, -1));
    onUpdatePlan(() => prev, false);
  };

  const handleRedo = () => {
    if (!future.length) return;
    const next = future[0];
    setPast((p) => [...p.slice(-29), JSON.parse(JSON.stringify(plan))]);
    setFuture((f) => f.slice(1));
    onUpdatePlan(() => next, false);
  };

  const theme = LOCAL_PLAN_THEMES[getEffectiveTheme(plan)];
  const bgMode = getEffectiveBg(plan);

  const camRef = useRef({
    x: plan.extent[0] / 2,
    y: plan.extent[1] / 2,
    k: 0.4,
  });
  const pointerWorldRef = useRef<[number, number] | null>(null);
  const dragRef = useRef<
    | { mode: 'pan'; sx: number; sy: number; cx: number; cy: number }
    | { mode: 'featPoint'; id: string; pushed: boolean }
    | { mode: 'featArc'; id: string; pushed: boolean }
    | { mode: 'vertex'; target: 'feat' | 'coast'; idOrIdx: string | number; vIdx: number; pushed: boolean }
    | { mode: 'rect'; start: [number, number] }
    | null
  >(null);

  const selectedFeat = useMemo(
    () => plan.features.find((f) => f.id === selectedId) || null,
    [plan.features, selectedId]
  );

  const fitView = () => {
    const el = containerRef.current;
    if (!el) return;
    const fitK = Math.min(
      (el.clientWidth - 64) / Math.max(100, plan.extent[0]),
      (el.clientHeight - 64) / Math.max(100, plan.extent[1])
    );
    camRef.current = { x: plan.extent[0] / 2, y: plan.extent[1] / 2, k: Math.max(0.05, fitK) };
    setZoomPct(Math.round(camRef.current.k * 100));
  };

  useEffect(() => {
    fitView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.id]);

  // Keyboard shortcuts inside studio
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (inField) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedFeat) {
        e.preventDefault();
        duplicateSelectedFeature();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedFeat || selectedCoastIdx !== null)) {
        e.preventDefault();
        if (selectedFeat) deleteSelectedFeature();
        else if (selectedCoastIdx !== null) deleteSelectedCoast();
        return;
      }
      if (e.key === 'Enter' && draftPts.length > 0) {
        e.preventDefault();
        commitDraftShape();
        return;
      }
      if (e.key === 'Escape') {
        if (draftPts.length > 0 || measurePts.length > 0 || rectPreview) {
          e.stopPropagation();
          setDraftPts([]);
          setMeasurePts([]);
          setRectPreview(null);
          setTool('select');
        }
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'v') setTool('select');
      else if (k === 'p') setTool('point');
      else if (k === 'l') setTool('line');
      else if (k === 's') setTool('poly');
      else if (k === 'r') setTool('rect');
      else if (k === 'm') setTool('measure');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toScreen = (mx: number, my: number, w: number, h: number) => {
    const c = camRef.current;
    return [(mx - c.x) * c.k + w / 2, (my - c.y) * c.k + h / 2] as [number, number];
  };

  const toMetres = (sx: number, sy: number, w: number, h: number) => {
    const c = camRef.current;
    return [c.x + (sx - w / 2) / c.k, c.y + (sy - h / 2) / c.k] as [number, number];
  };

  const maybeSnap = (mx: number, my: number): [number, number] => [
    snapMetre(mx, snapStep),
    snapMetre(my, snapStep),
  ];

  // Draw crisp tactical/architectural symbol for each point work
  const drawPointSymbol = (
    ctx: CanvasRenderingContext2D,
    ft: LocalPlanFeature,
    sx: number,
    sy: number,
    k: number,
    isSel: boolean
  ) => {
    const meta = LOCAL_FEATURE_META[ft.k] || LOCAL_FEATURE_META.marker;
    const fill = ft.color || meta.color;
    const rotRad = ((ft.rot || 0) * Math.PI) / 180;
    const hasFootprint = Boolean(ft.w && ft.h);
    const wPx = Math.max(18, (ft.w || meta.defaultW || 40) * k);
    const hPx = Math.max(14, (ft.h || meta.defaultH || 30) * k);

    ctx.save();
    ctx.translate(sx, sy);

    if (isSel) {
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (hasFootprint) {
        ctx.save();
        ctx.rotate(rotRad);
        ctx.strokeRect(-wPx / 2 - 5, -hPx / 2 - 5, wPx + 10, hPx + 10);
        ctx.restore();
      } else {
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.rotate(rotRad);

    if (ft.k === 'fuel') {
      // Containment berm + twin tanks
      ctx.fillStyle = theme.id === 'blueprint' ? 'rgba(20,50,80,0.9)' : 'rgba(62,56,48,0.22)';
      ctx.strokeStyle = fill;
      ctx.lineWidth = 1.6;
      ctx.fillRect(-wPx / 2, -hPx / 2, wPx, hPx);
      ctx.strokeRect(-wPx / 2, -hPx / 2, wPx, hPx);
      const r = Math.min(wPx, hPx) * 0.21;
      for (const [ox, oy] of [[-wPx * 0.22, -hPx * 0.18], [wPx * 0.22, -hPx * 0.18], [-wPx * 0.22, hPx * 0.2], [wPx * 0.22, hPx * 0.2]]) {
        ctx.beginPath();
        ctx.arc(ox, oy, Math.max(3, r), 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = '#f8f3e6';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else if (ft.k === 'helipad') {
      ctx.fillStyle = theme.id === 'blueprint' ? 'rgba(30,72,110,0.85)' : '#545b61';
      ctx.strokeStyle = '#f2f0ea';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-wPx / 2, -hPx / 2, wPx, hPx);
      ctx.strokeRect(-wPx / 2, -hPx / 2, wPx, hPx);
      const padR = Math.min(wPx, hPx) * 0.36;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(6, padR), 0, Math.PI * 2);
      ctx.strokeStyle = '#f2d06b';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.max(9, Math.min(18, Math.round(padR * 1.15)))}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', 0, 1);
    } else if (ft.k === 'hq' || ft.k === 'barracks' || ft.k === 'warehouse' || ft.k === 'magazine' || ft.k === 'subgallery' || ft.k === 'seaplanecave' || ft.k === 'gate') {
      ctx.fillStyle = fill;
      ctx.strokeStyle = theme.id === 'blueprint' ? '#cde6ff' : '#f7f1e3';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-wPx / 2, -hPx / 2, wPx, hPx);
      ctx.strokeRect(-wPx / 2, -hPx / 2, wPx, hPx);
      if (ft.k === 'barracks' || ft.k === 'warehouse') {
        // Roof ridge line
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        if (wPx >= hPx) {
          ctx.moveTo(-wPx / 2 + 2, 0);
          ctx.lineTo(wPx / 2 - 2, 0);
        } else {
          ctx.moveTo(0, -hPx / 2 + 2);
          ctx.lineTo(0, hPx / 2 - 2);
        }
        ctx.stroke();
      } else if (ft.k === 'hq') {
        ctx.fillStyle = '#f5e1a8';
        ctx.font = `800 ${Math.max(8, Math.min(12, Math.round(hPx * 0.45)))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HQ', 0, 0.5);
      } else if (ft.k === 'magazine') {
        ctx.strokeStyle = 'rgba(255,240,200,0.65)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-wPx / 2, -hPx / 2);
        ctx.lineTo(wPx / 2, hPx / 2);
        ctx.moveTo(wPx / 2, -hPx / 2);
        ctx.lineTo(-wPx / 2, hPx / 2);
        ctx.stroke();
      }
    } else if (ft.k === 'crane') {
      ctx.fillStyle = fill;
      ctx.strokeStyle = '#f5eee0';
      ctx.lineWidth = 1.3;
      ctx.fillRect(-wPx * 0.3, -hPx * 0.3, wPx * 0.6, hPx * 0.6);
      ctx.strokeRect(-wPx * 0.3, -hPx * 0.3, wPx * 0.6, hPx * 0.6);
      ctx.strokeStyle = '#f2d06b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -hPx * 0.85);
      ctx.stroke();
    } else if (ft.k === 'battery' || ft.k === 'superbattery' || ft.k === 'artillery' || ft.k === 'bunker') {
      const r = ft.k === 'superbattery' ? 10 : ft.k === 'bunker' ? 8 : 8.5;
      ctx.fillStyle = fill;
      ctx.strokeStyle = '#f8f2e4';
      ctx.lineWidth = 1.6;
      if (ft.k === 'bunker') {
        ctx.beginPath();
        ctx.moveTo(-r, r * 0.7);
        ctx.lineTo(-r, -r * 0.3);
        ctx.lineTo(0, -r);
        ctx.lineTo(r, -r * 0.3);
        ctx.lineTo(r, r * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Turret barrel along firing azimuth (un-rotate locally for face)
        if (ft.face !== undefined) {
          ctx.rotate(-rotRad + (ft.face * Math.PI) / 180);
          ctx.strokeStyle = '#f8f2e4';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(r + 7, 0);
          ctx.stroke();
        }
        if (ft.retract) {
          ctx.beginPath();
          ctx.arc(0, 0, r - 3.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#f8f2e4';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    } else if (ft.k === 'tower') {
      ctx.fillStyle = fill;
      ctx.strokeStyle = '#f4f8fc';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(9, 0);
      ctx.lineTo(0, 9);
      ctx.lineTo(-9, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (ft.k === 'anchor') {
      ctx.strokeStyle = theme.id === 'blueprint' ? '#b3e0ff' : '#24465a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -5, 3, 0, Math.PI * 2);
      ctx.moveTo(0, -2);
      ctx.lineTo(0, 8);
      ctx.moveTo(-6, 1);
      ctx.lineTo(6, 1);
      ctx.arc(0, 3, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else {
      ctx.fillStyle = fill;
      ctx.strokeStyle = '#f8f2e4';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Label
    ctx.save();
    ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const labelY = hasFootprint ? sy + Math.max(10, hPx / 2) + 4 : sy + 12;
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.labelHalo;
    ctx.strokeText(ft.n, sx, labelY);
    ctx.fillStyle = theme.labelText;
    ctx.fillText(ft.n, sx, labelY);
    ctx.restore();
  };

  const renderPlan = () => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d')!;
    const k = camRef.current.k;
    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Background
    ctx.fillStyle = bgMode === 'sea' ? theme.bgSea : theme.bgLand;
    ctx.fillRect(0, 0, w, h);

    // Extent frame
    const [ex0, ey0] = toScreen(0, 0, w, h);
    const [ex1, ey1] = toScreen(plan.extent[0], plan.extent[1], w, h);

    // 1b. Raster Map Backdrop (Satellite / Topo / OSM / Atlas Vector Slice / Uploaded Sketch)
    if (
      plan.backdrop &&
      plan.backdrop.visible !== false &&
      backdropImgRef.current &&
      backdropImgRef.current.url === plan.backdrop.dataUrl
    ) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ex0, ey0, ex1 - ex0, ey1 - ey0);
      ctx.clip();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, plan.backdrop.opacity ?? 0.85));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(backdropImgRef.current.img, ex0, ey0, ex1 - ex0, ey1 - ey0);
      ctx.restore();
    }

    // 1c. Subtle 5x5 DEM Elevation Shading (under grid & works)
    if (plan.elevation && plan.elevation.visible !== false && plan.elevation.values.length >= 4) {
      const { cols, rows, values, minM, maxM } = plan.elevation;
      const span = Math.max(1, maxM - minM);
      const cellW = (ex1 - ex0) / cols;
      const cellH = (ey1 - ey0) / rows;
      ctx.save();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const val = values[r * cols + c] ?? minM;
          const t = (val - minM) / span;
          if (!plan.backdrop || plan.backdrop.visible === false) {
            ctx.fillStyle = `rgba(122, 98, 62, ${(t * 0.24).toFixed(3)})`;
            ctx.fillRect(ex0 + c * cellW, ey0 + r * cellH, cellW + 0.5, cellH + 0.5);
          }
          // Subtle elevation spot height at cell center when zoomed nicely
          if ((ex1 - ex0) >= 260) {
            const cx = ex0 + (c + 0.5) * cellW;
            const cy = ey0 + (r + 0.5) * cellH;
            ctx.fillStyle = 'rgba(20, 18, 15, 0.45)';
            ctx.beginPath();
            ctx.arc(cx, cy - 8, 1.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = '600 9.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.lineWidth = 2.6;
            ctx.strokeStyle = theme.labelHalo;
            ctx.strokeText(`${val}m`, cx, cy - 4);
            ctx.fillStyle = theme.labelText;
            ctx.fillText(`${val}m`, cx, cy - 4);
          }
        }
      }
      ctx.restore();
    }

    ctx.strokeStyle = theme.gridMajor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ex0, ey0, ex1 - ex0, ey1 - ey0);

    // 2. Adaptive Metre Grid
    const targetPx = 48;
    const niceSteps = [10, 25, 50, 100, 200, 250, 500, 1000];
    let step = plan.gridStep || 100;
    for (const s of niceSteps) {
      if (s * k >= targetPx) {
        step = s;
        break;
      }
    }
    const majorEvery = step * 5;
    ctx.beginPath();
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 0.8;
    for (let x = 0; x <= plan.extent[0]; x += step) {
      if (x % majorEvery === 0) continue;
      const [sx] = toScreen(x, 0, w, h);
      ctx.moveTo(sx, Math.max(0, ey0));
      ctx.lineTo(sx, Math.min(h, ey1));
    }
    for (let y = 0; y <= plan.extent[1]; y += step) {
      if (y % majorEvery === 0) continue;
      const [, sy] = toScreen(0, y, w, h);
      ctx.moveTo(Math.max(0, ex0), sy);
      ctx.lineTo(Math.min(w, ex1), sy);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = theme.gridMajor;
    ctx.lineWidth = 1;
    for (let x = 0; x <= plan.extent[0]; x += majorEvery) {
      const [sx] = toScreen(x, 0, w, h);
      ctx.moveTo(sx, Math.max(0, ey0));
      ctx.lineTo(sx, Math.min(h, ey1));
    }
    for (let y = 0; y <= plan.extent[1]; y += majorEvery) {
      const [, sy] = toScreen(0, y, w, h);
      ctx.moveTo(Math.max(0, ex0), sy);
      ctx.lineTo(Math.min(w, ex1), sy);
    }
    ctx.stroke();

    // 3. Coastlines / Landmasses
    plan.coast.forEach((poly, idx) => {
      if (poly.length < 3) return;
      const isSel = selectedCoastIdx === idx;
      ctx.beginPath();
      poly.forEach((p, i) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = theme.landFill;
      ctx.fill();
      ctx.strokeStyle = isSel ? theme.accent : theme.landStroke;
      ctx.lineWidth = isSel ? 2.6 : 1.7;
      ctx.stroke();

      if (isSel) {
        poly.forEach((p) => {
          const [vx, vy] = toScreen(p[0], p[1], w, h);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(vx, vy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }
    });

    // 4. Polygon Features (terrain, compounds, moats, bastions)
    for (const ft of plan.features) {
      if (!ft.poly || ft.poly.length < 3) continue;
      const isSel = ft.id === selectedId;
      const meta = LOCAL_FEATURE_META[ft.k] || LOCAL_FEATURE_META.zone;
      const baseColor = ft.color || meta.color;
      ctx.save();
      ctx.beginPath();
      ft.poly.forEach((p, i) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();

      ctx.globalAlpha = ft.k === 'zone' ? 0.65 : ft.k === 'water' ? 0.85 : ft.k === 'forest' ? 0.52 : ft.k === 'highground' ? 0.45 : 0.88;
      ctx.fillStyle = baseColor;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isSel ? theme.accent : ft.k === 'highground' ? 'rgba(92,76,54,0.65)' : '#4c4235';
      ctx.lineWidth = isSel ? 2.6 : ft.k === 'islandfort' ? 2.4 : 1.3;
      if (ft.dashed) ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      const [cx, cy] = polyCentroid(ft.poly);
      const [sx, sy] = toScreen(cx, cy, w, h);
      ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = theme.labelHalo;
      ctx.strokeText(ft.n, sx, sy);
      ctx.fillStyle = theme.labelText;
      ctx.fillText(ft.n, sx, sy);
      ctx.restore();
    }

    // 5. Firing / Sensor Arcs
    if (showArcs) {
      for (const ft of plan.features) {
        if (!ft.at || !ft.range || ft.face === undefined || ft.spread === undefined) continue;
        const [sx, sy] = toScreen(ft.at[0], ft.at[1], w, h);
        const rPx = ft.range * k;
        const a0 = ((ft.face - ft.spread / 2) * Math.PI) / 180;
        const a1 = ((ft.face + ft.spread / 2) * Math.PI) / 180;
        const isSel = ft.id === selectedId;
        const isTower = ft.k === 'tower';

        ctx.save();
        ctx.beginPath();
        if (ft.spread >= 359) {
          ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
        } else {
          ctx.moveTo(sx, sy);
          ctx.arc(sx, sy, rPx, a0, a1);
          ctx.closePath();
        }
        ctx.fillStyle = isTower
          ? isSel ? 'rgba(80, 148, 186, 0.22)' : 'rgba(80, 148, 186, 0.09)'
          : isSel ? 'rgba(186, 72, 42, 0.24)' : 'rgba(156, 58, 38, 0.1)';
        ctx.fill();
        ctx.strokeStyle = isSel ? theme.accent : isTower ? 'rgba(80,148,186,0.55)' : 'rgba(156,58,38,0.55)';
        ctx.lineWidth = isSel ? 1.8 : 1;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Interactive aim & range drag handle when selected
        if (isSel) {
          const ang = (ft.face * Math.PI) / 180;
          const hx = sx + Math.cos(ang) * rPx;
          const hy = sy + Math.sin(ang) * rPx;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(hx, hy);
          ctx.strokeStyle = theme.accent;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = theme.accent;
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 5b. Subtle GAUGE Live Radar Sweep Beam on Observation Towers / HQ while Micro-Sim is running
    if (simHudOpen && simRunning) {
      const sweepRad = (microTick.radarSweepDeg * Math.PI) / 180;
      for (const ft of plan.features) {
        if (!ft.at || (ft.k !== 'tower' && ft.k !== 'hq')) continue;
        const [sx, sy] = toScreen(ft.at[0], ft.at[1], w, h);
        const rPx = Math.max(40, (ft.range || 420) * k);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.arc(sx, sy, rPx, sweepRad - 0.35, sweepRad);
        ctx.closePath();
        ctx.fillStyle = 'rgba(72, 188, 152, 0.14)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(sweepRad) * rPx, sy + Math.sin(sweepRad) * rPx);
        ctx.strokeStyle = 'rgba(110, 224, 186, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6. Linear Features (walls, runways, roads, piers, trenches, rail, fences, booms, tunnels)
    for (const ft of plan.features) {
      if (!ft.pts || ft.pts.length < 2) continue;
      const isSel = ft.id === selectedId;
      const meta = LOCAL_FEATURE_META[ft.k] || LOCAL_FEATURE_META.wall;
      const strokeColor = ft.color || meta.color;
      const worldThick = ft.strokeW || (ft.k === 'runway' ? 36 : ft.k === 'pier' ? 24 : ft.k === 'road' ? 16 : ft.k === 'wall' ? 14 : 8);
      const pxWidth = Math.max(ft.k === 'runway' ? 10 : ft.k === 'pier' ? 6 : 2.5, worldThick * k);

      ctx.save();
      ctx.lineCap = ft.k === 'runway' || ft.k === 'pier' ? 'butt' : 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ft.pts.forEach((p, i) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });

      if (isSel) {
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = pxWidth + 4;
        ctx.stroke();
      }

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = pxWidth;
      if (ft.dashed ?? meta.dashed) ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Special crisp detail overlays for runways & rails
      if (ft.k === 'runway') {
        ctx.strokeStyle = '#f8f8f5';
        ctx.lineWidth = Math.max(1.2, pxWidth * 0.1);
        ctx.setLineDash([10, 9]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (ft.k === 'rail') {
        ctx.strokeStyle = '#dedad2';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (ft.k === 'fence') {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([2, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const mid = ft.pts[Math.floor(ft.pts.length / 2)];
      const [sx, sy] = toScreen(mid[0], mid[1], w, h);
      ctx.font = '600 9.5px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = theme.labelHalo;
      ctx.strokeText(ft.n, sx, sy - Math.max(6, pxWidth / 2 + 2));
      ctx.fillStyle = theme.labelText;
      ctx.fillText(ft.n, sx, sy - Math.max(6, pxWidth / 2 + 2));
      ctx.restore();
    }

    // 7. Point / Structure Features
    for (const ft of plan.features) {
      if (!ft.at) continue;
      const [sx, sy] = toScreen(ft.at[0], ft.at[1], w, h);
      drawPointSymbol(ctx, ft, sx, sy, k, ft.id === selectedId);
    }

    // 8. Selected Feature Vertex Knobs + Midpoint Insert Dots
    if (selectedFeat && (selectedFeat.poly || selectedFeat.pts)) {
      const arr = selectedFeat.poly || selectedFeat.pts || [];
      const isClosed = Boolean(selectedFeat.poly);
      const count = isClosed ? arr.length : arr.length - 1;
      for (let i = 0; i < count; i++) {
        const a = arr[i];
        const b = arr[(i + 1) % arr.length];
        const [mx, my] = toScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      for (const p of arr) {
        const [vx, vy] = toScreen(p[0], p[1], w, h);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(vx, vy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 9. Active Draft Line / Poly / Coastline Preview
    if (draftPts.length > 0) {
      ctx.save();
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      draftPts.forEach((p, i) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      if (pointerWorldRef.current) {
        const [px, py] = toScreen(pointerWorldRef.current[0], pointerWorldRef.current[1], w, h);
        ctx.lineTo(px, py);
      }
      if ((tool === 'poly' || tool === 'coast') && draftPts.length >= 2) {
        ctx.closePath();
        ctx.fillStyle = 'rgba(201, 159, 87, 0.16)';
        ctx.fill();
      }
      ctx.stroke();
      ctx.setLineDash([]);
      draftPts.forEach((p) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        ctx.fillStyle = theme.accent;
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    // 10. Rect Drag Preview with exact W x H m label
    if (rectPreview) {
      const [x1, y1] = toScreen(rectPreview.a[0], rectPreview.a[1], w, h);
      const [x2, y2] = toScreen(rectPreview.b[0], rectPreview.b[1], w, h);
      const wm = Math.abs(Math.round(rectPreview.b[0] - rectPreview.a[0]));
      const hm = Math.abs(Math.round(rectPreview.b[1] - rectPreview.a[1]));
      ctx.save();
      ctx.fillStyle = 'rgba(201, 159, 87, 0.22)';
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2;
      ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      const label = `${wm}m × ${hm}m`;
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(18, 20, 24, 0.88)';
      const tw = ctx.measureText(label).width + 12;
      const cx = (x1 + x2) / 2;
      const cy = Math.min(y1, y2) - 18;
      ctx.beginPath();
      ctx.roundRect(cx - tw / 2, cy - 8, tw, 18, 5);
      ctx.fill();
      ctx.fillStyle = '#f3d896';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 1);
      ctx.restore();
    }

    // 11. Measure Line
    if (measurePts.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#38a3d1';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      measurePts.forEach((p, i) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      measurePts.forEach((p) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        ctx.fillStyle = '#38a3d1';
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    // 12. Subtle Scale Bar inside bottom-left of canvas
    const barNiceM = [25, 50, 100, 200, 250, 500, 1000];
    let chosenM = 200;
    for (const m of barNiceM) {
      if (m * k >= 64) {
        chosenM = m;
        break;
      }
    }
    const barW = Math.min(180, Math.round(chosenM * k));
    ctx.save();
    ctx.fillStyle = 'rgba(18, 16, 14, 0.72)';
    ctx.beginPath();
    ctx.roundRect(14, h - 40, barW + 96, 26, 8);
    ctx.fill();
    ctx.strokeStyle = '#e6d8bc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(24, h - 22);
    ctx.lineTo(24, h - 28);
    ctx.moveTo(24, h - 22);
    ctx.lineTo(24 + barW, h - 22);
    ctx.lineTo(24 + barW, h - 28);
    ctx.stroke();
    ctx.fillStyle = '#f2e8d4';
    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(chosenM >= 1000 ? `${chosenM / 1000} km` : `${chosenM} m`, 32 + barW, h - 26);
    ctx.restore();

    // 13. Subtle Backdrop Attribution Tag (bottom-right of canvas)
    if (plan.backdrop && plan.backdrop.visible !== false && plan.backdrop.attribution) {
      const txt = plan.backdrop.attribution;
      ctx.save();
      ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
      const tw = ctx.measureText(txt).width + 14;
      ctx.fillStyle = 'rgba(18, 16, 14, 0.68)';
      ctx.beginPath();
      ctx.roundRect(w - tw - 14, h - 34, tw, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#ddd2be';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, w - tw - 7, h - 24);
      ctx.restore();
    }

    ctx.restore();
  };

  useEffect(() => {
    renderPlan();
  });
  void backdropReadySeq;

  const commitDraftShape = () => {
    if (tool === 'line' && draftPts.length >= 2) {
      const meta = LOCAL_FEATURE_META[lineKind];
      pushSnapshot(plan);
      const created = onAddFeature({
        k: lineKind,
        n: `${meta.label} ${plan.features.length + 1}`,
        t: '',
        pts: [...draftPts],
        strokeW: lineKind === 'runway' ? 36 : lineKind === 'pier' ? 24 : lineKind === 'road' ? 16 : undefined,
        dashed: meta.dashed,
      });
      setSelectedId(created.id);
      setSelectedCoastIdx(null);
      setDraftPts([]);
      setTool('select');
    } else if (tool === 'poly' && draftPts.length >= 3) {
      const meta = LOCAL_FEATURE_META[polyKind];
      pushSnapshot(plan);
      const created = onAddFeature({
        k: polyKind,
        n: `${meta.label} ${plan.features.length + 1}`,
        t: '',
        poly: [...draftPts],
      });
      setSelectedId(created.id);
      setSelectedCoastIdx(null);
      setDraftPts([]);
      setTool('select');
    } else if (tool === 'coast' && draftPts.length >= 3) {
      applyPlanEdit((p) => ({
        ...p,
        coast: [...p.coast, [...draftPts]],
      }));
      setSelectedId(null);
      setSelectedCoastIdx(plan.coast.length);
      setDraftPts([]);
      setTool('select');
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [rawMx, rawMy] = toMetres(sx, sy, rect.width, rect.height);
    const [mx, my] = maybeSnap(rawMx, rawMy);

    if (tool === 'point') {
      const meta = LOCAL_FEATURE_META[pointKind];
      pushSnapshot(plan);
      const created = onAddFeature({
        k: pointKind,
        n: `${meta.label} ${plan.features.length + 1}`,
        t: '',
        at: [mx, my],
        w: meta.defaultW,
        h: meta.defaultH,
        ...(meta.hasArc
          ? {
              face: 0,
              spread: meta.defaultSpread ?? 90,
              range: meta.defaultRange ?? 600,
              retract: pointKind === 'battery' || pointKind === 'superbattery' ? 1 : 0,
            }
          : {}),
      });
      setSelectedId(created.id);
      setSelectedCoastIdx(null);
      return;
    }

    if (tool === 'line' || tool === 'poly' || tool === 'coast') {
      setDraftPts((prev) => [...prev, [mx, my]]);
      return;
    }

    if (tool === 'measure') {
      setMeasurePts((prev) => [...prev, [rawMx, rawMy]]);
      return;
    }

    if (tool === 'rect') {
      dragRef.current = { mode: 'rect', start: [mx, my] };
      setRectPreview({ a: [mx, my], b: [mx, my] });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // SELECT tool hit testing
    // 1. Selected feature firing-arc drag handle
    if (selectedFeat?.at && selectedFeat.range && selectedFeat.face !== undefined && showArcs) {
      const [fx, fy] = toScreen(selectedFeat.at[0], selectedFeat.at[1], rect.width, rect.height);
      const ang = (selectedFeat.face * Math.PI) / 180;
      const hx = fx + Math.cos(ang) * selectedFeat.range * camRef.current.k;
      const hy = fy + Math.sin(ang) * selectedFeat.range * camRef.current.k;
      if (Math.hypot(sx - hx, sy - hy) <= 12) {
        dragRef.current = { mode: 'featArc', id: selectedFeat.id, pushed: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    // 2. Selected feature or coastline vertices & midpoints
    if (selectedFeat && (selectedFeat.poly || selectedFeat.pts)) {
      const arr = selectedFeat.poly || selectedFeat.pts || [];
      for (let i = 0; i < arr.length; i++) {
        const [vx, vy] = toScreen(arr[i][0], arr[i][1], rect.width, rect.height);
        if (Math.hypot(sx - vx, sy - vy) <= 9) {
          if (e.altKey) {
            const minLen = selectedFeat.poly ? 3 : 2;
            if (arr.length > minLen) {
              applyPlanEdit((p) => ({
                ...p,
                features: p.features.map((f) => {
                  if (f.id !== selectedFeat.id) return f;
                  if (f.poly) return { ...f, poly: f.poly.filter((_, idx) => idx !== i) };
                  if (f.pts) return { ...f, pts: f.pts.filter((_, idx) => idx !== i) };
                  return f;
                }),
              }));
            }
            return;
          }
          dragRef.current = { mode: 'vertex', target: 'feat', idOrIdx: selectedFeat.id, vIdx: i, pushed: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
      // Midpoint insert
      const isClosed = Boolean(selectedFeat.poly);
      const segs = isClosed ? arr.length : arr.length - 1;
      for (let i = 0; i < segs; i++) {
        const a = arr[i];
        const b = arr[(i + 1) % arr.length];
        const [pmx, pmy] = toScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, rect.width, rect.height);
        if (Math.hypot(sx - pmx, sy - pmy) <= 8) {
          pushSnapshot(plan);
          onUpdatePlan(
            (p) => ({
              ...p,
              features: p.features.map((f) => {
                if (f.id !== selectedFeat.id) return f;
                if (f.poly) {
                  const next = [...f.poly];
                  next.splice(i + 1, 0, [mx, my]);
                  return { ...f, poly: next };
                }
                if (f.pts) {
                  const next = [...f.pts];
                  next.splice(i + 1, 0, [mx, my]);
                  return { ...f, pts: next };
                }
                return f;
              }),
            }),
            false
          );
          dragRef.current = { mode: 'vertex', target: 'feat', idOrIdx: selectedFeat.id, vIdx: i + 1, pushed: true };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    if (selectedCoastIdx !== null && plan.coast[selectedCoastIdx]) {
      const poly = plan.coast[selectedCoastIdx];
      for (let i = 0; i < poly.length; i++) {
        const [vx, vy] = toScreen(poly[i][0], poly[i][1], rect.width, rect.height);
        if (Math.hypot(sx - vx, sy - vy) <= 9) {
          dragRef.current = { mode: 'vertex', target: 'coast', idOrIdx: selectedCoastIdx, vIdx: i, pushed: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    // 3. Point features (topmost first)
    for (let i = plan.features.length - 1; i >= 0; i--) {
      const ft = plan.features[i];
      if (!ft.at) continue;
      const [fx, fy] = toScreen(ft.at[0], ft.at[1], rect.width, rect.height);
      const hitR = Math.max(14, (Math.max(ft.w || 0, ft.h || 0) * camRef.current.k) / 2);
      if (Math.hypot(sx - fx, sy - fy) <= hitR) {
        setSelectedId(ft.id);
        setSelectedCoastIdx(null);
        dragRef.current = { mode: 'featPoint', id: ft.id, pushed: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    // 4. Linear features
    for (let i = plan.features.length - 1; i >= 0; i--) {
      const ft = plan.features[i];
      if (!ft.pts || ft.pts.length < 2) continue;
      const tolM = Math.max(14, 12 / camRef.current.k);
      for (let j = 1; j < ft.pts.length; j++) {
        if (distToSegM(rawMx, rawMy, ft.pts[j - 1][0], ft.pts[j - 1][1], ft.pts[j][0], ft.pts[j][1]) <= tolM) {
          setSelectedId(ft.id);
          setSelectedCoastIdx(null);
          return;
        }
      }
    }

    // 5. Polygon features
    for (let i = plan.features.length - 1; i >= 0; i--) {
      const ft = plan.features[i];
      if (!ft.poly || ft.poly.length < 3) continue;
      if (pointInPolygon(rawMx, rawMy, ft.poly)) {
        setSelectedId(ft.id);
        setSelectedCoastIdx(null);
        return;
      }
    }

    // 6. Pan
    setSelectedCoastIdx(null);
    dragRef.current = {
      mode: 'pan',
      sx,
      sy,
      cx: camRef.current.x,
      cy: camRef.current.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [rawMx, rawMy] = toMetres(sx, sy, rect.width, rect.height);
    const [mx, my] = maybeSnap(rawMx, rawMy);
    pointerWorldRef.current = [mx, my];
    setCursorMetres(`${mx}m E · ${my}m S`);

    const d = dragRef.current;
    if (!d) {
      if (draftPts.length > 0) renderPlan();
      return;
    }

    if (d.mode === 'pan') {
      camRef.current.x = d.cx - (sx - d.sx) / camRef.current.k;
      camRef.current.y = d.cy - (sy - d.sy) / camRef.current.k;
      renderPlan();
    } else if (d.mode === 'rect') {
      setRectPreview({ a: d.start, b: [mx, my] });
    } else if (d.mode === 'featPoint') {
      if (!d.pushed) {
        pushSnapshot(plan);
        d.pushed = true;
      }
      onUpdatePlan(
        (p) => ({
          ...p,
          features: p.features.map((f) => (f.id === d.id ? { ...f, at: [mx, my] } : f)),
        }),
        false
      );
    } else if (d.mode === 'featArc') {
      if (!d.pushed) {
        pushSnapshot(plan);
        d.pushed = true;
      }
      const ft = plan.features.find((f) => f.id === d.id);
      if (ft?.at) {
        const dx = rawMx - ft.at[0];
        const dy = rawMy - ft.at[1];
        const face = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const range = Math.max(100, Math.min(5000, Math.round(Math.hypot(dx, dy) / 25) * 25));
        onUpdatePlan(
          (p) => ({
            ...p,
            features: p.features.map((f) =>
              f.id === d.id ? { ...f, face: Math.round(face), range } : f
            ),
          }),
          false
        );
      }
    } else if (d.mode === 'vertex') {
      if (!d.pushed) {
        pushSnapshot(plan);
        d.pushed = true;
      }
      if (d.target === 'feat') {
        onUpdatePlan(
          (p) => ({
            ...p,
            features: p.features.map((f) => {
              if (f.id !== d.idOrIdx) return f;
              if (f.poly) {
                const next = [...f.poly];
                next[d.vIdx] = [mx, my];
                return { ...f, poly: next };
              }
              if (f.pts) {
                const next = [...f.pts];
                next[d.vIdx] = [mx, my];
                return { ...f, pts: next };
              }
              return f;
            }),
          }),
          false
        );
      } else {
        onUpdatePlan(
          (p) => ({
            ...p,
            coast: p.coast.map((poly, ci) => {
              if (ci !== d.idOrIdx) return poly;
              const next = [...poly];
              next[d.vIdx] = [mx, my];
              return next;
            }),
          }),
          false
        );
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (d?.mode === 'rect' && rectPreview) {
      const wm = Math.abs(rectPreview.b[0] - rectPreview.a[0]);
      const hm = Math.abs(rectPreview.b[1] - rectPreview.a[1]);
      if (wm >= 20 && hm >= 20) {
        const meta = LOCAL_FEATURE_META[polyKind];
        pushSnapshot(plan);
        const created = onAddFeature({
          k: polyKind,
          n: `${meta.label} ${plan.features.length + 1}`,
          t: `${Math.round(wm)}m × ${Math.round(hm)}m footprint`,
          poly: rectToPoly(rectPreview.a[0], rectPreview.a[1], rectPreview.b[0], rectPreview.b[1]),
        });
        setSelectedId(created.id);
        setSelectedCoastIdx(null);
      }
      setRectPreview(null);
      setTool('select');
    }
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleDoubleClick = () => {
    if ((tool === 'line' || tool === 'poly' || tool === 'coast') && draftPts.length >= 2) {
      commitDraftShape();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    camRef.current.k = Math.max(0.05, Math.min(3.0, camRef.current.k * factor));
    setZoomPct(Math.round(camRef.current.k * 100));
    renderPlan();
  };

  const updateSelectedFeature = (patch: Partial<LocalPlanFeature>) => {
    if (!selectedFeat) return;
    onUpdatePlan(
      (p) => ({
        ...p,
        features: p.features.map((f) => (f.id === selectedFeat.id ? { ...f, ...patch } : f)),
      }),
      false
    );
  };

  const duplicateSelectedFeature = () => {
    if (!selectedFeat) return;
    const offset = Math.max(40, snapStep || 50);
    const copy: LocalPlanFeature = {
      ...JSON.parse(JSON.stringify(selectedFeat)),
      id: makeId('feat'),
      n: `${selectedFeat.n} Copy`,
      at: selectedFeat.at ? [selectedFeat.at[0] + offset, selectedFeat.at[1] + offset] : undefined,
      pts: selectedFeat.pts?.map(([x, y]) => [x + offset, y + offset] as [number, number]),
      poly: selectedFeat.poly?.map(([x, y]) => [x + offset, y + offset] as [number, number]),
    };
    applyPlanEdit((p) => ({ ...p, features: [...p.features, copy] }));
    setSelectedId(copy.id);
  };

  const reorderSelected = (dir: 'up' | 'down') => {
    if (!selectedFeat) return;
    applyPlanEdit((p) => {
      const idx = p.features.findIndex((f) => f.id === selectedFeat.id);
      if (idx === -1) return p;
      const nextIdx = dir === 'up' ? Math.min(p.features.length - 1, idx + 1) : Math.max(0, idx - 1);
      if (nextIdx === idx) return p;
      const next = [...p.features];
      const [item] = next.splice(idx, 1);
      next.splice(nextIdx, 0, item);
      return { ...p, features: next };
    });
  };

  const deleteSelectedFeature = () => {
    if (!selectedFeat) return;
    applyPlanEdit((p) => ({
      ...p,
      features: p.features.filter((f) => f.id !== selectedFeat.id),
    }));
    setSelectedId(null);
  };

  const deleteSelectedCoast = () => {
    if (selectedCoastIdx === null) return;
    applyPlanEdit((p) => ({
      ...p,
      coast: p.coast.filter((_, i) => i !== selectedCoastIdx),
    }));
    setSelectedCoastIdx(null);
  };

  const handleLoadTemplate = (tplId: LocalPlanTemplateId) => {
    const fresh = buildLocalPlanFromTemplate(tplId, plan.name.split('—')[0].trim() || plan.name, plan.id);
    applyPlanEdit(() => fresh);
    setSelectedId(fresh.features[0]?.id || null);
    setSelectedCoastIdx(null);
    setDraftPts([]);
    setTemplateMenuOpen(false);
    window.setTimeout(fitView, 40);
  };

  const parseAnchorCoords = (): [number, number] | null => {
    const la = Number(anchorLatInput);
    const lo = Number(anchorLonInput);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -85 || la > 85 || lo < -180 || lo > 180) {
      setBgStatus({ kind: 'err', text: 'Enter valid Lat (−85..85) and Lon (−180..180).' });
      return null;
    }
    return [lo, la];
  };

  const handleLoadRealBackdrop = async (style: RealTileStyle) => {
    const coords = parseAnchorCoords();
    if (!coords) return;
    const [lon, lat] = coords;
    setBgBusy(style);
    setBgStatus(null);
    try {
      const backdrop = await captureRealTileBackdrop(
        lat,
        lon,
        plan.extent[0],
        plan.extent[1],
        style
      );
      applyPlanEdit((p) => ({ ...p, anchor: [lon, lat], backdrop }));
      setBgStatus({ kind: 'ok', text: `Loaded ${style} backdrop (${plan.extent[0]}×${plan.extent[1]}m).` });
    } catch (err) {
      setBgStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to fetch map tiles.',
      });
    } finally {
      setBgBusy(null);
    }
  };

  const handleCaptureAtlasSlice = () => {
    if (!age) {
      setBgStatus({ kind: 'err', text: 'Atlas map data is not attached to this modal.' });
      return;
    }
    const coords = parseAnchorCoords();
    if (!coords) return;
    const [lon, lat] = coords;
    setBgBusy('atlas');
    setBgStatus(null);
    try {
      const backdrop = captureAtlasVectorSlice(age, lon, lat, plan.extent[0], plan.extent[1]);
      applyPlanEdit((p) => ({ ...p, anchor: [lon, lat], backdrop }));
      setBgStatus({ kind: 'ok', text: 'Captured offline slice from Atlas map.' });
    } catch (err) {
      setBgStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Atlas slice capture failed.',
      });
    } finally {
      setBgBusy(null);
    }
  };

  const handleUploadBackdrop = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBgBusy('upload');
    setBgStatus(null);
    try {
      const la = Number(anchorLatInput);
      const lo = Number(anchorLonInput);
      const backdrop = await readUploadedBackdropFile(
        file,
        Number.isFinite(la) ? la : undefined,
        Number.isFinite(lo) ? lo : undefined,
        [plan.extent[0], plan.extent[1]]
      );
      applyPlanEdit((p) => ({ ...p, backdrop }));
      setBgStatus({ kind: 'ok', text: `Loaded image "${file.name}".` });
    } catch (err) {
      setBgStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not load image.',
      });
    } finally {
      setBgBusy(null);
    }
  };

  const handleScanVectors = async () => {
    const coords = parseAnchorCoords();
    if (!coords) return;
    const [lon, lat] = coords;
    setBgBusy('scan');
    setBgStatus(null);
    try {
      const res = await fetchLocalMapFeatures(lat, lon, plan.extent[0], plan.extent[1]);
      setScanResult(res);
      if (res.elevation) {
        onUpdatePlan((p) => ({ ...p, anchor: [lon, lat], elevation: res.elevation! }), false);
      }
      const total = res.items.length;
      setBgStatus({
        kind: res.osmDegraded && total === 0 ? 'err' : 'ok',
        text: res.osmDegraded && total === 0
          ? 'OpenStreetMap vector mirror timed out. Elevation updated if available.'
          : `Found ${total} vector features${res.elevation ? ` · ${res.elevation.minM}–${res.elevation.maxM}m DEM` : ''}.`,
      });
    } catch (err) {
      setBgStatus({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Vector scan failed.',
      });
    } finally {
      setBgBusy(null);
    }
  };

  const handleImportScannedVectors = () => {
    if (!scanResult) return;
    const created = convertImportedItemsToFeatures(scanResult.items, enabledGroups);
    if (!created.length) {
      setBgStatus({ kind: 'err', text: 'Select at least one category with features to import.' });
      return;
    }
    applyPlanEdit((p) => ({
      ...p,
      anchor: [scanResult.lon, scanResult.lat],
      features: [...created, ...p.features],
    }));
    setSelectedId(created[0]?.id || null);
    setBgStatus({ kind: 'ok', text: `Imported ${created.length} editable features onto plan.` });
  };

  const toggleImportGroup = (g: ImportFeatureGroup) => {
    setEnabledGroups((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${plan.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const activeMeasM = polylineLengthM(measurePts);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 sm:p-4">
      <div className="flex h-[93vh] w-[96vw] max-w-[1460px] flex-col overflow-hidden rounded-2xl border border-[#c99f57]/35 bg-[#1b1815] shadow-2xl">
        {/* Top Studio Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#c99f57]/20 px-4 py-2.5 bg-[#171412]">
          <div className="flex items-center gap-3 min-w-0">
            <input
              value={plan.name}
              onChange={(e) => onUpdatePlan((p) => ({ ...p, name: e.target.value }), false)}
              className="w-[220px] sm:w-[270px] rounded-lg bg-transparent px-1.5 py-0.5 font-display text-base font-semibold text-[#f3ead9] hover:bg-white/5 focus:bg-[#12100e] focus:outline-none focus:ring-1 focus:ring-[#c99f57]/40 truncate"
            />
            <span className="hidden lg:inline font-mono-num text-[11px] text-[#9c8e78]">
              {plan.extent[0]}×{plan.extent[1]}m · {plan.features.length} works
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Template Switcher */}
            <div className="relative">
              <button
                ref={templatesBtnRef}
                type="button"
                aria-expanded={templateMenuOpen}
                onClick={() => {
                  const next = !templateMenuOpen;
                  if (next) {
                    setTemplateMenuPos(computeClampedMenuPos(templatesBtnRef.current, 280, 440));
                  }
                  setTemplateMenuOpen(next);
                  setBgMenuOpen(false);
                }}
                className="flex items-center gap-1 rounded-lg border border-[#c99f57]/30 bg-[#26201a] px-2.5 py-1 text-[11px] font-medium text-[#eddcb9] hover:bg-[#332b22]"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-[#c99f57]" />
                <span>Templates</span>
              </button>
            </div>

            {/* Map Backdrop & High-Detail Feature Import Studio */}
            <div className="relative">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadBackdrop}
                className="hidden"
              />
              <button
                ref={bgBtnRef}
                type="button"
                aria-expanded={bgMenuOpen}
                onClick={() => {
                  const next = !bgMenuOpen;
                  if (next) {
                    setBgMenuPos(computeClampedMenuPos(bgBtnRef.current, 340, 560));
                  }
                  setBgMenuOpen(next);
                  setTemplateMenuOpen(false);
                }}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  bgMenuOpen || plan.backdrop
                    ? 'border-[#c99f57]/60 bg-[#3a2f1d] text-[#f6e3b8]'
                    : 'border-[#c99f57]/30 bg-[#26201a] text-[#eddcb9] hover:bg-[#332b22]'
                }`}
              >
                <Globe2 className="h-3.5 w-3.5 text-[#c99f57]" />
                <span>Map / Bg</span>
              </button>
            </div>

            {/* Theme Pills */}
            <div className="hidden sm:flex items-center rounded-lg border border-[#c99f57]/20 bg-[#12100e] p-0.5">
              {(['parchment', 'blueprint', 'night'] as LocalPlanTheme[]).map((tid) => (
                <button
                  key={tid}
                  type="button"
                  onClick={() => onUpdatePlan((p) => ({ ...p, theme: tid }), false)}
                  className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    getEffectiveTheme(plan) === tid
                      ? 'bg-[#c99f57] text-[#141210]'
                      : 'text-[#b7a892] hover:text-white'
                  }`}
                >
                  {LOCAL_PLAN_THEMES[tid].label}
                </button>
              ))}
            </div>

            {/* Land / Sea BG toggle */}
            <button
              type="button"
              onClick={() =>
                applyPlanEdit((p) => ({ ...p, bgMode: getEffectiveBg(p) === 'sea' ? 'land' : 'sea' }))
              }
              title="Toggle background terrain (Land / Sea)"
              className="rounded-lg border border-[#c99f57]/25 px-2 py-1 text-[11px] font-medium text-[#d9cebc] hover:bg-[#2a241d]"
            >
              {bgMode === 'sea' ? 'Sea' : 'Land'}
            </button>

            {/* Snap selector */}
            <select
              value={snapStep}
              onChange={(e) => setSnapStep(Number(e.target.value))}
              title="Grid snapping step (metres)"
              className="rounded-lg border border-[#c99f57]/25 bg-[#12100e] px-2 py-1 text-[11px] font-mono-num text-[#e6d8be] focus:outline-none"
            >
              {SNAP_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s === 0 ? 'Snap Off' : `Snap ${s}m`}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setShowArcs((v) => !v)}
              className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                showArcs
                  ? 'border-[#c99f57]/55 bg-[#c99f57]/20 text-[#f3dfb0]'
                  : 'border-[#c99f57]/20 text-[#9c8e78]'
              }`}
            >
              Arcs
            </button>

            {/* GAUGE Base Readiness & Micro-Sim Toggle */}
            <button
              type="button"
              onClick={() => setSimHudOpen((v) => !v)}
              title="Toggle GAUGE Base Readiness & Live Micro-Simulation HUD"
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                simHudOpen
                  ? 'border-[#58b88a]/65 bg-[#1b3328] text-[#b8f0d3]'
                  : 'border-[#c99f57]/30 bg-[#241f19] text-[#ead9b7] hover:bg-[#312920]'
              }`}
            >
              <Gauge className={`h-3.5 w-3.5 ${simRunning ? 'animate-pulse text-[#68d3a0]' : 'text-[#c99f57]'}`} />
              <span>Base Sim</span>
              <span
                className={`rounded px-1 py-0.2 font-mono-num text-[10px] font-bold ${
                  readiness.grade === 'A'
                    ? 'bg-emerald-500/25 text-emerald-300'
                    : readiness.grade === 'B'
                      ? 'bg-sky-500/25 text-sky-300'
                      : readiness.grade === 'C'
                        ? 'bg-amber-500/25 text-amber-300'
                        : 'bg-rose-500/25 text-rose-300'
                }`}
              >
                {readiness.grade}
              </span>
              <span className="hidden md:inline font-mono-num text-[10px] text-[#d6c5a3]">
                {readiness.defenseMultiplier.toFixed(2)}× DEF
              </span>
            </button>

            <button
              type="button"
              onClick={handleUndo}
              disabled={!past.length}
              title="Undo (Ctrl+Z)"
              className="rounded-lg p-1.5 text-[#cfc3b0] hover:bg-white/10 disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!future.length}
              title="Redo (Ctrl+Y)"
              className="rounded-lg p-1.5 text-[#cfc3b0] hover:bg-white/10 disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              title="Export PNG Snapshot"
              className="rounded-lg p-1.5 text-[#cfc3b0] hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="ml-1 flex items-center gap-1 rounded-lg bg-[#c99f57] px-3 py-1 text-xs font-semibold text-[#15120f] hover:bg-[#d8b16a]"
            >
              <X className="h-3.5 w-3.5" />
              <span>Done</span>
            </button>
          </div>
        </div>

        {/* Workspace Split */}
        <div className="flex min-h-0 flex-1">
          {/* Left Rail: Build Tools & Palette / Works List */}
          <div className="flex w-[252px] shrink-0 flex-col border-r border-[#c99f57]/18 bg-[#151210]">
            <div className="flex border-b border-[#c99f57]/15 p-1.5 gap-1">
              <button
                type="button"
                onClick={() => setLeftTab('build')}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
                  leftTab === 'build' ? 'bg-[#c99f57] text-[#141210]' : 'text-[#b7a892] hover:bg-white/5'
                }`}
              >
                Build Studio
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('works')}
                className={`flex-1 flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
                  leftTab === 'works' ? 'bg-[#c99f57] text-[#141210]' : 'text-[#b7a892] hover:bg-white/5'
                }`}
              >
                <Layers className="h-3 w-3" />
                <span>Works ({plan.features.length})</span>
              </button>
            </div>

            {leftTab === 'build' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {/* Primary Tool Selector */}
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { id: 'select' as const, label: 'Select', key: 'V', Icon: MousePointer2 },
                    { id: 'point' as const, label: 'Place', key: 'P', Icon: MapPin },
                    { id: 'line' as const, label: 'Line', key: 'L', Icon: Spline },
                    { id: 'poly' as const, label: 'Shape', key: 'S', Icon: Pentagon },
                    { id: 'rect' as const, label: 'Rect', key: 'R', Icon: Square },
                    { id: 'coast' as const, label: 'Land', key: '', Icon: LandPlot },
                    { id: 'measure' as const, label: 'Measure', key: 'M', Icon: Ruler },
                  ].map(({ id, label, key, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setTool(id);
                        setDraftPts([]);
                      }}
                      title={key ? `${label} (${key})` : label}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2 text-[10.5px] font-medium transition-colors ${
                        tool === id
                          ? 'border-[#c99f57] bg-[#c99f57]/20 text-[#f5e1b2]'
                          : 'border-[#c99f57]/15 bg-[#1b1714] text-[#bcae98] hover:bg-[#241e19]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {/* Contextual Stamp Palette */}
                {(tool === 'point' || tool === 'select') && (
                  <div className="space-y-2">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9c8e78]">
                      Structures &amp; Works
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {POINT_KINDS.map((k) => {
                        const meta = LOCAL_FEATURE_META[k];
                        const active = tool === 'point' && pointKind === k;
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => {
                              setPointKind(k);
                              setTool('point');
                            }}
                            className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[10.5px] transition-colors ${
                              active
                                ? 'border-[#c99f57] bg-[#c99f57]/22 text-white'
                                : 'border-white/8 bg-[#1b1714] text-[#d6c9b4] hover:border-[#c99f57]/35'
                            }`}
                          >
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm"
                              style={{ backgroundColor: meta.color }}
                            />
                            <span className="truncate">{meta.label.split(' / ')[0]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {tool === 'line' && (
                  <div className="space-y-2">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9c8e78]">
                      Line Kind (click points, Enter to finish)
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      {LINE_KINDS.map((k) => {
                        const meta = LOCAL_FEATURE_META[k];
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setLineKind(k)}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] ${
                              lineKind === k
                                ? 'border-[#c99f57] bg-[#c99f57]/22 text-white'
                                : 'border-white/8 bg-[#1b1714] text-[#d6c9b4] hover:border-[#c99f57]/35'
                            }`}
                          >
                            <span className="h-2 w-4 rounded-sm" style={{ backgroundColor: meta.color }} />
                            <span>{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(tool === 'poly' || tool === 'rect') && (
                  <div className="space-y-2">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9c8e78]">
                      {tool === 'rect' ? 'Drag Rectangle Kind' : 'Polygon Area Kind'}
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      {POLY_KINDS.map((k) => {
                        const meta = LOCAL_FEATURE_META[k];
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setPolyKind(k)}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] ${
                              polyKind === k
                                ? 'border-[#c99f57] bg-[#c99f57]/22 text-white'
                                : 'border-white/8 bg-[#1b1714] text-[#d6c9b4] hover:border-[#c99f57]/35'
                            }`}
                          >
                            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: meta.color }} />
                            <span>{meta.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {tool === 'coast' && (
                  <div className="rounded-xl border border-[#c99f57]/25 bg-[#1b1714] p-2.5 text-[11px] text-[#cfc3b0] leading-relaxed">
                    Click corners to draw an island or landmass polygon. Press <strong className="text-[#f0d399]">Enter</strong> or double-click to close.
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-[#c99f57]/10">
                {plan.coast.map((_, idx) => (
                  <button
                    key={`coast-${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedId(null);
                      setSelectedCoastIdx(idx);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                      selectedCoastIdx === idx ? 'bg-[#2a241d]' : 'hover:bg-[#1e1a16]'
                    }`}
                  >
                    <span className="text-[#e8dec8] font-medium">Landmass / Island {idx + 1}</span>
                    <span className="text-[10px] text-[#9b8e7a]">Coast</span>
                  </button>
                ))}
                {[...plan.features].reverse().map((ft) => {
                  const meta = LOCAL_FEATURE_META[ft.k] || LOCAL_FEATURE_META.marker;
                  return (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(ft.id);
                        setSelectedCoastIdx(null);
                      }}
                      className={`flex w-full items-center gap-2 px-3 py-2 text-left transition-colors ${
                        ft.id === selectedId ? 'bg-[#2a241d]' : 'hover:bg-[#1e1a16]'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: ft.color || meta.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#ebe3d5] truncate">{ft.n}</div>
                        <div className="text-[10.5px] text-[#9b8e7a] truncate">
                          {meta.label}
                          {ft.range ? ` · ${ft.range}m` : ''}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {plan.features.length === 0 && plan.coast.length === 0 && (
                  <div className="p-4 text-[11px] text-[#8d806c]">
                    Empty canvas. Switch to Build Studio or load a template (FOB, Fortress, Port, Airfield).
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Center Metre-Scale Canvas */}
          <div ref={containerRef} className="relative flex-1 overflow-hidden">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onDoubleClick={handleDoubleClick}
              onWheel={handleWheel}
              className={`h-full w-full block ${
                tool === 'select' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
              }`}
            />

            {/* Floating Active Drawing / Measure Banner */}
            {(tool === 'line' || tool === 'poly' || tool === 'coast') && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] flex flex-wrap items-center justify-center gap-2.5 rounded-xl border border-[#c99f57]/40 bg-[#181512]/92 px-3.5 py-1.5 text-xs text-[#f0e6d2] shadow-xl">
                <span>
                  {tool === 'coast'
                    ? 'Drawing Landmass'
                    : `Drawing ${LOCAL_FEATURE_META[tool === 'line' ? lineKind : polyKind].label}`}
                  {' · '}
                  <strong className="font-mono-num text-[#e6c47f]">{draftPts.length} pts</strong>
                </span>
                <button
                  type="button"
                  disabled={draftPts.length < (tool === 'line' ? 2 : 3)}
                  onClick={commitDraftShape}
                  className="rounded-lg bg-[#c99f57] px-2.5 py-0.5 text-[11px] font-semibold text-[#141210] disabled:opacity-35"
                >
                  Finish
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftPts([]);
                    setTool('select');
                  }}
                  className="text-[11px] text-[#b7a892] hover:text-white"
                >
                  Cancel
                </button>
              </div>
            )}

            {tool === 'measure' && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] flex flex-wrap items-center justify-center gap-3 rounded-xl border border-[#38a3d1]/50 bg-[#142029]/92 px-3.5 py-1.5 text-xs text-[#dff2fb] shadow-xl">
                <span className="font-mono-num font-semibold">
                  {measurePts.length < 2
                    ? 'Click points to measure'
                    : activeMeasM >= 1000
                    ? `${(activeMeasM / 1000).toFixed(2)} km (${Math.round(activeMeasM)} m)`
                    : `${Math.round(activeMeasM)} m`}
                </span>
                {measurePts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMeasurePts([])}
                    className="text-[11px] text-[#8fd3f0] hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* GAUGE-Inspired Floating Live Base Readiness & Micro-Sim HUD */}
            {simHudOpen && (
              <div className="absolute bottom-14 right-3 z-30 w-[328px] max-w-[calc(100%-24px)] max-h-[calc(100%-74px)] overflow-y-auto rounded-2xl border border-[#c99f57]/40 bg-[#151210]/95 p-3.5 text-xs text-[#ebe3d5] shadow-2xl backdrop-blur-md space-y-3">
                {/* HUD Header */}
                <div className="flex items-center justify-between gap-2 border-b border-[#c99f57]/20 pb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Activity className={`h-4 w-4 shrink-0 ${simRunning ? 'text-[#68d3a0]' : 'text-[#c99f57]'}`} />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-[#f3ead9] truncate">
                        Base Readiness &amp; Micro-Sim
                      </div>
                      <div className="font-mono-num text-[10px] text-[#9e907a]">
                        Score {readiness.defenseScore}/100 · {readiness.featureCount} works
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono-num text-[11px] font-bold ${
                        readiness.grade === 'A'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                          : readiness.grade === 'B'
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-400/35'
                            : readiness.grade === 'C'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-400/35'
                      }`}
                    >
                      Grade {readiness.grade}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSimHudOpen(false)}
                      title="Collapse Base Sim HUD"
                      className="rounded-md p-1 text-[#9e907a] hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live 5-Tick Simulation Controls & Telemetry */}
                <div className="rounded-xl border border-[#c99f57]/20 bg-[#1d1915] p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSimRunning((r) => !r)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          simRunning
                            ? 'bg-[#c99f57] text-[#15120f]'
                            : 'bg-[#2f6e5b] text-white hover:bg-[#38806a]'
                        }`}
                      >
                        {simRunning ? (
                          <>
                            <Pause className="h-3 w-3" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" />
                            <span>Run 5Hz</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSimTick((t) => t + 1)}
                        title="Step +1 Tick"
                        className="rounded-lg border border-[#c99f57]/25 p-1 text-[#d9cebc] hover:bg-white/10"
                      >
                        <SkipForward className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSimRunning(false);
                          setSimTick(0);
                        }}
                        title="Reset Tick"
                        className="rounded-lg border border-[#c99f57]/25 p-1 text-[#d9cebc] hover:bg-white/10"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-num text-[10px] text-[#9e907a]">
                        T+{microTick.tick}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold tracking-wide ${
                          microTick.status === 'NOMINAL'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                            : microTick.status === 'STRAINED'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                        }`}
                      >
                        {microTick.status}
                      </span>
                    </div>
                  </div>

                  {/* 5-Metric Telemetry Grid */}
                  <div className="grid grid-cols-3 gap-1.5 font-mono-num text-[10px]">
                    <div className="rounded-lg bg-[#12100e] px-2 py-1.5">
                      <div className="text-[9px] uppercase text-[#958772]">Fuel Flow</div>
                      <div className="mt-0.5 text-[11.5px] font-semibold text-[#f0d399]">
                        {microTick.fuelFlowPerHr} <span className="text-[9px] opacity-70">/hr</span>
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#12100e] px-2 py-1.5">
                      <div className="text-[9px] uppercase text-[#958772]">Ammo Ready</div>
                      <div
                        className={`mt-0.5 text-[11.5px] font-semibold ${
                          microTick.ammoReadinessPct >= 80
                            ? 'text-emerald-300'
                            : microTick.ammoReadinessPct >= 60
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }`}
                      >
                        {microTick.ammoReadinessPct}%
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#12100e] px-2 py-1.5">
                      <div className="text-[9px] uppercase text-[#958772]">Power Load</div>
                      <div
                        className={`mt-0.5 text-[11.5px] font-semibold ${
                          microTick.powerLoadPct > 105
                            ? 'text-rose-300'
                            : microTick.powerLoadPct > 85
                              ? 'text-amber-300'
                              : 'text-sky-300'
                        }`}
                      >
                        {microTick.powerLoadPct}%
                      </div>
                    </div>
                    <div className="col-span-2 flex items-center justify-between rounded-lg bg-[#12100e] px-2 py-1.5">
                      <div>
                        <div className="text-[9px] uppercase text-[#958772]">Radar Sweep</div>
                        <div className="mt-0.5 text-[11.5px] font-semibold text-[#8ed8c0]">
                          {microTick.radarSweepDeg}°
                        </div>
                      </div>
                      <svg viewBox="0 0 28 28" className="h-6 w-6 shrink-0">
                        <circle cx="14" cy="14" r="11" fill="none" stroke="rgba(142,216,192,0.28)" strokeWidth="1.2" />
                        <circle cx="14" cy="14" r="6" fill="none" stroke="rgba(142,216,192,0.18)" strokeWidth="1" />
                        <line
                          x1="14"
                          y1="14"
                          x2={14 + Math.cos((microTick.radarSweepDeg * Math.PI) / 180) * 11}
                          y2={14 + Math.sin((microTick.radarSweepDeg * Math.PI) / 180) * 11}
                          stroke="#68d3a0"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                        <circle cx="14" cy="14" r="2" fill="#68d3a0" />
                      </svg>
                    </div>
                    <div className="rounded-lg bg-[#12100e] px-2 py-1.5">
                      <div className="text-[9px] uppercase text-[#958772]">Conduits</div>
                      <div className="mt-0.5 text-[11.5px] font-semibold text-[#e6d8be]">
                        {microTick.activeConduits}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Theater Impact Readout (Strategic Map & Scenario Wargame Bridge) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#c99f57]">
                    <span>Theater &amp; Wargame Impact</span>
                    <span className="font-mono-num text-[#9e907a]">
                      Net Log {readiness.powerBalance >= 0 ? '+' : ''}
                      {readiness.powerBalance}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="rounded-lg border border-[#c99f57]/18 bg-[#1d1915] p-2">
                      <div className="flex items-center gap-1 text-[10px] text-[#a69a87]">
                        <Shield className="h-3 w-3 text-[#c99f57]" />
                        <span>Combat Defense</span>
                      </div>
                      <div className="mt-0.5 font-mono-num text-xs font-bold text-[#f3dfb0]">
                        +{Math.round((readiness.defenseMultiplier - 1) * 100)}%{' '}
                        <span className="text-[10px] font-normal text-[#a69a87]">
                          ({readiness.defenseMultiplier.toFixed(2)}×)
                        </span>
                      </div>
                      <div className="text-[9.5px] text-[#8d7f6c]">Applied to defending units</div>
                    </div>

                    <div className="rounded-lg border border-[#c99f57]/18 bg-[#1d1915] p-2">
                      <div className="flex items-center gap-1 text-[10px] text-[#a69a87]">
                        <Truck className="h-3 w-3 text-[#68d3a0]" />
                        <span>Supply &amp; Reach</span>
                      </div>
                      <div className="mt-0.5 font-mono-num text-xs font-bold text-[#b8f0d3]">
                        +{readiness.supplyRadiusBonusKm} km
                      </div>
                      <div className="text-[9.5px] text-[#8d7f6c]">
                        Cap {readiness.supplyCapacity}/100
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#c99f57]/18 bg-[#1d1915] p-2">
                      <div className="flex items-center gap-1 text-[10px] text-[#a69a87]">
                        <Radio className="h-3 w-3 text-[#7cd1ff]" />
                        <span>Radar / Recon</span>
                      </div>
                      <div className="mt-0.5 font-mono-num text-xs font-bold text-[#a8e2ff]">
                        {readiness.reconRadiusKm} km
                      </div>
                      <div className="text-[9.5px] text-[#8d7f6c]">Theater spotting radius</div>
                    </div>

                    <div className="rounded-lg border border-[#c99f57]/18 bg-[#1d1915] p-2">
                      <div className="flex items-center gap-1 text-[10px] text-[#a69a87]">
                        <Users className="h-3 w-3 text-[#e0b86b]" />
                        <span>Arcs &amp; Garrison</span>
                      </div>
                      <div className="mt-0.5 font-mono-num text-xs font-bold text-[#f2e8d4]">
                        {readiness.firingArcCoveragePct}%{' '}
                        <span className="text-[10px] font-normal text-[#a69a87]">360°</span>
                      </div>
                      <div className="text-[9.5px] text-[#8d7f6c]">
                        {readiness.garrisonCapacity.toLocaleString()} troop capacity
                      </div>
                    </div>
                  </div>
                </div>

                {/* Engineering Bottlenecks */}
                <div className="space-y-1.5 border-t border-[#c99f57]/18 pt-2">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#c99f57]">
                    <span className="flex items-center gap-1">
                      <Zap className="h-3 w-3" />
                      Engineering Bottlenecks
                    </span>
                    <span className="font-mono-num text-[#9e907a]">
                      {readiness.bottlenecks.length}
                    </span>
                  </div>

                  {readiness.bottlenecks.length === 0 ? (
                    <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/25 bg-emerald-950/35 px-2.5 py-2 text-[10.5px] text-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                      <span>All command, ordnance, fuel &amp; arc checks nominal.</span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {readiness.bottlenecks.map((tip, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => jumpToBottleneckFix(tip)}
                          title="Click to select recommended structure tool"
                          className="flex w-full items-start gap-1.5 rounded-lg border border-amber-400/25 bg-amber-950/30 px-2 py-1.5 text-left text-[10.5px] leading-snug text-amber-100 hover:bg-amber-900/40 transition-colors"
                        >
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
                          <span className="flex-1">{tip}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Cursor + Zoom Readout */}
            <div className="absolute bottom-3 right-3 max-w-[calc(100%-24px)] flex items-center gap-1 rounded-xl border border-[#c99f57]/30 bg-[#181512]/90 px-1.5 py-1">
              {cursorMetres && (
                <span className="px-2 font-mono-num text-[10.5px] text-[#d9cebc] hidden sm:inline">
                  {cursorMetres}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  camRef.current.k = Math.min(3.0, camRef.current.k * 1.25);
                  setZoomPct(Math.round(camRef.current.k * 100));
                  renderPlan();
                }}
                className="rounded-lg p-1.5 text-[#cfc3b0] hover:bg-white/10"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono-num text-[10px] text-[#c99f57] w-9 text-center">
                {zoomPct}%
              </span>
              <button
                type="button"
                onClick={() => {
                  camRef.current.k = Math.max(0.05, camRef.current.k / 1.25);
                  setZoomPct(Math.round(camRef.current.k * 100));
                  renderPlan();
                }}
                className="rounded-lg p-1.5 text-[#cfc3b0] hover:bg-white/10"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  fitView();
                  renderPlan();
                }}
                title="Fit Plan"
                className="rounded-lg p-1.5 text-[#cfc3b0] hover:bg-white/10"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Right Feature / Plan Inspector */}
          <div className="flex w-[276px] shrink-0 flex-col border-l border-[#c99f57]/18 bg-[#181512] p-3.5 overflow-y-auto text-xs">
            {selectedFeat ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#c99f57]">
                    {LOCAL_FEATURE_META[selectedFeat.k]?.label || selectedFeat.k}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => reorderSelected('up')}
                      title="Bring Forward"
                      className="rounded p-1 text-[#b7a892] hover:bg-white/10"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => reorderSelected('down')}
                      title="Send Backward"
                      className="rounded p-1 text-[#b7a892] hover:bg-white/10"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={duplicateSelectedFeature}
                      title="Duplicate (Ctrl+D)"
                      className="rounded p-1 text-[#b7a892] hover:bg-white/10"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10.5px] text-[#a69a87] mb-1">Label</label>
                  <input
                    className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2.5 py-1.5 text-xs text-[#ebe3d5] focus:outline-none focus:border-[#c99f57]"
                    value={selectedFeat.n}
                    onChange={(e) => updateSelectedFeature({ n: e.target.value })}
                  />
                </div>

                {/* Color Override */}
                <div>
                  <div className="flex items-center justify-between text-[10.5px] text-[#a69a87] mb-1">
                    <span>Color</span>
                    {selectedFeat.color && (
                      <button
                        type="button"
                        onClick={() => updateSelectedFeature({ color: undefined })}
                        className="text-[10px] text-[#c99f57] hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw}
                        type="button"
                        onClick={() => updateSelectedFeature({ color: sw })}
                        className={`h-5 w-5 rounded-md border transition-transform ${
                          selectedFeat.color === sw
                            ? 'scale-110 border-white ring-1 ring-[#c99f57]'
                            : 'border-white/20 opacity-85 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: sw }}
                      />
                    ))}
                  </div>
                </div>

                {/* Footprint Size & Rotation (for point structures) */}
                {selectedFeat.at && (
                  <div className="space-y-2 border-t border-[#c99f57]/15 pt-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] text-[#a69a87] mb-1">Width (m)</label>
                        <input
                          type="number"
                          min={10}
                          max={800}
                          step={5}
                          value={selectedFeat.w ?? LOCAL_FEATURE_META[selectedFeat.k]?.defaultW ?? 40}
                          onChange={(e) => updateSelectedFeature({ w: Math.max(10, Number(e.target.value) || 40) })}
                          className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2 py-1 font-mono-num text-xs text-[#ebe3d5]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-[#a69a87] mb-1">Length (m)</label>
                        <input
                          type="number"
                          min={10}
                          max={800}
                          step={5}
                          value={selectedFeat.h ?? LOCAL_FEATURE_META[selectedFeat.k]?.defaultH ?? 30}
                          onChange={(e) => updateSelectedFeature({ h: Math.max(10, Number(e.target.value) || 30) })}
                          className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2 py-1 font-mono-num text-xs text-[#ebe3d5]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[10.5px] text-[#a69a87] mb-1">
                        <span>Rotation</span>
                        <span className="font-mono-num text-[#ddb874]">{selectedFeat.rot ?? 0}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={5}
                        value={selectedFeat.rot ?? 0}
                        onChange={(e) => updateSelectedFeature({ rot: Number(e.target.value) })}
                        className="w-full brass-slider"
                      />
                    </div>
                  </div>
                )}

                {/* Firing / Sensor Arc Controls */}
                {selectedFeat.at && (LOCAL_FEATURE_META[selectedFeat.k]?.hasArc || selectedFeat.range) && (
                  <div className="space-y-2.5 border-t border-[#c99f57]/15 pt-2.5">
                    <div>
                      <div className="flex justify-between text-[10.5px] text-[#a69a87] mb-1">
                        <span>Bearing / Aim</span>
                        <span className="font-mono-num text-[#ddb874]">{selectedFeat.face ?? 0}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        value={selectedFeat.face ?? 0}
                        onChange={(e) => updateSelectedFeature({ face: Number(e.target.value) })}
                        className="w-full brass-slider"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-[#a69a87] mb-1">
                        <span>Arc Spread</span>
                        <span className="font-mono-num text-[#ddb874]">{selectedFeat.spread ?? 90}°</span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={360}
                        value={selectedFeat.spread ?? 90}
                        onChange={(e) => updateSelectedFeature({ spread: Number(e.target.value) })}
                        className="w-full brass-slider"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-[#a69a87] mb-1">
                        <span>Range (m)</span>
                        <span className="font-mono-num text-[#ddb874]">{selectedFeat.range ?? 600} m</span>
                      </div>
                      <input
                        type="range"
                        min={100}
                        max={5000}
                        step={25}
                        value={selectedFeat.range ?? 600}
                        onChange={(e) => updateSelectedFeature({ range: Number(e.target.value) })}
                        className="w-full brass-slider"
                      />
                    </div>
                  </div>
                )}

                {/* Linear Controls */}
                {selectedFeat.pts && (
                  <div className="space-y-2 border-t border-[#c99f57]/15 pt-2.5">
                    <div className="font-mono-num text-[11px] text-[#ddb874]">
                      Length: {Math.round(polylineLengthM(selectedFeat.pts))} m ({selectedFeat.pts.length} pts)
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-[#a69a87] mb-1">
                        <span>Thickness (m)</span>
                        <span className="font-mono-num text-[#ddb874]">{selectedFeat.strokeW ?? 12} m</span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={80}
                        step={2}
                        value={selectedFeat.strokeW ?? 12}
                        onChange={(e) => updateSelectedFeature({ strokeW: Number(e.target.value) })}
                        className="w-full brass-slider"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-[#cfc3b0] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedFeat.dashed ?? LOCAL_FEATURE_META[selectedFeat.k]?.dashed)}
                        onChange={(e) => updateSelectedFeature({ dashed: e.target.checked })}
                        className="accent-[#c99f57]"
                      />
                      Dashed stroke
                    </label>
                    <p className="text-[10px] text-[#8e816c]">
                      Drag white dots to reshape · click mid-dots to add · Alt+click to delete vertex
                    </p>
                  </div>
                )}

                {/* Polygon Area Readout */}
                {selectedFeat.poly && (
                  <div className="space-y-1.5 border-t border-[#c99f57]/15 pt-2.5">
                    <div className="font-mono-num text-[11px] text-[#ddb874]">
                      Area: {Math.round(computePolyAreaM2(selectedFeat.poly)).toLocaleString()} m² (
                      {(computePolyAreaM2(selectedFeat.poly) / 10000).toFixed(2)} ha)
                    </div>
                    <p className="text-[10px] text-[#8e816c]">
                      Drag white dots to reshape · click mid-dots to add · Alt+click to delete vertex
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-[10.5px] text-[#a69a87] mb-1">Notes</label>
                  <textarea
                    rows={4}
                    className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2.5 py-1.5 text-xs text-[#ebe3d5] focus:outline-none focus:border-[#c99f57]"
                    value={selectedFeat.t || ''}
                    onChange={(e) => updateSelectedFeature({ t: e.target.value })}
                  />
                </div>

                {selectedFeat.at && (
                  <div className="font-mono-num text-[10.5px] text-[#8d806c]">
                    Pos: {selectedFeat.at[0]}m E · {selectedFeat.at[1]}m S
                  </div>
                )}

                <button
                  type="button"
                  onClick={deleteSelectedFeature}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#a83e32]/50 bg-[#a83e32]/15 py-1.5 text-xs font-medium text-[#ef9c91] hover:bg-[#a83e32]/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Work
                </button>
              </div>
            ) : selectedCoastIdx !== null ? (
              <div className="space-y-3">
                <div className="text-[11px] font-semibold text-[#c99f57]">
                  Landmass / Island {selectedCoastIdx + 1}
                </div>
                <p className="text-[11px] text-[#9e907a] leading-relaxed">
                  Drag any white corner knob on the canvas to reshape this shoreline or island.
                </p>
                <button
                  type="button"
                  onClick={deleteSelectedCoast}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#a83e32]/50 bg-[#a83e32]/15 py-1.5 text-xs font-medium text-[#ef9c91] hover:bg-[#a83e32]/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Landmass
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-[11px] font-semibold text-[#c99f57]">Plan Settings</div>
                <div>
                  <label className="block text-[10.5px] text-[#a69a87] mb-1">Subtitle</label>
                  <input
                    className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
                    value={plan.sub}
                    onChange={(e) => onUpdatePlan((p) => ({ ...p, sub: e.target.value }), false)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] text-[#a69a87] mb-1">Width (m)</label>
                    <input
                      type="number"
                      min={400}
                      max={12000}
                      step={100}
                      value={plan.extent[0]}
                      onChange={(e) =>
                        onUpdatePlan(
                          (p) => ({ ...p, extent: [Math.max(400, Number(e.target.value) || 1200), p.extent[1]] }),
                          false
                        )
                      }
                      className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2 py-1 font-mono-num text-xs text-[#ebe3d5]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[#a69a87] mb-1">Height (m)</label>
                    <input
                      type="number"
                      min={400}
                      max={10000}
                      step={100}
                      value={plan.extent[1]}
                      onChange={(e) =>
                        onUpdatePlan(
                          (p) => ({ ...p, extent: [p.extent[0], Math.max(400, Number(e.target.value) || 900)] }),
                          false
                        )
                      }
                      className="w-full rounded-lg border border-[#c99f57]/20 bg-[#12100e] px-2 py-1 font-mono-num text-xs text-[#ebe3d5]"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTool('coast');
                    setDraftPts([]);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#c99f57]/30 bg-[#241e18] py-1.5 text-[11px] font-medium text-[#eedcb6] hover:bg-[#312920]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Draw Landmass / Island
                </button>
                <div className="border-t border-[#c99f57]/15 pt-2.5 text-[10.5px] leading-relaxed text-[#958772] space-y-1">
                  <div className="font-semibold text-[#c99f57]">Quick Controls</div>
                  <div>• <span className="font-mono-num text-[#e6d8be]">V/P/L/S/R/M</span> switch tools</div>
                  <div>• <span className="font-mono-num text-[#e6d8be]">Ctrl+D</span> duplicate selected</div>
                  <div>• <span className="font-mono-num text-[#e6d8be]">Ctrl+Z/Y</span> undo / redo</div>
                  <div>• Drag gold dot on firing arc to aim &amp; resize range</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Viewport-Clamped Fixed Popover: Templates */}
      {templateMenuOpen && templateMenuPos && (
        <div
          ref={templatesMenuRef}
          style={{
            top: templateMenuPos.top,
            left: templateMenuPos.left,
            width: templateMenuPos.width,
            maxHeight: templateMenuPos.maxHeight,
          }}
          className="fixed z-[70] overflow-y-auto rounded-xl border border-[#c99f57]/30 bg-[#181512] p-1.5 shadow-2xl space-y-0.5"
        >
          {TEMPLATE_IDS.map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() => handleLoadTemplate(tid)}
              className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-[#2a231c]"
            >
              <span className="text-xs font-semibold text-[#f2e8d4]">
                {LOCAL_TEMPLATE_META[tid].label}
              </span>
              <span className="text-[10.5px] text-[#9e907a]">
                {LOCAL_TEMPLATE_META[tid].subtitle}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Viewport-Clamped Fixed Popover: Map Backdrop & High-Detail Feature Import */}
      {bgMenuOpen && bgMenuPos && (
        <div
          ref={bgMenuRef}
          style={{
            top: bgMenuPos.top,
            left: bgMenuPos.left,
            width: bgMenuPos.width,
            maxHeight: bgMenuPos.maxHeight,
          }}
          className="fixed z-[70] overflow-y-auto rounded-xl border border-[#c99f57]/35 bg-[#181512] p-3 shadow-2xl space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#f2e8d4]">Map Backdrop &amp; Import</span>
            <button
              type="button"
              onClick={() => setBgMenuOpen(false)}
              className="rounded p-0.5 text-[#9c8e78] hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Coordinate Anchor */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] text-[#b4a68f]">
              <span>Site Coordinates ({plan.extent[0]}×{plan.extent[1]}m)</span>
              {originNode && (
                <button
                  type="button"
                  onClick={() => {
                    setAnchorLatInput(originNode.lat.toFixed(5));
                    setAnchorLonInput(originNode.lon.toFixed(5));
                  }}
                  className="text-[#c99f57] hover:underline"
                >
                  Use {originNode.name}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-[#8d7f6c]">
                Lat
                <input
                  value={anchorLatInput}
                  onChange={(e) => setAnchorLatInput(e.target.value)}
                  className="rounded-md border border-[#c99f57]/25 bg-[#12100e] px-2 py-1 font-mono-num text-[11px] text-[#f2e8d4] focus:border-[#c99f57] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-[#8d7f6c]">
                Lon
                <input
                  value={anchorLonInput}
                  onChange={(e) => setAnchorLonInput(e.target.value)}
                  className="rounded-md border border-[#c99f57]/25 bg-[#12100e] px-2 py-1 font-mono-num text-[11px] text-[#f2e8d4] focus:border-[#c99f57] focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Raster Backdrop Sources */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[#b4a68f]">Load Background Layer</div>
            <div className="grid grid-cols-3 gap-1">
              {(['satellite', 'topo', 'osm'] as RealTileStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  disabled={Boolean(bgBusy)}
                  onClick={() => void handleLoadRealBackdrop(st)}
                  className="flex items-center justify-center gap-1 rounded-md border border-[#c99f57]/25 bg-[#241e18] px-1.5 py-1.5 text-[10.5px] font-medium text-[#f0e4cd] hover:bg-[#31281f] disabled:opacity-50"
                >
                  {bgBusy === st ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  <span className="capitalize">{st === 'osm' ? 'Streets' : st}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={Boolean(bgBusy) || !age}
                onClick={handleCaptureAtlasSlice}
                className="flex items-center justify-center gap-1.5 rounded-md border border-[#c99f57]/25 bg-[#241e18] px-2 py-1.5 text-[10.5px] font-medium text-[#e5d6bb] hover:bg-[#31281f] disabled:opacity-45"
              >
                <MapIcon className="h-3 w-3 text-[#c99f57]" />
                <span>Atlas Slice</span>
              </button>
              <button
                type="button"
                disabled={Boolean(bgBusy)}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 rounded-md border border-[#c99f57]/25 bg-[#241e18] px-2 py-1.5 text-[10.5px] font-medium text-[#e5d6bb] hover:bg-[#31281f] disabled:opacity-45"
              >
                <ImagePlus className="h-3 w-3 text-[#c99f57]" />
                <span>Upload Image</span>
              </button>
            </div>
          </div>

          {/* Active Backdrop Controls */}
          {plan.backdrop && (
            <div className="rounded-lg border border-[#c99f57]/20 bg-[#12100e] p-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[10.5px] font-medium text-[#e4d5ba]">
                  {plan.backdrop.attribution || plan.backdrop.source}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePlan(
                        (p) =>
                          p.backdrop
                            ? {
                                ...p,
                                backdrop: {
                                  ...p.backdrop,
                                  visible: p.backdrop.visible === false ? true : false,
                                },
                              }
                            : p,
                        false
                      )
                    }
                    title="Toggle backdrop visibility"
                    className="rounded p-1 text-[#d4c4a8] hover:bg-white/10"
                  >
                    {plan.backdrop.visible === false ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyPlanEdit((p) => {
                        const next = { ...p };
                        delete next.backdrop;
                        return next;
                      })
                    }
                    title="Remove backdrop"
                    className="rounded p-1 text-[#d08373] hover:bg-red-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-[10px] text-[#9e907a]">
                <span>Opacity</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={plan.backdrop.opacity ?? 0.85}
                  onChange={(e) =>
                    onUpdatePlan(
                      (p) =>
                        p.backdrop
                          ? { ...p, backdrop: { ...p.backdrop, opacity: Number(e.target.value) } }
                          : p,
                      false
                    )
                  }
                  className="flex-1 accent-[#c99f57]"
                />
                <span className="font-mono-num w-8 text-right text-[#e5d5b6]">
                  {Math.round((plan.backdrop.opacity ?? 0.85) * 100)}%
                </span>
              </label>
            </div>
          )}

          {/* Elevation Toggle */}
          {plan.elevation && (
            <button
              type="button"
              onClick={() =>
                onUpdatePlan(
                  (p) =>
                    p.elevation
                      ? {
                          ...p,
                          elevation: {
                            ...p.elevation,
                            visible: p.elevation.visible === false ? true : false,
                          },
                        }
                      : p,
                  false
                )
              }
              className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[10.5px] font-medium ${
                plan.elevation.visible !== false
                  ? 'border-[#c99f57]/45 bg-[#2a2319] text-[#f2dfb4]'
                  : 'border-[#c99f57]/20 bg-[#12100e] text-[#9d8f7a]'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Mountain className="h-3.5 w-3.5 text-[#c99f57]" />
                DEM Spot Heights ({plan.elevation.minM}–{plan.elevation.maxM}m)
              </span>
              <span>{plan.elevation.visible !== false ? 'On' : 'Off'}</span>
            </button>
          )}

          {/* Higher-Detail Vector Import (OSM Overpass + DEM) */}
          <div className="border-t border-[#c99f57]/20 pt-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold text-[#e6d6ba]">
                Import Real Vectors (OSM)
              </span>
              <button
                type="button"
                disabled={Boolean(bgBusy)}
                onClick={() => void handleScanVectors()}
                className="flex items-center gap-1 rounded-md bg-[#c99f57] px-2 py-1 text-[10.5px] font-semibold text-[#171411] hover:bg-[#d8af67] disabled:opacity-50"
              >
                {bgBusy === 'scan' && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{scanResult ? 'Rescan' : 'Scan Area'}</span>
              </button>
            </div>
            <p className="text-[10px] text-[#958772] leading-snug">
              Pulls roads, rail, rivers, forests, piers, runways, forts &amp; major buildings as editable features + 5×5 elevation grid.
            </p>
            {scanResult && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1">
                  {IMPORT_GROUP_META.map((gm) => {
                    const count = scanResult.counts[gm.id] || 0;
                    const active = enabledGroups.has(gm.id);
                    return (
                      <button
                        key={gm.id}
                        type="button"
                        onClick={() => toggleImportGroup(gm.id)}
                        title={gm.hint}
                        className={`flex items-center justify-between rounded-md border px-2 py-1 text-[10px] font-medium transition-colors ${
                          active
                            ? 'border-[#c99f57]/60 bg-[#322819] text-[#f3dfb0]'
                            : 'border-[#c99f57]/15 bg-[#12100e] text-[#8d7f6c]'
                        }`}
                      >
                        <span className="truncate">{gm.label}</span>
                        <span className="font-mono-num ml-1">{count}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleImportScannedVectors}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#2f6e5b] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#38806a]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Import Selected Features</span>
                </button>
              </div>
            )}
          </div>

          {bgStatus && (
            <div
              className={`rounded-md px-2 py-1.5 text-[10.5px] leading-snug ${
                bgStatus.kind === 'err'
                  ? 'bg-red-950/50 text-red-200 border border-red-400/30'
                  : 'bg-emerald-950/50 text-emerald-200 border border-emerald-400/30'
              }`}
            >
              {bgStatus.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
