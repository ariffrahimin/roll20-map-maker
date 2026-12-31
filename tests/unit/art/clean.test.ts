import { describe, expect, test } from 'vitest';
import {
  borderColour,
  brightenKey,
  evenOut,
  fitToFootprint,
  greenLeaves,
  keyOut,
  makeSeamless,
  patchScore,
  seamScore,
  type Img,
} from '../../../tools/art/clean';

function blank(width: number, height: number, rgba: [number, number, number, number]): Img {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
}

function paint(img: Img, f: (x: number, y: number) => [number, number, number, number] | null): Img {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const c = f(x, y);
      if (c) img.data.set(c, (y * img.width + x) * 4);
    }
  }
  return img;
}

function px(img: Img, x: number, y: number): number[] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

describe('seamless', () => {
  test('makeSeamless removes a hard seam', () => {
    const w = 128;
    const grad = paint(blank(w, w, [0, 0, 0, 255]), (x, y) => {
      const v = Math.round((x / (w - 1)) * 255);
      return [v, v, (y * 2) & 255, 255];
    });
    const before = seamScore(grad);
    expect(before.edge).toBeGreaterThan(1.5 * before.interior);
    const out = makeSeamless(grad);
    const after = seamScore(out);
    expect(after.edge).toBeLessThanOrEqual(1.5 * after.interior);
    expect(out.width).toBe(w);
    expect(out.height).toBe(w);
  });
});

describe('seamless joins', () => {
  // A "flagstone" image: random flat-coloured slabs with dark joints. Cross-fading two copies of
  // it double-exposes the slabs; the join must instead cut between copies.
  const slabs = (n: number, slab: number): Img => {
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const per = Math.ceil(n / slab);
    const colours = Array.from({ length: per * per }, () => [60 + rnd() * 150, 60 + rnd() * 150, 60 + rnd() * 150]);
    return paint(blank(n, n, [0, 0, 0, 255]), (x, y) => {
      if (x % slab < 2 || y % slab < 2) return [30, 25, 20, 255];
      const c = colours[Math.floor(y / slab) * per + Math.floor(x / slab)];
      return [Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255];
    });
  };

  test('makeSeamless cuts between copies instead of cross-fading them', () => {
    const n = 192;
    const src = slabs(n, 22);
    const out = makeSeamless(src);
    const after = seamScore(out);
    expect(after.edge).toBeLessThanOrEqual(1.5 * after.interior);
    // a cross-fade mixes two slabs into colours the source never had; a cut keeps the source's
    // colours everywhere except a thin feather along the cuts
    const palette = new Set<string>();
    for (let i = 0; i < src.data.length; i += 4) palette.add(`${src.data[i]},${src.data[i + 1]},${src.data[i + 2]}`);
    let exact = 0;
    for (let i = 0; i < out.data.length; i += 4) if (palette.has(`${out.data[i]},${out.data[i + 1]},${out.data[i + 2]}`)) exact++;
    expect(exact / (n * n)).toBeGreaterThanOrEqual(0.8);
  });
});

describe('evenOut', () => {
  test('evenOut also evens out a colour cast, such as a pale glare on brown planks', () => {
    const n = 256;
    const block = n / 8;
    const inPatch = (x: number, y: number): boolean => x >= 3 * block && x < 4 * block && y >= 2 * block && y < 3 * block;
    // the patch is about as bright as the rest, but grey instead of brown
    const img = paint(blank(n, n, [120, 80, 50, 255]), (x, y) => (inPatch(x, y) ? [86, 86, 86, 255] : null));
    const out = evenOut(img);
    const mean = [0, 0, 0];
    let count = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!inPatch(x, y)) continue;
        const p = px(out, x, y);
        for (let c = 0; c < 3; c++) mean[c] += p[c];
        count++;
      }
    }
    const [r, , b] = mean.map((v) => v / count);
    // brown again: red well above blue
    expect(r - b).toBeGreaterThan(40);
  });

  test('evenOut flattens a bright patch', () => {
    const n = 256;
    const block = n / 8;
    const img = paint(blank(n, n, [100, 120, 80, 255]), (x, y) =>
      x >= 3 * block && x < 4 * block && y >= 2 * block && y < 3 * block ? [140, 168, 112, 255] : null,
    );
    expect(patchScore(img)).toBeGreaterThan(0.12);
    expect(patchScore(evenOut(img))).toBeLessThanOrEqual(0.12);
  });
});

describe('keyOut', () => {
  const disc = (bg: [number, number, number], fg: [number, number, number]) =>
    paint(blank(64, 64, [...bg, 255]), (x, y) => {
      const d = Math.hypot(x - 31.5, y - 31.5);
      if (d <= 18) return [...fg, 255];
      if (d <= 19.5) {
        // anti-aliased rim: a blend of foreground and key
        const a = (19.5 - d) / 1.5;
        return [0, 1, 2].map((k) => Math.round(fg[k] * a + bg[k] * (1 - a))).concat(255) as [number, number, number, number];
      }
      return null;
    });

  test('keyOut leaves no key colour and no fringe', () => {
    const out = keyOut(disc([255, 0, 255], [220, 30, 30]), 'magenta');
    expect(px(out, 32, 32)[3]).toBe(255);
    expect(px(out, 1, 1)[3]).toBe(0);
    let visible = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      visible++;
      const dist = Math.hypot(out.data[i] - 255, out.data[i + 1], out.data[i + 2] - 255);
      expect(dist).toBeGreaterThan(60);
    }
    expect(visible).toBeGreaterThan(900);
  });

  test('keyOut recovers the rim colour and removes the magenta cast', () => {
    const out = keyOut(disc([255, 0, 255], [220, 30, 30]), 'magenta');
    let rim = 0;
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        const [r, g, b, a] = px(out, x, y);
        if (a === 0) continue;
        // no pixel keeps a magenta cast: red and blue both above green
        expect(Math.min(r, b) - g).toBeLessThanOrEqual(3);
        if (a < 255) {
          rim++;
          // a partly transparent rim pixel is the red foreground, not red mixed with magenta
          expect(r).toBeGreaterThan(100);
          expect(g).toBeLessThan(80);
          expect(b).toBeLessThan(80);
        }
      }
    }
    expect(rim).toBeGreaterThan(20);
  });

  test('keyOut keys against the background Gemini actually painted', () => {
    // Gemini often paints a darker "screen green" than #00FF00: 66 away, too far to key by itself
    const bg: [number, number, number] = [10, 190, 16];
    const src = disc(bg, [128, 40, 160]);
    expect(borderColour(src)).toEqual(bg);
    const plain = keyOut(src, 'green');
    expect(px(plain, 1, 1)[3]).toBeGreaterThan(0);
    const out = keyOut(src, 'green', borderColour(src));
    expect(px(out, 1, 1)[3]).toBe(0);
    expect(px(out, 32, 32)).toEqual([128, 40, 160, 255]);
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      const [r, g, b] = [out.data[i], out.data[i + 1], out.data[i + 2]];
      expect(Math.hypot(r - bg[0], g - bg[1], b - bg[2])).toBeGreaterThan(60);
      expect(Math.hypot(r, g - 255, b)).toBeGreaterThan(60);
    }
  });

  test('a dark green background is lifted to the key, and dark colours on it stay solid', () => {
    const bg: [number, number, number] = [21, 126, 29];
    for (const colour of [[20, 40, 75], [90, 30, 50], [40, 30, 25]] as [number, number, number][]) {
      const src = disc(bg, colour);
      const lifted = brightenKey(src, 'green', bg)!;
      expect(borderColour(lifted)).toEqual([0, 255, 0]);
      const out = keyOut(lifted, 'green', borderColour(lifted));
      const mid = ((out.height >> 1) * out.width + (out.width >> 1)) * 4;
      expect([...out.data.slice(mid, mid + 4)]).toEqual([...colour, 255]);
      expect(out.data[3]).toBe(0);
    }
  });

  test('a background that is not a shade of the key is not lifted', () => {
    for (const bg of [[255, 255, 255], [90, 110, 90], [20, 20, 20], [200, 30, 200]] as [number, number, number][]) {
      expect(brightenKey(disc(bg, [20, 40, 75]), 'green', bg)).toBe(null);
    }
    expect(brightenKey(disc([140, 10, 140], [20, 40, 75]), 'magenta', [140, 10, 140])).not.toBe(null);
  });

  test('keyOut with green spares purple', () => {
    const out = keyOut(disc([0, 255, 0], [128, 40, 160]), 'green');
    const [r, g, b, a] = px(out, 32, 32);
    expect(a).toBe(255);
    expect([r, g, b]).toEqual([128, 40, 160]);
    expect(px(out, 1, 1)[3]).toBe(0);
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] === 0) continue;
      expect(out.data[i + 1]).toBeLessThanOrEqual(Math.max(out.data[i], out.data[i + 2]) + 1);
    }
  });
});

describe('greenLeaves', () => {
  const after = (r: number, g: number, b: number) => [...greenLeaves({ width: 1, height: 1, data: new Uint8Array([r, g, b, 200]) }).data];

  test('turns what the backdrop made pink or grey back to the green and brown of leaves', () => {
    expect(after(60, 50, 50)).toEqual([60, 50, 28, 200]);
    expect(after(210, 150, 150)).toEqual([180, 150, 83, 200]);
  });

  test('leaves alone what is green, yellow, brown or orange, and what is see-through', () => {
    for (const c of [[60, 110, 80], [230, 120, 30], [90, 60, 40], [190, 180, 90]] as const) expect(after(c[0], c[1], c[2])).toEqual([...c, 200]);
    expect([...greenLeaves({ width: 1, height: 1, data: new Uint8Array(4) }).data]).toEqual([0, 0, 0, 0]);
  });
});

describe('fitToFootprint', () => {
  test('fitToFootprint centres and keeps the border clear', () => {
    // a wide opaque blob with transparent margins, 2 x 1 footprint
    const src = paint(blank(400, 300, [0, 0, 0, 0]), (x, y) =>
      x >= 50 && x < 350 && y >= 60 && y < 240 ? [200, 100, 50, 255] : null,
    );
    const out = fitToFootprint(src, { w: 2, h: 1 }, false);
    expect(out.width).toBe(512);
    expect(out.height).toBe(256);
    for (let x = 0; x < out.width; x++) {
      expect(px(out, x, 0)[3]).toBe(0);
      expect(px(out, x, out.height - 1)[3]).toBe(0);
    }
    for (let y = 0; y < out.height; y++) {
      expect(px(out, 0, y)[3]).toBe(0);
      expect(px(out, out.width - 1, y)[3]).toBe(0);
    }
    expect(px(out, 256, 128)[3]).toBe(255);
    // centred: opaque bounds are symmetric
    let minX = out.width, maxX = 0;
    for (let y = 0; y < out.height; y++)
      for (let x = 0; x < out.width; x++)
        if (px(out, x, y)[3] > 128) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    expect(Math.abs(minX - (out.width - 1 - maxX))).toBeLessThanOrEqual(1);
  });

  test("fitToFootprint uses the piece's pixel density", () => {
    const src = paint(blank(400, 300, [0, 0, 0, 0]), (x, y) => (x >= 50 && x < 350 && y >= 60 && y < 240 ? [200, 100, 50, 255] : null));
    const out = fitToFootprint(src, { w: 2, h: 1 }, false, 128);
    expect([out.width, out.height]).toEqual([256, 128]);
    expect(px(out, 128, 64)[3]).toBe(255);
  });

  test('edgeToEdge touches left and right only', () => {
    const src = paint(blank(300, 200, [0, 0, 0, 0]), (x, y) =>
      x >= 20 && x < 280 && y >= 70 && y < 130 ? [90, 60, 30, 255] : null,
    );
    const out = fitToFootprint(src, { w: 1, h: 1 }, true);
    expect(out.width).toBe(256);
    expect(out.height).toBe(256);
    let left = 0, right = 0;
    for (let y = 0; y < out.height; y++) {
      left = Math.max(left, px(out, 0, y)[3]);
      right = Math.max(right, px(out, out.width - 1, y)[3]);
    }
    expect(left).toBeGreaterThan(0);
    expect(right).toBeGreaterThan(0);
    for (let x = 0; x < out.width; x++) {
      expect(px(out, x, 0)[3]).toBe(0);
      expect(px(out, x, out.height - 1)[3]).toBe(0);
    }
  });
});
