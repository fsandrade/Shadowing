import type { ReviewRating } from './types';

export function normalizeSpeakingScore(stars: number | null): ReviewRating | null {
  if (stars === null) { return null; }
  if (stars <= 2) { return 'again'; }
  if (stars === 3) { return 'hard'; }
  if (stars === 4) { return 'good'; }
  return 'easy';
}

export function dictationRating(correct: boolean): ReviewRating {
  return correct ? 'good' : 'again';
}
