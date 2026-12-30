import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RANDOM } from '../platform/rng';
import { Speaker } from '../platform/speaker';
import { SafeStorage } from '../platform/storage';
import { CATALOG } from '../state/catalog-token';
import { FlowStore } from '../state/flow-store';
import { PracticeStore } from '../state/practice-store';
import { SessionTimerStore } from '../state/session-timer-store';
import { SettingsStore } from '../state/settings-store';
import { NO_SHUFFLE, signedOutBackend, storedSettings, TEST_CATALOG } from '../testing/catalog';
import { Dictation } from './dictation';
import { SentenceHintDirective } from './sentence-hint';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hintDirective(fixture: ReturnType<typeof render>['fixture']): SentenceHintDirective {
  return fixture.debugElement.query(By.directive(SentenceHintDirective)).injector.get(SentenceHintDirective);
}

@Component({
  imports: [Dictation],
  template: `<main appDictation class="full"></main>`,
})
class Host {}

function render(catalog = TEST_CATALOG) {
  const speak = vi.fn(() => Promise.resolve());
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...signedOutBackend(),
      {
        provide: SafeStorage,
        useValue: storedSettings() as unknown as SafeStorage,
      },
      { provide: CATALOG, useValue: catalog },
      { provide: RANDOM, useValue: NO_SHUFFLE },
      {
        provide: Speaker,
        useValue: {
          supported: true,
          voices: () => [],
          onVoicesChanged: () => {},
          speak,
          cancel: () => {},
          keepAlive: () => {},
        } as unknown as Speaker,
      },
    ],
  });
  const practice = TestBed.inject(PracticeStore);
  practice.selectTopic('a');
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('main.dictation')!;
  return {
    fixture,
    root,
    flow: TestBed.inject(FlowStore),
    timer: TestBed.inject(SessionTimerStore),
    settings: TestBed.inject(SettingsStore),
    speak,
  };
}

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.useRealTimers());

function type(fixture: { detectChanges(): void }, root: HTMLElement, text: string) {
  const input = root.querySelector<HTMLInputElement>('#dictInput')!;
  input.value = text;
  input.dispatchEvent(new Event('input'));
  fixture.detectChanges();
}

function clicked(root: HTMLElement, id: string): void {
  (root.querySelector(`#${id}`) as HTMLElement).click();
}

describe('Dictation screen', () => {
  it('shows 1 / N, a replay button, and the type box; no answer text yet', () => {
    const { root } = render();
    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('1 / 3');
    expect(root.querySelector('#dictReplay')).not.toBeNull();
    expect(root.querySelector('#dictInput')).not.toBeNull();
    expect(root.querySelector('#dictCheck')).not.toBeNull();
    expect(root.querySelector('#dictSkip')).not.toBeNull();
    expect(root.querySelector('.dict-answer')).toBeNull();
  });

  it('decorates as correct and hides the box after an exact match', () => {
    const { fixture, root } = render();
    type(fixture, root, 'a1');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-verdict')?.classList.contains('correct')).toBe(true);
    expect(root.querySelector('#dictInput')).toBeNull();
    expect(root.querySelector('.dict-answer')?.textContent?.trim()).toBe('a1');
  });

  it('Enter in the input checks the answer without also advancing', () => {
    const { fixture, root } = render();
    type(fixture, root, 'a1');
    const input = root.querySelector<HTMLInputElement>('#dictInput')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('1 / 3');
    expect(root.querySelector('.dict-verdict')?.classList.contains('correct')).toBe(true);
  });

  it('Enter after a correct verdict advances to the next challenge', () => {
    const { fixture, root } = render();
    type(fixture, root, 'a1');
    clicked(root, 'dictCheck');
    fixture.detectChanges();
    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('1 / 3');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('2 / 3');
  });

  it('replays the sentence on Ctrl+R while the type box has focus', () => {
    const { fixture, root, speak } = render();
    speak.mockClear();

    const input = root.querySelector<HTMLInputElement>('#dictInput')!;
    input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'r',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    fixture.detectChanges();

    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('decorates as incorrect and shows the mask plus what was typed', () => {
    const { fixture, root } = render();
    type(fixture, root, 'nope');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-verdict')?.classList.contains('incorrect')).toBe(true);
    const masked = root.querySelector('.dict-answer .dict-masked');
    expect(masked).not.toBeNull();
    expect(masked?.textContent).toBe('**');
    expect(root.querySelector('.dict-detail-label')?.textContent?.trim()).toBe('You typed');
    expect(root.querySelector('.dict-typed-wrong')?.textContent?.trim()).toBe('nope');
    expect(root.querySelector('.dict-hint')?.textContent).toContain('0 of 1 words match');
  });

  it('separates masked words with spaces', () => {
    const { fixture, root } = render({
      loadedAt: '2026-08-06T00:00:00Z',
      topics: [{ id: 'a', name: 'A' }],
      sentences: [{ id: 's-a1', topicId: 'a', text: 'One more approval' }],
    });
    type(fixture, root, 'One approval');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-answer')?.textContent?.trim()).toBe('One **** approval');
  });

  it('clicking one masked word reveals only that word', () => {
    const { fixture, root } = render({
      loadedAt: '2026-08-06T00:00:00Z',
      topics: [{ id: 'a', name: 'A' }],
      sentences: [{ id: 's-a1', topicId: 'a', text: 'One more approval' }],
    });
    type(fixture, root, 'One approval');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-answer')?.textContent?.trim()).toBe('One **** approval');

    const masked = root.querySelector('.dict-answer .dict-masked');
    expect(masked).not.toBeNull();
    (masked as HTMLElement).click();
    fixture.detectChanges();

    expect(root.querySelector('.dict-answer')?.textContent?.trim()).toBe('One more approval');
    expect(root.querySelector('.dict-answer .dict-masked')).toBeNull();
  });

  it('the Show answer button reveals all masked words', () => {
    const { fixture, root } = render({
      loadedAt: '2026-08-06T00:00:00Z',
      topics: [{ id: 'a', name: 'A' }],
      sentences: [{ id: 's-a1', topicId: 'a', text: 'One more approval' }],
    });
    type(fixture, root, 'One approval');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('#dictShowAnswer')).not.toBeNull();
    clicked(root, 'dictShowAnswer');
    fixture.detectChanges();

    expect(root.querySelector('.dict-answer')?.textContent?.trim()).toBe('One more approval');
    expect(root.querySelector('.dict-answer .dict-masked')).toBeNull();
    expect(root.querySelector('#dictShowAnswer')).toBeNull();
  });

  it('marks target words that were typed correctly in the masked answer', () => {
    const { fixture, root } = render();
    type(fixture, root, 'a1 extra');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-verdict')?.classList.contains('incorrect')).toBe(true);
    expect(root.querySelector('.dict-answer .dict-ok')?.textContent?.trim()).toBe('a1');
    expect(root.querySelector('.dict-answer .dict-masked')).toBeNull();
    expect(root.querySelector('.dict-hint')?.textContent).toContain('something extra was added');
  });

  it('explains an empty incorrect answer separately', () => {
    const { fixture, root } = render();
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-typed .dict-typed-wrong')?.textContent?.trim()).toBe('nothing');
    expect(root.querySelector('.dict-hint')?.textContent).toContain('Nothing was typed');
  });

  it('Skip reveals the answer and advances to the next challenge', () => {
    const { fixture, root } = render();
    clicked(root, 'dictSkip');
    fixture.detectChanges();

    
    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('2 / 3');
    expect(root.querySelector('#dictInput')).not.toBeNull();

    
    clicked(root, 'dictPrev');
    fixture.detectChanges();
    expect(root.querySelector('.dict-verdict')?.classList.contains('incorrect')).toBe(true);
    expect(root.querySelector('.dict-answer')).not.toBeNull();
    expect(root.querySelector('.dict-detail')).toBeNull();
    expect(root.querySelector('.dict-hint')?.textContent).toContain('Skipped');
  });

  describe('Dictation sentence hints', () => {
    it('shows the hint on the revealed sentence after a 400ms hover', async () => {
      const { fixture, root } = render({
        loadedAt: '2026-08-06T00:00:00Z',
        topics: [{ id: 'a', name: 'A' }],
        sentences: [{ id: 's-a1', topicId: 'a', text: 'a1', hint: 'translation of a1' }],
      });
      type(fixture, root, 'a1');
      clicked(root, 'dictCheck');
      fixture.detectChanges();

      const directive = hintDirective(fixture);
      expect(directive.appSentenceHint()).toBe('translation of a1');
      directive.onEnter();
      await wait(450);
      expect(document.querySelector('.sentence-hint')?.textContent).toBe('translation of a1');
    });

    it('does not show a hint on a sentence that has none', async () => {
      const { fixture, root } = render({
        loadedAt: '2026-08-06T00:00:00Z',
        topics: [{ id: 'a', name: 'A' }],
        sentences: [{ id: 's-a1', topicId: 'a', text: 'a1' }],
      });
      type(fixture, root, 'a1');
      clicked(root, 'dictCheck');
      fixture.detectChanges();

      const directive = hintDirective(fixture);
      expect(directive.appSentenceHint()).toBeUndefined();
      directive.onEnter();
      await wait(450);
      expect(document.querySelector('.sentence-hint')).toBeNull();
    });

    it('hides the hint when the pointer leaves the revealed sentence', async () => {
      const { fixture, root } = render({
        loadedAt: '2026-08-06T00:00:00Z',
        topics: [{ id: 'a', name: 'A' }],
        sentences: [{ id: 's-a1', topicId: 'a', text: 'a1', hint: 'translation of a1' }],
      });
      type(fixture, root, 'a1');
      clicked(root, 'dictCheck');
      fixture.detectChanges();

      const directive = hintDirective(fixture);
      directive.onEnter();
      await wait(450);
      expect(document.querySelector('.sentence-hint')).not.toBeNull();
      directive.onLeave();
      expect(document.querySelector('.sentence-hint')).toBeNull();
    });
  });

  it('finishes a timed dictation session when the timer expires', async () => {
    vi.useFakeTimers();
    const now = 1_000_000_000_000;
    vi.setSystemTime(now);

    const { fixture, root, flow, timer, settings } = render();
    await flow.start('dictation', 'catalog', 'a', 1);
    settings.setDurationMin(1);
    timer.reset(1);
    fixture.detectChanges();

    expect(root.querySelector('#dictationCount')).not.toBeNull();
    expect(flow.screen()).toBe('dictation');

    vi.setSystemTime(now + 60_000);
    timer.tick();
    fixture.detectChanges();

    const dictFixture = TestBed.createComponent(Dictation);
    dictFixture.detectChanges();
    const component = dictFixture.componentInstance;
    component.checkExpiry();
    dictFixture.detectChanges();

    expect(flow.screen()).toBe('summary');
    vi.useRealTimers();
  });
});

describe('Dictation retry', () => {
  it('always offers Try again and Skip after an incorrect check', () => {
    const { fixture, root } = render();
    type(fixture, root, 'nope');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('#dictRetry')).not.toBeNull();
    expect(root.querySelector('#dictSkip')).not.toBeNull();
  });

  it('Try again keeps the previous feedback visible, reopens the input, and replays', () => {
    const { fixture, root, speak } = render();
    type(fixture, root, 'nope');
    clicked(root, 'dictCheck');
    fixture.detectChanges();
    speak.mockClear();

    clicked(root, 'dictRetry');
    fixture.detectChanges();

    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('1 / 3');
    expect(root.querySelector('.dict-previous')?.textContent?.trim()).toBe('Previous attempt');
    expect(root.querySelector('.dict-verdict')?.textContent?.trim()).toBe('Incorrect');
    expect(root.querySelector('.dict-answer .dict-masked')?.textContent).toBe('**');
    expect(root.querySelector('.dict-detail-label')?.textContent?.trim()).toBe('You typed');
    expect(root.querySelector('.dict-hint')?.textContent).toContain('0 of 1 words match');
    expect(root.querySelector('#dictRetry')).toBeNull();
    expect(root.querySelector('#dictCheck')).not.toBeNull();
    expect(root.querySelector<HTMLInputElement>('#dictInput')?.value).toBe('');
    expect(speak).toHaveBeenCalledWith('a1', expect.any(Object));
  });

  it('a new check replaces the previous attempt feedback', () => {
    const { fixture, root } = render();
    type(fixture, root, 'nope');
    clicked(root, 'dictCheck');
    fixture.detectChanges();
    clicked(root, 'dictRetry');
    fixture.detectChanges();

    type(fixture, root, 'a1');
    clicked(root, 'dictCheck');
    fixture.detectChanges();

    expect(root.querySelector('.dict-verdict')?.classList.contains('correct')).toBe(true);
    expect(root.querySelector('.dict-previous')).toBeNull();
    expect(root.querySelector('#dictInput')).toBeNull();
  });

  it('Enter on an incorrect verdict triggers Try again', () => {
    const { fixture, root, speak } = render();
    type(fixture, root, 'nope');
    clicked(root, 'dictCheck');
    fixture.detectChanges();
    speak.mockClear();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(root.querySelector('#dictationCount')?.textContent?.trim()).toBe('1 / 3');
    expect(root.querySelector('.dict-previous')?.textContent?.trim()).toBe('Previous attempt');
    expect(root.querySelector('.dict-verdict')?.textContent?.trim()).toBe('Incorrect');
    expect(root.querySelector('#dictRetry')).toBeNull();
    expect(root.querySelector('#dictCheck')).not.toBeNull();
    expect(root.querySelector<HTMLInputElement>('#dictInput')?.value).toBe('');
    expect(speak).toHaveBeenCalledWith('a1', expect.any(Object));
  });
});