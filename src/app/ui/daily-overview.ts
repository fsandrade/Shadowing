import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { sentencesIn } from '../core/catalog';
import { HistoryService } from '../data/history-service';
import { CATALOG } from '../state/catalog-token';
import { PracticeStore } from '../state/practice-store';
import { SettingsStore } from '../state/settings-store';

@Component({
  selector: '[appDailyOverview]',
  host: { class: 'panel daily-overview' },
  templateUrl: './daily-overview.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DailyOverview {
  private readonly catalog = inject(CATALOG);
  private readonly history = inject(HistoryService);
  private readonly practice = inject(PracticeStore);
  protected readonly settings = inject(SettingsStore);

  readonly topicId = input<string | null>(null);

  private readonly progress = computed(() => this.history.srsProgress());

  // srsStats reads storage directly; the progress signal keeps this in step with refreshes.
  protected readonly stats = computed(() => {
    this.progress();
    return this.history.srsStats();
  });

  protected readonly counts = computed(() => this.practice.countsFor(this.topicId()));
  protected readonly newToday = computed(() => {
    const introduced = this.history.newTodayIds();
    const topicId = this.topicId();
    if (topicId === null) { return introduced.size; }
    const ids = new Set(sentencesIn(this.catalog, topicId).map((s) => s.id));
    let count = 0;
    for (const id of introduced) {
      if (ids.has(id)) { count += 1; }
    }
    return count;
  });

  private readonly reviews = computed(() => {
    const ids = new Set(sentencesIn(this.catalog, this.topicId()).map((s) => s.id));
    const now = Date.now();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let due = 0;
    let overdue = 0;
    for (const [id, record] of this.progress()) {
      if (!ids.has(id) || record.state !== 'review' || record.dueAt > now) { continue; }
      if (record.dueAt < today.getTime()) { overdue += 1; } else { due += 1; }
    }
    return { due, overdue };
  });

  protected readonly workload = computed(() => this.reviews().due + this.reviews().overdue);

  protected readonly retention = computed(() => {
    const rate = this.stats().retentionRate;
    return rate === null ? '—' : `${Math.round(rate * 100)}%`;
  });
}
