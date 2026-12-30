import {
  afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, inject, untracked,
} from '@angular/core';
import { PlaybackService } from '../playback/playback-service';
import { PracticeStore } from '../state/practice-store';
import { SettingsStore } from '../state/settings-store';
import { ValidationService } from '../validation/validation-service';
import { ProgressRing } from './progress-ring';
import { SentenceHintDirective } from './sentence-hint';
import { ValidateBox } from './validate-box';

@Component({
  selector: 'div[appLineList]',
  imports: [ProgressRing, SentenceHintDirective, ValidateBox],
  host: {
    class: 'lines',
    id: 'lines',
    '[class.blurred]': 'settings.blur()',
    '(scroll)': 'onScroll()',
  },
  templateUrl: './line-list.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LineList {
  protected readonly practice = inject(PracticeStore);
  protected readonly playback = inject(PlaybackService);
  protected readonly validation = inject(ValidationService);
  protected readonly settings = inject(SettingsStore);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterRenderEffect(() => {
      this.practice.index();
      untracked(() => this.revealCurrentLine());
    });
  }

  protected onScroll(): void {
    const el = this.host.nativeElement;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (remaining < el.clientHeight) { this.practice.revealMore(); }
  }

  private revealCurrentLine(): void {
    const el = this.host.nativeElement.querySelector<HTMLElement>('p.current');
    if (typeof el?.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
}
