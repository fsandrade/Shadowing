import { describe, expect, it } from 'vitest';
import { CORPUS } from './corpus';

const EXPECTED: ReadonlyArray<readonly [string, string, number]> = [
  ['everyday-life', 'Everyday Life', 755],
  ['travel-getting-around', 'Travel & Getting Around', 286],
  ['social-casual-conversation', 'Social & Casual Conversation', 526],
  ['opinions-disagreement-persuasion', 'Opinions, Disagreement & Persuasion', 130],
  ['work-professional-communication', 'Work & Professional Communication', 334],
  ['problem-solving-decision-making', 'Problem Solving & Decision Making', 88],
  ['technology-software', 'Technology & Software', 124],
  ['education-learning', 'Education & Learning', 109],
  ['useful-english-vocabulary', 'Useful English Vocabulary', 150],
];

const allLines = CORPUS.decks.flatMap((d) => d.lines);

it('exposes generatedAt as an ISO-ish UTC stamp', () => {
  expect(CORPUS.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

it('has every deck in file order with the right names and counts', () => {
  expect(CORPUS.decks.length).toBe(EXPECTED.length);
  CORPUS.decks.forEach((deck, i) => {
    const [id, name, count] = EXPECTED[i];
    expect(deck.id, `deck ${i} id`).toBe(id);
    expect(deck.name, `deck ${i} name`).toBe(name);
    expect(deck.lines.length, `deck ${id} line count`).toBe(count);
  });
});

it('has 2502 lines in total', () => {
  expect(allLines.length).toBe(2502);
});

describe('markup safety', () => {
  it('contains no tag other than <b> and </b>', () => {
    for (const deck of CORPUS.decks) {
      for (const line of deck.lines) {
        for (const tag of line.match(/<[^>]*>/g) ?? []) {
          expect(tag, `unexpected tag in ${deck.id}: ${line}`).toMatch(/^<\/?b>$/);
        }
      }
    }
  });
});

it('has no line that is empty once tags are stripped', () => {
  for (const deck of CORPUS.decks) {
    for (const line of deck.lines) {
      expect(line.replace(/<[^>]*>/g, '').trim().length, `empty line in ${deck.id}`)
        .toBeGreaterThan(0);
    }
  }
});

it('keeps the highlighted chunk: most lines carry a <b> pair', () => {
  const withBold = allLines.filter((l) => l.includes('<b>')).length;
  expect(withBold).toBeGreaterThan(2000);
});
