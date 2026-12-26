import type { Graphics } from 'pixi.js';
import sharp from 'sharp';
import { expect, test } from 'vitest';
import { STARTER_ROOF_TEXTURES, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import { HOVER_PX, strokeMarked } from '../../../src/render/marks';
import { THEMES, contrastRatio } from '../../../src/ui/theme';

test('the marks are the spec values', () => {
  expect([THEMES.light.mark, THEMES.light.markEdge]).toEqual(['#9c2e1b', '#ffffff']);
  expect([THEMES.dark.mark, THEMES.dark.markEdge]).toEqual(['#f39a62', '#000000']);
});

test.each([...STARTER_TEXTURES, ...STARTER_ROOF_TEXTURES])('the line or its edge stands out 3:1 from %s, in both themes', async (name) => {
  const { channels } = await sharp(`src/assets/starter/${name}.webp`).stats();
  const mean = '#' + channels.slice(0, 3).map((c) => Math.round(c.mean).toString(16).padStart(2, '0')).join('');
  for (const [mode, t] of Object.entries(THEMES)) {
    expect(Math.max(contrastRatio(t.mark, mean), contrastRatio(t.markEdge, mean)), `${mode} on ${mean}`).toBeGreaterThanOrEqual(3);
  }
});

test('a mark is a 2-pixel line over a 5-pixel edge along the same outline', () => {
  const calls: unknown[] = [];
  const g = { rect: (...a: number[]) => calls.push(a), stroke: (s: { width: number; color: number }) => calls.push([s.width, s.color]) } as unknown as Graphics;
  // Half a square per screen pixel.
  strokeMarked(g, (x) => x.rect(1, 2, 3, 4), 0.5, 0x112233, 0xffffff);
  expect(calls).toEqual([[1, 2, 3, 4], [2.5, 0xffffff], [1, 2, 3, 4], [1, 0x112233]]);
  calls.length = 0;
  strokeMarked(g, (x) => x.rect(1, 2, 3, 4), 0.5, 0x112233, 0xffffff, HOVER_PX);
  expect(calls, 'what a click would take: 1 pixel over 3').toEqual([[1, 2, 3, 4], [1.5, 0xffffff], [1, 2, 3, 4], [0.5, 0x112233]]);
});
