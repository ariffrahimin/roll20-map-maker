import type { AssetLibrary } from '../assets/library';
import { PROP_PX_PER_SQUARE, STARTER_PROPS, drawProp, type StarterProp } from '../assets/starterProps';
import { STARTER_TEXTURES, generateTexture, type StarterTexture } from '../assets/starterTextures';
import type { AssetId } from '../model/types';

const cache = new Map<AssetId, string>();
const SIZE = 96;

function canvasUrl(draw: (ctx: CanvasRenderingContext2D) => void, w: number, h: number): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = document.createElement('canvas');
  const k = SIZE / Math.max(w, h);
  t.width = Math.max(1, Math.round(w * k));
  t.height = Math.max(1, Math.round(h * k));
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL();
}

/** A small preview image URL for an asset. */
export function thumbnailUrl(lib: AssetLibrary, id: AssetId): string {
  const hit = cache.get(id);
  if (hit) return hit;
  const kind = id.slice('starter:'.length);
  let url = '';
  if (id.startsWith('starter:') && (STARTER_TEXTURES as readonly string[]).includes(kind)) {
    const px = generateTexture(kind as StarterTexture, 128);
    url = canvasUrl((ctx) => ctx.putImageData(new ImageData(px as ImageDataArray, 128, 128), 0, 0), 128, 128);
  } else if (id.startsWith('starter:') && kind in STARTER_PROPS) {
    const p = STARTER_PROPS[kind as StarterProp];
    url = canvasUrl((ctx) => drawProp(ctx, kind as StarterProp), p.w * PROP_PX_PER_SQUARE, p.h * PROP_PX_PER_SQUARE);
  } else {
    const bytes = lib.bytes(id);
    url = bytes ? URL.createObjectURL(new Blob([bytes as BlobPart])) : '';
  }
  cache.set(id, url);
  return url;
}
