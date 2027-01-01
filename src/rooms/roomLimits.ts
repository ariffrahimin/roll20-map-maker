import type { AssetMeta } from '../assets/types';
import { originOf } from '../model/origin';
import { GROUND_SLOTS, MAX_MAP_SIDE, type MapDoc, type Vec2 } from '../model/types';
import type { RoomMaps } from './roomFile';

/*
 * What a room from somebody else may hold, far beyond what the app makes: numbers past these freeze or crash it, or are
 * lost when the map they come to is saved.
 */

/**
 * How far from a map's corner anything may lie, in squares: fifty of the largest maps. Things on a room's map lie on it,
 * and roads at most 1,000 squares beyond. What was off the map before moves along when the map's size is changed, by less
 * than a hundred squares each time.
 */
const FARTHEST = 50 * MAX_MAP_SIDE;
/** An object can be made 20 times as large. */
const MAX_SCALE = 100;
/** In squares. The panel goes up to 100. */
const MAX_RADIUS = 1000;
/**
 * Of turns in degrees, heights among the objects and how strong a light is. Large ones do no harm, but with those near the
 * end of all numbers nothing can be worked out.
 */
const MAX_NUMBER = 1e9;
/** Of a picture's sides in pixels, and of how many of them make a square. Pictures are added with at most 8,192 and 2,048. */
const MAX_PIXELS = 100_000;
/**
 * How long all walls are together, in squares: each is looked at square by square. The edges of all squares on as many of the
 * largest floors as a room's file has space for (25, each with 20 MB of ground) are half of it.
 */
const MAX_WALLS = 1_000_000;
/** The same for roads and rivers, as they run from point to point. */
const MAX_ROADS = 200_000;
/** How many areas may scatter pictures larger than the largest map: placing each of them takes seconds. */
const MAX_HUGE_AREAS = 10;

const upTo = (max: number, ...numbers: number[]) => numbers.every((n) => Math.abs(n) <= max);
const near = (points: Vec2[]) => points.every((p) => upTo(FARTHEST, p.x, p.y));

/** Whether everything on the map lies near enough and has a size that can be, and every ground its textures. */
export function mapFits(doc: MapDoc): boolean {
  const { objects, lights, walls, paths = [], scatter = [] } = doc, names = doc.names?.items ?? [], notes = doc.notes?.items ?? [];
  return near([originOf(doc), ...[objects, lights, names, notes].flatMap((list) => list.map((x) => x.pos)), ...scatter.flatMap((a) => a.at ?? [])]) &&
    [...walls, ...paths].every((w) => near(w.points)) &&
    objects.every((o) => o.scale > 0 && o.scale <= MAX_SCALE && upTo(MAX_NUMBER, o.rotation, o.z)) &&
    lights.every((l) => l.radius >= 0 && l.radius <= MAX_RADIUS && l.intensity >= 0 && l.intensity <= MAX_NUMBER) &&
    names.every((n) => upTo(MAX_NUMBER, n.rotation)) &&
    doc.layers.every((l) => l.kind !== 'paint' || !l.ground || l.ground.slots.length === GROUND_SLOTS);
}

/** Whether a picture has a size that can be, and its outline lies near it. */
export function pictureFits({ width, height, pxPerSquare, outline }: AssetMeta): boolean {
  return [width, height].every((n) => n > 0 && n <= MAX_PIXELS) && pxPerSquare >= 1 && pxPerSquare <= MAX_PIXELS && (outline ?? []).every(near);
}

/** How long the lines are together, in squares. */
function lengthOf(lines: { points: Vec2[] }[]): number {
  let sum = 0;
  for (const { points } of lines) for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return sum;
}

/** Whether working out the walls, roads and woods of all floors takes too long, though each of them is fine. */
export function takesTooLong({ docs, userAssets }: RoomMaps): boolean {
  const huge = new Set([...userAssets].filter(([, { meta: m }]) => Math.max(m.width, m.height) / m.pxPerSquare > MAX_MAP_SIDE).map(([id]) => id));
  return lengthOf(docs.flatMap((d) => d.walls)) > MAX_WALLS || lengthOf(docs.flatMap((d) => d.paths ?? [])) > MAX_ROADS ||
    docs.flatMap((d) => d.scatter ?? []).filter((a) => a.picks.some((p) => huge.has(p.asset))).length > MAX_HUGE_AREAS;
}
