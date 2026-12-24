import type { MapDoc, RoomState, Vec2 } from '../src/model/types';

/**
 * `doc` moved by dx, dy squares inside a map of width x height squares that remembers where its first corner went.
 * The squares around it are solid in the base's first slot. It uses nothing from outside itself, so that a page
 * can run it from its source.
 */
export function movedTwin(doc: MapDoc, dx: number, dy: number, width: number, height: number): MapDoc {
  /** Copies rows of `from`, each `w` cells of `n` values, into `to`, whose rows are `tw` cells, at cell x, y. */
  const put = <T extends Uint8Array | Uint16Array | Uint8ClampedArray>(from: T, w: number, to: T, tw: number, x: number, y: number, n = 1): T => {
    for (let r = 0; r * w * n < from.length; r++) to.set(from.subarray(r * w * n, (r + 1) * w * n), ((r + y) * tw + x) * n);
    return to;
  };
  const move = (p: Vec2): Vec2 => ({ x: p.x + dx, y: p.y + dy });
  const cells = (m: Uint8Array) => put(m, doc.width * 8, new Uint8Array(width * height * 64), width * 8, dx * 8, dy * 8);
  const squares = (a: Uint8Array) => put(a, doc.width, new Uint8Array(width * height), width, dx, dy);
  const weights = (a: Uint8ClampedArray, solid: boolean) => {
    const out = new Uint8ClampedArray(width * height * 256 * 4);
    if (solid) for (let i = 0; i < out.length; i += 4) out[i] = 255;
    return put(a, doc.width * 16, out, width * 16, dx * 16, dy * 16, 4);
  };
  const rooms = (r: RoomState): RoomState => ({
    ids: put(r.ids, doc.width, new Uint16Array(width * height), width, dx, dy),
    h: put(r.h, doc.width, new Uint8Array(width * (height + 1)), width, dx, dy),
    v: put(r.v, doc.width + 1, new Uint8Array((width + 1) * height), width + 1, dx, dy),
    ...(r.roofs ? { roofs: squares(r.roofs) } : {}),
  });
  return {
    ...doc,
    width,
    height,
    origin: { x: (doc.origin?.x ?? 0) + dx, y: (doc.origin?.y ?? 0) + dy },
    layers: doc.layers.map((l, i) => l.kind === 'paint' && l.ground
      ? { ...l, ground: { ...l.ground, weights: [weights(l.ground.weights[0], i === 0), weights(l.ground.weights[1], false)] } }
      : l),
    objects: doc.objects.map((o) => ({ ...o, pos: move(o.pos) })),
    walls: doc.walls.map((w) => ({ ...w, points: w.points.map(move) })),
    lights: doc.lights.map((l) => ({ ...l, pos: move(l.pos) })),
    ...(doc.rooms ? { rooms: rooms(doc.rooms) } : {}),
    ...(doc.cave ? { cave: { ...doc.cave, mask: cells(doc.cave.mask) } } : {}),
    ...(doc.scatter ? { scatter: doc.scatter.map((a) => ({ ...a, mask: cells(a.mask) })) } : {}),
    ...(doc.paths ? { paths: doc.paths.map((p) => ({ ...p, points: p.points.map(move) })) } : {}),
  };
}
