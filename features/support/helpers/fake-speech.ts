import { type Page } from '@playwright/test';

/**
 * Installs a fake SpeechRecognition implementation and stubs getUserMedia.
 *
 * Transcript flow used by step defs:
 * - Set `window.__fakeTranscript` before recognition starts (or via
 *   `window.__setFakeTranscript(text)`): `start()` emits it as a final result.
 * - `continuous: false` sessions end right after that initial result.
 * - `continuous: true` sessions (Speaking validation and Reading) stay open
 *   after emitting so callers can stop them explicitly (or emit more via
 *   `window.__emitFakeRecognition(text)`). Ending `continuous` sessions
 *   automatically would make ReadingStore reopen a session in a loop.
 */
export async function installFakeSpeech(page: Page): Promise<void> {
  // Pass raw source string so the TS loader does not inject helpers into browser code.
  await page.addInitScript(`
    (() => {
      const w = window;
      w.__fakeTranscript = '';
      w.__activeFakeRecognition = null;

      function makeResultEvent(text) {
        return {
          resultIndex: 0,
          results: [
            Object.assign([{ transcript: text, confidence: 0.99 }], { isFinal: true }),
          ],
        };
      }

      function FakeRec() {
        this.lang = '';
        this.continuous = false;
        this.interimResults = false;
        this.maxAlternatives = 1;
        this.onresult = null;
        this.onerror = null;
        this.onend = null;
        this.onstart = null;
        this._started = false;
        this._ended = false;
      }

      FakeRec.prototype._emitResult = function (text) {
        if (this._ended) return;
        if (text && this.onresult) {
          this.onresult(makeResultEvent(text));
        }
      };

      FakeRec.prototype._finish = function () {
        if (this._ended) return;
        this._ended = true;
        if (w.__activeFakeRecognition === this) {
          w.__activeFakeRecognition = null;
        }
        if (this.onend) this.onend();
      };

      FakeRec.prototype.start = function () {
        if (this._started && !this._ended) return;
        this._started = true;
        this._ended = false;
        w.__activeFakeRecognition = this;
        if (this.onstart) this.onstart();

        const self = this;
        setTimeout(function () {
          if (self._ended) return;
          self._emitResult(w.__fakeTranscript || '');
          if (!self.continuous) {
            self._finish();
          }
        }, 0);
      };

      FakeRec.prototype.stop = function () {
        this._finish();
      };

      FakeRec.prototype.abort = function () {
        this._ended = true;
        if (w.__activeFakeRecognition === this) {
          w.__activeFakeRecognition = null;
        }
      };

      FakeRec.prototype.emit = function (text) {
        const value = text !== undefined ? text : (w.__fakeTranscript || '');
        this._emitResult(value);
      };

      w.SpeechRecognition = FakeRec;
      w.webkitSpeechRecognition = FakeRec;

      w.__setFakeTranscript = (text) => {
        w.__fakeTranscript = text;
      };
      w.__emitFakeRecognition = (text) => {
        if (w.__activeFakeRecognition) {
          w.__activeFakeRecognition.emit(text);
        }
      };
      w.__stopFakeRecognition = () => {
        if (w.__activeFakeRecognition) {
          w.__activeFakeRecognition.stop();
        }
      };

      const media = navigator.mediaDevices || (navigator.mediaDevices = {});
      media.getUserMedia = () => Promise.resolve({
        getTracks: () => [{ stop: () => {}, kind: 'audio', enabled: true }],
        getAudioTracks: () => [{ stop: () => {}, kind: 'audio', enabled: true }],
      });
    })();
  `);
}
