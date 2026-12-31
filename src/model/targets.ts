import type { Targets } from './clipboard';
import { baseLayer, isOpen, layerById, layerIndex, objectLayers, paintLayers } from './layers';
import type { Layer, LayerKind, MapDoc, ObjectsLayer, PaintLayer } from './types';

/** The selected layer, and the paint and object layers used last. */
export interface LayerMemory {
  selected: string;
  lastPaint: string | null;
  lastObjects: string | null;
}

/** The bottom object layer that players see too. */
const ordinary = (doc: MapDoc): ObjectsLayer | undefined => objectLayers(doc).find((l) => !l.gm);

export function initialMemory(doc: MapDoc): LayerMemory {
  return { selected: (ordinary(doc) ?? baseLayer(doc)).id, lastPaint: baseLayer(doc).id, lastObjects: null };
}

/** An "Objects" layer to add when there is no object layer, with an id not yet used. */
function newObjectsLayer(doc: MapDoc): ObjectsLayer {
  let id = 'objects', n = 2;
  while (layerById(doc, id)) id = `objects-${n++}`;
  return { id, kind: 'objects', name: 'Objects' };
}

/**
 * Where things of this kind go now; `create` when an object layer has to be added first. A layer only the GM sees is
 * used while it is the selected one, never by itself: nothing should go missing from the players' map unasked.
 */
export function resolveTarget(doc: MapDoc, mem: LayerMemory, kind: LayerKind): { layer: Layer | null; create?: ObjectsLayer } {
  const sel = layerById(doc, mem.selected);
  if (kind === 'paint') {
    if (sel?.kind === 'paint') return { layer: sel };
    const last = mem.lastPaint !== null ? layerById(doc, mem.lastPaint) : undefined;
    return { layer: last?.kind === 'paint' ? last : baseLayer(doc) };
  }
  if (kind === 'objects') {
    if (sel?.kind === 'objects') return { layer: sel };
    const last = mem.lastObjects !== null ? layerById(doc, mem.lastObjects) : undefined;
    if (last?.kind === 'objects' && !last.gm) return { layer: last };
    const bottom = ordinary(doc);
    return bottom ? { layer: bottom } : { layer: null, create: newObjectsLayer(doc) };
  }
  return { layer: doc.layers.find((l) => l.kind === kind) ?? null };
}

/**
 * Where a paste goes on a map that isn't open: the topmost layer of each kind that is neither hidden nor locked, and with
 * none the bottom one, which then says why nothing can be done. The floor is to look as it was copied, beneath its things
 * (see `paintUnder`). Without an object layer that players see, `objects` is the one in `create`, to be added first.
 */
export function targetsOf(doc: MapDoc): Targets & { create?: ObjectsLayer } {
  const top = objectLayers(doc).filter((l) => !l.gm && isOpen(l)).pop(), { layer, create } = top ? { layer: top } : resolveTarget(doc, initialMemory(doc), 'objects');
  return { objects: (layer ?? create)!.id, paint: paintUnder(doc, doc.layers.length).layer.id, asCopied: true, ...(create && { create }) };
}

/**
 * The paint layer for a floor whose things are on layers from index `lowest` up: the topmost open one beneath them. Without
 * any it is the lowest open one, which `covers` them; with none open at all the base, which then says why nothing can be done.
 */
export function paintUnder(doc: MapDoc, lowest: number): { layer: PaintLayer; covers?: true } {
  const open = paintLayers(doc).filter(isOpen), under = open.filter((l) => layerIndex(doc, l.id) < lowest).pop();
  return under ? { layer: under } : open.length ? { layer: open[0], covers: true } : { layer: baseLayer(doc) };
}

/** Just above the topmost paint layer: where an object layer that is made goes. */
export const objectsIndex = (doc: MapDoc): number => doc.layers.reduce((m, l, i) => (l.kind === 'paint' ? i : m), 0) + 1;
