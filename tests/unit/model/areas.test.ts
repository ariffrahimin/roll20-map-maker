import { beforeAll, describe, expect, test } from 'vitest';
import type { AssetLibrary } from '../../../src/assets/library';
import { areaBox, areaBoxes, landArea, liftArea, putArea } from '../../../src/model/areas';
import { replaceArea } from '../../../src/model/commands';
import { History } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import { resizeMap } from '../../../src/model/mapSize';
import { originOf, putOrigin } from '../../../src/model/origin';
import { moveBy, putBox, putPoint, turnBox, type Placement, type TurnWay } from '../../../src/model/placement';
import { emptyMask, maskAt } from '../../../src/model/scatterMask';
import type { MapDoc, ScatterArea, Vec2 } from '../../../src/model/types';
import { mapEntries, readMapEntries } from '../../../src/project/projectFile';
import { props, starterLibrary, wood } from './woods';

let lib: AssetLibrary;
beforeAll(async () => { lib = await starterLibrary(); });

const map = (width = 40, height = 40, origin?: Vec2): MapDoc => {
  const doc = createMap({ width, height });
  if (origin) putOrigin(doc, origin);
  return doc;
};
const land = (doc: MapDoc, a: ScatterArea, p: Placement, to = doc): ScatterArea => landArea(to, liftArea(doc, a), p, a.id)!;
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;

/** Of the props `a` has on `doc`, those `b` has on `to`, `d` away: all of them more than 6 squares from both edges, and 95% of the rest. */
function sameTrees(doc: MapDoc, a: ScatterArea, to: MapDoc, b: ScatterArea, d: Vec2): void {
  const deep = (m: MapDoc, p: Vec2) => p.x > 6 && p.y > 6 && p.x < m.width - 6 && p.y < m.height - 6;
  const far = (p: Vec2) => deep(doc, p) && deep(to, { x: p.x + d.x, y: p.y + d.y });
  const before = props(doc, a, lib, undefined, far), what = `moved by ${d.x}, ${d.y}`;
  expect(before.length, what).toBeGreaterThan(30);
  expect(props(to, b, lib, d, far), what).toEqual(before);
  const all = props(doc, a, lib), now = new Set(props(to, b, lib, d));
  expect(all.filter((p) => now.has(p)).length, what).toBeGreaterThanOrEqual(0.95 * all.length);
}

describe('an area that is moved keeps its trees', () => {
  test.each([[3, 0], [0.5, -2.5], [-7, 4]])('by %s, %s squares', (x, y) => {
    const doc = map(), a = wood(doc, 'a', 19, 19, 8);
    sameTrees(doc, a, doc, land(doc, a, moveBy({ x, y })), { x, y });
  });

  test('to a map of another size, with other first corners', () => {
    const doc = map(40, 40, { x: 3, y: -2 }), a = wood(doc, 'a', 19, 19, 8), d = { x: 4.5, y: -1 };
    for (const to of [map(50, 36), map(50, 36, { x: -5, y: 7 })]) sameTrees(doc, a, to, land(doc, a, moveBy(d), to), d);
  });

  test('there and back it is what it was', () => {
    const doc = map(), a = wood(doc, 'a', 19, 19, 8, { layer: 'objects' }), there = land(doc, a, moveBy({ x: 2.5, y: -3 }));
    expect(there.at).toEqual({ x: 2.5, y: -3 });
    const back = land(doc, there, moveBy({ x: -2.5, y: 3 }));
    expect('at' in back).toBe(false);
    expect(same(back.mask, a.mask)).toBe(true);
    expect({ ...back, mask: null }).toEqual({ ...a, mask: null });
    const again = land(doc, land(doc, there, moveBy({ x: 4, y: 0.5 })), moveBy({ x: -4, y: -0.5 }));
    expect([again.at, same(again.mask, there.mask)]).toEqual([there.at, true]);
  });

  test('a copy and a copy of that go by the id of the first, a moved one by its own', () => {
    const doc = map(), a = wood(doc, 'a', 19, 19, 8), d = { x: 1, y: 2 }, lifted = liftArea(doc, a), was = props(doc, a, lib, { x: -1, y: -2 });
    const b = landArea(doc, lifted, moveBy(d), 'b')!, c = landArea(doc, liftArea(doc, b), moveBy({ x: 0, y: 0 }), 'c')!;
    expect([b.look, c.look]).toEqual(['a', 'a']);
    for (const x of [b, c]) expect(props(doc, x, lib)).toEqual(was);
    expect('look' in land(doc, a, moveBy(d))).toBe(false);
    expect(land(doc, b, moveBy(d)).look).toBe('a');
  });

  test('its copy is its own', () => {
    const doc = map(), a = wood(doc, 'a', 19, 19), was = a.mask.slice(), lifted = liftArea(doc, a), b = landArea(doc, lifted, moveBy({ x: 0, y: 0 }), 'b')!;
    b.mask.fill(1);
    b.picks[0].more = !b.picks[0].more;
    expect(same(a.mask, was)).toBe(true);
    expect(a.picks[0].more).toBe(true);
    expect(landArea(doc, lifted, moveBy({ x: 0, y: 0 }), 'c')!.picks).toEqual(a.picks);
  });
});

test('moved so far that a file would not keep where its trees are counted from, they are spread anew at once', () => {
  const doc = map(), a = wood(doc, 'a', 19, 19, 4, { at: { x: 4999, y: -4999.5 } }), saved = (b: ScatterArea) => readMapEntries(mapEntries({ ...doc, scatter: [b] })).scatter![0];
  const near = land(doc, a, moveBy({ x: 1, y: -0.5 })), far = land(doc, a, moveBy({ x: 1.5, y: 0 })), up = land(doc, a, moveBy({ x: 0, y: -1 }));
  expect([near.at, 'at' in far, 'at' in up]).toEqual([{ x: 5000, y: -5000 }, false, false]);
  for (const b of [near, far, up]) expect(props(doc, saved(b), lib)).toEqual(props(doc, b, lib));
});

describe('turned', () => {
  const pivot = { x: 14, y: 13, w: 11, h: 8 };
  /** Turned with the things in the box `pivot`, one way after the other. */
  function turned(doc: MapDoc, a: ScatterArea, ways: TurnWay[]): ScatterArea {
    let box = pivot;
    for (const way of ways) {
      const p = turnBox(box, way);
      a = land(doc, a, p);
      box = putBox(p, box);
    }
    return a;
  }

  test('four quarters or two mirrors give the same area again', () => {
    const doc = map(40, 40, { x: 1, y: 2 }), a = wood(doc, 'a', 19, 17, 4, { at: { x: 0.5, y: -1 } });
    for (const ways of [['right', 'right', 'right', 'right'], ['mirror', 'mirror'], ['left', 'right']] as TurnWay[][]) {
      const back = turned(doc, a, ways);
      expect([back.at, same(back.mask, a.mask)], ways.join()).toEqual([a.at, true]);
      expect(props(doc, back, lib)).toEqual(props(doc, a, lib));
    }
  });

  test.each(['right', 'left', 'mirror'] as TurnWay[])('%s: its shape turns, cell by cell', (way) => {
    const doc = map(), a = wood(doc, 'a', 19, 17, 4), p = turnBox(pivot, way), b = land(doc, a, p);
    let cells = 0;
    for (let y = 1 / 16; y < 40; y += 1 / 8) for (let x = 1 / 16; x < 40; x += 1 / 8) {
      if (!maskAt(doc, a.mask, { x, y })) continue;
      cells++;
      if (!maskAt(doc, b.mask, putPoint(p, { x, y }))) throw new Error(`${x}, ${y} isn't in the turned area`);
    }
    expect(cells).toBeGreaterThan(1000);
    expect(b.mask.reduce((n, v) => n + v, 0)).toBe(cells);
    expect(same(b.mask, a.mask)).toBe(false);
    expect(b.seed).toBe(a.seed);
    // Its spots still lie half a square apart, from the map's first corner.
    expect([b.at!.x % 0.5 + 0, b.at!.y % 0.5 + 0]).toEqual([0, 0]);
    expect(props(doc, b, lib).length).toBeGreaterThan(10);
  });
});

describe('at the edge of the map', () => {
  test('what lies beyond it is cut off', () => {
    const doc = map(), a = wood(doc, 'a', 19, 19, 4), b = land(doc, a, moveBy({ x: -19, y: 0 }));
    for (let y = 1 / 16; y < 40; y += 1 / 8) for (let x = 1 / 16; x < 40; x += 1 / 8) {
      if (maskAt(doc, b.mask, { x, y }) !== maskAt(doc, a.mask, { x: x + 19, y })) throw new Error(`${x}, ${y}`);
    }
    expect(areaBox(liftArea(doc, b)).x).toBe(0);
  });

  test('nothing is left of one wholly beyond it, or of an empty one', () => {
    const doc = map(), a = wood(doc, 'a', 19, 19, 4);
    for (const d of [{ x: -30, y: 0 }, { x: 0, y: 40 }, { x: 25, y: 25 }]) expect(landArea(doc, liftArea(doc, a), moveBy(d), 'a')).toBeNull();
    // Its box still reaches the map, but none of its cells do.
    expect(landArea(doc, { ...liftArea(doc, a), box: { x: 0, y: 0, w: 2, h: 1 }, cells: new Uint8Array([1, 0]) }, moveBy({ x: -0.125, y: 0 }), 'a')).toBeNull();
    expect(landArea(doc, liftArea(doc, { ...a, mask: emptyMask(doc) }), moveBy({ x: 0, y: 0 }), 'a')).toBeNull();
  });
});

test('boxes are in squares; an empty area has none', () => {
  const doc = map(), mask = emptyMask(doc), a = wood(doc, 'a', 5, 5);
  mask[8 * 320 + 4] = 1;
  mask[15 * 320 + 19] = 1;
  doc.scatter = [{ ...a, id: 'two', mask }, { ...a, id: 'none', mask: emptyMask(doc) }];
  expect(areaBoxes(doc)).toEqual(new Map([['two', { x: 0.5, y: 1, w: 2, h: 1 }]]));
  expect(areaBox(putArea(turnBox({ x: 0, y: 0, w: 4, h: 4 }, 'right'), liftArea(doc, doc.scatter[0])))).toEqual({ x: 2, y: 0.5, w: 1, h: 2 });
});

test('another size of the map leaves its trees on their squares', () => {
  const doc = map(), a = land(doc, wood(doc, 'a', 19, 19, 8), moveBy({ x: 1.5, y: -2 })), was = map();
  doc.scatter = [a];
  resizeMap(doc, { width: 47, height: 43, keepX: 2, keepY: 2 }, () => 'x')!.do(doc);
  expect(originOf(doc)).toEqual({ x: 7, y: 3 });
  expect(doc.scatter[0].at).toEqual({ x: 1.5, y: -2 });
  sameTrees(was, a, doc, doc.scatter[0], { x: 7, y: 3 });
});

describe('one area in the place of another, as a step', () => {
  const three = () => {
    const doc = map();
    doc.scatter = ['a', 'b', 'c'].map((id) => wood(doc, id, 10, 10));
    return { doc, history: new History(doc), b: doc.scatter[1] };
  };
  const ids = (doc: MapDoc) => doc.scatter?.map((a) => a.id);

  test('keeps its place in the list', () => {
    const { doc, history, b } = three(), after = land(doc, b, moveBy({ x: 3, y: 0 })), c = replaceArea(b, after, 'Move');
    expect([c.label, c.bytes! >= b.mask.length]).toEqual(['Move', true]);
    history.apply(c);
    expect([ids(doc), doc.scatter![1] === after]).toEqual([['a', 'b', 'c'], true]);
    history.undo();
    expect([ids(doc), doc.scatter![1] === b]).toEqual([['a', 'b', 'c'], true]);
    history.redo();
    expect(doc.scatter![1]).toBe(after);
  });

  test('takes away one of which nothing is left, and puts it back in its place', () => {
    const { doc, history, b } = three();
    history.apply(replaceArea(b, null));
    expect(ids(doc)).toEqual(['a', 'c']);
    history.undo();
    expect([ids(doc), doc.scatter![1] === b]).toEqual([['a', 'b', 'c'], true]);
    history.redo();
    expect(ids(doc)).toEqual(['a', 'c']);
    // The last one: a map without areas has no list.
    const one = map(), only = wood(one, 'only', 10, 10), h = new History(one);
    one.scatter = [only];
    h.apply(replaceArea(only, null));
    expect('scatter' in one).toBe(false);
    h.undo();
    expect(one.scatter).toEqual([only]);
  });

  test('says when the area is not there', () => {
    const { doc, b } = three();
    expect(() => replaceArea({ ...b, id: 'gone' }, null).do(doc)).toThrow('No scatter area gone');
  });
});
