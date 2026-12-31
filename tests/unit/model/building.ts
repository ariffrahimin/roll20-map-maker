import { houseOf, type Floor, type House } from '../../../src/model/house';
import { pickRooms } from '../../../src/model/roomPick';
import { rectSquares, type Square } from '../../../src/model/squares';
import type { MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { TEMPLATES } from '../../../src/templates/templates';

export const NAMES: Record<number, string> = { 2: 'Attic', 1: 'Upper floor', 0: 'Ground floor', [-1]: 'Cellar', [-2]: 'Lower cellar' };
export type Box = [number, number, number, number];
export const box = (...[x0, y0, x1, y1]: Box): Square[] => rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 });
/** An empty map: open around what is built on it when it lies above the ground. */
export const map = (width = 20, height = 16) => new MapBuilder('H', width, height, 'solid-rock');
/** A map with one room for each box. */
export const roomsAt = (...boxes: Box[]): MapDoc => boxes.reduce((b, x) => b.room(...x), map(24)).doc;
/** The building that these maps make, by level; null for one that can't be read. */
export const building = (docs: Record<number, MapDoc | null>): Floor[] => Object.entries(docs).map(([l, doc]) => {
  const level = Number(l);
  if (doc) doc.floor = { building: 'b', level, ...(level > 0 && { open: true as const }) };
  return { id: `f${level}`, level, name: NAMES[level] ?? `Floor ${level}`, doc };
});
export const all = (doc: MapDoc) => pickRooms(doc, [...new Set(doc.rooms!.ids)].filter((id) => id));
/** What goes along when the rooms at these squares of a floor are picked, or all its rooms. */
export const pick = (floors: Floor[], level: number, ...at: [number, number][]): House | null => {
  const doc = floors.find((f) => f.level === level)!.doc!;
  return houseOf(floors, `f${level}`, at.length ? pickRooms(doc, at.map(([x, y]) => doc.rooms!.ids[y * doc.width + x])) : all(doc));
};
export const inn = (): Floor[] => {
  const t = TEMPLATES.find((x) => x.id === 'crossing-inn')!, { above, below } = t.others!();
  return building({ 1: above[0], 0: t.build(), [-1]: below[0] });
};
