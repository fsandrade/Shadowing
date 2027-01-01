import { test, expect, gotoApp, startActivity, Page } from './helpers/fixtures';
import { installFakeAudio } from './helpers/fake-audio';
import { DECK_SENTENCE_IDS } from '../src/app/data/corpus-meta';
import { localDay } from '../src/app/core/days';

const TOPIC_COUNT = Object.keys(DECK_SENTENCE_IDS).length;
const DAY_MS = 86_400_000;

async function installFakeSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as any).__fakeTranscript = '';
    class FakeRec {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: any = null;
      onerror: any = null;
      onend: any = null;
      start(): void {
        const t = (window as any).__fakeTranscript || '';
        if (t) {
          this.onresult?.({
            resultIndex: 0,
            results: [Object.assign([{ transcript: t }], { isFinal: true })],
          });
        }
        this.onend?.();
      }
      stop(): void {}
      abort(): void {}
    }
    (window as any).SpeechRecognition = FakeRec;
    const media = (navigator as any).mediaDevices;
    if (media) {
      media.getUserMedia = () => Promise.resolve({ getTracks: () => [] });
    }
  });
}

async function currentIndex(page: Page): Promise<number> {
  return page
    .locator('.lines p')
    .evaluateAll((lines) => lines.findIndex((line) => line.classList.contains('current')));
}

async function openSettings(page: Page): Promise<void> {
  const toggle = page.locator('#settings');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  await expect(page.locator('#settingsDrawer')).toHaveClass(/open/);

  await page.waitForFunction(() => {
    const el = document.querySelector('#settingsDrawer');
    if (!el) {
      return false;
    }
    const box = el.getBoundingClientRect();
    return box.right <= window.innerWidth + 0.5;
  });
}

async function closeSettings(page: Page): Promise<void> {
  await page.locator('#closeSettings').click();
  await expect(page.locator('.scrim')).toHaveCount(0);
}

/** Seeds storage before boot without overwriting what the app later saves. */
async function seedOnce(page: Page, key: string, value: unknown): Promise<void> {
  await page.addInitScript(
    ({ k, v }) => {
      if (localStorage.getItem(k) === null) {
        localStorage.setItem(k, JSON.stringify(v));
      }
    },
    { k: key, v: value },
  );
}

async function seedSrsSettings(page: Page, srs: Record<string, number>): Promise<void> {
  await seedOnce(page, 'shadowing.settings', srs);
}

function v4Sentence(overrides: Record<string, unknown> = {}) {
  return {
    sentenceId: 's1',
    state: 'new',
    lastStars: null,
    lastGrade: null,
    lastAttemptAt: null,
    dueAt: Date.now(),
    intervalDays: 0,
    learningStep: 0,
    repetitions: 0,
    lapses: 0,
    totalAttempts: 0,
    previousIntervalDays: null,
    stability: null,
    difficulty: null,
    lastAttemptId: null,
    bestStars: 0,
    lastAttemptedAt: 0,
    streak: 0,
    mastered: false,
    ...overrides,
  };
}

function v4Progress(
  sentences: Record<string, unknown>,
  unlockIds: readonly string[] = [],
  overrides: Record<string, unknown> = {},
) {
  const topicId = unlockIds.length ? 'opinions-disagreement-persuasion' : null;
  return {
    version: 4,
    sentences,
    days: {},
    newByDay: {},
    unlocks: topicId
      ? {
          [topicId]: { topicId, unlockedSentenceIds: unlockIds, lastUnlockedAt: null },
        }
      : {},
    scheduledAttempts: [],
    recentAttemptIds: [],
    ...overrides,
  };
}

async function readProgress(page: Page): Promise<any> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('shadowing.progress') ?? 'null'));
}

test('loads the corpus with numbered lines', async ({ page }) => {
  installFakeAudio(page);
  await seedSrsSettings(page, { srsDailyNewLimit: 60 });
  await gotoApp(page);

  await expect(page).toHaveTitle('Shadowing');
  await openSettings(page);
  await expect(page.locator('.sliders label').first()).toHaveAttribute('title', /speed/i);
  await expect(page.locator('.lines p')).toHaveCount(60);
  await expect(page.locator('.lines p .num').first()).toHaveText('1');
  await expect(page.locator('.lines p .num').nth(1)).toHaveText('2');
});

test('the chooser offers every activity, every topic and four durations', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: null });

  await expect(page.locator('.activity-card')).toHaveCount(3);
  await expect(page.locator('#startActivity')).toBeDisabled();
  await expect(page.locator('#decks')).toHaveCount(0);
  await expect(page.locator('[data-kind-id="reading"]')).toBeVisible();

  await page.locator('[data-kind-id="speaking"]').click();

  await expect(page.locator('#allTopics')).toBeVisible();
  await expect(page.locator('#decks [data-deck-id]')).toHaveCount(TOPIC_COUNT);
  await expect(page.locator('.durations button')).toHaveCount(4);
  await expect(page.locator('.durations button').first()).toHaveAttribute('title', /minute/i);
  await expect(page.locator('.durations [data-min="0"]')).toHaveText('Unlimited');

  await page.locator('#allTopics').click();
  await expect(page.locator('#startActivity')).toBeEnabled();
});

test('choosing an activity practises it, finishing shows a summary, back returns to the chooser', async ({
  page,
}) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: 'speaking', topic: null, minutes: 5 });

  await expect(page.locator('#play')).toBeVisible();
  await expect(page.locator('.check-mode')).toHaveCount(0);

  await page.locator('#play').click();
  await expect(page.locator('#clock')).not.toHaveText('05:00');
  await page.locator('#finish').click();

  await expect(page.locator('.summary-title')).toContainText('Speaking');
  // Seconds into a 5-minute session: the summary reports the time that was
  // spent, not the duration that was picked.
  await expect(page.locator('[data-stat="minutes"]')).toContainText(/\d+ sec/);
  await expect(page.locator('[data-stat="minutes"]')).not.toContainText('5 min');
  await expect(page.locator('[data-stat="stars"]')).toHaveCount(0);

  await page.locator('#backToChooser').click();
  await expect(page.locator('#activities')).toBeVisible();
});

test('the header keeps its right-hand controls flush right on the chooser and in practice', async ({
  page,
}) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: null });

  // There is no clock on the chooser - the icon group must still be held
  // against the right edge rather than collapsing.
  const headerWidth = await page
    .locator('header')
    .evaluate((el) => el.getBoundingClientRect().width);
  const chooserLeft = await page
    .locator('#settings')
    .evaluate((el) => el.getBoundingClientRect().left);
  expect(chooserLeft).toBeGreaterThan(headerWidth / 2);

  await startActivity(page, 'speaking');
  const practiceLeft = await page
    .locator('#settings')
    .evaluate((el) => el.getBoundingClientRect().left);
  expect(practiceLeft).toBeGreaterThan(headerWidth / 2);
});

test('My text swaps the topic list for the custom editor', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();
  await page.locator('#srcCustom').click();
  await expect(page.locator('#decks')).toHaveCount(0);
  await expect(page.locator('.chooser .custom-topic')).toBeVisible();
});

test('renders a first page of lines and appends more as you scroll', async ({ page }) => {
  installFakeAudio(page);
  await seedSrsSettings(page, { srsDailyNewLimit: 120 });
  await gotoApp(page);

  const rendered = () => page.locator('.lines p').count();
  await expect.poll(rendered, { timeout: 5_000 }).toBeGreaterThan(0);
  const first = await rendered();
  expect(first).toBe(60);

  await page.locator('.lines').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect.poll(rendered).toBeGreaterThan(first);
});

test('warns about no English voice but keeps the controls enabled', async ({ page }) => {
  installFakeAudio(page, { voices: [{ name: 'Maria', lang: 'pt-BR' }] });
  await page.addInitScript(() => {
    const media = (navigator as any).mediaDevices;
    if (media) {
      media.getUserMedia = () =>
        Promise.resolve({
          getTracks: () => [{ stop: () => {} }],
        });
    }
  });
  await gotoApp(page);

  await expect(page.locator('#banner')).toBeVisible();
  await expect(page.locator('#banner')).toContainText(/no english voice/i);
  // Controls stay enabled: the first speak() loads voices on Edge (Android),
  // and the learner can try even if no English voice is installed yet.
  await expect(page.locator('#play')).toBeEnabled();
  await expect(page.locator('#next')).toBeEnabled();
});

test('warns about the audio on the chooser, before an activity is picked', async ({ page }) => {
  installFakeAudio(page, { voices: [{ name: 'Maria', lang: 'pt-BR' }] });
  await gotoApp(page, { activity: null });

  // The warning is raised at boot and the screen that boots is the chooser:
  // telling the learner only after they have picked an activity and a
  // duration is telling them too late.
  await expect(page.locator('#activities')).toBeVisible();
  await expect(page.locator('#banner')).toBeVisible();
  await expect(page.locator('#banner')).toContainText(/no english voice/i);
});

test('a banner can be dismissed with its close button', async ({ page }) => {
  installFakeAudio(page, { voices: [{ name: 'Maria', lang: 'pt-BR' }] });
  await gotoApp(page);

  await expect(page.locator('#banner')).toBeVisible();
  await page.locator('#banner .banner-close').click();
  await expect(page.locator('#banner')).not.toBeVisible();
});

test('starting on one topic narrows the list and renumbers from one', async ({ page }) => {
  installFakeAudio(page);
  await seedSrsSettings(page, { srsDailyNewLimit: 60 });
  await gotoApp(page, { topic: 'everyday-life' });

  await expect(page.locator('.lines p')).toHaveCount(60);
  await expect(page.locator('.lines p .num').first()).toHaveText('1');
  await expect(page.locator('.lines p .num').nth(1)).toHaveText('2');
});

test('clicking a sentence highlights it, even when clicking the number', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page);

  await page.locator('.lines p').nth(2).locator('.num').click();
  await expect(page.locator('.lines p.current .num')).toHaveText('3');
});

test('the chooser shows both practice panels, and still fits on one screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  installFakeAudio(page);
  await page.addInitScript(() => {
    const now = new Date();
    const at = (daysAgo: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 9).toISOString();
    localStorage.setItem(
      'shadowing.sessions',
      JSON.stringify([
        {
          id: 's-yesterday',
          activity: 'speaking',
          deckId: null,
          startedAt: at(1),
          plannedDurationMin: 10,
          endedAt: at(1),
          elapsedMs: 600_000,
          practisedMs: 600_000,
          sentencesPracticed: 2,
          starsEarned: 6,
        },
        {
          id: 's-today',
          activity: 'speaking',
          deckId: null,
          startedAt: at(0),
          plannedDurationMin: 15,
          endedAt: at(0),
          elapsedMs: 840_000,
          practisedMs: 840_000,
          sentencesPracticed: 3,
          starsEarned: 14,
        },
      ]),
    );
    const attempt = (
      id: string,
      sessionId: string,
      sentenceId: string,
      stars: number,
      daysAgo: number,
    ) => ({
      id,
      sessionId,
      sentenceId,
      activity: 'speaking',
      stars,
      status: 'scored',
      attemptedAt: at(daysAgo),
    });
    localStorage.setItem(
      'shadowing.attempts',
      JSON.stringify([
        attempt('a1', 's-yesterday', 'sentence-3', 3, 1),
        attempt('a2', 's-yesterday', 'sentence-4', 3, 1),
        attempt('a3', 's-today', 'sentence-1', 5, 0),
        attempt('a4', 's-today', 'sentence-2', 5, 0),
        attempt('a5', 's-today', 'sentence-1', 4, 0),
      ]),
    );
  });
  await gotoApp(page, { activity: null });

  const all = page.locator('[data-panel="all"]');
  await expect(all).toBeVisible();
  await expect(all.locator('[data-stat="streak"]')).toContainText('2');
  await expect(all.locator('[data-stat="streak"]')).toContainText('best 2');
  await expect(all.locator('[data-stat="days"]')).toContainText('2');
  await expect(all.locator('[data-stat="time"]')).toContainText('24m');
  await expect(all.locator('[data-stat="sentences"]')).toContainText('5');
  await expect(all.locator('[data-stat="sentences"]')).toContainText('4 different');
  await expect(all.locator('[data-stat="average"]')).toContainText('4★');

  const today = page.locator('[data-panel="today"]');
  await expect(today.locator('[data-stat="time"]')).toContainText('14m');
  await expect(today.locator('[data-stat="sentences"]')).toContainText('3');
  await expect(today.locator('[data-stat="sentences"]')).toContainText('2 different');
  await expect(today.locator('[data-stat="average"]')).toContainText('4.7★');
  await expect(today.locator('[data-stat="days"]')).toHaveCount(0);

  // Everything on the arrival screen has to be reachable without scrolling.
  let below = await page.evaluate(() =>
    ['#startActivity', '.panels']
      .map((sel) => {
        const el = document.querySelector(sel);
        return el ? { sel, bottom: Math.round(el.getBoundingClientRect().bottom) } : null;
      })
      .filter((x): x is { sel: string; bottom: number } => x !== null)
      .filter((x) => x.bottom > window.innerHeight),
  );
  expect(below).toEqual([]);

  // Choosing an activity hands the space to the choices: the panels are what
  // you read on arrival, and keeping them would push Start off a 720 screen.
  await page.locator('[data-kind-id="speaking"]').click();
  await expect(page.locator('#decks [data-deck-id]')).toHaveCount(TOPIC_COUNT);
  await expect(page.locator('.panels')).toHaveCount(0);

  below = await page.evaluate(() =>
    ['#startActivity', '.durations']
      .map((sel) => {
        const el = document.querySelector(sel);
        return el ? { sel, bottom: Math.round(el.getBoundingClientRect().bottom) } : null;
      })
      .filter((x): x is { sel: string; bottom: number } => x !== null)
      .filter((x) => x.bottom > window.innerHeight),
  );

  expect(below).toEqual([]);
});

test('an unlimited session counts up and ends only when the learner finishes', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: 'speaking', topic: null, minutes: 0 });

  // Counting up from zero, not down from a duration nobody chose.
  await expect(page.locator('#clock')).toHaveText('00:00');
  await expect(page.locator('#clock')).toHaveAttribute('title', /time spent/i);

  await page.locator('#play').click();
  await expect(page.locator('#clock')).not.toHaveText('00:00');

  // Nothing but Finish gets the learner out of here.
  await page.locator('#finish').click();
  await expect(page.locator('.summary-title')).toContainText('Speaking');
  await expect(page.locator('[data-stat="minutes"]')).toContainText(/\d+ sec|\d+ min/);
});

test('playback advances lines while the gap ring fills then disappears', async ({ page }) => {
  installFakeAudio(page, { speakMs: 600 });
  await gotoApp(page);

  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText(/Pause/);

  const ring = page.locator('.lines p.current .ring');
  await expect(ring).toBeVisible();

  const drained = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const fill = document.querySelector('.lines p.current .ring .ring-fill');
          if (!fill) {
            resolve(false);
            return;
          }
          let first: number | null = null;
          const start = performance.now();
          const tick = () => {
            const current = document.querySelector('.lines p.current .ring .ring-fill');
            const v = Number(current && current.getAttribute('stroke-dashoffset'));
            if (current !== fill) {
              resolve(first !== null && v < first);
              return;
            }
            if (first === null) {
              first = v;
            } else if (v < first) {
              resolve(true);
              return;
            }
            if (performance.now() - start < 400) {
              requestAnimationFrame(tick);
            } else {
              resolve(false);
            }
          };
          tick();
        }),
    );
  await expect.poll(drained, { timeout: 8000 }).toBe(true);

  await expect(ring).toHaveCount(0);
  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBeGreaterThan(0);
});

test('space toggles playback and ArrowRight advances the index', async ({ page }) => {
  installFakeAudio(page, { speakMs: 2000 });
  await gotoApp(page);

  await page.locator('#play').click();
  await expect(page.locator('#play')).toHaveText(/Pause/);
  await page.keyboard.press(' ');
  await expect(page.locator('#play')).toHaveText(/Play/);
  await page.keyboard.press(' ');
  await expect(page.locator('#play')).toHaveText(/Pause/);

  const before = await currentIndex(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBe(before + 1);
});

test('help modal opens, describes features, and closes', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page);

  await page.locator('#help').click();
  await expect(page.locator('#helpModal')).toBeVisible();
  await expect(page.locator('#helpModal')).toContainText(/How to use this app/i);
  await expect(page.locator('#helpModal')).toContainText(/Dictation/i);
  await expect(page.locator('#helpModal')).toContainText(/gap/i);

  await page.keyboard.press('Escape');
  await expect(page.locator('#helpModal')).not.toBeVisible();

  await page.locator('#help').click();
  await page.locator('#helpModal').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('#helpModal')).not.toBeVisible();

  await page.locator('#help').click();
  await page.locator('#helpClose').click();
  await expect(page.locator('#helpModal')).not.toBeVisible();
});

test('the chooser fits one screen once an activity is picked', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  installFakeAudio(page);
  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();
  await expect(page.locator('#decks button')).toHaveCount(TOPIC_COUNT + 1);

  // One screen, three choices, one button: the topic list must not push the
  // duration control and Start below the fold.
  const below = await page.evaluate(() =>
    ['#decks', '.durations', '#startActivity'].filter(
      (sel) =>
        document.querySelector(sel)!.getBoundingClientRect().bottom > window.innerHeight + 0.5,
    ),
  );
  expect(below).toEqual([]);

  // It fits because the list gives ground, not because the topics went away.
  const scrolls = await page
    .locator('#decks')
    .evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  expect(scrolls).toBe(true);

  // Start is at the foot of the screen now, so the one-time Edge tip must not
  // land on top of the button it is tipping about.
  const overlaps = await page.evaluate(() => {
    const start = document.querySelector('#startActivity')!.getBoundingClientRect();
    const tip = document.querySelector('#snackbar')!.getBoundingClientRect();
    return (
      start.right > tip.left &&
      tip.right > start.left &&
      start.bottom > tip.top &&
      tip.bottom > start.top
    );
  });
  expect(overlaps).toBe(false);
});

test('mobile shows every topic in a two-column grid, nothing to swipe', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  installFakeAudio(page);
  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();

  // The tap must land the learner in the topic grid, not leave focus on the card.
  await expect(page.locator('#decks')).toBeFocused();

  await expect(page.locator('#decks button')).toHaveCount(TOPIC_COUNT + 1);

  // Two-column grid tiles: every topic shows at once, no
  // sideways swiping, and both columns are actually laid out.
  const layout = await page.locator('.decks').evaluate((el) => ({
    tracks: getComputedStyle(el)
      .gridTemplateColumns.split(' ')
      .filter((t) => t.trim()).length,
    scrolls: el.scrollWidth > el.clientWidth + 1,
  }));
  expect(layout.tracks).toBe(2);
  expect(layout.scrolls).toBe(false);

  await expect(page.locator('#allTopics .deck-counts')).toBeVisible();
  const overflowing = await page
    .locator('#decks button')
    .evaluateAll((buttons) =>
      buttons
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.querySelector('.deck-name')?.textContent?.trim() ?? 'unknown'),
    );
  expect(overflowing).toEqual([]);

  await page.locator('#allTopics').click();
  await page.locator('.durations [data-min="15"]').click();
  await page.locator('#startActivity').click();
  await expect(page.locator('.lines p').first()).toBeVisible();
});

test('mobile keeps every control on screen with the settings drawer open', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  installFakeAudio(page);
  await gotoApp(page);
  await openSettings(page);

  const offscreen = await page.evaluate(() => {
    const controls =
      '#play, #next, #finish, #settings, #help' + ', #rate, #slack, #voice, #rateOut, #slackOut';
    return [...document.querySelectorAll(controls)]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
      .map((el) => el.id);
  });
  expect(offscreen).toEqual([]);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test('shows a one-time dismissible Edge tip snack bar on non-Edge desktop browsers', async ({
  page,
}) => {
  installFakeAudio(page);
  await gotoApp(page);

  await expect(page.locator('#snackbar')).toBeVisible();
  await expect(page.locator('#snackbar')).toContainText(/Edge/i);
  await expect(page.locator('#edge-link')).toHaveAttribute('href', /^microsoft-edge:/);

  await page.locator('.snackbar-close').click();
  await expect(page.locator('#snackbar')).not.toBeVisible();

  await page.reload();
  await expect(page.locator('#snackbar')).not.toBeVisible();
});

test('ArrowLeft pressed twice in a row steps to the previous line', async ({ page }) => {
  installFakeAudio(page, { speakMs: 2000 });
  await gotoApp(page);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBe(3);

  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBe(3);

  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBe(2);
});

test('ArrowLeft pressed twice on the first line does not move', async ({ page }) => {
  installFakeAudio(page, { speakMs: 2000 });
  await gotoApp(page);

  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBe(0);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => currentIndex(page), { timeout: 5000 }).toBe(0);
});

test('dictation can be started from the chooser', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: 'dictation', topic: null, minutes: 5 });
  await expect(page.locator('#dictInput')).toBeVisible();
});

test('no level picker or level chip on first load', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();

  await expect(page.locator('#level-picker')).toHaveCount(0);
  await expect(page.locator('.level-chip')).toHaveCount(0);
  await expect(page.locator('#decks [data-deck-id]')).toHaveCount(TOPIC_COUNT);
  await expect(page.locator('#decks .deck-count')).toHaveCount(4 * (TOPIC_COUNT + 1));
});

test('a failed sentence stays and graduating one unlocks another', async ({ page }) => {
  installFakeAudio(page);
  await installFakeSpeech(page);
  // Zero-minute steps keep a sentence due across sessions so it can be rated
  // again; graduation still lands a day away and leaves the queue.
  await seedSrsSettings(page, {
    srsDailyNewLimit: 60,
    srsInitialLearningMinutes: 0,
    srsSecondLearningIntervalDays: 0,
  });
  await gotoApp(page, { activity: 'speaking', topic: 'opinions-disagreement-persuasion' });

  const waitForAttempt = (rating: 'again' | 'good', count: number) =>
    page.waitForFunction(
      ({ r, n }) => {
        const progress = JSON.parse(localStorage.getItem('shadowing.progress') ?? '{}');
        return (progress.scheduledAttempts ?? []).filter((a: any) => a.rating === r).length >= n;
      },
      { r: rating, n: count },
    );

  const finishSession = async () => {
    await page.locator('#finish').click();
    await expect(page.locator('.summary-title')).toBeVisible();
    await page.locator('#backToChooser').click();
  };

  const playLine = async (text: string) => {
    await page.locator('.lines p').filter({ hasText: text }).first().click();
    // Four stars maps to 'good'; an exact transcript would be rated 'easy'.
    await page.evaluate((t) => {
      (window as any).__fakeTranscript = t.trim().split(/\s+/).slice(0, -1).join(' ');
    }, text);
    await page.locator('#play').click();
  };

  // 1. An "again" rating reschedules the sentence for now; it stays in play.
  const initialTexts = await page.locator('.lines p .text').allInnerTexts();
  expect(initialTexts).toHaveLength(60);
  const failedText = initialTexts[0]!;
  await page.evaluate(() => {
    (window as any).__fakeTranscript = 'completely wrong words';
  });
  await page.locator('#play').click();
  await waitForAttempt('again', 1);
  await finishSession();

  await startActivity(page, 'speaking', { topic: 'opinions-disagreement-persuasion' });
  let texts = await page.locator('.lines p .text').allInnerTexts();
  expect(texts).toContain(failedText);

  // 2. Three Good ratings graduate a sentence to Review and unlock one more.
  const graduatingText = texts.find((t) => t !== failedText)!;
  for (let i = 1; i <= 3; i++) {
    if (i > 1) {
      await startActivity(page, 'speaking', { topic: 'opinions-disagreement-persuasion' });
    }
    await playLine(graduatingText);
    await waitForAttempt('good', i);
    await finishSession();
  }

  await startActivity(page, 'speaking', { topic: 'opinions-disagreement-persuasion' });
  texts = await page.locator('.lines p .text').allInnerTexts();
  expect(texts).not.toContain(graduatingText);
  expect(texts).toContain(failedText);
  expect(texts.filter((t) => !initialTexts.includes(t))).toHaveLength(1);
});

test('a fully reviewed topic has no scheduled work but keeps four counts and extra practice', async ({
  page,
}) => {
  installFakeAudio(page);
  await seedSrsSettings(page, { srsDailyNewLimit: 60 });
  await gotoApp(page, { activity: 'speaking', topic: 'opinions-disagreement-persuasion' });
  await expect(page.locator('.lines p')).toHaveCount(60);

  const now = Date.now();
  const ids = DECK_SENTENCE_IDS['opinions-disagreement-persuasion']!;
  const attempts = ids.flatMap((id, i) =>
    [0, 1, 2].map((n) => ({
      sentenceId: id,
      status: 'scored' as const,
      stars: 5,
      attemptedAt: new Date(now + i * 3 + n).toISOString(),
    })),
  );
  await page.evaluate((a) => {
    localStorage.setItem('shadowing.attempts', JSON.stringify(a));
  }, attempts);
  await page.reload();

  await page.locator('[data-kind-id="speaking"]').click();
  await page.locator('#srcCatalog').click();
  await page.locator('[data-deck-id="opinions-disagreement-persuasion"]').click();
  await page.locator('.durations [data-min="15"]').click();

  await expect(page.locator('.empty-schedule')).toContainText('Nothing scheduled right now');
  await expect(page.locator('#startActivity')).toBeDisabled();
  await expect(page.locator('#extraPractice')).toBeEnabled();
  const tile = page.locator('[data-deck-id="opinions-disagreement-persuasion"]');
  await expect(tile.locator('.deck-count').first()).toHaveText('N 0');
  await expect(tile.locator('.deck-count').nth(1)).toHaveText('L 0');
  await expect(tile.locator('.deck-count').nth(2)).toHaveText('RL 0');
  await expect(tile.locator('.deck-count').nth(3)).toHaveText(/^R \d+$/);

  // We are still on the chooser: no empty session, timer, or mic prompt was started.
  await expect(page.locator('#activities')).toBeVisible();
  await expect(page.locator('#clock')).toHaveCount(0);
});

test('blur hides unspoken lines and persists across reload', async ({ page }) => {
  installFakeAudio(page);
  await installFakeSpeech(page);
  await gotoApp(page, { activity: 'speaking', topic: 'opinions-disagreement-persuasion' });

  await expect(page.locator('#blur')).toBeVisible();
  await page.locator('#blur').click();
  await expect(page.locator('#blur')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.lines')).toHaveClass(/blurred/);

  // unspoken lines are blurred; hovering a line makes it readable again
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.querySelector('.lines p:nth-child(2) .text');
        return el ? getComputedStyle(el).filter : null;
      }),
    )
    .toBe('blur(6px)');
  await page.locator('.lines p:nth-child(2) .text').hover();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.querySelector('.lines p:nth-child(2) .text');
        return el ? getComputedStyle(el).filter : null;
      }),
    )
    .toBe('none');

  // a spoken line becomes readable too
  const firstLine = await page.locator('.lines p.current .text').innerText();
  await page.evaluate((t) => {
    (window as any).__fakeTranscript = t;
  }, firstLine);
  await page.locator('#play').click();
  await expect(page.locator('.lines p.spoken').first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.querySelector('.lines p.spoken .text');
        return el ? getComputedStyle(el).filter : null;
      }),
    )
    .toBe('none');

  await page.reload();
  await startActivity(page, 'speaking', { topic: 'opinions-disagreement-persuasion' });
  await expect(page.locator('.lines')).toHaveClass(/blurred/);
  await expect(page.locator('#blur')).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#blur').click();
  await expect(page.locator('.lines')).not.toHaveClass(/blurred/);
});

test('repeat keeps a below-five line in play and persists', async ({ page }) => {
  installFakeAudio(page);
  await installFakeSpeech(page);
  await gotoApp(page, { activity: 'speaking', topic: 'opinions-disagreement-persuasion' });

  await page.evaluate(() => {
    (window as any).__fakeTranscript = 'garbage';
  });
  await page.locator('#play').click();

  // Scoring is on now, so Repeat can be enabled.
  await expect(page.locator('#repeat')).toBeEnabled();
  await page.locator('#repeat').click();
  await expect(page.locator('#repeat')).toHaveAttribute('aria-pressed', 'true');

  const lineText = await page.locator('.lines p.current .text').innerText();
  await page.waitForFunction((t) => {
    const spoken = (window as any).__spokenText || [];
    return spoken.filter((s) => s === t).length >= 2;
  }, lineText);

  await page.reload();
  await startActivity(page, 'speaking', { topic: 'opinions-disagreement-persuasion' });
  await expect(page.locator('#repeat')).toHaveAttribute('aria-pressed', 'true');
});

test('a review-only topic starts without any New sentences', async ({ page }) => {
  installFakeAudio(page);
  const ids = DECK_SENTENCE_IDS['opinions-disagreement-persuasion']!.slice(0, 20);
  const now = Date.now();
  await seedOnce(
    page,
    'shadowing.progress',
    v4Progress(
      Object.fromEntries(
        ids.map((id) => [
          id,
          v4Sentence({
            sentenceId: id,
            state: 'review',
            dueAt: now - 1,
            intervalDays: 1,
            repetitions: 1,
          }),
        ]),
      ),
      ids,
    ),
  );

  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();
  await page.locator('[data-deck-id="opinions-disagreement-persuasion"]').click();

  const tile = page.locator('[data-deck-id="opinions-disagreement-persuasion"]');
  await expect(tile.locator('.deck-count').first()).toHaveText('N 0');
  await expect(tile.locator('.deck-count').nth(3)).toHaveText('R 20');
  await expect(page.locator('.empty-schedule')).toHaveCount(0);
  await expect(page.locator('#startActivity')).toBeEnabled();

  await page.locator('#startActivity').click();
  await expect(page.locator('.lines p')).toHaveCount(20);
});

test('an empty scope explains itself and extra practice leaves the schedule alone', async ({
  page,
}) => {
  installFakeAudio(page);
  await installFakeSpeech(page);
  const ids = DECK_SENTENCE_IDS['opinions-disagreement-persuasion']!.slice(0, 20);
  const now = Date.now();
  await seedOnce(
    page,
    'shadowing.progress',
    v4Progress(
      Object.fromEntries(
        ids.map((id) => [
          id,
          v4Sentence({
            sentenceId: id,
            state: 'review',
            dueAt: now + DAY_MS,
            intervalDays: 1,
          }),
        ]),
      ),
      ids,
    ),
  );

  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();
  await page.locator('[data-deck-id="opinions-disagreement-persuasion"]').click();

  await expect(page.locator('.empty-schedule')).toHaveText(
    'Nothing scheduled right now. Reviews will appear as they become due.',
  );
  await expect(page.locator('#startActivity')).toBeDisabled();
  await expect(page.locator('#extraPractice')).toBeEnabled();

  const before = await readProgress(page);
  await page.locator('#extraPractice').click();
  await expect(page.locator('.lines p')).toHaveCount(20);
  const firstLine = await page.locator('.lines p.current .text').innerText();
  // Four stars keeps the rating 'good' while still scoring the attempt.
  await page.evaluate((t) => {
    (window as any).__fakeTranscript = t.trim().split(/\s+/).slice(0, -1).join(' ');
  }, firstLine);
  await page.locator('#play').click();
  await page.waitForFunction(() => {
    const p = JSON.parse(localStorage.getItem('shadowing.progress') ?? '{}');
    return (p.scheduledAttempts ?? []).length === 1;
  });

  const after = await readProgress(page);
  expect(after.sentences).toEqual(before.sentences);
  expect(after.newByDay).toEqual(before.newByDay);
  expect(after.scheduledAttempts[0]).toMatchObject({ extra: true, rating: 'good' });
});

test('every topic tile shows New, Learning, Relearning and Review counts', async ({ page }) => {
  installFakeAudio(page);
  const ids = DECK_SENTENCE_IDS['opinions-disagreement-persuasion']!.slice(0, 20);
  const now = Date.now();
  await seedOnce(
    page,
    'shadowing.progress',
    v4Progress(
      {
        [ids[1]!]: v4Sentence({ sentenceId: ids[1], state: 'learning', dueAt: now - 1 }),
        [ids[2]!]: v4Sentence({ sentenceId: ids[2], state: 'relearning', dueAt: now - 1 }),
        [ids[3]!]: v4Sentence({ sentenceId: ids[3], state: 'review', dueAt: now - 1 }),
      },
      ids,
    ),
  );

  await gotoApp(page, { activity: null });
  await page.locator('[data-kind-id="speaking"]').click();

  const tile = page.locator('[data-deck-id="opinions-disagreement-persuasion"]');
  await expect(tile.locator('.deck-count')).toHaveText(['N 17', 'L 1', 'RL 1', 'R 1']);
  await expect(tile).toHaveAttribute(
    'aria-label',
    'Topic: 17 new, 1 learning, 1 relearning, 1 review',
  );
});

test('SRS settings overrides survive a reload', async ({ page }) => {
  installFakeAudio(page);
  await gotoApp(page, { activity: null });

  await openSettings(page);
  await page.locator('#srsDailyNewLimit').fill('3');
  await page.locator('#srsGoodMultiplier').fill('2.5');

  await page.reload();
  await page.locator('#activities').waitFor();
  await openSettings(page);
  await expect(page.locator('#srsDailyNewLimit')).toHaveValue('3');
  await expect(page.locator('#srsGoodMultiplier')).toHaveValue('2.5');
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('shadowing.settings') ?? '{}'),
  );
  expect(saved).toMatchObject({ srsDailyNewLimit: 3, srsGoodMultiplier: 2.5 });
});

test('five Speaking retries produce one scheduling change', async ({ page }) => {
  installFakeAudio(page);
  await installFakeSpeech(page);
  await gotoApp(page, { activity: 'speaking', topic: 'opinions-disagreement-persuasion' });

  await expect(page.locator('#repeat')).toBeEnabled();
  await page.locator('#repeat').click();
  await expect(page.locator('#repeat')).toHaveAttribute('aria-pressed', 'true');

  const texts = await page.locator('.lines p .text').allInnerTexts();
  const lineText = texts.find((t) => t.trim().split(/\s+/).length >= 3)!;
  expect(lineText).toBeDefined();
  await page.locator('.lines p').filter({ hasText: lineText }).first().click();
  // A four-star transcript keeps the retry policy asking for one more try.
  await page.evaluate((t) => {
    (window as any).__fakeTranscript = t.trim().split(/\s+/).slice(0, -1).join(' ');
  }, lineText);
  await page.locator('#play').click();

  await page.waitForFunction(
    (t) => {
      const spoken = ((window as any).__spokenText ?? []) as string[];
      const progress = JSON.parse(localStorage.getItem('shadowing.progress') ?? '{}');
      return (
        spoken.filter((s) => s === t).length >= 6 && (progress.scheduledAttempts ?? []).length === 1
      );
    },
    lineText,
    { timeout: 25_000 },
  );

  const progress = await readProgress(page);
  expect(Object.keys(progress.sentences)).toHaveLength(1);
  expect(progress.scheduledAttempts).toHaveLength(1);
  expect(progress.scheduledAttempts[0]).toMatchObject({
    rating: 'good',
    stateAtAttempt: 'new',
    extra: false,
  });
  expect(Object.values(progress.newByDay ?? {}).flat()).toEqual([
    progress.scheduledAttempts[0].sentenceId,
  ]);
});

test('a seeded v3 record migrates on first load and stays idempotent', async ({ page }) => {
  installFakeAudio(page);
  const day = localDay(new Date(2026, 10, 29, 9));
  const at = new Date(2026, 10, 29, 9).toISOString();
  await seedOnce(page, 'shadowing.progress', {
    version: 3,
    sentences: {
      'old-mastered': {
        bestStars: 5,
        lastStars: 5,
        lastAttemptedAt: at,
        streak: 1,
        mastered: true,
      },
      'old-new': { bestStars: 0, lastStars: 0, lastAttemptedAt: 0, streak: 0, mastered: false },
      'bad-time': { bestStars: 4, lastStars: 4, lastAttemptedAt: 'not-a-date' },
    },
    days: {
      [day]: { practisedMs: 60_000, scoredAttempts: 2, starsSum: 8, sentenceIds: ['old-mastered'] },
    },
  });

  await gotoApp(page, { activity: null });
  const first = await readProgress(page);
  expect(first.version).toBe(4);
  expect(first.sentences['old-mastered']).toMatchObject({
    state: 'review',
    intervalDays: 1,
    lastAttemptAt: Date.parse(at),
  });
  expect(first.sentences['old-new']).toMatchObject({ state: 'learning', lastAttemptAt: null });
  expect(first.sentences['bad-time'].lastAttemptAt).toBeNull();
  expect(first.days[day].practisedMs).toBe(60_000);

  await page.reload();
  await page.locator('#activities').waitFor();
  expect(await readProgress(page)).toEqual(first);
});
