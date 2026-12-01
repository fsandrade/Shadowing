import { describe, expect, it } from 'vitest';
import type { Sentence } from '../catalog';
import { addSrsCounts, EMPTY_SRS_COUNTS, srsCounts } from './counts';
import type { SrsProgress, ReviewState } from './types';

function sentence(id: string): Sentence {
  return { id, topicId: 'topic-a', text: id };
}

function progressWith(sentenceId: string, state: ReviewState): SrsProgress {
  return {
    sentenceId,
    state,
    lastStars: null,
    lastGrade: null,
    lastAttemptAt: null,
    dueAt: 0,
    intervalDays: 0,
    learningStep: 0,
    repetitions: 0,
    lapses: 0,
    totalAttempts: 0,
    previousIntervalDays: null,
    stability: null,
    difficulty: null,
    lastAttemptId: null,
  };
}

describe('srsCounts', () => {
  it('groups by state, counting missing progress as fresh', () => {
    const sentences = ['fresh', 'learning', 'relearning', 'review'].map(sentence);
    const progress = new Map([
      ['learning', progressWith('learning', 'learning')],
      ['relearning', progressWith('relearning', 'relearning')],
      ['review', progressWith('review', 'review')],
    ]);

    expect(srsCounts(sentences, progress))
      .toEqual({ fresh: 1, learning: 1, relearning: 1, review: 1 });
  });

  it('counts all in-scope sentences, not just those due now', () => {
    const future = { ...progressWith('future', 'review'), dueAt: 86_400_000 };
    const freshState = progressWith('new-state', 'new');

    expect(srsCounts([sentence('future'), sentence('new-state')], new Map([
      ['future', future], ['new-state', freshState],
    ]))).toEqual({ fresh: 1, learning: 0, relearning: 0, review: 1 });
  });
});

describe('addSrsCounts', () => {
  it('sums every bucket and leaves EMPTY_SRS_COUNTS neutral', () => {
    const counts = { fresh: 1, learning: 2, relearning: 3, review: 4 };

    expect(addSrsCounts(counts, counts))
      .toEqual({ fresh: 2, learning: 4, relearning: 6, review: 8 });
    expect(addSrsCounts(EMPTY_SRS_COUNTS, counts)).toEqual(counts);
  });
});
