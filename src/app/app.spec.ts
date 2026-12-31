import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppStartup } from './app-startup';
import { FlowStore } from './state/flow-store';
import { PracticeStore } from './state/practice-store';
import { Speaker } from './platform/speaker';
import { CATALOG } from './state/catalog-token';
import { signedOutBackend } from './testing/catalog';
import { App } from './app';

describe('App.enabled', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  function setup(
    screen: 'chooser' | 'practice' | 'dictation' | 'reading' | 'summary' = 'chooser',
    hasLines = false,
    speakerSupported = true,
  ) {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        ...signedOutBackend(),
        {
          provide: CATALOG,
          useValue: { topics: [], sentences: [] },
        },
        {
          provide: AppStartup,
          useValue: {
            run: () => {},
          } as unknown as AppStartup,
        },
        {
          provide: FlowStore,
          useValue: {
            screen: () => screen,
          } as unknown as FlowStore,
        },
        {
          provide: PracticeStore,
          useValue: {
            hasLines: () => hasLines,
            index: () => 0,
          } as unknown as PracticeStore,
        },
        {
          provide: Speaker,
          useValue: {
            supported: speakerSupported,
            voices: () => [],
            onVoicesChanged: () => {},
            speak: () => Promise.resolve(),
          } as unknown as Speaker,
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    return fixture.componentInstance;
  }

  it('is false when not on the practice screen', () => {
    const app = setup('chooser', true, true);
    expect(app.enabled()).toBe(false);
  });

  it('is false when on the practice screen but no lines', () => {
    const app = setup('practice', false, true);
    expect(app.enabled()).toBe(false);
  });

  it('is false when speaker is not supported', () => {
    const app = setup('practice', true, false);
    expect(app.enabled()).toBe(false);
  });

  it('is true when on the practice screen with lines and speaker supported', () => {
    const app = setup('practice', true, true);
    expect(app.enabled()).toBe(true);
  });
});
