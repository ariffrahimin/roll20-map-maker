import { describe, expect, it } from 'vitest';
import { CannotDraw, drawingReady } from '../../../src/render/drawing';

/** The answers one after the other, then the last one again and again. */
const says = (...all: boolean[]) => () => (all.length > 1 ? all.shift()! : all[0]);

describe('waiting until the browser can draw', () => {
  it('goes on at once when it can', async () => {
    const waits: number[] = [];
    await drawingReady(says(true), async (ms) => void waits.push(ms));
    expect(waits).toEqual([]);
  });

  it('asks again while it can’t', async () => {
    const waits: number[] = [];
    await drawingReady(says(false, false, false, true), async (ms) => void waits.push(ms));
    expect(waits).toHaveLength(3);
  });

  it('gives up after a few seconds', async () => {
    let ms = 0;
    await expect(drawingReady(says(false), async (n) => void (ms += n))).rejects.toThrow(CannotDraw);
    expect(ms).toBeGreaterThanOrEqual(3000);
    expect(ms).toBeLessThanOrEqual(6000);
  });
});
