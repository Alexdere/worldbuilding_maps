import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { AgeSwitcherBar } from './components/map/AgeSwitcherBar';
import { CommandPaletteModal } from './components/map/CommandPaletteModal';
import { CreateAgeModal } from './components/map/CreateAgeModal';
import { EngineApiModal } from './components/map/EngineApiModal';
import { EntityInspector } from './components/map/EntityInspector';
import { LocalPlanModal } from './components/map/LocalPlanModal';
import { MapLeftRail } from './components/map/MapLeftRail';
import { MapToolDock } from './components/map/MapToolDock';
import {
  SituationMapCanvas,
  type CanvasDropPayload,
  type SituationMapHandle,
} from './components/map/SituationMapCanvas';
import { PowersTechStudio } from './components/studios/PowersTechStudio';
import { RegionsOobStudio } from './components/studios/RegionsOobStudio';
import { TimelineStudio } from './components/studios/TimelineStudio';
import { WorldFileModal } from './components/WorldFileModal';
import { createInitialLayers, FACTION_LABELS, LENS_PRESETS } from './data/seedWorld';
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
  { id: 'map', label: 'Situation Map' },
  { id: 'powers', label: 'Powers & Tech' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'regions', label: 'Regions & OOB' },
];

export default function App() {
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const mapRef = useRef<SituationMapHandle>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('map');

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
  const [railCollapsed, setRailCollapsed] = useState(false);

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
  const [engineModalOpen, setEngineModalOpen] = useState(false);
  const [engineModalTab, setEngineModalTab] = useState<'growth' | 'topology' | 'api'>('growth');

  const openEngineModal = useCallback((tab: 'growth' | 'topology' | 'api') => {
    setEngineModalTab(tab);
    setEngineModalOpen(true);
  }, []);

  // Count flagged items in active Age
  const flaggedCount = useMemo(() => {
    let n = 0;
    for (const u of activeAge.units) if (u.reviewStatus && u.reviewStatus !== 'canon') n++;
    for (const nd of activeAge.nodes) if (nd.reviewStatus && nd.reviewStatus !== 'canon') n++;
    for (const l of activeAge.lines) if (l.reviewStatus && l.reviewStatus !== 'canon') n++;
    for (const z of activeAge.zones) if (z.reviewStatus && z.reviewStatus !== 'canon') n++;
    return n;
  }, [activeAge]);

  const proposalCount = (world.proposals || []).length;

  // Clear selection when switching Ages or Projects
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

    // Infer dominant faction from selected members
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

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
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
        e.key.toLowerCase() === 'g' &&
        multiSelection.length >= 2
      ) {
        e.preventDefault();
        handleGroupMultiSelection();
      } else if (e.key === 'Escape') {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
        else if (engineModalOpen) setEngineModalOpen(false);
        else if (openPlanId) setOpenPlanId(null);
        else if (createAgeOpen) setCreateAgeOpen(false);
        else if (fileModalOpen) setFileModalOpen(false);
        else if (multiSelection.length > 0) setMultiSelection([]);
        else if (tool !== 'select') {
          mapRef.current?.cancelActiveDrawing();
          setTool('select');
          setActiveStampItem(null);
        } else {
          setSelection(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    store,
    commandPaletteOpen,
    engineModalOpen,
    openPlanId,
    createAgeOpen,
    fileModalOpen,
    multiSelection.length,
    tool,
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
      notify('Placed new NATO unit counter');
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
    notify(`Stamped ${activeStampItem.name} (click again for more, Esc to finish)`);
  };

  const handleDropPayloadAt = (payload: CanvasDropPayload, lon: number, lat: number) => {
    if (payload.source === 'catalog') {
      const item = world.catalog.find((c) => c.id === payload.catalogId);
      if (!item) return;
      if (item.kind === 'unit') ensureLayerOn('units');
      else ensureLayerOn(NODE_TO_LAYER[item.template.category]);
      const res = store.placeCatalogItemAt(item, lon, lat);
      setSelection(res);
      notify(`Dropped "${item.name}" into ${activeAge.name}`);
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
    notify('Marked as Confirmed Canon');
  };

  const jumpToMapLocation = (
    lon: number,
    lat: number,
    zoom: number,
    targetSel?: SelectionTarget
  ) => {
    setActiveTab('map');
    if (targetSel) setSelection(targetSel);
    window.setTimeout(() => {
      mapRef.current?.flyTo(lon, lat, zoom);
    }, 40);
  };

  const activePlan = openPlanId ? world.localPlans[openPlanId] || null : null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#141210] text-[#ebe3d5]">
      {/* 3-Zone Top Bar Contract */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-8 border-b border-[#c99f57]/22 bg-[#181512] px-5 z-30">
        <button
          type="button"
          onClick={() => setActiveTab('map')}
          className="flex items-baseline gap-2 font-display text-lg font-semibold tracking-tight text-[#f3ead9] whitespace-nowrap shrink-0 hover:text-[#ddb874] transition-colors"
        >
          <span>{world.title}</span>
          <span className="font-mono text-[10px] font-normal text-[#8e8271]">v0.2</span>
        </button>

        <nav className="flex items-center gap-6">
          {NAV_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 py-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'border-[#c99f57] text-[#f3ead9]'
                  : 'border-transparent text-[#a69a87] hover:text-[#ebe3d5]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openEngineModal(proposalCount > 0 ? 'api' : 'growth')}
            className="flex items-center gap-1.5 border border-[#c99f57]/28 bg-[#1e1b17] px-3 py-1.5 text-xs font-medium text-[#d4c6b0] hover:border-[#c99f57]/60 hover:text-[#f3ead9] transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#c99f57]" />
            <span>Engine &amp; API</span>
            {proposalCount > 0 && (
              <span className="font-mono text-[10px] text-[#7cc4e8]">({proposalCount})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setFileModalOpen(true)}
            className="bg-[#c99f57] px-4 py-1.5 text-xs font-semibold text-[#141210] hover:bg-[#ddb874] transition-colors whitespace-nowrap shrink-0"
          >
            Worlds
          </button>
        </div>
      </header>

      {/* Age / Era Switcher + Short-Range Turn Scrubber Bar */}
      <AgeSwitcherBar
        ages={world.ages}
        activeAge={activeAge}
        flaggedCount={flaggedCount}
        proposalCount={proposalCount}
        highlightFlaggedOnly={highlightFlaggedOnly}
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
        onOpenEngineModal={openEngineModal}
        onToggleFlagFocus={() => {
          setHighlightFlaggedOnly((prev) => !prev);
          if (!highlightFlaggedOnly) ensureLayerOn('reviewFlags');
        }}
      />

      {/* Main Viewport */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'map' && (
          <>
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
                  notify(`Stamping "${item.name}" — click map to place copies`);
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
              onOpenQuickJump={() => setCommandPaletteOpen(true)}
              collapsed={railCollapsed}
              onToggleCollapse={() => setRailCollapsed((c) => !c)}
            />

            <div className="relative min-w-0 flex-1 h-full">
              <SituationMapCanvas
                ref={mapRef}
                age={activeAge}
                baseMap={world.baseMap}
                proposals={world.proposals || []}
                layers={layers}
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

              <MapToolDock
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
                onExportPng={() => {
                  mapRef.current?.exportPng();
                  notify('Exported map PNG');
                }}
              />
            </div>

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
              onOpenGrowthTuner={() => openEngineModal('growth')}
              onFlyTo={(lon, lat, zoom) => mapRef.current?.flyTo(lon, lat, zoom)}
            />
          </>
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
      </main>

      {/* Ctrl+K Command Palette */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        age={activeAge}
        ages={world.ages}
        onClose={() => setCommandPaletteOpen(false)}
        onFlyTo={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
        onSelect={setSelection}
        onSelectAge={(id) => {
          store.setActiveAge(id);
          const target = world.ages.find((a) => a.id === id);
          if (target) notify(`Switched to ${target.name}`);
        }}
      />

      {/* Engine & API Studio Modal (Growth Math, Fronts/Graph, Command API & Proposals) */}
      <EngineApiModal
        open={engineModalOpen}
        initialTab={engineModalTab}
        age={activeAge}
        proposals={world.proposals || []}
        commandLog={store.commandLog}
        apiAutoCommit={store.apiAutoCommit}
        onSetApiAutoCommit={store.setApiAutoCommit}
        onClose={() => setEngineModalOpen(false)}
        onUpdateGrowth={store.updateAgeGrowth}
        onProposeCommand={store.proposeCommand}
        onAcceptProposal={store.acceptProposal}
        onAcceptAllProposals={store.acceptAllProposals}
        onRejectProposal={store.rejectProposal}
        onSelect={(sel) => {
          setActiveTab('map');
          setSelection(sel);
        }}
        onFlyTo={(lon, lat, zoom) => jumpToMapLocation(lon, lat, zoom)}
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

      {/* Quiet Toast / Storage Warning */}
      {(toast || store.saveError) && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 border border-[#c99f57]/45 bg-[#181512]/95 px-4 py-2 text-xs text-[#f0d399] shadow-xl">
          {store.saveError || toast}
        </div>
      )}
    </div>
  );
}
