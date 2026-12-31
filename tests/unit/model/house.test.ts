import { describe, expect, test } from 'vitest';
import { floorShift } from '../../../src/model/floors';
import { floorSquares, goesAlong, houseOf, type Floor, type House, type Piece } from '../../../src/model/house';
import { ensureGround, paintLayers } from '../../../src/model/layers';
import { pickRooms } from '../../../src/model/roomPick';
import { fillSquares, rectSquares, type Square } from '../../../src/model/squares';
import type { Layer, MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { TEMPLATES } from '../../../src/templates/templates';
import { crate, light, name, note, path, wall } from './items';

const NAMES: Record<number, string> = { 2: 'Attic', 1: 'Upper floor', 0: 'Ground floor', [-1]: 'Cellar', [-2]: 'Lower cellar' };
type Box = [number, number, number, number];
const box = (...[x0, y0, x1, y1]: Box): Square[] => rectSquares({ x: x0, y: y0 }, { x: x1, y: y1 });
/** An empty map: open around what is built on it when it lies above the ground. */
const map = (width = 20, height = 16) => new MapBuilder('H', width, height, 'solid-rock');
/** A map with one room for each box. */
const roomsAt = (...boxes: Box[]): MapDoc => boxes.reduce((b, x) => b.room(...x), map(24)).doc;
/** The building that these maps make, by level; null for one that can't be read. */
const building = (docs: Record<number, MapDoc | null>): Floor[] => Object.entries(docs).map(([l, doc]) => {
  const level = Number(l);
  if (doc) doc.floor = { building: 'b', level, ...(level > 0 && { open: true as const }) };
  return { id: `f${level}`, level, name: NAMES[level] ?? `Floor ${level}`, doc };
});
const all = (doc: MapDoc) => pickRooms(doc, [...new Set(doc.rooms!.ids)].filter((id) => id));
/** What goes along when the rooms at these squares of a floor are picked, or all its rooms. */
const pick = (floors: Floor[], level: number, ...at: [number, number][]): House | null => {
  const doc = floors.find((f) => f.level === level)!.doc!;
  return houseOf(floors, `f${level}`, at.length ? pickRooms(doc, at.map(([x, y]) => doc.rooms!.ids[y * doc.width + x])) : all(doc));
};
const goes = (h: House | null) => h && h.others.map((p) => [p.floor.name, p.squares.length]);
const pieceOn = (h: House | null, level: number): Piece => h!.others.find((p) => p.floor.level === level)!;
const layer = (doc: MapDoc, kind: Layer['kind'], patch: Partial<Layer>) => { for (const l of doc.layers) if (l.kind === kind) Object.assign(l, patch); };
const count = (doc: MapDoc) => floorSquares(doc).reduce((n, v) => n + v, 0);

const inn = (): Floor[] => {
  const t = TEMPLATES.find((x) => x.id === 'crossing-inn')!, { above, below } = t.others!();
  return building({ 1: above[0], 0: t.build(), [-1]: below[0] });
};

describe('the inn', () => {
  test('its upper floor and cellar go with both rooms of the ground floor', () => {
    const h = pick(inn(), 0)!;
    expect(goes(h)).toEqual([['Upper floor', 48], ['Cellar', 30]]);
    expect(h.stays).toEqual([]);
    expect(h.open.rooms).toEqual([1, 2]);
    expect(h.open.squares).toHaveLength(68);
    expect(h.open.shift).toEqual({ x: 0, y: 0 });
    expect(h.open.boards).toEqual([]);
  });

  test('nothing does with one of its two rooms', () => {
    expect(pick(inn(), 0, [10, 8])).toBeNull();
    expect(pick(inn(), 0, [18, 9])).toBeNull();
  });

  test('from its upper floor and from its cellar the other two go', () => {
    const up = pick(inn(), 1)!, down = pick(inn(), -1)!;
    expect(goes(up)).toEqual([['Ground floor', 68], ['Cellar', 30]]);
    // The cellar lies under less than half of the ground floor, but all of it lies under it.
    expect(goes(down)).toEqual([['Ground floor', 68], ['Upper floor', 48]]);
    expect([up.stays, down.stays]).toEqual([[], []]);
  });
});

/** A temple of 10 × 10: a terrace of boards on it, a tomb with 80% beneath it, a dungeon with 40%, and another dungeon under that. */
const temple = (): Floor[] => building({
  1: map(24).paint(5, 4, 10, 8, 'wood-planks').doc,
  0: roomsAt([3, 3, 12, 12]),
  [-1]: roomsAt([5, 3, 14, 12]),
  [-2]: roomsAt([11, 3, 20, 12]),
  [-3]: roomsAt([16, 4, 19, 8]),
});

describe('how much of a piece lies over or under the house', () => {
  test('a terrace without rooms and most of a tomb go; a dungeon that runs on stays, with what is beneath it', () => {
    // The lowest floor lies under the dungeon alone.
    const h = pick(temple(), 0)!;
    expect(goes(h)).toEqual([['Upper floor', 20], ['Cellar', 100]]);
    expect(pieceOn(h, 1).rooms).toEqual([]);
    expect(pieceOn(h, 1).boards).toEqual(pieceOn(h, 1).squares);
    expect(h.stays).toEqual([{ name: 'Lower cellar', why: 'elsewhere' }, { name: 'Floor -3', why: 'beyond' }]);
  });

  test('exactly half goes, one square less stays', () => {
    expect(goes(pick(building({ 0: roomsAt([0, 3, 7, 12]), [-1]: roomsAt([4, 3, 11, 12]) }), 0))).toEqual([['Cellar', 80]]);
    const less = pick(building({ 0: roomsAt([0, 3, 7, 12]), [-1]: roomsAt([5, 3, 11, 12]) }), 0)!;
    expect(goes(less)).toEqual([]);
    expect(less.stays).toEqual([{ name: 'Cellar', why: 'elsewhere' }]);
  });

  test('all squares that go so far count, not only the floor next to it', () => {
    // The lower cellar lies half under the cellar's part that sticks out from under the house.
    const h = pick(building({ 0: roomsAt([2, 2, 9, 5]), [-1]: roomsAt([6, 2, 13, 5]), [-2]: roomsAt([2, 2, 13, 5]) }), 0);
    expect(goes(h)).toEqual([['Cellar', 32], ['Lower cellar', 48]]);
  });

  test('where a floor has nothing of the house nothing is said, but what floats past it is named', () => {
    const away = () => roomsAt([14, 10, 18, 14]);
    expect(pick(building({ 0: roomsAt([2, 2, 5, 5]), 1: away() }), 0)).toBeNull();
    const h = pick(building({ 0: roomsAt([2, 2, 5, 5]), 1: away(), 2: roomsAt([2, 2, 5, 5]) }), 0)!;
    expect(h.others).toEqual([]);
    expect(h.stays).toEqual([{ name: 'Attic', why: 'beyond', apart: true }]);
  });

  test('a part of a floor goes while another stays, and both are said', () => {
    const h = pick(building({ 0: roomsAt([2, 2, 9, 9]), [-1]: roomsAt([2, 2, 5, 5], [9, 7, 18, 12]) }), 0)!;
    expect(goes(h)).toEqual([['Cellar', 16]]);
    expect(h.stays).toEqual([{ name: 'Cellar', why: 'elsewhere', part: true }]);
  });
});

describe('on the way to the ground floor, half of what goes already is enough', () => {
  const keep = (): Floor[] => building({ 2: roomsAt([4, 4, 5, 5]), 1: roomsAt([4, 4, 5, 5]), 0: roomsAt([2, 2, 15, 11]), [-1]: roomsAt([3, 3, 12, 8]) });

  test('from the one room at the top of a tower the wide keep and its cellar go', () => {
    const h = pick(keep(), 2)!;
    expect(goes(h)).toEqual([['Upper floor', 4], ['Ground floor', 140], ['Cellar', 60]]);
    expect(h.stays).toEqual([]);
  });

  test('a house stays when it lies over 40% of the cellar, and only 20% of it does', () => {
    // 20 squares of cellar, 40 of house, 8 in common.
    const h = pick(building({ 0: roomsAt([6, 2, 13, 6]), [-1]: roomsAt([0, 3, 9, 4]) }), -1)!;
    expect(goes(h)).toEqual([]);
    expect(h.stays).toEqual([{ name: 'Ground floor', why: 'elsewhere' }]);
    // With half of the cellar under it, it goes.
    expect(goes(pick(building({ 0: roomsAt([5, 2, 13, 6]), [-1]: roomsAt([0, 3, 9, 4]) }), -1))).toEqual([['Ground floor', 45]]);
  });

  test('a wide dungeon stays with the house over it, and takes the house along', () => {
    const floors = building({ 0: roomsAt([3, 3, 6, 6]), [-1]: roomsAt([1, 1, 18, 14]) });
    const h = pick(floors, 0)!;
    expect(goes(h)).toEqual([]);
    expect(h.stays).toEqual([{ name: 'Cellar', why: 'elsewhere' }]);
    expect(goes(pick(floors, -1))).toEqual([['Ground floor', 16]]);
  });

  test('past the ground floor the half of the piece itself decides again', () => {
    const h = pick(building({ 1: roomsAt([4, 4, 5, 5]), 0: roomsAt([3, 3, 6, 6]), [-1]: roomsAt([1, 1, 18, 14]) }), 1)!;
    expect(goes(h)).toEqual([['Ground floor', 16]]);
    expect(h.stays).toEqual([{ name: 'Cellar', why: 'elsewhere' }]);
  });

  test('two towers picked at once each take their own keep, also when one is much smaller', () => {
    const floors = building({ 1: roomsAt([2, 2, 5, 5], [15, 3, 16, 4]), 0: roomsAt([1, 1, 10, 10], [13, 1, 20, 10]) });
    expect(goes(pick(floors, 1, [15, 3]))).toEqual([['Ground floor', 80]]);
    expect(goes(pick(floors, 1))).toEqual([['Ground floor', 180]]);
  });
});

/** Which squares of which floors go, the open one's own among them. */
const taken = (h: House | null) => h && Object.fromEntries([h.open, ...h.others].map((p) => [p.floor.name, p.squares]));

describe('several parts on one floor go from whichever floor the house is picked', () => {
  const unpicked = (name: string) => ({ name, why: 'unpicked' });

  test('a keep with two towers', () => {
    const west: Box = [2, 2, 4, 4], east: Box = [12, 2, 14, 4], keep: Box = [2, 2, 15, 9];
    const floors = building({ 1: roomsAt(west, east), 0: roomsAt(keep) }), whole = { 'Ground floor': box(...keep), 'Upper floor': [2, 3, 4].flatMap((y) => [...box(2, y, 4, y), ...box(12, y, 14, y)]) };
    for (const h of [pick(floors, 0), pick(floors, 1)]) {
      expect(taken(h)).toEqual(whole);
      expect(h!.stays).toEqual([]);
    }
    // From one tower the keep goes, and the other tower would hang in the air.
    const one = pick(floors, 1, [3, 3])!;
    expect(taken(one)).toEqual({ ...whole, 'Upper floor': box(...west) });
    expect(one.stays).toEqual([unpicked('Upper floor')]);
    expect(goesAlong(one)).toBe('Ground floor goes along. The rest of this floor stays: pick it too to take it along.');
  });

  test('a house with two cellars', () => {
    const west: Box = [3, 3, 5, 5], east: Box = [9, 3, 11, 5], over: Box = [2, 2, 13, 7];
    const floors = building({ 0: roomsAt(over), [-1]: roomsAt(west, east) }), whole = taken(pick(floors, 0))!;
    expect(whole.Cellar).toHaveLength(18);
    expect(taken(pick(floors, -1))).toEqual(whole);
    const one = pick(floors, -1, [10, 4])!;
    expect(taken(one)).toEqual({ ...whole, Cellar: box(...east) });
    expect(one.stays).toEqual([unpicked('Cellar')]);
  });

  test('an attic over a tower, with a hall beside the tower', () => {
    const tower: Box = [3, 3, 5, 5], hall: Box = [8, 3, 12, 6];
    const floors = building({ 2: roomsAt(tower), 1: roomsAt(tower, hall), 0: roomsAt([2, 2, 13, 7]) }), whole = taken(pick(floors, 0))!;
    expect(goes(pick(floors, 0))).toEqual([['Upper floor', 29], ['Attic', 9]]);
    for (const level of [2, 1]) {
      expect(taken(pick(floors, level))).toEqual(whole);
      expect(pick(floors, level)!.stays).toEqual([]);
    }
    // The attic lies over the house, whatever is picked between them.
    const one = pick(floors, 1, [9, 4])!;
    expect(taken(one)).toEqual({ ...whole, 'Upper floor': box(...hall) });
    expect(one.stays).toEqual([unpicked('Upper floor')]);
  });

  test('a small room between a wide house and a roof terrace as wide', () => {
    const floors = building({ 2: map(24).paint(2, 2, 12, 10, 'wood-planks').doc, 1: roomsAt([4, 4, 7, 7]), 0: roomsAt([2, 2, 12, 9]) });
    expect(goes(pick(floors, 1))).toEqual([['Attic', 80], ['Ground floor', 88]]);
    expect(taken(pick(floors, 1))).toEqual(taken(pick(floors, 0)));
    expect([pick(floors, 1)!.stays, pick(floors, 0)!.stays]).toEqual([[], []]);
  });

  test('a house joined on by an upper floor that goes comes too, or is named on the open floor', () => {
    const floors = building({ 1: roomsAt([2, 2, 9, 5]), 0: roomsAt([2, 2, 5, 5], [7, 2, 9, 5]), [-1]: roomsAt([2, 2, 5, 5]) });
    const below = pick(floors, -1)!, from = pick(floors, 0, [3, 3])!;
    expect(goes(below)).toEqual([['Ground floor', 28], ['Upper floor', 32]]);
    expect(goes(from)).toEqual([['Upper floor', 32], ['Cellar', 16]]);
    expect([below.stays, from.stays]).toEqual([[], [unpicked('Ground floor')]]);
  });
});

describe('several houses', () => {
  // Two houses with a lane between them, bridged upstairs.
  const lane = (upper: Box) => building({ 0: roomsAt([2, 2, 5, 5], [7, 2, 10, 5]), 1: roomsAt(upper) });

  test('that touch upstairs only: the piece goes when half of it lies over the one picked', () => {
    expect(goes(pick(lane([2, 2, 9, 5]), 0, [3, 3]))).toEqual([['Upper floor', 32]]);
    const h = pick(lane([2, 2, 10, 5]), 0, [3, 3])!;
    expect(goes(h)).toEqual([]);
    expect(h.stays).toEqual([{ name: 'Upper floor', why: 'elsewhere' }]);
    expect(goes(pick(lane([2, 2, 10, 5]), 0))).toEqual([['Upper floor', 36]]);
  });

  test('over one cellar: it stays with one of them and goes with both', () => {
    const floors = building({ 0: roomsAt([2, 2, 5, 5], [8, 2, 11, 5]), [-1]: roomsAt([2, 2, 11, 5]) });
    expect(pick(floors, 0, [3, 3])!.stays).toEqual([{ name: 'Cellar', why: 'elsewhere' }]);
    const h = pick(floors, 0, [3, 3], [9, 3])!;
    expect(goes(h)).toEqual([['Cellar', 40]]);
    expect(h.stays).toEqual([]);
  });

  test('one whole and a part of another is not a house', () => {
    const floors = building({ 0: roomsAt([2, 2, 5, 5], [8, 2, 11, 5], [12, 2, 15, 5]), 1: roomsAt([2, 2, 5, 5]) });
    expect(pick(floors, 0, [3, 3], [9, 3])).toBeNull();
    expect(goes(pick(floors, 0, [3, 3]))).toEqual([['Upper floor', 16]]);
  });

  test('a tower of five floors: the other four go from any of them, outwards from there', () => {
    const tower = building({ 2: roomsAt([4, 4, 7, 7]), 1: roomsAt([4, 4, 7, 7]), 0: roomsAt([4, 4, 8, 8]), [-1]: roomsAt([4, 4, 7, 8]), [-2]: roomsAt([4, 4, 7, 7]) });
    for (const level of [2, 1, 0, -1, -2]) {
      const h = pick(tower, level)!, far = h.others.map((p) => Math.abs(p.floor.level - level));
      expect(far).toHaveLength(4);
      expect(far).toEqual([...far].sort((a, b) => a - b));
      expect(h.stays).toEqual([]);
    }
  });
});

test('floors of other sizes and first corners lie over each other by those', () => {
  const up = new MapBuilder('H', 12, 9, 'solid-rock').room(5, 0, 8, 3).doc;
  up.origin = { x: 3, y: -2 };
  const floors = building({ 0: roomsAt([2, 2, 5, 5]), 1: up }), h = pick(floors, 0)!;
  expect(goes(h)).toEqual([['Upper floor', 16]]);
  expect(h.others[0].shift).toEqual({ x: 3, y: -2 });
  expect(h.others[0].shift).toEqual(floorShift(floors.find((f) => f.level === 0)!.doc!, up));
  expect(h.others[0].squares).toEqual(box(5, 0, 8, 3));
  expect(pick(floors, 1)!.others[0].shift).toEqual({ x: -3, y: 2 });
  // The same squares without the shift: another place.
  delete up.origin;
  expect(pick(floors, 0)!.stays).toEqual([{ name: 'Upper floor', why: 'elsewhere' }]);
});

test("a floor that can't be read stays, and so does what lies past it", () => {
  const room = () => roomsAt([2, 2, 5, 5]), h = pick(building({ 3: null, 2: room(), 1: null, 0: room(), [-1]: room() }), 0)!;
  expect(goes(h)).toEqual([['Cellar', 16]]);
  expect(h.stays).toEqual([{ name: 'Upper floor', why: 'closed' }, { name: 'Attic', why: 'beyond' }, { name: 'Floor 3', why: 'closed' }]);
  expect(houseOf(building({ 0: null, 1: room() }), 'f0', ['w1'])).toBeNull();
});

test('null on a map without floors, without a whole room, and in a house on one floor only', () => {
  const doc = roomsAt([2, 2, 5, 5]);
  expect(houseOf([{ id: 'a', level: 0, name: 'A', doc }], 'a', all(doc))).toBeNull();
  expect(houseOf([], 'a', all(doc))).toBeNull();
  const floors = building({ 0: doc, 1: map().doc });
  expect(pick(floors, 0)).toBeNull();
  expect(houseOf(building({ 0: doc, 1: roomsAt([2, 2, 5, 5]) }), 'f0', [doc.walls[0].id])).toBeNull();
});

describe('the squares with a floor', () => {
  test('rooms, and on an open floor ground that is more than half covered', () => {
    const doc = map().room(2, 2, 4, 4).paint(10, 2, 12, 3, 'wood-planks').doc;
    expect(count(doc)).toBe(9);
    doc.floor = { building: 'b', level: 1, open: true };
    expect(count(doc)).toBe(11);
    // The right part of one square, from `from` on.
    const part = (from: number) => {
      const d = map().paintSoft('wood-planks', (x, y) => (x > 3 + from && x < 4 && y > 5 && y < 6 ? 1 : 0)).doc;
      d.floor = { building: 'b', level: 1, open: true };
      return count(d);
    };
    expect(part(0.4)).toBe(1);
    expect(part(0.5)).toBe(0);
  });

  test('visible paint above the base covers it too', () => {
    const doc = map().doc, over = { ...structuredClone(paintLayers(doc)[0]), id: 'over', ground: undefined };
    doc.floor = { building: 'b', level: 1, open: true };
    doc.layers.splice(1, 0, over);
    const ground = ensureGround(doc, over);
    ground.slots[0] = 'starter:wood-planks';
    fillSquares(doc, box(3, 3, 5, 5), 0, ground);
    expect(count(doc)).toBe(9);
    // As a file can give them: masks that start in the middle of a larger piece of memory.
    ground.weights = ground.weights.map((m) => { const at = new Uint8ClampedArray(m.length + 1); at.set(m, 1); return at.subarray(1); }) as typeof ground.weights;
    expect(count(doc)).toBe(9);
    doc.layers[1].hidden = true;
    expect(count(doc)).toBe(0);
  });
});

describe('what is taken on a floor', () => {
  /** A room of 4 × 4 with boards to the right of it, on an open floor. */
  const upper = () => {
    const doc = map().room(3, 3, 6, 6, { roof: 'thatch' }).opening('door', 7, 4.5).paint(7, 3, 10, 7, 'wood-planks').doc;
    doc.objects.push(crate('chair', 4.5, 4.5), crate('on boards', 8.5, 4.5), crate('tree', 12.5, 4.5));
    doc.lights.push(light('lamp', 5, 5), light('lantern', 9, 6), light('star', 14, 4));
    doc.walls.push(wall('screen', [4, 5], [6, 5]), wall('rail', [7, 7], [10, 7]), wall('across', [5, 6], [9, 6]), wall('fence', [9, 5], [13, 5]));
    doc.paths = [path('rug', [4, 4], [6, 4]), path('road', [8, 4], [14, 4])];
    doc.names = { items: [name('hall', 5, 4), name('terrace', 9, 4), name('sky', 14, 8)] };
    doc.notes = { items: [note('trap', 5, 6), note('loose', 8, 6, { number: 2 }), note('cloud', 14, 9, { number: 3 })] };
    return doc;
  };
  const ground = () => roomsAt([3, 3, 9, 6]);

  test('all that lies on its rooms and boards, with its walls and roof, and nothing beside them', () => {
    const doc = upper(), h = pick(building({ 0: ground(), 1: doc }), 0), piece = pieceOn(h, 1);
    expect(piece.boards).toEqual(box(7, 3, 9, 6));
    expect(piece.squares).toEqual(box(3, 3, 9, 6));
    const roomWalls = doc.walls.filter((w) => w.room).map((w) => w.id);
    expect(roomWalls.length).toBeGreaterThan(3);
    expect([...piece.ids].sort()).toEqual([
      ...roomWalls, 'screen', 'rail', 'across', 'chair', 'on boards', 'lamp', 'lantern', 'rug', 'hall', 'terrace', 'trap', 'loose', `roof:${3 * doc.width + 3}`,
    ].sort());
  });

  test('not what lies on a hidden or locked layer; the rooms are named all the same', () => {
    const doc = upper();
    layer(doc, 'walls', { locked: true });
    layer(doc, 'roofs', { hidden: true });
    layer(doc, 'lights', { hidden: true });
    const piece = pieceOn(pick(building({ 0: ground(), 1: doc }), 0), 1);
    expect([...piece.ids].sort()).toEqual(['chair', 'hall', 'loose', 'on boards', 'rug', 'terrace', 'trap']);
    expect(piece.rooms).toEqual([1]);
  });

  test('on the open floor what was unpicked stays unpicked; its boards go, with what lies on them', () => {
    const floors = building({ 0: ground(), 1: upper() }), doc = floors.find((f) => f.level === 1)!.doc!;
    const ids = all(doc).filter((id) => id !== 'chair');
    expect(ids).not.toContain('on boards');
    const { open } = houseOf(floors, 'f1', ids)!;
    expect(open.boards).toEqual(box(7, 3, 9, 6));
    expect(open.rooms).toEqual([1]);
    expect(open.ids).toEqual([...ids, ...open.ids.slice(ids.length)]);
    expect(open.ids.slice(ids.length).sort()).toEqual(['across', 'lantern', 'loose', 'on boards', 'rail', 'terrace']);
  });

  test('a room that another floor has in its courtyard comes along, as it does when the house is picked', () => {
    const ring = map().rooms([[3, 3, 11, 4], [3, 10, 11, 11], [3, 5, 4, 9], [10, 5, 11, 9]]).room(6, 6, 8, 8).doc;
    const h = pick(building({ 0: map().rooms([[3, 3, 11, 4], [3, 10, 11, 11], [3, 5, 4, 9], [10, 5, 11, 9]]).doc, 1: ring }), 0)!;
    expect(pieceOn(h, 1).rooms).toEqual([1, 2]);
    expect(h.stays).toEqual([]);
  });

  test('a room that was cut in two is one piece', () => {
    const doc = roomsAt([2, 2, 10, 4]), ids = doc.rooms!.ids;
    for (const y of [2, 3, 4]) ids[y * doc.width + 5] = 0;
    // 9 of its 24 squares lie under the house: neither part goes without the other.
    const h = pick(building({ 0: roomsAt([2, 2, 4, 4]), [-1]: doc }), 0)!;
    expect(h.others).toEqual([]);
    expect(h.stays).toEqual([{ name: 'Cellar', why: 'elsewhere' }]);
  });

  test('a cave that touches it is marked; rock and a cave further off are not', () => {
    const cellar = (dig: (b: MapBuilder) => MapBuilder) => pieceOn(pick(building({ 0: roomsAt([3, 3, 6, 6]), [-1]: dig(map().fillRock().room(3, 3, 6, 6)).doc }), 0), -1).cave;
    expect(cellar((b) => b)).toBe(false);
    expect(cellar((b) => b.cave([[12, 5], [16, 5]], 2))).toBe(false);
    expect(cellar((b) => b.cave([[7, 5], [16, 5]], 1))).toBe(true);
    expect(cellar((b) => b.cave([[5, 7], [5, 12]], 1))).toBe(true);
    expect(pieceOn(pick(inn(), 0), -1).cave).toBe(true);
    expect(pieceOn(pick(inn(), 0), 1).cave).toBe(false);
  });
});

describe('what the panel says', () => {
  const at = (level: number, cave = false) => ({ floor: { level, name: NAMES[level] }, cave }) as Piece;
  const says = (others: Piece[], stays: House['stays'] = []) => goesAlong({ open: at(0), others, stays });

  test('which floors go, from the top down', () => {
    expect(says([at(1), at(-1)])).toBe('Upper floor and Cellar go along.');
    expect(says([at(-1), at(1)])).toBe('Upper floor and Cellar go along.');
    expect(says([at(-1)])).toBe('Cellar goes along.');
    expect(says([at(1), at(-1), at(2)])).toBe('Attic, Upper floor and Cellar go along.');
  });

  test('which stay, and why', () => {
    const elsewhere = { name: 'Cellar', why: 'elsewhere' } as const, closed = { name: 'Attic', why: 'closed' } as const, beyond = { name: 'Lower cellar', why: 'beyond' } as const;
    expect(says([at(1)], [elsewhere])).toBe('Upper floor goes along. Cellar stays: most of it lies elsewhere.');
    expect(says([], [closed])).toBe("Attic can't be opened, so it stays.");
    expect(says([at(1)], [elsewhere, beyond])).toBe('Upper floor goes along. Cellar stays: most of it lies elsewhere. Lower cellar stays too.');
    expect(says([], [{ ...closed, name: 'Upper floor' }, closed])).toBe("Upper floor and Attic can't be opened, so they stay.");
    expect(says([], [{ ...elsewhere, name: 'Upper floor' }, elsewhere])).toBe('Upper floor and Cellar stay: most of each lies elsewhere.');
    expect(says([], [{ ...beyond, apart: true }])).toBe('Lower cellar stays: a floor between has nothing of this house.');
    // Each way has its own reason.
    expect(says([], [{ ...closed, why: 'beyond', apart: true }, elsewhere, beyond])).toBe('Cellar stays: most of it lies elsewhere. Lower cellar stays too. Attic stays: a floor between has nothing of this house.');
    expect(says([at(1)], [{ name: 'Ground floor', why: 'unpicked' }, elsewhere])).toBe('Upper floor goes along. The rest of this floor stays: pick it too to take it along. Cellar stays: most of it lies elsewhere.');
    expect(says([at(-1)], [{ ...elsewhere, part: true }])).toBe('Cellar goes along. Part of Cellar stays: most of it lies elsewhere.');
  });

  test('that a cave stays', () => {
    expect(says([at(-1, true)])).toBe('Cellar goes along, but its cave stays.');
    expect(says([at(1), at(-1, true)])).toBe('Upper floor and Cellar go along, but the cave on Cellar stays.');
    expect(says([at(-1, true), at(-2, true)])).toBe('Cellar and Lower cellar go along, but the caves on Cellar and Lower cellar stay.');
    expect(goesAlong(pick(inn(), 0)!)).toBe('Upper floor and Cellar go along, but the cave on Cellar stays.');
  });
});

test('five floors of 100 × 100 squares take less than 60 ms', () => {
  const big = () => {
    const b = new MapBuilder('B', 100, 100, 'solid-rock').paint(50, 0, 100, 100, 'wood-planks');
    for (let y = 0; y < 100; y += 10) for (let x = 0; x < 50; x += 10) b.room(x, y, x + 9, y + 9);
    return b.doc;
  };
  const floors = building({ 2: big(), 1: big(), 0: big(), [-1]: big(), [-2]: big() });
  // From the middle, and from the top, where the way leads to the ground floor.
  for (const level of [0, 2]) {
    const ids = all(floors.find((f) => f.level === level)!.doc!), times = Array.from({ length: 5 }, () => {
      const t0 = performance.now();
      expect(houseOf(floors, `f${level}`, ids)!.others).toHaveLength(4);
      return performance.now() - t0;
    });
    expect(Math.min(...times), times.join()).toBeLessThan(60);
  }
});
