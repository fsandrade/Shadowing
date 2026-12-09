import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../core/days';
import { HistoryService } from './history-service';
import { PROGRESS_KEY } from './progress-storage';
import { CATALOG } from '../state/catalog-token';
import { CORPUS } from './corpus';
import { DECKS, DECK_SENTENCE_IDS } from './corpus-meta';

function storageKeys() {
  return Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'));
}

beforeEach(() => {
  for (const key of storageKeys()) { localStorage.removeItem(key); }
  TestBed.configureTestingModule({ providers: [{ provide: CATALOG, useValue: TEST_CATALOG }] });
});

afterEach(() => vi.restoreAllMocks());



function buildCatalog() {
  const sentences: { id: string; topicId: string; text: string }[] = [];
  for (const deck of DECKS) {
    const lines = CORPUS.decks.find((d) => d.id === deck.id)?.lines ?? [];
    const ids = DECK_SENTENCE_IDS[deck.id] ?? [];
    ids.forEach((id, i) => { if (lines[i] !== undefined) sentences.push({ id, topicId: deck.id, text: lines[i]! }); });
  }
  return { loadedAt: '2026-01-01T00:00:00Z', topics: DECKS.map((d) => ({ id: d.id, name: d.name })), sentences };
}

const TEST_CATALOG = buildCatalog();
describe('HistoryService', () => {
  it('returns null with no stored progress', () => {
    const history = TestBed.inject(HistoryService);
    expect(history.totals()).toBeNull();
    expect(history.accumulated()).toBeNull();
  });

  it('computes totals from stored sessions and attempts', () => {
    const today = new Date().toISOString();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();

    const sessions = [
      { id: 's1', activity: 'speaking', deckId: 'a', startedAt: today, endedAt: today,
        elapsedMs: 60000, practisedMs: 60000, plannedDurationMin: 10, sentencesPracticed: 2, starsEarned: 8 },
      { id: 's2', activity: 'speaking', deckId: 'a', startedAt: yesterday, endedAt: yesterday,
        elapsedMs: 30000, practisedMs: 30000, plannedDurationMin: 10, sentencesPracticed: 0, starsEarned: 0 },
    ];
    const attempts = [
      { id: 'a1', sessionId: 's1', sentenceId: 'sent-1', mode: 'speech', status: 'scored',
        stars: 5, transcript: 'hi', targetWordCount: 1, matchedWordCount: 1, similarity: 1, attemptedAt: today },
      { id: 'a2', sessionId: 's1', sentenceId: 'sent-2', mode: 'speech', status: 'scored',
        stars: 3, transcript: 'yo', targetWordCount: 1, matchedWordCount: 1, similarity: 1, attemptedAt: today },
      { id: 'a3', sessionId: 's1', sentenceId: 'sent-1', mode: 'speech', status: 'failed',
        stars: null, transcript: '', targetWordCount: 1, matchedWordCount: 0, similarity: 0, attemptedAt: today },
    ];
    localStorage.setItem('shadowing.sessions', JSON.stringify(sessions));
    localStorage.setItem('shadowing.attempts', JSON.stringify(attempts));

    const history = TestBed.inject(HistoryService);
    const totals = history.totals()!;
    const accumulated = history.accumulated()!;

    expect(totals.daysStudied).toBe(2);
    expect(totals.practisedMs).toBe(90000);
    expect(totals.sentencesPractised).toBe(2);
    expect(totals.sentencesDistinct).toBe(2);
    expect(totals.averageStars).toBe(4);
    expect(totals.currentStreak).toBe(2);
    expect(totals.longestStreak).toBe(2);
    expect(totals.today.sentencesPractised).toBe(2);
    expect(totals.today.practisedMs).toBe(60000);

    expect(accumulated.currentStreak).toBe(2);
    expect(accumulated.longestStreak).toBe(2);
  });
});

function srsSentence(overrides: Record<string, unknown>) {
  return {
    sentenceId: 's1',
    state: 'new',
    lastStars: null,
    lastGrade: null,
    lastAttemptAt: null,
    dueAt: Date.now(),
    intervalDays: 0,
    learningStep: 0,
    repetitions: 0,
    lapses: 0,
    totalAttempts: 0,
    previousIntervalDays: null,
    stability: null,
    difficulty: null,
    lastAttemptId: null,
    bestStars: 0,
    lastAttemptedAt: 0,
    streak: 0,
    mastered: false,
    ...overrides,
  };
}

describe('HistoryService SRS progress', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: CATALOG, useValue: TEST_CATALOG }] });
  });
  it('exposes SRS progress, unlocks and today new count', () => {
    const today = localDay(new Date());
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      version: 4,
      sentences: {
        r1: srsSentence({ sentenceId: 'r1', state: 'review', intervalDays: 21, lapses: 1 }),
        l1: srsSentence({ sentenceId: 'l1', state: 'learning' }),
      },
      days: {},
      newByDay: { [today]: ['r1', 'l1'] },
      unlocks: {
        'topic-a': {
          topicId: 'topic-a',
          unlockedSentenceIds: ['r1', 'l1'],
          lastUnlockedAt: 100,
        },
      },
      scheduledAttempts: [],
      recentAttemptIds: [],
    }));

    const history = TestBed.inject(HistoryService);
    history.refresh();

    expect(history.srsProgress().get('r1')).toMatchObject({ state: 'review', intervalDays: 21 });
    expect(history.unlocks().get('topic-a')?.unlockedSentenceIds).toEqual(['r1', 'l1']);
    expect(history.newTodayIds()).toEqual(new Set(['r1', 'l1']));
    expect(history.newToday()).toBe(2);
  });

  it('computes retention, mature, workload and lapses from stored SRS data', () => {
    const now = Date.now();
    const attempt = (
      sentenceId: string,
      stateAtAttempt: string,
      rating: string,
      extra = false,
    ) => ({ sentenceId, stateAtAttempt, rating, at: now, extra });
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      version: 4,
      sentences: {
        r1: srsSentence({ sentenceId: 'r1', state: 'review', intervalDays: 21 }),
        r2: srsSentence({ sentenceId: 'r2', state: 'review', intervalDays: 5, lapses: 1 }),
        l1: srsSentence({ sentenceId: 'l1', state: 'learning', dueAt: now - 1 }),
        l2: srsSentence({ sentenceId: 'l2', state: 'learning', dueAt: now + 60_000 }),
        rl1: srsSentence({ sentenceId: 'rl1', state: 'relearning', dueAt: now - 1, lapses: 2 }),
      },
      days: {},
      newByDay: {},
      unlocks: {},
      scheduledAttempts: [
        attempt('r1', 'review', 'good'),
        attempt('r2', 'review', 'again'),
        attempt('rl1', 'relearning', 'good'),
        attempt('r1', 'review', 'good', true),
        attempt('l1', 'learning', 'good'),
      ],
      recentAttemptIds: [],
    }));

    const history = TestBed.inject(HistoryService);

    expect(history.srsStats()).toEqual({
      retentionRate: 2 / 3,
      mature: 1,
      learningWorkload: 2,
      lapses: 3,
    });
  });

  it('returns empty stats before any scheduled attempts', () => {
    const history = TestBed.inject(HistoryService);
    expect(history.srsStats()).toEqual({
      retentionRate: null,
      mature: 0,
      learningWorkload: 0,
      lapses: 0,
    });
  });

  it('uses local days for today totals across midnight', () => {
    const today = new Date();
    const day = (date: Date) => ({
      id: `a-${date.getTime()}`,
      sessionId: 's',
      sentenceId: 's1',
      mode: 'speech',
      status: 'scored',
      stars: 4,
      transcript: '',
      targetWordCount: 1,
      matchedWordCount: 1,
      similarity: 1,
      attemptedAt: date.toISOString(),
    });
    localStorage.setItem('shadowing.attempts', JSON.stringify([
      day(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 23, 59)),
      day(new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 1)),
    ]));

    const totals = TestBed.inject(HistoryService).totals()!;
    expect(totals.today.sentencesPractised).toBe(1);
    expect(totals.today.practisedMs).toBe(0);
  });

  it('compares dueAt as absolute milliseconds, not local-day labels', () => {
    const now = Date.parse('2026-11-30T12:00:00.000Z');
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      version: 4,
      sentences: {
        due: srsSentence({ sentenceId: 'due', state: 'learning', dueAt: now - 1 }),
        future: srsSentence({ sentenceId: 'future', state: 'learning', dueAt: now + 1 }),
      },
      days: {},
      newByDay: {},
      unlocks: {},
      scheduledAttempts: [],
      recentAttemptIds: [],
    }));
    vi.spyOn(Date, 'now').mockReturnValue(now);

    expect(TestBed.inject(HistoryService).srsStats().learningWorkload).toBe(1);
  });

  it('migrates partial v3 records with safe defaults and ignores invalid times', () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      version: 3,
      sentences: { partial: { bestStars: 4, lastAttemptedAt: 'not-a-date' } },
      days: { [localDay(new Date())]: { practisedMs: 0, sentenceIds: ['partial'] } },
    }));

    const history = TestBed.inject(HistoryService);
    expect(history.srsProgress().get('partial')).toMatchObject({
      state: 'learning',
      lastAttemptAt: null,
      intervalDays: 0,
    });
    expect(history.totals()).toMatchObject({
      daysStudied: 0,
      sentencesPractised: 0,
      averageStars: null,
    });
  });
});
