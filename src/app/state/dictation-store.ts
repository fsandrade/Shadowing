import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { stripTags } from '../core/text';
import { isTypingCorrect } from '../core/typing';
import { AttemptCoordinator } from '../data/attempt-coordinator';
import { FlowStore } from './flow-store';
import { PracticeStore } from './practice-store';
import { SessionTimerStore } from './session-timer-store';

export type ChallengeStatus = 'todo' | 'correct' | 'incorrect';

@Injectable({ providedIn: 'root' })
export class DictationStore {
  private readonly practice = inject(PracticeStore);
  private readonly timer = inject(SessionTimerStore);
  private readonly coordinator = inject(AttemptCoordinator);
  private readonly flow = inject(FlowStore);

  readonly lines = this.practice.lines;
  readonly index = this.practice.index;

  readonly statuses = signal<ReadonlyMap<number, ChallengeStatus>>(new Map());
  readonly revealed = signal<ReadonlySet<number>>(new Set());
  readonly showAnswerImmediately = signal(true);
  readonly showFull = signal(false);

  constructor() {
    
    
    
    
    
    effect(() => {
      this.flow.kind();
      this.lines();
      this.reset();
    });
  }

  status(i: number): ChallengeStatus { return this.statuses().get(i) ?? 'todo'; }

  textAt(i: number): string {
    const line = this.lines()[i] ?? '';
    return this.practice.customActive() ? line : stripTags(line);
  }

  check(typed: string): ChallengeStatus {
    const i = this.index();
    const base = this.textAt(i);
    const correct = isTypingCorrect(base, typed);

    const statuses = new Map(this.statuses());
    statuses.set(i, correct ? 'correct' : 'incorrect');
    this.statuses.set(statuses);

    if (correct || this.showAnswerImmediately()) {
      const revealed = new Set(this.revealed());
      revealed.add(i);
      this.revealed.set(revealed);
    }

    this.timer.countSpoken(i);
    this.timer.recordStars(i, correct ? 5 : 0);
    this.coordinator.recordCandidate(i, this.lines()[i] ?? '', {
      baseText: base,
      transcript: typed,
      stars: correct ? 5 : null,
      status: correct ? 'scored' : 'failed',
      attemptId: crypto.randomUUID(),
      mode: 'typing',
      correct,
    });

    return correct ? 'correct' : 'incorrect';
  }

  skip(): void {
    const i = this.index();
    this.coordinator.abandon(i);
    const statuses = new Map(this.statuses());
    statuses.set(i, 'incorrect');
    this.statuses.set(statuses);
    const revealed = new Set(this.revealed());
    revealed.add(i);
    this.revealed.set(revealed);
    this.next();
  }

  revealFull(): void {
    const i = this.index();
    const revealed = new Set(this.revealed());
    revealed.add(i);
    this.revealed.set(revealed);
  }

  retry(): void {
    const i = this.index();
    const statuses = new Map(this.statuses());
    statuses.delete(i);
    this.statuses.set(statuses);

    const revealed = new Set(this.revealed());
    revealed.delete(i);
    this.revealed.set(revealed);

    this.showFull.set(false);
  }

  reset(): void {
    this.statuses.set(new Map());
    this.revealed.set(new Set());
  }

  goTo(i: number): void { this.practice.goTo(i); }
  next(): void { this.practice.advance(); }
  back(): void { this.practice.back(); }
}