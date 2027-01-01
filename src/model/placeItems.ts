import { landArea, liftArea } from './areas';
import { batch, replaceArea, replaceWall, setCave, setPathPoints, setRooms, updateLight, updateObject } from './commands';
import type { Command, FloorStep, NewFloor } from './history';
import { isOpen, itemLayer, lightsLayer, refusal, type Refusal, roofsLayer, wallsLayer } from './layers';
import type { GroundRect } from './mapDoc';
import { clampPathPoint } from './pathStyles';
import { hiddenFloors, placeFloor } from './placeFloor';
import { putEdge, putObject, putPoint, putSquare, type Placement } from './placement';
import { roofGroupById, roofGroups } from './roofs';
import { edgeKey, landShape, NO_ROOMS, putShape, roomShape } from './roomClip';
import { squaresAt } from './roomPick';
import { planRoomChange, type Edge } from './rooms';
import { applyEdgeChanges, sameLook, underHandDrawn, unitEdges, type WallEdge } from './roomWalls';
import { pruneSelection } from './selection';
import { inMap, type Square } from './squares';
import { placeTexts } from './textCommands';
import { namesOf, notesOf, textRow, type TextRow } from './texts';
import type { Layer, MapDoc, PaintLayer, PlacedObject, RoomState, Vec2, Wall } from './types';
import { roomsWhole, wholeRooms, type WholeRooms } from './wholeRooms';

/**
 * A move ready to apply, or the reason there is none. `ids` is what to select after it, `ground` what it
 * paints; `roofsHidden` says that a roof that isn't being moved gives way on a hidden layer. `stayed` names the
 * hidden and locked layers with objects, lights, names, notes or a floor in the moved rooms, which are left behind, bottom layer first.
 * For a house with floors `others` are the steps on its other floors, `added` the floors that have to be made for it, and
 * `says` whole sentences about them.
 */
export type Placed = { command: Command; ids: string[]; ground: { rect: GroundRect; layer: string }[]; roofsHidden?: true; stayed?: string[]; others?: FloorStep[]; added?: NewFloor[]; says?: string[] } | Refusal;
/** What goes of a floor: whole rooms by their ids, whatever walls they have left, and squares with floor but no room. `along` names things that go too but aren't to be selected after it. */
export interface FloorPart { rooms: number[]; boards: Square[]; along?: string[] }
/** The same for whole rooms, before the things in them are added to the command. */
type PlacedRooms = { commands: Command[] } & Omit<Extract<Placed, { command: Command }>, 'command'> | Refusal;

/**
 * Moves everything among `ids` as `p` says, except on hidden or locked layers. Rooms that `ids` hold whole go
 * with their floor and roof (then `p` keeps them on whole squares, and on the map); where they land,
 * rooms and caves give way. Everything keeps its id, layer and draw order. With a scatter area `p` moves by half
 * squares at least; what of it comes to lie beyond the map is cut off. Null when nothing would change.
 * With `part`, for a house with floors, that says which rooms go, not the picked walls, and floor without rooms goes too.
 */
export function placeItems(doc: MapDoc, ids: string[], p: Placement, newId: () => string, part?: FloorPart): Placed | null {
  if (!p.mirror && !p.quarters && !p.d.x && !p.d.y) return null;
  const why = part?.rooms.length ? refusal(wallsLayer(doc)) : null;
  if (why) return why;
  const picked = pruneSelection(doc, ids), has = new Set(picked), whole = part ? roomsWhole(doc, part.rooms) : wholeRooms(doc, ids);
  const areas = (doc.scatter ?? []).filter((a) => has.has(a.id)).map((a) => ({ a, to: landArea(doc, liftArea(doc, a), p, a.id) }));
  const loose = [...placeLoose(doc, has, (q) => putPoint(p, q), (o) => putObject(p, o)), ...areas.map(({ a, to }) => replaceArea(a, to, 'Move'))];
  const not = new Set([...areas.filter(({ to }) => !to).map(({ a }) => a.id), ...(part?.along ?? [])]), toSelect = (all: string[]) => all.filter((id) => !not.has(id));
  if (whole) {
    const rooms = moveRooms(doc, whole, part?.boards ?? [], picked, p, newId);
    if ('notice' in rooms) return rooms;
    return { ...rooms, ids: toSelect(rooms.ids), command: batch('Move', [...rooms.commands, ...loose]) };
  }
  const walls = doc.walls.filter((w) => has.has(w.id)).map((w) => replaceWall(movedWall(w, p), 'Move wall'));
  const commands = [...loose, ...walls];
  if (!commands.length) return null;
  const onlyObjects = commands.length === doc.objects.filter((o) => has.has(o.id)).length;
  return { command: batch(onlyObjects ? 'Move objects' : 'Move', commands), ids: toSelect(picked), ground: [] };
}

/** Changes the picked objects as `object` says, and puts the picked lights, names and notes and the points of picked paths where `to` says. Letters stay upright, or as the GM turned them. */
export function placeLoose(doc: MapDoc, has: Set<string>, to: (q: Vec2) => Vec2, object: (o: PlacedObject) => Partial<PlacedObject>): Command[] {
  const inReach = (q: Vec2) => clampPathPoint(to(q), doc.width, doc.height);
  const texts = [...namesOf(doc), ...notesOf(doc)].filter((x) => has.has(x.id));
  return [
    ...doc.objects.filter((o) => has.has(o.id)).map((o) => updateObject(o.id, object(o))),
    ...doc.lights.filter((l) => has.has(l.id)).map((l) => updateLight(l.id, { pos: to(l.pos) })),
    ...(doc.paths ?? []).filter((p) => has.has(p.id)).map((p) => setPathPoints(p.id, p.points, p.points.map(inReach))),
    ...(texts.length ? [placeTexts(new Map(texts.map((x) => [x.id, { pos: to(x.pos) }])))] : []),
  ];
}

const putWall = (p: Placement, w: Wall): Wall => ({ ...w, points: w.points.map((q) => putPoint(p, q)), kinds: [...w.kinds] });

/** A wall moved by itself is no longer tied to a room. */
export function movedWall(w: Wall, p: Placement): Wall {
  const { room: _room, ...rest } = putWall(p, w);
  return rest;
}

/** Moves whole rooms with their floor and roof, `boards`, which are floor without rooms, and every picked wall. */
function moveRooms(doc: MapDoc, whole: WholeRooms, boards: Square[], picked: string[], p: Placement, newId: () => string): PlacedRooms {
  const has = new Set(picked), w = doc.width, noId = () => '';
  const { clip, rest } = whole.squares.length ? roomShape(doc, whole) : { clip: NO_ROOMS, rest: [] };
  const landed = whole.squares.map((s) => putSquare(p, s)), landedBoards = boards.map((s) => putSquare(p, s));
  const squares = [...whole.squares, ...boards], covered = [...landed, ...landedBoards];
  if (!covered.every((s) => inMap(doc, s))) return { notice: 'There is no room for this on the map' };

  // The map without the rooms. An edge that still borders a room that stays keeps its wall.
  const { next, added } = planRoomChange(doc, whole.squares, 'erase'), around = new Set(whole.walls);
  const stays = (e: Edge) => (e.dir === 'h' ? next.h[e.y * w + e.x] : next.v[e.y * (w + 1) + e.x]) === 1;
  const gone: Edge[] = [], along: WallEdge[] = rest.flatMap((x) => unitEdges(x)!).filter((e) => !stays(e));
  const walls = doc.walls.map((x) => {
    if (!has.has(x.id)) return x;
    const edges = x.room && unitEdges(x);
    if (!edges || (!around.has(x.id) && edges.some(stays))) return movedWall(x, p);
    if (!around.has(x.id)) along.push(...edges);
    gone.push(...edges.filter((e) => !stays(e)));
    return x;
  });
  // A side without a wall of its own, against a hand-drawn wall that stays, takes a copy of that wall along.
  const own = new Set(clip.walls.map(edgeKey)), bare = outlineOf(doc.rooms!, whole.squares, doc).filter((e) => !own.has(edgeKey(e)));
  const sides = [...clip.walls, ...underHandDrawn(doc.walls.filter((x) => !has.has(x.id)), bare)];
  const without: MapDoc = { ...doc, rooms: next, walls: applyEdgeChanges(walls, added, gone, noId) };

  const roofs = roofsLayer(doc), givesWay = covered.some((s) => next.roofs?.[s.y * w + s.x]);
  if (roofs.locked && (givesWay || clip.roofs.some((c) => c))) return refusal(roofs)!;
  const floor = placeFloor(doc, squares, p);
  if ('notice' in floor) return floor;

  const land = landShape(without, putShape(p, { ...clip, walls: [...along, ...sides] }), { x: 0, y: 0 }, noId, landedBoards);
  // A wall gives way to hand-drawn walls where it lands, but not to those that go along: it lay under them before.
  const goes = (x: Wall) => !x.room && has.has(x.id), placed = [...along, ...clip.walls].map((e) => putEdge(p, e));
  const built = [...land.walls.filter(goes), ...applyEdgeChanges(land.walls.filter((x) => !goes(x)), placed, [], noId)];
  const rooms = asBefore(doc, land.rooms, whole.squares, landed, p);
  const mine = new Set([...along.map((e) => edgeKey(putEdge(p, e))), ...outlineOf(rooms, landed, doc).map(edgeKey)]);
  const onMine = (e: Edge) => mine.has(edgeKey(e));
  const after = withOldIds(built, doc.walls, doc.walls.filter((x) => has.has(x.id)).map((x) => putWall(p, x)), onMine, newId);

  const moved = new Set(after.filter((x) => (x.room ? unitEdges(x)!.every(onMine) : has.has(x.id))).map((x) => x.id));
  const stayed = leftBehind(doc, squares), isWall = new Set(doc.walls.map((x) => x.id));
  const others = picked.filter((id) => !id.startsWith('roof:') && (!isWall.has(id) || moved.has(id)));
  return {
    commands: [...floor.commands, setRooms(doc.rooms && rooms, after), ...(land.cave === doc.cave ? [] : [setCave(land.cave)])],
    ids: [...new Set([...others, ...moved, ...roofsAfter(doc, rooms, picked, whole.squares, landed)])],
    ground: floor.ground,
    ...(roofs.hidden && givesWay && { roofsHidden: true as const }),
    ...(stayed.length && { stayed }),
  };
}

/** The hidden and locked layers with an object or light whose middle is in the squares, a hand-drawn wall on them, or hidden with a floor there, bottom layer first, then of names and notes. `paint` are the paint layers that are left behind. */
export function closedWithin(doc: MapDoc, squares: Square[], paint: PaintLayer[] = hiddenFloors(doc, squares)): (Layer | TextRow)[] {
  const inside = new Set(squares.map((s) => s.y * doc.width + s.x));
  const within = ({ pos }: { pos: Vec2 }) => pos.x >= 0 && pos.x < doc.width && inside.has(Math.floor(pos.y) * doc.width + Math.floor(pos.x));
  const texts: TextRow[] = (['names', 'notes'] as const).filter((k) => doc[k]?.items.some(within)).map((k) => textRow(doc, k));
  const holds = new Set<Layer | undefined>([...doc.objects.filter(within).map((o) => itemLayer(doc, o)), ...paint]);
  if (doc.lights.some(within)) holds.add(lightsLayer(doc));
  // Rooms don't move when Walls is closed, but floor without rooms does.
  const touches = (q: Vec2) => squaresAt(q).some((s) => inMap(doc, s) && inside.has(s.y * doc.width + s.x));
  if (doc.walls.some((x) => !x.room && x.points.every(touches))) holds.add(wallsLayer(doc));
  return [...doc.layers.filter((l) => holds.has(l)), ...texts].filter((l) => !isOpen(l));
}

/** The names of those layers. */
export const leftBehind = (doc: MapDoc, squares: Square[], paint?: PaintLayer[]): string[] => closedWithin(doc, squares, paint).map((l) => l.name);

/**
 * `rooms`, in which `from` was set down on `to`, with what `landShape` works out anew as it was: the moved
 * rooms' ids, which no other room has, and the edges inside them. Rooms that were joined can still have a
 * wall between them.
 */
function asBefore(doc: MapDoc, rooms: RoomState, from: Square[], to: Square[], p: Placement): RoomState {
  const w = doc.width, old = doc.rooms!, ids = rooms.ids.slice(), h = rooms.h.slice(), v = rooms.v.slice();
  const inside = new Set(from.map((s) => s.y * w + s.x));
  const keep = (e: Edge) => {
    const to = putEdge(p, e), was = e.dir === 'h' ? old.h[e.y * w + e.x] : old.v[e.y * (w + 1) + e.x];
    if (to.dir === 'h') h[to.y * w + to.x] = was;
    else v[to.y * (w + 1) + to.x] = was;
  };
  from.forEach(({ x, y }, i) => {
    ids[to[i].y * w + to[i].x] = old.ids[y * w + x];
    if (inside.has((y - 1) * w + x)) keep({ dir: 'h', x, y });
    if (x > 0 && inside.has(y * w + x - 1)) keep({ dir: 'v', x, y });
  });
  return { ...rooms, ids, h, v };
}

/** The edges between a square of `squares` and another room or none, each once. */
function outlineOf(rooms: RoomState, squares: Square[], { width: w, height: h }: MapDoc): Edge[] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : rooms.ids[y * w + x]);
  const out = new Map<string, Edge>();
  for (const { x, y } of squares) {
    const id = at(x, y), sides: [number, Edge][] = [
      [at(x, y - 1), { dir: 'h', x, y }], [at(x, y + 1), { dir: 'h', x, y: y + 1 }],
      [at(x - 1, y), { dir: 'v', x, y }], [at(x + 1, y), { dir: 'v', x: x + 1, y }],
    ];
    for (const [other, e] of sides) if (other !== id) out.set(edgeKey(e), e);
  }
  return [...out.values()];
}

/**
 * `walls` as `applyEdgeChanges` made them (their ids don't count yet), with the walls from before
 * put back wherever they still are: those in `old`, or in `moved`, whose every edge is there, with its kind,
 * its door and its look, and isn't met by another wall halfway. No wall is partly `mine` and partly not, so what was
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
      return now && free.has(edgeKey(e)) && now.kind === e.kind && now.part === e.part && sameLook(now.look, e.look) && mine(e) === side && !(keys.has(edgeKey(before(e))) && met(e));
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
    // It can be a wall from before, with doors, corners, or running up or to the left.
    let run: Wall | null = null, last: WallEdge | null = null;
    for (const e of unitEdges(x)!.sort((a, b) => (a.dir !== b.dir ? (a.dir < b.dir ? -1 : 1) : a.dir === 'h' ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y))) {
      if (!free.has(edgeKey(e))) { run = null; continue; }
      const end = e.dir === 'h' ? { x: e.x + 1, y: e.y } : { x: e.x, y: e.y + 1 };
      if (run && last && edgeKey(before(e)) === edgeKey(last) && last.kind === e.kind && last.part === e.part && mine(last) === mine(e)) run.points[1] = end;
      else out.push((run = { ...x, id: newId(), points: [{ x: e.x, y: e.y }, end], kinds: [e.kind] }));
      last = e;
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
