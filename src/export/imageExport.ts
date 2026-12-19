import { Container, ImageSource, Rectangle, RenderTexture, Sprite, Texture } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { MapDoc } from '../model/types';
import { GroundLayer } from '../render/groundLayer';
import type { MapRenderer } from '../render/mapRenderer';
import { ObjectLayer } from '../render/objectLayer';
import { PathLayer } from '../render/pathLayer';
import { ScatterLayer } from '../render/scatterLayer';
import { WallLayer } from '../render/wallLayer';
import { exportPixelSize } from './sizing';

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
 * Render the map's ground, paths, scatter areas, objects and wall art (no grid, lights or selection) at `ppg` pixels per square.
 * The result is exactly doc.width*ppg x doc.height*ppg.
 */
export async function renderMapImage(r: MapRenderer, doc: MapDoc, lib: AssetLibrary, ppg: number): Promise<HTMLCanvasElement> {
  const { width, height } = exportPixelSize(doc, ppg);
  const root = new Container();
  const ground = new GroundLayer(doc, lib, r.textures, { lodBias: EXPORT_LOD_BIAS });
  const paths = new PathLayer(lib, r.textures, { lodBias: EXPORT_LOD_BIAS });
  const scatter = new ScatterLayer(lib, r.textures);
  const objects = new ObjectLayer(lib, r.textures);
  const walls = new WallLayer(r.textures);
  // The export never bakes in the flat colours shown while wall textures load.
  await walls.settled();
  walls.draw(doc);
  root.addChild(ground, paths, scatter, objects, walls);
  paths.sync(doc);
  scatter.sync(doc);
  objects.sync(doc);
  await Promise.all([ground.settled(), paths.settled(), scatter.settled(), objects.settled()]);
  ground.markDirty();
  ground.flush();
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
        paths.prepare(r.pixi, { scale: ppg, x: -tx, y: -ty, width: rt.width, height: rt.height, resolution: 1, maxTextureSize });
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
  return out;
}

export type ImageFormat = 'png' | 'webp';

/** Encode a canvas. If the browser can't write WebP (e.g. Safari), it falls back to PNG and says so. */
export async function encodeImage(canvas: HTMLCanvasElement, format: ImageFormat, quality = 0.9): Promise<{ data: Uint8Array; format: ImageFormat }> {
  const mime = `image/${format}`;
  const blob: Blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be encoded.'))), mime, quality));
  const actual: ImageFormat = blob.type === 'image/webp' ? 'webp' : 'png';
  return { data: new Uint8Array(await blob.arrayBuffer()), format: actual };
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
