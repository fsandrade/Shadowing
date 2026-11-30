import { inject, Injectable, signal } from '@angular/core';
import { localDay, streaks } from '../core/days';
import type { SentenceProgress } from '../core/progression';
import type { SrsProgress, SrsStats, TopicUnlockProgress } from '../core/srs/types';
import {
  type StoredDay, type StoredSentenceProgress, ProgressStorage,
} from './progress-storage';

export interface AccumulatedProgress {
  readonly currentStreak: number;
  readonly longestStreak: number;
}

export interface DayTotals {
  readonly practisedMs: number;
  readonly sentencesPractised: number;
  readonly sentencesDistinct: number;
  readonly averageStars: number | null;
}

export interface PracticeTotals extends DayTotals {
  readonly currentStreak: number;
  readonly longestStreak: number;
  readonly daysStudied: number;
  readonly today: DayTotals;
}

const EMPTY_DAY: StoredDay = {
  practisedMs: 0,
  scoredAttempts: 0,
  starsSum: 0,
  sentenceIds: [],
};

function average(stars: number, sentences: number): number | null {
  if (sentences === 0) { return null; }
  return Math.round((stars / sentences) * 10) / 10;
}

function dayTotals(day: StoredDay): DayTotals {
  return {
    practisedMs: day.practisedMs,
    sentencesPractised: day.scoredAttempts,
    sentencesDistinct: day.sentenceIds.length,
    averageStars: average(day.starsSum, day.scoredAttempts),
  };
}

function legacySentence(record: StoredSentenceProgress): SentenceProgress {
  return {
    bestStars: record.bestStars,
    lastStars: record.lastStars ?? 0,
    lastAttemptedAt: record.lastAttemptedAt,
    streak: record.streak,
    mastered: record.mastered ?? false,
  };
}

function srsSentence(record: StoredSentenceProgress): SrsProgress {
  return {
    sentenceId: record.sentenceId,
    state: record.state,
    lastStars: record.lastStars,
    lastGrade: record.lastGrade,
    lastAttemptAt: record.lastAttemptAt,
    dueAt: record.dueAt,
    intervalDays: record.intervalDays,
    learningStep: record.learningStep,
    repetitions: record.repetitions,
    lapses: record.lapses,
    totalAttempts: record.totalAttempts,
    previousIntervalDays: record.previousIntervalDays,
    stability: record.stability,
    difficulty: record.difficulty,
    lastAttemptId: record.lastAttemptId,
  };
}

@Injectable({ providedIn: 'root' })
export class HistoryService {
  private readonly storage = inject(ProgressStorage);

  readonly progress = signal<ReadonlyMap<string, SentenceProgress>>(new Map());
  readonly srsProgress = signal<ReadonlyMap<string, SrsProgress>>(new Map());
  readonly unlocks = signal<ReadonlyMap<string, TopicUnlockProgress>>(new Map());
  readonly newToday = signal(0);

  constructor() {
    this.refresh();
  }

  refresh(): void {
    const data = this.storage.read();
    const sentences = Object.entries(data.sentences);
    this.progress.set(new Map(sentences.map(([id, record]) => [id, legacySentence(record)])));
    this.srsProgress.set(new Map(sentences.map(([id, record]) => [id, srsSentence(record)])));
    this.unlocks.set(new Map(Object.entries(data.unlocks)));
    this.newToday.set(data.newByDay[localDay(new Date())]?.length ?? 0);
  }

  srsStats(): SrsStats {
    const data = this.storage.read();
    const reviews = data.scheduledAttempts.filter((attempt) =>
      !attempt.extra
      && (attempt.stateAtAttempt === 'review' || attempt.stateAtAttempt === 'relearning'));
    const records = Object.values(data.sentences);
    const now = Date.now();
    return {
      retentionRate: reviews.length
        ? reviews.filter((attempt) => attempt.rating !== 'again').length / reviews.length
        : null,
      mature: records.filter((record) => record.state === 'review' && record.intervalDays >= 21).length,
      learningWorkload: records.filter((record) =>
        (record.state === 'learning' || record.state === 'relearning') && record.dueAt <= now,
      ).length,
      lapses: records.reduce((sum, record) => sum + record.lapses, 0),
    };
  }

  totals(): PracticeTotals | null {
    const data = this.storage.read();
    const entries = Object.entries(data.days);
    if (!entries.length && !Object.keys(data.sentences).length) { return null; }

    const practisedDays = entries
      .filter(([, day]) => day.practisedMs > 0)
      .map(([day]) => day);
    const scoredDays = entries;
    const scoredAttempts = scoredDays.reduce((sum, [, day]) => sum + day.scoredAttempts, 0);
    const starsSum = scoredDays.reduce((sum, [, day]) => sum + day.starsSum, 0);
    const distinct = new Set(scoredDays.flatMap(([, day]) => day.sentenceIds)).size;
    const { current, longest } = streaks(practisedDays);
    const today = dayTotals(data.days[localDay(new Date())] ?? EMPTY_DAY);

    return {
      currentStreak: current,
      longestStreak: longest,
      daysStudied: practisedDays.length,
      practisedMs: entries.reduce((sum, [, day]) => sum + day.practisedMs, 0),
      sentencesPractised: scoredAttempts,
      sentencesDistinct: distinct,
      averageStars: average(starsSum, scoredAttempts),
      today,
    };
  }

  accumulated(): AccumulatedProgress | null {
    const data = this.storage.read();
    const practisedDays = Object.entries(data.days)
      .filter(([, day]) => day.practisedMs > 0)
      .map(([day]) => day);
    if (!practisedDays.length) { return null; }

    const { current, longest } = streaks(practisedDays);
    return { currentStreak: current, longestStreak: longest };
  }
}
