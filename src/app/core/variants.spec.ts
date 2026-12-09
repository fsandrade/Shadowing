import { describe, expect, it } from 'vitest';
import { canonicalWord } from './variants';

describe('canonicalWord', () => {
  it('folds spellings the recognizer picks for an identical sound', () => {
    expect(canonicalWord('ok')).toBe(canonicalWord('okay'));
    expect(canonicalWord('grey')).toBe(canonicalWord('gray'));
    expect(canonicalWord('yea')).toBe(canonicalWord('yeah'));
    expect(canonicalWord('til')).toBe(canonicalWord('till'));
    expect(canonicalWord('allright')).toBe(canonicalWord('alright'));
  });

  it('is stable, so canonicalizing twice changes nothing', () => {
    for (const word of ['ok', 'okay', 'grey', 'allright', 'til']) {
      expect(canonicalWord(canonicalWord(word))).toBe(canonicalWord(word));
    }
  });

  it('folds British spellings onto the American form', () => {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      ['travelling', 'traveling'],
      ['travelled', 'traveled'],
      ['traveller', 'traveler'],
      ['cancelled', 'canceled'],
      ['labelled', 'labeled'],
      ['colour', 'color'],
      ['favourite', 'favorite'],
      ['neighbourhood', 'neighborhood'],
      ['centre', 'center'],
      ['theatre', 'theater'],
      ['realise', 'realize'],
      ['organisation', 'organization'],
      ['analyse', 'analyze'],
      ['catalogue', 'catalog'],
      ['defence', 'defense'],
      ['practise', 'practice'],
      ['manoeuvre', 'maneuver'],
      ['programme', 'program'],
    ];
    for (const [british, american] of pairs) {
      expect(canonicalWord(british)).toBe(canonicalWord(american));
      expect(canonicalWord(canonicalWord(british))).toBe(canonicalWord(british));
    }
  });

  it('does not fold unrelated words that share the same letters', () => {
    for (const word of ['four', 'hour', 'your', 'course', 'court', 'journey', 'fire', 'tire', 'timbre', 'macabre', 'tongue', 'fourth']) {
      expect(canonicalWord(word)).toBe(word);
    }
    expect(canonicalWord('advise')).not.toBe(canonicalWord('advice'));
    expect(canonicalWord('device')).not.toBe(canonicalWord('devise'));
    expect(canonicalWord('saviour')).not.toBe(canonicalWord('savour'));
  });

  it('leaves every other word alone', () => {
    for (const word of ['agenda', 'roadmap', 'the', 'started', 'everyones']) {
      expect(canonicalWord(word)).toBe(word);
    }
  });

  it('does not fold words that merely look similar', () => {
    expect(canonicalWord('okra')).not.toBe(canonicalWord('okay'));
    expect(canonicalWord('grand')).not.toBe(canonicalWord('gray'));
  });
});

describe('canonicalWord leaves the speaker in charge of their own sounds', () => {
  it('keeps a contraction distinct from its expansion', () => {
    expect(canonicalWord('gonna')).not.toBe(canonicalWord('goingto'));
    expect(canonicalWord('wanna')).not.toBe(canonicalWord('wantto'));
    expect(canonicalWord('gotta')).not.toBe(canonicalWord('gotto'));
    expect(canonicalWord('kinda')).not.toBe(canonicalWord('kindof'));
    expect(canonicalWord('im')).not.toBe(canonicalWord('iam'));
  });

  it('keeps different words apart even when they mean the same', () => {
    expect(canonicalWord('yep')).not.toBe(canonicalWord('yeah'));
    expect(canonicalWord('yup')).not.toBe(canonicalWord('yeah'));
  });
});
