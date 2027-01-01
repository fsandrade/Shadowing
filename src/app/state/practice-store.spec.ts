import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { localDay } from '../core/days';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from './catalog-token';
import { CustomTopicStore } from './custom-topic-store';
import { HistoryService } from '../data/history-service';
import {
  PROGRESS_KEY,
  type StoredProgressV4,
  type StoredSentenceProgress,
} from '../data/progress-storage';
import { Clock } from '../platform/clock';
import { PracticeStore } from './practice-store';
import { SettingsStore } from './settings-store';
import { NO_SHUFFLE, signedOutBackend, storedSettings, TEST_CATALOG } from '../testing/catalog';
import type { Catalog } from '../core/catalog';
import { RANDOM } from '../platform/rng';

const DATA = TEST_CATALOG;
const NOW = Date.parse('2026-11-30T12:00:00Z');

const SRS_CATALOG: Catalog = {
  loadedAt: '2026-11-30T00:00:00Z',
  topics: [{ id: 'topic-a', name: 'A' }],
  sentences: Array.from({ length: 25 }, (_, i) => ({
    id: `s-${String(i).padStart(2, '0')}`,
    topicId: 'topic-a',
    text: `line ${i}`,
  })),
};

const UNLOCKED = [
  ...Array.from({ length: 8 }, (_, i) => `s-${String(i).padStart(2, '0')}`),
  's-20',
  's-24',
];

const TWO_TOPIC_CATALOG: Catalog = {
  loadedAt: '2026-11-30T00:00:00Z',
  topics: [
    { id: 'topic-a', name: 'A' },
    { id: 'topic-b', name: 'B' },
  ],
  sentences: [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `a-${i}`, topicId: 'topic-a', text: `a ${i}` })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: `b-${i}`, topicId: 'topic-b', text: `b ${i}` })),
  ],
};

const SRS_RECORDS: Record<string, Partial<StoredSentenceProgress>> = {
  's-00': { state: 'review', dueAt: NOW - 2 * 86_400_000, intervalDays: 10 },
  's-01': { state: 'review', dueAt: NOW - 86_400_000, intervalDays: 10 },
  's-02': { state: 'review', dueAt: NOW - 3 * 86_400_000, intervalDays: 10 },
  's-03': { state: 'learning', dueAt: NOW - 60_000, learningStep: 0 },
  's-04': { state: 'learning', dueAt: NOW - 120_000, learningStep: 1 },
  's-05': { state: 'relearning', dueAt: NOW - 30_000 },
  's-24': { state: 'review', dueAt: NOW + 86_400_000, intervalDays: 1 },
};

const EXPECTED_QUEUE = [
  'line 2',
  'line 0',
  'line 1',
  'line 4',
  'line 3',
  'line 5',
  'line 6',
  'line 7',
  'line 20',
];

function srsRecord(
  id: string,
  overrides: Partial<StoredSentenceProgress> = {},
): StoredSentenceProgress {
  return {
    sentenceId: id,
    state: 'new',
    lastStars: null,
    lastGrade: null,
    lastAttemptAt: null,
    dueAt: NOW,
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

function seedSrs(
  sentences: Record<string, Partial<StoredSentenceProgress>>,
  unlockedIds: readonly string[] = UNLOCKED,
  newTodayIds: readonly string[] = [],
): void {
  const data: StoredProgressV4 = {
    version: 4,
    sentences: Object.fromEntries(
      Object.entries(sentences).map(([id, value]) => [id, srsRecord(id, value)]),
    ),
    days: {},
    newByDay: { [localDay(new Date())]: [...newTodayIds] },
    unlocks: {
      'topic-a': {
        topicId: 'topic-a',
        unlockedSentenceIds: [...unlockedIds],
        lastUnlockedAt: null,
      },
    },
    scheduledAttempts: [],
    recentAttemptIds: [],
  };
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(data));
}

function setupSrs(catalog: Catalog = SRS_CATALOG) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...signedOutBackend(),
      { provide: SafeStorage, useValue: storedSettings() as unknown as SafeStorage },
      { provide: CATALOG, useValue: catalog },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      { provide: Clock, useValue: { now: () => NOW } },
    ],
  });
  return {
    store: TestBed.inject(PracticeStore),
    history: TestBed.inject(HistoryService),
    settings: TestBed.inject(SettingsStore),
  };
}

beforeEach(() => {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    localStorage.removeItem(key);
  }
});

function seedUnlocks(idsByTopic: Record<string, readonly string[]>): void {
  const data: StoredProgressV4 = {
    version: 4,
    sentences: {},
    days: {},
    newByDay: {},
    unlocks: Object.fromEntries(
      Object.entries(idsByTopic).map(([topicId, ids]) => [
        topicId,
        { topicId, unlockedSentenceIds: [...ids], lastUnlockedAt: null },
      ]),
    ),
    scheduledAttempts: [],
    recentAttemptIds: [],
  };
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(data));
}

function seedTwoTopics(introduced: readonly string[]): void {
  const unlocks = Object.fromEntries(
    ['topic-a', 'topic-b'].map((topicId) => [
      topicId,
      {
        topicId,
        unlockedSentenceIds: TWO_TOPIC_CATALOG.sentences
          .filter((s) => s.topicId === topicId)
          .map((s) => s.id),
        lastUnlockedAt: null,
      },
    ]),
  );
  const data: StoredProgressV4 = {
    version: 4,
    sentences: Object.fromEntries(
      introduced.map((id) => [id, srsRecord(id, { state: 'learning', dueAt: NOW + 60_000 })]),
    ),
    days: {},
    newByDay: { [localDay(new Date())]: [...introduced] },
    unlocks,
    scheduledAttempts: [],
    recentAttemptIds: [],
  };
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(data));
}

function setup() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...signedOutBackend(),
      {
        provide: SafeStorage,
        useValue: storedSettings({ srsDailyNewLimit: 200 }) as unknown as SafeStorage,
      },
      { provide: CATALOG, useValue: DATA },
      { provide: RANDOM, useValue: NO_SHUFFLE },
    ],
  });
  return {
    store: TestBed.inject(PracticeStore),
    settings: TestBed.inject(SettingsStore),
    custom: TestBed.inject(CustomTopicStore),
    history: TestBed.inject(HistoryService),
  };
}

describe('PracticeStore custom topic', () => {
  it('is not active for a corpus deck', () => {
    expect(setup().store.customActive()).toBe(false);
  });

  it('becomes active and empty when the custom topic is selected', () => {
    const { store } = setup();
    store.useCustomText();
    expect(store.customActive()).toBe(true);
    expect(store.lines()).toEqual([]);
    expect(store.hasLines()).toBe(false);
  });

  it('serves the custom sentences once there is text', () => {
    const { store, custom } = setup();
    custom.setText('One here. Two here!');
    store.useCustomText();
    expect(store.lines()).toEqual(['One here.', 'Two here!']);
    expect(store.hasLines()).toBe(true);
  });

  it('leaves the corpus decks untouched', () => {
    const { store, custom } = setup();
    custom.setText('Mine only.');
    expect(store.lines()).toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2']);
    store.selectTopic('a');
    expect(store.lines()).toEqual(['a1', 'a2', 'a3']);
  });

  it('refreshLines drops a stale shuffle and resets progress', () => {
    const { store, custom } = setup();
    custom.setText('One. Two. Three.');
    store.useCustomText();
    store.shuffleLines(() => 0);
    store.goTo(2);
    store.markSpoken(2);

    custom.setText('Only this one.');
    store.useCustomText();

    expect(store.lines()).toEqual(['Only this one.']);
    expect(store.index()).toBe(0);
    expect(store.spoken().size).toBe(0);
  });
});

describe('PracticeStore lines', () => {
  it('defaults to every line in deck order', () => {
    expect(setup().store.lines()).toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2']);
  });

  it('selectTopic pins one topic, returns to the catalog and resets progress', () => {
    const { store, settings } = setup();
    store.useCustomText();
    store.goTo(1);
    store.markSpoken(1);

    store.selectTopic('b');

    expect(settings.topicId()).toBe('b');
    expect(store.customActive()).toBe(false);
    expect(store.lines()).toEqual(['b1']);
    expect(store.index()).toBe(0);
    expect(store.spoken().size).toBe(0);
  });

  it('selectTopic with no topic practises the whole corpus', () => {
    const { store } = setup();
    store.selectTopic('b');
    store.selectTopic(null);
    expect(store.topicId()).toBeNull();
    expect(store.lines()).toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2']);
  });

  it('offers every topic that has sentences', () => {
    const topics = setup().store.topics();
    expect(topics).toEqual([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
    ]);
  });

  it('reports whether there is anything to practise', () => {
    const { store } = setup();
    expect(store.hasLines()).toBe(true);
    store.selectTopic('missing');
    expect(store.hasLines()).toBe(false);
  });
});

describe('PracticeStore progressive rendering', () => {
  const many: Catalog = {
    loadedAt: '2026-08-06T00:00:00Z',
    topics: [{ id: 'big', name: 'Big' }],
    sentences: Array.from({ length: 200 }, (_, i) => ({
      id: `s-${String(i).padStart(3, '0')}`,
      topicId: 'big',
      text: `line ${i}`,
    })),
  };

  function withMany() {
    seedUnlocks({ big: many.sentences.map((s) => s.id) });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...signedOutBackend(),
        {
          provide: SafeStorage,
          useValue: storedSettings({ srsDailyNewLimit: 200 }) as unknown as SafeStorage,
        },
        { provide: CATALOG, useValue: many },
        { provide: RANDOM, useValue: NO_SHUFFLE },
      ],
    });
    return TestBed.inject(PracticeStore);
  }

  it('renders only a first page, while lines() still holds everything', () => {
    const store = withMany();
    expect(store.lines().length).toBe(200);
    expect(store.visibleLines().length).toBe(60);
    expect(store.allRevealed()).toBe(false);
  });

  it('reveals another page on demand', () => {
    const store = withMany();
    store.revealMore();
    expect(store.visibleLines().length).toBe(120);
    store.revealMore();
    expect(store.visibleLines().length).toBe(180);
  });

  it('stops at the end of the list and reports everything revealed', () => {
    const store = withMany();
    for (let i = 0; i < 10; i++) {
      store.revealMore();
    }
    expect(store.visibleLines().length).toBe(200);
    expect(store.allRevealed()).toBe(true);
    expect(() => store.revealMore()).not.toThrow();
  });

  it('reveals nothing extra when the deck already fits in a page', () => {
    const store = setup().store;
    expect(store.visibleLines().length).toBe(store.lines().length);
    expect(store.allRevealed()).toBe(true);
  });

  it('extends the window so a jumped-to line is rendered', () => {
    const store = withMany();
    store.goTo(150);
    expect(store.visibleLines().length).toBeGreaterThan(150);
    expect(store.visibleLines()[150]).toBe('line 150');
  });

  it('extends the window as playback advances past the edge', () => {
    const store = withMany();
    store.goTo(58);
    const before = store.visibleLines().length;
    store.advance();
    store.advance();
    expect(store.visibleLines().length).toBeGreaterThanOrEqual(before);
    expect(store.visibleLines()[store.index()]).toBe(`line ${store.index()}`);
  });

  it('collapses back to a single page on deck change', () => {
    const store = withMany();
    store.goTo(150);
    expect(store.visibleLines().length).toBeGreaterThan(60);
    store.selectTopic('big');
    expect(store.visibleLines().length).toBe(60);
  });

  it('collapses back to a single page on shuffle', () => {
    const store = withMany();
    store.revealMore();
    store.revealMore();
    store.shuffleLines(() => 0);
    expect(store.visibleLines().length).toBe(60);
    expect(store.lines().length).toBe(200);
  });

  it('keeps visible lines a prefix of the full order, so indexes still line up', () => {
    const store = withMany();
    store.revealMore();
    const all = store.lines();
    store.visibleLines().forEach((line, i) => {
      expect(line).toBe(all[i]);
    });
  });
});

describe('PracticeStore unlocks', () => {
  const twentyFive: Catalog = {
    loadedAt: '2026-08-06T00:00:00Z',
    topics: [{ id: 'big', name: 'Big' }],
    sentences: Array.from({ length: 25 }, (_, i) => ({
      id: `s-${String(i).padStart(3, '0')}`,
      topicId: 'big',
      text: `line ${i}`,
    })),
  };

  function setupCatalog(catalog: Catalog) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...signedOutBackend(),
        {
          provide: SafeStorage,
          useValue: storedSettings({ srsDailyNewLimit: 200 }) as unknown as SafeStorage,
        },
        { provide: CATALOG, useValue: catalog },
        { provide: RANDOM, useValue: NO_SHUFFLE },
      ],
    });
    return { store: TestBed.inject(PracticeStore) };
  }

  it('uses persisted unlocks rather than deriving them from mastery', () => {
    seedUnlocks({ big: twentyFive.sentences.slice(0, 21).map((s) => s.id) });
    const { store } = setupCatalog(twentyFive);
    store.selectTopic('big');

    // Stored pool of 21 is below the target (max(20, 200) = 200), so it expands
    // to all 25 sentences in the topic.
    expect(store.lines()).toHaveLength(25);
    expect(store.lines()).toContain('line 20');
    expect(store.lines()).toContain('line 21');
    expect(store.countsFor('big')).toEqual({
      fresh: 25,
      learning: 0,
      relearning: 0,
      review: 0,
    });
  });

  it('counts unlocked lines per topic without leaking unlocks across topics', () => {
    const catalog: Catalog = {
      loadedAt: twentyFive.loadedAt,
      topics: [
        { id: 'big', name: 'Big' },
        { id: 'other', name: 'Other' },
      ],
      sentences: [
        ...twentyFive.sentences,
        ...Array.from({ length: 25 }, (_, i) => ({
          id: `t-${String(i).padStart(3, '0')}`,
          topicId: 'other',
          text: `other ${i}`,
        })),
      ],
    };
    seedUnlocks({
      big: catalog.sentences.slice(0, 21).map((s) => s.id),
      other: catalog.sentences.slice(25, 45).map((s) => s.id),
    });
    const { store } = setupCatalog(catalog);
    store.selectTopic(null);

    // Both stored pools (21 and 20) are below the target (max(20, 200) = 200),
    // so they expand to all 25 sentences in their respective topics.
    expect(store.lines()).toHaveLength(50);
    expect(store.countsFor('big').fresh).toBe(25);
    expect(store.countsFor('other').fresh).toBe(25);
    expect(store.countsFor(null).fresh).toBe(50);
  });
});

describe('PracticeStore SRS queue', () => {
  it('builds a frozen SRS queue and exposes four counts', () => {
    seedSrs(SRS_RECORDS);
    const { store, history } = setupSrs();
    store.selectTopic('topic-a');

    // Stored unlock pool (10 sentences) expands to the target of 20.
    // Fresh sentences appear in pool order (stored first, then extras).
    expect(store.lines()).toEqual([
      'line 2',
      'line 0',
      'line 1',
      'line 4',
      'line 3',
      'line 5',
      'line 6',
      'line 7',
      'line 20',
      'line 8',
      'line 9',
      'line 10',
      'line 11',
      'line 12',
      'line 13',
      'line 14',
      'line 15',
      'line 16',
      'line 17',
    ]);
    expect(store.countsFor('topic-a')).toEqual({
      fresh: 13,
      learning: 2,
      relearning: 1,
      review: 4,
    });

    seedSrs({ ...SRS_RECORDS, 's-06': { state: 'learning', dueAt: NOW - 1_000 } });
    history.refresh();

    // s-06 moves from fresh to learning steps.
    expect(store.lines()).toEqual([
      'line 2',
      'line 0',
      'line 1',
      'line 4',
      'line 3',
      'line 5',
      'line 6',
      'line 7',
      'line 20',
      'line 8',
      'line 9',
      'line 10',
      'line 11',
      'line 12',
      'line 13',
      'line 14',
      'line 15',
      'line 16',
      'line 17',
    ]);
    expect(store.countsFor('topic-a').learning).toBe(3);
  });

  it('uses persisted unlocks and excludes future reviews', () => {
    seedSrs(SRS_RECORDS);
    const { store } = setupSrs();
    store.selectTopic('topic-a');

    // Future review (s-24, due tomorrow) is excluded from the queue.
    expect(store.lines()).not.toContain('line 24');
    // Stored unlock (s-20) is included.
    expect(store.lines()).toContain('line 20');
    // Stored pool of 10 expands to the target of 20, so s-09 is now available.
    expect(store.lines()).toContain('line 9');
  });

  it('includes future reviews in extra practice', () => {
    seedSrs(SRS_RECORDS);
    const { store } = setupSrs();
    store.extraPractice.set(true);
    store.selectTopic('topic-a');

    // Extra practice uses the expanded pool of 20 sentences.
    expect(store.lines()).toContain('line 24');
    expect(store.lines()).toHaveLength(20);
  });

  it('reduces the daily new allowance by newToday', () => {
    seedSrs({});
    const { store, history, settings } = setupSrs();
    settings.setDailyNewLimit(5);
    store.selectTopic('topic-a');
    expect(store.lines()).toHaveLength(5);

    const introduced = UNLOCKED.slice(0, 4);
    seedSrs(
      Object.fromEntries(introduced.map((id) => [id, { state: 'learning', dueAt: NOW + 60_000 }])),
      UNLOCKED,
      introduced,
    );
    history.refresh();
    store.selectTopic('topic-a');
    expect(store.lines()).toHaveLength(1);
  });

  it('keeps a full allowance for a topic with no new sentences today', () => {
    seedTwoTopics(['a-0', 'a-1', 'a-2', 'a-3', 'a-4']);
    const { store, settings } = setupSrs(TWO_TOPIC_CATALOG);
    settings.setDailyNewLimit(5);

    store.selectTopic('topic-b');
    expect(store.lines()).toHaveLength(5);

    store.selectTopic('topic-a');
    expect(store.lines()).toHaveLength(0);
  });

  it('applies the allowance to every topic when all topics is selected', () => {
    seedTwoTopics(['a-0', 'a-1']);
    const { store, settings } = setupSrs(TWO_TOPIC_CATALOG);
    settings.setDailyNewLimit(5);

    store.selectTopic(null);
    expect(store.lines()).toHaveLength(8);
  });

  it('extra practice ignores the daily new allowance', () => {
    seedSrs({}, UNLOCKED, UNLOCKED);
    const { store } = setupSrs();
    store.extraPractice.set(true);
    store.selectTopic('topic-a');

    // Stored pool of 10 expands to the target of 20.
    expect(store.lines()).toHaveLength(20);
  });

  it('does not treat a future review as scheduled work', () => {
    seedSrs({ 's-00': { state: 'review', dueAt: NOW + 86_400_000, intervalDays: 1 } }, ['s-00']);
    const { store } = setupSrs();
    store.selectTopic('topic-a');

    // Future review is excluded from scheduled work.
    expect(store.countsFor('topic-a').review).toBe(1);
    expect(store.lines()).not.toContain('line 0');
    // The expanded pool introduces 19 new sentences instead.
    expect(store.lines()).toHaveLength(19);
    // New sentences count as scheduled work.
    expect(store.hasScheduled()).toBe(true);
  });

  it('expands the unlocked pool so the daily new limit applies to the topic list and activity', () => {
    // No stored unlocks → the pool is created fresh at the target size.
    const { store, settings } = setupSrs();
    store.selectTopic('topic-a');

    // Default limit is 20; pool is created at 20.
    expect(store.lines()).toHaveLength(20);
    expect(store.countsFor('topic-a').fresh).toBe(20);

    // Raising the limit expands the pool further (topic has 25 sentences).
    settings.setDailyNewLimit(100);
    TestBed.tick();

    expect(store.lines()).toHaveLength(25);
    expect(store.countsFor('topic-a').fresh).toBe(25);
  });

  it('does not shrink the pool when the daily new limit is lowered', () => {
    const { store, settings } = setupSrs();
    store.selectTopic('topic-a');

    expect(store.lines()).toHaveLength(20);

    settings.setDailyNewLimit(5);
    TestBed.tick();

    // Pool stays at 20 (sentences remain available), only 5 are introduced today.
    expect(store.countsFor('topic-a').fresh).toBe(20);
    expect(store.lines()).toHaveLength(5);
  });

  it('expands a stored unlock pool that is smaller than the daily new limit', () => {
    // Existing user with a stored pool of 10 sentences.
    seedSrs({}, ['s-00', 's-01', 's-02', 's-03', 's-04', 's-05', 's-06', 's-07', 's-08', 's-09']);
    const { store, settings } = setupSrs();
    store.selectTopic('topic-a');

    // Stored pool of 10, but target is max(20, 20) = 20, so the pool expands.
    expect(store.lines()).toHaveLength(20);
    expect(store.countsFor('topic-a').fresh).toBe(20);

    // Raising the daily new limit expands the pool further (topic has 25).
    settings.setDailyNewLimit(30);
    TestBed.tick();

    expect(store.lines()).toHaveLength(25);
    expect(store.countsFor('topic-a').fresh).toBe(25);
  });

  it('caps due reviews by the workload threshold when it changes', () => {
    seedSrs(
      {
        's-00': { state: 'review', dueAt: NOW - 1000 },
        's-01': { state: 'review', dueAt: NOW - 2000 },
        's-02': { state: 'review', dueAt: NOW - 3000 },
      },
      UNLOCKED,
    );
    const { store, settings } = setupSrs();
    settings.setDailyNewLimit(0);
    store.selectTopic('topic-a');

    // 3 due reviews, default workload threshold 20 → all 3 loaded.
    expect(store.lines()).toHaveLength(3);

    settings.setWorkloadThreshold(1);
    TestBed.tick();

    expect(store.lines()).toHaveLength(1);
  });
});

describe('PracticeStore navigation', () => {
  it('advances with wraparound', () => {
    const { store } = setup();
    store.selectTopic('a');
    store.advance();
    expect(store.index()).toBe(1);
    store.advance();
    store.advance();
    expect(store.index()).toBe(0);
  });

  it('steps back but never below zero', () => {
    const { store } = setup();
    store.goTo(1);
    store.back();
    expect(store.index()).toBe(0);
    store.back();
    expect(store.index()).toBe(0);
  });

  it('marks lines spoken', () => {
    const { store } = setup();
    store.markSpoken(0);
    store.markSpoken(2);
    expect(store.spoken().has(0)).toBe(true);
    expect(store.spoken().has(1)).toBe(false);
    expect(store.spoken().has(2)).toBe(true);
  });
});

describe('PracticeStore reset semantics', () => {
  it('selecting a deck resets index and spoken, matching the old full re-render', () => {
    const { store } = setup();
    store.goTo(2);
    store.markSpoken(0);
    store.selectTopic('a');
    expect(store.index()).toBe(0);
    expect(store.spoken().size).toBe(0);
  });

  it('shuffling reorders, resets index and spoken, and keeps every line', () => {
    const { store } = setup();
    store.goTo(3);
    store.markSpoken(0);
    store.shuffleLines(() => 0);

    expect(store.index()).toBe(0);
    expect(store.spoken().size).toBe(0);
    expect([...store.lines()].sort()).toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2']);
    expect(store.lines()).not.toEqual(['a1', 'a2', 'a3', 'b1', 'c1', 'c2']);
  });

  it('keeps a manual shuffle in force when the topic filter changes', () => {
    const { store } = setup();
    store.shuffleLines(() => 0);
    store.selectTopic('a');

    expect([...store.lines()].sort()).toEqual(['a1', 'a2', 'a3']);
    expect(store.index()).toBe(0);
  });
});
