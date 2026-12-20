import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { SEASONS } from '../../data/seedWorld';
import type { AgeCarryMode } from '../../hooks/useWorldStore';
import type { AgeEra } from '../../types/world';

interface CreateAgeModalProps {
  open: boolean;
  ages: AgeEra[];
  activeAgeId: string;
  onClose: () => void;
  onCreate: (opts: {
    name: string;
    year: number;
    season: string;
    summary: string;
    sourceAgeId: string;
    carryMode: AgeCarryMode;
  }) => void;
}

export const CreateAgeModal: React.FC<CreateAgeModalProps> = ({
  open,
  ages,
  activeAgeId,
  onClose,
  onCreate,
}) => {
  const active = ages.find((a) => a.id === activeAgeId) || ages[0];
  const [name, setName] = useState('');
  const [year, setYear] = useState((active?.meta.year || 124) + 40);
  const [season, setSeason] = useState(active?.meta.season || 'spring');
  const [summary, setSummary] = useState('');
  const [sourceAgeId, setSourceAgeId] = useState(activeAgeId);
  const [carryMode, setCarryMode] = useState<AgeCarryMode>('persistent');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate({
      name: name.trim() || `Year ${year} — New Era`,
      year: Number(year) || 124,
      season,
      summary,
      sourceAgeId,
      carryMode,
    });
    setName('');
    setSummary('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg border border-[#c99f57]/40 bg-[#1b1815] text-[#ebe3d5] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#c99f57]/20 px-5 py-3.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#f3ead9]">
              Create New Age / Era Pane
            </h2>
            <p className="text-xs text-[#a69a87]">
              Each Age keeps its own independent units, borders, industry, and powers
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

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-[#a69a87] mb-1">
                Age / Era Name
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Year 84 — Early Compact, or Year 164 — Aftermath"
                className="w-full border border-[#c99f57]/25 bg-[#141210] px-3 py-2 text-xs text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
                autoFocus
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#a69a87] mb-1">Year</label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-full border border-[#c99f57]/25 bg-[#141210] px-3 py-2 text-xs font-mono-num text-[#ebe3d5] focus:border-[#c99f57] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#a69a87] mb-1">Season</label>
              <select
                value={season}
                onChange={(e) => setSeason(e.target.value)}
                className="w-full border border-[#c99f57]/25 bg-[#141210] px-2.5 py-2 text-xs text-[#ebe3d5]"
              >
                {SEASONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#a69a87] mb-1">
                Derive From Age
              </label>
              <select
                value={sourceAgeId}
                onChange={(e) => setSourceAgeId(e.target.value)}
                className="w-full border border-[#c99f57]/25 bg-[#141210] px-2.5 py-2 text-xs text-[#ebe3d5]"
              >
                {ages.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (Y{a.meta.year})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#a69a87] mb-2">
              What should carry over into this Age?
            </label>
            <div className="space-y-2">
              {(
                [
                  {
                    id: 'persistent' as AgeCarryMode,
                    title: 'Persistent Landmarks & Infrastructure (Recommended)',
                    desc: 'Carries settlements, forts, oilfields, rail, and anything marked "Persists across Ages". Military units, fronts, and short-term fleets start clean.',
                  },
                  {
                    id: 'full' as AgeCarryMode,
                    title: 'Clone Full Source Age',
                    desc: 'Copies every unit, front, node, and zone so you can advance a campaign season by season or branch alternate outcomes.',
                  },
                  {
                    id: 'blank' as AgeCarryMode,
                    title: 'Clean Geographic Canvas',
                    desc: 'Keeps base settlements only. Build a completely distinct century from scratch, pulling individual items from other Ages later.',
                  },
                ]
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-start gap-2.5 border p-3 transition-colors ${
                    carryMode === opt.id
                      ? 'border-[#c99f57] bg-[#24201b]'
                      : 'border-[#c99f57]/18 bg-[#141210] hover:border-[#c99f57]/35'
                  }`}
                >
                  <input
                    type="radio"
                    name="carryMode"
                    checked={carryMode === opt.id}
                    onChange={() => setCarryMode(opt.id)}
                    className="mt-0.5 accent-[#c99f57]"
                  />
                  <div>
                    <div className="text-xs font-medium text-[#f3ead9]">{opt.title}</div>
                    <p className="mt-0.5 text-[11px] text-[#9b8e7a] leading-relaxed">{opt.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#a69a87] mb-1">
              Era Summary (optional)
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="What defines the geopolitical state of this era?"
              className="w-full border border-[#c99f57]/20 bg-[#141210] px-3 py-1.5 text-xs text-[#ebe3d5]"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#c99f57]/20 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="border border-[#c99f57]/25 px-3.5 py-1.5 text-xs text-[#cfc3b0] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex items-center gap-1.5 bg-[#c99f57] px-4 py-1.5 text-xs font-semibold text-[#141210] hover:bg-[#ddb874]"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Age Tab
          </button>
        </div>
      </form>
    </div>
  );
};
