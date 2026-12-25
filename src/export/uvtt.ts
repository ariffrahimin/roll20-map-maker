import { objectOutlines } from '../model/buildingOutlines';
import { base64Bytes } from './base64';
import { caveSightLines } from './caveSight';
import { NO_PICTURE } from './sizing';
import { segmentsOf, type WallSegment } from '../model/geometry';
import type { MapDoc, Vec2 } from '../model/types';

/** A door or window in Universal VTT form. Doors are closed, windows are open. */
export interface UvttPortal {
  position: Vec2;
  bounds: [Vec2, Vec2];
  /** Radians. */
  rotation: number;
  closed: boolean;
  freestanding: false;
}

export interface UvttLight {
  position: Vec2;
  /** Squares. */
  range: number;
  intensity: number;
  /** 'ff' + rrggbb (alpha first). */
  color: string;
  shadows: true;
}

/** Universal VTT file, as written by Dungeondraft-style exporters. All coordinates are in squares. */
export interface UvttFile {
  format: 0.3;
  resolution: { map_origin: Vec2; map_size: Vec2; pixels_per_grid: number };
  line_of_sight: Vec2[][];
  objects_line_of_sight: Vec2[][];
  portals: UvttPortal[];
  environment: { baked_lighting: false; ambient_light: 'ffffffff' };
  lights: UvttLight[];
  /** Base64 image data without a data: prefix. */
  image: string;
}

const pt = (p: Vec2): Vec2 => ({ x: p.x, y: p.y });

/** Squares a wall may lie beside a door and still count as under it. */
const BESIDE = 0.01;
/** Squares: shorter pieces of wall are left out, and a shorter overlap is two walls meeting end to end. */
const SHORTEST = 0.001;

/** A point on a wall, `t` squares from its start. */
interface Cut { t: number; p: Vec2 }

/** The stretch of wall a-b that lies under the door or window, or null. */
function under(a: Vec2, b: Vec2, door: WallSegment): [from: Cut, to: Cut] | null {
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

/**
 * What is left of wall a-b beside the doors and windows it runs under. Walls can lie on top of each other, as where
 * two rooms drawn by hand meet; the door is in only one of them, and the other would keep it shut in Roll20.
 */
function clearOf(a: Vec2, b: Vec2, doors: WallSegment[]): [Vec2, Vec2][] {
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

const near = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y) <= BESIDE;

export function buildUvtt(doc: MapDoc, imageBase64: string, ppg: number): UvttFile {
  const lineOfSight: Vec2[][] = [];
  const portals: UvttPortal[] = [];
  const doors = doc.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door' || s.kind === 'window');

  for (const wall of doc.walls) {
    let run: Vec2[] | null = null;
    for (const seg of segmentsOf(wall)) {
      if (seg.kind === 'wall') {
        const left = clearOf(seg.a, seg.b, doors);
        if (!left.length) run = null;
        for (const [from, to] of left) {
          if (!run || from !== seg.a) {
            run = [pt(from)];
            lineOfSight.push(run);
          }
          run.push(pt(to));
          if (to !== seg.b) run = null;
        }
        continue;
      }
      run = null;
      if (seg.kind === 'opening') continue;
      // Walls that lie on each other can each have the door: two in one place would both have to be opened.
      const closed = seg.kind === 'door';
      if (portals.some(({ closed: c, bounds: [p, q] }) => c === closed && ((near(p, seg.a) && near(q, seg.b)) || (near(p, seg.b) && near(q, seg.a))))) continue;
      portals.push({
        position: { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 },
        bounds: [pt(seg.a), pt(seg.b)],
        rotation: Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x),
        closed,
        freestanding: false,
      });
    }
  }

  return {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: doc.width, y: doc.height }, pixels_per_grid: ppg },
    // Placed buildings and cave edges block sight like walls.
    line_of_sight: [...lineOfSight, ...objectOutlines(doc), ...caveSightLines(doc)],
    objects_line_of_sight: [],
    portals,
    environment: { baked_lighting: false, ambient_light: 'ffffffff' },
    lights: doc.lights.map((l) => ({
      position: pt(l.pos),
      range: l.radius,
      intensity: l.intensity,
      color: 'ff' + l.color.slice(1).toLowerCase(),
      shadows: true,
    })),
    image: imageBase64,
  };
}

export function serializeUvtt(f: UvttFile): string {
  return JSON.stringify(f);
}

/** The whole file with `image` as its picture, as `serializeUvtt` would write it; `f.image` isn't read. */
export function uvttBytes(f: UvttFile, image: Uint8Array): Uint8Array {
  if (!image.length) throw new Error(NO_PICTURE);
  const { image: _, ...rest } = f, text = new TextEncoder();
  // The picture is written last: everything up to its opening quote, the picture, and the end.
  const head = text.encode(JSON.stringify({ ...rest, image: '' }).slice(0, -2)), tail = text.encode('"}');
  const out = base64Bytes(image, head.length, tail.length);
  out.set(head);
  out.set(tail, out.length - tail.length);
  return out;
}
