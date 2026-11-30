import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppStartup } from './app-startup';
import { AttemptCoordinator } from './data/attempt-coordinator';
import { ProgressService, SENTENCE_IDS } from './data/progress-service';
import { MicrophoneService } from './platform/microphone';
import { Speaker } from './platform/speaker';
import { SafeStorage } from './platform/storage';
import { PlaybackService, type RepeatPolicy, type ValidationHook } from './playback/playback-service';
import { CATALOG } from './state/catalog-token';
import { PracticeStore } from './state/practice-store';
import { SettingsStore } from './state/settings-store';
import { ValidationService } from './validation/validation-service';
import { NO_SHUFFLE, TEST_CATALOG } from './testing/catalog';
import { RANDOM } from './platform/rng';

const DATA = TEST_CATALOG;

beforeEach(() => {
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith('shadowing.'))) {
    localStorage.removeItem(key);
  }
});

function setup(beforeRun?: (playback: PlaybackService) => void) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: CATALOG, useValue: DATA },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      { provide: SENTENCE_IDS, useValue: new Map<string, string>() },
      {
        provide: SafeStorage,
        useValue: {
          read: () => null,
          write: () => {},
        } as unknown as SafeStorage,
      },
      {
        provide: Speaker,
        useValue: {
          supported: true,
          voices: () => [{ name: 'David', lang: 'en-US' }] as SpeechSynthesisVoice[],
          onVoicesChanged: () => {},
          speak: () => Promise.resolve(),
          cancel: () => {},
          keepAlive: () => {},
        } as unknown as Speaker,
      },
      {
        provide: MicrophoneService,
        useValue: {
          denied: () => false,
          ensure: () => Promise.resolve({}),
          markDenied() {},
          release() {},
        } as unknown as MicrophoneService,
      },
    ],
  });
  const startup = TestBed.inject(AppStartup);
  beforeRun?.(TestBed.inject(PlaybackService));
  TestBed.runInInjectionContext(() => startup.run());
  return {
    practice: TestBed.inject(PracticeStore),
    settings: TestBed.inject(SettingsStore),
    progress: TestBed.inject(ProgressService),
    validation: TestBed.inject(ValidationService),
    playback: TestBed.inject(PlaybackService),
  };
}

describe('AppStartup', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does not end a session behind the flow store\'s back when the duration changes', async () => {
    const { settings, progress } = setup();
    const ended = vi.spyOn(progress, 'endSession');

    settings.setDurationMin(15);
    TestBed.tick();
    await Promise.resolve();

    expect(ended).not.toHaveBeenCalled();
  });

  it('flushes a pending attempt before ending the session on pagehide', () => {
    const { progress } = setup();
    const coordinator = TestBed.inject(AttemptCoordinator);
    progress.startSession('speaking', 'a', 5);
    const record = vi.spyOn(progress, 'record');
    const ended = vi.spyOn(progress, 'endSession');
    const candidate = {
      baseText: 'a1',
      transcript: 'a1',
      stars: 4,
      status: 'scored' as const,
      attemptId: 'pending-1',
      mode: 'speech' as const,
      correct: null,
    };

    coordinator.recordCandidate(0, 'a1', candidate);

    window.dispatchEvent(new Event('pagehide'));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({ ...candidate, line: 'a1', extra: false });
    expect(record.mock.invocationCallOrder[0]).toBeLessThan(ended.mock.invocationCallOrder[0]);
    expect(ended).toHaveBeenCalledTimes(1);
  });
});

describe('AppStartup repeat policy', () => {
  function capturePolicy() {
    let policy: RepeatPolicy | null = null;
    const deps = setup((playback) => {
      vi.spyOn(playback, 'setRepeatPolicy').mockImplementation((fn) => {
        policy = fn;
      });
    });
    return { ...deps, policy: () => policy };
  }

  it('does not repeat while scoring or Repeat is off', () => {
    const { policy, settings } = capturePolicy();
    expect(policy()).not.toBeNull();

    expect(policy()!(0, 0)).toBe(false);

    settings.setSttEnabled(true);
    expect(policy()!(0, 0)).toBe(false);

    settings.setRepeatUntilFive(true);
    expect(policy()!(0, 0)).toBe(true);
  });

  it('stops after five extra attempts', () => {
    const { policy, settings } = capturePolicy();
    settings.setSttEnabled(true);
    settings.setRepeatUntilFive(true);

    expect(policy()!(0, 4)).toBe(true);
    expect(policy()!(0, 5)).toBe(false);
  });

  it('repeats below five stars and stops at five', () => {
    const { policy, settings, validation } = capturePolicy();
    settings.setSttEnabled(true);
    settings.setRepeatUntilFive(true);

    validation.results.set(new Map([
      [0, { transcript: 'x', stars: 4, status: 'scored' }],
    ]));
    expect(policy()!(0, 0)).toBe(true);

    validation.results.set(new Map([
      [0, { transcript: 'x', stars: 5, status: 'scored' }],
    ]));
    expect(policy()!(0, 0)).toBe(false);

    validation.results.set(new Map([
      [0, { transcript: 'no speech', stars: null, status: 'failed' }],
    ]));
    expect(policy()!(0, 0)).toBe(true);
  });
});

describe('AppStartup speaking attempt source', () => {
  function captureHook() {
    let hook: ValidationHook | null = null;
    const deps = setup((playback) => {
      vi.spyOn(playback, 'setValidationHook').mockImplementation((fn) => { hook = fn; });
    });
    return { ...deps, hook: () => hook };
  }

  it('records a scored result through the coordinator', async () => {
    const { hook, practice, settings, validation } = captureHook();
    settings.setSttEnabled(true);
    practice.selectTopic('a');
    vi.spyOn(validation, 'begin').mockImplementation((lineIndex) => {
      validation.results.set(new Map([[lineIndex, {
        transcript: 'a1', stars: 4, status: 'scored',
      }]]));
      return Promise.resolve();
    });
    vi.spyOn(validation, 'dispose').mockImplementation(() => {});
    const coordinator = TestBed.inject(AttemptCoordinator);
    const record = vi.spyOn(coordinator, 'recordCandidate');

    await hook()!(0, 'a1');

    expect(record).toHaveBeenCalledWith(0, 'a1', expect.objectContaining({
      mode: 'speech',
      correct: null,
      status: 'scored',
      stars: 4,
      attemptId: expect.any(String),
    }));
  });

  it('does not create a candidate when STT is off', () => {
    const { hook, settings } = captureHook();
    settings.setSttEnabled(false);
    const coordinator = TestBed.inject(AttemptCoordinator);
    const record = vi.spyOn(coordinator, 'recordCandidate');

    expect(hook()!(0, 'a1')).toBeNull();
    expect(record).not.toHaveBeenCalled();
  });
});
