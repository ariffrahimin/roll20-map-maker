import { Container, ImageSource, Rectangle, RenderTexture, Sprite, Texture } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { beneathOf } from '../model/beneath';
import type { MapDoc } from '../model/types';
import { FloorStack } from '../render/floorStack';
import { lettersMissing, loadLetters, paintTexts } from '../render/letters';
import type { MapRenderer } from '../render/mapRenderer';
import { exportPixelSize, NO_PICTURE } from './sizing';

export { base64Bytes } from './base64';

/** GPU tile size for export rendering; the final image is stitched from tiles. */
export const EXPORT_TILE_PX = 4096;

/**
 * Mip level bias for painted ground and path textures in export. The level the screen picks for 175 px per
 * square is log2(256 / 175) = 0.55, a blend that is more than half the half-size level, which softens the
 * art. Nothing pans in an export, so a sharper level can't shimmer: with -1, any export at 128 px per square
 * or more samples the full-size texture, and no level is shrunk by more than 2x, which bilinear filtering
 * handles with little aliasing.
 */
export const EXPORT_LOD_BIAS = -1;

/**
 * Point every sprite under `root` that shows a mipmapped image (the starter props) at the same image without
 * mipmaps. The sprite shader has no level bias, and the level it picks at export sizes (0.55 at 175 px per
 * square) would soften the props as it did the ground. Returns the textures made, for the caller to destroy.
 */
function drawPropsFullSize(root: Container): Texture[] {
  const made = new Map<Texture, Texture>();
  const visit = (c: Container) => {
    if (c instanceof Sprite && c.texture.source.autoGenerateMipmaps) {
      const t = c.texture;
      let full = made.get(t);
      if (!full) {
        const source = new ImageSource({ resource: t.source.resource, scaleMode: 'linear', addressMode: t.source.style.addressMode });
        full = new Texture({ source, frame: t.frame.clone() });
        made.set(t, full);
      }
      c.texture = full;
    }
    for (const child of c.children) visit(child);
  };
  visit(root);
  return [...made.values()];
}

/**
 * The drawing of the map's visible layers: ground, paths, scatter areas, objects and wall art (no grid, lights or
 * selection), with what shows through it when it is an open floor of the building `floors`, once every image and letter it needs has loaded. It shows the map as it is when this resolves: draw it before
 * waiting for anything else, or the map may have changed again. `drawStack` destroys it.
 * `source` is asked for the map each time it is read, and has to give the same object, brought up to date.
 * `ready` is called right after the last time: what is read of the map there is what the drawing shows.
 */
export async function loadStack(r: MapRenderer, source: () => MapDoc, lib: AssetLibrary, ready: () => void = () => {}, floors: readonly MapDoc[] = []): Promise<FloorStack> {
  // Hidden layers and lights are left out.
  const stack = new FloorStack(lib, r.textures, { lodBias: EXPORT_LOD_BIAS });
  const read = () => { const doc = source(); stack.sync(doc, beneathOf(doc, floors)); return doc; };
  // The export never bakes in the flat colours shown while wall textures load.
  await stack.map.walls.settled();
  const doc = read();
  // What was changed meanwhile is read too, and may need more images.
  for (let asked = -1; asked !== r.textures.asked || lettersMissing(doc);) {
    await Promise.all([stack.settled(), loadLetters(doc)]);
    asked = r.textures.asked;
    read();
  }
  ready();
  return stack;
}

/** Draws a loaded map, and its names and notes over it, at `ppg` pixels per square, exactly doc.width*ppg x doc.height*ppg, and destroys `stack`. */
export function drawStack(r: MapRenderer, stack: FloorStack, doc: MapDoc, ppg: number): HTMLCanvasElement {
  const { width, height } = exportPixelSize(doc, ppg);
  const root = new Container();
  root.addChild(stack);
  stack.markGroundDirty();
  stack.flush();
  root.scale.set(ppg);
  const fullSize = drawPropsFullSize(root);

  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d')!;
  const rt = RenderTexture.create({ width: Math.min(EXPORT_TILE_PX, width), height: Math.min(EXPORT_TILE_PX, height), resolution: 1 });
  const gl = (r.pixi as { gl?: WebGL2RenderingContext }).gl;
  const maxTextureSize = gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : undefined;
  try {
    for (let ty = 0; ty < height; ty += EXPORT_TILE_PX) {
      for (let tx = 0; tx < width; tx += EXPORT_TILE_PX) {
        const tw = Math.min(EXPORT_TILE_PX, width - tx), th = Math.min(EXPORT_TILE_PX, height - ty);
        root.position.set(-tx, -ty);
        // Paths draw their coverage for exactly this tile first, as the screen does for its view.
        stack.prepare(r.pixi, { scale: ppg, x: -tx, y: -ty, width: rt.width, height: rt.height, resolution: 1, maxTextureSize });
        r.pixi.render({ container: root, target: rt, clear: true, clearColor: [0, 0, 0, 0] });
        const tile = r.pixi.extract.canvas({ target: rt, frame: new Rectangle(0, 0, tw, th) }) as HTMLCanvasElement;
        ctx.drawImage(tile, tx, ty);
      }
    }
  } finally {
    rt.destroy(true);
    root.destroy({ children: true });
    for (const t of fullSize) t.destroy(true);
  }
  ctx.scale(ppg, ppg);
  paintTexts(ctx, doc);
  return out;
}

/** The map's picture at `ppg` pixels per square. `floors`: its building, highest first, to show what lies beneath an open floor. */
export async function renderMapImage(r: MapRenderer, doc: MapDoc, lib: AssetLibrary, ppg: number, floors: readonly MapDoc[] = []): Promise<HTMLCanvasElement> {
  return drawStack(r, await loadStack(r, () => doc, lib, undefined, floors), doc, ppg);
}

export type ImageFormat = 'png' | 'webp';

/** Encode a canvas. If the browser can't write WebP (e.g. Safari), it falls back to PNG and says so. */
export async function encodeImage(canvas: HTMLCanvasElement, format: ImageFormat, quality = 0.9): Promise<{ data: Uint8Array; format: ImageFormat }> {
  const mime = `image/${format}`;
  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b?.size ? resolve(b) : reject(new Error(NO_PICTURE))), mime, quality));
  const actual: ImageFormat = blob.type === 'image/webp' ? 'webp' : 'png';
  return { data: new Uint8Array(await blob.arrayBuffer()), format: actual };
}
