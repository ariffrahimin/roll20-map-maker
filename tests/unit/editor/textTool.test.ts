import { describe, expect, test } from 'vitest';
import { actOnPicked, keyOnMap } from '../../../src/editor/picked';
import { TextTool } from '../../../src/editor/tools/textTool';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc } from '../../../src/model/types';
import { name, note } from '../model/items';
import { fakeCtx, key, ptr } from './fakeCtx';

const LOOK = { letters: 'carved' as const, size: 2, color: '#123c55', rotation: 45 };
const map = (): MapDoc => ({ ...createMap({ width: 10, height: 10 }), names: { items: [name('inn', 3, 3, { text: 'Inn', ...LOOK, rotation: 0 })] }, notes: { items: [note('n4', 6, 6, { number: 4 })] } });
async function make(doc = map()) {
  const ctx = await fakeCtx(doc), tool = new TextTool(ctx);
  const click = (x: number, y: number) => { tool.onPointerDown(ptr(x, y)); tool.onPointerUp(ptr(x, y)); };
  return { ctx, tool, doc, click };
}

test('a click sets a name down right there, with the cursor in it', async () => {
  const { ctx, tool, doc, click } = await make();
  tool.look = LOOK;
  click(7.13, 2.71);
  const made = doc.names!.items[1];
  expect(made).toMatchObject({ pos: { x: 7.13, y: 2.71 }, text: '', ...LOOK });
  expect([ctx.selected(), ctx.writing.id, ctx.calls.editing]).toEqual([[made.id], made.id, made.id]);
  expect(ctx.history.canUndo()).toBe(false);
});

test('with Note it is a note, numbered on from the highest', async () => {
  const { tool, doc, click } = await make();
  tool.kind = 'note';
  click(1, 1);
  expect(doc.notes!.items[1]).toMatchObject({ pos: { x: 1, y: 1 }, number: 5, title: '', text: '' });
});

test('a press that moves on sets nothing down, nor does one beside the map', async () => {
  const { ctx, tool, doc, click } = await make();
  tool.onPointerDown(ptr(7, 2));
  tool.onPointerMove(ptr(8, 2));
  tool.onPointerUp(ptr(8, 2));
  click(-1, 3);
  expect(doc.names!.items).toHaveLength(1);
  expect(ctx.writing.id).toBeNull();
  tool.onPointerDown(ptr(7, 2, { button: 2 }));
  tool.onPointerUp(ptr(7, 2, { button: 2 }));
  expect(doc.names!.items).toHaveLength(1);
});

test('a click on one picks it, and the choice follows its kind', async () => {
  const { ctx, tool, doc, click } = await make();
  click(6, 6);
  expect([ctx.selected(), tool.kind]).toEqual([['n4'], 'note']);
  click(3.2, 3);
  expect([ctx.selected(), tool.kind]).toEqual([['inn'], 'name']);
  expect([doc.names!.items.length, doc.notes!.items.length, ctx.history.canUndo()]).toEqual([1, 1, false]);
  tool.onDoubleClick(ptr(3, 3));
  expect(ctx.calls.editing).toBe('inn');
});

test('a drag moves it as one step, and Esc puts it back', async () => {
  const { ctx, tool, doc } = await make();
  tool.onPointerDown(ptr(3, 3));
  tool.onPointerMove(ptr(4.2, 3.1));
  tool.onPointerMove(ptr(4.6, 3.3));
  tool.onPointerUp(ptr(4.6, 3.3));
  expect(doc.names!.items[0].pos.x).toBeCloseTo(4.6);
  ctx.history.undo();
  expect(doc.names!.items[0].pos).toEqual({ x: 3, y: 3 });
  expect(ctx.history.canUndo()).toBe(false);
  tool.onPointerDown(ptr(6, 6));
  tool.onPointerMove(ptr(8, 8));
  tool.onKey(key('Escape'));
  tool.onPointerUp(ptr(8, 8));
  expect(doc.notes!.items[0].pos).toEqual({ x: 6, y: 6 });
  expect(ctx.history.canUndo()).toBe(false);
});

test('a drag whose release got lost ends as a step at the next press', async () => {
  const { ctx, tool, doc, click } = await make();
  tool.onPointerDown(ptr(3, 3));
  tool.onPointerMove(ptr(6, 3));
  click(8, 8);
  expect(doc.names!.items[0].pos).toEqual({ x: 6, y: 3 });
  ctx.writing.land();
  ctx.undo();
  expect(doc.names!.items[0].pos).toEqual({ x: 3, y: 3 });
});

test('the next name has what the last one has now', async () => {
  const { ctx, tool, doc, click } = await make();
  click(3, 3);
  tool.sync();
  expect(tool.look).toEqual({ ...LOOK, rotation: 0 });
  actOnPicked(ctx, 'rotate');
  actOnPicked(ctx, 'bigger');
  ctx.select([]);
  tool.sync();
  click(8, 8);
  expect(doc.names!.items[1]).toMatchObject({ ...LOOK, rotation: 15, size: 2.2 });
});

describe('the keys', () => {
  test('change what is picked, or else what the next one gets', async () => {
    const { ctx, tool, doc } = await make();
    for (const k of ['r', 'r', ']']) keyOnMap(ctx, tool, key(k));
    keyOnMap(ctx, tool, key('R', { shiftKey: true }));
    expect(tool.look).toMatchObject({ rotation: 15, size: 1.1 });
    expect(ctx.calls.settings).toBeGreaterThan(0);
    ctx.select(['inn']);
    keyOnMap(ctx, tool, key('['));
    expect(doc.names!.items[0].size).toBeCloseTo(1.8);
    keyOnMap(ctx, tool, key('Delete'));
    expect(doc.names).toBeUndefined();
    expect(tool.look.size).toBeCloseTo(1.8);
  });
  test('stop at the smallest and the largest', async () => {
    const { ctx, tool, doc } = await make();
    ctx.select(['inn']);
    for (let i = 0; i < 40; i++) keyOnMap(ctx, tool, key(']'));
    expect(doc.names!.items[0].size).toBe(6);
    for (let i = 0; i < 60; i++) keyOnMap(ctx, tool, key('['));
    expect(doc.names!.items[0].size).toBe(0.3);
  });
});

test.each([['locked', 'Notes is locked'], ['hidden', 'Notes is hidden']] as const)('nothing is set down on notes that are %s', async (flag, text) => {
  const { ctx, tool, doc, click } = await make();
  doc.notes![flag] = true;
  tool.kind = 'note';
  click(1, 1);
  expect([ctx.calls.notices, ctx.calls.blocked]).toEqual([[text], 'text:notes']);
  expect(doc.notes!.items).toHaveLength(1);
  // The names are open.
  tool.kind = 'name';
  click(1, 1);
  expect(doc.names!.items).toHaveLength(2);
});
