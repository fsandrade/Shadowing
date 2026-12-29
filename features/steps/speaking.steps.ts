import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import { startSpeakingWithCustomText } from '../support/helpers/app.js';
import type { AppWorld } from '../support/world.js';

Given('fake speech will transcribe {string}', async function (this: AppWorld, text: string) {
  await this.page.evaluate((t: string) => {
    (window as unknown as { __setFakeTranscript?: (text: string) => void }).__setFakeTranscript?.(t);
  }, text);
});

When('I start a Speaking session with custom text {string}', async function (this: AppWorld, text: string) {
  await startSpeakingWithCustomText(this.page, text);
});

When('I play the current sentence', async function (this: AppWorld) {
  await this.page.locator('#play').click();
});

Then('I see a speaking score for the current sentence', async function (this: AppWorld) {
  const scored = this.page.locator('div[appValidateBox].scored');
  await expect(scored.first()).toBeVisible();
  await expect(this.page.locator('.validate-box.scored .stars')).toHaveText(/★/);
});

When('I finish the session', async function (this: AppWorld) {
  await this.page.locator('#finish').click();
});

Then('I see the session summary', async function (this: AppWorld) {
  await expect(this.page.locator('main[appSessionSummary]')).toBeVisible();
  await expect(this.page.locator('h2.summary-title')).toBeVisible();
});

Then('the summary shows practice kind {string}', async function (this: AppWorld, kind: string) {
  await expect(this.page.locator('h2.summary-title')).toContainText(kind);
});
