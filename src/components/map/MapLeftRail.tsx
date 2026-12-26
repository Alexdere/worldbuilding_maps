import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  Eye,
  EyeOff,
  FolderKanban,
  Globe2,
  GripHorizontal,
  GripVertical,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import { REVIEW_STATUS_META } from '../../data/seedWorld';
import { RELATION_META, resolveEntityLabel } from '../../engine/graph';
import { computeGroupSummary } from '../../engine/math';
import { useFloatingWindow } from '../../hooks/useFloatingWindow';
import type {
  AgeEra,
  CatalogItem,
  CustomLayerPreset,
  LayerKey,
  LensId,
  NodeCategory,
  ReviewStatus,
  SelectionTarget,
} from '../../types/world';
import { polygonCentroid } from '../../utils/geo';
import { FloatingWindowHandles } from '../ui/FloatingWindowHandles';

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
  customLayerPresets?: CustomLayerPreset[];
  activeCustomPresetId?: string | null;
  activeStampId: string | null;
  highlightFlaggedOnly: boolean;
  onApplyLens: (lens: LensId) => void;
  onShowAllLayers?: () => void;
  onResetBaseLayers?: () => void;
  onApplyCustomLayerPreset?: (preset: CustomLayerPreset) => void;
  onSaveCustomLayerPreset?: (name: string, overwriteId?: string) => void;
  onDeleteCustomLayerPreset?: (id: string) => void;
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
  customLayerPresets = [],
  activeCustomPresetId = null,
  activeStampId,
  highlightFlaggedOnly,
  onApplyLens,
  onShowAllLayers,
  onResetBaseLayers,
  onApplyCustomLayerPreset,
  onSaveCustomLayerPreset,
  onDeleteCustomLayerPreset,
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
  const [showFineLayers, setShowFineLayers] = useState(true);
  const [layerSearch, setLayerSearch] = useState('');
  const [savingPresetOpen, setSavingPresetOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');

  const win = useFloatingWindow({
    id: 'layers-rail',
    defaultAnchor: 'top-left',
    defaultWidth: 304,
    defaultHeight: 'fill',
    minWidth: 268,
    maxWidth: 560,
    minHeight: 240,
    topOffset: 112,
    bottomOffset: 56,
    leftOffset: 12,
    baseZIndex: 28,
  });

  const allLayerKeys = useMemo(
    () => Array.from(new Set(FINE_GROUPS.flatMap((g) => g.items.map((it) => it.key)))),
    []
  );
  const enabledLayerCount = useMemo(
    () => allLayerKeys.filter((k) => Boolean(layers[k])).length,
    [allLayerKeys, layers]
  );

  // Live entity counts per layer so users immediately see what each layer holds
  const layerEntityCounts = useMemo<Partial<Record<LayerKey, number>>>(() => {
    const counts: Partial<Record<LayerKey, number>> = {
      units: activeAge.units.length,
      groups: (activeAge.groups || []).length,
      links: (activeAge.edges || []).length,
      coupledFronts: (activeAge.coupledFronts || []).length,
      regions: (activeAge.regions || []).length,
      powers: (activeAge.powers || []).length,
    };
    const inc = (k: LayerKey) => {
      counts[k] = (counts[k] || 0) + 1;
    };
    for (const n of activeAge.nodes) {
      if (n.category === 'place') inc('places');
      else if (n.category === 'base') inc('bases');
      else if (n.category === 'fort') inc('forts');
      else if (n.category === 'airfield') inc('air');
      else if (n.category === 'industry') inc('ind');
      else if (n.category === 'oil') inc('oil');
      else if (n.category === 'depot') inc('serv');
      else if (n.category === 'site') inc('sites');
      else if (n.category === 'crossing') inc('cross');
      else if (n.category === 'mine') inc('mines');
      else if (n.category === 'story') inc('story');
      else if (n.category === 'fourthSeal') inc('fourth');
      else if (n.category === 'housePost') inc('houses');
      else if (n.category === 'pin') inc('pins');
    }
    for (const l of activeAge.lines) {
      if (l.category === 'front') inc('fronts');
      else if (l.category === 'axis') inc('axis');
      else if (l.category === 'supply') inc('supply');
      else if (l.category === 'border') inc('borders');
      else if (l.category === 'rail') inc('rail');
      else if (l.category === 'route') inc('routes');
      else if (l.category === 'cargo') inc('cargo');
      else if (l.category === 'oilFlow') inc('oil');
      else if (l.category === 'fourthPack') inc('fourth');
      else if (l.category === 'houseLine') inc('houses');
      else if (l.category === 'draftLine') inc('drafts');
    }
    for (const z of activeAge.zones) {
      if (z.category === 'tier') inc('tiers');
      else if (z.category === 'agri') inc('agri');
      else if (z.category === 'zone') inc('zones');
      else if (z.category === 'legion') inc('legions');
      else if (z.category === 'fourthZone') inc('fourth');
    }
    return counts;
  }, [activeAge]);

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
    <aside
      {...win.focusProps}
      style={win.containerStyle}
      className="glass-panel dark-adapt-ui flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl border border-[#2c2f33]/12 text-[#2c2f33] shadow-xl dark:border-slate-300/15 dark:text-slate-100"
    >
      <FloatingWindowHandles onResizeStart={win.startResize} disabled={win.minimized} />
      {/* Draggable Header + Segmented Tabs */}
      <div
        {...win.dragHandleProps}
        title="Drag to move · Double-click to reset position"
        className="flex items-center justify-between gap-1 border-b border-[#2c2f33]/10 px-2.5 py-2 cursor-grab active:cursor-grabbing select-none dark:border-white/10"
      >
        {win.minimized ? (
          <div className="flex min-w-0 items-center gap-1.5 pl-0.5 text-[11px] font-semibold">
            <Layers className="h-3.5 w-3.5 shrink-0 text-[#8c7042] dark:text-[#e6c580]" />
            <span className="truncate">Layers</span>
            <span className="font-mono-num rounded bg-[#8c7042]/15 px-1.5 py-0.5 text-[9.5px] text-[#6e542a] dark:bg-[#c9b07d]/20 dark:text-[#e6c580]">
              {enabledLayerCount}/{allLayerKeys.length}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-0.5 rounded-xl bg-[#2c2f33]/6 p-0.5 dark:bg-white/8">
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
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  railTab === id
                    ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'text-[#5f6367] hover:text-[#2c2f33] dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-0.5 shrink-0">
          <GripHorizontal className="h-3.5 w-3.5 text-[#7b7f82] opacity-50 dark:text-slate-400" />
          {win.isCustomized && (
            <button
              type="button"
              onClick={win.resetWindow}
              title="Reset drawer position & size"
              className="rounded-full p-1 text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={win.toggleMinimized}
            title={win.minimized ? 'Restore drawer' : 'Minimize drawer'}
            className="rounded-full p-1 text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
          >
            {win.minimized ? <Maximize2 className="h-3 w-3" /> : <Minimize2 className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Close drawer"
            className="rounded-full p-1 text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* VIEW / LAYERS TAB */}
      {!win.minimized && railTab === 'view' && (
        <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-3">
          {/* Quick Jump */}
          <button
            type="button"
            onClick={onOpenQuickJump}
            className="flex w-full items-center justify-between rounded-xl border border-[#2c2f33]/10 bg-[#fbf9f4]/75 px-3 py-1.5 text-xs text-[#5f6367] hover:border-[#8c7042]/45 hover:text-[#2c2f33] dark:border-slate-700 dark:bg-slate-900/75 dark:text-slate-300 dark:hover:border-[#c9b07d]/50 dark:hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-[#8c7042] dark:text-[#dcc696]" />
              Jump to place or unit…
            </span>
            <span className="font-mono-num text-[10px] text-[#7b7f82] dark:text-slate-400">Ctrl K</span>
          </button>

          {/* Instant Layer Bar: Show All / Base Only / Save Current Set */}
          <div className="rounded-xl border border-[#8c7042]/25 bg-[#faf4e8]/80 p-2 dark:border-[#c9b07d]/25 dark:bg-[#1a222f]/80">
            <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
              <span className="font-bold uppercase tracking-wider text-[#6e542a] dark:text-[#e6c580]">
                Quick Layer Controls
              </span>
              <span className="font-mono-num font-semibold text-[#5a5f64] dark:text-slate-300">
                {enabledLayerCount}/{allLayerKeys.length} on
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() =>
                  onShowAllLayers
                    ? onShowAllLayers()
                    : onToggleLayerBatch(allLayerKeys, true)
                }
                title="Turn ON every single map layer at once"
                className="flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[10.5px] font-semibold text-white shadow-xs transition hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
              >
                <Eye className="h-3 w-3" />
                <span>Show All</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onResetBaseLayers
                    ? onResetBaseLayers()
                    : onApplyLens('bare')
                }
                title="Show only clean base geography (relief, rivers, cities, borders)"
                className="flex items-center justify-center gap-1 rounded-lg border border-[#2c2f33]/14 bg-white/85 px-2 py-1.5 text-[10.5px] font-semibold text-[#2c2f33] hover:border-[#8c7042] dark:border-slate-700 dark:bg-slate-800/85 dark:text-slate-100"
              >
                <EyeOff className="h-3 w-3" />
                <span>Base Only</span>
              </button>
              <button
                type="button"
                onClick={() => setSavingPresetOpen((v) => !v)}
                title="Save your current enabled layers as a reusable custom layer set"
                className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[10.5px] font-semibold transition ${
                  savingPresetOpen
                    ? 'border-[#8c7042] bg-[#8c7042] text-white dark:border-[#c9b07d] dark:bg-[#c9b07d] dark:text-[#11161d]'
                    : 'border-[#8c7042]/35 bg-[#8c7042]/12 text-[#6e542a] hover:bg-[#8c7042]/20 dark:border-[#c9b07d]/35 dark:bg-[#c9b07d]/15 dark:text-[#f0ddb4]'
                }`}
              >
                <Save className="h-3 w-3" />
                <span>Save Set</span>
              </button>
            </div>

            {savingPresetOpen && onSaveCustomLayerPreset && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const label = newPresetName.trim();
                  if (!label) return;
                  onSaveCustomLayerPreset(label);
                  setNewPresetName('');
                  setSavingPresetOpen(false);
                }}
                className="mt-2 flex items-center gap-1.5 border-t border-[#8c7042]/20 pt-2 dark:border-white/10"
              >
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  placeholder="Name this layer set (e.g. Rail & Forts)…"
                  className="min-w-0 flex-1 rounded-lg border border-[#2c2f33]/18 bg-white px-2 py-1 text-[11px] text-[#1f2326] focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={!newPresetName.trim()}
                  className="shrink-0 rounded-lg bg-[#2c2f33] px-2.5 py-1 text-[10.5px] font-semibold text-white disabled:opacity-40 dark:bg-[#c9b07d] dark:text-[#11161d]"
                >
                  Save
                </button>
              </form>
            )}
          </div>

          {/* Saved Custom Layer Sets (Stored Right Inside Layers) */}
          {customLayerPresets.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[#6c7074] dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Bookmark className="h-3 w-3 text-[#8c7042] dark:text-[#dcc696]" />
                  <span>Saved Custom Sets ({customLayerPresets.length})</span>
                </span>
              </div>
              <div className="space-y-1">
                {customLayerPresets.map((preset) => {
                  const active = activeCustomPresetId === preset.id;
                  const onCount = Object.values(preset.layers).filter(Boolean).length;
                  return (
                    <div
                      key={preset.id}
                      className={`group flex items-center justify-between gap-1 rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                        active
                          ? 'border-emerald-600/50 bg-emerald-600/14 text-emerald-950 dark:border-emerald-400/45 dark:bg-emerald-500/18 dark:text-emerald-100'
                          : 'border-[#2c2f33]/12 bg-[#fbf9f4]/75 text-[#2c2f33] hover:border-[#8c7042]/45 dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onApplyCustomLayerPreset?.(preset)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <span className="truncate font-semibold">{preset.name}</span>
                        <span className="shrink-0 font-mono-num text-[10px] opacity-75">
                          {onCount} on
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {onSaveCustomLayerPreset && (
                          <button
                            type="button"
                            onClick={() => onSaveCustomLayerPreset(preset.name, preset.id)}
                            title="Overwrite this saved set with your current enabled layers"
                            className="rounded p-1 text-[#6c7074] hover:bg-black/8 hover:text-[#2c2f33] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                        )}
                        {onDeleteCustomLayerPreset && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomLayerPreset(preset.id)}
                            title="Delete saved layer set"
                            className="rounded p-1 text-[#6c7074] hover:bg-rose-500/15 hover:text-rose-700 dark:text-slate-400 dark:hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4 Core Lenses */}
          <div>
            <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#6c7074] dark:text-slate-400">
              Built-in Lenses
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {CORE_LENSES.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onApplyLens(l.id)}
                  className={`rounded-xl border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors ${
                    activeLens === l.id && !activeCustomPresetId
                      ? 'border-[#2c2f33] bg-[#2c2f33] text-[#fbf9f4] dark:border-[#c9b07d] dark:bg-[#c9b07d] dark:text-[#11161d]'
                      : 'border-[#2c2f33]/10 bg-[#fbf9f4]/70 text-[#4a4e53] hover:bg-[#fbf9f4] dark:border-slate-700/80 dark:bg-slate-900/65 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          {/* 6 Quick Layer Bundles */}
          <div>
            <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#6c7074] dark:text-slate-400">
              Quick Bundles
            </div>
            <div className="space-y-1">
              {MASTER_BUCKETS.map((b) => {
                const onInBucket = b.keys.filter((k) => layers[k]).length;
                const allOn = onInBucket === b.keys.length;
                const anyOn = onInBucket > 0;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onToggleLayerBatch(b.keys, !allOn)}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs hover:bg-[#2c2f33]/6 dark:hover:bg-white/8 transition-colors"
                  >
                    <span
                      className={
                        anyOn
                          ? 'font-medium text-[#2c2f33] dark:text-slate-100'
                          : 'text-[#7b7f82] dark:text-slate-400'
                      }
                    >
                      {b.label}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="font-mono-num text-[10px] text-[#7b7f82] dark:text-slate-400">
                        {onInBucket}/{b.keys.length}
                      </span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full transition-colors ${
                          allOn
                            ? 'bg-emerald-600 dark:bg-emerald-400'
                            : anyOn
                              ? 'bg-[#8c7042] dark:bg-[#d4a962]'
                              : 'border border-[#2c2f33]/25 bg-transparent dark:border-slate-500'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Searchable Fine Layers Accordion */}
          <div className="border-t border-[#2c2f33]/10 pt-2.5 dark:border-white/10">
            <button
              type="button"
              onClick={() => setShowFineLayers((s) => !s)}
              className="flex w-full items-center justify-between py-1 text-[10.5px] font-bold uppercase tracking-wider text-[#6c7074] hover:text-[#2c2f33] dark:text-slate-400 dark:hover:text-white"
            >
              <span>Individual Layers ({allLayerKeys.length})</span>
              {showFineLayers ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {showFineLayers && (
              <div className="mt-2 space-y-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#7b7f82] dark:text-slate-400" />
                  <input
                    type="text"
                    value={layerSearch}
                    onChange={(e) => setLayerSearch(e.target.value)}
                    placeholder="Filter layers (rail, oil, fort, story)…"
                    className="w-full rounded-lg border border-[#2c2f33]/14 bg-white/85 py-1 pl-7 pr-2 text-[11px] text-[#212529] placeholder:text-[#868a8e] focus:border-[#8c7042] focus:outline-none dark:border-slate-700 dark:bg-slate-900/85 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>

                {FINE_GROUPS.map((grp) => {
                  const q = layerSearch.trim().toLowerCase();
                  const visibleItems = q
                    ? grp.items.filter(
                        (it) =>
                          it.label.toLowerCase().includes(q) ||
                          it.key.toLowerCase().includes(q) ||
                          grp.title.toLowerCase().includes(q)
                      )
                    : grp.items;
                  if (visibleItems.length === 0) return null;
                  const grpKeys = visibleItems.map((it) => it.key);
                  return (
                    <div key={grp.id}>
                      <div className="mb-1 flex items-center justify-between px-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#7b7f82] dark:text-slate-400">
                          {grp.title}
                        </span>
                        <div className="flex items-center gap-1 text-[9.5px] font-semibold">
                          <button
                            type="button"
                            onClick={() => onToggleLayerBatch(grpKeys, true)}
                            className="rounded px-1 py-0.5 text-emerald-700 hover:bg-emerald-600/12 dark:text-emerald-300"
                          >
                            All
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleLayerBatch(grpKeys, false)}
                            className="rounded px-1 py-0.5 text-[#7b7f82] hover:bg-black/8 dark:text-slate-400 dark:hover:bg-white/10"
                          >
                            Off
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-0.5">
                        {visibleItems.map((item) => {
                          const cnt = layerEntityCounts[item.key];
                          return (
                            <label
                              key={item.key}
                              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 text-[11px] hover:bg-[#2c2f33]/6 dark:hover:bg-white/8"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className={
                                    layers[item.key]
                                      ? 'font-medium text-[#2c2f33] dark:text-slate-100'
                                      : 'text-[#7b7f82] dark:text-slate-400'
                                  }
                                >
                                  {item.label}
                                </span>
                                {cnt !== undefined && cnt > 0 && (
                                  <span className="rounded bg-[#2c2f33]/8 px-1 font-mono-num text-[9.5px] text-[#5f6367] dark:bg-white/10 dark:text-slate-300">
                                    {cnt}
                                  </span>
                                )}
                              </span>
                              <input
                                type="checkbox"
                                checked={!!layers[item.key]}
                                onChange={() => onToggleLayer(item.key)}
                                className="h-3.5 w-3.5 accent-emerald-600"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CATALOG / LIBRARY TAB */}
      {!win.minimized && railTab === 'catalog' && (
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
      {!win.minimized && railTab === 'review' && (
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
