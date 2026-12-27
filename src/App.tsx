import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Home, Mic, Moon, Mountain, Network, Sun, Type, Wrench, X } from 'lucide-react';
import { EarthScoutStudio } from './components/earth/EarthScoutStudio';
import { GlobalVoiceCompanion } from './components/GlobalVoiceCompanion';
import { AtlasMainMenu, type HubSectionId } from './components/hub/AtlasMainMenu';
import { AgeSwitcherBar } from './components/map/AgeSwitcherBar';
import { AtlasTourBar } from './components/map/AtlasTourBar';
import { CanonGraphModal, type CanonGraphTab } from './components/map/CanonGraphModal';
import { CreateAgeModal } from './components/map/CreateAgeModal';
import { EntityInspector } from './components/map/EntityInspector';
import { LivingWorldDock } from './components/map/LivingWorldDock';
import { LocalPlanModal } from './components/map/LocalPlanModal';
import { MapChatPanel, type MapChatSelectedEntity } from './components/map/MapChatPanel';
import { MapContextMenu, type CanvasContextMenuState } from './components/map/MapContextMenu';
import { WorldGuideModal } from './components/map/WorldGuideModal';
import { MapLeftRail } from './components/map/MapLeftRail';
import { MapStyleSwitcher } from './components/map/MapStyleSwitcher';
import { MergeStageModal } from './components/map/MergeStageModal';
import {
  SituationMapCanvas,
  type CanvasContextMenuPayload,
  type CanvasDropPayload,
  type ManifestBloom,
  type ManifestGhost,
  type SituationMapHandle,
} from './components/map/SituationMapCanvas';
import { TerrainIntelCard } from './components/map/TerrainIntelCard';
import { TerrainPainterPanel } from './components/map/TerrainPainterPanel';
import { UnderTheHoodModal, type UnderTheHoodTab } from './components/map/UnderTheHoodModal';
import { VerdBar } from './components/map/VerdBar';
import { VisibilityQuickPopover } from './components/map/VisibilityQuickPopover';
import { Omnibar } from './components/Omnibar';
import { ScenarioPlayer } from './components/scenario/ScenarioPlayer';
import { IndustryStudio } from './components/studios/IndustryStudio';
import { LibraryStudio } from './components/studios/LibraryStudio';
import { PowersTechStudio } from './components/studios/PowersTechStudio';
import { RegionsOobStudio } from './components/studios/RegionsOobStudio';
import { SettingsStudio } from './components/studios/SettingsStudio';
import { TimelineStudio } from './components/studios/TimelineStudio';
import { TransportStudio } from './components/studios/TransportStudio';
import type { LedgerSheetId } from './components/studios/WorldLedgerSheet';
import { WorldFileModal } from './components/WorldFileModal';
import { ATLAS_TOUR_STOPS, type TourActionKind } from './data/atlasTour';
import {
  createInitialLayers,
  FACTION_LABELS,
  LENS_PRESETS,
  MAP_STYLE_META,
} from './data/seedWorld';
import type { PinnedChatEntity } from './engine/chatPatchEngine';
import {
  DEFAULT_RUNTIME_CONFIG,
  loadRuntimeConfig,
  saveRuntimeConfig,
  type PerfTelemetry,
  type RuntimeConfig,
} from './engine/config';
import { analyzeNetworkBottlenecks } from './engine/graph';
import {
  loadHubLaunchPref,
  saveHubLaunchPref,
  type HubLaunchPref,
} from './engine/hubDiagnostics';
import { detectDuplicateClusters, diffAges } from './engine/identity';
import type { KernelUiAction } from './engine/kernel';
import { clearBaseMapCache } from './engine/mapRenderer';
import { resolveEffectiveRulebook } from './engine/registry';
import {
  computeGeoBoxDimensionsKm,
  fetchTerrainIntel,
  type GeoBox,
  type TerrainIntelReport,
} from './engine/terrainIntel';
import {
  scanRegionalTerrainPatch,
  type TerrainBrushKind,
} from './engine/terrainPainter';
import { LivingOrganismShell } from './components/living/LivingOrganismShell';
import {
  LIVING_RUN_PRESETS,
  type LivingRunPreset,
} from './engine/livingOrganism';
import type { ManifestFocus } from './engine/worldManifest';
import { useWorldStore } from './hooks/useWorldStore';
import type {
  AtlasCommand,
  CatalogItem,
  ChatThreadRecord,
  CustomLayerPreset,
  EntityRef,
  FactionId,
  GraphEntityKind,
  GroupKind,
  LayerKey,
  LensId,
  LineCategory,
  LivingMapLens,
  LonLat,
  ManifestRecipe,
  MapStyleId,
  MapTool,
  NodeCategory,
  RelationType,
  SelectionTarget,
  TerrainArtPatch,
  WorkspaceTab,
  WorldRulebookConfig,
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
  { id: 'transport', label: 'Transport' },
  { id: 'industry', label: 'Industry' },
  { id: 'powers', label: 'Powers' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'regions', label: 'Regions' },
  { id: 'library', label: 'Library' },
  { id: 'settings', label: 'Settings' },
];

const MAP_STYLE_ORDER: MapStyleId[] = [
  'imperial',
  'warroom',
  'satellite_ops',
  'maritime',
  'pastel_relief',
  'biome',
  'resource',
  'gallery',
  'tactical',
];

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
  const [activeCustomLayerPresetId, setActiveCustomLayerPresetId] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [incomingChatPinBatch, setIncomingChatPinBatch] = useState<PinnedChatEntity[] | null>(null);
  const [mapStyle, setMapStyle] = useState<MapStyleId>('imperial');
  const [galleryClean, setGalleryClean] = useState(false);
  // Collapsed by default so the entire viewport is pure uninterrupted map!
  const [railCollapsed, setRailCollapsed] = useState(true);

  const [tool, setTool] = useState<MapTool>('select');
  const [placeKind, setPlaceKind] = useState<NodeCategory | 'unit'>('unit');
  const [activeStampItem, setActiveStampItem] = useState<CatalogItem | null>(null);
  const [drawLineCategory, setDrawLineCategory] = useState<LineCategory>('front');
  const [drawZoneCategory, setDrawZoneCategory] = useState<ZoneCategory>('zone');
  const [drawOperatingAreaMode, setDrawOperatingAreaMode] = useState(false);
  const [drawCoupledFrontMode, setDrawCoupledFrontMode] = useState(false);
  const [drawFaction, setDrawFaction] = useState<string>('compact');
  const [drawRightFaction, setDrawRightFaction] = useState<FactionId>('turkey');
  const [linkRelation, setLinkRelation] = useState<RelationType>('supplies');

  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [multiSelection, setMultiSelection] = useState<EntityRef[]>([]);
  const [activeGeoBox, setActiveGeoBox] = useState<GeoBox | null>(null);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeAreaPickMode, setMergeAreaPickMode] = useState(false);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const [highlightFlaggedOnly, setHighlightFlaggedOnly] = useState(false);
  const [supplyVisualMode, setSupplyVisualMode] = useState(false);
  const [mapAnchor, setMapAnchor] = useState<LonLat | null>(null);

  // Canon/Deduplication/Graph Workbench, Age Diff Overlay, Logistics Path & Choke-Points
  const [canonModalOpen, setCanonModalOpen] = useState(false);
  const [canonInitialTab, setCanonInitialTab] = useState<CanonGraphTab>('dedupe');
  const [underTheHoodOpen, setUnderTheHoodOpen] = useState(false);
  const [underTheHoodTab, setUnderTheHoodTab] = useState<UnderTheHoodTab>('presets');
  const [underTheHoodFocusParam, setUnderTheHoodFocusParam] = useState<string | null>(null);
  const [pendingResumeThreadId, setPendingResumeThreadId] = useState<string | null>(null);

  const effectiveRulebook = useMemo(
    () => resolveEffectiveRulebook(world.rulebook),
    [world.rulebook]
  );

  const handleOpenUnderTheHood = useCallback(
    (focusParamKey?: string, initialTab?: UnderTheHoodTab) => {
      if (focusParamKey === 'combat.algorithm') {
        setUnderTheHoodTab('algorithms');
        setUnderTheHoodFocusParam(null);
      } else if (focusParamKey) {
        setUnderTheHoodTab('constants');
        setUnderTheHoodFocusParam(focusParamKey);
      } else {
        setUnderTheHoodTab(initialTab || 'presets');
        setUnderTheHoodFocusParam(null);
      }
      setUnderTheHoodOpen(true);
    },
    []
  );

  const handleChangeRuleStrictness = useCallback(
    (strictness: WorldRulebookConfig['strictness']) => {
      store.updateRulebook({ ...effectiveRulebook, strictness });
    },
    [store, effectiveRulebook]
  );

  const [activeDiffPair, setActiveDiffPair] = useState<{
    fromAgeId: string;
    toAgeId: string;
  } | null>(null);
  const [highlightedLogisticsPath, setHighlightedLogisticsPath] = useState<{
    waypoints: LonLat[];
    label: string;
  } | null>(null);
  const [chokepointIds, setChokepointIds] = useState<string[]>([]);

  const duplicateClustersCount = useMemo(
    () => detectDuplicateClusters(activeAge).length,
    [activeAge]
  );

  const chokepointCount = useMemo(
    () => analyzeNetworkBottlenecks(activeAge, 8).length,
    [activeAge]
  );

  const ageDiffOverlay = useMemo(() => {
    if (!activeDiffPair) return null;
    const fromAge = world.ages.find((a) => a.id === activeDiffPair.fromAgeId);
    const toAge = world.ages.find((a) => a.id === activeDiffPair.toAgeId);
    if (!fromAge || !toAge) return null;
    return diffAges(fromAge, toAge);
  }, [activeDiffPair, world.ages]);

  const handleOpenCanonWorkbench = useCallback((tab: CanonGraphTab = 'dedupe') => {
    setCanonInitialTab(tab);
    setCanonModalOpen(true);
  }, []);

  const handleSetAgeDiff = useCallback(
    (fromAgeId: string | null, toAgeId: string | null) => {
      if (!fromAgeId || !toAgeId) {
        setActiveDiffPair(null);
        notify('Age diff overlay cleared');
        return;
      }
      setActiveDiffPair({ fromAgeId, toAgeId });
      if (toAgeId !== activeAge.id) {
        store.setActiveAge(toAgeId);
      }
      setActiveTab('map');
      const f = world.ages.find((a) => a.id === fromAgeId);
      const t = world.ages.find((a) => a.id === toAgeId);
      if (f && t) {
        notify(`Diff overlay: Y${f.meta.year} → Y${t.meta.year}`);
      }
    },
    [activeAge.id, store, world.ages, notify]
  );

  const handleToggleSupplyFlows = useCallback(
    (forceState?: boolean) => {
      const next =
        typeof forceState === 'boolean' ? forceState : !runtimeConfig.animateSupplyFlows;
      handleUpdateRuntimeConfig({ animateSupplyFlows: next });
      notify(next ? 'Living logistics flow pulses enabled' : 'Logistics flow pulses paused');
    },
    [runtimeConfig.animateSupplyFlows, handleUpdateRuntimeConfig, notify]
  );

  const handleHighlightLogisticsPath = useCallback(
    (waypoints: LonLat[] | null, label?: string) => {
      if (!waypoints || waypoints.length < 2) {
        setHighlightedLogisticsPath(null);
        return;
      }
      setHighlightedLogisticsPath({ waypoints, label: label || 'Logistics Corridor' });
      setActiveTab('map');
      const mid = waypoints[Math.floor(waypoints.length / 2)];
      window.setTimeout(() => {
        mapRef.current?.flyTo(mid[0], mid[1], 3.2);
      }, 40);
    },
    []
  );

  // Regional Terrain Intel Fact Sheet state
  const [intelOpen, setIntelOpen] = useState(false);
  const [intelLoading, setIntelLoading] = useState(false);
  const [intelError, setIntelError] = useState<string | null>(null);
  const [intelReport, setIntelReport] = useState<TerrainIntelReport | null>(null);
  const [intelCoord, setIntelCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [intelRadiusKm, setIntelRadiusKm] = useState(10);
  const intelReqSeqRef = useRef(0);

  // Regional High-Res Art Terrain Scanner & Interactive Brush Painter state
  const [terrainPainterOpen, setTerrainPainterOpen] = useState(false);
  const [terrainScanning, setTerrainScanning] = useState(false);
  const [activeTerrainPatchId, setActiveTerrainPatchId] = useState<string | null>(null);
  const [activeTerrainBrush, setActiveTerrainBrush] = useState<TerrainBrushKind>('forest');
  const [terrainBrushRadius, setTerrainBrushRadius] = useState<number>(1.3);

  const handleScanTerrainBounds = useCallback(
    async (bounds: [number, number, number, number], customName?: string) => {
      setTerrainPainterOpen(true);
      setTerrainScanning(true);
      try {
        const patch = await scanRegionalTerrainPatch(bounds, {
          name: customName,
          cols: 24,
          rows: 24,
        });
        store.addTerrainPatch(patch);
        setActiveTerrainPatchId(patch.id);
        setActiveGeoBox(null);
        // Smoothly zoom in if zoomed way out so the user immediately sees the crisp painted detail
        const cam = mapRef.current?.getCamera();
        const cLon = (patch.bounds[0] + patch.bounds[2]) / 2;
        const cLat = (patch.bounds[1] + patch.bounds[3]) / 2;
        if (!cam || cam.k < 2.2) {
          const spanLon = Math.max(0.5, patch.bounds[2] - patch.bounds[0]);
          const targetZoom = Math.max(2.4, Math.min(7.5, 16 / spanLon));
          mapRef.current?.flyTo(cLon, cLat, targetZoom);
        }
        notify(
          `Painted ${patch.name} (${patch.source === 'live_dem_osm' ? 'Live DEM+OSM' : 'Atlas Relief'})`
        );
      } catch {
        notify('Terrain scan failed — please try a smaller region');
      } finally {
        setTerrainScanning(false);
      }
    },
    [store, notify]
  );

  const handleScanActiveBox = useCallback(() => {
    if (!activeGeoBox) {
      setTool('boxSelect');
      notify('Drag a rectangle on the map, then click Scan Marked Box');
      return;
    }
    void handleScanTerrainBounds([
      activeGeoBox.minLon,
      activeGeoBox.minLat,
      activeGeoBox.maxLon,
      activeGeoBox.maxLat,
    ]);
  }, [activeGeoBox, handleScanTerrainBounds, notify]);

  const handleScanCurrentViewport = useCallback(() => {
    const vp = mapRef.current?.getViewportBounds();
    if (!vp) {
      void handleScanTerrainBounds([25.2, 40.3, 29.2, 42.4], 'Thrace & Straits Sector');
      return;
    }
    const cLon = (vp.minLon + vp.maxLon) / 2;
    const cLat = (vp.minLat + vp.maxLat) / 2;
    const halfLon = Math.max(0.4, Math.min(5.0, (vp.maxLon - vp.minLon) * 0.44));
    const halfLat = Math.max(0.3, Math.min(3.8, (vp.maxLat - vp.minLat) * 0.44));
    void handleScanTerrainBounds([
      cLon - halfLon,
      cLat - halfLat,
      cLon + halfLon,
      cLat + halfLat,
    ]);
  }, [handleScanTerrainBounds]);

  const handlePaintTerrainAt = useCallback(
    (lon: number, lat: number) => {
      store.paintTerrainPatchAt(
        activeTerrainPatchId,
        lon,
        lat,
        activeTerrainBrush,
        terrainBrushRadius
      );
    },
    [store, activeTerrainPatchId, activeTerrainBrush, terrainBrushRadius]
  );

  const chatSelectedEntity = useMemo<MapChatSelectedEntity | null>(() => {
    if (!selection) return null;
    if (selection.kind === 'unit') {
      const u = activeAge.units.find((x) => x.id === selection.id);
      if (!u) return null;
      return {
        kind: 'unit',
        id: u.id,
        label: u.label,
        summary: `${FACTION_LABELS[u.side] || u.side} · ${u.echelon || u.type}${u.strength ? ` · ${u.strength}` : ''}`,
        lon: u.lon,
        lat: u.lat,
      };
    }
    if (selection.kind === 'node') {
      const n = activeAge.nodes.find((x) => x.id === selection.id);
      if (!n) return null;
      return {
        kind: 'node',
        id: n.id,
        label: n.name,
        summary: `${n.category}${n.faction ? ` · ${FACTION_LABELS[n.faction] || n.faction}` : ''}`,
        lon: n.lon,
        lat: n.lat,
      };
    }
    if (selection.kind === 'line') {
      const l = activeAge.lines.find((x) => x.id === selection.id);
      if (!l) return null;
      const mid = l.pts[Math.floor(l.pts.length / 2)];
      return {
        kind: 'line',
        id: l.id,
        label: l.label || l.category,
        summary: `${l.category} line (${l.pts.length} pts)`,
        lon: mid?.[0],
        lat: mid?.[1],
      };
    }
    if (selection.kind === 'zone') {
      const z = activeAge.zones.find((x) => x.id === selection.id);
      if (!z) return null;
      const pt = z.center || z.pts?.[0];
      return {
        kind: 'zone',
        id: z.id,
        label: z.label,
        summary: `${z.category} zone`,
        lon: pt?.[0],
        lat: pt?.[1],
      };
    }
    if (selection.kind === 'group') {
      const g = (activeAge.groups || []).find((x) => x.id === selection.id);
      if (!g) return null;
      return {
        kind: 'group',
        id: g.id,
        label: g.name,
        summary: `${g.kind} group (${g.members.length} members)`,
      };
    }
    if (selection.kind === 'coupledFront') {
      const cf = (activeAge.coupledFronts || []).find((x) => x.id === selection.id);
      if (!cf) return null;
      const mid = cf.arcPts[Math.floor(cf.arcPts.length / 2)];
      return {
        kind: 'coupledFront',
        id: cf.id,
        label: cf.name,
        summary: `Coupled front (${cf.leftSide} vs ${cf.rightSide})`,
        lon: mid?.[0],
        lat: mid?.[1],
      };
    }
    return null;
  }, [selection, activeAge]);

  // Earth Scout <-> Map bidirectional camera sync state
  const [earthFocusCoord, setEarthFocusCoord] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const earthCameraRef = useRef<{ lat: number; lng: number; zoom: number } | null>(null);
  const lastMapCameraRef = useRef<{ lon: number; lat: number; k: number } | null>(null);
  const pendingMapRestoreRef = useRef<{ lon: number; lat: number; k: number } | null>(null);

  const [openPlanId, setOpenPlanId] = useState<string | null>(null);
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [createAgeOpen, setCreateAgeOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [scenarioPlayerOpen, setScenarioPlayerOpen] = useState(false);
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [launchPref, setLaunchPref] = useState<HubLaunchPref>(() => loadHubLaunchPref());
  const [hubInitialSection, setHubInitialSection] = useState<HubSectionId>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.hash === '#diagnostics') return 'diagnostics';
      if (window.location.hash === '#chat') return 'chat';
      if (window.location.hash === '#knowledge') return 'knowledge';
      if (window.location.hash === '#settings') return 'settings';
    }
    return 'worlds';
  });
  const [studioMode, setStudioMode] = useState<'studio' | 'living'>(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#living') return 'living';
    return 'studio';
  });
  const [livingLens, setLivingLens] = useState<LivingMapLens>('atlas');
  const [hubOpen, setHubOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      if (['#hub', '#diagnostics', '#chat', '#knowledge', '#settings'].includes(window.location.hash)) {
        return true;
      }
      if (window.location.hash === '#map' || window.location.hash === '#living') return false;
    }
    return loadHubLaunchPref() === 'hub';
  });

  useEffect(() => {
    const syncFromHash = () => {
      const h = window.location.hash;
      if (h === '#map') {
        setStudioMode('studio');
        setHubOpen(false);
      } else if (h === '#living') {
        setStudioMode('living');
        setHubOpen(false);
      } else if (h === '#hub') {
        setHubInitialSection('worlds');
        setHubOpen(true);
      } else if (h === '#diagnostics') {
        setHubInitialSection('diagnostics');
        setHubOpen(true);
      } else if (h === '#chat') {
        setHubInitialSection('chat');
        setHubOpen(true);
      } else if (h === '#knowledge') {
        setHubInitialSection('knowledge');
        setHubOpen(true);
      } else if (h === '#settings') {
        setHubInitialSection('settings');
        setHubOpen(true);
      }
    };
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const handleChangeLaunchPref = useCallback(
    (pref: HubLaunchPref) => {
      setLaunchPref(pref);
      saveHubLaunchPref(pref);
      notify(
        pref === 'hub'
          ? 'Main Menu Hub will open first on launch'
          : 'Studio will jump straight into your active world on launch'
      );
    },
    [notify]
  );

  const handleEnterWorld = useCallback(
    (targetTab?: WorkspaceTab, openWargame?: boolean) => {
      setStudioMode('studio');
      setHubOpen(false);
      if (typeof window !== 'undefined') window.location.hash = '#map';
      if (openWargame) {
        setActiveScenarioId(world.scenarios[0]?.id || null);
        setScenarioPlayerOpen(true);
        return;
      }
      setScenarioPlayerOpen(false);
      setActiveTab(targetTab || 'map');
    },
    [world.scenarios]
  );

  const handleEnterLivingWorld = useCallback(
    (opts?: {
      preset?: LivingRunPreset;
      forkAge?: boolean;
      rulesLocked?: boolean;
      resume?: boolean;
    }) => {
      const preset = opts?.preset || LIVING_RUN_PRESETS[0];
      if (!opts?.resume || !world.livingOrganism) {
        store.startLivingOrganismRun({
          faction: preset.faction,
          directive: preset.directive,
          runLabel: preset.title,
          forkAge: opts?.forkAge ?? true,
          rulesLocked: opts?.rulesLocked ?? true,
        });
      }
      setLivingLens('atlas');
      setScenarioPlayerOpen(false);
      setActiveTab('map');
      setChatOpen(false);
      setStudioMode('living');
      setHubOpen(false);
      if (typeof window !== 'undefined') window.location.hash = '#living';
      window.setTimeout(() => {
        mapRef.current?.flyTo(preset.camera[0], preset.camera[1], preset.camera[2]);
      }, 80);
    },
    [store, world.livingOrganism]
  );

  // Ensure direct #living navigation always initializes a run if none exists yet
  useEffect(() => {
    if (studioMode === 'living' && !hubOpen && !world.livingOrganism) {
      const p = LIVING_RUN_PRESETS[0];
      store.startLivingOrganismRun({
        faction: p.faction,
        directive: p.directive,
        runLabel: p.title,
        forkAge: false,
        rulesLocked: true,
      });
    }
  }, [studioMode, hubOpen, world.livingOrganism, store]);

  const handleResumeChatThread = useCallback(
    (thread: ChatThreadRecord) => {
      setHubOpen(false);
      setScenarioPlayerOpen(false);
      setActiveTab('map');
      setPendingResumeThreadId(thread.id);
      if (thread.anchor) {
        setMapAnchor(thread.anchor);
        window.setTimeout(() => {
          mapRef.current?.flyTo(thread.anchor![0], thread.anchor![1], 6.5);
        }, 60);
      }
      setChatOpen(true);
      notify(`Resumed chat "${thread.title}"`);
    },
    [notify]
  );

  useEffect(() => {
    if (activeTab !== 'map' || scenarioPlayerOpen) return;
    const pending = pendingMapRestoreRef.current;
    if (!pending) return;
    pendingMapRestoreRef.current = null;
    const timer = window.setTimeout(() => {
      mapRef.current?.setCameraImmediate(pending.lon, pending.lat, pending.k);
    }, 20);
    return () => window.clearTimeout(timer);
  }, [activeTab, scenarioPlayerOpen]);

  const handleSwitchTab = useCallback(
    (nextTab: WorkspaceTab) => {
      if (nextTab === activeTab) return;
      if (activeTab === 'map') {
        const cam = mapRef.current?.getCamera();
        if (cam) {
          lastMapCameraRef.current = cam;
          if (nextTab === 'earth') {
            const z = Math.round(Math.max(3, Math.min(18, 5.53 + Math.log2(cam.k))));
            setEarthFocusCoord({ lat: cam.lat, lng: cam.lon, zoom: z, seq: Date.now() });
          }
        }
      } else if (nextTab === 'earth' && lastMapCameraRef.current) {
        const cam = lastMapCameraRef.current;
        const z = Math.round(Math.max(3, Math.min(18, 5.53 + Math.log2(cam.k))));
        setEarthFocusCoord({ lat: cam.lat, lng: cam.lon, zoom: z, seq: Date.now() });
      }
      if (nextTab === 'map') {
        if (activeTab === 'earth' && earthCameraRef.current) {
          const ec = earthCameraRef.current;
          const atlasK = Math.max(0.22, Math.min(16, Math.pow(2, ec.zoom - 5.53)));
          pendingMapRestoreRef.current = { lon: ec.lng, lat: ec.lat, k: atlasK };
          lastMapCameraRef.current = { lon: ec.lng, lat: ec.lat, k: atlasK };
        } else if (lastMapCameraRef.current && !pendingMapRestoreRef.current) {
          pendingMapRestoreRef.current = { ...lastMapCameraRef.current };
        }
      }
      setActiveTab(nextTab);
    },
    [activeTab]
  );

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

  // Living World: detect newly manifested entries -> bloom ripples, turn on needed layers, glide camera
  const [manifestBlooms, setManifestBlooms] = useState<ManifestBloom[]>([]);
  const [manifestGhosts, setManifestGhosts] = useState<ManifestGhost[]>([]);
  const [livingAutoFollow, setLivingAutoFollow] = useState(true);
  const [chatPanelWidth, setChatPanelWidth] = useState(440);
  const seenManifestIdsRef = useRef<{ worldId: string; ids: Set<string> } | null>(null);

  useEffect(() => {
    const log = world.manifestLog || [];
    if (!seenManifestIdsRef.current || seenManifestIdsRef.current.worldId !== world.id) {
      seenManifestIdsRef.current = {
        worldId: world.id,
        ids: new Set(log.map((e) => e.id)),
      };
      return;
    }
    const seen = seenManifestIdsRef.current.ids;
    const fresh = log.filter((e) => !seen.has(e.id));
    if (!fresh.length) return;
    fresh.forEach((e) => seen.add(e.id));

    const freshItems = fresh.flatMap((e) => e.items);
    if (!freshItems.length) return;

    const now = Date.now();
    const addedBlooms: ManifestBloom[] = freshItems.map((it) => ({
      id: `${it.id}-${now}`,
      lon: it.lon,
      lat: it.lat,
      label: it.label,
      kind: it.kind,
      pts: it.pts,
      startedAt: now,
    }));
    setManifestBlooms((prev) => [
      ...prev.filter((b) => now - b.startedAt < 7500),
      ...addedBlooms,
    ]);

    // Turn on the map layers corresponding to the manifested entities so the user sees them immediately
    const layersToOpen = new Set<LayerKey>();
    for (const it of freshItems) {
      if (it.kind === 'unit') {
        layersToOpen.add('units');
      } else if (it.kind === 'node') {
        const node = activeAge.nodes.find((n) => n.id === it.id);
        layersToOpen.add(node ? NODE_TO_LAYER[node.category] : 'sites');
      } else if (it.kind === 'line') {
        const line = activeAge.lines.find((l) => l.id === it.id);
        layersToOpen.add(line ? LINE_TO_LAYER[line.category] : 'routes');
      } else if (it.kind === 'zone') {
        const zone = activeAge.zones.find((z) => z.id === it.id);
        layersToOpen.add(zone ? ZONE_TO_LAYER[zone.category] : 'zones');
      }
    }
    layersToOpen.forEach((lk) => ensureLayerOn(lk));

    if (livingAutoFollow && activeTab === 'map') {
      const avgLon = freshItems.reduce((s, i) => s + i.lon, 0) / freshItems.length;
      const avgLat = freshItems.reduce((s, i) => s + i.lat, 0) / freshItems.length;
      mapRef.current?.flyTo(avgLon, avgLat, freshItems.length > 1 ? 5.2 : 6.2);
    }
  }, [world.id, world.manifestLog, activeAge.nodes, activeAge.lines, activeAge.zones, ensureLayerOn, livingAutoFollow, activeTab]);

  useEffect(() => {
    if (!manifestBlooms.length) return;
    const timer = window.setTimeout(() => {
      const cutoff = Date.now();
      setManifestBlooms((prev) => prev.filter((b) => cutoff - b.startedAt < 7500));
    }, 7600);
    return () => window.clearTimeout(timer);
  }, [manifestBlooms]);

  const getLivingViewFocus = useCallback((): ManifestFocus | null => {
    const cam = mapRef.current?.getCamera();
    if (!cam) return null;
    const radiusKm = Math.max(220, Math.min(1200, Math.round(1400 / Math.max(0.5, cam.k))));
    return { lon: cam.lon, lat: cam.lat, radiusKm };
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

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'v' && !inField && !hubOpen) {
        e.preventDefault();
        setVoiceOpen((v) => !v);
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
        !hubOpen &&
        !commandPaletteOpen &&
        !underTheHoodOpen &&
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
          mapRef.current?.flyTo(19.0, 36.5, 0.42);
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
        else if (underTheHoodOpen) setUnderTheHoodOpen(false);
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
    hubOpen,
    contextMenu,
    underTheHoodOpen,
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
    setActiveCustomLayerPresetId(null);
  }, []);

  const handleShowAllLayers = useCallback(() => {
    setLayers((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next) as LayerKey[]) {
        next[k] = true;
      }
      return next;
    });
    setGalleryClean(false);
    setActiveLens('custom');
    setActiveCustomLayerPresetId(null);
    notify('Showing all map layers');
  }, [notify]);

  const handleResetBaseLayers = useCallback(() => {
    applyLens('bare');
    notify('Reset to base cartography layers');
  }, [applyLens, notify]);

  const handleApplyCustomLayerPreset = useCallback(
    (preset: CustomLayerPreset) => {
      setLayers((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next) as LayerKey[]) {
          next[k] = Boolean(preset.layers[k]);
        }
        return next;
      });
      setGalleryClean(false);
      setActiveLens('custom');
      setActiveCustomLayerPresetId(preset.id);
      notify(`Loaded layer set "${preset.name}"`);
    },
    [notify]
  );

  const handleSaveCustomLayerPreset = useCallback(
    (name: string, overwriteId?: string) => {
      const saved = store.saveCustomLayerPreset(name, layers, overwriteId);
      setActiveCustomLayerPresetId(saved.id);
    },
    [store, layers]
  );

  const handleDeleteCustomLayerPreset = useCallback(
    (presetId: string) => {
      store.deleteCustomLayerPreset(presetId);
      setActiveCustomLayerPresetId((curr) => (curr === presetId ? null : curr));
    },
    [store]
  );

  const handleApplyCommandBatch = useCallback(
    (
      items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
      sourceLabel: string,
      opts?: { source?: 'ai' | 'manual'; faction?: FactionId }
    ) => {
      store.dispatchCommandBatch(items, sourceLabel, opts);
      if (items.some((it) => it.command?.type === 'ADD_EDGE')) {
        ensureLayerOn('links');
      }
    },
    [store, ensureLayerOn]
  );

  const handleForkWhatIf = useCallback(
    (
      items: Array<{ command?: AtlasCommand; recipes?: ManifestRecipe[] }>,
      branchTitle: string,
      opts?: { source?: 'ai' | 'manual'; faction?: FactionId }
    ) => {
      const res = store.forkAgeWithBatch(items, branchTitle, opts);
      if (items.some((it) => it.command?.type === 'ADD_EDGE')) {
        ensureLayerOn('links');
      }
      setActiveDiffPair({ fromAgeId: res.originalAgeId, toAgeId: res.forkedAgeId });
      setActiveTab('map');
    },
    [store, ensureLayerOn]
  );

  const handleSendMultiSelectionToChat = useCallback(() => {
    if (multiSelection.length === 0) return;
    const pinned: PinnedChatEntity[] = [];
    let sumLon = 0;
    let sumLat = 0;
    let coordCount = 0;
    for (const ref of multiSelection.slice(0, 8)) {
      if (ref.kind === 'unit') {
        const u = activeAge.units.find((x) => x.id === ref.id);
        if (u) {
          pinned.push({ kind: 'unit', id: u.id, label: u.label });
          sumLon += u.lon;
          sumLat += u.lat;
          coordCount++;
        }
      } else if (ref.kind === 'node') {
        const n = activeAge.nodes.find((x) => x.id === ref.id);
        if (n) {
          pinned.push({ kind: 'node', id: n.id, label: n.name });
          sumLon += n.lon;
          sumLat += n.lat;
          coordCount++;
        }
      }
    }
    if (pinned.length === 0) return;
    if (coordCount > 0) {
      setMapAnchor([sumLon / coordCount, sumLat / coordCount]);
    }
    setIncomingChatPinBatch(pinned);
    setActiveTab('map');
    setChatOpen(true);
    notify(
      `Pinned ${pinned.length} selected ${pinned.length === 1 ? 'entity' : 'entities'} into AI Chat JSON context`
    );
  }, [multiSelection, activeAge.units, activeAge.nodes, notify]);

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
    setActiveCustomLayerPresetId(null);
  };

  const toggleLayerBatch = (keys: LayerKey[], enabled: boolean) => {
    setLayers((prev) => {
      const next = { ...prev };
      for (const k of keys) next[k] = enabled;
      return next;
    });
    setActiveLens('custom');
    setActiveCustomLayerPresetId(null);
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
    const isOperatingArea = drawOperatingAreaMode;
    const created = store.addZone({
      category: drawZoneCategory,
      label: isOperatingArea ? 'Local Operating Area' : `New ${drawZoneCategory}`,
      side: isOperatingArea ? 'tribes' : undefined,
      pts,
      subtype: isOperatingArea
        ? 'operating_area'
        : drawZoneCategory === 'tier'
          ? 'outer'
          : drawZoneCategory === 'fourthZone'
            ? 'chronic'
            : undefined,
      color: isOperatingArea
        ? '#7c5c3e'
        : drawZoneCategory === 'legion'
          ? '#5a4a86'
          : undefined,
      reviewStatus: 'canon',
    });
    if (isOperatingArea) setDrawOperatingAreaMode(false);
    setSelection({ kind: 'zone', id: created.id });
    setTool('select');
    notify(isOperatingArea ? 'Created hatched local operating area' : `Created ${drawZoneCategory} area`);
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

  if (hubOpen) {
    return (
      <>
        <AtlasMainMenu
          world={world}
          activeAge={activeAge}
          projects={store.projects}
          rulebook={effectiveRulebook}
          runtimeConfig={runtimeConfig}
          darkMode={darkMode}
          launchPref={launchPref}
          initialSection={hubInitialSection}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onChangeLaunchPref={handleChangeLaunchPref}
          onUpdateRuntimeConfig={handleUpdateRuntimeConfig}
          onEnterWorld={handleEnterWorld}
          onEnterLivingWorld={handleEnterLivingWorld}
          onSwitchProject={store.switchProject}
          onCreateProject={store.createProject}
          onDeleteProject={store.deleteProject}
          onExportWorldJson={store.exportWorldJson}
          onImportWorldJson={store.importWorldJson}
          onSaveWorldToDisk={store.saveWorldToDisk}
          onLoadWorldFromDisk={store.loadWorldFromDisk}
          onOpenUnderTheHood={() => handleOpenUnderTheHood()}
          onUpsertChatThread={store.upsertChatThread}
          onDeleteChatThread={store.deleteChatThread}
          onResumeChatOnMap={handleResumeChatThread}
          onAddMemoryEntry={store.addMemoryEntry}
          onSweepExpiredMemories={store.sweepExpiredWorldMemories}
          onAddLibraryDoc={store.addLibraryDoc}
          onImportKnowledgeBundle={store.importKnowledgeBundle}
          onUpdateChatCustomInstructions={store.updateChatCustomInstructions}
          onUpdateChatStylePrefs={store.updateChatStylePrefs}
          onUpsertCustomChatMode={store.upsertCustomChatMode}
          onDeleteOrResetCustomChatMode={store.deleteOrResetCustomChatMode}
          onNotify={notify}
        />
        <UnderTheHoodModal
          open={underTheHoodOpen}
          rulebook={effectiveRulebook}
          initialTab={underTheHoodTab}
          focusParamKey={underTheHoodFocusParam}
          scopeLabel={world.title}
          onChangeRulebook={store.updateRulebook}
          onResetDefaults={store.resetRulebook}
          onClose={() => setUnderTheHoodOpen(false)}
        />
        {(toast || store.saveError) && (
          <div className="glass-panel pointer-events-none fixed bottom-6 right-6 z-50 rounded-2xl px-4 py-2 text-xs font-medium text-[#2c2f33] dark:text-slate-100 shadow-lg">
            {store.saveError || toast}
          </div>
        )}
      </>
    );
  }

  // Focused Living World ("Living Organism") Mode — calm chronicle + Decisions-Only lock over full-bleed map
  if (studioMode === 'living' && world.livingOrganism) {
    const lo = world.livingOrganism;
    const livingLayers: Record<LayerKey, boolean> = (() => {
      const base: Record<LayerKey, boolean> = { ...layers };
      if (livingLens === 'supply') {
        base.rail = true;
        base.routes = true;
        base.supply = true;
        base.links = true;
        base.bases = true;
        base.serv = true;
        base.cross = true;
        base.units = true;
        base.ind = false;
        base.agri = false;
      } else if (livingLens === 'industry') {
        base.ind = true;
        base.oil = true;
        base.mines = true;
        base.agri = true;
        base.rail = true;
        base.cargo = true;
        base.serv = true;
        base.units = false;
        base.fronts = false;
      } else if (livingLens === 'tension') {
        base.control = true;
        base.borders = true;
        base.fronts = true;
        base.coupledFronts = true;
        base.forts = true;
        base.units = true;
        base.axis = true;
        base.agri = false;
      } else {
        base.relief = true;
        base.hydro = true;
        base.places = true;
        base.borders = true;
        base.rail = true;
        base.routes = true;
        base.bases = true;
        base.forts = true;
        base.units = true;
        base.ind = true;
        base.serv = true;
        base.agri = true;
        base.sites = true;
      }
      return base;
    })();

    const livingHotspots = lo.situations
      .filter((s) => s.status === 'active')
      .map((s) => ({
        id: s.id,
        lon: s.anchor[0],
        lat: s.anchor[1],
        label: s.title,
        progress: s.progress,
        category: s.category,
      }));

    const livingChokepoints =
      livingLens === 'supply'
        ? analyzeNetworkBottlenecks(activeAge, 8).map((c) => c.entityId)
        : [];

    const livingMapStyle: MapStyleId =
      livingLens === 'supply'
        ? 'warroom'
        : livingLens === 'industry'
          ? 'imperial'
          : livingLens === 'tension'
            ? 'tactical'
            : mapStyle;

    return (
      <div className="studio-shell dark-adapt-ui relative h-screen w-screen overflow-hidden bg-[#161e28] text-[#2c2f33]">
        <SituationMapCanvas
          ref={mapRef}
          age={activeAge}
          baseMap={world.baseMap}
          mapStyle={livingMapStyle}
          galleryClean={false}
          darkMode={darkMode}
          lockDirectEditing={lo.rulesLocked}
          livingHotspots={livingHotspots}
          manifestBlooms={manifestBlooms}
          manifestGhosts={manifestGhosts}
          supplyVisualMode={livingLens === 'supply'}
          chokepointIds={livingChokepoints}
          mapAnchor={mapAnchor}
          onMapAnchor={(lon, lat) => setMapAnchor([lon, lat])}
          runtimeConfig={runtimeConfig}
          cacheEpoch={cacheEpoch}
          proposals={[]}
          layers={livingLayers}
          tool="select"
          placeKind="unit"
          activeStampItem={null}
          drawLineCategory="supply"
          drawZoneCategory="agri"
          drawCoupledFrontMode={false}
          linkRelation="supplies"
          drawFaction={lo.startingFaction}
          selection={selection}
          multiSelection={[]}
          highlightFlaggedOnly={false}
          onSelect={setSelection}
          onMultiSelect={() => {}}
          onPlaceAt={() => {}}
          onStampAt={() => {}}
          onDropPayloadAt={() => {}}
          onCommitLine={() => {}}
          onCommitZone={() => {}}
          onCommitLink={() => {}}
          onMoveUnit={(id, lon, lat) => {
            if (!lo.rulesLocked) store.updateUnit(id, { lon, lat }, false);
          }}
          onMoveNode={(id, lon, lat) => {
            if (!lo.rulesLocked) store.updateNode(id, { lon, lat }, false);
          }}
          onMoveGroupBy={() => {}}
          onToggleGroupCollapsed={() => {}}
          onUpdateLinePts={(id, pts) => {
            if (!lo.rulesLocked) store.updateLine(id, { pts }, false);
          }}
          onUpdateZonePts={(id, pts) => {
            if (!lo.rulesLocked) store.updateZone(id, { pts }, false);
          }}
          onUpdateCoupledFrontArc={() => {}}
          onPushHistory={store.pushHistoryCheckpoint}
          onOpenLocalPlan={(planId) => setOpenPlanId(planId)}
          terrainPatches={world.terrainPatches || []}
          activeTerrainPatchId={null}
          terrainPainterOpen={false}
          onPaintTerrainAt={() => {}}
          onExitDrawTool={() => {}}
        />

        <LivingOrganismShell
          worldTitle={world.title}
          age={activeAge}
          livingOrganism={lo}
          livingWorld={world.livingWorld}
          progressionEvents={world.progressionEvents || []}
          lens={livingLens}
          onChangeLens={setLivingLens}
          selection={selection}
          onClearSelection={() => setSelection(null)}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          voiceOpen={voiceOpen}
          onToggleVoice={() => setVoiceOpen((v) => !v)}
          chatOpen={chatOpen}
          onToggleChat={(prefill) => {
            if (prefill?.prompt) {
              notify(`Chat opened — try asking: "${prefill.prompt.slice(0, 64)}…"`);
            }
            setChatOpen((v) => (prefill ? true : !v));
          }}
          getViewFocus={getLivingViewFocus}
          onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom ?? 6.2)}
          onPreviewGhosts={(g) => setManifestGhosts(g ?? [])}
          onTickSeason={store.tickLivingWorld}
          onResolveSituation={store.resolveLivingSituation}
          onResolveProgressionChoice={store.resolveProgressionEvent}
          onSetDirective={store.setLivingDirective}
          onSetRulesLocked={store.setLivingRulesLocked}
          onUpsertCustomSituation={store.upsertCustomLivingSituation}
          onOpenFullStudio={() => {
            setStudioMode('studio');
            setHubOpen(false);
            if (typeof window !== 'undefined') window.location.hash = '#map';
            notify('Switched to Full Authoring Studio');
          }}
          onOpenHub={() => {
            setHubInitialSection('living');
            setHubOpen(true);
            if (typeof window !== 'undefined') window.location.hash = '#hub';
          }}
        />

        <MapChatPanel
          open={chatOpen}
          world={world}
          activeAgeId={activeAge.id}
          anchor={mapAnchor}
          selectedEntity={chatSelectedEntity}
          onChangeAnchor={(pt) => setMapAnchor(pt)}
          onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom ?? 6.5)}
          onStageProposal={(author, summary, command) => {
            store.proposeCommand(command, author, summary);
          }}
          onSaveToLibrary={(doc) => store.addLibraryDoc(doc)}
          chatThreads={world.chatThreads || []}
          memoryEntries={world.memoryEntries || []}
          onUpsertChatThread={store.upsertChatThread}
          onDeleteChatThread={store.deleteChatThread}
          onAddMemoryEntry={store.addMemoryEntry}
          onUpdateMemoryEntry={store.updateMemoryEntry}
          onDeleteMemoryEntry={store.deleteMemoryEntry}
          onSweepExpiredMemories={store.sweepExpiredWorldMemories}
          onImportKnowledgeBundle={store.importKnowledgeBundle}
          resumeThreadId={pendingResumeThreadId}
          onConsumedResumeThread={() => setPendingResumeThreadId(null)}
          onApplyCommandBatch={handleApplyCommandBatch}
          onForkWhatIf={handleForkWhatIf}
          onUndo={store.undo}
          onPreviewGhosts={setManifestGhosts}
          onWidthChange={setChatPanelWidth}
          onUpdateChatCustomInstructions={store.updateChatCustomInstructions}
          onUpdateChatStylePrefs={store.updateChatStylePrefs}
          onUpsertCustomChatMode={store.upsertCustomChatMode}
          onDeleteOrResetCustomChatMode={store.deleteOrResetCustomChatMode}
          onNotify={notify}
          onClose={() => setChatOpen(false)}
        />

        <GlobalVoiceCompanion
          open={voiceOpen}
          world={world}
          activeAge={activeAge}
          activeTab="map"
          anchor={mapAnchor}
          onClose={() => setVoiceOpen(false)}
          onSwitchTab={(tab) => {
            setStudioMode('studio');
            handleSwitchTab(tab);
          }}
          onOpenFullChat={(threadId) => {
            if (threadId) setPendingResumeThreadId(threadId);
            setChatOpen(true);
          }}
          onCloseChat={() => setChatOpen(false)}
          onShowAllLayers={handleShowAllLayers}
          onBaseLayers={handleResetBaseLayers}
          onNextSeason={() => store.tickLivingWorld({ focus: getLivingViewFocus() })}
          onSetDarkMode={(dark) => setDarkMode(dark)}
          onUpsertChatThread={store.upsertChatThread}
          onApplyCommandBatch={handleApplyCommandBatch}
          onForkWhatIf={handleForkWhatIf}
          onUndo={store.undo}
          onNotify={notify}
          onStatusChange={setVoiceStatus}
          leftOffsetPx={16}
        />

        {(toast || store.saveError) && (
          <div className="glass-panel pointer-events-none fixed bottom-14 right-4 z-50 rounded-2xl px-4 py-2 text-xs font-medium text-[#2c2f33] dark:text-slate-100 shadow-lg">
            {store.saveError || toast}
          </div>
        )}
      </div>
    );
  }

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
      <header className="studio-header z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#2c2f33]/10 bg-[#f4f1ea]/88 backdrop-blur-xl px-3">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setScenarioPlayerOpen(false);
              setHubInitialSection('worlds');
              setHubOpen(true);
              if (typeof window !== 'undefined') window.location.hash = '#hub';
            }}
            title="Main Menu Hub — Worlds, AI Chat Hub, System Health Greenlight & Global Settings"
            className="flex items-center justify-center rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/75 p-1.5 text-[#52575b] hover:border-[#8c7042]/50 hover:text-[#7b6137] transition-colors shrink-0"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTab('map')}
            className="font-display text-[13px] xl:text-base font-semibold tracking-tight text-[#272a2e] whitespace-nowrap shrink-0 hover:text-[#7b6137] transition-colors"
          >
            {world.title}
          </button>
        </div>

        <nav className="flex items-center gap-2.5 xl:gap-4 overflow-x-auto no-scrollbar">
          {NAV_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSwitchTab(tab.id)}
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

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('map');
              setScenarioPlayerOpen(false);
              setTerrainPainterOpen((v) => !v);
            }}
            title="Art Terrain Scanner & Painter — scan elevation & ground cover and paint high-res detail onto art maps"
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              terrainPainterOpen || tool === 'paintTerrain'
                ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#7b6137]'
                : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#52575b] hover:text-[#24272b]'
            }`}
          >
            <Mountain className="h-3.5 w-3.5" />
            <span>Terrain</span>
            {(world.terrainPatches?.length || 0) > 0 && (
              <span className="rounded-full bg-[#3d7a59]/18 px-1.5 py-0.2 font-mono-num text-[10px] font-semibold text-[#2b5e42]">
                {world.terrainPatches!.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleOpenCanonWorkbench(duplicateClustersCount > 0 ? 'dedupe' : 'graph')}
            title="Canon Identity, Deduplication, Relational Graph & Age Diff Workbench"
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              canonModalOpen || Boolean(ageDiffOverlay) || chokepointIds.length > 0
                ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#7b6137]'
                : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#52575b] hover:text-[#24272b]'
            }`}
          >
            <Network className="h-3.5 w-3.5" />
            <span>Graph</span>
            {duplicateClustersCount > 0 && (
              <span className="rounded-full bg-[#c98b32]/20 px-1.5 py-0.2 font-mono-num text-[10px] font-semibold text-[#8c5a18]">
                {duplicateClustersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => (tourOpen ? setTourOpen(false) : handleStartTour())}
            title="Start Guided World Tour (T)"
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
            onClick={() => setVoiceOpen((v) => !v)}
            title="Atlas Voice Companion (Alt+V) — speak & listen across every studio pane even when Chat is closed"
            aria-label="Toggle Atlas Voice Companion"
            className={`relative flex items-center justify-center rounded-xl border p-1.5 transition-colors shrink-0 ${
              voiceOpen || voiceStatus !== 'idle'
                ? 'border-emerald-600/60 bg-emerald-600/15 text-emerald-800 dark:border-emerald-400/60 dark:bg-emerald-400/18 dark:text-emerald-200'
                : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#52575b] hover:text-[#24272b]'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            {voiceStatus !== 'idle' && (
              <span
                className={`absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ${
                  voiceStatus === 'listening'
                    ? 'bg-rose-500 animate-ping'
                    : voiceStatus === 'speaking'
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-amber-500 animate-pulse'
                }`}
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => handleOpenUnderTheHood()}
            title="Under-the-Hood Workbench — open constants, unit doctrines, terrain modifiers, combat formulas, and IF-THEN rules"
            className={`flex items-center justify-center rounded-xl border p-1.5 transition-colors shrink-0 ${
              underTheHoodOpen ||
              effectiveRulebook.combatAlgorithm !== 'operational' ||
              Object.keys(effectiveRulebook.paramOverrides || {}).length > 0 ||
              (effectiveRulebook.customRules?.length || 0) > 0
                ? 'border-[#8c7042] bg-[#8c7042]/16 text-[#7b6137]'
                : 'border-[#2c2f33]/12 bg-[#fbf9f4]/70 text-[#52575b] hover:text-[#24272b]'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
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
            className="rounded-xl bg-[#2c2f33] px-3 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#3c4045] transition-colors whitespace-nowrap shrink-0"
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
            rulebook={effectiveRulebook}
            terrainPatches={world.terrainPatches || []}
            onChangeMapStyle={setMapStyle}
            onExit={() => setScenarioPlayerOpen(false)}
            onOpenOmnibar={() => setCommandPaletteOpen(true)}
            onOpenUnderTheHood={(focusKey) => handleOpenUnderTheHood(focusKey)}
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
              ageDiffOverlay={ageDiffOverlay}
              highlightedLogisticsPath={highlightedLogisticsPath}
              chokepointIds={chokepointIds}
              supplyVisualMode={supplyVisualMode}
              mapAnchor={mapAnchor}
              onMapAnchor={(lon, lat) => setMapAnchor([lon, lat])}
              runtimeConfig={runtimeConfig}
              cacheEpoch={cacheEpoch}
              onPerfSample={setPerfTelemetry}
              activeGeoBox={activeGeoBox}
              onChangeGeoBox={(box) => {
                setActiveGeoBox(box);
                if (box && mergeAreaPickMode) {
                  setMergeAreaPickMode(false);
                  setTool('select');
                  setMergeModalOpen(true);
                }
              }}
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
              terrainPatches={world.terrainPatches || []}
              activeTerrainPatchId={activeTerrainPatchId}
              terrainPainterOpen={terrainPainterOpen}
              onPaintTerrainAt={handlePaintTerrainAt}
              manifestBlooms={manifestBlooms}
              manifestGhosts={manifestGhosts}
              onExitDrawTool={() => {
                setTool('select');
                setActiveStampItem(null);
              }}
            />

            {/* Floating Living World Unfold Dock (Decisions, Seasons, AI Spark, Open Growth Laws) */}
            <LivingWorldDock
              rawActiveAge={store.rawActiveAge}
              progressionEvents={world.progressionEvents || []}
              localPlans={world.localPlans}
              timeline={world.timeline}
              worldVars={world.worldVars || {}}
              livingWorld={world.livingWorld}
              manifestLog={world.manifestLog || []}
              manifestRecipeOverrides={world.manifestRecipeOverrides || {}}
              customGrowthLaws={world.growthLaws || []}
              rightOffsetPx={
                chatOpen
                  ? Math.min(chatPanelWidth + 24, Math.max(12, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 360))
                  : terrainPainterOpen
                    ? 324
                    : selection
                      ? 334
                      : 12
              }
              getViewFocus={getLivingViewFocus}
              autoFollow={livingAutoFollow}
              onChangeAutoFollow={setLivingAutoFollow}
              onPreviewGhosts={setManifestGhosts}
              onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom ?? 6.2)}
              onTickSeason={store.tickLivingWorld}
              onResolveChoice={store.resolveProgressionEvent}
              onManifestRecipes={store.manifestRecipesNow}
              onUpdateLivingWorld={store.updateLivingWorld}
              onSetChoiceOverride={store.setChoiceManifestOverride}
              onUpsertGrowthLaw={store.upsertGrowthLaw}
              onResetGrowthLaw={store.resetGrowthLaw}
              onOpenPowersStudio={() => setActiveTab('powers')}
              onNotify={notify}
            />

            {/* Active Analytical Overlays Pill (Age Diff / Logistics Path / Choke-Points) */}
            {(ageDiffOverlay || highlightedLogisticsPath || chokepointIds.length > 0) && (
              <div className="glass-panel pointer-events-auto absolute top-16 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-1.5 text-[11px] font-medium shadow-md">
                {ageDiffOverlay && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-semibold text-[#8c7042]">
                      Diff Y{ageDiffOverlay.fromYear} → Y{ageDiffOverlay.toYear}:
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +{ageDiffOverlay.counts.added}
                    </span>
                    <span className="text-amber-600 dark:text-amber-400">
                      ~{ageDiffOverlay.counts.moved}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      −{ageDiffOverlay.counts.removed}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveDiffPair(null)}
                      className="rounded-md p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                      title="Clear Age Diff Overlay"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {highlightedLogisticsPath && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    <span>{highlightedLogisticsPath.label}</span>
                    <button
                      type="button"
                      onClick={() => setHighlightedLogisticsPath(null)}
                      className="rounded-md p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                      title="Clear Traced Route"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {chokepointIds.length > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-400" />
                    <span>{chokepointIds.length} Choke Points Highlighted</span>
                    <button
                      type="button"
                      onClick={() => setChokepointIds([])}
                      className="rounded-md p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                      title="Clear Choke Points"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
              </div>
            )}

            {/* Floating Whisper-Quiet Top-Left Age / Turn / Layers / Play Capsule */}
            <AgeSwitcherBar
              ages={world.ages}
              activeAge={activeAge}
              flaggedCount={flaggedCount}
              proposalCount={proposalCount}
              highlightFlaggedOnly={highlightFlaggedOnly}
              drawerOpen={!railCollapsed}
              chatOpen={chatOpen}
              onToggleDrawer={() => setRailCollapsed((c) => !c)}
              onOpenScenarioPlayer={() => {
                setActiveScenarioId(world.scenarios[0]?.id || null);
                setScenarioPlayerOpen(true);
              }}
              onOpenGuide={() => setGuideOpen(true)}
              onToggleChat={() => setChatOpen((v) => !v)}
              onSelectAge={(id) => {
                store.setActiveAge(id);
                const target = world.ages.find((a) => a.id === id);
                if (target) notify(`Switched to ${target.name}`);
              }}
              onOpenCreateAge={() => setCreateAgeOpen(true)}
              onOpenMerge={() => setMergeModalOpen(true)}
              onDeleteAge={store.deleteAge}
              dismissedAgeCount={(world.dismissedSeedIds?.ages || []).length}
              onRestoreDismissedAges={store.restoreDismissedSeedAges}
              onSelectTurn={store.setActiveTurnIndex}
              onCreateTurn={() => store.createTurn()}
              onDeleteTurn={store.deleteTurn}
              onOpenProposals={() => openSettingsSection('api')}
              onToggleFlagFocus={() => {
                setHighlightFlaggedOnly((prev) => !prev);
                if (!highlightFlaggedOnly) ensureLayerOn('reviewFlags');
              }}
            />

            {/* Floating 9-Style Cartographic Map Type Switcher */}
            <MapStyleSwitcher
              mapStyle={mapStyle}
              galleryClean={galleryClean}
              satelliteUnderlayLayer={runtimeConfig.satelliteUnderlayLayer}
              onChangeSatelliteLayer={(layer) => {
                handleUpdateRuntimeConfig({ satelliteUnderlayLayer: layer });
                notify(`High-Res Underlay: ${layer.toUpperCase()}`);
              }}
              animateSupplyFlows={runtimeConfig.animateSupplyFlows}
              onToggleSupplyFlows={() => handleToggleSupplyFlows()}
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
              customLayerPresets={world.customLayerPresets || []}
              activeCustomPresetId={activeCustomLayerPresetId}
              activeStampId={tool === 'stamp' ? activeStampItem?.id || null : null}
              highlightFlaggedOnly={highlightFlaggedOnly}
              onApplyLens={applyLens}
              onShowAllLayers={handleShowAllLayers}
              onResetBaseLayers={handleResetBaseLayers}
              onApplyCustomLayerPreset={handleApplyCustomLayerPreset}
              onSaveCustomLayerPreset={handleSaveCustomLayerPreset}
              onDeleteCustomLayerPreset={handleDeleteCustomLayerPreset}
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
              onSendMultiSelectionToChat={handleSendMultiSelectionToChat}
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
              onSetLayers={(mode, keys) => {
                setLayers((prev) => {
                  if (mode === 'only') {
                    const next = { ...prev };
                    (Object.keys(next) as LayerKey[]).forEach((k) => {
                      next[k] = k === 'relief' || k === 'hydro' || k === 'borders' || keys.includes(k);
                    });
                    return next;
                  }
                  const next = { ...prev };
                  keys.forEach((k) => {
                    next[k] = mode === 'show';
                  });
                  return next;
                });
              }}
              onSwitchAge={(ageId) => {
                store.setActiveAge(ageId);
              }}
              onOpenLocalPlan={(planId) => {
                setOpenPlanId(planId);
              }}
              onCreateAndLaunchScene={(name, focus) => {
                let centerLon = mapAnchor?.[0] ?? 26.5;
                let centerLat = mapAnchor?.[1] ?? 41.2;
                let bounds: [number, number, number, number] = [
                  centerLon - 3.5,
                  centerLat - 2.4,
                  centerLon + 3.5,
                  centerLat + 2.4,
                ];
                let includedLineIds: string[] = [];
                let includedNodeIds: string[] = [];

                if (focus === 'oil') {
                  const oilLines = activeAge.lines.filter(
                    (l) => l.category === 'oilFlow' || /oil|pipe|crude|fuel/i.test(l.label)
                  );
                  const oilNodes = activeAge.nodes.filter(
                    (n) => n.category === 'oil' || /oil|refin|hassi/i.test(n.name)
                  );
                  includedLineIds = oilLines.map((l) => l.id);
                  includedNodeIds = oilNodes.map((n) => n.id);
                  const allPts: [number, number][] = [
                    ...oilLines.flatMap((l) => l.pts),
                    ...oilNodes.map((n) => [n.lon, n.lat] as [number, number]),
                  ];
                  if (allPts.length > 0) {
                    const lons = allPts.map((p) => p[0]);
                    const lats = allPts.map((p) => p[1]);
                    bounds = [
                      Math.min(...lons) - 3,
                      Math.min(...lats) - 2.5,
                      Math.max(...lons) + 3,
                      Math.max(...lats) + 2.5,
                    ];
                    centerLon = (bounds[0] + bounds[2]) / 2;
                    centerLat = (bounds[1] + bounds[3]) / 2;
                  }
                  ensureLayerOn('oil');
                } else if (focus === 'front' && (activeAge.coupledFronts || []).length > 0) {
                  const pts = activeAge.coupledFronts.flatMap((cf) => cf.arcPts || []);
                  if (pts.length > 0) {
                    const lons = pts.map((p) => p[0]);
                    const lats = pts.map((p) => p[1]);
                    bounds = [
                      Math.min(...lons) - 2.2,
                      Math.min(...lats) - 1.8,
                      Math.max(...lons) + 2.2,
                      Math.max(...lats) + 1.8,
                    ];
                    centerLon = (bounds[0] + bounds[2]) / 2;
                    centerLat = (bounds[1] + bounds[3]) / 2;
                  }
                } else {
                  bounds = [centerLon - 3.5, centerLat - 2.4, centerLon + 3.5, centerLat + 2.4];
                }

                const created = store.addScenario({
                  name,
                  subtitle: `Created via Verd-Bar · Yr ${activeAge.meta.year}`,
                  briefing: `Playable turn-based scene centered on ${focus === 'oil' ? 'strategic oil corridors and fields' : focus === 'front' ? 'the active frontline sector' : `${centerLat.toFixed(2)}°N, ${centerLon.toFixed(2)}°E`}.`,
                  ageId: activeAge.id,
                  bounds,
                  defaultView: { lon: centerLon, lat: centerLat, zoom: 2.2 },
                  includedFactions: ['compact', 'turkey', 'greece', 'spain', 'france', 'other'],
                  includedUnitIds: [],
                  includedNodeIds,
                  includedFrontIds: [],
                  includedLineIds,
                  playerFaction: 'gm',
                  fogOfWar: false,
                  reconRadiusKm: 120,
                  turnNumber: 1,
                  phase: 'orders',
                  objectives: [],
                  turnLog: [],
                });
                setActiveScenarioId(created.id);
                setScenarioPlayerOpen(true);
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
              onOpenCanonWorkbench={handleOpenCanonWorkbench}
              onAutoWireGraph={() => {
                ensureLayerOn('links');
                store.autoWireActiveAgeGraph();
              }}
              onToggleSupplyFlows={handleToggleSupplyFlows}
              animateSupplyFlows={runtimeConfig.animateSupplyFlows}
              onSetAgeDiff={handleSetAgeDiff}
              activeDiffActive={Boolean(ageDiffOverlay)}
              onHighlightLogisticsPath={handleHighlightLogisticsPath}
              onSaveDiskBackup={() => void store.saveWorldToDisk()}
              duplicateCount={duplicateClustersCount}
              chokepointCount={chokepointCount}
              onNotify={notify}
            />
            )}

            {/* Floating Right Entity Inspector (Only Visible When Selected) */}
            <EntityInspector
              age={activeAge}
              allAges={world.ages}
              localPlans={world.localPlans}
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
              onSwitchAge={(ageId) => {
                store.setActiveAge(ageId);
                const target = world.ages.find((a) => a.id === ageId);
                if (target) notify(`Switched to ${target.name}`);
              }}
              onPropagateAcrossAges={(kind, entityId) =>
                store.propagateEntityToOtherAges(kind, entityId)
              }
              onOpenCanonWorkbench={handleOpenCanonWorkbench}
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

            {/* Floating Regional Terrain Art Scanner & Brush Painter Drawer */}
            <TerrainPainterPanel
              open={terrainPainterOpen}
              scanning={terrainScanning}
              patches={world.terrainPatches || []}
              activePatchId={activeTerrainPatchId}
              activeBrush={activeTerrainBrush}
              brushRadius={terrainBrushRadius}
              paintModeActive={tool === 'paintTerrain'}
              hasActiveBox={Boolean(activeGeoBox)}
              onClose={() => {
                setTerrainPainterOpen(false);
                if (tool === 'paintTerrain') setTool('select');
              }}
              onScanActiveBox={handleScanActiveBox}
              onScanCurrentViewport={handleScanCurrentViewport}
              onStartDrawBox={() => {
                setTool('boxSelect');
                notify('Drag a rectangle over the area to scan & paint high-res terrain');
              }}
              onSelectPatch={(id) => setActiveTerrainPatchId(id)}
              onTogglePatchVisible={(id) => {
                const target = (world.terrainPatches || []).find((p) => p.id === id);
                if (target) store.updateTerrainPatch(id, { visible: !target.visible });
              }}
              onChangePatchOpacity={(id, opacity) => {
                store.updateTerrainPatch(id, { opacity });
              }}
              onDeletePatch={(id) => {
                store.deleteTerrainPatch(id);
                if (activeTerrainPatchId === id) setActiveTerrainPatchId(null);
              }}
              onFlyToPatch={(patch: TerrainArtPatch) => {
                const cLon = (patch.bounds[0] + patch.bounds[2]) / 2;
                const cLat = (patch.bounds[1] + patch.bounds[3]) / 2;
                const spanLon = Math.max(0.5, patch.bounds[2] - patch.bounds[0]);
                const targetZoom = Math.max(2.6, Math.min(8.5, 16 / spanLon));
                mapRef.current?.flyTo(cLon, cLat, targetZoom);
                setActiveTerrainPatchId(patch.id);
              }}
              onChangeBrush={(b) => setActiveTerrainBrush(b)}
              onChangeBrushRadius={(r) => setTerrainBrushRadius(r)}
              onTogglePaintMode={(active) => {
                if (active) {
                  if ((world.terrainPatches || []).length === 0) {
                    notify('Scan an area first so there is a terrain patch to paint on');
                    return;
                  }
                  if (!activeTerrainPatchId && world.terrainPatches?.[0]) {
                    setActiveTerrainPatchId(world.terrainPatches[0].id);
                  }
                  setTool('paintTerrain');
                } else if (tool === 'paintTerrain') {
                  setTool('select');
                }
              }}
            />

            {/* In-App Smart Right-Click Context Menu */}
            <MapContextMenu
              menu={contextMenu}
              activeGeoBox={activeGeoBox}
              multiSelection={multiSelection}
              onClose={() => setContextMenu(null)}
              onScoutTerrain={(lat, lon, r) => void runTerrainIntel(lat, lon, r)}
              onInspectEarthScout={(lon, lat) => inspectOnEarthScout(lon, lat, 12)}
              onScanTerrainPatchFromBox={(box) => {
                void handleScanTerrainBounds([
                  box.minLon,
                  box.minLat,
                  box.maxLon,
                  box.maxLat,
                ]);
              }}
              onScanTerrainPatchAroundPoint={(lon, lat) => {
                void handleScanTerrainBounds([lon - 0.9, lat - 0.65, lon + 0.9, lat + 0.65]);
              }}
              onOpenTerrainPainter={() => setTerrainPainterOpen(true)}
              onTalkHere={(lon, lat) => {
                setMapAnchor([lon, lat]);
                setChatOpen(true);
              }}
              onQuickPlace={(kind, lon, lat) => handlePlaceAt(lon, lat, kind)}
              onQuickPlaceLocalForce={(preset, lon, lat) => {
                ensureLayerOn('units');
                const meta: Record<
                  typeof preset,
                  {
                    side: FactionId;
                    type: 'tribe' | 'guerrilla' | 'pirate' | 'gang' | 'inf';
                    label: string;
                    echelon: string;
                    strength: string;
                    rangeKm: number;
                    posture: 'neutral' | 'raiding' | 'defending' | 'smuggling';
                  }
                > = {
                  tribe: {
                    side: 'tribes',
                    type: 'tribe',
                    label: 'Local Tribe',
                    echelon: 'Clan',
                    strength: '1,200 fighters',
                    rangeKm: 65,
                    posture: 'defending',
                  },
                  guerrilla: {
                    side: 'guerrillas',
                    type: 'guerrilla',
                    label: 'Local Guerrillas',
                    echelon: 'Cell',
                    strength: '600–1,500',
                    rangeKm: 55,
                    posture: 'raiding',
                  },
                  pirate: {
                    side: 'pirates',
                    type: 'pirate',
                    label: 'Corsair / Pirate Band',
                    echelon: 'Flot',
                    strength: '6–10 fast craft',
                    rangeKm: 95,
                    posture: 'raiding',
                  },
                  gang: {
                    side: 'gangs',
                    type: 'gang',
                    label: 'Local Gang / Warlord',
                    echelon: 'Crew',
                    strength: '400 armed',
                    rangeKm: 35,
                    posture: 'smuggling',
                  },
                  independent: {
                    side: 'independent',
                    type: 'inf',
                    label: 'Independent Force',
                    echelon: 'Ind',
                    strength: '2,000',
                    rangeKm: 50,
                    posture: 'neutral',
                  },
                };
                const m = meta[preset];
                const created = store.addUnit({
                  side: m.side,
                  type: m.type,
                  echelon: m.echelon,
                  label: m.label,
                  lon,
                  lat,
                  strength: m.strength,
                  rangeKm: m.rangeKm,
                  showRing: true,
                  posture: m.posture,
                  affiliation: 'No great-power patron',
                  notes: '',
                  isDraft: false,
                  reviewStatus: 'canon',
                });
                setSelection({ kind: 'unit', id: created.id });
                setTool('select');
                notify(`Placed ${m.label} (non-aligned)`);
              }}
              onStartDrawLine={(cat, coupled) => {
                setDrawLineCategory(cat);
                setDrawCoupledFrontMode(Boolean(coupled));
                if (coupled) ensureLayerOn('coupledFronts');
                setTool('drawLine');
              }}
              onStartDrawZone={(cat) => {
                setDrawOperatingAreaMode(false);
                setDrawZoneCategory(cat);
                setTool('drawZone');
              }}
              onStartDrawOperatingArea={() => {
                setDrawZoneCategory('zone');
                setDrawOperatingAreaMode(true);
                setTool('drawZone');
              }}
              onStartMeasure={() => setTool('measure')}
              onCopyCoords={(lat, lon) => {
                const txt = `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`;
                navigator.clipboard?.writeText(txt).catch(() => {});
                notify(`Copied ${txt}`);
              }}
              onConvertBoxToZone={handleConvertBoxToZone}
              onConvertBoxToOperatingArea={(box) => {
                ensureLayerOn('zones');
                const dims = computeGeoBoxDimensionsKm(box);
                const pts: LonLat[] = [
                  [box.minLon, box.maxLat],
                  [box.maxLon, box.maxLat],
                  [box.maxLon, box.minLat],
                  [box.minLon, box.minLat],
                ];
                const created = store.addZone({
                  category: 'zone',
                  label: `Local Operating Area (${Math.round(dims.widthKm)}×${Math.round(dims.heightKm)} km)`,
                  pts,
                  side: 'tribes',
                  subtype: 'operating_area',
                  color: '#7c5c3e',
                  reviewStatus: 'canon',
                });
                setSelection({ kind: 'zone', id: created.id });
                setActiveGeoBox(null);
                notify('Converted box to hatched local operating area');
              }}
              onLaunchScenarioFromBox={handleLaunchScenarioFromBox}
              onMergeIntoBox={(box) => {
                setActiveGeoBox(box);
                setMergeModalOpen(true);
              }}
              onZoomToBox={handleZoomToBox}
              onGroupMultiSelection={handleGroupMultiSelection}
              onSendSelectionToChat={handleSendMultiSelectionToChat}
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

            <MapChatPanel
              open={chatOpen}
              world={world}
              activeAgeId={activeAge.id}
              anchor={mapAnchor}
              selectedEntity={chatSelectedEntity}
              onChangeAnchor={(pt) => setMapAnchor(pt)}
              onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom ?? 6.5)}
              onStageProposal={(author, summary, command) => {
                store.proposeCommand(command, author, summary);
              }}
              onSaveToLibrary={(doc) => {
                store.addLibraryDoc(doc);
              }}
              onStampStoryNode={({ name, lon, lat, notes }) => {
                ensureLayerOn('story');
                const created = store.addNode({
                  category: 'story',
                  name,
                  lon,
                  lat,
                  faction: 'other',
                  tier: 2,
                  pinned: true,
                  persistent: true,
                  notes,
                  reviewStatus: 'canon',
                });
                setSelection({ kind: 'node', id: created.id });
                notify(`Stamped story pin "${name}" on map`);
              }}
              onAddTimelineEvent={(ev) => {
                store.addTimelineEvent({
                  year: ev.year,
                  season: ev.season,
                  title: ev.title,
                  category: 'lore',
                  text: ev.description,
                  anchor:
                    typeof ev.lon === 'number' && typeof ev.lat === 'number'
                      ? [ev.lon, ev.lat, 4.5]
                      : undefined,
                });
              }}
              chatThreads={world.chatThreads || []}
              memoryEntries={world.memoryEntries || []}
              onUpsertChatThread={store.upsertChatThread}
              onDeleteChatThread={store.deleteChatThread}
              onAddMemoryEntry={store.addMemoryEntry}
              onUpdateMemoryEntry={store.updateMemoryEntry}
              onDeleteMemoryEntry={store.deleteMemoryEntry}
              onSweepExpiredMemories={store.sweepExpiredWorldMemories}
              onImportKnowledgeBundle={store.importKnowledgeBundle}
              resumeThreadId={pendingResumeThreadId}
              onConsumedResumeThread={() => setPendingResumeThreadId(null)}
              onApplyCommandBatch={handleApplyCommandBatch}
              onForkWhatIf={handleForkWhatIf}
              incomingPinBatch={incomingChatPinBatch}
              onConsumedIncomingPinBatch={() => setIncomingChatPinBatch(null)}
              onUndo={store.undo}
              onPreviewGhosts={setManifestGhosts}
              onWidthChange={setChatPanelWidth}
              onUpdateChatCustomInstructions={store.updateChatCustomInstructions}
              onUpdateChatStylePrefs={store.updateChatStylePrefs}
              onUpsertCustomChatMode={store.upsertCustomChatMode}
              onDeleteOrResetCustomChatMode={store.deleteOrResetCustomChatMode}
              onNotify={notify}
              onClose={() => setChatOpen(false)}
            />

            <WorldGuideModal
              open={guideOpen}
              world={world}
              onClose={() => setGuideOpen(false)}
            />

            {/* Floating banner while drawing a region box specifically for Merge */}
            {mergeAreaPickMode && (
              <div className="glass-panel absolute top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-2xl border border-[#8c7042]/45 px-4 py-2 text-xs text-[#2c2f33]">
                <span>
                  <strong>Mark Merge Area:</strong> Drag a rectangle on the map to choose the region to merge or replace.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMergeAreaPickMode(false);
                    setTool('select');
                    setMergeModalOpen(true);
                  }}
                  className="rounded-lg border border-[#2c2f33]/16 px-2.5 py-1 text-[11px] font-medium text-[#5f6367] hover:bg-[#ebe7dd] hover:text-[#2c2f33]"
                >
                  Back to Merge
                </button>
              </div>
            )}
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
              onCameraChange={(cam) => {
                earthCameraRef.current = cam;
              }}
              onJumpToStylizedAtlas={(lon, lat, atlasK) => {
                setScenarioPlayerOpen(false);
                pendingMapRestoreRef.current = { lon, lat, k: atlasK };
                lastMapCameraRef.current = { lon, lat, k: atlasK };
                setActiveTab('map');
              }}
            />
          </div>
        )}

        {activeTab === 'transport' && (
          <div className="h-full w-full">
            <TransportStudio
              age={activeAge}
              onFocusOnMap={(lon, lat, zoom, sel) => jumpToMapLocation(lon, lat, zoom, sel)}
              onHighlightPath={(waypoints, label) => handleHighlightLogisticsPath(waypoints, label)}
              onOpenCanonGraph={() => handleOpenCanonWorkbench('graph')}
              onOpenTransportMapView={() => {
                setScenarioPlayerOpen(false);
                toggleLayerBatch(
                  ['rail', 'routes', 'supply', 'cargo', 'oil', 'serv', 'cross', 'bases', 'places', 'worldBorders', 'hydro', 'relief'],
                  true
                );
                toggleLayerBatch(['units', 'fronts', 'axis', 'fourth'], false);
                setActiveTab('map');
                notify('Transport view active — sea lanes, rail & supply corridors');
              }}
              onAddLine={store.addLine}
              onUpdateNode={(id, patch) => store.updateNode(id, patch, false)}
            />
          </div>
        )}

        {activeTab === 'industry' && (
          <div className="h-full w-full">
            <IndustryStudio
              age={activeAge}
              onFocusOnMap={(lon, lat, zoom, sel) => jumpToMapLocation(lon, lat, zoom, sel)}
              onOpenPowersTech={() => setActiveTab('powers')}
              onOpenResourceMapView={() => {
                setScenarioPlayerOpen(false);
                setMapStyle('resource');
                applyLens('economic');
                toggleLayerBatch(['ind', 'oil', 'serv', 'agri', 'mines', 'rail', 'cargo', 'places', 'worldBorders', 'hydro', 'relief'], true);
                setActiveTab('map');
                notify('Resource & industry view active');
              }}
              onUpdateNode={(id, patch) => store.updateNode(id, patch, false)}
              onAddBuildOrder={store.addStrategicBuildOrder}
              onQuickPlaceNode={(node) => {
                ensureLayerOn(NODE_TO_LAYER[node.category]);
                const created = store.addNode(node);
                jumpToMapLocation(created.lon, created.lat, 3.6, { kind: 'node', id: created.id });
                notify(`Commissioned "${created.name}" on map`);
              }}
            />
          </div>
        )}

        {activeTab === 'powers' && (
          <div className="h-full w-full">
            <PowersTechStudio
              powers={activeAge.powers}
              age={activeAge}
              localPlans={world.localPlans}
              timeline={world.timeline}
              worldVars={world.worldVars || {}}
              rulebook={effectiveRulebook}
              customTechs={world.customTechs || []}
              progressionEvents={world.progressionEvents || []}
              manifestRecipeOverrides={world.manifestRecipeOverrides || {}}
              onUpdatePower={store.updatePower}
              onAddPower={store.addPower}
              onDeletePower={store.deletePower}
              onLocateOnMap={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
              onOpenSpreadsheet={() => openSpreadsheet('powers')}
              onUnlockTech={store.unlockTechForFaction}
              onStartResearch={store.startResearchForFaction}
              onAddCustomTech={store.addCustomTech}
              onDeleteCustomTech={store.deleteCustomTech}
              onResolveProgressionEvent={store.resolveProgressionEvent}
              onAddProgressionEvent={store.addProgressionEvent}
              onChangeRuleStrictness={handleChangeRuleStrictness}
              onOpenUnderTheHood={(focusKey) => handleOpenUnderTheHood(focusKey)}
              onAddBuildOrder={store.addStrategicBuildOrder}
              onAdvanceStrategyTurn={store.advanceActiveAgeStrategyTurn}
              onCommitBuildOrder={(orderId) => {
                store.commitStrategicBuildOrder(orderId);
                ensureLayerOn('units');
                ensureLayerOn('forts');
                ensureLayerOn('rail');
              }}
              onDeleteBuildOrder={store.deleteStrategicBuildOrder}
              onOpenWargame={() => {
                setActiveScenarioId(world.scenarios[0]?.id || null);
                setScenarioPlayerOpen(true);
              }}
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

        {activeTab === 'library' && (
          <div className="h-full w-full">
            <LibraryStudio
              age={activeAge}
              worldTitle={world.title}
              customDocs={world.libraryDocs || []}
              chatThreads={world.chatThreads || []}
              memoryEntries={world.memoryEntries || []}
              onAddDoc={store.addLibraryDoc}
              onUpdateDoc={store.updateLibraryDoc}
              onDeleteDoc={store.deleteLibraryDoc}
              onDeleteChatThread={store.deleteChatThread}
              onResumeChatThread={handleResumeChatThread}
              onAddMemoryEntry={store.addMemoryEntry}
              onUpdateMemoryEntry={store.updateMemoryEntry}
              onDeleteMemoryEntry={store.deleteMemoryEntry}
              onSweepExpiredMemories={store.sweepExpiredWorldMemories}
              onImportKnowledgeBundle={store.importKnowledgeBundle}
              onFocusOnMap={(lon, lat, zoom, sel) => jumpToMapLocation(lon, lat, zoom, sel)}
              onOpenPowers={() => setActiveTab('powers')}
            />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="h-full w-full">
            <SettingsStudio
              key={settingsInitialSection}
              initialSection={settingsInitialSection}
              world={world}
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
              onOpenCanonWorkbench={handleOpenCanonWorkbench}
              onSaveDiskBackup={store.saveWorldToDisk}
              onLoadDiskBackup={store.loadWorldFromDisk}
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

      {/* Canon Identity, Deduplication, Relational Graph & Age Diff Workbench */}
      <CanonGraphModal
        open={canonModalOpen}
        initialTab={canonInitialTab}
        world={world}
        activeAge={activeAge}
        activeDiffPair={activeDiffPair}
        onClose={() => setCanonModalOpen(false)}
        onFlyTo={(lon, lat, zoom, sel) => {
          setCanonModalOpen(false);
          jumpToMapLocation(lon, lat, zoom, sel);
        }}
        onMergeCluster={store.mergeDuplicatesInActiveAge}
        onLinkSamePlace={store.linkSamePlaceStack}
        onAutoWireGraph={() => {
          ensureLayerOn('links');
          store.autoWireActiveAgeGraph();
        }}
        onRepairIntegrity={store.repairActiveAgeIntegrity}
        onSetAgeDiff={handleSetAgeDiff}
        onHighlightPath={handleHighlightLogisticsPath}
        onHighlightChokepoints={(ids) => {
          setChokepointIds(ids);
          if (ids.length > 0) {
            setActiveTab('map');
            notify(`Highlighted ${ids.length} network choke point${ids.length === 1 ? '' : 's'}`);
          }
        }}
      />

      {/* Open No-Code Under-the-Hood Rulebook, Constants, Doctrines & Formula Workbench */}
      <UnderTheHoodModal
        open={underTheHoodOpen}
        rulebook={effectiveRulebook}
        initialTab={underTheHoodTab}
        focusParamKey={underTheHoodFocusParam}
        scopeLabel={scenarioPlayerOpen ? 'Active Wargame & World' : world.title}
        onChangeRulebook={store.updateRulebook}
        onResetDefaults={store.resetRulebook}
        onClose={() => setUnderTheHoodOpen(false)}
      />

      {/* Selective Stage & JSON Merge Modal */}
      <MergeStageModal
        open={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        ages={world.ages}
        targetAge={activeAge}
        targetTimeline={world.timeline}
        targetScenarios={world.scenarios}
        activeGeoBox={activeGeoBox}
        onGetViewportBounds={() => mapRef.current?.getViewportBounds() || null}
        onRequestDrawArea={() => {
          setMergeModalOpen(false);
          setMergeAreaPickMode(true);
          setTool('boxSelect');
          setActiveTab('map');
          notify('Drag a rectangle on the map to mark your merge area');
        }}
        onChangeGeoBox={setActiveGeoBox}
        onApplyMerge={({ sourceAge, sourceLabel, options, sourceExtras }) => {
          store.mergeIntoAge({
            targetAgeId: activeAge.id,
            sourceAge,
            sourceLabel,
            options,
            sourceExtras,
          });
        }}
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
        onOpenMerge={() => setMergeModalOpen(true)}
        onResetBaseline={store.resetToBaseline}
      />

      {/* Persistent Cross-Pane Atlas Voice Companion (works across all 9 panes even when Map Chat is closed) */}
      <GlobalVoiceCompanion
        open={voiceOpen}
        world={world}
        activeAge={activeAge}
        activeTab={activeTab}
        anchor={mapAnchor}
        onClose={() => setVoiceOpen(false)}
        onSwitchTab={(tab) => {
          setScenarioPlayerOpen(false);
          handleSwitchTab(tab);
        }}
        onOpenFullChat={(threadId) => {
          setScenarioPlayerOpen(false);
          if (threadId) setPendingResumeThreadId(threadId);
          handleSwitchTab('map');
          setChatOpen(true);
        }}
        onCloseChat={() => setChatOpen(false)}
        onShowAllLayers={handleShowAllLayers}
        onBaseLayers={handleResetBaseLayers}
        onNextSeason={() => {
          store.tickLivingWorld({ focus: getLivingViewFocus() });
        }}
        onSetDarkMode={(dark) => setDarkMode(dark)}
        onUpsertChatThread={store.upsertChatThread}
        onApplyCommandBatch={handleApplyCommandBatch}
        onForkWhatIf={handleForkWhatIf}
        onUndo={store.undo}
        onNotify={notify}
        onStatusChange={setVoiceStatus}
        leftOffsetPx={activeTab === 'map' && !railCollapsed ? 328 : 16}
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
