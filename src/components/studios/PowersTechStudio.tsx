import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Crosshair, Plus, Search, Trash2 } from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS, POWER_TECHS } from '../../data/seedWorld';
import type { FactionId, PowerEntry, PowerTech } from '../../types/world';

interface PowersTechStudioProps {
  powers: PowerEntry[];
  onUpdatePower: (id: string, patch: Partial<PowerEntry>) => void;
  onAddPower: (power: Omit<PowerEntry, 'id'>) => PowerEntry;
  onDeletePower: (id: string) => void;
  onLocateOnMap: (lon: number, lat: number, zoom: number) => void;
}

type SortKey = 'n' | 'pop' | 'out' | 'steel' | 'oil' | 'planes' | 'tanks' | 'avgTech';

const TECH_LABELS: Record<keyof PowerTech, string> = {
  signals: 'Signals & Radar',
  air: 'Aviation & Airframes',
  naval: 'Naval Architecture',
  armour: 'Armour & Mechanisation',
  engines: 'Engines & Propulsion',
  chemistry: 'Chemistry & Refining',
};

function avgTech(p: PowerEntry): number {
  const vals = POWER_TECHS.map((k) => p.tech[k] || 0);
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export const PowersTechStudio: React.FC<PowersTechStudioProps> = ({
  powers,
  onUpdatePower,
  onAddPower,
  onDeletePower,
  onLocateOnMap,
}) => {
  const [selectedId, setSelectedId] = useState<string>(powers[0]?.id || '');
  const [compareId, setCompareId] = useState<string>('compact');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('out');
  const [sortAsc, setSortAsc] = useState(false);

  const selected = powers.find((p) => p.id === selectedId) || powers[0] || null;
  const comparePower = powers.find((p) => p.id === compareId) || null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = powers.filter(
      (p) => !q || p.n.toLowerCase().includes(q) || p.note.toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      const av = sortKey === 'avgTech' ? avgTech(a) : a[sortKey];
      const bv = sortKey === 'avgTech' ? avgTech(b) : b[sortKey];
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      return sortAsc ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
  }, [powers, query, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((prev) => !prev);
    else {
      setSortKey(key);
      setSortAsc(key === 'n');
    }
  };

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

  const totalSteel = powers.reduce((s, p) => s + (Number(p.steel) || 0), 0);
  const totalOil = powers.reduce((s, p) => s + (Number(p.oil) || 0), 0);
  const totalPop = powers.reduce((s, p) => s + (Number(p.pop) || 0), 0);

  return (
    <div className="flex h-full min-h-0 bg-[#141210] text-[#ebe3d5]">
      {/* Left Main Balance Sheet */}
      <div className="flex min-w-0 flex-1 flex-col border-r border-[#c99f57]/20">
        {/* Toolbar & Theater Totals */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#c99f57]/18 bg-[#1b1815] px-6 py-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#f3ead9]">
              Powers, Industry & Technology
            </h1>
            <div className="mt-0.5 flex items-center gap-3 text-xs text-[#a69a87]">
              <span>{powers.length} Powers tracked</span>
              <span>·</span>
              <span className="font-mono-num">{totalPop.toFixed(0)}M population</span>
              <span>·</span>
              <span className="font-mono-num">{totalSteel.toFixed(1)} Mt/yr steel</span>
              <span>·</span>
              <span className="font-mono-num">{totalOil.toLocaleString()} kbbl/d oil</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8d806c]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter powers..."
                className="w-48 border border-[#c99f57]/20 bg-[#141210] py-1.5 pl-8 pr-3 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleCreatePower}
              className="flex items-center gap-1.5 bg-[#c99f57] px-3 py-1.5 text-xs font-semibold text-[#141210] hover:bg-[#ddb874] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Power
            </button>
          </div>
        </div>

        {/* High-Density Sortable Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[#c99f57]/25 bg-[#1b1815] text-[11px] font-medium text-[#a69a87]">
              <tr>
                {(
                  [
                    ['n', 'Power', 'text-left'],
                    ['pop', 'Pop (M)', 'text-right'],
                    ['out', 'Output', 'text-right'],
                    ['steel', 'Steel Mt', 'text-right'],
                    ['oil', 'Oil kbbl/d', 'text-right'],
                    ['planes', 'Air/yr', 'text-right'],
                    ['tanks', 'Tanks/yr', 'text-right'],
                    ['avgTech', 'Tech Avg', 'text-right'],
                  ] as [SortKey, string, string][]
                ).map(([key, label, align]) => (
                  <th key={key} className={`px-4 py-2.5 ${align}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort(key)}
                      className="inline-flex items-center gap-1 hover:text-[#ebe3d5]"
                    >
                      {label}
                      <ArrowUpDown className="h-3 w-3 opacity-60" />
                    </button>
                  </th>
                ))}
                <th className="px-4 py-2.5">Hulls / Fleet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#c99f57]/10">
              {filtered.map((p) => {
                const isSel = selected?.id === p.id;
                const avg = avgTech(p);
                return (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedId(p.id)}
                    className={`cursor-pointer transition-colors ${
                      isSel ? 'bg-[#2a241d]' : 'hover:bg-[#1e1a16]'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-medium text-[#f3ead9]">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0"
                          style={{ backgroundColor: FACTION_COLORS[p.side] || '#776c5c' }}
                        />
                        <span>{p.n}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#d4c8b4]">{p.pop}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-[#ddb874]">
                      {p.out}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#d4c8b4]">
                      {p.steel}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#d4c8b4]">{p.oil}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#d4c8b4]">
                      {p.planes}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#d4c8b4]">
                      {p.tanks}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#e5be74]">
                      {avg.toFixed(1)}/10
                    </td>
                    <td className="px-4 py-2.5 text-[#a69a87] max-w-[200px] truncate">{p.hulls}</td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-6 py-10 text-center text-xs text-[#8d806c]">
                    No powers match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right Engineering, Capacity & Tech Inspector */}
      {selected && (
        <aside className="flex w-[400px] shrink-0 flex-col bg-[#1b1815] overflow-y-auto">
          <div className="flex items-start justify-between border-b border-[#c99f57]/18 px-5 py-4">
            <div className="min-w-0 pr-2">
              <div className="text-[11px] text-[#c99f57]">
                {FACTION_LABELS[selected.side] || selected.side}
              </div>
              <input
                className="mt-0.5 w-full bg-transparent font-display text-lg font-semibold text-[#f3ead9] focus:outline-none"
                value={selected.n}
                onChange={(e) => onUpdatePower(selected.id, { n: e.target.value })}
              />
            </div>
            <button
              type="button"
              onClick={() => onLocateOnMap(selected.p[0], selected.p[1], 7)}
              className="flex items-center gap-1 border border-[#c99f57]/30 px-2.5 py-1.5 text-xs text-[#ddb874] hover:bg-[#2a241d] whitespace-nowrap shrink-0"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Map
            </button>
          </div>

          <div className="p-5 space-y-5">
            {/* Industrial Inputs */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Alignment</label>
                <select
                  value={selected.side}
                  onChange={(e) =>
                    onUpdatePower(selected.id, { side: e.target.value as FactionId })
                  }
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
                >
                  {Object.entries(FACTION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Population (M)</label>
                <input
                  type="number"
                  step="0.5"
                  value={selected.pop}
                  onChange={(e) => onUpdatePower(selected.id, { pop: Number(e.target.value) || 0 })}
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Output Index</label>
                <input
                  type="number"
                  value={selected.out}
                  onChange={(e) => onUpdatePower(selected.id, { out: Number(e.target.value) || 0 })}
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Steel (Mt/yr)</label>
                <input
                  type="number"
                  step="0.1"
                  value={selected.steel}
                  onChange={(e) =>
                    onUpdatePower(selected.id, { steel: Number(e.target.value) || 0 })
                  }
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Oil (kbbl/d)</label>
                <input
                  type="number"
                  value={selected.oil}
                  onChange={(e) => onUpdatePower(selected.id, { oil: Number(e.target.value) || 0 })}
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Slips & Yards</label>
                <input
                  type="number"
                  value={selected.yards}
                  onChange={(e) =>
                    onUpdatePower(selected.id, { yards: Number(e.target.value) || 0 })
                  }
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Aircraft / yr</label>
                <input
                  type="number"
                  value={selected.planes}
                  onChange={(e) =>
                    onUpdatePower(selected.id, { planes: Number(e.target.value) || 0 })
                  }
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Tanks / yr</label>
                <input
                  type="number"
                  value={selected.tanks}
                  onChange={(e) =>
                    onUpdatePower(selected.id, { tanks: Number(e.target.value) || 0 })
                  }
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#a69a87] mb-1">Hulls in Service</label>
              <input
                value={selected.hulls}
                onChange={(e) => onUpdatePower(selected.id, { hulls: e.target.value })}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
              />
            </div>

            {/* Technology & Engineering Tracks */}
            <div className="border-t border-[#c99f57]/18 pt-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-[#f3ead9]">
                  Technology & Engineering (1–10)
                </span>
                <select
                  value={compareId}
                  onChange={(e) => setCompareId(e.target.value)}
                  className="border border-[#c99f57]/20 bg-[#141210] px-2 py-0.5 text-[11px] text-[#b4a690]"
                  title="Compare benchmark power"
                >
                  <option value="">No benchmark</option>
                  {powers
                    .filter((p) => p.id !== selected.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        vs. {p.n}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-3">
                {POWER_TECHS.map((tk) => {
                  const val = selected.tech[tk] || 1;
                  const refVal =
                    comparePower && comparePower.id !== selected.id ? comparePower.tech[tk] : null;
                  const delta = refVal !== null ? val - refVal : null;
                  return (
                    <div key={tk}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-[#cfc3b0]">{TECH_LABELS[tk]}</span>
                        <span className="font-mono-num text-[#ddb874]">
                          {val}/10
                          {delta !== null && (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                delta > 0
                                  ? 'text-[#7db87d]'
                                  : delta < 0
                                    ? 'text-[#d67a6e]'
                                    : 'text-[#8d806c]'
                              }`}
                            >
                              ({delta > 0 ? `+${delta}` : delta})
                            </span>
                          )}
                        </span>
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
                        className="w-full brass-slider"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Strategic Assessment & Doctrine Notes */}
            <div className="border-t border-[#c99f57]/18 pt-4">
              <label className="block text-[11px] text-[#a69a87] mb-1">
                Strategic Doctrine & Industrial Notes
              </label>
              <textarea
                rows={6}
                value={selected.note}
                onChange={(e) => onUpdatePower(selected.id, { note: e.target.value })}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-2 text-xs leading-relaxed text-[#ebe3d5]"
              />
            </div>

            {powers.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const next = powers.find((p) => p.id !== selected.id);
                  onDeletePower(selected.id);
                  if (next) setSelectedId(next.id);
                }}
                className="flex w-full items-center justify-center gap-1.5 border border-[#a83e32]/50 bg-[#a83e32]/15 py-1.5 text-xs font-medium text-[#e59287] hover:bg-[#a83e32]/30"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove Power
              </button>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
