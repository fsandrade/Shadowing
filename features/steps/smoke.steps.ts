import { Given, Then } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import type { AppWorld } from '../support/world.js';

Given('the app is open', async function (this: AppWorld) {
  await this.page.goto(this.baseURL, { waitUntil: 'networkidle' });
});

Then('I see the practice setup heading {string}', async function (this: AppWorld, text: string) {
  await expect(this.page.getByRole('heading', { name: text })).toBeVisible();
});
