import { getTestContext } from 'pixi.js';

/** The browser has nothing to draw with. */
export class CannotDraw extends Error {
  constructor() {
    super('no working drawing context');
    this.name = 'CannotDraw';
  }
}

const TRIES = 20, PAUSE = 250;

/**
 * Waits until the browser hands out a drawing context that works: right after a reload it can be one that is lost already.
 * PixiJS breaks on such a one, and keeps what it learnt from it, so this comes before it does anything. The context that
 * is asked is the one that PixiJS asks next.
 */
export async function drawingReady(context: () => WebGLRenderingContext | null = getTestContext as () => WebGLRenderingContext | null, pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<void> {
  for (let tries = 1; ; tries++) {
    const gl = context();
    if (gl?.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)) return;
    if (tries > TRIES) throw new CannotDraw();
    await pause(PAUSE);
  }
}
