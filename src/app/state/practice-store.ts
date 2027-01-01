import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { type Sentence, sentencesIn, type Topic, topicsIn } from '../core/catalog';
import { srsCounts, type SrsCounts } from '../core/srs/counts';
import { buildSrsQueue } from '../core/srs/queue';
import { initialUnlockedIds } from '../core/unlock';
import { sortByDifficulty } from '../core/word-count';
import { type Rng, shuffle } from '../core/shuffle';
import { Clock } from '../platform/clock';
import { RANDOM } from '../platform/rng';
import { nextIndex } from '../core/timing';
import { HistoryService } from '../data/history-service';
import { CATALOG } from './catalog-token';
import { CustomTopicStore } from './custom-topic-store';
import { SettingsStore } from './settings-store';

const FIRST_PAGE = 60;
const PAGE = 60;
const LOOKAHEAD = 10;

@Injectable({ providedIn: 'root' })
export class PracticeStore {
  private readonly catalog = inject(CATALOG);
  private readonly settings = inject(SettingsStore);
  private readonly custom = inject(CustomTopicStore);
  private readonly history = inject(HistoryService);
  private readonly clock = inject(Clock);
  private readonly random = inject(RANDOM);

  private readonly revealed = signal(FIRST_PAGE);
  private readonly rng = signal<Rng | undefined>(undefined);
  readonly queue = signal<readonly Sentence[]>([]);

  readonly index = signal(0);
  readonly extraPractice = signal(false);
  readonly playing = signal(false);
  readonly spoken = signal<ReadonlySet<number>>(new Set<number>());

  constructor() {
    this.rebuildQueue();
    // Rebuild when SRS settings change so daily-new/workload/step config applies.
    let lastConfig = untracked(() => this.settings.srsConfig());
    effect(() => {
      const config = this.settings.srsConfig();
      if (config === lastConfig) {
        return;
      }
      lastConfig = config;
      untracked(() => this.rebuildQueue());
    });
  }

  readonly customActive = computed(() => this.settings.source() === 'custom');

  readonly topics = computed<readonly Topic[]>(() => topicsIn(this.catalog));

  readonly topicId = computed(() => this.settings.topicId());

  readonly sentences = computed<readonly Sentence[]>(() => {
    return sentencesIn(this.catalog, this.settings.topicId());
  });

  readonly hasScheduled = computed(() => this.scheduledQueue(() => 1).length > 0);

  countsFor(topicId: string | null): SrsCounts {
    return srsCounts(this.availableFor(topicId), this.history.srsProgress());
  }

  readonly lines = computed<readonly string[]>(() => {
    if (this.customActive()) {
      return this.custom.lines();
    }
    return this.queue().map((s) => s.text);
  });

  readonly visibleLines = computed<readonly string[]>(() => this.lines().slice(0, this.revealed()));

  readonly allRevealed = computed(() => this.revealed() >= this.lines().length);

  readonly hasLines = computed(() => this.lines().length > 0);

  selectTopic(id: string | null): void {
    this.settings.setTopicId(id);
    this.settings.setSource('catalog');
    this.rebuildQueue();
    this.resetProgress();
  }

  useCustomText(): void {
    this.settings.setSource('custom');
    this.resetProgress();
  }

  shuffleLines(rng?: Rng): void {
    this.rng.set(rng);
    this.rebuildQueue();
    this.resetProgress();
  }

  revealMore(): void {
    if (this.allRevealed()) {
      return;
    }
    this.revealed.update((n) => Math.min(n + PAGE, this.lines().length));
  }

  goTo(i: number): void {
    this.index.set(i);
    this.revealThrough(i);
  }

  advance(): void {
    const next = nextIndex(this.index(), this.lines().length);
    this.index.set(next);
    this.revealThrough(next);
  }

  back(): void {
    this.index.set(Math.max(0, this.index() - 1));
  }

  markSpoken(i: number): void {
    const next = new Set(this.spoken());
    next.add(i);
    this.spoken.set(next);
  }

  setPlaying(on: boolean): void {
    this.playing.set(on);
  }

  private availableFor(topicId: string | null): readonly Sentence[] {
    const scoped = sentencesIn(this.catalog, topicId);
    const unlocks = this.history.unlocks();
    const config = this.settings.srsConfig();
    const groups = new Map<string, Sentence[]>();
    for (const sentence of scoped) {
      const group = groups.get(sentence.topicId) ?? [];
      group.push(sentence);
      groups.set(sentence.topicId, group);
    }

    const byId = new Map(scoped.map((sentence) => [sentence.id, sentence]));
    const available: Sentence[] = [];
    for (const [id, group] of groups) {
      const stored = unlocks.get(id)?.unlockedSentenceIds;
      // The unlocked pool must be large enough for the "Daily new sentences per
      // topic" setting to take effect in the topic list counts and in the amount
      // loaded for the activity. When a topic has no stored unlock pool at all
      // (a fresh topic), the pool is created at max(initialUnlockedCount,
      // dailyNewLimit) so changing the setting changes the topic list and the
      // activity. When a stored pool exists but is smaller than the target (for
      // example, existing users whose history predates this change), the pool is
      // expanded up to the target so the setting takes effect for them too. An
      // explicitly stored pool at or above the target is used as-is and never
      // shrunk.
      const target = Math.max(config.initialUnlockedCount, config.dailyNewLimit);
      let ids: readonly string[];
      if (stored === undefined) {
        // Fresh topic with no stored entry: create the pool at the target size.
        ids = initialUnlockedIds(group, target);
      } else if (stored.length > 0 && stored.length < target) {
        // Existing user whose stored pool predates the daily-new-limit change:
        // expand the non-empty pool up to the target so the setting takes effect.
        const storedSet = new Set(stored);
        const extras = sortByDifficulty(group)
          .filter((s) => !storedSet.has(s.id))
          .slice(0, target - stored.length);
        ids = [...stored, ...extras.map((s) => s.id)];
      } else {
        // Explicitly stored pool (including empty ones) is authoritative:
        // used as-is, never shrunk or expanded.
        ids = stored;
      }
      for (const sentenceId of ids) {
        const sentence = byId.get(sentenceId);
        if (sentence) {
          available.push(sentence);
        }
      }
    }
    return available;
  }

  private revealThrough(i: number): void {
    const needed = Math.min(i + 1 + LOOKAHEAD, this.lines().length);
    if (needed > this.revealed()) {
      this.revealed.set(needed);
    }
  }

  private scheduledQueue(rng: Rng): readonly Sentence[] {
    return buildSrsQueue({
      sentences: this.availableFor(this.settings.topicId()),
      progress: this.history.srsProgress(),
      now: this.clock.now(),
      config: this.settings.srsConfig(),
      rng,
      newIntroducedToday: this.history.newTodayIds(),
    });
  }

  private rebuildQueue(): void {
    const rng = this.rng() ?? this.random;
    this.queue.set(
      this.extraPractice()
        ? shuffle(this.availableFor(this.settings.topicId()), rng)
        : this.scheduledQueue(rng),
    );
    const total = this.lines().length;
    if (total === 0) {
      this.index.set(0);
      return;
    }
    if (this.index() >= total) {
      this.index.set(total - 1);
    }
    if (this.revealed() > total) {
      this.revealed.set(total);
    }
  }

  private resetProgress(): void {
    this.index.set(0);
    this.spoken.set(new Set<number>());
    this.revealed.set(Math.min(FIRST_PAGE, this.lines().length));
  }
}
