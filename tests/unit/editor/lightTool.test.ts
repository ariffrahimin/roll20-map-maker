import { expect, test } from 'vitest';
import { keyOnMap } from '../../../src/editor/picked';
import { LightTool } from '../../../src/editor/tools/lightTool';
import { fakeCtx, key, ptr } from './fakeCtx';
import { light } from '../model/items';
import { LIGHT_KINDS, lightKindOf } from '../../../src/model/lights';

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

test('the first light is a Torch; the next ones have what the tool is set to', async () => {
  const ctx = await fakeCtx(), t = new LightTool(ctx);
  const put = (x: number) => { t.onPointerDown(ptr(x, 1)); t.onPointerUp(ptr(x, 1)); };
  put(1);
  const { label: _, ...candle } = LIGHT_KINDS.candle;
  t.settings = candle;
  put(3); put(5);
  expect(ctx.doc.lights.map(lightKindOf)).toEqual(['torch', 'candle', 'candle']);
  expect(ctx.doc.lights.map((l) => Object.keys(l).sort())).toEqual(Array(3).fill(['color', 'id', 'intensity', 'pos', 'radius']));
  // A light changed later doesn't change the tool, nor the other way round.
  ctx.doc.lights[1].radius = 9;
  expect(t.settings.radius).toBe(LIGHT_KINDS.candle.radius);
});
