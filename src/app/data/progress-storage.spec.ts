import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../core/catalog';
import { localDay } from '../core/days';
import { IntervalScheduler } from '../core/srs/interval-scheduler';
import { DEFAULT_SRS_CONFIG, type SchedulingResult } from '../core/srs/types';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { CORPUS } from './corpus';
import { DECKS, DECK_SENTENCE_IDS } from './corpus-meta';
import {
  LEGACY_SESSIONS_KEY,
  PROGRESS_KEY,
  ProgressStorage,
  RECENT_ATTEMPTS_KEY,
  RECENT_LIMIT,
  type ScheduledAttemptInput,
} from './progress-storage';

interface Store {
  readonly map: Map<string, unknown>;
  readonly writes: Array<{ key: string; value: unknown }>;
  failKey?: string;
}

function buildCatalog(): Catalog {
  const sentences: Catalog['sentences'][number][] = [];
  for (const deck of DECKS) {
    const lines = CORPUS.decks.find((d) => d.id === deck.id)?.lines ?? [];
    const ids = DECK_SENTENCE_IDS[deck.id] ?? [];
    ids.forEach((id, i) => { if (lines[i] !== undefined) sentences.push({ id, topicId: deck.id, text: lines[i]! }); });
  }
  return { loadedAt: '2026-01-01T00:00:00Z', topics: DECKS.map((d) => ({ id: d.id, name: d.name })), sentences };
}

const TEST_CATALOG = buildCatalog();

function setup(initial: Record<string, unknown> = {}, failKey?: string) {
  const map = new Map<string, unknown>(Object.entries(initial));
  const writes: Array<{ key: string; value: unknown }> = [];
  const storage: Store = { map, writes, failKey };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: CATALOG, useValue: TEST_CATALOG },
      {
        provide: SafeStorage,
        useValue: {
          read: (key: string) => map.get(key) ?? null,
          write: (key: string, value: unknown) => {
            if (key === storage.failKey) { return false; }
            writes.push({ key, value });
            map.set(key, value);
            return true;
          },
          remove: (key: string) => { map.delete(key); return true; },
        } as unknown as SafeStorage,
      },
    ],
  });

  return { store: TestBed.inject(ProgressStorage), storage, writes };
}

function attempt(
  sentenceId: string,
  stars: number | null,
  attemptedAt: string,
  status: 'scored' | 'failed' = stars === null ? 'failed' : 'scored',
): Record<string, unknown> {
  return {
    id: `attempt-${sentenceId}-${attemptedAt}`,
    sessionId: 'session-1',
    sentenceId,
    mode: 'speech',
    status,
    stars,
    transcript: '',
    targetWordCount: 1,
    matchedWordCount: 1,
    similarity: 1,
    attemptedAt,
  };
}

function record(
  store: ProgressStorage,
  sentenceId: string,
  stars: number | null,
  attemptedAt = new Date().toISOString(),
): boolean {
  return store.recordAttempt({
    sessionId: 'session-1',
    sentenceId,
    mode: 'speech',
    status: stars === null ? 'failed' : 'scored',
    stars,
    transcript: '',
    targetWordCount: 1,
    matchedWordCount: 1,
    similarity: 1,
    attemptedAt,
  });
}

const NOW = Date.parse('2026-11-30T09:00:00.000Z');

function v3Sentence(id: string, bestStars: number, attemptedAt: unknown = NOW) {
  return {
    bestStars,
    lastStars: bestStars,
    lastAttemptedAt: attemptedAt,
    streak: bestStars >= 5 ? 1 : 0,
    mastered: bestStars >= 5,
    topicId: 'topic-a',
  };
}

function legacyV3() {
  const sentences: Record<string, unknown> = {};
  for (let i = 0; i < 19; i++) {
    sentences[`a-${String(i).padStart(2, '0')}`] = v3Sentence(`a-${i}`, 4);
  }
  sentences['bad-time'] = v3Sentence('bad-time', 0, 'not-a-timestamp');
  sentences['old-mastered'] = v3Sentence('old-mastered', 5);
  sentences['unmastered'] = v3Sentence('unmastered', 0);
  return { version: 3, sentences, days: {} };
}

function resultAt(intervalDays: number): SchedulingResult {
  return {
    state: 'review',
    dueAt: NOW + intervalDays * 86_400_000,
    intervalDays,
    learningStep: 0,
    repetitions: 1,
    lapses: 0,
    previousIntervalDays: null,
    stability: null,
    difficulty: null,
  };
}

function attemptAt(
  at: number,
  attemptId: string,
  result: SchedulingResult,
  extra = false,
): ScheduledAttemptInput {
  return {
    attemptId,
    sentenceId: 's1',
    at,
    rating: 'good',
    stateAtAttempt: 'review',
    result,
    extra,
    stars: 4,
    status: 'scored',
    mode: 'speech',
    transcript: '',
    targetWordCount: 1,
    matchedWordCount: 1,
    similarity: 1,
  };
}

function relearningAttemptFor(store: ProgressStorage, sentenceId: string): ScheduledAttemptInput {
  const progress = store.read().sentences[sentenceId]!;
  const at = NOW + 60_000;
  return {
    attemptId: `relearning-${sentenceId}`,
    sentenceId,
    at,
    rating: 'good',
    stateAtAttempt: 'review',
    result: new IntervalScheduler().schedule(progress, 'good', at, DEFAULT_SRS_CONFIG),
    extra: false,
    stars: 4,
    status: 'scored',
    mode: 'speech',
    transcript: '',
    targetWordCount: 1,
    matchedWordCount: 1,
    similarity: 1,
  };
}

beforeEach(() => TestBed.resetTestingModule());

describe('v4 migration', () => {
  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => vi.restoreAllMocks());

  it('migrates v3 progress, unlocks and invalid timestamps', () => {
    const { store } = setup({ [PROGRESS_KEY]: legacyV3() });
    const first = store.read();

    expect(first.version).toBe(4);
    expect(first.sentences['unmastered']).toMatchObject({
      state: 'learning',
      dueAt: NOW + 10 * 60_000,
    });
    expect(first.sentences['old-mastered']).toMatchObject({ state: 'review', intervalDays: 1 });
    expect(first.unlocks['topic-a'].unlockedSentenceIds).toContain('old-mastered');
    expect(first.sentences['bad-time'].lastAttemptAt).toBeNull();

    const unlockedBefore = first.unlocks['topic-a'].unlockedSentenceIds;
    store.recordScheduledAttempt(relearningAttemptFor(store, 'old-mastered'));
    expect(store.read().unlocks['topic-a'].unlockedSentenceIds).toEqual(unlockedBefore);
  });

  it('returns the same v4 record on repeated reads', () => {
    const { store } = setup({ [PROGRESS_KEY]: legacyV3() });

    const first = store.read();
    expect(store.read()).toEqual(first);
  });

  it('preserves previously unlocked sentences when a mastered sentence is in the shortest pool', () => {
    const sentences: Record<string, unknown> = {};
    for (let i = 0; i < 25; i++) {
      const id = `a-${String(i).padStart(2, '0')}`;
      sentences[id] = { ...v3Sentence(id, i === 5 ? 5 : 0), text: 'word '.repeat(i).trim() };
    }
    const { store } = setup({ [PROGRESS_KEY]: { version: 3, sentences, days: {} } });

    const unlocked = store.read().unlocks['topic-a'].unlockedSentenceIds;
    expect(unlocked).toHaveLength(21);
    expect(unlocked).toContain('a-20');
  });

  it('retries migration after a failed write without resetting fields', () => {
    const v3 = legacyV3();
    const { store, storage } = setup({ [PROGRESS_KEY]: v3 }, PROGRESS_KEY);

    const first = store.read();
    expect(storage.map.get(PROGRESS_KEY)).toBe(v3);
    storage.failKey = undefined;
    const second = store.read();

    expect(second).toEqual(first);
    expect(second.sentences['unmastered'].state).toBe('learning');
  });

  it('keys days by local midnight rather than UTC midnight', () => {
    const { store } = setup();
    const late = new Date(2026, 10, 29, 23, 59).getTime();
    const early = new Date(2026, 10, 30, 0, 1).getTime();

    store.addPractice(late, 60_000);
    store.addPractice(early, 30_000);

    expect(store.read().days).toEqual({
      [localDay(new Date(late))]: {
        practisedMs: 60_000, scoredAttempts: 0, starsSum: 0, sentenceIds: [],
      },
      [localDay(new Date(early))]: {
        practisedMs: 30_000, scoredAttempts: 0, starsSum: 0, sentenceIds: [],
      },
    });
  });

  it('falls back to safe defaults for partial v3 records and ignores invalid times', () => {
    const { store } = setup({ [PROGRESS_KEY]: {
      version: 3,
      sentences: { partial: { bestStars: 4, lastAttemptedAt: 'not-a-date' } },
      days: {
        '2026-11-30': {
          practisedMs: 'oops', scoredAttempts: null, starsSum: NaN, sentenceIds: ['ok', 7],
        },
      },
    } });

    expect(store.read().sentences['partial']).toMatchObject({
      state: 'learning',
      lastAttemptAt: null,
      lastAttemptedAt: 0,
      bestStars: 4,
      streak: 0,
      mastered: false,
      dueAt: NOW + 10 * 60_000,
    });
    expect(store.read().days['2026-11-30']).toEqual({
      practisedMs: 0, scoredAttempts: 0, starsSum: 0, sentenceIds: ['ok'],
    });
  });
});

describe('scheduled attempts', () => {
  it('ignores stale attempts and duplicate ids', () => {
    const { store } = setup();

    store.recordScheduledAttempt(attemptAt(NOW + 1000, 'id-1', resultAt(10)));
    store.recordScheduledAttempt(attemptAt(NOW, 'id-2', resultAt(20)));
    store.recordScheduledAttempt(attemptAt(NOW + 1000, 'id-1', resultAt(30)));

    expect(store.read().sentences['s1']).toMatchObject(resultAt(10));
    expect(store.read().days[localDay(new Date(NOW + 1000))].scoredAttempts).toBe(1);
    expect(store.read().scheduledAttempts).toHaveLength(2);
  });

  it('charges newByDay once and never for extra practice', () => {
    const { store } = setup();
    const day = localDay(new Date(NOW));

    store.recordScheduledAttempt({
      ...attemptAt(NOW, 'new-1', resultAt(1)),
      stateAtAttempt: 'new',
    });
    store.recordScheduledAttempt({
      ...attemptAt(NOW + 1000, 'extra-1', resultAt(2), true),
      sentenceId: 's2',
    });

    const progress = store.read();
    expect(progress.newByDay[day]).toEqual(['s1']);
    expect(progress.sentences['s2']).toBeUndefined();
    expect(progress.scheduledAttempts.map((a) => a.extra)).toEqual([false, true]);
  });

  it('unlocks the next shortest sentence and persists the time', () => {
    const { store } = setup();
    const catalog: Catalog = {
      loadedAt: '',
      topics: [{ id: 'topic-a', name: 'A' }],
      sentences: Array.from({ length: 22 }, (_, i) => ({
        id: `a-${String(i).padStart(2, '0')}`,
        topicId: 'topic-a',
        text: `${'word '.repeat(i).trim()}`,
      })),
    };

    expect(store.unlockNext(catalog, 'topic-a', NOW)).toBe(true);

    const unlocked = store.read().unlocks['topic-a'];
    expect(unlocked.unlockedSentenceIds).toHaveLength(21);
    expect(unlocked.unlockedSentenceIds).toContain('a-20');
    expect(unlocked.lastUnlockedAt).toBe(NOW);
  });
});

describe('ProgressStorage', () => {
  it('stores per-sentence progress and per-day totals, not a growing attempt log', () => {
    const { store, storage } = setup();
    const at = '2026-11-24T09:00:00.000Z';

    expect(record(store, 's1', 3, at)).toBe(true);
    expect(record(store, 's1', 5, at)).toBe(true);
    expect(record(store, 's2', null, at)).toBe(true);

    const progress = store.read();
    expect(progress.sentences['s1']).toMatchObject({
      bestStars: 5,
      lastStars: 5,
      lastAttemptedAt: Date.parse(at),
      streak: 1,
      mastered: false,
    });
    expect(progress.sentences['s2']).toMatchObject({
      bestStars: 0,
      lastStars: 0,
      lastAttemptedAt: Date.parse(at),
      streak: 0,
      mastered: false,
    });
    expect(progress.days['2026-11-24']).toEqual({
      practisedMs: 0,
      scoredAttempts: 2,
      starsSum: 8,
      sentenceIds: ['s1'],
    });
    expect(storage.map.get(PROGRESS_KEY)).toEqual(progress);
    expect((storage.map.get(RECENT_ATTEMPTS_KEY) as unknown[]).length).toBe(3);
  });

  it('keeps only the most recent attempts in the bounded log', () => {
    const { store, storage } = setup();

    for (let i = 0; i < RECENT_LIMIT + 5; i++) {
      record(store, `s${i}`, 5, new Date(2026, 0, 1, 0, 0, i).toISOString());
    }

    const recent = storage.map.get(RECENT_ATTEMPTS_KEY) as Array<{ sentenceId: string }>;
    expect(recent).toHaveLength(RECENT_LIMIT);
    expect(recent[0].sentenceId).toBe('s5');
    expect(recent.at(-1)?.sentenceId).toBe(`s${RECENT_LIMIT + 4}`);
  });

  it('adds practice time to the day the session started', () => {
    const { store } = setup();

    expect(store.addPractice(Date.parse('2026-11-24T23:30:00.000Z'), 90_000)).toBe(true);

    expect(store.read().days['2026-11-24'].practisedMs).toBe(90_000);
  });

  it('migrates legacy attempts and sessions, then bounds the old log', () => {
    const at = '2026-11-24T09:00:00.000Z';
    const legacyAttempts = [
      attempt('s1', 3, at),
      attempt('s1', 5, at),
      attempt('s2', null, at),
    ];
    const { store, storage } = setup({
      [RECENT_ATTEMPTS_KEY]: legacyAttempts,
      [LEGACY_SESSIONS_KEY]: [{
        id: 'session-1',
        startedAt: at,
        practisedMs: 120_000,
      }],
    });

    const progress = store.read();

    expect(progress.sentences['s1'].bestStars).toBe(5);
    expect(progress.days['2026-11-24']).toMatchObject({
      practisedMs: 120_000,
      scoredAttempts: 2,
      starsSum: 8,
    });
    expect((storage.map.get(RECENT_ATTEMPTS_KEY) as unknown[]).length).toBe(3);
    expect(storage.map.has(LEGACY_SESSIONS_KEY)).toBe(false);
  });

  it('still returns migrated data when the compact write fails', () => {
    const at = '2026-11-24T09:00:00.000Z';
    const { store, storage } = setup({
      [RECENT_ATTEMPTS_KEY]: [attempt('s1', 5, at)],
      [LEGACY_SESSIONS_KEY]: [{ id: 's', startedAt: at, practisedMs: 60_000 }],
    }, PROGRESS_KEY);

    expect(store.read().sentences['s1'].bestStars).toBe(5);
    expect(storage.map.has(LEGACY_SESSIONS_KEY)).toBe(true);
  });

  it('reports a failed write instead of throwing or pretending it saved', () => {
    const { store } = setup({}, PROGRESS_KEY);

    expect(record(store, 's1', 5)).toBe(false);
    expect(() => record(store, 's1', 5)).not.toThrow();
  });

  it('masters a sentence after three consecutive good ratings and writes version 4', () => {
    const { store, storage } = setup();
    const start = Date.parse('2026-11-24T09:00:00.000Z');
    const at = (i: number) => new Date(start + i).toISOString();

    record(store, 's1', 4, at(0));
    record(store, 's1', 5, at(1));
    record(store, 's1', 4, at(2));

    const progress = store.read();
    expect(progress.version).toBe(4);
    expect(progress.sentences['s1']).toMatchObject({
      bestStars: 5, lastStars: 4, streak: 3, mastered: true,
    });
    expect((storage.map.get(PROGRESS_KEY) as { version: number }).version).toBe(4);
  });

  it('resets the streak on a failed rating but keeps mastery once earned', () => {
    const { store } = setup();
    const start = Date.parse('2026-11-24T09:00:00.000Z');
    const at = (i: number) => new Date(start + i).toISOString();

    record(store, 's1', 4, at(0));
    record(store, 's1', null, at(1));
    expect(store.read().sentences['s1']).toMatchObject({ streak: 0, mastered: false });

    record(store, 's1', 4, at(2));
    record(store, 's1', 5, at(3));
    record(store, 's1', 4, at(4));
    record(store, 's1', null, at(5));
    expect(store.read().sentences['s1']).toMatchObject({ streak: 0, mastered: true });
  });

  it('breaks a streak on a three-star rating', () => {
    const { store } = setup();
    const start = Date.parse('2026-11-24T09:00:00.000Z');
    const at = (i: number) => new Date(start + i).toISOString();

    record(store, 's1', 4, at(0));
    record(store, 's1', 4, at(1));
    record(store, 's1', 3, at(2));

    expect(store.read().sentences['s1']).toMatchObject({ streak: 0, mastered: false });
  });

  it('restarts the streak after a three-star rating', () => {
    const { store } = setup();
    const start = Date.parse('2026-11-24T09:00:00.000Z');
    const at = (i: number) => new Date(start + i).toISOString();

    record(store, 's1', 4, at(0));
    record(store, 's1', 3, at(1));
    record(store, 's1', 4, at(2));

    expect(store.read().sentences['s1']).toMatchObject({ streak: 1, mastered: false });
  });

  it('ignores an older rating when updating the streak', () => {
    const { store } = setup();
    const start = Date.parse('2026-11-24T09:00:00.000Z');
    const at = (i: number) => new Date(start + i).toISOString();

    record(store, 's1', 4, at(5));
    record(store, 's1', 4, at(0));

    expect(store.read().sentences['s1']).toMatchObject({
      lastStars: 4, streak: 1, lastAttemptedAt: Date.parse(at(5)),
    });
  });

  it('upgrades stored version 2 progress, treating five stars as mastered', () => {
    const at = '2026-11-24T09:00:00.000Z';
    const day = {
      practisedMs: 60_000, scoredAttempts: 2, starsSum: 9, sentenceIds: ['s1'],
    };
    const { store, storage } = setup({
      [PROGRESS_KEY]: {
        version: 2,
        sentences: {
          s1: { bestStars: 5, lastStars: 4, lastAttemptedAt: Date.parse(at) },
          s2: { bestStars: 4, lastStars: 0, lastAttemptedAt: Date.parse(at) },
          s3: { bestStars: 4, lastStars: 4, lastAttemptedAt: Date.parse(at) },
        },
        days: { '2026-11-24': day },
      },
    });

    const progress = store.read();
    expect(progress.version).toBe(4);
    expect(progress.sentences['s1']).toMatchObject({ streak: 1, mastered: true });
    expect(progress.sentences['s2']).toMatchObject({ streak: 0, mastered: false });
    expect(progress.sentences['s3']).toMatchObject({ streak: 0, mastered: false });
    expect(progress.days['2026-11-24']).toEqual(day);
    expect((storage.map.get(PROGRESS_KEY) as { version: number }).version).toBe(4);
  });
});
