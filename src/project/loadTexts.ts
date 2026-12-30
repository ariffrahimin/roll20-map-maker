import { Color } from 'pixi.js';
import { cutText, LETTERINGS, NAME_MAX, NAME_SIZE, NEW_NAME, NOTE_MAX, nextNumbers, TITLE_MAX } from '../model/texts';
import type { Lettering, MapDoc, MapName, MapNote, Vec2 } from '../model/types';

/** Higher numbers than the GM can type are kept: a map can have more notes than those. */
const LARGEST_NUMBER = 99_999;

/** A colour as '#rrggbb'; that of a new name when it is none. */
function hex(raw: any): string {
  try {
    return typeof raw === 'string' ? new Color(raw).toHex() : NEW_NAME.color;
  } catch {
    return NEW_NAME.color;
  }
}

const textOf = (raw: unknown, max: number): string => (typeof raw === 'string' ? cutText(raw.replace(/\r\n?/g, '\n'), max) : '');

/**
 * Reads the names and notes that `raw`, a map.json, has. What they lack is put right, and one without a place, or a
 * name without a text, is left out: they never keep a map from opening. Called last, as no id may be there twice.
 */
export function loadTexts(doc: MapDoc, raw: any): void {
  const used = new Set([doc.objects, doc.walls, doc.lights, doc.scatter ?? [], doc.paths ?? []].flatMap((list) => list.map((x: { id: string }) => x.id)));
  const idOf = (id: unknown): string => {
    const own = typeof id === 'string' && id && !used.has(id) ? id : crypto.randomUUID();
    used.add(own);
    return own;
  };
  const placed = (list: any): any[] => (Array.isArray(list?.items) ? list.items.filter((x: any) => Number.isFinite(x?.pos?.x) && Number.isFinite(x?.pos?.y)) : []);
  const pos = ({ pos: { x, y } }: { pos: Vec2 }): Vec2 => ({ x, y });
  const marks = (list: any) => ({ ...(list?.hidden === true && { hidden: true }), ...(list?.locked === true && { locked: true }) });
  const put = <K extends 'names' | 'notes'>(kind: K, items: NonNullable<MapDoc[K]>['items']) => {
    const list = { ...marks(raw[kind]), items };
    if (items.length || list.hidden || list.locked) doc[kind] = list as MapDoc[K];
  };
  delete doc.names;
  delete doc.notes;

  put('names', placed(raw.names).filter((x) => typeof x.text === 'string' && x.text.trim()).map((x): MapName => ({
    id: idOf(x.id), pos: pos(x), text: textOf(x.text, NAME_MAX),
    // No `Object.hasOwn`: macOS 11's WebKit lacks it.
    letters: Object.keys(LETTERINGS).includes(x.letters) ? x.letters as Lettering : NEW_NAME.letters,
    size: Number.isFinite(x.size) ? Math.min(NAME_SIZE.max, Math.max(NAME_SIZE.min, x.size)) : NEW_NAME.size,
    color: hex(x.color),
    rotation: Number.isFinite(x.rotation) ? x.rotation : 0,
  })));

  const taken = new Set<number>();
  const notes = placed(raw.notes).map((x): MapNote => {
    const ok = Number.isInteger(x.number) && x.number > 0 && x.number <= LARGEST_NUMBER && !taken.has(x.number);
    if (ok) taken.add(x.number);
    return { id: idOf(x.id), pos: pos(x), number: ok ? x.number : 0, title: textOf(x.title, TITLE_MAX).replace(/\s*\n\s*/g, ' '), text: textOf(x.text, NOTE_MAX) };
  });
  const lost = notes.filter((n) => !n.number), free = nextNumbers({ notes: { items: notes } }, lost.length);
  lost.forEach((n, i) => (n.number = free[i]));
  put('notes', notes);
}
