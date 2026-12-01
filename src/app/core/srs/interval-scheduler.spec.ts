import { describe, expect, it } from 'vitest';
import { IntervalScheduler } from './interval-scheduler';
import {
  DEFAULT_SRS_CONFIG, type SchedulingResult, type SrsProgress,
} from './types';

const now = Date.parse('2026-11-30T12:00:00Z');
const config = DEFAULT_SRS_CONFIG;
const scheduler = new IntervalScheduler();

function progressAt(result: SchedulingResult): SrsProgress {
  return {
    sentenceId: 's1',
    ...result,
    lastStars: 4,
    lastGrade: 'good',
    lastAttemptAt: now,
    totalAttempts: 1,
    lastAttemptId: 'a1',
  };
}

function progressWith(fields: Partial<SrsProgress>): SrsProgress {
  return {
    sentenceId: 's1',
    state: 'review',
    lastStars: 4,
    lastGrade: 'good',
    lastAttemptAt: now,
    dueAt: now + 86_400_000,
    intervalDays: 1,
    learningStep: 0,
    repetitions: 1,
    lapses: 0,
    totalAttempts: 1,
    previousIntervalDays: null,
    stability: null,
    difficulty: null,
    lastAttemptId: 'a1',
    ...fields,
  };
}

function learningAtStep(step: number): SrsProgress {
  return progressWith({ state: 'learning', intervalDays: 0, repetitions: 0, learningStep: step });
}

function reviewWithInterval(days: number): SrsProgress {
  return progressWith({ intervalDays: days });
}

function relearningFrom(days: number): SrsProgress {
  return progressWith({
    state: 'relearning', intervalDays: 0, previousIntervalDays: days, lapses: 1,
    repetitions: 0,
  });
}

describe('IntervalScheduler', () => {
  it('schedules the three learning steps', () => {
    const one = scheduler.schedule(null, 'good', now, config);
    expect(one).toMatchObject({
      state: 'learning', learningStep: 1, dueAt: now + 10 * 60_000,
      intervalDays: 0, stability: null, difficulty: null,
    });

    const two = scheduler.schedule(progressAt(one), 'good', now + 10 * 60_000, config);
    expect(two).toMatchObject({
      state: 'learning', learningStep: 2, dueAt: now + 10 * 60_000 + 86_400_000,
    });

    const three = scheduler.schedule(progressAt(two), 'good', now + 2 * 86_400_000, config);
    expect(three).toMatchObject({ state: 'review', intervalDays: 1, repetitions: 1 });
  });

  it('graduates immediately on easy and resets on again', () => {
    expect(scheduler.schedule(null, 'easy', now, config))
      .toMatchObject({ state: 'review', intervalDays: 1 });
    expect(scheduler.schedule(learningAtStep(1), 'again', now, config)).toMatchObject({
      state: 'learning', learningStep: 0, dueAt: now + 10 * 60_000,
    });
  });

  it('repeats the current learning step on hard', () => {
    expect(scheduler.schedule(learningAtStep(1), 'hard', now, config).dueAt)
      .toBe(now + 15 * 60_000);
    expect(scheduler.schedule(learningAtStep(2), 'hard', now, config).dueAt)
      .toBe(now + 1.5 * 86_400_000);
  });

  it('applies review multipliers and lapses', () => {
    const review = reviewWithInterval(10);
    expect(scheduler.schedule(review, 'hard', now, config).intervalDays).toBe(12);
    expect(scheduler.schedule(review, 'good', now, config).intervalDays).toBe(20);
    expect(scheduler.schedule(review, 'easy', now, config).intervalDays).toBe(30);
    expect(scheduler.schedule(review, 'again', now, config)).toMatchObject({
      state: 'relearning', lapses: 1, previousIntervalDays: 10, dueAt: now + 10 * 60_000,
    });
  });

  it('clamps review intervals to whole days in the configured range', () => {
    expect(scheduler.schedule(reviewWithInterval(0), 'good', now, config).intervalDays).toBe(1);
    expect(scheduler.schedule(reviewWithInterval(300), 'easy', now, config).intervalDays).toBe(365);
  });

  it('returns from relearning with a reduced whole-day interval', () => {
    expect(scheduler.schedule(relearningFrom(30), 'good', now, config)).toMatchObject({
      state: 'review', intervalDays: 10, previousIntervalDays: null, repetitions: 1,
    });
    expect(scheduler.schedule(relearningFrom(30), 'again', now, config).dueAt)
      .toBe(now + 10 * 60_000);
    expect(scheduler.schedule(relearningFrom(30), 'hard', now, config).dueAt)
      .toBe(now + 15 * 60_000);
  });
});
