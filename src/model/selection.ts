import { isOpen, itemLayer, lightsLayer, wallsLayer } from './layers';
import type { MapDoc } from './types';

/** The ids that still name something on the map (object, wall, light, scatter area or path) on a visible, unlocked layer, in order. */
export function pruneSelection(doc: MapDoc, ids: string[]): string[] {
  const live = new Set<string>();
  for (const list of [doc.objects, doc.scatter ?? [], doc.paths ?? []]) for (const x of list) if (isOpen(itemLayer(doc, x))) live.add(x.id);
  if (isOpen(wallsLayer(doc))) for (const w of doc.walls) live.add(w.id);
  if (isOpen(lightsLayer(doc))) for (const l of doc.lights) live.add(l.id);
  return ids.filter((id) => live.has(id));
}
