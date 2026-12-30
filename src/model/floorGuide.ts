import type { SizeOf } from '../rooms/roomMap';
import { floorShift } from './floors';
import { movedBy, segmentsOf } from './geometry';
import { itemLayer, wallsLayer } from './layers';
import { waysOf } from './stairs';
import type { MapDoc, Vec2 } from './types';

/** The next floor towards the ground: from an upper floor the one below, from a cellar the one above; null on the ground floor. `floors` holds those that can be read, highest first. */
export function guideFloor(doc: MapDoc, floors: readonly MapDoc[]): MapDoc | null {
  const { floor } = doc;
  if (!floor?.level) return null;
  const mine = floors.filter((f) => f.floor?.building === floor.building);
  return (floor.level > 0 ? mine.find((f) => f.floor!.level < floor.level) : mine.filter((f) => f.floor!.level > floor.level).pop()) ?? null;
}

/** Its walls (doors and windows apart) and the outlines of its stairs, as lines on `doc`, in squares. */
export function guideLines(doc: MapDoc, next: MapDoc, sizeOf: SizeOf): { walls: Vec2[][]; openings: Vec2[][]; stairs: Vec2[][] } {
  const d = floorShift(next, doc), walls: Vec2[][] = [], openings: Vec2[][] = [], stairs: Vec2[][] = [];
  for (const w of wallsLayer(next).hidden ? [] : next.walls) {
    for (const { a, b, kind } of segmentsOf(w)) if (kind !== 'opening') (kind === 'wall' ? walls : openings).push([movedBy(a, d), movedBy(b, d)]);
  }
  for (const o of next.objects) {
    if (!waysOf(o.asset).length || itemLayer(next, o)?.hidden) continue;
    const { w, h } = sizeOf(o.asset) ?? { w: 1, h: 1 }, a = (o.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), at = movedBy(o.pos, d);
    stairs.push([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([sx, sy]) => {
      const x = (sx * w * o.scale) / 2, y = (sy * h * o.scale) / 2;
      return { x: at.x + x * cos - y * sin, y: at.y + x * sin + y * cos };
    }));
  }
  return { walls, openings, stairs };
}
