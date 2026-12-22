import rawAddons from './markerAddons.json';
import { cloneSafe } from '../engine/invariants';
import type { AgeEra, MapLine, MapNode, MapZone } from '../types/world';

interface MarkerAddonEntry {
  kind: 'node' | 'line' | 'zone';
  from: number;
  to: number;
  entity: Record<string, unknown> & { id: string };
}

interface MarkerAddonPack {
  addonId: string;
  title: string;
  skipAges: string[];
  entries: MarkerAddonEntry[];
}

const ADDONS = rawAddons as unknown as MarkerAddonPack[];

export const ALL_ADDON_IDS = ADDONS.map((a) => a.addonId);

/**
 * Safely merges unapplied compact-map-addon marker packs into existing Ages.
 * Preserves exact entity IDs across ages, skips age-guide and age-y124-spring,
 * never overwrites existing entities, and records applied addon IDs so users
 * can freely edit or delete any marker afterwards without resurrection.
 */
export function applyPendingMarkerAddons(
  ages: AgeEra[],
  alreadyAppliedIds?: string[]
): {
  ages: AgeEra[];
  appliedAddonIds: string[];
  addedCount: number;
} {
  const applied = new Set(alreadyAppliedIds || []);
  const pending = ADDONS.filter((a) => !applied.has(a.addonId));
  if (pending.length === 0) {
    return {
      ages,
      appliedAddonIds: Array.from(applied),
      addedCount: 0,
    };
  }

  let addedCount = 0;
  const nextAges = ages.map((age) => {
    const year = age.meta?.year;
    if (typeof year !== 'number') return age;

    let nodes = age.nodes;
    let lines = age.lines;
    let zones = age.zones;
    let nodesCopied = false;
    let linesCopied = false;
    let zonesCopied = false;

    const nodeIds = new Set(nodes.map((n) => n.id));
    const lineIds = new Set(lines.map((l) => l.id));
    const zoneIds = new Set(zones.map((z) => z.id));

    for (const addon of pending) {
      if (addon.skipAges.includes(age.id)) continue;
      for (const entry of addon.entries) {
        if (year < entry.from || year > entry.to) continue;
        if (entry.kind === 'node') {
          if (nodeIds.has(entry.entity.id)) continue;
          if (!nodesCopied) {
            nodes = [...nodes];
            nodesCopied = true;
          }
          nodes.push(cloneSafe(entry.entity) as unknown as MapNode);
          nodeIds.add(entry.entity.id);
          addedCount++;
        } else if (entry.kind === 'line') {
          if (lineIds.has(entry.entity.id)) continue;
          if (!linesCopied) {
            lines = [...lines];
            linesCopied = true;
          }
          lines.push(cloneSafe(entry.entity) as unknown as MapLine);
          lineIds.add(entry.entity.id);
          addedCount++;
        } else if (entry.kind === 'zone') {
          if (zoneIds.has(entry.entity.id)) continue;
          if (!zonesCopied) {
            zones = [...zones];
            zonesCopied = true;
          }
          zones.push(cloneSafe(entry.entity) as unknown as MapZone);
          zoneIds.add(entry.entity.id);
          addedCount++;
        }
      }
    }

    if (!nodesCopied && !linesCopied && !zonesCopied) return age;
    return { ...age, nodes, lines, zones };
  });

  for (const addon of pending) applied.add(addon.addonId);

  return {
    ages: nextAges,
    appliedAddonIds: Array.from(applied),
    addedCount,
  };
}
