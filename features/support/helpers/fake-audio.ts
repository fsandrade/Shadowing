import { type Page } from '@playwright/test';

export interface FakeVoice {
  name: string;
  lang: string;
}

export interface FakeAudioOptions {
  voices?: FakeVoice[];
  speakMs?: number;
}

/**
 * Stubs speechSynthesis so Playwright runs produce no real audio and expose
 * spoken text on window.__spokenText (string array) and window.__spokenTexts
 * (alias to the same array). Default speakMs (500ms) matches tests/helpers and
 * stays above PlaybackService's dead-voice threshold (DEAD_VOICE_MS = 150).
 */
export async function installFakeAudio(page: Page, opts: FakeAudioOptions = {}): Promise<void> {
  const voices = opts.voices ?? [{ name: 'Fake Test Voice', lang: 'en-US' }];
  const speakMs = opts.speakMs ?? 500;

  // Pass raw source string so the TS loader does not inject helpers into browser code.
  await page.addInitScript(`
    (() => {
      const w = window;
      function FakeUtterance(text) {
        this.text = text;
        this.lang = 'en-US';
        this.rate = 1;
        this.voice = null;
        this.onend = null;
        this.onerror = null;
        this.onstart = null;
      }

      w.SpeechSynthesisUtterance = FakeUtterance;
      w.__spokenText = [];
      w.__spokenTexts = w.__spokenText;

      const synth = window.speechSynthesis;
      const voices = ${JSON.stringify(voices)};
      const speakMs = ${JSON.stringify(speakMs)};

      synth.getVoices = () => voices;
      synth.cancel = () => {};
      synth.resume = () => {};
      synth.pause = () => {};
      synth.speaking = false;
      synth.paused = false;
      synth.pending = false;
      synth.onvoiceschanged = null;
      synth.speak = (u) => {
        w.__spokenText.push(u.text);
        if (u.onstart) u.onstart();
        setTimeout(() => {
          if (u.onend) u.onend();
        }, speakMs);
      };

      setTimeout(() => {
        const evt = new Event('voiceschanged');
        if (typeof synth.dispatchEvent === 'function') {
          synth.dispatchEvent(evt);
        }
        if (typeof synth.onvoiceschanged === 'function') {
          synth.onvoiceschanged(new Event('voiceschanged'));
        }
        w.dispatchEvent(new Event('voiceschanged'));
      }, 0);
    })();
  `);
}
