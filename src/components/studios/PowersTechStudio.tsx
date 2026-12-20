import React, { useMemo, useState } from 'react';
import { Crosshair, Plus, Table2, Trash2 } from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS, POWER_TECHS } from '../../data/seedWorld';
import type { FactionId, PowerEntry, PowerTech } from '../../types/world';

interface PowersTechStudioProps {
  powers: PowerEntry[];
  onUpdatePower: (id: string, patch: Partial<PowerEntry>) => void;
  onAddPower: (power: Omit<PowerEntry, 'id'>) => PowerEntry;
  onDeletePower: (id: string) => void;
  onLocateOnMap: (lon: number, lat: number, zoom: number) => void;
  onOpenSpreadsheet?: () => void;
}

const HALL_IMAGE = '/src/assets/images/horizon_powers_hall_1797789280311.jpg';

const TECH_LABELS: Record<keyof PowerTech, string> = {
  signals: 'Signals',
  air: 'Aviation',
  naval: 'Naval',
  armour: 'Armour',
  engines: 'Engines',
  chemistry: 'Chemistry',
};

function avgTech(p: PowerEntry): number {
  const vals = POWER_TECHS.map((k) => p.tech[k] || 0);
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function radarPoint(cx: number, cy: number, r: number, index: number, total: number) {
  const angle = -Math.PI / 2 + (index * Math.PI * 2) / total;
  return {
    x: cx + Math.cos(angle) * r,
    y: cy + Math.sin(angle) * r,
  };
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

export const PowersTechStudio: React.FC<PowersTechStudioProps> = ({
  powers,
  onUpdatePower,
  onAddPower,
  onDeletePower,
  onLocateOnMap,
  onOpenSpreadsheet,
}) => {
  const [selectedId, setSelectedId] = useState<string>(powers[0]?.id || '');
  const [compareId, setCompareId] = useState<string>(powers[1]?.id || '');

  const selected = powers.find((p) => p.id === selectedId) || powers[0] || null;
  const comparePower =
    powers.find((p) => p.id === compareId && p.id !== selected?.id) || null;

  const maxStats = useMemo(() => {
    return {
      pop: Math.max(1, ...powers.map((p) => p.pop || 0)),
      out: Math.max(1, ...powers.map((p) => p.out || 0)),
      steel: Math.max(1, ...powers.map((p) => p.steel || 0)),
      oil: Math.max(1, ...powers.map((p) => p.oil || 0)),
      planes: Math.max(1, ...powers.map((p) => p.planes || 0)),
      tanks: Math.max(1, ...powers.map((p) => p.tanks || 0)),
    };
  }, [powers]);

  const handleCreatePower = () => {
    const created = onAddPower({
      n: 'New Power',
      side: 'other',
      p: [18, 41],
      pop: 5,
      out: 25,
      steel: 1.2,
      oil: 10,
      yards: 2,
      planes: 60,
      tanks: 80,
      hulls: '25 light vessels',
      tech: { signals: 5, air: 5, naval: 5, armour: 5, engines: 5, chemistry: 5 },
      note: '',
    });
    setSelectedId(created.id);
  };

  const cx = 180;
  const cy = 165;
  const maxR = 114;

  const selectedPolygon = useMemo(() => {
    if (!selected) return '';
    return POWER_TECHS.map((tk, i) => {
      const pt = radarPoint(cx, cy, ((selected.tech[tk] || 1) / 10) * maxR, i, POWER_TECHS.length);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(' ');
  }, [selected]);

  const comparePolygon = useMemo(() => {
    if (!comparePower) return '';
    return POWER_TECHS.map((tk, i) => {
      const pt = radarPoint(
        cx,
        cy,
        ((comparePower.tech[tk] || 1) / 10) * maxR,
        i,
        POWER_TECHS.length
      );
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(' ');
  }, [comparePower]);

  const selColor = selected ? FACTION_COLORS[selected.side] || '#8c7042' : '#8c7042';
  const cmpColor = comparePower ? FACTION_COLORS[comparePower.side] || '#51686a' : '#51686a';

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#e3dfd6] dark:bg-[#11161d] text-[#2c2f33]">
      {/* Endless Horizon Terrace Backdrop */}
      <img
        src={HALL_IMAGE}
        alt="Minimalist stone terrace overlooking a calm misty sea and distant coastal hills at twilight"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none transition-[filter] duration-300 dark:brightness-[0.30] dark:saturate-[0.68]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#f4f1ea]/55 via-[#f2eee6]/24 to-[#e6e1d7]/66 dark:from-[#11161d]/84 dark:via-[#161e28]/72 dark:to-[#0f141b]/88" />

      {/* Quiet Header */}
      <div className="relative z-10 flex items-center justify-between gap-4 px-7 pt-5 pb-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#2a2e31]">
            Powers &amp; Technology
          </h1>
          <p className="text-xs text-[#575b5e]">
            {powers.length} powers · Click any spoke on the tech constellation to adjust engineering depth
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenSpreadsheet && (
            <button
              type="button"
              onClick={onOpenSpreadsheet}
              className="glass-panel-soft flex items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#fbf9f4]/90 transition-colors whitespace-nowrap shrink-0"
            >
              <Table2 className="h-3.5 w-3.5 text-[#8c7042]" />
              Spreadsheet
            </button>
          )}
          <button
            type="button"
            onClick={handleCreatePower}
            className="flex items-center gap-1.5 rounded-2xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Power
          </button>
        </div>
      </div>

      {/* Main 3-Zone Balanced Observatory — Zero Vertical Scrolling Required */}
      <div className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-5 px-7 pb-6 lg:grid-cols-12">
        {/* Left: Calm Power Selector Strip */}
        <aside className="glass-panel-soft flex min-h-0 flex-col rounded-2xl p-3 lg:col-span-3 overflow-y-auto">
          <div className="mb-2 px-2 text-[11px] font-medium text-[#64686c]">Major Powers</div>
          <div className="space-y-1">
            {powers.map((p) => {
              const isSel = selected?.id === p.id;
              const pct = Math.min(100, (p.out / maxStats.out) * 100);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${
                    isSel
                      ? 'bg-[#fbf9f4]/92 shadow-xs ring-1 ring-[#8c7042]/35'
                      : 'hover:bg-[#fbf9f4]/55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: FACTION_COLORS[p.side] || '#7c8187' }}
                      />
                      <span className="truncate text-xs font-semibold text-[#272a2e]">{p.n}</span>
                    </span>
                    <span className="font-mono-num text-[11px] text-[#7b6137]">
                      {avgTech(p).toFixed(1)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#2c2f33]/10">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: FACTION_COLORS[p.side] || '#8c7042',
                          opacity: 0.72,
                        }}
                      />
                    </div>
                    <span className="font-mono-num text-[10px] text-[#6c7074]">{p.out} idx</span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center: Interactive 6-Axis Tech Constellation + Visual Industrial Gauges */}
        {selected && (
          <section className="glass-panel flex min-h-0 flex-col justify-between rounded-2xl p-5 lg:col-span-5 overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#6a6f73]">Technology Constellation</div>
                <input
                  value={selected.n}
                  onChange={(e) => onUpdatePower(selected.id, { n: e.target.value })}
                  className="w-full bg-transparent font-display text-xl font-semibold text-[#272a2e] focus:outline-none"
                />
              </div>

              <select
                value={compareId}
                onChange={(e) => setCompareId(e.target.value)}
                className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1 text-xs text-[#4a4f54] focus:outline-none"
              >
                <option value="">No overlay</option>
                {powers
                  .filter((p) => p.id !== selected.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      Compare: {p.n}
                    </option>
                  ))}
              </select>
            </div>

            {/* Interactive SVG Spider Constellation */}
            <div className="my-1 flex items-center justify-center">
              <svg viewBox="0 0 360 330" className="h-[270px] w-full max-w-[360px]">
                {/* Concentric polygonal rings */}
                {[2, 4, 6, 8, 10].map((level) => {
                  const pts = POWER_TECHS.map((_, i) => {
                    const p = radarPoint(cx, cy, (level / 10) * maxR, i, POWER_TECHS.length);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  }).join(' ');
                  return (
                    <polygon
                      key={level}
                      points={pts}
                      fill="none"
                      className="stroke-[#2c2f33]/12 dark:stroke-[#c6daf0]/18"
                      strokeWidth={level === 10 ? 1.2 : 0.8}
                    />
                  );
                })}

                {/* Spokes + clickable level nodes */}
                {POWER_TECHS.map((tk, i) => {
                  const outer = radarPoint(cx, cy, maxR, i, POWER_TECHS.length);
                  const labelPt = radarPoint(cx, cy, maxR + 24, i, POWER_TECHS.length);
                  const val = selected.tech[tk] || 1;
                  return (
                    <g key={tk}>
                      <line
                        x1={cx}
                        y1={cy}
                        x2={outer.x}
                        y2={outer.y}
                        className="stroke-[#2c2f33]/14 dark:stroke-[#c6daf0]/20"
                        strokeWidth={1}
                      />
                      <text
                        x={labelPt.x}
                        y={labelPt.y + 4}
                        textAnchor="middle"
                        className="fill-[#3f4448] text-[11px] font-medium select-none"
                      >
                        {TECH_LABELS[tk]} ({val})
                      </text>
                      {/* Clickable dots along spoke for direct tactile sculpting */}
                      {[2, 4, 6, 8, 10].map((lv) => {
                        const pt = radarPoint(cx, cy, (lv / 10) * maxR, i, POWER_TECHS.length);
                        return (
                          <circle
                            key={lv}
                            cx={pt.x}
                            cy={pt.y}
                            r={6}
                            fill="transparent"
                            className="cursor-pointer"
                            onClick={() =>
                              onUpdatePower(selected.id, {
                                tech: { ...selected.tech, [tk]: lv },
                              })
                            }
                          />
                        );
                      })}
                    </g>
                  );
                })}

                {/* Benchmark Power Overlay */}
                {comparePolygon && (
                  <polygon
                    points={comparePolygon}
                    fill={cmpColor}
                    fillOpacity={0.12}
                    stroke={cmpColor}
                    strokeOpacity={0.55}
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                  />
                )}

                {/* Selected Power Polygon */}
                {selectedPolygon && (
                  <polygon
                    points={selectedPolygon}
                    fill={selColor}
                    fillOpacity={0.24}
                    stroke={selColor}
                    strokeOpacity={0.88}
                    strokeWidth={2}
                  />
                )}

                {/* Active Vertex Handles */}
                {POWER_TECHS.map((tk, i) => {
                  const val = selected.tech[tk] || 1;
                  const pt = radarPoint(cx, cy, (val / 10) * maxR, i, POWER_TECHS.length);
                  return (
                    <circle
                      key={`v-${tk}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={4.2}
                      className="fill-[#fbf9f4] dark:fill-[#161e28]"
                      stroke={selColor}
                      strokeWidth={2}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Compact 2-Column Tactile Tech Sliders */}
            <div className="grid grid-cols-2 gap-x-5 gap-y-2 border-t border-[#2c2f33]/10 pt-3">
              {POWER_TECHS.map((tk) => {
                const val = selected.tech[tk] || 1;
                return (
                  <div key={tk}>
                    <div className="mb-0.5 flex items-center justify-between text-[11px]">
                      <span className="text-[#555a5e]">{TECH_LABELS[tk]}</span>
                      <span className="font-mono-num font-semibold text-[#2c2f33]">{val}/10</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={1}
                      value={val}
                      onChange={(e) =>
                        onUpdatePower(selected.id, {
                          tech: { ...selected.tech, [tk]: Number(e.target.value) },
                        })
                      }
                      className="brass-slider w-full"
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Right: Visual Capacity Gauges + Doctrine & Fleet */}
        {selected && (
          <aside className="glass-panel flex min-h-0 flex-col justify-between rounded-2xl p-5 lg:col-span-4 overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <select
                  value={selected.side}
                  onChange={(e) =>
                    onUpdatePower(selected.id, { side: e.target.value as FactionId })
                  }
                  className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33]"
                >
                  {Object.entries(FACTION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onLocateOnMap(selected.p[0], selected.p[1], 7)}
                  className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] whitespace-nowrap"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  Locate
                </button>
              </div>

              {/* Proportional Industrial Gauges with Direct Inline Inputs */}
              <div className="space-y-2.5">
                {(
                  [
                    { key: 'pop', label: 'Population (M)', max: maxStats.pop, step: 0.5 },
                    { key: 'out', label: 'Industrial Output', max: maxStats.out, step: 5 },
                    { key: 'steel', label: 'Steel (Mt/yr)', max: maxStats.steel, step: 0.2 },
                    { key: 'oil', label: 'Oil (kbbl/d)', max: maxStats.oil, step: 10 },
                    { key: 'planes', label: 'Airframes / yr', max: maxStats.planes, step: 20 },
                    { key: 'tanks', label: 'Armour / yr', max: maxStats.tanks, step: 20 },
                  ] as const
                ).map((m) => {
                  const val = Number(selected[m.key]) || 0;
                  const pct = Math.min(100, (val / m.max) * 100);
                  return (
                    <div key={m.key}>
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="text-[#575b5e]">{m.label}</span>
                        <input
                          type="number"
                          step={m.step}
                          value={val}
                          onChange={(e) =>
                            onUpdatePower(selected.id, {
                              [m.key]: Number(e.target.value) || 0,
                            })
                          }
                          className="w-20 rounded-lg bg-[#fbf9f4]/75 px-2 py-0.5 text-right font-mono-num text-xs font-semibold text-[#2c2f33] focus:outline-none focus:ring-1 focus:ring-[#8c7042]/50"
                        />
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#2c2f33]/10">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: selColor, opacity: 0.72 }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[#5f6367]">Fleet &amp; Hulls</label>
                <input
                  value={selected.hulls}
                  onChange={(e) => onUpdatePower(selected.id, { hulls: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[#5f6367]">Strategic Doctrine</label>
                <textarea
                  rows={3}
                  value={selected.note}
                  onChange={(e) => onUpdatePower(selected.id, { note: e.target.value })}
                  className={`${inputCls} leading-relaxed`}
                />
              </div>
            </div>

            {powers.length > 1 && (
              <div className="mt-3 flex justify-end border-t border-[#2c2f33]/10 pt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = powers.find((p) => p.id !== selected.id);
                    onDeletePower(selected.id);
                    if (next) setSelectedId(next.id);
                  }}
                  className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-[#9c493e] hover:bg-[#9c493e]/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Power
                </button>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
