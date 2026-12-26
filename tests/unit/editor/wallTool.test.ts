import { expect, test } from 'vitest';
import { WallTool } from '../../../src/editor/tools/wallTool';
import { wallsLayer } from '../../../src/model/layers';
import type { WallKind } from '../../../src/model/types';
import { checkRooms, crate, house, wall } from '../model/items';
import { fakeCtx, key, ptr } from './fakeCtx';

test('two clicks + Enter adds one snapped wall', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1.05, 1.1));
  t.onPointerDown(ptr(4.4, 1.02));
  expect(t.onKey(key('Enter'))).toBe(true);
  expect(ctx.doc.walls).toHaveLength(1);
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }]);
  expect(ctx.doc.walls[0].kinds).toEqual(['wall']);
  expect(ctx.history.canUndo()).toBe(true);
  expect(ctx.calls.preview).toBe(null);
});

test('double-click finishes and does not add a duplicate point', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.onPointerDown(ptr(3, 1));
  t.onPointerDown(ptr(3, 1));
  t.onDoubleClick();
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 3, y: 1 }]);
});

test('alt places points freely', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1.05, 1.1, { alt: true }));
  t.onPointerDown(ptr(2.33, 1.47, { alt: true }));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1.05, y: 1.1 }, { x: 2.33, y: 1.47 }]);
});

test('clicks outside map are clamped', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(5, 3));
  t.onPointerDown(ptr(12, 3));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].points[1]).toEqual({ x: 10, y: 3 });
});

test('Enter with one point adds nothing', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls).toHaveLength(0);
});

test('Esc / commitPending mid-wall leaves no history entry', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.onPointerDown(ptr(2, 1));
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.history.canUndo()).toBe(false);
  t.onPointerDown(ptr(1, 1));
  t.commitPending();
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.calls.preview).toBe(null);
});

test('a door clicked onto a long wall covers just the square under the click', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }], kinds: ['wall', 'wall'] });
  const t = new WallTool(ctx);
  t.kind = 'door';
  t.onPointerDown(ptr(5.05, 2.5));
  expect(ctx.doc.walls).toHaveLength(1);
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 2 }, { x: 5, y: 3 }, { x: 5, y: 4 }]);
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'wall', 'door', 'wall']);
  ctx.history.undo();
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }]);
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'wall']);
});

test('a window at the end of a wall leaves only one wall piece', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 3, y: 2 }, { x: 11, y: 2 }], kinds: ['wall'] });
  const t = new WallTool(ctx);
  t.kind = 'window';
  t.onPointerDown(ptr(10.9, 2.05));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 3, y: 2 }, { x: 10, y: 2 }, { x: 11, y: 2 }]);
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'window']);
});

test('a wall one square long converts whole, and clicking an existing door again changes nothing', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 2, y: 2 }, { x: 3, y: 2 }], kinds: ['wall'] });
  const t = new WallTool(ctx);
  t.kind = 'door';
  t.onPointerDown(ptr(2.5, 2));
  expect(ctx.doc.walls[0].points).toHaveLength(2);
  expect(ctx.doc.walls[0].kinds).toEqual(['door']);
  t.onPointerDown(ptr(2.5, 2));
  expect(ctx.history.canUndo()).toBe(true);
  ctx.history.undo();
  expect(ctx.history.canUndo()).toBe(false);
});

test('commitPending reports whether it threw away an unfinished wall', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  expect(t.commitPending()).toBe(false);
  t.onPointerDown(ptr(1, 1));
  expect(t.commitPending()).toBe(true);
  expect(t.commitPending()).toBe(false);
});

test('new walls take the tool look: standard masonry by default, or the one chosen', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1)); t.onPointerDown(ptr(3, 1)); t.onKey(key('Enter'));
  expect(ctx.doc.walls[0]).toMatchObject({ style: 'masonry', thickness: 'standard' });
  t.look = { style: 'wood', thickness: 'thick' };
  t.onPointerDown(ptr(1, 3)); t.onPointerDown(ptr(3, 3)); t.onKey(key('Enter'));
  expect(ctx.doc.walls[1]).toMatchObject({ style: 'wood', thickness: 'thick' });
  expect(ctx.doc.walls[0]).toMatchObject({ style: 'masonry', thickness: 'standard' });
});

test('an opening clicked onto a wall covers one square, and undo closes it', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }], kinds: ['wall'] });
  const t = new WallTool(ctx);
  t.kind = 'opening';
  t.onPointerDown(ptr(2.5, 1.05));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'opening', 'wall']);
  ctx.history.undo();
  expect(ctx.doc.walls[0].kinds).toEqual(['wall']);
});

test.each([['door', 'Click a wall to put a door in it'], ['window', 'Click a wall to put a window in it'], ['opening', 'Click a wall to make an opening']] as const)('with %s chosen, a click away from walls draws nothing and says what to do', async (kind, says) => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }], kinds: ['wall'] });
  ctx.select(['x']);
  const t = new WallTool(ctx);
  t.kind = kind;
  t.onPointerMove(ptr(6, 6));
  expect([ctx.calls.preview, ctx.calls.previewDot]).toEqual([null, null]);
  t.onPointerDown(ptr(6, 6));
  t.onPointerDown(ptr(8, 6));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls).toHaveLength(1);
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.calls.notices).toEqual([says, says]);
  expect(ctx.selected()).toEqual(['x']);
});

test('choosing Opening while a wall is being drawn still finishes a wall', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.onPointerDown(ptr(4, 1));
  t.kind = 'opening';
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall']);
});

test('a door turns into an opening, and with Wall chosen a click in the opening closes it', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [1, 2, 3, 4].map((x) => ({ x, y: 1 })), kinds: ['wall', 'door', 'wall'] });
  const t = new WallTool(ctx);
  t.kind = 'opening';
  t.onPointerDown(ptr(2.5, 1));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'opening', 'wall']);
  t.kind = 'wall';
  t.onPointerDown(ptr(2.5, 1));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall']);
  expect(ctx.calls.preview).toBe(null);
  // At an opening's end a new wall still starts, so walls can be joined to it.
  ctx.history.undo();
  t.onPointerDown(ptr(2, 1));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'opening', 'wall']);
  expect(ctx.calls.preview).toHaveLength(1);
});

test('with snapping off a wall point lands where it was clicked, inside the map, and Alt snaps it', async () => {
  const ctx = await fakeCtx();
  ctx.calls.snap = false;
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1.05, 1.1));
  t.onPointerMove(ptr(2.33, 1.47));
  expect(ctx.calls.preview).toEqual([{ x: 1.05, y: 1.1 }, { x: 2.33, y: 1.47 }]);
  t.onPointerDown(ptr(4.4, 1.02, { alt: true }));
  t.onPointerDown(ptr(12, 1.5));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1.05, y: 1.1 }, { x: 4, y: 1 }, { x: 10, y: 1.5 }]);
});

test('finishPending makes a wall of what is drawn, as one step, and is ready for the next', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  for (const [x, y] of [[1, 1], [4, 1], [4, 5]]) t.onPointerDown(ptr(x, y));
  t.onPointerMove(ptr(8, 8));
  t.finishPending();
  expect(ctx.doc.walls.map((w) => w.points)).toEqual([[{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 5 }]]);
  expect(ctx.calls.preview).toBeNull();
  t.finishPending();
  expect(ctx.doc.walls).toHaveLength(1);
  for (const [x, y] of [[6, 6], [8, 6]]) t.onPointerDown(ptr(x, y));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls.map((w) => w.points.length)).toEqual([3, 2]);
  ctx.history.undo();
  ctx.history.undo();
  expect(ctx.doc.walls).toEqual([]);
  expect(ctx.history.canUndo()).toBe(false);
});

test('finishPending leaves a single point waiting for the next one', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.finishPending();
  expect(ctx.doc.walls).toEqual([]);
  expect(ctx.calls.preview).toEqual([{ x: 1, y: 1 }]);
  t.onPointerDown(ptr(4, 1));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls.map((w) => w.points)).toEqual([[{ x: 1, y: 1 }, { x: 4, y: 1 }]]);
});

test('points land on the nearest grid crossing, shown by a dot also before the first; Alt places them freely', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  t.onPointerMove(ptr(2.4, 3.6));
  expect([ctx.calls.previewDot, ctx.calls.preview]).toEqual([{ x: 2, y: 4 }, null]);
  t.onPointerMove(ptr(2.4, 3.6, { alt: true }));
  expect(ctx.calls.previewDot).toEqual({ x: 2.4, y: 3.6 });
  t.onPointerDown(ptr(2.4, 3.6));
  t.onPointerMove(ptr(5.6, 3.6));
  expect([ctx.calls.previewDot, ctx.calls.preview]).toEqual([{ x: 6, y: 4 }, [{ x: 2, y: 4 }, { x: 6, y: 4 }]]);
  t.onPointerDown(ptr(5.6, 3.6, { alt: true }));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 2, y: 4 }, { x: 5.6, y: 3.6 }]);
});

test('a click on the first point closes the wall and finishes it', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  for (const [x, y] of [[1, 1], [4, 1], [4, 4], [1, 4]]) t.onPointerDown(ptr(x, y));
  expect(ctx.doc.walls).toEqual([]);
  t.onPointerDown(ptr(1.3, 0.8));
  expect(ctx.doc.walls).toHaveLength(1);
  expect(ctx.doc.walls[0].kinds).toHaveLength(4);
  expect(ctx.doc.walls[0].points).toEqual([[1, 1], [4, 1], [4, 4], [1, 4], [1, 1]].map(([x, y]) => ({ x, y })));
  expect(ctx.calls.preview).toBeNull();
  ctx.history.undo();
  expect(ctx.doc.walls).toEqual([]);
  // Three points are enough, two are not: that is a wall there and back.
  for (const [x, y] of [[1, 1], [4, 1], [4, 4], [1, 1]]) t.onPointerDown(ptr(x, y));
  expect(ctx.doc.walls[0].kinds).toHaveLength(3);
  for (const [x, y] of [[6, 6], [8, 6], [6, 6]]) t.onPointerDown(ptr(x, y));
  expect(ctx.doc.walls).toHaveLength(1);
});

test('a first point that was placed freely is found again, with and without Alt', async () => {
  for (const alt of [true, false]) {
    const ctx = await fakeCtx(), t = new WallTool(ctx);
    for (const [x, y] of [[1.4, 1.3], [4.2, 1.1], [4.4, 4.3]]) t.onPointerDown(ptr(x, y, { alt: true }));
    t.onPointerMove(ptr(1.45, 1.35, { alt }));
    expect(ctx.calls.previewDot).toEqual({ x: 1.4, y: 1.3 });
    t.onPointerDown(ptr(1.45, 1.35, { alt }));
    expect(ctx.doc.walls[0].points.at(-1)).toEqual({ x: 1.4, y: 1.3 });
  }
});

test('Backspace and Undo each take back one point; the last one drops the wall, and what was picked is safe', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  ctx.select(['x']);
  expect([t.takeBack(), t.onKey(key('Delete'))]).toEqual([false, false]);
  expect(ctx.selected()).toEqual(['x']);
  for (const [x, y] of [[1, 1], [4, 1], [4, 4]]) t.onPointerDown(ptr(x, y));
  expect(ctx.selected()).toEqual([]);
  t.onPointerMove(ptr(6, 4));
  expect(t.onKey(key('Backspace'))).toBe(true);
  expect(ctx.calls.preview).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 6, y: 4 }]);
  expect(t.takeBack()).toBe(true);
  expect(t.onKey(key('Backspace'))).toBe(true);
  expect(ctx.calls.preview).toBeNull();
  expect([t.takeBack(), t.onKey(key('Backspace')), t.commitPending()]).toEqual([false, false, false]);
  expect(ctx.history.canUndo()).toBe(false);
});

const row = (kinds: WallKind[], ...xs: number[]) => ({ ...wall('w', ...xs.map((x): [number, number] => [x, 2])), kinds });

test('zoomed out, a door is found within 10 screen pixels of its wall, and no further', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  ctx.doc.walls.push(row(['wall'], 1, 6));
  ctx.pxPerSquare = () => 30;
  t.kind = 'door';
  t.onPointerMove(ptr(3.5, 2.5));
  expect(ctx.calls.preview).toBeNull();
  t.onPointerDown(ptr(3.5, 2.5));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall']);
  t.onPointerDown(ptr(3.5, 2.3));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'door', 'wall']);
  // Never further than 0.45 of a square, and never less than 0.2.
  ctx.pxPerSquare = () => 5;
  t.onPointerDown(ptr(1.5, 2.46));
  expect(ctx.doc.walls[0].kinds).toHaveLength(3);
  t.onPointerDown(ptr(1.5, 2.44));
  expect(ctx.doc.walls[0].kinds).toHaveLength(4);
  ctx.pxPerSquare = () => 280;
  t.onPointerDown(ptr(5.5, 2.19));
  expect(ctx.doc.walls[0].kinds).toHaveLength(5);
});

test.each(['door', 'window', 'opening'] as const)('the %s shown under the pointer is the one a click makes and picks, in one step', async (kind) => {
  const ctx = await fakeCtx(house()), t = new WallTool(ctx), { doc } = ctx;
  t.kind = kind;
  doc.objects.push(crate('crate', 3.5, 3.5));
  ctx.select(['crate']);
  for (const [x, y] of [[7.1, 2.3], [3.4, 1.9], [10.95, 5.5]]) {
    t.onPointerMove(ptr(x, y));
    const [a, b] = ctx.calls.preview!;
    expect([ctx.calls.previewKind, ctx.calls.previewDot]).toEqual([kind, null]);
    t.onPointerDown(ptr(x, y));
    const [id] = ctx.selected(), found = doc.walls.flatMap((w) => w.kinds.flatMap((k, i) => (k === kind && w.points[i].x === a.x && w.points[i].y === a.y ? [w.points[i + 1]] : [])));
    expect(found).toEqual([b]);
    expect(id).toMatch(new RegExp(`@${(a.x + b.x) / 2},${(a.y + b.y) / 2}$`));
    checkRooms(doc);
    // It is there now: nothing more to show or to say, and another click changes nothing.
    expect(ctx.calls.preview).toBeNull();
    const top = ctx.history.top;
    t.onPointerDown(ptr(x, y));
    expect(ctx.history.top).toBe(top);
    expect(ctx.selected()).toEqual([id]);
  }
  expect(ctx.calls.notices).toEqual([]);
  for (let i = 0; i < 3; i++) ctx.undo();
  expect(ctx.selected()).toEqual(['crate']);
  expect(ctx.history.canUndo()).toBe(false);
});

test.each(['door', 'window', 'opening'] as const)('with Wall chosen a click on a %s closes it, as shown, and leaves no corners; at its ends a wall starts', async (kind) => {
  const ctx = await fakeCtx(), t = new WallTool(ctx), { doc } = ctx;
  doc.walls = [row(['wall', kind, 'wall'], 1, 3, 4, 8)];
  t.onPointerMove(ptr(3.5, 2.1));
  expect([ctx.calls.preview, ctx.calls.previewKind, ctx.calls.previewDot]).toEqual([[{ x: 3, y: 2 }, { x: 4, y: 2 }], 'wall', null]);
  t.onPointerDown(ptr(3.5, 2.1));
  expect(doc.walls).toEqual([row(['wall'], 1, 8)]);
  expect([ctx.calls.preview, ctx.calls.previewDot, ctx.selected()]).toEqual([null, { x: 4, y: 2 }, []]);
  ctx.undo();
  t.onPointerMove(ptr(3.8, 2.1));
  expect([ctx.calls.preview, ctx.calls.previewDot]).toEqual([null, { x: 4, y: 2 }]);
  t.onPointerDown(ptr(3.8, 2.1));
  expect(doc.walls[0].kinds).toEqual(['wall', kind, 'wall']);
  expect(ctx.calls.preview).toEqual([{ x: 4, y: 2 }]);
});

test.each([['plain', 'thin', 0.12], ['masonry', 'standard', 0.32], ['battlement', 'thick', 0.55], [undefined, undefined, 0.24]] as const)('the wall shown over a door is as wide as its %s %s wall', async (style, thickness, width) => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ ...row(['wall', 'door', 'wall'], 1, 3, 4, 6), style, thickness });
  const t = new WallTool(ctx);
  t.onPointerMove(ptr(3.5, 2));
  expect([ctx.calls.previewKind, ctx.calls.previewWidth]).toEqual(['wall', width]);
  // A door keeps its own look, whatever the wall.
  t.kind = 'door';
  t.onPointerMove(ptr(1.5, 2));
  expect([ctx.calls.previewKind, ctx.calls.previewWidth]).toEqual(['door', undefined]);
});

test('closing the door between two rooms keeps them closed', async () => {
  const ctx = await fakeCtx(house()), t = new WallTool(ctx);
  t.onPointerDown(ptr(7, 4.5));
  checkRooms(ctx.doc);
  expect(ctx.doc.walls.flatMap((w) => w.kinds).filter((k) => k !== 'wall')).toEqual(['door']);
});

test('nothing is shown on a locked or hidden walls layer, after the pointer left, or once Undo took the wall away', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx), layer = wallsLayer(ctx.doc), shown = () => [ctx.calls.preview, ctx.calls.previewDot];
  for (const kind of ['door', 'wall'] as const) {
    t.kind = 'wall';
    for (const x of [1, 6]) t.onPointerDown(ptr(x, 2));
    t.onKey(key('Enter'));
    t.kind = kind;
    const [x, y] = kind === 'door' ? [3.5, 2] : [3.5, 5];
    for (const closed of ['locked', 'hidden'] as const) {
      layer[closed] = true;
      t.onPointerMove(ptr(x, y));
      expect(shown(), closed).toEqual([null, null]);
      delete layer[closed];
    }
    t.onPointerMove(ptr(x, y));
    expect(shown().filter(Boolean)).toHaveLength(1);
    t.onPointerLeave();
    expect(shown()).toEqual([null, null]);
    t.sync();
    expect(shown()).toEqual([null, null]);
    t.onPointerMove(ptr(3.5, 2));
    ctx.history.undo();
    t.sync();
    expect(ctx.calls.preview).toBeNull();
    t.cancel();
    expect(shown()).toEqual([null, null]);
  }
});

test('the points of a wall stay when the pointer leaves the map, without the piece that followed it', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  t.onPointerDown(ptr(1, 1));
  t.onPointerDown(ptr(4, 1));
  t.onPointerMove(ptr(9, 9));
  t.onPointerLeave();
  expect([ctx.calls.preview, ctx.calls.previewDot]).toEqual([[{ x: 1, y: 1 }, { x: 4, y: 1 }], null]);
  t.onKey(key('Enter'));
  expect(ctx.doc.walls).toHaveLength(1);
});

test('Redo keeps the wall that is being drawn, as it does a road; Esc without one is not for the Walls tool', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  expect([t.drawing, t.onKey(key('Escape'))]).toEqual([false, false]);
  for (const [x, y] of [[1, 1], [4, 1]]) t.onPointerDown(ptr(x, y));
  expect([t.commitPending(true), t.drawing]).toEqual([false, true]);
  t.onPointerDown(ptr(4, 4));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }]);
  expect(t.drawing).toBe(false);
});

test('a wall being drawn when its layer is locked, as Redo may do, adds nothing there', async () => {
  const ctx = await fakeCtx(), t = new WallTool(ctx);
  for (const [x, y] of [[1, 1], [4, 1]]) t.onPointerDown(ptr(x, y));
  wallsLayer(ctx.doc).locked = true;
  t.onKey(key('Enter'));
  expect([ctx.doc.walls, ctx.history.canUndo(), ctx.calls.notices]).toEqual([[], false, ['Walls is locked']]);
});
