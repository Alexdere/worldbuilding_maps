import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Copy,
  Crosshair,
  GitBranch,
  GitMerge,
  Link2,
  MapPin,
  Maximize2,
  MessageSquare,
  Mountain,
  Paintbrush,
  Pentagon,
  Play,
  Plus,
  Ruler,
  Sparkles,
  Spline,
  Stamp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { FACTION_COLORS, FACTION_LABELS } from '../../data/seedWorld';
import { computeGeoBoxDimensionsKm, type GeoBox } from '../../engine/terrainIntel';
import type {
  EntityRef,
  FactionId,
  LineCategory,
  NodeCategory,
  SelectionTarget,
  ZoneCategory,
} from '../../types/world';

export interface CanvasContextMenuState {
  clientX: number;
  clientY: number;
  lon: number;
  lat: number;
  hitTarget: SelectionTarget;
  hitLabel?: string;
  hitFlagged?: boolean;
  inActiveBox: boolean;
}

interface MapContextMenuProps {
  menu: CanvasContextMenuState | null;
  activeGeoBox: GeoBox | null;
  multiSelection: EntityRef[];
  onClose: () => void;
  onScoutTerrain: (lat: number, lon: number, radiusKm?: number) => void;
  onInspectEarthScout: (lon: number, lat: number) => void;
  onTalkHere: (lon: number, lat: number) => void;
  onQuickPlace: (kind: NodeCategory | 'unit', lon: number, lat: number) => void;
  onQuickPlaceLocalForce: (
    preset: 'tribe' | 'guerrilla' | 'pirate' | 'gang' | 'independent',
    lon: number,
    lat: number
  ) => void;
  onStartDrawLine: (cat: LineCategory, coupled?: boolean) => void;
  onStartDrawZone: (cat: ZoneCategory) => void;
  onStartDrawOperatingArea: () => void;
  onStartMeasure: () => void;
  onCopyCoords: (lat: number, lon: number) => void;
  // Box actions
  onConvertBoxToZone: (box: GeoBox, category: ZoneCategory) => void;
  onConvertBoxToOperatingArea: (box: GeoBox) => void;
  onLaunchScenarioFromBox: (box: GeoBox) => void;
  onMergeIntoBox: (box: GeoBox) => void;
  onZoomToBox: (box: GeoBox) => void;
  onGroupMultiSelection: () => void;
  onBulkFactionMultiSelection: (side: FactionId) => void;
  onBulkFlagMultiSelection: () => void;
  onSendSelectionToChat?: () => void;
  onClearBox: () => void;
  // Entity actions
  onDuplicateEntity: (target: NonNullable<SelectionTarget>) => void;
  onSaveEntityToCatalog: (target: NonNullable<SelectionTarget>) => void;
  onToggleEntityFlag: (target: NonNullable<SelectionTarget>, currentlyFlagged: boolean) => void;
  onStartLinkTool: () => void;
  onDeleteEntity: (target: NonNullable<SelectionTarget>) => void;
  // Regional Terrain Art Painter actions
  onScanTerrainPatchFromBox?: (box: GeoBox) => void;
  onScanTerrainPatchAroundPoint?: (lon: number, lat: number) => void;
  onOpenTerrainPainter?: () => void;
}

const QUICK_PLACE: { id: NodeCategory | 'unit'; label: string }[] = [
  { id: 'unit', label: 'Unit' },
  { id: 'place', label: 'City' },
  { id: 'fort', label: 'Fortress' },
  { id: 'base', label: 'Naval Base' },
  { id: 'airfield', label: 'Airfield' },
  { id: 'depot', label: 'Depot' },
  { id: 'crossing', label: 'Crossing' },
  { id: 'pin', label: 'Lore Pin' },
];

const BOX_ZONE_KINDS: { id: ZoneCategory; label: string }[] = [
  { id: 'zone', label: 'Control Zone' },
  { id: 'legion', label: 'Legion Sector' },
  { id: 'tier', label: 'Tier Region' },
  { id: 'agri', label: 'Agriculture' },
];

const LOCAL_FORCE_PRESETS: {
  id: 'tribe' | 'guerrilla' | 'pirate' | 'gang' | 'independent';
  label: string;
  color: string;
}[] = [
  { id: 'tribe', label: 'Local Tribes', color: '#7c5c3e' },
  { id: 'guerrilla', label: 'Guerrillas', color: '#5a6b47' },
  { id: 'pirate', label: 'Pirates / Corsairs', color: '#6b4254' },
  { id: 'gang', label: 'Local Gang', color: '#7a4d3a' },
  { id: 'independent', label: 'Independent', color: '#6f685f' },
];

const FACTIONS: FactionId[] = [
  'compact',
  'turkey',
  'greece',
  'spain',
  'france',
  'host',
  'independent',
  'tribes',
  'guerrillas',
  'pirates',
  'gangs',
  'other',
];

export const MapContextMenu: React.FC<MapContextMenuProps> = ({
  menu,
  activeGeoBox,
  multiSelection,
  onClose,
  onScoutTerrain,
  onInspectEarthScout,
  onTalkHere,
  onQuickPlace,
  onQuickPlaceLocalForce,
  onStartDrawLine,
  onStartDrawZone,
  onStartDrawOperatingArea,
  onStartMeasure,
  onCopyCoords,
  onConvertBoxToZone,
  onConvertBoxToOperatingArea,
  onLaunchScenarioFromBox,
  onMergeIntoBox,
  onZoomToBox,
  onGroupMultiSelection,
  onBulkFactionMultiSelection,
  onBulkFlagMultiSelection,
  onSendSelectionToChat,
  onClearBox,
  onDuplicateEntity,
  onSaveEntityToCatalog,
  onToggleEntityFlag,
  onStartLinkTool,
  onDeleteEntity,
  onScanTerrainPatchFromBox,
  onScanTerrainPatchAroundPoint,
  onOpenTerrainPainter,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [clampedPos, setClampedPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, onClose]);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) {
      setClampedPos(null);
      return;
    }
    const pad = 12;
    const rect = menuRef.current.getBoundingClientRect();
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    const nextLeft = Math.max(pad, Math.min(maxLeft, menu.clientX + 4));
    const nextTop = Math.max(pad, Math.min(maxTop, menu.clientY + 4));
    setClampedPos({ left: nextLeft, top: nextTop });
  }, [menu, activeGeoBox, multiSelection.length]);

  if (!menu) return null;

  const menuWidth = 268;
  const edgePad = 12;
  const approxHeight = activeGeoBox ? 460 : menu.hitTarget ? 340 : 410;
  const fallbackLeft = Math.max(
    edgePad,
    Math.min(Math.max(edgePad, window.innerWidth - menuWidth - edgePad), menu.clientX + 4)
  );
  const fallbackTop = Math.max(
    edgePad,
    Math.min(Math.max(edgePad, window.innerHeight - approxHeight - edgePad), menu.clientY + 4)
  );
  const left = clampedPos?.left ?? fallbackLeft;
  const top = clampedPos?.top ?? fallbackTop;

  const boxDims = activeGeoBox ? computeGeoBoxDimensionsKm(activeGeoBox) : null;
  const showBoxSection = Boolean(activeGeoBox && (menu.inActiveBox || !menu.hitTarget));

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      ref={menuRef}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left, top, width: menuWidth }}
      className="glass-panel fixed z-50 rounded-2xl p-2 text-xs shadow-2xl space-y-1.5 max-h-[calc(100vh-24px)] overflow-y-auto"
    >
      {/* Coordinate / Context Header */}
      <div className="flex items-center justify-between px-2 py-1 border-b border-[#2c2f33]/10">
        <div className="min-w-0">
          <div className="truncate font-semibold text-[#24272b]">
            {menu.hitTarget
              ? menu.hitLabel || menu.hitTarget.kind
              : showBoxSection && boxDims
                ? `Box Region (${Math.round(boxDims.widthKm)} × ${Math.round(boxDims.heightKm)} km)`
                : 'Map Coordinate'}
          </div>
          <div className="font-mono-num text-[10px] text-[#7b6137]">
            {menu.lat.toFixed(4)}°N, {menu.lon.toFixed(4)}°E
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-[#7b7f82] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* SECTION A: PERSISTENT DRAG BOX ACTIONS */}
      {showBoxSection && activeGeoBox && boxDims && (
        <div className="rounded-xl bg-[#8c7042]/10 border border-[#8c7042]/24 p-2 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#644e2a]">
            <span>Active Box</span>
            <span className="font-mono-num">
              {multiSelection.length > 0 ? `${multiSelection.length} selected` : 'Empty region'}
            </span>
          </div>

          {/* Convert Box Into a Space / Zone */}
          <div className="space-y-1">
            <div className="text-[10.5px] text-[#5f6367] flex items-center gap-1">
              <Pentagon className="h-3 w-3 text-[#7b6137]" />
              <span>Turn Box into Space:</span>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {BOX_ZONE_KINDS.map((zk) => (
                <button
                  key={zk.id}
                  type="button"
                  onClick={() => run(() => onConvertBoxToZone(activeGeoBox, zk.id))}
                  className="rounded-lg bg-[#fbf9f4]/85 px-2 py-1 text-left text-[11px] font-medium text-[#24272b] hover:bg-[#2c2f33] hover:text-[#fbf9f4] transition-colors"
                >
                  {zk.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => run(() => onConvertBoxToOperatingArea(activeGeoBox))}
                className="col-span-2 rounded-lg border border-dashed border-[#7c5c3e]/45 bg-[#f6efe2]/85 px-2 py-1 text-left text-[11px] font-medium text-[#5e472b] hover:bg-[#7c5c3e] hover:text-[#fbf9f4] transition-colors"
              >
                Local Operating Area (Hatched)
              </button>
            </div>
          </div>

          {onScanTerrainPatchFromBox && (
            <button
              type="button"
              onClick={() => run(() => onScanTerrainPatchFromBox(activeGeoBox))}
              className="flex w-full items-center gap-2 rounded-lg bg-[#8c7042] px-2 py-1.5 text-left font-semibold text-[#fbf9f4] shadow-xs hover:bg-[#7a6035] transition-colors"
            >
              <Paintbrush className="h-3.5 w-3.5 shrink-0" />
              <span>Scan &amp; Paint High-Res Art Terrain</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              run(() =>
                onScoutTerrain(
                  boxDims.centerLat,
                  boxDims.centerLon,
                  boxDims.suggestedScanRadiusKm
                )
              )
            }
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-[#24272b] hover:bg-[#2c2f33]/8 transition-colors"
          >
            <Mountain className="h-3.5 w-3.5 text-[#7b6137]" />
            <span>Terrain Fact Sheet ({boxDims.suggestedScanRadiusKm}km)</span>
          </button>

          <button
            type="button"
            onClick={() => run(() => onLaunchScenarioFromBox(activeGeoBox))}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/12 transition-colors"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Play Wargame Scenario in Box</span>
          </button>

          <button
            type="button"
            onClick={() => run(() => onMergeIntoBox(activeGeoBox))}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-[#7b6137] hover:bg-[#8c7042]/14 transition-colors"
          >
            <GitMerge className="h-3.5 w-3.5" />
            <span>Merge / Replace Box from Stage…</span>
          </button>

          <button
            type="button"
            onClick={() => run(() => onZoomToBox(activeGeoBox))}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[#3c4045] hover:bg-[#2c2f33]/8 transition-colors"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#6c7074]" />
            <span>Frame &amp; Zoom to Box</span>
          </button>

          {onSendSelectionToChat && multiSelection.length >= 1 && (
            <button
              type="button"
              onClick={() => run(onSendSelectionToChat)}
              className="flex w-full items-center gap-2 rounded-lg bg-emerald-600/14 px-2 py-1.5 text-left font-semibold text-emerald-900 hover:bg-emerald-600/24 dark:bg-emerald-400/18 dark:text-emerald-200 transition-colors"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Discuss &amp; Edit {multiSelection.length} Items in Chat</span>
            </button>
          )}

          {/* Grouping & Batch Faction Actions when entities are inside */}
          {multiSelection.length >= 2 && (
            <button
              type="button"
              onClick={() => run(onGroupMultiSelection)}
              className="flex w-full items-center gap-2 rounded-lg bg-[#2c2f33] px-2 py-1.5 text-left font-medium text-[#fbf9f4] hover:bg-[#3d4146] transition-colors"
            >
              <Users className="h-3.5 w-3.5 text-[#e2c288]" />
              <span>Group {multiSelection.length} Items (G)</span>
            </button>
          )}

          {multiSelection.length >= 1 && (
            <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#8c7042]/20">
              <div className="flex items-center gap-1">
                {FACTIONS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    title={`Reassign ${multiSelection.length} to ${FACTION_LABELS[f]}`}
                    onClick={() => run(() => onBulkFactionMultiSelection(f))}
                    className="h-4 w-4 rounded-full border border-[#2c2f33]/25 hover:scale-110 transition-transform"
                    style={{ backgroundColor: FACTION_COLORS[f] }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => run(onBulkFlagMultiSelection)}
                className="rounded-lg px-1.5 py-0.5 text-[10.5px] font-medium text-[#8c6427] hover:bg-[#8c7042]/18"
              >
                Flag Unsure
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => run(onClearBox)}
            className="flex w-full items-center justify-center rounded-lg py-1 text-[10.5px] text-[#6d7175] hover:bg-[#2c2f33]/6 hover:text-[#2c2f33]"
          >
            Dismiss Box
          </button>
        </div>
      )}

      {/* SECTION B: RIGHT-CLICKED ENTITY ACTIONS */}
      {menu.hitTarget && (
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => run(() => onScoutTerrain(menu.lat, menu.lon))}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium text-[#24272b] hover:bg-[#8c7042]/14 transition-colors"
          >
            <Mountain className="h-3.5 w-3.5 text-[#7b6137]" />
            <span>Terrain Fact Sheet Here</span>
          </button>

          <button
            type="button"
            onClick={() => run(() => onInspectEarthScout(menu.lon, menu.lat))}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#2f5b69] hover:bg-[#3b6a7a]/12 transition-colors"
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>Inspect on Earth Scout</span>
          </button>

          <button
            type="button"
            onClick={() => run(() => onTalkHere(menu.lon, menu.lat))}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/14 transition-colors"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Talk here (Map Chat)</span>
          </button>

          {menu.hitTarget.kind === 'unit' && (
            <button
              type="button"
              onClick={() => run(() => onDuplicateEntity(menu.hitTarget!))}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#3c4045] hover:bg-[#2c2f33]/8 transition-colors"
            >
              <Copy className="h-3.5 w-3.5 text-[#6c7074]" />
              <span>Clone Unit Counter</span>
            </button>
          )}

          {(menu.hitTarget.kind === 'unit' || menu.hitTarget.kind === 'node') && (
            <button
              type="button"
              onClick={() => run(() => onSaveEntityToCatalog(menu.hitTarget!))}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#3c4045] hover:bg-[#2c2f33]/8 transition-colors"
            >
              <Stamp className="h-3.5 w-3.5 text-[#6c7074]" />
              <span>Save to Stamp Library</span>
            </button>
          )}

          {['unit', 'node', 'line', 'zone'].includes(menu.hitTarget.kind) && (
            <button
              type="button"
              onClick={() =>
                run(() => onToggleEntityFlag(menu.hitTarget!, Boolean(menu.hitFlagged)))
              }
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#3c4045] hover:bg-[#2c2f33]/8 transition-colors"
            >
              {menu.hitFlagged ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#3e7a6d]" />
                  <span>Mark Confirmed Canon</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-[#8c6427]" />
                  <span>Flag as Unsure / Review</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => run(onStartLinkTool)}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#3c4045] hover:bg-[#2c2f33]/8 transition-colors"
          >
            <Link2 className="h-3.5 w-3.5 text-[#6c7074]" />
            <span>Link Supply / Command…</span>
          </button>

          <div className="my-1 border-t border-[#2c2f33]/10" />

          <button
            type="button"
            onClick={() => run(() => onDeleteEntity(menu.hitTarget!))}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium text-[#a8493c] hover:bg-[#a8493c]/12 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete {menu.hitTarget.kind}</span>
          </button>
        </div>
      )}

      {/* SECTION C: MAP GROUND ACTIONS */}
      {!menu.hitTarget && (
        <div className="space-y-1.5">
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => run(() => onScoutTerrain(menu.lat, menu.lon))}
              className="flex w-full items-center gap-2 rounded-xl bg-[#2c2f33]/6 px-2.5 py-1.5 text-left font-semibold text-[#24272b] hover:bg-[#8c7042]/18 transition-colors"
            >
              <Mountain className="h-3.5 w-3.5 text-[#7b6137]" />
              <span>Scout Terrain Fact Sheet</span>
            </button>

            {onScanTerrainPatchAroundPoint && (
              <button
                type="button"
                onClick={() => run(() => onScanTerrainPatchAroundPoint(menu.lon, menu.lat))}
                className="flex w-full items-center gap-2 rounded-xl bg-[#8c7042]/14 px-2.5 py-1.5 text-left font-semibold text-[#644e2a] hover:bg-[#8c7042]/24 transition-colors"
              >
                <Paintbrush className="h-3.5 w-3.5 shrink-0 text-[#7b6137]" />
                <span>Paint High-Res Terrain Around Here</span>
              </button>
            )}

            {onOpenTerrainPainter && (
              <button
                type="button"
                onClick={() => run(onOpenTerrainPainter)}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium text-[#5f523b] hover:bg-[#8c7042]/14 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#7b6137]" />
                <span>Open Art Terrain Painter…</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => run(() => onInspectEarthScout(menu.lon, menu.lat))}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left font-medium text-[#2f5b69] hover:bg-[#3b6a7a]/12 transition-colors"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Inspect on Earth Scout (Satellite)</span>
            </button>

            <button
              type="button"
              onClick={() => run(() => onTalkHere(menu.lon, menu.lat))}
              className="flex w-full items-center gap-2 rounded-xl bg-[#2f5b69]/10 px-2.5 py-1.5 text-left font-medium text-[#224753] hover:bg-[#2f5b69]/18 transition-colors"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Talk here (Map Chat)</span>
            </button>
          </div>

          <div className="border-t border-[#2c2f33]/10 pt-1.5 space-y-1">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#7b7f82] flex items-center gap-1">
              <Plus className="h-3 w-3" />
              <span>Quick Place Here</span>
            </div>
            <div className="grid grid-cols-2 gap-1 px-0.5">
              {QUICK_PLACE.map((qp) => (
                <button
                  key={qp.id}
                  type="button"
                  onClick={() => run(() => onQuickPlace(qp.id, menu.lon, menu.lat))}
                  className="rounded-lg bg-[#2c2f33]/5 px-2 py-1 text-left text-[11px] font-medium text-[#2c2f33] hover:bg-[#2c2f33] hover:text-[#fbf9f4] transition-colors"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#2c2f33]/10 pt-1.5 space-y-1">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#6e5a3e]">
              Local / Non-Aligned Force
            </div>
            <div className="grid grid-cols-2 gap-1 px-0.5">
              {LOCAL_FORCE_PRESETS.map((lf) => (
                <button
                  key={lf.id}
                  type="button"
                  onClick={() => run(() => onQuickPlaceLocalForce(lf.id, menu.lon, menu.lat))}
                  className="flex items-center gap-1.5 rounded-lg border border-dashed border-[#2c2f33]/22 bg-[#f6f1e6] px-2 py-1 text-left text-[11px] font-medium text-[#2c2f33] hover:border-[#2c2f33]/50 hover:bg-[#ece3d1] transition-colors"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: lf.color }}
                  />
                  <span className="truncate">{lf.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#2c2f33]/10 pt-1.5 space-y-0.5">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#7b7f82]">
              Draw &amp; Measure
            </div>
            <div className="grid grid-cols-2 gap-1 px-0.5">
              <button
                type="button"
                onClick={() => run(() => onStartDrawLine('front', true))}
                className="flex items-center gap-1 rounded-lg bg-[#8c7042]/12 px-2 py-1 text-[11px] font-medium text-[#644e2a] hover:bg-[#8c7042]/22"
              >
                <GitBranch className="h-3 w-3" />
                <span>Coupled Front</span>
              </button>
              <button
                type="button"
                onClick={() => run(() => onStartDrawLine('supply', false))}
                className="flex items-center gap-1 rounded-lg bg-[#2c2f33]/5 px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#2c2f33]/12"
              >
                <Spline className="h-3 w-3" />
                <span>Supply Line</span>
              </button>
              <button
                type="button"
                onClick={() => run(() => onStartDrawZone('zone'))}
                className="flex items-center gap-1 rounded-lg bg-[#2c2f33]/5 px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#2c2f33]/12"
              >
                <Pentagon className="h-3 w-3" />
                <span>Draw Zone</span>
              </button>
              <button
                type="button"
                onClick={() => run(onStartDrawOperatingArea)}
                className="flex items-center gap-1 rounded-lg border border-dashed border-[#7c5c3e]/40 bg-[#f6efe2] px-2 py-1 text-[11px] font-medium text-[#5e472b] hover:bg-[#ece3d1]"
              >
                <Pentagon className="h-3 w-3" />
                <span>Local Area</span>
              </button>
              <button
                type="button"
                onClick={() => run(onStartMeasure)}
                className="col-span-2 flex items-center justify-center gap-1 rounded-lg bg-[#2c2f33]/5 px-2 py-1 text-[11px] font-medium text-[#2c2f33] hover:bg-[#2c2f33]/12"
              >
                <Ruler className="h-3 w-3" />
                <span>Measure Distance</span>
              </button>
            </div>
          </div>

          <div className="border-t border-[#2c2f33]/10 pt-1">
            <button
              type="button"
              onClick={() => run(() => onCopyCoords(menu.lat, menu.lon))}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1 text-left text-[11px] text-[#5f6367] hover:bg-[#2c2f33]/8 hover:text-[#24272b]"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span>Copy Coordinates</span>
              <Compass className="h-3 w-3 ml-auto opacity-50" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
