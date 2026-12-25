import { expect, test } from 'vitest';
import { WallTool } from '../../../src/editor/tools/wallTool';
import { fakeCtx, key, ptr } from './fakeCtx';

test('two clicks + Enter adds one snapped wall', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.onPointerDown(ptr(1.05, 1.1));
  t.onPointerDown(ptr(4.4, 1.02));
  expect(t.onKey(key('Enter'))).toBe(true);
  expect(ctx.doc.walls).toHaveLength(1);
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1, y: 1 }, { x: 4.4, y: 1 }]);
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

test('door kind draws door segments', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  t.kind = 'door';
  t.onPointerDown(ptr(6, 6));
  t.onPointerDown(ptr(7, 6));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls[0].kinds).toEqual(['door']);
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

test('with Opening chosen, a click away from walls draws nothing and says what to do', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }], kinds: ['wall'] });
  const t = new WallTool(ctx);
  t.kind = 'opening';
  t.onPointerDown(ptr(6, 6));
  t.onPointerDown(ptr(8, 6));
  t.onKey(key('Enter'));
  expect(ctx.doc.walls).toHaveLength(1);
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.calls.notices).toContain('Click a wall to make an opening');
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
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'wall', 'wall']);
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
  expect(ctx.doc.walls[0].points).toEqual([{ x: 1.05, y: 1.1 }, { x: 4.4, y: 1 }, { x: 10, y: 1.5 }]);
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
