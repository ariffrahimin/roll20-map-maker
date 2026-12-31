import type { History } from '../model/history';
import { addLayer } from '../model/layerCommands';
import { baseLayer, refusal, layerById } from '../model/layers';
import { initialMemory, objectsIndex, resolveTarget, type LayerMemory } from '../model/targets';
import type { Layer, LayerKind, MapDoc } from '../model/types';

export { initialMemory, resolveTarget, type LayerMemory };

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
