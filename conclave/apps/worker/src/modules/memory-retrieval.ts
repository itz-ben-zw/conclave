export type MemoryScope = 'agent-private' | 'user-shared' | 'room-shared';

export interface MemoryCandidate {
  id: string;
  scope: MemoryScope;
  content: string;
  kind: string;
  source: string;
  confidence: number;
  importance: number;
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
}

export interface RankedMemory {
  memory: MemoryCandidate;
  score: number;
}

export interface MemoryRetrievalResult {
  selected: MemoryCandidate[];
  context: string;
}

const STOP_WORDS = new Set([
  'about', 'after', 'again', 'also', 'and', 'are', 'because', 'been', 'before',
  'being', 'but', 'can', 'could', 'did', 'does', 'doing', 'for', 'from', 'had',
  'has', 'have', 'here', 'how', 'into', 'its', 'just', 'more', 'most', 'not',
  'now', 'only', 'our', 'out', 'over', 'same', 'should', 'some', 'than', 'that',
  'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'too', 'under', 'use', 'was', 'were', 'what', 'when', 'where',
  'which', 'who', 'will', 'with', 'would', 'you', 'your',
]);

function tokenize(value: string): Set<string> {
  return new Set(
    (value.toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((token) => !STOP_WORDS.has(token))
  );
}

function clampUnit(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function memoryScore(
  memory: MemoryCandidate,
  queryTerms: Set<string>,
  now: Date
): number {
  const terms = tokenize(memory.content);
  let relevance = 0;

  if (queryTerms.size > 0 && terms.size > 0) {
    let matches = 0;
    for (const term of queryTerms) {
      if (terms.has(term)) matches += 1;
    }
    relevance = matches / queryTerms.size;
  }

  const referenceDate = memory.lastUsedAt && memory.lastUsedAt > memory.createdAt
    ? memory.lastUsedAt
    : memory.createdAt;
  const ageDays = Math.max(0, now.getTime() - referenceDate.getTime()) / 86_400_000;
  const recency = 1 / (1 + ageDays / 30);
  const confidence = clampUnit(memory.confidence);
  const importance = clampUnit(memory.importance);

  return relevance * 4 + importance * 1.5 + confidence * 0.75 + recency * 0.75;
}

function formatMemory(memory: MemoryCandidate): string {
  const confidence = clampUnit(memory.confidence).toFixed(2);
  const importance = clampUnit(memory.importance).toFixed(2);
  return `- [${memory.scope}/${memory.kind}; source=${memory.source}; confidence=${confidence}; importance=${importance}] ${memory.content}`;
}

/**
 * Rank only currently active records. Relevance dominates; importance,
 * confidence, and recency break ties and keep useful stable facts available
 * when the recent conversation does not repeat their exact wording.
 */
export function retrieveRelevantMemories(
  query: string,
  candidates: MemoryCandidate[],
  options: { limit: number; maxCharacters: number; now?: Date }
): MemoryRetrievalResult {
  const now = options.now ?? new Date();
  const limit = Number.isInteger(options.limit)
    ? Math.max(0, Math.min(20, options.limit))
    : 0;
  const maxCharacters = Number.isInteger(options.maxCharacters)
    ? Math.max(0, Math.min(10_000, options.maxCharacters))
    : 0;

  if (limit === 0 || maxCharacters === 0) {
    return { selected: [], context: '' };
  }

  const queryTerms = tokenize(query);
  const ranked: RankedMemory[] = candidates
    .filter((memory) =>
      memory.expiresAt === null || memory.expiresAt.getTime() > now.getTime()
    )
    .map((memory) => ({ memory, score: memoryScore(memory, queryTerms, now) }))
    .sort((a, b) =>
      b.score - a.score ||
      b.memory.importance - a.memory.importance ||
      b.memory.createdAt.getTime() - a.memory.createdAt.getTime() ||
      a.memory.id.localeCompare(b.memory.id)
    );

  const selected: MemoryCandidate[] = [];
  const lines: string[] = [];
  let characters = 0;

  for (const { memory } of ranked) {
    if (selected.length >= limit || characters >= maxCharacters) break;

    const line = formatMemory(memory);
    const remaining = maxCharacters - characters;
    if (line.length <= remaining) {
      selected.push(memory);
      lines.push(line);
      characters += line.length + 1;
      continue;
    }

    const truncated = line.slice(0, Math.max(0, remaining - 1)).trimEnd() + '…';
    if (truncated.length > 1) {
      selected.push(memory);
      lines.push(truncated);
      characters = maxCharacters;
    }
    break;
  }

  return { selected, context: lines.join('\n') };
}
