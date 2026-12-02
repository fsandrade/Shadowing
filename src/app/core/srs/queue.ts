import type { Sentence } from '../catalog';
import { localDay } from '../days';
import { shuffle, type Rng } from '../shuffle';
import type { SrsConfig, SrsProgress } from './types';

export function buildSrsQueue(input: {
  sentences: readonly Sentence[];
  progress: ReadonlyMap<string, SrsProgress>;
  now: number;
  config: SrsConfig;
  rng: Rng;
  newIntroducedToday: ReadonlySet<string>;
}): readonly Sentence[] {
  const { sentences, progress, now, config, rng, newIntroducedToday } = input;
  const reviews: Array<{ sentence: Sentence; dueAt: number }> = [];
  const steps: Array<{ sentence: Sentence; progress: SrsProgress }> = [];
  const freshByTopic = new Map<string, Sentence[]>();
  const introducedByTopic = new Map<string, number>();

  for (const sentence of sentences) {
    if (newIntroducedToday.has(sentence.id)) {
      introducedByTopic.set(
        sentence.topicId,
        (introducedByTopic.get(sentence.topicId) ?? 0) + 1,
      );
    }
    const record = progress.get(sentence.id);
    if (!record || record.state === 'new') {
      const fresh = freshByTopic.get(sentence.topicId) ?? [];
      fresh.push(sentence);
      freshByTopic.set(sentence.topicId, fresh);
    } else if (record.dueAt <= now) {
      if (record.state === 'review') {
        reviews.push({ sentence, dueAt: record.dueAt });
      } else {
        steps.push({ sentence, progress: record });
      }
    }
  }

  // Buckets appear in dueAt order; only same-day reviews get shuffled.
  const byDay = new Map<string, Sentence[]>();
  for (const { sentence, dueAt } of reviews.sort((a, b) => a.dueAt - b.dueAt)) {
    const day = localDay(new Date(dueAt));
    byDay.set(day, [...(byDay.get(day) ?? []), sentence]);
  }
  const orderedReviews = [...byDay.values()].flatMap((bucket) => shuffle(bucket, rng));

  const orderedSteps = steps
    .sort((a, b) => a.progress.dueAt - b.progress.dueAt
      || a.progress.learningStep - b.progress.learningStep
      || a.sentence.id.localeCompare(b.sentence.id))
    .map(({ sentence }) => sentence);

  const allowedNew: Sentence[] = [];
  for (const [topicId, fresh] of freshByTopic) {
    const introduced = introducedByTopic.get(topicId) ?? 0;
    const newLimit = Math.max(0, config.dailyNewLimit - introduced);
    allowedNew.push(...shuffle(fresh, rng).slice(0, newLimit));
  }

  return [...orderedReviews, ...orderedSteps, ...allowedNew];
}
