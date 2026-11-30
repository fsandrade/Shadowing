import type { Sentence } from '../catalog';
import type { SrsProgress } from './types';

export interface SrsCounts {
  readonly fresh: number;
  readonly learning: number;
  readonly relearning: number;
  readonly review: number;
}

export const EMPTY_SRS_COUNTS: SrsCounts = {
  fresh: 0,
  learning: 0,
  relearning: 0,
  review: 0,
};

export function srsCounts(
  sentences: readonly Sentence[],
  progress: ReadonlyMap<string, SrsProgress>,
): SrsCounts {
  const counts = { fresh: 0, learning: 0, relearning: 0, review: 0 };
  for (const sentence of sentences) {
    const state = progress.get(sentence.id)?.state ?? 'new';
    counts[state === 'new' ? 'fresh' : state] += 1;
  }
  return counts;
}

export function addSrsCounts(a: SrsCounts, b: SrsCounts): SrsCounts {
  return {
    fresh: a.fresh + b.fresh,
    learning: a.learning + b.learning,
    relearning: a.relearning + b.relearning,
    review: a.review + b.review,
  };
}
