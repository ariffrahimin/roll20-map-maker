import { expect } from 'vitest';
import { houseOf, type Floor, type House } from '../../../src/model/house';
import { pickRooms } from '../../../src/model/roomPick';
import { rectSquares, type Square } from '../../../src/model/squares';
import { matching, waysOf } from '../../../src/model/stairs';
import type { MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { TEMPLATES } from '../../../src/templates/templates';
import { crate, name, note, path } from './items';
import { grove } from './woods';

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

/** A temple of 10 × 10: a terrace of boards on it, a tomb with 80% beneath it, a dungeon with 40%, and another dungeon under that. */
export const temple = (): Floor[] => building({
  1: map(24).paint(5, 4, 10, 8, 'wood-planks').doc,
  0: roomsAt([3, 3, 12, 12]),
  [-1]: roomsAt([5, 3, 14, 12]),
  [-2]: roomsAt([11, 3, 20, 12]),
  [-3]: roomsAt([16, 4, 19, 8]),
});

/** A house of three floors and a cellar, with something of every kind: scatter areas on each, a terrace on its roof, stairs that match, doors and windows. */
export const manor = (): Floor[] => {
  const ground = new MapBuilder('M', 30, 30, 'grass').room(10, 10, 15, 14, { floor: 'flagstone' }).room(16, 10, 18, 13, { floor: 'wood-planks', roof: 'thatch' })
    .opening('door', 16, 11.5).opening('door', 12.5, 15).opening('window', 13.5, 10).obj('stairs-up', 11, 13).obj('trapdoor', 17.5, 12.5).obj('bed', 14.5, 11.5, 90).light(12, 12, 4).doc;
  const upper = new MapBuilder('M', 30, 30, 'solid-rock').room(10, 10, 15, 14).opening('window', 10, 12.5).wall([[10, 12], [13, 12]], 'wood', 'thin').obj('stairs-down', 11, 13, 180).obj('spiral-stairs', 14.5, 13.5).light(13, 11, 3).doc;
  const terrace = new MapBuilder('M', 30, 30, 'solid-rock').paint(11, 11, 16, 15, 'wood-planks').obj('spiral-stairs', 14.5, 13.5).doc;
  const cellar = new MapBuilder('M', 30, 30, 'cave-rock').fillRock().room(14, 11, 18, 13, { floor: 'flagstone', style: 'rough' }).obj('stairs-up', 17.5, 12.5, 0, 0.5).obj('barrel', 14.5, 11.5).doc;
  upper.names = { items: [name('hall', 12, 13)] };
  upper.notes = { items: [note('trap', 14.5, 10.5)] };
  upper.paths = [path('carpet', [11, 11], [14, 11.5], [14, 14])];
  terrace.objects.push(crate('pot', 12.5, 12.5));
  terrace.scatter = [grove(terrace, 'ivy', 12, 11, 16, 12)];
  upper.scatter = [grove(upper, 'leaves', 10, 12, 12, 15)];
  ground.scatter = [grove(ground, 'moss', 13, 10, 15, 11)];
  cellar.scatter = [grove(cellar, 'pebbles', 20, 20, 22, 21), grove(cellar, 'rubble', 15, 11, 18, 12)];
  return building({ 2: terrace, 1: upper, 0: ground, [-1]: cellar });
};

/** Every staircase with the floor it leads to has its match there, which leads back to it. */
export function expectStairs(floors: Floor[]): number {
  let found = 0;
  for (const { level, doc } of floors) {
    for (const o of doc!.objects) for (const way of waysOf(o.asset)) {
      const there = floors.find((f) => f.level === level + (way === 'above' ? 1 : -1))?.doc;
      if (!there || o.asset === 'starter:spiral-stairs' && !matching(doc!, o, there, way)) continue;
      const to = matching(doc!, o, there, way);
      expect(to, `${o.asset} on ${level}`).not.toBeNull();
      expect(matching(there, to!, doc!, way === 'above' ? 'below' : 'above')?.id).toBe(o.id);
      found++;
    }
  }
  return found;
}
