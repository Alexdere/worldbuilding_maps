import React, { useMemo, useState } from 'react';
import {
  Anchor,
  ArrowRight,
  Compass,
  Crosshair,
  Package,
  Play,
  Plus,
  Route as RouteIcon,
  Search,
  Ship,
  Train,
  Truck,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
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
}

type TransportModeFilter = 'all' | 'rail' | 'sea' | 'supply' | 'cargo';
type SubView = 'corridors' | 'hubs' | 'sandbox';
type SimMode = 'rail' | 'road' | 'sea' | 'barge';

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

function haversineKm(a: LonLat, b: LonLat): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function polylineKm(pts: LonLat[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += haversineKm(pts[i - 1], pts[i]);
  return Math.round(total);
}

function lineMid(pts: LonLat[]): LonLat {
  if (!pts.length) return [18, 40];
  return pts[Math.floor(pts.length / 2)];
}

function classifyCorridor(l: MapLine): Exclude<TransportModeFilter, 'all'> | null {
  if (l.category === 'rail') return 'rail';
  if (l.category === 'route') return 'sea';
  if (l.category === 'supply') return 'supply';
  if (l.category === 'cargo') return 'cargo';
  return null;
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

export const TransportStudio: React.FC<TransportStudioProps> = ({
  age,
  onFocusOnMap,
  onOpenTransportMapView,
  onAddLine,
  onUpdateNode,
}) => {
  const [view, setView] = useState<SubView>('corridors');
  const [modeFilter, setModeFilter] = useState<TransportModeFilter>('all');
  const [factionFilter, setFactionFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Interactive dispatch sandbox state
  const [originId, setOriginId] = useState<string>('');
  const [destId, setDestId] = useState<string>('');
  const [simMode, setSimMode] = useState<SimMode>('rail');
  const [cargoTonnes, setCargoTonnes] = useState<number>(1200);
  const [cargoLabel, setCargoLabel] = useState<string>('Grain & Fuel');

  const corridors = useMemo(() => {
    return age.lines
      .map((l) => {
        const mode = classifyCorridor(l);
        if (!mode || !l.pts || l.pts.length < 2) return null;
        const km = polylineKm(l.pts);
        const speed = mode === 'rail' ? 36 : mode === 'sea' ? 21 : mode === 'supply' ? 26 : 24;
        const hours = Math.max(1, Math.round(km / speed));
        return {
          line: l,
          mode,
          km,
          hours,
          days: (hours / 24).toFixed(1),
          mid: lineMid(l.pts),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.km - a.km);
  }, [age.lines]);

  const hubs = useMemo(() => {
    return age.nodes
      .filter(
        (n) =>
          n.category === 'crossing' ||
          n.category === 'depot' ||
          n.category === 'base' ||
          n.subtype === 'port' ||
          n.subtype === 'pass' ||
          n.subtype === 'water' ||
          n.subtype === 'depot'
      )
      .sort((a, b) => (a.tier ?? 3) - (b.tier ?? 3) || a.name.localeCompare(b.name));
  }, [age.nodes]);

  const factionsPresent = useMemo(() => {
    const s = new Set<string>();
    for (const c of corridors) if (c.line.side) s.add(c.line.side);
    for (const h of hubs) if (h.faction) s.add(h.faction);
    return Array.from(s).sort();
  }, [corridors, hubs]);

  const totals = useMemo(() => {
    const rail = corridors.filter((c) => c.mode === 'rail');
    const sea = corridors.filter((c) => c.mode === 'sea');
    const supply = corridors.filter((c) => c.mode === 'supply');
    const cargo = corridors.filter((c) => c.mode === 'cargo');
    const km = corridors.reduce((sum, c) => sum + c.km, 0);
    return {
      railCount: rail.length,
      railKm: rail.reduce((s, c) => s + c.km, 0),
      seaCount: sea.length,
      seaKm: sea.reduce((s, c) => s + c.km, 0),
      supplyCount: supply.length,
      cargoCount: cargo.length,
      totalKm: km,
    };
  }, [corridors]);

  const filteredCorridors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return corridors.filter((c) => {
      if (modeFilter !== 'all' && c.mode !== modeFilter) return false;
      if (factionFilter !== 'all' && c.line.side !== factionFilter) return false;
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

  const originHub = hubs.find((h) => h.id === originId) || hubs[0] || null;
  const destHub = hubs.find((h) => h.id === destId) || hubs[Math.min(1, hubs.length - 1)] || null;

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

  return (
    <div className="dark-adapt-ui flex h-full w-full flex-col bg-[#f4efe4] text-[#2c2f33]">
      {/* Slim Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0]/95 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <RouteIcon className="h-4 w-4 text-[#2f5b69]" />
            <h1 className="font-display text-base font-semibold text-[#1f2226]">Transport</h1>
            <span className="font-mono text-[10.5px] text-[#64696e]">Y{age.meta.year}</span>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-0.5">
            {(
              [
                { id: 'corridors', label: 'Corridors', count: corridors.length },
                { id: 'hubs', label: 'Hubs & Ports', count: hubs.length },
                { id: 'sandbox', label: 'Dispatch Sandbox', count: undefined },
              ] as const
            ).map((t) => {
              const active = view === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setView(t.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-[#2c2f33] text-[#f6f3ec]'
                      : 'text-[#4a4e53] hover:bg-[#2c2f33]/8'
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count !== undefined && (
                    <span className={`font-mono text-[10px] ${active ? 'opacity-80' : 'opacity-60'}`}>
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenTransportMapView}
          className="flex items-center gap-1.5 rounded-xl bg-[#2f5b69] px-3 py-1.5 text-xs font-medium text-[#f6f3ec] hover:opacity-90"
        >
          <Compass className="h-3.5 w-3.5" />
          Focus Network on Map
        </button>
      </div>

      {/* Compact Metric Cards */}
      <div className="grid grid-cols-2 gap-2 border-b border-[#2c2f33]/10 bg-[#f6f3ec]/70 px-5 py-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f]">
            <Train className="h-3.5 w-3.5 text-[#8c7042]" />
            Rail Network
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226]">
            {totals.railCount} lines · {totals.railKm.toLocaleString()} km
          </div>
        </div>
        <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f]">
            <Ship className="h-3.5 w-3.5 text-[#2f5b69]" />
            Sea & Barge Lanes
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226]">
            {totals.seaCount} lanes · {totals.seaKm.toLocaleString()} km
          </div>
        </div>
        <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f]">
            <Truck className="h-3.5 w-3.5 text-[#7c5c3e]" />
            Supply & Cargo
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226]">
            {totals.supplyCount} roads · {totals.cargoCount} cargo
          </div>
        </div>
        <div className="rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] px-3 py-2">
          <div className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#555a5f]">
            <Anchor className="h-3.5 w-3.5 text-[#5e4a28]" />
            Hubs & Crossings
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-[#1f2226]">
            {hubs.length} nodes · {totals.totalKm.toLocaleString()} km total
          </div>
        </div>
      </div>

      {/* Filters (Corridors & Hubs) */}
      {view !== 'sandbox' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#2c2f33]/10 px-5 py-2.5">
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={view === 'corridors' ? 'Search railways, ferries, roads...' : 'Search ports, passes, depots...'}
              className={`${inputCls} pl-8`}
            />
          </div>
          {view === 'corridors' && (
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'rail', label: 'Rail' },
                  { id: 'sea', label: 'Sea & Barge' },
                  { id: 'supply', label: 'Supply Roads' },
                  { id: 'cargo', label: 'Cargo' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModeFilter(m.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                    modeFilter === m.id
                      ? 'bg-[#2c2f33] text-[#f6f3ec]'
                      : 'border border-[#2c2f33]/14 bg-[#fbf9f4] text-[#4a4e53] hover:bg-[#ece3d1]'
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
            className="rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1.5 text-xs text-[#2c2f33]"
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

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {view === 'corridors' && (
          <div className="mx-auto max-w-6xl overflow-hidden rounded-2xl border border-[#2c2f33]/12 bg-[#faf7f0]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#2c2f33]/12 bg-[#f1ebde]/70 text-[10.5px] uppercase tracking-wider text-[#555a5f]">
                  <th className="px-3.5 py-2.5 font-semibold">Corridor</th>
                  <th className="px-3 py-2.5 font-semibold">Mode</th>
                  <th className="px-3 py-2.5 font-semibold">Operator</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Length</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Est. Transit</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Map</th>
                </tr>
              </thead>
              <tbody>
                {filteredCorridors.map((c) => {
                  const col = (c.line.side && FACTION_COLORS[c.line.side]) || '#6b5c42';
                  return (
                    <tr
                      key={c.line.id}
                      className="border-b border-[#2c2f33]/8 last:border-b-0 hover:bg-[#ece3d1]/50"
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-[#1f2226]">
                          {c.line.label || c.line.category}
                        </div>
                        {c.line.notes && (
                          <div className="mt-0.5 line-clamp-1 text-[11px] text-[#555a5f]">
                            {c.line.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-[#f1ebde] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#4a4e53]">
                          {c.mode}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px]">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: col }}
                          />
                          {c.line.side ? FACTION_LABELS[c.line.side] || c.line.side : 'neutral'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] text-[#1f2226]">
                        {c.km.toLocaleString()} km
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] text-[#555a5f]">
                        {c.hours < 36 ? `${c.hours} h` : `${c.days} d`}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onFocusOnMap(c.mid[0], c.mid[1], 1.8, { kind: 'line', id: c.line.id })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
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
                    <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#64696e]">
                      No corridors match the active filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {view === 'hubs' && (
          <div className="mx-auto grid max-w-6xl gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredHubs.slice(0, 180).map((h) => {
              const col = (h.faction && FACTION_COLORS[h.faction]) || '#6b5c42';
              return (
                <div
                  key={h.id}
                  className="flex flex-col justify-between rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: col }}
                        />
                        <h3 className="truncate text-xs font-semibold text-[#1f2226]">{h.name}</h3>
                      </div>
                      <span className="shrink-0 rounded bg-[#f1ebde] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[#555a5f]">
                        {h.subtype || h.category}
                      </span>
                    </div>
                    <textarea
                      value={h.notes || ''}
                      onChange={(e) => onUpdateNode(h.id, { notes: e.target.value })}
                      rows={2}
                      placeholder="Demand / throughput notes..."
                      className="mt-2 w-full resize-none rounded-lg border border-[#2c2f33]/10 bg-[#fbf9f4]/70 px-2 py-1 text-[11px] leading-snug text-[#4a4e53] focus:border-[#8c7042] focus:outline-none"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px]">
                    <span className="font-mono text-[#64696e]">
                      {h.faction ? FACTION_LABELS[h.faction] || h.faction : 'neutral'} · T{h.tier ?? 3}
                    </span>
                    <button
                      type="button"
                      onClick={() => onFocusOnMap(h.lon, h.lat, 2.8, { kind: 'node', id: h.id })}
                      className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2 py-0.5 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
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

        {view === 'sandbox' && (
          <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-5">
            <div className="space-y-3 rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4 lg:col-span-3">
              <div className="flex items-center gap-2">
                <Play className="h-4 w-4 text-[#2f5b69]" />
                <h2 className="font-display text-base font-semibold text-[#1f2226]">
                  Route & Dispatch Planner
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-[#555a5f]">
                Test a cargo movement between any two ports, depots, or crossings before committing it as a corridor on the map.
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f]">
                    Origin Hub
                  </label>
                  <select
                    value={originHub?.id || ''}
                    onChange={(e) => setOriginId(e.target.value)}
                    className={inputCls}
                  >
                    {hubs.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.subtype || h.category})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f]">
                    Destination Hub
                  </label>
                  <select
                    value={destHub?.id || ''}
                    onChange={(e) => setDestId(e.target.value)}
                    className={inputCls}
                  >
                    {hubs.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.subtype || h.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {(Object.keys(SIM_SPECS) as SimMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSimMode(m)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition ${
                      simMode === m
                        ? 'border-[#2c2f33] bg-[#2c2f33] text-[#f6f3ec]'
                        : 'border-[#2c2f33]/14 bg-[#fbf9f4] text-[#4a4e53] hover:bg-[#ece3d1]'
                    }`}
                  >
                    {SIM_SPECS[m].label}
                  </button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f]">
                    <span>Cargo Load</span>
                    <span className="font-mono text-[#1f2226]">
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
                    className="w-full accent-[#2f5b69]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-[#555a5f]">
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

            <div className="flex flex-col justify-between rounded-2xl border border-[#2c2f33]/14 bg-[#f6f3ec] p-4 lg:col-span-2">
              {simResult && originHub && destHub ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1f2226]">
                    <Package className="h-3.5 w-3.5 text-[#8c7042]" />
                    <span className="truncate">{originHub.name}</span>
                    <ArrowRight className="h-3 w-3 shrink-0 text-[#64696e]" />
                    <span className="truncate">{destHub.name}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                    <div className="rounded-xl bg-[#faf7f0] p-2.5">
                      <div className="text-[10px] text-[#64696e]">Est. Route</div>
                      <div className="text-sm font-semibold text-[#1f2226]">
                        {simResult.estKm.toLocaleString()} km
                      </div>
                      <div className="text-[9.5px] text-[#64696e]">
                        {simResult.directKm.toLocaleString()} km direct
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#faf7f0] p-2.5">
                      <div className="text-[10px] text-[#64696e]">Transit Time</div>
                      <div className="text-sm font-semibold text-[#1f2226]">
                        {simResult.days} days
                      </div>
                      <div className="text-[9.5px] text-[#64696e]">
                        ~{simResult.hours} hrs @ {simResult.spec.speedKmh} km/h
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#faf7f0] p-2.5">
                      <div className="text-[10px] text-[#64696e]">Fleet / Consist</div>
                      <div className="text-sm font-semibold text-[#1f2226]">
                        {simResult.unitsNeeded}
                      </div>
                      <div className="text-[9.5px] text-[#64696e]">{simResult.unitName}</div>
                    </div>
                    <div className="rounded-xl bg-[#faf7f0] p-2.5">
                      <div className="text-[10px] text-[#64696e]">Fuel / Coal Est.</div>
                      <div className="text-sm font-semibold text-[#1f2226]">
                        {simResult.fuelUnits.toLocaleString()} u
                      </div>
                      <div className="text-[9.5px] text-[#64696e]">for {cargoLabel || 'cargo'}</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-[#64696e]">
                  Select two different hubs to estimate route time, consist size, and fuel burn.
                </div>
              )}

              <button
                type="button"
                disabled={!simResult}
                onClick={handlePlotSandboxRoute}
                className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2c2f33] px-3 py-2 text-xs font-medium text-[#f6f3ec] hover:opacity-90 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Plot Draft Corridor on Map
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
