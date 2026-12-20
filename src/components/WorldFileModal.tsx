import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  FolderPlus,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[84vh] w-full max-w-2xl flex-col border border-[#c99f57]/40 bg-[#1b1815] text-[#ebe3d5] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#c99f57]/20 px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#f3ead9]">
              Worlds, Projects & Files
            </h2>
            <p className="text-xs text-[#a69a87]">
              Nested architecture: Separate World Projects → Ages → Turns (stored in IndexedDB)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#a69a87] hover:text-[#ebe3d5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="flex border-b border-[#c99f57]/18 bg-[#151210] px-5">
          <button
            type="button"
            onClick={() => setModalTab('worlds')}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium ${
              modalTab === 'worlds'
                ? 'border-[#c99f57] text-[#f3ead9]'
                : 'border-transparent text-[#9b8e7a]'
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
                ? 'border-[#c99f57] text-[#f3ead9]'
                : 'border-transparent text-[#9b8e7a]'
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
              <div className="border border-[#c99f57]/20 bg-[#141210] p-3.5 space-y-3">
                <div className="text-xs font-semibold text-[#f3ead9]">Active World Project</div>
                <div className="flex gap-2">
                  <input
                    value={currentWorldTitle}
                    onChange={(e) => onRenameProject(e.target.value)}
                    className="flex-1 border border-[#c99f57]/25 bg-[#1b1815] px-3 py-1.5 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => imgRef.current?.click()}
                    className="flex items-center gap-1.5 border border-[#c99f57]/35 px-3 py-1.5 text-xs text-[#ddb874] hover:bg-[#24201b] whitespace-nowrap"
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
                  <div className="flex items-center justify-between text-[11px] text-[#a69a87]">
                    <span>Using custom/blank world canvas backdrop</span>
                    <button
                      type="button"
                      onClick={() => onUpdateBaseMapImage(null)}
                      className="text-[#c99f57] hover:underline"
                    >
                      Clear custom image
                    </button>
                  </div>
                )}
              </div>

              {/* Saved World Projects List */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#f3ead9]">Your Saved Worlds</div>
                <div className="divide-y divide-[#c99f57]/12 border border-[#c99f57]/18 bg-[#141210]">
                  {projects.map((p) => {
                    const isCurrent = p.id === currentWorldId;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                          isCurrent ? 'bg-[#24201b]' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-medium text-[#f3ead9]">
                            <span className="truncate">{p.title}</span>
                            {isCurrent && (
                              <span className="text-[10px] font-semibold text-[#c99f57]">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#8d806c]">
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
                              className="flex items-center gap-1 border border-[#c99f57]/35 px-2.5 py-1 text-[11px] text-[#ddb874] hover:bg-[#2a241d]"
                            >
                              <Check className="h-3 w-3" />
                              Open
                            </button>
                          )}
                          {projects.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteProject(p.id)}
                              className="p-1 text-[#8d806c] hover:text-[#e59287]"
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
              <div className="border-t border-[#c99f57]/18 pt-4 space-y-3">
                <div className="text-xs font-semibold text-[#f3ead9]">Create New World Project</div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="World title (e.g. Northern Reach)"
                    className="col-span-2 border border-[#c99f57]/25 bg-[#141210] px-3 py-1.5 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
                  />
                  <input
                    type="number"
                    value={newYear}
                    onChange={(e) => setNewYear(Number(e.target.value))}
                    placeholder="Start Year"
                    className="border border-[#c99f57]/25 bg-[#141210] px-2.5 py-1.5 text-xs font-mono-num text-[#ebe3d5]"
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
                          ? 'border-[#c99f57] bg-[#24201b] text-[#f0d399]'
                          : 'border-[#c99f57]/18 bg-[#141210] text-[#9b8e7a]'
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
                  className="flex items-center gap-1.5 bg-[#c99f57] px-4 py-2 text-xs font-semibold text-[#141210] hover:bg-[#ddb874]"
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
                  <span className="text-xs font-semibold text-[#f3ead9]">
                    Portable JSON World File
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#a69a87]">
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
                    className="flex items-center justify-center gap-2 bg-[#c99f57] px-4 py-2.5 text-xs font-semibold text-[#141210] hover:bg-[#ddb874]"
                  >
                    <Download className="h-4 w-4" />
                    Export World JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex items-center justify-center gap-2 border border-[#c99f57]/35 bg-[#141210] px-4 py-2.5 text-xs font-medium text-[#ebe3d5] hover:bg-[#24201b]"
                  >
                    <Upload className="h-4 w-4 text-[#c99f57]" />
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
                {importError && <p className="text-xs text-[#e59287]">{importError}</p>}
              </div>

              {/* Snapshots */}
              <div className="border-t border-[#c99f57]/18 pt-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#f3ead9]">
                    Full World Snapshots ({snapshots.length})
                  </span>
                  <span className="text-[11px] text-[#8d806c]">Active: {turnLabel}</span>
                </div>

                <div className="flex gap-2">
                  <input
                    value={snapName}
                    onChange={(e) => setSnapName(e.target.value)}
                    placeholder="Snapshot name (e.g. Pre-Offensive Backup)"
                    className="flex-1 border border-[#c99f57]/25 bg-[#141210] px-3 py-1.5 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onSaveSnapshot(snapName);
                      setSnapName('');
                    }}
                    className="flex items-center gap-1.5 border border-[#c99f57]/45 bg-[#24201b] px-3 py-1.5 text-xs font-medium text-[#ddb874] hover:bg-[#2c2720] whitespace-nowrap shrink-0"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Capture
                  </button>
                </div>

                {snapshots.length > 0 && (
                  <div className="divide-y divide-[#c99f57]/12 border border-[#c99f57]/18 bg-[#141210]">
                    {snapshots.map((sn) => (
                      <div key={sn.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#ebe3d5] truncate">
                            {sn.name}
                          </div>
                          <div className="text-[11px] text-[#8d806c]">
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
                            className="flex items-center gap-1 border border-[#c99f57]/35 px-2.5 py-1 text-[11px] text-[#ddb874] hover:bg-[#2a241d]"
                          >
                            <History className="h-3 w-3" />
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSnapshot(sn.id)}
                            className="p-1 text-[#8d806c] hover:text-[#e59287]"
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
              <div className="border-t border-[#c99f57]/18 pt-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-[#ebe3d5]">
                    Reset Active World to Thrace Y124 Baseline
                  </div>
                  <p className="text-[11px] text-[#8d806c]">
                    Restores the starting Thrace datasets (undoable with Ctrl+Z).
                  </p>
                </div>
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="flex items-center gap-1.5 border border-[#a83e32]/50 px-3 py-1.5 text-xs text-[#e59287] hover:bg-[#a83e32]/20"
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
