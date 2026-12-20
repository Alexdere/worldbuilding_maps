import React, { useState } from 'react';
import {
  AlertCircle,
  BoxSelect,
  Camera,
  FolderPlus,
  Hexagon,
  Link2,
  Maximize2,
  MousePointer2,
  PenTool,
  PlusCircle,
  Redo2,
  Ruler,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FACTION_LABELS } from '../../data/seedWorld';
import { RELATION_META } from '../../engine/graph';
import type {
  EntityRef,
  FactionId,
  LineCategory,
  MapTool,
  NodeCategory,
  RelationType,
  ZoneCategory,
} from '../../types/world';

interface MapToolDockProps {
  tool: MapTool;
  onToolChange: (t: MapTool) => void;
  placeKind: NodeCategory | 'unit';
  onPlaceKindChange: (k: NodeCategory | 'unit') => void;
  drawLineCategory: LineCategory;
  onDrawLineCategoryChange: (c: LineCategory) => void;
  drawZoneCategory: ZoneCategory;
  onDrawZoneCategoryChange: (c: ZoneCategory) => void;
  drawCoupledFrontMode: boolean;
  onToggleCoupledFrontMode: (v: boolean) => void;
  drawRightFaction: FactionId;
  onDrawRightFactionChange: (f: FactionId) => void;
  linkRelation: RelationType;
  onLinkRelationChange: (r: RelationType) => void;
  drawFaction: string;
  onDrawFactionChange: (f: string) => void;
  multiSelection: EntityRef[];
  onGroupMultiSelection: () => void;
  onBulkFactionMultiSelection: (side: FactionId) => void;
  onBulkFlagMultiSelection: () => void;
  onClearMultiSelection: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  onExportPng: () => void;
}

type PlaceArchetype = 'unit' | 'settlement' | 'infra' | 'lore';

const ARCHETYPE_ITEMS: Record<PlaceArchetype, { value: NodeCategory | 'unit'; label: string }[]> = {
  unit: [{ value: 'unit', label: 'NATO Unit Counter' }],
  settlement: [{ value: 'place', label: 'City / Settlement' }],
  infra: [
    { value: 'fort', label: 'Fortress Hinge' },
    { value: 'base', label: 'Military / Naval Base' },
    { value: 'depot', label: 'Supply Depot' },
    { value: 'airfield', label: 'Airfield' },
    { value: 'industry', label: 'Industry / Resource' },
    { value: 'oil', label: 'Oil Field / Refinery' },
    { value: 'crossing', label: 'Crossing / Pass' },
    { value: 'site', label: 'Strategic Site' },
    { value: 'mine', label: 'Minefield' },
  ],
  lore: [
    { value: 'pin', label: 'Map Pin / Note' },
    { value: 'story', label: 'Story Scene' },
    { value: 'housePost', label: 'House Post' },
    { value: 'fourthSeal', label: 'Fourth Stream Seal' },
  ],
};

function archetypeForKind(kind: NodeCategory | 'unit'): PlaceArchetype {
  if (kind === 'unit') return 'unit';
  if (kind === 'place') return 'settlement';
  if (kind === 'pin' || kind === 'story' || kind === 'housePost' || kind === 'fourthSeal') {
    return 'lore';
  }
  return 'infra';
}

const LINE_OPTIONS: { value: LineCategory; label: string }[] = [
  { value: 'front', label: 'Front Line' },
  { value: 'border', label: 'Agreed Border' },
  { value: 'axis', label: 'Operational Axis' },
  { value: 'supply', label: 'Supply Artery' },
  { value: 'rail', label: 'Rail Corridor' },
  { value: 'route', label: 'Sea Lane / Road' },
  { value: 'cargo', label: 'Cargo Flow' },
  { value: 'oilFlow', label: 'Oil Pipeline' },
  { value: 'draftLine', label: 'Draft Order' },
  { value: 'houseLine', label: 'House Track' },
  { value: 'fourthPack', label: 'Fourth Stream' },
];

const ZONE_OPTIONS: { value: ZoneCategory; label: string }[] = [
  { value: 'zone', label: 'Patrol / Operational Zone' },
  { value: 'tier', label: 'Control Tier Area' },
  { value: 'legion', label: 'Legion Area' },
  { value: 'fourthZone', label: 'Fourth Stream Zone' },
];

export const MapToolDock: React.FC<MapToolDockProps> = ({
  tool,
  onToolChange,
  placeKind,
  onPlaceKindChange,
  drawLineCategory,
  onDrawLineCategoryChange,
  drawZoneCategory,
  onDrawZoneCategoryChange,
  drawCoupledFrontMode,
  onToggleCoupledFrontMode,
  drawRightFaction,
  onDrawRightFactionChange,
  linkRelation,
  onLinkRelationChange,
  drawFaction,
  onDrawFactionChange,
  multiSelection,
  onGroupMultiSelection,
  onBulkFactionMultiSelection,
  onBulkFlagMultiSelection,
  onClearMultiSelection,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onFitView,
  onExportPng,
}) => {
  const [bulkSide, setBulkSide] = useState<FactionId>('compact');
  const activeArch = archetypeForKind(placeKind);

  const toolBtn = (
    id: MapTool,
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    title?: string
  ) => (
    <button
      type="button"
      onClick={() => onToolChange(id)}
      title={title || label}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
        tool === id
          ? 'bg-[#c99f57] text-[#141210]'
          : 'text-[#cfc3b0] hover:bg-[#2a241d] hover:text-[#f6efe2]'
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2">
      {/* Multi-Select Action Bar (when marquee box selects 2+ items!) */}
      {multiSelection.length >= 2 && (
        <div className="pointer-events-auto flex items-center gap-2 border border-[#c99f57]/60 bg-[#1b1815]/95 px-3 py-1.5 text-xs shadow-xl">
          <span className="font-mono-num font-semibold text-[#ddb874] whitespace-nowrap">
            {multiSelection.length} selected
          </span>
          <div className="h-3.5 w-px bg-[#c99f57]/25" />
          <button
            type="button"
            onClick={onGroupMultiSelection}
            className="flex items-center gap-1 bg-[#c99f57] px-2.5 py-1 text-[11px] font-semibold text-[#141210] hover:bg-[#ddb874] whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Group (G)
          </button>
          <div className="flex items-center gap-1">
            <select
              value={bulkSide}
              onChange={(e) => setBulkSide(e.target.value as FactionId)}
              className="border border-[#c99f57]/25 bg-[#141210] px-1.5 py-0.5 text-[11px] text-[#ebe3d5]"
            >
              {Object.entries(FACTION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onBulkFactionMultiSelection(bulkSide)}
              className="border border-[#c99f57]/30 px-2 py-0.5 text-[11px] text-[#ebe3d5] hover:bg-[#2a241d] whitespace-nowrap"
            >
              Set Side
            </button>
          </div>
          <button
            type="button"
            onClick={onBulkFlagMultiSelection}
            className="flex items-center gap-1 border border-[#e5a84b]/40 px-2 py-0.5 text-[11px] text-[#e5a84b] hover:bg-[#e5a84b]/15 whitespace-nowrap"
          >
            <AlertCircle className="h-3 w-3" />
            Flag ?
          </button>
          <button
            type="button"
            onClick={onClearMultiSelection}
            className="p-0.5 text-[#8d806c] hover:text-[#ebe3d5]"
            title="Clear selection"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Contextual sub-bar when placing */}
      {tool === 'place' && (
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 border border-[#c99f57]/35 bg-[#1b1815]/95 px-3 py-1.5 text-xs shadow-lg">
          <div className="flex border border-[#c99f57]/25 bg-[#141210]">
            {(
              [
                { id: 'unit' as PlaceArchetype, label: 'Unit', def: 'unit' as const },
                { id: 'settlement' as PlaceArchetype, label: 'City', def: 'place' as const },
                { id: 'infra' as PlaceArchetype, label: 'Site / Infra', def: 'fort' as const },
                { id: 'lore' as PlaceArchetype, label: 'Pin / Lore', def: 'pin' as const },
              ]
            ).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onPlaceKindChange(a.def)}
                className={`px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeArch === a.id
                    ? 'bg-[#c99f57] text-[#141210]'
                    : 'text-[#a69a87] hover:text-[#ebe3d5]'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>

          {ARCHETYPE_ITEMS[activeArch].length > 1 && (
            <select
              value={placeKind}
              onChange={(e) => onPlaceKindChange(e.target.value as NodeCategory | 'unit')}
              className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
            >
              {ARCHETYPE_ITEMS[activeArch].map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}

          {(activeArch === 'unit' || activeArch === 'infra') && (
            <select
              value={drawFaction}
              onChange={(e) => onDrawFactionChange(e.target.value)}
              className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
            >
              {Object.entries(FACTION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Contextual sub-bar when drawing Line or Coupled Front */}
      {tool === 'drawLine' && (
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 border border-[#c99f57]/35 bg-[#1b1815]/95 px-3 py-1.5 text-xs shadow-lg">
          <div className="flex border border-[#c99f57]/25 bg-[#141210]">
            <button
              type="button"
              onClick={() => onToggleCoupledFrontMode(false)}
              className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                !drawCoupledFrontMode ? 'bg-[#c99f57] text-[#141210]' : 'text-[#a69a87]'
              }`}
            >
              Standard Line
            </button>
            <button
              type="button"
              onClick={() => onToggleCoupledFrontMode(true)}
              className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                drawCoupledFrontMode ? 'bg-[#c99f57] text-[#141210]' : 'text-[#a69a87]'
              }`}
              title="Creates a shared-arc frontline where pushing one side pulls the opposing territory back automatically"
            >
              Coupled Front (Push/Pull)
            </button>
          </div>

          {!drawCoupledFrontMode ? (
            <>
              <select
                value={drawLineCategory}
                onChange={(e) => onDrawLineCategoryChange(e.target.value as LineCategory)}
                className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5]"
              >
                {LINE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <select
                value={drawFaction}
                onChange={(e) => onDrawFactionChange(e.target.value)}
                className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5]"
              >
                {Object.entries(FACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <select
                value={drawFaction}
                onChange={(e) => onDrawFactionChange(e.target.value)}
                className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5]"
              >
                {Object.entries(FACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <span className="text-[#c99f57] text-[11px]">vs</span>
              <select
                value={drawRightFaction}
                onChange={(e) => onDrawRightFactionChange(e.target.value as FactionId)}
                className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5]"
              >
                {Object.entries(FACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Contextual sub-bar when drawing Zone */}
      {tool === 'drawZone' && (
        <div className="pointer-events-auto flex items-center gap-2 border border-[#c99f57]/35 bg-[#1b1815]/95 px-3 py-1.5 text-xs shadow-lg">
          <span className="text-[#a69a87] whitespace-nowrap">Zone:</span>
          <select
            value={drawZoneCategory}
            onChange={(e) => onDrawZoneCategoryChange(e.target.value as ZoneCategory)}
            className="border border-[#c99f57]/25 bg-[#141210] px-2 py-1 text-xs text-[#ebe3d5]"
          >
            {ZONE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Contextual sub-bar when linking */}
      {tool === 'link' && (
        <div className="pointer-events-auto flex items-center gap-2 border border-[#58b88a]/40 bg-[#1b1815]/95 px-3 py-1.5 text-xs shadow-lg">
          <span className="text-[#a69a87] whitespace-nowrap">Relation:</span>
          <div className="flex gap-1">
            {(Object.keys(RELATION_META) as RelationType[]).map((rel) => (
              <button
                key={rel}
                type="button"
                onClick={() => onLinkRelationChange(rel)}
                className={`px-2 py-0.5 text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  linkRelation === rel
                    ? 'border-[#58b88a] bg-[#58b88a]/20 text-[#8fe2b8]'
                    : 'border-transparent text-[#a69a87] hover:text-[#ebe3d5]'
                }`}
              >
                {RELATION_META[rel].label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Lean Main Dock Bar */}
      <div className="pointer-events-auto flex items-center divide-x divide-[#c99f57]/18 border border-[#c99f57]/35 bg-[#1b1815]/95 shadow-xl">
        <div className="flex items-center">
          {toolBtn('select', 'Select', MousePointer2, 'Select & Drag (Shift+Drag to Box Select)')}
          {toolBtn('boxSelect', 'Box', BoxSelect, 'Marquee Box Select & Group')}
          {toolBtn('place', 'Place', PlusCircle, 'Place Unit, City, Site, or Pin')}
          {toolBtn('drawLine', 'Line / Front', PenTool, 'Draw Line, Border, or Coupled Push/Pull Front')}
          {toolBtn('drawZone', 'Zone', Hexagon, 'Draw Territory or Patrol Zone')}
          {toolBtn('link', 'Link', Link2, 'Connect two entities (Supplies, Commands, Defends)')}
          {toolBtn('measure', 'Measure', Ruler, 'Measure Distance & Travel Times')}
        </div>

        <div className="flex items-center px-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 text-[#cfc3b0] hover:bg-[#2a241d] hover:text-white disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            className="p-1.5 text-[#cfc3b0] hover:bg-[#2a241d] hover:text-white disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center px-1">
          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom In"
            className="p-1.5 text-[#cfc3b0] hover:bg-[#2a241d] hover:text-white"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom Out"
            className="p-1.5 text-[#cfc3b0] hover:bg-[#2a241d] hover:text-white"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onFitView}
            title="Fit Theater"
            className="p-1.5 text-[#cfc3b0] hover:bg-[#2a241d] hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onExportPng}
            title="Export Map PNG"
            className="p-1.5 text-[#c99f57] hover:bg-[#2a241d] hover:text-[#e5be74]"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
