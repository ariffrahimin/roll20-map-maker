import { describe, expect, test } from 'vitest';
import { placeOpening, setSegmentKind } from '../../../src/model/commands';
import { deleteItems } from '../../../src/model/deleteItems';
import { History, type Command } from '../../../src/model/history';
import { layerOfItem, wallsLayer } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { keptAfterSize } from '../../../src/model/mapSize';
import { closeOpening, openingById, openingId, slideOpeningTo, watchOpenings } from '../../../src/model/openings';
import { placeItems } from '../../../src/model/placeItems';
import { moveBy } from '../../../src/model/placement';
import { applyEdgeChanges } from '../../../src/model/roomWalls';
import { pruneSelection } from '../../../src/model/selection';
import type { MapDoc, Wall, WallKind } from '../../../src/model/types';
import { checkRooms, crate, house, snapshot, wall } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
/** A wall along y = 2 through these x, with these kinds. */
const row = (id: string, xs: number[], kinds: WallKind[], more: Partial<Wall> = {}): Wall => ({ ...wall(id, ...xs.map((x): [number, number] => [x, 2])), kinds, ...more });
const mapOf = (...walls: Wall[]): MapDoc => { const doc = createMap({ width: 12, height: 12 }); doc.walls = walls; return doc; };
const xs = (w: Wall) => w.points.map((p) => p.x);
/** Does what `c` says to `doc`, and gives the history that did it. */
function done(doc: MapDoc, c: object | null, h = new History(doc)): History {
  if (!c || 'notice' in c) throw new Error(`can't be done: ${JSON.stringify(c)}`);
  h.apply(('command' in c ? c.command : c) as Command);
  return h;
}
const closed = (doc: MapDoc, id: string) => done(doc, closeOpening(doc, id, nextId));

describe('the id of a door, window or opening', () => {
  test('names its wall and its middle, to 6 places', () => {
    const doc = mapOf(row('w', [0, 1 / 3, 4 / 3, 8], ['wall', 'door', 'wall']));
    expect(openingId(doc.walls[0], 1)).toBe('opening:w@0.833333,2');
    expect(openingById(doc, 'opening:w@0.833333,2')).toEqual({ id: 'opening:w@0.833333,2', wallId: 'w', index: 1, kind: 'door', a: { x: 1 / 3, y: 2 }, b: { x: 4 / 3, y: 2 } });
  });

  test('names nothing for plain wall, another place, another wall or another kind of id; a wall id may hold an @', () => {
    const doc = mapOf(row('w', [0, 3, 4, 8], ['wall', 'window', 'wall']), row('a@b', [0, 1], ['opening']));
    for (const id of ['opening:w@1.5,2', 'opening:w@3.6,2', 'opening:x@3.5,2', 'w', 'roof:3', 'opening:', 'opening:w', '']) expect(openingById(doc, id), id).toBeNull();
    expect(openingById(doc, 'opening:a@b@0.5,2')).toMatchObject({ wallId: 'a@b', index: 0, kind: 'opening' });
  });

  test('stays picked only on an open walls layer, belongs to that layer, and goes with a size change', () => {
    const doc = mapOf(row('w', [0, 3, 4, 8], ['wall', 'door', 'wall'])), id = 'opening:w@3.5,2', layer = wallsLayer(doc);
    expect(pruneSelection(doc, [id, 'opening:w@5.5,2'])).toEqual([id]);
    expect(layerOfItem(doc, id)).toBe(layer);
    expect(layerOfItem(doc, 'opening:w@5.5,2')).toBeUndefined();
    expect(keptAfterSize(doc, doc.walls, [id, 'w'])).toEqual(['w']);
    layer.locked = true;
    expect(pruneSelection(doc, [id])).toEqual([]);
    delete layer.locked; layer.hidden = true;
    expect(pruneSelection(doc, [id])).toEqual([]);
  });

  test('is the same after another door joins its wall, and after Undo of that', () => {
    const doc = mapOf(row('w', [0, 8], ['wall'])), h = new History(doc), a = 'opening:w@5.5,2';
    h.apply(placeOpening('w', 0, { x: 5, y: 2 }, { x: 6, y: 2 }, 'door'));
    const was = openingById(doc, a);
    h.apply(placeOpening('w', 0, { x: 2, y: 2 }, { x: 3, y: 2 }, 'window'));
    expect(openingById(doc, a)).toEqual({ ...was, index: 3 });
    const still = watchOpenings(doc, [a]);
    h.undo();
    expect(openingById(doc, a)).toEqual(was);
    expect(still([a])).toEqual([a]);
    h.undo();
    expect(openingById(doc, a)).toBeNull();
  });

  test('names the same door or nothing once a room wall is rebuilt', () => {
    const doc = mapOf(row('w', [0, 2, 3, 5, 6, 8], ['wall', 'door', 'wall', 'window', 'wall'], { room: true }));
    // A room edge meets the wall from the side, which takes it apart.
    doc.walls = applyEdgeChanges(doc.walls, [{ dir: 'v', x: 4, y: 2 }], [], nextId);
    for (const id of ['opening:w@2.5,2', 'opening:w@5.5,2']) expect(openingById(doc, id)).toBeNull();
    expect(doc.walls.flatMap((w) => w.kinds.flatMap((k, i) => (k === 'wall' ? [] : [openingById(doc, openingId(w, i))!.kind])))).toEqual(['door', 'window']);
  });
});

describe('what an Undo or Redo leaves picked', () => {
  test('not the other door of a wall that moved, which now stands where the picked one was', () => {
    const doc = mapOf(row('w', [0, 2, 3, 4, 5, 8], ['wall', 'door', 'wall', 'door', 'wall'])), h = done(doc, placeItems(doc, ['w'], moveBy({ x: 2, y: 0 }), nextId));
    const first = 'opening:w@4.5,2', still = watchOpenings(doc, [first]);
    expect(openingById(doc, first)!.index).toBe(1);
    h.undo();
    expect(openingById(doc, first)!.index).toBe(3);
    expect(still([first, 'o'])).toEqual(['o']);
  });

  test('not a wider window the door had been put into the middle of', () => {
    const doc = mapOf(row('w', [0, 2, 5, 8], ['wall', 'window', 'wall'])), h = new History(doc), id = 'opening:w@3.5,2';
    h.apply(placeOpening('w', 1, { x: 3, y: 2 }, { x: 4, y: 2 }, 'door'));
    const still = watchOpenings(doc, [id]);
    h.undo();
    expect(still([id])).toEqual([]);
  });

  test('the same one when only its kind changes', () => {
    const doc = mapOf(row('w', [0, 2, 3, 8], ['wall', 'door', 'wall'])), h = new History(doc), id = 'opening:w@2.5,2';
    h.apply(setSegmentKind('w', 1, 'window'));
    const still = watchOpenings(doc, [id]);
    h.undo();
    expect(still([id])).toEqual([id]);
  });
});

describe('closing a door, window or opening', () => {
  test('inside a wall leaves two points, and Undo brings it back', () => {
    const doc = mapOf(row('w', [0, 3, 4, 8], ['wall', 'door', 'wall'])), before = snapshot(doc);
    const h = closed(doc, 'opening:w@3.5,2');
    expect(doc.walls).toEqual([row('w', [0, 8], ['wall'])]);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
    h.redo();
    expect(xs(doc.walls[0])).toEqual([0, 8]);
  });

  test('leaves the corner at a bend, the end of the wall, and other doors', () => {
    const bend = mapOf({ ...wall('w', [0, 2], [3, 2], [4, 2], [4, 6]), kinds: ['wall', 'door', 'wall'] });
    closed(bend, 'opening:w@3.5,2');
    expect(bend.walls).toEqual([wall('w', [0, 2], [4, 2], [4, 6])]);
    const end = mapOf(row('w', [0, 3, 4], ['wall', 'door']));
    closed(end, 'opening:w@3.5,2');
    expect(end.walls).toEqual([row('w', [0, 4], ['wall'])]);
    const beside = mapOf(row('w', [0, 3, 4, 5, 8], ['wall', 'door', 'window', 'wall']));
    closed(beside, 'opening:w@3.5,2');
    expect(beside.walls).toEqual([row('w', [0, 4, 5, 8], ['wall', 'window', 'wall'])]);
    const alone = mapOf(row('w', [3, 4], ['door']));
    closed(alone, 'opening:w@3.5,2');
    expect(alone.walls).toEqual([row('w', [3, 4], ['wall'])]);
  });

  test('keeps the point where a wall turns back on itself', () => {
    const doc = mapOf(row('w', [0, 4, 3, 1], ['wall', 'door', 'wall']));
    closed(doc, 'opening:w@3.5,2');
    expect(xs(doc.walls[0])).toEqual([0, 4, 1]);
  });

  test('between two room walls leaves one wall of the same look', () => {
    const look = { room: true, style: 'wood', thickness: 'thick' } as const;
    const doc = mapOf(row('a', [0, 3], ['wall'], look), row('b', [3, 4], ['door'], look), row('c', [4, 6], ['wall'], look)), before = snapshot(doc);
    const h = closed(doc, 'opening:b@3.5,2');
    expect(doc.walls).toEqual([row(doc.walls[0].id, [0, 6], ['wall'], look)]);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
    expect('rooms' in doc).toBe(false);
  });

  test('joins no room wall of another look, nor across a wall that meets it there', () => {
    const doc = mapOf(row('a', [0, 3], ['wall'], { room: true, style: 'wood' }), row('b', [3, 4], ['door'], { room: true }), row('c', [4, 6], ['wall'], { room: true }), { ...wall('d', [4, 2], [4, 5]), room: true });
    closed(doc, 'opening:b@3.5,2');
    expect(doc.walls.filter((w) => w.id !== 'd').map((w) => [xs(w), w.style])).toEqual([[[0, 3], 'wood'], [[3, 4], undefined], [[4, 6], undefined]]);
  });

  test('leaves two doors side by side in that room wall two, and a wide one whole', () => {
    const doc = mapOf(row('w', [0, 1, 3, 4, 5, 6, 7, 8], ['wall', 'opening', 'door', 'door', 'wall', 'window', 'wall'], { room: true }));
    const places = () => doc.walls.flatMap((w) => w.kinds.flatMap((k, i) => (k === 'wall' ? [] : [`${k} ${w.points[i].x}-${w.points[i + 1].x}`])));
    closed(doc, 'opening:w@6.5,2');
    expect(places()).toEqual(['opening 1-3', 'door 3-4', 'door 4-5']);
    const second = doc.walls.find((w) => w.points[0].x === 4)!;
    closed(doc, openingId(second, 0));
    expect(places()).toEqual(['opening 1-3', 'door 3-4']);
  });

  test('changes only the segment where a hand-drawn wall covers the edge', () => {
    const doc = mapOf(row('a', [0, 3], ['wall'], { room: true }), row('b', [3, 4], ['door'], { room: true }), row('hand', [2, 6], ['wall']));
    closed(doc, 'opening:b@3.5,2');
    expect(doc.walls).toEqual([row('a', [0, 3], ['wall'], { room: true }), row('b', [3, 4], ['wall'], { room: true }), row('hand', [2, 6], ['wall'])]);
  });

  test('leaves other room walls alone that lie off the grid, and closes a door there too', () => {
    const doc = mapOf(row('a', [0, 3, 4, 6], ['wall', 'door', 'wall'], { room: true }), { ...wall('off', [0, 5], [2.4, 5], [3.4, 5], [6, 5]), kinds: ['wall', 'door', 'wall'], room: true }), off = doc.walls[1];
    closed(doc, 'opening:a@3.5,2');
    expect(doc.walls.find((w) => w.id === 'off')).toBe(off);
    expect(doc.walls.every((w) => w.room)).toBe(true);
    closed(doc, 'opening:off@2.9,5');
    expect(doc.walls.find((w) => w.id === 'off')).toEqual({ ...wall('off', [0, 5], [6, 5]), room: true });
  });

  test('keeps a house whole, and is what deleting it does', () => {
    const doc = house(), w = doc.walls.find((x) => x.kinds.includes('door') && x.points.every((p) => p.y === 7))!, id = openingId(w, w.kinds.indexOf('door')), before = snapshot(doc);
    const h = done(doc, deleteItems(doc, [id], nextId));
    checkRooms(doc);
    expect(doc.walls.flatMap((x) => x.kinds).filter((k) => k === 'door')).toHaveLength(1);
    expect(doc.walls.filter((x) => x.points.every((p) => p.y === 7) && x.points.some((p) => p.x === 2))).toMatchObject([{ kinds: ['wall'] }]);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
    wallsLayer(doc).locked = true;
    expect(deleteItems(doc, [id], nextId)).toBeNull();
  });

  test('is nothing for an id that names nothing', () => {
    expect(closeOpening(mapOf(row('w', [0, 8], ['wall'])), 'opening:w@3.5,2', nextId)).toBeNull();
  });
});

describe('sliding a door, window or opening', () => {
  test('a door in a rebuilt wall still slides', () => {
    const doc = createMap({ width: 12, height: 12 });
    doc.walls = [['wall', 0, 3], ['door', 3, 4], ['wall', 4, 6]].map(([k, a, b], i) =>
      ({ id: `w${i}`, room: true, points: [{ x: 4, y: a }, { x: 4, y: b }], kinds: [k] }) as Wall);
    const r = slideOpeningTo(doc, 'opening:w1@4,3.5', { x: 0, y: 1.2 }, false)!;
    expect(r.id).toBe('opening:w1@4,4.5');
    expect(r.walls).toMatchObject([{ id: 'w1', kinds: ['wall', 'door', 'wall'] }]);
    expect(r.walls[0].points.map((p) => p.y)).toEqual([0, 4, 5, 6]);
    expect(r.walls[0].room).toBe(true);
  });

  test('joins pieces drawn either way, up to other doors, and leaves the map itself alone', () => {
    const doc = mapOf(row('x', [9, 11], ['wall']), row('c', [6, 4], ['wall'], { room: true }), row('b', [3, 4], ['window'], { room: true }), row('a', [3, 2], ['wall'], { room: true }), row('z', [0, 1, 2], ['wall', 'door'], { room: true }));
    const before = snapshot(doc), r = slideOpeningTo(doc, 'opening:b@3.5,2', { x: -9, y: 0 }, false)!;
    expect(r.id).toBe('opening:b@2.5,2');
    expect(r.walls.map((w) => w.id)).toEqual(['x', 'b']);
    expect([xs(r.walls[1]), r.walls[1].kinds]).toEqual([[0, 1, 2, 3, 6], ['wall', 'door', 'window', 'wall']]);
    expect(slideOpeningTo(doc, 'opening:b@3.5,2', { x: 9, y: 0 }, false)!.id).toBe('opening:b@5.5,2');
    expect(snapshot(doc)).toEqual(before);
  });

  test('stops where another look begins, a room wall meets it, or the wall is hand-drawn', () => {
    const door = row('b', [3, 4], ['door'], { room: true }), on = row('c', [4, 8], ['wall'], { room: true });
    const to = (...walls: Wall[]) => slideOpeningTo(mapOf(door, ...walls), 'opening:b@3.5,2', { x: 3, y: 0 }, false)!.id;
    expect(to(on)).toBe('opening:b@6.5,2');
    expect(to({ ...on, style: 'wood' })).toBe('opening:b@3.5,2');
    expect(to(on, { ...wall('t', [4, 2], [4, 5]), room: true })).toBe('opening:b@3.5,2');
    // A room wall that runs past the place counts as well as one that ends there; a hand-drawn one doesn't.
    expect(to(on, { ...wall('t', [4, 0], [4, 5]), room: true })).toBe('opening:b@3.5,2');
    expect(to(on, wall('t', [4, 0], [4, 5]))).toBe('opening:b@6.5,2');
    expect(to(row('c', [4, 8], ['wall']))).toBe('opening:b@3.5,2');
  });

  test('goes any distance when free, and on from there', () => {
    const doc = mapOf(row('a', [0, 3], ['wall'], { room: true }), row('b', [3, 4], ['door'], { room: true }), row('c', [4, 8], ['wall'], { room: true }));
    const free = slideOpeningTo(doc, 'opening:b@3.5,2', { x: 0.4, y: 0 }, true)!;
    expect(free.id).toBe('opening:b@3.9,2');
    const more = slideOpeningTo({ ...doc, walls: free.walls }, free.id, { x: 3, y: 0 }, false)!;
    expect(more.id).toBe('opening:b@6.9,2');
    expect(more.walls).toHaveLength(1);
  });

  test('over a point in a straight wall stays one door, and goes on from there', () => {
    const doc = mapOf(row('w', [0, 3, 4, 6, 9], ['wall', 'door', 'wall', 'wall']));
    const on = slideOpeningTo(doc, 'opening:w@3.5,2', { x: 2.4, y: 0 }, true)!;
    expect([on.id, xs(on.walls[0]), on.walls[0].kinds]).toEqual(['opening:w@5.9,2', [0, 5.4, 6.4, 9], ['wall', 'door', 'wall']]);
    const past = slideOpeningTo({ ...doc, walls: on.walls }, on.id, { x: 1.6, y: 0 }, true)!;
    expect([past.id, xs(past.walls[0]), past.walls[0].kinds]).toEqual(['opening:w@7.5,2', [0, 7, 8, 9], ['wall', 'door', 'wall']]);
  });

  test('that ends where it began changes no wall; an id that names nothing gives nothing', () => {
    const doc = mapOf(row('a', [0, 3], ['wall'], { room: true }), row('b', [3, 4], ['door'], { room: true }));
    expect(slideOpeningTo(doc, 'opening:b@3.5,2', { x: 0.3, y: 0 }, false)).toEqual({ walls: doc.walls, id: 'opening:b@3.5,2' });
    expect(slideOpeningTo(doc, 'opening:b@4.5,2', { x: 1, y: 0 }, false)).toBeNull();
  });
});

test('a door among other things to delete is not closed: it is only ever picked alone', () => {
  const doc = mapOf(row('w', [0, 3, 4, 8], ['wall', 'door', 'wall']));
  doc.objects.push(crate('o', 5, 5));
  done(doc, deleteItems(doc, ['w', 'opening:w@3.5,2', 'o'], nextId));
  expect([doc.walls, doc.objects]).toEqual([[], []]);
});
