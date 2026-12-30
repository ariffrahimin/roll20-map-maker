import { expect, test } from 'vitest';
import { ACTIONS, comboLabel } from '../../../src/editor/keymap';
import { OTHER_ROWS, matchesSearch } from '../../../src/ui/shortcutsTab';

const rows = [...ACTIONS.map((a) => ({ label: a.label, keys: a.keys.map((c) => comboLabel(c, false)) })), ...OTHER_ROWS];
const found = (q: string) => rows.filter((r) => matchesSearch(r, q)).map((r) => r.label);

test('search finds names and keys, in any case', () => {
  expect(found('turn')).toEqual(['Turn right', 'Turn left']);
  expect(found('left tu')).toEqual(['Turn left']);
  expect(found('ctrl+d')).toEqual(['Duplicate']);
  expect(found('CTRL D')).toEqual(['Duplicate']);
  expect(found('shift r')).toEqual(['Turn left', 'Redo']);
  expect(found('backspace')).toEqual(['Delete']);
  expect(found('teleport')).toEqual([]);
});

test('one letter finds the key and names that start with it, not every name with that letter', () => {
  expect(found('g')).toEqual(['Show or hide the grid', 'Go up a floor', 'Go down a floor']);
  expect(found('v')).toEqual(['Select', 'Paste']);
});

test('an empty search shows everything', () => {
  for (const q of ['', '   ']) expect(found(q)).toHaveLength(rows.length);
});

test('Esc, Enter and the mouse are listed too', () => {
  expect(OTHER_ROWS.flatMap((r) => r.keys)).toEqual(expect.arrayContaining(['Esc', 'Enter', 'Wheel', 'Middle button']));
});
