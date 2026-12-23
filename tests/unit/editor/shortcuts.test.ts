import { expect, test } from 'vitest';
import { isModKey, matchShortcut } from '../../../src/editor/shortcuts';
import { key } from './fakeCtx';

test('mod key is meta on mac, ctrl elsewhere', () => {
  expect(isModKey(key('z', { metaKey: true }), true)).toBe(true);
  expect(isModKey(key('z', { metaKey: true }), false)).toBe(false);
  expect(isModKey(key('z', { ctrlKey: true }), false)).toBe(true);
  expect(isModKey(key('z', { ctrlKey: true }), true)).toBe(false);
});

test('shortcut table', () => {
  expect(matchShortcut(key('b'), false)).toBe('tool:brush');
  expect(matchShortcut(key('v'), false)).toBe('tool:select');
  expect(matchShortcut(key('w'), false)).toBe('tool:wall');
  expect(matchShortcut(key('l'), false)).toBe('tool:light');
  expect(matchShortcut(key('t'), false)).toBe('tool:scatter');
  expect(matchShortcut(key('o'), false)).toBe('tool:room');
  expect(matchShortcut(key('p'), false)).toBe('tool:path');
  expect(matchShortcut(key('P'), false)).toBe('tool:path');
  expect(matchShortcut(key('g'), false)).toBe('grid');
  expect(matchShortcut(key('z', { ctrlKey: true }), false)).toBe('undo');
  expect(matchShortcut(key('z', { metaKey: true }), true)).toBe('undo');
  expect(matchShortcut(key('Z', { metaKey: true, shiftKey: true }), true)).toBe('redo');
  expect(matchShortcut(key('y', { ctrlKey: true }), false)).toBe('redo');
  expect(matchShortcut(key('s', { ctrlKey: true }), false)).toBe('save');
  expect(matchShortcut(key('o', { ctrlKey: true }), false)).toBe('open');
  expect(matchShortcut(key('n', { ctrlKey: true }), false)).toBe('new');
  expect(matchShortcut(key('e', { ctrlKey: true }), false)).toBe('export');
  expect(matchShortcut(key('r'), false)).toBe(null);
  expect(matchShortcut(key('b', { ctrlKey: true }), false)).toBe(null);
});

test('shortcut labels per platform', async () => {
  const { shortcutLabel } = await import('../../../src/editor/shortcuts');
  expect(shortcutLabel('z', true, true)).toBe('⌘Z');
  expect(shortcutLabel('z', true, false)).toBe('Ctrl+Z');
  expect(shortcutLabel('z', true, false, true)).toBe('Ctrl+Shift+Z');
  expect(shortcutLabel('b', false, true)).toBe('B');
});

test('Ctrl+Shift+N is new-project and Ctrl+Shift+S is save-as; Ctrl+N stays new', () => {
  expect(matchShortcut(key('N', { ctrlKey: true, shiftKey: true }), false)).toBe('new-project');
  expect(matchShortcut(key('N', { metaKey: true, shiftKey: true }), true)).toBe('new-project');
  expect(matchShortcut(key('S', { ctrlKey: true, shiftKey: true }), false)).toBe('save-as');
  expect(matchShortcut(key('n', { ctrlKey: true }), false)).toBe('new');
  expect(matchShortcut(key('s', { ctrlKey: true }), false)).toBe('save');
});

test('copy, cut, paste and duplicate need the platform key; the plain letters keep their meaning', () => {
  for (const [k, action] of [['c', 'copy'], ['x', 'cut'], ['v', 'paste'], ['d', 'duplicate']] as const) {
    expect(matchShortcut(key(k, { ctrlKey: true }), false)).toBe(action);
    expect(matchShortcut(key(k, { metaKey: true }), true)).toBe(action);
    // On a Mac, Ctrl is not the command key.
    expect(matchShortcut(key(k, { ctrlKey: true }), true)).toBe(null);
  }
  expect(['c', 'x', 'd'].map((k) => matchShortcut(key(k), false))).toEqual([null, null, null]);
  expect(matchShortcut(key('v'), false)).toBe('tool:select');
});
