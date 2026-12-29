import { segmentsOf, type WallSegment } from '../model/geometry';
import type { MapDoc, Vec2 } from '../model/types';

/** Squares a wall may lie beside a door and still count as under it. */
export const BESIDE = 0.01;
/** Squares: shorter pieces of wall are left out, and a shorter overlap is two walls meeting end to end. */
const SHORTEST = 0.001;

type Line = Pick<WallSegment, 'a' | 'b'>;

/** A point on a wall, `t` squares from its start. */
interface Cut { t: number; p: Vec2 }

/** The stretch of wall a-b that lies under the door or window, or null. */
function under(a: Vec2, b: Vec2, door: Line): [from: Cut, to: Cut] | null {
  const along = (p: Vec2, q: Vec2, len: number, r: Vec2) => ((r.x - p.x) * (q.x - p.x) + (r.y - p.y) * (q.y - p.y)) / len;
  const beside = (p: Vec2, q: Vec2, len: number, r: Vec2) => Math.abs((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / len;
  const len = Math.hypot(b.x - a.x, b.y - a.y), doorLen = Math.hypot(door.b.x - door.a.x, door.b.y - door.a.y);
  if (len < SHORTEST || doorLen < SHORTEST) return null;
  // The shorter one against the longer one's line: a short line says little about where a long one runs.
  const off = len < doorLen ? [a, b].map((p) => beside(door.a, door.b, doorLen, p)) : [door.a, door.b].map((p) => beside(a, b, len, p));
  if (Math.max(...off) > BESIDE) return null;
  // The door's own ends, so that no gap is left between it and the rest of the wall.
  const ends = [door.a, door.b].map((p): Cut => {
    const t = along(a, b, len, p);
    return t <= 0 ? { t: 0, p: a } : t >= len ? { t: len, p: b } : { t, p };
  });
  const [from, to] = ends[0].t < ends[1].t ? ends : [ends[1], ends[0]];
  return to.t - from.t < SHORTEST ? null : [from, to];
}

/** The map's doors and windows. */
export function doorsOf(doc: MapDoc): WallSegment[] {
  return doc.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door' || s.kind === 'window');
}

/**
 * What is left of wall a-b beside the doors and windows it runs under. Walls can lie on top of each other, as where
 * two rooms drawn by hand meet; the door is in only one of them, and the other would keep it shut in Roll20.
 */
export function clearOf(a: Vec2, b: Vec2, doors: Line[]): [Vec2, Vec2][] {
  const cuts = doors.map((d) => under(a, b, d)).filter((c) => c !== null).sort((c, d) => c[0].t - d[0].t);
  if (!cuts.length) return [[a, b]];
  const end: Cut = { t: Math.hypot(b.x - a.x, b.y - a.y), p: b }, out: [Vec2, Vec2][] = [];
  let at: Cut = { t: 0, p: a };
  for (const [from, to] of [...cuts, [end, end]]) {
    if (from.t - at.t >= SHORTEST) out.push([at.p, from.p]);
    if (to.t > at.t) at = to;
  }
  return out;
}
