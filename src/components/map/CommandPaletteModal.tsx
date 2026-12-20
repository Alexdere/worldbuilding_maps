import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Crosshair, FolderKanban, MapPin, Search, Shield, X } from 'lucide-react';
import { BOOKMARKS } from '../../data/seedWorld';
import { computeGroupSummary, computeNodeMetrics, DEFAULT_GROWTH_CONFIG, formatPopulationK } from '../../engine/math';
import type { AgeEra, SelectionTarget } from '../../types/world';

interface CommandPaletteModalProps {
  open: boolean;
  age: AgeEra;
  ages: AgeEra[];
  onClose: () => void;
  onFlyTo: (lon: number, lat: number, zoom: number) => void;
  onSelect: (sel: SelectionTarget) => void;
  onSelectAge: (id: string) => void;
}

interface PaletteEntry {
  id: string;
  group: 'Theater View' | 'Unit' | 'City & Node' | 'Group' | 'Coupled Front' | 'Age';
  title: string;
  subtitle: string;
  action: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  age,
  ages,
  onClose,
  onFlyTo,
  onSelect,
  onSelectAge,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const results: PaletteEntry[] = [];

    for (const bk of BOOKMARKS) {
      if (!q || bk.label.toLowerCase().includes(q)) {
        results.push({
          id: `bk-${bk.id}`,
          group: 'Theater View',
          title: bk.label,
          subtitle: `Jump camera · z${bk.zoom}`,
          action: () => onFlyTo(bk.lon, bk.lat, bk.zoom),
        });
      }
    }

    for (const a of ages) {
      if (!q || a.name.toLowerCase().includes(q) || String(a.meta.year).includes(q)) {
        results.push({
          id: `age-${a.id}`,
          group: 'Age',
          title: a.name,
          subtitle: `Switch to Age · Year ${a.meta.year}`,
          action: () => onSelectAge(a.id),
        });
      }
    }

    for (const cf of age.coupledFronts || []) {
      if (!q || cf.name.toLowerCase().includes(q)) {
        const mid = cf.arcPts[Math.floor(cf.arcPts.length / 2)] || [26.5, 41.7];
        results.push({
          id: `cf-${cf.id}`,
          group: 'Coupled Front',
          title: cf.name,
          subtitle: `${cf.leftLabel} ↔ ${cf.rightLabel}`,
          action: () => {
            onSelect({ kind: 'coupledFront', id: cf.id });
            onFlyTo(mid[0], mid[1], 9.5);
          },
        });
      }
    }

    for (const g of age.groups || []) {
      if (!q || g.name.toLowerCase().includes(q)) {
        const sum = computeGroupSummary(g, age);
        results.push({
          id: `grp-${g.id}`,
          group: 'Group',
          title: g.name,
          subtitle: `${g.kind} · ${g.members.length} members`,
          action: () => {
            onSelect({ kind: 'group', id: g.id });
            if (sum.centroid) onFlyTo(sum.centroid[0], sum.centroid[1], 9);
          },
        });
      }
    }

    for (const u of age.units) {
      if (
        !q ||
        u.label.toLowerCase().includes(q) ||
        u.side.toLowerCase().includes(q) ||
        u.type.toLowerCase().includes(q)
      ) {
        results.push({
          id: `u-${u.id}`,
          group: 'Unit',
          title: u.label,
          subtitle: `${u.side} · ${u.echelon || u.type}${u.strength ? ` · ${u.strength}` : ''}`,
          action: () => {
            onSelect({ kind: 'unit', id: u.id });
            onFlyTo(u.lon, u.lat, 12);
          },
        });
      }
    }

    for (const n of age.nodes) {
      if (
        !q ||
        n.name.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q) ||
        (n.subtype || '').toLowerCase().includes(q)
      ) {
        if (!q && n.category === 'place' && (n.tier ?? 2) > 0) continue;
        const m = computeNodeMetrics(n, age.meta.year, age.growth || DEFAULT_GROWTH_CONFIG);
        results.push({
          id: `n-${n.id}`,
          group: 'City & Node',
          title: n.name,
          subtitle: `${n.category}${m.effectivePop ? ` · Pop ${formatPopulationK(m.effectivePop)}` : ''}`,
          action: () => {
            onSelect({ kind: 'node', id: n.id });
            onFlyTo(n.lon, n.lat, 12);
          },
        });
      }
    }

    return results.slice(0, 32);
  }, [query, age, ages, onFlyTo, onSelect, onSelectAge]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#23262a]/28 backdrop-blur-xs pt-20 p-4"
      onClick={onClose}
    >
      <div
        className="glass-panel w-full max-w-lg overflow-hidden rounded-2xl text-[#2c2f33]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#2c2f33]/12 px-4 py-3">
          <Search className="h-4 w-4 text-[#8c7042]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && entries[0]) {
                entries[0].action();
                onClose();
              }
            }}
            placeholder="Jump to city, unit, formation, coupled front, or Age…"
            className="flex-1 bg-transparent text-sm text-[#272a2e] placeholder-[#7d715f] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#6c7074] hover:text-[#2c2f33]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[56vh] overflow-y-auto divide-y divide-[#c99f57]/10">
          {entries.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#6c7074]">
              No matching places, units, or views.
            </div>
          ) : (
            entries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => {
                  entry.action();
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#ebe7dd] transition-colors"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {entry.group === 'Theater View' ? (
                    <Compass className="h-3.5 w-3.5 shrink-0 text-[#8c7042]" />
                  ) : entry.group === 'Unit' ? (
                    <Shield className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                  ) : entry.group === 'Group' ? (
                    <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#7b6137]" />
                  ) : entry.group === 'Coupled Front' ? (
                    <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#e26c5e]" />
                  ) : (
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8ab886]" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[#272a2e]">
                      {entry.title}
                    </div>
                    <div className="truncate text-[11px] text-[#6c7074]">{entry.subtitle}</div>
                  </div>
                </div>
                <span className="shrink-0 text-[10px] uppercase tracking-wider text-[#7b7f82]">
                  {entry.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
