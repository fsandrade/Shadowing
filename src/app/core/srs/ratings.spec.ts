import { describe, expect, it } from 'vitest';
import { dictationRating, normalizeSpeakingScore } from './ratings';

describe('rating normalization', () => {
  it('maps speaking stars to grades', () => {
    expect(normalizeSpeakingScore(null)).toBeNull();
    expect(normalizeSpeakingScore(0)).toBe('again');
    expect(normalizeSpeakingScore(2)).toBe('again');
    expect(normalizeSpeakingScore(3)).toBe('hard');
    expect(normalizeSpeakingScore(4)).toBe('good');
    expect(normalizeSpeakingScore(5)).toBe('easy');
  });

  it('never produces easy from dictation', () => {
    expect(dictationRating(true)).toBe('good');
    expect(dictationRating(false)).toBe('again');
  });
});
