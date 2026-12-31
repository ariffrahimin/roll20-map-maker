import { artVersions, liesUnder } from '../assets/artRules';
import { areaBox, areaCorners, landArea, liftArea, putArea, type AreaClip } from './areas';
import { addArea, addLight, addObject, addPath, addWall, batch } from './commands';
import { putFloor, swapTextures, type FloorClip } from './floorClip';
import { movedBy } from './geometry';
import { gmLayerFor, isGmItem } from './gmLayer';
import type { Command } from './history';
import { floorSquares } from './house';
import { itemLayer, layerById, layerIndex, lightsLayer, refusal, type Refusal, roofsLayer, wallsLayer } from './layers';
import { clampPathPoint } from './pathStyles';
import type { GroundRect } from './mapDoc';
import { andThen, moveBy, placementOn, putObject, putPoint, squaresAround, turnBox, type Placement, type TurnWay } from './placement';
import { copyBoards, copyRooms, landRooms, NO_ROOMS, putBoards, putShape, roomOutline, type BoardClip, type RoomClip, type RoomOutline } from './roomClip';
import { roofGroupById } from './roofs';
import { roomsOf } from './rooms';
import { unitEdges } from './roomWalls';
import { rugZ, topZ } from './rugs';
import { pruneSelection } from './selection';
import type { Square } from './squares';
import { paintUnder } from './targets';
import { addTexts } from './textCommands';
import { namesOf, nextNumbers, notesOf, textRow, type TextRow } from './texts';
import type { AssetId, Layer, Light, MapDoc, MapName, MapNote, MapPath, PlacedObject, ScatterArea, Vec2, Wall } from './types';
import { versionOf } from './variants';
import { wholeRooms, type WholeRooms } from './wholeRooms';

/** A clip of another floor of the same house. */
export interface OtherFloor { by: number; shift: Vec2; clip: Clip }

/** What Copy remembers: its own copies of the things, so later changes to the map don't reach it. */
export interface Clip {
  /** The map it was copied from, to tell a paste on the same map. */
  from: MapDoc;
  /** That map's layers from the bottom up, by id, as they were then. */
  layers: string[];
  /** Objects, paths and scatter areas name the layer they were on. */
  objects: PlacedObject[];
  walls: Wall[];
  paths: MapPath[];
  areas: AreaClip[];
  lights: Light[];
  names: MapName[];
  /** With the numbers they had. */
  notes: MapNote[];
  /** They were cut out, so a note keeps its number wherever it is free. */
  cut?: true;
  /** Those of its objects, paths and scatter areas that only the GM saw: every copy of them goes on such a layer. Missing when there are none. */
  secret?: ReadonlySet<string>;
  /** The rooms that were picked whole, with the walls around them, their roofs and their floor. */
  rooms?: RoomClip;
  /** Painted squares without a room, which only a house with floors takes along. */
  boards?: BoardClip;
  /** The house's other floors: `by` levels above this one, below if negative, each on its own map's squares, which lie `shift` further. */
  others?: OtherFloor[];
  /**
   * The point that goes where it is pasted, when that isn't the middle of what is in it. A turned clip keeps the
   * one it had: its own middle can lie half a square away, and then it would land a square beside itself.
   */
  middle?: Vec2;
  /** How it lies now against how it was copied, once it has been turned. */
  turned?: Placement;
}

/**
 * The layers a paste may use: for things whose own layer is not there, for floors, and for what only the GM sees (else the
 * topmost of the GM's). `asCopied`: the floor is to look as it did, whatever other paint layers have there, and to lie beneath
 * its things; else it goes on `paint`, and no other layer changes.
 */
export type Targets = { objects: string; paint: string; gm?: string; asCopied?: true };

/**
 * A paste ready to apply, with the ids of the copies, or the reason there is none. `ground` is what
 * it paints; `roofsHidden` says that it changes roofs on a hidden layer, `covers` that the floor lies over its things.
 */
export type Paste = { command: Command; ids: string[]; ground?: { rect: GroundRect; layer: string }; roofsHidden?: true; covers?: true } | Refusal;

const copyPoints = (pts: Vec2[]): Vec2[] => pts.map((p) => ({ ...p }));

/** The picture version an object shows, written down: unwritten it follows from the id, and a copy's id is new. */
const versionShown = (o: PlacedObject): Pick<PlacedObject, 'variant'> => (artVersions(o.asset) > 1 ? { variant: versionOf(o.asset, o.id, o.variant) } : {});

/**
 * Copies of the objects, walls, paths, scatter areas, lights, names and notes among `ids`, except on hidden or locked
 * layers, and of the rooms they hold whole. `clip` is null when there are none; `leftOut` says that `ids` also had
 * roofs of rooms that aren't copied: those can't be.
 */
export function copyItems(doc: MapDoc, ids: string[]): { clip: Clip | null; leftOut: boolean } {
  const { clip, leftOut } = copyPart(doc, ids, wholeRooms(doc, ids));
  return { clip: clipIds(clip).length ? clip : null, leftOut };
}

/** The same with the rooms in `whole`, whatever walls of them can be picked, and the floor of `boards`, which have none. */
export function copyPart(doc: MapDoc, ids: string[], whole: WholeRooms | null, boards: Square[] = []): { clip: Clip; leftOut: boolean } {
  const picked = new Set(pruneSelection(doc, ids)), lifted = lift(doc, (id) => picked.has(id), whole);
  const clip: Clip = boards.length ? { ...lifted, boards: copyBoards(doc, boards) } : lifted;
  const taken = new Set(clipIds(clip)), copied = new Set(whole?.squares.map((s) => s.y * doc.width + s.x));
  const leftOut = [...picked].some((id) => !taken.has(id) && !roofGroupById(doc, id)?.squares.every((i) => copied.has(i)));
  return { clip, leftOut };
}

/** Everything on a map that can be copied, whatever is hidden or locked; null when there is nothing. A room counts also with fewer walls than it takes to pick one, and on an open floor what is painted without a room. */
export function clipOfMap(doc: MapDoc): Clip | null {
  const { ids } = roomsOf(doc), rooms = [...new Set(ids)].filter((id) => id).sort((a, b) => a - b), squares: Square[] = [], boards: Square[] = [];
  const floor = doc.floor?.open ? floorSquares(doc) : ids;
  floor.forEach((v, i) => { if (v) (ids[i] ? squares : boards).push({ x: i % doc.width, y: Math.floor(i / doc.width) }); });
  const lifted = lift(doc, () => true, rooms.length ? { rooms, squares, walls: doc.walls.filter((w) => w.room && unitEdges(w)).map((w) => w.id) } : null);
  const clip: Clip = boards.length ? { ...lifted, boards: copyBoards(doc, boards) } : lifted;
  return clip.rooms || clip.boards || clipIds(clip).length ? clip : null;
}

/** Copies of the things `picked` names, and of the rooms in `whole`. */
function lift(doc: MapDoc, picked: (id: string) => boolean, whole: WholeRooms | null): Clip {
  const take = <T extends { id: string }>(list: T[]): T[] => list.filter((x) => picked(x.id));
  const lifted = whole && copyRooms(doc, whole), around = new Set(whole?.walls);
  const secret = new Set([...take(doc.objects), ...take(doc.paths ?? []), ...take(doc.scatter ?? [])].filter((x) => isGmItem(doc, x)).map((x) => x.id));
  return {
    from: doc,
    layers: doc.layers.map((l) => l.id),
    objects: take(doc.objects).map((o) => ({ ...o, ...versionShown(o), pos: { ...o.pos }, layer: itemLayer(doc, o)?.id })),
    walls: [...take(doc.walls).filter((w) => !around.has(w.id)), ...(lifted?.rest ?? [])].map(({ room: _room, ...w }) => ({ ...w, points: copyPoints(w.points), kinds: [...w.kinds] })),
    paths: take(doc.paths ?? []).map((p) => ({ ...p, points: copyPoints(p.points), layer: itemLayer(doc, p)?.id })),
    areas: take(doc.scatter ?? []).map((a) => ({ ...liftArea(doc, a), layer: itemLayer(doc, a)?.id })).filter((a) => a.cells.length),
    lights: take(doc.lights).map((l) => ({ ...l, pos: { ...l.pos } })),
    names: take(namesOf(doc)).map((n) => ({ ...n, pos: { ...n.pos } })),
    notes: take(notesOf(doc)).map((n) => ({ ...n, pos: { ...n.pos } })),
    ...(secret.size && { secret }),
    ...(lifted && { rooms: lifted.clip }),
  };
}

/**
 * The clip without the objects and roads that use the pictures `gone`, and without the scatter areas that have no
 * others; floor made of them becomes flagstone, so that it has no holes. Null when nothing is left.
 */
export function withoutArt(clip: Clip, gone: ReadonlySet<AssetId>): Clip | null {
  const left: Clip = {
    ...clip,
    objects: clip.objects.filter((o) => !gone.has(o.asset)),
    paths: clip.paths.filter((p) => !gone.has(p.texture)),
    areas: clip.areas.map((a) => ({ ...a, picks: a.picks.filter((p) => !gone.has(p.asset)) })).filter((a) => a.picks.length),
  };
  const laid = (f: FloorClip) => swapTextures(f, gone, 'starter:flagstone');
  if (clip.rooms) left.rooms = { ...clip.rooms, floor: laid(clip.rooms.floor) };
  if (clip.boards) left.boards = { ...clip.boards, floor: laid(clip.boards.floor) };
  if (clip.others) left.others = clip.others.flatMap((o) => { const c = withoutArt(o.clip, gone); return c ? [{ ...o, clip: c }] : []; });
  return left.rooms || left.boards || clipIds(left).length ? left : null;
}

/** Ids of what a clip holds, in the map it was copied from. */
export function clipIds(clip: Clip): string[] {
  return [...[...clip.objects, ...clip.paths, ...clip.areas, ...clip.walls, ...clip.lights, ...clip.names, ...clip.notes].map((x) => x.id), ...(clip.rooms?.wallIds ?? [])];
}

/** The outline of the clip's rooms and boards, in squares on the map they were copied from; null when it has none. */
export function outlineOf(clip: Clip): RoomOutline | null {
  return clip.rooms || clip.boards ? roomOutline(clip.rooms ?? NO_ROOMS, clip.boards) : null;
}

/** True when something in the clip can't go back to its own layer, so pasting needs an object layer to use instead. What only the GM sees finds its own. */
export function needsObjectLayer(doc: MapDoc, clip: Clip): boolean {
  return [...clip.objects, ...clip.paths, ...clip.areas].some((x) => !clip.secret?.has(x.id) && !ownLayer(doc, clip, x));
}

/** The layer a thing was copied from, where a copy of it can go back to it; not for something secret on a layer that players see by now. */
function ownLayer(doc: MapDoc, clip: Clip, x: { id: string; layer?: string }): Layer | undefined {
  if (clip.from !== doc) return undefined;
  const l = layerById(doc, x.layer ?? '');
  return l?.kind === 'objects' && (l.gm || !clip.secret?.has(x.id)) ? l : undefined;
}

type Bounds = { x0: number; y0: number; x1: number; y1: number };

function boundsOf(points: Vec2[]): Bounds {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) {
    b.x0 = Math.min(b.x0, p.x); b.x1 = Math.max(b.x1, p.x);
    b.y0 = Math.min(b.y0, p.y); b.y1 = Math.max(b.y1, p.y);
  }
  return b;
}

const middleOf = (b: Bounds): Vec2 => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });

/** Two corners each of the box of the clip's rooms and that of its boards. */
const builtCorners = ({ rooms, boards }: Clip): Vec2[] => [rooms, boards].flatMap((r) => (r ? [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }] : []));

/** What has to stay on the map. Paths don't count: rivers and roads run off it on purpose. Scatter areas count only without anything else that does. */
function anchors(clip: Clip): Vec2[] {
  const pts = [
    ...clip.objects.map((o) => o.pos), ...clip.lights.map((l) => l.pos), ...clip.walls.flatMap((w) => w.points),
    ...[...clip.names, ...clip.notes].map((t) => t.pos),
    ...builtCorners(clip),
  ];
  return pts.length ? pts : areaCorners(clip.areas.map(areaBox));
}

/** The bounds of what has to stay on the map, or of the paths when there is nothing else. */
function clipBounds(clip: Clip): Bounds {
  const pts = anchors(clip);
  return boundsOf(pts.length ? pts : clip.paths.flatMap((p) => p.points));
}

/** Walls and rooms stay on whole squares, anything else on half ones, so nothing changes its place within a square. */
const stepOf = (clip: Clip): number => (clip.walls.length || clip.rooms || clip.boards ? 1 : 0.5);

/**
 * The step nearest `want` that keeps `lo + step` and `hi + step` between 0 and `size`: a whole number
 * of `unit`s if one fits. Null when the group is larger than the map.
 */
function fitStep(want: number, lo: number, hi: number, size: number, unit: number): number | null {
  const min = -lo, max = size - hi;
  if (max < min - 1e-9) return null;
  const a = Math.ceil(min / unit - 1e-9) * unit, b = Math.floor(max / unit + 1e-9) * unit;
  return a <= b ? Math.min(b, Math.max(a, Math.round(want / unit) * unit)) : Math.min(max, Math.max(min, want));
}

/** Puts new objects on top of the map in their own order, but its rugs under the furniture that is there. */
function stack(doc: MapDoc, added: PlacedObject[]): void {
  const order = [...added].sort((a, b) => a.z - b.z);
  const rugs = order.filter((o) => liesUnder(o.asset));
  const all = { layers: doc.layers, objects: [...doc.objects] };
  for (const o of rugs) {
    o.z = rugZ(all, o.layer ?? '');
    all.objects.push(o);
  }
  let z = topZ(all);
  for (const o of order) if (!liesUnder(o.asset)) o.z = z++;
}

/** Things of the clip from the bottom up: layer over layer, and by `within` in one. */
function inOrder<T extends { layer?: string }>(clip: Clip, things: T[], within: (a: T, b: T) => number = () => 0): T[] {
  const height = new Map(clip.layers.map((id, i) => [id, i])), of = (x: T) => height.get(x.layer ?? '') ?? 0;
  return [...things].sort((a, b) => of(a) - of(b) || within(a, b));
}

/** The numbers that copies of the clip's notes get: the next ones in their old order, but one that was cut out keeps its own where that is free. */
function newNumbers(doc: MapDoc, clip: Clip): Map<MapNote, number> {
  const used = new Set(notesOf(doc).map((n) => n.number)), kept = clip.cut ? clip.notes.filter((n) => !used.has(n.number)) : [];
  const others = clip.notes.filter((n) => !kept.includes(n)).sort((a, b) => a.number - b.number);
  const next = nextNumbers({ notes: { items: [...notesOf(doc), ...kept] } }, others.length);
  return new Map([...kept.map((n) => [n, n.number] as const), ...others.map((n, i) => [n, next[i]] as const)]);
}

/** Copies of the clip moved by `d`, on top of everything else; its rooms take the place of what is there. */
function place(doc: MapDoc, clip: Clip, d: Vec2, to: Targets, newId: () => string, label: string): Paste {
  // The spots of an area lie half a square apart, also where only a step in between brings the group onto the map.
  const half = moveBy({ x: Math.round(d.x * 2) / 2, y: Math.round(d.y * 2) / 2 });
  const landed = (clip.from === doc ? clip.areas : inOrder(clip, clip.areas)).flatMap((a) => {
    const area = landArea(doc, a, half, newId());
    return area ? [{ a, area }] : [];
  });
  const things = [...clip.objects, ...clip.paths, ...landed.map((x) => x.a)], chosen = layerById(doc, to.gm ?? '');
  const stray = things.some((x) => clip.secret?.has(x.id) && !ownLayer(doc, clip, x));
  const gm = !stray ? null : chosen?.kind === 'objects' && chosen.gm ? { id: chosen.id, index: layerIndex(doc, chosen.id) } : gmLayerFor(doc, newId);
  if (gm && 'notice' in gm) return gm;
  const layerFor = (x: { id: string; layer?: string }) => ownLayer(doc, clip, x)?.id ?? (clip.secret?.has(x.id) ? gm!.id : to.objects);
  const needed = new Set<Layer | TextRow | undefined>(things.map((x) => layerById(doc, layerFor(x))));
  if (clip.walls.length) needed.add(wallsLayer(doc));
  if (clip.lights.length) needed.add(lightsLayer(doc));
  for (const kind of ['names', 'notes'] as const) if (clip[kind].length) needed.add(textRow(doc, kind));
  for (const l of needed) {
    const why = l && refusal(l);
    if (why) return why;
  }
  // A new layer for the GM isn't there yet, but where it goes is known.
  if (clip.rooms?.walls.length) needed.add(wallsLayer(doc));
  if (clip.rooms?.roofs.some((r) => r)) needed.add(roofsLayer(doc));
  const lowest = Math.min(gm ? gm.index : Infinity, ...doc.layers.flatMap((l, i) => (needed.has(l) ? [i] : [])));
  const under = to.asCopied && paintUnder(doc, lowest);
  const rooms = (clip.rooms || clip.boards) && landRooms(doc, clip.rooms, clip.boards, d, under ? under.layer.id : to.paint, newId, to.asCopied);
  if (rooms && 'notice' in rooms) return rooms;
  const objects = clip.objects.map((o): PlacedObject => ({ ...o, id: newId(), pos: movedBy(o.pos, d), layer: layerFor(o) }));
  // Off their own map all go on one layer, in the order they were seen in there.
  if (clip.from !== doc) inOrder(clip, clip.objects, (a, b) => a.z - b.z).forEach((o, z) => { objects[clip.objects.indexOf(o)].z = z; });
  stack(doc, objects);
  const paths = (clip.from === doc ? clip.paths : inOrder(clip, clip.paths)).map((p): MapPath => ({ ...p, id: newId(), points: p.points.map((q) => clampPathPoint(movedBy(q, d), doc.width, doc.height)), layer: layerFor(p) }));
  const areas = landed.map(({ a, area }): ScatterArea => ({ ...area, layer: layerFor(a) }));
  const walls = clip.walls.map((w): Wall => ({ ...w, id: newId(), points: w.points.map((q) => movedBy(q, d)), kinds: [...w.kinds] }));
  const lights = clip.lights.map((l): Light => ({ ...l, id: newId(), pos: movedBy(l.pos, d) }));
  const names = clip.names.map((n): MapName => ({ ...n, id: newId(), pos: movedBy(n.pos, d) }));
  const numbers = newNumbers(doc, clip), notes = clip.notes.map((n): MapNote => ({ ...n, id: newId(), pos: movedBy(n.pos, d), number: numbers.get(n)! }));
  return {
    command: batch(label, [...(gm?.add ? [gm.add] : []), ...(rooms?.commands ?? []), ...objects.map(addObject), ...paths.map(addPath), ...areas.map(addArea), ...walls.map(addWall), ...lights.map(addLight), ...(names.length + notes.length ? [addTexts(names, notes)] : [])]),
    ids: [...[...objects, ...paths, ...areas, ...walls, ...lights, ...names, ...notes].map((x) => x.id), ...(rooms?.ids ?? [])],
    ...(rooms && { ground: rooms.ground }),
    ...(rooms?.roofsHidden && { roofsHidden: true }),
    ...(rooms && under && under.covers && { covers: true }),
  };
}

/**
 * The step that brings the clip's middle to `at`, shifted back onto the map where the copy would
 * leave it, or why there is none. The outline shown before a room is set down and the paste agree on it.
 * The other floors of a house stay on the map with it where they can: floors that are added are as large.
 */
export function landing(doc: MapDoc, clip: Clip, at: Vec2): Vec2 | Refusal {
  const above = (clip.others ?? []).flatMap(({ shift, clip: c }) => builtCorners(c).map((q) => ({ x: q.x - shift.x, y: q.y - shift.y })));
  const all = above.length ? landWithin(doc, clip, at, above) : null;
  return all && !('notice' in all) ? all : landWithin(doc, clip, at, []);
}

function landWithin(doc: MapDoc, clip: Clip, at: Vec2, more: Vec2[]): Vec2 | Refusal {
  const pts = [...anchors(clip), ...more], unit = stepOf(clip);
  const b = more.length ? boundsOf(pts) : clipBounds(clip), middle = clip.middle ?? middleOf(clipBounds(clip)), want = { x: at.x - middle.x, y: at.y - middle.y };
  if (!pts.length) return { x: Math.round(want.x / unit) * unit, y: Math.round(want.y / unit) * unit };
  const x = fitStep(want.x, b.x0, b.x1, doc.width, unit), y = fitStep(want.y, b.y0, b.y1, doc.height, unit);
  // Rooms can't lie between squares, not even to make a tight fit.
  const offGrid = !!(clip.rooms || clip.boards) && !(Number.isInteger(x) && Number.isInteger(y));
  return x === null || y === null || offGrid ? { notice: 'The copy is bigger than this map' } : { x, y };
}

/**
 * Adds copies where `landing` says. Things whose own layer can't be used go on `to.objects`, floors on
 * `to.paint`. A hidden or locked layer among those needed stops all of it.
 */
export function pasteAt(doc: MapDoc, clip: Clip, at: Vec2, to: Targets, newId: () => string): Paste {
  const d = landing(doc, clip, at);
  return 'notice' in d ? d : pasteBy(doc, clip, d, to, newId);
}

/** Like `pasteAt`, but moved by exactly `d`: whole squares where it has walls or rooms. */
export function pasteBy(doc: MapDoc, clip: Clip, d: Vec2, to: Targets, newId: () => string): Paste {
  return place(doc, clip, d, to, newId, 'Paste');
}

/**
 * The clip a quarter turn round, or mirrored, for pasting: with rooms or walls, that is the same as pasting it
 * and turning what was pasted with `turnItems`. Without them it turns about the squares around its points.
 */
export function turnClip(clip: Clip, way: TurnWay): Clip {
  const walls = [...builtCorners(clip), ...clip.walls.flatMap((w) => w.points)];
  const loose = [...clip.objects.map((o) => o.pos), ...clip.lights.map((l) => l.pos), ...[...clip.names, ...clip.notes].map((t) => t.pos), ...clip.paths.flatMap((p) => p.points), ...areaCorners(clip.areas.map(areaBox))];
  const p = turnBox(squaresAround(walls.length ? walls : loose), way);
  return { ...putClip(p, clip), middle: clip.middle ?? middleOf(clipBounds(clip)), turned: clip.turned ? andThen(clip.turned, p) : p };
}

/** The clip where `p` puts it, with the other floors of its house over and under it as before. */
function putClip(p: Placement, clip: Clip): Clip {
  const put = (q: Vec2) => putPoint(p, q);
  return {
    from: clip.from,
    layers: clip.layers,
    objects: clip.objects.map((o) => ({ ...o, ...putObject(p, o) })),
    walls: clip.walls.map((w) => ({ ...w, points: w.points.map(put), kinds: [...w.kinds] })),
    paths: clip.paths.map((x) => ({ ...x, points: x.points.map(put) })),
    areas: clip.areas.map((a) => putArea(p, a)),
    lights: clip.lights.map((l) => ({ ...l, pos: put(l.pos) })),
    // Letters are to be read: only their places turn.
    names: clip.names.map((n) => ({ ...n, pos: put(n.pos) })),
    notes: clip.notes.map((n) => ({ ...n, pos: put(n.pos) })),
    ...(clip.cut && { cut: clip.cut }),
    ...(clip.secret && { secret: clip.secret }),
    ...(clip.rooms && { rooms: { ...putShape(p, clip.rooms), floor: putFloor(p, clip.rooms.floor) } }),
    ...(clip.boards && { boards: putBoards(p, clip.boards) }),
    ...(clip.others && { others: clip.others.map((o) => ({ ...o, clip: putClip(placementOn(p, o.shift), o.clip) })) }),
  };
}

/** Where Duplicate tries to put the copy, best first. */
const NEARBY: [number, number][] = [[1, 1], [-1, -1], [1, -1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Adds copies one square right and down of the originals (on their own map), or beside them another way
 * where the map ends. For clips without rooms: a room would cover its original, so it is set down by hand.
 */
export function duplicateItems(doc: MapDoc, clip: Clip, newId: () => string): Paste {
  const pts = anchors(clip), b = boundsOf(pts);
  const fits = ([x, y]: [number, number]) => b.x0 + x >= 0 && b.y0 + y >= 0 && b.x1 + x <= doc.width && b.y1 + y <= doc.height;
  let step = pts.length ? NEARBY.find(fits) : NEARBY[0];
  if (!step) {
    // Something partly off the map comes back onto it; a group as large as the map has nowhere to go.
    const x = fitStep(1, b.x0, b.x1, doc.width, stepOf(clip)), y = fitStep(1, b.y0, b.y1, doc.height, stepOf(clip));
    if (x === null || y === null || (!x && !y)) return { notice: 'There is no room for a copy on this map' };
    step = [x, y];
  }
  return place(doc, clip, { x: step[0], y: step[1] }, { objects: '', paint: '' }, newId, 'Duplicate');
}
