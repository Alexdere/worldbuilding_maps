import { describe, expect, it } from 'vitest';
import { buildSeedWorld } from '../../data/seedWorld';
import {
  analyzeGroupRelations,
  analyzeNetworkBottlenecks,
  analyzeSupplyNetwork,
  autoWireRelations,
  buildCommandHierarchy,
  findLogisticsPath,
  RELATION_META,
} from '../graph';
import {
  computeCanonicalId,
  detectDuplicateClusters,
  diffAges,
  ensureCanonicalIds,
  findEntityLineage,
  linkCoLocatedStack,
  lintAgeCanon,
  mergeDuplicateEntities,
  normalizeEntityName,
  propagateEntityAcrossAges,
} from '../identity';
import { auditAgeIntegrity } from '../invariants';
import { DEFAULT_GROWTH_CONFIG, parseNumericStrength } from '../math';
import type { AgeEra, MapNode, MilitaryUnit, RelationType } from '../types';

function makeBaseAge(overrides: Partial<AgeEra> = {}): AgeEra {
  const year = overrides.meta?.year ?? 124;
  return {
    id: overrides.id ?? 'age-test',
    name: overrides.name ?? `Year ${year}`,
    eraLabel: overrides.eraLabel ?? `Y${year}`,
    summary: overrides.summary ?? 'Test age',
    meta: {
      title: 'Test Theater',
      turnLabel: `Year ${year}`,
      year,
      season: 'spring',
      scripTrust: 6,
      notes: '',
      ...(overrides.meta || {}),
    },
    growth: { ...DEFAULT_GROWTH_CONFIG, anchorYear: year, ...(overrides.growth || {}) },
    turns: overrides.turns ?? [],
    activeTurnIndex: overrides.activeTurnIndex ?? 0,
    units: overrides.units ?? [],
    nodes: overrides.nodes ?? [],
    lines: overrides.lines ?? [],
    zones: overrides.zones ?? [],
    groups: overrides.groups ?? [],
    edges: overrides.edges ?? [],
    coupledFronts: overrides.coupledFronts ?? [],
    powers: overrides.powers ?? [],
    regions: overrides.regions ?? [],
  };
}

function makeUnit(overrides: Partial<MilitaryUnit> & { id: string; label: string }): MilitaryUnit {
  return {
    side: 'compact',
    type: 'inf',
    echelon: 'XX',
    lon: 26.0,
    lat: 42.0,
    ...overrides,
  };
}

function makeNode(overrides: Partial<MapNode> & { id: string; name: string }): MapNode {
  return {
    category: 'place',
    lon: 26.0,
    lat: 42.0,
    ...overrides,
  };
}

describe('parseNumericStrength (math.ts)', () => {
  it('parses comma-formatted personnel strings into thousands', () => {
    const u = makeUnit({ id: 'u1', label: 'Brigade', strength: '8,500' });
    expect(parseNumericStrength(u)).toBe(8.5);
  });

  it('parses naval hull tallies like "3 CV · 4 CA · 12 DD"', () => {
    const u = makeUnit({
      id: 'u2',
      label: 'Aegean Fleet',
      type: 'naval',
      strength: '3 CV · 4 CA · 12 DD',
    });
    // 3*2.4 + 4*1.1 + 12*0.45 = 7.2 + 4.4 + 5.4 = 17.0
    expect(parseNumericStrength(u)).toBe(17);
  });

  it('parses HQ personnel strings with k suffix like "HQ · 155k theatre"', () => {
    const u = makeUnit({
      id: 'u3',
      label: 'I Legion HQ',
      type: 'hq',
      strength: 'HQ · 155k theatre',
    });
    expect(parseNumericStrength(u)).toBe(155);
  });

  it('prefers explicit numericStrength when set', () => {
    const u = makeUnit({
      id: 'u4',
      label: 'Reserve Corps',
      strength: '8,500',
      numericStrength: 24.5,
    });
    expect(parseNumericStrength(u)).toBe(24.5);
  });
});

describe('Identity Engine: normalization, canonical IDs, deduplication & stacks', () => {
  it('normalizes diacritics, year prefixes, parentheses, and punctuation', () => {
    expect(normalizeEntityName('y138-Uman')).toBe('uman');
    expect(normalizeEntityName('y142-Turkish 1st Army (North)')).toBe('turkish 1st army');
    expect(normalizeEntityName('Nesebâr')).toBe('nesebar');
    expect(normalizeEntityName('Green Node (older map)')).toBe('green node');
    expect(normalizeEntityName('  Blue-X —  East  ')).toBe('blue x east');
    expect(normalizeEntityName('(Draft Only)')).toBe('draft only');
  });

  it('computes deterministic readable canonical IDs and idempotently stamps missing ones', () => {
    expect(computeCanonicalId('node', 'Uman', 30.22, 48.75)).toBe('canon:node:uman:30_2:48_8');
    expect(computeCanonicalId('node', 'Uman', 30.22, 48.75, 'place')).toBe(
      'canon:node:uman:30_2:48_8'
    );
    expect(computeCanonicalId('node', 'Green Node', 8.8, 24.2, 'base')).toBe(
      'canon:node:green-node:8_8:24_2:base'
    );
    expect(computeCanonicalId('unit', 'Turkish 1st Army')).toBe('canon:unit:turkish-1st-army');

    const age = makeBaseAge({
      nodes: [
        makeNode({ id: 'n1', name: 'Uman', lon: 30.22, lat: 48.75 }),
        makeNode({
          id: 'n2',
          name: 'Custom Fort',
          category: 'fort',
          lon: 26.5,
          lat: 41.8,
          canonicalId: 'canon:custom:fort-alpha',
        }),
      ],
      units: [makeUnit({ id: 'u1', label: 'Turkish 1st Army', side: 'turkey' })],
    });

    const first = ensureCanonicalIds(age);
    expect(first.assignedCount).toBe(2);
    expect(first.age.nodes.find((n) => n.id === 'n1')?.canonicalId).toBe(
      'canon:node:uman:30_2:48_8'
    );
    // Existing explicit canonicalId MUST be preserved
    expect(first.age.nodes.find((n) => n.id === 'n2')?.canonicalId).toBe(
      'canon:custom:fort-alpha'
    );
    expect(first.age.units[0].canonicalId).toBe('canon:unit:turkish-1st-army');

    // Second pass is strictly idempotent
    const second = ensureCanonicalIds(first.age);
    expect(second.assignedCount).toBe(0);
    expect(second.age).toBe(first.age);
  });

  it('detects both mergeable duplicates and co-located multi-role stacks, choosing the richest primary', () => {
    const age = makeBaseAge({
      nodes: [
        // Exact name duplicate within 28 km (~10 km apart)
        makeNode({
          id: 'uman-weak',
          name: 'y138-Uman',
          category: 'place',
          lon: 30.22,
          lat: 48.75,
          tier: 2,
          reviewStatus: 'unsure',
        }),
        makeNode({
          id: 'uman-rich',
          name: 'Uman',
          category: 'place',
          lon: 30.32,
          lat: 48.78,
          tier: 0,
          localPlanId: 'plan-uman',
          notes: 'Major logistics hub in southern Ukraine.',
          reviewStatus: 'canon',
        }),
        // Co-located multi-role stack (Green Node as place + base + story + fourthSeal)
        makeNode({
          id: 'gn-place',
          name: 'Green Node',
          category: 'place',
          lon: 8.8,
          lat: 24.2,
          tier: 1,
          reviewStatus: 'canon',
          notes: 'Desert hub.',
        }),
        makeNode({
          id: 'gn-base',
          name: 'Green Node QRF Base',
          category: 'base',
          lon: 8.8,
          lat: 24.2,
          localPlanId: 'plan-green-node',
          reviewStatus: 'canon',
        }),
        makeNode({
          id: 'gn-story',
          name: 'Green Node — The Quiet Night',
          category: 'story',
          lon: 8.81,
          lat: 24.2,
        }),
        makeNode({
          id: 'gn-seal',
          name: 'Green Node Seal',
          category: 'fourthSeal',
          lon: 8.8,
          lat: 24.21,
        }),
      ],
      units: [
        makeUnit({ id: 'u-a', label: 'y142-1st Guards', lon: 25.0, lat: 42.0, notes: '' }),
        makeUnit({
          id: 'u-b',
          label: '1st Guards',
          lon: 25.05,
          lat: 42.02,
          reviewStatus: 'canon',
          notes: 'Veteran mechanized division with full artillery park.',
        }),
      ],
    });

    const clusters = detectDuplicateClusters(age);

    const umanCluster = clusters.find((c) => c.memberIds.includes('uman-rich'));
    expect(umanCluster).toBeDefined();
    expect(umanCluster!.kind).toBe('node');
    expect(umanCluster!.reason).toBe('exact_name_near');
    expect(umanCluster!.suggestedAction).toBe('merge');
    expect(umanCluster!.primaryId).toBe('uman-rich');

    const greenStack = clusters.find((c) => c.reason === 'co_located_multi_role');
    expect(greenStack).toBeDefined();
    expect(greenStack!.suggestedAction).toBe('link_same_place');
    expect(greenStack!.alreadyLinked).toBe(false);
    expect(greenStack!.memberIds).toHaveLength(4);
    expect(greenStack!.categories).toEqual(['base', 'fourthSeal', 'place', 'story']);
    // gn-base has localPlanId, so it is ranked as richest primary
    expect(greenStack!.primaryId).toBe('gn-base');

    const unitCluster = clusters.find((c) => c.kind === 'unit');
    expect(unitCluster).toBeDefined();
    expect(unitCluster!.reason).toBe('exact_name_near');
    expect(unitCluster!.primaryId).toBe('u-b');
  });

  it('merges duplicates while preserving metrics/aliases/notes and rewiring edges, groups, and turns with zero orphans', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({
          id: 'n-primary',
          name: 'Uman',
          category: 'depot',
          lon: 30.22,
          lat: 48.75,
          notes: 'Primary railhead.',
          basePop: 120,
        }),
        makeNode({
          id: 'n-dup',
          name: 'Uman Rail Depot',
          category: 'depot',
          lon: 30.23,
          lat: 48.75,
          notes: 'Fuel storage annex.',
          aliases: ['Uman Junction'],
          localPlanId: 'plan-uman-depot',
          baseOutput: 85,
        }),
        makeNode({
          id: 'n-other',
          name: 'Odesa Port',
          category: 'base',
          lon: 30.72,
          lat: 46.48,
        }),
      ],
      units: [
        makeUnit({ id: 'u1', label: '1st Div', lon: 30.25, lat: 48.7, groupId: 'g1' }),
        makeUnit({
          id: 'u1-dup',
          label: '1st Infantry Div',
          lon: 30.26,
          lat: 48.7,
          numericStrength: 14.5,
          notes: 'Absorbed reserve draft.',
          groupId: 'g1',
        }),
      ],
      groups: [
        {
          id: 'g1',
          name: 'Eastern Corps',
          kind: 'formation',
          side: 'compact',
          members: [
            { kind: 'node', id: 'n-dup' },
            { kind: 'unit', id: 'u1' },
            { kind: 'unit', id: 'u1-dup' },
          ],
          collapsed: false,
        },
      ],
      edges: [
        // Absorbed node supplies unit -> must rewire to n-primary
        {
          id: 'e1',
          relation: 'supplies',
          fromKind: 'node',
          fromId: 'n-dup',
          toKind: 'unit',
          toId: 'u1',
        },
        // Edge between absorbed and primary -> becomes self-loop, must be cleaned by repairAgeIntegrity
        {
          id: 'e2',
          relation: 'same_place',
          fromKind: 'node',
          fromId: 'n-dup',
          toKind: 'node',
          toId: 'n-primary',
        },
        // Duplicate incoming edge after merge -> one must be deduplicated
        {
          id: 'e3',
          relation: 'supplies',
          fromKind: 'node',
          fromId: 'n-other',
          toKind: 'node',
          toId: 'n-primary',
        },
        {
          id: 'e4',
          relation: 'supplies',
          fromKind: 'node',
          fromId: 'n-other',
          toKind: 'node',
          toId: 'n-dup',
        },
        // Unit edge touching absorbed unit -> rewires to u1
        {
          id: 'e5',
          relation: 'defends',
          fromKind: 'unit',
          fromId: 'u1-dup',
          toKind: 'node',
          toId: 'n-other',
        },
      ],
      turns: [
        {
          id: 't1',
          label: 'Turn 1',
          seasonLabel: 'summer',
          notes: '',
          createdAt: '2026-01-01T00:00:00Z',
          unitPositions: { 'u1-dup': [30.4, 48.8] },
          unitStrengths: { 'u1-dup': '13.2k' },
          linePts: {},
          coupledFrontArcs: {},
        },
      ],
    });

    const nodeRes = mergeDuplicateEntities(age, 'node', 'n-primary', ['n-dup']);
    expect(nodeRes.mergedCount).toBe(1);
    expect(nodeRes.rewiredEdges).toBe(3);
    expect(nodeRes.rewiredGroups).toBe(1);

    const mergedNode = nodeRes.age.nodes.find((n) => n.id === 'n-primary')!;
    expect(mergedNode).toBeDefined();
    expect(nodeRes.age.nodes.some((n) => n.id === 'n-dup')).toBe(false);
    expect(mergedNode.localPlanId).toBe('plan-uman-depot');
    expect(mergedNode.basePop).toBe(120);
    expect(mergedNode.baseOutput).toBe(85);
    expect(mergedNode.aliases).toContain('Uman Rail Depot');
    expect(mergedNode.aliases).toContain('Uman Junction');
    expect(mergedNode.mergedFromIds).toEqual(['n-dup']);
    expect(mergedNode.notes).toContain('Primary railhead.');
    expect(mergedNode.notes).toContain('Fuel storage annex.');
    expect(mergedNode.canonicalId).toBe('canon:node:uman:30_2:48_8:depot');
    expect(mergedNode.groupId).toBe('g1');

    // Now also merge duplicate unit and verify turn deltas & edges
    const unitRes = mergeDuplicateEntities(nodeRes.age, 'unit', 'u1', ['u1-dup']);
    expect(unitRes.mergedCount).toBe(1);
    expect(unitRes.rewiredEdges).toBe(1);
    expect(unitRes.rewiredGroups).toBe(1);

    const mergedUnit = unitRes.age.units.find((u) => u.id === 'u1')!;
    expect(mergedUnit.numericStrength).toBe(14.5);
    expect(mergedUnit.aliases).toContain('1st Infantry Div');
    expect(unitRes.age.turns[0].unitPositions['u1']).toEqual([30.4, 48.8]);
    expect(unitRes.age.turns[0].unitPositions['u1-dup']).toBeUndefined();
    expect(unitRes.age.turns[0].unitStrengths['u1']).toBe('13.2k');

    // Audit integrity: ZERO orphans, self-loops, duplicates, or group desyncs!
    const audit = auditAgeIntegrity(unitRes.age);
    expect(audit.orphanEdgeIds).toEqual([]);
    expect(audit.selfLoopEdgeIds).toEqual([]);
    expect(audit.duplicateEdgeIds).toEqual([]);
    expect(audit.brokenGroupMemberCount).toBe(0);
    expect(audit.groupIdDesyncCount).toBe(0);
    expect(audit.staleTurnDeltaKeyCount).toBe(0);
  });

  it('links co-located stacks via deduplicated same_place edges and shared canonical stem', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({ id: 'gn-place', name: 'Green Node', category: 'place', lon: 8.8, lat: 24.2 }),
        makeNode({ id: 'gn-base', name: 'Green Node Base', category: 'base', lon: 8.8, lat: 24.2 }),
        makeNode({
          id: 'gn-seal',
          name: 'Green Node Seal',
          category: 'fourthSeal',
          lon: 8.8,
          lat: 24.2,
        }),
      ],
    });

    const linked = linkCoLocatedStack(age, 'gn-place', ['gn-base', 'gn-seal']);
    expect(linked.addedEdges).toBe(2);
    expect(linked.age.edges.filter((e) => e.relation === 'same_place')).toHaveLength(2);

    const pCanon = linked.age.nodes.find((n) => n.id === 'gn-place')?.canonicalId;
    const bCanon = linked.age.nodes.find((n) => n.id === 'gn-base')?.canonicalId;
    const sCanon = linked.age.nodes.find((n) => n.id === 'gn-seal')?.canonicalId;
    expect(pCanon).toBe('canon:node:green-node:8_8:24_2');
    expect(bCanon).toBe('canon:node:green-node:8_8:24_2:base');
    expect(sCanon).toBe('canon:node:green-node:8_8:24_2:fourthSeal');

    // Re-running detectDuplicateClusters now reports alreadyLinked: true
    const clusters = detectDuplicateClusters(linked.age);
    const stack = clusters.find((c) => c.reason === 'co_located_multi_role');
    expect(stack?.alreadyLinked).toBe(true);

    // Calling linkCoLocatedStack again is idempotent
    const second = linkCoLocatedStack(linked.age, 'gn-place', ['gn-base', 'gn-seal']);
    expect(second.addedEdges).toBe(0);
  });
});

describe('Cross-Age Entity Lineage, Propagation, Diff & Canon Linter', () => {
  const age110 = makeBaseAge({
    id: 'age-y110',
    name: 'Year 110',
    meta: { title: 'Y110', turnLabel: 'Y110', year: 110, season: 'spring', scripTrust: 6, notes: '' },
    nodes: [
      makeNode({
        id: 'place-uman',
        name: 'Uman',
        lon: 30.22,
        lat: 48.75,
        faction: 'compact',
        canonicalId: 'canon:node:uman:30_2:48_8',
      }),
      makeNode({ id: 'old-outpost', name: 'Desert Outpost', lon: 12.0, lat: 28.0 }),
    ],
    units: [
      makeUnit({
        id: 'u-1st',
        label: '1st Legion',
        lon: 26.0,
        lat: 42.0,
        strength: '12k',
      }),
    ],
  });

  const age138 = makeBaseAge({
    id: 'age-y138',
    name: 'Year 138',
    meta: { title: 'Y138', turnLabel: 'Y138', year: 138, season: 'autumn', scripTrust: 5, notes: '' },
    nodes: [
      makeNode({
        id: 'y138-uman',
        name: 'y138-Uman',
        lon: 30.24,
        lat: 48.76,
        faction: 'compact',
      }),
      makeNode({ id: 'new-fort', name: 'Perekop Wall', category: 'fort', lon: 33.7, lat: 46.15 }),
    ],
    units: [
      makeUnit({
        id: 'u-1st',
        label: '1st Legion',
        lon: 27.5,
        lat: 42.3,
        strength: '18k',
      }),
    ],
  });

  const age124 = makeBaseAge({
    id: 'age-y124',
    name: 'Year 124',
    meta: { title: 'Y124', turnLabel: 'Y124', year: 124, season: 'spring', scripTrust: 6, notes: '' },
    nodes: [
      makeNode({
        id: 'place-uman',
        name: 'Uman',
        lon: 30.22,
        lat: 48.75,
        faction: 'compact',
      }),
    ],
    units: [],
  });

  it('finds cross-age lineage sorted by year ascending with exact confidence tiers', () => {
    const queryNode = age110.nodes[0]; // has canonicalId & id 'place-uman'
    // Pass ages unsorted to verify sorting by year ascending
    const hits = findEntityLineage([age138, age110, age124], 'node', queryNode);

    expect(hits.map((h) => h.year)).toEqual([110, 124, 138]);
    expect(hits[0].matchConfidence).toBe('canonical');
    expect(hits[1].matchConfidence).toBe('id');
    expect(hits[2].matchConfidence).toBe('name_geo');
    expect(hits[2].entityId).toBe('y138-uman');
  });

  it('propagates coordinates, notes, and canonicalId across matching lineage entities in other ages', () => {
    const updatedSource110: AgeEra = {
      ...age110,
      nodes: age110.nodes.map((n) =>
        n.id === 'place-uman'
          ? { ...n, lon: 30.225, lat: 48.755, notes: 'Verified coordinates.' }
          : n
      ),
    };

    const prop = propagateEntityAcrossAges(
      [updatedSource110, age124, age138],
      'age-y110',
      'node',
      'place-uman',
      { fields: ['coords', 'notes', 'canonicalId'] }
    );

    expect(prop.updatedAges).toBe(2);
    expect(prop.updatedEntities).toBe(2);

    const y138Uman = prop.ages
      .find((a) => a.id === 'age-y138')!
      .nodes.find((n) => n.id === 'y138-uman')!;
    expect(y138Uman.lon).toBe(30.225);
    expect(y138Uman.lat).toBe(48.755);
    expect(y138Uman.notes).toBe('Verified coordinates.');
    expect(y138Uman.canonicalId).toBe('canon:node:uman:30_2:48_8');
    // Name was NOT in fields, so y138-Uman keeps its name
    expect(y138Uman.name).toBe('y138-Uman');
  });

  it('diffs two ages accurately classifying added, removed, moved, changed, and unchanged entities', () => {
    const fromAge = makeBaseAge({
      id: 'age-a',
      name: 'Age A',
      meta: { title: 'A', turnLabel: 'A', year: 124, season: 'spring', scripTrust: 6, notes: '' },
      nodes: [
        makeNode({ id: 'n-stay', name: 'Sofia', lon: 23.32, lat: 42.7, faction: 'compact' }),
        makeNode({ id: 'n-chg', name: 'Edirne', lon: 26.56, lat: 41.68, faction: 'turkey' }),
        makeNode({ id: 'n-rm', name: 'Old Camp', lon: 25.0, lat: 41.5 }),
      ],
      units: [
        makeUnit({ id: 'u-move', label: 'I Corps', lon: 25.0, lat: 42.0, strength: '12k' }),
      ],
      lines: [
        {
          id: 'l-unchanged',
          category: 'rail',
          label: 'Sofia–Plovdiv Rail',
          pts: [
            [23.32, 42.7],
            [24.75, 42.14],
          ],
        },
      ],
      zones: [
        {
          id: 'z-chg',
          category: 'zone',
          label: 'Thrace Sector',
          side: 'turkey',
          center: [26.6, 41.7],
        },
      ],
    });

    const toAge = makeBaseAge({
      id: 'age-b',
      name: 'Age B',
      meta: { title: 'B', turnLabel: 'B', year: 138, season: 'autumn', scripTrust: 5, notes: '' },
      nodes: [
        makeNode({ id: 'n-stay', name: 'Sofia', lon: 23.32, lat: 42.7, faction: 'compact' }),
        makeNode({ id: 'n-chg', name: 'Edirne', lon: 26.56, lat: 41.68, faction: 'compact' }),
        makeNode({ id: 'n-add', name: 'New Railhead', category: 'depot', lon: 27.0, lat: 42.5 }),
      ],
      units: [
        makeUnit({ id: 'u-move', label: 'I Corps', lon: 26.8, lat: 41.9, strength: '12k' }),
      ],
      lines: [
        {
          id: 'l-unchanged',
          category: 'rail',
          label: 'Sofia–Plovdiv Rail',
          pts: [
            [23.32, 42.7],
            [24.75, 42.14],
          ],
        },
      ],
      zones: [
        {
          id: 'z-chg',
          category: 'zone',
          label: 'Thrace Sector',
          side: 'compact',
          center: [26.6, 41.7],
        },
      ],
    });

    const report = diffAges(fromAge, toAge);
    expect(report.counts.added).toBe(1);
    expect(report.counts.removed).toBe(1);
    expect(report.counts.moved).toBe(1);
    expect(report.counts.changed).toBe(2); // Edirne faction + Thrace Sector faction
    expect(report.counts.unchanged).toBe(2); // Sofia + rail line

    expect(report.entries.find((e) => e.id === 'n-add')?.status).toBe('added');
    expect(report.entries.find((e) => e.id === 'n-rm')?.status).toBe('removed');

    const movedUnit = report.entries.find((e) => e.id === 'u-move');
    expect(movedUnit?.status).toBe('moved');
    expect((movedUnit?.distanceKm || 0)).toBeGreaterThan(100);

    const changedNode = report.entries.find((e) => e.id === 'n-chg');
    expect(changedNode?.status).toBe('changed');
    expect(changedNode?.changes.some((c) => c.includes('faction'))).toBe(true);
  });

  it('lints canon health issues across duplicates, orphan edges, review flags, unsupplied units, and unlinked formations', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({
          id: 'n-major',
          name: 'Grand Citadel',
          category: 'fort',
          tier: 0,
          lon: 26.0,
          lat: 42.0,
          reviewStatus: 'rework',
        }),
        makeNode({
          id: 'n-dup1',
          name: 'Varna',
          category: 'place',
          lon: 27.91,
          lat: 43.21,
          notes: 'Port',
        }),
        makeNode({
          id: 'n-dup2',
          name: 'Varna',
          category: 'place',
          lon: 27.92,
          lat: 43.21,
        }),
      ],
      units: [
        // Far away from any friendly hub -> unsupplied
        makeUnit({ id: 'u-far', label: 'Lost Battalion', side: 'compact', lon: 10.0, lat: 20.0 }),
      ],
      groups: [
        {
          id: 'g-unlinked',
          name: 'Unwired Division',
          kind: 'formation',
          side: 'compact',
          members: [{ kind: 'unit', id: 'u-far' }],
          collapsed: false,
        },
      ],
      edges: [
        {
          id: 'e-orphan',
          relation: 'supplies',
          fromKind: 'node',
          fromId: 'missing-node',
          toKind: 'unit',
          toId: 'u-far',
        },
      ],
    });

    const issues = lintAgeCanon(age);
    const codes = new Set(issues.map((i) => i.code));
    expect(codes.has('orphan_edge')).toBe(true);
    expect(codes.has('duplicate_cluster')).toBe(true);
    expect(codes.has('unsure_review')).toBe(true);
    expect(codes.has('missing_notes_major')).toBe(true);
    expect(codes.has('unsupplied_unit')).toBe(true);
    expect(codes.has('unlinked_formation')).toBe(true);
    expect(codes.has('isolated_node')).toBe(true);
    // Errors sort first
    expect(issues[0].severity).toBe('error');
  });
});

describe('Graph Engine: RELATION_META, multi-modal Dijkstra, bottlenecks, command trees, groups & auto-wire', () => {
  it('defines RELATION_META for all 10 RelationType values', () => {
    const expectedTypes: RelationType[] = [
      'supplies',
      'commands',
      'defends',
      'produces_for',
      'allied_with',
      'contested_by',
      'garrisons',
      'controls',
      'part_of',
      'same_place',
    ];
    for (const rel of expectedTypes) {
      expect(RELATION_META[rel]).toBeDefined();
      expect(RELATION_META[rel].short).toBeTruthy();
      expect(RELATION_META[rel].color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(RELATION_META.garrisons).toMatchObject({ color: '#5298b8', dashed: false, short: 'GAR' });
    expect(RELATION_META.controls).toMatchObject({ color: '#b8914a', dashed: false, short: 'CTL' });
    expect(RELATION_META.part_of).toMatchObject({ color: '#8d7bb8', dashed: true, short: 'PRT' });
    expect(RELATION_META.same_place).toMatchObject({ color: '#9a9488', dashed: true, short: 'LOC' });
  });

  it('finds optimal multi-modal logistics path preferring cheaper rail over shorter road with continuous waypoints', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({ id: 'n-west', name: 'Sofia', lon: 25.0, lat: 42.0, faction: 'compact' }),
        makeNode({ id: 'n-mid', name: 'Stara Zagora', lon: 26.5, lat: 42.4, faction: 'compact' }),
        makeNode({ id: 'n-east', name: 'Burgas', lon: 28.0, lat: 42.0, faction: 'compact' }),
        makeNode({ id: 'n-island', name: 'Isolated Isle', lon: 15.0, lat: 35.0 }),
      ],
      lines: [
        // Direct road: ~248 km -> cost ~248
        {
          id: 'line-road',
          category: 'route',
          subtype: 'road',
          label: 'Direct Highway',
          pts: [
            [25.0, 42.0],
            [28.0, 42.0],
          ],
        },
        // Slightly longer curved rail via Stara Zagora: ~265 km * 0.55 -> cost ~146 (wins!)
        {
          id: 'line-rail',
          category: 'rail',
          label: 'Balkan Mainline',
          pts: [
            [25.0, 42.0],
            [26.5, 42.4],
            [28.0, 42.0],
          ],
        },
      ],
    });

    const railRes = findLogisticsPath(age, 'n-west', 'n-east');
    expect(railRes.found).toBe(true);
    expect(railRes.modes).toEqual(['rail']);
    expect(railRes.lineIds).toEqual(['line-rail']);
    expect(railRes.waypoints.length).toBe(3);
    expect(railRes.waypoints[0]).toEqual([25.0, 42.0]);
    expect(railRes.waypoints[1]).toEqual([26.5, 42.4]);
    expect(railRes.waypoints[2]).toEqual([28.0, 42.0]);
    expect(railRes.nodeChain.map((n) => n.id)).toEqual(['n-west', 'n-mid', 'n-east']);

    // Restricting to road forces the direct road route with higher cost than rail
    const roadRes = findLogisticsPath(age, 'n-west', 'n-east', { allowedModes: ['road'] });
    expect(roadRes.found).toBe(true);
    expect(roadRes.modes).toEqual(['road']);
    expect(roadRes.lineIds).toEqual(['line-road']);
    expect(roadRes.totalKm).toBeLessThan(railRes.totalKm);
    expect(railRes.effectiveCost).toBeLessThan(roadRes.effectiveCost);

    // Unreachable destination returns found: false cleanly
    const noPath = findLogisticsPath(age, 'n-west', 'n-island');
    expect(noPath.found).toBe(false);
    expect(noPath.waypoints).toEqual([]);
  });

  it('identifies single-point-of-failure supply bottlenecks and distinguishes them from redundant supply', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({ id: 'oil-main', name: 'Ploiesti Refinery', category: 'oil', lon: 26.0, lat: 44.9 }),
        makeNode({ id: 'depot-choke', name: 'Svilengrad Hub', category: 'depot', lon: 26.2, lat: 41.76 }),
        makeNode({ id: 'depot-red1', name: 'Redundant A', category: 'depot', lon: 23.0, lat: 42.5 }),
        makeNode({ id: 'depot-red2', name: 'Redundant B', category: 'depot', lon: 23.2, lat: 42.6 }),
      ],
      units: [
        makeUnit({ id: 'u1', label: '1st Div', lon: 26.3, lat: 41.7 }),
        makeUnit({ id: 'u2', label: '2nd Div', lon: 26.4, lat: 41.6 }),
        makeUnit({ id: 'u3', label: '3rd Div', lon: 26.5, lat: 41.5 }),
        makeUnit({ id: 'u-red', label: 'Redundant Guard', lon: 23.1, lat: 42.5 }),
      ],
      edges: [
        // Single-point supply chain: oil-main -> depot-choke -> u1, u2, u3
        { id: 'e1', relation: 'produces_for', fromKind: 'node', fromId: 'oil-main', toKind: 'node', toId: 'depot-choke' },
        { id: 'e2', relation: 'supplies', fromKind: 'node', fromId: 'depot-choke', toKind: 'unit', toId: 'u1' },
        { id: 'e3', relation: 'supplies', fromKind: 'node', fromId: 'depot-choke', toKind: 'unit', toId: 'u2' },
        { id: 'e4', relation: 'supplies', fromKind: 'node', fromId: 'depot-choke', toKind: 'unit', toId: 'u3' },
        // Redundant supply: both depot-red1 and depot-red2 supply u-red
        { id: 'e5', relation: 'supplies', fromKind: 'node', fromId: 'depot-red1', toKind: 'unit', toId: 'u-red' },
        { id: 'e6', relation: 'supplies', fromKind: 'node', fromId: 'depot-red2', toKind: 'unit', toId: 'u-red' },
      ],
    });

    const bottlenecks = analyzeNetworkBottlenecks(age, 5);
    expect(bottlenecks.length).toBeGreaterThanOrEqual(2);

    const choke = bottlenecks.find((b) => b.entityId === 'depot-choke')!;
    const oil = bottlenecks.find((b) => b.entityId === 'oil-main')!;
    expect(choke).toBeDefined();
    expect(choke.dependentUnits).toBe(3);
    expect(oil).toBeDefined();
    expect(oil.dependentUnits).toBe(3);
    expect(oil.dependentNodes).toBe(1);

    // Neither redundant depot should count u-red as single-point dependent
    const red1 = bottlenecks.find((b) => b.entityId === 'depot-red1');
    expect(red1?.dependentUnits ?? 0).toBe(0);
  });

  it('builds cycle-safe command hierarchies across commands, part_of, and group.members', () => {
    const age = makeBaseAge({
      units: [
        makeUnit({ id: 'hq-theater', label: 'Theater HQ', type: 'hq' }),
        makeUnit({ id: 'hq-corps', label: 'I Corps HQ', type: 'hq', groupId: 'g-corps' }),
        makeUnit({ id: 'div-1', label: '1st Div', type: 'inf', groupId: 'g-corps' }),
        makeUnit({ id: 'div-2', label: '2nd Div', type: 'mech', groupId: 'g-corps' }),
        // Cycle test units
        makeUnit({ id: 'cyc-a', label: 'Cycle A', type: 'hq' }),
        makeUnit({ id: 'cyc-b', label: 'Cycle B', type: 'hq' }),
      ],
      groups: [
        {
          id: 'g-corps',
          name: 'I Corps',
          kind: 'formation',
          side: 'compact',
          members: [
            { kind: 'unit', id: 'hq-corps' },
            { kind: 'unit', id: 'div-1' },
            { kind: 'unit', id: 'div-2' },
          ],
          collapsed: false,
        },
      ],
      edges: [
        // g-corps part_of hq-theater
        { id: 'e-part', relation: 'part_of', fromKind: 'group', fromId: 'g-corps', toKind: 'unit', toId: 'hq-theater' },
        // Intra-group command links from hq-corps to div-1 and div-2
        { id: 'e-c1', relation: 'commands', fromKind: 'unit', fromId: 'hq-corps', toKind: 'unit', toId: 'div-1' },
        { id: 'e-c2', relation: 'commands', fromKind: 'unit', fromId: 'hq-corps', toKind: 'unit', toId: 'div-2' },
        // Pure cycle must terminate cleanly without infinite recursion
        { id: 'e-cyc1', relation: 'commands', fromKind: 'unit', fromId: 'cyc-a', toKind: 'unit', toId: 'cyc-b' },
        { id: 'e-cyc2', relation: 'commands', fromKind: 'unit', fromId: 'cyc-b', toKind: 'unit', toId: 'cyc-a' },
      ],
    });

    const trees = buildCommandHierarchy(age);
    const theaterRoot = trees.find((t) => t.id === 'hq-theater');
    expect(theaterRoot).toBeDefined();
    expect(theaterRoot!.children).toHaveLength(1);

    const corpsNode = theaterRoot!.children[0];
    expect(corpsNode.id).toBe('g-corps');
    expect(corpsNode.relationFromParent).toBe('part_of');
    // div-1 and div-2 nest under hq-corps instead of duplicating directly under g-corps
    expect(corpsNode.children.map((c) => c.id)).toEqual(['hq-corps']);
    expect(corpsNode.children[0].children.map((c) => c.id)).toEqual(['div-1', 'div-2']);

    // Cycle root was handled safely without throwing or infinite recursion
    const cycleRoot = trees.find((t) => t.id === 'cyc-a' || t.id === 'cyc-b');
    expect(cycleRoot).toBeDefined();
    expect(cycleRoot!.children).toHaveLength(1);
    expect(cycleRoot!.children[0].children).toHaveLength(0);
  });

  it('rolls up direct group-to-group and member-to-member edges in analyzeGroupRelations', () => {
    const age = makeBaseAge({
      units: [
        makeUnit({ id: 'u-a1', label: 'A1', side: 'compact', groupId: 'g-a' }),
        makeUnit({ id: 'u-a2', label: 'A2', side: 'compact', groupId: 'g-a' }),
        makeUnit({ id: 'u-b1', label: 'B1', side: 'turkey', groupId: 'g-b' }),
      ],
      groups: [
        {
          id: 'g-a',
          name: 'Compact Spearhead',
          kind: 'formation',
          side: 'compact',
          members: [
            { kind: 'unit', id: 'u-a1' },
            { kind: 'unit', id: 'u-a2' },
          ],
          collapsed: false,
        },
        {
          id: 'g-b',
          name: 'Turkish Defense',
          kind: 'formation',
          side: 'turkey',
          members: [{ kind: 'unit', id: 'u-b1' }],
          collapsed: false,
        },
      ],
      edges: [
        // Intra-group edge -> MUST be excluded
        { id: 'e-intra', relation: 'commands', fromKind: 'unit', fromId: 'u-a1', toKind: 'unit', toId: 'u-a2' },
        // Member-to-member cross-group edge
        { id: 'e-mem', relation: 'contested_by', fromKind: 'unit', fromId: 'u-a1', toKind: 'unit', toId: 'u-b1' },
        // Direct group-to-group edge
        { id: 'e-dir', relation: 'allied_with', fromKind: 'group', fromId: 'g-a', toKind: 'group', toId: 'g-b' },
      ],
    });

    const rels = analyzeGroupRelations(age);
    expect(rels).toHaveLength(1);
    expect(rels[0]).toEqual({
      fromGroupId: 'g-a',
      fromName: 'Compact Spearhead',
      toGroupId: 'g-b',
      toName: 'Turkish Defense',
      relations: ['allied_with', 'contested_by'],
      edgeCount: 2,
    });
  });

  it('auto-wires intra-group command/supply, regional supply to unsupplied formations/HQs, and garrison/fort defense idempotently', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({ id: 'depot-grp', name: 'Group Depot', category: 'depot', faction: 'compact', lon: 25.0, lat: 42.0 }),
        makeNode({ id: 'depot-reg', name: 'Regional Depot', category: 'depot', faction: 'compact', lon: 26.5, lat: 42.1 }),
        makeNode({ id: 'depot-enemy', name: 'Turkish Depot', category: 'depot', faction: 'turkey', lon: 26.8, lat: 42.0 }),
        makeNode({ id: 'city-edirne', name: 'Edirne', category: 'place', faction: 'compact', lon: 26.56, lat: 41.68 }),
        makeNode({ id: 'fort-edirne', name: 'Edirne Outer Fort', category: 'fort', faction: 'compact', lon: 26.62, lat: 41.7 }),
      ],
      units: [
        // Formation 1 (has own HQ + depot)
        makeUnit({ id: 'hq-1', label: 'I Corps HQ', type: 'hq', side: 'compact', lon: 25.05, lat: 42.0, groupId: 'g1' }),
        makeUnit({ id: 'inf-1', label: '1st Inf', type: 'inf', side: 'compact', lon: 25.1, lat: 42.0, groupId: 'g1' }),
        // Formation 2 (no internal depot, ~45 km from depot-reg -> should get regional supply)
        makeUnit({ id: 'inf-2', label: '2nd Inf', type: 'inf', side: 'compact', lon: 26.7, lat: 42.15, groupId: 'g2' }),
        // Standalone unsupplied HQ near depot-reg
        makeUnit({ id: 'hq-indep', label: 'Reserve HQ', type: 'hq', side: 'compact', lon: 26.6, lat: 42.05 }),
        // Garrison unit near Edirne (~8 km)
        makeUnit({ id: 'gar-edirne', label: 'Edirne Garrison', type: 'garrison', side: 'compact', lon: 26.58, lat: 41.72 }),
      ],
      groups: [
        {
          id: 'g1',
          name: 'I Corps',
          kind: 'formation',
          side: 'compact',
          members: [
            { kind: 'unit', id: 'hq-1' },
            { kind: 'unit', id: 'inf-1' },
            { kind: 'node', id: 'depot-grp' },
          ],
          collapsed: false,
        },
        {
          id: 'g2',
          name: 'II Corps',
          kind: 'formation',
          side: 'compact',
          members: [{ kind: 'unit', id: 'inf-2' }],
          collapsed: false,
        },
      ],
    });

    const wired = autoWireRelations(age);
    expect(wired.addedEdges.length).toBeGreaterThanOrEqual(6);
    expect(wired.summary).toContain('Auto-wired');

    // Rule 1: hq-1 commands inf-1, depot-grp supplies hq-1 & inf-1
    expect(
      wired.addedEdges.some(
        (e) => e.relation === 'commands' && e.fromId === 'hq-1' && e.toId === 'inf-1'
      )
    ).toBe(true);
    expect(
      wired.addedEdges.some(
        (e) => e.relation === 'supplies' && e.fromId === 'depot-grp' && e.toId === 'hq-1'
      )
    ).toBe(true);
    expect(
      wired.addedEdges.some(
        (e) => e.relation === 'supplies' && e.fromId === 'depot-grp' && e.toId === 'inf-1'
      )
    ).toBe(true);

    // Rule 2: depot-reg (NOT enemy depot!) supplies g2 and hq-indep
    expect(
      wired.addedEdges.some(
        (e) =>
          e.relation === 'supplies' &&
          e.fromId === 'depot-reg' &&
          e.toKind === 'group' &&
          e.toId === 'g2'
      )
    ).toBe(true);
    expect(
      wired.addedEdges.some(
        (e) =>
          e.relation === 'supplies' &&
          e.fromId === 'depot-reg' &&
          e.toKind === 'unit' &&
          e.toId === 'hq-indep'
      )
    ).toBe(true);
    expect(wired.addedEdges.some((e) => e.fromId === 'depot-enemy')).toBe(false);

    // Rule 3: gar-edirne garrisons city-edirne (or fort-edirne); fort-edirne defends city-edirne
    expect(
      wired.addedEdges.some((e) => e.relation === 'garrisons' && e.fromId === 'gar-edirne')
    ).toBe(true);
    expect(
      wired.addedEdges.some(
        (e) => e.relation === 'defends' && e.fromId === 'fort-edirne' && e.toId === 'city-edirne'
      )
    ).toBe(true);

    // Verify supply network sees g2's inf-2 as supplied via graph now!
    const net = analyzeSupplyNetwork(wired.age);
    expect(net.suppliedUnitIds.has('inf-1')).toBe(true);
    expect(net.suppliedUnitIds.has('inf-2')).toBe(true);
    expect(net.suppliedUnitIds.has('hq-indep')).toBe(true);

    // Second pass MUST be strictly idempotent (zero duplicate edges added)
    const second = autoWireRelations(wired.age);
    expect(second.addedEdges).toHaveLength(0);
    expect(second.age).toBe(wired.age);
  });

  it('supports multi-modal rail+edge transfers and factionFilter in findLogisticsPath', () => {
    const age = makeBaseAge({
      nodes: [
        makeNode({ id: 'n-a', name: 'Port A', lon: 25.0, lat: 42.0, faction: 'compact' }),
        makeNode({ id: 'n-enemy', name: 'Enemy Hub', lon: 26.0, lat: 42.0, faction: 'turkey' }),
        makeNode({ id: 'n-ally', name: 'Allied Hub', lon: 26.0, lat: 42.5, faction: 'compact' }),
        makeNode({ id: 'n-b', name: 'Front Base', lon: 27.0, lat: 42.0, faction: 'compact' }),
      ],
      lines: [
        {
          id: 'l-enemy',
          category: 'rail',
          side: 'turkey',
          label: 'Turkish Rail',
          pts: [
            [25.0, 42.0],
            [26.0, 42.0],
            [27.0, 42.0],
          ],
        },
        {
          id: 'l-ally-rail',
          category: 'rail',
          side: 'compact',
          label: 'Compact Rail',
          pts: [
            [25.0, 42.0],
            [26.0, 42.5],
          ],
        },
      ],
      edges: [
        {
          id: 'e-sup-bridge',
          relation: 'supplies',
          fromKind: 'node',
          fromId: 'n-ally',
          toKind: 'node',
          toId: 'n-b',
        },
      ],
    });

    const filtered = findLogisticsPath(age, 'n-a', 'n-b', { factionFilter: 'compact' });
    expect(filtered.found).toBe(true);
    expect(filtered.modes).toEqual(['rail', 'edge']);
    expect(filtered.lineIds).toEqual(['l-ally-rail']);
    expect(filtered.nodeChain.map((n) => n.id)).toEqual(['n-a', 'n-ally', 'n-b']);
  });
});

describe('Additional coverage & real seedWorld integration', () => {
  it('detects co_located_same_category clusters and supports unit/group lineage & targetAgeIds propagation', () => {
    const age1 = makeBaseAge({
      id: 'a1',
      name: 'Age 1',
      meta: { title: 'A1', turnLabel: 'A1', year: 120, season: 'spring', scripTrust: 6, notes: '' },
      nodes: [
        makeNode({ id: 'c1', name: 'Kyiv', category: 'place', lon: 30.52, lat: 50.45, tier: 0 }),
        makeNode({ id: 'c2', name: 'KIEV', category: 'place', lon: 30.52, lat: 50.45, tier: 2 }),
      ],
      units: [
        makeUnit({ id: 'u1', label: '1st Guards', side: 'compact', type: 'mech', lon: 25.0, lat: 42.0 }),
        makeUnit({ id: 'u2', label: '2nd Guards', side: 'compact', type: 'mech', lon: 25.01, lat: 42.0 }),
      ],
      groups: [
        {
          id: 'g1',
          name: 'Northern Army',
          kind: 'formation',
          side: 'compact',
          members: [{ kind: 'unit', id: 'u1' }],
          collapsed: false,
        },
      ],
    });

    const age2 = makeBaseAge({
      id: 'a2',
      name: 'Age 2',
      meta: { title: 'A2', turnLabel: 'A2', year: 130, season: 'spring', scripTrust: 6, notes: '' },
      units: [
        makeUnit({ id: 'u1-later', label: '1st Guards', side: 'compact', type: 'mech', lon: 25.05, lat: 42.02 }),
      ],
      groups: [
        {
          id: 'g1-later',
          name: 'Northern Army',
          kind: 'formation',
          side: 'compact',
          members: [{ kind: 'unit', id: 'u1-later' }],
          collapsed: false,
        },
      ],
    });

    const age3 = makeBaseAge({
      id: 'a3',
      name: 'Age 3',
      meta: { title: 'A3', turnLabel: 'A3', year: 140, season: 'spring', scripTrust: 6, notes: '' },
      units: [
        makeUnit({ id: 'u1-end', label: '1st Guards', side: 'compact', type: 'mech', lon: 25.05, lat: 42.02 }),
      ],
    });

    const clusters = detectDuplicateClusters(age1);
    const nodeCoLoc = clusters.find((c) => c.kind === 'node' && c.reason === 'co_located_same_category');
    expect(nodeCoLoc).toBeDefined();
    expect(nodeCoLoc!.primaryId).toBe('c1');

    const unitCoLoc = clusters.find((c) => c.kind === 'unit' && c.reason === 'co_located_same_category');
    expect(unitCoLoc).toBeDefined();

    const groupLineage = findEntityLineage([age2, age1], 'group', age1.groups[0]);
    expect(groupLineage.map((h) => h.ageId)).toEqual(['a1', 'a2']);

    // Propagate unit faction only to age2 via targetAgeIds
    const prop = propagateEntityAcrossAges(
      [{ ...age1, units: [{ ...age1.units[0], side: 'greece' }, age1.units[1]] }, age2, age3],
      'a1',
      'unit',
      'u1',
      { fields: ['faction'], targetAgeIds: ['a2'] }
    );
    expect(prop.updatedAges).toBe(1);
    expect(prop.ages.find((a) => a.id === 'a2')!.units[0].side).toBe('greece');
    expect(prop.ages.find((a) => a.id === 'a3')!.units[0].side).toBe('compact');
  });

  it('runs identity, lineage, diff, corridor pathfinding, bottlenecks, and auto-wire cleanly on real buildSeedWorld() data', () => {
    const world = buildSeedWorld();
    const y124 = world.ages.find((a) => a.id === 'age-y124-iter2') ?? world.ages[0];
    const y142 = world.ages.find((a) => a.id === 'age-y142') ?? world.ages[world.ages.length - 1];

    const stamped = ensureCanonicalIds(y124);
    expect(stamped.assignedCount).toBeGreaterThan(0);
    expect(ensureCanonicalIds(stamped.age).assignedCount).toBe(0);

    const diff = diffAges(y124, y142);
    expect(diff.counts.added + diff.counts.removed + diff.counts.moved + diff.counts.changed + diff.counts.unchanged).toBeGreaterThan(0);

    const greenNode = y142.nodes.find((n) => n.id === 'place-greennode');
    if (greenNode) {
      const lineage = findEntityLineage(world.ages, 'node', greenNode);
      expect(lineage.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < lineage.length; i++) {
        expect(lineage[i].year).toBeGreaterThanOrEqual(lineage[i - 1].year);
      }
    }

    const wired = autoWireRelations(y124);
    expect(auditAgeIntegrity(wired.age).orphanEdgeIds).toEqual([]);
    expect(autoWireRelations(wired.age).addedEdges).toHaveLength(0);

    const bottlenecks = analyzeNetworkBottlenecks(wired.age, 8);
    expect(bottlenecks.length).toBeGreaterThan(0);

    const hierarchy = buildCommandHierarchy(wired.age);
    expect(hierarchy.length).toBeGreaterThan(0);

    const lint = lintAgeCanon(y124);
    expect(Array.isArray(lint)).toBe(true);
  });
});

