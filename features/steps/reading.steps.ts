import { Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { openChooserForKind } from '../support/helpers/app.js';
import type { AppWorld } from '../support/world.js';

// Reuses `Given the app is open` (smoke.steps.ts:5) and
// `Given fake speech will transcribe {string}` (speaking.steps.ts) — no
// duplicate step definitions.

When('I open Reading practice', async function (this: AppWorld) {
  await openChooserForKind(this.page, 'reading');
});

When('I paste reading text {string}', async function (this: AppWorld, text: string) {
  const input = this.page.locator('#readingText');
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
});

When('I start reading aloud', async function (this: AppWorld) {
  await this.page.locator('#readingStart').click();
  await expect(this.page.locator('#readingStop')).toBeVisible();
});

When('I stop reading aloud', async function (this: AppWorld) {
  // Let at least one recognition cycle process the fake transcript before
  // stopping, so finalise produces a reviewing result rather than an empty
  // no-speech state (reading-store.ts:89-104, 143-161, 220-240).
  await this.page.waitForTimeout(400);
  await this.page.locator('#readingStop').click();
});

Then('I see reading results', async function (this: AppWorld) {
  await expect(this.page.locator('.reading-summary')).toBeVisible();
});
