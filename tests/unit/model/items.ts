import { defaultPathSettings } from '../../../src/model/pathStyles';
import { expect, vi } from 'vitest';
import type { Edge } from '../../../src/model/rooms';
import { unitEdges, type WallEdge } from '../../../src/model/roomWalls';
import { saveProject } from '../../../src/project/projectFile';
import { MapBuilder } from '../../../src/templates/builder';
import type { Light, MapDoc, MapName, MapNote, MapPath, PlacedObject, Wall } from '../../../src/model/types';

/** A copy of a map to compare with `toEqual`, its masks as text: comparing them number by number takes seconds. */
export const snapshot = (doc: MapDoc): unknown =>
  JSON.parse(JSON.stringify(doc, (_key, v) => (ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') : v)));

/** The map's saved file. A zip file holds the time it was made, so the clock stands still for it. */
export function bytes(doc: MapDoc): Uint8Array {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 1) });
  try { return saveProject(doc, new Map()); } finally { vi.useRealTimers(); }
}

type P = [number, number];
const pts = (ps: P[]) => ps.map(([x, y]) => ({ x, y }));

/** Small builders for items on a test map. */
export const crate = (id: string, x: number, y: number, more: Partial<PlacedObject> = {}): PlacedObject =>
  ({ id, asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0, ...more });
export const light = (id: string, x: number, y: number, more: Partial<Light> = {}): Light =>
  ({ id, pos: { x, y }, radius: 4, color: '#ffcc88', intensity: 1, ...more });
export const wall = (id: string, ...ps: P[]): Wall => ({ id, points: pts(ps), kinds: ps.slice(1).map(() => 'wall' as const) });
export const path = (id: string, ...ps: P[]): MapPath => ({ id, points: pts(ps), ...defaultPathSettings() });

export const name = (id: string, x: number, y: number, more: Partial<MapName> = {}): MapName =>
  ({ id, pos: { x, y }, text: 'Inn', letters: 'storybook', size: 1, color: '#f7ecd2', rotation: 0, ...more });
export const note = (id: string, x: number, y: number, more: Partial<MapNote> = {}): MapNote =>
  ({ id, pos: { x, y }, number: 1, title: '', text: '', ...more });

/** Two rooms side by side under one thatched roof, with a door between them and one to the south. */
export const house = (width = 24, height = 20): MapDoc => new MapBuilder('H', width, height, 'grass')
  .room(2, 2, 6, 6, { floor: 'wood-planks', roof: 'thatch' }).room(7, 2, 10, 6, { roof: 'thatch' })
  .opening('door', 7, 4.5).opening('door', 4.5, 7).doc;

/** One text for each grid edge, such as h3,2. */
export const edgeName = (e: Edge): string => `${e.dir}${e.x},${e.y}`;
export const roomEdges = (doc: MapDoc): WallEdge[] => doc.walls.filter((w) => w.room).flatMap((w) => unitEdges(w)!);
/** Room edges are stored as the rooms say, each has a wall, and none has two. */
export function checkRooms(doc: MapDoc): void {
  const { width: w, height: h } = doc, at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : doc.rooms!.ids[y * w + x]);
  const walls = doc.walls.flatMap((x) => unitEdges(x) ?? []).map(edgeName), have = new Set(walls), rooms = roomEdges(doc).map(edgeName);
  expect(new Set(rooms).size).toBe(rooms.length);
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
    const across = at(x, y) !== at(x, y - 1), down = at(x, y) !== at(x - 1, y);
    if (x < w) expect(doc.rooms!.h[y * w + x], `h ${x},${y}`).toBe(across ? 1 : 0);
    if (y < h) expect(doc.rooms!.v[y * (w + 1) + x], `v ${x},${y}`).toBe(down ? 1 : 0);
    if (across) expect(have.has(`h${x},${y}`), `wall h ${x},${y}`).toBe(true);
    if (down) expect(have.has(`v${x},${y}`), `wall v ${x},${y}`).toBe(true);
  }
}
