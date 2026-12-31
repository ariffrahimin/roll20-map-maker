import type { AssetLibrary } from '../assets/library';
import { distToSegment, segmentsOf, type WallSegment } from './geometry';
import { originOf } from './origin';
import { pathIndexFor } from './pathGeometry';
import { isEmpty, maskAt } from './scatterMask';
import { MORE_WEIGHT } from './scatterPresets';
import type { AssetId, MapDoc, ScatterArea, Vec2 } from './types';

/** One prop worked out from a scatter area. */
export type ScatterInstance = {
  /** `"i,j"` of the candidate spot it came from, counted from the map's first corner (see MapDoc.origin) and the area's `at`. */
  key: string;
  asset: AssetId;
  pos: Vec2;
  rotation: number;
  scale: number;
  flipX: boolean;
  /** Half size in squares: max(w, h) * scale / 2. */
  radius: number;
};

/**
 * Draw order of a prop by its candidate key `"i,j"`: rows top to bottom, then columns left to
 * right, so a lower prop overlaps the one above it. Higher draws on top; it is negative above and left of
 * where the spots are counted from.
 */
export function drawZ(key: string): number {
  const comma = key.indexOf(',');
  return Number(key.slice(comma + 1)) * 65536 + Number(key.slice(0, comma));
}

/** Squares between candidate spots. */
export const CANDIDATE_SPACING = 0.5;

/** Two props stack when closer than this times the sum of their radii. */
const STACK_FACTOR = 0.7;
/** Radius (squares) of the ring sampled for edge thinning. */
const EDGE_RING = 1;
const RING: Vec2[] = Array.from({ length: 8 }, (_, k) => ({
  x: EDGE_RING * Math.cos((k * Math.PI) / 4),
  y: EDGE_RING * Math.sin((k * Math.PI) / 4),
}));
/** Stacking passes kept, most recently used last. */
const CACHE_SIZE = 6;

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
 * Every candidate spot of a whole map (position, size, prop, indexed j * ni + i) and which of
 * them survive stacking. Depends only on seed, props, size range, map size and where the spots are counted from.
 */
type Field = {
  /** Candidates per row. */
  ni: number;
  /** The candidate column and row that start where the spots are counted from: hashes and keys count from there. */
  i0: number;
  j0: number;
  /** Survivor candidate indices (j * ni + i), ascending. */
  survivors: Int32Array;
  px: Float64Array;
  py: Float64Array;
  rad: Float64Array;
  scale: Float64Array;
  prop: Int32Array;
};

/**
 * What a caller keeps between placements of one area: the field it was last placed with. With
 * it, re-placing the area (after a wall edit, say) never waits on the small shared cache, however
 * many areas there are. Opaque to callers; areas that share a field share one object.
 */
export type FieldHold = { key?: string; field?: Field };

const cache = new Map<string, Field>();
let builds = 0;

/** How many stacking fields have been built so far (for tests). */
export function fieldBuilds(): number {
  return builds;
}

/**
 * The props an area shows. Pure and seeded: the same doc, area and library always give the
 * same result. Stacking ignores the mask, density and walls, so painting, cutting, density and
 * walls only add or remove props, never move them. Sorted by key.
 *
 * One exception: an area that would show nothing before walls (a tiny patch) shows its single
 * best-placed prop, the candidate spot in the mask with the lowest density hash. That prop may
 * change as the tiny area is grown, cut or its density changed; walls and paths only hide it.
 * A prop whose centre is on a path is hidden, the same way.
 */
export function placeArea(doc: MapDoc, area: ScatterArea, lib: AssetLibrary, hold?: FieldHold): ScatterInstance[] {
  const shown = placeAreaUnpathed(doc, area, lib, hold);
  if (!doc.paths?.length) return shown;
  const paths = pathIndexFor(doc);
  return shown.filter((i) => !paths.onPath(i.pos));
}

/**
 * The props an area shows with no paths on the map (walls and the lone fallback prop included),
 * sorted by key. Paths only hide some of these: `placeArea` is this minus the props whose centre
 * is on a path, so a path edit can re-check just the props near the path.
 */
export function placeAreaUnpathed(doc: MapDoc, area: ScatterArea, lib: AssetLibrary, hold?: FieldHold): ScatterInstance[] {
  const props: Prop[] = [];
  for (const p of area.picks) {
    const meta = lib.get(p.asset);
    if (!meta) continue;
    props.push({ asset: p.asset, weight: p.more ? MORE_WEIGHT : 1, size: Math.max(meta.width, meta.height) / meta.pxPerSquare });
  }
  if (!props.length || isEmpty(area.mask)) return [];

  const corner = originOf(doc), from = { x: corner.x + (area.at?.x ?? 0), y: corner.y + (area.at?.y ?? 0) };
  const f = field(doc.width, doc.height, from, area.seed, area.sizeMin, area.sizeMax, props, hold);
  const segs: WallSegment[] = [];
  for (const w of doc.walls) segs.push(...segmentsOf(w));

  const { seed, density } = area;
  /** A candidate's column and row, counted from `from`. */
  const spot = (c: number): [number, number] => {
    const i = c % f.ni;
    return [i - f.i0, (c - i) / f.ni - f.j0];
  };
  const instance = (c: number): ScatterInstance => {
    const [i, j] = spot(c);
    return {
      key: `${i},${j}`,
      asset: props[f.prop[c]].asset,
      pos: { x: f.px[c], y: f.py[c] },
      rotation: 360 * hash01(seed, i, j, 5),
      scale: f.scale[c],
      flipX: hash01(seed, i, j, 6) < 0.5,
      radius: f.rad[c],
    };
  };
  const blocked = (c: number) => segs.some((s) => distToSegment({ x: f.px[c], y: f.py[c] }, s.a, s.b) < f.rad[c]);
  const out: ScatterInstance[] = [];
  /** Props that would show if there were no walls. */
  let wouldShow = 0;
  for (const c of f.survivors) {
    const pos = { x: f.px[c], y: f.py[c] };
    if (!maskAt(doc, area.mask, pos)) continue;
    if (!(hash01(seed, ...spot(c), 7) < density * (0.2 + 0.8 * edgeFactor(doc, area.mask, pos)))) continue;
    wouldShow++;
    if (blocked(c)) continue;
    out.push(instance(c));
  }
  if (!wouldShow) {
    // An area that would show nothing, walls aside, shows one prop: the candidate spot in the mask
    // with the lowest density hash. Any candidate, not only stacking survivors: a lone prop has
    // nothing to stack against, and a tiny patch may hold no survivor at all. It is chosen without
    // walls or paths, so they only hide it and never move it.
    let best = -1;
    let bestHash = Infinity;
    for (let c = 0; c < f.px.length; c++) {
      if (!maskAt(doc, area.mask, { x: f.px[c], y: f.py[c] })) continue;
      const h = hash01(seed, ...spot(c), 7);
      if (h < bestHash) {
        best = c;
        bestHash = h;
      }
    }
    if (best >= 0 && !blocked(best)) out.push(instance(best));
  }
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Share of the ring around `pos` that lies inside the mask: 1 deep inside, lower near an edge. */
function edgeFactor(doc: MapDoc, mask: Uint8Array, pos: Vec2): number {
  let inside = 0;
  for (const d of RING) if (maskAt(doc, mask, { x: pos.x + d.x, y: pos.y + d.y })) inside++;
  return inside / RING.length;
}

function field(width: number, height: number, origin: Vec2, seed: number, sizeMin: number, sizeMax: number, props: Prop[], hold?: FieldHold): Field {
  const key = [width, height, origin.x, origin.y, seed, sizeMin, sizeMax, ...props.map((p) => `${p.asset}*${p.weight}@${p.size}`)].join('|');
  if (hold?.field && hold.key === key) return hold.field;
  let f = cache.get(key);
  if (f) {
    cache.delete(key);
    cache.set(key, f);
  } else {
    builds++;
    f = stack(width, height, origin, seed, sizeMin, sizeMax, props);
    cache.set(key, f);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  }
  if (hold) {
    hold.key = key;
    hold.field = f;
  }
  return f;
}

/**
 * Greedy stacking over every candidate of the map, in rank order (ties by key): a candidate
 * survives unless an earlier survivor lies closer than STACK_FACTOR * (ra + rb). Positions are measured from
 * `origin` until the end, so moving it can't change which props stack. It lies on a multiple of CANDIDATE_SPACING.
 */
function stack(width: number, height: number, origin: Vec2, seed: number, sizeMin: number, sizeMax: number, props: Prop[]): Field {
  const S = CANDIDATE_SPACING;
  const ni = Math.floor(width / S);
  const nj = Math.floor(height / S);
  const i0 = origin.x / S, j0 = origin.y / S;
  const n = ni * nj;
  const totalWeight = props.reduce((t, p) => t + p.weight, 0);
  const maxRadius = (Math.max(...props.map((p) => p.size)) * Math.max(sizeMin, sizeMax)) / 2;

  const rank = new Float64Array(n);
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const rad = new Float64Array(n);
  const scale = new Float64Array(n);
  const prop = new Int32Array(n);
  for (let c = 0, j = -j0; j < nj - j0; j++) {
    for (let i = -i0; i < ni - i0; i++, c++) {
      rank[c] = hash01(seed, i, j, 0);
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

  const order = new Int32Array(n);
  for (let c = 0; c < n; c++) order[c] = c;
  const keyOf = (c: number) => `${(c % ni) - i0},${Math.floor(c / ni) - j0}`;
  order.sort((a, b) => rank[a] - rank[b] || (keyOf(a) < keyOf(b) ? -1 : 1));

  // Each candidate owns one grid cell, so the candidate grid doubles as the spatial grid.
  const accepted = new Uint8Array(n);
  const survivors: number[] = [];
  for (const c of order) {
    const i = c % ni;
    const j = (c - i) / ni;
    const x = px[c], y = py[c], ra = rad[c];
    // Any blocker lies within STACK_FACTOR * (ra + maxRadius); +1 cell for in-cell jitter.
    const reach = Math.ceil((STACK_FACTOR * (ra + maxRadius)) / S) + 1;
    let ok = true;
    for (let bj = Math.max(0, j - reach), j1 = Math.min(nj - 1, j + reach); ok && bj <= j1; bj++) {
      for (let bi = Math.max(0, i - reach), i1 = Math.min(ni - 1, i + reach); bi <= i1; bi++) {
        const o = bj * ni + bi;
        if (!accepted[o]) continue;
        const lim = STACK_FACTOR * (ra + rad[o]);
        const dx = px[o] - x, dy = py[o] - y;
        if (dx * dx + dy * dy < lim * lim) {
          ok = false;
          break;
        }
      }
    }
    if (ok) {
      accepted[c] = 1;
      survivors.push(c);
    }
  }
  survivors.sort((a, b) => a - b);
  for (let c = 0; c < n; c++) {
    px[c] += origin.x;
    py[c] += origin.y;
  }
  return { ni, i0, j0, survivors: Int32Array.from(survivors), px, py, rad, scale, prop };
}
