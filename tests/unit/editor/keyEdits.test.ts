import { expect, test } from 'vitest';
import { ACTIONS, FIRST_KEYS } from '../../../src/editor/keymap';
import { assignKey, keyTable, parseOverrides, refusal, resetKey, type KeyEdit, type KeyOverrides } from '../../../src/editor/keyEdits';

const done = (e: KeyEdit): KeyOverrides => {
  if (!('overrides' in e)) throw new Error(JSON.stringify(e));
  return e.overrides;
};

test('nothing changed gives the first keys', () => {
  expect(keyTable({})).toEqual(FIRST_KEYS);
});

test('a free key is set, and replaces both keys of Delete', () => {
  expect(assignKey({}, 'delete', 'x', false)).toEqual({ overrides: { delete: ['x'] } });
  expect(keyTable({ delete: ['x'] }).delete).toEqual(['x']);
});

test('a key the action already has: the one key stays, or nothing changes', () => {
  expect(assignKey({}, 'rotate', 'r', false)).toEqual({ overrides: {} });
  expect(assignKey({}, 'delete', 'backspace', false)).toEqual({ overrides: { delete: ['backspace'] } });
});

test('a taken key is reported, then swapped', () => {
  expect(assignKey({}, 'rotate', 'b', false)).toEqual({ taken: 'tool:brush' });
  expect(assignKey({}, 'rotate', 'b', false, true)).toEqual({ overrides: { rotate: ['b'], 'tool:brush': ['r'] } });
  // One of Redo's two keys: the other stays.
  expect(assignKey({}, 'save', 'mod+y', false, true)).toEqual({ overrides: { save: ['mod+y'], redo: ['mod+shift+z', 'mod+s'] } });
});

test('swapping back leaves nothing changed', () => {
  const o = done(assignKey({}, 'rotate', 'b', false, true));
  expect(assignKey(o, 'rotate', 'r', false, true)).toEqual({ overrides: {} });
  expect(resetKey(o, 'rotate')).toEqual({ taken: 'tool:brush' });
  expect(resetKey(o, 'rotate', true)).toEqual({ overrides: {} });
});

test('reset brings both first keys back, from two actions if need be', () => {
  expect(resetKey({ delete: ['x'] }, 'delete')).toEqual({ overrides: {} });
  const o: KeyOverrides = { delete: ['x'], flip: ['delete'], grid: ['backspace'] };
  const back = done(resetKey(o, 'delete', true));
  expect(keyTable(back)).toMatchObject({ delete: ['delete', 'backspace'], flip: ['x'], grid: [] });
});

test('a swap with an action that has no key leaves the other without one', () => {
  const o: KeyOverrides = { flip: [] };
  expect(assignKey(o, 'flip', 'b', false)).toEqual({ taken: 'tool:brush' });
  expect(assignKey(o, 'flip', 'b', false, true)).toEqual({ overrides: { flip: ['b'], 'tool:brush': [] } });
});

test('refusals', () => {
  expect(refusal('rotate', 'mod+c', false)).toBe("Ctrl+C is Copy and can't be changed.");
  expect(refusal('rotate', 'escape', false)).toBe('Esc is used to cancel and finish.');
  expect(refusal('rotate', 'enter', false)).toBe('Enter is used to cancel and finish.');
  expect(refusal('rotate', 'mod+q', true)).toBe('Your computer needs ⌘Q itself.');
  expect(refusal('rotate', 'mod+q', false)).toBe(null);
  expect(refusal('rotate', 'mod+a', false)).toBe("Ctrl+A is Select all and can't be changed.");
  expect(refusal('rotate', 'mod+a', true)).toBe("⌘A is Select all and can't be changed.");
  for (const c of ['tab', 'shift+tab']) for (const mac of [true, false]) expect(refusal('rotate', c, mac)).toMatch(/^Your computer needs/);
  expect(refusal('rotate', null, false)).toBe("That can't be a shortcut. Use a key, with Ctrl or Shift if you like.");
  expect(refusal('rotate', null, true)).toBe("That can't be a shortcut. Use a key, with Cmd or Shift if you like.");
  expect(refusal('pan', 'mod+m', false)).toBe('Move the map is held down, so it needs a single key.');
  expect(refusal('pan', 'm', false)).toBe(null);
  expect(assignKey({}, 'save', 'space', false)).toEqual({ taken: 'pan' });
  expect(assignKey({}, 'save', 'space', false, true)).toEqual({ refused: 'Move the map is held down, so it needs a single key.' });
  expect(assignKey({}, 'rotate', 'mod+c', false, true)).toEqual({ refused: "Ctrl+C is Copy and can't be changed." });
  expect(refusal('copy', 'k', false)).not.toBe(null);
});

test("the GM's key beats a first key of a later version", () => {
  // As if Flip were new: F was given to Paint before.
  expect(keyTable({ 'tool:brush': ['f'] })).toMatchObject({ 'tool:brush': ['f'], flip: [] });
});

test('keys that a GM gave away in 0.7.1 stay where they are, also where a new action would have them first', () => {
  const saved = parseOverrides({ 'tool:brush': ['mod+0'], save: ['mod+='], grid: ['mod+1'], open: ['mod+-'] }, false);
  expect(keyTable(saved)).toMatchObject({ 'tool:brush': ['mod+0'], fit: [], save: ['mod+='], 'zoom-in': ['mod++'], grid: ['mod+1'], 'zoom-actual': [], open: ['mod+-'], 'zoom-out': [] });
  // Taking the key back swaps, as for any other.
  expect(resetKey(saved, 'fit')).toEqual({ taken: 'tool:brush' });
  expect(done(resetKey(saved, 'fit', true))).toEqual({ save: ['mod+='], grid: ['mod+1'], open: ['mod+-'], 'tool:brush': [] });
  // Select all can't be given away, nor lose its keys to a file.
  expect(assignKey({}, 'tool:brush', 'mod+a', false, true)).toEqual({ refused: "Ctrl+A is Select all and can't be changed." });
  expect(parseOverrides({ 'tool:brush': ['mod+a'], 'select-all': ['q'] }, false)).toEqual({});
});

test('damaged overrides keep their good parts', () => {
  for (const raw of [null, undefined, 3, [], 'x']) expect(parseOverrides(raw, false)).toEqual({});
  expect(parseOverrides({ rotate: ['q'], nonsense: ['z'], flip: 'f', save: ['mod+c'], pan: ['mod+p'], grid: ['q'], redo: [7], copy: ['k'] }, false)).toEqual({ rotate: ['q'] });
  expect(parseOverrides({ grid: [], delete: ['x', 'x', 'tab', 'y'], flip: ['f'] }, false)).toEqual({ grid: [], delete: ['x', 'y'] });
  // Only text this app writes itself counts as keys.
  expect(parseOverrides({ rotate: ['Q'], flip: ['alt+f'], grid: [''], save: ['shift+mod+k'] }, false)).toEqual({});
});

test('whatever is changed, a key belongs to one action, and the file gives the same keys back', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const pool = [...new Set([...ACTIONS.flatMap((a) => a.keys), 'q', 'shift+q', 'f2', 'mod+k', '+', 'mod++'])];
  let o: KeyOverrides = {};
  let changes = 0;
  for (let i = 0; i < 600; i++) {
    const id = ACTIONS[rnd(ACTIONS.length)].id;
    const e = rnd(4) ? assignKey(o, id, pool[rnd(pool.length)], false, true) : resetKey(o, id, true);
    if (!('overrides' in e)) continue;
    changes++;
    o = e.overrides;
    const all = Object.values(keyTable(o)).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(parseOverrides(JSON.parse(JSON.stringify(o)), false)).toEqual(o);
    expect(keyTable(o).copy).toEqual(['mod+c']);
  }
  expect(changes).toBeGreaterThan(300);
});

test('N is the Text tool, unless the GM gave it to something else before that came', () => {
  expect(keyTable({})['tool:text']).toEqual(['n']);
  const mine = keyTable({ grid: ['n'] });
  expect([mine.grid, mine['tool:text']]).toEqual([['n'], []]);
});
