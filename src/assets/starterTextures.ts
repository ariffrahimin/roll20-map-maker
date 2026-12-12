import { hash2, tileableCells, tileableNoise } from './noise';

export const STARTER_TEXTURES = [
  'grass', 'dirt', 'flagstone', 'cobblestone', 'wood-planks', 'sand', 'water', 'snow', 'cave-rock', 'mud',
] as const;
export type StarterTexture = (typeof STARTER_TEXTURES)[number];

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Colour at pixel (x, y) of a texture whose tile is `s` pixels wide. */
type Painter = (x: number, y: number, s: number) => RGB;

function painterFor(kind: StarterTexture, s: number): Painter {
  switch (kind) {
    case 'grass': {
      const big = tileableNoise(11, s, 4), fine = tileableNoise(12, s / 8, 2);
      return (x, y) => shade(mix([62, 98, 38], [104, 140, 56], big(x, y)), 0.8 + 0.35 * fine(x, y));
    }
    case 'dirt': {
      const big = tileableNoise(21, s, 5), fine = tileableNoise(22, s / 8, 2);
      return (x, y) => shade(mix([104, 76, 50], [146, 112, 76], big(x, y)), 0.85 + 0.25 * fine(x, y));
    }
    case 'flagstone': {
      const cells = tileableCells(31, s, 4), tone = tileableNoise(32, s, 4);
      return (x, y) => {
        const c = cells(x, y);
        const edge = clamp01((c.d2 - c.d1) * 9);
        const stone = mix([128, 124, 116], [168, 162, 150], hash2(c.id, 0, 33));
        return shade(mix([62, 58, 54], shade(stone, 0.85 + 0.25 * tone(x, y)), edge), 1);
      };
    }
    case 'cobblestone': {
      const cells = tileableCells(41, s, 8), tone = tileableNoise(42, s, 3);
      return (x, y) => {
        const c = cells(x, y);
        const edge = clamp01((c.d2 - c.d1) * 5);
        const stone = mix([96, 94, 92], [150, 146, 138], hash2(c.id, 0, 43));
        return mix([46, 44, 42], shade(stone, 0.75 + 0.35 * edge * tone(x, y) + 0.1), edge);
      };
    }
    case 'wood-planks': {
      const grain = tileableNoise(51, s, 4), planks = 4;
      return (x, y) => {
        const row = Math.floor((y / s) * planks) % planks;
        const fy = ((y / s) * planks) % 1;
        const base = mix([110, 72, 40], [150, 104, 62], hash2(row, 0, 52));
        const streak = grain(x, y * 4 + row * 17);
        const seam = fy < 0.04 || fy > 0.96 ? 0.45 : 1;
        return shade(base, (0.8 + 0.3 * streak) * seam);
      };
    }
    case 'sand': {
      const big = tileableNoise(61, s, 3), fine = tileableNoise(62, s / 16, 1);
      return (x, y) => shade(mix([206, 182, 132], [228, 208, 160], big(x, y)), 0.92 + 0.12 * fine(x, y));
    }
    case 'water': {
      const a = tileableNoise(71, s, 3), b = tileableNoise(72, s / 2, 2);
      return (x, y) => {
        const ripple = Math.abs(a(x, y) - b(x, y));
        return mix([38, 86, 124], [96, 150, 182], clamp01(ripple * 2.2));
      };
    }
    case 'snow': {
      const big = tileableNoise(81, s, 4);
      return (x, y) => mix([206, 218, 232], [248, 250, 255], big(x, y));
    }
    case 'cave-rock': {
      const big = tileableNoise(91, s, 5), cells = tileableCells(92, s, 5);
      return (x, y) => {
        const c = cells(x, y);
        const crack = clamp01((c.d2 - c.d1) * 14);
        return shade(mix([62, 60, 58], [104, 100, 96], big(x, y)), 0.55 + 0.45 * crack);
      };
    }
    case 'mud': {
      const big = tileableNoise(101, s, 4), wet = tileableNoise(102, s, 3);
      return (x, y) => {
        const base = mix([66, 50, 34], [92, 72, 50], big(x, y));
        const puddle = clamp01((wet(x, y) - 0.62) * 6);
        return mix(base, [110, 100, 86], puddle * 0.6);
      };
    }
  }
}

/** A tileable, fully opaque RGBA texture of `size` x `size` pixels. Deterministic. */
export function generateTexture(kind: StarterTexture, size = 256): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const paint = painterFor(kind, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = paint(x, y, size);
      const i = (y * size + x) * 4;
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    }
  }
  return out;
}
