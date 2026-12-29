import { Given, Then, When } from '@cucumber/cucumber';
import { expect } from '@playwright/test';
import {
  chooseSource,
  gotoApp,
  openChooserForKind,
  saveCustomText,
} from '../support/helpers/app.js';
import type { AppWorld } from '../support/world.js';

Given('I have saved custom text {string}', async function (this: AppWorld, text: string) {
  await gotoApp(this.page, this.baseURL);
  await openChooserForKind(this.page, 'speaking');
  await chooseSource(this.page, 'custom');
  await saveCustomText(this.page, text);
  await expect(this.page.locator('.custom-summary')).toBeVisible();
});

When('I enter custom text {string}', async function (this: AppWorld, text: string) {
  const input = this.page.locator('#customText');
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
});

When('I save the custom text', async function (this: AppWorld) {
  const saveButton = this.page.locator('#customSave');
  await expect(saveButton).toBeEnabled();
  await saveButton.click();
  await expect(this.page.locator('.custom-summary')).toBeVisible();
});

When('I edit the custom text', async function (this: AppWorld) {
  const editButton = this.page.locator('#customEdit');
  await expect(editButton).toBeVisible();
  await editButton.click();
});

When('I cancel editing the custom text', async function (this: AppWorld) {
  const cancelButton = this.page.locator('#customCancel');
  await expect(cancelButton).toBeVisible();
  await cancelButton.click();
});

When('I clear the custom text', async function (this: AppWorld) {
  const clearButton = this.page.locator('#customClear');
  await expect(clearButton).toBeVisible();
  await clearButton.click();
});

Then('I see {string} in the custom text summary', async function (this: AppWorld, text: string) {
  const summary = this.page.locator('.custom-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(text);
});

Then('the custom text editor is shown', async function (this: AppWorld) {
  await expect(this.page.locator('#customText')).toBeVisible();
});

Then('the custom text editor is hidden', async function (this: AppWorld) {
  await expect(this.page.locator('#customText')).toHaveCount(0);
});

Then('the custom text editor is empty', async function (this: AppWorld) {
  await expect(this.page.locator('#customText')).toHaveValue('');
});

Then('I do not see the custom text summary', async function (this: AppWorld) {
  await expect(this.page.locator('.custom-summary')).toHaveCount(0);
});
