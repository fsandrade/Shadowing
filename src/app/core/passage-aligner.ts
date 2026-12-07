import { normalizeSpeech, starsFor } from './scoring';

export interface PassageProgress {
  readonly cursor: number;                    // sentence currently being read
  readonly offset: number;                    // next target word to search from in that sentence
  readonly furthest: number;                  // highest sentence index with a match; -1 before any
  readonly heard: number;                     // transcript tokens already consumed
  readonly matched: ReadonlyMap<number, readonly string[]>;
}

export interface SentenceReading {
  readonly index: number;
  readonly text: string;
  readonly stars: number | null;   // null when unread or unscorable
  readonly read: boolean;
}

export interface PassageReading {
  readonly sentences: readonly SentenceReading[];
  readonly reached: number;        // 0..lines.length
  readonly total: number;
  readonly average: number | null; // one decimal, scored sentences only
}

const FOLLOW_WINDOW = 8;
const MAX_JUMP = 2;

const normalizedLines = new WeakMap<readonly string[], readonly (readonly string[])[]>();

function targetsOf(lines: readonly string[]): readonly (readonly string[])[] {
  let target = normalizedLines.get(lines);
  if (!target) {
    target = lines.map((line) => normalizeSpeech(line));
    normalizedLines.set(lines, target);
  }
  return target;
}

export function createPassageProgress(): PassageProgress {
  return {
    cursor: 0,
    offset: 0,
    furthest: -1,
    heard: 0,
    matched: new Map<number, readonly string[]>(),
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
  const end = final ? spoken.length : Math.max(0, spoken.length - 1);

  let cursor = progress.cursor;
  let offset = progress.offset;
  let furthest = progress.furthest;
  const matched = new Map(progress.matched);
  const heard = Math.max(progress.heard, end);

  // A line with no normalised tokens can never be matched. Step over it so a
  // non-Latin or symbol-only sentence cannot hide the next speakable one.
  const skipEmpty = () => {
    while (cursor < target.length && target[cursor].length === 0) {
      cursor += 1;
      offset = 0;
    }
  };

  skipEmpty();

  for (const token of spoken.slice(progress.heard, end)) {
    skipEmpty();
    if (cursor >= target.length) { continue; }
    let hit = target[cursor].indexOf(token, offset);
    if (hit >= offset + FOLLOW_WINDOW) { hit = -1; }

    if (hit < 0) {
      for (let jump = 1; jump <= MAX_JUMP && cursor + jump < target.length; jump++) {
        const at = target[cursor + jump].indexOf(token);
        if (at >= 0) { cursor += jump; offset = at; hit = at; break; }
      }
    }
    if (hit < 0) { continue; }

    matched.set(cursor, [...(matched.get(cursor) ?? []), token]);
    offset = hit + 1;
    furthest = Math.max(furthest, cursor);
    if (offset >= target[cursor].length) { cursor += 1; offset = 0; }
  }

  return { cursor, offset, furthest, heard, matched };
}

export function readPassage(
  lines: readonly string[],
  progress: PassageProgress,
): PassageReading {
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
    const stars = matched.length ? (starsFor(text, matched.join(' ')) ?? 0) : 0;
    return { index, text, stars, read: true };
  });
  const scored = sentences.filter((s) => s.stars !== null);
  const average = scored.length
    ? Math.round((scored.reduce((sum, s) => sum + (s.stars ?? 0), 0) / scored.length) * 10) / 10
    : null;
  return { sentences, reached, total: lines.length, average };
}
