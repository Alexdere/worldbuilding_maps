import React, { useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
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

const HORIZON_IMAGE = './assets/images/horizon_timeline_sky_1797789280217.jpg';

const CATEGORIES: { id: TimelineEvent['category'] | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'military', label: 'Military' },
  { id: 'political', label: 'Political' },
  { id: 'economic', label: 'Economic' },
  { id: 'lore', label: 'Story' },
  { id: 'fourth', label: 'Fourth Stream' },
];

const CAT_COLORS: Record<TimelineEvent['category'], string> = {
  military: '#9e5a4c',
  political: '#8a7042',
  economic: '#527368',
  lore: '#6a6282',
  fourth: '#4c6d7a',
};

const CAT_TEXT_CLASSES: Record<TimelineEvent['category'], string> = {
  military: 'text-[#9e5a4c] dark:text-[#f0a599]',
  political: 'text-[#8a7042] dark:text-[#e6c47e]',
  economic: 'text-[#3e6b5c] dark:text-[#86dfb3]',
  lore: 'text-[#6a6282] dark:text-[#c4b8e8]',
  fourth: 'text-[#3e6473] dark:text-[#8ecce0]',
};

const SEASON_FRAC: Record<string, number> = {
  Spring: 0.15,
  Summer: 0.4,
  Autumn: 0.65,
  Winter: 0.88,
};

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
  const [selectedId, setSelectedId] = useState<string | null>(
    events[events.length - 1]?.id || null
  );
  const [editing, setEditing] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState<'wide' | 'expanded'>('wide');

  // New moment popover state
  const [newYear, setNewYear] = useState(currentYear);
  const [newSeason, setNewSeason] = useState(currentSeason);
  const [newCategory, setNewCategory] = useState<TimelineEvent['category']>('military');
  const [newTitle, setNewTitle] = useState('');
  const [newText, setNewText] = useState('');

  const scrollerRef = useRef<HTMLDivElement>(null);
  const dragPanRef = useRef<{ active: boolean; startX: number; scrollLeft: number }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
  });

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
      .sort(
        (a, b) =>
          a.year + (SEASON_FRAC[a.season] || 0) - (b.year + (SEASON_FRAC[b.season] || 0))
      );
  }, [events, filterCat, query]);

  const selected =
    events.find((e) => e.id === selectedId) || sorted[sorted.length - 1] || null;

  // Compute proportional horizon layout with smooth collision-free vertical lanes
  const layout = useMemo(() => {
    const years = sorted.map((e) => e.year + (SEASON_FRAC[e.season] || 0));
    const minY = years.length ? Math.floor(Math.min(...years, currentYear) - 2) : currentYear - 10;
    const maxY = years.length ? Math.ceil(Math.max(...years, currentYear) + 2) : currentYear + 10;
    const span = Math.max(4, maxY - minY);
    const pxPerYear = zoomScale === 'expanded' ? 92 : Math.max(36, Math.min(72, 1180 / span));
    const padX = 140;
    const totalWidth = Math.max(1200, Math.round(span * pxPerYear + padX * 2));

    const yearToX = (y: number) => padX + (y - minY) * pxPerYear;

    // Assign alternating heights above/below horizon so nearby markers never overlap
    const laneHeights = [-118, 92, -64, 142, -162, 54];
    const placed: Array<{
      ev: TimelineEvent;
      x: number;
      dy: number;
      color: string;
    }> = [];

    const laneLastX = new Array(laneHeights.length).fill(-9999);
    for (const ev of sorted) {
      const exactY = ev.year + (SEASON_FRAC[ev.season] || 0.2);
      const rawX = yearToX(exactY);
      let chosenLane = 0;
      for (let i = 0; i < laneHeights.length; i++) {
        if (rawX - laneLastX[i] >= 175) {
          chosenLane = i;
          break;
        }
        if (laneLastX[i] < laneLastX[chosenLane]) chosenLane = i;
      }
      laneLastX[chosenLane] = rawX;
      placed.push({
        ev,
        x: rawX,
        dy: laneHeights[chosenLane],
        color: CAT_COLORS[ev.category] || '#8a7042',
      });
    }

    // Generate clean year ticks along the horizon
    const tickStep = span > 80 ? 20 : span > 35 ? 10 : span > 14 ? 5 : 1;
    const ticks: { year: number; x: number }[] = [];
    const firstTick = Math.ceil(minY / tickStep) * tickStep;
    for (let y = firstTick; y <= maxY; y += tickStep) {
      ticks.push({ year: y, x: yearToX(y) });
    }

    return {
      totalWidth,
      placed,
      ticks,
      currentX: yearToX(currentYear + (SEASON_FRAC[currentSeason] || 0.2)),
    };
  }, [sorted, currentYear, currentSeason, zoomScale]);

  const handleCreateSubmit = (e: React.FormEvent) => {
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
    setCreateOpen(false);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (!scrollerRef.current) return;
    dragPanRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: scrollerRef.current.scrollLeft,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragPanRef.current.active || !scrollerRef.current) return;
    scrollerRef.current.scrollLeft =
      dragPanRef.current.scrollLeft - (e.clientX - dragPanRef.current.startX);
  };

  const onPointerUp = () => {
    dragPanRef.current.active = false;
  };

  const inputCls =
    'w-full rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-3 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#dedad1] dark:bg-[#11161d] text-[#2c2f33]">
      {/* Endless Horizon Room Backdrop */}
      <img
        src={HORIZON_IMAGE}
        alt="Misty valley and winding river receding into an endless horizon"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none transition-[filter] duration-300 dark:brightness-[0.30] dark:saturate-[0.68]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#f3efe7]/58 via-[#f2eee6]/24 to-[#e6e2d8]/74 dark:from-[#11161d]/84 dark:via-[#161e28]/70 dark:to-[#0f141b]/90" />

      {/* Top Quiet Floating Controls */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-7 pt-5 pb-2">
        <div className="flex flex-wrap items-center gap-5">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#2b2e31]">
              Horizon Chronicle
            </h1>
            <p className="text-xs text-[#575b5e]">
              {sorted.length} moments · Drag horizontally along the horizon
            </p>
          </div>

          <div className="glass-panel-soft flex items-center gap-0.5 rounded-2xl p-1">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCat(c.id)}
                className={`rounded-xl px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  filterCat === c.id
                    ? 'bg-[#2c2f33] text-[#fbf9f4]'
                    : 'text-[#55595d] hover:text-[#2c2f33]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6c7074]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search moments..."
              className="glass-panel-soft w-48 rounded-2xl py-1.5 pl-8 pr-3 text-xs text-[#2c2f33] placeholder:text-[#787c80] focus:outline-none"
            />
          </div>

          <div className="glass-panel-soft flex rounded-2xl p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setZoomScale('wide')}
              className={`rounded-xl px-2.5 py-1 font-medium transition-colors ${
                zoomScale === 'wide' ? 'bg-[#fbf9f4] text-[#2c2f33]' : 'text-[#5f6367]'
              }`}
            >
              Wide
            </button>
            <button
              type="button"
              onClick={() => setZoomScale('expanded')}
              className={`rounded-xl px-2.5 py-1 font-medium transition-colors ${
                zoomScale === 'expanded' ? 'bg-[#fbf9f4] text-[#2c2f33]' : 'text-[#5f6367]'
              }`}
            >
              Spread
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCreateOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded-2xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Moment
          </button>
        </div>
      </div>

      {/* Center Focal Visual: Interactive Panoramic Horizon Timeline */}
      <div
        ref={scrollerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onWheel={(e) => {
          if (scrollerRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            scrollerRef.current.scrollLeft += e.deltaY;
          }
        }}
        className="relative z-10 flex-1 overflow-x-auto overflow-y-hidden cursor-grab active:cursor-grabbing select-none"
      >
        <div
          className="relative h-full min-h-[340px]"
          style={{ width: `${layout.totalWidth}px` }}
        >
          {/* Main Horizontal Horizon Thread */}
          <div
            className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-gradient-to-r from-transparent via-[#2c2f33]/32 to-transparent dark:via-[#b6cce2]/30"
          />

          {/* Year Ticks along the Horizon */}
          {layout.ticks.map((t) => (
            <div
              key={t.year}
              className="pointer-events-none absolute top-1/2 -translate-x-1/2"
              style={{ left: `${t.x}px` }}
            >
              <div className="mx-auto h-2.5 w-px -translate-y-1/2 bg-[#2c2f33]/25 dark:bg-[#b6cce2]/30" />
              <div className="mt-1.5 font-mono-num text-[10px] font-medium text-[#52565a]">
                Y{t.year}
              </div>
            </div>
          ))}

          {/* Current Age Vertical Horizon Beam */}
          <div
            className="pointer-events-none absolute top-6 bottom-6 -translate-x-1/2"
            style={{ left: `${layout.currentX}px` }}
          >
            <div className="mx-auto h-full w-px border-l border-dashed border-[#8c7042]/55" />
            <div className="absolute top-0 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono-num text-[10px] font-semibold text-[#7b6137]">
              Active Era · Y{currentYear}
            </div>
          </div>

          {/* Floating Luminous Event Constellation Nodes */}
          {layout.placed.map(({ ev, x, dy, color }) => {
            const isSel = selected?.id === ev.id;
            const above = dy < 0;
            const stemH = Math.abs(dy);
            return (
              <div
                key={ev.id}
                className="absolute top-1/2 -translate-x-1/2"
                style={{ left: `${x}px` }}
              >
                {/* Delicate stem connecting node to horizon line */}
                <div
                  className={`pointer-events-none absolute left-1/2 w-px -translate-x-1/2 transition-opacity ${
                    isSel ? '' : 'bg-[#2c2f33]/25 dark:bg-[#b6cce2]/30'
                  }`}
                  style={{
                    height: `${stemH}px`,
                    top: above ? `${dy}px` : '0px',
                    ...(isSel ? { backgroundColor: color } : {}),
                  }}
                />

                {/* Horizon anchor dot */}
                <div
                  className="pointer-events-none absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-[#fbf9f4]/60 dark:ring-[#11161d]/80 transition-transform"
                  style={{
                    backgroundColor: color,
                    transform: isSel ? 'translate(-50%, -50%) scale(1.45)' : 'translate(-50%, -50%)',
                  }}
                />

                {/* Interactive Floating Moment Node */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(ev.id);
                    setEditing(false);
                  }}
                  style={{
                    transform: `translate(-50%, ${above ? dy - 38 : dy + 6}px)`,
                  }}
                  className={`group absolute left-1/2 w-[184px] rounded-2xl px-3 py-2 text-left transition-all ${
                    isSel
                      ? 'glass-panel ring-1 ring-[#8c7042]/55 scale-[1.03]'
                      : 'bg-[#f6f3ec]/62 dark:bg-[#19212c]/82 backdrop-blur-md hover:bg-[#f6f3ec]/88 dark:hover:bg-[#202b38]/94 border border-[#2c2f33]/10 dark:border-[#9eb7d2]/16'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[#666a6e]">
                    <span className={`font-mono-num font-semibold ${CAT_TEXT_CLASSES[ev.category]}`}>
                      Y{ev.year} · {ev.season}
                    </span>
                    <span className="capitalize">{ev.category}</span>
                  </div>
                  <div className="mt-0.5 font-display text-xs font-semibold leading-snug text-[#272a2e] line-clamp-2">
                    {ev.title}
                  </div>
                </button>
              </div>
            );
          })}

          {sorted.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="glass-panel rounded-2xl px-6 py-4 text-xs text-[#5f6367]">
                No moments match this filter. Click <strong>Log Moment</strong> to place one on the horizon.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Calm Chronicle Sheet (Single Selected Moment — No Scrolling Wall!) */}
      <div className="relative z-10 px-7 pb-5 pt-1">
        {selected ? (
          <div className="glass-panel mx-auto max-w-5xl rounded-2xl px-6 py-4">
            {!editing ? (
              <div className="flex flex-wrap items-start justify-between gap-6">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 text-xs text-[#666a6e]">
                    <span
                      className={`font-mono-num font-semibold ${CAT_TEXT_CLASSES[selected.category]}`}
                    >
                      Year {selected.year} · {selected.season}
                    </span>
                    <span>·</span>
                    <span className="capitalize">{selected.category}</span>
                  </div>
                  <h2 className="mt-1 font-display text-lg font-semibold text-[#272a2e]">
                    {selected.title}
                  </h2>
                  <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#4b4f54]">
                    {selected.text || 'No chronicle notes recorded yet.'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {selected.anchor && (
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToMap(selected.anchor![0], selected.anchor![1], selected.anchor![2])
                      }
                      className="flex items-center gap-1.5 rounded-xl bg-[#8c7042] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] transition-colors whitespace-nowrap"
                    >
                      <Crosshair className="h-3.5 w-3.5" />
                      View on Map
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="flex items-center gap-1.5 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/75 px-3 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#fbf9f4] transition-colors"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteEvent(selected.id);
                      setSelectedId(null);
                    }}
                    title="Delete moment"
                    className="rounded-xl p-1.5 text-[#7b7f82] hover:bg-[#a8493c]/12 hover:text-[#a8493c] transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#7b6137]">Editing Moment</span>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-xl bg-[#2c2f33] px-3 py-1 text-xs font-medium text-[#fbf9f4]"
                  >
                    Done
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
                  <div className="md:col-span-5">
                    <input
                      value={selected.title}
                      onChange={(e) => onUpdateEvent(selected.id, { title: e.target.value })}
                      className={inputCls}
                      placeholder="Headline"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <input
                      type="number"
                      value={selected.year}
                      onChange={(e) =>
                        onUpdateEvent(selected.id, { year: Number(e.target.value) || 0 })
                      }
                      className={`${inputCls} font-mono-num`}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <select
                      value={selected.season}
                      onChange={(e) => onUpdateEvent(selected.id, { season: e.target.value })}
                      className={inputCls}
                    >
                      {SEASONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <select
                      value={selected.category}
                      onChange={(e) =>
                        onUpdateEvent(selected.id, {
                          category: e.target.value as TimelineEvent['category'],
                        })
                      }
                      className={inputCls}
                    >
                      <option value="military">Military</option>
                      <option value="political">Political</option>
                      <option value="economic">Economic</option>
                      <option value="lore">Story & Lore</option>
                      <option value="fourth">Fourth Stream</option>
                    </select>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={selected.text}
                  onChange={(e) => onUpdateEvent(selected.id, { text: e.target.value })}
                  className={inputCls}
                  placeholder="Chronicle details..."
                />
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Floating Create Moment Popover */}
      {createOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#23262a]/28 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="glass-panel w-full max-w-md rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#2c2f33]">
                Place Moment on Horizon
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-full p-1 text-[#6c7074] hover:bg-[#2c2f33]/8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-[#5f6367]">Year</label>
                <input
                  type="number"
                  value={newYear}
                  onChange={(e) => setNewYear(Number(e.target.value))}
                  className={`${inputCls} font-mono-num`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#5f6367]">Season</label>
                <select
                  value={newSeason}
                  onChange={(e) => setNewSeason(e.target.value)}
                  className={inputCls}
                >
                  {SEASONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#5f6367]">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as TimelineEvent['category'])}
                  className={inputCls}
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
              <label className="mb-1 block text-[11px] text-[#5f6367]">Headline</label>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Spring Thaw Offensive on Yambol"
                className={inputCls}
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-[#5f6367]">Chronicle</label>
              <textarea
                rows={3}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="What shifted in the world..."
                className={inputCls}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl px-3.5 py-1.5 text-xs text-[#5f6367] hover:text-[#2c2f33]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newTitle.trim()}
                className="rounded-xl bg-[#2c2f33] px-4 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] disabled:opacity-40"
              >
                Add to Horizon
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
