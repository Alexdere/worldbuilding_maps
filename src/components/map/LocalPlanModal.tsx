import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, MousePointer2, PlusCircle, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { LocalFeatureKind, LocalPlan, LocalPlanFeature } from '../../types/world';

interface LocalPlanModalProps {
  plan: LocalPlan;
  onClose: () => void;
  onUpdatePlan: (updater: (p: LocalPlan) => LocalPlan, recordHistory?: boolean) => void;
  onAddFeature: (feat: Omit<LocalPlanFeature, 'id'>) => LocalPlanFeature;
}

const FEATURE_META: Record<LocalFeatureKind, { label: string; color: string }> = {
  islandfort: { label: 'Island Fort', color: '#70604b' },
  battery: { label: 'Casemate Battery', color: '#9c3d2d' },
  superbattery: { label: 'Inland Super-Battery', color: '#6b2920' },
  subgallery: { label: 'Submarine Gallery', color: '#2b5875' },
  seaplanecave: { label: 'Seaplane Cave', color: '#396f85' },
  magazine: { label: 'Magazine / Vault', color: '#7a5e2d' },
  anchor: { label: 'Anchorage / Berth', color: '#34617a' },
  boom: { label: 'Harbour Boom', color: '#5c4b37' },
  tunnel: { label: 'Tunnel / Gallery', color: '#473c2e' },
  marker: { label: 'Custom Work', color: '#8a6d3b' },
};

const PLACEABLE_KINDS: LocalFeatureKind[] = [
  'battery',
  'superbattery',
  'magazine',
  'subgallery',
  'seaplanecave',
  'anchor',
  'marker',
];

function centroid(poly: [number, number][]): [number, number] {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [x / poly.length, y / poly.length];
}

export const LocalPlanModal: React.FC<LocalPlanModalProps> = ({
  plan,
  onClose,
  onUpdatePlan,
  onAddFeature,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [selectedId, setSelectedId] = useState<string | null>(plan.features[0]?.id || null);
  const [mode, setMode] = useState<'select' | 'place'>('select');
  const [placeKind, setPlaceKind] = useState<LocalFeatureKind>('battery');
  const [showArcs, setShowArcs] = useState(true);
  const [cursorMetres, setCursorMetres] = useState('');

  const camRef = useRef({
    x: plan.extent[0] / 2,
    y: plan.extent[1] / 2,
    k: 0.17,
  });
  const dragRef = useRef<
    | { mode: 'pan'; sx: number; sy: number; cx: number; cy: number }
    | { mode: 'feat'; id: string }
    | null
  >(null);

  const selectedFeat = plan.features.find((f) => f.id === selectedId) || null;

  // Auto-fit on open
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const fitK = Math.min((el.clientWidth - 40) / plan.extent[0], (el.clientHeight - 40) / plan.extent[1]);
    camRef.current = { x: plan.extent[0] / 2, y: plan.extent[1] / 2, k: Math.max(0.08, fitK) };
  }, [plan.id, plan.extent]);

  const toScreen = (mx: number, my: number, w: number, h: number) => {
    const c = camRef.current;
    return [(mx - c.x) * c.k + w / 2, (my - c.y) * c.k + h / 2] as [number, number];
  };

  const toMetres = (sx: number, sy: number, w: number, h: number) => {
    const c = camRef.current;
    return [c.x + (sx - w / 2) / c.k, c.y + (sy - h / 2) / c.k] as [number, number];
  };

  // Draw metre-scale tactical fortress plan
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
    ctx.save();
    ctx.scale(dpr, dpr);

    // Sea background
    ctx.fillStyle = '#8fa6b5';
    ctx.fillRect(0, 0, w, h);

    // 500m tactical grid
    const gridStep = 500;
    ctx.strokeStyle = 'rgba(30, 44, 54, 0.14)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = 0; x <= plan.extent[0]; x += gridStep) {
      const [sx] = toScreen(x, 0, w, h);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (let y = 0; y <= plan.extent[1]; y += gridStep) {
      const [, sy] = toScreen(0, y, w, h);
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // Coastline landmasses
    for (const poly of plan.coast) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      poly.forEach((p, idx) => {
        const [sx, sy] = toScreen(p[0], p[1], w, h);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.fillStyle = '#e5dac3';
      ctx.fill();
      ctx.strokeStyle = '#6b5e4a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Firing arcs first (under works so icons stay sharp)
    if (showArcs) {
      for (const ft of plan.features) {
        if (!ft.at || !ft.range || ft.face === undefined || ft.spread === undefined) continue;
        const [sx, sy] = toScreen(ft.at[0], ft.at[1], w, h);
        const rPx = ft.range * camRef.current.k;
        const a0 = ((ft.face - ft.spread / 2) * Math.PI) / 180;
        const a1 = ((ft.face + ft.spread / 2) * Math.PI) / 180;
        const isSel = ft.id === selectedId;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.arc(sx, sy, rPx, a0, a1);
        ctx.closePath();
        ctx.fillStyle =
          ft.k === 'superbattery'
            ? isSel
              ? 'rgba(148, 42, 30, 0.25)'
              : 'rgba(130, 42, 30, 0.11)'
            : isSel
              ? 'rgba(186, 86, 48, 0.25)'
              : 'rgba(166, 72, 42, 0.12)';
        ctx.fill();
        ctx.strokeStyle = isSel ? '#c99f57' : 'rgba(148, 52, 34, 0.55)';
        ctx.lineWidth = isSel ? 1.8 : 1;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Features
    for (const ft of plan.features) {
      const isSel = ft.id === selectedId;
      const meta = FEATURE_META[ft.k] || FEATURE_META.marker;

      // Polygon work (islandfort)
      if (ft.poly && ft.poly.length >= 3) {
        ctx.beginPath();
        ft.poly.forEach((p, idx) => {
          const [sx, sy] = toScreen(p[0], p[1], w, h);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fillStyle = '#cec0a3';
        ctx.fill();
        ctx.strokeStyle = isSel ? '#c99f57' : '#5c4d3a';
        ctx.lineWidth = isSel ? 2.6 : 1.6;
        ctx.stroke();

        const [cx, cy] = centroid(ft.poly);
        const [sx, sy] = toScreen(cx, cy, w, h);
        ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(240, 232, 215, 0.9)';
        ctx.strokeText(ft.n, sx, sy);
        ctx.fillStyle = '#241c14';
        ctx.fillText(ft.n, sx, sy);
        continue;
      }

      // Linear work (boom / tunnel)
      if (ft.pts && ft.pts.length >= 2) {
        ctx.save();
        ctx.beginPath();
        ft.pts.forEach((p, idx) => {
          const [sx, sy] = toScreen(p[0], p[1], w, h);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.strokeStyle = isSel ? '#c99f57' : ft.k === 'tunnel' ? '#473c2e' : '#7d392b';
        ctx.lineWidth = isSel ? 3.5 : 2.3;
        ctx.setLineDash(ft.k === 'tunnel' ? [6, 4] : [3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        const mid = ft.pts[Math.floor(ft.pts.length / 2)];
        const [sx, sy] = toScreen(mid[0], mid[1], w, h);
        ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(240, 232, 215, 0.9)';
        ctx.strokeText(ft.n, sx, sy - 6);
        ctx.fillStyle = '#241c14';
        ctx.fillText(ft.n, sx, sy - 6);
        ctx.restore();
        continue;
      }

      // Point work
      if (ft.at) {
        const [sx, sy] = toScreen(ft.at[0], ft.at[1], w, h);
        ctx.save();
        if (isSel) {
          ctx.strokeStyle = '#e5be74';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(sx, sy, 13, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.fillStyle = meta.color;
        ctx.strokeStyle = '#f8f2e4';
        ctx.lineWidth = 1.4;
        if (ft.k === 'battery' || ft.k === 'superbattery') {
          const r = ft.k === 'superbattery' ? 8 : 6.5;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (ft.retract) {
            ctx.beginPath();
            ctx.arc(sx, sy, r - 3, 0, Math.PI * 2);
            ctx.strokeStyle = '#f8f2e4';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        } else {
          ctx.fillRect(sx - 5.5, sy - 5.5, 11, 11);
          ctx.strokeRect(sx - 5.5, sy - 5.5, 11, 11);
        }

        ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(240, 232, 215, 0.92)';
        ctx.strokeText(ft.n, sx + 10, sy);
        ctx.fillStyle = '#1f1913';
        ctx.fillText(ft.n, sx + 10, sy);
        ctx.restore();
      }
    }

    ctx.restore();
  };

  useEffect(() => {
    renderPlan();
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [mx, my] = toMetres(sx, sy, rect.width, rect.height);

    if (mode === 'place') {
      const isGun = placeKind === 'battery' || placeKind === 'superbattery';
      const created = onAddFeature({
        k: placeKind,
        n: `${FEATURE_META[placeKind].label} ${plan.features.length + 1}`,
        t: '',
        at: [Math.round(mx), Math.round(my)],
        ...(isGun
          ? {
              face: 45,
              spread: placeKind === 'superbattery' ? 110 : 75,
              range: placeKind === 'superbattery' ? 2800 : 1600,
              retract: 1,
            }
          : {}),
      });
      setSelectedId(created.id);
      setMode('select');
      return;
    }

    // Hit test features
    for (let i = plan.features.length - 1; i >= 0; i--) {
      const ft = plan.features[i];
      if (ft.at) {
        const [fx, fy] = toScreen(ft.at[0], ft.at[1], rect.width, rect.height);
        if (Math.hypot(sx - fx, sy - fy) <= 12) {
          setSelectedId(ft.id);
          dragRef.current = { mode: 'feat', id: ft.id };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      } else if (ft.poly && ft.poly.length >= 3) {
        const [cx, cy] = centroid(ft.poly);
        const [fx, fy] = toScreen(cx, cy, rect.width, rect.height);
        if (Math.hypot(sx - fx, sy - fy) <= 36) {
          setSelectedId(ft.id);
          return;
        }
      }
    }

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
    const [mx, my] = toMetres(sx, sy, rect.width, rect.height);
    setCursorMetres(`${Math.round(mx)}m E · ${Math.round(my)}m S`);

    const d = dragRef.current;
    if (!d) return;
    if (d.mode === 'pan') {
      camRef.current.x = d.cx - (sx - d.sx) / camRef.current.k;
      camRef.current.y = d.cy - (sy - d.sy) / camRef.current.k;
      renderPlan();
    } else if (d.mode === 'feat') {
      onUpdatePlan(
        (p) => ({
          ...p,
          features: p.features.map((f) =>
            f.id === d.id ? { ...f, at: [Math.round(mx), Math.round(my)] } : f
          ),
        }),
        false
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    camRef.current.k = Math.max(0.05, Math.min(1.5, camRef.current.k * factor));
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

  const deleteSelectedFeature = () => {
    if (!selectedFeat) return;
    onUpdatePlan((p) => ({
      ...p,
      features: p.features.filter((f) => f.id !== selectedFeat.id),
    }));
    setSelectedId(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex h-[90vh] w-[94vw] max-w-[1380px] flex-col border border-[#c99f57]/40 bg-[#1b1815] shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[#c99f57]/20 px-5 py-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-[#f3ead9] truncate">
              {plan.name}
            </h2>
            <p className="text-xs text-[#a69a87] truncate">{plan.sub}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <label className="flex items-center gap-1.5 text-xs text-[#cfc3b0] cursor-pointer">
              <input
                type="checkbox"
                checked={showArcs}
                onChange={(e) => setShowArcs(e.target.checked)}
                className="accent-[#c99f57]"
              />
              Firing Arcs
            </label>
            <button
              type="button"
              onClick={onClose}
              className="border border-[#c99f57]/30 px-3 py-1.5 text-xs font-medium text-[#ebe3d5] hover:bg-[#2a241d]"
            >
              <span className="flex items-center gap-1.5">
                <X className="h-3.5 w-3.5" />
                Return to Theater Map
              </span>
            </button>
          </div>
        </div>

        {/* Workspace Split: Works List + Interactive Canvas + Feature Inspector */}
        <div className="flex min-h-0 flex-1">
          {/* Left Works Roster */}
          <div className="flex w-[240px] shrink-0 flex-col border-r border-[#c99f57]/18 bg-[#161311]">
            <div className="border-b border-[#c99f57]/15 p-3 space-y-2">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setMode('select')}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs font-medium ${
                    mode === 'select'
                      ? 'bg-[#c99f57] text-[#141210]'
                      : 'border border-[#c99f57]/20 text-[#cfc3b0]'
                  }`}
                >
                  <MousePointer2 className="h-3.5 w-3.5" />
                  Select
                </button>
                <button
                  type="button"
                  onClick={() => setMode('place')}
                  className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs font-medium ${
                    mode === 'place'
                      ? 'bg-[#c99f57] text-[#141210]'
                      : 'border border-[#c99f57]/20 text-[#cfc3b0]'
                  }`}
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  Place Work
                </button>
              </div>
              {mode === 'place' && (
                <select
                  value={placeKind}
                  onChange={(e) => setPlaceKind(e.target.value as LocalFeatureKind)}
                  className="w-full border border-[#c99f57]/25 bg-[#141210] px-2 py-1.5 text-xs text-[#ebe3d5]"
                >
                  {PLACEABLE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {FEATURE_META[k].label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#c99f57]/10">
              {plan.features.map((ft) => (
                <button
                  key={ft.id}
                  type="button"
                  onClick={() => setSelectedId(ft.id)}
                  className={`flex w-full flex-col px-3 py-2 text-left transition-colors ${
                    ft.id === selectedId ? 'bg-[#2a241d]' : 'hover:bg-[#1e1a16]'
                  }`}
                >
                  <span className="text-xs font-medium text-[#ebe3d5] truncate">{ft.n}</span>
                  <span className="text-[11px] text-[#9b8e7a]">
                    {FEATURE_META[ft.k]?.label || ft.k}
                    {ft.range ? ` · ${ft.range}m` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Center Metre-Scale Canvas */}
          <div ref={containerRef} className="relative flex-1 overflow-hidden">
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onWheel={handleWheel}
              className={`h-full w-full block ${
                mode === 'place' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
              }`}
            />

            <div className="absolute bottom-3 left-3 flex items-center gap-3 border border-[#c99f57]/30 bg-[#181512]/90 px-3 py-1.5 text-[11px] font-mono-num text-[#d9cebc]">
              <span>Grid: 500 m</span>
              {cursorMetres && (
                <>
                  <span className="text-[#c99f57]/40">·</span>
                  <span>{cursorMetres}</span>
                </>
              )}
            </div>

            <div className="absolute bottom-3 right-3 flex items-center border border-[#c99f57]/30 bg-[#181512]/90">
              <button
                type="button"
                onClick={() => {
                  camRef.current.k = Math.min(1.5, camRef.current.k * 1.25);
                  renderPlan();
                }}
                className="p-2 text-[#cfc3b0] hover:text-white"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  camRef.current.k = Math.max(0.05, camRef.current.k / 1.25);
                  renderPlan();
                }}
                className="p-2 text-[#cfc3b0] hover:text-white"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = containerRef.current;
                  if (!el) return;
                  const fitK = Math.min(
                    (el.clientWidth - 40) / plan.extent[0],
                    (el.clientHeight - 40) / plan.extent[1]
                  );
                  camRef.current = { x: plan.extent[0] / 2, y: plan.extent[1] / 2, k: fitK };
                  renderPlan();
                }}
                className="p-2 text-[#cfc3b0] hover:text-white"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Right Feature Inspector */}
          <div className="flex w-[290px] shrink-0 flex-col border-l border-[#c99f57]/18 bg-[#1b1815] p-4 overflow-y-auto">
            {selectedFeat ? (
              <div className="space-y-3.5">
                <div className="text-[11px] text-[#c99f57]">
                  {FEATURE_META[selectedFeat.k]?.label || selectedFeat.k}
                </div>

                <div>
                  <label className="block text-[11px] text-[#a69a87] mb-1">Work Name</label>
                  <input
                    className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
                    value={selectedFeat.n}
                    onChange={(e) => updateSelectedFeature({ n: e.target.value })}
                  />
                </div>

                {(selectedFeat.k === 'battery' || selectedFeat.k === 'superbattery') && (
                  <div className="space-y-3 border-t border-[#c99f57]/15 pt-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-[#a69a87] mb-1">
                        <span>Azimuth Bearing</span>
                        <span className="font-mono-num text-[#ddb874]">
                          {selectedFeat.face ?? 0}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        className="w-full brass-slider"
                        value={selectedFeat.face ?? 0}
                        onChange={(e) => updateSelectedFeature({ face: Number(e.target.value) })}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-[#a69a87] mb-1">
                        <span>Arc Spread</span>
                        <span className="font-mono-num text-[#ddb874]">
                          {selectedFeat.spread ?? 75}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={360}
                        className="w-full brass-slider"
                        value={selectedFeat.spread ?? 75}
                        onChange={(e) => updateSelectedFeature({ spread: Number(e.target.value) })}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-[#a69a87] mb-1">
                        <span>Firing Range (metres)</span>
                        <span className="font-mono-num text-[#ddb874]">
                          {selectedFeat.range ?? 1500} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={300}
                        max={5000}
                        step={50}
                        className="w-full brass-slider"
                        value={selectedFeat.range ?? 1500}
                        onChange={(e) => updateSelectedFeature({ range: Number(e.target.value) })}
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-[#cfc3b0] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedFeat.retract)}
                        onChange={(e) =>
                          updateSelectedFeature({ retract: e.target.checked ? 1 : 0 })
                        }
                        className="accent-[#c99f57]"
                      />
                      Retracting / Armoured Casemate
                    </label>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-[#a69a87] mb-1">
                    Engineering & Garrison Notes
                  </label>
                  <textarea
                    rows={6}
                    className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
                    value={selectedFeat.t || ''}
                    onChange={(e) => updateSelectedFeature({ t: e.target.value })}
                  />
                </div>

                {selectedFeat.at && (
                  <p className="text-[11px] font-mono-num text-[#8d806c]">
                    Coords: {selectedFeat.at[0]}m E · {selectedFeat.at[1]}m S (drag on plan to move)
                  </p>
                )}

                <button
                  type="button"
                  onClick={deleteSelectedFeature}
                  className="flex w-full items-center justify-center gap-1.5 border border-[#a83e32]/50 bg-[#a83e32]/15 py-1.5 text-xs font-medium text-[#e59287] hover:bg-[#a83e32]/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Work
                </button>
              </div>
            ) : (
              <div className="text-xs text-[#8d806c]">
                Select any fortress work on the plan or roster to inspect its engineering, range,
                and firing arcs.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
