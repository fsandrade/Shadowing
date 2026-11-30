import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../core/catalog';
import { PROGRESS_KEY } from '../data/progress-storage';
import { RANDOM } from '../platform/rng';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { NO_SHUFFLE, signedOutBackend, storedSettings, TEST_CATALOG } from '../testing/catalog';
import { TopicList } from './topic-list';

const DATA = TEST_CATALOG;

beforeEach(() => {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    localStorage.removeItem(key);
  }
});

function master(...ids: string[]): void {
  const base = Date.parse('2026-11-20T09:00:00.000Z');
  localStorage.setItem('shadowing.attempts', JSON.stringify(
    ids.flatMap((sentenceId) => [0, 1, 2].map((i) => ({
      sentenceId,
      status: 'scored',
      stars: 5,
      attemptedAt: new Date(base + i).toISOString(),
    }))),
  ));
}

const COUNT_CATALOG: Catalog = {
  loadedAt: DATA.loadedAt,
  topics: [{ id: 'a', name: 'Everyday' }],
  sentences: Array.from({ length: 10 }, (_, i) => ({
    id: `c${i}`, topicId: 'a', text: `c${i}`,
  })),
};

function seedStates(states: Record<string, string>): void {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify({
    version: 4,
    sentences: Object.fromEntries(Object.entries(states).map(([sentenceId, state]) => [
      sentenceId, { sentenceId, state, dueAt: Date.now(), intervalDays: 0 },
    ])),
    days: {},
    newByDay: {},
    unlocks: {},
    scheduledAttempts: [],
    recentAttemptIds: [],
  }));
}

@Component({
  imports: [TopicList],
  template: `<nav appTopicList [selected]="selected()" [hasPick]="hasPick()" (pick)="picked.push($event)"></nav>`,
})
class Host {
  
  
  readonly selected = signal<string | null>(null);
  readonly hasPick = signal(false);
  readonly picked: Array<string | null> = [];
}

function render(catalog: Catalog = DATA) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...signedOutBackend(),
      {
        provide: SafeStorage,
        useValue: storedSettings() as unknown as SafeStorage,
      },
      { provide: CATALOG, useValue: catalog },
      { provide: RANDOM, useValue: NO_SHUFFLE },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = (fixture.nativeElement as HTMLElement).querySelector('#decks')!;
  return {
    fixture,
    root,
    host: fixture.componentInstance,
    buttons: () => [...root.querySelectorAll<HTMLButtonElement>('button')],
  };
}

describe('TopicList', () => {
  it('offers All topics first, then every topic that has sentences', () => {
    const { buttons } = render();
    expect(buttons()[0].querySelector('.deck-name')?.textContent?.trim()).toBe('All topics');
    expect(buttons().slice(1).map((b) => b.dataset['deckId'])).toEqual(['a', 'b', 'c']);
  });

  it('does not mark All topics before any pick', () => {
    const { buttons } = render();
    expect(buttons()[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('marks All topics once it is picked', () => {
    const { fixture, host, buttons } = render();
    host.hasPick.set(true);
    fixture.detectChanges();
    expect(buttons()[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('marks the selected topic instead', () => {
    const { fixture, host, buttons } = render();
    host.hasPick.set(true);
    host.selected.set('b');
    fixture.detectChanges();
    expect(buttons()[0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons().find((b) => b.dataset['deckId'] === 'b')!.getAttribute('aria-pressed'))
      .toBe('true');
  });

  it('reports a pick without changing anything itself', () => {
    const { fixture, host, buttons } = render();
    buttons()[1].click();
    fixture.detectChanges();
    expect(host.picked).toEqual(['a']);
    expect(host.selected()).toBeNull();
  });

  it('reports null when All topics is picked', () => {
    const { fixture, host, buttons } = render();
    host.selected.set('a');
    fixture.detectChanges();
    buttons()[0].click();
    expect(host.picked).toEqual([null]);
  });

  it('no longer offers My text — that is an activity now', () => {
    const { root } = render();
    expect(root.querySelector('#myText')).toBeNull();
  });

  it('shows four compact counts with a full label on every tile', () => {
    seedStates({
      c3: 'learning', c4: 'learning', c5: 'relearning',
      c6: 'review', c7: 'review', c8: 'review', c9: 'review',
    });
    const { root } = render(COUNT_CATALOG);
    const tile = root.querySelector<HTMLButtonElement>('[data-deck-id="a"]')!;

    expect(tile.textContent).toContain('N 3');
    expect(tile.textContent).toContain('L 2');
    expect(tile.textContent).toContain('RL 1');
    expect(tile.textContent).toContain('R 4');
    expect(tile.getAttribute('aria-label'))
      .toBe('Topic: 3 new, 2 learning, 1 relearning, 4 review');
  });

  it('shows the four counts for each topic and overall', () => {
    const { root } = render();
    const counts = (selector: string) =>
      [...root.querySelectorAll(`${selector} .deck-count`)].map((el) => el.textContent?.trim());

    expect(counts('#allTopics')).toEqual(['N 6', 'L 0', 'RL 0', 'R 0']);
    expect(counts('[data-deck-id="a"]')).toEqual(['N 3', 'L 0', 'RL 0', 'R 0']);
    expect(counts('[data-deck-id="b"]')).toEqual(['N 1', 'L 0', 'RL 0', 'R 0']);
    expect(counts('[data-deck-id="c"]')).toEqual(['N 2', 'L 0', 'RL 0', 'R 0']);
  });

  it('counts mastered legacy sentences as reviews still in the pool', () => {
    master('s-a1', 's-a2', 's-a3');
    const { root } = render();

    expect(root.querySelector('[data-deck-id="a"]')?.textContent).toContain('R 3');
    expect(root.querySelector('#allTopics')?.textContent).toContain('R 3');
  });

  it('counts reviewed sentences as reviews rather than removing them from the pool', () => {
    seedStates({ 's-a1': 'review', 's-a2': 'review', 's-a3': 'review' });
    const { root } = render();

    expect(root.querySelector('[data-deck-id="a"]')?.textContent).toContain('R 3');
    expect(root.querySelector('#allTopics')?.textContent).toContain('R 3');
  });
});
