import { describe, expect, test } from 'vitest';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import { setRooms } from '../../../src/model/commands';
import { unitEdges } from '../../../src/model/roomWalls';
import type { MapDoc } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { house, snapshot, wall } from '../model/items';
import { itemsInBox } from '../../../src/model/boxSelect';
import { fakeCtx, key, ptr } from './fakeCtx';

/** A hall 5 wide and a bedroom 4 wide, 5 deep, side by side on a 14 × 10 map, with the wall between them at x = 7. */
const twoRooms = () => new MapBuilder('T', 14, 10, 'grass').room(2, 2, 6, 6, { floor: 'wood-planks' }).room(7, 2, 10, 6).doc;
/** The room wall over this edge. */
const wallAt = (doc: MapDoc, dir: 'h' | 'v', x: number, y: number) => doc.walls.find((w) => w.room && unitEdges(w)?.some((e) => e.dir === dir && e.x === x && e.y === y));
/** How many squares of row `y` each room has. */
const row = (doc: MapDoc, y = 3) => {
  const at = [...doc.rooms!.ids.slice(y * doc.width, (y + 1) * doc.width)];
  return [1, 2].map((room) => at.filter((n) => n === room).length);
};

type At = [number, number];
async function open(doc = twoRooms()) {
  const ctx = await fakeCtx(doc), t = new SelectTool(ctx);
  const press = (at: At, mods = {}) => t.onPointerDown(ptr(...at, mods)), go = (at: At, mods = {}) => t.onPointerMove(ptr(...at, mods)), up = (at: At, mods = {}) => t.onPointerUp(ptr(...at, mods));
  const drag = (from: At, to: At, mods = {}) => { press(from, mods); go(to, mods); up(to, mods); };
  const preview = () => [ctx.calls.previewCopy, ctx.calls.previewLabel];
  return { ctx, t, doc, press, go, up, drag, preview, before: snapshot(doc), id: wallAt(doc, 'v', 7, 4)?.id };
}
const NONE = [null, null];

test('dragging the wall between two rooms makes one larger and the other smaller, in one step', async () => {
  const { ctx, doc, press, go, up, preview, before, id } = await open();
  press([7, 4.5]);
  expect(ctx.calls.selected).toEqual([id]);
  expect(preview()).toEqual(NONE);
  go([9.4, 4.9]);
  expect(ctx.calls.previewLabel).toEqual({ text: '7 × 5', at: { x: 9.4, y: 4.9 } });
  expect(ctx.calls.previewCopy).not.toBeNull();
  expect(ctx.calls.marksMove).toBe(false);
  expect(snapshot(doc)).toEqual(before);
  up([9.4, 4.9]);
  expect(row(doc)).toEqual([7, 2]);
  const now = wallAt(doc, 'v', 9, 4)!;
  expect(now.id).not.toBe(id);
  expect(ctx.calls.selected).toEqual([now.id]);
  expect(preview()).toEqual(NONE);
  ctx.undo();
  expect(snapshot(doc)).toEqual(before);
  expect(ctx.calls.selected).toEqual([id]);
  expect(ctx.history.canUndo()).toBe(false);
  ctx.redo();
  expect(ctx.calls.selected).toEqual([now.id]);
});

test('the size is that of the room that grows, and a side outside is dragged as well', async () => {
  const { ctx, doc, press, go, up } = await open();
  press([7, 4.5]); go([5.4, 4.5]);
  expect(ctx.calls.previewLabel!.text).toBe('6 × 5');
  go([7, 4.6]);
  up([7, 4.6]);
  press([4.5, 2]); go([4.5, 0.8]);
  expect(ctx.calls.previewLabel!.text).toBe('5 × 6');
  go([4.5, 3.1]);
  expect(ctx.calls.previewLabel!.text).toBe('5 × 4');
  up([4.5, 3.1]);
  expect([2, 3].map((y) => row(doc, y))).toEqual([[0, 4], [5, 4]]);
});

test('the outline is worked out anew only when the step changes', async () => {
  const { ctx, press, go } = await open();
  press([7, 4.5]); go([8.1, 4.5]);
  const first = ctx.calls.previewCopy;
  go([8.3, 4.7]);
  expect(ctx.calls.previewCopy).toBe(first);
  expect(ctx.calls.previewLabel!.at).toEqual({ x: 8.3, y: 4.7 });
  go([8.6, 4.7]);
  expect(ctx.calls.previewCopy).not.toBe(first);
});

test('it stops where the side can go no further, both ways, and comes back with the pointer', async () => {
  const { ctx, doc, press, go, up } = await open();
  press([7, 4.5]); go([30, 4.5]);
  expect(ctx.calls.previewLabel!.text).toBe('8 × 5');
  go([-30, 4.5]);
  expect(ctx.calls.previewLabel!.text).toBe('8 × 5');
  up([-30, 4.5]);
  expect(row(doc)).toEqual([1, 8]);
});

test('a click, a press that barely moves, and a way back to the start change nothing', async () => {
  for (const [far, back] of [[7, 7], [7.05, 7.05], [9, 7.3]]) {
    const { ctx, doc, press, go, up, preview, before, id } = await open();
    press([7, 4.5]); go([far, 4.5]);
    if (far !== 9) expect(preview()).toEqual(NONE);
    go([back, 4.5]); up([back, 4.5]);
    expect(snapshot(doc)).toEqual(before);
    expect([ctx.calls.selected, ctx.history.canUndo(), preview()]).toEqual([[id], false, NONE]);
  }
});

test('a wall that is picked already, and one that is not while others are, are dragged by their side too', async () => {
  const { ctx, doc, drag, id } = await open();
  ctx.select([id!]);
  drag([7, 4.5], [8, 4.5]);
  expect(row(doc)).toEqual([6, 3]);
  ctx.select([wallAt(doc, 'v', 2, 4)!.id, wallAt(doc, 'v', 11, 4)!.id]);
  drag([8, 4.5], [9, 4.5]);
  expect(row(doc)).toEqual([7, 2]);
});

test('a side in pieces can be dragged again and again: only the piece that was held is picked', async () => {
  const b = new MapBuilder('T', 14, 10, 'grass').room(2, 2, 6, 6).room(7, 2, 10, 6).opening('door', 7, 3.5).opening('window', 7, 5.5);
  const { ctx, doc, drag } = await open(b.doc);
  drag([7, 4.5], [8, 4.5]);
  expect(ctx.calls.selected).toEqual([wallAt(doc, 'v', 8, 4)!.id]);
  drag([8, 4.5], [9, 4.5]);
  expect(row(doc)).toEqual([7, 2]);
  expect(ctx.calls.selected).toEqual([wallAt(doc, 'v', 9, 4)!.id]);
});

test('where the side closes up at the pointer, the nearest piece that still stands is picked, to be dragged again', async () => {
  // A room like a C: the arm at x 4 comes down one square.
  const { ctx, doc, drag } = await open(new MapBuilder('T', 10, 8, 'grass').room(1, 1, 5, 1).room(1, 1, 1, 4).room(4, 1, 4, 2).doc);
  drag([2, 2.5], [4, 2.5]);
  expect([2, 3, 4].map((y) => row(doc, y)[0])).toEqual([4, 3, 3]);
  expect(ctx.calls.selected).toEqual([wallAt(doc, 'v', 4, 3)!.id]);
  drag([4, 3.6], [5, 3.6]);
  expect([2, 3, 4].map((y) => row(doc, y)[0])).toEqual([4, 4, 4]);
});

test('Shift or Alt pressed and let go on the way changes nothing about the drag', async () => {
  for (const mods of [{ alt: true }, { shift: true }]) {
    for (const last of [mods, {}]) {
      const { ctx, doc, press, go, up, id } = await open();
      press([7, 4.5]); go([8.4, 4.5]); go([8.4, 4.5], mods);
      expect(ctx.calls.previewLabel!.text).toBe('6 × 5');
      go([9.4, 4.5], mods); go([9.4, 4.5], last); up([9.4, 4.5], last);
      expect(row(doc)).toEqual([7, 2]);
      expect(ctx.calls.selected).toEqual([wallAt(doc, 'v', 9, 4)!.id]);
      ctx.undo();
      expect([ctx.calls.selected, ctx.history.canUndo()]).toEqual([[id], false]);
    }
  }
});

test('a click picks the wall, a double-click its room, which is then carried whole by that wall', async () => {
  const { ctx, t, doc, press, go, up, preview, id } = await open(), at: At = [2, 4.5], left = wallAt(doc, 'v', 2, 4)!.id;
  const click = () => { press(at); up(at); };
  click();
  expect(ctx.calls.selected).toEqual([left]);
  click();
  t.onDoubleClick(ptr(...at));
  expect(ctx.calls.selected.length).toBeGreaterThan(3);
  expect(ctx.calls.selected).toContain(id);
  press(at); go([1, 4.5]);
  expect(t.carry).not.toBeNull();
  expect(preview()[1]).toBeNull();
  up([1, 4.5]);
  expect([row(doc), doc.rooms!.ids[3 * doc.width + 1]]).toEqual([[5, 4], 1]);
});

test('with Snap off a side still goes by whole squares', async () => {
  const { ctx, doc, drag } = await open();
  ctx.calls.snap = false;
  drag([7, 4.5], [8.4, 4.5]);
  expect(row(doc)).toEqual([6, 3]);
});

describe('the wall alone', () => {
  test('moves with Alt, by whole squares also with Snap off, and the rooms stay', async () => {
    for (const snap of [true, false]) {
      const { ctx, doc, drag, press, go, up, preview, id } = await open(), rooms = doc.rooms;
      ctx.calls.snap = snap;
      drag([7, 4.5], [9.4, 4.5], { alt: true });
      expect(doc.walls.find((w) => w.id === id)!.points.map((p) => p.x)).toEqual([9, 9]);
      expect([doc.rooms, preview()]).toEqual([rooms, NONE]);
      ctx.undo();
      // Alt let go on the way changes nothing.
      press([7, 4.5], { alt: true }); go([9.4, 4.5]); up([9.4, 4.5]);
      expect(doc.walls.find((w) => w.id === id)!.points.map((p) => p.x)).toEqual([9, 9]);
      expect(doc.rooms).toBe(rooms);
    }
  });
  test('moves as one of two that are picked, freely with Alt', async () => {
    const { ctx, doc, drag, id } = await open(), rooms = doc.rooms, left = wallAt(doc, 'v', 2, 4)!.id;
    const xs = () => [left, id].map((i) => doc.walls.find((w) => w.id === i)!.points[0].x);
    ctx.select([left, id!]);
    drag([7, 4.5], [9.4, 4.5]);
    expect(xs()).toEqual([4, 9]);
    ctx.undo();
    ctx.select([left, id!]);
    drag([7, 4.5], [9.4, 4.5], { alt: true });
    expect(xs().map((x) => +x.toFixed(3))).toEqual([4.4, 9.4]);
    expect(doc.rooms).toBe(rooms);
  });
  test('moves when it was drawn by hand, or is a room wall off the grid', async () => {
    const doc = twoRooms();
    doc.walls.push(wall('hand', [3, 8], [6, 8]), { ...wall('off', [8.5, 8.5], [12.5, 8.5]), room: true });
    const { ctx, drag } = await open(doc), rooms = doc.rooms;
    drag([4.5, 8], [4.5, 9]);
    drag([10.5, 8.5], [10.5, 7.7], { alt: true });
    expect(['hand', 'off'].map((i) => doc.walls.find((w) => w.id === i)!.points[0].y)).toEqual([9, 7.7]);
    expect([doc.rooms, ctx.calls.notices]).toEqual([rooms, []]);
  });
});

test('a picked house is carried by its wall, not stretched', async () => {
  const { ctx, t, doc, press, go, up } = await open();
  ctx.select(itemsInBox(doc, { x: 1.5, y: 1.5, w: 10, h: 6 }));
  press([7, 4.5]); go([8, 5.5]);
  expect(t.carry).not.toBeNull();
  up([8, 5.5]);
  expect(row(doc, 3)).toEqual([5, 4]);
  expect(row(doc, 2)).toEqual([0, 0]);
});

describe('what ends the drag', () => {
  test('Esc puts it down where it was, still picked, and the rest of the drag does nothing', async () => {
    const { ctx, t, doc, press, go, up, preview, before, id } = await open();
    press([7, 4.5]); go([9, 4.5]);
    expect(t.onKey(key('Escape'))).toBe(true);
    expect(preview()).toEqual(NONE);
    go([10, 4.5]); up([10, 4.5]);
    expect([snapshot(doc), ctx.calls.selected, ctx.history.canUndo(), preview()]).toEqual([before, [id], false, NONE]);
  });
  test('another map or size drops it', async () => {
    const { ctx, t, doc, press, go, up, preview, before } = await open();
    press([7, 4.5]); go([9, 4.5]);
    t.cancel();
    up([9, 4.5]);
    expect([snapshot(doc), ctx.history.canUndo(), preview()]).toEqual([before, false, NONE]);
  });
  test('Undo, Save, another tool and a press after a lost release land it', async () => {
    const { ctx, t, doc, press, go, up, preview } = await open();
    press([7, 4.5]); go([9, 4.5]);
    // False: Undo then takes the move back.
    expect(t.commitPending()).toBe(false);
    expect([row(doc), preview()]).toEqual([[7, 2], NONE]);
    go([10, 4.5]); up([10, 4.5]);
    expect(row(doc)).toEqual([7, 2]);
    press([9, 4.5]); go([8, 4.5]);
    press([1, 1]); up([1, 1]);
    expect([row(doc), preview()]).toEqual([[6, 3], NONE]);
    ctx.undo(); ctx.undo();
    expect([row(doc), ctx.history.canUndo()]).toEqual([[5, 4], false]);
  });
  test('a turn key or Delete ends it first, as a step of its own', async () => {
    for (const k of ['r', 'Delete']) {
      const { ctx, t, doc, press, go, preview } = await open();
      press([7, 4.5]); go([9, 4.5]);
      expect(t.onKey(key(k))).toBe(true);
      expect([row(doc), preview()]).toEqual([[7, 2], NONE]);
      expect(wallAt(doc, 'v', 9, 4)).toBeUndefined();
      ctx.undo();
      expect(wallAt(doc, 'v', 9, 4)).toBeDefined();
      ctx.undo();
      expect([row(doc), ctx.history.canUndo()]).toEqual([[5, 4], false]);
    }
  });
});

describe('when it can not land', () => {
  test.each(['locked', 'hidden'] as const)('Walls %s meanwhile: nothing moves, and it says why', async (how) => {
    const { ctx, t, doc, press, go, preview } = await open();
    press([7, 4.5]); go([9, 4.5]);
    doc.layers.find((l) => l.kind === 'walls')![how] = true;
    const before = snapshot(doc);
    // True: Undo right now must not take back the step before as well.
    expect(t.commitPending()).toBe(true);
    expect([snapshot(doc), ctx.calls.notices, ctx.history.canUndo(), preview()]).toEqual([before, [`Walls is ${how}`], false, NONE]);
  });
  test('a locked floor keeps the room as it is, and the wall picked', async () => {
    const { ctx, doc, drag, preview, id } = await open();
    doc.layers[0].locked = true;
    const before = snapshot(doc);
    drag([7, 4.5], [9, 4.5]);
    expect([snapshot(doc), ctx.calls.notices, ctx.calls.selected, ctx.history.canUndo(), preview()]).toEqual([before, [`${doc.layers[0].name} is locked`], [id], false, NONE]);
  });
  test('a locked Roofs layer keeps a roofed room as it is', async () => {
    const doc = house();
    doc.layers.find((l) => l.kind === 'roofs')!.locked = true;
    const { ctx, press, go, up, preview, before } = await open(doc);
    press([2, 5.5]); go([1, 5.5]);
    expect(ctx.calls.previewLabel!.text).toBe('6 × 5');
    up([1, 5.5]);
    expect([snapshot(doc), ctx.calls.notices, ctx.calls.selected, ctx.history.canUndo(), preview()]).toEqual([before, ['Roofs is locked'], [wallAt(doc, 'v', 2, 5)!.id], false, NONE]);
  });
  test('Delete and the turn keys then do nothing more', async () => {
    for (const k of ['Delete', 'r', 'f']) {
      const { ctx, t, doc, press, go, up, preview, id } = await open();
      doc.layers[0].locked = true;
      const before = snapshot(doc);
      press([7, 4.5]); go([9, 4.5]);
      expect(t.onKey(key(k)), k).toBe(true);
      up([9, 4.5]);
      expect([snapshot(doc), ctx.calls.notices, ctx.calls.selected, ctx.history.canUndo(), preview()], k).toEqual([before, [`${doc.layers[0].name} is locked`], [id], false, NONE]);
    }
  });
  test('rooms that changed meanwhile stay as they are, on the way and on release', async () => {
    for (const moved of [true, false]) {
      const { ctx, doc, press, go, up, preview } = await open();
      press([7, 4.5]); go([9, 4.5]);
      ctx.history.apply(setRooms(undefined, []));
      const before = snapshot(doc);
      if (moved) go([8, 4.5]);
      up([8, 4.5]);
      expect([snapshot(doc), ctx.calls.notices, preview()]).toEqual([before, ['The rooms changed while you dragged the wall, so nothing moved'], NONE]);
      ctx.history.undo();
      expect(ctx.history.canUndo()).toBe(false);
    }
  });
});

test('a hidden roof goes along, and a word says so', async () => {
  const doc = house();
  doc.layers.find((l) => l.kind === 'roofs')!.hidden = true;
  const { ctx, drag } = await open(doc);
  drag([2, 5.5], [1, 5.5]);
  expect(doc.rooms!.roofs![5 * doc.width + 1]).toBeGreaterThan(0);
  expect(ctx.calls.notices).toEqual(['Roofs is hidden']);
});
