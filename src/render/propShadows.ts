import type { Sprite } from 'pixi.js';
import type { PlacedObject, Vec2 } from '../model/types';
import type { TextureCache } from './textures';

/**
 * Starter props cast a soft shadow that falls down-right whatever their rotation or flip: offset
 * by (0.04, 0.05) × the footprint's longer side in map space, blurred over 0.03 × that side, black
 * at 50%. Each image has one pre-blurred silhouette texture, shared by all its sprites, so a shadow
 * is just another sprite under the props (no per-sprite filter).
 */
export const SHADOW_OFFSET = { x: 0.04, y: 0.05 };
export const SHADOW_BLUR = 0.03;
export const SHADOW_OPACITY = 0.5;

/**
 * Pixels of blur in a silhouette texture. Each one is drawn so that the blur radius is exactly this
 * (its longer side is SHADOW_BLUR_PX / SHADOW_BLUR px), which is also its padding on every side. A
 * multiple of 3, so three box passes span the radius exactly.
 */
export const SHADOW_BLUR_PX = 6;

/**
 * Blurs an 8-bit alpha image with three passes of a box blur each way, in JS (canvas `filter` is
 * missing in WebKit on macOS 11). A Gaussian-like blur: an edge is spread over `radiusPx` either
 * side, and the total is kept as long as the image has that much room round its content.
 */
export function blurAlpha(alpha: Uint8Array, w: number, h: number, radiusPx: number): Uint8Array {
  const r = Math.max(1, Math.round(radiusPx / 3));
  let a = Float32Array.from(alpha);
  let b = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    boxBlur(a, b, w, h, r, 1, w);
    [a, b] = [b, a];
  }
  for (let pass = 0; pass < 3; pass++) {
    boxBlur(a, b, h, w, r, w, 1);
    [a, b] = [b, a];
  }
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.round(a[i]);
  return out;
}

/**
 * One box pass of half-width `r` along lines of `len` samples `step` apart, `lines` of them `stride`
 * apart. Outside the image counts as 0.
 */
function boxBlur(src: Float32Array, dst: Float32Array, len: number, lines: number, r: number, step: number, stride: number): void {
  const scale = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = l * stride;
    let sum = 0;
    for (let i = 0; i < Math.min(r, len); i++) sum += src[base + i * step];
    for (let i = 0; i < len; i++) {
      if (i + r < len) sum += src[base + (i + r) * step];
      dst[base + i * step] = sum * scale;
      if (i - r >= 0) sum -= src[base + (i - r) * step];
    }
  }
}

/** Where a prop's shadow sprite goes: the prop's own angle and flip, moved down-right in map space. */
export function shadowPlacement(
  o: { pos: Vec2; rotation: number; flipX: boolean }, footprint: { w: number; h: number },
): { x: number; y: number; rotation: number; flipX: boolean } {
  const size = Math.max(footprint.w, footprint.h);
  return { x: o.pos.x + SHADOW_OFFSET.x * size, y: o.pos.y + SHADOW_OFFSET.y * size, rotation: o.rotation, flipX: o.flipX };
}

/**
 * A prop's silhouette, black at SHADOW_OPACITY, blurred and padded by SHADOW_BLUR_PX, as RGBA
 * (black, so premultiplied or not alike). Reads only the image's alpha.
 */
export function silhouette(img: CanvasImageSource & { width: number; height: number }): { data: Uint8Array; width: number; height: number } {
  const s = SHADOW_BLUR_PX / (SHADOW_BLUR * Math.max(img.width, img.height));
  const iw = Math.max(1, Math.round(img.width * s)), ih = Math.max(1, Math.round(img.height * s));
  const pad = SHADOW_BLUR_PX;
  const width = iw + 2 * pad, height = ih + 2 * pad;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, pad, pad, iw, ih);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
  const blurred = blurAlpha(alpha, width, height, SHADOW_BLUR_PX);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < blurred.length; i++) data[i * 4 + 3] = Math.round(blurred[i] * SHADOW_OPACITY);
  return { data, width, height };
}

/**
 * Point a shadow sprite (anchored at its centre) at the shadow of a prop with footprint `f`
 * (`objectFootprint`), under where `dressSprite` draws the prop. Hidden when the asset casts none,
 * while its shadow is being made (then a promise is returned: dress it again once that resolves),
 * or when `propVisible` is false.
 */
export function dressShadow(
  sh: Sprite, o: Pick<PlacedObject, 'asset' | 'pos' | 'rotation' | 'flipX'>, f: { w: number; h: number }, textures: TextureCache,
  version: number, propVisible: boolean,
): Promise<unknown> | null {
  const tex = textures.peekShadow(o.asset, version);
  if (!tex) {
    sh.visible = false;
    return tex === undefined ? textures.shadow(o.asset, version) : null;
  }
  sh.texture = tex;
  sh.visible = propVisible;
  const pad = 2 * SHADOW_BLUR_PX;
  const p = shadowPlacement(o, f);
  sh.scale.set((f.w / (tex.width - pad)) * (p.flipX ? -1 : 1), f.h / (tex.height - pad));
  sh.position.set(p.x, p.y);
  sh.angle = p.rotation;
  return null;
}
