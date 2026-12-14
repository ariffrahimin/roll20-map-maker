// Contact sheet of the cleaned starter art: every texture tiled 3 x 3, every prop version on a
// grass tile, and a small sample map. Meant to be looked at, so it is capped at 4096 px.
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import type { Piece } from './pieces';

export type SheetItem = { piece: Piece; version: number; input: string | Buffer };

export const SHEET_MAX = 4096;
const SHEET_W = 2304;
const HEAD = 56;
const LABEL = 40;
const TEX_COLS = 4;
const TEX_CELL = 528; // 3 tiles of 176 px
const PROP_COLS = 6;
const PROP_CELL = 352;
const PROP_PPSQ = 128; // pixels per square for props and the sample map
const MAP_W = 18; // squares
const MAP_H = 9;
const BG = { r: 34, g: 36, b: 40, alpha: 1 };

type Op = OverlayOptions;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const labelOf = (i: SheetItem): string => (i.piece.versions > 1 ? `${i.piece.name} ${i.version}` : i.piece.name);

async function png(input: Sharp): Promise<Buffer> {
  return input.png().toBuffer();
}

/** The soft down-right shadow the app draws under starter props (50% black, offset and blur per size). */
async function shadowOf(sprite: Buffer, w: number, h: number, ppsq: number): Promise<{ buf: Buffer; pad: number; dx: number; dy: number }> {
  const big = Math.max(w, h) / ppsq;
  const sigma = Math.max(0.5, 0.03 * big * ppsq);
  const pad = Math.ceil(sigma * 3);
  const { data } = await sharp(sprite).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    data[i + 3] = Math.round(data[i + 3] * 0.5);
    data[i] = data[i + 1] = data[i + 2] = 0;
  }
  const buf = await png(
    sharp(data, { raw: { width: w, height: h, channels: 4 } })
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .blur(sigma),
  );
  return { buf, pad, dx: Math.round(0.04 * big * ppsq), dy: Math.round(0.05 * big * ppsq) };
}

/** Sprite and shadow for a prop at `ppsq` pixels per square, ready to composite. */
async function propOps(item: SheetItem, left: number, top: number, ppsq: number): Promise<Op[]> {
  const w = item.piece.footprint.w * ppsq;
  const h = item.piece.footprint.h * ppsq;
  const sprite = await png(sharp(item.input).resize(w, h, { fit: 'fill' }));
  const sh = await shadowOf(sprite, w, h, ppsq);
  return [
    { input: sh.buf, left: Math.round(left - sh.pad + sh.dx), top: Math.round(top - sh.pad + sh.dy) },
    { input: sprite, left: Math.round(left), top: Math.round(top) },
  ];
}

/** `cols x rows` repeats of a tile, at `tile` px each, as one image. */
async function tiled(input: string | Buffer, tile: number, cols: number, rows: number): Promise<Buffer> {
  const one = await png(sharp(input).resize(tile, tile, { fit: 'fill' }).removeAlpha());
  const ops: Op[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) ops.push({ input: one, left: x * tile, top: y * tile });
  return png(
    sharp({ create: { width: cols * tile, height: rows * tile, channels: 3, background: { r: 40, g: 60, b: 30 } } }).composite(ops),
  );
}

/** Where props go on the sample map: top-left corner in squares. Pieces not in the set are skipped. */
const MAP_PLACEMENTS: Array<[string, number, number, number]> = [
  // [piece name, version, x, y]
  ['tree', 1, 0.6, 0.5],
  ['tree', 2, 14.4, 0.6],
  ['tree', 3, 14.8, 6.2],
  ['bush', 1, 0.4, 6.4],
  ['bush', 2, 3.2, 7.2],
  ['bush', 3, 4.4, 0.4],
  ['rock', 1, 3.4, 2.6],
  ['rock', 2, 12.9, 7.4],
  ['rock', 3, 16.6, 4.2],
  ['campfire', 1, 1.8, 4.1],
  ['well', 1, 12.8, 4.2],
  ['statue', 1, 5.0, 5.2],
  ['bookshelf', 1, 6.3, 1.6],
  ['torch-stand', 1, 9.1, 1.7],
  ['bed', 1, 10.6, 2.0],
  ['table', 1, 8.0, 3.4],
  ['chair', 1, 7.2, 3.4],
  ['chair', 1, 10.1, 3.4],
  ['chest', 1, 6.4, 5.6],
  ['crate', 1, 11.0, 5.2],
  ['crate', 2, 10.0, 5.6],
  ['barrel', 1, 11.0, 6.3],
  ['barrel', 2, 6.4, 4.5],
  ['door-frame', 1, 8.5, 6.6],
];

export async function buildSheet(items: SheetItem[]): Promise<Buffer> {
  const textures = items.filter((i) => i.piece.kind === 'texture');
  const props = items.filter((i) => i.piece.kind === 'prop');
  const grass = textures.find((t) => t.piece.name === 'grass');
  const floor = textures.find((t) => t.piece.name === 'flagstone') ?? textures.find((t) => t.piece.name === 'cobblestone');
  const ops: Op[] = [];
  const labels: string[] = [];
  const heading = (text: string, y: number): void => {
    labels.push(`<text x="24" y="${y + 38}" font-size="34" font-weight="bold" fill="#f2e6c9">${esc(text)}</text>`);
  };
  const caption = (text: string, cx: number, y: number): void => {
    labels.push(`<text x="${cx}" y="${y + 28}" font-size="26" text-anchor="middle" fill="#ffffff">${esc(text)}</text>`);
  };

  let y = 0;
  heading('Textures (each tiled 3 x 3)', y);
  y += HEAD;
  const texGap = (SHEET_W - TEX_COLS * TEX_CELL) / (TEX_COLS + 1);
  const texRows = Math.ceil(textures.length / TEX_COLS);
  for (let n = 0; n < textures.length; n++) {
    const cx = texGap + (n % TEX_COLS) * (TEX_CELL + texGap);
    const cy = y + Math.floor(n / TEX_COLS) * (TEX_CELL + LABEL);
    ops.push({ input: await tiled(textures[n].input, TEX_CELL / 3, 3, 3), left: Math.round(cx), top: cy });
    caption(textures[n].piece.name, cx + TEX_CELL / 2, cy + TEX_CELL);
  }
  y += texRows * (TEX_CELL + LABEL);

  heading('Props (on grass, with the app shadow)', y);
  y += HEAD;
  const propGap = (SHEET_W - PROP_COLS * PROP_CELL) / (PROP_COLS + 1);
  const propRows = Math.ceil(props.length / PROP_COLS);
  const cellBg = grass
    ? await png(sharp(await tiled(grass.input, PROP_PPSQ * 6, 1, 1)).extract({ left: 0, top: 0, width: PROP_CELL, height: PROP_CELL }))
    : await png(sharp({ create: { width: PROP_CELL, height: PROP_CELL, channels: 3, background: { r: 52, g: 78, b: 38 } } }));
  for (let n = 0; n < props.length; n++) {
    const cx = propGap + (n % PROP_COLS) * (PROP_CELL + propGap);
    const cy = y + Math.floor(n / PROP_COLS) * (PROP_CELL + LABEL);
    ops.push({ input: cellBg, left: Math.round(cx), top: cy });
    const { w, h } = props[n].piece.footprint;
    ops.push(...(await propOps(props[n], cx + (PROP_CELL - w * PROP_PPSQ) / 2, cy + (PROP_CELL - h * PROP_PPSQ) / 2, PROP_PPSQ)));
    caption(labelOf(props[n]), cx + PROP_CELL / 2, cy + PROP_CELL);
  }
  y += propRows * (PROP_CELL + LABEL);

  heading('Sample map', y);
  y += HEAD;
  const mapW = MAP_W * PROP_PPSQ;
  const mapH = MAP_H * PROP_PPSQ;
  const mapLeft = Math.round((SHEET_W - mapW) / 2);
  const mapOps: Op[] = [];
  if (grass) {
    const g = await tiled(grass.input, PROP_PPSQ * 6, 3, 2);
    mapOps.push({ input: await png(sharp(g).extract({ left: 0, top: 0, width: mapW, height: mapH })), left: 0, top: 0 });
  }
  if (floor) {
    const f = await tiled(floor.input, PROP_PPSQ * 6, 2, 2);
    const fw = 7 * PROP_PPSQ;
    const fh = 6 * PROP_PPSQ;
    mapOps.push({ input: await png(sharp(f).extract({ left: 0, top: 0, width: fw, height: fh })), left: 5.8 * PROP_PPSQ, top: 1.4 * PROP_PPSQ });
  }
  const placed = MAP_PLACEMENTS.flatMap(([name, version, px, py]) => {
    const item = props.find((i) => i.piece.name === name && i.version === version);
    return item ? [{ item, px, py }] : [];
  }).sort((a, b) => a.py + a.item.piece.footprint.h - (b.py + b.item.piece.footprint.h));
  for (const { item, px, py } of placed) mapOps.push(...(await propOps(item, px * PROP_PPSQ, py * PROP_PPSQ, PROP_PPSQ)));
  const mapImg = await png(
    sharp({ create: { width: mapW, height: mapH, channels: 3, background: { r: 52, g: 78, b: 38 } } }).composite(
      mapOps.map((o) => ({ ...o, left: Math.round(o.left ?? 0), top: Math.round(o.top ?? 0) })),
    ),
  );
  ops.push({ input: mapImg, left: mapLeft, top: y });
  y += mapH + 24;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET_W}" height="${y}" font-family="DejaVu Sans, Helvetica, Arial, sans-serif">${labels.join('')}</svg>`;
  ops.push({ input: Buffer.from(svg), left: 0, top: 0 });

  const full = await png(sharp({ create: { width: SHEET_W, height: y, channels: 4, background: BG } }).composite(ops));
  return png(sharp(full).resize({ width: SHEET_MAX, height: SHEET_MAX, fit: 'inside', withoutEnlargement: true }));
}
