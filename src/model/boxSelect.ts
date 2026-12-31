import { areaBoxes } from './areas';
import { isOpen, itemLayer, lightsLayer, wallsLayer } from './layers';
import { smoothPath } from './pathGeometry';
import { namesOf, notesOf, textRow } from './texts';
import type { MapDoc, ScatterArea, Vec2, Wall } from './types';

/** A rectangle in grid squares. */
export type Box = { x: number; y: number; w: number; h: number };

/** The box with `a` and `b` as opposite corners. */
export const boxBetween = (a: Vec2, b: Vec2): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

/**
 * What is picked at one go, on visible, unlocked layers: objects, lights, names and notes whose centre is `inside`, paths whose drawn
 * line `holds` finds inside whole, and the walls and scatter areas that `wall` and `area` take.
 */
export function itemsWithin(doc: MapDoc, inside: (p: Vec2) => boolean, holds: (line: Vec2[]) => boolean, wall: (w: Wall) => boolean, area: (a: ScatterArea) => boolean): string[] {
  const ids: string[] = [];
  for (const o of doc.objects) if (inside(o.pos) && isOpen(itemLayer(doc, o))) ids.push(o.id);
  // The points first: smoothing a long river costs more, and most paths fail here.
  for (const p of doc.paths ?? []) if (p.points.every(inside) && isOpen(itemLayer(doc, p)) && holds(smoothPath(p.points))) ids.push(p.id);
  for (const a of doc.scatter ?? []) if (isOpen(itemLayer(doc, a)) && area(a)) ids.push(a.id);
  if (isOpen(wallsLayer(doc))) for (const w of doc.walls) if (wall(w)) ids.push(w.id);
  if (isOpen(lightsLayer(doc))) for (const l of doc.lights) if (inside(l.pos)) ids.push(l.id);
  if (isOpen(textRow(doc, 'names'))) for (const n of namesOf(doc)) if (inside(n.pos)) ids.push(n.id);
  if (isOpen(textRow(doc, 'notes'))) for (const n of notesOf(doc)) if (inside(n.pos)) ids.push(n.id);
  return ids;
}

/**
 * What a box picks, on visible, unlocked layers: objects, lights, names and notes whose centre is inside, paths,
 * walls and scatter areas that lie inside whole. So a box drawn in a room leaves the room's walls alone. Roofs are
 * never picked: they move only with their house, and cover a lot of ground.
 */
export function itemsInBox(doc: MapDoc, box: Box): string[] {
  const inside = (p: Vec2) => p.x >= box.x && p.y >= box.y && p.x <= box.x + box.w && p.y <= box.y + box.h;
  const areas = areaBoxes(doc), holds = (b: Box | undefined) => !!b && inside(b) && inside({ x: b.x + b.w, y: b.y + b.h });
  return itemsWithin(doc, inside, (line) => line.every(inside), (w) => w.points.every(inside), (a) => holds(areas.get(a.id)));
}
