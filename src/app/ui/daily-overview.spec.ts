import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Catalog } from '../core/catalog';
import { localDay } from '../core/days';
import { PROGRESS_KEY } from '../data/progress-storage';
import { RANDOM } from '../platform/rng';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { SettingsStore } from '../state/settings-store';
import { NO_SHUFFLE, signedOutBackend, storedSettings } from '../testing/catalog';
import { DailyOverview } from './daily-overview';

const CATALOG_DATA: Catalog = {
  loadedAt: '2026-08-06T00:00:00Z',
  topics: [{ id: 'a', name: 'Everyday' }, { id: 'b', name: 'Travel' }],
  sentences: [
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `c${i}`, topicId: 'a', text: `c${i}`,
    })),
    { id: 'b0', topicId: 'b', text: 'b0' },
  ],
};

function seed(withAttempts = true): void {
  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const sentence = (state: string, dueAt: number, intervalDays = 0, lapses = 0) => ({
    sentenceId: '', state, dueAt, intervalDays, lapses,
  });
  const sentences: Record<string, ReturnType<typeof sentence>> = {};
  for (const id of ['c3', 'c4']) sentences[id] = sentence('learning', now - 1000);
  sentences['c5'] = sentence('relearning', now - 1000, 0, 2);
  for (const id of ['c6', 'c7', 'c8', 'c9']) sentences[id] = sentence('review', now - 60_000);
  sentences['c9'] = sentence('review', now - 60_000, 25);
  sentences['c10'] = sentence('review', todayStart.getTime() - 1000, 25, 1);
  sentences['c11'] = sentence('review', now + 86_400_000, 25);

  const ratings = withAttempts ? ['good', 'good', 'good', 'good', 'again'] : [];
  localStorage.setItem(PROGRESS_KEY, JSON.stringify({
    version: 4,
    sentences,
    days: {},
    newByDay: { [localDay(new Date())]: ['c0', 'c1', 'b0'] },
    unlocks: {},
    scheduledAttempts: ratings.map((rating, i) => ({
      sentenceId: `c${6 + i}`,
      stateAtAttempt: 'review',
      rating,
      at: now - 1000,
      extra: false,
    })),
    recentAttemptIds: [],
  }));
}

@Component({
  imports: [DailyOverview],
  template: `<div appDailyOverview [topicId]="topic()"></div>`,
})
class Host {
  readonly topic = signal<string | null>('a');
}

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...signedOutBackend(),
      { provide: CATALOG, useValue: CATALOG_DATA },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      { provide: SafeStorage, useValue: storedSettings() as unknown as SafeStorage },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = (fixture.nativeElement as HTMLElement).querySelector('[appDailyOverview]')!;
  return {
    fixture,
    root,
    host: fixture.componentInstance,
    stat: (name: string) => root.querySelector(`[data-stat="${name}"]`)?.textContent?.trim(),
    settings: TestBed.inject(SettingsStore),
  };
}

beforeEach(() => {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    localStorage.removeItem(key);
  }
});

describe('DailyOverview', () => {
  it('shows the due work, new allowance and workload with full labels', () => {
    seed();
    const { stat } = render();

    expect(stat('reviews-due')).toContain('Due reviews 4');
    expect(stat('overdue')).toContain('overdue 1');
    expect(stat('learn')).toContain('Learn 2');
    expect(stat('relearn')).toContain('Relearn 1');
    expect(stat('new-today')).toContain('New today 2 / 20');
    expect(stat('workload')).toContain('Workload 5 / 20');
  });

  it('counts new sentences only for the selected topic', () => {
    seed();
    const { fixture, host, stat } = render();

    expect(stat('new-today')).toContain('New today 2 / 20');

    host.topic.set('b');
    fixture.detectChanges();
    expect(stat('new-today')).toContain('New today 1 / 20');

    host.topic.set(null);
    fixture.detectChanges();
    expect(stat('new-today')).toBe('New today 3');
  });

  it('counts only today new sentences that are still in the catalog', () => {
    seed();
    const stored = JSON.parse(localStorage.getItem(PROGRESS_KEY)!);
    stored.newByDay[localDay(new Date())].push('ghost');
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(stored));

    const { fixture, host, stat } = render();
    host.topic.set(null);
    fixture.detectChanges();

    expect(stat('new-today')).toBe('New today 3');
  });

  it('reports retention, mature sentences and lapses', () => {
    seed();
    const { stat } = render();

    expect(stat('retention')).toContain('80%');
    expect(stat('mature')).toContain('3');
    expect(stat('lapses')).toContain('3');
  });

  it('shows an em dash for retention before any scheduled attempt', () => {
    seed(false);
    const { stat } = render();

    expect(stat('retention')).toContain('—');
    expect(stat('retention')).not.toContain('0%');
  });

  it('uses the configured new limit and workload threshold', () => {
    seed();
    const { fixture, settings, stat } = render();
    settings.setDailyNewLimit(3);
    settings.setWorkloadThreshold(30);
    fixture.detectChanges();

    expect(stat('new-today')).toContain('New today 2 / 3');
    expect(stat('workload')).toContain('Workload 5 / 30');
  });
});
