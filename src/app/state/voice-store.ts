import { computed, inject, Injectable, signal } from '@angular/core';
import { hasEnglishVoice, isEnglish, pickVoice } from '../core/voice';
import { Speaker } from '../platform/speaker';
import { SettingsStore } from './settings-store';

@Injectable({ providedIn: 'root' })
export class VoiceStore {
  private readonly speaker = inject(Speaker);
  private readonly settings = inject(SettingsStore);

  readonly voices = signal<readonly SpeechSynthesisVoice[]>([]);

  /** True once refresh() has successfully populated voices at least once. */
  readonly voicesLoaded = signal(false);

  readonly englishVoices = computed(() => this.voices().filter(isEnglish));

  readonly selected = computed(() => pickVoice(this.voices(), this.settings.voiceName()));

  readonly hasEnglish = computed(() => hasEnglishVoice(this.voices()));

  constructor() {
    this.speaker.onVoicesChanged(() => this.refresh());
    // Trigger voice loading at startup. On Edge (Android) voices only load on
    // the first speak(), so fire a silent utterance to populate the voice list
    // before the user opens settings or starts a session.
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
    this.voicesLoaded.set(true);
  }
}
