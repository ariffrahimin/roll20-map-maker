import { describe, expect, test } from 'vitest';
import { StepPicks } from '../../../src/editor/stepPicks';
import { SelectTool } from '../../../src/editor/tools/selectTool';
import { itemsInBox } from '../../../src/model/boxSelect';
import { History, type Command } from '../../../src/model/history';
import { placeItems, type Placed } from '../../../src/model/placeItems';
import { moveBy } from '../../../src/model/placement';
import { turnItems } from '../../../src/model/turnItems';
import type { MapDoc } from '../../../src/model/types';
import { wholeRooms } from '../../../src/model/wholeRooms';
import { MapBuilder } from '../../../src/templates/builder';
import { TEMPLATES } from '../../../src/templates/templates';
import { checkRooms, crate, snapshot } from '../model/items';
import { fakeCtx, key, ptr } from './fakeCtx';

/** Two rooms that share a wall, the left one picked with a box, its bed too. */
async function pair(bottom = 6) {
  const doc = new MapBuilder('S', 24, 20, 'grass').room(3, 3, 6, bottom, { floor: 'wood-planks' }).room(7, 3, 11, bottom, { floor: 'flagstone' }).doc;
  doc.objects.push(crate('bed', 4.5, 4.5));
  const ctx = await fakeCtx(doc), t = new SelectTool(ctx), ids = itemsInBox(doc, { x: 2.5, y: 2.5, w: 5, h: bottom - 1 });
  ctx.select(ids);
  /** Drags by the floor or the bed at `from`, `dy` squares down. */
  const drag = (from: [number, number], dy: number) => {
    t.onPointerDown(ptr(...from)); t.onPointerMove(ptr(from[0], from[1] + dy / 2)); t.onPointerMove(ptr(from[0], from[1] + dy)); t.onPointerUp(ptr(from[0], from[1] + dy));
  };
  return { ctx, t, doc, ids, drag, before: snapshot(doc) };
}
const roomAt = (d: MapDoc, x: number, y: number) => d.rooms!.ids[y * d.width + x] > 0;
/** The left house stands `dy` squares lower, whole and picked, and the right one where it was. */
function movedWhole(d: MapDoc, picked: string[], dy: number): void {
  expect([[3, 3], [6, 6], [3, 3 + dy], [6, 6 + dy], [7, 3], [11, 6]].map(([x, y]) => roomAt(d, x, y))).toEqual([false, false, true, true, true, true]);
  expect(d.objects[0].pos).toEqual({ x: 4.5, y: 4.5 + dy });
  expect(wholeRooms(d, picked)?.squares).toHaveLength(16);
  checkRooms(d);
}

describe('Undo and Redo bring the selection back with a house', () => {
  test('move, Undo, move again: by the bed or by the floor the whole house goes', async () => {
    for (const from of [[4.5, 4.5], [5.5, 5.5]] as [number, number][]) {
      const { ctx, doc, ids, drag, before } = await pair();
      drag(from, 6);
      movedWhole(doc, ctx.calls.selected, 6);
      ctx.undo();
      expect(snapshot(doc)).toEqual(before);
      expect(ctx.calls.selected).toEqual(ids);
      drag(from, 8);
      movedWhole(doc, ctx.calls.selected, 8);
    }
  });

  test('turn, Undo, turn again', async () => {
    // 4 wide and 3 tall, so that the turn takes it off the shared wall.
    const { ctx, t, doc, ids, before } = await pair(5);
    t.onKey(key('r'));
    const turned = ctx.calls.selected.length;
    expect(ctx.calls.selected).not.toEqual(ids);
    ctx.undo();
    expect([snapshot(doc), ctx.calls.selected]).toEqual([before, ids]);
    t.onKey(key('r'));
    expect(ctx.calls.selected).toHaveLength(turned);
    expect(wholeRooms(doc, ctx.calls.selected)?.squares).toHaveLength(12);
    expect([[3, 6], [5, 6], [6, 3], [7, 3]].map(([x, y]) => roomAt(doc, x, y))).toEqual([true, true, false, true]);
    expect(doc.objects[0].rotation).toBe(90);
    checkRooms(doc);
  });

  test('move, Undo, Redo, move again', async () => {
    const { ctx, doc, drag } = await pair();
    drag([5.5, 5.5], 6);
    const after = ctx.calls.selected;
    ctx.undo(); ctx.redo();
    expect(ctx.calls.selected).toEqual(after);
    drag([5.5, 11.5], 2);
    movedWhole(doc, ctx.calls.selected, 8);
  });

  test('two steps back and forth again', async () => {
    const { ctx, doc, ids, drag, before } = await pair();
    drag([5.5, 5.5], 6);
    const one = ctx.calls.selected;
    drag([5.5, 11.5], 2);
    const two = ctx.calls.selected;
    ctx.undo();
    expect(ctx.calls.selected).toEqual(one);
    ctx.undo();
    expect([snapshot(doc), ctx.calls.selected]).toEqual([before, ids]);
    ctx.redo(); ctx.redo();
    expect(ctx.calls.selected).toEqual(two);
    movedWhole(doc, two, 8);
  });

  test('what was picked since stays picked, as far as it is still there', async () => {
    const { ctx, drag, ids } = await pair();
    drag([5.5, 5.5], 6);
    const after = ctx.calls.selected, made = after.find((id) => !ids.includes(id))!;
    ctx.select(['bed', made]);
    ctx.undo();
    expect(ctx.calls.selected).toEqual(['bed']);
    ctx.redo();
    expect(ctx.calls.selected).toEqual(['bed']);
    // The same things picked in another order are still the same.
    ctx.select([...after].reverse());
    ctx.undo();
    expect(ctx.calls.selected).toEqual(ids);
  });

  test('every room of Greywatch Keep is whole again after move or turn and Undo', async () => {
    const doc = TEMPLATES.find((t) => t.id === 'greywatch-keep')!.build(), ctx = await fakeCtx(doc), w = doc.width, newId = () => crypto.randomUUID();
    let torn = 0;
    for (const room of new Set([...doc.rooms!.ids].filter(Boolean))) {
      const own = [...doc.rooms!.ids].flatMap((id, i) => (id === room ? [[i % w, Math.floor(i / w)]] : [])), xs = own.map((s) => s[0]), ys = own.map((s) => s[1]);
      const x = Math.min(...xs) - 0.4, y = Math.min(...ys) - 0.4, ids = itemsInBox(doc, { x, y, w: Math.max(...xs) + 1.4 - x, h: Math.max(...ys) + 1.4 - y });
      const whole = wholeRooms(doc, ids);
      if (!whole) continue;
      const plans: (() => Placed | null)[] = [() => placeItems(doc, ids, moveBy({ x: x > 2 ? -1 : 1, y: 0 }), newId), () => turnItems(doc, ids, 'right', newId)];
      for (const plan of plans) {
        ctx.select(ids);
        const p = plan();
        if (!p || 'notice' in p) continue;
        ctx.applyPlaced(p);
        if (ids.some((id) => !ctx.calls.selected.includes(id))) torn++;
        ctx.undo();
        expect(wholeRooms(doc, ctx.calls.selected), `room ${room}`).toEqual(whole);
      }
    }
    expect(torn).toBeGreaterThan(0);
  });

  test('a step of one map says nothing about the steps of another', () => {
    const step = (): Command => ({ label: 'Move', do: () => {}, undo: () => {} }), picks = new StepPicks();
    const [a, b] = [0, 1].map(() => new History(new MapBuilder('M', 5, 5, 'grass').doc)), [one, two] = [step(), step()];
    a.apply(one); b.apply(two);
    picks.note(one, ['x'], ['y']);
    expect(picks.back(b.top, 'undo', ['y'])).toBeNull();
    expect(picks.back(a.top, 'undo', ['y'])).toEqual(['x']);
    expect(picks.back(null, 'undo', ['y'])).toBeNull();
  });
});
