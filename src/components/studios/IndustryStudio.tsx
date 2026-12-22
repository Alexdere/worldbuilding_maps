import React, { useMemo, useState } from 'react';
import {
  Compass,
  Crosshair,
  Factory,
  Flame,
  Gauge,
  Mountain,
  Package,
  Search,
  Wheat,
  Zap,
} from 'lucide-react';
import { RESOURCE_PROVINCES } from '../../engine/mapRenderer';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import type { AgeEra, MapNode, SelectionTarget } from '../../types/world';

interface IndustryStudioProps {
  age: AgeEra;
  onFocusOnMap: (lon: number, lat: number, zoom: number, sel?: SelectionTarget) => void;
  onOpenResourceMapView: () => void;
  onUpdateNode: (id: string, patch: Partial<MapNode>) => void;
}

type SectorId =
  | 'all'
  | 'oil'
  | 'steel'
  | 'power'
  | 'ore'
  | 'chem'
  | 'arms'
  | 'food'
  | 'materials'
  | 'depot';

type SubView = 'sites' | 'basins' | 'balance';

const SECTOR_META: Record<Exclude<SectorId, 'all'>, { label: string; color: string }> = {
  oil: { label: 'Oil & Fuel', color: '#c48f3d' },
  steel: { label: 'Iron & Steel', color: '#6b7e92' },
  power: { label: 'Coal & Power', color: '#4d7c8a' },
  ore: { label: 'Copper & Bauxite', color: '#b06d54' },
  chem: { label: 'Chemicals', color: '#7a6594' },
  arms: { label: 'Arms & Yards', color: '#5f6b56' },
  food: { label: 'Grain, Fish & Salt', color: '#7d8e52' },
  materials: { label: 'Timber & Cement', color: '#8c7042' },
  depot: { label: 'Depots & Stores', color: '#52606e' },
};

function classifySector(n: MapNode): Exclude<SectorId, 'all'> | null {
  if (n.category === 'oil') return 'oil';
  if (n.category === 'depot') return 'depot';
  if (n.category === 'mine') return 'ore';
  if (n.category !== 'industry' && n.subtype !== 'ind' && n.subtype !== 'depot') return null;
  const s = (n.subtype || '').toLowerCase();
  if (s === 'oil' || s === 'fuel' || s === 'ref') return 'oil';
  if (s === 'iron' || s === 'steel') return 'steel';
  if (s === 'coal' || s === 'pow' || s === 'power') return 'power';
  if (s === 'cu' || s === 'bx' || s === 'ore') return 'ore';
  if (s === 'chem') return 'chem';
  if (s === 'arms' || s === 'yard' || s === 'yards') return 'arms';
  if (s === 'grain' || s === 'fish' || s === 'salt') return 'food';
  if (s === 'wood' || s === 'cem') return 'materials';
  if (s === 'depot') return 'depot';
  return 'materials';
}

const inputCls =
  'w-full rounded-xl border border-[#2c2f33]/16 bg-[#fbf9f4]/90 px-2.5 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

export const IndustryStudio: React.FC<IndustryStudioProps> = ({
  age,
  onFocusOnMap,
  onOpenResourceMapView,
  onUpdateNode,
}) => {
  const [view, setView] = useState<SubView>('sites');
  const [sectorFilter, setSectorFilter] = useState<SectorId>('all');
  const [factionFilter, setFactionFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [mobilizationPct, setMobilizationPct] = useState<number>(65);

  const sites = useMemo(() => {
    return age.nodes
      .map((n) => {
        const sector = classifySector(n);
        if (!sector) return null;
        return { node: n, sector };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.node.name.localeCompare(b.node.name));
  }, [age.nodes]);

  const sectorCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of sites) map[s.sector] = (map[s.sector] || 0) + 1;
    return map;
  }, [sites]);

  const factionsPresent = useMemo(() => {
    const s = new Set<string>();
    for (const item of sites) if (item.node.faction) s.add(item.node.faction);
    return Array.from(s).sort();
  }, [sites]);

  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((s) => {
      if (sectorFilter !== 'all' && s.sector !== sectorFilter) return false;
      if (factionFilter !== 'all' && s.node.faction !== factionFilter) return false;
      if (!q) return true;
      return (
        s.node.name.toLowerCase().includes(q) ||
        (s.node.notes || '').toLowerCase().includes(q) ||
        (s.node.subtype || '').toLowerCase().includes(q)
      );
    });
  }, [sites, sectorFilter, factionFilter, search]);

  const factionBalance = useMemo(() => {
    return factionsPresent.map((fac) => {
      const fSites = sites.filter((s) => s.node.faction === fac);
      const oil = fSites.filter((s) => s.sector === 'oil').length;
      const heavy = fSites.filter(
        (s) => s.sector === 'steel' || s.sector === 'arms' || s.sector === 'ore' || s.sector === 'chem'
      ).length;
      const power = fSites.filter((s) => s.sector === 'power').length;
      const depots = fSites.filter((s) => s.sector === 'depot').length;
      const food = fSites.filter((s) => s.sector === 'food').length;
      const powerStat = age.powers.find(
        (p) => p.id === fac || p.n.toLowerCase() === (FACTION_LABELS[fac] || fac).toLowerCase()
      );
      const baseIndex = heavy * 3 + oil * 4 + power * 2 + depots * 1.5 + food;
      const effectiveOut = Math.round(baseIndex * (mobilizationPct / 100));
      const upkeepDemand = Math.round(
        age.units.filter((u) => u.side === fac).length * (0.8 + mobilizationPct / 100)
      );
      return {
        id: fac,
        label: FACTION_LABELS[fac] || fac,
        color: FACTION_COLORS[fac] || '#6b5c42',
        total: fSites.length,
        oil,
        heavy,
        power,
        depots,
        food,
        powerStat,
        effectiveOut,
        upkeepDemand,
      };
    }).sort((a, b) => b.total - a.total);
  }, [factionsPresent, sites, age.powers, age.units, mobilizationPct]);

  return (
    <div className="dark-adapt-ui flex h-full w-full flex-col bg-[#f4efe4] text-[#2c2f33]">
      {/* Slim Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2f33]/12 bg-[#faf7f0]/95 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Factory className="h-4 w-4 text-[#8c7042]" />
            <h1 className="font-display text-base font-semibold text-[#1f2226]">Industry</h1>
            <span className="font-mono text-[10.5px] text-[#64696e]">Y{age.meta.year}</span>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/12 bg-[#f1ebde] p-0.5">
            {(
              [
                { id: 'sites', label: 'Sites & Works', count: sites.length },
                { id: 'basins', label: 'Resource Basins', count: RESOURCE_PROVINCES.length },
                { id: 'balance', label: 'Balance Preview', count: undefined },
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
          onClick={onOpenResourceMapView}
          className="flex items-center gap-1.5 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-medium text-[#f6f3ec] hover:opacity-90"
        >
          <Compass className="h-3.5 w-3.5" />
          Focus Resources on Map
        </button>
      </div>

      {/* Clickable Sector Summary Strip */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#2c2f33]/10 bg-[#f6f3ec]/70 px-5 py-2.5">
        <button
          type="button"
          onClick={() => setSectorFilter('all')}
          className={`rounded-xl px-2.5 py-1 text-[11px] font-medium transition ${
            sectorFilter === 'all'
              ? 'bg-[#2c2f33] text-[#f6f3ec]'
              : 'border border-[#2c2f33]/14 bg-[#faf7f0] text-[#4a4e53] hover:bg-[#ece3d1]'
          }`}
        >
          All ({sites.length})
        </button>
        {(Object.keys(SECTOR_META) as Exclude<SectorId, 'all'>[]).map((sec) => {
          const count = sectorCounts[sec] || 0;
          if (count === 0) return null;
          const meta = SECTOR_META[sec];
          const active = sectorFilter === sec;
          return (
            <button
              key={sec}
              type="button"
              onClick={() => setSectorFilter(active ? 'all' : sec)}
              className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-medium transition ${
                active
                  ? 'bg-[#2c2f33] text-[#f6f3ec]'
                  : 'border border-[#2c2f33]/14 bg-[#faf7f0] text-[#4a4e53] hover:bg-[#ece3d1]'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: meta.color }}
              />
              <span>{meta.label}</span>
              <span className="font-mono text-[10px] opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      {view === 'sites' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[#2c2f33]/10 px-5 py-2">
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64696e]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mines, yards, power dams, silos..."
              className={`${inputCls} pl-8`}
            />
          </div>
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
          <span className="ml-auto font-mono text-[11px] text-[#64696e]">
            {filteredSites.length} sites
          </span>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {view === 'sites' && (
          <div className="mx-auto grid max-w-6xl gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredSites.slice(0, 180).map(({ node, sector }) => {
              const secMeta = SECTOR_META[sector];
              const facCol = (node.faction && FACTION_COLORS[node.faction]) || '#6b5c42';
              return (
                <div
                  key={node.id}
                  className="flex flex-col justify-between rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-xs font-semibold text-[#1f2226]">{node.name}</h3>
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#f6f3ec]"
                        style={{ backgroundColor: secMeta.color }}
                      >
                        {node.subtype || secMeta.label}
                      </span>
                    </div>
                    <textarea
                      value={node.notes || ''}
                      onChange={(e) => onUpdateNode(node.id, { notes: e.target.value })}
                      rows={2}
                      placeholder="Output, bottleneck, or stockpile note..."
                      className="mt-2 w-full resize-none rounded-lg border border-[#2c2f33]/10 bg-[#fbf9f4]/70 px-2 py-1 text-[11px] leading-snug text-[#4a4e53] focus:border-[#8c7042] focus:outline-none"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px]">
                    <span className="inline-flex items-center gap-1.5 text-[#555a5f]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: facCol }}
                      />
                      {node.faction ? FACTION_LABELS[node.faction] || node.faction : 'neutral'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onFocusOnMap(node.lon, node.lat, 2.8, { kind: 'node', id: node.id })
                      }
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

        {view === 'basins' && (
          <div className="mx-auto grid max-w-6xl gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {RESOURCE_PROVINCES.map((p) => {
              const Icon =
                p.kind === 'oil'
                  ? Flame
                  : p.kind === 'mineral'
                    ? Mountain
                    : p.kind === 'grain'
                      ? Wheat
                      : Package;
              const col =
                p.kind === 'oil'
                  ? '#c48f3d'
                  : p.kind === 'mineral'
                    ? '#6283a2'
                    : p.kind === 'grain'
                      ? '#6d8d59'
                      : '#4d7a69';
              return (
                <div
                  key={p.name}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#2c2f33]/12 bg-[#faf7f0] p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[#f6f3ec]"
                      style={{ backgroundColor: col }}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[#1f2226]">{p.name}</div>
                      <div className="font-mono text-[10px] uppercase text-[#64696e]">
                        {p.kind} basin · {p.lat.toFixed(1)}, {p.lon.toFixed(1)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFocusOnMap(p.lon, p.lat, 1.6)}
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-[#2c2f33]/16 bg-[#fbf9f4] px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#ece3d1]"
                  >
                    <Crosshair className="h-3 w-3" />
                    Map
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {view === 'balance' && (
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2c2f33]/14 bg-[#faf7f0] p-4">
              <div className="flex items-center gap-2.5">
                <Gauge className="h-4 w-4 text-[#8c7042]" />
                <div>
                  <h2 className="font-display text-sm font-semibold text-[#1f2226]">
                    Mobilization & Output Preview
                  </h2>
                  <p className="text-[11px] text-[#555a5f]">
                    Lightweight foundation comparing industrial base against active unit upkeep for Year {age.meta.year}.
                  </p>
                </div>
              </div>
              <div className="flex min-w-[200px] items-center gap-2">
                <Zap className="h-3.5 w-3.5 text-[#c48f3d]" />
                <input
                  type="range"
                  min={25}
                  max={100}
                  step={5}
                  value={mobilizationPct}
                  onChange={(e) => setMobilizationPct(Number(e.target.value))}
                  className="flex-1 accent-[#8c7042]"
                />
                <span className="w-10 text-right font-mono text-xs font-semibold text-[#1f2226]">
                  {mobilizationPct}%
                </span>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#2c2f33]/12 bg-[#faf7f0]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#2c2f33]/12 bg-[#f1ebde]/70 text-[10.5px] uppercase tracking-wider text-[#555a5f]">
                    <th className="px-3.5 py-2.5 font-semibold">Faction</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold">Oil</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold">Heavy</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold">Power</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold">Food</th>
                    <th className="px-2.5 py-2.5 text-center font-semibold">Depots</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Output vs Upkeep</th>
                  </tr>
                </thead>
                <tbody>
                  {factionBalance.map((row) => {
                    const ratio =
                      row.upkeepDemand > 0
                        ? Math.min(100, Math.round((row.effectiveOut / row.upkeepDemand) * 50))
                        : 100;
                    const surplus = row.effectiveOut >= row.upkeepDemand;
                    return (
                      <tr
                        key={row.id}
                        className="border-b border-[#2c2f33]/8 last:border-b-0"
                      >
                        <td className="px-3.5 py-2.5 font-medium text-[#1f2226]">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: row.color }}
                            />
                            {row.label}
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-mono">{row.oil}</td>
                        <td className="px-2.5 py-2.5 text-center font-mono">{row.heavy}</td>
                        <td className="px-2.5 py-2.5 text-center font-mono">{row.power}</td>
                        <td className="px-2.5 py-2.5 text-center font-mono">{row.food}</td>
                        <td className="px-2.5 py-2.5 text-center font-mono">{row.depots}</td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-2 w-24 overflow-hidden rounded-full bg-[#2c2f33]/12">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${ratio}%`,
                                  backgroundColor: surplus ? '#5d8a72' : '#c06a5b',
                                }}
                              />
                            </div>
                            <span className="w-16 text-right font-mono text-[10.5px] text-[#4a4e53]">
                              {row.effectiveOut} / {row.upkeepDemand}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
