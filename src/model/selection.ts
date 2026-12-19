import { isOpen, itemLayer, lightsLayer, roofsLayer, wallsLayer } from './layers';
import { roofGroups } from './roofs';
import type { MapDoc } from './types';

/** The ids that still name something on the map (object, wall, light, scatter area, path or roof) on a visible, unlocked layer, in order. */
export function pruneSelection(doc: MapDoc, ids: string[]): string[] {
  const live = new Set<string>();
  for (const list of [doc.objects, doc.scatter ?? [], doc.paths ?? []]) for (const x of list) if (isOpen(itemLayer(doc, x))) live.add(x.id);
  if (isOpen(wallsLayer(doc))) for (const w of doc.walls) live.add(w.id);
  if (isOpen(lightsLayer(doc))) for (const l of doc.lights) live.add(l.id);
  if (isOpen(roofsLayer(doc))) for (const g of roofGroups(doc)) live.add(g.id);
  return ids.filter((id) => live.has(id));
}
