import { expect, test } from 'vitest';
import { STARTER_TEXTURES, generateTexture } from '../../../src/assets/starterTextures';

test('ten starter textures', () => {
  expect(STARTER_TEXTURES).toEqual(['grass', 'dirt', 'flagstone', 'cobblestone', 'wood-planks', 'sand', 'water', 'snow', 'cave-rock', 'mud']);
});

test('generateTexture is deterministic and opaque', () => {
  const a = generateTexture('grass');
  const b = generateTexture('grass');
  expect(a).toEqual(b);
  expect(a.length).toBe(256 * 256 * 4);
  for (let i = 3; i < a.length; i += 4) expect(a[i]).toBe(255);
});

test('textures differ by kind', () => {
  expect(generateTexture('grass', 32)).not.toEqual(generateTexture('water', 32));
});

function seamVsInterior(t: Uint8ClampedArray, size: number): { seam: number; interior: number } {
  const step = (xa: number, xb: number) => {
    let d = 0;
    for (let y = 0; y < size; y++) for (let c = 0; c < 3; c++) d += Math.abs(t[(y * size + xa) * 4 + c] - t[(y * size + xb) * 4 + c]);
    return d;
  };
  let interior = 0;
  for (let x = 1; x < size; x++) interior = Math.max(interior, step(x - 1, x));
  return { seam: step(size - 1, 0), interior };
}

test('wrap-around seam is no rougher than the roughest interior column step', () => {
  for (const kind of STARTER_TEXTURES) {
    const size = 128;
    const { seam, interior } = seamVsInterior(generateTexture(kind, size), size);
    expect(seam, kind).toBeLessThanOrEqual(interior);
  }
});

test('every texture tiles: opposite edges are close in colour', () => {
  for (const kind of STARTER_TEXTURES) {
    const size = 128;
    const t = generateTexture(kind, size);
    let diff = 0;
    for (let y = 0; y < size; y++) {
      const l = (y * size) * 4, r = (y * size + size - 1) * 4;
      for (let c = 0; c < 3; c++) diff += Math.abs(t[l + c] - t[r + c]);
    }
    // average per-channel step across the seam should look like an ordinary neighbouring-pixel step
    expect(diff / (size * 3), kind).toBeLessThan(40);
  }
});
