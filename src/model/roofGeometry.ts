import { ROOF_OVERHANG, type RoofGroup } from './roofs';
import type { Vec2 } from './types';

/** The way a roof slope falls: its eave's outward side. */
export type Down = 'n' | 'e' | 's' | 'w';

/** One straight run of a roof's outline (`a` before `b` along x or y), and the way its slope falls. */
export interface RoofEdge {
  a: Vec2;
  b: Vec2;
  down: Down;
}

export interface RoofTriangle {
  pts: [Vec2, Vec2, Vec2];
  /** Index of the edge whose slope it is part of. */
  edge: number;
}

const horizontal = (e: RoofEdge) => e.down === 'n' || e.down === 's';

/**
 * The outline of a group of squares (holes included) as maximal straight runs, ordered by
 * direction, line and start.
 */
export function roofEdges(squares: number[], width: number): RoofEdge[] {
  const set = new Set(squares);
  const has = (x: number, y: number) => x >= 0 && x < width && y >= 0 && set.has(y * width + x);
  // Unit edges keyed by direction and line, holding their starts.
  const runs = new Map<string, { down: Down; line: number; starts: number[] }>();
  const push = (down: Down, line: number, start: number) => {
    const k = `${down}:${line}`;
    const r = runs.get(k);
    if (r) r.starts.push(start); else runs.set(k, { down, line, starts: [start] });
  };
  for (const i of squares) {
    const x = i % width, y = (i - x) / width;
    if (!has(x, y - 1)) push('n', y, x);
    if (!has(x, y + 1)) push('s', y + 1, x);
    if (!has(x - 1, y)) push('w', x, y);
    if (!has(x + 1, y)) push('e', x + 1, y);
  }
  const order: Down[] = ['n', 's', 'w', 'e'];
  const out: RoofEdge[] = [];
  for (const r of [...runs.values()].sort((p, q) => order.indexOf(p.down) - order.indexOf(q.down) || p.line - q.line)) {
    const starts = r.starts.sort((p, q) => p - q);
    let s0 = starts[0], end = s0 + 1;
    const flush = () => {
      out.push(r.down === 'n' || r.down === 's'
        ? { a: { x: s0, y: r.line }, b: { x: end, y: r.line }, down: r.down }
        : { a: { x: r.line, y: s0 }, b: { x: r.line, y: end }, down: r.down });
    };
    for (let k = 1; k < starts.length; k++) {
      if (starts[k] === end) { end++; continue; }
      flush();
      s0 = starts[k];
      end = s0 + 1;
    }
    flush();
  }
  return out;
}

const NORMAL: Record<Down, Vec2> = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 }, e: { x: 1, y: 0 } };

/** The outline `edges` moved `by` squares outwards, its corners still meeting: each run from `p` to `q`, along `dir`, with `n` the way out. */
export function roofEaves(edges: RoofEdge[], by: number): { p: Vec2; q: Vec2; dir: Vec2; n: Vec2 }[] {
  const at = new Map<string, number[]>();
  const k = (p: Vec2) => `${p.x},${p.y}`;
  edges.forEach((e, i) => { for (const p of [e.a, e.b]) at.set(k(p), [...(at.get(k(p)) ?? []), i]); });
  /** The normal of the eave meeting edge `i` at `p`, preferring an outside corner where several meet. */
  const neighbour = (i: number, p: Vec2, out: Vec2): Vec2 => {
    const normals = (at.get(k(p)) ?? []).filter((j) => j !== i).map((j) => NORMAL[edges[j].down]);
    return normals.find((n) => n.x === out.x && n.y === out.y) ?? normals.find((n) => n.x === -out.x && n.y === -out.y) ?? out;
  };
  return edges.map((e, i) => {
    const n = NORMAL[e.down], len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    const dir = { x: (e.b.x - e.a.x) / len, y: (e.b.y - e.a.y) / len };
    const na = neighbour(i, e.a, { x: -dir.x, y: -dir.y }), nb = neighbour(i, e.b, dir);
    return { p: { x: e.a.x + (n.x + na.x) * by, y: e.a.y + (n.y + na.y) * by }, q: { x: e.b.x + (n.x + nb.x) * by, y: e.b.y + (n.y + nb.y) * by }, dir, n };
  });
}

/** Chessboard distance from `p` to the edge segment, and the distance to the edge's own line. */
function dist(e: RoofEdge, p: Vec2): { d: number; perp: number } {
  if (horizontal(e)) {
    const out = Math.max(e.a.x - p.x, 0, p.x - e.b.x);
    const perp = Math.abs(p.y - e.a.y);
    return { d: Math.max(out, perp), perp };
  }
  const out = Math.max(e.a.y - p.y, 0, p.y - e.b.y);
  const perp = Math.abs(p.x - e.a.x);
  return { d: Math.max(out, perp), perp };
}

const EPS = 1e-9;

/** The roof's height at `p`: the smallest chessboard distance to its outline. */
export function roofHeight(edges: RoofEdge[], p: Vec2): number {
  let h = Infinity;
  for (const e of edges) h = Math.min(h, dist(e, p).d);
  return h;
}

/**
 * The slope `p` lies on: the lowest-index edge at the roof's height whose own plane is at that
 * height too (at a reflex corner two edges are equally near; only one plane is that high, which
 * makes the valley). -1 only for an empty outline.
 */
export function facetAt(edges: RoofEdge[], p: Vec2): number {
  return facetAndHeight(edges, p).edge;
}

function facetAndHeight(edges: RoofEdge[], p: Vec2): { edge: number; h: number } {
  const ds = edges.map((e) => dist(e, p));
  let h = Infinity;
  for (const x of ds) h = Math.min(h, x.d);
  for (let i = 0; i < ds.length; i++) if (ds[i].d <= h + EPS && Math.abs(ds[i].perp - h) <= EPS) return { edge: i, h };
  return { edge: -1, h };
}

const Q = 0.25;

/**
 * A group's roof as triangles over its squares plus the overhang, each on one slope, and the
 * ridges, hips and valleys between slopes. Every slope boundary runs along the sides or diagonals
 * of a 0.25-square cell, so labelling each cell's four triangles by their centroids is exact. Runs
 * of cells along a row that lie wholly on one slope are merged into rectangles.
 */
export function roofTriangles(group: RoofGroup, width: number): { edges: RoofEdge[]; triangles: RoofTriangle[]; lines: [Vec2, Vec2][] } {
  const edges = roofEdges(group.squares, width);
  const set = new Set(group.squares);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of group.squares) {
    const x = i % width, y = (i - x) / width;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  const ox = x0 - ROOF_OVERHANG, oy = y0 - ROOF_OVERHANG;
  const cols = Math.round((x1 - x0 + 2 * ROOF_OVERHANG) / Q), rows = Math.round((y1 - y0 + 2 * ROOF_OVERHANG) / Q);
  // Labels per cell: top, right, bottom, left triangle; -1 = not roof.
  const label = new Int32Array(cols * rows * 4).fill(-1);
  const triangles: RoofTriangle[] = [];
  const inside = (p: Vec2) => set.has(Math.floor(p.y) * width + Math.floor(p.x)) && p.x >= 0 && p.x < width;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = ox + c * Q, y = oy + r * Q;
      const tl = { x, y }, tr = { x: x + Q, y }, br = { x: x + Q, y: y + Q }, bl = { x, y: y + Q }, m = { x: x + Q / 2, y: y + Q / 2 };
      const tris: [Vec2, Vec2, Vec2][] = [[tl, tr, m], [tr, br, m], [br, bl, m], [bl, tl, m]];
      tris.forEach((pts, k) => {
        const cen = { x: (pts[0].x + pts[1].x + pts[2].x) / 3, y: (pts[0].y + pts[1].y + pts[2].y) / 3 };
        const { edge, h } = facetAndHeight(edges, cen);
        if (edge < 0 || (!inside(cen) && h > ROOF_OVERHANG)) return;
        label[(r * cols + c) * 4 + k] = edge;
      });
    }
  }

  // Triangles: a run of cells along a row whose four triangles share one slope is one rectangle
  // (two triangles); any other cell gives its labelled triangles.
  const whole = (r: number, c: number) => {
    const i = (r * cols + c) * 4, e = label[i];
    return e >= 0 && label[i + 1] === e && label[i + 2] === e && label[i + 3] === e ? e : -1;
  };
  for (let r = 0; r < rows; r++) {
    const y = oy + r * Q;
    for (let c = 0; c < cols;) {
      const e = whole(r, c);
      if (e >= 0) {
        let end = c + 1;
        while (end < cols && whole(r, end) === e) end++;
        const xa = ox + c * Q, xb = ox + end * Q;
        const tl = { x: xa, y }, tr = { x: xb, y }, br = { x: xb, y: y + Q }, bl = { x: xa, y: y + Q };
        triangles.push({ pts: [tl, tr, br], edge: e }, { pts: [tl, br, bl], edge: e });
        c = end;
        continue;
      }
      const x = ox + c * Q;
      const tl = { x, y }, tr = { x: x + Q, y }, br = { x: x + Q, y: y + Q }, bl = { x, y: y + Q }, m = { x: x + Q / 2, y: y + Q / 2 };
      const tris: [Vec2, Vec2, Vec2][] = [[tl, tr, m], [tr, br, m], [br, bl, m], [bl, tl, m]];
      tris.forEach((pts, k) => {
        const edge = label[(r * cols + c) * 4 + k];
        if (edge >= 0) triangles.push({ pts, edge });
      });
      c++;
    }
  }

  // Sides between triangles on different slopes, as unit pieces, then merged along their lines.
  const pieces: [Vec2, Vec2][] = [];
  const at = (r: number, c: number, k: number) => (r < 0 || c < 0 || r >= rows || c >= cols ? -1 : label[(r * cols + c) * 4 + k]);
  const differ = (p: number, q: number) => p >= 0 && q >= 0 && p !== q;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = ox + c * Q, y = oy + r * Q, m = { x: x + Q / 2, y: y + Q / 2 };
      const [t, rt, b, l] = [0, 1, 2, 3].map((k) => at(r, c, k));
      // Half-diagonals inside the cell: top|right share the corner (x+Q, y), and so on round.
      if (differ(t, rt)) pieces.push([m, { x: x + Q, y }]);
      if (differ(rt, b)) pieces.push([m, { x: x + Q, y: y + Q }]);
      if (differ(b, l)) pieces.push([m, { x, y: y + Q }]);
      if (differ(l, t)) pieces.push([m, { x, y }]);
      // Cell sides shared with the cells to the right and below.
      if (differ(rt, at(r, c + 1, 3))) pieces.push([{ x: x + Q, y }, { x: x + Q, y: y + Q }]);
      if (differ(b, at(r + 1, c, 0))) pieces.push([{ x, y: y + Q }, { x: x + Q, y: y + Q }]);
    }
  }
  return { edges, triangles, lines: mergeCollinear(pieces) };
}

/** Joins pieces that continue one another along the same straight line. */
function mergeCollinear(pieces: [Vec2, Vec2][]): [Vec2, Vec2][] {
  const groups = new Map<string, { s: number; e: number; dir: Vec2; origin: Vec2 }[]>();
  for (const [p, q] of pieces) {
    let a = p, b = q;
    if (b.x < a.x || (b.x === a.x && b.y < a.y)) [a, b] = [b, a];
    const dx = b.x - a.x, dy = b.y - a.y;
    // Line key: direction and the constant that names the line; parameter along it is x (or y when vertical).
    let k: string, s: number, e: number;
    if (dx === 0) { k = `v:${a.x}`; s = a.y; e = b.y; }
    else if (dy === 0) { k = `h:${a.y}`; s = a.x; e = b.x; }
    else if (dy > 0) { k = `d:${round(a.y - a.x)}`; s = a.x; e = b.x; }
    else { k = `u:${round(a.y + a.x)}`; s = a.x; e = b.x; }
    const list = groups.get(k) ?? [];
    list.push({ s, e, dir: { x: dx, y: dy }, origin: a });
    groups.set(k, list);
  }
  const out: [Vec2, Vec2][] = [];
  for (const [k, list] of groups) {
    list.sort((p, q) => p.s - q.s);
    const kind = k[0], c = Number(k.slice(2));
    const point = (t: number): Vec2 => (kind === 'v' ? { x: c, y: t } : kind === 'h' ? { x: t, y: c } : kind === 'd' ? { x: t, y: t + c } : { x: t, y: c - t });
    let s = list[0].s, e = list[0].e;
    for (let i = 1; i < list.length; i++) {
      if (Math.abs(list[i].s - e) < 1e-9) { e = Math.max(e, list[i].e); continue; }
      out.push([point(s), point(e)]);
      s = list[i].s;
      e = list[i].e;
    }
    out.push([point(s), point(e)]);
  }
  return out;
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;
