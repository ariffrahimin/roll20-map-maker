import { type Refusal } from './layers';
import { areaCorners } from './areas';
import type { Box } from './boxSelect';
import { batch, updateObject } from './commands';
import type { Command } from './history';
import { type FloorPart, placeItems, placeLoose, type Placed } from './placeItems';
import { andThen, moveBy, putBox, putPoint, squaresAround, tidyAngle, turnBox, type Corner, type Placement, type TurnWay } from './placement';
import { unitEdges } from './roomWalls';
import type { Edge } from './rooms';
import { pruneSelection } from './selection';
import { updateName } from './textCommands';
import { NAME_SIZE, namesOf, notesOf } from './texts';
import type { Square } from './squares';
import type { MapDoc, PlacedObject, Vec2, Wall } from './types';
import { wholeRooms } from './wholeRooms';

/** Degrees a turn takes things that needn't stay on the grid. */
export const TURN_STEP = 15;

/** What a turn or mirror changes of an object that stays where it is. */
export const turnOne = (o: Pick<PlacedObject, 'rotation' | 'flipX'>, way: TurnWay): Partial<PlacedObject> => (
  way === 'mirror' ? { flipX: !o.flipX } : { rotation: tidyAngle(o.rotation + (way === 'right' ? TURN_STEP : -TURN_STEP)) });

/** An object's scale after one step bigger or smaller. */
export const resized = (scale: number, way: 'bigger' | 'smaller'): number => (way === 'bigger' ? Math.min(20, scale * 1.1) : Math.max(0.1, scale * 0.9));

/** How high a name's letters are after one step bigger or smaller. */
export const resizedName = (size: number, way: 'bigger' | 'smaller'): number =>
  Math.min(NAME_SIZE.max, Math.max(NAME_SIZE.min, Math.round(size * (way === 'bigger' ? 1.1 : 0.9) * 100) / 100));

/** A turn ready to apply, or the reason there is none. `pushed` is the step that brought it back onto the map, 0, 0 when it fitted; `by` is all of it, when it turned walls or scatter areas as a block. */
export type Turned = (Extract<Placed, { command: Command }> & { pushed: Vec2; by?: Placement }) | Extract<Placed, Refusal>;
export const NO_ROOM = { notice: 'There is no room to turn this on the map' };

/**
 * Turns or mirrors everything among `ids` as one block, except on hidden or locked layers. With walls it turns
 * a quarter, about the box of the rooms and walls, and stays on whole squares; with scatter areas and no walls the same
 * about the box of the areas. Several other things turn 15 degrees about the mean of their points. What would leave the
 * map is pushed back onto it, or a notice says that it can't be. One object alone turns or flips where it is, and one name turns. Letters are never mirrored, and
 * with other things a name keeps its angle: only its place turns. Null for anything else alone. A house with floors also
 * has the `corners` of the others, to keep on their maps, and the `part` of this floor that goes, as for `placeItems`.
 */
export function turnItems(doc: MapDoc, ids: string[], way: TurnWay, newId: () => string, corners: Corner[] = [], part?: FloorPart): Turned | null {
  const picked = pruneSelection(doc, ids), has = new Set(picked), label = way === 'mirror' ? 'Mirror' : 'Turn';
  const name = picked.length === 1 && namesOf(doc).find((n) => n.id === picked[0]);
  if (name) return way === 'mirror' ? null : { command: batch(label, [updateName(name.id, { rotation: tidyAngle(name.rotation + (way === 'right' ? TURN_STEP : -TURN_STEP)) })]), ids: picked, ground: [], pushed: { x: 0, y: 0 } };
  const of = <T extends { id: string }>(list: T[]): T[] => list.filter((x) => has.has(x.id));
  const walls = of(doc.walls), objects = of(doc.objects), lights = of(doc.lights), paths = of(doc.paths ?? []), texts = [...of(namesOf(doc)), ...of(notesOf(doc))];
  const middles = [...objects, ...lights, ...texts].map((x) => x.pos);
  const place = (p: Placement, pushed: Vec2): Turned | null => {
    const placed = placeItems(doc, ids, p, newId, part);
    return placed && 'command' in placed ? { ...placed, command: batch(label, [placed.command]), pushed } : placed;
  };
  const turned = (commands: Command[], pushed: Vec2): Turned => ({ command: batch(label, commands), ids: picked, ground: [], pushed });

  const wood = walls.length ? [] : areaCorners({ ...doc, scatter: of(doc.scatter ?? []) });
  if (walls.length || wood.length) {
    // Without a place for all floors it still turns on this one: the floor that has no room is named when its turn comes.
    const box = walls.length ? blockBox(doc, ids, walls, part?.boards) : squaresAround(wood), { d } = turnBox(box, way);
    const p = turnOnMap(doc, box, middles, way, corners) ?? turnOnMap(doc, box, middles, way);
    if (!p) return NO_ROOM;
    const block = place(p, { x: p.d.x - d.x, y: p.d.y - d.y });
    return block && 'command' in block ? { ...block, by: p } : block;
  }

  if (objects.length + lights.length + paths.length + texts.length < 2) {
    return objects.length ? turned(objects.map((o) => updateObject(o.id, turnOne(o, way))), { x: 0, y: 0 }) : null;
  }

  const kept = onMap(doc, middles), mean = meanOf([...middles, ...paths.flatMap((x) => x.points)]);
  if (way === 'mirror') {
    const p: Placement = { mirror: true, quarters: 0, d: { x: 2 * mean.x, y: 0 } };
    const d = pushBack(doc, kept.map((q) => putPoint(p, q)), false);
    return d ? place(andThen(p, moveBy(d)), d) : NO_ROOM;
  }
  const angle = way === 'right' ? TURN_STEP : -TURN_STEP;
  const cos = Math.cos((angle * Math.PI) / 180), sin = Math.sin((angle * Math.PI) / 180);
  const about = (q: Vec2): Vec2 => ({ x: mean.x + (q.x - mean.x) * cos - (q.y - mean.y) * sin, y: mean.y + (q.x - mean.x) * sin + (q.y - mean.y) * cos });
  const d = pushBack(doc, kept.map(about), false);
  if (!d) return NO_ROOM;
  // Finer than places are rounded elsewhere, so that 24 turns come out where they began.
  const fine = (v: number) => Math.round(v * 1e12) / 1e12 + 0;
  const to = (q: Vec2): Vec2 => { const { x, y } = about(q); return { x: fine(x + d.x), y: fine(y + d.y) }; };
  return turned(placeLoose(doc, has, to, (o) => ({ pos: to(o.pos), ...turnOne(o, way) })), d);
}

/** What was off the map already doesn't hold the rest back. */
export const onMap = (doc: MapDoc, points: Vec2[]): Vec2[] => points.filter((q) => q.x >= 0 && q.y >= 0 && q.x <= doc.width && q.y <= doc.height);

/** The whole squares that a block with the picked `walls` among `ids`, and floor without rooms, turns about the middle of. */
export const blockBox = (doc: MapDoc, ids: string[], walls: Wall[], boards: Square[] = []): Box =>
  squaresAround([...wallPoints(doc, ids, walls), ...boards.flatMap((s) => [s, { x: s.x + 1, y: s.y + 1 }])]);

/**
 * The quarter turn or mirror of a block about its `box`, pushed back onto the map with the `middles` of its
 * objects and lights that are on it now, and with the `corners` of other floors on theirs. Null when it doesn't fit.
 */
export function turnOnMap(doc: MapDoc, box: Box, middles: Vec2[], way: TurnWay, corners: Corner[] = []): Placement | null {
  const p = turnBox(box, way), { x, y, w, h } = putBox(p, box);
  const others = corners.map((q): Corner => ({ ...q, ...putPoint(p, q) }));
  const d = pushBack(doc, [{ x, y }, { x: x + w, y: y + h }, ...onMap(doc, middles).map((q) => putPoint(p, q)), ...others], true);
  return d && andThen(p, moveBy(d));
}

/** The corners of the squares of the rooms held whole, and the points of the picked walls, without what stays with another room. */
function wallPoints(doc: MapDoc, ids: string[], walls: Wall[]): Vec2[] {
  const whole = wholeRooms(doc, ids);
  if (!whole) return walls.flatMap((x) => x.points);
  const { width: w, height: h } = doc, around = new Set(whole.walls), rooms = new Set(whole.rooms);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : doc.rooms!.ids[y * w + x]);
  const stays = (e: Edge) => {
    const a = at(e.x, e.y), b = e.dir === 'h' ? at(e.x, e.y - 1) : at(e.x - 1, e.y);
    return a !== b && [a, b].some((id) => id && !rooms.has(id));
  };
  const ends = (e: Edge): Vec2[] => [{ x: e.x, y: e.y }, e.dir === 'h' ? { x: e.x + 1, y: e.y } : { x: e.x, y: e.y + 1 }];
  return [
    ...whole.squares.flatMap((s) => [s, { x: s.x + 1, y: s.y + 1 }]),
    ...walls.flatMap((x) => (around.has(x.id) ? unitEdges(x)!.filter((e) => !stays(e)).flatMap(ends) : x.points)),
  ];
}

function meanOf(points: Vec2[]): Vec2 {
  const sum = points.reduce((a, q) => ({ x: a.x + q.x, y: a.y + q.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

/** The smallest step that brings all the points onto the map, or their own one, in whole squares if `whole`, or null when there is none. */
function pushBack(doc: MapDoc, points: Corner[], whole: boolean): Vec2 | null {
  if (!points.length) return { x: 0, y: 0 };
  const open: Box = { x: 0, y: 0, w: doc.width, h: doc.height };
  /** From how far each point may go at least and at most. */
  const step = (lows: number[], highs: number[]): number | null => {
    const least = lows.reduce((a, b) => Math.max(a, b)), most = highs.reduce((a, b) => Math.min(a, b));
    const lo = whole ? Math.ceil(least) : least, hi = whole ? Math.floor(most) : most;
    // The hair is for things exactly as far apart as the map is wide.
    return lo > hi + 1e-9 ? null : Math.max(lo, Math.min(hi, 0));
  };
  const on = points.map(({ x, y, map = open }) => ({ x0: map.x - x, y0: map.y - y, x1: map.x + map.w - x, y1: map.y + map.h - y }));
  const x = step(on.map((q) => q.x0), on.map((q) => q.x1)), y = step(on.map((q) => q.y0), on.map((q) => q.y1));
  return x === null || y === null ? null : { x, y };
}
