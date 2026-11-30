import { inject, Injectable } from '@angular/core';
import { type Catalog, type Sentence, sentencesIn } from '../core/catalog';
import { localDay } from '../core/days';
import { MASTERY_STARS, nextMastery } from '../core/mastery';
import { MAX_STARS } from '../core/scoring';
import type {
  ReviewRating, ReviewState, ScheduledAttemptLog, SchedulingResult, TopicUnlockProgress,
} from '../core/srs/types';
import { DEFAULT_SRS_CONFIG } from '../core/srs/types';
import { initialUnlockedIds, nextUnlockId } from '../core/unlock';
import { SafeStorage } from '../platform/storage';
import { CORPUS } from './corpus';
import { DECKS, DECK_SENTENCE_IDS } from './corpus-meta';

export const PROGRESS_KEY = 'shadowing.progress';
export const RECENT_ATTEMPTS_KEY = 'shadowing.attempts';
export const LEGACY_SESSIONS_KEY = 'shadowing.sessions';
export const RECENT_LIMIT = 200;
export const SCHEDULED_ATTEMPT_LIMIT = 500;

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export interface StoredSentenceProgress {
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
  // Legacy fields stay for migration and attempt history; scheduling never reads them.
  readonly bestStars: number;
  readonly lastAttemptedAt: number;
  readonly streak: number;
  readonly mastered?: boolean;
}

export interface StoredDay {
  readonly practisedMs: number;
  readonly scoredAttempts: number;
  readonly starsSum: number;
  readonly sentenceIds: readonly string[];
}

export interface StoredProgressV4 {
  readonly version: 4;
  readonly sentences: Readonly<Record<string, StoredSentenceProgress>>;
  readonly days: Readonly<Record<string, StoredDay>>;
  readonly newByDay: Readonly<Record<string, readonly string[]>>;
  readonly unlocks: Readonly<Record<string, TopicUnlockProgress>>;
  readonly scheduledAttempts: readonly ScheduledAttemptLog[];
  readonly recentAttemptIds: readonly string[];
}

export type StoredProgress = StoredProgressV4;

export type StoredAttemptStatus = 'scored' | 'failed';
export type StoredPracticeMode = 'speech' | 'typing';

export interface StoredAttempt {
  readonly id: string;
  readonly sessionId: string;
  readonly sentenceId: string;
  readonly mode: StoredPracticeMode;
  readonly status: StoredAttemptStatus;
  readonly stars: number | null;
  readonly transcript: string;
  readonly targetWordCount: number;
  readonly matchedWordCount: number;
  readonly similarity: number;
  readonly attemptedAt: string;
}

export interface AttemptToStore {
  readonly sessionId: string;
  readonly sentenceId: string;
  readonly mode: StoredPracticeMode;
  readonly status: StoredAttemptStatus;
  readonly stars: number | null;
  readonly transcript: string;
  readonly targetWordCount: number;
  readonly matchedWordCount: number;
  readonly similarity: number;
  readonly attemptedAt: string;
}

export interface ScheduledAttemptInput {
  readonly attemptId: string;
  readonly sentenceId: string;
  readonly at: number;
  readonly rating: ReviewRating;
  readonly stateAtAttempt: ReviewState;
  readonly result: SchedulingResult | null;
  readonly extra: boolean;
  readonly stars: number | null;
  readonly status: StoredAttemptStatus;
  readonly mode: StoredPracticeMode;
  readonly transcript: string;
  readonly targetWordCount: number;
  readonly matchedWordCount: number;
  readonly similarity: number;
}

interface LegacySentence {
  readonly bestStars: unknown;
  readonly lastStars: unknown;
  readonly lastAttemptedAt: unknown;
  readonly streak: unknown;
  readonly mastered: unknown;
  readonly topicId?: unknown;
  readonly text?: unknown;
}

interface LegacyProgress {
  readonly version: 3;
  readonly sentences: Readonly<Record<string, LegacySentence>>;
  readonly days: Readonly<Record<string, StoredDay>>;
}

type JsonRecord = Record<string, unknown>;

function bundledSentences(): Sentence[] {
  const sentences: Sentence[] = [];
  for (const deck of DECKS) {
    const lines = CORPUS.decks.find((d) => d.id === deck.id)?.lines ?? [];
    const ids = DECK_SENTENCE_IDS[deck.id] ?? [];
    ids.forEach((id, i) => {
      if (lines[i] !== undefined) {
        sentences.push({ id, topicId: deck.id, text: lines[i]! });
      }
    });
  }
  return sentences;
}

const CATALOG_SENTENCES = bundledSentences();

function groupsByTopic(sentences: readonly Sentence[]): Map<string, Sentence[]> {
  const groups = new Map<string, Sentence[]>();
  for (const sentence of sentences) {
    const group = groups.get(sentence.topicId) ?? [];
    group.push(sentence);
    groups.set(sentence.topicId, group);
  }
  return groups;
}

function initialUnlocks(sentences: readonly Sentence[]): Record<string, TopicUnlockProgress> {
  const unlocks: Record<string, TopicUnlockProgress> = {};
  for (const [topicId, group] of groupsByTopic(sentences)) {
    unlocks[topicId] = {
      topicId,
      unlockedSentenceIds: initialUnlockedIds(group, DEFAULT_SRS_CONFIG.initialUnlockedCount),
      lastUnlockedAt: null,
    };
  }
  return unlocks;
}

function emptyProgress(): StoredProgressV4 {
  return {
    version: 4,
    sentences: {},
    days: {},
    newByDay: {},
    unlocks: initialUnlocks(CATALOG_SENTENCES),
    scheduledAttempts: [],
    recentAttemptIds: [],
  };
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function nullableCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function record(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function attemptTime(value: unknown): number {
  return timestamp(value) ?? 0;
}

function timestamp(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const time = Date.parse(value);
    return Number.isFinite(time) && time > 0 ? time : null;
  }
  return null;
}

function stateOf(value: unknown): ReviewState {
  return value === 'learning' || value === 'review' || value === 'relearning' || value === 'new'
    ? value
    : 'new';
}

function ratingOf(value: unknown): ReviewRating | null {
  return value === 'again' || value === 'hard' || value === 'good' || value === 'easy'
    ? value
    : null;
}

function newSentence(id: string, now: number, state: ReviewState = 'new'): StoredSentenceProgress {
  return {
    sentenceId: id,
    state,
    lastStars: null,
    lastGrade: null,
    lastAttemptAt: null,
    dueAt: now,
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
  };
}

function normalizeSentence(
  id: string,
  value: unknown,
  now: number,
): StoredSentenceProgress {
  const base = newSentence(id, now);
  const raw = record(value) ?? {};
  const lastAttemptAt = timestamp(raw['lastAttemptAt']) ?? timestamp(raw['lastAttemptedAt']);
  return {
    sentenceId: typeof raw['sentenceId'] === 'string' ? raw['sentenceId'] : id,
    state: stateOf(raw['state']),
    lastStars: 'lastStars' in raw
      ? (raw['lastStars'] === null ? null : nullableCount(raw['lastStars']))
      : base.lastStars,
    lastGrade: ratingOf(raw['lastGrade']),
    lastAttemptAt,
    dueAt: nullableCount(raw['dueAt']) ?? base.dueAt,
    intervalDays: count(raw['intervalDays']),
    learningStep: count(raw['learningStep']),
    repetitions: count(raw['repetitions']),
    lapses: count(raw['lapses']),
    totalAttempts: count(raw['totalAttempts']),
    previousIntervalDays: nullableCount(raw['previousIntervalDays']),
    stability: nullableCount(raw['stability']),
    difficulty: nullableCount(raw['difficulty']),
    lastAttemptId: typeof raw['lastAttemptId'] === 'string' ? raw['lastAttemptId'] : null,
    bestStars: count(raw['bestStars']),
    lastAttemptedAt: lastAttemptAt ?? 0,
    streak: count(raw['streak']),
    mastered: raw['mastered'] === true,
  };
}

function storedDay(value: unknown): StoredDay {
  const raw = record(value) ?? {};
  return {
    practisedMs: count(raw['practisedMs']),
    scoredAttempts: count(raw['scoredAttempts']),
    starsSum: count(raw['starsSum']),
    sentenceIds: array(raw['sentenceIds']).filter(
      (id): id is string => typeof id === 'string',
    ),
  };
}

function isVersion4(value: unknown): boolean {
  const raw = record(value);
  return raw?.['version'] === 4 && record(raw['sentences']) !== null;
}

function isLegacyProgress(value: unknown): value is LegacyProgress {
  const raw = record(value);
  return (raw?.['version'] === 2 || raw?.['version'] === 3)
    && record(raw['sentences']) !== null
    && record(raw['days']) !== null;
}

function upgrade(value: unknown): LegacyProgress {
  const raw = record(value) ?? {};
  const sentences: Record<string, LegacySentence> = {};
  for (const [id, entry] of Object.entries(record(raw['sentences']) ?? {})) {
    const old = record(entry);
    if (!old) { continue; }
    const bestStars = count(old['bestStars']);
    const lastStars = count(old['lastStars']);
    const mastered = bestStars >= MAX_STARS;
    sentences[id] = {
      bestStars,
      lastStars,
      lastAttemptedAt: timestamp(old['lastAttemptedAt']) ?? 0,
      streak: mastered && lastStars >= MASTERY_STARS ? 1 : 0,
      mastered,
      topicId: old['topicId'],
      text: old['text'],
    };
  }
  const days: Record<string, StoredDay> = {};
  for (const [day, entry] of Object.entries(record(raw['days']) ?? {})) {
    days[day] = storedDay(entry);
  }
  return { version: 3, sentences, days };
}

function isStoredAttempt(value: unknown): value is StoredAttempt {
  const raw = record(value);
  return raw !== null
    && typeof raw['sentenceId'] === 'string'
    && raw['sentenceId'].length > 0
    && typeof raw['attemptedAt'] === 'string';
}

function updateSentence(
  sentences: Record<string, StoredSentenceProgress>,
  sentenceId: string,
  stars: number,
  at: number,
  now: number,
): void {
  const previous = sentences[sentenceId] ?? newSentence(sentenceId, now, 'learning');
  const latest = at >= (previous.lastAttemptAt ?? 0);
  const mastery = latest
    ? nextMastery(
      { streak: previous.streak, mastered: previous.mastered ?? false },
      stars,
    )
    : { streak: previous.streak, mastered: previous.mastered ?? false };
  sentences[sentenceId] = {
    ...previous,
    bestStars: Math.max(previous.bestStars, stars),
    lastStars: latest ? stars : previous.lastStars ?? 0,
    lastAttemptAt: latest ? at : previous.lastAttemptAt,
    lastAttemptedAt: Math.max(previous.lastAttemptedAt, at),
    totalAttempts: previous.totalAttempts + (latest ? 1 : 0),
    ...mastery,
  };
}

function updateDay(
  days: Record<string, StoredDay>,
  day: string,
  sentenceId: string,
  stars: number,
): void {
  const previous = days[day] ?? {
    practisedMs: 0,
    scoredAttempts: 0,
    starsSum: 0,
    sentenceIds: [],
  };
  days[day] = {
    practisedMs: previous.practisedMs,
    scoredAttempts: previous.scoredAttempts + 1,
    starsSum: previous.starsSum + stars,
    sentenceIds: previous.sentenceIds.includes(sentenceId)
      ? previous.sentenceIds
      : [...previous.sentenceIds, sentenceId],
  };
}

function addPracticeTime(days: Record<string, StoredDay>, at: number, practisedMs: number): void {
  const day = localDay(new Date(at));
  const previous = days[day] ?? {
    practisedMs: 0,
    scoredAttempts: 0,
    starsSum: 0,
    sentenceIds: [],
  };
  days[day] = {
    ...previous,
    practisedMs: previous.practisedMs + Math.max(0, Math.round(practisedMs)),
  };
}

function migrate(attempts: readonly unknown[], sessions: readonly unknown[], now: number): LegacyProgress {
  const updated: Record<string, StoredSentenceProgress> = {};
  const days: Record<string, StoredDay> = {};

  for (const value of attempts) {
    const raw = record(value);
    if (!raw) { continue; }
    const sentenceId = raw['sentenceId'];
    if (typeof sentenceId !== 'string' || !sentenceId) { continue; }

    const stars = count(raw['stars']);
    const at = attemptTime(raw['attemptedAt']);
    updateSentence(updated, sentenceId, stars, at, now);
    if (raw['status'] === 'scored') {
      updateDay(days, localDay(new Date(at)), sentenceId, stars);
    }
  }

  for (const value of sessions) {
    const raw = record(value);
    if (!raw) { continue; }
    const practisedMs = count(raw['practisedMs']);
    if (practisedMs <= 0) { continue; }
    addPracticeTime(days, attemptTime(raw['startedAt']), practisedMs);
  }

  const sentences: Record<string, LegacySentence> = {};
  for (const [id, entry] of Object.entries(updated)) {
    sentences[id] = {
      bestStars: entry.bestStars,
      lastStars: entry.lastStars ?? 0,
      lastAttemptedAt: entry.lastAttemptedAt,
      streak: entry.streak,
      mastered: entry.mastered ?? false,
    };
  }
  return { version: 3, sentences, days };
}

function legacyTopic(id: string, entry: JsonRecord): string | null {
  if (typeof entry['topicId'] === 'string' && entry['topicId']) { return entry['topicId']; }
  const match = /^([^:]+):/.exec(id);
  return match?.[1] ?? null;
}

function snapshotUnlocks(
  legacy: LegacyProgress,
  attempts: readonly unknown[],
): Record<string, TopicUnlockProgress> {
  const sentences = [...CATALOG_SENTENCES];
  const known = new Set(sentences.map((s) => s.id));
  const mastered = new Set<string>();

  for (const [id, raw] of Object.entries(legacy.sentences)) {
    const entry = record(raw) ?? {};
    if (entry['mastered'] === true || count(entry['bestStars']) >= MAX_STARS) {
      mastered.add(id);
    }
    if (known.has(id)) { continue; }
    const topicId = legacyTopic(id, entry);
    if (!topicId) { continue; }
    sentences.push({
      id,
      topicId,
      text: typeof entry['text'] === 'string' ? entry['text'] : id,
    });
    known.add(id);
  }
  for (const value of attempts) {
    const raw = record(value);
    if (!raw || typeof raw['sentenceId'] !== 'string' || count(raw['stars']) < 4) { continue; }
    mastered.add(raw['sentenceId']);
  }

  const unlocks: Record<string, TopicUnlockProgress> = {};
  for (const [topicId, group] of groupsByTopic(sentences)) {
    const initial = initialUnlockedIds(group, DEFAULT_SRS_CONFIG.initialUnlockedCount);
    const legacyMastered = initialUnlockedIds(
      group.filter((s) => mastered.has(s.id)),
      group.length,
    );
    unlocks[topicId] = {
      topicId,
      unlockedSentenceIds: [...new Set([...initial, ...legacyMastered])],
      lastUnlockedAt: null,
    };
  }
  return unlocks;
}

function goodAttemptCounts(attempts: readonly unknown[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of attempts) {
    const raw = record(value);
    if (!raw || typeof raw['sentenceId'] !== 'string') { continue; }
    if (raw['status'] === 'scored' && count(raw['stars']) >= 4) {
      counts.set(raw['sentenceId'], (counts.get(raw['sentenceId']) ?? 0) + 1);
    }
  }
  return counts;
}

function toV4(
  legacy: LegacyProgress,
  attempts: readonly unknown[],
  now: number,
): StoredProgressV4 {
  const good = goodAttemptCounts(attempts);
  const sentences: Record<string, StoredSentenceProgress> = {};
  for (const [id, raw] of Object.entries(legacy.sentences)) {
    const entry = record(raw) ?? {};
    const base = normalizeSentence(id, entry, now);
    const mastered = entry['mastered'] === true;
    const lastAttemptAt = timestamp(entry['lastAttemptedAt']);
    const reps = Math.min(3, Math.max(1, good.get(id) ?? 0));
    sentences[id] = mastered ? {
      ...base,
      state: 'review',
      dueAt: now + DAY_MS,
      intervalDays: 1,
      repetitions: reps,
      totalAttempts: Math.max(base.totalAttempts, reps),
      lastAttemptAt,
      lastStars: base.lastStars ?? 0,
      lastAttemptedAt: lastAttemptAt ?? 0,
      mastered: true,
    } : {
      ...base,
      state: 'learning',
      dueAt: now + DEFAULT_SRS_CONFIG.initialLearningMinutes * MINUTE_MS,
      learningStep: 0,
      lastAttemptAt,
      lastStars: base.lastStars ?? 0,
      lastAttemptedAt: lastAttemptAt ?? 0,
      mastered,
    };
  }

  const days: Record<string, StoredDay> = {};
  for (const [day, value] of Object.entries(legacy.days)) {
    days[day] = storedDay(value);
  }

  return {
    version: 4,
    sentences,
    days,
    newByDay: {},
    unlocks: snapshotUnlocks(legacy, attempts),
    scheduledAttempts: [],
    recentAttemptIds: [],
  };
}

function normalizeV4(value: unknown, now: number): StoredProgressV4 {
  const raw = record(value) ?? {};
  const sentences: Record<string, StoredSentenceProgress> = {};
  for (const [id, entry] of Object.entries(record(raw['sentences']) ?? {})) {
    sentences[id] = normalizeSentence(id, entry, now);
  }
  const days: Record<string, StoredDay> = {};
  for (const [day, entry] of Object.entries(record(raw['days']) ?? {})) {
    days[day] = storedDay(entry);
  }
  const newByDay: Record<string, readonly string[]> = {};
  for (const [day, ids] of Object.entries(record(raw['newByDay']) ?? {})) {
    newByDay[day] = array(ids).filter((id): id is string => typeof id === 'string');
  }
  const unlocks: Record<string, TopicUnlockProgress> = {};
  for (const [topicId, entry] of Object.entries(record(raw['unlocks']) ?? {})) {
    const rawUnlock = record(entry) ?? {};
    unlocks[topicId] = {
      topicId: typeof rawUnlock['topicId'] === 'string' ? rawUnlock['topicId'] : topicId,
      unlockedSentenceIds: array(rawUnlock['unlockedSentenceIds']).filter(
        (id): id is string => typeof id === 'string',
      ),
      lastUnlockedAt: nullableCount(rawUnlock['lastUnlockedAt']),
    };
  }

  return {
    version: 4,
    sentences,
    days,
    newByDay,
    unlocks,
    scheduledAttempts: array(raw['scheduledAttempts']).filter(
      (entry): entry is ScheduledAttemptLog => {
        const log = record(entry);
        return log !== null
          && typeof log['sentenceId'] === 'string'
          && typeof log['at'] === 'number';
      },
    ),
    recentAttemptIds: array(raw['recentAttemptIds']).filter(
      (id): id is string => typeof id === 'string',
    ),
  };
}

function scheduledSentence(
  previous: StoredSentenceProgress | undefined,
  input: ScheduledAttemptInput,
  result: SchedulingResult,
  at: number,
): StoredSentenceProgress {
  const base = previous ?? newSentence(input.sentenceId, at, result.state);
  return {
    ...base,
    state: result.state,
    lastStars: input.stars === null ? null : count(input.stars),
    lastGrade: input.rating,
    lastAttemptAt: at,
    dueAt: result.dueAt,
    intervalDays: result.intervalDays,
    learningStep: result.learningStep,
    repetitions: result.repetitions,
    lapses: result.lapses,
    previousIntervalDays: result.previousIntervalDays,
    stability: result.stability,
    difficulty: result.difficulty,
    totalAttempts: base.totalAttempts + 1,
    lastAttemptId: input.attemptId,
    bestStars: Math.max(base.bestStars, count(input.stars)),
    lastAttemptedAt: Math.max(base.lastAttemptedAt, at),
    mastered: result.state === 'review' || base.mastered === true,
  };
}

@Injectable({ providedIn: 'root' })
export class ProgressStorage {
  private readonly storage = inject(SafeStorage);

  read(): StoredProgressV4 {
    const stored = this.storage.read<unknown>(PROGRESS_KEY);
    if (isVersion4(stored)) { return normalizeV4(stored, Date.now()); }

    const now = Date.now();
    if (isLegacyProgress(stored)) {
      const upgraded = toV4(upgrade(stored), [], now);
      this.storage.write(PROGRESS_KEY, upgraded);
      return upgraded;
    }

    const attempts = array(this.storage.read<unknown>(RECENT_ATTEMPTS_KEY));
    const sessions = array(this.storage.read<unknown>(LEGACY_SESSIONS_KEY));
    if (!attempts.length && !sessions.length) { return emptyProgress(); }

    const progress = toV4(migrate(attempts, sessions, now), attempts, now);
    const saved = this.storage.write(PROGRESS_KEY, progress);
    if (saved !== false) {
      this.storage.write(RECENT_ATTEMPTS_KEY, attempts.slice(-RECENT_LIMIT));
      this.storage.remove(LEGACY_SESSIONS_KEY);
    }
    return progress;
  }

  readRecent(): StoredAttempt[] {
    const raw = this.storage.read<unknown>(RECENT_ATTEMPTS_KEY);
    if (!Array.isArray(raw)) { return []; }
    return raw.filter(isStoredAttempt).slice(-RECENT_LIMIT);
  }

  recordAttempt(attempt: AttemptToStore): boolean {
    const progress = this.read();
    const sentences = { ...progress.sentences };
    const days = { ...progress.days };
    const stars = count(attempt.stars);
    const at = attemptTime(attempt.attemptedAt);

    updateSentence(sentences, attempt.sentenceId, stars, at, Date.now());
    if (attempt.status === 'scored') {
      updateDay(days, localDay(new Date(at)), attempt.sentenceId, stars);
    }

    const saved = this.storage.write(PROGRESS_KEY, { ...progress, sentences, days });
    const recent = this.readRecent();
    recent.push({
      ...attempt,
      id: crypto.randomUUID(),
    });
    this.storage.write(RECENT_ATTEMPTS_KEY, recent.slice(-RECENT_LIMIT));
    return saved !== false;
  }

  recordScheduledAttempt(input: ScheduledAttemptInput): boolean {
    const progress = this.read();
    if (progress.recentAttemptIds.includes(input.attemptId)) { return true; }

    const at = Number.isFinite(input.at) ? input.at : 0;
    const sentences = { ...progress.sentences };
    const days = { ...progress.days };
    const newByDay: Record<string, readonly string[]> = { ...progress.newByDay };
    const previous = sentences[input.sentenceId];
    const stale = previous?.lastAttemptAt != null && at < previous.lastAttemptAt;

    if (!input.extra && input.result && !stale) {
      sentences[input.sentenceId] = scheduledSentence(previous, input, input.result, at);
      if (!previous && input.result.state !== 'new') {
        const day = localDay(new Date(at));
        const ids = newByDay[day] ?? [];
        if (!ids.includes(input.sentenceId)) {
          newByDay[day] = [...ids, input.sentenceId];
        }
      }
    }

    if (input.status === 'scored' && !stale) {
      updateDay(days, localDay(new Date(at)), input.sentenceId, count(input.stars));
    }

    const saved = this.storage.write(PROGRESS_KEY, {
      ...progress,
      sentences,
      days,
      newByDay,
      scheduledAttempts: [
        ...progress.scheduledAttempts,
        {
          sentenceId: input.sentenceId,
          stateAtAttempt: input.stateAtAttempt,
          rating: input.rating,
          at,
          extra: input.extra,
        },
      ].slice(-SCHEDULED_ATTEMPT_LIMIT),
      recentAttemptIds: [...progress.recentAttemptIds, input.attemptId].slice(-RECENT_LIMIT),
    });
    return saved !== false;
  }

  unlockNext(catalog: Catalog, topicId: string, now: number): boolean {
    const progress = this.read();
    const sentences = sentencesIn(catalog, topicId);
    const existing = progress.unlocks[topicId];
    const unlockedIds = existing?.unlockedSentenceIds
      ?? initialUnlockedIds(sentences, DEFAULT_SRS_CONFIG.initialUnlockedCount);
    const next = nextUnlockId(sentences, unlockedIds);
    if (!next) { return true; }

    return this.storage.write(PROGRESS_KEY, {
      ...progress,
      unlocks: {
        ...progress.unlocks,
        [topicId]: {
          topicId,
          unlockedSentenceIds: [...unlockedIds, next],
          lastUnlockedAt: now,
        },
      },
    }) !== false;
  }

  addPractice(startedAt: number, practisedMs: number): boolean {
    const progress = this.read();
    const days = { ...progress.days };
    addPracticeTime(days, startedAt, practisedMs);
    return this.storage.write(PROGRESS_KEY, { ...progress, days }) !== false;
  }
}
