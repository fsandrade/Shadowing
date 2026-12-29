import { type Page } from '@playwright/test';

/**
 * Seeds localStorage before the app boots via an init script. Because each
 * scenario gets a fresh browser context (isolated storage), seeds only affect
 * the current scenario. Call before navigating (e.g. before gotoApp).
 */
export async function seedLocalStorage(
  page: Page,
  entries: Record<string, string>,
): Promise<void> {
  await page.addInitScript(
    `(function (values) {
      try {
        for (var key in values) {
          if (Object.prototype.hasOwnProperty.call(values, key)) {
            localStorage.setItem(key, values[key]);
          }
        }
      } catch (e) {
        // Ignore opaque-origin documents (such as about:blank) without storage.
      }
    })(${JSON.stringify(entries)});`,
  );
}
