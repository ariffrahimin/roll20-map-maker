import type { AssetLibrary } from '../assets/library';
import { distToSegment, segmentsOf, type WallSegment } from './geometry';
import { CELLS_PER_SQUARE, maskAt, maskBounds } from './scatterMask';
import { MORE_WEIGHT } from './scatterPresets';
import type { AssetId, MapDoc, ScatterArea, Vec2 } from './types';

/** One prop worked out from a scatter area. */
export type ScatterInstance = {
  /** `"i,j"` of the candidate spot it came from. */
  key: string;
  asset: AssetId;
  pos: Vec2;
  rotation: number;
  scale: number;
  flipX: boolean;
  /** Half size in squares: max(w, h) * scale / 2. */
  radius: number;
};

/** Squares between candidate spots. */
export const CANDIDATE_SPACING = 0.5;

/** Candidate cells looked at, in each direction, by the stacking rule. */
const SUPPRESS_REACH = 6;
/** Two props stack when closer than this times the sum of their radii. */
const STACK_FACTOR = 0.7;
/** Radius (squares) of the ring sampled for edge thinning. */
const EDGE_RING = 0.75;
const RING: Vec2[] = Array.from({ length: 8 }, (_, k) => ({
  x: EDGE_RING * Math.cos((k * Math.PI) / 4),
  y: EDGE_RING * Math.sin((k * Math.PI) / 4),
}));

function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h;
}

/** Seeded hash of (seed, i, j, k) to a number in [0, 1). */
export function hash01(seed: number, i: number, j: number, k: number): number {
  let h = fmix32((seed >>> 0) ^ 0x9e3779b9);
  h = fmix32(h ^ Math.imul(i | 0, 0x27d4eb2f));
  h = fmix32(h ^ Math.imul(j | 0, 0x165667b1));
  h = fmix32(h ^ Math.imul(k | 0, 0x2545f491));
  return (h >>> 0) / 4294967296;
}

type Prop = { asset: AssetId; weight: number; size: number };

/**
 * The props an area shows. Pure and seeded: the same doc, area and library always give the
 * same result. Stacking ignores the mask and walls, so painting, cutting and walls only add or
 * remove props, never move them. Sorted by key.
 */
export function placeArea(doc: MapDoc, area: ScatterArea, lib: AssetLibrary): ScatterInstance[] {
  const props: Prop[] = [];
  let totalWeight = 0;
  for (const p of area.picks) {
    const meta = lib.get(p.asset);
    if (!meta) continue;
    const weight = p.more ? MORE_WEIGHT : 1;
    props.push({ asset: p.asset, weight, size: Math.max(meta.width, meta.height) / meta.pxPerSquare });
    totalWeight += weight;
  }
  if (!props.length) return [];
  const bounds = maskBounds(doc, area.mask);
  if (!bounds) return [];

  const S = CANDIDATE_SPACING;
  const ni = Math.floor(doc.width / S);
  const nj = Math.floor(doc.height / S);
  // Candidates that might be shown: the mask bounds grown by 1 square.
  const ei0 = Math.max(0, Math.floor((bounds.x / CELLS_PER_SQUARE - 1) / S));
  const ej0 = Math.max(0, Math.floor((bounds.y / CELLS_PER_SQUARE - 1) / S));
  const ei1 = Math.min(ni, Math.ceil(((bounds.x + bounds.w) / CELLS_PER_SQUARE + 1) / S));
  const ej1 = Math.min(nj, Math.ceil(((bounds.y + bounds.h) / CELLS_PER_SQUARE + 1) / S));
  if (ei1 <= ei0 || ej1 <= ej0) return [];
  // Plus the margin the stacking rule reads.
  const gi0 = Math.max(0, ei0 - SUPPRESS_REACH);
  const gj0 = Math.max(0, ej0 - SUPPRESS_REACH);
  const gi1 = Math.min(ni, ei1 + SUPPRESS_REACH);
  const gj1 = Math.min(nj, ej1 + SUPPRESS_REACH);
  const gw = gi1 - gi0;
  const gh = gj1 - gj0;
  const n = gw * gh;

  const { seed, density, sizeMin, sizeMax } = area;
  const rank = new Float64Array(n);
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const rad = new Float64Array(n);
  /** Index into props, or -1 when the candidate is not eligible. */
  const prop = new Int32Array(n).fill(-1);
  const scale = new Float64Array(n);

  for (let j = gj0; j < gj1; j++) {
    for (let i = gi0; i < gi1; i++) {
      const c = (j - gj0) * gw + (i - gi0);
      const r = hash01(seed, i, j, 0);
      rank[c] = r;
      if (!(r < density)) continue;
      px[c] = (i + 0.1 + 0.8 * hash01(seed, i, j, 1)) * S;
      py[c] = (j + 0.1 + 0.8 * hash01(seed, i, j, 2)) * S;
      let w = hash01(seed, i, j, 3) * totalWeight;
      let k = 0;
      while (k < props.length - 1 && w >= props[k].weight) w -= props[k++].weight;
      const sc = sizeMin + (sizeMax - sizeMin) * hash01(seed, i, j, 4);
      prop[c] = k;
      scale[c] = sc;
      rad[c] = (props[k].size * sc) / 2;
    }
  }

  const segs: WallSegment[] = [];
  for (const w of doc.walls) segs.push(...segmentsOf(w));

  const out: ScatterInstance[] = [];
  for (let j = ej0; j < ej1; j++) {
    for (let i = ei0; i < ei1; i++) {
      const c = (j - gj0) * gw + (i - gi0);
      if (prop[c] < 0) continue;
      const pos = { x: px[c], y: py[c] };
      if (!maskAt(doc, area.mask, pos)) continue;
      let inside = 0;
      for (const d of RING) if (maskAt(doc, area.mask, { x: pos.x + d.x, y: pos.y + d.y })) inside++;
      const r = rank[c];
      if (!(r < density * (0.5 + 0.5 * (inside / RING.length)))) continue;
      if (suppressed(i, j)) continue;
      const radius = rad[c];
      if (segs.some((s) => distToSegment(pos, s.a, s.b) < radius)) continue;
      out.push({
        key: `${i},${j}`,
        asset: props[prop[c]].asset,
        pos,
        rotation: 360 * hash01(seed, i, j, 5),
        scale: scale[c],
        flipX: hash01(seed, i, j, 6) < 0.5,
        radius,
      });
    }
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  /** True when an eligible neighbour with a lower rank sits too close. Ignores mask and walls. */
  function suppressed(i: number, j: number): boolean {
    const c = (j - gj0) * gw + (i - gi0);
    const r = rank[c], x = px[c], y = py[c], ra = rad[c];
    const j0 = Math.max(gj0, j - SUPPRESS_REACH), j1 = Math.min(gj1 - 1, j + SUPPRESS_REACH);
    const i0 = Math.max(gi0, i - SUPPRESS_REACH), i1 = Math.min(gi1 - 1, i + SUPPRESS_REACH);
    for (let nj2 = j0; nj2 <= j1; nj2++) {
      for (let ni2 = i0; ni2 <= i1; ni2++) {
        const o = (nj2 - gj0) * gw + (ni2 - gi0);
        if (o === c || prop[o] < 0) continue;
        const ro = rank[o];
        if (ro > r || (ro === r && !(`${ni2},${nj2}` < `${i},${j}`))) continue;
        const lim = STACK_FACTOR * (ra + rad[o]);
        const dx = px[o] - x, dy = py[o] - y;
        if (dx * dx + dy * dy < lim * lim) return true;
      }
    }
    return false;
  }
}
