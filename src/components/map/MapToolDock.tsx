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

const selectCls =
  'rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4]/90 px-2.5 py-1 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none';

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
      className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
        tool === id
          ? 'bg-[#2c2f33] text-[#f7f4ee]'
          : 'text-[#44484d] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      <span>{label}</span>
    </button>
  );

  return (
    <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2">
      {/* Multi-Select Floating Bar */}
      {multiSelection.length >= 2 && (
        <div className="pointer-events-auto glass-panel flex items-center gap-2 rounded-2xl px-3 py-1.5 text-xs">
          <span className="font-mono-num font-semibold text-[#7b6137] whitespace-nowrap">
            {multiSelection.length} selected
          </span>
          <div className="h-3.5 w-px bg-[#2c2f33]/12" />
          <button
            type="button"
            onClick={onGroupMultiSelection}
            className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-2.5 py-1 text-[11px] font-semibold text-[#fbf9f4] hover:bg-[#7b6137] transition-colors whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Group (G)
          </button>
          <div className="flex items-center gap-1">
            <select
              value={bulkSide}
              onChange={(e) => setBulkSide(e.target.value as FactionId)}
              className={selectCls}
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
              className="rounded-xl border border-[#2c2f33]/15 px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#2c2f33]/6 whitespace-nowrap"
            >
              Set Side
            </button>
          </div>
          <button
            type="button"
            onClick={onBulkFlagMultiSelection}
            className="flex items-center gap-1 rounded-xl border border-[#8c7042]/30 px-2 py-1 text-[11px] font-medium text-[#7b6137] hover:bg-[#8c7042]/12 whitespace-nowrap"
          >
            <AlertCircle className="h-3 w-3" />
            Flag
          </button>
          <button
            type="button"
            onClick={onClearMultiSelection}
            className="rounded-full p-1 text-[#6c7074] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
            title="Clear selection"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Contextual sub-bar: Place */}
      {tool === 'place' && (
        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-2 rounded-2xl px-3 py-1.5 text-xs">
          <div className="flex rounded-xl bg-[#2c2f33]/6 p-0.5">
            {(
              [
                { id: 'unit' as PlaceArchetype, label: 'Unit', def: 'unit' as const },
                { id: 'settlement' as PlaceArchetype, label: 'City', def: 'place' as const },
                { id: 'infra' as PlaceArchetype, label: 'Site', def: 'fort' as const },
                { id: 'lore' as PlaceArchetype, label: 'Pin / Lore', def: 'pin' as const },
              ]
            ).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onPlaceKindChange(a.def)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeArch === a.id
                    ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                    : 'text-[#5f6367] hover:text-[#2c2f33]'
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
              className={selectCls}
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
              className={selectCls}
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

      {/* Contextual sub-bar: Line or Coupled Front */}
      {tool === 'drawLine' && (
        <div className="pointer-events-auto glass-panel flex flex-wrap items-center gap-2 rounded-2xl px-3 py-1.5 text-xs">
          <div className="flex rounded-xl bg-[#2c2f33]/6 p-0.5">
            <button
              type="button"
              onClick={() => onToggleCoupledFrontMode(false)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                !drawCoupledFrontMode
                  ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                  : 'text-[#5f6367] hover:text-[#2c2f33]'
              }`}
            >
              Standard Line
            </button>
            <button
              type="button"
              onClick={() => onToggleCoupledFrontMode(true)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                drawCoupledFrontMode
                  ? 'bg-[#fbf9f4] text-[#2c2f33] shadow-xs'
                  : 'text-[#5f6367] hover:text-[#2c2f33]'
              }`}
              title="Shared-arc frontline where pushing one side pulls the opposing territory back automatically"
            >
              Coupled Front
            </button>
          </div>

          {!drawCoupledFrontMode ? (
            <>
              <select
                value={drawLineCategory}
                onChange={(e) => onDrawLineCategoryChange(e.target.value as LineCategory)}
                className={selectCls}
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
                className={selectCls}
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
                className={selectCls}
              >
                {Object.entries(FACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-[#7b7f82]">vs</span>
              <select
                value={drawRightFaction}
                onChange={(e) => onDrawRightFactionChange(e.target.value as FactionId)}
                className={selectCls}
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

      {/* Contextual sub-bar: Zone */}
      {tool === 'drawZone' && (
        <div className="pointer-events-auto glass-panel flex items-center gap-2 rounded-2xl px-3 py-1.5 text-xs">
          <span className="text-[#5f6367] whitespace-nowrap">Zone</span>
          <select
            value={drawZoneCategory}
            onChange={(e) => onDrawZoneCategoryChange(e.target.value as ZoneCategory)}
            className={selectCls}
          >
            {ZONE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Contextual sub-bar: Link */}
      {tool === 'link' && (
        <div className="pointer-events-auto glass-panel flex items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs">
          <span className="text-[#5f6367] mr-1 whitespace-nowrap">Link</span>
          {(Object.keys(RELATION_META) as RelationType[]).map((rel) => (
            <button
              key={rel}
              type="button"
              onClick={() => onLinkRelationChange(rel)}
              className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                linkRelation === rel
                  ? 'bg-[#51686a] text-[#fbf9f4]'
                  : 'text-[#5f6367] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]'
              }`}
            >
              {RELATION_META[rel].label}
            </button>
          ))}
        </div>
      )}

      {/* Main Floating Frosted Dock */}
      <div className="pointer-events-auto glass-panel flex items-center gap-1 rounded-2xl px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          {toolBtn('select', 'Select', MousePointer2, 'Select & Drag (Shift+Drag to Box Select)')}
          {toolBtn('boxSelect', 'Box', BoxSelect, 'Marquee Box Select & Group')}
          {toolBtn('place', 'Place', PlusCircle, 'Place Unit, City, Site, or Pin')}
          {toolBtn('drawLine', 'Front', PenTool, 'Draw Line, Border, or Coupled Push/Pull Front')}
          {toolBtn('drawZone', 'Zone', Hexagon, 'Draw Territory or Patrol Zone')}
          {toolBtn('link', 'Link', Link2, 'Connect entities (Supplies, Commands, Defends)')}
          {toolBtn('measure', 'Measure', Ruler, 'Measure Distance & Travel Times')}
        </div>

        <div className="mx-1 h-4 w-px bg-[#2c2f33]/12" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="rounded-xl p-1.5 text-[#4a4e53] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] disabled:opacity-30 transition-colors"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            className="rounded-xl p-1.5 text-[#4a4e53] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] disabled:opacity-30 transition-colors"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mx-1 h-4 w-px bg-[#2c2f33]/12" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onZoomIn}
            title="Zoom In"
            className="rounded-xl p-1.5 text-[#4a4e53] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            title="Zoom Out"
            className="rounded-xl p-1.5 text-[#4a4e53] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onFitView}
            title="Fit Theater"
            className="rounded-xl p-1.5 text-[#4a4e53] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33] transition-colors"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onExportPng}
            title="Export Map PNG"
            className="rounded-xl p-1.5 text-[#7b6137] hover:bg-[#8c7042]/12 transition-colors"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
