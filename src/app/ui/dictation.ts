import {
  afterEveryRender, afterRenderEffect, ChangeDetectionStrategy, Component, computed,
  effect, ElementRef, inject, signal, untracked, viewChild,
} from '@angular/core';
import { maskedWords, typingCounts, typedWords } from '../core/typing';
import { PlaybackService } from '../playback/playback-service';
import { Speaker } from '../platform/speaker';
import { SentenceHintDirective } from './sentence-hint';
import { DictationStore } from '../state/dictation-store';
import { FlowStore } from '../state/flow-store';
import { PracticeStore } from '../state/practice-store';
import { SessionTimerStore } from '../state/session-timer-store';
import { SettingsStore } from '../state/settings-store';
import { VoiceStore } from '../state/voice-store';

@Component({
  selector: 'main[appDictation]',
  imports: [SentenceHintDirective],
  host: {
    class: 'dictation',
    '(document:keydown)': 'onKeydown($event)',
  },
  templateUrl: './dictation.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dictation {
  protected readonly store = inject(DictationStore);
  protected readonly practice = inject(PracticeStore);
  protected readonly timer = inject(SessionTimerStore);

  private readonly speaker = inject(Speaker);
  private readonly settings = inject(SettingsStore);
  private readonly voices = inject(VoiceStore);
  private readonly playback = inject(PlaybackService);
  private readonly flow = inject(FlowStore);

  protected readonly typed = signal('');
  protected readonly retrying = signal(false);
  protected readonly showFull = signal(false);
  protected readonly manuallyRevealed = signal<ReadonlyMap<number, Set<number>>>(new Map());

  protected readonly status = computed(() => this.store.status(this.store.index()));

  // Hint for the sentence at the given index (catalog sentences only; custom
  // text has no authored hints).
  protected sentenceHint(index: number): string | undefined {
    return this.practice.customActive() ? undefined : this.practice.queue()[index]?.hint;
  }

  protected readonly feedback = computed(() => {
    const i = this.store.index();
    const base = this.store.textAt(i);
    const typed = this.store.answerAt(i);
    const answered = this.store.hasAnswer(i);
    const counts = typingCounts(base, typed);
    return { words: typedWords(base, typed), answered, hint: answered ? hintFor(counts) : skippedHint };
  });

  protected isRevealed(wordIndex: number): boolean {
    return this.manuallyRevealed().get(this.store.index())?.has(wordIndex) ?? false;
  }

  protected revealWord(wordIndex: number): void {
    const i = this.store.index();
    const current = new Set(this.manuallyRevealed().get(i) ?? []);
    current.add(wordIndex);
    const next = new Map(this.manuallyRevealed());
    next.set(i, current);
    this.manuallyRevealed.set(next);
  }

  protected toggleShowFull(): void { this.showFull.update((v) => !v); }

  private readonly input = viewChild<ElementRef<HTMLInputElement>>('dictInput');
  private focusInput = false;
  private finished = false;

  constructor() {
    afterRenderEffect(() => {
      this.store.index();
      this.typed.set('');
      this.retrying.set(false);
      this.showFull.set(false);
      this.manuallyRevealed.set(new Map());
      untracked(() => void this.playCurrent());
    });

    afterEveryRender(() => {
      if (!this.focusInput) { return; }
      this.focusInput = false;
      this.input()?.nativeElement.focus();
    });

    effect(() => {
      this.timer.clockText();
      untracked(() => this.checkExpiry());
    });
  }

  public checkExpiry(): void {
    if (this.timer.expired() && !this.finished) {
      this.finished = true;
      this.finish();
    }
  }

  protected masked(): readonly { text: string; ok: boolean }[] {
    const i = this.store.index();
    const words = maskedWords(this.store.textAt(i), this.store.answerAt(i));
    if (this.showFull()) { return words.map((w) => ({ text: w.text, ok: true })); }
    const revealed = this.manuallyRevealed().get(i) ?? new Set();
    return words.map((w, idx) => ({ text: w.text, ok: w.ok || revealed.has(idx) }));
  }

  protected issue(): boolean { return this.status() !== 'todo'; }

  protected onKeydown(e: KeyboardEvent): void {
    // Ctrl+R replays the current sentence, even while the type box has focus.
    if (e.ctrlKey && e.key.toLowerCase() === 'r') {
      e.preventDefault();
      this.onReplay();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) { return; }
    // Original Enter handling
    if (e.key !== 'Enter' || e.altKey || e.metaKey || e.repeat) { return; }

    if (this.status() === 'incorrect' && !this.retrying()) {
      e.preventDefault();
      this.retry();
      return;
    }

    if (this.status() !== 'correct') { return; }

    e.preventDefault();
    this.focusInput = true;
    this.store.next();
  }

  protected onReplay(): void { void this.playCurrent(); }

  protected check(): void {
    this.retrying.set(false);
    this.showFull.set(false);
    this.manuallyRevealed.set(new Map());
    this.store.check(this.typed());
  }

  protected retry(): void {
    this.retrying.set(true);
    this.typed.set('');
    this.focusInput = true;
    void this.playCurrent();
  }

  protected finish(): void {
    this.playback.stop();
    this.flow.finish();
  }

  private async playCurrent(): Promise<void> {
    const i = this.store.index();
    const text = this.store.textAt(i);
    if (!text) { return; }
    await this.speakText(text);
  }

  private speakText(text: string): Promise<void> {
    return this.speaker.speak(text, { rate: this.settings.rate(), voice: this.voices.selected() });
  }
}

function hintFor(counts: {
  readonly targetLength: number;
  readonly attemptLength: number;
  readonly matched: number;
}): string {
  if (counts.targetLength === 0) { return 'This sentence has no words to check.'; }
  if (counts.attemptLength === 0) { return 'Nothing was typed. Replay the sentence and try again.'; }
  if (counts.matched === counts.targetLength) {
    return 'All the right words are there, but something extra was added. Replay and try again.';
  }
  return `${counts.matched} of ${counts.targetLength} words match. Replay the sentence and try again.`;
}

const skippedHint = 'Skipped. Replay the sentence and try again.';
