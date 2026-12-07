import { describe, expect, it } from 'vitest';
import { retrieveRelevantMemories, type MemoryCandidate } from './memory-retrieval';

const now = new Date('2026-11-14T12:00:00.000Z');

function memory(overrides: Partial<MemoryCandidate> & Pick<MemoryCandidate, 'id' | 'content'>): MemoryCandidate {
  const { id, content, ...metadata } = overrides;
  return {
    id,
    scope: 'user-shared',
    content,
    kind: 'context',
    source: 'manual',
    confidence: 0.8,
    importance: 0.5,
    createdAt: new Date('2026-11-10T12:00:00.000Z'),
    expiresAt: null,
    lastUsedAt: null,
    ...metadata,
  };
}

describe('retrieveRelevantMemories', () => {
  it('ranks relevant content ahead of a newer but unrelated memory', () => {
    const relevant = memory({
      id: 'relevant',
      content: 'The user is building Conclave, a multi-agent collaboration platform.',
      createdAt: new Date('2026-10-01T12:00:00.000Z'),
    });
    const recent = memory({
      id: 'recent',
      content: 'The room has a blue background and three chairs.',
      createdAt: new Date('2026-11-13T12:00:00.000Z'),
    });

    const result = retrieveRelevantMemories('How is the Conclave multi-agent platform progressing?', [recent, relevant], {
      limit: 5,
      maxCharacters: 2_000,
      now,
    });

    expect(result.selected.map((item) => item.id)).toEqual(['relevant', 'recent']);
  });

  it('excludes expired records before ranking', () => {
    const active = memory({ id: 'active', content: 'Current project preference' });
    const expired = memory({
      id: 'expired',
      content: 'Current project preference',
      expiresAt: new Date('2026-11-13T12:00:00.000Z'),
      importance: 1,
    });

    const result = retrieveRelevantMemories('project preference', [expired, active], {
      limit: 5,
      maxCharacters: 2_000,
      now,
    });

    expect(result.selected.map((item) => item.id)).toEqual(['active']);
  });

  it('respects entry and character limits', () => {
    const candidates = [
      memory({ id: 'one', content: 'Important project context about Conclave.' }),
      memory({ id: 'two', content: 'User prefers TypeScript and PostgreSQL.' }),
      memory({ id: 'three', content: 'A third memory that must not exceed the limit.' }),
    ];

    const result = retrieveRelevantMemories('Conclave project', candidates, {
      limit: 1,
      maxCharacters: 120,
      now,
    });

    expect(result.selected).toHaveLength(1);
    expect(result.context.length).toBeLessThanOrEqual(120);
  });

  it('returns no memory when either context limit is zero', () => {
    const candidates = [memory({ id: 'one', content: 'Useful memory' })];
    expect(retrieveRelevantMemories('useful', candidates, {
      limit: 0,
      maxCharacters: 100,
      now,
    })).toEqual({ selected: [], context: '' });
    expect(retrieveRelevantMemories('useful', candidates, {
      limit: 5,
      maxCharacters: 0,
      now,
    })).toEqual({ selected: [], context: '' });
  });

  it('uses recency, importance, confidence and a stable id tie-breaker for empty queries', () => {
    const recent = memory({
      id: 'b',
      content: 'A stable preference',
      createdAt: new Date('2026-11-13T12:00:00.000Z'),
    });
    const old = memory({
      id: 'a',
      content: 'An older stable preference',
      createdAt: new Date('2026-10-01T12:00:00.000Z'),
    });

    const result = retrieveRelevantMemories('', [old, recent], {
      limit: 2,
      maxCharacters: 2_000,
      now,
    });

    expect(result.selected.map((item) => item.id)).toEqual(['b', 'a']);
  });
});
