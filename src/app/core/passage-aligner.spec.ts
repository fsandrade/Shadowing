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

  it('leaves the last interim word pending', () => {
    const p = read('one two', false);
    expect(p.matched.get(0)).toEqual(['one']);
    expect(p.cursor).toBe(0);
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

  it('does not move on silence', () => {
    const p = read('');
    expect(p.cursor).toBe(0);
    expect(p.furthest).toBe(-1);
  });

  it('consumes each transcript token only once across calls', () => {
    let p = followPassage(createPassageProgress(), LINES, 'one two', false);
    p = followPassage(p, LINES, 'one two three four five', false);
    expect(p.matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(p.matched.get(1)).toEqual(['four']);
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
