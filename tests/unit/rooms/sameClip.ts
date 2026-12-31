import { expect } from 'vitest';
import { areaBox } from '../../../src/model/areas';
import type { Clip } from '../../../src/model/clipboard';
import { squaresAround } from '../../../src/model/placement';
import { unitEdges } from '../../../src/model/roomWalls';
import type { Vec2 } from '../../../src/model/types';
import { lookOf } from '../../../src/model/wallLook';

/** What a clip holds, as seen from its top-left square: ids, layers and the order of walls don't matter, the order of objects does. */
export function shape(clip: Clip): unknown {
  const r = clip.rooms;
  const from = r ? { x: r.x, y: r.y } : squaresAround([...clip.objects.map((o) => o.pos), ...clip.lights.map((l) => l.pos), ...[...clip.names, ...clip.notes].map((t) => t.pos), ...clip.walls.flatMap((w) => w.points), ...clip.paths.flatMap((p) => p.points), ...clip.areas.map(areaBox).flatMap((b) => [b, { x: b.x + b.w, y: b.y + b.h }])]);
  const round = (n: number) => Math.round(n * 1e6) / 1e6 + 0, at = (p: Vec2) => [round(p.x - from.x), round(p.y - from.y)];
  const edge = (e: { dir: string; x: number; y: number; kind: string; look: object }) => `${e.dir}${e.x - from.x},${e.y - from.y} ${e.kind} ${JSON.stringify(e.look)}`;
  const code = (a: Uint8Array | Uint8ClampedArray) => {
    let h = 7;
    for (let i = 0; i < a.length; i++) h = (h * 31 + a[i] * ((i % 97) + 1)) % 1e9;
    return h;
  };
  return {
    objects: [...clip.objects].sort((a, b) => a.z - b.z).map((o) => [o.asset, ...at(o.pos), round(o.rotation), o.scale, o.flipX, o.variant]),
    lights: clip.lights.map(({ id: _id, pos, ...l }) => [at(pos), l]),
    names: clip.names.map(({ id: _id, pos, ...n }) => [at(pos), n]),
    // They are numbered anew.
    notes: [...clip.notes].sort((a, b) => a.number - b.number).map(({ id: _id, pos, number: _number, ...n }) => [at(pos), n]),
    paths: clip.paths.map(({ id: _id, layer: _layer, points, ...p }) => [points.map(at), p]),
    // Where their trees are counted from, and the id their drawings go by, tell that they are the same trees.
    areas: clip.areas.map((a) => {
      const { id, look, layer: _layer, box: _box, cells, at: from, ...rest } = a, b = areaBox(a);
      return [at(b), b.w, b.h, code(cells), at(from), look ?? id, rest];
    }),
    // Edge by edge: walls that touch may have been joined.
    walls: clip.walls.flatMap((w) => unitEdges(w)?.map((e) => edge({ ...e, look: lookOf(w) })) ?? [JSON.stringify([w.points.map(at), w.kinds, lookOf(w)])]).sort(),
    rooms: r && { w: r.w, h: r.h, ids: [...r.ids].join(), roofs: [...r.roofs].join(), edges: r.walls.map(edge).sort(), floor: r.floor.textures.map((t, i) => `${t} ${code(r.floor.weights[i])}`).sort() },
  };
}
export const sameClip = (a: Clip, b: Clip, what = ''): void => expect(shape(a), what).toEqual(shape(b));
