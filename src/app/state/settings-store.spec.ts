import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SRS_CONFIG } from '../core/srs/types';
import { SafeStorage } from '../platform/storage';
import { SETTINGS_KEY, SettingsStore } from './settings-store';

const SRS_STORED_DEFAULTS = {
  srsDailyNewLimit: DEFAULT_SRS_CONFIG.dailyNewLimit,
  srsWorkloadThreshold: DEFAULT_SRS_CONFIG.workloadThreshold,
  srsInitialLearningMinutes: DEFAULT_SRS_CONFIG.initialLearningMinutes,
  srsSecondLearningIntervalDays: DEFAULT_SRS_CONFIG.secondLearningIntervalDays,
  srsRelearningMinutes: DEFAULT_SRS_CONFIG.relearningMinutes,
  srsHardStepMultiplier: DEFAULT_SRS_CONFIG.hardStepMultiplier,
  srsHardReviewMultiplier: DEFAULT_SRS_CONFIG.hardReviewMultiplier,
  srsGoodMultiplier: DEFAULT_SRS_CONFIG.goodMultiplier,
  srsEasyMultiplier: DEFAULT_SRS_CONFIG.easyMultiplier,
  srsRelearningReduction: DEFAULT_SRS_CONFIG.relearningReduction,
  srsMinIntervalDays: DEFAULT_SRS_CONFIG.minIntervalDays,
  srsMaxIntervalDays: DEFAULT_SRS_CONFIG.maxIntervalDays,
};

function setup(stored: Record<string, unknown> | null = null) {
  const saved = { ...(stored ?? {}) };
  const write = vi.fn((_key: string, value: Record<string, unknown>) => {
    Object.assign(saved, value);
    return true;
  });
  const storage = { read: (_key: string) => saved, write };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: SafeStorage, useValue: storage as unknown as SafeStorage }],
  });
  return { store: TestBed.inject(SettingsStore), storage, write };
}

function overrideAllSrs(store: SettingsStore): void {
  store.setDailyNewLimit(3);
  store.setWorkloadThreshold(30);
  store.setInitialLearningMinutes(12);
  store.setSecondLearningIntervalDays(2);
  store.setRelearningMinutes(5);
  store.setHardStepMultiplier(1.7);
  store.setHardReviewMultiplier(1.3);
  store.setGoodMultiplier(2.2);
  store.setEasyMultiplier(3.3);
  store.setRelearningReduction(0.4);
  store.setMinIntervalDays(2);
  store.setMaxIntervalDays(400);
}

describe('SettingsStore defaults', () => {
  it('falls back to the vanilla defaults with nothing stored', () => {
    const { store } = setup(null);
    expect(store.topicId()).toBeNull();
    expect(store.source()).toBe('catalog');
    expect(store.rate()).toBe(1);
    expect(store.slack()).toBe(1);
    expect(store.voiceName()).toBe('');
    expect(store.sttEnabled()).toBe(false);
    expect(store.blur()).toBe(false);
    expect(store.repeatUntilFive()).toBe(false);
  });

  it('keeps a stored zero, because zero is the unlimited session', () => {
    expect(setup({ durationMin: 0 }).store.durationMin()).toBe(0);
  });

  it('defaults to a ten-minute session when nothing is stored', () => {
    expect(setup(null).store.durationMin()).toBe(10);
  });

  it('restores stored values', () => {
    const { store } = setup({
      topicId: 'meetings', rate: 1.4, slack: 2, voiceName: 'David',
      durationMin: 10, stt: true, blur: true, repeat: true,
    });
    expect(store.topicId()).toBe('meetings');
    expect(store.rate()).toBe(1.4);
    expect(store.slack()).toBe(2);
    expect(store.voiceName()).toBe('David');
    expect(store.durationMin()).toBe(10);
    expect(store.sttEnabled()).toBe(true);
    expect(store.blur()).toBe(true);
    expect(store.repeatUntilFive()).toBe(true);
  });

  it('treats blur and repeat as strictly true, not truthy', () => {
    const { store } = setup({ blur: 1, repeat: 'yes' });
    expect(store.blur()).toBe(false);
    expect(store.repeatUntilFive()).toBe(false);
  });

  it('coerces a zero or unparseable rate to 1, matching Number(x) || 1', () => {
    expect(setup({ rate: 0 }).store.rate()).toBe(1);
    expect(setup({ rate: 'nope' }).store.rate()).toBe(1);
    expect(setup({ slack: 0 }).store.slack()).toBe(1);
  });

  it('treats stt as strictly true, not truthy', () => {
    expect(setup({ stt: 1 }).store.sttEnabled()).toBe(false);
  });

  it('coerces an unparseable or negative duration to ten minutes', () => {
    expect(setup({ durationMin: 'nope' }).store.durationMin()).toBe(10);
    expect(setup({ durationMin: -5 }).store.durationMin()).toBe(10);
  });
});

describe('SettingsStore persistence', () => {
  it('writes the legacy JSON shape, using the `stt` key', () => {
    const { store, write } = setup(null);
    store.setTopicId('travel');
    store.setRate(1.6);
    store.setSttEnabled(true);
    TestBed.tick();

    const [key, payload] = write.mock.lastCall as [string, Record<string, unknown>];
    expect(key).toBe(SETTINGS_KEY);
    expect(payload).toEqual({
      topicId: 'travel', source: 'catalog', rate: 1.6, slack: 1, voiceName: '',
      durationMin: 10, stt: true, typing: false, blur: false, repeat: false,
      ...SRS_STORED_DEFAULTS, srsPerTopicNewLimit: true,
    });
  });

  it('persists the blur and repeat study options', () => {
    const { store, write } = setup(null);
    store.setBlur(true);
    store.setRepeatUntilFive(true);
    TestBed.tick();

    const [, payload] = write.mock.lastCall as [string, Record<string, unknown>];
    expect(payload).toMatchObject({ blur: true, repeat: true });
  });

  it('persists typingMode (dictation) as a request-scoped flag', () => {
    const { store, write } = setup(null);
    store.setTypingMode(true);
    store.setTypingMode(false);
    TestBed.tick();

    const [, payload] = write.mock.lastCall as [string, Record<string, unknown>];
    expect(payload).toMatchObject({ typing: false });
  });

  it('exposes the storage key the vanilla app used', () => {
    expect(SETTINGS_KEY).toBe('shadowing.settings');
  });
});

describe('SettingsStore SRS configuration', () => {
  it('defaults SRS settings and persists overrides', () => {
    const { store, storage } = setup(null);

    expect(store.srsConfig()).toEqual(DEFAULT_SRS_CONFIG);
    store.setDailyNewLimit(3);
    store.setWorkloadThreshold(30);
    TestBed.tick();

    expect(store.srsConfig()).toMatchObject({ dailyNewLimit: 3, workloadThreshold: 30 });
    expect(storage.read(SETTINGS_KEY)).toMatchObject({
      srsDailyNewLimit: 3, srsWorkloadThreshold: 30,
    });
  });

  it('writes every SRS setter under an srs-prefixed key', () => {
    const { store, write } = setup(null);
    overrideAllSrs(store);
    TestBed.tick();

    expect(store.srsConfig()).toEqual({
      ...DEFAULT_SRS_CONFIG,
      dailyNewLimit: 3, workloadThreshold: 30, initialLearningMinutes: 12,
      secondLearningIntervalDays: 2, relearningMinutes: 5, hardStepMultiplier: 1.7,
      hardReviewMultiplier: 1.3, goodMultiplier: 2.2, easyMultiplier: 3.3,
      relearningReduction: 0.4, minIntervalDays: 2, maxIntervalDays: 400,
    });
    const [, payload] = write.mock.lastCall as [string, Record<string, unknown>];
    expect(payload).toMatchObject({
      srsDailyNewLimit: 3, srsWorkloadThreshold: 30, srsInitialLearningMinutes: 12,
      srsSecondLearningIntervalDays: 2, srsRelearningMinutes: 5,
      srsHardStepMultiplier: 1.7, srsHardReviewMultiplier: 1.3, srsGoodMultiplier: 2.2,
      srsEasyMultiplier: 3.3, srsRelearningReduction: 0.4,
      srsMinIntervalDays: 2, srsMaxIntervalDays: 400,
    });
  });

  it('restores srs-prefixed values from storage', () => {
    const { store } = setup({ srsDailyNewLimit: 7, srsGoodMultiplier: 2.5 });

    expect(store.dailyNewLimit()).toBe(7);
    expect(store.goodMultiplier()).toBe(2.5);
    expect(store.srsConfig()).toMatchObject({ dailyNewLimit: 7, goodMultiplier: 2.5 });
  });

  it('falls back to defaults for invalid stored SRS values', () => {
    const { store } = setup({
      srsDailyNewLimit: -1,
      srsWorkloadThreshold: Number.NaN,
      srsInitialLearningMinutes: 'nope',
      srsSecondLearningIntervalDays: -2,
      srsRelearningMinutes: Number.POSITIVE_INFINITY,
      srsHardStepMultiplier: null,
      srsHardReviewMultiplier: -0.5,
      srsGoodMultiplier: '2',
      srsEasyMultiplier: Number.NaN,
      srsRelearningReduction: -1,
      srsMinIntervalDays: -1,
      srsMaxIntervalDays: '365',
    });

    expect(store.srsConfig()).toEqual(DEFAULT_SRS_CONFIG);
  });

  it('keeps a stored zero SRS value', () => {
    expect(setup({ srsDailyNewLimit: 0 }).store.dailyNewLimit()).toBe(0);
  });

  it('migrates the old default new limit to 20 once', () => {
    const { store } = setup({ srsDailyNewLimit: 5 });
    expect(store.dailyNewLimit()).toBe(20);
    expect(store.srsConfig().dailyNewLimit).toBe(20);
  });

  it('persists the migration marker so a reload keeps the new default', () => {
    const { storage } = setup({ srsDailyNewLimit: 5 });
    TestBed.tick();

    const written = storage.read(SETTINGS_KEY) as Record<string, unknown>;
    expect(written).toMatchObject({ srsDailyNewLimit: 20, srsPerTopicNewLimit: true });
    expect(setup(written).store.dailyNewLimit()).toBe(20);
  });

  it('keeps custom new limits during and after migration', () => {
    expect(setup({ srsDailyNewLimit: 7 }).store.dailyNewLimit()).toBe(7);
    expect(setup({ srsDailyNewLimit: 0 }).store.dailyNewLimit()).toBe(0);
    expect(setup({ srsDailyNewLimit: 5, srsPerTopicNewLimit: true }).store.dailyNewLimit()).toBe(5);
  });

  it('ignores invalid setter values instead of persisting them', () => {
    const { store, write } = setup(null);
    store.setDailyNewLimit(Number.NaN);
    store.setGoodMultiplier(-2);
    TestBed.tick();

    expect(store.dailyNewLimit()).toBe(DEFAULT_SRS_CONFIG.dailyNewLimit);
    expect(store.goodMultiplier()).toBe(DEFAULT_SRS_CONFIG.goodMultiplier);
    expect(store.srsConfig()).toEqual(DEFAULT_SRS_CONFIG);
    const [, payload] = write.mock.lastCall as [string, Record<string, unknown>];
    expect(payload).toMatchObject({
      srsDailyNewLimit: DEFAULT_SRS_CONFIG.dailyNewLimit,
      srsGoodMultiplier: DEFAULT_SRS_CONFIG.goodMultiplier,
    });
  });

  it('resets every SRS setting to its default', () => {
    const { store, write } = setup(null);
    overrideAllSrs(store);

    store.resetSrsDefaults();
    TestBed.tick();

    expect(store.srsConfig()).toEqual(DEFAULT_SRS_CONFIG);
    const [, payload] = write.mock.lastCall as [string, Record<string, unknown>];
    expect(payload).toMatchObject(SRS_STORED_DEFAULTS);
  });
});
