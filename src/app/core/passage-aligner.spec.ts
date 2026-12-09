import { describe, expect, it } from 'vitest';
import { createPassageProgress, followPassage, readPassage } from './passage-aligner';

const LINES = ['one two three.', 'four five six.', 'seven eight nine.'];

function read(
  text: string,
  final = true,
  lines: readonly string[] = LINES,
) {
  return followPassage(createPassageProgress(), lines, text, final);
}

describe('followPassage', () => {
  it('advances one sentence at a time', () => {
    const p = read('one two three four five six');
    expect(p.cursor).toBe(2);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.matched.get(1)).toEqual(['four', 'five', 'six']);
    expect(p.furthest).toBe(1);
  });

  it('advances as soon as the last word of the sentence is heard', () => {
    const p = read('one two three', false);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.cursor).toBe(1);
  });

  it('withdraws a provisional last word the recognizer revises', () => {
    let p = followPassage(createPassageProgress(), LINES, 'one two three', false);
    expect(p.cursor).toBe(1);

    // The recognizer revises "three" to "tree" in place, so the provisional
    // match is withdrawn and the highlight returns to the unfinished sentence.
    p = followPassage(p, LINES, 'one two tree', false);
    expect(p.matched.get(0)).toEqual(['one', 'two']);
    expect(p.cursor).toBe(0);
  });

  it('completes the sentence once a revised word is heard', () => {
    let p = followPassage(createPassageProgress(), LINES, 'one two tree', false);
    expect(p.matched.get(0)).toEqual(['one', 'two']);
    expect(p.cursor).toBe(0);

    p = followPassage(p, LINES, 'one two three', false);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.cursor).toBe(1);
  });

  it('ignores an inserted word without losing the words after it', () => {
    const p = read('hello one two three');
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.cursor).toBe(1);
  });

  it('recovers after a mangled word', () => {
    const p = read('one banana two three');
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.cursor).toBe(1);
  });

  it('skips a middle word and keeps following', () => {
    const lines = ['one two three four.', 'five six seven eight.'];
    const p = read('one two four five six seven eight', true, lines);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'four']);
    expect(p.matched.get(1)).toEqual(['five', 'six', 'seven', 'eight']);
    expect(p.cursor).toBe(2);
  });

  it('keeps going when the last word is mispronounced', () => {
    const lines = ['one two three.', 'four five six.'];
    const p = read('one two tree four five six', true, lines);
    expect(p.matched.get(0)).toEqual(['one', 'two']);
    expect(p.matched.get(1)).toEqual(['four', 'five', 'six']);
    expect(p.cursor).toBe(2);
  });

  it('keeps going when the last word is skipped', () => {
    const lines = ['one two three.', 'four five six.'];
    const p = read('one two four five six', true, lines);
    expect(p.matched.get(0)).toEqual(['one', 'two']);
    expect(p.matched.get(1)).toEqual(['four', 'five', 'six']);
    expect(p.cursor).toBe(2);
  });

  it('advances past a mispronounced last word as the reader continues', () => {
    const lines = ['one two three.', 'four five six.'];
    let p = followPassage(createPassageProgress(), lines, 'one two tree', false);
    expect(p.cursor).toBe(0);

    p = followPassage(p, lines, 'one two tree four', false);
    expect(p.cursor).toBe(1);
  });

  it('does not jump on a lookahead match in a barely-started sentence', () => {
    const lines = ['one two three four five.', 'six seven eight.'];
    const p = read('one seven', false, lines);
    expect(p.cursor).toBe(0);
    expect(p.matched.get(1)).toEqual(['seven']);
  });

  it('focuses the crossed sentence before following a jump', () => {
    const lines = ['one two.', 'three four.', 'five six.', 'seven eight.'];
    // A word from sentence 2 arrives while sentence 1 is still unread. The
    // highlight stops on sentence 1 instead of racing over it, so it is shown
    // to the reader and their next words can still match it.
    const p = followPassage(createPassageProgress(), lines, 'one two five', false);
    expect(p.cursor).toBe(1);
    expect(p.matched.get(1)).toBeUndefined();
    expect(p.matched.get(2)).toEqual(['five']);
  });

  it('still matches a sentence reached after a stray lookahead word', () => {
    const lines = ['one two.', 'three four.', 'five six.', 'seven eight.'];
    let p = followPassage(createPassageProgress(), lines, 'one two five', false);
    p = followPassage(p, lines, 'one two five three four', false);
    expect(p.matched.get(1)).toEqual(['three', 'four']);
    expect(p.cursor).toBe(2);
  });

  it('follows a jump of one sentence', () => {
    const p = read('one two three seven eight nine');
    expect(p.matched.has(1)).toBe(false);
    expect(p.matched.get(2)).toEqual(['seven', 'eight', 'nine']);
    expect(p.furthest).toBe(2);
  });

  it('follows a jump of two sentences', () => {
    const lines = ['one two.', 'three four.', 'five six.', 'seven eight.'];
    const p = read('one two seven eight', true, lines);
    expect(p.matched.has(1)).toBe(false);
    expect(p.matched.has(2)).toBe(false);
    expect(p.matched.get(3)).toEqual(['seven', 'eight']);
    expect(p.furthest).toBe(3);
  });

  it('does not move the highlight mid-sentence on a lookahead jump', () => {
    // 'seven' matches sentence 3 while sentence 1 is still being read. The
    // highlight stays on sentence 1 until it is finished, then follows the
    // user to sentence 3.
    const p = read('one two seven three four five six');
    expect(p.cursor).toBe(2);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.matched.get(1)).toEqual(['four', 'five', 'six']);
    expect(p.matched.get(2)).toEqual(['seven']);
    expect(p.furthest).toBe(2);
  });

  it('follows the user to a jumped sentence once it is reached', () => {
    // Jumping from sentence 1 straight to sentence 3 moves the highlight to
    // sentence 3 (the sentence being read), keeping the flow active.
    const p = read('one two three seven');
    expect(p.cursor).toBe(2);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.matched.get(2)).toEqual(['seven']);
    expect(p.furthest).toBe(2);
  });

  it('does not replay the last word after a session end', () => {
    const lines = ['one two three.', 'three four five.', 'six seven eight.'];
    let p = followPassage(createPassageProgress(), lines, 'one two three', true);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.cursor).toBe(1);

    // A new session opens with no words yet; the committed last word must not
    // be matched again as a provisional word in the next sentence.
    p = followPassage(p, lines, 'one two three', false);
    expect(p.matched.has(1)).toBe(false);
    expect(p.cursor).toBe(1);
  });

  it('does not move on silence', () => {
    const p = read('');
    expect(p.cursor).toBe(0);
    expect(p.furthest).toBe(-1);
  });

  it('consumes each transcript token only once across calls', () => {
    let p = followPassage(createPassageProgress(), LINES, 'one two', false);
    p = followPassage(p, LINES, 'one two three four five', false);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.matched.get(1)).toEqual(['four', 'five']);
  });

  it('stays responsive on a thousand-sentence passage', () => {
    const lines = Array.from({ length: 1000 }, (_, i) => `alpha${i} beta${i}`);
    let p = createPassageProgress();
    for (let i = 0; i < 1000; i += 10) {
      p = followPassage(p, lines, lines.slice(0, i + 10).join(' '), true);
    }
    expect(p.cursor).toBe(1000);
  });
});

describe('readPassage', () => {
  it('scores every reached sentence and ignores the unread tail', () => {
    const p = read('one two three four five six');
    const result = readPassage(LINES, p);
    expect(result.sentences.map((s) => s.stars)).toEqual([5, 5, null]);
    expect(result.sentences.map((s) => s.read)).toEqual([true, true, false]);
    expect(result.reached).toBe(2);
    expect(result.total).toBe(3);
    expect(result.average).toBe(5);
  });

  it('gives a skipped sentence in the middle zero stars', () => {
    const p = read('one two three seven eight nine');
    const result = readPassage(LINES, p);
    expect(result.sentences.map((s) => s.stars)).toEqual([5, 0, 5]);
    expect(result.average).toBe(3.3);
  });

  it('does not reward words the recogniser inserted', () => {
    const p = read('hello one two three');
    expect(readPassage(LINES, p).sentences[0].stars).toBe(5);
  });

  it('penalises a missing word', () => {
    const p = read('one three');
    const stars = readPassage(['one two three four.'], p).sentences[0].stars;
    expect(stars).not.toBe(5);
    expect(stars).toBeGreaterThanOrEqual(0);
  });

  it('returns no average when nothing was read', () => {
    const result = readPassage(LINES, createPassageProgress());
    expect(result.reached).toBe(0);
    expect(result.average).toBeNull();
    expect(result.sentences.every((s) => !s.read && s.stars === null)).toBe(true);
  });

  it('steps over consecutive unscorable sentences without locking', () => {
    const lines = [
      'one two three.',
      'Привет мир.',
      'И это тоже.',
      'seven eight nine.',
    ];
    const result = readPassage(lines, read('one two three seven eight nine', true, lines));
    expect(result.sentences[1].stars).toBeNull();
    expect(result.sentences[2].stars).toBeNull();
    expect(result.sentences[3].stars).toBe(5);
    expect(result.average).toBe(5);
  });
});
