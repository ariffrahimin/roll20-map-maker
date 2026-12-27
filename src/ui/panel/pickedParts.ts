import { deleteItems } from '../../model/deleteItems';
import { STARTER_TRAPS } from '../../assets/starterArt';
import { roofGroupById } from '../../model/roofs';
import { newId } from '../../editor/tools/tool';
import type { PlacedObject } from '../../model/types';
import { h } from '../dom';
import type { Panel } from './fields';

export function trapNote(objs: PlacedObject[]): HTMLElement | null {
  return objs.some((x) => STARTER_TRAPS.has(x.asset))
    ? h('p.hint', { dataset: { trapNote: '' } }, 'Players will see this. To keep it secret, put it on its own layer and hide that layer before you export.') : null;
}

/** Deletes what `ids` name and clears the selection, or says why it can't and keeps it. */
export function remove(p: Panel, ids: string[]): void {
  const { app } = p;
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
  ];
  return counts.filter(([n]) => n);
}

export const summaryOf = (kinds: [number, string][]) => h('p', { dataset: { selectionSummary: '' } }, kinds.map(([n, what]) => `${n} ${what}${n > 1 ? 's' : ''}`).join(', '));
export const trapNoteFor = (p: Panel, ids: string[]) => trapNote(p.app.doc.objects.filter((o) => ids.includes(o.id)));
/** Delete for everything picked, as its key does it. */
export const deleteButton = (p: Panel, ids: string[]) => h('button.danger', { type: 'button', title: p.app.keys.title('Delete', 'delete'), dataset: { action: 'delete-selection' }, onclick: () => remove(p, ids) }, 'Delete');
