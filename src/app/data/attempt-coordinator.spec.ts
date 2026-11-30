import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RANDOM } from '../platform/rng';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { PracticeStore } from '../state/practice-store';
import { NO_SHUFFLE, TEST_CATALOG } from '../testing/catalog';
import { AttemptCoordinator } from './attempt-coordinator';
import { type Attempt, ProgressService, SENTENCE_IDS } from './progress-service';

function candidate(i: number, stars: number | null): Omit<Attempt, 'line' | 'extra'> {
  return {
    baseText: 'a1',
    transcript: 'a1',
    stars,
    status: stars === null ? 'failed' : 'scored',
    attemptId: `attempt-${i}`,
    mode: 'speech',
    correct: null,
  };
}

function setup() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: CATALOG, useValue: TEST_CATALOG },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      {
        provide: SENTENCE_IDS,
        useValue: new Map([['a1', 's-a1'], ['a2', 's-a2'], ['a3', 's-a3']]),
      },
      {
        provide: SafeStorage,
        useValue: { read: () => null, write: () => true, remove: () => true } as unknown as SafeStorage,
      },
      { provide: ProgressService, useValue: { record: vi.fn() } },
    ],
  });
  const practice = TestBed.inject(PracticeStore);
  const coordinator = TestBed.inject(AttemptCoordinator);
  const progress = TestBed.inject(ProgressService);
  TestBed.tick();
  return { coordinator, practice, progress };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('AttemptCoordinator', () => {
  it('collapses five retries into one scheduling event', () => {
    const { coordinator, progress } = setup();
    for (let i = 0; i < 6; i++) {
      coordinator.recordCandidate(0, 'a1', candidate(i, i < 5 ? 3 : 4));
    }

    coordinator.flush(0);

    expect(progress.record).toHaveBeenCalledTimes(1);
    expect(progress.record).toHaveBeenCalledWith(expect.objectContaining({
      line: 'a1',
      stars: 4,
      attemptId: 'attempt-5',
    }));
  });

  it('flushes on line change and abandons on skip', () => {
    const { coordinator, practice, progress } = setup();
    coordinator.recordCandidate(0, 'a1', candidate(0, 5));

    practice.index.set(1);
    TestBed.tick();
    expect(progress.record).toHaveBeenCalledTimes(1);
    expect(progress.record).toHaveBeenCalledWith(expect.objectContaining({ line: 'a1', stars: 5 }));

    coordinator.recordCandidate(1, 'a2', candidate(1, 5));
    coordinator.abandon(1);
    coordinator.flushAll();

    expect(progress.record).toHaveBeenCalledTimes(1);
  });

  it('flushes every pending line on finish', () => {
    const { coordinator, progress } = setup();
    coordinator.recordCandidate(0, 'a1', candidate(0, 4));
    coordinator.recordCandidate(2, 'a3', candidate(1, 4));

    coordinator.flushAll();

    expect(progress.record).toHaveBeenCalledTimes(2);
    expect(progress.record).toHaveBeenNthCalledWith(
      1, expect.objectContaining({ line: 'a1', attemptId: 'attempt-0' }),
    );
    expect(progress.record).toHaveBeenNthCalledWith(
      2, expect.objectContaining({ line: 'a3', attemptId: 'attempt-1' }),
    );
  });

  it('tags the attempt when the session is extra practice', () => {
    const { coordinator, practice, progress } = setup();
    practice.extraPractice.set(true);
    coordinator.recordCandidate(0, 'a1', candidate(0, 5));

    coordinator.flush(0);

    expect(progress.record).toHaveBeenCalledWith(expect.objectContaining({ extra: true }));
  });

  it('does not record twice when a flushed line is navigated away from', () => {
    const { coordinator, practice, progress } = setup();
    coordinator.recordCandidate(0, 'a1', candidate(0, 4));

    coordinator.flush(0);
    practice.index.set(1);
    TestBed.tick();

    expect(progress.record).toHaveBeenCalledTimes(1);
  });

  it('does not record anything when no attempt was made', () => {
    const { coordinator, progress } = setup();

    coordinator.flush(0);
    coordinator.abandon(0);
    coordinator.flushAll();
    TestBed.tick();

    expect(progress.record).not.toHaveBeenCalled();
  });
});
