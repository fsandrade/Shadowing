import { setWorldConstructor, World, type IWorldOptions } from '@cucumber/cucumber';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';

export interface AppWorld extends World {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  baseURL: string;
}

export class CustomWorld extends World implements AppWorld {
  browser!: Browser;
  context!: BrowserContext;
  page!: Page;
  baseURL: string;

  constructor(options: IWorldOptions) {
    super(options);
    this.baseURL = process.env['BASE_URL'] ?? 'http://localhost:4200';
  }
}

setWorldConstructor(CustomWorld);
