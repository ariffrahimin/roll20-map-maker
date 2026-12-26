import { expect, test } from 'vitest';
import { Awake } from '../../../src/render/awake';

test('every frame is due for 300 ms after a wake, then one every 500 ms', () => {
  const a = new Awake();
  a.wake(0);
  expect([0, 100, 299].map((t) => a.due(t))).toEqual([true, true, true]);
  expect([301, 500, 798].map((t) => a.due(t))).toEqual([false, false, false]);
  // 500 ms after the last frame, and again 500 ms after that one.
  expect([799, 800, 1298, 1299].map((t) => a.due(t))).toEqual([true, false, false, true]);
});

test('a wake while it rests is due at once', () => {
  const a = new Awake();
  a.wake(0);
  a.due(0);
  expect(a.due(400)).toBe(false);
  a.wake(410);
  expect(a.due(410)).toBe(true);
});

test('a change that takes long to work out is still drawn on the next frame', () => {
  const a = new Awake();
  a.wake(0);
  a.due(0);
  a.wake(1000);
  a.due(1000);
  a.wake(1001);
  // The page was busy for 400 ms: the 300 are over, and the last frame is less than 500 ms ago.
  expect([1401, 1417].map((t) => a.due(t))).toEqual([true, false]);
});
