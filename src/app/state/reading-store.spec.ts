import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type RecognitionOptions, type RecognitionSession, SpeechRecognizer,
} from '../platform/speech-recognition';
import { MicrophoneService } from '../platform/microphone';
import { SafeStorage } from '../platform/storage';
import { storedSettings } from '../testing/catalog';
import { CUSTOM_TEXT_LIMIT } from '../core/sentences';
import { BannerStore } from './banner-store';
import { MESSAGES } from './messages';
import { ReadingStore } from './reading-store';
import { SettingsStore } from './settings-store';

function fakeRecognizer(options: {
  failStart?: boolean;
  failStartSessions?: readonly number[];
  supported?: boolean;
} = {}) {
  const sessions: Array<{ started: boolean; stopped: boolean; aborted: boolean }> = [];
  let opts: RecognitionOptions = {};
  const api = {
    sessions,
    opts: () => opts,
    impl: {
      supported: () => options.supported ?? true,
      recognize: (o: RecognitionOptions) => {
        opts = o;
        const index = sessions.length;
        const session = {
          started: false,
          stopped: false,
          aborted: false,
          start() {
            this.started = true;
            if (options.failStart || options.failStartSessions?.includes(index)) {
              o.onError?.('recognition-start-failed');
            }
          },
          stop() { this.stopped = true; },
          abort() { this.aborted = true; },
        };
        sessions.push(session);
        return session as unknown as RecognitionSession;
      },
    } as unknown as SpeechRecognizer,
  };
  return api;
}

function setup(options: {
  denied?: boolean;
  failStart?: boolean;
  failStartSessions?: readonly number[];
  supported?: boolean;
} = {}) {
  const rec = fakeRecognizer({
    failStart: options.failStart,
    failStartSessions: options.failStartSessions,
    supported: options.supported,
  });
  const mic = {
    denied: () => options.denied ?? false,
    ensure: options.denied
      ? vi.fn().mockRejectedValue(new Error('microphone-denied'))
      : vi.fn().mockResolvedValue({}),
    markDenied: vi.fn(),
    release: vi.fn(),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: SafeStorage, useValue: storedSettings() as unknown as SafeStorage },
      { provide: SpeechRecognizer, useValue: rec.impl },
      { provide: MicrophoneService, useValue: mic as unknown as MicrophoneService },
    ],
  });
  return {
    store: TestBed.inject(ReadingStore),
    rec,
    mic,
    banner: TestBed.inject(BannerStore),
    settings: TestBed.inject(SettingsStore),
  };
}

describe('ReadingStore draft', () => {
  it('sanitises pasted text and splits it into sentences', () => {
    const { store } = setup();
    store.setDraft('<b>Keep</b> this. <script>alert(1)</script>And this.');
    expect(store.draft()).toBe('Keep this. And this.');
    expect(store.lines()).toEqual(['Keep this.', 'And this.']);
  });

  it('caps the text at the shared limit', () => {
    const { store } = setup();
    store.setDraft('a'.repeat(CUSTOM_TEXT_LIMIT + 10));
    expect(store.draft().length).toBe(CUSTOM_TEXT_LIMIT);
  });
});

describe('ReadingStore take', () => {
  it('does nothing without text', async () => {
    const { store, rec } = setup();
    await store.start();
    expect(store.phase()).toBe('editing');
    expect(rec.sessions).toHaveLength(0);
  });

  it('opens one continuous session after the mic is granted', async () => {
    const { store, rec, mic, banner } = setup();
    banner.show(MESSAGES.micDenied, 'stt-denied');
    store.setDraft('one two three. four five six.');
    await store.start();
    expect(mic.ensure).toHaveBeenCalledOnce();
    expect(banner.html()).toBeNull();
    expect(store.phase()).toBe('recording');
    expect(rec.opts().lang).toBe('en-US');
    expect(rec.opts().continuous).toBe(true);
    expect(rec.sessions[0].started).toBe(true);
  });

  it('keeps the text when the mic is denied', async () => {
    const { store, mic, banner, settings } = setup({ denied: true });
    store.setDraft('one two three.');
    await store.start();
    expect(mic.markDenied).toHaveBeenCalledOnce();
    expect(settings.sttEnabled()).toBe(false);
    expect(banner.html()).toBe(MESSAGES.micDenied);
    expect(store.message()).toBe(MESSAGES.micDeniedInline);
    expect(store.phase()).toBe('editing');
    expect(store.draft()).toBe('one two three.');
  });

  it('follows the denial path when recognition reports not-allowed', async () => {
    const { store, rec, mic, banner, settings } = setup();
    store.setDraft('one two three.');
    await store.start();
    rec.opts().onError?.('not-allowed');
    expect(mic.markDenied).toHaveBeenCalledOnce();
    expect(settings.sttEnabled()).toBe(false);
    expect(banner.html()).toBe(MESSAGES.micDenied);
    expect(store.phase()).toBe('editing');
    expect(store.draft()).toBe('one two three.');
  });

  it('follows the denial path when recognition reports service-not-allowed', async () => {
    const { store, rec, mic, banner, settings } = setup();
    store.setDraft('one two three.');
    await store.start();
    rec.opts().onError?.('service-not-allowed');
    expect(mic.markDenied).toHaveBeenCalledOnce();
    expect(settings.sttEnabled()).toBe(false);
    expect(banner.html()).toBe(MESSAGES.micDenied);
    expect(store.message()).toBe(MESSAGES.micDeniedInline);
    expect(store.phase()).toBe('editing');
    expect(store.draft()).toBe('one two three.');
  });

  it('feeds interim text to the aligner', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three four');
    expect(store.progress().cursor).toBe(1);
    expect(store.progress().matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(store.liveText()).toBe('one two three four');
  });

  it('scores reached sentences on stop', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    store.stop();
    expect(store.phase()).toBe('stopping');
    expect(rec.sessions[0].stopped).toBe(true);
    rec.opts().onResult?.('one two three');
    expect(store.phase()).toBe('reviewing');
    expect(store.result()!.sentences[0].stars).toBe(5);
    expect(store.result()!.average).toBe(5);
    expect(store.result()!.reached).toBe(1);
  });

  it('returns to editing when nothing was said', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three.');
    await store.start();
    store.stop();
    rec.opts().onResult?.('');
    expect(store.phase()).toBe('editing');
    expect(store.message()).toBe(MESSAGES.noSpeechDetected);
    expect(store.draft()).toBe('one two three.');
  });

  it('restarts across a browser session end without duplicating words', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    rec.opts().onResult?.('one two three');
    expect(rec.sessions).toHaveLength(2);
    expect(store.phase()).toBe('recording');
    expect(store.progress().matched.get(0)).toEqual(['one', 'two', 'three']);

    rec.opts().onInterim?.('four five six');
    expect(store.progress().matched.get(1)).toEqual(['four', 'five', 'six']);
    rec.opts().onResult?.('four five six');
    expect(store.progress().cursor).toBe(2);
    expect(store.progress().matched.get(0)).toEqual(['one', 'two', 'three']);
  });

  it('keeps the take alive across a no-speech session end', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    rec.opts().onError?.('no-speech');
    expect(store.phase()).toBe('recording');
    expect(rec.sessions).toHaveLength(2);
    expect(store.progress().matched.get(0)).toEqual(['one', 'two', 'three']);
  });

  it('ignores stale callbacks from a superseded session', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    const first = rec.opts();
    first.onInterim?.('one two three');

    // Trigger a restart (session end while recording) so a second session opens.
    first.onResult?.('one two three');
    expect(rec.sessions).toHaveLength(2);
    expect(store.phase()).toBe('recording');

    const second = rec.opts();
    expect(second).not.toBe(first);
    const progressBeforeStale = store.progress();
    const liveBeforeStale = store.liveText();

    // Late callbacks from the old session must be ignored.
    first.onInterim?.('stale words');
    first.onError?.('aborted');
    first.onResult?.('stale words');

    expect(store.phase()).toBe('recording');
    expect(rec.sessions).toHaveLength(2);
    expect(store.liveText()).toBe(liveBeforeStale);
    expect(store.progress()).toBe(progressBeforeStale);
    expect(store.progress().matched.get(0)).toEqual(['one', 'two', 'three']);
    expect(store.progress().matched.has(1)).toBe(false);

    // The new session is still live and its words are the only ones scored.
    second.onInterim?.('four five six');
    store.stop();
    second.onResult?.('four five six');
    expect(store.phase()).toBe('reviewing');
    expect(store.result()!.reached).toBe(2);
    expect(store.result()!.sentences[0].stars).toBe(5);
    expect(store.result()!.sentences[1].stars).toBe(5);
    expect(store.result()!.average).toBe(5);
  });

  it('keeps the take alive across a transient network error', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    rec.opts().onError?.('network');
    expect(store.phase()).toBe('recording');
    expect(rec.sessions).toHaveLength(2);
    expect(store.progress().matched.get(0)).toEqual(['one', 'two', 'three']);

    rec.opts().onInterim?.('four five six');
    expect(store.progress().matched.get(1)).toEqual(['four', 'five', 'six']);
  });

  it('finalises after repeated failures with no new speech', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    for (let i = 0; i < 5; i++) { rec.opts().onError?.('network'); }
    expect(store.phase()).toBe('reviewing');
    expect(store.result()!.reached).toBe(1);
  });

  it('retries when a restarted session cannot start', async () => {
    const { store, rec } = setup({ failStartSessions: [1] });
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    rec.opts().onResult?.('one two three');
    // Session 1 fails to start; a fresh session replaces it instead of ending
    // the take.
    expect(rec.sessions).toHaveLength(3);
    expect(store.phase()).toBe('recording');

    rec.opts().onInterim?.('four five six');
    expect(store.progress().matched.get(1)).toEqual(['four', 'five', 'six']);
  });

  it('fails cleanly when a non-denial error arrives before any speech', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three.');
    await store.start();
    rec.opts().onError?.('network');
    expect(store.phase()).toBe('editing');
    expect(store.message()).toBe(MESSAGES.couldNotListen);
    expect(store.draft()).toBe('one two three.');
  });

  it('ends cleanly when the recognizer cannot start', async () => {
    const { store } = setup({ failStart: true });
    store.setDraft('one two three.');
    await store.start();
    expect(store.phase()).toBe('editing');
    expect(store.message()).toBe(MESSAGES.couldNotListen);
  });

  it('cannot start in a browser without recognition', async () => {
    const { store, rec, mic } = setup({ supported: false });
    store.setDraft('one two three.');
    await store.start();
    expect(mic.ensure).not.toHaveBeenCalled();
    expect(rec.sessions).toHaveLength(0);
    expect(store.phase()).toBe('editing');
    expect(store.message()).toBe(MESSAGES.cannotTranscribe);
  });

  it('aborts on back and keeps the draft', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three.');
    await store.start();
    store.back();
    expect(rec.sessions[0].aborted).toBe(true);
    expect(store.phase()).toBe('editing');
    expect(store.draft()).toBe('one two three.');
  });

  it('clears the text on new text', async () => {
    const { store, rec } = setup();
    store.setDraft('one two three.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    store.stop();
    rec.opts().onResult?.('one two three');
    store.newText();
    expect(store.phase()).toBe('editing');
    expect(store.draft()).toBe('');
    expect(store.result()).toBeNull();
  });
});

describe('ReadingStore fallback', () => {
  afterEach(() => vi.useRealTimers());

  it('finalises from what it heard when the browser never calls back', async () => {
    vi.useFakeTimers();
    const { store, rec } = setup();
    store.setDraft('one two three. four five six.');
    await store.start();
    rec.opts().onInterim?.('one two three');
    store.stop();
    await vi.advanceTimersByTimeAsync(1500);
    expect(store.phase()).toBe('reviewing');
    expect(store.result()!.sentences[0].stars).toBe(5);
  });

  it('returns to editing when the fallback fires with no speech', async () => {
    vi.useFakeTimers();
    const { store } = setup();
    store.setDraft('one two three.');
    await store.start();
    store.stop();
    await vi.advanceTimersByTimeAsync(1500);
    expect(store.phase()).toBe('editing');
    expect(store.message()).toBe(MESSAGES.noSpeechDetected);
    expect(store.draft()).toBe('one two three.');
  });
});
