import { edgeKey } from './roomClip';
import type { Edge } from './rooms';
import { unitEdges } from './roomWalls';
import { pruneSelection } from './selection';
import type { Square } from './squares';
import type { MapDoc, RoomState, Wall } from './types';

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

/** The same for rooms known by their ids, whatever walls they have left. */
export function roomsWhole(doc: MapDoc, rooms: number[]): WholeRooms {
  const { width: w, height: h } = doc, ids = doc.rooms?.ids ?? [], of = new Set(rooms), squares: Square[] = [];
  ids.forEach((id, i) => { if (of.has(id)) squares.push({ x: i % w, y: Math.floor(i / w) }); });
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : ids[y * w + x]);
  const around = (e: Edge) => {
    const a = at(e.x, e.y), b = e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y);
    return a !== b && (of.has(a) || of.has(b));
  };
  return { rooms: [...rooms].sort((a, b) => a - b), squares, walls: doc.walls.filter((x) => x.room && unitEdges(x)?.some(around)).map((x) => x.id) };
}

/**
 * What to select once `rooms` and `walls` take the place of the map's own, for `ids` selected before. Walls get other
 * ids where a room changes them: rooms that were held whole are held whole again, with what they grew by, and another
 * wall that was cut is held in its pieces. Nothing is when that would hold a room that wasn't held before, such as one
 * they were joined to, or can't hold one that was: Delete or a drag would take its walls and leave its furniture.
 */
export function pickedAfter(doc: MapDoc, ids: string[], rooms: RoomState, walls: Wall[]): string[] {
  if (!ids.length) return ids;
  const now: MapDoc = { ...doc, rooms, walls }, whole = wholeRooms(doc, ids), around = new Set(whole?.walls), { width: w, height: h } = doc;
  const held = new Set(whole?.squares.map((s) => rooms.ids[s.y * w + s.x]).filter((id) => id));
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : rooms.ids[y * w + x]);
  const picked = new Set(ids), before = new Set(doc.walls.map((x) => x.id)), after = new Set(walls.map((x) => x.id));
  const cut = new Set(doc.walls.filter((x) => x.room && picked.has(x.id) && !around.has(x.id) && !after.has(x.id)).flatMap((x) => unitEdges(x) ?? []).map(edgeKey));
  const more = walls.filter((x) => {
    const edges = x.room ? unitEdges(x) ?? [] : [];
    return (!before.has(x.id) && edges.length > 0 && edges.every((e) => cut.has(edgeKey(e)))) || edges.some((e) => {
      const a = at(e.x, e.y), b = e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y);
      return a !== b && (held.has(a) || held.has(b));
    });
  });
  const out = [...new Set([...pruneSelection(now, ids.filter((id) => !around.has(id))), ...more.map((x) => x.id)])];
  const then = wholeRooms(now, out), known = new Set([0, ...(whole?.rooms ?? [])]);
  const same = (then?.rooms ?? []).length === held.size && (then?.rooms ?? []).every((id) => held.has(id));
  return same && !then?.squares.some((s) => !known.has(doc.rooms?.ids[s.y * w + s.x] ?? 0)) ? out : [];
}
