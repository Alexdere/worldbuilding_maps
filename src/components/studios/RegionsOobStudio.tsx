import React, { useMemo, useState } from 'react';
import { Crosshair, Plus, Search, Trash2 } from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS, SEASONS, UNIT_TYPE_LABELS } from '../../data/seedWorld';
import type {
  FactionId,
  MilitaryUnit,
  RegionEntry,
  SelectionTarget,
  WorldMeta,
} from '../../types/world';

interface RegionsOobStudioProps {
  meta: WorldMeta;
  regions: RegionEntry[];
  units: MilitaryUnit[];
  onUpdateMeta: (patch: Partial<WorldMeta>) => void;
  onUpdateRegion: (id: string, patch: Partial<RegionEntry>) => void;
  onAddRegion: (reg: Omit<RegionEntry, 'id'>) => void;
  onDeleteRegion: (id: string) => void;
  onFocusOnMap: (lon: number, lat: number, zoom: number, select?: SelectionTarget) => void;
}

export const RegionsOobStudio: React.FC<RegionsOobStudioProps> = ({
  meta,
  regions,
  units,
  onUpdateMeta,
  onUpdateRegion,
  onAddRegion,
  onDeleteRegion,
  onFocusOnMap,
}) => {
  const [unitQuery, setUnitQuery] = useState('');
  const [factionFilter, setFactionFilter] = useState<string>('all');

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

  const factionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const u of units) {
      counts[u.side] = (counts[u.side] || 0) + 1;
    }
    return counts;
  }, [units]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#141210] text-[#ebe3d5]">
      {/* Theater Situation Header Strip */}
      <div className="grid grid-cols-1 gap-4 border-b border-[#c99f57]/20 bg-[#1b1815] px-6 py-4 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <label className="block text-[11px] text-[#a69a87] mb-1">Active Turn / Situation</label>
          <input
            value={meta.turnLabel}
            onChange={(e) => onUpdateMeta({ turnLabel: e.target.value })}
            className="w-full border border-[#c99f57]/25 bg-[#141210] px-3 py-1.5 text-sm font-medium text-[#f3ead9] focus:border-[#c99f57] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 lg:col-span-3">
          <div>
            <label className="block text-[11px] text-[#a69a87] mb-1">Year</label>
            <input
              type="number"
              value={meta.year}
              onChange={(e) => onUpdateMeta({ year: Number(e.target.value) || 124 })}
              className="w-full border border-[#c99f57]/25 bg-[#141210] px-2.5 py-1.5 text-sm font-mono-num text-[#ebe3d5]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#a69a87] mb-1">Season</label>
            <select
              value={meta.season}
              onChange={(e) => onUpdateMeta({ season: e.target.value })}
              className="w-full border border-[#c99f57]/25 bg-[#141210] px-2.5 py-1.5 text-sm text-[#ebe3d5]"
            >
              {SEASONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="lg:col-span-2">
          <div className="flex items-center justify-between text-[11px] text-[#a69a87] mb-1.5">
            <span>Scrip Trust</span>
            <span className="font-mono-num font-semibold text-[#ddb874]">
              {meta.scripTrust}/10
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={meta.scripTrust}
            onChange={(e) => onUpdateMeta({ scripTrust: Number(e.target.value) })}
            className="w-full brass-slider mt-1"
          />
        </div>

        <div className="lg:col-span-3">
          <label className="block text-[11px] text-[#a69a87] mb-1">Theater Notes</label>
          <input
            value={meta.notes}
            onChange={(e) => onUpdateMeta({ notes: e.target.value })}
            placeholder="Weather, supply conditions, campaign notes..."
            className="w-full border border-[#c99f57]/25 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
          />
        </div>
      </div>

      {/* Main Split: Regions Left, Order of Battle Right */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        {/* Left: Regions Table */}
        <section className="flex min-h-0 flex-col border-r border-[#c99f57]/20 lg:col-span-6">
          <div className="flex items-center justify-between border-b border-[#c99f57]/15 bg-[#181512] px-5 py-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#f3ead9]">
                Theater Regions ({regions.length})
              </h2>
              <p className="text-[11px] text-[#a69a87]">
                Regional population, standing forces, and economic output
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onAddRegion({
                  name: 'New Region',
                  side: 'compact',
                  p: [20, 40],
                  pop: 2,
                  forces: 15,
                  econ: 4,
                  note: '',
                })
              }
              className="flex items-center gap-1 border border-[#c99f57]/40 px-2.5 py-1.5 text-xs font-medium text-[#ddb874] hover:bg-[#2a241d]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Region
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#c99f57]/12">
            {regions.map((r) => (
              <div key={r.id} className="p-4 space-y-2.5 hover:bg-[#191613]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className="h-2.5 w-2.5 shrink-0"
                      style={{ backgroundColor: FACTION_COLORS[r.side] || '#8a7a4e' }}
                    />
                    <input
                      value={r.name}
                      onChange={(e) => onUpdateRegion(r.id, { name: e.target.value })}
                      className="min-w-0 flex-1 bg-transparent font-display text-sm font-semibold text-[#f3ead9] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      value={r.side}
                      onChange={(e) =>
                        onUpdateRegion(r.id, { side: e.target.value as FactionId })
                      }
                      className="border border-[#c99f57]/20 bg-[#141210] px-2 py-1 text-[11px] text-[#cfc3b0]"
                    >
                      {Object.entries(FACTION_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => onFocusOnMap(r.p[0], r.p[1], 7)}
                      title="Locate region on map"
                      className="border border-[#c99f57]/25 p-1.5 text-[#ddb874] hover:bg-[#2a241d]"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRegion(r.id)}
                      title="Delete region"
                      className="border border-[#a83e32]/40 p-1.5 text-[#e59287] hover:bg-[#a83e32]/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#8d806c]">Pop (M)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={r.pop}
                      onChange={(e) =>
                        onUpdateRegion(r.id, { pop: Number(e.target.value) || 0 })
                      }
                      className="w-full border border-[#c99f57]/18 bg-[#141210] px-2 py-1 text-xs font-mono-num text-[#ebe3d5]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#8d806c]">Forces (k)</label>
                    <input
                      type="number"
                      value={r.forces}
                      onChange={(e) =>
                        onUpdateRegion(r.id, { forces: Number(e.target.value) || 0 })
                      }
                      className="w-full border border-[#c99f57]/18 bg-[#141210] px-2 py-1 text-xs font-mono-num text-[#ebe3d5]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#8d806c]">Economy (0–10)</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={r.econ}
                      onChange={(e) =>
                        onUpdateRegion(r.id, { econ: Number(e.target.value) || 0 })
                      }
                      className="w-full border border-[#c99f57]/18 bg-[#141210] px-2 py-1 text-xs font-mono-num text-[#ebe3d5]"
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={r.note}
                  onChange={(e) => onUpdateRegion(r.id, { note: e.target.value })}
                  className="w-full border border-[#c99f57]/15 bg-[#141210] px-2.5 py-1.5 text-xs text-[#cfc3b0]"
                  placeholder="Regional garrison, logistics, and political status..."
                />
              </div>
            ))}
          </div>
        </section>

        {/* Right: Order of Battle Roster */}
        <section className="flex min-h-0 flex-col lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#c99f57]/15 bg-[#181512] px-5 py-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#f3ead9]">
                Order of Battle ({units.length} counters)
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#a69a87]">
                {Object.entries(factionCounts).map(([side, count], idx) => (
                  <React.Fragment key={side}>
                    {idx > 0 && <span>·</span>}
                    <span className="capitalize">
                      {side} <strong className="font-mono-num text-[#ebe3d5]">{count}</strong>
                    </span>
                  </React.Fragment>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={factionFilter}
                onChange={(e) => setFactionFilter(e.target.value)}
                className="border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs text-[#ebe3d5]"
              >
                <option value="all">All Factions</option>
                {Object.entries(FACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8d806c]" />
                <input
                  value={unitQuery}
                  onChange={(e) => setUnitQuery(e.target.value)}
                  placeholder="Find unit..."
                  className="w-36 border border-[#c99f57]/20 bg-[#141210] py-1.5 pl-7 pr-2 text-xs text-[#ebe3d5]"
                />
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 border-b border-[#c99f57]/20 bg-[#1b1815] text-[11px] font-medium text-[#a69a87]">
                <tr>
                  <th className="px-4 py-2.5">Designation</th>
                  <th className="px-3 py-2.5">Faction</th>
                  <th className="px-3 py-2.5">Branch</th>
                  <th className="px-3 py-2.5">Echelon</th>
                  <th className="px-3 py-2.5 text-right">Locate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#c99f57]/10">
                {filteredUnits.map((u) => (
                  <tr key={u.id} className="hover:bg-[#1e1a16]">
                    <td className="px-4 py-2.5 font-medium text-[#f3ead9]">
                      {u.label}
                      {u.isDraft && (
                        <span className="ml-2 text-[11px] text-[#c99f57]">· Draft</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[#cfc3b0]">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0"
                          style={{ backgroundColor: FACTION_COLORS[u.side] || '#6d4f9c' }}
                        />
                        {FACTION_LABELS[u.side] || u.side}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[#a69a87]">{UNIT_TYPE_LABELS[u.type]}</td>
                    <td className="px-3 py-2.5 font-mono-num text-[#ddb874]">{u.echelon || '—'}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onFocusOnMap(u.lon, u.lat, 11, { kind: 'unit', id: u.id })
                        }
                        className="inline-flex items-center gap-1 border border-[#c99f57]/30 px-2 py-1 text-[11px] text-[#ddb874] hover:bg-[#2a241d]"
                      >
                        <Crosshair className="h-3 w-3" />
                        Map
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredUnits.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center text-xs text-[#8d806c]">
                      No military counters match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
