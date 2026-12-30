import { textRow } from '../model/texts';
import type { Lettering, MapDoc, MapName, MapNote } from '../model/types';
import { SECRET, SECRET_EDGE } from './wallLayer';

/** Letters are laid out at this size and scaled, so that a name is the same at every zoom and in every picture. */
const EM = 100;
/** From line to line, and the edge round the letters, in parts of their size. */
const LINE = 1.05, EDGE = 0.14;

/** Source Sans has the letters that the others lack, and the computer's own typefaces the rest. */
const FACES: Readonly<Record<Lettering, string>> = {
  storybook: 'italic 600 100px "EB Garamond", "Source Sans 3", sans-serif',
  carved: '700 100px "Cinzel", "Source Sans 3", sans-serif',
  'old-script': '400 100px "Uncial Antiqua", "Source Sans 3", sans-serif',
  'by-hand': '700 100px "Caveat", "Source Sans 3", sans-serif',
  plain: '600 100px "Source Sans 3", sans-serif',
};

type Texts = Pick<MapDoc, 'names' | 'notes'>;
const shownNames = (doc: Texts): MapName[] => (doc.names && !doc.names.hidden ? doc.names.items : []);
const shownNotes = (doc: Texts): MapNote[] => (doc.notes && !doc.notes.hidden ? doc.notes.items : []);

/** The letters asked for so far, as the kind and the letter: each file of a typeface only holds some alphabets. */
const asked = new Set<string>();
/** What is still to be asked for, by kind. */
function lacking(doc: Texts): Map<Lettering, string> {
  const out = new Map<Lettering, string>();
  const need = (kind: Lettering, text: string) => {
    for (const c of text) if (!asked.has(kind + c)) out.set(kind, (out.get(kind) ?? '') + c);
  };
  for (const n of shownNames(doc)) need(n.letters, `${n.text}H`);
  for (const n of shownNotes(doc)) need('plain', String(n.number));
  return out;
}

/** Whether the names and numbers shown need letters that haven't been loaded. */
export const lettersMissing = (doc: Texts): boolean => lacking(doc).size > 0;

/** Loads the letters that the names and numbers shown need. Those that can't be are drawn with what there is. */
export async function loadLetters(doc: Texts): Promise<void> {
  await Promise.all([...lacking(doc)].map(async ([kind, text]) => {
    await document.fonts.load(FACES[kind], text).catch(() => {});
    for (const c of text) asked.add(kind + c);
    measured.clear();
  }));
}

let ruler: CanvasRenderingContext2D | null = null;
/** Half the width and height of the drawn letters, and how far below the middle the first line stands, all in parts of their size. */
interface Measured { halfW: number; halfH: number; first: number }
const measured = new Map<string, Measured>();

function dress(ctx: CanvasRenderingContext2D, kind: Lettering): void {
  ctx.font = FACES[kind];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  // Without this the letters would move to whole pixels.
  if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision';
}

function measure({ text, letters }: Pick<MapName, 'text' | 'letters'>): Measured {
  const key = `${letters}\n${text}`, known = measured.get(key);
  if (known) return known;
  ruler ??= document.createElement('canvas').getContext('2d')!;
  dress(ruler, letters);
  const lines = text.split('\n'), cap = ruler.measureText('H').actualBoundingBoxAscent / EM;
  // The capitals of all lines together stand in the middle.
  const first = cap / 2 - ((lines.length - 1) * LINE) / 2;
  let halfW = 0.25, halfH = (lines.length * LINE) / 2;
  lines.forEach((line, i) => {
    const m = ruler!.measureText(line), y = first + i * LINE;
    halfW = Math.max(halfW, m.actualBoundingBoxLeft / EM, m.actualBoundingBoxRight / EM);
    halfH = Math.max(halfH, m.actualBoundingBoxAscent / EM - y, m.actualBoundingBoxDescent / EM + y);
  });
  const made = { halfW, halfH, first };
  if (measured.size > 2000) measured.clear();
  measured.set(key, made);
  return made;
}

/** The drawn size of a name before it is turned, in squares, its edge included. */
export function nameBox(n: Pick<MapName, 'text' | 'letters' | 'size'>): { w: number; h: number } {
  const { halfW, halfH } = measure(n);
  return { w: (halfW * 2 + EDGE) * n.size, h: (halfH * 2 + EDGE) * n.size };
}

/** Half the height of a note's mark, in squares. */
const NOTE_R = 0.34;
/** The size of a note's mark, in squares: a disc, wider with more digits. */
export function noteBox(number: number): { w: number; h: number } {
  return { w: Math.max(NOTE_R * 2, String(number).length * 0.21 + 0.3), h: NOTE_R * 2 };
}

/** The colour round letters: dark round light ones, light round dark ones. */
export function edgeOf(color: string): '#1d140b' | '#fbf3df' {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#1d140b' : '#fbf3df';
}

/** Paints a name round 0,0, not turned. One unit of `ctx` is one square, as in all below. */
export function paintName(ctx: CanvasRenderingContext2D, n: Pick<MapName, 'text' | 'letters' | 'size' | 'color'>): void {
  const lines = n.text.split('\n'), { first } = measure(n);
  ctx.save();
  ctx.scale(n.size / EM, n.size / EM);
  dress(ctx, n.letters);
  ctx.lineJoin = 'round';
  ctx.lineWidth = EDGE * EM;
  ctx.strokeStyle = edgeOf(n.color);
  ctx.fillStyle = n.color;
  // Every edge first: that of one line mustn't lie on the letters of another.
  lines.forEach((line, i) => ctx.strokeText(line, 0, (first + i * LINE) * EM));
  lines.forEach((line, i) => ctx.fillText(line, 0, (first + i * LINE) * EM));
  ctx.restore();
}

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Paints a note's mark round 0,0. */
export function paintNumber(ctx: CanvasRenderingContext2D, number: number): void {
  const { w } = noteBox(number), size = 0.42;
  const pill = (r: number, color: number) => {
    const x = w / 2 - NOTE_R;
    ctx.beginPath();
    ctx.arc(-x, 0, r, Math.PI / 2, Math.PI * 1.5);
    ctx.arc(x, 0, r, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = css(color);
    ctx.fill();
  };
  pill(NOTE_R, SECRET_EDGE);
  pill(NOTE_R - 0.05, SECRET);
  ctx.save();
  ctx.scale(size / EM, size / EM);
  dress(ctx, 'plain');
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(number), 0, measure({ text: '0', letters: 'plain' }).first * EM);
  ctx.restore();
}

/** Paints the names and then the numbers that `doc` shows. Their letters have to be loaded. */
export function paintTexts(ctx: CanvasRenderingContext2D, doc: Texts): void {
  for (const n of shownNames(doc)) {
    ctx.save();
    ctx.translate(n.pos.x, n.pos.y);
    ctx.rotate((n.rotation * Math.PI) / 180);
    paintName(ctx, n);
    ctx.restore();
  }
  for (const n of shownNotes(doc)) {
    ctx.save();
    ctx.translate(n.pos.x, n.pos.y);
    paintNumber(ctx, n.number);
    ctx.restore();
  }
}

/** Whether all names, or all notes, are drawn. */
export const textsShown = (doc: Texts, kind: 'names' | 'notes'): boolean => !textRow(doc, kind).hidden;
