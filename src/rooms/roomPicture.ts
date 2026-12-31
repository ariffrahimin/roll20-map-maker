import type { AssetLibrary } from '../assets/library';
import { encodeImage, renderMapImage } from '../export/imageExport';
import type { MapDoc } from '../model/types';
import type { MapRenderer } from '../render/mapRenderer';

/** Pixels a square. */
const SQUARE_PX = 64;
/** The longest side a room's picture may have, in pixels. */
export const MAX_PX = 640;

/** The picture of a saved room's small map: without its ground and roofs, and see-through beside the room. Notes are left out, as their numbers change when it is set down. */
export async function drawRoom(r: MapRenderer, doc: MapDoc, lib: AssetLibrary): Promise<Uint8Array> {
  const layers = doc.layers.map((l, i) => (i === 0 || l.kind === 'roofs' ? { ...l, hidden: true } : l));
  const ppg = Math.max(1, Math.min(SQUARE_PX, Math.floor(MAX_PX / Math.max(doc.width, doc.height))));
  return (await encodeImage(await renderMapImage(r, { ...doc, layers, notes: undefined }, lib, ppg), 'webp')).data;
}
