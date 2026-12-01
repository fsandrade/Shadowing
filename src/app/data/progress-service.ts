import { inject, Injectable, InjectionToken } from '@angular/core';
import type { PracticeKind } from '../core/activity';
import {
  type AttemptCounts, similarityFromCounts, speechCounts,
} from '../core/scoring';
import { dictationRating, normalizeSpeakingScore } from '../core/srs/ratings';
import { typingCounts } from '../core/typing';
import { Clock } from '../platform/clock';
import { BannerStore } from '../state/banner-store';
import { CATALOG } from '../state/catalog-token';
import { MESSAGES } from '../state/messages';
import { SCHEDULER } from '../state/scheduler-token';
import { SettingsStore } from '../state/settings-store';
import type { SentenceIds } from './corpus-source';
import { HistoryService } from './history-service';
import { ProgressStorage } from './progress-storage';

export const SENTENCE_IDS = new InjectionToken<SentenceIds>('SENTENCE_IDS');

export type PracticeMode = 'speech' | 'typing';
export type AttemptStatus = 'scored' | 'failed';

export interface Attempt {
  readonly line: string;
  readonly baseText: string;
  readonly transcript: string;
  readonly stars: number | null;
  readonly status: AttemptStatus;
  readonly attemptId: string;
  readonly extra: boolean;
  readonly mode: PracticeMode;
  readonly correct: boolean | null;
}

function uuid(): string {
  return crypto.randomUUID();
}

@Injectable({ providedIn: 'root' })
export class ProgressService {
  private readonly settings = inject(SettingsStore);
  private readonly sentenceIds = inject(SENTENCE_IDS);
  private readonly history = inject(HistoryService);
  private readonly storage = inject(ProgressStorage);
  private readonly scheduler = inject(SCHEDULER);
  private readonly clock = inject(Clock);
  private readonly catalog = inject(CATALOG);
  private readonly banner = inject(BannerStore);

  private sessionId: string | null = null;
  private sessionStartedAt = 0;

  startSession(activity: PracticeKind, topicId: string | null, minutes: number): void {
    void activity;
    void topicId;
    void minutes;

    this.endSession();
    this.sessionId = uuid();
    this.sessionStartedAt = Date.now();
  }

  record(attempt: Attempt): void {
    const sessionId = this.sessionId;
    if (!sessionId) { return; }

    const sentenceId = this.sentenceIds.get(attempt.line);
    if (!sentenceId) { return; }

    const rating = attempt.mode === 'typing'
      ? dictationRating(attempt.correct ?? false)
      : attempt.status === 'failed' ? 'again' : normalizeSpeakingScore(attempt.stars);
    if (rating === null) { return; }

    const now = this.clock.now();
    const prior = this.history.srsProgress().get(sentenceId) ?? null;
    const result = attempt.extra
      ? null
      : this.scheduler.schedule(prior, rating, now, this.settings.srsConfig());
    const counts = this.countsFor(attempt);
    const saved = this.storage.recordScheduledAttempt({
      attemptId: attempt.attemptId,
      sentenceId,
      at: now,
      rating,
      stateAtAttempt: prior?.state ?? 'new',
      result,
      extra: attempt.extra,
      stars: attempt.stars,
      status: attempt.status,
      mode: attempt.mode,
      transcript: attempt.transcript,
      targetWordCount: counts.targetLength,
      matchedWordCount: counts.matched,
      similarity: Number(similarityFromCounts(counts).toFixed(4)),
    });
    if (!saved) { this.showStorageFull(); }

    if (!attempt.extra && prior?.state === 'learning' && result?.state === 'review') {
      const sentence = this.catalog.sentences.find((s) => s.id === sentenceId);
      if (sentence) { this.storage.unlockNext(this.catalog, sentence.topicId, now); }
    }
    this.history.refresh();
  }

  endSession(practisedMs = 0): void {
    if (!this.sessionId) { return; }

    const ms = Math.max(0, Math.round(practisedMs));
    if (ms > 0 && !this.storage.addPractice(this.sessionStartedAt, ms)) {
      this.showStorageFull();
    }

    this.sessionId = null;
  }

  private showStorageFull(): void {
    this.banner.show(MESSAGES.storageFull, 'storage');
  }

  private countsFor(attempt: Attempt): AttemptCounts {
    return attempt.mode === 'typing'
      ? typingCounts(attempt.baseText, attempt.transcript)
      : speechCounts(attempt.baseText, attempt.transcript);
  }
}
