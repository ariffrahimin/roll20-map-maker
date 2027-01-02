import { getTestContext } from 'pixi.js';

/** The browser has nothing to draw with. */
export class CannotDraw extends Error {
  constructor() {
    super('no working drawing context');
    this.name = 'CannotDraw';
  }
}

const TRIES = 20, PAUSE = 250;

const works = (gl: WebGLRenderingContext | WebGL2RenderingContext | null) => !!gl?.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);

/**
 * Whether the browser draws maps now. Right after a reload it can hand out drawing contexts that are lost already: PixiJS
 * breaks on such a one, and keeps what it learnt from it. Without WebGL 2 it would go on, but the ground, roads and caves
 * have shaders for that one only.
 */
function canDraw(): boolean {
  // The same one that PixiJS asks next.
  if (!works(getTestContext() as WebGLRenderingContext | null)) return false;
  const gl = document.createElement('canvas').getContext('webgl2'), can = works(gl);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return can;
}

/** Waits until the browser can draw. This comes before PixiJS does anything. */
export async function drawingReady(can: () => boolean = canDraw, pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<void> {
  for (let tries = 1; !can(); tries++) {
    if (tries > TRIES) throw new CannotDraw();
    await pause(PAUSE);
  }
}
