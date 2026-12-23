import { objectOutlines } from '../model/buildingOutlines';
import { caveSightLines } from './caveSight';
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

export function buildUvtt(doc: MapDoc, imageBase64: string, ppg: number): UvttFile {
  const lineOfSight: Vec2[][] = [];
  const portals: UvttPortal[] = [];

  for (const wall of doc.walls) {
    let run: Vec2[] | null = null;
    for (const seg of segmentsOf(wall)) {
      if (seg.kind === 'wall') {
        if (!run) {
          run = [pt(seg.a)];
          lineOfSight.push(run);
        }
        run.push(pt(seg.b));
        continue;
      }
      run = null;
      if (seg.kind === 'opening') continue;
      portals.push({
        position: { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 },
        bounds: [pt(seg.a), pt(seg.b)],
        rotation: Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x),
        closed: seg.kind === 'door',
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
