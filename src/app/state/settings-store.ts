import type { PracticeSource } from '../core/activity';
import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { DEFAULT_SRS_CONFIG, type SrsConfig } from '../core/srs/types';
import { SafeStorage } from '../platform/storage';

export const SETTINGS_KEY = 'shadowing.settings';

export type { PracticeSource };

interface StoredSettings {
  topicId?: unknown;
  source?: unknown;
  rate?: unknown;
  slack?: unknown;
  voiceName?: unknown;
  durationMin?: unknown;
  stt?: unknown;
  typing?: unknown;
  blur?: unknown;
  repeat?: unknown;
  srsDailyNewLimit?: unknown;
  srsPerTopicNewLimit?: unknown;
  srsWorkloadThreshold?: unknown;
  srsInitialLearningMinutes?: unknown;
  srsSecondLearningIntervalDays?: unknown;
  srsRelearningMinutes?: unknown;
  srsHardStepMultiplier?: unknown;
  srsHardReviewMultiplier?: unknown;
  srsGoodMultiplier?: unknown;
  srsEasyMultiplier?: unknown;
  srsRelearningReduction?: unknown;
  srsMinIntervalDays?: unknown;
  srsMaxIntervalDays?: unknown;
}

function storedString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function storedNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

const LEGACY_DAILY_NEW_LIMIT = 5;

function storedDailyNewLimit(saved: StoredSettings): number {
  const value = storedNumber(saved.srsDailyNewLimit, DEFAULT_SRS_CONFIG.dailyNewLimit);
  if (saved.srsPerTopicNewLimit === true) { return value; }
  return value === LEGACY_DAILY_NEW_LIMIT ? DEFAULT_SRS_CONFIG.dailyNewLimit : value;
}

@Injectable({ providedIn: 'root' })
export class SettingsStore {
  private readonly storage = inject(SafeStorage);

  private readonly saved = this.storage.read<StoredSettings>(SETTINGS_KEY) ?? {};

  readonly topicId = signal<string | null>(storedString(this.saved.topicId));

  readonly source = signal<PracticeSource>(
    this.saved.source === 'custom' ? 'custom' : 'catalog',
  );

  readonly rate = signal(Number(this.saved.rate) || 1);
  readonly slack = signal(Number(this.saved.slack) || 1);
  readonly voiceName = signal(
    typeof this.saved.voiceName === 'string' ? this.saved.voiceName : '',
  );
  readonly durationMin = signal(storedNumber(this.saved.durationMin, 10));
  readonly sttEnabled = signal(this.saved.stt === true);
  readonly typingMode = signal(this.saved.typing === true);
  readonly blur = signal(this.saved.blur === true);
  readonly repeatUntilFive = signal(this.saved.repeat === true);

  readonly dailyNewLimit = signal(storedDailyNewLimit(this.saved));
  readonly workloadThreshold = signal(
    storedNumber(this.saved.srsWorkloadThreshold, DEFAULT_SRS_CONFIG.workloadThreshold),
  );
  readonly initialLearningMinutes = signal(
    storedNumber(this.saved.srsInitialLearningMinutes, DEFAULT_SRS_CONFIG.initialLearningMinutes),
  );
  readonly secondLearningIntervalDays = signal(
    storedNumber(
      this.saved.srsSecondLearningIntervalDays,
      DEFAULT_SRS_CONFIG.secondLearningIntervalDays,
    ),
  );
  readonly relearningMinutes = signal(
    storedNumber(this.saved.srsRelearningMinutes, DEFAULT_SRS_CONFIG.relearningMinutes),
  );
  readonly hardStepMultiplier = signal(
    storedNumber(this.saved.srsHardStepMultiplier, DEFAULT_SRS_CONFIG.hardStepMultiplier),
  );
  readonly hardReviewMultiplier = signal(
    storedNumber(this.saved.srsHardReviewMultiplier, DEFAULT_SRS_CONFIG.hardReviewMultiplier),
  );
  readonly goodMultiplier = signal(
    storedNumber(this.saved.srsGoodMultiplier, DEFAULT_SRS_CONFIG.goodMultiplier),
  );
  readonly easyMultiplier = signal(
    storedNumber(this.saved.srsEasyMultiplier, DEFAULT_SRS_CONFIG.easyMultiplier),
  );
  readonly relearningReduction = signal(
    storedNumber(this.saved.srsRelearningReduction, DEFAULT_SRS_CONFIG.relearningReduction),
  );
  readonly minIntervalDays = signal(
    storedNumber(this.saved.srsMinIntervalDays, DEFAULT_SRS_CONFIG.minIntervalDays),
  );
  readonly maxIntervalDays = signal(
    storedNumber(this.saved.srsMaxIntervalDays, DEFAULT_SRS_CONFIG.maxIntervalDays),
  );

  readonly srsConfig = computed<SrsConfig>(() => ({
    ...DEFAULT_SRS_CONFIG,
    dailyNewLimit: this.dailyNewLimit(),
    workloadThreshold: this.workloadThreshold(),
    initialLearningMinutes: this.initialLearningMinutes(),
    secondLearningIntervalDays: this.secondLearningIntervalDays(),
    relearningMinutes: this.relearningMinutes(),
    hardStepMultiplier: this.hardStepMultiplier(),
    hardReviewMultiplier: this.hardReviewMultiplier(),
    goodMultiplier: this.goodMultiplier(),
    easyMultiplier: this.easyMultiplier(),
    relearningReduction: this.relearningReduction(),
    minIntervalDays: this.minIntervalDays(),
    maxIntervalDays: this.maxIntervalDays(),
  }));

  constructor() {
    effect(() => {
      this.storage.write(SETTINGS_KEY, {
        topicId: this.topicId(),
        source: this.source(),
        rate: this.rate(),
        slack: this.slack(),
        voiceName: this.voiceName(),
        durationMin: this.durationMin(),
        stt: this.sttEnabled(),
        typing: this.typingMode(),
        blur: this.blur(),
        repeat: this.repeatUntilFive(),
        srsDailyNewLimit: this.dailyNewLimit(),
        srsPerTopicNewLimit: true,
        srsWorkloadThreshold: this.workloadThreshold(),
        srsInitialLearningMinutes: this.initialLearningMinutes(),
        srsSecondLearningIntervalDays: this.secondLearningIntervalDays(),
        srsRelearningMinutes: this.relearningMinutes(),
        srsHardStepMultiplier: this.hardStepMultiplier(),
        srsHardReviewMultiplier: this.hardReviewMultiplier(),
        srsGoodMultiplier: this.goodMultiplier(),
        srsEasyMultiplier: this.easyMultiplier(),
        srsRelearningReduction: this.relearningReduction(),
        srsMinIntervalDays: this.minIntervalDays(),
        srsMaxIntervalDays: this.maxIntervalDays(),
      });
    });
  }

  setTopicId(id: string | null): void { this.topicId.set(id); }
  setSource(source: PracticeSource): void { this.source.set(source); }
  setRate(v: number): void { this.rate.set(v); }
  setSlack(v: number): void { this.slack.set(v); }
  setVoiceName(name: string): void { this.voiceName.set(name); }
  setDurationMin(min: number): void { this.durationMin.set(min); }
  setSttEnabled(on: boolean): void { this.sttEnabled.set(on); }
  setTypingMode(on: boolean): void { this.typingMode.set(on); }
  setBlur(on: boolean): void { this.blur.set(on); }
  setRepeatUntilFive(on: boolean): void { this.repeatUntilFive.set(on); }
  setDailyNewLimit(v: number): void { this.dailyNewLimit.set(storedNumber(v, DEFAULT_SRS_CONFIG.dailyNewLimit)); }
  setWorkloadThreshold(v: number): void { this.workloadThreshold.set(storedNumber(v, DEFAULT_SRS_CONFIG.workloadThreshold)); }
  setInitialLearningMinutes(v: number): void { this.initialLearningMinutes.set(storedNumber(v, DEFAULT_SRS_CONFIG.initialLearningMinutes)); }
  setSecondLearningIntervalDays(v: number): void { this.secondLearningIntervalDays.set(storedNumber(v, DEFAULT_SRS_CONFIG.secondLearningIntervalDays)); }
  setRelearningMinutes(v: number): void { this.relearningMinutes.set(storedNumber(v, DEFAULT_SRS_CONFIG.relearningMinutes)); }
  setHardStepMultiplier(v: number): void { this.hardStepMultiplier.set(storedNumber(v, DEFAULT_SRS_CONFIG.hardStepMultiplier)); }
  setHardReviewMultiplier(v: number): void { this.hardReviewMultiplier.set(storedNumber(v, DEFAULT_SRS_CONFIG.hardReviewMultiplier)); }
  setGoodMultiplier(v: number): void { this.goodMultiplier.set(storedNumber(v, DEFAULT_SRS_CONFIG.goodMultiplier)); }
  setEasyMultiplier(v: number): void { this.easyMultiplier.set(storedNumber(v, DEFAULT_SRS_CONFIG.easyMultiplier)); }
  setRelearningReduction(v: number): void { this.relearningReduction.set(storedNumber(v, DEFAULT_SRS_CONFIG.relearningReduction)); }
  setMinIntervalDays(v: number): void { this.minIntervalDays.set(storedNumber(v, DEFAULT_SRS_CONFIG.minIntervalDays)); }
  setMaxIntervalDays(v: number): void { this.maxIntervalDays.set(storedNumber(v, DEFAULT_SRS_CONFIG.maxIntervalDays)); }

  resetSrsDefaults(): void {
    this.dailyNewLimit.set(DEFAULT_SRS_CONFIG.dailyNewLimit);
    this.workloadThreshold.set(DEFAULT_SRS_CONFIG.workloadThreshold);
    this.initialLearningMinutes.set(DEFAULT_SRS_CONFIG.initialLearningMinutes);
    this.secondLearningIntervalDays.set(DEFAULT_SRS_CONFIG.secondLearningIntervalDays);
    this.relearningMinutes.set(DEFAULT_SRS_CONFIG.relearningMinutes);
    this.hardStepMultiplier.set(DEFAULT_SRS_CONFIG.hardStepMultiplier);
    this.hardReviewMultiplier.set(DEFAULT_SRS_CONFIG.hardReviewMultiplier);
    this.goodMultiplier.set(DEFAULT_SRS_CONFIG.goodMultiplier);
    this.easyMultiplier.set(DEFAULT_SRS_CONFIG.easyMultiplier);
    this.relearningReduction.set(DEFAULT_SRS_CONFIG.relearningReduction);
    this.minIntervalDays.set(DEFAULT_SRS_CONFIG.minIntervalDays);
    this.maxIntervalDays.set(DEFAULT_SRS_CONFIG.maxIntervalDays);
  }
}
