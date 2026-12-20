import React, { useEffect, useMemo, useState } from 'react';
import { Crosshair, Plus, Search, Table2, Trash2 } from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS, UNIT_TYPE_LABELS } from '../../data/seedWorld';
import type {
  AgeEra,
  FactionId,
  MapLine,
  MapNode,
  MilitaryUnit,
  PowerEntry,
  RegionEntry,
  SelectionTarget,
  WorldMeta,
} from '../../types/world';
import { WorldLedgerSheet, type LedgerSheetId } from './WorldLedgerSheet';

interface RegionsOobStudioProps {
  age: AgeEra;
  meta: WorldMeta;
  regions: RegionEntry[];
  units: MilitaryUnit[];
  initialMode?: 'regions' | 'oob' | 'ledger';
  initialLedgerSheet?: LedgerSheetId;
  onUpdateMeta: (patch: Partial<WorldMeta>) => void;
  onUpdateRegion: (id: string, patch: Partial<RegionEntry>) => void;
  onAddRegion: (reg: Omit<RegionEntry, 'id'>) => void;
  onDeleteRegion: (id: string) => void;
  onUpdateUnit: (id: string, patch: Partial<MilitaryUnit>) => void;
  onUpdatePower: (id: string, patch: Partial<PowerEntry>) => void;
  onUpdateNode: (id: string, patch: Partial<MapNode>) => void;
  onUpdateLine: (id: string, patch: Partial<MapLine>) => void;
  onBatchUpdateAge: (updater: (age: AgeEra) => AgeEra, summary?: string) => void;
  onFocusOnMap: (lon: number, lat: number, zoom: number, select?: SelectionTarget) => void;
}

const VISTA_IMAGE = '/src/assets/images/horizon_regions_vista_1797789281298.jpg';

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-3 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

export const RegionsOobStudio: React.FC<RegionsOobStudioProps> = ({
  age,
  meta,
  regions,
  units,
  initialMode = 'regions',
  initialLedgerSheet = 'units',
  onUpdateRegion,
  onAddRegion,
  onDeleteRegion,
  onUpdateUnit,
  onUpdatePower,
  onUpdateNode,
  onUpdateLine,
  onBatchUpdateAge,
  onFocusOnMap,
}) => {
  const [viewMode, setViewMode] = useState<'regions' | 'oob' | 'ledger'>(initialMode);
  const [selectedRegionId, setSelectedRegionId] = useState<string>(regions[0]?.id || '');
  const [unitQuery, setUnitQuery] = useState('');
  const [factionFilter, setFactionFilter] = useState<string>('all');

  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);

  const selectedRegion =
    regions.find((r) => r.id === selectedRegionId) || regions[0] || null;

  // Normalize region coordinates onto an open 860x480 spatial SVG vista
  const spatialRegions = useMemo(() => {
    if (regions.length === 0) return [];
    const lons = regions.map((r) => r.p[0]);
    const lats = regions.map((r) => r.p[1]);
    const minLon = Math.min(...lons) - 2.5;
    const maxLon = Math.max(...lons) + 2.5;
    const minLat = Math.min(...lats) - 1.8;
    const maxLat = Math.max(...lats) + 1.8;
    const lonSpan = Math.max(4, maxLon - minLon);
    const latSpan = Math.max(3, maxLat - minLat);
    const maxPop = Math.max(1, ...regions.map((r) => r.pop || 1));

    return regions.map((r) => {
      const x = 90 + ((r.p[0] - minLon) / lonSpan) * 680;
      const y = 410 - ((r.p[1] - minLat) / latSpan) * 330;
      const radius = 24 + Math.sqrt((r.pop || 1) / maxPop) * 34;
      return { region: r, x, y, radius };
    });
  }, [regions]);

  const factionStats = useMemo(() => {
    const map: Record<string, { units: number; forcesK: number; popM: number }> = {};
    for (const u of units) {
      if (!map[u.side]) map[u.side] = { units: 0, forcesK: 0, popM: 0 };
      map[u.side].units += 1;
    }
    for (const r of regions) {
      if (!map[r.side]) map[r.side] = { units: 0, forcesK: 0, popM: 0 };
      map[r.side].forcesK += r.forces || 0;
      map[r.side].popM += r.pop || 0;
    }
    return Object.entries(map).sort((a, b) => b[1].units - a[1].units);
  }, [units, regions]);

  const filteredUnits = useMemo(() => {
    const q = unitQuery.trim().toLowerCase();
    return units.filter((u) => {
      if (factionFilter !== 'all' && u.side !== factionFilter) return false;
      if (!q) return true;
      return (
        u.label.toLowerCase().includes(q) ||
        u.echelon.toLowerCase().includes(q) ||
        (u.notes && u.notes.toLowerCase().includes(q))
      );
    });
  }, [units, unitQuery, factionFilter]);

  const totalForces = regions.reduce((s, r) => s + (r.forces || 0), 0);
  const totalPop = regions.reduce((s, r) => s + (r.pop || 0), 0);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#dfe2de] dark:bg-[#11161d] text-[#2c2f33]">
      {/* Endless Horizon Vista Backdrop */}
      <img
        src={VISTA_IMAGE}
        alt="Stone observatory overlooking misty olive hills and an endless calm sea horizon"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none transition-[filter] duration-300 dark:brightness-[0.30] dark:saturate-[0.68]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#f3f2ed]/60 via-[#ecefe9]/25 to-[#e5e8e3]/70 dark:from-[#11161d]/84 dark:via-[#161e28]/72 dark:to-[#0f141b]/88" />

      {/* Top Quiet Room Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-7 pt-5 pb-3">
        <div className="flex flex-wrap items-center gap-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#2a2e31]">
              Regions &amp; Forces
            </h1>
            <p className="text-xs text-[#555a5e]">
              {meta.season}, Year {meta.year} · {regions.length} regions ·{' '}
              <span className="font-mono-num">{totalPop.toFixed(1)}M</span> pop ·{' '}
              <span className="font-mono-num">{totalForces}k</span> standing ·{' '}
              <span className="font-mono-num">{units.length}</span> counters
            </p>
          </div>

          <div className="glass-panel-soft flex items-center rounded-2xl p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('regions')}
              className={`rounded-xl px-3.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                viewMode === 'regions'
                  ? 'bg-[#2c2f33] text-[#fbf9f4]'
                  : 'text-[#555a5e] hover:text-[#2c2f33]'
              }`}
            >
              Regional Constellation
            </button>
            <button
              type="button"
              onClick={() => setViewMode('oob')}
              className={`rounded-xl px-3.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                viewMode === 'oob'
                  ? 'bg-[#2c2f33] text-[#fbf9f4]'
                  : 'text-[#555a5e] hover:text-[#2c2f33]'
              }`}
            >
              Order of Battle ({units.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ledger')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                viewMode === 'ledger'
                  ? 'bg-[#2c2f33] text-[#fbf9f4]'
                  : 'text-[#555a5e] hover:text-[#2c2f33]'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Spreadsheet Ledger
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {viewMode === 'regions' && (
            <button
              type="button"
              onClick={() => {
                onAddRegion({
                  name: 'New Region',
                  side: 'compact',
                  p: [21, 41],
                  pop: 3,
                  forces: 18,
                  econ: 5,
                  note: '',
                });
              }}
              className="flex items-center gap-1.5 rounded-2xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Region
            </button>
          )}
          {viewMode === 'oob' && (
            <>
              <select
                value={factionFilter}
                onChange={(e) => setFactionFilter(e.target.value)}
                className="glass-panel-soft rounded-2xl px-3 py-1.5 text-xs text-[#2c2f33] focus:outline-none"
              >
                <option value="all">All Factions</option>
                {Object.entries(FACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6c7074]" />
                <input
                  value={unitQuery}
                  onChange={(e) => setUnitQuery(e.target.value)}
                  placeholder="Find unit..."
                  className="glass-panel-soft w-44 rounded-2xl py-1.5 pl-8 pr-3 text-xs text-[#2c2f33] focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Content Area — Fits Cleanly in One Viewport */}
      {viewMode === 'regions' ? (
        <div className="relative z-10 flex min-h-0 flex-1 items-stretch gap-5 px-7 pb-6">
          {/* Center Visual Spatial Constellation of Regions */}
          <div className="glass-panel-soft relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl p-4">
            <div className="flex items-center justify-between text-[11px] text-[#5c6165] px-2 pb-1">
              <span>Click any regional sphere to inspect or adjust balance</span>
              <span>Sphere size reflects population · Ring reflects economic strength</span>
            </div>

            <div className="relative flex-1 min-h-0">
              <svg
                viewBox="0 0 860 480"
                className="h-full w-full"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Delicate latitude/longitude compass lines */}
                {[120, 240, 360].map((y) => (
                  <line
                    key={`h-${y}`}
                    x1={40}
                    y1={y}
                    x2={820}
                    y2={y}
                    className="stroke-[#2c2f33]/10 dark:stroke-[#c6daf0]/12"
                    strokeDasharray="3 6"
                  />
                ))}
                {[180, 360, 540, 720].map((x) => (
                  <line
                    key={`v-${x}`}
                    x1={x}
                    y1={36}
                    x2={x}
                    y2={444}
                    className="stroke-[#2c2f33]/10 dark:stroke-[#c6daf0]/12"
                    strokeDasharray="3 6"
                  />
                ))}

                {/* Subtle regional proximity threads */}
                {spatialRegions.map((a, i) =>
                  spatialRegions.slice(i + 1).map((b) => {
                    const dist = Math.hypot(a.x - b.x, a.y - b.y);
                    if (dist > 220) return null;
                    return (
                      <line
                        key={`${a.region.id}-${b.region.id}`}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        className="stroke-[#2c2f33]/12 dark:stroke-[#c6daf0]/16"
                        strokeWidth={1}
                      />
                    );
                  })
                )}

                {/* Proportional Regional Spheres */}
                {spatialRegions.map(({ region, x, y, radius }) => {
                  const isSel = selectedRegion?.id === region.id;
                  const col = FACTION_COLORS[region.side] || '#6b7280';
                  const econRing = radius + 4 + (region.econ || 0) * 0.8;
                  return (
                    <g
                      key={region.id}
                      onClick={() => setSelectedRegionId(region.id)}
                      className="cursor-pointer transition-transform"
                    >
                      {/* Outer economy halo */}
                      <circle
                        cx={x}
                        cy={y}
                        r={econRing}
                        fill="none"
                        stroke={col}
                        strokeOpacity={isSel ? 0.65 : 0.24}
                        strokeWidth={isSel ? 2 : 1.2}
                        strokeDasharray={isSel ? undefined : '3 4'}
                      />
                      {/* Soft translucent body */}
                      <circle
                        cx={x}
                        cy={y}
                        r={radius}
                        fill={col}
                        fillOpacity={isSel ? 0.34 : 0.2}
                        stroke={col}
                        strokeOpacity={isSel ? 0.9 : 0.5}
                        strokeWidth={isSel ? 2.2 : 1.2}
                      />
                      {/* Center label */}
                      <text
                        x={x}
                        y={y - 3}
                        textAnchor="middle"
                        className="font-display fill-[#232629] text-[12px] font-semibold select-none"
                      >
                        {region.name}
                      </text>
                      <text
                        x={x}
                        y={y + 12}
                        textAnchor="middle"
                        className="font-mono fill-[#4a4f54] text-[10px] select-none"
                      >
                        {region.pop}M · {region.forces}k
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Quiet Faction Force Proportion Strip at bottom of visual board */}
            <div className="mt-2 border-t border-[#2c2f33]/10 pt-3 px-2">
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[#2c2f33]/8">
                {factionStats.map(([side, st]) => {
                  const pct = totalForces > 0 ? (st.forcesK / totalForces) * 100 : 0;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={side}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: FACTION_COLORS[side] || '#7c8187',
                        opacity: 0.72,
                      }}
                      title={`${FACTION_LABELS[side] || side}: ${st.forcesK}k standing`}
                    />
                  );
                })}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#555a5e]">
                {factionStats.map(([side, st]) => (
                  <span key={side} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: FACTION_COLORS[side] || '#7c8187' }}
                    />
                    <span className="font-medium text-[#2c2f33]">
                      {FACTION_LABELS[side] || side}
                    </span>
                    <span className="font-mono-num text-[#666b70]">
                      {st.forcesK}k · {st.units}u
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Right Single-Region Frosted Inspector (No Scrolling Wall!) */}
          {selectedRegion && (
            <aside className="glass-panel flex w-[340px] shrink-0 flex-col justify-between rounded-2xl p-5 overflow-y-auto">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-[#6a6f73]">
                      {FACTION_LABELS[selectedRegion.side] || selectedRegion.side}
                    </div>
                    <input
                      value={selectedRegion.name}
                      onChange={(e) =>
                        onUpdateRegion(selectedRegion.id, { name: e.target.value })
                      }
                      className="mt-0.5 w-full bg-transparent font-display text-lg font-semibold text-[#272a2e] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onFocusOnMap(selectedRegion.p[0], selectedRegion.p[1], 7)
                    }
                    className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-2.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Map
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[#5f6367]">Control / Faction</label>
                  <select
                    value={selectedRegion.side}
                    onChange={(e) =>
                      onUpdateRegion(selectedRegion.id, {
                        side: e.target.value as FactionId,
                      })
                    }
                    className={inputCls}
                  >
                    {Object.entries(FACTION_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Smooth Tactile Sliders instead of clunky number grids */}
                <div className="space-y-3 pt-1">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-[#5f6367]">Population</span>
                      <span className="font-mono-num font-semibold text-[#2c2f33]">
                        {selectedRegion.pop}M
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={40}
                      step={0.5}
                      value={selectedRegion.pop}
                      onChange={(e) =>
                        onUpdateRegion(selectedRegion.id, { pop: Number(e.target.value) })
                      }
                      className="brass-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-[#5f6367]">Standing Forces</span>
                      <span className="font-mono-num font-semibold text-[#2c2f33]">
                        {selectedRegion.forces}k
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={250}
                      step={5}
                      value={selectedRegion.forces}
                      onChange={(e) =>
                        onUpdateRegion(selectedRegion.id, { forces: Number(e.target.value) })
                      }
                      className="brass-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="text-[#5f6367]">Economic Output</span>
                      <span className="font-mono-num font-semibold text-[#7b6137]">
                        {selectedRegion.econ}/10
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={1}
                      value={selectedRegion.econ}
                      onChange={(e) =>
                        onUpdateRegion(selectedRegion.id, { econ: Number(e.target.value) })
                      }
                      className="brass-slider w-full"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[#5f6367]">
                    Garrison &amp; Regional Notes
                  </label>
                  <textarea
                    rows={4}
                    value={selectedRegion.note}
                    onChange={(e) =>
                      onUpdateRegion(selectedRegion.id, { note: e.target.value })
                    }
                    placeholder="Logistics, local loyalty, garrison posture..."
                    className={`${inputCls} leading-relaxed`}
                  />
                </div>
              </div>

              <div className="mt-4 border-t border-[#2c2f33]/10 pt-3 flex items-center justify-between">
                <span className="font-mono-num text-[10px] text-[#7b7f82]">
                  {selectedRegion.p[1].toFixed(1)}°N, {selectedRegion.p[0].toFixed(1)}°E
                </span>
                {regions.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = regions.find((r) => r.id !== selectedRegion.id);
                      onDeleteRegion(selectedRegion.id);
                      if (next) setSelectedRegionId(next.id);
                    }}
                    className="flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-[#9c493e] hover:bg-[#9c493e]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </aside>
          )}
        </div>
      ) : viewMode === 'oob' ? (
        /* Order of Battle Clean Visual View */
        <div className="relative z-10 flex min-h-0 flex-1 flex-col px-7 pb-6">
          <div className="glass-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
            <div className="flex-1 overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-[#2c2f33]/10 bg-[#f4f1ea]/92 backdrop-blur-md text-[11px] font-medium text-[#5f6367]">
                  <tr>
                    <th className="px-5 py-3">Designation</th>
                    <th className="px-4 py-3">Faction</th>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3">Echelon</th>
                    <th className="px-4 py-3">Strength</th>
                    <th className="px-5 py-3 text-right">Map</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2c2f33]/8">
                  {filteredUnits.map((u) => (
                    <tr
                      key={u.id}
                      className="hover:bg-[#fbf9f4]/70 transition-colors"
                    >
                      <td className="px-5 py-2.5 font-medium text-[#272a2e]">
                        {u.label}
                        {u.isDraft && (
                          <span className="ml-2 text-[11px] text-[#8c7042]">· Draft</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[#4a4f54]">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[u.side] || '#6b7280' }}
                          />
                          {FACTION_LABELS[u.side] || u.side}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[#5f6367]">{UNIT_TYPE_LABELS[u.type]}</td>
                      <td className="px-4 py-2.5 font-mono-num text-[#7b6137]">
                        {u.echelon || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono-num text-[#5f6367]">
                        {u.strength || '—'}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onFocusOnMap(u.lon, u.lat, 11, { kind: 'unit', id: u.id })
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/80 px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#fbf9f4]"
                        >
                          <Crosshair className="h-3 w-3 text-[#8c7042]" />
                          Locate
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredUnits.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-xs text-[#6c7074]">
                        No military counters match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <WorldLedgerSheet
          key={initialLedgerSheet}
          age={age}
          initialSheet={initialLedgerSheet}
          onBatchUpdateAge={onBatchUpdateAge}
          onUpdateUnit={onUpdateUnit}
          onUpdateRegion={onUpdateRegion}
          onUpdatePower={onUpdatePower}
          onUpdateNode={onUpdateNode}
          onUpdateLine={onUpdateLine}
          onFocusOnMap={onFocusOnMap}
        />
      )}
    </div>
  );
};
