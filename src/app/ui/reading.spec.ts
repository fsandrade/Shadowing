import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  type RecognitionOptions, type RecognitionSession, SpeechRecognizer,
} from '../platform/speech-recognition';
import { MicrophoneService } from '../platform/microphone';
import { SafeStorage } from '../platform/storage';
import { storedSettings } from '../testing/catalog';
import { FlowStore } from '../state/flow-store';
import { MESSAGES } from '../state/messages';
import { ReadingStore } from '../state/reading-store';
import { Reading } from './reading';

@Component({ imports: [Reading], template: `<main appReading></main>` })
class Host {}

function fakeRecognizer() {
  const sessions: Array<{ started: boolean; stopped: boolean; aborted: boolean }> = [];
  let opts: RecognitionOptions = {};
  const api = {
    sessions,
    opts: () => opts,
    impl: {
      supported: () => true,
      recognize: (o: RecognitionOptions) => {
        opts = o;
        const session = {
          started: false, stopped: false, aborted: false,
          start() { this.started = true; },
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

function render() {
  const rec = fakeRecognizer();
  const mic = {
    denied: () => false,
    ensure: vi.fn().mockResolvedValue({}),
    markDenied: vi.fn(),
    release: vi.fn(),
  };
  const flow = { backToChooser: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: SafeStorage, useValue: storedSettings() as unknown as SafeStorage },
      { provide: SpeechRecognizer, useValue: rec.impl },
      { provide: MicrophoneService, useValue: mic as unknown as MicrophoneService },
      { provide: FlowStore, useValue: flow as unknown as FlowStore },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const button = (id: string) => root.querySelector<HTMLButtonElement>(`#${id}`);
  return {
    fixture, rec, flow, root,
    store: TestBed.inject(ReadingStore),
    type: (value: string) => {
      const area = root.querySelector('textarea')!;
      area.value = value;
      area.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    },
    click: async (id: string) => {
      button(id)!.click();
      await fixture.whenStable();
      fixture.detectChanges();
    },
  };
}

describe('Reading screen', () => {
  it('starts with a disabled Start and no passage', () => {
    const { root, store } = render();
    expect(root.querySelector('textarea')).not.toBeNull();
    expect((root.querySelector('#readingStart') as HTMLButtonElement).disabled).toBe(true);
    expect(store.phase()).toBe('editing');
  });

  it('enables Start once the text has a sentence', () => {
    const { type, root } = render();
    type('One sentence.');
    expect(root.querySelector('textarea')).not.toBeNull();
    expect((root.querySelector('#readingStart') as HTMLButtonElement).disabled).toBe(false);
    expect(root.textContent).toContain('1 sentence');
  });

  it('switches to the passage while recording', async () => {
    const { type, click, root } = render();
    type('one two three. four five six.');
    await click('readingStart');
    expect(root.querySelector('textarea')).toBeNull();
    expect(root.querySelector('#readingStop')).not.toBeNull();
    expect(root.querySelectorAll('.reading-lines p')).toHaveLength(2);
  });

  it('moves the highlight and dims read sentences as words arrive', async () => {
    const { type, click, root, rec, fixture } = render();
    type('one two three. four five six.');
    await click('readingStart');
    rec.opts().onInterim?.('one two three four');
    fixture.detectChanges();

    const lines = [...root.querySelectorAll<HTMLElement>('.reading-lines p')];
    expect(lines[0].classList).toContain('read');
    expect(lines[1].classList).toContain('current');
  });

  it('shows per-sentence stars and the average after Stop', async () => {
    const { type, click, root, rec, fixture } = render();
    type('one two three. four five six.');
    await click('readingStart');
    rec.opts().onInterim?.('one two three');
    await click('readingStop');
    rec.opts().onResult?.('one two three');
    fixture.detectChanges();

    const lines = [...root.querySelectorAll<HTMLElement>('.reading-lines p')];
    expect(lines[0].querySelector('.stars')?.textContent).toBe('★★★★★');
    expect(lines[1].querySelector('.unread-label')?.textContent?.trim()).toBe('not read');
    expect(root.querySelector('.reading-summary')?.textContent).toMatch(/5\.0/);
    expect(root.querySelector('#readingAgain')).not.toBeNull();
    expect(root.querySelector('#readingNew')).not.toBeNull();
  });

  it('marks a skipped middle sentence as missed', async () => {
    const { type, click, root, rec, fixture } = render();
    type('one two three. four five six. seven eight nine.');
    await click('readingStart');
    rec.opts().onInterim?.('one two three seven eight nine');
    await click('readingStop');
    rec.opts().onResult?.('one two three seven eight nine');
    fixture.detectChanges();

    const lines = [...root.querySelectorAll<HTMLElement>('.reading-lines p')];
    expect(lines[1].querySelector('.missed-label')?.textContent?.trim()).toBe('missed');
  });

  it('marks a read but unscorable sentence as unscored', async () => {
    const { type, click, root, rec, fixture } = render();
    type('one two three. Привет. seven eight nine.');
    await click('readingStart');
    rec.opts().onInterim?.('one two three seven eight nine');
    await click('readingStop');
    rec.opts().onResult?.('one two three seven eight nine');
    fixture.detectChanges();

    const lines = [...root.querySelectorAll<HTMLElement>('.reading-lines p')];
    expect(lines[1].querySelector('.unread-label')?.textContent?.trim()).toBe('unscored');
    expect(lines[1].querySelector('.stars')).toBeNull();
  });

  it('shows Scoring… while the take is stopping', async () => {
    const { type, click, root, rec, fixture } = render();
    type('one two three.');
    await click('readingStart');
    (root.querySelector('#readingStop') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(root.querySelector('.reading-controls .reading-status')?.textContent?.trim())
      .toBe('Scoring…');
    rec.opts().onResult?.('one two three');
  });

  it('shows the inline message when the take fails', async () => {
    const { type, click, root, rec, fixture } = render();
    type('one two three.');
    await click('readingStart');
    await click('readingStop');
    rec.opts().onResult?.('');
    fixture.detectChanges();

    expect(root.querySelector('.reading-editor .reading-message')?.textContent?.trim())
      .toBe(MESSAGES.noSpeechDetected);
  });

  it('starts a fresh take with Read again', async () => {
    const { type, click, store, rec, fixture } = render();
    type('one two three.');
    await click('readingStart');
    rec.opts().onInterim?.('one two three');
    store.stop();
    rec.opts().onResult?.('one two three');
    fixture.detectChanges();
    expect(store.phase()).toBe('reviewing');

    await click('readingAgain');
    expect(store.phase()).toBe('recording');
    expect(store.result()).toBeNull();
    expect(rec.sessions).toHaveLength(2);
  });

  it('clears the text with New text', async () => {
    const { type, click, root, store, rec, fixture } = render();
    type('one two three.');
    await click('readingStart');
    rec.opts().onInterim?.('one two three');
    store.stop();
    rec.opts().onResult?.('one two three');
    fixture.detectChanges();

    await click('readingNew');
    expect(root.querySelector('textarea')).not.toBeNull();
    expect((root.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect((root.querySelector('#readingStart') as HTMLButtonElement).disabled).toBe(true);
  });

  it('leaves for the chooser with Back', async () => {
    const { type, click, flow } = render();
    type('one two three.');
    await click('readingStart');
    await click('readingBack');
    expect(flow.backToChooser).toHaveBeenCalledOnce();
  });
});
