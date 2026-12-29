import { After, Before } from '@cucumber/cucumber';
import { chromium } from '@playwright/test';
import type { AppWorld } from './world.js';
import { installFakeAudio } from './helpers/fake-audio.js';
import { installFakeSpeech } from './helpers/fake-speech.js';

// A fresh browser context per scenario isolates localStorage and sessionStorage.
Before(async function (this: AppWorld) {
  this.browser = await chromium.launch({ headless: true });
  this.context = await this.browser.newContext();
  this.page = await this.context.newPage();

  await installFakeAudio(this.page);
  await installFakeSpeech(this.page);
});

After(async function (this: AppWorld) {
  const errors: unknown[] = [];

  const steps: Array<[string, (() => Promise<void>) | undefined]> = [
    ['page', this.page ? () => this.page.close() : undefined],
    ['context', this.context ? () => this.context.close() : undefined],
    ['browser', this.browser ? () => this.browser.close() : undefined],
  ];

  for (const [name, close] of steps) {
    if (!close) continue;
    try {
      await close();
    } catch (err) {
      errors.push(new Error(`Failed to close ${name}: ${String(err)}`));
    }
  }

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(errors, 'Failed to clean up Playwright resources after scenario');
  }
});
