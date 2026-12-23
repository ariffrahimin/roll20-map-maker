import { unitEdges } from './roomWalls';
import { pruneSelection } from './selection';
import type { Square } from './squares';
import type { MapDoc } from './types';

export interface WholeRooms {
  /** Room ids in `doc.rooms.ids`, ascending. */
  rooms: number[];
  /** Their squares, row by row. */
  squares: Square[];
  /** Ids of the room walls with an edge on their outlines, in the map's order. */
  walls: string[];
}

/**
 * The rooms that `ids` hold whole: every room wall still standing on the outline is among them, and
 * there are at least two, so picking a room's last wall is still just that. Null when there are none.
 */
export function wholeRooms(doc: MapDoc, ids: string[]): WholeRooms | null {
  if (!doc.rooms) return null;
  const { width: w, height: h, rooms: { ids: roomAt } } = doc;
  const picked = new Set(pruneSelection(doc, ids));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : roomAt[y * w + x]);
  const walls = new Map<number, Set<string>>(), partly = new Set<number>();
  for (const wall of doc.walls) {
    if (!wall.room) continue;
    for (const e of unitEdges(wall) ?? []) {
      const a = at(e.x, e.y), b = e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y);
      if (a === b) continue;
      for (const id of [a, b]) {
        if (!id) continue;
        if (!picked.has(wall.id)) partly.add(id);
        else if (!walls.get(id)?.add(wall.id)) walls.set(id, new Set([wall.id]));
      }
    }
  }
  const rooms = [...walls].filter(([id, own]) => !partly.has(id) && own.size > 1).map(([id]) => id).sort((a, b) => a - b);
  if (!rooms.length) return null;
  const whole = new Set(rooms), squares: Square[] = [];
  roomAt.forEach((id, i) => { if (whole.has(id)) squares.push({ x: i % w, y: Math.floor(i / w) }); });
  return { rooms, squares, walls: doc.walls.filter((x) => rooms.some((id) => walls.get(id)!.has(x.id))).map((x) => x.id) };
}
