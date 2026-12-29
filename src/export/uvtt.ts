import { objectOutlines } from '../model/buildingOutlines';
import { base64Bytes } from './base64';
import { caveSightLines } from './caveSight';
import { NO_PICTURE } from './sizing';
import { BESIDE, clearOf, doorsOf } from './wallCuts';
import { segmentsOf } from '../model/geometry';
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

const near = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y) <= BESIDE;

/** `own`: pieces of wall written as lines of their own, for the GM to pick in Roll20; every wall they lie on ends at them. */
export function buildUvtt(doc: MapDoc, imageBase64: string, ppg: number, own: [Vec2, Vec2][] = []): UvttFile {
  const lineOfSight: Vec2[][] = [];
  const portals: UvttPortal[] = [];
  const doors = doorsOf(doc), cuts = [...doors, ...own.map(([a, b]) => ({ a, b }))];

  for (const wall of doc.walls) {
    let run: Vec2[] | null = null;
    for (const seg of segmentsOf(wall)) {
      if (seg.kind === 'wall') {
        const left = clearOf(seg.a, seg.b, cuts);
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

  // A door in another wall in the same place stays one.
  for (const [a, b] of own) for (const [from, to] of clearOf(a, b, doors)) lineOfSight.push([pt(from), pt(to)]);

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

/** As text, for tools and tests; the app writes `uvttBytes`, as text has a longest length. */
export function serializeUvtt(f: UvttFile): string {
  return JSON.stringify(f);
}

/** The whole file with `image` as its picture, as `serializeUvtt` would write it; `f.image` isn't read. */
export function uvttBytes(f: UvttFile, image: Uint8Array): Uint8Array {
  if (!image.length) throw new Error(NO_PICTURE);
  const { image: _, ...rest } = f, text = new TextEncoder();
  // The picture is written last: everything up to its opening quote, the picture, and the end.
  const head = text.encode(JSON.stringify({ ...rest, image: '' }).slice(0, -2)), tail = text.encode('"}');
  let out: Uint8Array;
  try {
    out = base64Bytes(image, head.length, tail.length);
  } catch (e) {
    // More than the browser can hold in one piece.
    throw e instanceof RangeError ? new Error(NO_PICTURE) : e;
  }
  out.set(head);
  out.set(tail, out.length - tail.length);
  return out;
}
