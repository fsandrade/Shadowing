import { TestBed } from '@angular/core/testing';
import type { Provider } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Catalog } from '../core/catalog';
import { localDay } from '../core/days';
import { Clock } from '../platform/clock';
import { SafeStorage } from '../platform/storage';
import { BannerStore } from '../state/banner-store';
import { CATALOG as CATALOG_TOKEN } from '../state/catalog-token';
import { MESSAGES } from '../state/messages';
import { SettingsStore } from '../state/settings-store';
import { HistoryService } from './history-service';
import { PROGRESS_KEY, ProgressStorage, type StoredProgressV4 } from './progress-storage';
import { SENTENCE_IDS, type Attempt, ProgressService } from './progress-service';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const LINE = 'I must\'ve <b>hit the snooze button</b> like four times this morning.';
const PLAIN = 'I must\'ve hit the snooze button like four times this morning.';
const OTHER = 'A second sentence for the same topic.';

const CATALOG: Catalog = {
  loadedAt: '2026-11-30T00:00:00Z',
  topics: [
    { id: 'topic-a', name: 'A' },
    { id: 'topic-b', name: 'B' },
  ],
  sentences: [
    { id: 's1', topicId: 'topic-a', text: LINE },
    { id: 's2', topicId: 'topic-a', text: OTHER },
    ...Array.from({ length: 21 }, (_, i) => ({
      id: `extra-${String(i).padStart(2, '0')}`, topicId: 'topic-a', text: `Extra sentence ${i}.`,
    })),
  ],
};

const IDS = new Map([[LINE, 's1'], [OTHER, 's2']]);

function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    line: LINE,
    baseText: PLAIN,
    transcript: PLAIN,
    stars: 4,
    status: 'scored',
    attemptId: 'a1',
    extra: false,
    mode: 'speech',
    correct: null,
    ...overrides,
  };
}

function clearStorage(): void {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    localStorage.removeItem(key);
  }
}

function storedProgress(): StoredProgressV4 {
  return JSON.parse(localStorage.getItem(PROGRESS_KEY)!) as StoredProgressV4;
}

function setup(initial: Record<string, unknown> = {}, storage?: SafeStorage) {
  clearStorage();
  for (const [key, value] of Object.entries(initial)) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  const providers: Provider[] = [
    { provide: CATALOG_TOKEN, useValue: CATALOG },
    { provide: SENTENCE_IDS, useValue: IDS },
    { provide: Clock, useValue: { now: () => NOW, ticks: () => 0 } },
    ...(storage ? [{ provide: SafeStorage, useValue: storage }] : []),
  ];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers });

  const storageService = TestBed.inject(ProgressStorage);
  const scheduled = vi.spyOn(storageService, 'recordScheduledAttempt');
  const unlock = vi.spyOn(storageService, 'unlockNext');
  return {
    progress: TestBed.inject(ProgressService),
    history: TestBed.inject(HistoryService),
    settings: TestBed.inject(SettingsStore),
    scheduled,
    unlock,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearStorage();
});

describe('ProgressService scheduling', () => {
  it('schedules one final result and unlocks on graduation', () => {
    const { progress, scheduled, unlock } = setup();
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ attemptId: 'a1' }));
    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({
      sentenceId: 's1',
      rating: 'good',
      result: expect.objectContaining({ state: 'learning' }),
    }));

    progress.record(attempt({ attemptId: 'a2' }));
    progress.record(attempt({ attemptId: 'a3' }));

    expect(scheduled).toHaveBeenCalledTimes(3);
    expect(unlock).toHaveBeenCalledExactlyOnceWith(CATALOG, 'topic-a', NOW);
  });

  it('exposes a graduation unlock through the unlocks signal immediately', () => {
    const { progress, history } = setup();
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ attemptId: 'a1' }));
    progress.record(attempt({ attemptId: 'a2' }));
    progress.record(attempt({ attemptId: 'a3' }));

    expect(history.unlocks().get('topic-a')).toEqual({
      topicId: 'topic-a',
      unlockedSentenceIds: expect.arrayContaining(['extra-20']),
      lastUnlockedAt: NOW,
    });
    expect(history.unlocks().get('topic-a')?.unlockedSentenceIds).toHaveLength(21);
  });

  it('does not record an attempt after the session ends', () => {
    const { progress, scheduled } = setup();
    progress.startSession('speaking', 'topic-a', 10);
    progress.endSession();

    progress.record(attempt());

    expect(scheduled).not.toHaveBeenCalled();
  });

  it('does not schedule extra practice', () => {
    const { progress, scheduled, unlock } = setup();
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ stars: 5, attemptId: 'a4', extra: true }));

    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({
      attemptId: 'a4',
      extra: true,
      rating: 'easy',
      result: null,
    }));
    expect(unlock).not.toHaveBeenCalled();
    const data = storedProgress();
    expect(data.sentences['s1']).toBeUndefined();
    expect(data.days[localDay(new Date(NOW))].scoredAttempts).toBe(1);
    expect(data.scheduledAttempts).toEqual([
      expect.objectContaining({ sentenceId: 's1', extra: true }),
    ]);
  });

  it('uses dictation correctness rather than stars', () => {
    const { progress, scheduled } = setup();
    progress.startSession('dictation', 'topic-a', 10);

    progress.record(attempt({
      line: OTHER,
      baseText: OTHER,
      transcript: OTHER,
      stars: 1,
      status: 'failed',
      attemptId: 'a5',
      mode: 'typing',
      correct: true,
    }));

    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({
      sentenceId: 's2',
      rating: 'good',
      mode: 'typing',
      stars: 1,
    }));
  });

  it('rates an incorrect dictation attempt as again', () => {
    const { progress, scheduled } = setup();
    progress.startSession('dictation', 'topic-a', 10);

    progress.record(attempt({
      mode: 'typing',
      correct: false,
      stars: null,
      status: 'failed',
      transcript: 'wrong words',
    }));

    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({
      rating: 'again',
      result: expect.objectContaining({ state: 'learning' }),
    }));
  });

  it('rates a failed speech attempt as again', () => {
    const { progress, scheduled } = setup();
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ stars: null, status: 'failed', transcript: '' }));

    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({ rating: 'again' }));
  });

  it('writes nothing when no rating can be derived', () => {
    const { progress, scheduled, history } = setup();
    const refresh = vi.spyOn(history, 'refresh');
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ stars: null, status: 'scored', transcript: '' }));

    expect(scheduled).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('reads the prior state from the SRS map before scheduling', () => {
    const { progress, scheduled, unlock } = setup({
      [PROGRESS_KEY]: {
        version: 4,
        sentences: {
          s1: {
            sentenceId: 's1', state: 'review', lastStars: 4, lastGrade: 'good',
            lastAttemptAt: NOW - 1000, dueAt: NOW - 1000, intervalDays: 10,
            learningStep: 0, repetitions: 2, lapses: 0, totalAttempts: 2,
            previousIntervalDays: null, stability: null, difficulty: null,
            lastAttemptId: 'old', bestStars: 4, lastAttemptedAt: NOW - 1000,
            streak: 1, mastered: true,
          },
        },
        days: {},
        newByDay: {},
        unlocks: {},
        scheduledAttempts: [],
        recentAttemptIds: [],
      },
    });
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ stars: 0 }));

    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({
      stateAtAttempt: 'review',
      rating: 'again',
      result: expect.objectContaining({ state: 'relearning', lapses: 1 }),
    }));
    expect(unlock).not.toHaveBeenCalled();
  });

  it('uses the configured SRS settings', () => {
    const { progress, settings, scheduled } = setup();
    settings.setInitialLearningMinutes(20);
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ stars: 0 }));

    expect(scheduled).toHaveBeenCalledWith(expect.objectContaining({
      result: expect.objectContaining({ dueAt: NOW + 20 * 60_000 }),
    }));
  });

  it('does not unlock on a later review graduation', () => {
    const { progress, unlock } = setup();
    progress.startSession('speaking', 'topic-a', 10);
    progress.record(attempt({ attemptId: 'a1' }));
    progress.record(attempt({ attemptId: 'a2' }));
    progress.record(attempt({ attemptId: 'a3' }));

    progress.record(attempt({ attemptId: 'a4' }));

    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it('records day totals and the attempt log for a normal attempt', () => {
    const { progress } = setup();
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt());

    const data = storedProgress();
    expect(data.days[localDay(new Date(NOW))].scoredAttempts).toBe(1);
    expect(data.days[localDay(new Date(NOW))].starsSum).toBe(4);
    expect(data.sentences['s1']).toMatchObject({
      state: 'learning', lastStars: 4, lastGrade: 'good', totalAttempts: 1,
    });
    expect(data.scheduledAttempts).toEqual([
      expect.objectContaining({ sentenceId: 's1', rating: 'good', extra: false, at: NOW }),
    ]);
  });

  it('shares one session across attempts', () => {
    const { progress, scheduled } = setup();
    progress.startSession('speaking', 'topic-a', 10);
    progress.record(attempt({ attemptId: 'a1' }));
    progress.record(attempt({ attemptId: 'a2' }));
    expect(scheduled).toHaveBeenCalledTimes(2);
  });

  it('does not record a line outside the corpus', () => {
    const { progress, scheduled } = setup();
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt({ line: 'Unknown line.', baseText: 'Unknown line.' }));

    expect(scheduled).not.toHaveBeenCalled();
  });

  it('does not record before a session is opened', () => {
    const { progress, scheduled } = setup();

    progress.record(attempt());

    expect(scheduled).not.toHaveBeenCalled();
  });

  it('refreshes sentence history after recording', () => {
    const { progress, history } = setup();
    const refresh = vi.spyOn(history, 'refresh');
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt());

    expect(refresh).toHaveBeenCalledOnce();
  });

  it('shows a banner when progress cannot be written', () => {
    const storage = {
      read: () => null,
      write: () => false,
      remove: () => false,
    } as unknown as SafeStorage;
    const { progress } = setup({}, storage);
    progress.startSession('speaking', 'topic-a', 10);

    progress.record(attempt());

    expect(TestBed.inject(BannerStore).html()).toBe(MESSAGES.storageFull);
  });
});
