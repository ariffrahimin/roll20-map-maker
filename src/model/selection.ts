import type { MapDoc } from './types';

/** The ids that still name something on the map (object, wall, light, scatter area or path), in order. */
export function pruneSelection(doc: MapDoc, ids: string[]): string[] {
  const live = new Set<string>();
  for (const list of [doc.objects, doc.walls, doc.lights, doc.scatter ?? [], doc.paths ?? []]) for (const x of list) live.add(x.id);
  return ids.filter((id) => live.has(id));
}
