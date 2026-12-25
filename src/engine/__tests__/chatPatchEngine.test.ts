import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import {
  buildJsonPatchTemplates,
  buildOfflineCoAuthorPatch,
  exportEntityToJson,
  extractPatchBlocksFromMarkdown,
  parseFlexiblePatchJson,
} from '../chatPatchEngine';
import { applyAtlasCommand, describeCommand } from '../commandBus';
import { buildMapChatContext, buildMapChatSystemPrompt } from '../mapChatContext';

describe('Chat Patch Engine & Extended Command Bus', () => {
  const seed = buildSeedWorld();
  const age = seed.ages.find((a) => a.id === seed.activeAgeId)!;
  const anchor: [number, number] = [26.55, 41.67];

  it('applies UPDATE_UNIT, UPDATE_NODE, and DELETE_ENTITY cleanly with edge cleanup', () => {
    const unit = age.units[0];
    const node = age.nodes[0];
    expect(unit).toBeDefined();
    expect(node).toBeDefined();

    // Update unit
    const uCmd = {
      type: 'UPDATE_UNIT' as const,
      payload: { id: unit.id, patch: { strength: '99%', notes: 'Refitted in Thrace' } },
    };
    expect(describeCommand(uCmd)).toContain('Update unit');
    const afterU = applyAtlasCommand(seed, uCmd).world;
    const updatedUnit = afterU.ages.find((a) => a.id === seed.activeAgeId)!.units.find((u) => u.id === unit.id)!;
    expect(updatedUnit.strength).toBe('99%');
    expect(updatedUnit.notes).toBe('Refitted in Thrace');

    // Update node
    const afterN = applyAtlasCommand(afterU, {
      type: 'UPDATE_NODE',
      payload: { id: node.id, patch: { notes: 'Fortified perimeter', tier: 1 } },
    }).world;
    const updatedNode = afterN.ages.find((a) => a.id === seed.activeAgeId)!.nodes.find((n) => n.id === node.id)!;
    expect(updatedNode.notes).toBe('Fortified perimeter');
    expect(updatedNode.tier).toBe(1);

    // Add edge then delete unit -> edge should also be cleaned up
    const withEdge = applyAtlasCommand(afterN, {
      type: 'ADD_EDGE',
      payload: {
        fromKind: 'unit',
        fromId: unit.id,
        toKind: 'node',
        toId: node.id,
        relation: 'defends',
      },
    }).world;
    const afterDel = applyAtlasCommand(withEdge, {
      type: 'DELETE_ENTITY',
      payload: { kind: 'unit', id: unit.id },
    }).world;
    const finalAge = afterDel.ages.find((a) => a.id === seed.activeAgeId)!;
    expect(finalAge.units.some((u) => u.id === unit.id)).toBe(false);
    expect((finalAge.edges || []).some((e) => e.fromId === unit.id || e.toId === unit.id)).toBe(false);
  });

  it('round-trips exported entity JSON into an in-place UPDATE with field diffs', () => {
    const unit = age.units[0];
    const exported = exportEntityToJson(age, 'unit', unit.id);
    expect(exported).toBeTruthy();

    const editedObj = JSON.parse(exported!);
    editedObj.strength = '82%';
    editedObj.notes = 'Redeployed to Maritsa line';

    const parsed = parseFlexiblePatchJson(JSON.stringify(editedObj), age, anchor);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ops).toHaveLength(1);
    expect(parsed.ops[0].action).toBe('update');
    expect(parsed.ops[0].command?.type).toBe('UPDATE_UNIT');
    expect(parsed.ops[0].diffs?.some((d) => d.field === 'strength' && d.after === '82%')).toBe(true);
    expect(parsed.ops[0].diffs?.some((d) => d.field === 'notes')).toBe(true);
  });

  it('parses bundle objects, raw new nodes, and coordinate-free ManifestRecipes', () => {
    const bundle = {
      units: [{ label: '3rd Cavalry Screen', side: 'compact', type: 'mech', lon: 26.4, lat: 41.5 }],
      nodes: [{ name: 'Maritsa Crossing Battery', category: 'fort', faction: 'compact', lon: 26.6, lat: 41.7 }],
    };
    const res1 = parseFlexiblePatchJson(JSON.stringify(bundle), age, anchor);
    expect(res1.errors).toEqual([]);
    expect(res1.ops).toHaveLength(2);
    expect(res1.ops[0].command?.type).toBe('PLACE_UNIT');
    expect(res1.ops[1].command?.type).toBe('PLACE_NODE');

    const recipeJson = JSON.stringify({
      recipe: {
        label: 'Coastal Watch Mast',
        entity: 'node',
        nodeCategory: 'site',
        count: 1,
        anchor: 'coast',
        minKm: 20,
        maxKm: 95,
      },
    });
    const res2 = parseFlexiblePatchJson(recipeJson, age, anchor, 'compact');
    expect(res2.errors).toEqual([]);
    expect(res2.ops).toHaveLength(1);
    expect(res2.ops[0].action).toBe('manifest');
    expect(res2.ops[0].recipes?.length).toBe(1);
    expect(res2.ops[0].previewCoord).toBeDefined();
  });

  it('extracts atlas-patch fences from assistant markdown and strips them from prose', () => {
    const md = [
      '## Frontier Reinforcement',
      'We should station a fresh garrison covering the crossing.',
      '',
      '```atlas-patch',
      JSON.stringify([
        {
          type: 'PLACE_UNIT',
          payload: {
            label: 'Crossing Guard Battalion',
            side: 'compact',
            type: 'garrison',
            echelon: 'Battalion',
            strength: '100%',
            lon: 26.55,
            lat: 41.67,
            notes: 'Covers Maritsa bridgehead.',
          },
        },
      ]),
      '```',
    ].join('\n');

    const extracted = extractPatchBlocksFromMarkdown(md, age, anchor);
    expect(extracted.ops).toHaveLength(1);
    expect(extracted.ops[0].label).toBe('Crossing Guard Battalion');
    expect(extracted.displayMarkdown).not.toContain('```atlas-patch');
    expect(extracted.displayMarkdown).toContain('Frontier Reinforcement');
  });

  it('synthesizes offline co-author approval patches for pinned updates and /expand', () => {
    const unit = age.units[0];
    const reply1 = buildOfflineCoAuthorPatch({
      prompt: 'Strengthen and upgrade the pinned unit',
      age,
      anchor,
      placeName: 'Edirne',
      pinnedEntities: [{ kind: 'unit', id: unit.id, label: unit.label }],
    });
    expect(reply1).toBeTruthy();
    const ext1 = extractPatchBlocksFromMarkdown(reply1!, age, anchor);
    expect(ext1.ops.some((o) => o.command?.type === 'UPDATE_UNIT' && o.targetId === unit.id)).toBe(true);

    const reply2 = buildOfflineCoAuthorPatch({
      prompt: '/expand build a forward fort and supply depot here',
      age,
      anchor,
      placeName: 'Edirne',
      pinnedEntities: [],
    });
    expect(reply2).toBeTruthy();
    const ext2 = extractPatchBlocksFromMarkdown(reply2!, age, anchor);
    expect(ext2.ops.length).toBeGreaterThanOrEqual(2);
  });

  it('includes entity IDs, pinned JSON snapshots, and atlas-patch rules in chat context', () => {
    const unit = age.units[0];
    const snap = exportEntityToJson(age, 'unit', unit.id)!;
    const sys = buildMapChatSystemPrompt({ mode: 'discuss', allowMapPatches: true, pinnedJsonCount: 1 });
    expect(sys).toContain('atlas-patch');
    expect(sys).toContain('PINNED ENTITY JSON (1)');

    const ctx = buildMapChatContext({
      world: seed,
      anchor: [unit.lon, unit.lat],
      targetYear: age.meta.year,
      radiusKm: 250,
      history: [],
      activeAgeId: age.id,
      allowMapPatches: true,
      pinnedJsonSnapshots: [{ kind: 'unit', id: unit.id, label: unit.label, json: snap }],
    });
    expect(ctx.contextBlock).toContain('PINNED ENTITY JSON SNAPSHOTS');
    expect(ctx.contextBlock).toContain(`id=${unit.id}`);

    const tpls = buildJsonPatchTemplates(anchor, age, { kind: 'unit', id: unit.id });
    expect(tpls.some((t) => t.id === 'edit-selected')).toBe(true);
  });
});
