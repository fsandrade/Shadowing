export type ReviewState = 'new' | 'learning' | 'review' | 'relearning';

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export interface SrsProgress {
  readonly sentenceId: string;
  readonly state: ReviewState;
  readonly lastStars: number | null;
  readonly lastGrade: ReviewRating | null;
  readonly lastAttemptAt: number | null;
  readonly dueAt: number;
  readonly intervalDays: number;
  readonly learningStep: number;
  readonly repetitions: number;
  readonly lapses: number;
  readonly totalAttempts: number;
  readonly previousIntervalDays: number | null;
  readonly stability: number | null;
  readonly difficulty: number | null;
  readonly lastAttemptId: string | null;
}

export interface SchedulingResult {
  readonly state: ReviewState;
  readonly dueAt: number;
  readonly intervalDays: number;
  readonly learningStep: number;
  readonly repetitions: number;
  readonly lapses: number;
  readonly previousIntervalDays: number | null;
  readonly stability: number | null;
  readonly difficulty: number | null;
}

export interface SrsConfig {
  readonly initialUnlockedCount: number;
  readonly dailyNewLimit: number;
  readonly initialLearningMinutes: number;
  readonly secondLearningIntervalDays: number;
  readonly relearningMinutes: number;
  readonly hardStepMultiplier: number;
  readonly hardReviewMultiplier: number;
  readonly goodMultiplier: number;
  readonly easyMultiplier: number;
  readonly relearningReduction: number;
  readonly minIntervalDays: number;
  readonly maxIntervalDays: number;
  readonly workloadThreshold: number;
}

export const DEFAULT_SRS_CONFIG: SrsConfig = {
  initialUnlockedCount: 20,
  dailyNewLimit: 20,
  initialLearningMinutes: 10,
  secondLearningIntervalDays: 1,
  relearningMinutes: 10,
  hardStepMultiplier: 1.5,
  hardReviewMultiplier: 1.2,
  goodMultiplier: 2,
  easyMultiplier: 3,
  relearningReduction: 0.33,
  minIntervalDays: 1,
  maxIntervalDays: 365,
  workloadThreshold: 20,
};

export interface ScheduledAttemptLog {
  readonly sentenceId: string;
  readonly stateAtAttempt: ReviewState;
  readonly rating: ReviewRating;
  readonly at: number;
  readonly extra: boolean;
}

export interface TopicUnlockProgress {
  readonly topicId: string;
  readonly unlockedSentenceIds: readonly string[];
  readonly lastUnlockedAt: number | null;
}

export interface SrsStats {
  retentionRate: number | null;
  mature: number;
  learningWorkload: number;
  lapses: number;
}

export interface Scheduler {
  schedule(
    progress: SrsProgress | null,
    rating: ReviewRating,
    now: number,
    config: SrsConfig,
  ): SchedulingResult;
}
