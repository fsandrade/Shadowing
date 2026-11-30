import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { PracticeStore } from '../state/practice-store';

@Component({
  selector: 'nav[appTopicList]',
  host: { class: 'decks', id: 'decks', 'aria-label': 'Choose a topic', tabindex: '-1' },
  templateUrl: './topic-list.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopicList {
  protected readonly practice = inject(PracticeStore);

  readonly selected = input<string | null>(null);
  readonly hasPick = input(false);
  readonly pick = output<string | null>();

  protected countLabel(topicId: string | null): string {
    const counts = this.practice.countsFor(topicId);
    const total = counts.fresh + counts.learning + counts.relearning + counts.review;
    return total === 0 ? 'Mastered' : `${total} left`;
  }
}
