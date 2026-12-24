import { defaultPathSettings } from '../../../src/model/pathStyles';
import { MapBuilder } from '../../../src/templates/builder';
import type { Light, MapDoc, MapPath, PlacedObject, Wall } from '../../../src/model/types';

/** A copy of a map to compare with `toEqual`, its masks as text: comparing them number by number takes seconds. */
export const snapshot = (doc: MapDoc): unknown =>
  JSON.parse(JSON.stringify(doc, (_key, v) => (ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') : v)));

type P = [number, number];
const pts = (ps: P[]) => ps.map(([x, y]) => ({ x, y }));

/** Small builders for items on a test map. */
export const crate = (id: string, x: number, y: number, more: Partial<PlacedObject> = {}): PlacedObject =>
  ({ id, asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0, ...more });
export const light = (id: string, x: number, y: number, more: Partial<Light> = {}): Light =>
  ({ id, pos: { x, y }, radius: 4, color: '#ffcc88', intensity: 1, ...more });
export const wall = (id: string, ...ps: P[]): Wall => ({ id, points: pts(ps), kinds: ps.slice(1).map(() => 'wall' as const) });
export const path = (id: string, ...ps: P[]): MapPath => ({ id, points: pts(ps), ...defaultPathSettings() });

/** Two rooms side by side under one thatched roof, with a door between them and one to the south. */
export const house = (width = 24, height = 20): MapDoc => new MapBuilder('H', width, height, 'grass')
  .room(2, 2, 6, 6, { floor: 'wood-planks', roof: 'thatch' }).room(7, 2, 10, 6, { roof: 'thatch' })
  .opening('door', 7, 4.5).opening('door', 4.5, 7).doc;
