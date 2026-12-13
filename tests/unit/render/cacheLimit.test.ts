import { expect, test } from 'vitest';
import { shouldCache, textureSideLimit } from '../../../src/render/cacheLimit';

const base = { zoom: 70, resolution: 1, screenPixels: 1920 * 1080, maxTextureSize: 16384 };

test('a small square area is cached', () => {
  expect(shouldCache({ ...base, width: 6, height: 6 })).toBe(true);
});

test('a long thin strip whose long side passes the texture limit is not cached', () => {
  // 3 x 100 squares at 165 px/square on a 4K screen at resolution 2: 100 * 165 * 2 = 33000 px.
  const strip = { width: 3, height: 100, zoom: 165, resolution: 2, screenPixels: 3840 * 2160, maxTextureSize: 16384 };
  expect(shouldCache(strip)).toBe(false);
  // The same strip passes the pixel-count rule, so only the side limit rejects it.
  expect(strip.width * strip.height * strip.zoom * strip.zoom <= strip.screenPixels).toBe(true);
});

test('the side limit is the smaller of the GPU maximum and 8192', () => {
  expect(textureSideLimit(16384)).toBe(8192);
  expect(textureSideLimit(4096)).toBe(4096);
  expect(textureSideLimit(undefined)).toBe(8192);
  expect(shouldCache({ ...base, width: 100, height: 1, zoom: 80, maxTextureSize: 4096 })).toBe(false);
  expect(shouldCache({ ...base, width: 100, height: 1, zoom: 80, maxTextureSize: 16384 })).toBe(true);
});

test('the pixel-count rule still applies', () => {
  expect(shouldCache({ ...base, width: 30, height: 30, zoom: 70 })).toBe(false); // 4.41M px > 2.07M
  expect(shouldCache({ ...base, width: 20, height: 20, zoom: 70 })).toBe(true);  // 1.96M px
});

test('an area with no extent is never cached', () => {
  expect(shouldCache({ ...base, width: 0, height: 0 })).toBe(false);
});
