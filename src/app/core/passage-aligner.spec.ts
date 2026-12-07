import { describe, expect, it } from 'vitest';
import { createPassageProgress, followPassage } from './passage-aligner';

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
