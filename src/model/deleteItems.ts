import { batch, deleteArea, deleteLight, deleteObjects, deletePath, deleteWall, setRoofMaterial, setRooms } from './commands';
import type { Command } from './history';
import { refusal, type Refusal, roofsLayer } from './layers';
import { closeOpening } from './openings';
import { roofGroupById, withRoofs } from './roofs';
import { planRoomChange } from './rooms';
import { applyEdgeChanges, unitEdges } from './roomWalls';
import { pruneSelection } from './selection';
import { deleteTexts } from './textCommands';
import { namesOf, notesOf } from './texts';
import type { MapDoc } from './types';
import { roomsWhole, wholeRooms, type WholeRooms } from './wholeRooms';

/**
 * Deletes everything named in `ids` (roofs included) as one step, except on hidden or locked layers.
 * A whole room goes with its roof, also when that is hidden; walls it shares with a room that stays
 * are kept. A door, window or opening, which is only ever picked alone, leaves plain wall. Null when there
 * is nothing to delete, a notice when a locked roof stops all of it. With `rooms`, their ids, those go whatever walls
 * they have left, not the ones that the picked walls go around.
 */
export function deleteItems(doc: MapDoc, ids: string[], newId: () => string, rooms?: number[]): Command | Refusal | null {
  const gone = new Set(pruneSelection(doc, ids));
  const closed = gone.size === 1 ? closeOpening(doc, [...gone][0], newId) : null;
  if (closed) return closed;
  const roofIds = [...gone].filter((id) => id.startsWith('roof:'));
  const cmds: Command[] = [];
  // First: it records the walls as they are, so it must run before any wall is deleted.
  const whole = rooms?.length ? roomsWhole(doc, rooms) : wholeRooms(doc, ids);
  if (whole) {
    const roofs = roofsLayer(doc);
    if (roofs.locked && whole.squares.some((s) => doc.rooms?.roofs?.[s.y * doc.width + s.x])) return refusal(roofs)!;
    cmds.push(deleteRooms(doc, whole, gone, roofIds, newId));
  } else {
    const roofs = setRoofMaterial(doc, roofIds, null);
    if (roofs) cmds.push(roofs);
  }
  const objects = doc.objects.filter((o) => gone.has(o.id)).map((o) => o.id);
  if (objects.length) cmds.push(deleteObjects(objects));
  if (!whole) for (const w of doc.walls) if (gone.has(w.id)) cmds.push(deleteWall(w.id));
  for (const l of doc.lights) if (gone.has(l.id)) cmds.push(deleteLight(l.id));
  for (const a of doc.scatter ?? []) if (gone.has(a.id)) cmds.push(deleteArea(a.id));
  for (const p of doc.paths ?? []) if (gone.has(p.id)) cmds.push(deletePath(p.id));
  const texts = [...namesOf(doc), ...notesOf(doc)].filter((x) => gone.has(x.id)).map((x) => x.id);
  if (texts.length) cmds.push(deleteTexts(texts));
  return cmds.length ? batch('Delete', cmds) : null;
}

/** Takes the whole rooms, every wall in `gone` and the roofs `roofIds` away in one command. */
function deleteRooms(doc: MapDoc, whole: WholeRooms, gone: Set<string>, roofIds: string[], newId: () => string): Command {
  const { next, added } = planRoomChange(doc, whole.squares, 'erase');
  const w = doc.width, outline = new Set(whole.walls);
  // Of the walls around the rooms, what still borders a room that stays is kept.
  const removed = doc.walls.filter((x) => outline.has(x.id)).flatMap((x) => unitEdges(x) ?? [])
    .filter((e) => !(e.dir === 'h' ? next.h[e.y * w + e.x] : next.v[e.y * (w + 1) + e.x]));
  const walls = doc.walls.filter((x) => outline.has(x.id) || !gone.has(x.id));
  const bare = roofIds.flatMap((id) => roofGroupById(doc, id)?.squares ?? []);
  return setRooms(bare.length ? withRoofs(next, bare, 0) : next, applyEdgeChanges(walls, added, removed, newId));
}
