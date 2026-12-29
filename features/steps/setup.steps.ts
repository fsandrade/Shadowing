import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import {
  chooseDuration,
  chooseSource,
  chooseTopic,
  openChooserForKind,
  startPractice,
  waitForPracticeScreen,
  type PracticeKind,
  type PracticeSource,
} from '../support/helpers/app.js';
import type { AppWorld } from '../support/world.js';

// Reuses `Given the app is open` from smoke.steps.ts (single shared definition).

const KIND_IDS: Record<string, PracticeKind> = {
  Speaking: 'speaking',
  Dictation: 'dictation',
  Reading: 'reading',
};

const SOURCE_TYPES: Record<string, PracticeSource> = {
  Topic: 'catalog',
  'My text': 'custom',
};

const DURATION_MIN_BY_LABEL: Record<string, string> = {
  '5 min': '5',
  '10 min': '10',
  '15 min': '15',
  Unlimited: '0',
};
const DURATION_LABELS = Object.keys(DURATION_MIN_BY_LABEL);

function normalizeDurationLabel(duration: string): string {
  if (duration === '0' || /^unlimited$/i.test(duration)) {
    return 'Unlimited';
  }
  return /^\d+$/.test(duration) ? `${duration} min` : duration;
}

Then(
  'I see the practice kinds {string}, {string}, and {string}',
  async function (this: AppWorld, first: string, second: string, third: string) {
    for (const name of [first, second, third]) {
      const kindId = KIND_IDS[name];
      if (!kindId) {
        throw new Error(`Unknown practice kind "${name}"`);
      }
      const card = this.page.locator(`#activities [data-kind-id="${kindId}"]`);
      await expect(card).toBeVisible();
      await expect(card).toBeEnabled();
      await expect(card.locator('.activity-name')).toHaveText(name);
    }
    await expect(this.page.locator('#activities [data-kind-id]')).toHaveCount(3);
  },
);

When('I choose the {string} practice kind', async function (this: AppWorld, name: string) {
  const kindId = KIND_IDS[name];
  if (!kindId) {
    throw new Error(`Unknown practice kind "${name}"`);
  }
  await openChooserForKind(this.page, kindId);
  if (kindId !== 'reading') {
    await expect(this.page.locator(`#activities [data-kind-id="${kindId}"]`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
});

When('I choose the {string} source', async function (this: AppWorld, sourceName: string) {
  const source = SOURCE_TYPES[sourceName];
  if (!source) {
    throw new Error(`Unknown practice source "${sourceName}"`);
  }

  await chooseSource(this.page, source);
  const tabId = source === 'catalog' ? '#srcCatalog' : '#srcCustom';
  await expect(this.page.locator(tabId)).toHaveAttribute('aria-pressed', 'true');

  if (source === 'catalog') {
    // Start requires a topic selection; default the Topic source to All topics.
    await chooseTopic(this.page, null);
    await expect(this.page.locator('#allTopics')).toHaveAttribute('aria-pressed', 'true');
  } else {
    await expect(this.page.locator('.custom-topic')).toBeVisible();
  }
});

When('I choose the {string} duration', async function (this: AppWorld, duration: string) {
  const label = normalizeDurationLabel(duration);
  const dataMin = DURATION_MIN_BY_LABEL[label];
  if (!dataMin) {
    throw new Error(`Unknown duration "${duration}"`);
  }
  await chooseDuration(this.page, dataMin);
  const button = this.page.locator(`.durations button[data-min="${dataMin}"]`);
  await expect(button).toHaveText(label);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
});

When('I start the practice', async function (this: AppWorld) {
  await startPractice(this.page);
});

Then('I see the topic chooser and duration options', async function (this: AppWorld) {
  await expect(this.page.locator('#decks')).toBeVisible();
  await expect(this.page.locator('#allTopics')).toBeVisible();
  await expect(this.page.locator('#allTopics .deck-name')).toHaveText('All topics');

  const durations = this.page.locator('.durations');
  await expect(durations).toBeVisible();
  for (const label of DURATION_LABELS) {
    await expect(durations.getByRole('button', { name: label, exact: true })).toBeVisible();
  }
});

Then('I see the extra practice button', async function (this: AppWorld) {
  const extra = this.page.locator('#extraPractice');
  await expect(extra).toBeVisible();
  await expect(extra).toHaveText('Extra practice');
  await expect(extra).toBeEnabled();
});

Then('the Speaking practice screen is shown', async function (this: AppWorld) {
  await waitForPracticeScreen(this.page, 'speaking');
  await expect(this.page.locator('main[appPractice]')).toBeVisible();
  await expect(this.page.locator('#play')).toBeVisible();
  await expect(this.page.locator('#finish')).toBeVisible();
});

Then('the Dictation practice screen is shown', async function (this: AppWorld) {
  await waitForPracticeScreen(this.page, 'dictation');
  await expect(this.page.locator('main[appDictation]')).toBeVisible();
  await expect(this.page.locator('#dictInput')).toBeVisible();
  await expect(this.page.locator('#dictCheck')).toBeVisible();
});
