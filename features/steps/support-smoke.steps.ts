import { Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { AppWorld } from '../support/world.js';

Then('fake speech hooks are installed', async function (this: AppWorld) {
  const installed = await this.page.evaluate(() => {
    const w = window as any;
    return typeof w.SpeechRecognition === 'function'
      && typeof w.__setFakeTranscript === 'function'
      && typeof w.__emitFakeRecognition === 'function';
  });
  expect(installed).toBe(true);
});

Then('fake audio hooks are installed', async function (this: AppWorld) {
  const installed = await this.page.evaluate(() => {
    const w = window as any;
    return Array.isArray(w.__spokenTexts)
      && typeof w.speechSynthesis?.speak === 'function';
  });
  expect(installed).toBe(true);
});
