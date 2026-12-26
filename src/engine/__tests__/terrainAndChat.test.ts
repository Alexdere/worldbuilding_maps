import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import {
  BUILTIN_CHAT_MODES,
  buildMapChatContext,
  buildMapChatSystemPrompt,
  buildModeStarterPrompts,
  extractTitleAndExcerptFromMarkdown,
  generateOfflineStoryDeskDraft,
  getEffectiveChatModes,
  normalizeChatModeId,
  resolveChatMode,
  talkToThreadRecord,
  threadRecordToTalk,
  type SavedMapTalk,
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

describe('Narrative, Casual & War Report Chat Context Engine', () => {
  it('builds tailored system prompts and world context with entity dossier & telemetry', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const firstUnit = age.units[0];

    const sysNarrative = buildMapChatSystemPrompt({
      mode: 'narrative',
      selectedEntityLabel: firstUnit?.label,
      worldTitle: world.title,
    });
    expect(sysNarrative.toLowerCase()).toContain('scene & fiction');
    expect(sysNarrative.toLowerCase()).toContain('pure, immersive fiction');

    const sysWarReport = buildMapChatSystemPrompt({
      mode: 'war_report',
      worldTitle: world.title,
    });
    expect(sysWarReport.toLowerCase()).toContain('war report');
    expect(sysWarReport.toLowerCase()).toContain('sitrep');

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
      mode: 'discuss', // legacy alias should still work seamlessly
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

  it('supports open custom instructions, style preferences, built-in overrides, and custom modes', () => {
    expect(BUILTIN_CHAT_MODES.map((m) => m.id)).toEqual([
      'casual',
      'war_report',
      'narrative',
      'in_universe',
      'coauthor',
    ]);
    expect(normalizeChatModeId('discuss')).toBe('casual');

    const customModes = [
      {
        id: 'diplomatic_cable',
        label: 'Diplomatic Cable',
        shortLabel: 'Cable',
        tone: 'Understated embassy cable',
        description: 'Encrypted embassy cable tone.',
        placeholderHint: 'Draft a secret embassy cable…',
        instructions: 'Write as an understated diplomatic attaché reporting quietly to the Foreign Ministry.',
        defaultLibraryCategory: 'faction' as const,
        iconHint: 'scroll' as const,
        custom: true,
      },
      {
        id: 'casual',
        label: 'Casual Lounge',
        shortLabel: 'Lounge',
        tone: 'Playful and relaxed',
        description: 'Overridden built-in casual mode.',
        placeholderHint: 'Chat freely…',
        instructions: 'Keep replies extra punchy and playful.',
        defaultLibraryCategory: 'lore' as const,
        iconHint: 'coffee' as const,
      },
    ];

    const effective = getEffectiveChatModes(customModes);
    expect(effective).toHaveLength(6);
    expect(resolveChatMode('casual', customModes).shortLabel).toBe('Lounge');
    expect(resolveChatMode('diplomatic_cable', customModes).label).toBe('Diplomatic Cable');

    const prompt = buildMapChatSystemPrompt({
      mode: 'diplomatic_cable',
      customModes,
      customInstructions: 'Never mention rail gauge in centimeters; use kilometers only.',
      stylePrefs: {
        freeform: true,
        verbosity: 'concise',
        includeGroundRules: false,
      },
    });

    expect(prompt.toLowerCase()).toContain('diplomatic cable');
    expect(prompt).toContain('understated diplomatic attaché');
    expect(prompt).toContain('Never mention rail gauge in centimeters');
    expect(prompt.toLowerCase()).toContain('crisp and tight');
    expect(prompt).not.toContain('canonical ground');
  });

  it('generates distinct Offline Story Desk drafts across all 5 built-in modes + custom modes', () => {
    const world = buildSeedWorld();
    const age = world.ages[0];
    const modes = ['casual', 'war_report', 'narrative', 'in_universe', 'coauthor'] as const;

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
      expect(draft.length).toBeGreaterThan(120);
      const { title, excerpt } = extractTitleAndExcerptFromMarkdown(draft, 'Fallback Title');
      expect(title.length).toBeGreaterThan(3);
      expect(excerpt.length).toBeGreaterThan(10);

      if (mode === 'war_report') {
        expect(draft).toContain('WAR REPORT //');
      }
      if (mode === 'narrative') {
        expect(draft).not.toContain('Continuity & Craft Notes');
      }
      if (mode === 'casual') {
        expect(draft).not.toContain('### 1.');
      }
    }

    const starters = buildModeStarterPrompts({
      world,
      activeAgeId: age.id,
      anchor: [26.6, 41.4],
      targetYear: age.meta.year,
      radiusKm: 240,
      mode: 'war_report',
      voice: 'compact_command',
    });
    expect(starters.length).toBeGreaterThanOrEqual(3);
  });

  it('preserves branch lineage and editedAt timestamps across thread record conversion', () => {
    const sampleTalk: SavedMapTalk = {
      id: 'talk-branch-1',
      worldId: 'world-thrace',
      title: 'Maritsa Offensive · Branch',
      placeName: 'Adrianople',
      anchor: [26.55, 41.67],
      targetYear: 124,
      radiusKm: 250,
      startingAgeId: 'age-124',
      startingAgeName: 'Year 124',
      startingYear: 124,
      mode: 'war_report',
      parentThreadId: 'talk-root-1',
      parentThreadTitle: 'Maritsa Offensive',
      branchedFromMessageId: 'msg-2',
      messages: [
        {
          id: 'msg-1',
          role: 'user',
          text: 'Give me a sitrep on the bridgehead.',
          createdAt: '2026-12-26T10:00:00.000Z',
          editedAt: '2026-12-26T10:02:00.000Z',
          mode: 'war_report',
        },
        {
          id: 'msg-2',
          role: 'assistant',
          text: 'WAR REPORT // Bridgehead holds.',
          createdAt: '2026-12-26T10:00:05.000Z',
          mode: 'war_report',
          source: 'offline_desk',
        },
      ],
      heldProposals: [],
      updatedAt: '2026-12-26T10:02:00.000Z',
    };

    const record = talkToThreadRecord(sampleTalk);
    expect(record.parentThreadId).toBe('talk-root-1');
    expect(record.parentThreadTitle).toBe('Maritsa Offensive');
    expect(record.branchedFromMessageId).toBe('msg-2');
    expect(record.messages[0].editedAt).toBe('2026-12-26T10:02:00.000Z');

    const roundTrip = threadRecordToTalk(record, 'world-thrace');
    expect(roundTrip.parentThreadId).toBe('talk-root-1');
    expect(roundTrip.parentThreadTitle).toBe('Maritsa Offensive');
    expect(roundTrip.branchedFromMessageId).toBe('msg-2');
    expect(roundTrip.messages[0].editedAt).toBe('2026-12-26T10:02:00.000Z');
  });
});
