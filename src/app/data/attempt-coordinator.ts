import { effect, inject, Injectable, untracked } from '@angular/core';
import { PracticeStore } from '../state/practice-store';
import { type Attempt, ProgressService } from './progress-service';

@Injectable({ providedIn: 'root' })
export class AttemptCoordinator {
  private readonly practice = inject(PracticeStore);
  private readonly progress = inject(ProgressService);
  private readonly pending = new Map<number, Attempt>();
  private previousIndex = this.practice.index();

  constructor() {
    effect(() => {
      const index = this.practice.index();
      untracked(() => {
        if (index !== this.previousIndex) {
          this.flush(this.previousIndex);
          this.previousIndex = index;
        }
      });
    });
  }

  recordCandidate(lineIndex: number, line: string, candidate: Omit<Attempt, 'line' | 'extra'>): void {
    this.pending.set(lineIndex, {
      ...candidate,
      line,
      extra: this.practice.extraPractice(),
    });
  }

  flush(lineIndex: number): void {
    const attempt = this.pending.get(lineIndex);
    if (!attempt) { return; }
    this.pending.delete(lineIndex);
    this.progress.record(attempt);
  }

  flushAll(): void {
    for (const lineIndex of [...this.pending.keys()]) { this.flush(lineIndex); }
  }

  abandon(lineIndex: number): void {
    this.pending.delete(lineIndex);
  }

  abandonAll(): void {
    this.pending.clear();
  }
}
