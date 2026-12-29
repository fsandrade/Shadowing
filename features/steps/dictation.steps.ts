import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { startDictationWithCustomText } from '../support/helpers/app.js';
import type { AppWorld } from '../support/world.js';

// Reuses `Given the app is open` from features/steps/smoke.steps.ts (single shared definition).

When('I start a Dictation session with custom text {string}', async function (this: AppWorld, text: string) {
  await startDictationWithCustomText(this.page, text);
});

When('I type {string} as the dictation answer', async function (this: AppWorld, text: string) {
  const input = this.page.locator('#dictInput');
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
});

When('I check the dictation answer', async function (this: AppWorld) {
  await this.page.locator('#dictCheck').click();
});

Then('I see dictation feedback {string}', async function (this: AppWorld, expected: string) {
  const verdict = this.page.locator('.dict-verdict');
  await expect(verdict).toBeVisible();
  await expect(verdict).toHaveText(expected);
  const isCorrect = expected === 'Correct';
  await expect(verdict).toHaveClass(/correct/);
  if (!isCorrect) {
    await expect(verdict).toHaveClass(/incorrect/);
  }
});

When('I show the full dictation answer', async function (this: AppWorld) {
  const showAnswer = this.page.locator('#dictShowAnswer');
  await expect(showAnswer).toBeVisible();
  await showAnswer.click();
});

Then('no masked words remain after showing the answer', async function (this: AppWorld) {
  await expect(this.page.locator('.dict-verdict')).toBeVisible();
  await expect(this.page.locator('#dictShowAnswer')).toHaveCount(0);
  await expect(this.page.locator('.dict-masked')).toHaveCount(0);
});

When('I skip the dictation sentence', async function (this: AppWorld) {
  await this.page.locator('#dictSkip').click();
});

Then('the dictation position shows sentence {int} of {int}', async function (this: AppWorld, current: number, total: number) {
  await expect(this.page.locator('#dictationCount')).toHaveText(`${current} / ${total}`);
});
