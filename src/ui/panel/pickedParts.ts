import { deleteItems } from '../../model/deleteItems';
import { STARTER_TRAPS } from '../../assets/starterArt';
import { hideFromPlayers, isGmItem, showToPlayers } from '../../model/gmLayer';
import { wholeRooms } from '../../model/wholeRooms';
import { roofGroupById } from '../../model/roofs';
import { newId } from '../../editor/tools/tool';
import type { PlacedObject } from '../../model/types';
import { h } from '../dom';
import { namesOf, notesOf } from '../../model/texts';
import type { Panel } from './fields';

/** Says that players will see a trap; `inRoom` when a whole room is picked, whose panel can't hide it. */
export function trapNote(p: Panel, objs: PlacedObject[], inRoom = false): HTMLElement | null {
  const n = objs.filter((x) => STARTER_TRAPS.has(x.asset) && !isGmItem(p.app.doc, x)).length;
  const text = !inRoom ? 'Players will see this.' : n === 1 ? 'Players will see the trap in here. Pick the trap to hide it.' : 'Players will see the traps in here. Pick a trap to hide it.';
  return n ? h('p.hint', { dataset: { trapNote: '' } }, text) : null;
}

/** "Only for the GM", or "Show to players" when all of it is: for objects, scatter areas and paths that are picked. */
export function gmButton(p: Panel): HTMLElement | null {
  const { app } = p, doc = app.doc, ids = app.selected();
  const items = [...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])].filter((x) => ids.includes(x.id));
  if (!items.length || wholeRooms(doc, ids)) return null;
  const secret = items.every((x) => isGmItem(doc, x));
  return h('button', {
    type: 'button', dataset: { action: 'gm-only' }, title: secret ? 'Move it to a layer that players see' : 'Move it to a layer that stays out of what players get',
    onclick: () => {
      const c = (secret ? showToPlayers : hideFromPlayers)(app.doc, items.map((x) => x.id), newId);
      if ('notice' in c) app.notify(c.notice, c.blocked);
      else p.apply(c);
    },
  }, secret ? 'Show to players' : 'Only for the GM');
}

/** Deletes what `ids` name and clears the selection, or says why it can't and keeps it. */
export function remove(p: Panel, ids: string[]): void {
  const { app } = p;
  // A name without a letter yet was never on the map.
  if (app.writing.dropEmpty()) return;
  const c = deleteItems(app.doc, ids, newId);
  if (c && 'notice' in c) return app.notify(c.notice, c.blocked);
  if (c) app.applyPlaced({ command: c, ids: [], ground: [] });
  else app.select([]);
}

/** How many of each kind of thing `ids` name, leaving out kinds without any. */
export function kindsAmong(p: Panel, ids: string[]): [number, string][] {
  const doc = p.app.doc, among = (list: { id: string }[]) => list.filter((x) => ids.includes(x.id)).length;
  const counts: [number, string][] = [
    [among(doc.objects), 'object'], [among(doc.walls), 'wall'], [among(doc.paths ?? []), 'path'], [among(doc.lights), 'light'],
    [among(doc.scatter ?? []), 'scatter area'], [ids.filter((id) => roofGroupById(doc, id)).length, 'roof'],
    [among(namesOf(doc)), 'name'], [among(notesOf(doc)), 'note'],
  ];
  return counts.filter(([n]) => n);
}

export const summaryOf = (kinds: [number, string][]) => h('p', { dataset: { selectionSummary: '' } }, kinds.map(([n, what]) => `${n} ${what}${n > 1 ? 's' : ''}`).join(', '));
export const trapNoteFor = (p: Panel, ids: string[], inRoom = false) => trapNote(p, p.app.doc.objects.filter((o) => ids.includes(o.id)), inRoom);
/** "Save to Library…", for rooms and for several things that can be copied; a single thing has it in the Edit menu. */
export function saveButton(p: Panel, ids: string[]): HTMLElement | null {
  const { app } = p, can = ids.filter((id) => !roofGroupById(app.doc, id) && !app.doc.scatter?.some((a) => a.id === id));
  if (ids.length < 2 || !can.length) return null;
  return h('button', { type: 'button', title: 'Keep it for every map', dataset: { action: 'save-room' }, onclick: () => app.saveToLibrary() }, 'Save to Library…');
}
/** Delete for everything picked, as its key does it. */
export const deleteButton = (p: Panel, ids: string[]) => h('button.danger', { type: 'button', title: p.app.keys.title('Delete', 'delete'), dataset: { action: 'delete-selection' }, onclick: () => remove(p, ids) }, 'Delete');
