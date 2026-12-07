export type PracticeKind = 'speaking' | 'dictation' | 'reading';

export type PracticeSource = 'catalog' | 'custom';

export interface Kind {
  readonly id: PracticeKind;
  readonly name: string;
  readonly blurb: string;
  readonly needsMicrophone: boolean;
}

export const KINDS: readonly Kind[] = [
  {
    id: 'speaking',
    name: 'Speaking',
    blurb: 'Say each sentence out loud and have it scored.',
    needsMicrophone: true,
  },
  {
    id: 'dictation',
    name: 'Dictation',
    blurb: 'Listen, type what you hear, and check it word by word.',
    needsMicrophone: false,
  },
  {
    id: 'reading',
    name: 'Reading',
    blurb: 'Read a whole passage out loud; the app follows along.',
    needsMicrophone: true,
  },
];

export function kindById(id: string | null | undefined): Kind | null {
  return KINDS.find((k) => k.id === id) ?? null;
}
