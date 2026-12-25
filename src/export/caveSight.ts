import { caveShape, distanceAt, type CaveShape } from '../model/caveShape';
import { distToSegment, segmentsOf } from '../model/geometry';
import type { MapDoc, Vec2 } from '../model/types';
import { clearOf, doorsOf } from './wallCuts';

/** Squares the simplified lines may stray from the edge; with drawing's own error this keeps them within 0.1. */
const TOLERANCE = 0.06;
/** Squares a line runs on past the wall it ends at, so the two overlap. */
const OVERLAP = 0.05;
/** Squares: about how wide the stone lip around a cave is drawn. */
const LIP = 0.5;
const EPS = 1e-6;

type Span = [number, number];

const round = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function isRoom(doc: MapDoc, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < doc.width && y < doc.height && !!doc.rooms?.ids[y * doc.width + x];
}

/** Ramer-Douglas-Peucker: the fewest of the points that keep the line within `tolerance`; both ends stay. */
function simplify(pts: Vec2[], tolerance: number): Vec2[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo: Span[] = [[0, pts.length - 1]];
  for (let s = todo.pop(); s; s = todo.pop()) {
    let far = -1, most = tolerance;
    for (let i = s[0] + 1; i < s[1]; i++) {
      const d = distToSegment(pts[i], pts[s[0]], pts[s[1]]);
      if (d > most) { most = d; far = i; }
    }
    if (far < 0) continue;
    keep[far] = 1;
    todo.push([s[0], far], [far, s[1]]);
  }
  return pts.filter((_, i) => keep[i]);
}

/** The loop's points, with one added wherever it crosses a grid line. */
function cutAtGrid(loop: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length], ts: number[] = [];
    for (const axis of ['x', 'y'] as const) {
      const lo = Math.min(a[axis], b[axis]), hi = Math.max(a[axis], b[axis]);
      for (let k = Math.floor(lo) + 1; k < hi; k++) ts.push((k - a[axis]) / (b[axis] - a[axis]));
    }
    out.push(a, ...ts.sort((p, q) => p - q).map((t) => {
      const p = lerp(a, b, t);
      // Exactly on the grid line it crosses.
      for (const axis of ['x', 'y'] as const) if (Math.abs(p[axis] - Math.round(p[axis])) < 1e-9) p[axis] = Math.round(p[axis]);
      return p;
    }));
  });
  return out;
}

/** The parts of the edges outside rooms and on the map: whole loops, first point repeated, or runs cut off at both ends. */
function visibleRuns(doc: MapDoc, shape: CaveShape): Vec2[][] {
  const out: Vec2[][] = [];
  for (const loop of shape.edges) {
    const pts = cutAtGrid(loop), n = pts.length;
    const shown = pts.map((a, i) => {
      const m = lerp(a, pts[(i + 1) % n], 0.5);
      return m.x > 0 && m.y > 0 && m.x < doc.width && m.y < doc.height && !isRoom(doc, Math.floor(m.x), Math.floor(m.y));
    });
    if (shown.every(Boolean)) { out.push([...pts, pts[0]]); continue; }
    // Start each run where a shown piece follows a cut-off one.
    for (let i = 0; i < n; i++) {
      if (!shown[i] || shown[(i + n - 1) % n]) continue;
      const run = [pts[i]];
      for (let j = i; shown[j % n]; j++) run.push(pts[(j + 1) % n]);
      out.push(run);
    }
  }
  return out;
}

const overlap = (a: Span, b: Span): Span | null => {
  const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
  return hi - lo > EPS ? [lo, hi] : null;
};

/** Spans sorted, with those that touch joined. */
function joined(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + EPS) last[1] = Math.max(last[1], s[1]);
    else out.push([...s]);
  }
  return out;
}

/** `whole` without `parts` (joined spans). */
function without(whole: Span, parts: Span[]): Span[] {
  const out: Span[] = [];
  let at = whole[0];
  for (const [lo, hi] of parts) {
    if (lo > at + EPS) out.push([at, Math.min(lo, whole[1])]);
    at = Math.max(at, hi);
  }
  if (at < whole[1] - EPS) out.push([at, whole[1]]);
  return out.filter(([lo, hi]) => hi - lo > EPS);
}

/**
 * Lines along the sides of rooms where a door, window or opening faces rock. With rock around caves only, that
 * is where the stone lip is drawn in front of it, on to the opening's end; an opening further from any cave
 * leads to open ground. With rock filling the map it is anywhere outside the cave, also where the wall is gone.
 * A second wall over a door closes nothing: the file has it cut there.
 */
function closedGaps(doc: MapDoc, shape: CaveShape | null, ends: Vec2[]): Vec2[][] {
  const out: Vec2[][] = [];
  const fill = !!doc.cave?.fill;
  const doors = doorsOf(doc);
  // Each wall with the parts of it that the file keeps; a door, window or opening is one part.
  const segs = doc.walls.flatMap(segmentsOf).map((g) => ({ ...g, parts: g.kind === 'wall' ? clearOf(g.a, g.b, doors) : [[g.a, g.b]] }));
  for (const along of ['x', 'y'] as const) {
    const across = along === 'x' ? 'y' : 'x';
    const length = along === 'x' ? doc.width : doc.height, lines = along === 'x' ? doc.height : doc.width;
    /** 1 when the room is on the far side of line `k` at `t`, -1 on the near side, 0 when both sides are alike. */
    const side = (k: number, t: number) => {
      const far = along === 'x' ? isRoom(doc, t, k) : isRoom(doc, k, t), near = along === 'x' ? isRoom(doc, t, k - 1) : isRoom(doc, k - 1, t);
      return far === near ? 0 : far ? 1 : -1;
    };
    for (let k = 1; k < lines; k++) {
      for (let t0 = 0; t0 < length; t0++) {
        const s = side(k, t0);
        if (!s) continue;
        let t1 = t0 + 1;
        while (t1 < length && side(k, t1) === s) t1++;
        const run: Span = [t0, t1];
        t0 = t1 - 1;
        const cuts = ends.filter((p) => p[across] === k && p[along] > run[0] - EPS && p[along] < run[1] + EPS).map((p) => p[along]).sort((a, b) => a - b);
        const on = (wall: boolean) => joined(segs.filter((g) => (g.kind === 'wall') === wall && Math.abs(g.a[across] - k) < EPS && Math.abs(g.b[across] - k) < EPS)
          .flatMap((g) => g.parts.map(([a, b]): Span => [Math.min(a[along], b[along]), Math.max(a[along], b[along])])));
        const gaps = fill ? without(run, on(true)) : on(false);
        if (!gaps.length) continue;
        const stops = [run[0], ...cuts, run[1]];
        for (let i = 0; i < stops.length - 1; i++) {
          const outside = (t: number) => (shape ? distanceAt(shape, along === 'x' ? { x: t, y: k - s * OVERLAP } : { x: k - s * OVERLAP, y: t }) : -1);
          if (outside((stops[i] + stops[i + 1]) / 2) >= 0) continue;
          for (const gap of gaps) {
            const part = overlap(gap, [stops[i], stops[i + 1]]);
            if (!part) continue;
            const lip = () => {
              for (let t = part[0]; t < part[1]; t += 0.1) if (outside(t) > -LIP) return true;
              return outside(part[1]) > -LIP;
            };
            if (!fill && !lip()) continue;
            out.push(part.map((v) => (along === 'x' ? { x: v, y: k } : { x: k, y: v })));
          }
        }
      }
    }
  }
  return out;
}

/** The cave's edge as sight-blocking lines, in squares. Rooms block sight with their own walls. */
export function caveSightLines(doc: MapDoc): Vec2[][] {
  if (!doc.cave) return [];
  const shape = caveShape(doc);
  const runs = shape ? visibleRuns(doc, shape) : [];
  const onBorder = (p: Vec2) => p.x === 0 || p.y === 0 || p.x === doc.width || p.y === doc.height;
  const cutOff = (r: Vec2[]) => r[0] !== r[r.length - 1];
  const ends = runs.filter(cutOff).flatMap((r) => [r[0], r[r.length - 1]]).filter((p) => !onBorder(p));
  const lines = runs.map((r) => {
    const pts = simplify(r, TOLERANCE);
    if (!cutOff(r)) return pts;
    const past = (from: Vec2, p: Vec2) => {
      const len = Math.hypot(p.x - from.x, p.y - from.y);
      return onBorder(p) || len < EPS ? p : lerp(from, p, 1 + OVERLAP / len);
    };
    return [past(pts[1], pts[0]), ...pts.slice(1, -1), past(pts[pts.length - 2], pts[pts.length - 1])];
  });
  return [...lines, ...closedGaps(doc, shape, ends)].map((l) => l.map((p) => ({ x: round(p.x), y: round(p.y) })));
}
