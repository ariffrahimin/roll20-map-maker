import { STARTER_UNDER } from '../assets/starterArt';
import { itemLayer } from './layers';
import type { MapDoc } from './types';

/** How far under the furniture the first rug goes, which leaves whole numbers for the rugs after it. */
const ROOM_FOR_RUGS = 1000;

/** The `z` that puts an object above every other. */
export const topZ = (doc: Pick<MapDoc, 'objects'>): number => doc.objects.reduce((m, o) => Math.max(m, o.z + 1), 0);

/** The `z` of a new rug or bridge (`STARTER_UNDER`) on an object layer: under everything there but those that are already under it all. */
export function rugZ(doc: Pick<MapDoc, 'objects' | 'layers'>, layerId: string): number {
  const here = doc.objects.filter((o) => itemLayer(doc, o)?.id === layerId);
  const lowest = here.reduce((m, o) => (STARTER_UNDER.has(o.asset) ? m : Math.min(m, o.z)), Infinity);
  if (lowest === Infinity) return topZ(doc);
  const under = here.reduce((m, o) => (o.z < lowest ? Math.max(m, o.z) : m), -Infinity);
  if (under === -Infinity) return lowest - ROOM_FOR_RUGS;
  return under + Math.min(1, (lowest - under) / 2);
}
