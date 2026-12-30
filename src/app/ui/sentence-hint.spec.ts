import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SentenceHintDirective } from './sentence-hint';

@Component({
  standalone: true,
  imports: [SentenceHintDirective],
  template: `<span appSentenceHint [appSentenceHint]="hint()">{{ text }}</span>`,
})
class Host {
  readonly hint = signal<string | undefined>(undefined);
  text = 'a sentence';
}

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [Host],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const host = fixture.componentInstance;
  const debug = fixture.debugElement.query(By.directive(SentenceHintDirective));
  const directive = debug.injector.get(SentenceHintDirective);
  return { fixture, host, directive };
}

function setHint(
  host: Host,
  fixture: ReturnType<typeof render>['fixture'],
  hint: string | undefined,
): void {
  host.hint.set(hint);
  fixture.detectChanges();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hintElement(): HTMLElement | null {
  return document.querySelector('.sentence-hint');
}

describe('SentenceHintDirective', () => {
  beforeEach(() => {
    hintElement()?.remove();
  });

  afterEach(() => {
    hintElement()?.remove();
  });

  it('does not show a hint before the 400ms delay elapses', async () => {
    const { fixture, host, directive } = render();
    setHint(host, fixture, 'Estou ansioso para ver você.');
    directive.onEnter();
    await wait(300);
    expect(hintElement()).toBeNull();
  });

  it('shows the hint after the 400ms delay elapses', async () => {
    const { fixture, host, directive } = render();
    setHint(host, fixture, 'Estou ansioso para ver você.');
    directive.onEnter();
    await wait(450);
    const hint = hintElement();
    expect(hint).not.toBeNull();
    expect(hint!.textContent).toBe('Estou ansioso para ver você.');
    expect(hint!.id).toMatch(/^sentence-hint-\d+$/);
  });

  it('hides the hint when the pointer leaves', async () => {
    const { fixture, host, directive } = render();
    setHint(host, fixture, 'An explanation.');
    directive.onEnter();
    await wait(450);
    expect(hintElement()).not.toBeNull();
    directive.onLeave();
    expect(hintElement()).toBeNull();
  });

  it('does not show the hint when leaving before the delay elapses', async () => {
    const { fixture, host, directive } = render();
    setHint(host, fixture, 'Should not appear.');
    directive.onEnter();
    await wait(200);
    directive.onLeave();
    await wait(400);
    expect(hintElement()).toBeNull();
  });

  it('never shows a hint when the sentence has no hint', async () => {
    const { directive } = render();
    directive.onEnter();
    await wait(450);
    expect(hintElement()).toBeNull();
  });

  it('does not show a stale hint when moving quickly between sentences', async () => {
    const { fixture, host, directive } = render();
    setHint(host, fixture, 'First hint.');
    directive.onEnter();
    await wait(200);
    directive.onLeave();
    setHint(host, fixture, 'Second hint.');
    directive.onEnter();
    await wait(450);
    const hint = hintElement();
    expect(hint).not.toBeNull();
    expect(hint?.textContent).toBe('Second hint.');
    expect(hint?.textContent).not.toBe('First hint.');
  });

  it('cleans up the hint when the host is destroyed', async () => {
    const { fixture, host, directive } = render();
    setHint(host, fixture, 'Cleanup hint.');
    directive.onEnter();
    await wait(450);
    expect(hintElement()).not.toBeNull();
    fixture.destroy();
    expect(hintElement()).toBeNull();
  });
});
