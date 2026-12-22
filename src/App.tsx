import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Moon, Sun, Type } from 'lucide-react';
import { EarthScoutStudio } from './components/earth/EarthScoutStudio';
import { AgeSwitcherBar } from './components/map/AgeSwitcherBar';
import { AtlasTourBar } from './components/map/AtlasTourBar';
import { CreateAgeModal } from './components/map/CreateAgeModal';
import { EntityInspector } from './components/map/EntityInspector';
import { LocalPlanModal } from './components/map/LocalPlanModal';
import { MapContextMenu, type CanvasContextMenuState } from './components/map/MapContextMenu';
import { MapLeftRail } from './components/map/MapLeftRail';
import { MapStyleSwitcher } from './components/map/MapStyleSwitcher';
import {
  SituationMapCanvas,
  type CanvasContextMenuPayload,
  type CanvasDropPayload,
  type SituationMapHandle,
} from './components/map/SituationMapCanvas';
import { TerrainIntelCard } from './components/map/TerrainIntelCard';
import { VerdBar } from './components/map/VerdBar';
import { VisibilityQuickPopover } from './components/map/VisibilityQuickPopover';
import { Omnibar } from './components/Omnibar';
import { ScenarioPlayer } from './components/scenario/ScenarioPlayer';
import { PowersTechStudio } from './components/studios/PowersTechStudio';
import { RegionsOobStudio } from './components/studios/RegionsOobStudio';
import { SettingsStudio } from './components/studios/SettingsStudio';
import { TimelineStudio } from './components/studios/TimelineStudio';
import type { LedgerSheetId } from './components/studios/WorldLedgerSheet';
import { WorldFileModal } from './components/WorldFileModal';
import { ATLAS_TOUR_STOPS, type TourActionKind } from './data/atlasTour';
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
import {
  computeGeoBoxDimensionsKm,
  fetchTerrainIntel,
  type GeoBox,
  type TerrainIntelReport,
} from './engine/terrainIntel';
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
  { id: 'earth', label: 'Earth Scout' },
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
  const [regionsInitialMode, setRegionsInitialMode] = useState<'regions' | 'oob' | 'ledger'>('regions');
  const [regionsInitialSheet, setRegionsInitialSheet] = useState<LedgerSheetId>('units');
  const [settingsInitialSection, setSettingsInitialSection] = useState<
    'theater' | 'growth' | 'topology' | 'api' | 'visibility' | 'debug'
  >('theater');

  const openSpreadsheet = useCallback((sheet: LedgerSheetId = 'units') => {
    setRegionsInitialSheet(sheet);
    setRegionsInitialMode('ledger');
    setActiveTab('regions');
  }, []);

  const openSettingsSection = useCallback(
    (sec: 'theater' | 'growth' | 'topology' | 'api' | 'visibility' | 'debug') => {
      setSettingsInitialSection(sec);
      setActiveTab('settings');
    },
    []
  );

  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig>(() => loadRuntimeConfig());
  const [perfTelemetry, setPerfTelemetry] = useState<PerfTelemetry | null>(null);
  const [cacheEpoch, setCacheEpoch] = useState(0);
  const [verdFocusSignal, setVerdFocusSignal] = useState(0);
  const [visibilityPopoverOpen, setVisibilityPopoverOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);
  const [tourAutoStyle, setTourAutoStyle] = useState(true);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('thrace_ui_theme_v1') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('thrace_ui_theme_v1', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [darkMode]);

  useEffect(() => {
    const scaleMap = { normal: '100%', comfortable: '108%', large: '116%' };
    document.documentElement.style.fontSize = scaleMap[runtimeConfig.uiScale ?? 'normal'];
  }, [runtimeConfig.uiScale]);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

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
  const [drawRightFaction, setDrawRightFaction] = useState<FactionId>('turkey');
  const [linkRelation, setLinkRelation] = useState<RelationType>('supplies');

  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [multiSelection, setMultiSelection] = useState<EntityRef[]>([]);
  const [activeGeoBox, setActiveGeoBox] = useState<GeoBox | null>(null);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const [highlightFlaggedOnly, setHighlightFlaggedOnly] = useState(false);
  const [supplyVisualMode, setSupplyVisualMode] = useState(false);
  const [mapAnchor, setMapAnchor] = useState<LonLat | null>(null);

  // Regional Terrain Intel Fact Sheet state
  const [intelOpen, setIntelOpen] = useState(false);
  const [intelLoading, setIntelLoading] = useState(false);
  const [intelError, setIntelError] = useState<string | null>(null);
  const [intelReport, setIntelReport] = useState<TerrainIntelReport | null>(null);
  const [intelCoord, setIntelCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [intelRadiusKm, setIntelRadiusKm] = useState(10);
  const intelReqSeqRef = useRef(0);

  // Earth Scout handoff focus coordinate
  const [earthFocusCoord, setEarthFocusCoord] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);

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
    setActiveGeoBox(null);
    setContextMenu(null);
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
    setActiveGeoBox(null);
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
        if (keyLower === 't' && !scenarioPlayerOpen) {
          e.preventDefault();
          setTourOpen((prev) => {
            const next = !prev;
            if (next) {
              setActiveTab('map');
              setRailCollapsed(true);
              setSelection(null);
            }
            return next;
          });
          return;
        }
        if (tourOpen && !scenarioPlayerOpen) {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setTourIndex((i) => Math.min(ATLAS_TOUR_STOPS.length - 1, i + 1));
            return;
          }
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setTourIndex((i) => Math.max(0, i - 1));
            return;
          }
        }
        if (keyLower === 'g' && multiSelection.length >= 2) {
          e.preventDefault();
          handleGroupMultiSelection();
          return;
        }
      }

      if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null);
        else if (visibilityPopoverOpen) setVisibilityPopoverOpen(false);
        else if (commandPaletteOpen) setCommandPaletteOpen(false);
        else if (openPlanId) setOpenPlanId(null);
        else if (createAgeOpen) setCreateAgeOpen(false);
        else if (fileModalOpen) setFileModalOpen(false);
        else if (tourOpen) setTourOpen(false);
        else if (multiSelection.length > 0 || activeGeoBox) {
          setMultiSelection([]);
          setActiveGeoBox(null);
        } else if (tool !== 'select') {
          mapRef.current?.cancelActiveDrawing();
          setTool('select');
          setActiveStampItem(null);
        } else if (selection) {
          setSelection(null);
        } else if (intelOpen) {
          setIntelOpen(false);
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
    contextMenu,
    visibilityPopoverOpen,
    commandPaletteOpen,
    openPlanId,
    createAgeOpen,
    fileModalOpen,
    tourOpen,
    multiSelection.length,
    activeGeoBox,
    tool,
    selection,
    intelOpen,
    railCollapsed,
    world.scenarios,
    ensureLayerOn,
    notify,
    handleGroupMultiSelection,
  ]);

  const applyLens = useCallback((lens: LensId) => {
    const activeSet = new Set(LENS_PRESETS[lens]);
    setLayers((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next) as LayerKey[]) {
        next[k] = activeSet.has(k);
      }
      return next;
    });
    setActiveLens(lens);
  }, []);

  // Fly camera & optionally sync style/lens whenever Guided Atlas Tour changes stop
  useEffect(() => {
    if (!tourOpen || activeTab !== 'map' || scenarioPlayerOpen) return;
    const stop = ATLAS_TOUR_STOPS[tourIndex];
    if (!stop) return;
    if (tourAutoStyle) {
      setGalleryClean(false);
      setMapStyle(stop.mapStyle);
      applyLens(stop.lens);
    }
    const timer = window.setTimeout(() => {
      mapRef.current?.flyTo(stop.lon, stop.lat, stop.zoom);
    }, 55);
    return () => window.clearTimeout(timer);
  }, [tourOpen, tourIndex, tourAutoStyle, activeTab, scenarioPlayerOpen, applyLens]);

  const handleStartTour = useCallback(() => {
    setScenarioPlayerOpen(false);
    setVisibilityPopoverOpen(false);
    setRailCollapsed(true);
    setSelection(null);
    setActiveTab('map');
    setTourIndex(0);
    setTourOpen(true);
  }, []);

  const handleTourAction = useCallback(
    (action: TourActionKind) => {
      switch (action.type) {
        case 'openPlan':
          setOpenPlanId(action.planId);
          break;
        case 'launchScenario':
          setTourOpen(false);
          setActiveScenarioId(action.scenarioId);
          setScenarioPlayerOpen(true);
          break;
        case 'openSpreadsheet':
          setTourOpen(false);
          openSpreadsheet(action.sheet);
          break;
        case 'openTimeline':
          setTourOpen(false);
          setActiveTab('timeline');
          break;
        case 'openVisibility':
          setVisibilityPopoverOpen(true);
          break;
      }
    },
    [openSpreadsheet]
  );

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

  const handlePlaceAt = (lon: number, lat: number, overrideKind?: NodeCategory | 'unit') => {
    const kindToPlace = overrideKind ?? placeKind;
    if (kindToPlace === 'unit') {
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

    ensureLayerOn(NODE_TO_LAYER[kindToPlace]);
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
      category: kindToPlace,
      name: defaultName[kindToPlace],
      lon,
      lat,
      faction: drawFaction as FactionId,
      tier: kindToPlace === 'place' ? 1 : 2,
      pinned: kindToPlace === 'place' || kindToPlace === 'pin',
      persistent: kindToPlace === 'place' || kindToPlace === 'fort' || kindToPlace === 'oil',
      basePop: kindToPlace === 'place' ? 120 : undefined,
      baseOutput: kindToPlace === 'industry' || kindToPlace === 'oil' ? 100 : undefined,
      radiusKm: kindToPlace === 'airfield' ? 100 : kindToPlace === 'depot' ? 95 : undefined,
      subtype:
        kindToPlace === 'industry'
          ? 'iron'
          : kindToPlace === 'depot'
            ? 'depot'
            : kindToPlace === 'oil'
              ? 'main'
              : kindToPlace === 'fourthSeal'
                ? 'confirmed'
                : kindToPlace === 'housePost'
                  ? 'post'
                  : undefined,
      year: kindToPlace === 'story' ? String(activeAge.meta.year) : undefined,
      notes: '',
      reviewStatus: 'canon',
    });
    setSelection({ kind: 'node', id: created.id });
    setTool('select');
    notify(`Placed ${defaultName[kindToPlace]}`);
  };

  // --- Regional Terrain Fact Sheet + Context Menu + Persistent Box Handlers ---
  const runTerrainIntel = useCallback(
    async (lat: number, lon: number, customRadiusKm?: number) => {
      const r = customRadiusKm ?? intelRadiusKm;
      const reqId = ++intelReqSeqRef.current;
      setRailCollapsed(true);
      setIntelOpen(true);
      setIntelCoord({ lat, lon });
      setIntelRadiusKm(r);
      setIntelLoading(true);
      setIntelError(null);
      try {
        const report = await fetchTerrainIntel(lat, lon, r);
        if (reqId !== intelReqSeqRef.current) return;
        setIntelReport(report);
      } catch (err) {
        if (reqId !== intelReqSeqRef.current) return;
        setIntelError(err instanceof Error ? err.message : 'Terrain scan failed.');
      } finally {
        if (reqId === intelReqSeqRef.current) setIntelLoading(false);
      }
    },
    [intelRadiusKm]
  );

  const inspectOnEarthScout = useCallback((lon: number, lat: number, zoom = 12) => {
    setContextMenu(null);
    setScenarioPlayerOpen(false);
    setEarthFocusCoord({ lat, lng: lon, zoom, seq: Date.now() });
    setActiveTab('earth');
  }, []);

  const handleConvertBoxToZone = useCallback(
    (box: GeoBox, category: ZoneCategory) => {
      ensureLayerOn(ZONE_TO_LAYER[category]);
      const dims = computeGeoBoxDimensionsKm(box);
      const pts: LonLat[] = [
        [box.minLon, box.maxLat],
        [box.maxLon, box.maxLat],
        [box.maxLon, box.minLat],
        [box.minLon, box.minLat],
      ];
      const kindLabels: Record<ZoneCategory, string> = {
        zone: 'Control Zone',
        legion: 'Legion Sector',
        tier: 'Tier Region',
        agri: 'Agricultural Basin',
        fourthZone: 'Sealed Sector',
      };
      const created = store.addZone({
        category,
        label: `${kindLabels[category]} (${Math.round(dims.widthKm)}×${Math.round(dims.heightKm)} km)`,
        pts,
        subtype: category === 'tier' ? 'outer' : category === 'fourthZone' ? 'chronic' : undefined,
        color: category === 'legion' ? '#5a4a86' : undefined,
        reviewStatus: 'canon',
      });
      setSelection({ kind: 'zone', id: created.id });
      setActiveGeoBox(null);
      setMultiSelection([]);
      setTool('select');
      notify(`Created ${kindLabels[category]} from box`);
    },
    [ensureLayerOn, store, notify]
  );

  const handleZoomToBox = useCallback((box: GeoBox) => {
    const dims = computeGeoBoxDimensionsKm(box);
    const spanKm = Math.max(25, Math.max(dims.widthKm, dims.heightKm));
    const zoom = Math.max(0.55, Math.min(18, 950 / spanKm));
    mapRef.current?.flyTo(dims.centerLon, dims.centerLat, zoom);
  }, []);

  const handleLaunchScenarioFromBox = useCallback(
    (box: GeoBox) => {
      const dims = computeGeoBoxDimensionsKm(box);
      const spanKm = Math.max(30, Math.max(dims.widthKm, dims.heightKm));
      const zoom = Math.max(0.65, Math.min(12, 820 / spanKm));
      const created = store.addScenario({
        name: `Box Sector (${Math.round(dims.widthKm)}×${Math.round(dims.heightKm)} km)`,
        subtitle: `${dims.centerLat.toFixed(2)}°N, ${dims.centerLon.toFixed(2)}°E · Focused Operation`,
        briefing: `Focused wargame theater clipped to the boxed region (${Math.round(dims.widthKm)} × ${Math.round(dims.heightKm)} km). Only units, sites, and fronts inside this theater are active.`,
        ageId: activeAge.id,
        bounds: [box.minLon, box.minLat, box.maxLon, box.maxLat],
        defaultView: { lon: dims.centerLon, lat: dims.centerLat, zoom },
        includedFactions: ['compact', 'turkey', 'greece', 'spain', 'france', 'other'],
        includedUnitIds: [],
        includedNodeIds: [],
        includedFrontIds: [],
        includedLineIds: [],
        playerFaction: 'gm',
        fogOfWar: false,
        reconRadiusKm: 120,
        turnNumber: 1,
        phase: 'orders',
        objectives: [],
        turnLog: [],
      });
      setActiveGeoBox(null);
      setMultiSelection([]);
      setActiveScenarioId(created.id);
      setScenarioPlayerOpen(true);
    },
    [activeAge.id, store]
  );

  const selectedEntityForNotes = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'unit') {
      const u = activeAge.units.find((x) => x.id === selection.id);
      return u ? { kind: 'unit' as const, id: u.id, label: u.label, notes: u.notes || '' } : null;
    }
    if (selection.kind === 'node') {
      const n = activeAge.nodes.find((x) => x.id === selection.id);
      return n ? { kind: 'node' as const, id: n.id, label: n.name, notes: n.notes || '' } : null;
    }
    return null;
  }, [selection, activeAge.units, activeAge.nodes]);

  const handlePasteTerrainIntoSelected = useCallback(
    (notesBlock: string) => {
      if (!selectedEntityForNotes) return;
      const merged = selectedEntityForNotes.notes.trim()
        ? `${selectedEntityForNotes.notes.trim()}\n\n${notesBlock}`
        : notesBlock;
      if (selectedEntityForNotes.kind === 'unit') {
        store.updateUnit(selectedEntityForNotes.id, { notes: merged }, true);
      } else {
        store.updateNode(selectedEntityForNotes.id, { notes: merged }, true);
      }
      notify(`Appended Terrain Fact Sheet to ${selectedEntityForNotes.label}`);
    },
    [selectedEntityForNotes, store, notify]
  );

  const handleDuplicateTarget = useCallback(
    (target: NonNullable<SelectionTarget>) => {
      if (target.kind !== 'unit') return;
      const u = activeAge.units.find((x) => x.id === target.id);
      if (!u) return;
      const copy = store.addUnit({
        ...u,
        label: `${u.label} (Copy)`,
        lon: u.lon + 0.25,
        lat: u.lat - 0.15,
      });
      setSelection({ kind: 'unit', id: copy.id });
      notify('Cloned unit counter');
    },
    [activeAge.units, store, notify]
  );

  const handleSaveTargetToCatalog = useCallback(
    (target: NonNullable<SelectionTarget>) => {
      if (target.kind === 'unit') {
        const u = activeAge.units.find((x) => x.id === target.id);
        if (u) store.saveUnitToCatalog(u);
      } else if (target.kind === 'node') {
        const n = activeAge.nodes.find((x) => x.id === target.id);
        if (n) store.saveNodeToCatalog(n);
      }
    },
    [activeAge.units, activeAge.nodes, store]
  );

  const handleToggleTargetFlag = useCallback(
    (target: NonNullable<SelectionTarget>, currentlyFlagged: boolean) => {
      const nextStatus = currentlyFlagged ? ('canon' as const) : ('unsure' as const);
      if (!currentlyFlagged) ensureLayerOn('reviewFlags');
      const patch = { reviewStatus: nextStatus };
      if (target.kind === 'unit') store.updateUnit(target.id, patch, true);
      else if (target.kind === 'node') store.updateNode(target.id, patch, true);
      else if (target.kind === 'line') store.updateLine(target.id, patch, true);
      else if (target.kind === 'zone') store.updateZone(target.id, patch, true);
      notify(currentlyFlagged ? 'Marked confirmed canon' : 'Flagged as unsure / needs review');
    },
    [ensureLayerOn, store, notify]
  );

  const handleDeleteTarget = useCallback(
    (target: NonNullable<SelectionTarget>) => {
      if (target.kind === 'unit') store.deleteUnit(target.id);
      else if (target.kind === 'node') store.deleteNode(target.id);
      else if (target.kind === 'line') store.deleteLine(target.id);
      else if (target.kind === 'zone') store.deleteZone(target.id);
      else if (target.kind === 'group') store.deleteGroup(target.id);
      else if (target.kind === 'edge') store.deleteEdge(target.id);
      else if (target.kind === 'coupledFront') store.deleteCoupledFront(target.id);
      setSelection(null);
      notify(`Deleted ${target.kind}`);
    },
    [store, notify]
  );

  const handleCanvasContextMenu = useCallback((payload: CanvasContextMenuPayload) => {
    setContextMenu(payload);
  }, []);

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
    <div className="studio-shell dark-adapt-ui flex h-screen w-screen flex-col overflow-hidden bg-[#e9e6de] text-[#2c2f33]">
      {/* Non-intrusive Google Maps Platform Demo Quota Banner (only rendered if quota reached) */}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Minimal 3-Zone Top Bar — Soft Frosted Stone Mist / Warm Obsidian in Dark Mode */}
      <header className="studio-header z-30 flex h-12 shrink-0 items-center justify-between gap-6 border-b border-[#2c2f33]/10 bg-[#f4f1ea]/88 backdrop-blur-xl px-6">
        <button
          type="button"
          onClick={() => setActiveTab('map')}
          className="font-display text-base font-semibold tracking-tight text-[#272a2e] whitespace-nowrap shrink-0 hover:text-[#7b6137] transition-colors"
        >
          {world.title}
        </button>

        <nav className="flex items-center gap-6 overflow-x-auto">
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => (tourOpen ? setTourOpen(false) : handleStartTour())}
            title="Start Guided World Tour (T)"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tourOpen
                ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#7b6137]'
                : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#52575b] hover:text-[#24272b]'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Tour</span>
          </button>
          <button
            type="button"
            onClick={() => setVisibilityPopoverOpen((v) => !v)}
            title="Map Text Size & Visibility Controls"
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              visibilityPopoverOpen || Math.abs((runtimeConfig.textScale ?? 1) - 1) > 0.04
                ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#7b6137]'
                : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#52575b] hover:text-[#24272b]'
            }`}
          >
            <Type className="h-3.5 w-3.5" />
            <span className="font-mono-num text-[11px]">
              {Math.round((runtimeConfig.textScale ?? 1) * 100)}%
            </span>
          </button>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            title={darkMode ? 'Switch to Light Studio' : 'Switch to Dark Mode'}
            className="flex items-center justify-center rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/70 p-1.5 text-[#52575b] hover:text-[#24272b] transition-colors"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setFileModalOpen(true)}
            className="rounded-xl bg-[#2c2f33] px-3.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap shrink-0"
          >
            Worlds
          </button>
        </div>
      </header>

      {/* Quick Live Visibility & Map Text Size Popover */}
      <VisibilityQuickPopover
        open={visibilityPopoverOpen}
        config={runtimeConfig}
        onUpdate={handleUpdateRuntimeConfig}
        onClose={() => setVisibilityPopoverOpen(false)}
        onOpenFullVisibility={() => openSettingsSection('visibility')}
      />

      {/* Full-Bleed Main Viewport */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {scenarioPlayerOpen ? (
          <ScenarioPlayer
            world={world}
            activeAge={activeAge}
            initialScenarioId={activeScenarioId}
            mapStyle={mapStyle}
            darkMode={darkMode}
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
              darkMode={darkMode}
              galleryClean={galleryClean}
              supplyVisualMode={supplyVisualMode}
              mapAnchor={mapAnchor}
              onMapAnchor={(lon, lat) => setMapAnchor([lon, lat])}
              runtimeConfig={runtimeConfig}
              cacheEpoch={cacheEpoch}
              onPerfSample={setPerfTelemetry}
              activeGeoBox={activeGeoBox}
              onChangeGeoBox={setActiveGeoBox}
              intelPin={
                intelOpen && intelCoord
                  ? { lat: intelCoord.lat, lon: intelCoord.lon, radiusKm: intelRadiusKm }
                  : null
              }
              onCanvasContextMenu={handleCanvasContextMenu}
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
              onStampRealPlace={(name, lon, lat, category) => {
                ensureLayerOn(NODE_TO_LAYER[category]);
                const created = store.addNode({
                  category,
                  name,
                  lon,
                  lat,
                  faction: drawFaction as FactionId,
                  tier: category === 'place' ? 1 : 2,
                  pinned: true,
                  persistent: true,
                  basePop: category === 'place' ? 140 : undefined,
                  notes: 'Stamped via open-data coordinates (OpenStreetMap ODbL).',
                  reviewStatus: 'canon',
                });
                setSelection({ kind: 'node', id: created.id });
                notify(`Stamped "${name}" onto ${activeAge.name}`);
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

            {/* Guided Atlas Tour Context Bar OR Unified Bottom Verd-Bar */}
            {tourOpen ? (
              <AtlasTourBar
                stops={ATLAS_TOUR_STOPS}
                activeIndex={tourIndex}
                autoApplyStyle={tourAutoStyle}
                onToggleAutoApplyStyle={() => setTourAutoStyle((v) => !v)}
                onJumpToStop={(idx) => setTourIndex(idx)}
                onPrev={() => setTourIndex((i) => Math.max(0, i - 1))}
                onNext={() => setTourIndex((i) => Math.min(ATLAS_TOUR_STOPS.length - 1, i + 1))}
                onExit={() => setTourOpen(false)}
                onTriggerAction={handleTourAction}
              />
            ) : (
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
                setActiveGeoBox(null);
              }}
              onBulkFlagMultiSelection={() => {
                store.bulkUpdateSelection(multiSelection, { reviewStatus: 'unsure' });
                ensureLayerOn('reviewFlags');
                setMultiSelection([]);
                setActiveGeoBox(null);
              }}
              onClearMultiSelection={() => {
                setMultiSelection([]);
                setActiveGeoBox(null);
              }}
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
              mapAnchor={mapAnchor}
              onClearMapAnchor={() => setMapAnchor(null)}
              onDeployCoherentForce={(spec) => {
                ensureLayerOn('units');
                ensureLayerOn('serv');
                ensureLayerOn('links');
                ensureLayerOn('groups');
                const res = store.batchCreateForce(spec);
                setSelection({ kind: 'group', id: res.groupId });
              }}
              onQuickPlaceUnit={(unit) => {
                ensureLayerOn('units');
                const created = store.addUnit(unit);
                setSelection({ kind: 'unit', id: created.id });
                notify(`Placed "${created.label}"`);
              }}
              onQuickPlaceNode={(node) => {
                ensureLayerOn(NODE_TO_LAYER[node.category]);
                const created = store.addNode(node);
                setSelection({ kind: 'node', id: created.id });
                notify(`Placed "${created.name}"`);
              }}
              supplyVisualMode={supplyVisualMode}
              onToggleSupplyVisualMode={(forceState) => {
                setSupplyVisualMode((prev) => {
                  const next = typeof forceState === 'boolean' ? forceState : !prev;
                  if (next) ensureLayerOn('links');
                  notify(next ? 'Supply & Command view enabled' : 'Supply & Command view off');
                  return next;
                });
              }}
              onRepairIntegrity={() => {
                store.repairActiveAgeIntegrity();
              }}
              onOpenLocalPlanStudio={(templateId) => {
                // 1. Selected node with existing plan (and no explicit new template override) -> open it
                if (selection?.kind === 'node') {
                  const n = activeAge.nodes.find((nd) => nd.id === selection.id);
                  if (n) {
                    if (n.localPlanId && !templateId) {
                      setOpenPlanId(n.localPlanId);
                      return;
                    }
                    if (!n.localPlanId) {
                      const created = store.createLocalPlanForNode(
                        n.id,
                        n.name,
                        n.category,
                        templateId
                      );
                      setOpenPlanId(created.id);
                      notify(`Created local plan for "${n.name}"`);
                      return;
                    }
                    if (n.localPlanId) {
                      setOpenPlanId(n.localPlanId);
                      return;
                    }
                  }
                }
                // 2. If user asked for a specific template or placed a map anchor, create a fresh site node + plan
                if (templateId || mapAnchor) {
                  const [lon, lat] = mapAnchor || [26.5, 41.2];
                  const category =
                    templateId === 'airfield'
                      ? 'airfield'
                      : templateId === 'port' || templateId === 'coastal_fort'
                        ? 'base'
                        : templateId === 'inland_fort'
                          ? 'fort'
                          : 'site';
                  const title =
                    templateId === 'fob'
                      ? 'Forward Operating Base'
                      : templateId === 'inland_fort'
                        ? 'Fortress'
                        : templateId === 'port'
                          ? 'Naval Port'
                          : templateId === 'airfield'
                            ? 'Airfield'
                            : templateId === 'coastal_fort'
                              ? 'Coastal Fort'
                              : 'Local Site';
                  ensureLayerOn(NODE_TO_LAYER[category]);
                  const createdNode = store.addNode({
                    category,
                    name: title,
                    lon,
                    lat,
                    faction: drawFaction,
                    tier: 2,
                    notes: 'Created via Local Plan Studio shortcut.',
                    reviewStatus: 'canon',
                  });
                  const createdPlan = store.createLocalPlanForNode(
                    createdNode.id,
                    createdNode.name,
                    createdNode.category,
                    templateId
                  );
                  setSelection({ kind: 'node', id: createdNode.id });
                  setOpenPlanId(createdPlan.id);
                  notify(`Created "${createdNode.name}" with local plan`);
                  return;
                }
                // 3. Otherwise open the first existing local plan, or create a blank FOB site if none exist
                const firstPlan = Object.values(world.localPlans)[0];
                if (firstPlan) {
                  setOpenPlanId(firstPlan.id);
                } else {
                  ensureLayerOn('sites');
                  const createdNode = store.addNode({
                    category: 'site',
                    name: 'Forward Operating Base',
                    lon: 26.5,
                    lat: 41.2,
                    faction: drawFaction,
                    tier: 2,
                    notes: 'Created via Local Plan Studio shortcut.',
                    reviewStatus: 'canon',
                  });
                  const createdPlan = store.createLocalPlanForNode(
                    createdNode.id,
                    createdNode.name,
                    createdNode.category,
                    'fob'
                  );
                  setSelection({ kind: 'node', id: createdNode.id });
                  setOpenPlanId(createdPlan.id);
                  notify('Created first FOB local plan');
                }
              }}
              onOpenScenario={() => {
                setActiveScenarioId(world.scenarios[0]?.id || null);
                setScenarioPlayerOpen(true);
              }}
              onStartTour={() => handleStartTour()}
              onCreateTurn={() => store.createTurn()}
              onNotify={notify}
            />
            )}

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
              onCreateLocalPlan={(nodeId, name, category, templateId) => {
                const created = store.createLocalPlanForNode(nodeId, name, category, templateId);
                setOpenPlanId(created.id);
              }}
              onOpenGrowthTuner={() => openSettingsSection('growth')}
              onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom)}
            />

            {/* Floating Regional Terrain Fact Sheet (Point-and-Scout) */}
            <TerrainIntelCard
              open={intelOpen}
              loading={intelLoading}
              error={intelError}
              report={intelReport}
              targetCoord={intelCoord}
              radiusKm={intelRadiusKm}
              canPasteToSelected={Boolean(selectedEntityForNotes)}
              selectedLabel={selectedEntityForNotes?.label}
              onChangeRadius={(km) => {
                setIntelRadiusKm(km);
                if (intelCoord) void runTerrainIntel(intelCoord.lat, intelCoord.lon, km);
              }}
              onClose={() => setIntelOpen(false)}
              onFlyToFeature={(lon, lat) => mapRef.current?.flyTo(lon, lat, 9.5)}
              onStampHere={(name, lon, lat, notes) => {
                ensureLayerOn('sites');
                const created = store.addNode({
                  category: 'site',
                  name,
                  lon,
                  lat,
                  faction: drawFaction as FactionId,
                  tier: 2,
                  pinned: true,
                  persistent: true,
                  notes,
                  reviewStatus: 'canon',
                });
                setSelection({ kind: 'node', id: created.id });
                notify(`Stamped "${name}" with terrain fact sheet`);
              }}
              onPasteIntoSelected={handlePasteTerrainIntoSelected}
              onInspectEarthScout={(lon, lat) => inspectOnEarthScout(lon, lat, 12)}
            />

            {/* In-App Smart Right-Click Context Menu */}
            <MapContextMenu
              menu={contextMenu}
              activeGeoBox={activeGeoBox}
              multiSelection={multiSelection}
              onClose={() => setContextMenu(null)}
              onScoutTerrain={(lat, lon, r) => void runTerrainIntel(lat, lon, r)}
              onInspectEarthScout={(lon, lat) => inspectOnEarthScout(lon, lat, 12)}
              onQuickPlace={(kind, lon, lat) => handlePlaceAt(lon, lat, kind)}
              onStartDrawLine={(cat, coupled) => {
                setDrawLineCategory(cat);
                setDrawCoupledFrontMode(Boolean(coupled));
                if (coupled) ensureLayerOn('coupledFronts');
                setTool('drawLine');
              }}
              onStartDrawZone={(cat) => {
                setDrawZoneCategory(cat);
                setTool('drawZone');
              }}
              onStartMeasure={() => setTool('measure')}
              onCopyCoords={(lat, lon) => {
                const txt = `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`;
                navigator.clipboard?.writeText(txt).catch(() => {});
                notify(`Copied ${txt}`);
              }}
              onConvertBoxToZone={handleConvertBoxToZone}
              onLaunchScenarioFromBox={handleLaunchScenarioFromBox}
              onZoomToBox={handleZoomToBox}
              onGroupMultiSelection={handleGroupMultiSelection}
              onBulkFactionMultiSelection={(side) => {
                store.bulkUpdateSelection(multiSelection, { side });
                setMultiSelection([]);
                setActiveGeoBox(null);
              }}
              onBulkFlagMultiSelection={() => {
                store.bulkUpdateSelection(multiSelection, { reviewStatus: 'unsure' });
                ensureLayerOn('reviewFlags');
                setMultiSelection([]);
                setActiveGeoBox(null);
              }}
              onClearBox={() => {
                setActiveGeoBox(null);
                setMultiSelection([]);
              }}
              onDuplicateEntity={handleDuplicateTarget}
              onSaveEntityToCatalog={handleSaveTargetToCatalog}
              onToggleEntityFlag={handleToggleTargetFlag}
              onStartLinkTool={() => {
                ensureLayerOn('links');
                setTool('link');
              }}
              onDeleteEntity={handleDeleteTarget}
            />
          </div>
        )}

        {activeTab === 'earth' && (
          <div className="h-full w-full">
            <EarthScoutStudio
              age={activeAge}
              darkMode={darkMode}
              focusCoord={earthFocusCoord}
              onMoveUnit={(id, lon, lat) => store.updateUnit(id, { lon, lat }, true)}
              onMoveNode={(id, lon, lat) => store.updateNode(id, { lon, lat }, true)}
              onCreateAuthoredNode={(category, name, lon, lat, faction) => {
                ensureLayerOn(NODE_TO_LAYER[category]);
                store.addNode({
                  category,
                  name,
                  lon,
                  lat,
                  faction,
                  tier: category === 'place' ? 1 : 2,
                  pinned: true,
                  persistent: true,
                  notes: '',
                  reviewStatus: 'canon',
                });
                notify(`Authored "${name}" into ${activeAge.name}`);
              }}
              onCreateAuthoredUnit={(label, lon, lat, faction) => {
                ensureLayerOn('units');
                store.addUnit({
                  side: faction,
                  type: 'inf',
                  echelon: 'XX',
                  label,
                  lon,
                  lat,
                  strength: '12,000',
                  rangeKm: 0,
                  showRing: false,
                  notes: '',
                  isDraft: false,
                  reviewStatus: 'canon',
                });
                notify(`Authored unit "${label}" into ${activeAge.name}`);
              }}
              onJumpToStylizedAtlas={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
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
              onOpenSpreadsheet={() => openSpreadsheet('powers')}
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
              age={activeAge}
              meta={activeAge.meta}
              regions={activeAge.regions}
              units={activeAge.units}
              initialMode={regionsInitialMode}
              initialLedgerSheet={regionsInitialSheet}
              onUpdateMeta={store.updateMeta}
              onUpdateRegion={store.updateRegion}
              onAddRegion={store.addRegion}
              onDeleteRegion={store.deleteRegion}
              onUpdateUnit={(id, patch) => store.updateUnit(id, patch, false)}
              onUpdatePower={store.updatePower}
              onUpdateNode={(id, patch) => store.updateNode(id, patch, false)}
              onUpdateLine={(id, patch) => store.updateLine(id, patch, false)}
              onBatchUpdateAge={store.batchUpdateActiveAge}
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
              onRepairIntegrity={store.repairActiveAgeIntegrity}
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
          age={activeAge}
          originNode={activeAge.nodes.find((n) => n.localPlanId === activePlan.id) || null}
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
