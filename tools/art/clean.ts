// Pure image clean-up for the starter art script. No I/O and no sharp, so it can be unit-tested
// on synthetic images. Images are straight (non-premultiplied) RGBA, 8 bits per channel.

export type Img = { width: number; height: number; data: Uint8Array };

/** Pixels per grid square in the shipped art. */
export const PX_PER_SQUARE = 256;

const clamp8 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (t: number): number => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};

// ---------------------------------------------------------------------------------------------
// Seamless tiling

/**
 * Cross-fades each pixel between the original and the same image shifted by half a tile along
 * one axis. The weight of the original is 0 on that axis' tile border and 1 over the middle 40%,
 * so the border shows the shifted image, whose own border runs through unbroken content. The
 * shifted image's jump sits at the middle, where only the original shows.
 */
function seamlessAxis(img: Img, horizontal: boolean): Img {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data.length);
  const len = horizontal ? w : h;
  const band = 0.3 * len;
  const half = Math.floor(len / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = horizontal ? x : y;
      const wt = smoothstep(Math.min(p, len - 1 - p) / band);
      const q = (p + half) % len;
      const i = (y * w + x) * 4;
      const j = (horizontal ? y * w + q : q * w + x) * 4;
      for (let c = 0; c < 4; c++) out[i + c] = clamp8(lerp(data[j + c], data[i + c], wt));
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * Makes a tile wrap without a seam, one axis at a time (left-right first, then top-bottom).
 * Doing both axes in one blend would let the shifted copy's jump show where the other axis is
 * only partly blended.
 */
export function makeSeamless(img: Img): Img {
  return seamlessAxis(seamlessAxis(img, true), false);
}

/** Mean |RGB difference| across the wrap seam versus across adjacent interior columns and rows. */
export function seamScore(img: Img): { edge: number; interior: number } {
  const { width: w, height: h, data } = img;
  const diff = (a: number, b: number): number =>
    (Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2])) / 3;
  let edge = 0;
  let edgeN = 0;
  let interior = 0;
  let interiorN = 0;
  for (let y = 0; y < h; y++) {
    edge += diff((y * w + (w - 1)) * 4, y * w * 4);
    edgeN++;
    for (let x = 0; x < w - 1; x++) {
      interior += diff((y * w + x) * 4, (y * w + x + 1) * 4);
      interiorN++;
    }
  }
  for (let x = 0; x < w; x++) {
    edge += diff(((h - 1) * w + x) * 4, x * 4);
    edgeN++;
    for (let y = 0; y < h - 1; y++) {
      interior += diff((y * w + x) * 4, ((y + 1) * w + x) * 4);
      interiorN++;
    }
  }
  return { edge: edge / edgeN, interior: interior / interiorN };
}

// ---------------------------------------------------------------------------------------------
// Even lighting

function luminance(img: Img): Float32Array {
  const n = img.width * img.height;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    lum[i] = 0.2126 * img.data[i * 4] + 0.7152 * img.data[i * 4 + 1] + 0.0722 * img.data[i * 4 + 2];
  }
  return lum;
}

const GRID = 8;

/** Mean luminance of each cell of a GRID x GRID partition, plus the overall mean. */
function blockMeans(lum: Float32Array, w: number, h: number): { blocks: Float64Array; mean: number } {
  const sums = new Float64Array(GRID * GRID);
  const counts = new Float64Array(GRID * GRID);
  let total = 0;
  for (let y = 0; y < h; y++) {
    const by = Math.min(GRID - 1, Math.floor((y * GRID) / h));
    for (let x = 0; x < w; x++) {
      const b = by * GRID + Math.min(GRID - 1, Math.floor((x * GRID) / w));
      sums[b] += lum[y * w + x];
      counts[b]++;
      total += lum[y * w + x];
    }
  }
  for (let b = 0; b < sums.length; b++) sums[b] /= counts[b];
  return { blocks: sums, mean: total / (w * h) };
}

/**
 * Flattens large-scale lighting (a bright blotch, a dark corner). Each 8 x 8 block gets a gain
 * that moves its mean luminance to the tile mean; the gains are interpolated smoothly (wrapping
 * at the tile edge, so a seamless tile stays seamless) and applied to RGB. Two rounds, because
 * neighbouring blocks share their gain. The fine painted detail inside a block is kept.
 */
export function evenOut(img: Img): Img {
  const { width: w, height: h } = img;
  let data = img.data;
  for (let round = 0; round < 2; round++) {
    const lum = luminance({ width: w, height: h, data });
    const { blocks, mean } = blockMeans(lum, w, h);
    const gains = Array.from(blocks, (m) => Math.min(1.6, Math.max(0.6, mean / Math.max(m, 1))));
    const out = new Uint8Array(data.length);
    for (let y = 0; y < h; y++) {
      const fy = (y + 0.5) * (GRID / h) - 0.5;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const ra = (((y0 % GRID) + GRID) % GRID) * GRID;
      const rb = ((((y0 + 1) % GRID) + GRID) % GRID) * GRID;
      for (let x = 0; x < w; x++) {
        const fx = (x + 0.5) * (GRID / w) - 0.5;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const ca = ((x0 % GRID) + GRID) % GRID;
        const cb = (((x0 + 1) % GRID) + GRID) % GRID;
        const gain = lerp(lerp(gains[ra + ca], gains[ra + cb], tx), lerp(gains[rb + ca], gains[rb + cb], tx), ty);
        const i = (y * w + x) * 4;
        out[i] = clamp8(data[i] * gain);
        out[i + 1] = clamp8(data[i + 1] * gain);
        out[i + 2] = clamp8(data[i + 2] * gain);
        out[i + 3] = data[i + 3];
      }
    }
    data = out;
  }
  return { width: w, height: h, data };
}

/** Largest |block mean luminance - tile mean| / tile mean over an 8 x 8 grid of blocks. */
export function patchScore(img: Img): number {
  const { blocks, mean } = blockMeans(luminance(img), img.width, img.height);
  let worst = 0;
  for (const m of blocks) worst = Math.max(worst, Math.abs(m - mean) / mean);
  return worst;
}

// ---------------------------------------------------------------------------------------------
// Background keying

export type Key = 'magenta' | 'green';
export const KEY_RGB: Record<Key, [number, number, number]> = { magenta: [255, 0, 255], green: [0, 255, 0] };

/** Pixels closer than this to the key colour are fully transparent; further than KEY_FULL, opaque. */
export const KEY_CLEAR = 60;
const KEY_FULL = 150;

/**
 * Turns a flat key-colour background into transparency. Alpha ramps with the distance to the key
 * colour. On edge pixels (partial alpha) the key colour is unmixed from the blend, and on every
 * kept pixel any remaining key-coloured cast is removed. A purple object on a green key keeps its
 * hue, because purple has no green cast.
 */
export function keyOut(img: Img, key: Key): Img {
  const [kr, kg, kb] = KEY_RGB[key];
  const out = new Uint8Array(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const r = img.data[i];
    const g = img.data[i + 1];
    const b = img.data[i + 2];
    const dist = Math.hypot(r - kr, g - kg, b - kb);
    const a = smoothstep((dist - KEY_CLEAR) / (KEY_FULL - KEY_CLEAR));
    if (a <= 0) continue; // stays 0,0,0,0
    let nr = r;
    let ng = g;
    let nb = b;
    if (a < 1) {
      // p = a*F + (1-a)*K  =>  F = (p - (1-a)*K) / a, with a floor so faint pixels stay stable
      const ae = Math.max(a, 0.35);
      nr = (r - (1 - ae) * kr) / ae;
      ng = (g - (1 - ae) * kg) / ae;
      nb = (b - (1 - ae) * kb) / ae;
    }
    // remove what is left of the key's cast: a magenta cast is red and blue both above green,
    // a green cast is green above both red and blue. Colours without that cast are unchanged.
    if (key === 'magenta') {
      const spill = Math.max(0, Math.min(nr, nb) - ng);
      nr -= spill;
      nb -= spill;
    } else {
      ng -= Math.max(0, ng - Math.max(nr, nb));
    }
    nr = clamp8(nr);
    ng = clamp8(ng);
    nb = clamp8(nb);
    // a pixel whose colour is still too close to the key is dropped rather than kept as fringe
    if (Math.hypot(nr - kr, ng - kg, nb - kb) <= KEY_CLEAR) continue;
    out[i] = nr;
    out[i + 1] = ng;
    out[i + 2] = nb;
    out[i + 3] = clamp8(a * 255);
  }
  return { width: img.width, height: img.height, data: out };
}

/** How many visible pixels are within `radius` of the key colour (used to reject a bad prop). */
export function countKeyPixels(img: Img, key: Key, radius = KEY_CLEAR): number {
  const [kr, kg, kb] = KEY_RGB[key];
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3] === 0) continue;
    if (Math.hypot(img.data[i] - kr, img.data[i + 1] - kg, img.data[i + 2] - kb) <= radius) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// Resampling and fitting

/** Separable triangle-filter resample in premultiplied alpha (area-like when shrinking). */
export function resize(img: Img, width: number, height: number): Img {
  const pass = (src: Float32Array, sw: number, sh: number, dw: number, horizontal: boolean): Float32Array => {
    const dh = horizontal ? sh : dw;
    const outW = horizontal ? dw : sw;
    const outH = horizontal ? sh : dw;
    const srcLen = horizontal ? sw : sh;
    const scale = srcLen / (horizontal ? dw : dh);
    const support = Math.max(1, scale);
    const dst = new Float32Array(outW * outH * 4);
    const n = horizontal ? dw : dh;
    for (let d = 0; d < n; d++) {
      const centre = (d + 0.5) * scale - 0.5;
      const lo = Math.max(0, Math.ceil(centre - support));
      const hi = Math.min(srcLen - 1, Math.floor(centre + support));
      const weights: number[] = [];
      let total = 0;
      for (let s = lo; s <= hi; s++) {
        const wt = Math.max(0, 1 - Math.abs(s - centre) / support);
        weights.push(wt);
        total += wt;
      }
      const lines = horizontal ? sh : sw;
      for (let l = 0; l < lines; l++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let k = 0; k < weights.length; k++) {
          const s = lo + k;
          const si = (horizontal ? l * sw + s : s * sw + l) * 4;
          r += src[si] * weights[k];
          g += src[si + 1] * weights[k];
          b += src[si + 2] * weights[k];
          a += src[si + 3] * weights[k];
        }
        const di = (horizontal ? l * outW + d : d * outW + l) * 4;
        dst[di] = r / total;
        dst[di + 1] = g / total;
        dst[di + 2] = b / total;
        dst[di + 3] = a / total;
      }
    }
    return dst;
  };
  // premultiply
  const pre = new Float32Array(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255;
    pre[i] = img.data[i] * a;
    pre[i + 1] = img.data[i + 1] * a;
    pre[i + 2] = img.data[i + 2] * a;
    pre[i + 3] = img.data[i + 3];
  }
  const horiz = pass(pre, img.width, img.height, width, true);
  const both = pass(horiz, width, img.height, height, false);
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < out.length; i += 4) {
    const a = both[i + 3];
    out[i + 3] = clamp8(a);
    if (a > 0.5) {
      const k = 255 / a;
      out[i] = clamp8(both[i] * k);
      out[i + 1] = clamp8(both[i + 1] * k);
      out[i + 2] = clamp8(both[i + 2] * k);
    }
  }
  return { width, height, data: out };
}

/** Bounding box of pixels with alpha above `threshold`, or null if there are none. */
export function opaqueBounds(img: Img, threshold = 8): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Transparent pixels kept clear all round a prop (the door frame is exempt left and right). */
export const BORDER_MARGIN = 4;

/**
 * Trims transparent margins and scales the prop to footprint x 256 px, centred, with a clear
 * border. With `edgeToEdge` it stretches horizontally to touch the left and right edges
 * (door frames, which join the wall squares beside them).
 */
export function fitToFootprint(img: Img, footprint: { w: number; h: number }, edgeToEdge: boolean): Img {
  const W = footprint.w * PX_PER_SQUARE;
  const H = footprint.h * PX_PER_SQUARE;
  const box = opaqueBounds(img);
  if (!box) throw new Error('image has no visible pixels to fit');
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const crop = new Uint8Array(bw * bh * 4);
  for (let y = 0; y < bh; y++) {
    const from = ((box.y0 + y) * img.width + box.x0) * 4;
    crop.set(img.data.subarray(from, from + bw * 4), y * bw * 4);
  }
  const m = BORDER_MARGIN;
  let tw: number, th: number;
  if (edgeToEdge) {
    tw = W;
    th = Math.min(Math.round((bh * W) / bw), H - 2 * m);
  } else {
    const s = Math.min((W - 2 * m) / bw, (H - 2 * m) / bh);
    tw = Math.max(1, Math.round(bw * s));
    th = Math.max(1, Math.round(bh * s));
  }
  const scaled = resize({ width: bw, height: bh, data: crop }, tw, th);
  const out = new Uint8Array(W * H * 4);
  const ox = Math.floor((W - tw) / 2);
  const oy = Math.floor((H - th) / 2);
  for (let y = 0; y < th; y++) {
    out.set(scaled.data.subarray(y * tw * 4, (y + 1) * tw * 4), ((oy + y) * W + ox) * 4);
  }
  return { width: W, height: H, data: out };
}
