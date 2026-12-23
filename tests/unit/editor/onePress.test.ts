import { expect, test } from 'vitest';
import { OnePress } from '../../../src/editor/clipboardInput';

test('one press that arrives as a key and as a clipboard event acts once, in either order', () => {
  const p = new OnePress();
  expect(p.takes('paste', 'key', 1000)).toBe(true);
  expect(p.takes('paste', 'event', 1003)).toBe(false);
  expect(p.takes('paste', 'event', 2000)).toBe(true);
  expect(p.takes('paste', 'key', 2050)).toBe(false);
  // Its echo is used up: a real second press soon after counts.
  expect(p.takes('paste', 'key', 2080)).toBe(true);
});

test('separate presses, and other actions, all act', () => {
  const p = new OnePress();
  expect(p.takes('paste', 'key', 1000)).toBe(true);
  expect(p.takes('paste', 'key', 1050)).toBe(true);
  expect(p.takes('copy', 'event', 1060)).toBe(true);
  expect(p.takes('paste', 'event', 1200)).toBe(true);
});
