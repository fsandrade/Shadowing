import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HistoryService } from '../data/history-service';
import { PROGRESS_KEY } from '../data/progress-storage';
import { SENTENCE_IDS } from '../data/progress-service';
import { RANDOM } from '../platform/rng';
import {
  SPEECH_RECOGNITION_CTOR,
  type SpeechRecognitionCtor,
} from '../platform/speech-recognition';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { FlowStore } from '../state/flow-store';
import { SettingsStore } from '../state/settings-store';
import { NO_SHUFFLE, TEST_CATALOG } from '../testing/catalog';
import { ActivityChooser } from './activity-chooser';

beforeEach(() => {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    localStorage.removeItem(key);
  }
});

function master(...ids: string[]): void {
  const base = Date.parse('2026-11-20T09:00:00.000Z');
  localStorage.setItem(
    'shadowing.attempts',
    JSON.stringify(
      ids.flatMap((sentenceId) =>
        [0, 1, 2].map((i) => ({
          sentenceId,
          status: 'scored',
          stars: 5,
          attemptedAt: new Date(base + i).toISOString(),
        })),
      ),
    ),
  );
}

const ALL_UNLOCKED = {
  a: ['s-a1', 's-a2', 's-a3'],
  b: ['s-b1'],
  c: ['s-c1', 's-c2'],
};

function seedV4(
  unlocked: Record<string, readonly string[]>,
  sentences: Record<string, Record<string, unknown>> = {},
): void {
  localStorage.setItem(
    PROGRESS_KEY,
    JSON.stringify({
      version: 4,
      sentences,
      days: {},
      newByDay: {},
      unlocks: Object.fromEntries(
        Object.entries(unlocked).map(([topicId, ids]) => [
          topicId,
          { topicId, unlockedSentenceIds: [...ids], lastUnlockedAt: null },
        ]),
      ),
      scheduledAttempts: [],
      recentAttemptIds: [],
    }),
  );
}

function dueReviews(ids: readonly string[]): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    ids.map((sentenceId) => [
      sentenceId,
      {
        sentenceId,
        state: 'review',
        dueAt: Date.now() - 1000,
        intervalDays: 10,
      },
    ]),
  );
}

@Component({
  imports: [ActivityChooser],
  template: `<main appActivityChooser></main>`,
})
class Host {}

class FakeRecognition {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: unknown = null;
  onerror: unknown = null;
  onend: unknown = null;
  start(): void {}
  stop(): void {}
  abort(): void {}
}

function render(extra: unknown[] = []) {
  const store = new Map<string, unknown>();
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      store.set(key, JSON.parse(raw) as unknown);
    }
  }

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...(extra as never[]),
      { provide: CATALOG, useValue: TEST_CATALOG },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      { provide: SENTENCE_IDS, useValue: new Map<string, string>() },
      {
        provide: SPEECH_RECOGNITION_CTOR,
        useValue: FakeRecognition as unknown as SpeechRecognitionCtor,
      },
      {
        provide: SafeStorage,
        useValue: {
          read: (key: string) => store.get(key) ?? null,
          write: (key: string, value: unknown) => {
            store.set(key, value);
            return true;
          },
          remove: (key: string) => {
            store.delete(key);
            return true;
          },
        } as unknown as SafeStorage,
      },
    ],
  });

  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = (fixture.nativeElement as HTMLElement).querySelector('.chooser')!;
  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  return {
    fixture,
    root,
    q,
    flow: TestBed.inject(FlowStore),
    settings: TestBed.inject(SettingsStore),
    cards: () => [...root.querySelectorAll<HTMLButtonElement>('.activity-card')],
    durations: () => [...root.querySelectorAll<HTMLButtonElement>('.durations button')],
    start: () => q<HTMLButtonElement>('#startActivity'),
  };
}

describe('ActivityChooser', () => {
  it('offers exactly the three practice kinds', () => {
    const { cards } = render();
    expect(cards().map((c) => c.dataset['kindId'])).toEqual(['speaking', 'dictation', 'reading']);
  });

  it('explains each kind in one line', () => {
    const { cards } = render();
    expect(cards()[0].textContent).toMatch(/Say each sentence out loud/i);
    expect(cards()[1].textContent).toMatch(/Listen, type what you hear/i);
    expect(cards()[2].textContent).toMatch(/Read a whole passage out loud/i);
  });

  it('does not suggest anything yet, and cannot start until a kind is picked', () => {
    const { cards, start } = render();
    expect(cards().some((c) => c.getAttribute('aria-pressed') === 'true')).toBe(false);
    expect(start().disabled).toBe(true);
  });

  it('picking a kind marks it, shows the topic source, and Start still needs a topic', () => {
    const { fixture, cards, root, start } = render();

    cards()[0].click();
    fixture.detectChanges();

    expect(cards()[0].getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('#decks')).not.toBeNull();
    expect(start().disabled).toBe(true);

    root.querySelector<HTMLButtonElement>('[data-deck-id="b"]')!.click();
    fixture.detectChanges();
    expect(start().disabled).toBe(false);
  });

  it('counts All topics as a topic pick and marks it pressed', () => {
    const { fixture, cards, root, start } = render();

    cards()[0].click();
    fixture.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('#allTopics')!.getAttribute('aria-pressed')).toBe(
      'false',
    );

    root.querySelector<HTMLButtonElement>('#allTopics')!.click();
    fixture.detectChanges();

    expect(root.querySelector<HTMLButtonElement>('#allTopics')!.getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(start().disabled).toBe(false);
  });

  it('keeps Start available when a mastered topic is now due for review', () => {
    seedV4(ALL_UNLOCKED, dueReviews(['s-a1', 's-a2', 's-a3']));
    const { fixture, cards, root, start } = render();

    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="a"]')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(false);
    expect(start().title).toBe('Start this activity');
  });

  it('still starts a topic that has sentences left', () => {
    master('s-a1');
    const { fixture, cards, root, start } = render();

    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="a"]')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(false);
    expect(start().title).toBe('Start this activity');
  });

  it('keeps Start available for All topics when every sentence is a review', () => {
    seedV4(ALL_UNLOCKED, dueReviews(Object.values(ALL_UNLOCKED).flat()));
    const { fixture, cards, root, start } = render();

    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('#allTopics')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(false);
    expect(start().title).toBe('Start this activity');
  });

  it('keeps every card enabled here, since the browser can transcribe speech', () => {
    const { cards } = render();
    expect(cards().some((c) => c.disabled)).toBe(false);
  });

  it('swaps the pane as the source tab changes', () => {
    const { fixture, cards, root } = render();
    cards()[0].click();
    fixture.detectChanges();

    expect(
      [...root.querySelectorAll('.source-tabs button')].map((b) => b.textContent?.trim()),
    ).toEqual(['Topic', 'My text']);
    expect(root.querySelector('#decks')).not.toBeNull();

    root.querySelector<HTMLButtonElement>('#srcCustom')!.click();
    fixture.detectChanges();
    expect(root.querySelector('#decks')).toBeNull();
    expect(root.querySelector('.custom-topic')).not.toBeNull();

    root.querySelector<HTMLButtonElement>('#srcCatalog')!.click();
    fixture.detectChanges();
    expect(root.querySelector('#decks')).not.toBeNull();
  });

  it('needs custom text before Start on the My text source', () => {
    const { fixture, cards, root, start } = render();

    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('#srcCustom')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(true);

    const area = root.querySelector<HTMLTextAreaElement>('#customText')!;
    area.value = 'A sentence to practise.';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('#customSave')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(false);
  });

  it('starting hands the flow store the kind, source, topic and duration', async () => {
    const { fixture, cards, durations, root, start, flow, settings } = render();

    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="b"]')!.click();
    durations()[2].click();
    fixture.detectChanges();

    start().click();
    await fixture.whenStable();

    expect(flow.screen()).toBe('practice');
    expect(flow.kind()).toBe('speaking');
    expect(settings.topicId()).toBe('b');
    expect(settings.durationMin()).toBe(15);
  });

  it('ignores a second Start click while the first is still starting', async () => {
    const { fixture, cards, root, start, flow } = render();
    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="b"]')!.click();
    fixture.detectChanges();

    let release!: () => void;
    const pending = new Promise<void>((resolveNow) => {
      release = resolveNow;
    });
    const startSpy = vi
      .spyOn(flow, 'start')
      .mockImplementation(() => pending as unknown as ReturnType<FlowStore['start']>);

    start().click();
    start().click();
    expect(startSpy).toHaveBeenCalledTimes(1);

    release();
    await fixture.whenStable();
  });

  it('a dictation session lands on the dictation screen with no topic', async () => {
    const { fixture, cards, root, start, flow, settings } = render();

    cards()[1].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('#allTopics')!.click();
    fixture.detectChanges();

    start().click();
    await fixture.whenStable();

    expect(flow.screen()).toBe('dictation');
    expect(flow.kind()).toBe('dictation');
    expect(settings.topicId()).toBeNull();
  });

  it('opens the reading screen straight from the card', () => {
    const { fixture, cards, flow } = render();
    cards()[2].click();
    fixture.detectChanges();
    expect(flow.screen()).toBe('reading');
  });
});

describe('ActivityChooser unlimited sessions', () => {
  it('starts an unlimited session with a zero duration', async () => {
    const { fixture, cards, durations, root, start, settings } = render();

    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('#allTopics')!.click();
    durations()[3].click();
    fixture.detectChanges();

    start().click();
    await fixture.whenStable();

    expect(settings.durationMin()).toBe(0);
  });

  it('says the session runs until the learner ends it', () => {
    const { fixture, cards, durations } = render();
    cards()[0].click();
    fixture.detectChanges();
    expect(durations()[3].title).toMatch(/until you finish/i);
  });
});

describe('ActivityChooser SRS gate', () => {
  it('mounts the daily overview above the chooser once a kind is picked', () => {
    const { fixture, cards, root } = render();
    expect(root.querySelector('[appDailyOverview]')).toBeNull();

    cards()[0].click();
    fixture.detectChanges();

    const overview = root.querySelector('[appDailyOverview]')!;
    expect(overview).not.toBeNull();
    expect(overview.querySelector('[data-stat="reviews-due"]')).not.toBeNull();
    expect(
      overview.compareDocumentPosition(root.querySelector('#decks')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('enables Start for review-only scopes', () => {
    seedV4(ALL_UNLOCKED, dueReviews(ALL_UNLOCKED.a));

    const { fixture, cards, root, start } = render();
    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="a"]')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(false);
  });

  it('shows an empty message and keeps extra practice available', () => {
    seedV4({ a: [], b: [], c: [] });

    const { fixture, cards, root, start } = render();
    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="b"]')!.click();
    fixture.detectChanges();

    expect(root.querySelector('.empty-schedule')?.textContent).toContain(
      'Nothing scheduled right now',
    );
    expect(start().disabled).toBe(true);
    const extra = root.querySelector<HTMLButtonElement>('#extraPractice')!;
    expect(extra.disabled).toBe(false);
  });

  it('disables Start when the only review is not due yet', () => {
    seedV4(
      { a: ['s-a1', 's-a2', 's-a3'], b: [], c: [] },
      {
        's-a1': {
          sentenceId: 's-a1',
          state: 'review',
          dueAt: Date.now() + 86_400_000,
        },
        's-a2': {
          sentenceId: 's-a2',
          state: 'review',
          dueAt: Date.now() + 86_400_000,
        },
        's-a3': {
          sentenceId: 's-a3',
          state: 'review',
          dueAt: Date.now() + 86_400_000,
        },
      },
    );

    const { fixture, cards, root, start } = render();
    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="a"]')!.click();
    fixture.detectChanges();

    expect(start().disabled).toBe(true);
    expect(root.querySelector('.empty-schedule')?.textContent).toContain(
      'Nothing scheduled right now',
    );
  });

  it('bases Start on the picked topic, not the previous session topic', () => {
    seedV4({ a: ['s-a1', 's-a2', 's-a3'], b: [], c: [] });
    const { fixture, cards, root, start } = render();
    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="a"]')!.click();
    fixture.detectChanges();
    expect(start().disabled).toBe(false);

    root.querySelector<HTMLButtonElement>('[data-deck-id="b"]')!.click();
    fixture.detectChanges();
    expect(start().disabled).toBe(true);
  });

  it('starts extra practice with the extra flag', async () => {
    const { fixture, cards, root, flow } = render();
    cards()[0].click();
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('[data-deck-id="b"]')!.click();
    fixture.detectChanges();

    const spy = vi.spyOn(flow, 'start');
    root.querySelector<HTMLButtonElement>('#extraPractice')!.click();
    await fixture.whenStable();

    expect(spy).toHaveBeenCalledWith('speaking', 'catalog', 'b', 10, true);
  });
});

describe('ActivityChooser practice panels', () => {
  const FULL = {
    currentStreak: 12,
    longestStreak: 20,
    daysStudied: 47,
    practisedMs: 6 * 60 * 60_000 + 20 * 60_000,
    sentencesPractised: 1312,
    sentencesDistinct: 431,
    averageStars: 3.8,
    today: {
      practisedMs: 14 * 60_000,
      sentencesPractised: 38,
      sentencesDistinct: 22,
      averageStars: 4.1,
    },
  };

  async function renderWith(totals: unknown) {
    const r = render([
      {
        provide: HistoryService,
        useValue: {
          totals: () => totals as ReturnType<HistoryService['totals']>,
          srsProgress: () => new Map(),
          unlocks: () => new Map(),
          newTodayIds: () => new Set<string>(),
        } as unknown as HistoryService,
      },
    ]);
    r.fixture.detectChanges();
    await r.fixture.whenStable();
    r.fixture.detectChanges();
    return r;
  }

  it('shows nothing at all when the totals cannot be read', async () => {
    const { root } = await renderWith(null);
    expect(root.querySelector('.panels')).toBeNull();
  });

  it('reports the all-time figures', async () => {
    const { root } = await renderWith(FULL);
    const panel = root.querySelector('[data-panel="all"]')!;

    expect(panel.querySelector('[data-stat="streak"]')?.textContent).toMatch(/12/);
    expect(panel.querySelector('[data-stat="streak"]')?.textContent).toMatch(/best 20/);
    expect(panel.querySelector('[data-stat="days"]')?.textContent).toMatch(/47/);
    expect(panel.querySelector('[data-stat="time"]')?.textContent).toMatch(/6h 20m/);
    expect(panel.querySelector('[data-stat="sentences"]')?.textContent).toMatch(/1312/);
    expect(panel.querySelector('[data-stat="sentences"]')?.textContent).toMatch(/431/);
    expect(panel.querySelector('[data-stat="average"]')?.textContent).toMatch(/3\.8/);
  });

  it('reports today without the day counts, which make no sense for one day', async () => {
    const { root } = await renderWith(FULL);
    const panel = root.querySelector('[data-panel="today"]')!;

    expect(panel.querySelector('[data-stat="time"]')?.textContent).toMatch(/14m/);
    expect(panel.querySelector('[data-stat="sentences"]')?.textContent).toMatch(/38/);
    expect(panel.querySelector('[data-stat="average"]')?.textContent).toMatch(/4\.1/);
    expect(panel.querySelector('[data-stat="streak"]')).toBeNull();
    expect(panel.querySelector('[data-stat="days"]')).toBeNull();
  });

  it('calls the sentence figures scored, so an unscored week does not read as broken', async () => {
    const { root } = await renderWith(FULL);
    expect(root.querySelector('.panels')?.textContent).toMatch(/scored/i);
  });

  it('omits the average when nothing has been scored, rather than showing zero', async () => {
    const { root } = await renderWith({
      ...FULL,
      sentencesPractised: 0,
      averageStars: null,
      today: { ...FULL.today, sentencesPractised: 0, averageStars: null },
    });

    expect(root.querySelector('[data-panel="all"] [data-stat="average"]')).toBeNull();
    expect(root.querySelector('[data-panel="today"] [data-stat="average"]')).toBeNull();

    expect(root.querySelector('[data-panel="all"] [data-stat="days"]')?.textContent).toMatch(/47/);
  });
});
