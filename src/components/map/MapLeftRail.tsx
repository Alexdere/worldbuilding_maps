import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  FolderKanban,
  GripVertical,
  Layers,
  Link2,
  Search,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import { REVIEW_STATUS_META } from '../../data/seedWorld';
import { RELATION_META, resolveEntityLabel } from '../../engine/graph';
import { computeGroupSummary } from '../../engine/math';
import type {
  AgeEra,
  CatalogItem,
  LayerKey,
  LensId,
  ReviewStatus,
  SelectionTarget,
} from '../../types/world';
import { polygonCentroid } from '../../utils/geo';

interface MapLeftRailProps {
  ages: AgeEra[];
  activeAge: AgeEra;
  catalog: CatalogItem[];
  layers: Record<LayerKey, boolean>;
  activeLens: LensId | 'custom';
  activeStampId: string | null;
  highlightFlaggedOnly: boolean;
  onApplyLens: (lens: LensId) => void;
  onToggleLayer: (key: LayerKey) => void;
  onToggleLayerBatch: (keys: LayerKey[], enabled: boolean) => void;
  onFlyTo: (lon: number, lat: number, zoom: number) => void;
  onSelect: (sel: SelectionTarget) => void;
  onStartStamp: (item: CatalogItem) => void;
  onDeleteCatalogItem: (id: string) => void;
  onPullFromAge: (
    sourceAgeId: string,
    kind: 'unit' | 'node' | 'line' | 'zone',
    entityId: string
  ) => void;
  onResolveReview: (kind: 'unit' | 'node' | 'line' | 'zone', id: string) => void;
  onToggleFlagFocus: () => void;
  onOpenQuickJump: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const CORE_LENSES: { id: LensId; label: string }[] = [
  { id: 'operational', label: 'Wargame' },
  { id: 'strategic', label: 'Political' },
  { id: 'economic', label: 'Economy' },
  { id: 'bare', label: 'Clean' },
];

const MASTER_BUCKETS: { id: string; label: string; keys: LayerKey[] }[] = [
  { id: 'terrain', label: 'Terrain, Rivers & Cities', keys: ['relief', 'hydro', 'places'] },
  {
    id: 'politics',
    label: 'Borders & Coupled Fronts',
    keys: ['control', 'borders', 'coupledFronts', 'fronts', 'tiers'],
  },
  {
    id: 'military',
    label: 'Units, Forts & Formations',
    keys: ['units', 'groups', 'forts', 'bases', 'axis', 'supply'],
  },
  { id: 'graph', label: 'Relational Graph Links', keys: ['links'] },
  {
    id: 'economy',
    label: 'Rail, Oil & Industry',
    keys: ['rail', 'ind', 'oil', 'serv', 'routes', 'cargo'],
  },
  {
    id: 'lore',
    label: 'Lore, Notes & Review Flags',
    keys: ['reviewFlags', 'pins', 'story', 'fourth', 'houses'],
  },
];

const FINE_GROUPS: { id: string; title: string; items: { key: LayerKey; label: string }[] }[] = [
  {
    id: 'base',
    title: 'Cartography',
    items: [
      { key: 'relief', label: 'Hillshade Relief' },
      { key: 'hydro', label: 'Rivers & Lakes' },
      { key: 'places', label: 'Cities & Settlements' },
      { key: 'worldBorders', label: 'Wider World Borders' },
      { key: 'graticule', label: 'Adaptive Graticule' },
      { key: 'reviewFlags', label: 'Review Badges (?)' },
    ],
  },
  {
    id: 'pol',
    title: 'Territory & Topology',
    items: [
      { key: 'coupledFronts', label: 'Coupled Fronts (Push/Pull)' },
      { key: 'control', label: 'Control Shading' },
      { key: 'tiers', label: 'Control Tiers' },
      { key: 'borders', label: 'Agreed Borders' },
      { key: 'legions', label: 'Legion Areas' },
      { key: 'regions', label: 'Regional Summaries' },
      { key: 'powers', label: 'Power Callouts' },
    ],
  },
  {
    id: 'mil',
    title: 'Military & Graph',
    items: [
      { key: 'units', label: 'NATO Counters' },
      { key: 'groups', label: 'Formation Groups' },
      { key: 'links', label: 'Supply / Command Links' },
      { key: 'fronts', label: 'Static Front Lines' },
      { key: 'axis', label: 'Operational Axes' },
      { key: 'supply', label: 'Supply Arteries' },
      { key: 'forts', label: 'Fortress Hinges' },
      { key: 'bases', label: 'Bases' },
      { key: 'air', label: 'Airfields' },
      { key: 'airRings', label: 'Airfield Reach' },
      { key: 'serv', label: 'Depots' },
      { key: 'depotRings', label: 'Depot Reach' },
      { key: 'sites', label: 'Strategic Sites' },
      { key: 'cross', label: 'Crossings' },
      { key: 'zones', label: 'Patrol Zones' },
      { key: 'mines', label: 'Minefields' },
      { key: 'picket', label: 'Aegean Picket' },
      { key: 'drafts', label: 'Draft Orders' },
    ],
  },
  {
    id: 'econ',
    title: 'Economy & Lore',
    items: [
      { key: 'oil', label: 'Oil Fields' },
      { key: 'ind', label: 'Industry' },
      { key: 'rail', label: 'Rail Corridors' },
      { key: 'routes', label: 'Sea & Roads' },
      { key: 'cargo', label: 'Cargo Flows' },
      { key: 'agri', label: 'Breadbaskets' },
      { key: 'story', label: 'Story Scenes' },
      { key: 'fourth', label: 'Fourth Stream' },
      { key: 'houses', label: 'Merchant Houses' },
      { key: 'pins', label: 'Custom Pins' },
    ],
  },
];

export const MapLeftRail: React.FC<MapLeftRailProps> = ({
  ages,
  activeAge,
  catalog,
  layers,
  activeLens,
  activeStampId,
  highlightFlaggedOnly,
  onApplyLens,
  onToggleLayer,
  onToggleLayerBatch,
  onFlyTo,
  onSelect,
  onStartStamp,
  onDeleteCatalogItem,
  onPullFromAge,
  onResolveReview,
  onToggleFlagFocus,
  onOpenQuickJump,
  collapsed,
  onToggleCollapse,
}) => {
  const [railTab, setRailTab] = useState<'view' | 'catalog' | 'review'>('view');
  const [showFineLayers, setShowFineLayers] = useState(false);

  // Catalog state
  const [catalogMode, setCatalogMode] = useState<'templates' | 'otherAges'>('templates');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [sourceAgeId, setSourceAgeId] = useState<string>(
    ages.find((a) => a.id !== activeAge.id)?.id || activeAge.id
  );
  const [ageFilterKind, setAgeFilterKind] = useState<'all' | 'unit' | 'node' | 'line' | 'zone'>(
    'all'
  );

  // Flagged review items
  const flaggedItems = useMemo(() => {
    const items: Array<{
      kind: 'unit' | 'node' | 'line' | 'zone';
      id: string;
      name: string;
      status: ReviewStatus;
      note: string;
      by?: string;
      lon: number;
      lat: number;
    }> = [];

    for (const u of activeAge.units) {
      if (u.reviewStatus && u.reviewStatus !== 'canon') {
        items.push({
          kind: 'unit',
          id: u.id,
          name: u.label,
          status: u.reviewStatus,
          note: u.reviewNote || '',
          by: u.reviewBy,
          lon: u.lon,
          lat: u.lat,
        });
      }
    }
    for (const n of activeAge.nodes) {
      if (n.reviewStatus && n.reviewStatus !== 'canon') {
        items.push({
          kind: 'node',
          id: n.id,
          name: n.name,
          status: n.reviewStatus,
          note: n.reviewNote || '',
          by: n.reviewBy,
          lon: n.lon,
          lat: n.lat,
        });
      }
    }
    for (const l of activeAge.lines) {
      if (l.reviewStatus && l.reviewStatus !== 'canon') {
        const pt = l.pts[Math.floor(l.pts.length / 2)] || [20, 40];
        items.push({
          kind: 'line',
          id: l.id,
          name: l.label,
          status: l.reviewStatus,
          note: l.reviewNote || '',
          by: l.reviewBy,
          lon: pt[0],
          lat: pt[1],
        });
      }
    }
    for (const z of activeAge.zones) {
      if (z.reviewStatus && z.reviewStatus !== 'canon') {
        const pt = z.center || (z.pts ? polygonCentroid(z.pts) : [20, 40]);
        items.push({
          kind: 'zone',
          id: z.id,
          name: z.label,
          status: z.reviewStatus,
          note: z.reviewNote || '',
          by: z.reviewBy,
          lon: pt[0],
          lat: pt[1],
        });
      }
    }
    return items;
  }, [activeAge]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        c.kind.includes(q)
    );
  }, [catalog, catalogSearch]);

  const sourceAge = useMemo(
    () =>
      ages.find((a) => a.id === sourceAgeId) ||
      ages.find((a) => a.id !== activeAge.id) ||
      activeAge,
    [ages, sourceAgeId, activeAge]
  );

  const otherAgeEntities = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list: Array<{
      kind: 'unit' | 'node' | 'line' | 'zone';
      id: string;
      name: string;
      subtitle: string;
      persistent?: boolean;
    }> = [];

    if (ageFilterKind === 'all' || ageFilterKind === 'unit') {
      for (const u of sourceAge.units) {
        list.push({
          kind: 'unit',
          id: u.id,
          name: u.label,
          subtitle: `Unit · ${u.side} ${u.echelon || u.type}`,
          persistent: u.persistent,
        });
      }
    }
    if (ageFilterKind === 'all' || ageFilterKind === 'node') {
      for (const n of sourceAge.nodes) {
        if (n.category === 'place' && !q) continue;
        list.push({
          kind: 'node',
          id: n.id,
          name: n.name,
          subtitle: `${n.category}${n.subtype ? ` · ${n.subtype}` : ''}`,
          persistent: n.persistent,
        });
      }
    }
    if (ageFilterKind === 'all' || ageFilterKind === 'line') {
      for (const l of sourceAge.lines) {
        list.push({
          kind: 'line',
          id: l.id,
          name: l.label,
          subtitle: `Line · ${l.category}`,
          persistent: l.persistent,
        });
      }
    }
    if (ageFilterKind === 'all' || ageFilterKind === 'zone') {
      for (const z of sourceAge.zones) {
        list.push({
          kind: 'zone',
          id: z.id,
          name: z.label,
          subtitle: `Zone · ${z.category}`,
          persistent: z.persistent,
        });
      }
    }

    const filtered = q
      ? list.filter(
          (i) => i.name.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q)
        )
      : list;
    return filtered.slice(0, 70);
  }, [sourceAge, ageFilterKind, catalogSearch]);

  if (collapsed) {
    return (
      <div className="flex h-full w-10 shrink-0 flex-col items-center gap-2 border-r border-[#c99f57]/20 bg-[#1b1815] py-2.5 z-20">
        <button
          type="button"
          onClick={() => {
            setRailTab('view');
            onToggleCollapse();
          }}
          title="View & Layers"
          className="p-2 text-[#c99f57] hover:bg-[#2a241d]"
        >
          <Layers className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setRailTab('catalog');
            onToggleCollapse();
          }}
          title="Catalog & Cross-Age Pull"
          className="p-2 text-[#a69a87] hover:bg-[#2a241d] hover:text-[#ebe3d5]"
        >
          <Database className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setRailTab('review');
            onToggleCollapse();
          }}
          title="Groups, Links & Review Queue"
          className="relative p-2 text-[#a69a87] hover:bg-[#2a241d] hover:text-[#ebe3d5]"
        >
          <AlertCircle className="h-4 w-4" />
          {flaggedItems.length > 0 && (
            <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#e5a84b]" />
          )}
        </button>
        <button
          type="button"
          onClick={onOpenQuickJump}
          title="Quick Search & Jump (Ctrl+K)"
          className="p-2 text-[#a69a87] hover:bg-[#2a241d] hover:text-[#ebe3d5]"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-[#c99f57]/20 bg-[#1b1815] text-[#ebe3d5] z-20">
      {/* Compact 3-Tab Switcher */}
      <div className="flex items-center border-b border-[#c99f57]/18">
        {(
          [
            { id: 'view', label: 'View', Icon: Layers },
            { id: 'catalog', label: 'Catalog', Icon: Database },
            {
              id: 'review',
              label: flaggedItems.length > 0 ? `Audit (${flaggedItems.length})` : 'Audit',
              Icon: FolderKanban,
            },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setRailTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
              railTab === t.id
                ? 'border-b-2 border-[#c99f57] text-[#f3ead9]'
                : 'text-[#9e917e] hover:text-[#ebe3d5]'
            }`}
          >
            <t.Icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
        <button
          type="button"
          onClick={onToggleCollapse}
          title="Collapse drawer for maximum map space"
          className="px-2.5 py-2.5 text-[#8d806c] hover:text-[#ebe3d5]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* TAB 1: STREAMLINED VIEW & LAYERS */}
      {railTab === 'view' && (
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {/* Quick Ctrl+K Search trigger */}
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="flex w-full items-center justify-between border border-[#c99f57]/22 bg-[#141210] px-2.5 py-1.5 text-xs text-[#8d806c] hover:border-[#c99f57]/50 hover:text-[#ebe3d5]"
          >
            <span className="flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5" />
              Jump to city, unit, front…
            </span>
            <kbd className="font-mono-num text-[10px] text-[#c99f57]">Ctrl+K</kbd>
          </button>

          {/* 4 Clean Core Lenses */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[#a69a87]">Map Lens</div>
            <div className="grid grid-cols-2 gap-1">
              {CORE_LENSES.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onApplyLens(l.id)}
                  className={`border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    activeLens === l.id
                      ? 'border-[#c99f57] bg-[#c99f57]/18 text-[#f0d399]'
                      : 'border-[#c99f57]/15 bg-[#141210] text-[#b4a690] hover:border-[#c99f57]/35 hover:text-[#ebe3d5]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          {/* 6 Master Layer Switches (No wall of 38 checkboxes!) */}
          <div className="space-y-1">
            <div className="mb-1.5 text-[11px] font-medium text-[#a69a87]">Core Layers</div>
            {MASTER_BUCKETS.map((b) => {
              const activeCount = b.keys.filter((k) => layers[k]).length;
              const isOn = activeCount > 0;
              return (
                <label
                  key={b.id}
                  className="flex cursor-pointer items-center justify-between border border-[#c99f57]/14 bg-[#141210] px-2.5 py-2 text-xs hover:border-[#c99f57]/35"
                >
                  <span className="flex items-center gap-2 text-[#ddd2bf]">
                    <input
                      type="checkbox"
                      checked={isOn}
                      onChange={() => onToggleLayerBatch(b.keys, !isOn)}
                      className="h-3.5 w-3.5 accent-[#c99f57]"
                    />
                    {b.label}
                  </span>
                  <span className="font-mono-num text-[10px] text-[#8d806c]">
                    {activeCount}/{b.keys.length}
                  </span>
                </label>
              );
            })}
          </div>

          {/* Progressive Disclosure: Advanced Granular Layers */}
          <div className="border-t border-[#c99f57]/15 pt-2.5">
            <button
              type="button"
              onClick={() => setShowFineLayers((s) => !s)}
              className="flex w-full items-center justify-between py-1 text-[11px] font-medium text-[#a69a87] hover:text-[#f0d399]"
            >
              <span className="flex items-center gap-1.5">
                {showFineLayers ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#c99f57]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#c99f57]" />
                )}
                Fine Layers (Advanced)
              </span>
              <span className="text-[10px] text-[#776c5c]">
                {showFineLayers ? 'Hide' : 'Expand'}
              </span>
            </button>

            {showFineLayers && (
              <div className="mt-2 space-y-3">
                {FINE_GROUPS.map((grp) => (
                  <div key={grp.id}>
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8d806c]">
                      {grp.title}
                    </div>
                    <div className="space-y-0.5">
                      {grp.items.map((item) => (
                        <label
                          key={item.key}
                          className="flex cursor-pointer items-center gap-2 py-0.5 text-[11px] text-[#c7baa4] hover:text-[#f3ead9]"
                        >
                          <input
                            type="checkbox"
                            checked={layers[item.key]}
                            onChange={() => onToggleLayer(item.key)}
                            className="h-3 w-3 accent-[#c99f57]"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ENTITY CATALOG & CROSS-AGE PULL */}
      {railTab === 'catalog' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-[#c99f57]/16 p-3 space-y-2">
            <div className="grid grid-cols-2 border border-[#c99f57]/25 bg-[#141210]">
              <button
                type="button"
                onClick={() => setCatalogMode('templates')}
                className={`py-1.5 text-[11px] font-medium transition-colors ${
                  catalogMode === 'templates'
                    ? 'bg-[#c99f57] text-[#141210]'
                    : 'text-[#a69a87] hover:text-[#ebe3d5]'
                }`}
              >
                Blueprints ({catalog.length})
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('otherAges')}
                className={`py-1.5 text-[11px] font-medium transition-colors ${
                  catalogMode === 'otherAges'
                    ? 'bg-[#c99f57] text-[#141210]'
                    : 'text-[#a69a87] hover:text-[#ebe3d5]'
                }`}
              >
                Other Ages
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#8d806c]" />
              <input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder={
                  catalogMode === 'templates' ? 'Search blueprints…' : 'Search entities…'
                }
                className="w-full border border-[#c99f57]/22 bg-[#141210] py-1.5 pl-8 pr-2.5 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
              />
            </div>

            {catalogMode === 'otherAges' && (
              <div className="space-y-1.5">
                <select
                  value={sourceAge.id}
                  onChange={(e) => setSourceAgeId(e.target.value)}
                  className="w-full border border-[#c99f57]/22 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5]"
                >
                  {ages.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (Y{a.meta.year}){a.id === activeAge.id ? ' · Current' : ''}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1">
                  {(['all', 'unit', 'node', 'line', 'zone'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setAgeFilterKind(k)}
                      className={`flex-1 border py-0.5 text-[10px] capitalize ${
                        ageFilterKind === k
                          ? 'border-[#c99f57] bg-[#c99f57]/18 text-[#f0d399]'
                          : 'border-[#c99f57]/15 bg-[#141210] text-[#9e917e]'
                      }`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {catalogMode === 'templates' ? (
              filteredCatalog.map((item) => {
                const isStamping = activeStampId === item.id;
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/x-thrace-entity',
                        JSON.stringify({ source: 'catalog', catalogId: item.id })
                      );
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className={`group flex items-center justify-between gap-2 border px-2 py-2 text-xs cursor-grab active:cursor-grabbing ${
                      isStamping
                        ? 'border-[#c99f57] bg-[#c99f57]/15'
                        : 'border-[#c99f57]/16 bg-[#141210] hover:border-[#c99f57]/40'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-[#6e6252]" />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#ebe3d5]">{item.name}</div>
                        <div className="truncate text-[10px] text-[#8d806c] capitalize">
                          {item.kind === 'unit'
                            ? `${item.template.side} ${item.template.type}`
                            : item.template.category}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartStamp(item)}
                        className={`flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-medium ${
                          isStamping
                            ? 'border-[#c99f57] bg-[#c99f57] text-[#141210]'
                            : 'border-[#c99f57]/25 text-[#ddb874] hover:bg-[#24201b]'
                        }`}
                      >
                        <Stamp className="h-3 w-3" />
                        {isStamping ? 'On' : 'Stamp'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCatalogItem(item.id)}
                        className="p-0.5 text-[#6e6252] opacity-0 group-hover:opacity-100 hover:text-[#e59287]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              otherAgeEntities.map((ent) => (
                <div
                  key={`${ent.kind}-${ent.id}`}
                  draggable={ent.kind === 'unit' || ent.kind === 'node'}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(
                      'application/x-thrace-entity',
                      JSON.stringify({
                        source: 'age',
                        sourceAgeId: sourceAge.id,
                        kind: ent.kind,
                        entityId: ent.id,
                      })
                    );
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  className="flex items-center justify-between gap-2 border border-[#c99f57]/16 bg-[#141210] px-2 py-1.5 text-xs hover:border-[#c99f57]/40"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#ebe3d5]">{ent.name}</div>
                    <div className="truncate text-[10px] text-[#8d806c] capitalize">
                      {ent.subtitle}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPullFromAge(sourceAge.id, ent.kind, ent.id)}
                    className="flex items-center gap-1 border border-[#c99f57]/25 px-1.5 py-0.5 text-[10px] text-[#ddb874] hover:bg-[#24201b] shrink-0"
                  >
                    <Copy className="h-3 w-3" />
                    Pull
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: GROUPS, LINKS & REVIEW AUDIT */}
      {railTab === 'review' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Review Queue */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#f3ead9]">
                Review Queue ({flaggedItems.length})
              </span>
              <button
                type="button"
                onClick={onToggleFlagFocus}
                className={`border px-2 py-0.5 text-[10px] font-medium ${
                  highlightFlaggedOnly
                    ? 'border-[#e5a84b] bg-[#e5a84b]/20 text-[#f5cf87]'
                    : 'border-[#c99f57]/25 text-[#b4a690]'
                }`}
              >
                {highlightFlaggedOnly ? 'Isolating' : 'Isolate'}
              </button>
            </div>
            {flaggedItems.length === 0 ? (
              <div className="border border-[#c99f57]/12 bg-[#141210] p-2.5 text-[11px] text-[#8d806c]">
                No flagged entities in {activeAge.name}.
              </div>
            ) : (
              <div className="space-y-1.5">
                {flaggedItems.map((item) => {
                  const meta = REVIEW_STATUS_META[item.status];
                  return (
                    <div
                      key={`${item.kind}-${item.id}`}
                      className="border border-[#c99f57]/18 bg-[#141210] p-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelect({ kind: item.kind, id: item.id });
                            onFlyTo(item.lon, item.lat, 11);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-medium text-[#f3ead9] hover:text-[#ddb874]">
                            {item.name}
                          </div>
                          <div className="text-[10px]" style={{ color: meta.color }}>
                            {meta.short} · {item.kind}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onResolveReview(item.kind, item.id)}
                          className="flex items-center gap-0.5 border border-[#8ab886]/40 px-1.5 py-0.5 text-[10px] text-[#8ab886] hover:bg-[#8ab886]/15 shrink-0"
                        >
                          <Check className="h-3 w-3" />
                          Canon
                        </button>
                      </div>
                      {item.note && (
                        <p className="mt-1 text-[11px] text-[#a69a87] leading-snug">{item.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Groups / Formations */}
          <div className="border-t border-[#c99f57]/15 pt-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-[#f3ead9]">
              Formation Groups ({(activeAge.groups || []).length})
            </div>
            {(activeAge.groups || []).length === 0 ? (
              <p className="text-[11px] text-[#8d806c]">
                Use <strong>Box</strong> (or Shift+Drag) to multi-select items and group them.
              </p>
            ) : (
              (activeAge.groups || []).map((g) => {
                const sum = computeGroupSummary(g, activeAge);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      onSelect({ kind: 'group', id: g.id });
                      if (sum.centroid) onFlyTo(sum.centroid[0], sum.centroid[1], 8);
                    }}
                    className="flex w-full items-center justify-between border border-[#c99f57]/16 bg-[#141210] px-2.5 py-1.5 text-left text-xs hover:border-[#c99f57]/45"
                  >
                    <span className="truncate font-medium text-[#ebe3d5]">{g.name}</span>
                    <span className="font-mono-num text-[10px] text-[#c99f57]">
                      {g.members.length}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Relational Graph Links */}
          <div className="border-t border-[#c99f57]/15 pt-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-[#f3ead9]">
              Graph Links ({(activeAge.edges || []).length})
            </div>
            {(activeAge.edges || []).length === 0 ? (
              <p className="text-[11px] text-[#8d806c]">
                Use the <strong>Link</strong> tool to connect depots, units, forts, and cities.
              </p>
            ) : (
              (activeAge.edges || []).map((e) => {
                const meta = RELATION_META[e.relation] || RELATION_META.supplies;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onSelect({ kind: 'edge', id: e.id })}
                    className="flex w-full items-center gap-2 border border-[#c99f57]/16 bg-[#141210] px-2 py-1.5 text-left text-[11px] hover:border-[#c99f57]/45"
                  >
                    <Link2 className="h-3 w-3 shrink-0" style={{ color: meta.color }} />
                    <span className="min-w-0 truncate text-[#cfc3b0]">
                      {resolveEntityLabel(activeAge, e.fromKind, e.fromId)} →{' '}
                      {resolveEntityLabel(activeAge, e.toKind, e.toId)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
