import { After, Before } from '@cucumber/cucumber';
import { chromium } from '@playwright/test';
import type { AppWorld } from './world.js';

Before(async function (this: AppWorld) {
  this.browser = await chromium.launch({ headless: true });
  this.context = await this.browser.newContext();
  this.page = await this.context.newPage();
});

After(async function (this: AppWorld) {
  await this.page?.close();
  await this.context?.close();
  await this.browser?.close();
});
