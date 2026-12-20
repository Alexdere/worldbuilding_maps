import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgeSwitcherBar } from './components/map/AgeSwitcherBar';
import { CreateAgeModal } from './components/map/CreateAgeModal';
import { EntityInspector } from './components/map/EntityInspector';
import { LocalPlanModal } from './components/map/LocalPlanModal';
import { MapLeftRail } from './components/map/MapLeftRail';
import { MapStyleSwitcher } from './components/map/MapStyleSwitcher';
import {
  SituationMapCanvas,
  type CanvasDropPayload,
  type SituationMapHandle,
} from './components/map/SituationMapCanvas';
import { VerdBar } from './components/map/VerdBar';
import { Omnibar } from './components/Omnibar';
import { ScenarioPlayer } from './components/scenario/ScenarioPlayer';
import { PowersTechStudio } from './components/studios/PowersTechStudio';
import { RegionsOobStudio } from './components/studios/RegionsOobStudio';
import { SettingsStudio } from './components/studios/SettingsStudio';
import { TimelineStudio } from './components/studios/TimelineStudio';
import { WorldFileModal } from './components/WorldFileModal';
import {
  createInitialLayers,
  FACTION_LABELS,
  LENS_PRESETS,
  MAP_STYLE_META,
} from './data/seedWorld';
import {
  DEFAULT_RUNTIME_CONFIG,
  loadRuntimeConfig,
  saveRuntimeConfig,
  type PerfTelemetry,
  type RuntimeConfig,
} from './engine/config';
import type { KernelUiAction } from './engine/kernel';
import { clearBaseMapCache } from './engine/mapRenderer';
import { useWorldStore } from './hooks/useWorldStore';
import type {
  CatalogItem,
  EntityRef,
  FactionId,
  GraphEntityKind,
  GroupKind,
  LayerKey,
  LensId,
  LineCategory,
  LonLat,
  MapStyleId,
  MapTool,
  NodeCategory,
  RelationType,
  SelectionTarget,
  WorkspaceTab,
  ZoneCategory,
} from './types/world';

const NODE_TO_LAYER: Record<NodeCategory, LayerKey> = {
  place: 'places',
  base: 'bases',
  fort: 'forts',
  airfield: 'air',
  industry: 'ind',
  oil: 'oil',
  depot: 'serv',
  site: 'sites',
  crossing: 'cross',
  mine: 'mines',
  story: 'story',
  fourthSeal: 'fourth',
  housePost: 'houses',
  pin: 'pins',
};

const LINE_TO_LAYER: Record<LineCategory, LayerKey> = {
  front: 'fronts',
  axis: 'axis',
  supply: 'supply',
  border: 'borders',
  rail: 'rail',
  route: 'routes',
  cargo: 'cargo',
  oilFlow: 'oil',
  fourthPack: 'fourth',
  houseLine: 'houses',
  draftLine: 'drafts',
};

const ZONE_TO_LAYER: Record<ZoneCategory, LayerKey> = {
  tier: 'tiers',
  agri: 'agri',
  zone: 'zones',
  legion: 'legions',
  fourthZone: 'fourth',
};

const NAV_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'map', label: 'Map' },
  { id: 'powers', label: 'Powers' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'regions', label: 'Regions' },
  { id: 'settings', label: 'Settings' },
];

const MAP_STYLE_ORDER: MapStyleId[] = ['maritime', 'biome', 'resource', 'gallery', 'tactical'];

const KEY_TO_TOOL: Record<string, MapTool> = {
  '1': 'select',
  '2': 'boxSelect',
  '3': 'place',
  '4': 'drawLine',
  '5': 'drawZone',
  '6': 'link',
  '7': 'measure',
};

export default function App() {
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const mapRef = useRef<SituationMapHandle>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('map');
  const [settingsInitialSection, setSettingsInitialSection] = useState<
    'theater' | 'growth' | 'topology' | 'api' | 'debug'
  >('theater');

  const openSettingsSection = useCallback(
    (sec: 'theater' | 'growth' | 'topology' | 'api' | 'debug') => {
      setSettingsInitialSection(sec);
      setActiveTab('settings');
    },
    []
  );

  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig>(() => loadRuntimeConfig());
  const [perfTelemetry, setPerfTelemetry] = useState<PerfTelemetry | null>(null);
  const [cacheEpoch, setCacheEpoch] = useState(0);
  const [verdFocusSignal, setVerdFocusSignal] = useState(0);

  const handleUpdateRuntimeConfig = useCallback((patch: Partial<RuntimeConfig>) => {
    setRuntimeConfig((prev) => {
      const next = { ...prev, ...patch };
      saveRuntimeConfig(next);
      return next;
    });
  }, []);

  const handleResetRuntimeConfig = useCallback(() => {
    saveRuntimeConfig(DEFAULT_RUNTIME_CONFIG);
    setRuntimeConfig(DEFAULT_RUNTIME_CONFIG);
    clearBaseMapCache();
    setCacheEpoch((n) => n + 1);
    notify('Runtime constants restored to defaults');
  }, [notify]);

  const handleRebuildMapCache = useCallback(() => {
    clearBaseMapCache();
    setCacheEpoch((n) => n + 1);
    notify('Cleared & rebuilt pre-baked map cache');
  }, [notify]);

  const apiFlyTo = useCallback((lon: number, lat: number, zoom: number) => {
    setActiveTab('map');
    window.setTimeout(() => {
      mapRef.current?.flyTo(lon, lat, zoom);
    }, 40);
  }, []);

  const store = useWorldStore(notify, apiFlyTo);
  const { world, activeAge } = store;

  const [layers, setLayers] = useState<Record<LayerKey, boolean>>(() =>
    createInitialLayers('operational')
  );
  const [activeLens, setActiveLens] = useState<LensId | 'custom'>('operational');
  const [mapStyle, setMapStyle] = useState<MapStyleId>('maritime');
  const [galleryClean, setGalleryClean] = useState(false);
  // Collapsed by default so the entire viewport is pure uninterrupted map!
  const [railCollapsed, setRailCollapsed] = useState(true);

  const [tool, setTool] = useState<MapTool>('select');
  const [placeKind, setPlaceKind] = useState<NodeCategory | 'unit'>('unit');
  const [activeStampItem, setActiveStampItem] = useState<CatalogItem | null>(null);
  const [drawLineCategory, setDrawLineCategory] = useState<LineCategory>('front');
  const [drawZoneCategory, setDrawZoneCategory] = useState<ZoneCategory>('zone');
  const [drawCoupledFrontMode, setDrawCoupledFrontMode] = useState(false);
  const [drawFaction, setDrawFaction] = useState<string>('compact');
  const [drawRightFaction, setDrawRightFaction] = useState<FactionId>('triad');
  const [linkRelation, setLinkRelation] = useState<RelationType>('supplies');

  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [multiSelection, setMultiSelection] = useState<EntityRef[]>([]);
  const [highlightFlaggedOnly, setHighlightFlaggedOnly] = useState(false);

  const [openPlanId, setOpenPlanId] = useState<string | null>(null);
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [createAgeOpen, setCreateAgeOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [scenarioPlayerOpen, setScenarioPlayerOpen] = useState(false);
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);

  const effectiveLayers = useMemo(() => {
    if (!(mapStyle === 'gallery' && galleryClean)) return layers;
    const clean = { ...layers };
    for (const k of Object.keys(clean) as LayerKey[]) {
      clean[k] = k === 'relief' || k === 'hydro' || k === 'worldBorders' || k === 'places';
    }
    return clean;
  }, [layers, mapStyle, galleryClean]);

  const flaggedCount = useMemo(() => {
    let n = 0;
    for (const u of activeAge.units) if (u.reviewStatus && u.reviewStatus !== 'canon') n++;
    for (const nd of activeAge.nodes) if (nd.reviewStatus && nd.reviewStatus !== 'canon') n++;
    for (const l of activeAge.lines) if (l.reviewStatus && l.reviewStatus !== 'canon') n++;
    for (const z of activeAge.zones) if (z.reviewStatus && z.reviewStatus !== 'canon') n++;
    return n;
  }, [activeAge]);

  const proposalCount = (world.proposals || []).length;

  useEffect(() => {
    setSelection(null);
    setMultiSelection([]);
  }, [world.id, world.activeAgeId]);

  const ensureLayerOn = useCallback((key: LayerKey) => {
    setLayers((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const handleGroupMultiSelection = useCallback(() => {
    if (multiSelection.length < 2) return;
    const unitCount = multiSelection.filter((m) => m.kind === 'unit').length;
    const nodeCount = multiSelection.filter((m) => m.kind === 'node').length;
    const kind: GroupKind = unitCount >= nodeCount ? 'formation' : 'district';

    const factionCounts: Record<string, number> = {};
    for (const ref of multiSelection) {
      if (ref.kind === 'unit') {
        const u = activeAge.units.find((x) => x.id === ref.id);
        if (u?.side) factionCounts[u.side] = (factionCounts[u.side] || 0) + 1;
      } else {
        const n = activeAge.nodes.find((x) => x.id === ref.id);
        if (n?.faction) factionCounts[n.faction] = (factionCounts[n.faction] || 0) + 1;
      }
    }
    const dominantSide = (Object.entries(factionCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
      'compact') as FactionId;

    const labelPrefix = kind === 'formation' ? 'Battle Group' : 'District';
    const created = store.createGroup(
      multiSelection,
      `${labelPrefix} (${multiSelection.length})`,
      kind,
      dominantSide
    );
    ensureLayerOn('groups');
    setSelection({ kind: 'group', id: created.id });
    setMultiSelection([]);
    setTool('select');
  }, [multiSelection, activeAge.units, activeAge.nodes, store, ensureLayerOn]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (!inField && e.key === '/')) {
        e.preventDefault();
        if (activeTab === 'map' && !scenarioPlayerOpen) {
          setVerdFocusSignal((n) => n + 1);
        } else {
          setCommandPaletteOpen((prev) => !prev);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inField) {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inField) {
        e.preventDefault();
        store.redo();
      } else if (
        !inField &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !commandPaletteOpen &&
        !openPlanId &&
        !createAgeOpen &&
        !fileModalOpen
      ) {
        const keyLower = e.key.toLowerCase();
        if (activeTab === 'map' && !scenarioPlayerOpen && KEY_TO_TOOL[e.key]) {
          e.preventDefault();
          const nextTool = KEY_TO_TOOL[e.key];
          setTool(nextTool);
          setActiveStampItem(null);
          if (nextTool === 'link') ensureLayerOn('links');
          return;
        }
        if (activeTab === 'map' && !scenarioPlayerOpen && e.key === '0') {
          e.preventDefault();
          mapRef.current?.flyTo(18.0, 36.5, 0.65);
          return;
        }
        if (keyLower === 'm') {
          e.preventDefault();
          setMapStyle((prev) => {
            const idx = MAP_STYLE_ORDER.indexOf(prev);
            const next = MAP_STYLE_ORDER[(idx + 1) % MAP_STYLE_ORDER.length];
            notify(`Map style: ${MAP_STYLE_META[next].name}`);
            return next;
          });
          return;
        }
        if (keyLower === 'p') {
          e.preventDefault();
          setScenarioPlayerOpen((prev) => {
            if (!prev) setActiveScenarioId(world.scenarios[0]?.id || null);
            return !prev;
          });
          return;
        }
        if (keyLower === 'g' && multiSelection.length >= 2) {
          e.preventDefault();
          handleGroupMultiSelection();
          return;
        }
      }

      if (e.key === 'Escape') {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
        else if (openPlanId) setOpenPlanId(null);
        else if (createAgeOpen) setCreateAgeOpen(false);
        else if (fileModalOpen) setFileModalOpen(false);
        else if (multiSelection.length > 0) setMultiSelection([]);
        else if (tool !== 'select') {
          mapRef.current?.cancelActiveDrawing();
          setTool('select');
          setActiveStampItem(null);
        } else if (selection) {
          setSelection(null);
        } else if (!railCollapsed) {
          setRailCollapsed(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    store,
    activeTab,
    scenarioPlayerOpen,
    commandPaletteOpen,
    openPlanId,
    createAgeOpen,
    fileModalOpen,
    multiSelection.length,
    tool,
    selection,
    railCollapsed,
    world.scenarios,
    ensureLayerOn,
    notify,
    handleGroupMultiSelection,
  ]);

  const applyLens = (lens: LensId) => {
    const activeSet = new Set(LENS_PRESETS[lens]);
    setLayers((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next) as LayerKey[]) {
        next[k] = activeSet.has(k);
      }
      return next;
    });
    setActiveLens(lens);
  };

  const toggleLayer = (key: LayerKey) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
    setActiveLens('custom');
  };

  const toggleLayerBatch = (keys: LayerKey[], enabled: boolean) => {
    setLayers((prev) => {
      const next = { ...prev };
      for (const k of keys) next[k] = enabled;
      return next;
    });
    setActiveLens('custom');
  };

  const handlePlaceAt = (lon: number, lat: number) => {
    if (placeKind === 'unit') {
      ensureLayerOn('units');
      const created = store.addUnit({
        side: drawFaction as FactionId,
        type: 'inf',
        echelon: 'XX',
        label: 'New Division',
        lon,
        lat,
        strength: '12,000',
        rangeKm: 0,
        showRing: false,
        notes: '',
        isDraft: false,
        reviewStatus: 'canon',
      });
      setSelection({ kind: 'unit', id: created.id });
      setTool('select');
      notify('Placed new unit counter');
      return;
    }

    ensureLayerOn(NODE_TO_LAYER[placeKind]);
    const defaultName: Record<NodeCategory, string> = {
      place: 'New Settlement',
      base: 'New Base Station',
      fort: 'New Fortress Hinge',
      airfield: 'New Airfield',
      industry: 'New Industrial Site',
      oil: 'New Oilfield',
      depot: 'New Supply Depot',
      site: 'New Strategic Site',
      crossing: 'New Crossing',
      mine: 'New Minefield',
      story: 'New Story Scene',
      fourthSeal: 'New Sealed Anomaly',
      housePost: 'New House Post',
      pin: 'Map Pin',
    };

    const created = store.addNode({
      category: placeKind,
      name: defaultName[placeKind],
      lon,
      lat,
      faction: drawFaction as FactionId,
      tier: placeKind === 'place' ? 1 : 2,
      pinned: placeKind === 'place' || placeKind === 'pin',
      persistent: placeKind === 'place' || placeKind === 'fort' || placeKind === 'oil',
      basePop: placeKind === 'place' ? 120 : undefined,
      baseOutput: placeKind === 'industry' || placeKind === 'oil' ? 100 : undefined,
      radiusKm: placeKind === 'airfield' ? 100 : placeKind === 'depot' ? 95 : undefined,
      subtype:
        placeKind === 'industry'
          ? 'iron'
          : placeKind === 'depot'
            ? 'depot'
            : placeKind === 'oil'
              ? 'main'
              : placeKind === 'fourthSeal'
                ? 'confirmed'
                : placeKind === 'housePost'
                  ? 'post'
                  : undefined,
      year: placeKind === 'story' ? String(activeAge.meta.year) : undefined,
      notes: '',
      reviewStatus: 'canon',
    });
    setSelection({ kind: 'node', id: created.id });
    setTool('select');
    notify(`Placed ${defaultName[placeKind]}`);
  };

  const handleStampAt = (lon: number, lat: number) => {
    if (!activeStampItem) return;
    if (activeStampItem.kind === 'unit') ensureLayerOn('units');
    else ensureLayerOn(NODE_TO_LAYER[activeStampItem.template.category]);
    const res = store.placeCatalogItemAt(activeStampItem, lon, lat);
    setSelection(res);
    notify(`Stamped ${activeStampItem.name} (Esc to finish)`);
  };

  const handleDropPayloadAt = (payload: CanvasDropPayload, lon: number, lat: number) => {
    if (payload.source === 'catalog') {
      const item = world.catalog.find((c) => c.id === payload.catalogId);
      if (!item) return;
      if (item.kind === 'unit') ensureLayerOn('units');
      else ensureLayerOn(NODE_TO_LAYER[item.template.category]);
      const res = store.placeCatalogItemAt(item, lon, lat);
      setSelection(res);
      notify(`Placed "${item.name}" into ${activeAge.name}`);
      return;
    }

    const res = store.pullEntityFromAge(payload.sourceAgeId, payload.kind, payload.entityId, [
      lon,
      lat,
    ]);
    if (res) {
      if (res.kind === 'unit') ensureLayerOn('units');
      setSelection(res);
    }
  };

  const handleCommitLine = (pts: LonLat[]) => {
    if (drawCoupledFrontMode) {
      ensureLayerOn('coupledFronts');
      const leftFaction = drawFaction as FactionId;
      const rightFaction = drawRightFaction;
      const leftLabel = `${FACTION_LABELS[leftFaction] || leftFaction} Sector`;
      const rightLabel = `${FACTION_LABELS[rightFaction] || rightFaction} Sector`;
      const created = store.addCoupledFront({
        name: `${FACTION_LABELS[leftFaction] || leftFaction} – ${FACTION_LABELS[rightFaction] || rightFaction} Front`,
        leftLabel,
        leftSide: leftFaction,
        rightLabel,
        rightSide: rightFaction,
        arcPts: pts,
      });
      setSelection({ kind: 'coupledFront', id: created.id });
      setTool('select');
      return;
    }

    ensureLayerOn(LINE_TO_LAYER[drawLineCategory]);
    const created = store.addLine({
      category: drawLineCategory,
      label: `New ${drawLineCategory}`,
      side: drawFaction as FactionId,
      pts,
      subtype:
        drawLineCategory === 'route'
          ? 'sea'
          : drawLineCategory === 'cargo'
            ? 'crude'
            : undefined,
      isDraft: drawLineCategory === 'draftLine',
      reviewStatus: 'canon',
    });
    setSelection({ kind: 'line', id: created.id });
    setTool('select');
    notify(`Created ${drawLineCategory} (${pts.length} vertices)`);
  };

  const handleCommitZone = (pts: LonLat[]) => {
    ensureLayerOn(ZONE_TO_LAYER[drawZoneCategory]);
    const created = store.addZone({
      category: drawZoneCategory,
      label: `New ${drawZoneCategory}`,
      pts,
      subtype:
        drawZoneCategory === 'tier'
          ? 'outer'
          : drawZoneCategory === 'fourthZone'
            ? 'chronic'
            : undefined,
      color: drawZoneCategory === 'legion' ? '#5a4a86' : undefined,
      reviewStatus: 'canon',
    });
    setSelection({ kind: 'zone', id: created.id });
    setTool('select');
    notify(`Created ${drawZoneCategory} area`);
  };

  const handleCommitLink = (
    fromKind: GraphEntityKind,
    fromId: string,
    toKind: GraphEntityKind,
    toId: string
  ) => {
    ensureLayerOn('links');
    const created = store.addEdge({
      fromKind,
      fromId,
      toKind,
      toId,
      relation: linkRelation,
    });
    setSelection({ kind: 'edge', id: created.id });
  };

  const handleResolveReview = (kind: 'unit' | 'node' | 'line' | 'zone', id: string) => {
    const patch = { reviewStatus: 'canon' as const, reviewNote: '' };
    if (kind === 'unit') store.updateUnit(id, patch, true);
    else if (kind === 'node') store.updateNode(id, patch, true);
    else if (kind === 'line') store.updateLine(id, patch, true);
    else store.updateZone(id, patch, true);
    notify('Marked as confirmed canon');
  };

  const jumpToMapLocation = (
    lon: number,
    lat: number,
    zoom: number,
    targetSel?: SelectionTarget
  ) => {
    setScenarioPlayerOpen(false);
    setActiveTab('map');
    if (targetSel) setSelection(targetSel);
    window.setTimeout(() => {
      mapRef.current?.flyTo(lon, lat, zoom);
    }, 40);
  };

  const handleKernelUiAction = (action: KernelUiAction) => {
    switch (action.kind) {
      case 'flyTo':
        jumpToMapLocation(action.lon, action.lat, action.zoom ?? 2.4);
        break;
      case 'setMapStyle':
        setMapStyle(action.mapStyle);
        notify(`Map style: ${MAP_STYLE_META[action.mapStyle].name}`);
        break;
      case 'setLens':
        applyLens(action.lens);
        notify(`Lens: ${action.lens}`);
        break;
      case 'openTab':
        setScenarioPlayerOpen(false);
        setActiveTab(action.tab);
        break;
      case 'launchScenario':
        setActiveScenarioId(action.scenarioId || world.scenarios[0]?.id || null);
        setScenarioPlayerOpen(true);
        break;
      case 'toggleCleanArt':
        setMapStyle('gallery');
        setGalleryClean((prev) =>
          typeof action.cleanArt === 'boolean' ? action.cleanArt : !prev
        );
        break;
      case 'selectEntity':
        if (action.target) {
          setScenarioPlayerOpen(false);
          setActiveTab('map');
          setSelection(action.target);
          if (action.target.kind === 'unit') {
            const u = activeAge.units.find((x) => x.id === action.target!.id);
            if (u) jumpToMapLocation(u.lon, u.lat, 5.2, action.target);
          } else if (action.target.kind === 'node') {
            const n = activeAge.nodes.find((x) => x.id === action.target!.id);
            if (n) jumpToMapLocation(n.lon, n.lat, 5.2, action.target);
          }
        }
        break;
      case 'createTurn':
        store.createTurn();
        break;
      case 'undo':
        store.undo();
        break;
      case 'redo':
        store.redo();
        break;
    }
  };

  const activePlan = openPlanId ? world.localPlans[openPlanId] || null : null;
  const activeScenarioObj =
    (world.scenarios || []).find((s) => s.id === activeScenarioId) || world.scenarios?.[0] || null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#e9e6de] text-[#2c2f33]">
      {/* Minimal 3-Zone Top Bar — Soft Frosted Stone Mist */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-8 border-b border-[#2c2f33]/10 bg-[#f4f1ea]/88 backdrop-blur-xl px-6">
        <button
          type="button"
          onClick={() => setActiveTab('map')}
          className="font-display text-base font-semibold tracking-tight text-[#272a2e] whitespace-nowrap shrink-0 hover:text-[#7b6137] transition-colors"
        >
          {world.title}
        </button>

        <nav className="flex items-center gap-7">
          {NAV_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 py-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'border-[#8c7042] text-[#232629]'
                  : 'border-transparent text-[#64686c] hover:text-[#2c2f33]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setFileModalOpen(true)}
            className="rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap shrink-0"
          >
            Worlds
          </button>
        </div>
      </header>

      {/* Full-Bleed Main Viewport */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {scenarioPlayerOpen ? (
          <ScenarioPlayer
            world={world}
            activeAge={activeAge}
            initialScenarioId={activeScenarioId}
            mapStyle={mapStyle}
            runtimeConfig={runtimeConfig}
            cacheEpoch={cacheEpoch}
            onChangeMapStyle={setMapStyle}
            onExit={() => setScenarioPlayerOpen(false)}
            onOpenOmnibar={() => setCommandPaletteOpen(true)}
            onAddScenario={store.addScenario}
            onUpdateScenario={store.updateScenario}
            onDeleteScenario={store.deleteScenario}
            onMoveUnit={(id, lon, lat) => store.updateUnit(id, { lon, lat }, false)}
            onMoveNode={(id, lon, lat) => store.updateNode(id, { lon, lat }, false)}
            onUpdateCoupledFrontArc={(id, arcPts) =>
              store.updateCoupledFront(id, { arcPts }, false)
            }
            onPushHistory={store.pushHistoryCheckpoint}
            onOpenLocalPlan={(planId) => setOpenPlanId(planId)}
          />
        ) : (
          <>
        {activeTab === 'map' && (
          <div className="relative h-full w-full">
            <SituationMapCanvas
              ref={mapRef}
              age={activeAge}
              baseMap={world.baseMap}
              mapStyle={mapStyle}
              galleryClean={galleryClean}
              runtimeConfig={runtimeConfig}
              cacheEpoch={cacheEpoch}
              onPerfSample={setPerfTelemetry}
              proposals={world.proposals || []}
              layers={effectiveLayers}
              tool={tool}
              placeKind={placeKind}
              activeStampItem={activeStampItem}
              drawLineCategory={drawLineCategory}
              drawZoneCategory={drawZoneCategory}
              drawCoupledFrontMode={drawCoupledFrontMode}
              linkRelation={linkRelation}
              drawFaction={drawFaction}
              selection={selection}
              multiSelection={multiSelection}
              highlightFlaggedOnly={highlightFlaggedOnly}
              onSelect={setSelection}
              onMultiSelect={setMultiSelection}
              onPlaceAt={handlePlaceAt}
              onStampAt={handleStampAt}
              onDropPayloadAt={handleDropPayloadAt}
              onCommitLine={handleCommitLine}
              onCommitZone={handleCommitZone}
              onCommitLink={handleCommitLink}
              onMoveUnit={(id, lon, lat) => store.updateUnit(id, { lon, lat }, false)}
              onMoveNode={(id, lon, lat) => store.updateNode(id, { lon, lat }, false)}
              onMoveGroupBy={store.moveGroupBy}
              onToggleGroupCollapsed={(id) => {
                const grp = (activeAge.groups || []).find((g) => g.id === id);
                if (grp) store.updateGroup(id, { collapsed: !grp.collapsed }, true);
              }}
              onUpdateLinePts={(id, pts) => store.updateLine(id, { pts }, false)}
              onUpdateZonePts={(id, pts) => store.updateZone(id, { pts }, false)}
              onUpdateCoupledFrontArc={(id, arcPts) =>
                store.updateCoupledFront(id, { arcPts }, false)
              }
              onPushHistory={store.pushHistoryCheckpoint}
              onOpenLocalPlan={(planId) => setOpenPlanId(planId)}
            />

            {/* Floating Whisper-Quiet Top-Left Age / Turn / Layers / Play Capsule */}
            <AgeSwitcherBar
              ages={world.ages}
              activeAge={activeAge}
              flaggedCount={flaggedCount}
              proposalCount={proposalCount}
              highlightFlaggedOnly={highlightFlaggedOnly}
              drawerOpen={!railCollapsed}
              onToggleDrawer={() => setRailCollapsed((c) => !c)}
              onOpenScenarioPlayer={() => {
                setActiveScenarioId(world.scenarios[0]?.id || null);
                setScenarioPlayerOpen(true);
              }}
              onSelectAge={(id) => {
                store.setActiveAge(id);
                const target = world.ages.find((a) => a.id === id);
                if (target) notify(`Switched to ${target.name}`);
              }}
              onOpenCreateAge={() => setCreateAgeOpen(true)}
              onDeleteAge={store.deleteAge}
              onSelectTurn={store.setActiveTurnIndex}
              onCreateTurn={() => store.createTurn()}
              onDeleteTurn={store.deleteTurn}
              onOpenProposals={() => openSettingsSection('api')}
              onToggleFlagFocus={() => {
                setHighlightFlaggedOnly((prev) => !prev);
                if (!highlightFlaggedOnly) ensureLayerOn('reviewFlags');
              }}
            />

            {/* Floating 5-Style Cartographic Map Type Switcher */}
            <MapStyleSwitcher
              mapStyle={mapStyle}
              galleryClean={galleryClean}
              onChangeStyle={(st) => {
                setMapStyle(st);
                notify(`Map style: ${MAP_STYLE_META[st].name}`);
              }}
              onToggleGalleryClean={() => setGalleryClean((v) => !v)}
              onJumpWiderWorld={() => mapRef.current?.flyTo(18.0, 36.5, 0.65)}
            />

            {/* Floating Collapsible Layers / Library / Audit Drawer */}
            <MapLeftRail
              ages={world.ages}
              activeAge={activeAge}
              catalog={world.catalog}
              layers={layers}
              activeLens={activeLens}
              activeStampId={tool === 'stamp' ? activeStampItem?.id || null : null}
              highlightFlaggedOnly={highlightFlaggedOnly}
              onApplyLens={applyLens}
              onToggleLayer={toggleLayer}
              onToggleLayerBatch={toggleLayerBatch}
              onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom)}
              onSelect={setSelection}
              onStartStamp={(item) => {
                if (tool === 'stamp' && activeStampItem?.id === item.id) {
                  setTool('select');
                  setActiveStampItem(null);
                } else {
                  setActiveStampItem(item);
                  setTool('stamp');
                  notify(`Stamping "${item.name}" — click map to place`);
                }
              }}
              onDeleteCatalogItem={store.deleteCatalogItem}
              onPullFromAge={(sourceAgeId, kind, entityId) => {
                const res = store.pullEntityFromAge(sourceAgeId, kind, entityId);
                if (res) {
                  if (res.kind === 'unit') ensureLayerOn('units');
                  setSelection(res);
                }
              }}
              onResolveReview={handleResolveReview}
              onToggleFlagFocus={() => {
                setHighlightFlaggedOnly((prev) => !prev);
                if (!highlightFlaggedOnly) ensureLayerOn('reviewFlags');
              }}
              onOpenQuickJump={() => setVerdFocusSignal((n) => n + 1)}
              collapsed={railCollapsed}
              onToggleCollapse={() => setRailCollapsed((c) => !c)}
            />

            {/* Unified Bottom Verd-Bar: Hybrid Command/AI Input + WoW-Style 1–7 Action Hotbar */}
            <VerdBar
              world={world}
              activeAge={activeAge}
              mapStyle={mapStyle}
              activeTab={activeTab}
              selection={selection}
              focusSignal={verdFocusSignal}
              tool={tool}
              onToolChange={(next) => {
                setTool(next);
                if (next !== 'stamp') setActiveStampItem(null);
                if (next === 'link') ensureLayerOn('links');
              }}
              placeKind={placeKind}
              onPlaceKindChange={setPlaceKind}
              drawLineCategory={drawLineCategory}
              onDrawLineCategoryChange={setDrawLineCategory}
              drawZoneCategory={drawZoneCategory}
              onDrawZoneCategoryChange={setDrawZoneCategory}
              drawCoupledFrontMode={drawCoupledFrontMode}
              onToggleCoupledFrontMode={(v) => {
                setDrawCoupledFrontMode(v);
                if (v) ensureLayerOn('coupledFronts');
              }}
              drawRightFaction={drawRightFaction}
              onDrawRightFactionChange={setDrawRightFaction}
              linkRelation={linkRelation}
              onLinkRelationChange={setLinkRelation}
              drawFaction={drawFaction}
              onDrawFactionChange={setDrawFaction}
              multiSelection={multiSelection}
              onGroupMultiSelection={handleGroupMultiSelection}
              onBulkFactionMultiSelection={(side) => {
                store.bulkUpdateSelection(multiSelection, { side });
                setMultiSelection([]);
              }}
              onBulkFlagMultiSelection={() => {
                store.bulkUpdateSelection(multiSelection, { reviewStatus: 'unsure' });
                ensureLayerOn('reviewFlags');
                setMultiSelection([]);
              }}
              onClearMultiSelection={() => setMultiSelection([])}
              canUndo={store.canUndo}
              canRedo={store.canRedo}
              onUndo={store.undo}
              onRedo={store.redo}
              onZoomIn={() => mapRef.current?.zoomBy(1.4)}
              onZoomOut={() => mapRef.current?.zoomBy(1 / 1.4)}
              onFitView={() => mapRef.current?.resetView()}
              onWiderWorld={() => mapRef.current?.flyTo(18.0, 36.5, 0.65)}
              onExportPng={() => {
                mapRef.current?.exportPng();
                notify('Exported map PNG');
              }}
              onExecuteUiAction={handleKernelUiAction}
              onStageProposal={(summary, command) => {
                store.proposeCommand(command, 'Verd-Bar AI', summary);
              }}
              onApplyCommandNow={(command) => {
                store.dispatchCommand(command, 'api');
              }}
            />

            {/* Floating Right Entity Inspector (Only Visible When Selected) */}
            <EntityInspector
              age={activeAge}
              selection={selection}
              onClose={() => setSelection(null)}
              onSelect={setSelection}
              onUpdateUnit={store.updateUnit}
              onDeleteUnit={store.deleteUnit}
              onDuplicateUnit={(u) => {
                const copy = store.addUnit({
                  ...u,
                  label: `${u.label} (Copy)`,
                  lon: u.lon + 0.25,
                  lat: u.lat - 0.15,
                });
                setSelection({ kind: 'unit', id: copy.id });
                notify('Cloned unit counter');
              }}
              onSaveUnitToCatalog={store.saveUnitToCatalog}
              onUpdateNode={store.updateNode}
              onDeleteNode={store.deleteNode}
              onSaveNodeToCatalog={store.saveNodeToCatalog}
              onUpdateLine={store.updateLine}
              onDeleteLine={store.deleteLine}
              onUpdateZone={store.updateZone}
              onDeleteZone={store.deleteZone}
              onUpdateGroup={store.updateGroup}
              onDeleteGroup={store.deleteGroup}
              onUpdateEdge={store.updateEdge}
              onDeleteEdge={store.deleteEdge}
              onUpdateCoupledFront={store.updateCoupledFront}
              onDeleteCoupledFront={store.deleteCoupledFront}
              onOpenLocalPlan={(planId) => setOpenPlanId(planId)}
              onCreateLocalPlan={(nodeId, name) => {
                const created = store.createLocalPlanForNode(nodeId, name);
                setOpenPlanId(created.id);
              }}
              onOpenGrowthTuner={() => openSettingsSection('growth')}
              onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom)}
            />
          </div>
        )}

        {activeTab === 'powers' && (
          <div className="h-full w-full">
            <PowersTechStudio
              powers={activeAge.powers}
              onUpdatePower={store.updatePower}
              onAddPower={store.addPower}
              onDeletePower={store.deletePower}
              onLocateOnMap={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
            />
          </div>
        )}

        {activeTab === 'timeline' && (
          <div className="h-full w-full">
            <TimelineStudio
              events={world.timeline}
              currentYear={activeAge.meta.year}
              currentSeason={activeAge.meta.season}
              onAddEvent={store.addTimelineEvent}
              onUpdateEvent={store.updateTimelineEvent}
              onDeleteEvent={store.deleteTimelineEvent}
              onJumpToMap={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
            />
          </div>
        )}

        {activeTab === 'regions' && (
          <div className="h-full w-full">
            <RegionsOobStudio
              meta={activeAge.meta}
              regions={activeAge.regions}
              units={activeAge.units}
              onUpdateMeta={store.updateMeta}
              onUpdateRegion={store.updateRegion}
              onAddRegion={store.addRegion}
              onDeleteRegion={store.deleteRegion}
              onFocusOnMap={(lon, lat, zoom, sel) => jumpToMapLocation(lon, lat, zoom, sel)}
            />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="h-full w-full">
            <SettingsStudio
              key={settingsInitialSection}
              initialSection={settingsInitialSection}
              age={activeAge}
              proposals={world.proposals || []}
              commandLog={store.commandLog}
              apiAutoCommit={store.apiAutoCommit}
              runtimeConfig={runtimeConfig}
              perfTelemetry={perfTelemetry}
              onUpdateRuntimeConfig={handleUpdateRuntimeConfig}
              onResetRuntimeConfig={handleResetRuntimeConfig}
              onRebuildMapCache={handleRebuildMapCache}
              onSetApiAutoCommit={store.setApiAutoCommit}
              onUpdateMeta={store.updateMeta}
              onUpdateGrowth={store.updateAgeGrowth}
              onProposeCommand={store.proposeCommand}
              onAcceptProposal={store.acceptProposal}
              onAcceptAllProposals={store.acceptAllProposals}
              onRejectProposal={store.rejectProposal}
              onSelectOnMap={(sel) => {
                setActiveTab('map');
                setSelection(sel);
              }}
              onFlyToMap={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
            />
          </div>
        )}
          </>
        )}
      </main>

      {/* Modal Omnibar & AI Interaction Kernel (used inside Scenario Player & non-Map studios) */}
      <Omnibar
        open={commandPaletteOpen}
        world={world}
        activeAge={activeAge}
        mapStyle={mapStyle}
        activeTab={activeTab}
        selection={selection}
        activeScenario={scenarioPlayerOpen ? activeScenarioObj : null}
        onClose={() => setCommandPaletteOpen(false)}
        onExecuteUiAction={handleKernelUiAction}
        onStageProposal={(summary, command) => {
          store.proposeCommand(command, 'AI Co-Pilot', summary);
        }}
        onApplyCommandNow={(command) => {
          store.dispatchCommand(command, 'api');
        }}
      />

      {/* Create Age Modal */}
      <CreateAgeModal
        open={createAgeOpen}
        ages={world.ages}
        activeAgeId={world.activeAgeId}
        onClose={() => setCreateAgeOpen(false)}
        onCreate={store.createAge}
      />

      {/* Nested Local Works Plan Studio Modal */}
      {activePlan && (
        <LocalPlanModal
          plan={activePlan}
          onClose={() => setOpenPlanId(null)}
          onUpdatePlan={(updater, rec) => store.updateLocalPlan(activePlan.id, updater, rec)}
          onAddFeature={(feat) => store.addLocalPlanFeature(activePlan.id, feat)}
        />
      )}

      {/* Multi-World Projects, Custom Base Maps, JSON Import/Export & Snapshots */}
      <WorldFileModal
        open={fileModalOpen}
        onClose={() => setFileModalOpen(false)}
        currentWorldId={world.id}
        currentWorldTitle={world.title}
        currentPreset={world.baseMap.preset}
        projects={store.projects}
        turnLabel={`${activeAge.name} · ${activeAge.meta.turnLabel}`}
        snapshots={world.snapshots}
        onSwitchProject={store.switchProject}
        onCreateProject={store.createProject}
        onRenameProject={store.renameCurrentProject}
        onDeleteProject={store.deleteProject}
        onUpdateBaseMapImage={store.updateBaseMapImage}
        onSaveSnapshot={store.saveSnapshot}
        onRestoreSnapshot={store.restoreSnapshot}
        onDeleteSnapshot={store.deleteSnapshot}
        onExportJson={store.exportWorldJson}
        onImportJson={store.importWorldJson}
        onResetBaseline={store.resetToBaseline}
      />

      {/* Soft Quiet Toast */}
      {(toast || store.saveError) && (
        <div className="glass-panel pointer-events-none fixed bottom-24 right-4 z-50 rounded-2xl px-4 py-2 text-xs font-medium text-[#2c2f33]">
          {store.saveError || toast}
        </div>
      )}
    </div>
  );
}
