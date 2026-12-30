import { isOpen, itemLayer, lightsLayer, roofsLayer, wallsLayer } from './layers';
import { openingById } from './openings';
import { roofGroups } from './roofs';
import { namesOf, notesOf, textRow } from './texts';
import type { MapDoc } from './types';

/** The ids that still name something on the map (object, wall, door, window or opening, light, scatter area, path, roof, name or note) on a visible, unlocked layer, in order. */
export function pruneSelection(doc: MapDoc, ids: string[]): string[] {
  const live = new Set<string>();
  for (const list of [doc.objects, doc.scatter ?? [], doc.paths ?? []]) for (const x of list) if (isOpen(itemLayer(doc, x))) live.add(x.id);
  if (isOpen(wallsLayer(doc))) {
    for (const w of doc.walls) live.add(w.id);
    for (const id of ids) if (openingById(doc, id)) live.add(id);
  }
  if (isOpen(lightsLayer(doc))) for (const l of doc.lights) live.add(l.id);
  if (isOpen(roofsLayer(doc))) for (const g of roofGroups(doc)) live.add(g.id);
  if (isOpen(textRow(doc, 'names'))) for (const n of namesOf(doc)) live.add(n.id);
  if (isOpen(textRow(doc, 'notes'))) for (const n of notesOf(doc)) live.add(n.id);
  return ids.filter((id) => live.has(id));
}
