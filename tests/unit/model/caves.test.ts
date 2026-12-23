import { expect, test } from 'vitest';
import { caveWithout, packCells, stampCave, tidyCave, unpackCells } from '../../../src/model/caves';
import { setCave } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { planRoomChange } from '../../../src/model/rooms';
import { CELLS_PER_SQUARE as C, emptyMask, maskAt } from '../../../src/model/scatterMask';
import { rectSquares } from '../../../src/model/squares';

const map = () => createMap({ width: 10, height: 10 });
const count = (m: Uint8Array) => m.reduce((n, v) => n + v, 0);

test('a dab digs a round hole of the brush width', () => {
  const doc = map(), mask = emptyMask(doc);
  stampCave(doc, mask, { x: 5, y: 5 }, { x: 5, y: 5 }, 3, 1);
  mask.forEach((v, i) => {
    const x = ((i % 80) + 0.5) / C, y = (Math.floor(i / 80) + 0.5) / C;
    expect(v, `${x},${y}`).toBe(Math.hypot(x - 5, y - 5) <= 1.5 ? 1 : 0);
  });
});

test('a stroke digs everything along its line, and off the map is ignored', () => {
  const doc = map(), mask = emptyMask(doc);
  stampCave(doc, mask, { x: -2, y: 5 }, { x: 6, y: 5 }, 1, 1);
  for (let x = 0.1; x < 6.4; x += 0.2) expect(maskAt(doc, mask, { x, y: 5.1 }), `${x}`).toBe(true);
  expect(maskAt(doc, mask, { x: 6.7, y: 5 })).toBe(false);
  expect(maskAt(doc, mask, { x: 3, y: 5.7 })).toBe(false);
});

test('digging stops at rooms; filling in works anywhere', () => {
  const doc = map(), mask = emptyMask(doc);
  doc.rooms = planRoomChange(doc, rectSquares({ x: 4, y: 4 }, { x: 5, y: 5 }), 'add').next;
  stampCave(doc, mask, { x: 1, y: 5 }, { x: 9, y: 5 }, 2, 1);
  for (let y = 4 * C; y < 6 * C; y++) for (let x = 4 * C; x < 6 * C; x++) expect(mask[y * 80 + x]).toBe(0);
  expect(maskAt(doc, mask, { x: 3.9, y: 5 })).toBe(true);
  expect(maskAt(doc, mask, { x: 6.1, y: 5 })).toBe(true);
  mask.fill(1);
  stampCave(doc, mask, { x: 5, y: 5 }, { x: 5, y: 5 }, 1, 0);
  expect(maskAt(doc, mask, { x: 5, y: 5 })).toBe(false);
});

test('caveWithout fills in the squares on a copy', () => {
  const doc = map();
  expect(caveWithout(doc, [{ x: 1, y: 1 }])).toBeUndefined();
  doc.cave = { mask: emptyMask(doc).fill(1) };
  const next = caveWithout(doc, rectSquares({ x: 2, y: 3 }, { x: 4, y: 3 }))!;
  expect(count(next.mask)).toBe(80 * 80 - 3 * C * C);
  expect(maskAt(doc, next.mask, { x: 4.9, y: 3.9 })).toBe(false);
  expect(count(doc.cave.mask)).toBe(80 * 80);
  // Squares off the map are ignored; nothing to fill in gives the same cave back.
  expect(caveWithout(doc, [{ x: -1, y: 0 }, { x: 10, y: 0 }])).toBe(doc.cave);
  // Filling in all of it leaves no cave, unless rock fills the map.
  const all = rectSquares({ x: 0, y: 0 }, { x: 9, y: 9 });
  expect(caveWithout(doc, all)).toBeUndefined();
  doc.cave.fill = true;
  expect(caveWithout(doc, all)).toMatchObject({ fill: true });
});

test('a cave with nothing dug is no cave, unless rock fills the map', () => {
  expect(tidyCave({ mask: new Uint8Array(64) })).toBeUndefined();
  expect(tidyCave({ mask: new Uint8Array(64), fill: true })).toBeDefined();
});

test('packed cells come back the same; anything else is refused', () => {
  const doc = createMap({ width: 7, height: 3 }), mask = emptyMask(doc);
  stampCave(doc, mask, { x: 1, y: 1 }, { x: 6, y: 2 }, 1.5, 1);
  const packed = packCells(mask);
  expect(packed.length).toBeLessThan(mask.length / 5);
  expect(unpackCells(packed, mask.length)).toEqual(mask);
  expect(unpackCells(packed, mask.length + 8)).toBeNull();
  expect(unpackCells('not base64!', 64)).toBeNull();
  expect(unpackCells(undefined, 64)).toBeNull();
});

test('setCave does and undoes, leaving no key on a map that had none', () => {
  const doc = map(), h = new History(doc);
  const a = { mask: emptyMask(doc).fill(1) }, b = { mask: a.mask, fill: true as const };
  h.apply(setCave(a, 'Dig cave'));
  expect(doc.cave).toBe(a);
  expect(h.bytes).toBe(a.mask.length);
  h.apply(setCave(b));
  h.undo();
  expect(doc.cave).toBe(a);
  h.undo();
  expect('cave' in doc).toBe(false);
  h.redo();
  h.apply(setCave(undefined));
  expect('cave' in doc).toBe(false);
  h.undo();
  expect(doc.cave).toBe(a);
});
