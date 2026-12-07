import { normalizeSpeech } from './scoring';

export interface PassageProgress {
  readonly cursor: number;                    // sentence currently being read
  readonly offset: number;                    // next target word to search from in that sentence
  readonly furthest: number;                  // highest sentence index with a match; -1 before any
  readonly heard: number;                     // transcript tokens already consumed
  readonly matched: ReadonlyMap<number, readonly string[]>;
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
