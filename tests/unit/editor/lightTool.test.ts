import { expect, test } from 'vitest';
import { keyOnMap } from '../../../src/editor/picked';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { fakeCtx, key, ptr } from './fakeCtx';
import { light } from '../model/items';

test('Escape while dragging a light puts it back', async () => {
  const ctx = await fakeCtx(), t = new LightTool(ctx);
  ctx.doc.lights.push(light('l', 3, 3));
  t.onPointerDown(ptr(3, 3));
  t.onPointerMove(ptr(6, 5));
  expect(ctx.doc.lights[0].pos).toEqual({ x: 6, y: 5 });
  expect(t.onKey(key('Escape'))).toBe(true);
  expect(ctx.doc.lights[0].pos).toEqual({ x: 3, y: 3 });
  // The rest of the drag moves nothing.
  t.onPointerMove(ptr(7, 7));
  t.onPointerUp(ptr(7, 7));
  expect(ctx.doc.lights[0].pos).toEqual({ x: 3, y: 3 });
  expect(ctx.history.canUndo()).toBe(false);
  expect(ctx.calls.selected).toEqual(['l']);
});

test('Escape without a drag is not for the Lights tool', async () => {
  const ctx = await fakeCtx(), t = new LightTool(ctx);
  expect(t.onKey(key('Escape'))).toBe(false);
});

test('Delete before the drag is let go ends the drag first: two Undos bring the light home', async () => {
  const ctx = await fakeCtx(), t = new LightTool(ctx);
  ctx.doc.lights.push(light('l', 3, 3));
  t.onPointerDown(ptr(3, 3));
  t.onPointerMove(ptr(6, 5));
  expect(keyOnMap(ctx, t, key('Delete'))).toBe(true);
  expect(ctx.doc.lights).toEqual([]);
  t.onPointerMove(ptr(7, 7));
  t.onPointerUp(ptr(7, 7));
  ctx.history.undo();
  expect(ctx.doc.lights.map((l) => l.pos)).toEqual([{ x: 6, y: 5 }]);
  ctx.history.undo();
  expect(ctx.doc.lights.map((l) => l.pos)).toEqual([{ x: 3, y: 3 }]);
  expect(ctx.history.canUndo()).toBe(false);
});
