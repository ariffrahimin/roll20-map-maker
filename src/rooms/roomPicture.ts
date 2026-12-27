import type { AssetLibrary } from '../assets/library';
import { encodeImage, renderMapImage } from '../export/imageExport';
import type { MapDoc } from '../model/types';
import type { MapRenderer } from '../render/mapRenderer';

/** Pixels a square, and the longest side a picture may have. */
const SQUARE_PX = 64, MAX_PX = 640;

/** The picture of a saved room's small map: without its ground and roofs, and see-through beside the room. */
export async function drawRoom(r: MapRenderer, doc: MapDoc, lib: AssetLibrary): Promise<Uint8Array> {
  const layers = doc.layers.map((l, i) => (i === 0 || l.kind === 'roofs' ? { ...l, hidden: true } : l));
  const ppg = Math.max(1, Math.min(SQUARE_PX, Math.floor(MAX_PX / Math.max(doc.width, doc.height))));
  return (await encodeImage(await renderMapImage(r, { ...doc, layers }, lib, ppg), 'webp')).data;
}
