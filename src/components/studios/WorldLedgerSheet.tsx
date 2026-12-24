import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Crosshair,
  Download,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  FACTION_COLORS,
  FACTION_LABELS,
  POWER_TECHS,
  REVIEW_STATUS_META,
  UNIT_TYPE_LABELS,
} from '../../data/seedWorld';
import type {
  AgeEra,
  FactionId,
  LineCategory,
  MapLine,
  MapNode,
  MilitaryUnit,
  NodeCategory,
  PowerEntry,
  RegionEntry,
  ReviewStatus,
  SelectionTarget,
  UnitType,
} from '../../types/world';
import { makeId } from '../../utils/geo';

export type LedgerSheetId = 'units' | 'regions' | 'powers' | 'nodes' | 'lines';

interface WorldLedgerSheetProps {
  age: AgeEra;
  initialSheet?: LedgerSheetId;
  onBatchUpdateAge: (updater: (age: AgeEra) => AgeEra, summary?: string) => void;
  onUpdateUnit: (id: string, patch: Partial<MilitaryUnit>) => void;
  onUpdateRegion: (id: string, patch: Partial<RegionEntry>) => void;
  onUpdatePower: (id: string, patch: Partial<PowerEntry>) => void;
  onUpdateNode: (id: string, patch: Partial<MapNode>) => void;
  onUpdateLine: (id: string, patch: Partial<MapLine>) => void;
  onFocusOnMap: (lon: number, lat: number, zoom: number, select?: SelectionTarget) => void;
}

const SHEETS: { id: LedgerSheetId; label: string }[] = [
  { id: 'units', label: 'Units' },
  { id: 'regions', label: 'Regions' },
  { id: 'powers', label: 'Powers' },
  { id: 'nodes', label: 'Sites & Cities' },
  { id: 'lines', label: 'Trade & Lines' },
];

const REVIEW_STATUSES: ReviewStatus[] = ['canon', 'unsure', 'out_of_place', 'rework'];

const NUMERIC_FIELDS_BY_SHEET: Record<LedgerSheetId, { key: string; label: string }[]> = {
  units: [{ key: 'rangeKm', label: 'Range (km)' }],
  regions: [
    { key: 'pop', label: 'Pop (M)' },
    { key: 'forces', label: 'Forces (k)' },
    { key: 'econ', label: 'Econ (0–10)' },
  ],
  powers: [
    { key: 'pop', label: 'Pop (M)' },
    { key: 'out', label: 'Output Index' },
    { key: 'steel', label: 'Steel (Mt)' },
    { key: 'oil', label: 'Oil (kbbl/d)' },
    { key: 'yards', label: 'Yards' },
    { key: 'planes', label: 'Planes/yr' },
    { key: 'tanks', label: 'Tanks/yr' },
  ],
  nodes: [
    { key: 'basePop', label: 'Base Pop' },
    { key: 'baseOutput', label: 'Base Output' },
    { key: 'tier', label: 'Tier (0–3)' },
    { key: 'radiusKm', label: 'Radius (km)' },
  ],
  lines: [],
};

// RFC-4180 CSV helpers
function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
}

function toNum(v: string | number | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function applyNumericOp(cur: number, op: 'set' | 'mul' | 'add', val: number): number {
  const raw = op === 'set' ? val : op === 'mul' ? cur * val : cur + val;
  return Math.round(raw * 100) / 100;
}

const cellInputCls =
  'w-full rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-[#24272b] hover:border-[#2c2f33]/14 dark:hover:border-slate-300/25 focus:border-[#8c7042] focus:bg-[#fbf9f4]/90 dark:focus:bg-[#222c3a] focus:outline-none transition-colors';

const cellNumCls = `${cellInputCls} font-mono-num text-right`;

const cellSelectCls =
  'w-full rounded-lg border border-transparent bg-transparent px-1 py-1 text-xs text-[#24272b] hover:border-[#2c2f33]/14 dark:hover:border-slate-300/25 focus:border-[#8c7042] focus:bg-[#fbf9f4]/90 dark:focus:bg-[#222c3a] focus:outline-none cursor-pointer';

export const WorldLedgerSheet: React.FC<WorldLedgerSheetProps> = ({
  age,
  initialSheet = 'units',
  onBatchUpdateAge,
  onUpdateUnit,
  onUpdateRegion,
  onUpdatePower,
  onUpdateNode,
  onUpdateLine,
  onFocusOnMap,
}) => {
  const [sheet, setSheet] = useState<LedgerSheetId>(initialSheet);
  const [query, setQuery] = useState('');
  const [factionFilter, setFactionFilter] = useState<string>('all');
  const [subCategoryFilter, setSubCategoryFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Mass-Update Toolbar state
  const [bulkFaction, setBulkFaction] = useState<FactionId>('compact');
  const [bulkStatus, setBulkStatus] = useState<ReviewStatus>('canon');
  const [bulkNumField, setBulkNumField] = useState<string>('forces');
  const [bulkNumOp, setBulkNumOp] = useState<'set' | 'mul' | 'add'>('mul');
  const [bulkNumVal, setBulkNumVal] = useState<string>('1.1');
  const [bulkUnitEchelon, setBulkUnitEchelon] = useState<string>('');
  const [bulkTextValue, setBulkTextValue] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const switchSheet = (next: LedgerSheetId) => {
    setSheet(next);
    setSelectedIds(new Set());
    setSubCategoryFilter('all');
    setSortKey('');
    const numOpts = NUMERIC_FIELDS_BY_SHEET[next];
    if (numOpts.length > 0) setBulkNumField(numOpts[0].key);
  };

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Filtered + Sorted Rows per Sheet
  const filteredUnits = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = age.units.filter((u) => {
      if (factionFilter !== 'all' && u.side !== factionFilter) return false;
      if (subCategoryFilter !== 'all' && u.type !== subCategoryFilter) return false;
      if (!q) return true;
      return (
        u.label.toLowerCase().includes(q) ||
        u.echelon.toLowerCase().includes(q) ||
        (u.strength || '').toLowerCase().includes(q) ||
        (u.notes || '').toLowerCase().includes(q)
      );
    });
    if (!sortKey) return list;
    return [...list].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[sortKey] ?? '';
      const bv = (b as unknown as Record<string, unknown>)[sortKey] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [age.units, query, factionFilter, subCategoryFilter, sortKey, sortDir]);

  const filteredRegions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = age.regions.filter((r) => {
      if (factionFilter !== 'all' && r.side !== factionFilter) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.note.toLowerCase().includes(q);
    });
    if (!sortKey) return list;
    return [...list].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[sortKey] ?? '';
      const bv = (b as unknown as Record<string, unknown>)[sortKey] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [age.regions, query, factionFilter, sortKey, sortDir]);

  const filteredPowers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = age.powers.filter((p) => {
      if (factionFilter !== 'all' && p.side !== factionFilter) return false;
      if (!q) return true;
      return (
        p.n.toLowerCase().includes(q) ||
        p.hulls.toLowerCase().includes(q) ||
        p.note.toLowerCase().includes(q)
      );
    });
    if (!sortKey) return list;
    return [...list].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[sortKey] ?? '';
      const bv = (b as unknown as Record<string, unknown>)[sortKey] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [age.powers, query, factionFilter, sortKey, sortDir]);

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = age.nodes.filter((n) => {
      if (factionFilter !== 'all' && (n.faction || 'other') !== factionFilter) return false;
      if (subCategoryFilter !== 'all' && n.category !== subCategoryFilter) return false;
      if (!q) return true;
      return (
        n.name.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q) ||
        (n.notes || '').toLowerCase().includes(q)
      );
    });
    if (!sortKey) return list;
    return [...list].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[sortKey] ?? '';
      const bv = (b as unknown as Record<string, unknown>)[sortKey] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [age.nodes, query, factionFilter, subCategoryFilter, sortKey, sortDir]);

  const filteredLines = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = age.lines.filter((l) => {
      if (factionFilter !== 'all' && (l.side || 'other') !== factionFilter) return false;
      if (subCategoryFilter !== 'all' && l.category !== subCategoryFilter) return false;
      if (!q) return true;
      return (
        l.label.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        (l.cadence || '').toLowerCase().includes(q)
      );
    });
    if (!sortKey) return list;
    return [...list].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[sortKey] ?? '';
      const bv = (b as unknown as Record<string, unknown>)[sortKey] ?? '';
      const cmp = String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [age.lines, query, factionFilter, subCategoryFilter, sortKey, sortDir]);

  const visibleRowIds = useMemo(() => {
    if (sheet === 'units') return filteredUnits.map((r) => r.id);
    if (sheet === 'regions') return filteredRegions.map((r) => r.id);
    if (sheet === 'powers') return filteredPowers.map((r) => r.id);
    if (sheet === 'nodes') return filteredNodes.map((r) => r.id);
    return filteredLines.map((r) => r.id);
  }, [sheet, filteredUnits, filteredRegions, filteredPowers, filteredNodes, filteredLines]);

  const allVisibleSelected =
    visibleRowIds.length > 0 && visibleRowIds.every((id) => selectedIds.has(id));

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleRowIds));
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // --- Atomic Mass-Update Handlers ---
  const applyBulkFaction = () => {
    if (selectedIds.size === 0) return;
    const ids = new Set(selectedIds);
    onBatchUpdateAge((a) => {
      if (sheet === 'units') {
        return { ...a, units: a.units.map((u) => (ids.has(u.id) ? { ...u, side: bulkFaction } : u)) };
      }
      if (sheet === 'regions') {
        return { ...a, regions: a.regions.map((r) => (ids.has(r.id) ? { ...r, side: bulkFaction } : r)) };
      }
      if (sheet === 'powers') {
        return { ...a, powers: a.powers.map((p) => (ids.has(p.id) ? { ...p, side: bulkFaction } : p)) };
      }
      if (sheet === 'nodes') {
        return { ...a, nodes: a.nodes.map((n) => (ids.has(n.id) ? { ...n, faction: bulkFaction } : n)) };
      }
      return { ...a, lines: a.lines.map((l) => (ids.has(l.id) ? { ...l, side: bulkFaction } : l)) };
    }, `Assigned ${ids.size} rows to ${FACTION_LABELS[bulkFaction] || bulkFaction}`);
  };

  const applyBulkStatus = () => {
    if (selectedIds.size === 0) return;
    const ids = new Set(selectedIds);
    onBatchUpdateAge((a) => {
      if (sheet === 'units') {
        return {
          ...a,
          units: a.units.map((u) => (ids.has(u.id) ? { ...u, reviewStatus: bulkStatus } : u)),
        };
      }
      if (sheet === 'nodes') {
        return {
          ...a,
          nodes: a.nodes.map((n) => (ids.has(n.id) ? { ...n, reviewStatus: bulkStatus } : n)),
        };
      }
      if (sheet === 'lines') {
        return {
          ...a,
          lines: a.lines.map((l) => (ids.has(l.id) ? { ...l, reviewStatus: bulkStatus } : l)),
        };
      }
      return a;
    }, `Set status of ${ids.size} rows to ${REVIEW_STATUS_META[bulkStatus].short}`);
  };

  const applyBulkNumeric = () => {
    if (selectedIds.size === 0) return;
    const num = Number(bulkNumVal);
    if (!Number.isFinite(num)) return;
    const ids = new Set(selectedIds);
    const field = bulkNumField;
    const op = bulkNumOp;

    onBatchUpdateAge((a) => {
      if (sheet === 'units' && field === 'rangeKm') {
        return {
          ...a,
          units: a.units.map((u) =>
            ids.has(u.id)
              ? { ...u, rangeKm: Math.max(0, Math.round(applyNumericOp(u.rangeKm || 0, op, num))) }
              : u
          ),
        };
      }
      if (sheet === 'regions') {
        return {
          ...a,
          regions: a.regions.map((r) => {
            if (!ids.has(r.id)) return r;
            const cur = Number((r as unknown as Record<string, unknown>)[field]) || 0;
            let nextVal = applyNumericOp(cur, op, num);
            if (field === 'econ') nextVal = Math.max(0, Math.min(10, Math.round(nextVal)));
            else if (field === 'forces') nextVal = Math.max(0, Math.round(nextVal));
            else nextVal = Math.max(0, nextVal);
            return { ...r, [field]: nextVal };
          }),
        };
      }
      if (sheet === 'powers') {
        return {
          ...a,
          powers: a.powers.map((p) => {
            if (!ids.has(p.id)) return p;
            const cur = Number((p as unknown as Record<string, unknown>)[field]) || 0;
            const nextVal = Math.max(0, applyNumericOp(cur, op, num));
            return {
              ...p,
              [field]:
                field === 'yards' || field === 'planes' || field === 'tanks' || field === 'out'
                  ? Math.round(nextVal)
                  : nextVal,
            };
          }),
        };
      }
      if (sheet === 'nodes') {
        return {
          ...a,
          nodes: a.nodes.map((n) => {
            if (!ids.has(n.id)) return n;
            const cur = Number((n as unknown as Record<string, unknown>)[field]) || 0;
            let nextVal = Math.max(0, Math.round(applyNumericOp(cur, op, num)));
            if (field === 'tier') nextVal = Math.max(0, Math.min(3, nextVal));
            return { ...n, [field]: nextVal };
          }),
        };
      }
      return a;
    }, `Batch-updated ${field} across ${ids.size} rows`);
  };

  const applyBulkTextPatch = () => {
    if (selectedIds.size === 0) return;
    const ids = new Set(selectedIds);
    if (sheet === 'units' && (bulkUnitEchelon.trim() || bulkTextValue.trim())) {
      onBatchUpdateAge((a) => ({
        ...a,
        units: a.units.map((u) =>
          ids.has(u.id)
            ? {
                ...u,
                ...(bulkUnitEchelon.trim() ? { echelon: bulkUnitEchelon.trim() } : {}),
                ...(bulkTextValue.trim() ? { strength: bulkTextValue.trim() } : {}),
              }
            : u
        ),
      }), `Updated ${ids.size} unit counters`);
      setBulkUnitEchelon('');
      setBulkTextValue('');
    } else if (sheet === 'lines' && bulkTextValue.trim()) {
      onBatchUpdateAge((a) => ({
        ...a,
        lines: a.lines.map((l) =>
          ids.has(l.id) ? { ...l, cadence: bulkTextValue.trim() } : l
        ),
      }), `Updated cadence on ${ids.size} lines`);
      setBulkTextValue('');
    }
  };

  const applyBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const ids = new Set(selectedIds);
    onBatchUpdateAge((a) => {
      if (sheet === 'units') return { ...a, units: a.units.filter((u) => !ids.has(u.id)) };
      if (sheet === 'regions') return { ...a, regions: a.regions.filter((r) => !ids.has(r.id)) };
      if (sheet === 'powers') return { ...a, powers: a.powers.filter((p) => !ids.has(p.id)) };
      if (sheet === 'nodes') return { ...a, nodes: a.nodes.filter((n) => !ids.has(n.id)) };
      return { ...a, lines: a.lines.filter((l) => !ids.has(l.id)) };
    }, `Deleted ${ids.size} ${sheet} rows (Ctrl+Z to undo)`);
    setSelectedIds(new Set());
  };

  const handleQuickAddRow = () => {
    if (sheet === 'units') {
      const created: MilitaryUnit = {
        id: makeId('unit'),
        side: (factionFilter === 'all' ? 'compact' : factionFilter) as FactionId,
        type: 'inf',
        echelon: 'XX',
        label: 'New Division',
        lon: 20.0,
        lat: 41.0,
        strength: '12,000',
        rangeKm: 0,
        showRing: false,
        notes: '',
        isDraft: false,
        reviewStatus: 'canon',
      };
      onBatchUpdateAge((a) => ({ ...a, units: [created, ...a.units] }), 'Added new unit row');
    } else if (sheet === 'regions') {
      const created: RegionEntry = {
        id: makeId('reg'),
        name: 'New Region',
        side: (factionFilter === 'all' ? 'compact' : factionFilter) as FactionId,
        p: [20.0, 41.0],
        pop: 3.0,
        forces: 20,
        econ: 5,
        note: '',
      };
      onBatchUpdateAge((a) => ({ ...a, regions: [created, ...a.regions] }), 'Added new region row');
    } else if (sheet === 'powers') {
      const created: PowerEntry = {
        id: makeId('power'),
        n: 'NEW POWER',
        side: (factionFilter === 'all' ? 'other' : factionFilter) as FactionId,
        p: [18.0, 41.0],
        pop: 5.0,
        out: 15,
        steel: 1.0,
        oil: 10,
        yards: 1,
        planes: 40,
        tanks: 60,
        hulls: '20 coastal vessels',
        tech: { signals: 5, air: 5, naval: 5, armour: 5, engines: 5, chemistry: 5 },
        note: '',
      };
      onBatchUpdateAge((a) => ({ ...a, powers: [created, ...a.powers] }), 'Added new power row');
    } else if (sheet === 'nodes') {
      const created: MapNode = {
        id: makeId('place'),
        category: 'place',
        name: 'New Settlement',
        lon: 20.0,
        lat: 41.0,
        faction: (factionFilter === 'all' ? 'compact' : factionFilter) as FactionId,
        tier: 2,
        basePop: 85,
        pinned: true,
        persistent: true,
        notes: '',
        reviewStatus: 'canon',
      };
      onBatchUpdateAge((a) => ({ ...a, nodes: [created, ...a.nodes] }), 'Added new site row');
    }
  };

  // --- CSV Export ---
  const handleExportCsv = () => {
    let headers: string[] = [];
    let rows: unknown[][] = [];

    if (sheet === 'units') {
      headers = ['id', 'label', 'side', 'type', 'echelon', 'strength', 'rangeKm', 'lon', 'lat', 'reviewStatus', 'notes'];
      rows = filteredUnits.map((u) => [
        u.id, u.label, u.side, u.type, u.echelon, u.strength, u.rangeKm, u.lon, u.lat, u.reviewStatus || 'canon', u.notes,
      ]);
    } else if (sheet === 'regions') {
      headers = ['id', 'name', 'side', 'pop', 'forces', 'econ', 'lon', 'lat', 'note'];
      rows = filteredRegions.map((r) => [
        r.id, r.name, r.side, r.pop, r.forces, r.econ, r.p[0], r.p[1], r.note,
      ]);
    } else if (sheet === 'powers') {
      headers = [
        'id', 'n', 'side', 'pop', 'out', 'steel', 'oil', 'yards', 'planes', 'tanks', 'hulls',
        'tech_signals', 'tech_air', 'tech_naval', 'tech_armour', 'tech_engines', 'tech_chemistry', 'note',
      ];
      rows = filteredPowers.map((p) => [
        p.id, p.n, p.side, p.pop, p.out, p.steel, p.oil, p.yards, p.planes, p.tanks, p.hulls,
        p.tech.signals, p.tech.air, p.tech.naval, p.tech.armour, p.tech.engines, p.tech.chemistry, p.note,
      ]);
    } else if (sheet === 'nodes') {
      headers = ['id', 'name', 'category', 'faction', 'subtype', 'tier', 'basePop', 'baseOutput', 'lon', 'lat', 'reviewStatus', 'notes'];
      rows = filteredNodes.map((n) => [
        n.id, n.name, n.category, n.faction || '', n.subtype || '', n.tier ?? '', n.basePop ?? '', n.baseOutput ?? '', n.lon, n.lat, n.reviewStatus || 'canon', n.notes || '',
      ]);
    } else {
      headers = ['id', 'label', 'category', 'side', 'subtype', 'cadence', 'reviewStatus', 'notes'];
      rows = filteredLines.map((l) => [
        l.id, l.label, l.category, l.side || '', l.subtype || '', l.cadence || '', l.reviewStatus || 'canon', l.notes || '',
      ]);
    }

    const csv = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = age.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28);
    a.download = `${slug}-${sheet}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- CSV Import (updates matching ids & appends new rows) ---
  const handleImportCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const records = parseCsv(text);
    if (records.length === 0) return;

    onBatchUpdateAge((a) => {
      if (sheet === 'units') {
        const map = new Map(a.units.map((u) => [u.id, u]));
        for (const r of records) {
          const id = r.id || makeId('unit');
          const cur = map.get(id);
          map.set(id, {
            id,
            label: r.label || cur?.label || 'Imported Unit',
            side: ((r.side || cur?.side || 'compact') as FactionId),
            type: ((r.type || cur?.type || 'inf') as UnitType),
            echelon: r.echelon ?? cur?.echelon ?? 'XX',
            strength: r.strength ?? cur?.strength ?? '',
            rangeKm: toNum(r.rangeKm, cur?.rangeKm ?? 0),
            lon: toNum(r.lon, cur?.lon ?? 20),
            lat: toNum(r.lat, cur?.lat ?? 41),
            showRing: cur?.showRing ?? false,
            notes: r.notes ?? cur?.notes ?? '',
            isDraft: cur?.isDraft ?? false,
            reviewStatus: ((r.reviewStatus || cur?.reviewStatus || 'canon') as ReviewStatus),
            groupId: cur?.groupId,
          });
        }
        return { ...a, units: Array.from(map.values()) };
      }

      if (sheet === 'regions') {
        const map = new Map(a.regions.map((reg) => [reg.id, reg]));
        for (const r of records) {
          const id = r.id || makeId('reg');
          const cur = map.get(id);
          map.set(id, {
            id,
            name: r.name || cur?.name || 'Imported Region',
            side: ((r.side || cur?.side || 'compact') as FactionId),
            p: [toNum(r.lon, cur?.p[0] ?? 20), toNum(r.lat, cur?.p[1] ?? 41)],
            pop: toNum(r.pop, cur?.pop ?? 1),
            forces: toNum(r.forces, cur?.forces ?? 0),
            econ: toNum(r.econ, cur?.econ ?? 5),
            note: r.note ?? cur?.note ?? '',
          });
        }
        return { ...a, regions: Array.from(map.values()) };
      }

      if (sheet === 'powers') {
        const map = new Map(a.powers.map((pw) => [pw.id, pw]));
        for (const r of records) {
          const id = r.id || makeId('power');
          const cur = map.get(id);
          map.set(id, {
            id,
            n: r.n || cur?.n || 'IMPORTED POWER',
            side: ((r.side || cur?.side || 'other') as FactionId),
            p: cur?.p || [18, 41],
            pop: toNum(r.pop, cur?.pop ?? 5),
            out: toNum(r.out, cur?.out ?? 10),
            steel: toNum(r.steel, cur?.steel ?? 1),
            oil: toNum(r.oil, cur?.oil ?? 0),
            yards: toNum(r.yards, cur?.yards ?? 0),
            planes: toNum(r.planes, cur?.planes ?? 20),
            tanks: toNum(r.tanks, cur?.tanks ?? 20),
            hulls: r.hulls ?? cur?.hulls ?? '',
            tech: {
              signals: toNum(r.tech_signals, cur?.tech.signals ?? 5),
              air: toNum(r.tech_air, cur?.tech.air ?? 5),
              naval: toNum(r.tech_naval, cur?.tech.naval ?? 5),
              armour: toNum(r.tech_armour, cur?.tech.armour ?? 5),
              engines: toNum(r.tech_engines, cur?.tech.engines ?? 5),
              chemistry: toNum(r.tech_chemistry, cur?.tech.chemistry ?? 5),
            },
            note: r.note ?? cur?.note ?? '',
          });
        }
        return { ...a, powers: Array.from(map.values()) };
      }

      if (sheet === 'nodes') {
        const map = new Map(a.nodes.map((nd) => [nd.id, nd]));
        for (const r of records) {
          const id = r.id || makeId('site');
          const cur = map.get(id);
          map.set(id, {
            ...(cur || {
              id,
              category: ((r.category || 'site') as NodeCategory),
              name: r.name || 'Imported Site',
              lon: toNum(r.lon, 20),
              lat: toNum(r.lat, 41),
            }),
            name: r.name || cur?.name || 'Imported Site',
            faction: (r.faction ? (r.faction as FactionId) : cur?.faction),
            tier: r.tier !== '' && r.tier !== undefined ? toNum(r.tier, cur?.tier ?? 2) : cur?.tier,
            basePop: r.basePop !== '' && r.basePop !== undefined ? toNum(r.basePop, cur?.basePop ?? 0) : cur?.basePop,
            baseOutput: r.baseOutput !== '' && r.baseOutput !== undefined ? toNum(r.baseOutput, cur?.baseOutput ?? 0) : cur?.baseOutput,
            lon: toNum(r.lon, cur?.lon ?? 20),
            lat: toNum(r.lat, cur?.lat ?? 41),
            reviewStatus: ((r.reviewStatus || cur?.reviewStatus || 'canon') as ReviewStatus),
            notes: r.notes ?? cur?.notes ?? '',
          });
        }
        return { ...a, nodes: Array.from(map.values()) };
      }

      // lines
      const map = new Map(a.lines.map((ln) => [ln.id, ln]));
      for (const r of records) {
        if (!r.id || !map.has(r.id)) continue;
        const cur = map.get(r.id)!;
        map.set(r.id, {
          ...cur,
          label: r.label || cur.label,
          side: (r.side ? (r.side as FactionId) : cur.side),
          subtype: r.subtype ?? cur.subtype,
          cadence: r.cadence ?? cur.cadence,
          reviewStatus: ((r.reviewStatus || cur.reviewStatus || 'canon') as ReviewStatus),
          notes: r.notes ?? cur.notes,
        });
      }
      return { ...a, lines: Array.from(map.values()) };
    }, `Imported ${records.length} ${sheet} rows from CSV`);
  };

  const renderSortBtn = (key: string, label: string, alignRight = false) => (
    <button
      type="button"
      onClick={() => toggleSort(key)}
      className={`inline-flex items-center gap-1 hover:text-[#24272b] transition-colors ${
        alignRight ? 'justify-end w-full' : ''
      }`}
    >
      <span>{label}</span>
      {sortKey === key &&
        (sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
    </button>
  );

  const numericOpts = NUMERIC_FIELDS_BY_SHEET[sheet];

  const sheetCount = (id: LedgerSheetId) => {
    if (id === 'units') return age.units.length;
    if (id === 'regions') return age.regions.length;
    if (id === 'powers') return age.powers.length;
    if (id === 'nodes') return age.nodes.length;
    return age.lines.length;
  };

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 px-7 pb-6">
      {/* Top Sheet Switcher + Filter + CSV Export/Import Bar */}
      <div className="glass-panel-soft flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {SHEETS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => switchSheet(s.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                sheet === s.id
                  ? 'bg-[#2c2f33] text-[#fbf9f4]'
                  : 'text-[#555a5e] hover:bg-[#fbf9f4]/65 hover:text-[#24272b]'
              }`}
            >
              {s.label}{' '}
              <span className="font-mono-num text-[10.5px] opacity-75">{sheetCount(s.id)}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6c7074]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filter ${sheet}...`}
              className="w-44 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 py-1.5 pl-8 pr-2.5 text-xs text-[#24272b] focus:border-[#8c7042] focus:outline-none"
            />
          </div>

          <select
            value={factionFilter}
            onChange={(e) => setFactionFilter(e.target.value)}
            className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1.5 text-xs text-[#24272b] focus:outline-none"
          >
            <option value="all">All Factions</option>
            {Object.entries(FACTION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>

          {sheet === 'nodes' && (
            <select
              value={subCategoryFilter}
              onChange={(e) => setSubCategoryFilter(e.target.value)}
              className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1.5 text-xs text-[#24272b] focus:outline-none"
            >
              <option value="all">All Site Types</option>
              {(
                ['place', 'base', 'fort', 'airfield', 'industry', 'oil', 'depot', 'site', 'crossing', 'mine', 'story', 'fourthSeal', 'housePost'] as NodeCategory[]
              ).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}

          {sheet === 'lines' && (
            <select
              value={subCategoryFilter}
              onChange={(e) => setSubCategoryFilter(e.target.value)}
              className="rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1.5 text-xs text-[#24272b] focus:outline-none"
            >
              <option value="all">All Line Types</option>
              {(
                ['route', 'cargo', 'rail', 'oilFlow', 'front', 'axis', 'supply', 'border', 'houseLine', 'fourthPack'] as LineCategory[]
              ).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}

          {sheet !== 'lines' && (
            <button
              type="button"
              onClick={handleQuickAddRow}
              className="flex items-center gap-1 rounded-xl bg-[#8c7042] px-2.5 py-1.5 text-xs font-medium text-[#fbf9f4] hover:bg-[#7b6137] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Row
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            title="Export active sheet as Excel-compatible CSV"
            className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#fbf9f4] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-[#8c7042]" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Import edited CSV back into this sheet"
            className="flex items-center gap-1 rounded-xl border border-[#2c2f33]/14 bg-[#fbf9f4]/85 px-2.5 py-1.5 text-xs font-medium text-[#2c2f33] hover:bg-[#fbf9f4] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 text-[#51686a]" />
            Import
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsvFile}
            className="hidden"
          />
        </div>
      </div>

      {/* Contextual Mass-Update Action Bar (Visible when ≥1 row selected) */}
      {selectedIds.size > 0 && (
        <div className="glass-panel flex flex-wrap items-center gap-2.5 rounded-2xl px-4 py-2 text-xs ring-1 ring-[#8c7042]/35">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#7b6137] whitespace-nowrap">
            <Sparkles className="h-3.5 w-3.5" />
            <span className="font-mono-num">{selectedIds.size}</span> selected
          </span>

          <div className="h-4 w-px bg-[#2c2f33]/14" />

          {/* Bulk Faction */}
          <div className="flex items-center gap-1">
            <select
              value={bulkFaction}
              onChange={(e) => setBulkFaction(e.target.value as FactionId)}
              className="rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1 text-xs"
            >
              {Object.entries(FACTION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={applyBulkFaction}
              className="rounded-lg bg-[#2c2f33] px-2.5 py-1 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#3c4045] whitespace-nowrap"
            >
              Set Faction
            </button>
          </div>

          {/* Bulk Numeric Formula */}
          {numericOpts.length > 0 && (
            <>
              <div className="h-4 w-px bg-[#2c2f33]/14" />
              <div className="flex items-center gap-1">
                <select
                  value={
                    numericOpts.some((o) => o.key === bulkNumField)
                      ? bulkNumField
                      : numericOpts[0].key
                  }
                  onChange={(e) => setBulkNumField(e.target.value)}
                  className="rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1 text-xs"
                >
                  {numericOpts.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <select
                  value={bulkNumOp}
                  onChange={(e) => setBulkNumOp(e.target.value as 'set' | 'mul' | 'add')}
                  className="rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-1.5 py-1 font-mono-num text-xs"
                >
                  <option value="mul">×</option>
                  <option value="add">+</option>
                  <option value="set">=</option>
                </select>
                <input
                  type="number"
                  step="any"
                  value={bulkNumVal}
                  onChange={(e) => setBulkNumVal(e.target.value)}
                  className="w-16 rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1 font-mono-num text-xs"
                />
                <button
                  type="button"
                  onClick={applyBulkNumeric}
                  className="rounded-lg bg-[#8c7042] px-2.5 py-1 text-[11px] font-medium text-[#fbf9f4] hover:bg-[#7b6137] whitespace-nowrap"
                >
                  Apply
                </button>
              </div>
            </>
          )}

          {/* Bulk Text Patch (Units echelon/strength OR Lines cadence) */}
          {(sheet === 'units' || sheet === 'lines') && (
            <>
              <div className="h-4 w-px bg-[#2c2f33]/14" />
              <div className="flex items-center gap-1">
                {sheet === 'units' && (
                  <input
                    value={bulkUnitEchelon}
                    onChange={(e) => setBulkUnitEchelon(e.target.value)}
                    placeholder="Ech (XX)"
                    className="w-20 rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1 font-mono-num text-xs"
                  />
                )}
                <input
                  value={bulkTextValue}
                  onChange={(e) => setBulkTextValue(e.target.value)}
                  placeholder={sheet === 'units' ? 'Strength...' : 'Cadence...'}
                  className="w-28 rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={applyBulkTextPatch}
                  disabled={!bulkUnitEchelon.trim() && !bulkTextValue.trim()}
                  className="rounded-lg border border-[#2c2f33]/18 bg-[#fbf9f4]/85 px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] disabled:opacity-40 whitespace-nowrap"
                >
                  Fill
                </button>
              </div>
            </>
          )}

          {/* Bulk Review Status */}
          {(sheet === 'units' || sheet === 'nodes' || sheet === 'lines') && (
            <>
              <div className="h-4 w-px bg-[#2c2f33]/14" />
              <div className="flex items-center gap-1">
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value as ReviewStatus)}
                  className="rounded-lg border border-[#2c2f33]/14 bg-[#fbf9f4]/90 px-2 py-1 text-xs"
                >
                  {REVIEW_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {REVIEW_STATUS_META[st].short}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={applyBulkStatus}
                  className="rounded-lg border border-[#2c2f33]/18 bg-[#fbf9f4]/85 px-2.5 py-1 text-[11px] font-medium text-[#2c2f33] whitespace-nowrap"
                >
                  Set Status
                </button>
              </div>
            </>
          )}

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={applyBulkDelete}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#9c493e] hover:bg-[#9c493e]/12 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete ({selectedIds.size})
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-[11px] text-[#666b70] hover:text-[#24272b]"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Spreadsheet Grid Table */}
      <div className="glass-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[#2c2f33]/12 bg-[#f2efe8]/95 backdrop-blur-md text-[11px] font-medium text-[#5a5f64]">
              {sheet === 'units' && (
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <button type="button" onClick={toggleAllVisible} title="Select all visible rows">
                      {allVisibleSelected ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </th>
                  <th className="min-w-[160px] px-2 py-2.5">{renderSortBtn('label', 'Designation')}</th>
                  <th className="w-32 px-2 py-2.5">{renderSortBtn('side', 'Faction')}</th>
                  <th className="w-32 px-2 py-2.5">{renderSortBtn('type', 'Branch')}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('echelon', 'Echelon')}</th>
                  <th className="min-w-[150px] px-2 py-2.5">{renderSortBtn('strength', 'Strength')}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('rangeKm', 'Range', true)}</th>
                  <th className="w-28 px-2 py-2.5">Status</th>
                  <th className="min-w-[200px] px-2 py-2.5">Notes</th>
                  <th className="w-16 px-3 py-2.5 text-right">Map</th>
                </tr>
              )}

              {sheet === 'regions' && (
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <button type="button" onClick={toggleAllVisible}>
                      {allVisibleSelected ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </th>
                  <th className="min-w-[170px] px-2 py-2.5">{renderSortBtn('name', 'Region')}</th>
                  <th className="w-36 px-2 py-2.5">{renderSortBtn('side', 'Faction')}</th>
                  <th className="w-24 px-2 py-2.5">{renderSortBtn('pop', 'Pop (M)', true)}</th>
                  <th className="w-28 px-2 py-2.5">{renderSortBtn('forces', 'Forces (k)', true)}</th>
                  <th className="w-24 px-2 py-2.5">{renderSortBtn('econ', 'Econ /10', true)}</th>
                  <th className="min-w-[260px] px-2 py-2.5">Notes</th>
                  <th className="w-16 px-3 py-2.5 text-right">Map</th>
                </tr>
              )}

              {sheet === 'powers' && (
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <button type="button" onClick={toggleAllVisible}>
                      {allVisibleSelected ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </th>
                  <th className="min-w-[155px] px-2 py-2.5">{renderSortBtn('n', 'Power')}</th>
                  <th className="w-32 px-2 py-2.5">{renderSortBtn('side', 'Faction')}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('pop', 'Pop M', true)}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('out', 'Output', true)}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('steel', 'Steel', true)}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('oil', 'Oil', true)}</th>
                  <th className="w-16 px-2 py-2.5">{renderSortBtn('yards', 'Yards', true)}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('planes', 'Planes', true)}</th>
                  <th className="w-20 px-2 py-2.5">{renderSortBtn('tanks', 'Tanks', true)}</th>
                  <th className="w-16 px-2 py-2.5 text-right">Tech</th>
                  <th className="min-w-[150px] px-2 py-2.5">Hulls</th>
                  <th className="w-14 px-3 py-2.5 text-right">Map</th>
                </tr>
              )}

              {sheet === 'nodes' && (
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <button type="button" onClick={toggleAllVisible}>
                      {allVisibleSelected ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </th>
                  <th className="min-w-[170px] px-2 py-2.5">{renderSortBtn('name', 'Name')}</th>
                  <th className="w-28 px-2 py-2.5">{renderSortBtn('category', 'Type')}</th>
                  <th className="w-32 px-2 py-2.5">Faction</th>
                  <th className="w-16 px-2 py-2.5">{renderSortBtn('tier', 'Tier', true)}</th>
                  <th className="w-24 px-2 py-2.5">{renderSortBtn('basePop', 'Base Pop', true)}</th>
                  <th className="w-24 px-2 py-2.5">{renderSortBtn('baseOutput', 'Output', true)}</th>
                  <th className="w-28 px-2 py-2.5">Status</th>
                  <th className="min-w-[180px] px-2 py-2.5">Notes</th>
                  <th className="w-14 px-3 py-2.5 text-right">Map</th>
                </tr>
              )}

              {sheet === 'lines' && (
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <button type="button" onClick={toggleAllVisible}>
                      {allVisibleSelected ? (
                        <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                      ) : (
                        <Square className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </th>
                  <th className="min-w-[200px] px-2 py-2.5">{renderSortBtn('label', 'Corridor / Line')}</th>
                  <th className="w-24 px-2 py-2.5">{renderSortBtn('category', 'Category')}</th>
                  <th className="w-32 px-2 py-2.5">{renderSortBtn('side', 'Faction')}</th>
                  <th className="w-24 px-2 py-2.5">{renderSortBtn('subtype', 'Subtype')}</th>
                  <th className="min-w-[140px] px-2 py-2.5">Cadence</th>
                  <th className="w-16 px-2 py-2.5 text-right">Pts</th>
                  <th className="w-28 px-2 py-2.5">Status</th>
                  <th className="w-14 px-3 py-2.5 text-right">Map</th>
                </tr>
              )}
            </thead>

            <tbody className="divide-y divide-[#2c2f33]/8">
              {sheet === 'units' &&
                filteredUnits.map((u) => {
                  const checked = selectedIds.has(u.id);
                  return (
                    <tr
                      key={u.id}
                      className={`transition-colors ${
                        checked ? 'bg-[#8c7042]/10' : 'hover:bg-[#fbf9f4]/55'
                      }`}
                    >
                      <td className="px-3 py-1.5">
                        <button type="button" onClick={() => toggleRow(u.id)}>
                          {checked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-[#7b7f82]" />
                          )}
                        </button>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={u.label}
                          onChange={(e) => onUpdateUnit(u.id, { label: e.target.value })}
                          className={`${cellInputCls} font-medium`}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[u.side] || '#6b7280' }}
                          />
                          <select
                            value={u.side}
                            onChange={(e) =>
                              onUpdateUnit(u.id, { side: e.target.value as FactionId })
                            }
                            className={cellSelectCls}
                          >
                            {Object.entries(FACTION_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={u.type}
                          onChange={(e) =>
                            onUpdateUnit(u.id, { type: e.target.value as UnitType })
                          }
                          className={cellSelectCls}
                        >
                          {Object.entries(UNIT_TYPE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={u.echelon}
                          onChange={(e) => onUpdateUnit(u.id, { echelon: e.target.value })}
                          className={`${cellInputCls} font-mono-num text-[#7b6137]`}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={u.strength || ''}
                          onChange={(e) => onUpdateUnit(u.id, { strength: e.target.value })}
                          className={`${cellInputCls} font-mono-num`}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={u.rangeKm || 0}
                          onChange={(e) =>
                            onUpdateUnit(u.id, { rangeKm: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={u.reviewStatus || 'canon'}
                          onChange={(e) =>
                            onUpdateUnit(u.id, { reviewStatus: e.target.value as ReviewStatus })
                          }
                          className={cellSelectCls}
                        >
                          {REVIEW_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {REVIEW_STATUS_META[st].short}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={u.notes || ''}
                          onChange={(e) => onUpdateUnit(u.id, { notes: e.target.value })}
                          placeholder="—"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="px-3 py-1 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onFocusOnMap(u.lon, u.lat, 8, { kind: 'unit', id: u.id })
                          }
                          title="Locate on Map"
                          className="rounded-lg p-1 text-[#8c7042] hover:bg-[#8c7042]/12"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

              {sheet === 'regions' &&
                filteredRegions.map((r) => {
                  const checked = selectedIds.has(r.id);
                  return (
                    <tr
                      key={r.id}
                      className={`transition-colors ${
                        checked ? 'bg-[#8c7042]/10' : 'hover:bg-[#fbf9f4]/55'
                      }`}
                    >
                      <td className="px-3 py-1.5">
                        <button type="button" onClick={() => toggleRow(r.id)}>
                          {checked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-[#7b7f82]" />
                          )}
                        </button>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={r.name}
                          onChange={(e) => onUpdateRegion(r.id, { name: e.target.value })}
                          className={`${cellInputCls} font-medium`}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[r.side] || '#6b7280' }}
                          />
                          <select
                            value={r.side}
                            onChange={(e) =>
                              onUpdateRegion(r.id, { side: e.target.value as FactionId })
                            }
                            className={cellSelectCls}
                          >
                            {Object.entries(FACTION_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          step={0.1}
                          value={r.pop}
                          onChange={(e) =>
                            onUpdateRegion(r.id, { pop: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          step={5}
                          value={r.forces}
                          onChange={(e) =>
                            onUpdateRegion(r.id, { forces: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={r.econ}
                          onChange={(e) =>
                            onUpdateRegion(r.id, {
                              econ: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                            })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={r.note}
                          onChange={(e) => onUpdateRegion(r.id, { note: e.target.value })}
                          className={cellInputCls}
                        />
                      </td>
                      <td className="px-3 py-1 text-right">
                        <button
                          type="button"
                          onClick={() => onFocusOnMap(r.p[0], r.p[1], 6)}
                          title="Locate on Map"
                          className="rounded-lg p-1 text-[#8c7042] hover:bg-[#8c7042]/12"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

              {sheet === 'powers' &&
                filteredPowers.map((p) => {
                  const checked = selectedIds.has(p.id);
                  const avgT =
                    POWER_TECHS.reduce((sum, k) => sum + (p.tech[k] || 0), 0) / POWER_TECHS.length;
                  return (
                    <tr
                      key={p.id}
                      className={`transition-colors ${
                        checked ? 'bg-[#8c7042]/10' : 'hover:bg-[#fbf9f4]/55'
                      }`}
                    >
                      <td className="px-3 py-1.5">
                        <button type="button" onClick={() => toggleRow(p.id)}>
                          {checked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-[#7b7f82]" />
                          )}
                        </button>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={p.n}
                          onChange={(e) => onUpdatePower(p.id, { n: e.target.value })}
                          className={`${cellInputCls} font-medium`}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: FACTION_COLORS[p.side] || '#6b7280' }}
                          />
                          <select
                            value={p.side}
                            onChange={(e) =>
                              onUpdatePower(p.id, { side: e.target.value as FactionId })
                            }
                            className={cellSelectCls}
                          >
                            {Object.entries(FACTION_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          step={0.5}
                          value={Number(p.pop) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { pop: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={Number(p.out) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { out: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          step={0.1}
                          value={Number(p.steel) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { steel: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={Number(p.oil) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { oil: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={Number(p.yards) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { yards: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={Number(p.planes) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { planes: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={Number(p.tanks) || 0}
                          onChange={(e) =>
                            onUpdatePower(p.id, { tanks: Number(e.target.value) || 0 })
                          }
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1 text-right font-mono-num text-[#7b6137]">
                        {avgT.toFixed(1)}
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={p.hulls}
                          onChange={(e) => onUpdatePower(p.id, { hulls: e.target.value })}
                          className={cellInputCls}
                        />
                      </td>
                      <td className="px-3 py-1 text-right">
                        <button
                          type="button"
                          onClick={() => onFocusOnMap(p.p[0], p.p[1], 5.5)}
                          title="Locate on Map"
                          className="rounded-lg p-1 text-[#8c7042] hover:bg-[#8c7042]/12"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

              {sheet === 'nodes' &&
                filteredNodes.map((n) => {
                  const checked = selectedIds.has(n.id);
                  return (
                    <tr
                      key={n.id}
                      className={`transition-colors ${
                        checked ? 'bg-[#8c7042]/10' : 'hover:bg-[#fbf9f4]/55'
                      }`}
                    >
                      <td className="px-3 py-1.5">
                        <button type="button" onClick={() => toggleRow(n.id)}>
                          {checked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-[#7b7f82]" />
                          )}
                        </button>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={n.name}
                          onChange={(e) => onUpdateNode(n.id, { name: e.target.value })}
                          className={`${cellInputCls} font-medium`}
                        />
                      </td>
                      <td className="px-2 py-1 text-[11px] capitalize text-[#666b70]">
                        {n.category}
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={n.faction || 'other'}
                          onChange={(e) =>
                            onUpdateNode(n.id, { faction: e.target.value as FactionId })
                          }
                          className={cellSelectCls}
                        >
                          {Object.entries(FACTION_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          min={0}
                          max={3}
                          value={n.tier ?? ''}
                          onChange={(e) =>
                            onUpdateNode(n.id, {
                              tier: e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          placeholder="—"
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={n.basePop ?? ''}
                          onChange={(e) =>
                            onUpdateNode(n.id, {
                              basePop: e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          placeholder="—"
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="number"
                          value={n.baseOutput ?? ''}
                          onChange={(e) =>
                            onUpdateNode(n.id, {
                              baseOutput:
                                e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          placeholder="—"
                          className={cellNumCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={n.reviewStatus || 'canon'}
                          onChange={(e) =>
                            onUpdateNode(n.id, { reviewStatus: e.target.value as ReviewStatus })
                          }
                          className={cellSelectCls}
                        >
                          {REVIEW_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {REVIEW_STATUS_META[st].short}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={n.notes || ''}
                          onChange={(e) => onUpdateNode(n.id, { notes: e.target.value })}
                          placeholder="—"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="px-3 py-1 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onFocusOnMap(n.lon, n.lat, 8.5, { kind: 'node', id: n.id })
                          }
                          title="Locate on Map"
                          className="rounded-lg p-1 text-[#8c7042] hover:bg-[#8c7042]/12"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

              {sheet === 'lines' &&
                filteredLines.map((l) => {
                  const checked = selectedIds.has(l.id);
                  const mid = l.pts[Math.floor(l.pts.length / 2)] || [20, 40];
                  return (
                    <tr
                      key={l.id}
                      className={`transition-colors ${
                        checked ? 'bg-[#8c7042]/10' : 'hover:bg-[#fbf9f4]/55'
                      }`}
                    >
                      <td className="px-3 py-1.5">
                        <button type="button" onClick={() => toggleRow(l.id)}>
                          {checked ? (
                            <CheckSquare className="h-3.5 w-3.5 text-[#8c7042]" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-[#7b7f82]" />
                          )}
                        </button>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={l.label}
                          onChange={(e) => onUpdateLine(l.id, { label: e.target.value })}
                          className={`${cellInputCls} font-medium`}
                        />
                      </td>
                      <td className="px-2 py-1 text-[11px] capitalize text-[#666b70]">
                        {l.category}
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={l.side || 'other'}
                          onChange={(e) =>
                            onUpdateLine(l.id, { side: e.target.value as FactionId })
                          }
                          className={cellSelectCls}
                        >
                          {Object.entries(FACTION_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={l.subtype || ''}
                          onChange={(e) => onUpdateLine(l.id, { subtype: e.target.value })}
                          placeholder="—"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          value={l.cadence || ''}
                          onChange={(e) => onUpdateLine(l.id, { cadence: e.target.value })}
                          placeholder="—"
                          className={cellInputCls}
                        />
                      </td>
                      <td className="px-2 py-1 text-right font-mono-num text-[#666b70]">
                        {l.pts.length}
                      </td>
                      <td className="px-2 py-1">
                        <select
                          value={l.reviewStatus || 'canon'}
                          onChange={(e) =>
                            onUpdateLine(l.id, { reviewStatus: e.target.value as ReviewStatus })
                          }
                          className={cellSelectCls}
                        >
                          {REVIEW_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {REVIEW_STATUS_META[st].short}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-1 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onFocusOnMap(mid[0], mid[1], 6, { kind: 'line', id: l.id })
                          }
                          title="Locate on Map"
                          className="rounded-lg p-1 text-[#8c7042] hover:bg-[#8c7042]/12"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

              {visibleRowIds.length === 0 && (
                <tr>
                  <td colSpan={13} className="px-6 py-12 text-center text-xs text-[#6c7074]">
                    No rows match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Quiet Footer Summary */}
        <div className="flex items-center justify-between border-t border-[#2c2f33]/10 px-4 py-2 text-[11px] text-[#666b70]">
          <span>
            Showing <strong className="font-mono-num text-[#2c2f33]">{visibleRowIds.length}</strong>{' '}
            rows · Click any cell to edit inline, or check rows to mass-update
          </span>
          <span className="font-mono-num">
            {age.name} · Export CSV to edit in Excel &amp; re-import
          </span>
        </div>
      </div>
    </div>
  );
};
