import { batch, replaceWall, setCave, setPathPoints, setRooms, updateLight, updateObject } from './commands';
import { movedBy } from './geometry';
import type { Command } from './history';
import { roofsLayer } from './layers';
import type { GroundRect } from './mapDoc';
import { clampPathPoint } from './pathStyles';
import { placeFloor } from './placeFloor';
import { roofGroupById, roofGroups } from './roofs';
import { edgeKey, landedEdge, landShape, roomShape } from './roomClip';
import { planRoomChange, type Edge } from './rooms';
import { applyEdgeChanges, sameLook, unitEdges, type WallEdge } from './roomWalls';
import { pruneSelection } from './selection';
import type { Square } from './squares';
import type { MapDoc, RoomState, Vec2, Wall } from './types';
import { wholeRooms, type WholeRooms } from './wholeRooms';

/**
 * A move ready to apply, or the reason there is none. `ids` is what to select after it, `ground` what it
 * paints; `roofsHidden` says that a roof that isn't being moved gives way on a hidden layer.
 */
export type Placed = { command: Command; ids: string[]; ground: { rect: GroundRect; layer: string }[]; roofsHidden?: true } | { notice: string };
/** The same for whole rooms, before the things in them are added to the command. */
type PlacedRooms = { commands: Command[] } & Omit<Extract<Placed, { command: Command }>, 'command'> | { notice: string };

/**
 * Moves everything among `ids` by `d`, except on hidden or locked layers. Rooms that `ids` hold whole go
 * with their floor and roof (then `d` is whole squares, and keeps them on the map); where they land,
 * rooms and caves give way. Everything keeps its id, layer and draw order. Null when nothing would change.
 */
export function placeItems(doc: MapDoc, ids: string[], d: Vec2, newId: () => string): Placed | null {
  if (!d.x && !d.y) return null;
  const picked = pruneSelection(doc, ids), has = new Set(picked), whole = wholeRooms(doc, ids);
  const loose = moveLoose(doc, has, d);
  if (whole) {
    const rooms = moveRooms(doc, whole, picked, d, newId);
    if ('notice' in rooms) return rooms;
    return { ...rooms, command: batch('Move', [...rooms.commands, ...loose]) };
  }
  const walls = doc.walls.filter((w) => has.has(w.id)).map((w) => replaceWall(movedWall(w, d), 'Move wall'));
  const commands = [...loose, ...walls];
  if (!commands.length) return null;
  const onlyObjects = commands.length === doc.objects.filter((o) => has.has(o.id)).length;
  return { command: batch(onlyObjects ? 'Move objects' : 'Move', commands), ids: picked, ground: [] };
}

/** Moves the picked objects, lights and paths. */
function moveLoose(doc: MapDoc, has: Set<string>, d: Vec2): Command[] {
  const onMap = (p: Vec2) => clampPathPoint(movedBy(p, d), doc.width, doc.height);
  return [
    ...doc.objects.filter((o) => has.has(o.id)).map((o) => updateObject(o.id, { pos: movedBy(o.pos, d) })),
    ...doc.lights.filter((l) => has.has(l.id)).map((l) => updateLight(l.id, { pos: movedBy(l.pos, d) })),
    ...(doc.paths ?? []).filter((p) => has.has(p.id)).map((p) => setPathPoints(p.id, p.points, p.points.map(onMap))),
  ];
}

const shifted = (w: Wall, d: Vec2): Wall => ({ ...w, points: w.points.map((p) => movedBy(p, d)), kinds: [...w.kinds] });

/** A wall moved by itself is no longer tied to a room. */
function movedWall(w: Wall, d: Vec2): Wall {
  const { room: _room, ...rest } = shifted(w, d);
  return rest;
}

/** Moves whole rooms with their floor and roof, and every picked wall. */
function moveRooms(doc: MapDoc, whole: WholeRooms, picked: string[], d: Vec2, newId: () => string): PlacedRooms {
  const has = new Set(picked), w = doc.width, noId = () => '';
  const { clip, rest } = roomShape(doc, whole), landed = whole.squares.map((s): Square => movedBy(s, d));

  // The map without the rooms. An edge that still borders a room that stays keeps its wall.
  const { next, added } = planRoomChange(doc, whole.squares, 'erase'), around = new Set(whole.walls);
  const stays = (e: Edge) => (e.dir === 'h' ? next.h[e.y * w + e.x] : next.v[e.y * (w + 1) + e.x]) === 1;
  const gone: Edge[] = [], along: WallEdge[] = rest.flatMap((x) => unitEdges(x)!).filter((e) => !stays(e));
  const walls = doc.walls.map((x) => {
    if (!has.has(x.id)) return x;
    const edges = x.room && unitEdges(x);
    if (!edges || (!around.has(x.id) && edges.some(stays))) return movedWall(x, d);
    if (!around.has(x.id)) along.push(...edges);
    gone.push(...edges.filter((e) => !stays(e)));
    return x;
  });
  const without: MapDoc = { ...doc, rooms: next, walls: applyEdgeChanges(walls, added, gone, noId) };

  const roofs = roofsLayer(doc), givesWay = landed.some((s) => next.roofs?.[s.y * w + s.x]);
  if (roofs.locked && (givesWay || clip.roofs.some((c) => c))) return { notice: `${roofs.name} is locked` };
  const floor = placeFloor(doc, whole.squares, d);
  if ('notice' in floor) return floor;

  const land = landShape(without, { ...clip, walls: [...along, ...clip.walls] }, d, noId);
  const rooms = withFlags(doc, withRoomIds(land.rooms, next, whole.rooms), whole.squares, d);
  const mine = new Set([...along.map((e) => edgeKey(landedEdge(e, d))), ...outlineKeys(rooms, landed, w)]);
  const onMine = (e: Edge) => mine.has(edgeKey(e));
  const after = withOldIds(land.walls, doc.walls, doc.walls.filter((x) => has.has(x.id)).map((x) => shifted(x, d)), onMine, newId);

  const moved = new Set(after.filter((x) => (x.room ? unitEdges(x)!.every(onMine) : has.has(x.id))).map((x) => x.id));
  const isWall = new Set(doc.walls.map((x) => x.id));
  const others = picked.filter((id) => !id.startsWith('roof:') && (!isWall.has(id) || moved.has(id)));
  return {
    commands: [...floor.commands, setRooms(rooms, after), ...(land.cave === doc.cave ? [] : [setCave(land.cave)])],
    ids: [...new Set([...others, ...moved, ...roofsAfter(doc, rooms, picked, whole.squares, landed)])],
    ground: floor.ground,
    ...(roofs.hidden && givesWay && { roofsHidden: true as const }),
  };
}

/** `landShape` numbers the rooms it sets down after the highest one there: gives them the ids they had. */
function withRoomIds(rooms: RoomState, without: RoomState, had: number[]): RoomState {
  const highest = without.ids.reduce((a, b) => Math.max(a, b), 0);
  return { ...rooms, ids: rooms.ids.map((id) => (id > highest ? had[id - highest - 1] : id)) };
}

/** `rooms` with the edges inside the moved rooms as they were: rooms that were joined can still have a wall between them. */
function withFlags(doc: MapDoc, rooms: RoomState, squares: Square[], d: Vec2): RoomState {
  const w = doc.width, from = doc.rooms!, h = rooms.h.slice(), v = rooms.v.slice();
  const inside = new Set(squares.map((s) => s.y * w + s.x));
  for (const { x, y } of squares) {
    const up = landedEdge({ dir: 'h', x, y }, d), left = landedEdge({ dir: 'v', x, y }, d);
    if (inside.has((y - 1) * w + x)) h[up.y * w + up.x] = from.h[y * w + x];
    if (x > 0 && inside.has(y * w + x - 1)) v[left.y * (w + 1) + left.x] = from.v[y * (w + 1) + x];
  }
  return { ...rooms, h, v };
}

/** Keys of the room edges around and between the squares. */
function outlineKeys(rooms: RoomState, squares: Square[], w: number): string[] {
  return squares.flatMap(({ x, y }) => [
    ...[y, y + 1].filter((ey) => rooms.h[ey * w + x]).map((ey) => edgeKey({ dir: 'h', x, y: ey })),
    ...[x, x + 1].filter((ex) => rooms.v[y * (w + 1) + ex]).map((ex) => edgeKey({ dir: 'v', x: ex, y })),
  ]);
}

/**
 * `walls` as `applyEdgeChanges` made them (every room wall new, without an id), with the walls from before
 * put back wherever they still are: those in `old`, or in `moved`, whose every edge is there, with its kind
 * and look, and isn't met by another wall halfway. No wall is partly `mine` and partly not, so what was
 * moved can be selected. The order is that of `old`, then the walls that are new.
 */
function withOldIds(walls: Wall[], old: Wall[], moved: Wall[], mine: (e: Edge) => boolean, newId: () => string): Wall[] {
  const out = walls.filter((x) => !x.room), built = walls.filter((x) => x.room), used = new Set(out.map((x) => x.id));
  const edges = new Map(built.flatMap((x) => unitEdges(x)!).map((e) => [edgeKey(e), e])), free = new Set(edges.keys());
  const met = ({ dir, x, y }: Edge) => (dir === 'h' ? [{ x, y }, { x, y: y - 1 }] : [{ x, y }, { x: x - 1, y }]).some((p) => edges.has(edgeKey({ dir: dir === 'h' ? 'v' : 'h', ...p })));
  const before = ({ dir, x, y }: Edge): Edge => (dir === 'h' ? { dir, x: x - 1, y } : { dir, x, y: y - 1 });

  const keep = (wall: Wall, side: boolean) => {
    const own = wall.room && !used.has(wall.id) ? unitEdges(wall) : null;
    if (!own?.length) return;
    const keys = new Set(own.map(edgeKey));
    const still = own.every((e) => {
      const now = edges.get(edgeKey(e));
      return now && free.has(edgeKey(e)) && now.kind === e.kind && sameLook(now.look, e.look) && mine(e) === side && !(keys.has(edgeKey(before(e))) && met(e));
    });
    if (!still) return;
    for (const k of keys) free.delete(k);
    used.add(wall.id);
    out.push(wall);
  };
  // A wall shared with a room that stays is that room's; one that lands where another was is the one that landed.
  for (const x of old) keep(x, false);
  for (const x of moved) keep(x, true);
  for (const x of old) keep(x, true);

  for (const x of built) {
    let run: Wall | null = null, side = false;
    for (const e of unitEdges(x)!) {
      if (!free.has(edgeKey(e))) { run = null; continue; }
      const end = e.dir === 'h' ? { x: e.x + 1, y: e.y } : { x: e.x, y: e.y + 1 };
      if (run && side === mine(e)) run.points[1] = end;
      else out.push((run = { ...x, id: newId(), points: [{ x: e.x, y: e.y }, end] }));
      side = mine(e);
    }
  }
  const at = new Map(old.map((x, i) => [x.id, i]));
  return out.sort((a, b) => (at.get(a.id) ?? old.length) - (at.get(b.id) ?? old.length));
}

/** Ids of the picked roofs once their squares among `from` lie on `to`: a roof is named after its first square. */
function roofsAfter(doc: MapDoc, rooms: RoomState, picked: string[], from: Square[], to: Square[]): string[] {
  const before = picked.map((id) => roofGroupById(doc, id)).filter((g) => g !== null);
  if (!before.length) return [];
  const index = (s: Square) => s.y * doc.width + s.x;
  const goes = new Map(from.map((s, i) => [index(s), index(to[i])])), covered = new Set(goes.values());
  const now = roofGroups({ width: doc.width, height: doc.height, rooms });
  return before.flatMap((g) => {
    const first = g.squares.find((i) => goes.has(i)), spot = first === undefined ? g.squares.find((i) => !covered.has(i)) : goes.get(first)!;
    return now.filter((x) => spot !== undefined && x.squares.includes(spot)).map((x) => x.id);
  });
}
