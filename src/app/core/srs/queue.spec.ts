import { describe, expect, it } from 'vitest';
import type { Sentence } from '../catalog';
import { buildSrsQueue } from './queue';
import { DEFAULT_SRS_CONFIG, type SrsProgress } from './types';

const now = new Date(2026, 10, 30, 12).getTime();
const day = 86_400_000;

function sentence(id: string): Sentence {
  return { id, topicId: 'topic-a', text: id };
}

function ids(sentences: readonly Sentence[]): string[] {
  return sentences.map((s) => s.id);
}

function progressWith(fields: Partial<SrsProgress>): SrsProgress {
  return {
    sentenceId: 's1',
    state: 'review',
    lastStars: null,
    lastGrade: null,
    lastAttemptAt: null,
    dueAt: now - day,
    intervalDays: 1,
    learningStep: 0,
    repetitions: 1,
    lapses: 0,
    totalAttempts: 1,
    previousIntervalDays: null,
    stability: null,
    difficulty: null,
    lastAttemptId: null,
    ...fields,
  };
}

const sentences = [
  'most-overdue-review', 'due-relearning', 'due-learning', 'new-a', 'new-b', 'future-review',
].map(sentence);

const progress = new Map<string, SrsProgress>([
  ['most-overdue-review', progressWith({ sentenceId: 'most-overdue-review', dueAt: now - 3 * day, intervalDays: 3 })],
  ['due-relearning', progressWith({ sentenceId: 'due-relearning', state: 'relearning', dueAt: now - 60_000, intervalDays: 0 })],
  ['due-learning', progressWith({ sentenceId: 'due-learning', state: 'learning', dueAt: now, intervalDays: 0, learningStep: 1 })],
  ['future-review', progressWith({ sentenceId: 'future-review', dueAt: now + day })],
]);

const input = {
  sentences,
  progress,
  now,
  config: DEFAULT_SRS_CONFIG,
  rng: () => 0,
  newIntroducedToday: new Set<string>(),
};

describe('buildSrsQueue', () => {
  it('orders overdue reviews, due steps, then new', () => {
    expect(ids(buildSrsQueue(input))).toEqual([
      'most-overdue-review', 'due-relearning', 'due-learning', 'new-b', 'new-a',
    ]);
  });

  it('excludes future reviews and caps new by the daily limit', () => {
    const result = buildSrsQueue({
      ...input,
      sentences: [...input.sentences, sentence('already-introduced')],
      progress: new Map([
        ...input.progress,
        ['already-introduced', progressWith({
          sentenceId: 'already-introduced', state: 'learning', dueAt: now + day,
        })],
      ]),
      config: { ...DEFAULT_SRS_CONFIG, dailyNewLimit: 2 },
      newIntroducedToday: new Set(['already-introduced']),
    });

    expect(ids(result)).not.toContain('future-review');
    expect(result.filter((s) => s.id.startsWith('new-'))).toHaveLength(1);
  });

  it('shuffles all new sentences before applying the daily cap', () => {
    const fresh = ['new-a', 'new-b', 'new-c', 'new-d', 'new-e'].map(sentence);
    const introduced = ['old-a', 'old-b', 'old-c'].map(sentence);
    const selected = ids(buildSrsQueue({
      ...input,
      sentences: [...fresh, ...introduced],
      progress: new Map(introduced.map((s) => [
        s.id, progressWith({ sentenceId: s.id, state: 'learning', dueAt: now + day }),
      ])),
      config: { ...DEFAULT_SRS_CONFIG, dailyNewLimit: 5 },
      newIntroducedToday: new Set(introduced.map((s) => s.id)),
    }));

    expect(selected).not.toContain('new-a');
    expect(selected).toEqual(['new-b', 'new-c']);
  });

  it('does not block new sentences in a quiet scope when another topic is overloaded', () => {
    const quietTopicSentences = ['quiet-review', 'new-quiet'].map(sentence);
    const overloadedOtherTopic = new Map<string, SrsProgress>([
      ['quiet-review', progressWith({ sentenceId: 'quiet-review', dueAt: now - day })],
    ]);
    for (let i = 0; i <= DEFAULT_SRS_CONFIG.workloadThreshold; i++) {
      const id = `other-${i}`;
      overloadedOtherTopic.set(id, progressWith({ sentenceId: id, dueAt: now - day }));
    }

    const quiet = buildSrsQueue({ ...input, sentences: quietTopicSentences, progress: overloadedOtherTopic });
    expect(quiet.some((s) => s.id.startsWith('new-'))).toBe(true);
  });

  it('shuffles reviews within equal local-day buckets', () => {
    const today = new Date(now);
    const at = (dayOffset: number, hour: number): number =>
      new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayOffset, hour).getTime();
    const bucketSentences = ['older', 'day-earlier', 'day-later'].map(sentence);
    const bucketProgress = new Map<string, SrsProgress>([
      ['older', progressWith({ sentenceId: 'older', dueAt: at(-1, 9) })],
      ['day-earlier', progressWith({ sentenceId: 'day-earlier', dueAt: at(0, 9) })],
      ['day-later', progressWith({ sentenceId: 'day-later', dueAt: at(0, 11) })],
    ]);

    expect(ids(buildSrsQueue({ ...input, sentences: bucketSentences, progress: bucketProgress })))
      .toEqual(['older', 'day-later', 'day-earlier']);
  });

  it('sorts due steps by dueAt, learningStep, then id', () => {
    const stepSentences = ['step-c', 'step-a', 'step-b'].map(sentence);
    const stepProgress = new Map<string, SrsProgress>([
      ['step-a', progressWith({ sentenceId: 'step-a', state: 'learning', dueAt: now - day, learningStep: 1 })],
      ['step-b', progressWith({ sentenceId: 'step-b', state: 'relearning', dueAt: now - day, learningStep: 0 })],
      ['step-c', progressWith({ sentenceId: 'step-c', state: 'learning', dueAt: now, learningStep: 0 })],
    ]);

    expect(ids(buildSrsQueue({ ...input, sentences: stepSentences, progress: stepProgress })))
      .toEqual(['step-b', 'step-a', 'step-c']);
  });

  it('keeps new sentences when due reviews exceed the workload threshold', () => {
    const reviews = Array.from(
      { length: DEFAULT_SRS_CONFIG.workloadThreshold + 1 },
      (_, i) => sentence(`r-${i}`),
    );
    const workload = new Map(reviews.map((s) => [
      s.id, progressWith({ sentenceId: s.id, dueAt: now - day }),
    ]));

    const result = buildSrsQueue({
      ...input,
      sentences: [...reviews, sentence('new-a')],
      progress: workload,
    });

    expect(ids(result)).toContain('new-a');
  });

  it('caps due reviews by workload threshold but keeps steps and new', () => {
    const reviews = ['r-1', 'r-2', 'r-3', 'r-4'].map(sentence);
    const step = sentence('step-1');
    const fresh = sentence('new-a');
    const progress = new Map<string, SrsProgress>([
      ...reviews.map((s) => [s.id, progressWith({ sentenceId: s.id, dueAt: now - day })] as const),
      ['step-1', progressWith({ sentenceId: 'step-1', state: 'learning', dueAt: now - 1000, learningStep: 0 })],
    ]);

    const result = ids(buildSrsQueue({
      ...input,
      sentences: [...reviews, step, fresh],
      progress,
      config: { ...DEFAULT_SRS_CONFIG, dailyNewLimit: 5, workloadThreshold: 2 },
    }));

    expect(result.filter((id) => id.startsWith('r-'))).toHaveLength(2);
    expect(result).toContain('step-1');
    expect(result).toContain('new-a');
  });

  it('gives every topic its own new allowance', () => {
    const config = { ...DEFAULT_SRS_CONFIG, dailyNewLimit: 2 };
    const twoTopics = ['a-1', 'a-2', 'a-3', 'b-1', 'b-2'].map((id) => ({
      id, topicId: id.slice(0, 1), text: id,
    }));
    const progress = new Map<string, SrsProgress>([
      ['a-1', progressWith({ sentenceId: 'a-1', state: 'learning', dueAt: now + day })],
      ['a-2', progressWith({ sentenceId: 'a-2', state: 'learning', dueAt: now + day })],
    ]);

    const result = ids(buildSrsQueue({
      ...input,
      sentences: twoTopics,
      progress,
      config,
      newIntroducedToday: new Set(['a-1', 'a-2']),
    }));

    expect(result.filter((id) => id.startsWith('a-'))).toEqual([]);
    expect(result.filter((id) => id.startsWith('b-'))).toHaveLength(2);
  });

  it('shuffles new sentences across topics as one group when all topics is selected', () => {
    const allTopics = ['a-1', 'a-2', 'a-3', 'b-1', 'b-2', 'b-3'].map((id) => ({
      id, topicId: id.slice(0, 1), text: id,
    }));

    expect(ids(buildSrsQueue({ ...input, sentences: allTopics }))).toEqual([
      'a-2', 'a-3', 'b-1', 'b-2', 'b-3', 'a-1',
    ]);
  });
});
