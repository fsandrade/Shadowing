import type { Catalog, Sentence, Topic } from '../core/catalog';

export type SentenceIds = ReadonlyMap<string, string>;

export interface Content {
  readonly catalog: Catalog;
  readonly sentenceIds: SentenceIds;
}

function stamp(): string {
  return `${new Date().toISOString().slice(0, 19)}Z`;
}

function hashOrder(id: string, seed: string): number {
  let h = 0x811c9dc5;
  const s = `${id}${seed}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export async function loadContent(seed: string): Promise<Content> {
  const [{ CORPUS }, { DECK_SENTENCE_IDS, DECKS }] = await Promise.all([
    import('./corpus'),
    import('./corpus-meta'),
  ]);

  const sentenceIds = new Map<string, string>();
  const sentences: Sentence[] = [];

  for (const deck of DECKS) {
    const sourceDeck = CORPUS.decks.find((d) => d.id === deck.id);
    const deckSentences = sourceDeck?.lines ?? [];
    const ids = DECK_SENTENCE_IDS[deck.id] ?? [];
    if (ids.length !== deckSentences.length) {
      throw new Error(`Sentence id count does not match deck "${deck.id}".`);
    }
    deckSentences.forEach((content, i) => {
      const id = ids[i]!;
      const hint = sourceDeck?.hints?.[String(i)];
      sentences.push({
        id,
        topicId: deck.id,
        text: content,
        ...(hint !== undefined ? { hint } : {}),
      });
      sentenceIds.set(content, id);
    });
  }

  if (!sentences.length) {
    throw new Error('The bundled corpus has no sentences.');
  }

  sentences.sort((a, b) => hashOrder(a.id, seed) - hashOrder(b.id, seed));

  const topics: Topic[] = DECKS.map((d) => ({ id: d.id, name: d.name }));

  return {
    catalog: { loadedAt: stamp(), topics, sentences },
    sentenceIds,
  };
}
