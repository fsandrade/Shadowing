import {
  afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef,
  inject, untracked,
} from '@angular/core';
import { CUSTOM_TEXT_LIMIT } from '../core/sentences';
import { FlowStore } from '../state/flow-store';
import { ReadingStore } from '../state/reading-store';

@Component({
  selector: 'main[appReading]',
  host: { class: 'reading' },
  templateUrl: './reading.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Reading {
  protected readonly reading = inject(ReadingStore);
  private readonly flow = inject(FlowStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly LIMIT = CUSTOM_TEXT_LIMIT;
  protected readonly remaining = computed(() => this.LIMIT - this.reading.draft().length);
  protected readonly tail = computed(() =>
    this.reading.liveText().trim().split(/\s+/).filter(Boolean).slice(-8).join(' '));
  constructor() {
    afterRenderEffect(() => {
      this.reading.progress().cursor;
      untracked(() => this.host.nativeElement
        .querySelector('p.current')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }));
    });
  }
  protected onInput(value: string): void { this.reading.setDraft(value); }
  protected start(): void { void this.reading.start(); }
  protected stop(): void { this.reading.stop(); }
  protected readAgain(): void { void this.reading.readAgain(); }
  protected newText(): void { this.reading.newText(); }
  protected back(): void { this.reading.back(); this.flow.backToChooser(); }
  protected sentenceStars(index: number): number | null {
    return this.reading.result()?.sentences[index]?.stars ?? null;
  }
  protected sentenceRead(index: number): boolean {
    return this.reading.result()?.sentences[index]?.read ?? false;
  }
  protected starsText(index: number): string {
    const stars = this.sentenceStars(index);
    return stars ? '★'.repeat(stars) : '';
  }
}
