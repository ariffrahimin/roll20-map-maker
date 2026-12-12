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

test('clicking an existing segment with door kind converts it', async () => {
  const ctx = await fakeCtx();
  ctx.doc.walls.push({ id: 'w', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }], kinds: ['wall', 'wall'] });
  const t = new WallTool(ctx);
  t.kind = 'door';
  t.onPointerDown(ptr(5.05, 2.5));
  expect(ctx.doc.walls[0].kinds).toEqual(['wall', 'door']);
  expect(ctx.doc.walls).toHaveLength(1);
});

test('commitPending reports whether it threw away an unfinished wall', async () => {
  const ctx = await fakeCtx();
  const t = new WallTool(ctx);
  expect(t.commitPending()).toBe(false);
  t.onPointerDown(ptr(1, 1));
  expect(t.commitPending()).toBe(true);
  expect(t.commitPending()).toBe(false);
});
