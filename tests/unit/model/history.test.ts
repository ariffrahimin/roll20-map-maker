import { describe, expect, test } from 'vitest';
import { addObject } from '../../../src/model/commands';
import { History, type Command } from '../../../src/model/history';
import { createMap } from '../../../src/model/mapDoc';
import type { PlacedObject } from '../../../src/model/types';

const obj = (id: string): PlacedObject => ({ id, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });

test('undo/redo add object', () => {
  const d = createMap({});
  const h = new History(d);
  h.apply(addObject(obj('a')));
  expect(d.objects).toHaveLength(1);
  expect(h.undo()).toBe(true);
  expect(d.objects).toHaveLength(0);
  expect(h.redo()).toBe(true);
  expect(d.objects).toHaveLength(1);
});

test('undo and redo return false when there is nothing to do', () => {
  const h = new History(createMap({}));
  expect(h.canUndo()).toBe(false);
  expect(h.undo()).toBe(false);
  expect(h.redo()).toBe(false);
});

test('new command clears redo stack', () => {
  const h = new History(createMap({}));
  h.apply(addObject(obj('a')));
  h.undo();
  expect(h.canRedo()).toBe(true);
  h.apply(addObject(obj('b')));
  expect(h.canRedo()).toBe(false);
});

test('history limit drops oldest', () => {
  const d = createMap({});
  const h = new History(d, 3);
  for (const id of ['a', 'b', 'c', 'd', 'e']) h.apply(addObject(obj(id)));
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(false);
  expect(d.objects.map((o) => o.id)).toEqual(['a', 'b']);
});

test('dirty tracks markSaved', () => {
  const h = new History(createMap({}));
  expect(h.dirty).toBe(false);
  h.apply(addObject(obj('a')));
  expect(h.dirty).toBe(true);
  h.markSaved();
  expect(h.dirty).toBe(false);
  h.undo();
  expect(h.dirty).toBe(true);
  h.redo();
  expect(h.dirty).toBe(false);
});

test('onChange fires on apply, undo and redo and can unsubscribe', () => {
  const h = new History(createMap({}));
  let n = 0;
  const off = h.onChange(() => n++);
  h.apply(addObject(obj('a')));
  h.undo();
  h.redo();
  expect(n).toBe(3);
  off();
  h.undo();
  expect(n).toBe(3);
});

test('markUnsaved keeps the map dirty even after undoing back to the start', () => {
  // Restored autosaves: the recovered map must stay "unsaved" whatever the user undoes.
  const h = new History(createMap({}));
  h.markUnsaved();
  expect(h.dirty).toBe(true);
  h.apply(addObject(obj('a')));
  h.undo();
  expect(h.dirty).toBe(true);
  h.markSaved();
  expect(h.dirty).toBe(false);
});

test('history drops the oldest steps once their memory passes the byte budget', () => {
  const d = createMap({});
  const h = new History(d, 200, 1000);
  const big = (id: string) => ({ ...addObject(obj(id)), bytes: 400 });
  h.apply(big('a'));
  h.apply(big('b'));
  h.apply(big('c')); // 1200 bytes > 1000: 'a' can no longer be undone
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(true);
  expect(h.undo()).toBe(false);
  expect(d.objects.map((o) => o.id)).toEqual(['a']);
});

test('the newest step is kept even if it alone is over the byte budget', () => {
  const h = new History(createMap({}), 200, 100);
  h.apply({ ...addObject(obj('a')), bytes: 500 });
  expect(h.canUndo()).toBe(true);
});

const heavy = (id: string, bytes: number) => ({ ...addObject(obj(id)), bytes });

test('bytes sums the done steps', () => {
  const h = new History(createMap({}));
  expect(h.bytes).toBe(0);
  h.apply(heavy('a', 100));
  h.apply(heavy('b', 50));
  h.apply(addObject(obj('c')));
  expect(h.bytes).toBe(150);
  h.undo();
  h.undo();
  expect(h.bytes).toBe(100);
});

test('dropOldest removes the oldest step and a saved state before it can no longer be reached', () => {
  const h = new History(createMap({}));
  h.markSaved();
  h.apply(addObject(obj('a')));
  h.apply(addObject(obj('b')));
  expect(h.dropOldest()).toBe(true);
  while (h.undo());
  expect(h.dirty).toBe(true);
});

test('dropOldest keeps a saved state after the dropped step reachable', () => {
  const h = new History(createMap({}));
  h.apply(addObject(obj('a')));
  h.apply(addObject(obj('b')));
  h.markSaved();
  expect(h.dropOldest()).toBe(true);
  expect(h.dirty).toBe(false);
  h.undo();
  expect(h.dirty).toBe(true);
  h.redo();
  expect(h.dirty).toBe(false);
});

test('dropOldest on an empty history returns false', () => {
  expect(new History(createMap({})).dropOldest()).toBe(false);
});

test('markSaved at an earlier save point: only the state of that point counts as saved', () => {
  const d = createMap({});
  const h = new History(d);
  h.apply(addObject(obj('a')));
  const at = h.savePoint();
  h.apply(addObject(obj('b')));
  h.markSaved(at);
  expect(h.dirty).toBe(true);
  h.undo();
  expect(h.dirty).toBe(false);
  h.redo();
  expect(h.dirty).toBe(true);

  // Undone past the point, then a different step: the saved state is gone.
  const at2 = h.savePoint();
  h.undo();
  h.undo();
  h.markSaved(at2);
  expect(h.dirty).toBe(true);
  h.redo();
  expect(h.dirty).toBe(true);
  h.redo();
  expect(h.dirty).toBe(false);
  h.undo();
  h.apply(addObject(obj('c')));
  expect(h.dirty).toBe(true);
  const at3 = h.savePoint();
  h.undo();
  h.apply(addObject(obj('d')));
  h.markSaved(at3);
  expect(h.dirty).toBe(true);
  h.undo();
  expect(h.dirty).toBe(true);
});

test('markSaved at a save point taken on an empty history, and after the oldest steps are dropped', () => {
  const d = createMap({});
  const h = new History(d, 2);
  h.markUnsaved();
  const empty = h.savePoint();
  h.apply(addObject(obj('a')));
  h.markSaved(empty);
  expect(h.dirty).toBe(true);
  h.undo();
  expect(h.dirty).toBe(false);

  h.apply(addObject(obj('a')));
  const at = h.savePoint();
  h.apply(addObject(obj('b')));
  h.apply(addObject(obj('c'))); // limit 2: 'a' is dropped
  h.markSaved(at);
  h.undo();
  h.undo();
  expect(h.dirty).toBe(true);
  h.markSaved(empty);
  expect(h.dirty).toBe(true);
});

describe('steps that can’t be reached any more', () => {
  const step = (label: string): Command => ({ label, do() {}, undo() {} });
  function told(limit = 200) {
    const h = new History(createMap({}), limit), log: string[] = [];
    h.forgot = (steps, which) => log.push(`${which}: ${steps.map((s) => s.label).join(' ')}`);
    return { h, log };
  }

  test('a new step wipes what was undone, and pushes the oldest out', () => {
    const { h, log } = told(3);
    for (const l of ['a', 'b', 'c']) h.apply(step(l));
    expect(log).toEqual([]);
    h.undo();
    h.undo();
    expect(h.next?.label).toBe('b');
    h.apply(step('d'));
    expect(log).toEqual(['undone: c b']);
    expect(h.next).toBeNull();
    h.apply(step('e'));
    h.apply(step('f'));
    h.dropOldest();
    expect(log.slice(1)).toEqual(['old: a', 'old: d']);
  });

  test('forget drops a step with all older ones, and says so', () => {
    const { h, log } = told(), [a, b, c] = ['a', 'b', 'c'].map(step);
    for (const s of [a, b, c]) h.apply(s);
    h.markSaved();
    h.forget(b, 'old');
    expect(log).toEqual(['old: a b']);
    expect(h.dirty).toBe(false);
    expect([h.undo(), h.dirty, h.undo()]).toEqual([true, true, false]);
    h.redo();
    expect(h.dirty).toBe(false);
    // Not there any more, or on the other side: nothing happens.
    h.forget(b, 'old');
    h.forget(c, 'undone');
    expect(log).toHaveLength(1);
    expect(h.top).toBe(c);
  });

  test('forget drops an undone step with all that can only be redone after it; one undone after it stays', () => {
    const { h, log } = told(), [a, b, c] = ['a', 'b', 'c'].map(step);
    for (const s of [a, b, c]) h.apply(s);
    h.markSaved();
    for (let i = 0; i < 3; i++) h.undo();
    h.forget(b, 'undone');
    expect(log).toEqual(['undone: c b']);
    expect([h.redo(), h.redo()]).toEqual([true, false]);
    expect(h.top).toBe(a);
    // The saved state had the steps that are gone, also once there are as many again.
    h.apply(step('d'));
    h.apply(step('e'));
    expect(h.dirty).toBe(true);
  });

  test('a saved state that can still be reached stays the saved one', () => {
    const { h } = told(), [a, b] = ['a', 'b'].map(step);
    h.apply(a);
    h.markSaved();
    h.apply(b);
    h.undo();
    h.undo();
    h.forget(b, 'undone');
    expect(h.dirty).toBe(true);
    h.redo();
    expect(h.dirty).toBe(false);
  });

  test('together: who listens is told once all is done, and only of what changed', () => {
    const [x, y, z] = [told().h, told().h, told().h], seen: string[] = [];
    for (const [name, h] of Object.entries({ x, y, z })) h.onChange(() => seen.push(`${name} ${x.bytes + y.bytes}`));
    History.together([x, y, z], () => {
      x.apply({ ...step('a'), bytes: 1 });
      History.together([x], () => x.apply({ ...step('b'), bytes: 1 }));
      y.apply({ ...step('c'), bytes: 1 });
      expect(seen).toEqual([]);
    });
    expect(seen).toEqual(['x 3', 'y 3']);
    x.undo();
    expect(seen).toHaveLength(3);
  });
});
