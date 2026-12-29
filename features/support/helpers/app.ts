import { expect, type Page } from '@playwright/test';

export type PracticeKind = 'speaking' | 'dictation' | 'reading';
export type PracticeSource = 'catalog' | 'custom';

export interface StartActivityOptions {
  kind: PracticeKind;
  source?: PracticeSource;
  topic?: string | null;
  duration?: string | number;
  customText?: string;
}

export async function gotoApp(page: Page, baseURL: string): Promise<void> {
  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await expect(page.locator('#activities')).toBeVisible();
}

export async function openChooserForKind(page: Page, kind: PracticeKind): Promise<void> {
  if (kind === 'reading') {
    await page.locator('[data-kind-id="reading"]').click();
    await expect(page.locator('main.reading #readingText')).toBeVisible();
    return;
  }
  await page.locator(`[data-kind-id="${kind}"]`).click();
  await expect(page.locator('#startActivity')).toBeVisible();
}

export async function chooseSource(page: Page, source: PracticeSource): Promise<void> {
  await page.locator(source === 'catalog' ? '#srcCatalog' : '#srcCustom').click();
}

export async function chooseTopic(page: Page, topic: string | null): Promise<void> {
  await page.locator(topic === null ? '#allTopics' : `[data-deck-id="${topic}"]`).click();
}

export async function chooseDuration(page: Page, duration: string | number): Promise<void> {
  const label = String(duration);
  const byDataMin = page.locator(`.durations [data-min="${label}"]`);
  if (await byDataMin.count()) {
    await byDataMin.first().click();
    return;
  }
  const normalized = label === '0' || /unlimited/i.test(label) ? 'Unlimited' : /^\d+$/.test(label) ? `${label} min` : label;
  await page.locator('.durations button', { hasText: normalized }).first().click();
}

export async function saveCustomText(page: Page, text: string): Promise<void> {
  await page.locator('#customText').fill(text);
  await page.locator('#customSave').click();
}

export async function startPractice(page: Page): Promise<void> {
  await expect(page.locator('#startActivity')).toBeEnabled();
  await page.locator('#startActivity').click();
}

export async function waitForPracticeScreen(page: Page, kind: Exclude<PracticeKind, 'reading'>): Promise<void> {
  await expect(page.locator('#startActivity')).toHaveCount(0);
  if (kind === 'dictation') {
    await expect(page.locator('#dictInput')).toBeVisible();
  } else {
    await expect(page.locator('.lines p').first()).toBeVisible();
  }
}

export async function startActivity(page: Page, options: StartActivityOptions): Promise<void> {
  const { kind, source = 'catalog', topic = null, duration = 15, customText } = options;

  await openChooserForKind(page, kind);
  if (kind === 'reading') {
    if (customText !== undefined) {
      await page.locator('#readingText').fill(customText);
      await expect(page.locator('#readingStart')).toBeEnabled();
      await page.locator('#readingStart').click();
      await expect(page.locator('#readingStop')).toBeVisible();
    }
    return;
  }

  await chooseSource(page, source);

  if (source === 'catalog') {
    await chooseTopic(page, topic);
  } else {
    if (!customText) {
      throw new Error('startActivity: customText is required when source is "custom"');
    }
    await saveCustomText(page, customText);
  }

  await chooseDuration(page, duration);
  await startPractice(page);
  await waitForPracticeScreen(page, kind);
}

export async function startSpeakingWithCustomText(
  page: Page,
  text: string,
  duration: string | number = 15,
): Promise<void> {
  await startActivity(page, { kind: 'speaking', source: 'custom', customText: text, duration });
}

export async function startDictationWithCustomText(
  page: Page,
  text: string,
  duration: string | number = 15,
): Promise<void> {
  await startActivity(page, { kind: 'dictation', source: 'custom', customText: text, duration });
}
