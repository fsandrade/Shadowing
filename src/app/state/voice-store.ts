import { computed, inject, Injectable, signal } from '@angular/core';
import { hasEnglishVoice, isEnglish, pickVoice } from '../core/voice';
import { Speaker } from '../platform/speaker';
import { SettingsStore } from './settings-store';

@Injectable({ providedIn: 'root' })
export class VoiceStore {
  private readonly speaker = inject(Speaker);
  private readonly settings = inject(SettingsStore);

  readonly voices = signal<readonly SpeechSynthesisVoice[]>([]);

  readonly englishVoices = computed(() => this.voices().filter(isEnglish));

  readonly selected = computed(() => pickVoice(this.voices(), this.settings.voiceName()));

  readonly hasEnglish = computed(() => hasEnglishVoice(this.voices()));

  constructor() {
    this.speaker.onVoicesChanged(() => this.refresh());
    // Prime the synthesiser at startup so the voice picker and autoplay are
    // ready immediately. On Edge (Android) voices are only populated on the
    // first speak(), so fire a silent utterance to pre-load them before the
    // user opens settings or starts a session.
    if (!this.speaker.voices().length && this.speaker.supported) {
      void this.speaker.speak('', { rate: 1, voice: null });
    }
  }

  refresh(): void {
    const next = this.speaker.voices();
    if (!next.length) {
      return;
    }
    this.voices.set(next);
  }
}
