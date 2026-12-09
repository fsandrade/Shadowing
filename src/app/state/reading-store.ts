import { computed, inject, Injectable, signal, type Signal } from '@angular/core';
import { CUSTOM_TEXT_LIMIT, splitSentences } from '../core/sentences';
import { normalizeSpeech } from '../core/scoring';
import {
  createPassageProgress, followPassage, readPassage,
  type PassageProgress, type PassageReading,
} from '../core/passage-aligner';
import { Clock, type PendingWait } from '../platform/clock';
import { MicrophoneService } from '../platform/microphone';
import {
  type RecognitionSession, SpeechRecognizer,
} from '../platform/speech-recognition';
import { TextSanitizer } from '../platform/text-sanitizer';
import { BannerStore } from './banner-store';
import { MESSAGES } from './messages';
import { SettingsStore } from './settings-store';

export type ReadingPhase = 'editing' | 'recording' | 'stopping' | 'reviewing';

const DENIAL_CODES = new Set(['not-allowed', 'service-not-allowed']);
const FATAL_CODES = new Set(['audio-capture', 'bad-grammar', 'language-not-supported']);
const FALLBACK_MS = 1500;
// A run of errors with no new speech must not restart the recognizer forever.
const MAX_SESSION_FAILURES = 4;

function join(a: string, b: string): string {
  return [a, b].map((part) => part.trim()).filter(Boolean).join(' ');
}

@Injectable({ providedIn: 'root' })
export class ReadingStore {
  private readonly recognizer = inject(SpeechRecognizer);
  private readonly mic = inject(MicrophoneService);
  private readonly banner = inject(BannerStore);
  private readonly settings = inject(SettingsStore);
  private readonly clock = inject(Clock);
  private readonly sanitizer = inject(TextSanitizer);

  private readonly phaseState = signal<ReadingPhase>('editing');
  private readonly draftState = signal('');
  private readonly progressState = signal<PassageProgress>(createPassageProgress());
  private readonly liveState = signal('');
  private readonly resultState = signal<PassageReading | null>(null);
  private readonly messageState = signal<string | null>(null);

  private committed = '';
  private session: RecognitionSession | null = null;
  private sessionId = 0;
  private sessionFailures = 0;
  private fallback: PendingWait | null = null;

  readonly phase: Signal<ReadingPhase> = this.phaseState.asReadonly();
  readonly draft: Signal<string> = this.draftState.asReadonly();
  readonly liveText: Signal<string> = this.liveState.asReadonly();
  readonly progress: Signal<PassageProgress> = this.progressState.asReadonly();
  readonly result: Signal<PassageReading | null> = this.resultState.asReadonly();
  readonly message: Signal<string | null> = this.messageState.asReadonly();
  readonly lines = computed(() => splitSentences(this.draftState()));
  readonly canStart = computed(() => this.lines().length > 0);

  setDraft(raw: unknown): void {
    if (this.phaseState() !== 'editing') { return; }
    this.draftState.set(this.sanitizer.toPlainText(raw).slice(0, CUSTOM_TEXT_LIMIT));
    this.messageState.set(null);
  }

  async start(): Promise<void> {
    if (!this.canStart()) { return; }
    this.resetTake();

    if (!this.recognizer.supported()) {
      this.phaseState.set('editing');
      this.messageState.set(MESSAGES.cannotTranscribe);
      return;
    }

    try {
      await this.mic.ensure();
    } catch {
      this.onDenied();
      return;
    }

    this.banner.clear('stt-denied');
    this.phaseState.set('recording');
    this.openSession();
  }

  stop(): void {
    if (this.phaseState() !== 'recording') { return; }
    const token = this.sessionId;
    this.phaseState.set('stopping');

    // Arm the fallback before stop(): a synchronous final callback clears it,
    // and assigning afterwards would leave a stray timer behind.
    const pending = this.clock.wait(FALLBACK_MS);
    this.fallback = pending;
    void pending.done.then(() => {
      if (this.phaseState() !== 'stopping' || this.sessionId !== token) { return; }
      this.finalise(this.liveState());
    });

    this.session?.stop();
  }

  readAgain(): Promise<void> {
    return this.start();
  }

  newText(): void {
    this.resetTake();
    this.draftState.set('');
    this.phaseState.set('editing');
  }

  back(): void {
    this.resetTake();
    this.phaseState.set('editing');
  }

  private openSession(): void {
    this.session?.abort();
    const id = ++this.sessionId;
    this.session = this.recognizer.recognize({
      lang: 'en-US',
      continuous: true,
      onInterim: (text) => { if (id === this.sessionId) { this.onInterim(text); } },
      onResult: (text) => { if (id === this.sessionId) { this.onSessionEnd(text); } },
      onError: (code) => { if (id === this.sessionId) { this.onError(code); } },
    });
    this.mic.release();
    this.session.start();
  }

  private onInterim(text: string): void {
    if (text) { this.sessionFailures = 0; }
    this.liveState.set(text);
    this.progressState.set(
      followPassage(this.progressState(), this.lines(), join(this.committed, text), false),
    );
  }

  private onSessionEnd(text: string): void {
    if (this.phaseState() === 'stopping') {
      this.finalise(text);
      return;
    }
    if (this.phaseState() !== 'recording') { return; }
    if (text) { this.sessionFailures = 0; }
    this.endChunk(text);
  }

  private endChunk(text: string): void {
    const final = text || this.liveState();
    this.committed = join(this.committed, final);
    this.liveState.set('');
    this.progressState.set(
      followPassage(this.progressState(), this.lines(), this.committed, true),
    );
    this.openSession();
  }

  private onError(code: string | null): void {
    if (code === 'aborted') { return; }
    if (code && DENIAL_CODES.has(code)) {
      this.onDenied();
      return;
    }
    if (this.phaseState() === 'stopping') {
      this.finalise(this.liveState());
      return;
    }
    if (this.phaseState() !== 'recording') { return; }

    // Chrome reports a long silence as a no-speech error, and its ~60s server
    // limit (or a dropped recognition connection) as a network error. Both end
    // the current session; the take must continue with a fresh one instead of
    // finalising in the middle of the passage.
    if (code === 'no-speech') {
      this.endChunk(this.liveState());
      return;
    }

    const heard = normalizeSpeech(join(this.committed, this.liveState())).length > 0;
    if (!heard) {
      this.fail();
      return;
    }

    // Restart through transient errors and start failures, but give up after a
    // run of failures that produced no new speech so the take cannot spin.
    if (!FATAL_CODES.has(code ?? '') && this.sessionFailures < MAX_SESSION_FAILURES) {
      this.sessionFailures += 1;
      this.endChunk(this.liveState());
      return;
    }

    this.finalise(this.liveState());
  }

  private onDenied(): void {
    this.invalidateSession();
    this.clearFallback();
    this.mic.markDenied();
    this.settings.setSttEnabled(false);
    this.banner.show(MESSAGES.micDenied, 'stt-denied');
    this.liveState.set('');
    this.phaseState.set('editing');
    this.messageState.set(MESSAGES.micDeniedInline);
  }

  private fail(): void {
    this.invalidateSession();
    this.clearFallback();
    this.liveState.set('');
    this.phaseState.set('editing');
    this.messageState.set(MESSAGES.couldNotListen);
  }

  private finalise(text: string): void {
    this.invalidateSession();
    this.clearFallback();

    const spoken = join(this.committed, text || this.liveState());
    this.committed = spoken;
    this.liveState.set('');
    this.progressState.set(
      followPassage(this.progressState(), this.lines(), spoken, true),
    );

    if (normalizeSpeech(spoken).length === 0) {
      this.phaseState.set('editing');
      this.messageState.set(MESSAGES.noSpeechDetected);
      return;
    }

    this.resultState.set(readPassage(this.lines(), this.progressState()));
    this.messageState.set(null);
    this.phaseState.set('reviewing');
  }

  private resetTake(): void {
    this.invalidateSession();
    this.clearFallback();
    this.committed = '';
    this.sessionFailures = 0;
    this.liveState.set('');
    this.progressState.set(createPassageProgress());
    this.resultState.set(null);
    this.messageState.set(null);
  }

  private invalidateSession(): void {
    this.sessionId += 1;
    this.session?.abort();
    this.session = null;
  }

  private clearFallback(): void {
    this.fallback?.resolveNow();
    this.fallback = null;
  }
}
