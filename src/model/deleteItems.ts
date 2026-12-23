import { batch, deleteArea, deleteLight, deleteObjects, deletePath, deleteWall, setRoofMaterial } from './commands';
import type { Command } from './history';
import { pruneSelection } from './selection';
import type { MapDoc } from './types';

/** Deletes everything named in `ids` (roofs included) as one step, except on hidden or locked layers. Null when that is nothing. */
export function deleteItems(doc: MapDoc, ids: string[]): Command | null {
  const gone = new Set(pruneSelection(doc, ids));
  const cmds: Command[] = [];
  // First: it records the walls as they are, so it must run before any wall is deleted.
  const roofs = setRoofMaterial(doc, [...gone].filter((id) => id.startsWith('roof:')), null);
  if (roofs) cmds.push(roofs);
  const objects = doc.objects.filter((o) => gone.has(o.id)).map((o) => o.id);
  if (objects.length) cmds.push(deleteObjects(objects));
  for (const w of doc.walls) if (gone.has(w.id)) cmds.push(deleteWall(w.id));
  for (const l of doc.lights) if (gone.has(l.id)) cmds.push(deleteLight(l.id));
  for (const a of doc.scatter ?? []) if (gone.has(a.id)) cmds.push(deleteArea(a.id));
  for (const p of doc.paths ?? []) if (gone.has(p.id)) cmds.push(deletePath(p.id));
  return cmds.length ? batch('Delete', cmds) : null;
}
