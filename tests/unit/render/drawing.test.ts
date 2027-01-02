import { describe, expect, it } from 'vitest';
import { CannotDraw, drawingReady } from '../../../src/render/drawing';

const works = { getShaderPrecisionFormat: () => ({ precision: 23 }) }, lost = { getShaderPrecisionFormat: () => null };
/** Hands out these one after the other, then the last one again and again. */
const handsOut = (...all: unknown[]) => () => (all.length > 1 ? all.shift() : all[0]) as WebGLRenderingContext | null;

describe('waiting until the browser can draw', () => {
  it('goes on at once when it can', async () => {
    const waits: number[] = [];
    await drawingReady(handsOut(works), async (ms) => void waits.push(ms));
    expect(waits).toEqual([]);
  });

  it('tries again while it gets one that is lost, or none', async () => {
    const waits: number[] = [];
    await drawingReady(handsOut(lost, null, lost, works), async (ms) => void waits.push(ms));
    expect(waits).toHaveLength(3);
  });

  it('gives up after a few seconds', async () => {
    let ms = 0;
    await expect(drawingReady(handsOut(lost), async (n) => void (ms += n))).rejects.toThrow(CannotDraw);
    expect(ms).toBeGreaterThanOrEqual(3000);
    expect(ms).toBeLessThanOrEqual(6000);
  });
});
