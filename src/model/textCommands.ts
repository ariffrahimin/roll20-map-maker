import type { Command } from './history';
import { notesOf, NUMBER_MAX, type TextKind } from './texts';
import type { MapDoc, MapName, MapNote, TextList } from './types';

/** Changes the two lists. What was there comes back whole with undo; a list without anything in it and without a mark goes. */
function change(label: string, f: (kind: TextKind, list: TextList<MapName | MapNote>) => TextList<MapName | MapNote>): Command {
  let before: Pick<MapDoc, TextKind> = {};
  const put = (d: MapDoc, lists: Pick<MapDoc, TextKind>) => {
    for (const kind of ['names', 'notes'] as const) {
      const list = lists[kind] as (TextList<MapName> & TextList<MapNote>) | undefined;
      if (list) d[kind] = list; else delete d[kind];
    }
  };
  return {
    label,
    do: (d) => {
      before = { names: d.names, notes: d.notes };
      const next = (kind: TextKind) => {
        const { items, hidden, locked } = f(kind, d[kind] ?? { items: [] });
        return items.length || hidden || locked ? { ...(hidden && { hidden }), ...(locked && { locked }), items } : undefined;
      };
      put(d, { names: next('names'), notes: next('notes') } as Pick<MapDoc, TextKind>);
    },
    undo: (d) => put(d, before),
  };
}

export function addTexts(names: MapName[], notes: MapNote[], label = names.length ? 'Add name' : 'Add note'): Command {
  return change(label, (kind, list) => ({ ...list, items: [...list.items, ...(kind === 'names' ? names : notes)] }));
}

const patched = (label: string, of: TextKind, id: string, patch: object): Command =>
  change(label, (kind, list) => (kind === of ? { ...list, items: list.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) } : list));

export const updateName = (id: string, patch: Partial<Omit<MapName, 'id'>>): Command => patched('Change name', 'names', id, patch);
/** Puts names and notes elsewhere, a name also turned, all as one change. */
export const placeTexts = (to: ReadonlyMap<string, Pick<MapNote, 'pos'> & Partial<Pick<MapName, 'rotation'>>>, label = 'Move'): Command =>
  change(label, (_kind, list) => (list.items.some((x) => to.has(x.id)) ? { ...list, items: list.items.map((x) => (to.has(x.id) ? { ...x, ...to.get(x.id) } : x)) } : list));

export const updateNote = (id: string, patch: Partial<Pick<MapNote, 'pos' | 'title' | 'text'>>): Command => patched('Change note', 'notes', id, patch);

/** Gives a note this number; one that has it gets this one's. Null when it is no number for a note, or the note has it already. */
export function setNoteNumber(doc: MapDoc, id: string, number: number): Command | null {
  const note = notesOf(doc).find((n) => n.id === id);
  if (!note || note.number === number || !Number.isInteger(number) || number < 1 || number > NUMBER_MAX) return null;
  const old = note.number;
  return change('Change note', (kind, list) => (kind === 'names' ? list : {
    ...list, items: (list.items as MapNote[]).map((n) => (n.id === id ? { ...n, number } : n.number === number ? { ...n, number: old } : n)),
  }));
}

export function deleteTexts(ids: string[], label = 'Delete'): Command {
  const gone = new Set(ids);
  return change(label, (_kind, list) => ({ ...list, items: list.items.filter((x) => !gone.has(x.id)) }));
}

/** Hides or locks all names or all notes, as a layer is. */
export function setTextFlag(of: TextKind, flag: 'hidden' | 'locked', on: boolean): Command {
  const label = flag === 'hidden' ? (on ? 'Hide layer' : 'Show layer') : (on ? 'Lock layer' : 'Unlock layer');
  return change(label, (kind, list) => (kind === of ? { ...list, [flag]: on } : list));
}
