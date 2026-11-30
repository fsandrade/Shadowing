import type {
  ReviewRating, Scheduler, SchedulingResult, SrsConfig, SrsProgress,
} from './types';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

function wholeDays(days: number, config: SrsConfig): number {
  return Math.max(config.minIntervalDays, Math.min(config.maxIntervalDays, Math.round(days)));
}

export class IntervalScheduler implements Scheduler {
  schedule(
    progress: SrsProgress | null,
    rating: ReviewRating,
    now: number,
    config: SrsConfig,
  ): SchedulingResult {
    const state = progress?.state ?? 'new';
    const step = progress?.learningStep ?? 0;
    const repetitions = progress?.repetitions ?? 0;
    const lapses = progress?.lapses ?? 0;
    const previousIntervalDays = progress?.previousIntervalDays ?? null;

    const result = (
      values: Omit<SchedulingResult, 'stability' | 'difficulty'>,
    ): SchedulingResult => ({ ...values, stability: null, difficulty: null });

    if (state === 'new' || state === 'learning') {
      if (rating === 'easy' || (rating === 'good' && step >= 2)) {
        const intervalDays = wholeDays(config.secondLearningIntervalDays, config);
        return result({
          state: 'review',
          dueAt: now + intervalDays * DAY_MS,
          intervalDays,
          learningStep: 0,
          repetitions: repetitions + 1,
          lapses,
          previousIntervalDays: null,
        });
      }
      if (rating === 'again') {
        return result({
          state: 'learning',
          dueAt: now + config.initialLearningMinutes * MINUTE_MS,
          intervalDays: 0,
          learningStep: 0,
          repetitions,
          lapses,
          previousIntervalDays,
        });
      }

      const intervalMs = (n: number): number => n < 2
        ? config.initialLearningMinutes * MINUTE_MS
        : config.secondLearningIntervalDays * DAY_MS;
      const ms = rating === 'hard'
        ? intervalMs(step) * config.hardStepMultiplier
        : intervalMs(step + 1);
      return result({
        state: 'learning',
        dueAt: now + ms,
        intervalDays: 0,
        learningStep: rating === 'good' ? step + 1 : step,
        repetitions,
        lapses,
        previousIntervalDays,
      });
    }

    if (state === 'review') {
      if (rating === 'again') {
        return result({
          state: 'relearning',
          dueAt: now + config.relearningMinutes * MINUTE_MS,
          intervalDays: 0,
          learningStep: 0,
          repetitions,
          lapses: lapses + 1,
          previousIntervalDays: progress?.intervalDays ?? 0,
        });
      }
      const multiplier = rating === 'hard'
        ? config.hardReviewMultiplier
        : rating === 'good' ? config.goodMultiplier : config.easyMultiplier;
      const intervalDays = wholeDays((progress?.intervalDays ?? 0) * multiplier, config);
      return result({
        state: 'review',
        dueAt: now + intervalDays * DAY_MS,
        intervalDays,
        learningStep: 0,
        repetitions,
        lapses,
        previousIntervalDays,
      });
    }

    if (rating === 'again' || rating === 'hard') {
      const minutes = config.relearningMinutes
        * (rating === 'hard' ? config.hardStepMultiplier : 1);
      return result({
        state: 'relearning',
        dueAt: now + minutes * MINUTE_MS,
        intervalDays: 0,
        learningStep: 0,
        repetitions,
        lapses,
        previousIntervalDays,
      });
    }

    const intervalDays = wholeDays(
      (previousIntervalDays ?? 0) * config.relearningReduction,
      config,
    );
    return result({
      state: 'review',
      dueAt: now + intervalDays * DAY_MS,
      intervalDays,
      learningStep: 0,
      repetitions: repetitions + 1,
      lapses,
      previousIntervalDays: null,
    });
  }
}
