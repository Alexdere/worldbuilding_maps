import { haversineKm } from '../utils/geo';
import type {
  ChatThreadMessage,
  ChatThreadRecord,
  FactionId,
  LibraryDocCategory,
  LibraryDocument,
  LonLat,
  MemoryKind,
  MemoryLifecycle,
  WorldMemoryEntry,
} from './types';

// ---------------------------------------------------------------------------
// 1. Metadata Tables
// ---------------------------------------------------------------------------

export const MEMORY_KIND_META: Record<
  MemoryKind,
  { label: string; short: string; color: string; desc: string }
> = {
  canon_fact: {
    label: 'Canon Fact',
    short: 'Canon',
    color: '#8c7042',
    desc: 'Settled historical, geographic, logistical, or institutional canon.',
  },
  character_arc: {
    label: 'Character Arc',
    short: 'Character',
    color: '#2f5b69',
    desc: 'Named character motivations, allegiances, relationships, and turning points.',
  },
  political_tension: {
    label: 'Political Tension',
    short: 'Tension',
    color: '#9c493e',
    desc: 'Active diplomatic rifts, border disputes, supply choke rivalries, or faction friction.',
  },
  world_law: {
    label: 'World Law',
    short: 'World Law',
    color: '#3d7a59',
    desc: 'Foundational rules of technology, logistics, tone, or understated Fourth Archive norms.',
  },
  open_question: {
    label: 'Open Question',
    short: 'Question',
    color: '#b87b2b',
    desc: 'Unresolved plot fork, unsure placement, or competing canon branch awaiting decision.',
  },
  working_note: {
    label: 'Working Note',
    short: 'Working',
    color: '#5f6367',
    desc: 'Short-lived brainstorming scratchpad or session reminder that can safely expire.',
  },
};

export const MEMORY_LIFECYCLE_META: Record<
  MemoryLifecycle,
  { label: string; desc: string }
> = {
  pinned: {
    label: 'Pinned Canon',
    desc: 'Highest-priority long-term memory; always favored in context and never auto-expires.',
  },
  active: {
    label: 'Active Memory',
    desc: 'Surfaced automatically when relevant to the current place, age, faction, or topic.',
  },
  expiring: {
    label: 'Expiring Note',
    desc: 'Time-boxed working memory that sweeps cleanly into Archived once its expiry passes.',
  },
  archived: {
    label: 'Archived',
    desc: 'Preserved in the Memory Vault for search and export without consuming prompt tokens.',
  },
};

export const ATLAS_KNOWLEDGE_PACK_SCHEMA = 'atlas-knowledge-pack-v1' as const;

const VALID_MEMORY_KINDS = new Set<MemoryKind>([
  'canon_fact',
  'character_arc',
  'political_tension',
  'world_law',
  'open_question',
  'working_note',
]);

const VALID_MEMORY_LIFECYCLES = new Set<MemoryLifecycle>([
  'pinned',
  'active',
  'expiring',
  'archived',
]);

const VALID_MEMORY_SCOPES = new Set<WorldMemoryEntry['scope']>([
  'world',
  'age',
  'faction',
  'entity',
  'region',
]);

const VALID_DOC_CATEGORIES = new Set<LibraryDocCategory>([
  'lore',
  'faction',
  'chronology',
  'reference',
  'note',
]);

const VALID_THREAD_MODES = new Set<NonNullable<ChatThreadRecord['mode']>>([
  'discuss',
  'narrative',
  'in_universe',
  'coauthor',
]);

const STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'along', 'already', 'also', 'although',
  'always', 'among', 'around', 'because', 'before', 'being', 'between', 'could', 'doing',
  'draft', 'during', 'either', 'every', 'first', 'from', 'have', 'having', 'here', 'into',
  'just', 'keep', 'like', 'make', 'many', 'more', 'most', 'much', 'must', 'near', 'need',
  'never', 'next', 'note', 'only', 'other', 'over', 'said', 'same', 'scene', 'should',
  'since', 'some', 'still', 'story', 'such', 'than', 'that', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'under', 'until', 'very', 'want',
  'were', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'within', 'without',
  'would', 'write', 'year', 'your',
]);

// ---------------------------------------------------------------------------
// 2. Memory Retrieval & Expiration Lifecycle
// ---------------------------------------------------------------------------

/** Returns an ISO date string N days in the future from `nowIso` (default: now). */
export function createMemoryExpiryIso(daysFromNow: number, nowIso?: string): string {
  const baseMs = nowIso ? Date.parse(nowIso) : Date.now();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + Math.max(1, daysFromNow) * 24 * 60 * 60 * 1000).toISOString();
}

/** True when an entry is `'expiring'` and its `expiresAt` timestamp is at or before `nowIso`. */
export function isMemoryExpired(entry: WorldMemoryEntry, nowIso?: string): boolean {
  if (entry.lifecycle !== 'expiring' || !entry.expiresAt) return false;
  const expiresMs = Date.parse(entry.expiresAt);
  if (!Number.isFinite(expiresMs)) return false;
  const nowMs = nowIso ? Date.parse(nowIso) : Date.now();
  if (!Number.isFinite(nowMs)) return false;
  return expiresMs <= nowMs;
}

/**
 * Transitions expired `'expiring'` memory entries to `'archived'` immutably,
 * never deleting any user knowledge.
 */
export function sweepExpiredMemories(
  entries: WorldMemoryEntry[],
  nowIso?: string
): { entries: WorldMemoryEntry[]; archivedCount: number } {
  const stamp = nowIso && Number.isFinite(Date.parse(nowIso)) ? nowIso : new Date().toISOString();
  let archivedCount = 0;
  const next = entries.map((entry) => {
    if (isMemoryExpired(entry, stamp)) {
      archivedCount += 1;
      return {
        ...entry,
        lifecycle: 'archived' as const,
        updatedAt: stamp,
      };
    }
    return entry;
  });
  return { entries: next, archivedCount };
}

function tokenizeKeywords(text: string | undefined): string[] {
  if (!text) return [];
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\s'-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return Array.from(new Set(raw));
}

export interface MemoryRetrievalContext {
  ageId?: string;
  factionId?: string;
  entityCanonicalId?: string;
  anchor?: LonLat | null;
  queryText?: string;
  nowIso?: string;
}

/**
 * Selects up to `maxItems` (default 8) non-archived, non-expired memories most relevant
 * to the active conversation context without bloating prompt budgets.
 */
export function retrieveRelevantMemories(
  entries: WorldMemoryEntry[],
  ctx: MemoryRetrievalContext,
  maxItems = 8
): WorldMemoryEntry[] {
  if (!entries || entries.length === 0 || maxItems <= 0) return [];

  const queryTokens = tokenizeKeywords(ctx.queryText);
  const nowIso = ctx.nowIso;

  interface ScoredMemory {
    entry: WorldMemoryEntry;
    score: number;
    lifecycleRank: number;
    updatedMs: number;
  }

  const scored: ScoredMemory[] = [];

  for (const entry of entries) {
    if (entry.lifecycle === 'archived') continue;
    if (isMemoryExpired(entry, nowIso)) continue;

    let score = 0;
    let lifecycleRank = 0;

    if (entry.lifecycle === 'pinned') {
      score += 60;
      lifecycleRank = 3;
    } else if (entry.lifecycle === 'active') {
      score += 16;
      lifecycleRank = 2;
    } else {
      // expiring (not yet expired)
      score += 8;
      lifecycleRank = 1;
    }

    if (entry.scope === 'world') {
      score += 8;
    }

    // Entity canonical ID match
    if (
      ctx.entityCanonicalId &&
      entry.entityCanonicalId &&
      entry.entityCanonicalId === ctx.entityCanonicalId
    ) {
      score += 48;
    }

    // Faction match
    if (ctx.factionId && entry.factionId) {
      if (entry.factionId === ctx.factionId) {
        score += 26;
      } else if (entry.scope === 'faction' && entry.lifecycle !== 'pinned') {
        score -= 4;
      }
    }

    // Age match
    if (ctx.ageId && entry.ageId) {
      if (entry.ageId === ctx.ageId) {
        score += 18;
      } else if (entry.scope === 'age' && entry.lifecycle !== 'pinned') {
        score -= 4;
      }
    }

    // Geographic proximity (<= 450 km)
    if (ctx.anchor && entry.lonLat) {
      const distKm = haversineKm(ctx.anchor, entry.lonLat);
      if (Number.isFinite(distKm) && distKm <= 450) {
        const proximityBonus = Math.max(4, Math.round(28 * (1 - distKm / 450)));
        score += proximityBonus;
      }
    }

    // Keyword overlap with queryText
    if (queryTokens.length > 0) {
      const titleAndTags = `${entry.title} ${(entry.tags || []).join(' ')}`.toLowerCase();
      const bodyLower = entry.body.toLowerCase();
      let titleHits = 0;
      let bodyHits = 0;
      for (const tok of queryTokens) {
        if (titleAndTags.includes(tok)) {
          titleHits += 1;
        } else if (bodyLower.includes(tok)) {
          bodyHits += 1;
        }
      }
      score += Math.min(40, titleHits * 10) + Math.min(24, bodyHits * 5);
    }

    const updatedMs = Date.parse(entry.updatedAt || entry.createdAt || '') || 0;
    scored.push({ entry, score, lifecycleRank, updatedMs });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.lifecycleRank !== a.lifecycleRank) return b.lifecycleRank - a.lifecycleRank;
    return b.updatedMs - a.updatedMs;
  });

  return scored.slice(0, maxItems).map((s) => s.entry);
}

// ---------------------------------------------------------------------------
// 3. Deterministic Thread-to-Memory Distiller
// ---------------------------------------------------------------------------

function stripInlineMd(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyMemoryKind(title: string, body: string, mode?: ChatThreadRecord['mode']): MemoryKind {
  const combined = `${title} ${body}`.toLowerCase();
  if (
    /\?\s*$/.test(title.trim()) ||
    /\b(what if|open question|unsure|uncertain|unresolved|debate whether|rework|fork)\b/.test(combined)
  ) {
    return 'open_question';
  }
  if (
    /\b(world law|fourth archive|seal grade|supernatural|doctrine rule|fundamental law|logistics rule|always|never)\b/.test(
      combined
    )
  ) {
    return 'world_law';
  }
  if (
    /\b(tension|rivalry|dispute|bottleneck|choke[- ]?point|sabotage|smuggl|rebel|frontline|conflict|pressure|vulnerability|treaty|embargo|crisis)\b/.test(
      combined
    )
  ) {
    return 'political_tension';
  }
  if (
    /\b(character|officer|commander|correspondent|archivist|broker|captain|general|clerk|watchman|soldier|baker|protagonist|pov|loyalty|arc)\b/.test(
      combined
    )
  ) {
    return 'character_arc';
  }
  if (/\b(idea|proposal|working note|scratch|todo|draft sketch)\b/.test(combined)) {
    return 'working_note';
  }
  if (mode === 'narrative') return 'character_arc';
  return 'canon_fact';
}

function normalizePlaceTag(placeName: string): string {
  return placeName
    .replace(/^Near\s+/i, '')
    .replace(/\s*\(\d+\s*km\)$/i, '')
    .trim();
}

/**
 * Deterministic local extractor that analyzes headings, blockquotes, key bullet points,
 * and narrative highlights in a `ChatThreadRecord` to propose 2–5 crisp atomic
 * `WorldMemoryEntry` cards linked back to `sourceThreadId` and `lonLat`.
 */
export function distillMemoriesFromThread(
  thread: ChatThreadRecord,
  ageId?: string
): Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[] {
  const msgs = (thread.messages || []).filter((m) => m.text && m.text.trim().length > 0);
  if (msgs.length === 0) return [];

  const cleanPlace = normalizePlaceTag(thread.placeName || '');
  const baseTags = Array.from(
    new Set(
      [
        ...(thread.tags || []),
        cleanPlace && !/^\d+\.\d+°/.test(cleanPlace) ? cleanPlace.toLowerCase() : '',
        thread.targetYear ? `y${thread.targetYear}` : '',
        thread.mode || '',
      ]
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 5);

  interface RawCandidate {
    title: string;
    body: string;
    priority: number;
  }

  const candidates: RawCandidate[] = [];
  const assistantMsgs = msgs.filter((m) => m.role === 'assistant');
  const sourceMsgs = assistantMsgs.length > 0 ? assistantMsgs : msgs;

  const isBoilerplateHeading = (h: string): boolean =>
    /^(discussion brief|map co-author sketch|grounded starters|continuity & craft notes|sharp "what-if" questions|existing ground snapshot)$/i.test(
      h.trim()
    );

  const isBoilerplateQuote = (q: string): boolean =>
    /^(year\s+\d+|callsign:|subject:|topic:|grounded around|continuity anchor:|seal grade iv)/i.test(
      q.trim()
    );

  for (const msg of sourceMsgs) {
    const lines = msg.text.replace(/\r\n/g, '\n').split('\n');

    // 1. Headings paired with their first meaningful paragraph or bullet cluster
    for (let i = 0; i < lines.length; i++) {
      const hMatch = lines[i].trim().match(/^#{1,4}\s+(.+)$/);
      if (!hMatch) continue;
      const heading = stripInlineMd(hMatch[1]).replace(/^\d+\.\s+/, '');
      if (heading.length < 4 || isBoilerplateHeading(heading)) continue;

      const bodyParts: string[] = [];
      for (let j = i + 1; j < lines.length && bodyParts.length < 3; j++) {
        const nextLine = lines[j].trim();
        if (!nextLine) {
          if (bodyParts.length > 0) break;
          continue;
        }
        if (/^#{1,4}\s+/.test(nextLine) || /^---+$/.test(nextLine)) break;
        const cleaned = stripInlineMd(nextLine.replace(/^>\s?/, '').replace(/^[-*•\d.)]+\s+/, ''));
        if (cleaned.length >= 16 && !isBoilerplateQuote(cleaned)) {
          bodyParts.push(cleaned);
        }
      }
      if (bodyParts.length > 0) {
        candidates.push({
          title: heading.slice(0, 78),
          body: bodyParts.join(' ').slice(0, 380),
          priority: 10,
        });
      }
    }

    // 2. Bold-labeled bullet points & numbered items (`- **Label:** detail...`)
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+\*\*([^*\n]{3,70})\*\*[:\s—–-]+(.+)$/);
      if (!bulletMatch) continue;
      const label = stripInlineMd(bulletMatch[1]).replace(/:$/, '');
      const detail = stripInlineMd(bulletMatch[2]);
      if (detail.length < 18) continue;
      if (/^(next beat ideas|mapped density|local footprint)$/i.test(label)) continue;
      candidates.push({
        title: `${label}${cleanPlace && !label.toLowerCase().includes(cleanPlace.toLowerCase()) ? ` (${cleanPlace})` : ''}`.slice(
          0,
          78
        ),
        body: detail.slice(0, 380),
        priority: 9,
      });
    }

    // 3. Substantive blockquotes (skipping metadata datelines)
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed.startsWith('>')) continue;
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const quoteText = stripInlineMd(qLines.join(' '));
      if (quoteText.length >= 36 && !isBoilerplateQuote(quoteText)) {
        const lead = quoteText.split(/[:.—–]/)[0]?.trim() || thread.title;
        candidates.push({
          title: (lead.length >= 8 && lead.length <= 68 ? lead : `${thread.title} — Highlight`).slice(
            0,
            78
          ),
          body: quoteText.slice(0, 380),
          priority: 8,
        });
      }
    }

    // 4. Narrative / analytical paragraphs (fallback & literary prose highlights)
    const paragraphs = msg.text
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(
        (p) =>
          p.length >= 60 &&
          !p.startsWith('#') &&
          !p.startsWith('>') &&
          !p.startsWith('```') &&
          !/^[-*•]\s/.test(p) &&
          !/^---+$/.test(p)
      );
    for (let pIdx = 0; pIdx < Math.min(2, paragraphs.length); pIdx++) {
      const cleanPara = stripInlineMd(paragraphs[pIdx]);
      if (cleanPara.length < 45) continue;
      const firstSentence = cleanPara.split(/(?<=[.!?])\s+/)[0] || cleanPara;
      const titleSeed =
        pIdx === 0
          ? thread.title
          : `${cleanPlace || thread.title} — ${firstSentence.slice(0, 42)}`;
      candidates.push({
        title: titleSeed.replace(/[.,;:\s]+$/, '').slice(0, 78),
        body: cleanPara.slice(0, 380),
        priority: pIdx === 0 ? 7 : 6,
      });
    }
  }

  // Also include the opening user question/premise if we still have fewer than 2 candidates
  const firstUserMsg = msgs.find((m) => m.role === 'user');
  if (firstUserMsg && candidates.length < 2) {
    const cleanPrompt = stripInlineMd(firstUserMsg.text);
    if (cleanPrompt.length >= 12) {
      candidates.push({
        title: `Thread Premise: ${thread.title}`.slice(0, 78),
        body: cleanPrompt.slice(0, 360),
        priority: 4,
      });
    }
  }

  // Deduplicate candidates by normalized title & body prefix
  candidates.sort((a, b) => b.priority - a.priority);
  const picked: RawCandidate[] = [];
  const seenKeys = new Set<string>();

  for (const c of candidates) {
    const normTitle = c.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const normBody = c.body.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 72);
    if (!normTitle || !normBody) continue;
    if (seenKeys.has(normTitle) || seenKeys.has(normBody)) continue;
    // Skip near-identical body already included
    const isNearDup = picked.some(
      (p) =>
        p.body.toLowerCase().includes(c.body.toLowerCase().slice(0, 50)) ||
        c.body.toLowerCase().includes(p.body.toLowerCase().slice(0, 50))
    );
    if (isNearDup) continue;

    seenKeys.add(normTitle);
    seenKeys.add(normBody);
    picked.push(c);
    if (picked.length >= 5) break;
  }

  // Guarantee at least 2 crisp cards when the thread has multiple messages or rich text
  if (picked.length < 2 && msgs.length > 0) {
    const fallbackSummary = stripInlineMd(
      msgs
        .slice(0, 3)
        .map((m) => m.text)
        .join(' ')
    ).slice(0, 360);

    if (picked.length === 0 && fallbackSummary) {
      picked.push({
        title: `${thread.title}`.slice(0, 78),
        body: fallbackSummary,
        priority: 3,
      });
    }
    if (picked.length === 1 && msgs.length >= 2) {
      const lastMsg = msgs[msgs.length - 1];
      const lastText = stripInlineMd(lastMsg.text).slice(0, 360);
      if (lastText && lastText !== picked[0].body) {
        picked.push({
          title: `${cleanPlace || thread.title} — Session Outcome (Y${thread.targetYear})`.slice(
            0,
            78
          ),
          body: lastText,
          priority: 2,
        });
      }
    }
  }

  return picked.slice(0, 5).map((c) => {
    const kind = classifyMemoryKind(c.title, c.body, thread.mode);
    const lifecycle: MemoryLifecycle = kind === 'working_note' ? 'expiring' : 'active';
    const scope: WorldMemoryEntry['scope'] =
      kind === 'world_law'
        ? 'world'
        : thread.anchor
          ? 'region'
          : ageId
            ? 'age'
            : 'world';

    return {
      title: c.title,
      body: c.body,
      kind,
      lifecycle,
      scope,
      ageId: ageId || undefined,
      lonLat: thread.anchor ? [thread.anchor[0], thread.anchor[1]] : undefined,
      tags: baseTags,
      sourceThreadId: thread.id,
      expiresAt: lifecycle === 'expiring' ? createMemoryExpiryIso(30) : undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// 4. Portable Exporters (Obsidian Markdown & Atlas Knowledge Pack JSON)
// ---------------------------------------------------------------------------

function yamlEscape(val: string): string {
  const cleaned = val.replace(/\r?\n/g, ' ').trim();
  if (/[:#[\]{}&*!|>'"%@`,]/.test(cleaned) || cleaned === '' || /^\d/.test(cleaned)) {
    return JSON.stringify(cleaned);
  }
  return cleaned;
}

/**
 * Exports a `ChatThreadRecord` as Obsidian-friendly Markdown with clean YAML frontmatter
 * and cleanly formatted User / Assistant turns.
 */
export function exportThreadToMarkdown(thread: ChatThreadRecord): string {
  const tags = Array.from(
    new Set(
      [
        ...(thread.tags || []),
        thread.mode || '',
        thread.targetYear ? `y${thread.targetYear}` : '',
      ]
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );

  const fmLines: string[] = [
    '---',
    'type: chat_thread',
    `id: ${yamlEscape(thread.id)}`,
    `title: ${yamlEscape(thread.title)}`,
    `created: ${yamlEscape(thread.createdAt)}`,
    `updated: ${yamlEscape(thread.updatedAt)}`,
    `year: ${thread.targetYear}`,
    `place: ${yamlEscape(thread.placeName)}`,
    `coords: [${Number(thread.anchor[0].toFixed(4))}, ${Number(thread.anchor[1].toFixed(4))}]`,
    `radius_km: ${thread.radiusKm}`,
    `mode: ${yamlEscape(thread.mode || 'discuss')}`,
  ];
  if (thread.voice) fmLines.push(`voice: ${yamlEscape(thread.voice)}`);
  if (thread.startingVersion) fmLines.push(`starting_version: ${yamlEscape(thread.startingVersion)}`);
  if (thread.importedFrom) fmLines.push(`imported_from: ${yamlEscape(thread.importedFrom)}`);
  if (tags.length > 0) {
    fmLines.push(`tags: [${tags.map((t) => yamlEscape(t)).join(', ')}]`);
  }
  fmLines.push('---');

  const header: string[] = [
    ...fmLines,
    '',
    `# ${thread.title}`,
    '',
    `> **Place:** ${thread.placeName} (\`${thread.anchor[1].toFixed(3)}°N, ${thread.anchor[0].toFixed(3)}°E\`) · **Year:** ${thread.targetYear} · **Mode:** ${thread.mode || 'discuss'}${thread.voice ? ` (${thread.voice})` : ''} · **Turns:** ${thread.messages.length}`,
  ];

  if (thread.olderSummary?.trim()) {
    header.push('', '## Earlier Context Summary', '', thread.olderSummary.trim());
  }

  const turns = thread.messages.map((m) => {
    const speaker =
      m.role === 'user'
        ? 'User'
        : m.source === 'local'
          ? 'Assistant (Story Desk)'
          : m.modelLabel
            ? `Assistant (${m.modelLabel})`
            : 'Assistant';
    const stamp = m.at ? ` · \`${m.at.slice(0, 16).replace('T', ' ')}\`` : '';
    return `### ${speaker}${stamp}\n\n${m.text.trim()}`;
  });

  return [...header, '', '---', '', turns.join('\n\n---\n\n'), ''].join('\n');
}

/**
 * Exports all `WorldMemoryEntry` items grouped cleanly by lifecycle
 * (`Pinned Canon`, `Active Memory`, `Expiring Notes`, `Archived`).
 */
export function exportMemoryVaultToMarkdown(
  entries: WorldMemoryEntry[],
  worldTitle: string
): string {
  const exportedAt = new Date().toISOString();
  const sections: Array<{ lifecycle: MemoryLifecycle; heading: string }> = [
    { lifecycle: 'pinned', heading: 'Pinned Canon' },
    { lifecycle: 'active', heading: 'Active Memory' },
    { lifecycle: 'expiring', heading: 'Expiring Notes' },
    { lifecycle: 'archived', heading: 'Archived' },
  ];

  const lines: string[] = [
    '---',
    'type: memory_vault',
    `world: ${yamlEscape(worldTitle || 'World Atlas')}`,
    `exported: ${yamlEscape(exportedAt)}`,
    `count: ${entries.length}`,
    '---',
    '',
    `# ${worldTitle || 'World Atlas'} — Memory Vault`,
    '',
    `> Exported ${exportedAt.slice(0, 10)} · ${entries.length} total memory card${entries.length === 1 ? '' : 's'}.`,
    '',
  ];

  for (const sec of sections) {
    const group = entries
      .filter((e) => e.lifecycle === sec.lifecycle)
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    lines.push(`## ${sec.heading} (${group.length})`, '');
    if (group.length === 0) {
      lines.push('*No entries in this lifecycle state.*', '');
      continue;
    }

    for (const entry of group) {
      const kindMeta = MEMORY_KIND_META[entry.kind];
      const metaBits: string[] = [
        `Kind: ${kindMeta?.label || entry.kind}`,
        `Scope: ${entry.scope}`,
      ];
      if (entry.factionId) metaBits.push(`Faction: ${entry.factionId}`);
      if (entry.ageId) metaBits.push(`Age: ${entry.ageId}`);
      if (entry.lonLat) {
        metaBits.push(`Coords: ${entry.lonLat[1].toFixed(2)}°N, ${entry.lonLat[0].toFixed(2)}°E`);
      }
      if (entry.expiresAt) {
        metaBits.push(`Expires: ${entry.expiresAt.slice(0, 10)}`);
      }
      if (entry.tags && entry.tags.length > 0) {
        metaBits.push(`Tags: ${entry.tags.map((t) => `#${t}`).join(' ')}`);
      }

      lines.push(`### ${entry.title}`);
      lines.push(`> ${metaBits.join(' · ')}`);
      lines.push('');
      lines.push(entry.body.trim());
      lines.push('');
    }
  }

  return lines.join('\n');
}

export interface AtlasKnowledgePackV1 {
  schema: typeof ATLAS_KNOWLEDGE_PACK_SCHEMA;
  exportedAt: string;
  worldTitle: string;
  worldId?: string;
  stats: {
    docs: number;
    threads: number;
    memories: number;
  };
  docs: LibraryDocument[];
  chatThreads: ChatThreadRecord[];
  memoryEntries: WorldMemoryEntry[];
}

/**
 * Exports Library documents, Chat threads, and Memory Vault into a versioned
 * portable JSON bundle (`schema: 'atlas-knowledge-pack-v1'`).
 */
export function exportKnowledgeBundleJson(params: {
  worldTitle: string;
  worldId?: string;
  docs: LibraryDocument[];
  threads: ChatThreadRecord[];
  memories: WorldMemoryEntry[];
}): string {
  const payload: AtlasKnowledgePackV1 = {
    schema: ATLAS_KNOWLEDGE_PACK_SCHEMA,
    exportedAt: new Date().toISOString(),
    worldTitle: params.worldTitle || 'World Atlas',
    worldId: params.worldId,
    stats: {
      docs: params.docs.length,
      threads: params.threads.length,
      memories: params.memories.length,
    },
    docs: params.docs,
    chatThreads: params.threads,
    memoryEntries: params.memories,
  };
  return JSON.stringify(payload, null, 2);
}

// ---------------------------------------------------------------------------
// 5. Universal External Knowledge Importer
// ---------------------------------------------------------------------------

export type ExternalKnowledgeFormat =
  | 'atlas_bundle'
  | 'chatgpt_json'
  | 'claude_json'
  | 'markdown_frontmatter'
  | 'transcript'
  | 'plain_text';

export interface ImportedKnowledgeResult {
  format: ExternalKnowledgeFormat;
  docs: Omit<LibraryDocument, 'id' | 'updatedAt'>[];
  threads: ChatThreadRecord[];
  memories: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[];
  summary: string;
}

const FORMAT_LABELS: Record<ExternalKnowledgeFormat, string> = {
  atlas_bundle: 'Atlas Knowledge Pack',
  chatgpt_json: 'ChatGPT export',
  claude_json: 'Claude export',
  markdown_frontmatter: 'Obsidian / YAML Markdown',
  transcript: 'Conversation transcript',
  plain_text: 'Plain text / Markdown note',
};

const DEFAULT_IMPORT_ANCHOR: LonLat = [26.5, 41.2];

function makeImportId(prefix: string, seedIdx: number): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${seedIdx}-${rand}`;
}

function cleanFilenameTitle(filename?: string): string {
  if (!filename) return '';
  return filename
    .replace(/^.*[/\\]/, '')
    .replace(/\.(json|md|markdown|txt)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

function coerceIsoDate(raw: unknown, fallback: string): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Handle Unix epoch seconds vs milliseconds
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : fallback;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return fallback;
}

function coerceLonLat(raw: unknown): LonLat | undefined {
  if (
    Array.isArray(raw) &&
    raw.length >= 2 &&
    typeof raw[0] === 'number' &&
    typeof raw[1] === 'number' &&
    Number.isFinite(raw[0]) &&
    Number.isFinite(raw[1])
  ) {
    return [raw[0], raw[1]];
  }
  return undefined;
}

function coerceStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items = raw
    .map((v) => (typeof v === 'string' ? v.trim() : String(v ?? '').trim()))
    .filter(Boolean);
  return items.length > 0 ? Array.from(new Set(items)) : undefined;
}

function buildImportSummary(
  format: ExternalKnowledgeFormat,
  docs: number,
  threads: number,
  memories: number
): string {
  return `Detected: ${FORMAT_LABELS[format]} · ${threads} chat${threads === 1 ? '' : 's'}, ${docs} doc${docs === 1 ? '' : 's'}, ${memories} memor${memories === 1 ? 'y' : 'ies'}`;
}

// --- ChatGPT Mapping Tree Extractor ---

interface RawChatGptNode {
  id?: string;
  parent?: string | null;
  children?: string[];
  message?: {
    id?: string;
    author?: { role?: string };
    create_time?: number | null;
    content?: {
      content_type?: string;
      parts?: unknown[];
      text?: string;
    };
  } | null;
}

interface RawChatGptConversation {
  id?: string;
  conversation_id?: string;
  title?: string;
  create_time?: number;
  update_time?: number;
  current_node?: string;
  mapping?: Record<string, RawChatGptNode>;
}

function extractChatGptMessageText(content: NonNullable<RawChatGptNode['message']>['content']): string {
  if (!content) return '';
  if (Array.isArray(content.parts)) {
    const chunks: string[] = [];
    for (const part of content.parts) {
      if (typeof part === 'string') {
        if (part.trim()) chunks.push(part);
      } else if (part && typeof part === 'object' && 'text' in part) {
        const t = (part as { text?: unknown }).text;
        if (typeof t === 'string' && t.trim()) chunks.push(t);
      }
    }
    return chunks.join('\n').trim();
  }
  if (typeof content.text === 'string') {
    return content.text.trim();
  }
  return '';
}

function parseChatGptConversations(items: RawChatGptConversation[]): ChatThreadRecord[] {
  const now = new Date().toISOString();
  const threads: ChatThreadRecord[] = [];

  items.forEach((conv, idx) => {
    const mapping = conv.mapping;
    if (!mapping || typeof mapping !== 'object') return;

    const orderedNodes: RawChatGptNode[] = [];
    const seen = new Set<string>();

    // Walk backward from current_node via parent links to recover the active branch cleanly
    if (conv.current_node && mapping[conv.current_node]) {
      let curKey: string | null | undefined = conv.current_node;
      while (curKey && !seen.has(curKey) && mapping[curKey]) {
        seen.add(curKey);
        orderedNodes.push(mapping[curKey]);
        curKey = mapping[curKey].parent;
      }
      orderedNodes.reverse();
    }

    // Fallback: linear chronological sweep across all mapping nodes
    const extractFromNodes = (nodes: RawChatGptNode[]): ChatThreadMessage[] => {
      const out: ChatThreadMessage[] = [];
      nodes.forEach((node, nIdx) => {
        const msg = node.message;
        if (!msg) return;
        const role = msg.author?.role;
        if (role !== 'user' && role !== 'assistant') return;
        const text = extractChatGptMessageText(msg.content);
        if (!text) return;
        out.push({
          id: msg.id || makeImportId('cgpt-m', nIdx),
          role,
          text,
          at: coerceIsoDate(msg.create_time, now),
          source: role === 'assistant' ? 'ai' : undefined,
          modelLabel: role === 'assistant' ? 'ChatGPT' : undefined,
        });
      });
      return out;
    };

    let messages = extractFromNodes(orderedNodes);
    if (messages.length === 0) {
      const allNodes = Object.values(mapping).sort(
        (a, b) => (a.message?.create_time ?? 0) - (b.message?.create_time ?? 0)
      );
      messages = extractFromNodes(allNodes);
    }

    if (messages.length === 0) return;

    const createdAt = coerceIsoDate(conv.create_time, messages[0].at || now);
    const updatedAt = coerceIsoDate(conv.update_time, messages[messages.length - 1].at || createdAt);
    const title =
      (typeof conv.title === 'string' && conv.title.trim()) ||
      messages.find((m) => m.role === 'user')?.text.slice(0, 56).trim() ||
      `ChatGPT Thread ${idx + 1}`;

    threads.push({
      id: conv.id || conv.conversation_id || makeImportId('chatgpt', idx),
      title,
      createdAt,
      updatedAt,
      anchor: [...DEFAULT_IMPORT_ANCHOR],
      placeName: 'Imported Chat',
      targetYear: 142,
      radiusKm: 250,
      mode: 'discuss',
      tags: ['imported', 'chatgpt'],
      importedFrom: 'chatgpt',
      messages,
    });
  });

  return threads;
}

// --- Claude Export Extractor ---

interface RawClaudeMessage {
  uuid?: string;
  id?: string;
  sender?: string;
  role?: string;
  text?: string;
  content?: Array<{ type?: string; text?: string }>;
  created_at?: string;
}

interface RawClaudeConversation {
  uuid?: string;
  id?: string;
  name?: string;
  title?: string;
  created_at?: string;
  updated_at?: string;
  chat_messages?: RawClaudeMessage[];
}

function extractClaudeMessageText(msg: RawClaudeMessage): string {
  if (typeof msg.text === 'string' && msg.text.trim()) return msg.text.trim();
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((c) => (c && typeof c.text === 'string' ? c.text : ''))
      .filter((t) => t.trim().length > 0)
      .join('\n')
      .trim();
  }
  return '';
}

function parseClaudeConversations(items: RawClaudeConversation[]): ChatThreadRecord[] {
  const now = new Date().toISOString();
  const threads: ChatThreadRecord[] = [];

  items.forEach((conv, idx) => {
    if (!Array.isArray(conv.chat_messages)) return;
    const messages: ChatThreadMessage[] = [];
    conv.chat_messages.forEach((m, mIdx) => {
      const sender = (m.sender || m.role || '').toLowerCase();
      const role: 'user' | 'assistant' | null =
        sender === 'human' || sender === 'user'
          ? 'user'
          : sender === 'assistant' || sender === 'claude'
            ? 'assistant'
            : null;
      if (!role) return;
      const text = extractClaudeMessageText(m);
      if (!text) return;
      messages.push({
        id: m.uuid || m.id || makeImportId('claude-m', mIdx),
        role,
        text,
        at: coerceIsoDate(m.created_at, now),
        source: role === 'assistant' ? 'ai' : undefined,
        modelLabel: role === 'assistant' ? 'Claude' : undefined,
      });
    });

    if (messages.length === 0) return;

    const createdAt = coerceIsoDate(conv.created_at, messages[0].at || now);
    const updatedAt = coerceIsoDate(conv.updated_at, messages[messages.length - 1].at || createdAt);
    const title =
      (typeof conv.name === 'string' && conv.name.trim()) ||
      (typeof conv.title === 'string' && conv.title.trim()) ||
      messages.find((m) => m.role === 'user')?.text.slice(0, 56).trim() ||
      `Claude Thread ${idx + 1}`;

    threads.push({
      id: conv.uuid || conv.id || makeImportId('claude', idx),
      title,
      createdAt,
      updatedAt,
      anchor: [...DEFAULT_IMPORT_ANCHOR],
      placeName: 'Imported Chat',
      targetYear: 142,
      radiusKm: 250,
      mode: 'discuss',
      tags: ['imported', 'claude'],
      importedFrom: 'claude',
      messages,
    });
  });

  return threads;
}

// --- Atlas Knowledge Bundle Normalizer ---

function parseAtlasBundle(obj: Record<string, unknown>): ImportedKnowledgeResult {
  const now = new Date().toISOString();
  const rawDocs = Array.isArray(obj.docs)
    ? obj.docs
    : Array.isArray(obj.libraryDocs)
      ? obj.libraryDocs
      : [];
  const rawThreads = Array.isArray(obj.chatThreads)
    ? obj.chatThreads
    : Array.isArray(obj.threads)
      ? obj.threads
      : [];
  const rawMemories = Array.isArray(obj.memoryEntries)
    ? obj.memoryEntries
    : Array.isArray(obj.memories)
      ? obj.memories
      : [];

  const docs: Omit<LibraryDocument, 'id' | 'updatedAt'>[] = [];
  for (const item of rawDocs) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const title = typeof d.title === 'string' && d.title.trim() ? d.title.trim() : 'Imported Document';
    const body = typeof d.body === 'string' ? d.body : '';
    if (!body.trim() && title === 'Imported Document') continue;
    const category: LibraryDocCategory =
      typeof d.category === 'string' && VALID_DOC_CATEGORIES.has(d.category as LibraryDocCategory)
        ? (d.category as LibraryDocCategory)
        : 'note';
    docs.push({
      title,
      category,
      body,
      summary: typeof d.summary === 'string' ? d.summary : undefined,
      factionId: typeof d.factionId === 'string' ? (d.factionId as FactionId) : undefined,
      yearTag: typeof d.yearTag === 'string' ? d.yearTag : undefined,
      tags: coerceStringArray(d.tags),
    });
  }

  const threads: ChatThreadRecord[] = [];
  rawThreads.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const t = item as Record<string, unknown>;
    const rawMsgs = Array.isArray(t.messages) ? t.messages : [];
    const messages: ChatThreadMessage[] = [];
    rawMsgs.forEach((rm, mIdx) => {
      if (!rm || typeof rm !== 'object') return;
      const m = rm as Record<string, unknown>;
      const role = m.role === 'user' || m.role === 'assistant' ? m.role : null;
      const text = typeof m.text === 'string' ? m.text.trim() : '';
      if (!role || !text) return;
      const mode =
        typeof m.mode === 'string' &&
        VALID_THREAD_MODES.has(m.mode as NonNullable<ChatThreadRecord['mode']>)
          ? (m.mode as ChatThreadMessage['mode'])
          : undefined;
      messages.push({
        id: typeof m.id === 'string' && m.id ? m.id : makeImportId('msg', mIdx),
        role,
        text,
        at: coerceIsoDate(m.at ?? m.createdAt, now),
        mode,
        voice: typeof m.voice === 'string' ? m.voice : undefined,
        source: m.source === 'ai' || m.source === 'local' ? m.source : undefined,
        modelLabel: typeof m.modelLabel === 'string' ? m.modelLabel : undefined,
      });
    });
    if (messages.length === 0) return;

    const mode =
      typeof t.mode === 'string' &&
      VALID_THREAD_MODES.has(t.mode as NonNullable<ChatThreadRecord['mode']>)
        ? (t.mode as ChatThreadRecord['mode'])
        : 'discuss';

    threads.push({
      id: typeof t.id === 'string' && t.id ? t.id : makeImportId('thread', idx),
      title: typeof t.title === 'string' && t.title.trim() ? t.title.trim() : `Imported Chat ${idx + 1}`,
      createdAt: coerceIsoDate(t.createdAt, messages[0].at || now),
      updatedAt: coerceIsoDate(t.updatedAt, messages[messages.length - 1].at || now),
      anchor: coerceLonLat(t.anchor) || [...DEFAULT_IMPORT_ANCHOR],
      placeName:
        typeof t.placeName === 'string' && t.placeName.trim() ? t.placeName.trim() : 'Imported Chat',
      targetYear:
        typeof t.targetYear === 'number' && Number.isFinite(t.targetYear) ? t.targetYear : 142,
      radiusKm: typeof t.radiusKm === 'number' && Number.isFinite(t.radiusKm) ? t.radiusKm : 250,
      startingVersion: typeof t.startingVersion === 'string' ? t.startingVersion : undefined,
      mode,
      voice: typeof t.voice === 'string' ? t.voice : undefined,
      pinnedDocId: typeof t.pinnedDocId === 'string' ? t.pinnedDocId : undefined,
      tags: coerceStringArray(t.tags),
      olderSummary: typeof t.olderSummary === 'string' ? t.olderSummary : undefined,
      importedFrom: typeof t.importedFrom === 'string' ? t.importedFrom : 'atlas_bundle',
      messages,
    });
  });

  const memories: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'>[] = [];
  for (const item of rawMemories) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const title = typeof m.title === 'string' && m.title.trim() ? m.title.trim() : '';
    const body = typeof m.body === 'string' && m.body.trim() ? m.body.trim() : '';
    if (!title && !body) continue;
    const kind: MemoryKind =
      typeof m.kind === 'string' && VALID_MEMORY_KINDS.has(m.kind as MemoryKind)
        ? (m.kind as MemoryKind)
        : 'canon_fact';
    const lifecycle: MemoryLifecycle =
      typeof m.lifecycle === 'string' && VALID_MEMORY_LIFECYCLES.has(m.lifecycle as MemoryLifecycle)
        ? (m.lifecycle as MemoryLifecycle)
        : 'active';
    const scope: WorldMemoryEntry['scope'] =
      typeof m.scope === 'string' &&
      VALID_MEMORY_SCOPES.has(m.scope as WorldMemoryEntry['scope'])
        ? (m.scope as WorldMemoryEntry['scope'])
        : 'world';

    memories.push({
      title: title || body.slice(0, 64),
      body: body || title,
      kind,
      lifecycle,
      scope,
      ageId: typeof m.ageId === 'string' ? m.ageId : undefined,
      factionId: typeof m.factionId === 'string' ? (m.factionId as FactionId) : undefined,
      entityCanonicalId:
        typeof m.entityCanonicalId === 'string' ? m.entityCanonicalId : undefined,
      lonLat: coerceLonLat(m.lonLat),
      tags: coerceStringArray(m.tags),
      sourceThreadId: typeof m.sourceThreadId === 'string' ? m.sourceThreadId : undefined,
      expiresAt: typeof m.expiresAt === 'string' ? m.expiresAt : undefined,
    });
  }

  return {
    format: 'atlas_bundle',
    docs,
    threads,
    memories,
    summary: buildImportSummary('atlas_bundle', docs.length, threads.length, memories.length),
  };
}

// --- Lightweight YAML Frontmatter Parser (Zero External Dependencies) ---

function unquoteYamlScalar(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return s;
}

function parseSimpleYamlFrontmatter(
  rawText: string
): { frontmatter: Record<string, string | string[]>; body: string } | null {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/);
  if (!match) return null;

  const yamlBlock = match[1];
  const body = match[2].trim();
  const frontmatter: Record<string, string | string[]> = {};
  const lines = yamlBlock.split('\n');
  let activeArrayKey: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Multi-line YAML list item (`- item`)
    const listItem = trimmed.match(/^-\s+(.+)$/);
    if (listItem && activeArrayKey) {
      const existing = frontmatter[activeArrayKey];
      const val = unquoteYamlScalar(listItem[1]);
      if (Array.isArray(existing)) {
        existing.push(val);
      } else {
        frontmatter[activeArrayKey] = [val];
      }
      continue;
    }

    const kv = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) {
      activeArrayKey = null;
      continue;
    }

    const key = kv[1].toLowerCase();
    const rawVal = kv[2].trim();

    if (!rawVal) {
      frontmatter[key] = [];
      activeArrayKey = key;
      continue;
    }

    activeArrayKey = null;

    if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      const inner = rawVal.slice(1, -1).trim();
      frontmatter[key] = inner
        ? inner
            .split(',')
            .map((part) => unquoteYamlScalar(part))
            .filter(Boolean)
        : [];
    } else {
      frontmatter[key] = unquoteYamlScalar(rawVal);
    }
  }

  if (Object.keys(frontmatter).length === 0) return null;
  return { frontmatter, body };
}

function parseCoordsFromFrontmatter(val: string | string[] | undefined): LonLat | undefined {
  if (!val) return undefined;
  const parts = Array.isArray(val) ? val : val.split(',');
  if (parts.length < 2) return undefined;
  const lon = Number(parts[0].trim());
  const lat = Number(parts[1].trim());
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return undefined;
  return [lon, lat];
}

// --- Raw Transcript Parser ---

const USER_SPEAKER_RE =
  /^(?:#{1,4}\s*)?(?:\*\*)?(?:user|human|me|you|elara|author|creator|prompt|q)(?:\*\*)?\s*(?:\([^)]*\))?(?:\s*·\s*`[^`]*`)?\s*(?::|\n|$)/i;
const ASSISTANT_SPEAKER_RE =
  /^(?:#{1,4}\s*)?(?:\*\*)?(?:assistant|ai|claude|chatgpt|gpt(?:-?\d[a-z0-9.-]*)?|gemini|model|story desk(?:\s*\(local\))?|narrative studio|bot|a)(?:\*\*)?\s*(?:\([^)]*\))?(?:\s*·\s*`[^`]*`)?\s*(?::|\n|$)/i;

function matchTranscriptTurnHeader(
  line: string
): { role: 'user' | 'assistant'; rest: string } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Case 1: Markdown heading speaker (`### User` or `### Assistant (Claude) · `...``)
  const headingSpeaker = trimmed.match(
    /^#{1,4}\s+(user|human|me|elara|assistant|ai|claude|chatgpt|gpt(?:-?\d[a-z0-9.-]*)?|gemini|story desk|narrative studio)(?:\s*\([^)]*\))?(?:\s*·\s*`[^`]*`)?\s*:?\s*(.*)$/i
  );
  if (headingSpeaker) {
    const label = headingSpeaker[1].toLowerCase();
    const role: 'user' | 'assistant' = /^(user|human|me|elara)$/.test(label) ? 'user' : 'assistant';
    return { role, rest: headingSpeaker[2]?.trim() || '' };
  }

  // Case 2: Colon-delimited speaker (`User: ...`, `**Claude:** ...`, `Human: ...`)
  const colonSpeaker = trimmed.match(
    /^(?:\*\*)?(user|human|me|you|elara|author|creator|assistant|ai|claude|chatgpt|gpt(?:-?\d[a-z0-9.-]*)?|gemini|story desk(?:\s*\(local\))?|narrative studio)(?:\*\*)?(?:\s*\([^)]*\))?\s*:\s*(.*)$/i
  );
  if (colonSpeaker) {
    const label = colonSpeaker[1].toLowerCase();
    const role: 'user' | 'assistant' = /^(user|human|me|you|elara|author|creator)$/.test(label)
      ? 'user'
      : 'assistant';
    return { role, rest: colonSpeaker[2]?.trim() || '' };
  }

  // Keep reference to speaker regexes for completeness
  void USER_SPEAKER_RE;
  void ASSISTANT_SPEAKER_RE;
  return null;
}

function tryParseTranscript(
  rawText: string,
  filename?: string,
  metaOverrides?: {
    title?: string;
    year?: number;
    placeName?: string;
    anchor?: LonLat;
    mode?: ChatThreadRecord['mode'];
    voice?: string;
    tags?: string[];
  }
): ChatThreadRecord | null {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const turns: Array<{ role: 'user' | 'assistant'; lines: string[] }> = [];
  let inferredHeadingTitle = '';

  for (const line of lines) {
    const turnMatch = matchTranscriptTurnHeader(line);
    if (turnMatch) {
      turns.push({
        role: turnMatch.role,
        lines: turnMatch.rest ? [turnMatch.rest] : [],
      });
      continue;
    }

    if (turns.length === 0) {
      const h1 = line.trim().match(/^#\s+(.+)$/);
      if (h1 && !inferredHeadingTitle) {
        inferredHeadingTitle = stripInlineMd(h1[1]);
      }
      continue;
    }

    // Skip standalone horizontal rule dividers placed between turns
    if (/^---+$/.test(line.trim())) continue;
    turns[turns.length - 1].lines.push(line);
  }

  const cleanedTurns = turns
    .map((t) => ({ role: t.role, text: t.lines.join('\n').trim() }))
    .filter((t) => t.text.length > 0);

  const hasUser = cleanedTurns.some((t) => t.role === 'user');
  const hasAssistant = cleanedTurns.some((t) => t.role === 'assistant');

  if (cleanedTurns.length < 2 || !hasUser || !hasAssistant) {
    return null;
  }

  const now = new Date().toISOString();
  const messages: ChatThreadMessage[] = cleanedTurns.map((t, idx) => ({
    id: makeImportId('tr-m', idx),
    role: t.role,
    text: t.text,
    at: now,
    source: t.role === 'assistant' ? 'ai' : undefined,
  }));

  const firstUser = messages.find((m) => m.role === 'user')?.text || '';
  const title =
    metaOverrides?.title ||
    inferredHeadingTitle ||
    cleanFilenameTitle(filename) ||
    (firstUser ? `${firstUser.replace(/\s+/g, ' ').slice(0, 56)}${firstUser.length > 56 ? '…' : ''}` : 'Imported Transcript');

  return {
    id: makeImportId('transcript', 0),
    title,
    createdAt: now,
    updatedAt: now,
    anchor: metaOverrides?.anchor || [...DEFAULT_IMPORT_ANCHOR],
    placeName: metaOverrides?.placeName || 'Imported Transcript',
    targetYear: metaOverrides?.year ?? 142,
    radiusKm: 250,
    mode: metaOverrides?.mode || 'discuss',
    voice: metaOverrides?.voice,
    tags: metaOverrides?.tags || ['imported', 'transcript'],
    importedFrom: 'transcript',
    messages,
  };
}

function inferHeadingOrFallbackTitle(body: string, filename?: string): string {
  const h = body.match(/^#{1,3}\s+(.+)$/m);
  if (h) return stripInlineMd(h[1]).slice(0, 80);
  const fromFile = cleanFilenameTitle(filename);
  if (fromFile) return fromFile;
  const firstLine = body
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (firstLine) return stripInlineMd(firstLine).slice(0, 64);
  return 'Imported Note';
}

/**
 * Universal External Knowledge Importer supporting:
 * - Atlas Knowledge Pack JSON (`schema: 'atlas-knowledge-pack-v1'`)
 * - ChatGPT `conversations.json` (mapping tree traversal)
 * - Claude export JSON (`chat_messages`)
 * - Obsidian / Markdown with YAML frontmatter (docs, memories, or round-tripped threads)
 * - Raw multi-turn transcripts (`User:` / `Human:` / `Assistant:` / `Claude:` / `GPT:`)
 * - Plain Markdown / text fallback as a `LibraryDocument`
 */
export function importExternalKnowledge(
  rawText: string,
  filename?: string
): ImportedKnowledgeResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      format: 'plain_text',
      docs: [],
      threads: [],
      memories: [],
      summary: 'Nothing to import (empty input).',
    };
  }

  // 1. JSON formats (Atlas Knowledge Pack, ChatGPT conversations.json, Claude export)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);

      // 1a. Atlas Knowledge Pack object
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const isAtlasPack =
          obj.schema === ATLAS_KNOWLEDGE_PACK_SCHEMA ||
          Array.isArray(obj.docs) ||
          Array.isArray(obj.libraryDocs) ||
          Array.isArray(obj.chatThreads) ||
          Array.isArray(obj.threads) ||
          Array.isArray(obj.memoryEntries) ||
          Array.isArray(obj.memories);

        if (isAtlasPack) {
          return parseAtlasBundle(obj);
        }

        // Single ChatGPT conversation object
        if (obj.mapping && typeof obj.mapping === 'object') {
          const threads = parseChatGptConversations([obj as RawChatGptConversation]);
          if (threads.length > 0) {
            return {
              format: 'chatgpt_json',
              docs: [],
              threads,
              memories: [],
              summary: buildImportSummary('chatgpt_json', 0, threads.length, 0),
            };
          }
        }

        // Single Claude conversation object or `{ conversations: [...] }`
        if (Array.isArray(obj.chat_messages)) {
          const threads = parseClaudeConversations([obj as RawClaudeConversation]);
          if (threads.length > 0) {
            return {
              format: 'claude_json',
              docs: [],
              threads,
              memories: [],
              summary: buildImportSummary('claude_json', 0, threads.length, 0),
            };
          }
        }

        if (Array.isArray(obj.conversations)) {
          const convs = obj.conversations as Array<Record<string, unknown>>;
          if (convs.some((c) => c && typeof c.mapping === 'object' && c.mapping !== null)) {
            const threads = parseChatGptConversations(convs as RawChatGptConversation[]);
            return {
              format: 'chatgpt_json',
              docs: [],
              threads,
              memories: [],
              summary: buildImportSummary('chatgpt_json', 0, threads.length, 0),
            };
          }
          if (convs.some((c) => c && Array.isArray(c.chat_messages))) {
            const threads = parseClaudeConversations(convs as RawClaudeConversation[]);
            return {
              format: 'claude_json',
              docs: [],
              threads,
              memories: [],
              summary: buildImportSummary('claude_json', 0, threads.length, 0),
            };
          }
        }
      }

      // 1b. Top-level array (ChatGPT conversations.json OR Claude export)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const items = parsed.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));

        if (items.some((item) => item.mapping && typeof item.mapping === 'object')) {
          const threads = parseChatGptConversations(items as RawChatGptConversation[]);
          return {
            format: 'chatgpt_json',
            docs: [],
            threads,
            memories: [],
            summary: buildImportSummary('chatgpt_json', 0, threads.length, 0),
          };
        }

        if (items.some((item) => Array.isArray(item.chat_messages))) {
          const threads = parseClaudeConversations(items as RawClaudeConversation[]);
          return {
            format: 'claude_json',
            docs: [],
            threads,
            memories: [],
            summary: buildImportSummary('claude_json', 0, threads.length, 0),
          };
        }
      }
    } catch {
      // Invalid JSON — fall through to Markdown / transcript / plain text parsing
    }
  }

  // 2. Obsidian / Markdown with YAML Frontmatter
  const fmParsed = parseSimpleYamlFrontmatter(trimmed);
  if (fmParsed) {
    const { frontmatter: fm, body } = fmParsed;
    const getStr = (k: string): string | undefined => {
      const v = fm[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
      return undefined;
    };
    const rawTags = fm.tags;
    const tags = Array.isArray(rawTags)
      ? rawTags.filter(Boolean)
      : typeof rawTags === 'string' && rawTags.trim()
        ? rawTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : undefined;

    const fmType = (getStr('type') || '').toLowerCase();
    const fmLifecycle = (getStr('lifecycle') || '').toLowerCase();
    const title = getStr('title') || inferHeadingOrFallbackTitle(body, filename);

    // 2a. Round-tripped exported chat_thread Markdown
    if (fmType === 'chat_thread') {
      const yearNum = Number(getStr('year'));
      const modeRaw = getStr('mode');
      const thread = tryParseTranscript(body, filename, {
        title,
        year: Number.isFinite(yearNum) && yearNum > 0 ? yearNum : 142,
        placeName: getStr('place') || 'Imported Chat',
        anchor: parseCoordsFromFrontmatter(fm.coords),
        mode:
          modeRaw && VALID_THREAD_MODES.has(modeRaw as NonNullable<ChatThreadRecord['mode']>)
            ? (modeRaw as ChatThreadRecord['mode'])
            : 'discuss',
        voice: getStr('voice'),
        tags,
      });
      if (thread) {
        thread.importedFrom = 'markdown_frontmatter';
        return {
          format: 'markdown_frontmatter',
          docs: [],
          threads: [thread],
          memories: [],
          summary: buildImportSummary('markdown_frontmatter', 0, 1, 0),
        };
      }
    }

    // 2b. Memory Card Markdown (`type: memory` OR `lifecycle:` present)
    if (fmType === 'memory' || fmType === 'memory_entry' || Boolean(fmLifecycle)) {
      const kindRaw = (getStr('kind') || '').toLowerCase();
      const kind: MemoryKind = VALID_MEMORY_KINDS.has(kindRaw as MemoryKind)
        ? (kindRaw as MemoryKind)
        : 'canon_fact';
      const lifecycle: MemoryLifecycle = VALID_MEMORY_LIFECYCLES.has(
        fmLifecycle as MemoryLifecycle
      )
        ? (fmLifecycle as MemoryLifecycle)
        : 'active';
      const scopeRaw = (getStr('scope') || '').toLowerCase();
      const scope: WorldMemoryEntry['scope'] = VALID_MEMORY_SCOPES.has(
        scopeRaw as WorldMemoryEntry['scope']
      )
        ? (scopeRaw as WorldMemoryEntry['scope'])
        : 'world';
      const expiresRaw = getStr('expiresat') || getStr('expires_at') || getStr('expires');

      const memory: Omit<WorldMemoryEntry, 'id' | 'createdAt' | 'updatedAt'> = {
        title,
        body: body || title,
        kind,
        lifecycle,
        scope,
        ageId: getStr('ageid') || getStr('age_id') || getStr('age'),
        factionId: (getStr('factionid') || getStr('faction_id') || getStr('faction')) as
          | FactionId
          | undefined,
        lonLat: parseCoordsFromFrontmatter(fm.coords || fm.lonlat),
        tags,
        expiresAt: expiresRaw ? coerceIsoDate(expiresRaw, expiresRaw) : undefined,
      };
      return {
        format: 'markdown_frontmatter',
        docs: [],
        threads: [],
        memories: [memory],
        summary: buildImportSummary('markdown_frontmatter', 0, 0, 1),
      };
    }

    // 2c. Standard Obsidian / Library Markdown Document
    const catRaw = (getStr('category') || '').toLowerCase();
    const category: LibraryDocCategory = VALID_DOC_CATEGORIES.has(catRaw as LibraryDocCategory)
      ? (catRaw as LibraryDocCategory)
      : 'note';
    const rawYear = getStr('yeartag') || getStr('year_tag') || getStr('year');
    const yearTag = rawYear ? (/^\d+$/.test(rawYear) ? `Y${rawYear}` : rawYear) : undefined;
    const summary = getStr('summary') || (filename ? `Imported from ${filename}` : undefined);

    const doc: Omit<LibraryDocument, 'id' | 'updatedAt'> = {
      title,
      category,
      body: body || trimmed,
      summary,
      factionId: (getStr('factionid') || getStr('faction')) as FactionId | undefined,
      yearTag,
      tags,
    };

    return {
      format: 'markdown_frontmatter',
      docs: [doc],
      threads: [],
      memories: [],
      summary: buildImportSummary('markdown_frontmatter', 1, 0, 0),
    };
  }

  // 3. Multi-turn Raw Transcript (`User:` / `Human:` / `Assistant:` / `Claude:` / `GPT:`)
  const parsedTranscript = tryParseTranscript(trimmed, filename);
  if (parsedTranscript) {
    return {
      format: 'transcript',
      docs: [],
      threads: [parsedTranscript],
      memories: [],
      summary: buildImportSummary('transcript', 0, 1, 0),
    };
  }

  // 4. Plain Text / Standard Markdown Fallback -> LibraryDocument
  const docTitle = inferHeadingOrFallbackTitle(trimmed, filename);
  const firstCleanLine = stripInlineMd(
    trimmed
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !l.startsWith('#')) || ''
  );
  const doc: Omit<LibraryDocument, 'id' | 'updatedAt'> = {
    title: docTitle,
    category: 'note',
    body: trimmed,
    summary:
      (filename ? `Imported from ${filename}` : firstCleanLine.slice(0, 140)) || undefined,
  };

  return {
    format: 'plain_text',
    docs: [doc],
    threads: [],
    memories: [],
    summary: buildImportSummary('plain_text', 1, 0, 0),
  };
}
