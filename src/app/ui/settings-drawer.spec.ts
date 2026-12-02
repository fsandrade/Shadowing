import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SRS_CONFIG } from '../core/srs/types';
import { SENTENCE_IDS } from '../data/progress-service';
import { RANDOM } from '../platform/rng';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { SettingsStore } from '../state/settings-store';
import { NO_SHUFFLE, signedOutBackend, storedSettings, TEST_CATALOG } from '../testing/catalog';
import { SettingsDrawer } from './settings-drawer';

@Component({
  imports: [SettingsDrawer],
  template: `<div appSettingsDrawer [open]="true"></div>`,
})
class Host {}

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...signedOutBackend(),
      { provide: SafeStorage, useValue: storedSettings() as unknown as SafeStorage },
      { provide: CATALOG, useValue: TEST_CATALOG },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      { provide: SENTENCE_IDS, useValue: new Map<string, string>() },
    ],
  });

  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.settings-drawer')!;

  return {
    fixture,
    root,
    settings: TestBed.inject(SettingsStore),
    draw: () => fixture.detectChanges(),
    reset: () => root.querySelector<HTMLButtonElement>('#resetPacing')!,
  };
}

describe('SettingsDrawer playback reset', () => {
  it('is disabled while speed and gap are already at their defaults', () => {
    const { reset } = render();
    expect(reset().disabled).toBe(true);
  });

  it('returns speed and gap to 1', () => {
    const { settings, reset, draw } = render();
    settings.setRate(0.8);
    settings.setSlack(2);
    draw();

    expect(reset().disabled).toBe(false);
    reset().click();
    draw();

    expect(settings.rate()).toBe(1);
    expect(settings.slack()).toBe(1);
    expect(reset().disabled).toBe(true);
  });

  it('no longer offers a profile level picker', () => {
    const { root } = render();
    expect(root.querySelector('#profileLevels')).toBeNull();
  });
});

interface SrsField {
  readonly id: string;
  readonly label: string;
  readonly read: () => number;
  readonly write: (value: number) => void;
  readonly changed: number;
}

function srsFields(settings: SettingsStore): readonly SrsField[] {
  return [
    { id: 'srsDailyNewLimit', label: 'Daily new sentences per topic', read: () => settings.dailyNewLimit(), write: (v) => settings.setDailyNewLimit(v), changed: 3 },
    { id: 'srsWorkloadThreshold', label: 'Review workload threshold', read: () => settings.workloadThreshold(), write: (v) => settings.setWorkloadThreshold(v), changed: 25 },
    { id: 'srsInitialLearningMinutes', label: 'Initial learning step (minutes)', read: () => settings.initialLearningMinutes(), write: (v) => settings.setInitialLearningMinutes(v), changed: 7 },
    { id: 'srsSecondLearningIntervalDays', label: 'Second learning step (days)', read: () => settings.secondLearningIntervalDays(), write: (v) => settings.setSecondLearningIntervalDays(v), changed: 2 },
    { id: 'srsRelearningMinutes', label: 'Relearning step (minutes)', read: () => settings.relearningMinutes(), write: (v) => settings.setRelearningMinutes(v), changed: 6 },
    { id: 'srsHardStepMultiplier', label: 'Hard step multiplier', read: () => settings.hardStepMultiplier(), write: (v) => settings.setHardStepMultiplier(v), changed: 1.7 },
    { id: 'srsHardReviewMultiplier', label: 'Hard review multiplier', read: () => settings.hardReviewMultiplier(), write: (v) => settings.setHardReviewMultiplier(v), changed: 1.3 },
    { id: 'srsGoodMultiplier', label: 'Good multiplier', read: () => settings.goodMultiplier(), write: (v) => settings.setGoodMultiplier(v), changed: 2.5 },
    { id: 'srsEasyMultiplier', label: 'Easy multiplier', read: () => settings.easyMultiplier(), write: (v) => settings.setEasyMultiplier(v), changed: 3.5 },
    { id: 'srsRelearningReduction', label: 'Relearning interval reduction', read: () => settings.relearningReduction(), write: (v) => settings.setRelearningReduction(v), changed: 0.5 },
    { id: 'srsMinIntervalDays', label: 'Minimum review interval (days)', read: () => settings.minIntervalDays(), write: (v) => settings.setMinIntervalDays(v), changed: 2 },
    { id: 'srsMaxIntervalDays', label: 'Maximum review interval (days)', read: () => settings.maxIntervalDays(), write: (v) => settings.setMaxIntervalDays(v), changed: 400 },
  ];
}

function srsInput(root: HTMLElement, id: string): HTMLInputElement {
  const el = root.querySelector<HTMLInputElement>(`#${id}`);
  expect(el, `missing SRS input ${id}`).not.toBeNull();
  return el!;
}

function enter(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SettingsDrawer SRS settings', () => {
  it('offers a labelled number input per field showing the current value', () => {
    const { root, settings } = render();
    for (const field of srsFields(settings)) {
      const el = srsInput(root, field.id);
      expect(el.type, field.id).toBe('number');
      expect(el.labels?.[0]?.textContent, field.id).toContain(field.label);
      expect(el.value, field.id).toBe(String(field.read()));
    }
  });

  it('sends each input change through its SettingsStore setter', () => {
    const { root, settings } = render();
    for (const field of srsFields(settings)) {
      enter(srsInput(root, field.id), String(field.changed));
      expect(field.read(), field.id).toBe(field.changed);
    }
  });

  it('lets the setter reject an invalid input instead of storing it', () => {
    const { root, settings } = render();
    enter(srsInput(root, 'srsDailyNewLimit'), '-1');
    expect(settings.dailyNewLimit()).toBe(DEFAULT_SRS_CONFIG.dailyNewLimit);
  });

  it('resets every SRS setting to its default', () => {
    const { root, settings, draw } = render();
    for (const field of srsFields(settings)) {
      field.write(field.changed);
    }
    draw();

    const reset = root.querySelector<HTMLButtonElement>('#resetSrs');
    expect(reset).not.toBeNull();
    expect(reset!.textContent).toContain('Reset to SRS defaults');
    reset!.click();
    draw();

    expect(settings.srsConfig()).toEqual(DEFAULT_SRS_CONFIG);
    for (const field of srsFields(settings)) {
      expect(srsInput(root, field.id).value, field.id).toBe(String(field.read()));
    }
  });
});
