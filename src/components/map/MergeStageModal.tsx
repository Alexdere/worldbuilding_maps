import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BoxSelect,
  Check,
  Eye,
  FileJson,
  GitMerge,
  Globe,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_MERGE_CATEGORIES,
  parseWorldFileForMerge,
  previewStageMerge,
  type MergeCategories,
  type MergeMatchStrategy,
  type MergeMode,
  type MergeNodeFilter,
  type MergeOptions,
  type MergeWorldExtras,
  type ParsedMergeFile,
} from '../../engine/merge';
import { computeGeoBoxDimensionsKm, type GeoBox } from '../../engine/terrainIntel';
import type { AgeEra, TimelineEvent, WargameScenario } from '../../types/world';

interface MergeStageModalProps {
  open: boolean;
  onClose: () => void;
  ages: AgeEra[];
  targetAge: AgeEra;
  targetTimeline: TimelineEvent[];
  targetScenarios: WargameScenario[];
  activeGeoBox: GeoBox | null;
  onGetViewportBounds: () => GeoBox | null;
  onRequestDrawArea: () => void;
  onChangeGeoBox: (box: GeoBox | null) => void;
  onApplyMerge: (params: {
    sourceAge: AgeEra;
    sourceLabel: string;
    options: MergeOptions;
    sourceExtras?: MergeWorldExtras;
  }) => void;
}

const CATEGORY_META: { key: keyof MergeCategories; label: string; hint: string }[] = [
  { key: 'units', label: 'Units', hint: 'Military counters' },
  { key: 'nodes', label: 'Nodes', hint: 'Cities, forts, bases, oil' },
  { key: 'lines', label: 'Lines', hint: 'Fronts, rail, routes, oil' },
  { key: 'zones', label: 'Zones', hint: 'Tiers, regions, agri' },
  { key: 'coupledFronts', label: 'Coupled Fronts', hint: 'Shared-arc borders' },
  { key: 'groups', label: 'Groups', hint: 'Formation rollups' },
  { key: 'edges', label: 'Links', hint: 'Supply & command edges' },
  { key: 'powers', label: 'Powers', hint: 'Power sheet entries' },
  { key: 'regions', label: 'Regions', hint: 'Region sheet entries' },
  { key: 'timeline', label: 'Timeline', hint: 'Anchored events' },
  { key: 'scenarios', label: 'Scenarios', hint: 'Wargame scenarios' },
];

const NODE_FILTER_OPTIONS: { id: MergeNodeFilter; label: string }[] = [
  { id: 'all', label: 'All Nodes' },
  { id: 'military', label: 'Military & Forts' },
  { id: 'economy', label: 'Oil & Industry' },
  { id: 'settlements', label: 'Cities Only' },
  { id: 'lore', label: 'Lore & Seals' },
];

export const MergeStageModal: React.FC<MergeStageModalProps> = ({
  open,
  onClose,
  ages,
  targetAge,
  targetTimeline,
  targetScenarios,
  activeGeoBox,
  onGetViewportBounds,
  onRequestDrawArea,
  onChangeGeoBox,
  onApplyMerge,
}) => {
  const otherAges = useMemo(
    () => ages.filter((a) => a.id !== targetAge.id),
    [ages, targetAge.id]
  );

  const [sourceKind, setSourceKind] = useState<'internal' | 'file'>('internal');
  const [sourceAgeId, setSourceAgeId] = useState<string>(otherAges[0]?.id || '');
  const [parsedFile, setParsedFile] = useState<ParsedMergeFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileStageId, setFileStageId] = useState<string>('');

  const [mode, setMode] = useState<MergeMode>('add_missing');
  const [scope, setScope] = useState<'whole_stage' | 'area'>(
    activeGeoBox ? 'area' : 'whole_stage'
  );
  const [area, setArea] = useState<GeoBox | null>(activeGeoBox);
  const [matchStrategy, setMatchStrategy] = useState<MergeMatchStrategy>('id_or_geo');
  const [nodeFilter, setNodeFilter] = useState<MergeNodeFilter>('all');
  const [categories, setCategories] = useState<MergeCategories>(DEFAULT_MERGE_CATEGORIES);
  const [flagImported, setFlagImported] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const [showManualBounds, setShowManualBounds] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync newly drawn activeGeoBox when modal re-opens
  useEffect(() => {
    if (!open) return;
    if (activeGeoBox) {
      setArea(activeGeoBox);
      setScope('area');
    }
    if (!otherAges.some((a) => a.id === sourceAgeId) && otherAges[0]) {
      setSourceAgeId(otherAges[0].id);
    }
  }, [open, activeGeoBox, otherAges, sourceAgeId]);

  const sourceAge: AgeEra | null = useMemo(() => {
    if (sourceKind === 'file') {
      if (!parsedFile?.ages.length) return null;
      return parsedFile.ages.find((a) => a.id === fileStageId) || parsedFile.ages[0];
    }
    return otherAges.find((a) => a.id === sourceAgeId) || otherAges[0] || null;
  }, [sourceKind, parsedFile, fileStageId, otherAges, sourceAgeId]);

  const sourceExtras: MergeWorldExtras | undefined = useMemo(() => {
    if (sourceKind === 'file' && parsedFile) {
      return { timeline: parsedFile.timeline, scenarios: parsedFile.scenarios };
    }
    return { timeline: targetTimeline, scenarios: targetScenarios };
  }, [sourceKind, parsedFile, targetTimeline, targetScenarios]);

  const sourceLabel = useMemo(() => {
    if (!sourceAge) return 'Source';
    return sourceKind === 'file' && parsedFile
      ? `${parsedFile.title} · ${sourceAge.name}`
      : `${sourceAge.name} (Y${sourceAge.meta.year})`;
  }, [sourceAge, sourceKind, parsedFile]);

  const options: MergeOptions = useMemo(
    () => ({
      mode,
      scope: scope === 'area' && area ? 'area' : 'whole_stage',
      area: scope === 'area' ? area : null,
      matchStrategy,
      nodeFilter,
      categories,
      flagImported,
      flagNote: flagNote.trim() || `Merged from ${sourceLabel}`,
    }),
    [mode, scope, area, matchStrategy, nodeFilter, categories, flagImported, flagNote, sourceLabel]
  );

  const preview = useMemo(() => {
    if (!open || !sourceAge) return null;
    return previewStageMerge(sourceAge, targetAge, options, sourceExtras, {
      timeline: targetTimeline,
      scenarios: targetScenarios,
    });
  }, [open, sourceAge, targetAge, options, sourceExtras, targetTimeline, targetScenarios]);

  if (!open) return null;

  const boxDims = area ? computeGeoBoxDimensionsKm(area) : null;
  const totalChanges = preview ? preview.totals.add + preview.totals.update + preview.totals.remove : 0;

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseWorldFileForMerge(String(reader.result || ''), file.name);
        setParsedFile(parsed);
        setFileStageId(parsed.ages[0]?.id || '');
        setFileError(null);
      } catch (err) {
        setParsedFile(null);
        setFileError(err instanceof Error ? err.message : 'Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const toggleCat = (key: keyof MergeCategories) => {
    setCategories((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleUseViewport = () => {
    const vp = onGetViewportBounds();
    if (!vp) return;
    setArea(vp);
    setScope('area');
    onChangeGeoBox(vp);
  };

  const handleUseActiveBox = () => {
    if (!activeGeoBox) return;
    setArea(activeGeoBox);
    setScope('area');
  };

  const handleClearArea = () => {
    setArea(null);
    setScope('whole_stage');
    onChangeGeoBox(null);
  };

  const updateBound = (key: keyof GeoBox, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    const base = area || { minLon: 20, maxLon: 30, minLat: 39, maxLat: 44 };
    const next: GeoBox = { ...base, [key]: num };
    if (next.minLon > next.maxLon) [next.minLon, next.maxLon] = [next.maxLon, next.minLon];
    if (next.minLat > next.maxLat) [next.minLat, next.maxLat] = [next.maxLat, next.minLat];
    setArea(next);
    setScope('area');
    onChangeGeoBox(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#23262a]/30 backdrop-blur-xs p-4">
      <div className="glass-panel flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl text-[#2c2f33]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#2c2f33]/12 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#8c7042]/16 text-[#7b6137]">
              <GitMerge className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-[#272a2e] leading-tight">
                Merge into {targetAge.name}{' '}
                <span className="font-mono-num text-xs font-normal text-[#6c7074]">
                  (Y{targetAge.meta.year})
                </span>
              </h2>
              <p className="text-[11px] text-[#5f6367]">
                Pull missing items, update matches, or replace a marked area from another stage or JSON file · Undoable with Ctrl+Z
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#5f6367] hover:bg-[#2c2f33]/8 hover:text-[#2c2f33]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. Source Picker */}
          <div className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#272a2e]">1. Source Stage</span>
              <div className="flex rounded-lg border border-[#2c2f33]/12 bg-[#f0ece3] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSourceKind('internal')}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                    sourceKind === 'internal'
                      ? 'bg-[#fbf9f4] text-[#272a2e] shadow-xs'
                      : 'text-[#6c7074] hover:text-[#2c2f33]'
                  }`}
                >
                  <Globe className="h-3 w-3" />
                  Stage in This World
                </button>
                <button
                  type="button"
                  onClick={() => setSourceKind('file')}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                    sourceKind === 'file'
                      ? 'bg-[#fbf9f4] text-[#272a2e] shadow-xs'
                      : 'text-[#6c7074] hover:text-[#2c2f33]'
                  }`}
                >
                  <FileJson className="h-3 w-3" />
                  Upload JSON File
                </button>
              </div>
            </div>

            {sourceKind === 'internal' ? (
              otherAges.length === 0 ? (
                <p className="text-xs text-[#6c7074]">
                  No other stages exist in this world yet. Create another Age or switch to Upload JSON File.
                </p>
              ) : (
                <select
                  value={sourceAgeId}
                  onChange={(e) => setSourceAgeId(e.target.value)}
                  className="w-full rounded-lg border border-[#2c2f33]/14 bg-[#f4f1ea] px-3 py-2 text-xs text-[#272a2e] focus:border-[#8c7042] focus:outline-none"
                >
                  {otherAges.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (Y{a.meta.year}) — {a.units.length} units · {a.nodes.length} nodes ·{' '}
                      {a.lines.length} lines · {a.zones.length} zones
                    </option>
                  ))}
                </select>
              )
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-lg border border-[#2c2f33]/16 bg-[#f4f1ea] px-3 py-1.5 text-xs font-medium text-[#272a2e] hover:bg-[#ebe7dd]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#8c7042]" />
                    {parsedFile ? 'Load Different JSON' : 'Choose World / Stage JSON'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFilePick}
                    className="hidden"
                  />
                  {parsedFile && (
                    <span className="text-[11px] text-[#5f6367]">
                      Loaded <strong>{parsedFile.title}</strong> ({parsedFile.ages.length}{' '}
                      {parsedFile.ages.length === 1 ? 'stage' : 'stages'})
                    </span>
                  )}
                </div>
                {fileError && <p className="text-[11px] text-[#9c493e]">{fileError}</p>}
                {parsedFile && parsedFile.ages.length > 0 && (
                  <select
                    value={fileStageId}
                    onChange={(e) => setFileStageId(e.target.value)}
                    className="w-full rounded-lg border border-[#2c2f33]/14 bg-[#f4f1ea] px-3 py-2 text-xs text-[#272a2e] focus:border-[#8c7042] focus:outline-none"
                  >
                    {parsedFile.ages.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} (Y{a.meta.year}) — {a.units.length} units · {a.nodes.length} nodes ·{' '}
                        {a.lines.length} lines · {a.zones.length} zones
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {/* 2. Scope: Whole Stage vs Marked Area */}
          <div className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#272a2e]">2. Area Scope</span>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setScope('whole_stage')}
                  className={`rounded-lg border px-2.5 py-1 font-medium transition-colors ${
                    scope === 'whole_stage'
                      ? 'border-[#8c7042] bg-[#8c7042]/14 text-[#272a2e]'
                      : 'border-[#2c2f33]/12 text-[#5f6367] hover:bg-[#f0ece3]'
                  }`}
                >
                  Whole Stage
                </button>
                <button
                  type="button"
                  onClick={handleUseActiveBox}
                  disabled={!activeGeoBox}
                  className={`rounded-lg border px-2.5 py-1 font-medium transition-colors disabled:opacity-40 ${
                    scope === 'area' && activeGeoBox && area === activeGeoBox
                      ? 'border-[#8c7042] bg-[#8c7042]/14 text-[#272a2e]'
                      : 'border-[#2c2f33]/12 text-[#5f6367] hover:bg-[#f0ece3]'
                  }`}
                >
                  Marked Box
                </button>
                <button
                  type="button"
                  onClick={handleUseViewport}
                  className="flex items-center gap-1 rounded-lg border border-[#2c2f33]/12 px-2.5 py-1 font-medium text-[#5f6367] hover:bg-[#f0ece3] hover:text-[#2c2f33]"
                >
                  <Eye className="h-3 w-3" />
                  Current View
                </button>
                <button
                  type="button"
                  onClick={onRequestDrawArea}
                  className="flex items-center gap-1 rounded-lg bg-[#2c2f33] px-2.5 py-1 font-medium text-[#fbf9f4] hover:bg-[#3d4146]"
                >
                  <BoxSelect className="h-3 w-3 text-[#e2c288]" />
                  Draw Area on Map
                </button>
              </div>
            </div>

            {scope === 'area' && area ? (
              <div className="space-y-2 rounded-lg border border-[#8c7042]/28 bg-[#f4efe4] px-3 py-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-num text-[#4a3e2b]">
                    {area.minLat.toFixed(2)}°–{area.maxLat.toFixed(2)}°N ·{' '}
                    {area.minLon.toFixed(2)}°–{area.maxLon.toFixed(2)}°E
                    {boxDims ? ` (${boxDims.widthKm.toFixed(0)} × ${boxDims.heightKm.toFixed(0)} km)` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowManualBounds((v) => !v)}
                      className="text-[#7b6137] hover:underline"
                    >
                      {showManualBounds ? 'Hide coords' : 'Edit coords'}
                    </button>
                    <button
                      type="button"
                      onClick={handleClearArea}
                      className="text-[#9c493e] hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                {showManualBounds && (
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {(['minLon', 'maxLon', 'minLat', 'maxLat'] as const).map((k) => (
                      <label key={k} className="space-y-0.5 text-[10px] text-[#6c7074]">
                        <span>{k}</span>
                        <input
                          type="number"
                          step="0.25"
                          value={Number(area[k].toFixed(2))}
                          onChange={(e) => updateBound(k, e.target.value)}
                          className="w-full rounded border border-[#2c2f33]/14 bg-[#fbf9f4] px-2 py-1 font-mono-num text-[11px] text-[#272a2e]"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-[#6c7074]">
                Applying across the entire stage. Click <strong>Draw Area on Map</strong> (or Shift+drag on the map) to limit merge or replace to a single region.
              </p>
            )}
          </div>

          {/* 3. Merge Mode */}
          <div className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#272a2e]">3. Merge Mode</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#5f6367]">
                <input
                  type="checkbox"
                  checked={matchStrategy === 'id_or_geo'}
                  onChange={(e) =>
                    setMatchStrategy(e.target.checked ? 'id_or_geo' : 'id_only')
                  }
                  className="accent-[#8c7042]"
                />
                Smart match (ID or same name within 18 km)
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'add_missing',
                    title: 'Add Missing Only',
                    desc: 'Keep everything here. Import only items not already present.',
                  },
                  {
                    id: 'update_matching',
                    title: 'Update & Add',
                    desc: 'Overwrite matching items from source and add missing ones.',
                  },
                  {
                    id: 'replace_area',
                    title: scope === 'area' ? 'Replace Marked Area' : 'Replace Selected Layers',
                    desc:
                      scope === 'area'
                        ? 'Clear selected items inside the box, then copy source items inside.'
                        : 'Clear selected layers on this stage, then copy source layers in.',
                  },
                ] as const
              ).map((opt) => {
                const active = mode === opt.id;
                const danger = opt.id === 'replace_area';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`rounded-xl border p-2.5 text-left transition-colors ${
                      active
                        ? danger
                          ? 'border-[#a8493c] bg-[#a8493c]/10 text-[#272a2e]'
                          : 'border-[#8c7042] bg-[#8c7042]/12 text-[#272a2e]'
                        : 'border-[#2c2f33]/10 bg-[#f4f1ea]/70 text-[#5f6367] hover:bg-[#ebe7dd]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span>{opt.title}</span>
                      {active && (
                        <Check
                          className={`h-3.5 w-3.5 ${danger ? 'text-[#a8493c]' : 'text-[#8c7042]'}`}
                        />
                      )}
                    </div>
                    <p className="mt-1 text-[10.5px] leading-snug text-[#6c7074]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
            {mode === 'replace_area' && scope === 'whole_stage' && (
              <div className="flex items-center gap-2 rounded-lg bg-[#a8493c]/10 px-3 py-1.5 text-[11px] text-[#8d372c]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Whole-stage replace will remove all existing items in the checked categories before copying from source (undoable with Ctrl+Z).
                </span>
              </div>
            )}
          </div>

          {/* 4. Layers / Categories + Review Tag */}
          <div className="rounded-xl border border-[#2c2f33]/12 bg-[#fbf9f4] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#272a2e]">4. What to Include</span>
              <div className="flex items-center gap-2 text-[10.5px]">
                <button
                  type="button"
                  onClick={() =>
                    setCategories({
                      ...DEFAULT_MERGE_CATEGORIES,
                      powers: true,
                      regions: true,
                      timeline: true,
                      scenarios: true,
                    })
                  }
                  className="text-[#7b6137] hover:underline"
                >
                  All
                </button>
                <span className="text-[#2c2f33]/20">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setCategories({
                      units: true,
                      nodes: true,
                      lines: true,
                      zones: false,
                      coupledFronts: true,
                      groups: true,
                      edges: true,
                      powers: false,
                      regions: false,
                      timeline: false,
                      scenarios: false,
                    })
                  }
                  className="text-[#7b6137] hover:underline"
                >
                  Map Ops
                </button>
                <span className="text-[#2c2f33]/20">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setCategories({
                      units: false,
                      nodes: false,
                      lines: false,
                      zones: false,
                      coupledFronts: false,
                      groups: false,
                      edges: false,
                      powers: false,
                      regions: false,
                      timeline: false,
                      scenarios: false,
                    })
                  }
                  className="text-[#6c7074] hover:underline"
                >
                  None
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {CATEGORY_META.map((cat) => (
                <label
                  key={cat.key}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
                    categories[cat.key]
                      ? 'border-[#8c7042]/45 bg-[#8c7042]/10 text-[#272a2e]'
                      : 'border-[#2c2f33]/8 bg-[#f4f1ea]/50 text-[#6c7074]'
                  }`}
                  title={cat.hint}
                >
                  <input
                    type="checkbox"
                    checked={categories[cat.key]}
                    onChange={() => toggleCat(cat.key)}
                    className="accent-[#8c7042]"
                  />
                  <span className="font-medium truncate">{cat.label}</span>
                </label>
              ))}
            </div>

            {categories.nodes && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                <span className="text-[#6c7074]">Node filter:</span>
                {NODE_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setNodeFilter(opt.id)}
                    className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                      nodeFilter === opt.id
                        ? 'bg-[#2c2f33] text-[#fbf9f4]'
                        : 'bg-[#f0ece3] text-[#5f6367] hover:bg-[#e6e0d4]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-[#2c2f33]/8 pt-2.5 text-[11px]">
              <label className="flex cursor-pointer items-center gap-1.5 text-[#5f6367]">
                <input
                  type="checkbox"
                  checked={flagImported}
                  onChange={(e) => setFlagImported(e.target.checked)}
                  className="accent-[#8c7042]"
                />
                Flag imported items as Unsure for review
              </label>
              {flagImported && (
                <input
                  value={flagNote}
                  onChange={(e) => setFlagNote(e.target.value)}
                  placeholder={`Note (default: Merged from ${sourceLabel})`}
                  className="min-w-[200px] flex-1 rounded-md border border-[#2c2f33]/14 bg-[#f4f1ea] px-2 py-1 text-[11px] text-[#272a2e] focus:border-[#8c7042] focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* 5. Live Preview Breakdown */}
          {preview && (
            <div className="rounded-xl border border-[#2c2f33]/12 bg-[#f5f1e8] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#272a2e]">Live Merge Preview</span>
                <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[11px] font-semibold">
                  <span className="rounded-md bg-[#3c7349]/14 px-2 py-0.5 text-[#2d5d39]">
                    +{preview.totals.add} add
                  </span>
                  <span className="rounded-md bg-[#8c7042]/16 px-2 py-0.5 text-[#6b5229]">
                    ~{preview.totals.update} update
                  </span>
                  {preview.totals.remove > 0 && (
                    <span className="rounded-md bg-[#a8493c]/14 px-2 py-0.5 text-[#8d372c]">
                      -{preview.totals.remove} clear
                    </span>
                  )}
                  <span className="rounded-md bg-[#2c2f33]/8 px-2 py-0.5 text-[#5f6367]">
                    {preview.totals.skip} skip
                  </span>
                </div>
              </div>

              <div className="divide-y divide-[#2c2f33]/8 rounded-lg border border-[#2c2f33]/10 bg-[#fbf9f4]">
                {CATEGORY_META.filter((c) => categories[c.key]).map((c) => {
                  const d = preview.byCategory[c.key];
                  const active = d.add > 0 || d.update > 0 || d.remove > 0 || d.skip > 0;
                  if (!active) return null;
                  const sampleText =
                    d.samplesAdd.length > 0
                      ? d.samplesAdd.join(', ')
                      : d.samplesUpdate.length > 0
                      ? d.samplesUpdate.join(', ')
                      : d.samplesRemove.join(', ');
                  return (
                    <div
                      key={c.key}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-[#272a2e]">{c.label}</span>
                        {sampleText && (
                          <span className="ml-2 truncate text-[#6c7074]">e.g. {sampleText}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 font-mono-num shrink-0">
                        {d.add > 0 && <span className="text-[#2d5d39]">+{d.add}</span>}
                        {d.update > 0 && <span className="text-[#6b5229]">~{d.update}</span>}
                        {d.remove > 0 && <span className="text-[#8d372c]">-{d.remove}</span>}
                        {d.skip > 0 && <span className="text-[#7b7f82]">{d.skip} skip</span>}
                      </div>
                    </div>
                  );
                })}
                {totalChanges === 0 && preview.totals.skip === 0 && (
                  <div className="px-3 py-2 text-[11px] text-[#6c7074]">
                    Nothing matches the selected source, area, and categories.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#2c2f33]/12 bg-[#f0ece3]/80 px-5 py-3">
          <div className="text-[11px] text-[#5f6367]">
            {sourceAge ? (
              <>
                From <strong>{sourceLabel}</strong> → <strong>{targetAge.name}</strong>
              </>
            ) : (
              'Select a source stage or upload a JSON file'
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#2c2f33]/16 px-3.5 py-1.5 text-xs font-medium text-[#5f6367] hover:bg-[#e7e2d7] hover:text-[#2c2f33]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!sourceAge || totalChanges === 0}
              onClick={() => {
                if (!sourceAge) return;
                onApplyMerge({ sourceAge, sourceLabel, options, sourceExtras });
                onClose();
              }}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold text-[#fbf9f4] transition-colors disabled:opacity-40 ${
                mode === 'replace_area'
                  ? 'bg-[#a8493c] hover:bg-[#913d32]'
                  : 'bg-[#2c2f33] hover:bg-[#3e4248]'
              }`}
            >
              {mode === 'replace_area' ? (
                <RefreshCw className="h-3.5 w-3.5" />
              ) : (
                <GitMerge className="h-3.5 w-3.5 text-[#e2c288]" />
              )}
              {mode === 'replace_area' ? 'Apply Replace' : 'Apply Merge'}
              {totalChanges > 0 && <span className="font-mono-num">({totalChanges})</span>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
