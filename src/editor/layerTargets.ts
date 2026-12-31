import type { Targets } from '../model/clipboard';
import type { History } from '../model/history';
import { addLayer } from '../model/layerCommands';
import { baseLayer, refusal, layerById, objectLayers } from '../model/layers';
import type { Layer, LayerKind, MapDoc, ObjectsLayer } from '../model/types';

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

/** Where a paste goes on a map that isn't open, as on one just opened. Without an object layer that players see, `objects` is the one in `create`, to be added first. */
export function targetsOf(doc: MapDoc): Targets & { create?: ObjectsLayer } {
  const { layer, create } = resolveTarget(doc, initialMemory(doc), 'objects');
  return { objects: (layer ?? create)!.id, paint: baseLayer(doc).id, ...(create && { create }) };
}

/** Just above the topmost paint layer: where an object layer that is made goes. */
export const objectsIndex = (doc: MapDoc): number => doc.layers.reduce((m, l, i) => (l.kind === 'paint' ? i : m), 0) + 1;

/** `mem` for things that players are to see, whatever layer is selected. */
export function forPlayers(doc: MapDoc, mem: LayerMemory): LayerMemory {
  const sel = layerById(doc, mem.selected);
  return sel?.kind === 'objects' && sel.gm ? { ...mem, selected: baseLayer(doc).id } : mem;
}

/** `mem` with `layer` selected (unless `select` is false) and remembered as the last of its kind. */
export function remember(mem: LayerMemory, layer: Layer, select = true): LayerMemory {
  return {
    selected: select ? layer.id : mem.selected,
    lastPaint: layer.kind === 'paint' ? layer.id : mem.lastPaint,
    lastObjects: layer.kind === 'objects' && !layer.gm ? layer.id : mem.lastObjects,
  };
}

/** Drops ids that no longer name a layer: the selection moves to the layer that was below it (else the base), but never by itself to one that only the GM sees. */
export function afterLayersChanged(doc: MapDoc, mem: LayerMemory, before?: readonly Layer[]): LayerMemory {
  let selected = mem.selected;
  if (!layerById(doc, selected)) {
    selected = baseLayer(doc).id;
    const old = before ?? [];
    for (let i = old.findIndex((l) => l.id === mem.selected) - 1; i >= 0; i--) {
      const l = layerById(doc, old[i].id);
      if (l && !(l.kind === 'objects' && l.gm)) { selected = old[i].id; break; }
    }
  }
  const lastPaint = mem.lastPaint !== null && layerById(doc, mem.lastPaint)?.kind === 'paint' ? mem.lastPaint : baseLayer(doc).id;
  const lastObjects = mem.lastObjects !== null && layerById(doc, mem.lastObjects)?.kind === 'objects' ? mem.lastObjects : null;
  if (selected === mem.selected && lastPaint === mem.lastPaint && lastObjects === mem.lastObjects) return mem;
  return { selected, lastPaint, lastObjects };
}

/**
 * What `useLayer` does, for the App and test contexts: resolves the target, adds the "Objects" layer
 * if needed (its own undo step), selects it unless `select` is false, and gives a notice instead of
 * the layer when it is hidden or locked.
 */
export function claimLayer(doc: MapDoc, history: History, mem: LayerMemory, kind: LayerKind, select = true): { layer: Layer | null; mem: LayerMemory; notice?: string; blocked?: string } {
  const t = resolveTarget(doc, mem, kind);
  let layer = t.layer;
  if (!layer && t.create) {
    history.apply(addLayer(t.create, objectsIndex(doc)));
    layer = layerById(doc, t.create.id) ?? null;
  }
  if (!layer) return { layer: null, mem };
  const next = remember(mem, layer, select);
  const why = refusal(layer);
  return why ? { layer: null, mem: next, ...why } : { layer, mem: next };
}
