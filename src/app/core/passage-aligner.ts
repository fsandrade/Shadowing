import { normalizeSpeech, starsFor } from './scoring';

/**
 * The last word of an interim transcript is provisional: the recognizer can
 * still revise it. We apply it so the highlight advances as soon as the reader
 * speaks the last word of a sentence, but remember enough to undo it if the
 * word changes.
 */
export interface PendingWord {
  readonly index: number; // token index in the transcript
  readonly token: string; // normalized token that was applied
  readonly sentence: number; // sentence it matched; -1 if it matched none
  readonly cursorBefore: number; // state immediately before it was applied
  readonly offsetBefore: number;
  readonly furthestBefore: number;
}

export interface PassageProgress {
  readonly cursor: number; // sentence currently being read
  readonly offset: number; // next target word to search from in that sentence
  readonly furthest: number; // highest sentence index with a match; -1 before any
  readonly heard: number; // stable transcript tokens already consumed
  readonly matched: ReadonlyMap<number, readonly string[]>;
  readonly pending: PendingWord | null; // provisional last interim word, if any
}

export interface SentenceReading {
  readonly index: number;
  readonly text: string;
  readonly stars: number | null; // null when unread or unscorable
  readonly read: boolean;
}

export interface PassageReading {
  readonly sentences: readonly SentenceReading[];
  readonly reached: number; // 0..lines.length
  readonly total: number;
  readonly average: number | null; // one decimal, scored sentences only
}

const FOLLOW_WINDOW = 8;
const MAX_JUMP = 2;
// Character bigram Dice-coefficient threshold for treating a misrecognized
// word as a substitution of a target word. 0.72 tolerates typos like
// "beautifol" → "beautiful" but rejects clearly different words.
const SUBSTITUTION_THRESHOLD = 0.72;
// At most this many substitutions per sentence are tolerated, so a run of
// misrecognitions cannot silently swallow an entire sentence.
const MAX_SUBSTITUTIONS_PER_SENTENCE = 2;

const normalizedLines = new WeakMap<readonly string[], readonly (readonly string[])[]>();

function targetsOf(lines: readonly string[]): readonly (readonly string[])[] {
  let target = normalizedLines.get(lines);
  if (!target) {
    target = lines.map((line) => normalizeSpeech(line));
    normalizedLines.set(lines, target);
  }
  return target;
}

// Character bigram Dice coefficient: two words are similar when they share
// most of their two-character sequences. Short words must match exactly.
function wordIsSimilar(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  if (a.length < 4 || b.length < 4) {
    return false;
  }
  const aBigrams = new Set<string>();
  for (let i = 0; i < a.length - 1; i++) {
    aBigrams.add(a.slice(i, i + 2));
  }
  let common = 0;
  for (let i = 0; i < b.length - 1; i++) {
    if (aBigrams.has(b.slice(i, i + 2))) {
      common += 1;
    }
  }
  const total = aBigrams.size + Math.max(0, b.length - 1);
  return total > 0 && (2 * common) / total >= SUBSTITUTION_THRESHOLD;
}

// Counts how many of the words matched to a sentence are substitutions —
// transcript tokens that do not appear verbatim in the target sentence.
function substitutionCount(
  sentence: number,
  matched: Map<number, readonly string[]>,
  target: readonly (readonly string[])[],
): number {
  const words = matched.get(sentence) ?? [];
  const targetWords = target[sentence];
  let subs = 0;
  for (const w of words) {
    if (!targetWords.includes(w)) {
      subs += 1;
    }
  }
  return subs;
}

export function createPassageProgress(): PassageProgress {
  return {
    cursor: 0,
    offset: 0,
    furthest: -1,
    heard: 0,
    matched: new Map<number, readonly string[]>(),
    pending: null,
  };
}

export function followPassage(
  progress: PassageProgress,
  lines: readonly string[],
  transcript: string,
  final = false,
): PassageProgress {
  const target = targetsOf(lines);
  const spoken = normalizeSpeech(transcript);

  let cursor = progress.cursor;
  let offset = progress.offset;
  let furthest = progress.furthest;
  const matched = new Map(progress.matched);
  let heard = progress.heard;
  let pending = progress.pending;
  const startCursor = progress.cursor;

  // A line with no normalised tokens can never be matched. Step over it so a
  // non-Latin or symbol-only sentence cannot hide the next speakable one.
  const skipEmpty = () => {
    while (cursor < target.length && target[cursor].length === 0) {
      cursor += 1;
      offset = 0;
    }
  };

  const apply = (token: string): number => {
    skipEmpty();
    if (cursor >= target.length) {
      return -1;
    }

    let hit = target[cursor].indexOf(token, offset);
    if (hit >= offset + FOLLOW_WINDOW) {
      hit = -1;
    }

    // Tolerate misrecognized words: when the exact token is not found in the
    // current sentence, try a fuzzy match against upcoming target words. This
    // lets "beautifol" stand in for "beautiful" without breaking the reading
    // flow. Substitutions are capped per sentence so a run of misrecognitions
    // cannot silently swallow the whole sentence.
    if (hit < 0) {
      const subs = substitutionCount(cursor, matched, target);
      if (subs < MAX_SUBSTITUTIONS_PER_SENTENCE) {
        const currentTarget = target[cursor];
        const end = Math.min(currentTarget.length, offset + FOLLOW_WINDOW);
        for (let j = offset; j < end; j++) {
          if (wordIsSimilar(token, currentTarget[j])) {
            hit = j;
            break;
          }
        }
      }
    }

    // The token may match a future sentence (lookahead jump). Record it there
    // for scoring, but do not move the highlight cursor unless the current
    // sentence is empty or already finished.
    let matchedCursor = cursor;
    if (hit < 0) {
      for (let jump = 1; jump <= MAX_JUMP && cursor + jump < target.length; jump++) {
        const at = target[cursor + jump].indexOf(token);
        if (at >= 0) {
          matchedCursor = cursor + jump;
          hit = at;
          break;
        }
      }
    }
    if (hit < 0) {
      return -1;
    }

    matched.set(matchedCursor, [...(matched.get(matchedCursor) ?? []), token]);
    if (matchedCursor === cursor) {
      offset = hit + 1;
      if (offset >= target[cursor].length) {
        cursor += 1;
        offset = 0;
      }
    }
    furthest = Math.max(furthest, matchedCursor);
    return matchedCursor;
  };

  // Allow a small slip so one mispronounced/missing word (especially the last
  // word) doesn't freeze the highlight. A short sentence is only forgiven once
  // the reader has clearly moved on to a later one, so an accidental lookahead
  // match cannot yank the highlight out of a sentence still being read.
  const closeEnough = (sentence: number): boolean => {
    const currentTarget = target[sentence];
    const currentMatched = matched.get(sentence) ?? [];
    if (currentMatched.length >= currentTarget.length) {
      return true;
    }
    const missing = currentTarget.length - currentMatched.length;
    const allowed = Math.max(1, Math.ceil(currentTarget.length * 0.2));
    if (missing > allowed) {
      return false;
    }
    return furthest > sentence;
  };

  // Keep the highlight on the sentence being read:
  // - skip empty (non-speakable) lines;
  // - advance past fully-read / close-enough sentences;
  // - follow the user to a later sentence when the current one was skipped.
  //
  // `allowSkip` (only at the end of a take) lets the cursor jump straight to the
  // furthest sentence. During live reading a skipped sentence is followed one
  // at a time and only on a later update, so the highlight actually lands on
  // every sentence instead of racing over it — that gives the reader's words a
  // chance to match the sentence they are really reading.
  const settle = (allowSkip: boolean) => {
    let advanced = cursor !== startCursor;
    while (cursor < target.length) {
      const currentTarget = target[cursor];
      if (currentTarget.length === 0) {
        cursor += 1;
        offset = 0;
        advanced = true;
        continue;
      }
      const currentMatched = matched.get(cursor) ?? [];
      if (closeEnough(cursor)) {
        cursor += 1;
        offset = 0;
        advanced = true;
        continue;
      }
      if (currentMatched.length === 0 && furthest > cursor && (allowSkip || !advanced)) {
        cursor = allowSkip ? furthest : cursor + 1;
        offset = 0;
        advanced = true;
        continue;
      }
      break;
    }
  };

  // Reconcile the provisional word from the previous call. If the recognizer
  // revised it in place, undo its match and replay it; if it is now followed by
  // more words (or the take ended), it is settled and can be kept.
  if (pending) {
    const current = pending.index < spoken.length ? spoken[pending.index] : undefined;
    const changed = current !== pending.token;
    const stillLast = !final && pending.index === spoken.length - 1;

    if (!changed && stillLast) {
      return progress;
    }

    if (changed || pending.index >= spoken.length) {
      cursor = pending.cursorBefore;
      offset = pending.offsetBefore;
      furthest = pending.furthestBefore;
      heard = Math.min(pending.index, spoken.length);
      if (pending.sentence >= 0) {
        const words = matched.get(pending.sentence);
        if (words) {
          const copy = words.slice();
          const at = copy.lastIndexOf(pending.token);
          if (at >= 0) {
            copy.splice(at, 1);
          }
          if (copy.length) {
            matched.set(pending.sentence, copy);
          } else {
            matched.delete(pending.sentence);
          }
        }
      }
    } else {
      // Unchanged and now followed by another word (or the take is final):
      // keep its match and resume after it.
      heard = Math.max(heard, pending.index + 1);
    }
    pending = null;
  }

  // Process only the stable words. The trailing interim word stays provisional
  // so a revision can replace it, but it is still applied below so the
  // highlight advances as soon as the reader speaks it. Settling happens after
  // the provisional word so tolerance never skips over a word that is about to
  // be applied.
  const start = heard;
  const stableEnd = final ? spoken.length : Math.max(0, spoken.length - 1);
  skipEmpty();
  for (let i = start; i < stableEnd; i++) {
    apply(spoken[i]);
  }
  heard = Math.max(start, stableEnd);

  let provisional: PendingWord | null = null;
  if (!final && spoken.length > 0 && stableEnd >= start) {
    const index = spoken.length - 1;
    const token = spoken[index];
    const cursorBefore = cursor;
    const offsetBefore = offset;
    const furthestBefore = furthest;
    const sentence = apply(token);
    provisional = { index, token, sentence, cursorBefore, offsetBefore, furthestBefore };
  }
  settle(final);
  pending = provisional;

  return { cursor, offset, furthest, heard, matched, pending };
}

export function readPassage(lines: readonly string[], progress: PassageProgress): PassageReading {
  const reached = progress.furthest + 1;
  const sentences = lines.map((text, index): SentenceReading => {
    if (index > progress.furthest) {
      return { index, text, stars: null, read: false };
    }
    const target = normalizeSpeech(text);
    if (!target.length) {
      return { index, text, stars: null, read: true };
    }
    const matched = progress.matched.get(index) ?? [];
    const stars = matched.length ? starsFor(text, matched.join(' ')) : 0;
    return { index, text, stars, read: true };
  });
  const scored = sentences.filter((s) => s.stars !== null);
  const average = scored.length
    ? Math.round((scored.reduce((sum, s) => sum + (s.stars ?? 0), 0) / scored.length) * 10) / 10
    : null;
  return { sentences, reached, total: lines.length, average };
}
