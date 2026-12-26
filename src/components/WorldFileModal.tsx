import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderPlus,
  GitMerge,
  Globe,
  History,
  ImagePlus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { WorldProjectSummary, WorldSnapshot } from '../types/world';

interface WorldFileModalProps {
  open: boolean;
  onClose: () => void;
  currentWorldId: string;
  currentWorldTitle: string;
  currentPreset: 'thrace_med' | 'blank_canvas';
  projects: WorldProjectSummary[];
  turnLabel: string;
  snapshots: WorldSnapshot[];
  onSwitchProject: (id: string) => void;
  onCreateProject: (opts: {
    title: string;
    description?: string;
    template: 'thrace_copy' | 'blank_med' | 'blank_custom';
    startYear?: number;
    customImageUrl?: string | null;
  }) => void;
  onRenameProject: (title: string) => void;
  onDeleteProject: (id: string) => void;
  onUpdateBaseMapImage: (url: string | null) => void;
  onSaveSnapshot: (name: string) => void;
  onRestoreSnapshot: (id: string) => void;
  onDeleteSnapshot: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (text: string, asNewProject?: boolean) => { ok: boolean; error?: string };
  onOpenMerge?: () => void;
  onResetBaseline: () => void;
}

export const WorldFileModal: React.FC<WorldFileModalProps> = ({
  open,
  onClose,
  currentWorldId,
  currentWorldTitle,
  currentPreset,
  projects,
  turnLabel,
  snapshots,
  onSwitchProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onUpdateBaseMapImage,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onExportJson,
  onImportJson,
  onOpenMerge,
  onResetBaseline,
}) => {
  const [modalTab, setModalTab] = useState<'worlds' | 'files'>('worlds');
  const [newTitle, setNewTitle] = useState('');
  const [newYear, setNewYear] = useState(100);
  const [newTemplate, setNewTemplate] = useState<'thrace_copy' | 'blank_med' | 'blank_custom'>(
    'blank_custom'
  );
  const [snapName, setSnapName] = useState('');
  const [importAsNew, setImportAsNew] = useState(true);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = onImportJson(String(reader.result || ''), importAsNew);
      if (!res.ok) {
        setImportError(res.error || 'Import failed.');
      } else {
        setImportError(null);
        onClose();
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onUpdateBaseMapImage(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#23262a]/28 backdrop-blur-xs p-4">
      <div className="glass-panel flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl text-[#2c2f33]">
        <div className="flex items-center justify-between border-b border-[#2c2f33]/12 px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#272a2e]">
              Worlds, Projects & Files
            </h2>
            <p className="text-xs text-[#5f6367]">
              Nested architecture: Separate World Projects → Ages → Turns (stored in IndexedDB)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#5f6367] hover:text-[#2c2f33]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="flex border-b border-[#2c2f33]/10 bg-[#ece8df]/70 px-5">
          <button
            type="button"
            onClick={() => setModalTab('worlds')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              modalTab === 'worlds'
                ? 'border-[#8c7042] text-[#272a2e]'
                : 'border-transparent text-[#6c7074]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            World Projects ({projects.length})
          </button>
          <button
            type="button"
            onClick={() => setModalTab('files')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              modalTab === 'files'
                ? 'border-[#8c7042] text-[#272a2e]'
                : 'border-transparent text-[#6c7074]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            JSON Files & Snapshots ({snapshots.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {modalTab === 'worlds' ? (
            <>
              {/* Current Project Settings */}
              <div className="border border-[#2c2f33]/12 bg-[#fbf9f4] p-3.5 space-y-3">
                <div className="text-xs font-semibold text-[#272a2e]">Active World Project</div>
                <div className="flex gap-2">
                  <input
                    value={currentWorldTitle}
                    onChange={(e) => onRenameProject(e.target.value)}
                    className="flex-1 border border-[#2c2f33]/14 bg-[#f4f1ea] px-3 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => imgRef.current?.click()}
                    className="flex items-center gap-1.5 border border-[#2c2f33]/16 px-3 py-1.5 text-xs text-[#7b6137] hover:bg-[#ebe7dd] whitespace-nowrap"
                    title="Upload a custom high-res map image backdrop for this world"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    Custom Map Image
                  </button>
                  <input
                    ref={imgRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                  />
                </div>
                {currentPreset === 'blank_canvas' && (
                  <div className="flex items-center justify-between text-[11px] text-[#5f6367]">
                    <span>Using custom/blank world canvas backdrop</span>
                    <button
                      type="button"
                      onClick={() => onUpdateBaseMapImage(null)}
                      className="text-[#8c7042] hover:underline"
                    >
                      Clear custom image
                    </button>
                  </div>
                )}
              </div>

              {/* Saved World Projects List */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#272a2e]">Your Saved Worlds</div>
                <div className="divide-y divide-[#2c2f33]/8 border border-[#2c2f33]/10 bg-[#fbf9f4]">
                  {projects.map((p) => {
                    const isCurrent = p.id === currentWorldId;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                          isCurrent ? 'bg-[#ebe7dd]' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-medium text-[#272a2e]">
                            <span className="truncate">{p.title}</span>
                            {isCurrent && (
                              <span className="text-[10px] font-semibold text-[#8c7042]">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#6c7074]">
                            {p.ageCount} {p.ageCount === 1 ? 'Age' : 'Ages'} ·{' '}
                            {p.preset === 'thrace_med' ? 'Mediterranean Vector' : 'Custom Canvas'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isCurrent && (
                            <button
                              type="button"
                              onClick={() => {
                                onSwitchProject(p.id);
                                onClose();
                              }}
                              className="flex items-center gap-1 border border-[#2c2f33]/16 px-2.5 py-1 text-[11px] text-[#7b6137] hover:bg-[#e5e0d4]"
                            >
                              <Check className="h-3 w-3" />
                              Open
                            </button>
                          )}
                          {projects.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteProject(p.id)}
                              className="p-1 text-[#6c7074] hover:text-[#9c493e]"
                              title="Delete world project"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Create Brand New Separate World Project */}
              <div className="border-t border-[#2c2f33]/10 pt-4 space-y-3">
                <div className="text-xs font-semibold text-[#272a2e]">Create New World Project</div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="World title (e.g. Northern Reach)"
                    className="col-span-2 border border-[#2c2f33]/14 bg-[#fbf9f4] px-3 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
                  />
                  <input
                    type="number"
                    value={newYear}
                    onChange={(e) => setNewYear(Number(e.target.value))}
                    placeholder="Start Year"
                    className="border border-[#2c2f33]/14 bg-[#fbf9f4] px-2.5 py-1.5 text-xs font-mono-num text-[#2c2f33]"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'blank_custom', label: 'Blank Custom Canvas' },
                      { id: 'blank_med', label: 'Empty Med Geography' },
                      { id: 'thrace_copy', label: 'Clone Thrace Y124' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewTemplate(opt.id)}
                      className={`border px-2 py-2 text-[11px] font-medium transition-colors ${
                        newTemplate === opt.id
                          ? 'border-[#8c7042] bg-[#ebe7dd] text-[#7b6137]'
                          : 'border-[#2c2f33]/10 bg-[#fbf9f4] text-[#6c7074]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onCreateProject({
                      title: newTitle.trim() || `World Project ${projects.length + 1}`,
                      template: newTemplate,
                      startYear: newYear,
                    });
                    setNewTitle('');
                    onClose();
                  }}
                  className="flex items-center gap-1.5 bg-[#2c2f33] px-4 py-2 text-xs font-semibold text-[#fbf9f4] hover:bg-[#3c4045]"
                >
                  <FolderPlus className="h-4 w-4" />
                  Create Separate World
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Portable JSON World Files */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#272a2e]">
                    Portable JSON World File
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#5f6367]">
                    <input
                      type="checkbox"
                      checked={importAsNew}
                      onChange={(e) => setImportAsNew(e.target.checked)}
                      className="accent-[#c99f57]"
                    />
                    Import as new World Project
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={onExportJson}
                    className="flex items-center justify-center gap-2 bg-[#2c2f33] px-4 py-2.5 text-xs font-semibold text-[#fbf9f4] hover:bg-[#3c4045]"
                  >
                    <Download className="h-4 w-4" />
                    Export World JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex items-center justify-center gap-2 border border-[#2c2f33]/16 bg-[#fbf9f4] px-4 py-2.5 text-xs font-medium text-[#2c2f33] hover:bg-[#ebe7dd]"
                  >
                    <Upload className="h-4 w-4 text-[#8c7042]" />
                    Import World JSON
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
                {importError && <p className="text-xs text-[#9c493e]">{importError}</p>}
                {onOpenMerge && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMerge();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#8c7042]/35 bg-[#8c7042]/10 px-4 py-2 text-xs font-medium text-[#6c5124] hover:bg-[#8c7042]/18 transition-colors"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    Selective Merge from Stage or JSON File (whole stage or marked area)…
                  </button>
                )}
              </div>

              {/* Snapshots */}
              <div className="border-t border-[#2c2f33]/10 pt-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#272a2e]">
                    Full World Snapshots ({snapshots.length})
                  </span>
                  <span className="text-[11px] text-[#6c7074]">Active: {turnLabel}</span>
                </div>

                <div className="flex gap-2">
                  <input
                    value={snapName}
                    onChange={(e) => setSnapName(e.target.value)}
                    placeholder="Snapshot name (e.g. Pre-Offensive Backup)"
                    className="flex-1 border border-[#2c2f33]/14 bg-[#fbf9f4] px-3 py-1.5 text-xs text-[#2c2f33] focus:border-[#8c7042] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onSaveSnapshot(snapName);
                      setSnapName('');
                    }}
                    className="flex items-center gap-1.5 border border-[#2c2f33]/18 bg-[#ebe7dd] px-3 py-1.5 text-xs font-medium text-[#7b6137] hover:bg-[#e5e0d4] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Capture
                  </button>
                </div>

                {snapshots.length > 0 && (
                  <div className="divide-y divide-[#2c2f33]/8 border border-[#2c2f33]/10 bg-[#fbf9f4]">
                    {snapshots.map((sn) => (
                      <div key={sn.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#2c2f33] truncate">
                            {sn.name}
                          </div>
                          <div className="text-[11px] text-[#6c7074]">
                            {sn.turnLabel} · {new Date(sn.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onRestoreSnapshot(sn.id);
                              onClose();
                            }}
                            className="flex items-center gap-1 border border-[#2c2f33]/16 px-2.5 py-1 text-[11px] text-[#7b6137] hover:bg-[#e5e0d4]"
                          >
                            <History className="h-3 w-3" />
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSnapshot(sn.id)}
                            className="p-1 text-[#6c7074] hover:text-[#9c493e]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Reset Baseline */}
              <div className="border-t border-[#2c2f33]/10 pt-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-[#2c2f33]">
                    Reset Active World to Thrace Y124 Baseline
                  </div>
                  <p className="text-[11px] text-[#6c7074]">
                    Restores the starting Thrace datasets (undoable with Ctrl+Z).
                  </p>
                </div>
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="flex items-center gap-1.5 border border-[#a83e32]/50 px-3 py-1.5 text-xs text-[#9c493e] hover:bg-[#a83e32]/20"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onResetBaseline();
                      setConfirmReset(false);
                      onClose();
                    }}
                    className="bg-[#a83e32] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Confirm Reset
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
