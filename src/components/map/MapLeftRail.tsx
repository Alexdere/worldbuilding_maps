import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  FolderKanban,
  Globe2,
  GripVertical,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Plus,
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
  NodeCategory,
  ReviewStatus,
  SelectionTarget,
} from '../../types/world';
import { polygonCentroid } from '../../utils/geo';

interface GazetteerResult {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  kind: string;
  source: string;
}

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
  onStampRealPlace: (name: string, lon: number, lat: number, category: NodeCategory) => void;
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
  { id: 'graph', label: 'Supply & Command Links', keys: ['links'] },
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
      { key: 'reviewFlags', label: 'Review Badges' },
    ],
  },
  {
    id: 'pol',
    title: 'Territory',
    items: [
      { key: 'coupledFronts', label: 'Coupled Fronts' },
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
      { key: 'links', label: 'Graph Links' },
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
  onStampRealPlace,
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

  const [catalogMode, setCatalogMode] = useState<'templates' | 'otherAges' | 'places'>('templates');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [gazetteerQuery, setGazetteerQuery] = useState('');
  const [gazetteerCategory, setGazetteerCategory] = useState<NodeCategory>('place');
  const [gazetteerResults, setGazetteerResults] = useState<GazetteerResult[]>([]);
  const [gazetteerLoading, setGazetteerLoading] = useState(false);
  const [gazetteerError, setGazetteerError] = useState<string | null>(null);
  const [sourceAgeId, setSourceAgeId] = useState<string>(
    ages.find((a) => a.id !== activeAge.id)?.id || activeAge.id
  );
  const [ageFilterKind, setAgeFilterKind] = useState<'all' | 'unit' | 'node' | 'line' | 'zone'>(
    'all'
  );

  const handleSearchGazetteer = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = gazetteerQuery.trim();
    if (q.length < 2) return;
    setGazetteerLoading(true);
    setGazetteerError(null);
    try {
      const resp = await fetch(`/api/gazetteer/search?q=${encodeURIComponent(q)}`);
      const data = (await resp.json()) as { results?: GazetteerResult[]; error?: string };
      if (!resp.ok) {
        setGazetteerError(data.error || 'Search failed.');
        setGazetteerResults([]);
      } else {
        setGazetteerResults(data.results || []);
        if (!data.results || data.results.length === 0) {
          setGazetteerError('No matching real-world locations found.');
        }
      }
    } catch {
      setGazetteerError('Could not reach open-data gazetteer.');
      setGazetteerResults([]);
    } finally {
      setGazetteerLoading(false);
    }
  };

  const flaggedItems = useMemo(() => {
    const items: Array<{
      kind: 'unit' | 'node' | 'line' | 'zone';
      id: string;
      name: string;
      status: ReviewStatus;
      note: string;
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
          lon: n.lon,
          lat: n.lat,
        });
      }
    }
    for (const l of activeAge.lines) {
      if (l.reviewStatus && l.reviewStatus !== 'canon') {
        const mid = l.pts[Math.floor(l.pts.length / 2)] || [23, 41];
        items.push({
          kind: 'line',
          id: l.id,
          name: l.label || l.category,
          status: l.reviewStatus,
          note: l.reviewNote || '',
          lon: mid[0],
          lat: mid[1],
        });
      }
    }
    for (const z of activeAge.zones) {
      if (z.reviewStatus && z.reviewStatus !== 'canon') {
        const c = polygonCentroid(z.pts || []);
        items.push({
          kind: 'zone',
          id: z.id,
          name: z.label || z.category,
          status: z.reviewStatus,
          note: z.reviewNote || '',
          lon: c[0],
          lat: c[1],
        });
      }
    }
    return items;
  }, [activeAge]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalog.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.kind.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [catalog, catalogSearch]);

  const otherAges = ages.filter((a) => a.id !== activeAge.id);
  const effectiveSourceAge =
    otherAges.find((a) => a.id === sourceAgeId) || otherAges[0] || null;

  const sourceAgeItems = useMemo(() => {
    if (!effectiveSourceAge) return [];
    const q = catalogSearch.trim().toLowerCase();
    const out: Array<{
      kind: 'unit' | 'node' | 'line' | 'zone';
      id: string;
      name: string;
      sub: string;
    }> = [];
    if (ageFilterKind === 'all' || ageFilterKind === 'unit') {
      for (const u of effectiveSourceAge.units) {
        if (!q || u.label.toLowerCase().includes(q)) {
          out.push({ kind: 'unit', id: u.id, name: u.label, sub: `${u.echelon} · ${u.side}` });
        }
      }
    }
    if (ageFilterKind === 'all' || ageFilterKind === 'node') {
      for (const n of effectiveSourceAge.nodes) {
        if (!q || n.name.toLowerCase().includes(q)) {
          out.push({ kind: 'node', id: n.id, name: n.name, sub: n.category });
        }
      }
    }
    if (ageFilterKind === 'all' || ageFilterKind === 'line') {
      for (const l of effectiveSourceAge.lines) {
        if (!q || (l.label || '').toLowerCase().includes(q)) {
          out.push({ kind: 'line', id: l.id, name: l.label || l.category, sub: l.category });
        }
      }
    }
    if (ageFilterKind === 'all' || ageFilterKind === 'zone') {
      for (const z of effectiveSourceAge.zones) {
        if (!q || (z.label || '').toLowerCase().includes(q)) {
          out.push({ kind: 'zone', id: z.id, name: z.label || z.category, sub: z.category });
        }
      }
    }
    return out.slice(0, 60);
  }, [effectiveSourceAge, catalogSearch, ageFilterKind]);

  if (collapsed) return null;

  return (
    <aside className="glass-panel absolute top-16 left-3 bottom-4 z-20 flex w-[280px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl text-[#2c2f33]">
      {/* Header + Segmented Tabs */}
      <div className="flex items-center justify-between border-b border-[#2c2f33]/10 px-3 py-2.5">
        <div className="flex items-center gap-0.5 rounded-xl bg-[#2c2f33]/6 p-0.5">
          {(
            [
              { id: 'view', label: 'Layers', Icon: Layers },
              { id: 'catalog', label: 'Library', Icon: Database },
              { id: 'review', label: 'Audit', Icon: AlertCircle },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setRailTab(id)}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                railTab === id
                  ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                  : 'text-[#5f6367] hover:text-[#2c2f33]'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          title="Close drawer"
          className="rounded-full p-1 text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* VIEW TAB */}
      {railTab === 'view' && (
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="flex w-full items-center justify-between rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]/70 px-3 py-2 text-xs text-[#5f6367] hover:border-[#8c7042]/40 hover:text-[#2c2f33] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-[#8c7042]" />
              Jump to place or unit...
            </span>
            <span className="font-mono-num text-[10px] text-[#7b7f82]">Ctrl K</span>
          </button>

          {/* 4 Core Lenses */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[#6c7074]">Map Lens</div>
            <div className="grid grid-cols-2 gap-1.5">
              {CORE_LENSES.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onApplyLens(l.id)}
                  className={`rounded-xl px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                    activeLens === l.id
                      ? 'bg-[#2c2f33] text-[#fbf9f4]'
                      : 'bg-[#fbf9f4]/65 text-[#4a4e53] hover:bg-[#fbf9f4]'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          {/* 6 Master Layer Toggles */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[#6c7074]">Visible Layers</div>
            <div className="space-y-1">
              {MASTER_BUCKETS.map((b) => {
                const anyOn = b.keys.some((k) => layers[k]);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onToggleLayerBatch(b.keys, !anyOn)}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-[#2c2f33]/5 transition-colors"
                  >
                    <span className={anyOn ? 'font-medium text-[#2c2f33]' : 'text-[#7b7f82]'}>
                      {b.label}
                    </span>
                    <span
                      className={`h-2.5 w-2.5 rounded-full transition-colors ${
                        anyOn ? 'bg-[#8c7042]' : 'border border-[#2c2f33]/25 bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fine Layers Accordion */}
          <div className="border-t border-[#2c2f33]/10 pt-2.5">
            <button
              type="button"
              onClick={() => setShowFineLayers((s) => !s)}
              className="flex w-full items-center justify-between py-1 text-[11px] font-medium text-[#6c7074] hover:text-[#2c2f33]"
            >
              <span>Individual Layers</span>
              {showFineLayers ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {showFineLayers && (
              <div className="mt-2 space-y-3">
                {FINE_GROUPS.map((grp) => (
                  <div key={grp.id}>
                    <div className="mb-1 text-[10px] font-medium text-[#7b7f82]">{grp.title}</div>
                    <div className="grid grid-cols-1 gap-0.5">
                      {grp.items.map((item) => (
                        <label
                          key={item.key}
                          className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 text-[11px] hover:bg-[#2c2f33]/5"
                        >
                          <span className={layers[item.key] ? 'text-[#2c2f33]' : 'text-[#7b7f82]'}>
                            {item.label}
                          </span>
                          <input
                            type="checkbox"
                            checked={!!layers[item.key]}
                            onChange={() => onToggleLayer(item.key)}
                            className="accent-[#8c7042]"
                          />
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

      {/* CATALOG / LIBRARY TAB */}
      {railTab === 'catalog' && (
        <div className="flex flex-1 flex-col min-h-0 px-3 py-2.5 space-y-2.5">
          <div className="flex rounded-xl bg-[#2c2f33]/6 p-0.5">
            <button
              type="button"
              onClick={() => setCatalogMode('templates')}
              className={`flex-1 rounded-lg py-1 text-[11px] font-medium transition-colors ${
                catalogMode === 'templates'
                  ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                  : 'text-[#5f6367]'
              }`}
            >
              Stamps ({catalog.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogMode('otherAges')}
              className={`flex-1 rounded-lg py-1 text-[11px] font-medium transition-colors ${
                catalogMode === 'otherAges'
                  ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                  : 'text-[#5f6367]'
              }`}
            >
              Eras ({otherAges.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogMode('places')}
              className={`flex-1 rounded-lg py-1 text-[11px] font-medium transition-colors ${
                catalogMode === 'places'
                  ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                  : 'text-[#5f6367]'
              }`}
            >
              Places
            </button>
          </div>

          {catalogMode !== 'places' && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7b7f82]" />
              <input
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search stamps or eras..."
                className="w-full rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/80 py-1.5 pl-8 pr-2.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
              />
            </div>
          )}

          {catalogMode === 'places' ? (
            <div className="flex flex-1 flex-col min-h-0 space-y-2">
              <form onSubmit={(e) => void handleSearchGazetteer(e)} className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Globe2 className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8c7042]" />
                    <input
                      value={gazetteerQuery}
                      onChange={(e) => setGazetteerQuery(e.target.value)}
                      placeholder="City, island, pass, strait…"
                      className="w-full rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/85 py-1.5 pl-8 pr-2 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={gazetteerLoading}
                    className="rounded-xl bg-[#2c2f33] px-2.5 py-1.5 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#3d4146] disabled:opacity-50"
                  >
                    {gazetteerLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Find'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#6c7074]">
                  <span>Stamp as:</span>
                  <select
                    value={gazetteerCategory}
                    onChange={(e) => setGazetteerCategory(e.target.value as NodeCategory)}
                    className="rounded-lg border border-[#2c2f33]/12 bg-[#fbf9f4] px-2 py-0.5 text-[11px] text-[#2c2f33]"
                  >
                    <option value="place">City / Town</option>
                    <option value="fort">Fortress</option>
                    <option value="base">Naval Base</option>
                    <option value="airfield">Airfield</option>
                    <option value="crossing">Crossing / Pass</option>
                    <option value="pin">Custom Pin</option>
                  </select>
                </div>
              </form>

              {gazetteerError && (
                <div className="rounded-xl bg-[#a8493c]/10 px-2.5 py-1.5 text-[11px] text-[#8f382d]">
                  {gazetteerError}
                </div>
              )}

              <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
                {gazetteerResults.map((res) => (
                  <div
                    key={res.id}
                    className="rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]/75 p-2 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#24272b]">
                          {res.name}
                        </div>
                        <div className="line-clamp-2 text-[10px] text-[#6c7074]">
                          {res.displayName}
                        </div>
                        <div className="font-mono-num text-[10px] text-[#7b6137] mt-0.5">
                          {res.lat.toFixed(3)}°N, {res.lon.toFixed(3)}°E
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => onFlyTo(res.lon, res.lat, 5.2)}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#2c2f33]/14 py-1 text-[10.5px] font-medium text-[#2c2f33] hover:bg-[#2c2f33]/6"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>Fly To</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onStampRealPlace(res.name, res.lon, res.lat, gazetteerCategory);
                          onFlyTo(res.lon, res.lat, 5.2);
                        }}
                        className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#8c7042] py-1 text-[10.5px] font-medium text-[#faf7f0] hover:bg-[#755c35]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Stamp</span>
                      </button>
                    </div>
                  </div>
                ))}
                {gazetteerResults.length === 0 && !gazetteerError && (
                  <div className="rounded-xl bg-[#fbf9f4]/60 px-3 py-4 text-center text-[11px] text-[#7b7f82] leading-relaxed">
                    Search any real-world location via open data (OpenStreetMap ODbL) to fly to its
                    exact coordinates and stamp it onto your stylized maps.
                  </div>
                )}
              </div>
            </div>
          ) : catalogMode === 'templates' ? (
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
              {filteredCatalog.map((item) => {
                const isStamping = activeStampId === item.id;
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/x-thrace-atlas',
                        JSON.stringify({ source: 'catalog', catalogId: item.id })
                      );
                    }}
                    className={`group flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-colors ${
                      isStamping
                        ? 'border-[#8c7042] bg-[#8c7042]/14'
                        : 'border-[#2c2f33]/10 bg-[#fbf9f4]/65 hover:bg-[#fbf9f4]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 text-[#9b9d9f] cursor-grab" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[#2c2f33]">
                          {item.name}
                        </div>
                        <div className="truncate text-[10px] text-[#6c7074]">
                          {item.kind === 'unit'
                            ? `${item.template.echelon || 'Unit'} · ${item.template.side}`
                            : item.template.category}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartStamp(item)}
                        title="Click map to stamp copies"
                        className={`rounded-lg p-1 transition-colors ${
                          isStamping
                            ? 'bg-[#8c7042] text-[#fbf9f4]'
                            : 'text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
                        }`}
                      >
                        <Stamp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCatalogItem(item.id)}
                        title="Remove from library"
                        className="rounded-lg p-1 text-[#9b9d9f] opacity-0 group-hover:opacity-100 hover:text-[#a8493c]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {filteredCatalog.length === 0 && (
                <div className="py-8 text-center text-xs text-[#7b7f82]">
                  Select any unit or node on the map and save it to your reusable library.
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-1 flex-col min-h-0 space-y-2">
              {otherAges.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#7b7f82]">
                  Create another Age from the top-left bar to drag items across eras.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={effectiveSourceAge?.id || ''}
                      onChange={(e) => setSourceAgeId(e.target.value)}
                      className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/80 px-2 py-1 text-[11px] text-[#2c2f33]"
                    >
                      {otherAges.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={ageFilterKind}
                      onChange={(e) =>
                        setAgeFilterKind(
                          e.target.value as 'all' | 'unit' | 'node' | 'line' | 'zone'
                        )
                      }
                      className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/80 px-2 py-1 text-[11px] text-[#2c2f33]"
                    >
                      <option value="all">All types</option>
                      <option value="unit">Units</option>
                      <option value="node">Nodes</option>
                      <option value="line">Lines</option>
                      <option value="zone">Zones</option>
                    </select>
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
                    {sourceAgeItems.map((it) => (
                      <div
                        key={`${it.kind}-${it.id}`}
                        draggable
                        onDragStart={(e) => {
                          if (!effectiveSourceAge) return;
                          e.dataTransfer.setData(
                            'application/x-thrace-atlas',
                            JSON.stringify({
                              source: 'age',
                              sourceAgeId: effectiveSourceAge.id,
                              kind: it.kind,
                              entityId: it.id,
                            })
                          );
                        }}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]/65 px-2.5 py-1.5 hover:bg-[#fbf9f4]"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-[#2c2f33]">
                            {it.name}
                          </div>
                          <div className="truncate text-[10px] text-[#7b7f82]">{it.sub}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            effectiveSourceAge &&
                            onPullFromAge(effectiveSourceAge.id, it.kind, it.id)
                          }
                          title="Copy into current Age"
                          className="rounded-lg p-1 text-[#7b6137] hover:bg-[#8c7042]/14"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* AUDIT TAB */}
      {railTab === 'review' && (
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#6c7074]">
                Uncertain / Flagged ({flaggedItems.length})
              </span>
              <button
                type="button"
                onClick={onToggleFlagFocus}
                className={`rounded-lg px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  highlightFlaggedOnly
                    ? 'bg-[#8c7042] text-[#fbf9f4]'
                    : 'bg-[#2c2f33]/8 text-[#4a4e53] hover:text-[#2c2f33]'
                }`}
              >
                {highlightFlaggedOnly ? 'Showing flagged' : 'Isolate'}
              </button>
            </div>

            {flaggedItems.length === 0 ? (
              <div className="rounded-xl bg-[#fbf9f4]/60 px-3 py-4 text-center text-[11px] text-[#7b7f82]">
                Nothing flagged in this Age.
              </div>
            ) : (
              <div className="space-y-1.5">
                {flaggedItems.map((it) => (
                  <div
                    key={`${it.kind}-${it.id}`}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]/75 px-2.5 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onFlyTo(it.lon, it.lat, 10);
                        onSelect({ kind: it.kind, id: it.id } as SelectionTarget);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-xs font-medium text-[#2c2f33]">{it.name}</div>
                      <div className="text-[10px] text-[#7b6137]">
                        {REVIEW_STATUS_META[it.status]?.label || it.status}
                        {it.note ? ` · ${it.note}` : ''}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveReview(it.kind, it.id)}
                      title="Mark confirmed canon"
                      className="rounded-lg p-1 text-[#4c7a5c] hover:bg-[#4c7a5c]/12"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active Groups */}
          <div className="border-t border-[#2c2f33]/10 pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#6c7074]">
              <FolderKanban className="h-3.5 w-3.5 text-[#8c7042]" />
              <span>Groups ({(activeAge.groups || []).length})</span>
            </div>
            {(activeAge.groups || []).length === 0 ? (
              <div className="text-[11px] text-[#7b7f82]">
                Shift+Drag on the map and press G to group units or cities.
              </div>
            ) : (
              <div className="space-y-1">
                {(activeAge.groups || []).map((g) => {
                  const sum = computeGroupSummary(g, activeAge);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        onSelect({ kind: 'group', id: g.id });
                        if (sum.centroid) onFlyTo(sum.centroid[0], sum.centroid[1], 9);
                      }}
                      className="flex w-full items-center justify-between rounded-xl bg-[#fbf9f4]/70 px-2.5 py-1.5 text-left text-xs hover:bg-[#fbf9f4]"
                    >
                      <span className="truncate font-medium text-[#2c2f33]">{g.name}</span>
                      <span className="font-mono-num text-[10px] text-[#7b7f82]">
                        {g.members.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Graph Links */}
          <div className="border-t border-[#2c2f33]/10 pt-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#6c7074]">
              <Link2 className="h-3.5 w-3.5 text-[#51686a]" />
              <span>Links ({(activeAge.edges || []).length})</span>
            </div>
            <div className="space-y-1">
              {(activeAge.edges || []).map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onSelect({ kind: 'edge', id: e.id })}
                  className="flex w-full items-center justify-between gap-2 rounded-xl bg-[#fbf9f4]/70 px-2.5 py-1.5 text-left text-[11px] hover:bg-[#fbf9f4]"
                >
                  <span className="truncate text-[#2c2f33]">
                    {resolveEntityLabel(activeAge, e.fromKind, e.fromId)} →{' '}
                    {resolveEntityLabel(activeAge, e.toKind, e.toId)}
                  </span>
                  <span className="shrink-0 text-[10px] text-[#51686a]">
                    {RELATION_META[e.relation]?.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
