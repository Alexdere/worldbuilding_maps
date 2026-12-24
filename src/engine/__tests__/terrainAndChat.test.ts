import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import {
  buildMapChatContext,
  buildMapChatSystemPrompt,
  buildModeStarterPrompts,
  extractTitleAndExcerptFromMarkdown,
  generateOfflineStoryDeskDraft,
} from '../mapChatContext';
import {
  applyTerrainBrushToPatch,
  getEffectivePatchCell,
  scanRegionalTerrainPatch,
  synthesizeProceduralTerrainGrid,
} from '../terrainPainter';

describe('Regional Terrain Scanner & Art Painter Engine', () => {
  it('synthesizes deterministic geography-grounded grids for Thrace & Aegean', () => {
    const bounds: [number, number, number, number] = [25.0, 40.0, 29.0, 42.5];
    const g1 = synthesizeProceduralTerrainGrid(bounds, 16, 16);
    const g2 = synthesizeProceduralTerrainGrid(bounds, 16, 16);

    expect(g1.elevations).toHaveLength(256);
    expect(g1.groundCover).toHaveLength(256);
    expect(g1.elevations).toEqual(g2.elevations);
    expect(g1.groundCover).toEqual(g2.groundCover);

    // Thrace & Marmara contains both sea water and upland/forest/farmland cells
    expect(g1.groundCover.some((g) => g === 'water')).toBe(true);
    expect(g1.groundCover.some((g) => g !== 'water')).toBe(true);
    expect(Math.max(...g1.elevations)).toBeGreaterThan(250);
  });

  it('produces high alpine peaks in the Alps and arid terrain in the Sahara', () => {
    const alps = synthesizeProceduralTerrainGrid([7.5, 45.5, 11.5, 47.5], 14, 14);
    expect(Math.max(...alps.elevations)).toBeGreaterThan(1100);
    expect(alps.groundCover.some((g) => g === 'mountain' || g === 'alpine')).toBe(true);

    const sahara = synthesizeProceduralTerrainGrid([4.0, 24.0, 12.0, 29.0], 14, 14);
    expect(sahara.groundCover.filter((g) => g === 'desert').length).toBeGreaterThan(40);
  });

  it('falls back cleanly to procedural_atlas when /api/regional-terrain-grid is offline', async () => {
    const offlineFetch = (async () => ({
      ok: true,
      json: async () => ({ source: 'offline_fallback', degraded: true, elevations: [], groundCover: [] }),
    })) as unknown as typeof fetch;

    const patch = await scanRegionalTerrainPatch([25.2, 40.2, 28.8, 42.2], {
      cols: 12,
      rows: 12,
      fetchFn: offlineFetch,
    });

    expect(patch.source).toBe('procedural_atlas');
    expect(patch.cols).toBe(12);
    expect(patch.rows).toBe(12);
    expect(patch.elevations).toHaveLength(144);
    expect(patch.groundCover).toHaveLength(144);
    expect(patch.summary).toContain('Peak');
  });

  it('uses live_dem_osm data when API returns valid elevation & ground cover arrays', async () => {
    const cols = 8;
    const rows = 8;
    const elevations = Array.from({ length: cols * rows }, (_, i) => (i < 16 ? 0 : 650 + i * 10));
    const groundCover = Array.from({ length: cols * rows }, (_, i) =>
      i < 16 ? 'water' : i % 2 === 0 ? 'forest' : 'hills'
    );
    const liveFetch = (async () => ({
      ok: true,
      json: async () => ({
        source: 'live_dem_osm',
        degraded: false,
        cols,
        rows,
        elevations,
        groundCover,
      }),
    })) as unknown as typeof fetch;

    const patch = await scanRegionalTerrainPatch([26.0, 40.5, 28.0, 42.0], {
      name: 'Live Straits Scan',
      cols,
      rows,
      fetchFn: liveFetch,
    });

    expect(patch.source).toBe('live_dem_osm');
    expect(patch.name).toBe('Live Straits Scan');
    expect(patch.elevations).toEqual(elevations);
    expect(patch.groundCover).toEqual(groundCover);
  });

  it('applies immutable ground-cover, raise, lower, and clear brush strokes inside bounds', async () => {
    const patch = await scanRegionalTerrainPatch([25.0, 40.0, 29.0, 42.0], {
      cols: 12,
      rows: 12,
      fetchFn: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });

    // Out-of-bounds click returns null
    expect(applyTerrainBrushToPatch(patch, 10.0, 10.0, 'forest', 1.2)).toBeNull();

    // Paint mountain at center
    const painted = applyTerrainBrushToPatch(patch, 27.0, 41.0, 'mountain', 1.2);
    expect(painted).not.toBeNull();
    expect(painted!.revision).toBe(patch.revision + 1);
    const centerIdx = Math.floor(patch.rows / 2) * patch.cols + Math.floor(patch.cols / 2);
    const cellAfterMountain = getEffectivePatchCell(painted!, centerIdx);
    expect(cellAfterMountain.ground).toBe('mountain');
    expect(cellAfterMountain.elevation).toBeGreaterThanOrEqual(1150);

    // Raise elevation further
    const raised = applyTerrainBrushToPatch(painted!, 27.0, 41.0, 'raise', 1.0)!;
    const cellRaised = getEffectivePatchCell(raised, centerIdx);
    expect(cellRaised.elevation).toBeGreaterThan(cellAfterMountain.elevation);

    // Clear restores original ground & elevation
    const cleared = applyTerrainBrushToPatch(raised, 27.0, 41.0, 'clear', 1.5)!;
    const cellCleared = getEffectivePatchCell(cleared, centerIdx);
    expect(cellCleared.elevation).toBe(patch.elevations[centerIdx]);
    expect(cellCleared.ground).toBe(patch.groundCover[centerIdx]);
  });
});

describe('Narrative & Discussion Chat Context Engine', () => {
  it('builds tailored system prompts and world context with entity dossier & telemetry', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const firstUnit = age.units[0];

    const sysNarrative = buildMapChatSystemPrompt({
      mode: 'narrative',
      selectedEntityLabel: firstUnit?.label,
      worldTitle: world.title,
    });
    expect(sysNarrative.toLowerCase()).toContain('narrative');

    const sysVoice = buildMapChatSystemPrompt({
      mode: 'in_universe',
      voice: 'fourth_archive',
    });
    expect(sysVoice.toLowerCase()).toContain('fourth archive');

    const ctx = buildMapChatContext({
      world,
      activeAgeId: age.id,
      anchor: firstUnit ? [firstUnit.lon, firstUnit.lat] : [26.5, 41.2],
      targetYear: age.meta.year,
      radiusKm: 260,
      history: [],
      mode: 'discuss',
      selectedEntity: firstUnit
        ? { kind: 'unit', id: firstUnit.id, label: firstUnit.label }
        : null,
      includeSelectedEntity: true,
      includeStrategicTelemetry: true,
    });

    expect(ctx.contextBlock.length).toBeGreaterThan(200);
    if (firstUnit) {
      expect(ctx.selectedEntityText).toContain(firstUnit.label);
    }
    expect(ctx.strategicText.length).toBeGreaterThan(30);
  });

  it('generates grounded Offline Story Desk drafts across all 4 modes', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const modes = ['discuss', 'narrative', 'in_universe', 'coauthor'] as const;

    for (const mode of modes) {
      const draft = generateOfflineStoryDeskDraft({
        world,
        activeAgeId: age.id,
        anchor: [26.6, 41.4],
        targetYear: age.meta.year,
        radiusKm: 240,
        mode,
        voice: 'correspondent',
        prompt: 'What happens at the Maritsa crossing at dawn?',
        includeStrategicTelemetry: true,
      });
      expect(draft.length).toBeGreaterThan(180);
      const { title, excerpt } = extractTitleAndExcerptFromMarkdown(draft, 'Fallback Title');
      expect(title.length).toBeGreaterThan(3);
      expect(excerpt.length).toBeGreaterThan(10);
    }

    const starters = buildModeStarterPrompts({
      world,
      activeAgeId: age.id,
      anchor: [26.6, 41.4],
      targetYear: age.meta.year,
      radiusKm: 240,
      mode: 'narrative',
      voice: 'compact_command',
    });
    expect(starters.length).toBeGreaterThanOrEqual(3);
  });
});
