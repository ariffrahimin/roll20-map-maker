import { expect, test } from 'vitest';
import { fieldKeeps, fieldKind } from '../../../src/editor/clipboardInput';
import { assignKey, keyTable } from '../../../src/editor/keyEdits';
import { Keymap, type ActionId } from '../../../src/editor/keymap';
import { key } from './fakeCtx';

const el = (tagName: string, type = '') => ({ tagName, type, isContentEditable: false }) as unknown as EventTarget;
const name = el('INPUT', 'text'), list = el('SELECT', 'select-one'), slider = el('INPUT', 'range'), colour = el('INPUT', 'color');

/** What a press in `target` does: the action, or null when the field keeps the key. */
function press(target: EventTarget, e: KeyboardEvent, own: [ActionId, string] | null = null, isMac = false): ActionId | null {
  const edit = own && assignKey({}, own[0], own[1], isMac, true);
  if (edit && !('overrides' in edit)) throw new Error(JSON.stringify(edit));
  const action = new Keymap(keyTable(edit ? edit.overrides : {}), isMac).actionFor(e);
  return fieldKeeps(target, action, e, isMac) ? null : action;
}

test('fieldKind tells text, lists and controls apart', () => {
  for (const type of ['text', 'number', 'search', 'email', 'password', '']) expect(fieldKind(el('INPUT', type)), type).toBe('text');
  expect(fieldKind(el('TEXTAREA', 'textarea'))).toBe('text');
  expect(fieldKind({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe('text');
  expect(fieldKind(list)).toBe('list');
  for (const type of ['range', 'checkbox', 'radio', 'color']) expect(fieldKind(el('INPUT', type)), type).toBe('control');
  for (const other of [null, el('CANVAS'), el('BUTTON', 'button'), {} as EventTarget]) expect(fieldKind(other)).toBeNull();
});

test('the File keys work in every field', () => {
  const ctrl = { ctrlKey: true };
  for (const at of [name, list, slider, colour]) {
    expect([key('s', ctrl), key('S', { ...ctrl, shiftKey: true }), key('o', ctrl), key('n', ctrl), key('N', { ...ctrl, shiftKey: true }), key('e', ctrl), key(',', ctrl)].map((e) => press(at, e)))
      .toEqual(['save', 'save-as', 'open', 'new', 'new-project', 'export', 'settings']);
    expect(press(at, key('s', { metaKey: true }), null, true)).toBe('save');
    expect(press(at, key('F2'), ['save', 'f2'])).toBe('save');
    expect(press(at, key('F12', { shiftKey: true }), ['save', 'shift+f12'])).toBe('save');
  }
});

test('what types a character goes on typing it in a text box and a list, whatever key a File action has', () => {
  const altGraph = (m: string) => m === 'AltGraph';
  for (const at of [name, list]) {
    expect(press(at, key('?', { shiftKey: true })), '?').toBeNull();
    expect(press(at, key('k'), ['save', 'k'])).toBeNull();
    expect(press(at, key('K', { shiftKey: true }), ['save', 'shift+k'])).toBeNull();
    expect(press(at, key('Home'), ['save', 'home'])).toBeNull();
    // Alt and digits type a character by its number on Windows; Option types symbols on a Mac.
    expect(press(at, key('1', { altKey: true }), ['save', '1'])).toBeNull();
    expect(press(at, key('@', { altKey: true }), ['save', '@'], true)).toBeNull();
    // AltGr, as it arrives on Windows, with and without its own mark, and on Linux.
    expect(press(at, key('@', { ctrlKey: true, altKey: true, getModifierState: altGraph }), ['save', '@'])).toBeNull();
    expect(press(at, key('@', { ctrlKey: true, altKey: true }), ['save', 'mod+@'])).toBeNull();
    expect(press(at, key('@', { getModifierState: altGraph }), ['save', '@'])).toBeNull();
    expect(press(at, key('€', { ctrlKey: true, altKey: true, getModifierState: altGraph }))).toBeNull();
  }
  // Undo in a text box is the text's, also when the GM gave the keys to something else.
  expect(press(name, key('z', { ctrlKey: true }), ['save', 'mod+z'])).toBeNull();
  // Outside a field all of these run.
  expect(press(el('CANVAS'), key('@', { ctrlKey: true, altKey: true, getModifierState: altGraph }), ['save', '@'])).toBe('save');
  expect(press(el('CANVAS'), key('k'), ['save', 'k'])).toBe('save');
});

test('nothing but the File keys works in a text box or a list', () => {
  for (const at of [name, list]) {
    const kept = [key('v'), key('Delete'), key('Backspace'), key(' '), key('Escape'), key('Enter'), ...['z', 'y', 'c', 'x', 'v', 'a', 'd', ']'].map((k) => key(k, { ctrlKey: true }))];
    for (const e of kept) expect(fieldKeeps(at, press(el('CANVAS'), e), e, false), e.key).toBe(true);
  }
});

test('in a slider, tick box, radio or colour every key works but those that work the field itself', () => {
  expect([key('v'), key('Delete'), key(']'), key('g'), key('z', { ctrlKey: true })].map((e) => press(slider, e))).toEqual(['tool:select', 'delete', 'bigger', 'grid', 'undo']);
  for (const k of [' ', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
    expect(fieldKeeps(slider, 'pan', key(k), false), k).toBe(true);
    expect(fieldKeeps(slider, null, key(k), false), k).toBe(true);
  }
  // Esc reaches the tool, but in a colour it is for the picker that may be open.
  expect(fieldKeeps(slider, null, key('Escape'), false)).toBe(false);
  expect(fieldKeeps(colour, null, key('Escape'), false)).toBe(true);
});
