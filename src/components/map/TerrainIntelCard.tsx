import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  FilePlus2,
  GripHorizontal,
  Landmark,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Mountain,
  Plus,
  RotateCcw,
  Route as RouteIcon,
  Shield,
  Waves,
  X,
} from 'lucide-react';
import {
  formatTerrainFactSheetNotes,
  type TerrainCategoryKey,
  type TerrainIntelReport,
} from '../../engine/terrainIntel';
import { useFloatingWindow } from '../../hooks/useFloatingWindow';
import { FloatingWindowHandles } from '../ui/FloatingWindowHandles';

interface TerrainIntelCardProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  report: TerrainIntelReport | null;
  targetCoord: { lat: number; lon: number } | null;
  radiusKm: number;
  canPasteToSelected: boolean;
  selectedLabel?: string;
  onChangeRadius: (km: number) => void;
  onClose: () => void;
  onFlyToFeature: (lon: number, lat: number) => void;
  onStampHere: (name: string, lon: number, lat: number, notes: string) => void;
  onPasteIntoSelected: (notes: string) => void;
  onInspectEarthScout: (lon: number, lat: number) => void;
}

const RADIUS_STEPS = [5, 10, 18, 25];

const CAT_META: {
  id: 'all' | TerrainCategoryKey;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'all', label: 'All', Icon: Compass },
  { id: 'hydrology', label: 'Water', Icon: Waves },
  { id: 'landforms', label: 'Terrain', Icon: Mountain },
  { id: 'transport', label: 'Roads & Rail', Icon: RouteIcon },
  { id: 'settlements', label: 'Sites', Icon: Landmark },
];

export const TerrainIntelCard: React.FC<TerrainIntelCardProps> = ({
  open,
  loading,
  error,
  report,
  targetCoord,
  radiusKm,
  canPasteToSelected,
  selectedLabel,
  onChangeRadius,
  onClose,
  onFlyToFeature,
  onStampHere,
  onPasteIntoSelected,
  onInspectEarthScout,
}) => {
  const [filter, setFilter] = useState<'all' | TerrainCategoryKey>('all');
  const [copied, setCopied] = useState(false);

  const win = useFloatingWindow({
    id: 'terrain-intel',
    defaultAnchor: 'top-left',
    defaultWidth: 356,
    defaultHeight: 540,
    minWidth: 280,
    maxWidth: 620,
    minHeight: 220,
    topOffset: 64,
    leftOffset: 12,
    baseZIndex: 31,
  });

  const filteredFeatures = useMemo(() => {
    if (!report) return [];
    if (filter === 'all') return report.features;
    return report.features.filter((f) => f.category === filter);
  }, [report, filter]);

  if (!open) return null;

  const coord = report ? { lat: report.lat, lon: report.lon } : targetCoord;

  const handleCopy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(formatTerrainFactSheetNotes(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <aside
      {...win.focusProps}
      style={win.containerStyle}
      className="glass-panel dark-adapt-ui flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-3xl shadow-2xl text-xs"
    >
      <FloatingWindowHandles onResizeStart={win.startResize} disabled={win.minimized} />
      {/* Draggable Header */}
      <div
        {...win.dragHandleProps}
        title="Drag to move · Double-click to reset position"
        className="flex items-start justify-between gap-2 border-b border-[#2c2f33]/10 px-4 py-3 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#7b6137]">
            <Mountain className="h-3.5 w-3.5" />
            <span>Regional Terrain Fact Sheet</span>
          </div>
          {coord && (
            <div className="mt-0.5 font-mono-num text-[11px] text-[#5f6367]">
              {coord.lat.toFixed(4)}°N, {coord.lon.toFixed(4)}°E
            </div>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <GripHorizontal className="h-3.5 w-3.5 mr-0.5 text-[#7b7f82] opacity-60" />
          {win.isCustomized && (
            <button
              type="button"
              onClick={win.resetWindow}
              title="Reset position & size"
              className="rounded-lg p-1 text-[#7b7f82] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={win.toggleMinimized}
            title={win.minimized ? 'Restore panel' : 'Minimize panel'}
            className="rounded-lg p-1 text-[#7b7f82] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
          >
            {win.minimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#7b7f82] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!win.minimized && (
      <>
      {/* Radius Selector */}
      <div className="flex items-center justify-between gap-2 border-b border-[#2c2f33]/8 px-4 py-2 text-[11px]">
        <span className="text-[#6c7074]">Scan Radius</span>
        <div className="flex items-center gap-1">
          {RADIUS_STEPS.map((km) => (
            <button
              key={km}
              type="button"
              disabled={loading}
              onClick={() => onChangeRadius(km)}
              className={`rounded-lg px-2 py-0.5 font-mono-num transition-colors ${
                radiusKm === km
                  ? 'bg-[#2c2f33] text-[#fbf9f4] font-semibold'
                  : 'bg-[#2c2f33]/6 text-[#555a5e] hover:bg-[#2c2f33]/12'
              }`}
            >
              {km}km
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {loading && (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-[#6c7074]">
            <Loader2 className="h-5 w-5 animate-spin text-[#8c7042]" />
            <span>Sampling elevation grid &amp; physical geography…</span>
          </div>
        )}

        {error && !loading && (
          <div className="rounded-2xl bg-[#a8493c]/12 px-3 py-2.5 text-[#8f382d]">{error}</div>
        )}

        {report && !loading && (
          <>
            {/* Terrain Classification & Tactical Brief */}
            <div className="rounded-2xl bg-[#fbf9f4]/80 border border-[#2c2f33]/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#222529]">
                  {report.profile.terrainClass}
                </h3>
                <span className="flex items-center gap-1 rounded-lg bg-[#8c7042]/16 px-2 py-0.5 font-mono-num text-[11px] font-semibold text-[#644e2a] shrink-0">
                  <Shield className="h-3 w-3" />+{report.profile.defenseBonus} Def
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-[#464b4f]">
                {report.profile.tacticalBrief}
              </p>

              {/* Compact 4-Metric Elevation & Logistics Grid */}
              <div className="grid grid-cols-4 gap-1.5 pt-1 text-center">
                <div className="rounded-xl bg-[#2c2f33]/5 px-1.5 py-1.5">
                  <div className="font-mono-num text-xs font-semibold text-[#24272b]">
                    {report.profile.centerElevationM}m
                  </div>
                  <div className="text-[9.5px] text-[#6d7175]">Altitude</div>
                </div>
                <div className="rounded-xl bg-[#2c2f33]/5 px-1.5 py-1.5">
                  <div className="font-mono-num text-xs font-semibold text-[#24272b]">
                    {report.profile.reliefM}m
                  </div>
                  <div className="text-[9.5px] text-[#6d7175]">Relief</div>
                </div>
                <div className="rounded-xl bg-[#2c2f33]/5 px-1.5 py-1.5">
                  <div className="font-mono-num text-xs font-semibold text-[#24272b]">
                    {report.profile.avgSlopePct}%
                  </div>
                  <div className="text-[9.5px] text-[#6d7175]">Slope</div>
                </div>
                <div className="rounded-xl bg-[#2c2f33]/5 px-1.5 py-1.5">
                  <div className="font-mono-num text-xs font-semibold text-[#24272b]">
                    {report.profile.logisticsScore}/10
                  </div>
                  <div className="text-[9.5px] text-[#6d7175]">Logistics</div>
                </div>
              </div>

              {/* Mini N/E/S/W Elevation Compass */}
              {report.elevationAvailable && (
                <div className="flex items-center justify-between border-t border-[#2c2f33]/8 pt-2 text-[10.5px] text-[#666b6f]">
                  <span>{report.profile.dominantAspect}</span>
                  <div className="flex items-center gap-2 font-mono-num">
                    <span>N:{report.profile.compassElevations.N ?? 0}m</span>
                    <span>E:{report.profile.compassElevations.E ?? 0}m</span>
                    <span>S:{report.profile.compassElevations.S ?? 0}m</span>
                    <span>W:{report.profile.compassElevations.W ?? 0}m</span>
                  </div>
                </div>
              )}
            </div>

            {report.osmDegraded && (
              <div className="rounded-xl bg-[#8c7042]/12 px-2.5 py-1.5 text-[10.5px] text-[#644e2a]">
                Elevation succeeded; OpenStreetMap Overpass mirror was busy so nearby features may be
                incomplete. Try a smaller radius or refresh.
              </div>
            )}

            {/* Pre-Filtered Feature Category Tabs */}
            <div className="flex flex-wrap gap-1">
              {CAT_META.map(({ id, label, Icon }) => {
                const count =
                  id === 'all' ? report.features.length : report.counts[id];
                const active = filter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`flex items-center gap-1 rounded-xl px-2 py-1 text-[10.5px] font-medium transition-colors ${
                      active
                        ? 'bg-[#2c2f33] text-[#fbf9f4]'
                        : 'bg-[#2c2f33]/6 text-[#4e5358] hover:bg-[#2c2f33]/12'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{label}</span>
                    <span className="font-mono-num opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Filtered Feature List */}
            <div className="space-y-1">
              {filteredFeatures.length === 0 ? (
                <div className="rounded-xl bg-[#2c2f33]/5 px-3 py-4 text-center text-[11px] text-[#7b7f82]">
                  No named features in this category within {report.radiusKm} km.
                </div>
              ) : (
                filteredFeatures.slice(0, 24).map((feat) => (
                  <button
                    key={feat.id}
                    type="button"
                    onClick={() => onFlyToFeature(feat.lon, feat.lat)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#2c2f33]/8 bg-[#fbf9f4]/70 px-2.5 py-1.5 text-left hover:bg-[#fbf9f4] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#24272b]">{feat.name}</div>
                      <div className="text-[10px] text-[#6d7175]">
                        {feat.subtype}
                        {feat.detail ? ` · ${feat.detail}` : ''}
                      </div>
                    </div>
                    <span className="font-mono-num text-[10px] text-[#7b6137] shrink-0">
                      {feat.distanceKm}km {feat.direction}
                    </span>
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer Actions */}
      {report && !loading && (
        <div className="border-t border-[#2c2f33]/10 p-3 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const topName =
                  report.features.find((f) => f.category === 'settlements')?.name ||
                  report.features[0]?.name ||
                  report.profile.terrainClass;
                onStampHere(
                  topName,
                  report.lon,
                  report.lat,
                  formatTerrainFactSheetNotes(report)
                );
              }}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#8c7042] py-1.5 text-[11px] font-semibold text-[#faf7f0] hover:bg-[#755c35] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Stamp Site</span>
            </button>

            <button
              type="button"
              onClick={() => onInspectEarthScout(report.lon, report.lat)}
              className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#2c2f33] py-1.5 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#3d4146] transition-colors"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Earth Scout</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy formatted Fact Sheet"
              className="rounded-xl border border-[#2c2f33]/14 p-1.5 text-[#52575b] hover:bg-[#2c2f33]/8"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#3e7a6d]" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>

          {canPasteToSelected && (
            <button
              type="button"
              onClick={() => onPasteIntoSelected(formatTerrainFactSheetNotes(report))}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#8c7042]/35 bg-[#8c7042]/10 py-1.5 text-[11px] font-medium text-[#5c4724] hover:bg-[#8c7042]/18 transition-colors"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Append Fact Sheet to {selectedLabel || 'Selected'} Notes</span>
            </button>
          )}
        </div>
      )}
      </>
      )}
    </aside>
  );
};
