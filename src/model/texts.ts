import type { Lettering, MapDoc, MapName, MapNote, NameLook, TextList } from './types';

/** How many letters a name, a note's title and its text may have. */
export const NAME_MAX = 120, TITLE_MAX = 120, NOTE_MAX = 4000;
/** How high the letters of a name may be, in squares. */
export const NAME_SIZE = { min: 0.3, max: 6, step: 0.1 };
/** The highest number the GM can give a note. */
export const NUMBER_MAX = 999;

/** The colours offered for names: parchment, ink, red, water and forest. */
export const NAME_COLORS = ['#f7ecd2', '#2a1c10', '#8d2b1f', '#123c55', '#2f5a2c'] as const;
export const LETTERINGS: Readonly<Record<Lettering, string>> = { storybook: 'Storybook', carved: 'Carved', 'old-script': 'Old script', 'by-hand': 'By hand', plain: 'Plain' };
/** What the first name has. */
export const NEW_NAME: Readonly<NameLook> = { letters: 'storybook', size: 1, color: NAME_COLORS[0], rotation: 0 };

export type TextKind = 'names' | 'notes';

/** Stands for the list where a layer is asked for: whether it is hidden or locked, and its name in messages. */
export interface TextRow {
  id: 'text:names' | 'text:notes';
  name: 'Names' | 'Notes';
  hidden?: boolean;
  locked?: boolean;
}

export function textRow(doc: Pick<MapDoc, TextKind>, kind: TextKind): TextRow {
  const list: TextList<unknown> | undefined = doc[kind];
  return { id: `text:${kind}`, name: kind === 'names' ? 'Names' : 'Notes', ...(list?.hidden && { hidden: true }), ...(list?.locked && { locked: true }) };
}

/** The second line of its row in the Layers panel. */
export function rowSummary(doc: Pick<MapDoc, TextKind>, kind: TextKind): string {
  const list: TextList<unknown> | undefined = doc[kind], n = list?.items.length ?? 0;
  if (list?.hidden) return 'Hidden · left out of export';
  const what = `${n} ${n === 1 ? kind.slice(0, -1) : kind}`;
  if (kind === 'notes') return `Only for the GM · ${n ? what : 'empty'}`;
  return n ? what : 'Empty';
}

export const namesOf = (doc: Pick<MapDoc, 'names'>): MapName[] => doc.names?.items ?? [];
export const notesOf = (doc: Pick<MapDoc, 'notes'>): MapNote[] => doc.notes?.items ?? [];

/** Numbers for `count` new notes: the highest there is and one more, and so on; past the last one the lowest that are free. */
export function nextNumbers(doc: Pick<MapDoc, 'notes'>, count: number): number[] {
  const used = new Set(notesOf(doc).map((n) => n.number)), out: number[] = [];
  let next = Math.max(0, ...used) + 1, low = 1;
  while (out.length < count) {
    if (next > NUMBER_MAX) while (low <= NUMBER_MAX && used.has(low)) low++;
    const n = next > NUMBER_MAX && low <= NUMBER_MAX ? low : next++;
    used.add(n);
    out.push(n);
  }
  return out;
}

/** Half the height of a note's mark, in squares. */
export const NOTE_R = 0.34;
/** The size of a note's mark, in squares: a disc, wider with more digits. */
export function noteBox(number: number): { w: number; h: number } {
  return { w: Math.max(NOTE_R * 2, String(number).length * 0.21 + 0.3), h: NOTE_R * 2 };
}

let segmenter: Intl.Segmenter | undefined;
/** Made when first asked for: the oldest WebKits lack it, and the app must still start there. */
const segments = (text: string) => (segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })).segment(text);

/** How many letters there are, as `cutText` counts them. */
export function lettersIn(text: string): number {
  let n = 0;
  for (const _ of segments(text)) n++;
  return n;
}

/** The first `max` letters. What is written with several signs, such as an emoji, stays whole. */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  let n = 0;
  for (const { index } of segments(text)) if (n++ === max) return text.slice(0, index);
  return text;
}
