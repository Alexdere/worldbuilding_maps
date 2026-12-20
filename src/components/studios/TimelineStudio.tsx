import React, { useMemo, useState } from 'react';
import { Crosshair, Plus, Search, Trash2 } from 'lucide-react';
import { SEASONS } from '../../data/seedWorld';
import type { TimelineEvent } from '../../types/world';

interface TimelineStudioProps {
  events: TimelineEvent[];
  currentYear: number;
  currentSeason: string;
  onAddEvent: (ev: Omit<TimelineEvent, 'id'>) => void;
  onUpdateEvent: (id: string, patch: Partial<TimelineEvent>) => void;
  onDeleteEvent: (id: string) => void;
  onJumpToMap: (lon: number, lat: number, zoom: number) => void;
}

const CATEGORIES: { id: TimelineEvent['category'] | 'all'; label: string }[] = [
  { id: 'all', label: 'All Events' },
  { id: 'military', label: 'Military' },
  { id: 'political', label: 'Political' },
  { id: 'economic', label: 'Economic' },
  { id: 'lore', label: 'Story & Lore' },
  { id: 'fourth', label: 'Fourth Stream' },
];

export const TimelineStudio: React.FC<TimelineStudioProps> = ({
  events,
  currentYear,
  currentSeason,
  onAddEvent,
  onUpdateEvent,
  onDeleteEvent,
  onJumpToMap,
}) => {
  const [filterCat, setFilterCat] = useState<TimelineEvent['category'] | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(events[events.length - 1]?.id || null);

  // New event quick form
  const [newYear, setNewYear] = useState(currentYear);
  const [newSeason, setNewSeason] = useState(currentSeason);
  const [newCategory, setNewCategory] = useState<TimelineEvent['category']>('military');
  const [newTitle, setNewTitle] = useState('');
  const [newText, setNewText] = useState('');

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...events]
      .filter((e) => filterCat === 'all' || e.category === filterCat)
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          e.text.toLowerCase().includes(q) ||
          String(e.year).includes(q)
      )
      .sort((a, b) => a.year - b.year || a.season.localeCompare(b.season));
  }, [events, filterCat, query]);

  const selected = events.find((e) => e.id === selectedId) || null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddEvent({
      year: Number(newYear) || currentYear,
      season: newSeason,
      title: newTitle.trim(),
      category: newCategory,
      text: newText.trim(),
    });
    setNewTitle('');
    setNewText('');
  };

  return (
    <div className="flex h-full min-h-0 bg-[#141210] text-[#ebe3d5]">
      {/* Left Chronological Ledger */}
      <div className="flex min-w-0 flex-1 flex-col border-r border-[#c99f57]/20">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#c99f57]/18 bg-[#1b1815] px-6 py-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#f3ead9]">
              Campaign & World Timeline
            </h1>
            <p className="mt-0.5 text-xs text-[#a69a87]">
              Chronological events, campaign dispatches, and lore anchors · {events.length} entries
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8d806c]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chronology..."
                className="w-52 border border-[#c99f57]/20 bg-[#141210] py-1.5 pl-8 pr-3 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 border-b border-[#c99f57]/15 bg-[#181512] px-6 py-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilterCat(c.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterCat === c.id
                  ? 'bg-[#2a241d] text-[#ddb874]'
                  : 'text-[#a69a87] hover:text-[#ebe3d5]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* Events List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#c99f57]/12">
          {sorted.map((ev) => {
            const isSel = ev.id === selected?.id;
            return (
              <div
                key={ev.id}
                onClick={() => setSelectedId(ev.id)}
                className={`flex cursor-pointer items-start justify-between gap-4 px-6 py-4 transition-colors ${
                  isSel ? 'bg-[#24201b]' : 'hover:bg-[#1b1815]'
                }`}
              >
                <div className="w-28 shrink-0 pt-0.5">
                  <div className="font-mono-num text-sm font-semibold text-[#ddb874]">
                    Year {ev.year}
                  </div>
                  <div className="text-[11px] text-[#9b8e7a] capitalize">{ev.season}</div>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#f3ead9]">
                      {ev.title}
                    </h3>
                    <span className="text-[11px] text-[#8d806c] capitalize">· {ev.category}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#bfb39f]">{ev.text}</p>
                </div>

                {ev.anchor && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpToMap(ev.anchor![0], ev.anchor![1], ev.anchor![2]);
                    }}
                    className="flex items-center gap-1 border border-[#c99f57]/30 px-2.5 py-1.5 text-xs text-[#ddb874] hover:bg-[#2a241d] whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    Jump to Map
                  </button>
                )}
              </div>
            );
          })}
          {sorted.length === 0 && (
            <div className="px-6 py-12 text-center text-xs text-[#8d806c]">
              No timeline events match your filter. Add a new entry on the right.
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Add Event + Selected Event Editor */}
      <aside className="flex w-[360px] shrink-0 flex-col bg-[#1b1815] overflow-y-auto divide-y divide-[#c99f57]/18">
        <form onSubmit={handleSubmit} className="p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-[#f3ead9]">Log New Event</h2>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-[#a69a87] mb-1">Year</label>
              <input
                type="number"
                value={newYear}
                onChange={(e) => setNewYear(Number(e.target.value))}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#a69a87] mb-1">Season</label>
              <select
                value={newSeason}
                onChange={(e) => setNewSeason(e.target.value)}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs text-[#ebe3d5]"
              >
                {SEASONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#a69a87] mb-1">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as TimelineEvent['category'])}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs text-[#ebe3d5]"
              >
                <option value="military">Military</option>
                <option value="political">Political</option>
                <option value="economic">Economic</option>
                <option value="lore">Story & Lore</option>
                <option value="fourth">Fourth Stream</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#a69a87] mb-1">Headline</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Spring Thaw Offensive on Yambol"
              className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#a69a87] mb-1">Chronicle Entry</label>
            <textarea
              rows={3}
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="What happened, who moved, and what changed..."
              className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
            />
          </div>

          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="flex w-full items-center justify-center gap-1.5 bg-[#c99f57] py-2 text-xs font-semibold text-[#141210] hover:bg-[#ddb874] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Timeline Entry
          </button>
        </form>

        {selected && (
          <div className="p-5 space-y-3">
            <div className="text-[11px] text-[#c99f57]">Edit Selected Entry</div>
            <div>
              <label className="block text-[11px] text-[#a69a87] mb-1">Headline</label>
              <input
                value={selected.title}
                onChange={(e) => onUpdateEvent(selected.id, { title: e.target.value })}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Year</label>
                <input
                  type="number"
                  value={selected.year}
                  onChange={(e) =>
                    onUpdateEvent(selected.id, { year: Number(e.target.value) || 0 })
                  }
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Season</label>
                <select
                  value={selected.season}
                  onChange={(e) => onUpdateEvent(selected.id, { season: e.target.value })}
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs text-[#ebe3d5]"
                >
                  {SEASONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#a69a87] mb-1">Details</label>
              <textarea
                rows={4}
                value={selected.text}
                onChange={(e) => onUpdateEvent(selected.id, { text: e.target.value })}
                className="w-full border border-[#c99f57]/20 bg-[#141210] px-2.5 py-1.5 text-xs text-[#ebe3d5]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Map Lon (optional)</label>
                <input
                  type="number"
                  step="0.05"
                  value={selected.anchor ? selected.anchor[0] : ''}
                  placeholder="e.g. 26.7"
                  onChange={(e) => {
                    const lon = Number(e.target.value);
                    const lat = selected.anchor ? selected.anchor[1] : 41.5;
                    onUpdateEvent(selected.id, { anchor: [lon, lat, 9] });
                  }}
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a69a87] mb-1">Map Lat (optional)</label>
                <input
                  type="number"
                  step="0.05"
                  value={selected.anchor ? selected.anchor[1] : ''}
                  placeholder="e.g. 42.1"
                  onChange={(e) => {
                    const lat = Number(e.target.value);
                    const lon = selected.anchor ? selected.anchor[0] : 26.7;
                    onUpdateEvent(selected.id, { anchor: [lon, lat, 9] });
                  }}
                  className="w-full border border-[#c99f57]/20 bg-[#141210] px-2 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onDeleteEvent(selected.id);
                setSelectedId(null);
              }}
              className="flex w-full items-center justify-center gap-1.5 border border-[#a83e32]/50 bg-[#a83e32]/15 py-1.5 text-xs font-medium text-[#e59287] hover:bg-[#a83e32]/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Entry
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
