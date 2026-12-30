import { Directive, DestroyRef, ElementRef, inject, input, signal } from '@angular/core';

/**
 * Time in milliseconds the pointer must rest on a sentence before its hint is shown.
 */
const HOVER_DELAY_MS = 400;

let nextHintId = 0;

/**
 * Shows a sentence's hint (translation or meaning) after a short hover delay.
 *
 * Applied to any element that renders a sentence. The hint is rendered as a
 * small, absolutely-positioned box so it never shifts the surrounding layout.
 * Timers are cancelled when the pointer leaves, so moving quickly between
 * sentences never displays a stale or incorrect hint.
 */
@Directive({
  selector: '[appSentenceHint]',
  host: {
    '(mouseenter)': 'onEnter()',
    '(mouseleave)': 'onLeave()',
    '[attr.aria-describedby]': 'visible() ? hintId : null',
  },
})
export class SentenceHintDirective {
  readonly appSentenceHint = input<string | undefined>();
  private readonly element = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);

  private readonly visible = signal(false);
  private readonly hintId = `sentence-hint-${nextHintId++}`;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private hintElement: HTMLElement | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.hide());
  }

  onEnter(): void {
    this.cancel();
    if (!this.appSentenceHint()) {
      return;
    }
    this.timer = setTimeout(() => this.show(), HOVER_DELAY_MS);
  }

  onLeave(): void {
    this.cancel();
    this.hide();
  }

  private cancel(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private show(): void {
    this.hide();
    const hint = this.element.nativeElement.ownerDocument.createElement('div');
    hint.id = this.hintId;
    hint.className = 'sentence-hint';
    hint.textContent = this.appSentenceHint() ?? '';
    this.positionHint(hint);
    this.element.nativeElement.ownerDocument.body.appendChild(hint);
    this.hintElement = hint;
    this.visible.set(true);
  }

  private hide(): void {
    if (this.hintElement !== null) {
      this.hintElement.remove();
      this.hintElement = null;
    }
    this.visible.set(false);
  }

  private positionHint(hint: HTMLElement): void {
    const rect = this.element.nativeElement.getBoundingClientRect();
    hint.style.position = 'absolute';
    hint.style.left = `${Math.round(rect.left)}px`;
    hint.style.top = `${Math.round(rect.bottom) + 6}px`;
    hint.style.maxWidth = '320px';
    hint.style.zIndex = '100';
  }
}
