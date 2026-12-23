import { expect, test } from 'vitest';
import { wheelFactor } from '../../../src/editor/wheel';

test('normal is the zoom of before; slow is its square root, fast its square', () => {
  for (const dy of [-120, 3, 100]) {
    const was = Math.exp(-dy * 0.0015);
    expect(wheelFactor(dy, 'normal', false)).toBeCloseTo(was, 12);
    expect(wheelFactor(dy, 'slow', false)).toBeCloseTo(Math.sqrt(was), 12);
    expect(wheelFactor(dy, 'fast', false)).toBeCloseTo(was * was, 12);
  }
});

test('reversed zooms the other way by as much', () => {
  for (const speed of ['slow', 'normal', 'fast'] as const) expect(wheelFactor(100, speed, true) * wheelFactor(100, speed, false)).toBeCloseTo(1, 12);
  expect(wheelFactor(100, 'normal', true)).toBeGreaterThan(1);
});
