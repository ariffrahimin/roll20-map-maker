import { smoothPath } from '../model/pathGeometry';
import { PATH_LOOK, pathRagged, pathSoft } from '../model/pathStyles';
import type { MapPath, Vec2 } from '../model/types';

/** What the coverage shader needs about one path, in squares. */
export interface PathShape {
  halfWidth: number;
  /** How far the edge wanders in and out. */
  ragged: number;
  /** Width of the fade from ground to path, centred on the edge. */
  soft: number;
  /** Width of the bank band inside the edge (0 = no bank). */
  bank: number;
  /** How far from the centre line the ribbon reaches (with room for antialiasing). */
  reach: number;
  /** How far from the centre line anything can be visible at any zoom. */
  extent: number;
}

/** Room past the farthest edge for the ribbon, so its triangles never clip the fade. */
const MARGIN = 0.25;
/** A screen pixel at the smallest zoom (10% of 70 px per square), in squares: the widest the fade gets. */
const MAX_PIXEL = 1 / 7;

export function pathShape(p: Pick<MapPath, 'width' | 'edges' | 'bank'>): PathShape {
  const halfWidth = p.width / 2;
  const ragged = pathRagged(p);
  const soft = pathSoft(p);
  const bank = p.bank ? Math.min(PATH_LOOK.bankWidth, p.width * PATH_LOOK.bankFrac) : 0;
  const extent = halfWidth + ragged + Math.max(soft, MAX_PIXEL) / 2;
  return { halfWidth, ragged, soft, bank, reach: extent + MARGIN, extent };
}

/** The smooth centre line with points closer than this to the one before dropped (no zero-length directions). */
const MIN_STEP = 1e-6;

export function ribbonLine(points: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of smoothPath(points)) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const l = out[out.length - 1];
    if (!l || Math.hypot(p.x - l.x, p.y - l.y) > MIN_STEP) out.push(p);
  }
  return out;
}

export interface Ribbon {
  /** x, y per vertex, in squares. */
  positions: Float32Array;
  /** Per vertex, an offset whose length is the distance to the centre line (exact anywhere inside a triangle). */
  locals: Float32Array;
  /** halfWidth, ragged, soft, bank per vertex (the same for every vertex). */
  params: Float32Array;
  indices: Uint32Array;
}

/**
 * How far each segment's rectangle runs on past both ends, in squares. Pieces that only touched, one
 * with a corner in the middle of the other's edge, would let single pixels of the ground show through.
 */
const OVERLAP = 0.002;

/** Largest angle one kite of a round join or cap covers. */
const FAN_STEP = Math.PI / 4;

/**
 * Triangles that cover every spot within `reach` of the line exactly once or a little more, each
 * vertex carrying an offset whose interpolated length is that spot's distance to the line:
 * - a rectangle along each segment (offset = sideways distance, exact inside the segment's slab and
 *   at most OVERLAP short in the sliver past its ends);
 * - at each bend, a fan of kites on the outer side, around the bend point (offset = from that point);
 * - a half-disc fan at each end (a full disc for a single point).
 * Nothing is mitred, so sharp bends and repeated points can't make spikes, and the triangles stay
 * close to the line (overlaps are harmless: coverage combines by maximum).
 */
export function buildRibbon(line: Vec2[], s: PathShape): Ribbon {
  const pos: number[] = [];
  const loc: number[] = [];
  const idx: number[] = [];
  const R = s.reach;
  const vert = (x: number, y: number, lx: number, ly: number) => {
    pos.push(x, y);
    loc.push(lx, ly);
    return pos.length / 2 - 1;
  };
  /** Kites around c from unit direction u0, turning by `angle` (signed) at radius R. */
  const fan = (c: Vec2, u0: Vec2, angle: number) => {
    const n = Math.max(1, Math.ceil(Math.abs(angle) / FAN_STEP - 1e-9));
    const step = angle / n;
    // The kite's far corner: where the tangents at both ends of its arc meet.
    const far = R / Math.cos(step / 2);
    const a0 = Math.atan2(u0.y, u0.x);
    const centre = vert(c.x, c.y, 0, 0);
    let prev = vert(c.x + R * Math.cos(a0), c.y + R * Math.sin(a0), R * Math.cos(a0), R * Math.sin(a0));
    for (let k = 0; k < n; k++) {
      const am = a0 + step * (k + 0.5), a1 = a0 + step * (k + 1);
      const mid = vert(c.x + far * Math.cos(am), c.y + far * Math.sin(am), far * Math.cos(am), far * Math.sin(am));
      const next = vert(c.x + R * Math.cos(a1), c.y + R * Math.sin(a1), R * Math.cos(a1), R * Math.sin(a1));
      idx.push(centre, prev, mid, centre, mid, next);
      prev = next;
    }
  };
  const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x;

  if (line.length === 1) {
    fan(line[0], { x: 1, y: 0 }, 2 * Math.PI);
  } else if (line.length > 1) {
    const dirs: Vec2[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
      dirs.push(d);
      const nx = -d.y * R, ny = d.x * R;
      const ox = d.x * OVERLAP, oy = d.y * OVERLAP;
      const v0 = vert(a.x - ox + nx, a.y - oy + ny, 0, R);
      const v1 = vert(a.x - ox - nx, a.y - oy - ny, 0, -R);
      const v2 = vert(b.x + ox + nx, b.y + oy + ny, 0, R);
      const v3 = vert(b.x + ox - nx, b.y + oy - ny, 0, -R);
      idx.push(v0, v1, v2, v1, v3, v2);
    }
    // Round caps: half discs from one side, round the end, to the other.
    const d0 = dirs[0], dn = dirs[dirs.length - 1];
    const n0 = { x: -d0.y, y: d0.x }, nn = { x: -dn.y, y: dn.x };
    fan(line[0], n0, Math.PI * Math.sign(cross(n0, { x: -d0.x, y: -d0.y })));
    fan(line[line.length - 1], nn, Math.PI * Math.sign(cross(nn, dn)));
    // Round joins on the outer side of each bend.
    for (let i = 1; i + 1 < line.length; i++) {
      const d1 = dirs[i - 1], d2 = dirs[i];
      const turn = Math.atan2(cross(d1, d2), d1.x * d2.x + d1.y * d2.y);
      if (Math.abs(turn) < 1e-4) continue;
      // Turning towards +normal puts the outside on the -normal side, and the other way round.
      const side = turn > 0 ? -1 : 1;
      const o1 = { x: -d1.y * side, y: d1.x * side };
      // From the outer normal of the incoming segment, round the front, to the outer normal of the outgoing one.
      fan(line[i], o1, Math.abs(turn) * Math.sign(cross(o1, d1)));
    }
  }
  const nv = pos.length / 2;
  const params = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) params.set([s.halfWidth, s.ragged, s.soft, s.bank], i * 4);
  return { positions: new Float32Array(pos), locals: new Float32Array(loc), params, indices: new Uint32Array(idx) };
}

/** Bounds of the line grown by `by`, in squares. */
export function lineBounds(line: Vec2[], by: number): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of line) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0: x0 - by, y0: y0 - by, x1: x1 + by, y1: y1 + by };
}
