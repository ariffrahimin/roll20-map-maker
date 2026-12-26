import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ACTIONS, FIRST_KEYS, Keymap, START_SCREEN_ACTIONS, comboLabel, comboOf, isReload } from '../../../src/editor/keymap';
import { key } from './fakeCtx';

const win = new Keymap(FIRST_KEYS, false), mac = new Keymap(FIRST_KEYS, true);
const actionFor = (e: KeyboardEvent, isMac: boolean) => (isMac ? mac : win).actionFor(e);

test('mod key is meta on mac, ctrl elsewhere', () => {
  expect(comboOf(key('z', { metaKey: true }), true)).toBe('mod+z');
  expect(comboOf(key('z', { metaKey: true }), false)).toBe(null);
  expect(comboOf(key('z', { ctrlKey: true }), false)).toBe('mod+z');
  expect(comboOf(key('z', { ctrlKey: true }), true)).toBe(null);
});

test('shortcut table', () => {
  expect(actionFor(key('b'), false)).toBe('tool:brush');
  expect(actionFor(key('v'), false)).toBe('tool:select');
  expect(actionFor(key('w'), false)).toBe('tool:wall');
  expect(actionFor(key('l'), false)).toBe('tool:light');
  expect(actionFor(key('t'), false)).toBe('tool:scatter');
  expect(actionFor(key('o'), false)).toBe('tool:room');
  expect(actionFor(key('p'), false)).toBe('tool:path');
  expect(actionFor(key('P'), false)).toBe('tool:path');
  expect(actionFor(key('g'), false)).toBe('grid');
  expect(actionFor(key('z', { ctrlKey: true }), false)).toBe('undo');
  expect(actionFor(key('z', { metaKey: true }), true)).toBe('undo');
  expect(actionFor(key('Z', { metaKey: true, shiftKey: true }), true)).toBe('redo');
  expect(actionFor(key('y', { ctrlKey: true }), false)).toBe('redo');
  expect(actionFor(key('s', { ctrlKey: true }), false)).toBe('save');
  expect(actionFor(key('o', { ctrlKey: true }), false)).toBe('open');
  expect(actionFor(key('n', { ctrlKey: true }), false)).toBe('new');
  expect(actionFor(key('e', { ctrlKey: true }), false)).toBe('export');
  expect(actionFor(key('b', { ctrlKey: true }), false)).toBe(null);
});

test('Ctrl+Shift+N is new-project and Ctrl+Shift+S is save-as; Ctrl+N stays new', () => {
  expect(actionFor(key('N', { ctrlKey: true, shiftKey: true }), false)).toBe('new-project');
  expect(actionFor(key('N', { metaKey: true, shiftKey: true }), true)).toBe('new-project');
  expect(actionFor(key('S', { ctrlKey: true, shiftKey: true }), false)).toBe('save-as');
  expect(actionFor(key('n', { ctrlKey: true }), false)).toBe('new');
  expect(actionFor(key('s', { ctrlKey: true }), false)).toBe('save');
});

test('copy, cut, paste and duplicate need the platform key; the plain letters keep their meaning', () => {
  for (const [k, action] of [['c', 'copy'], ['x', 'cut'], ['v', 'paste'], ['d', 'duplicate']] as const) {
    expect(actionFor(key(k, { ctrlKey: true }), false)).toBe(action);
    expect(actionFor(key(k, { metaKey: true }), true)).toBe(action);
    // On a Mac, Ctrl is not the command key.
    expect(actionFor(key(k, { ctrlKey: true }), true)).toBe(null);
  }
  expect(['c', 'x', 'd'].map((k) => actionFor(key(k), false))).toEqual([null, null, null]);
  expect(actionFor(key('v'), false)).toBe('tool:select');
});

test('object keys', () => {
  const at = (k: string, m = {}) => actionFor(key(k, m), false);
  expect([at('r'), at('R', { shiftKey: true }), at(']'), at('[')]).toEqual(['rotate', 'rotate-back', 'bigger', 'smaller']);
  expect([at(']', { ctrlKey: true }), at('[', { ctrlKey: true })]).toEqual(['forward', 'backward']);
  expect([at('Delete'), at('Backspace'), at('Backspace', { ctrlKey: true }), at('Delete', { shiftKey: true })]).toEqual(Array(4).fill('delete'));
  expect([at(' '), at(' ', { ctrlKey: true })]).toEqual(['pan', 'pan']);
  expect(at('b', { altKey: true })).toBe(null);
});

test('Settings and the list of shortcuts, on any keyboard and on the start screen', () => {
  expect(actionFor(key(',', { ctrlKey: true }), false)).toBe('settings');
  expect(actionFor(key(',', { metaKey: true }), true)).toBe('settings');
  // ? is Shift+/ on some keyboards, Shift+ß on others, and AltGr on a few.
  expect(actionFor(key('?', { shiftKey: true }), false)).toBe('shortcuts');
  expect(actionFor(key('?', { ctrlKey: true, altKey: true, getModifierState: (m: string) => m === 'AltGraph' }), false)).toBe('shortcuts');
  expect(START_SCREEN_ACTIONS).toEqual(expect.arrayContaining(['settings', 'shortcuts']));
});

test('the view keys, on any keyboard, and Select all', () => {
  for (const [isMac, mod] of [[false, { ctrlKey: true }], [true, { metaKey: true }]] as const) {
    const at = (k: string, m = {}) => actionFor(key(k, { ...mod, ...m }), isMac);
    expect(['0', '1', '=', '+', '-', 'a'].map((k) => at(k))).toEqual(['fit', 'zoom-actual', 'zoom-in', 'zoom-in', 'zoom-out', 'select-all']);
    // + is Shift+= on many keyboards, and a key of its own on others.
    expect(at('+', { shiftKey: true })).toBe('zoom-in');
  }
  expect(['0', '1', '=', '+', '-', 'a'].map((k) => actionFor(key(k), false))).toEqual(Array(6).fill(null));
  // On a Mac, Ctrl is not the command key.
  expect(actionFor(key('0', { ctrlKey: true }), true)).toBe(null);
  expect((['fit', 'zoom-actual', 'zoom-in', 'zoom-out', 'select-all'] as const).map((id) => [win.hint(id), mac.hint(id)]))
    .toEqual([['Ctrl+0', '⌘0'], ['Ctrl+1', '⌘1'], ['Ctrl+=', '⌘='], ['Ctrl+-', '⌘-'], ['Ctrl+A', '⌘A']]);
});

test('an extra Shift still works when nothing else has that key', () => {
  expect(actionFor(key('P', { shiftKey: true }), false)).toBe('tool:path');
  expect(actionFor(key('O', { ctrlKey: true, shiftKey: true }), false)).toBe('open');
});

test('symbols that need AltGr or Option still work', () => {
  const altGr = { ctrlKey: true, altKey: true, getModifierState: (m: string) => m === 'AltGraph' };
  expect(actionFor(key('[', altGr), false)).toBe('smaller');
  expect(actionFor(key(']', { altKey: true }), true)).toBe('bigger');
  expect(actionFor(key(']', { altKey: true, metaKey: true }), true)).toBe('forward');
  expect(comboOf(key('©', { altKey: true }), true)).toBe(null);
});

test('presses that are no shortcut of their own', () => {
  for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified']) expect(comboOf(key(k), false)).toBe(null);
  expect(comboOf(key('+', { shiftKey: true }), false)).toBe('+');
  expect(comboOf(key('+', { ctrlKey: true }), false)).toBe('mod++');
  expect(comboOf(key('F2', { shiftKey: true }), false)).toBe('shift+f2');
});

test('no two actions share a first key, and every action has one', () => {
  const all = ACTIONS.flatMap((a) => a.keys);
  expect(new Set(all).size).toBe(all.length);
  expect(ACTIONS.every((a) => a.keys.length > 0)).toBe(true);
  expect(new Set(ACTIONS.map((a) => a.id)).size).toBe(ACTIONS.length);
});

test('labels per platform', () => {
  expect(comboLabel('mod+z', true)).toBe('⌘Z');
  expect(comboLabel('mod+shift+z', true)).toBe('⇧⌘Z');
  expect(comboLabel('mod+z', false)).toBe('Ctrl+Z');
  expect(comboLabel('mod+shift+z', false)).toBe('Ctrl+Shift+Z');
  expect(comboLabel('b', true)).toBe('B');
  expect(comboLabel('shift+r', true)).toBe('⇧R');
  expect(comboLabel('mod++', false)).toBe('Ctrl++');
  expect(['space', 'delete', 'arrowup', 'f2', 'pagedown', '['].map((c) => comboLabel(c, false))).toEqual(['Space', 'Delete', '↑', 'F2', 'Page Down', '[']);
});

test('hints and titles name the first key, or none', () => {
  expect(win.hint('redo')).toBe('Ctrl+Shift+Z');
  expect(win.title('Paint', 'tool:brush')).toBe('Paint (B)');
  const bare = new Keymap({ ...FIRST_KEYS, 'tool:brush': [] }, false);
  expect(bare.hint('tool:brush')).toBe('');
  expect(bare.title('Paint', 'tool:brush')).toBe('Paint');
  expect(bare.actionFor(key('b'))).toBe(null);
});

test('reload keys', () => {
  expect([key('r', { ctrlKey: true }), key('R', { ctrlKey: true, shiftKey: true }), key('F5'), key('F5', { ctrlKey: true })].map((e) => isReload(e, false))).toEqual([true, true, true, true]);
  expect(isReload(key('r', { metaKey: true }), true)).toBe(true);
  expect([key('r'), key('R', { shiftKey: true }), key('s', { ctrlKey: true })].map((e) => isReload(e, false))).toEqual([false, false, false]);
});

test('tools and the app name no key of their own but Esc and Enter', () => {
  const dir = 'src/editor/tools/';
  const sources = ['src/app.ts', ...readdirSync(dir).map((f) => dir + f)].map((f) => [f, readFileSync(f, 'utf8')] as const);
  const named = sources.flatMap(([f, text]) => [
    ...[...text.matchAll(/\b[ke]\.key\s*[!=]==\s*'([^']+)'/g)].map((m) => [f, m[1]]),
    ...[...text.matchAll(/case '(.|[A-Z][a-z]+)':/g)].map((m) => [f, m[1]]),
  ]);
  expect(named.length).toBeGreaterThan(5);
  expect(named.filter(([, k]) => k !== 'Escape' && k !== 'Enter')).toEqual([]);
});
