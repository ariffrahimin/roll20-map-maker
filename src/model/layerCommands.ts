import type { Command } from './history';
import { canAddPaintLayer, isFixedKind, itemLayer, layerById, layerIndex } from './layers';
import type { Layer, MapDoc, MapPath, PlacedObject, ScatterArea } from './types';

const need = (d: MapDoc, id: string): Layer => {
  const l = layerById(d, id);
  if (!l) throw new Error(`No layer ${id}`);
  return l;
};

/** Puts what counts as on layer `id` without naming it there for good, or null when there is nothing of that kind. */
function settle(d: MapDoc, id: string): Command | null {
  const loose = [...d.objects, ...(d.scatter ?? []), ...(d.paths ?? [])].filter((x) => x.layer !== id && itemLayer(d, x)?.id === id);
  return loose.length ? moveToLayer(loose.map((x) => x.id), id) : null;
}

/** Changes the layers' order. Things without a layer of their own count as on the lowest object layer: when that becomes another one, they stay where they were. */
function reorder(d: MapDoc, layers: Layer[]): Command | null {
  const bottom = itemLayer(d, {}), now = itemLayer({ layers }, {});
  const keep = bottom && bottom !== now ? settle(d, bottom.id) : null;
  keep?.do(d);
  d.layers = layers;
  return keep;
}

/** Adds a layer at `index` (0 is the base layer's place, so at least 1). */
export function addLayer(layer: Layer, index: number): Command {
  let kept: Command | null = null;
  return {
    label: 'Add layer',
    do: (d) => {
      if (index < 1 || index > d.layers.length) throw new Error('A layer can only go above the base layer');
      if (layer.kind === 'paint' && !canAddPaintLayer(d)) throw new Error('A map can have at most 8 paint layers.');
      if (isFixedKind(layer.kind) && d.layers.some((l) => l.kind === layer.kind)) throw new Error(`A map has one ${layer.kind} layer`);
      if (layerById(d, layer.id)) throw new Error(`Layer ${layer.id} exists`);
      kept = reorder(d, [...d.layers.slice(0, index), layer, ...d.layers.slice(index)]);
    },
    undo: (d) => { kept?.undo(d); d.layers = d.layers.filter((l) => l !== layer); },
  };
}

type Removed<T> = { index: number; item: T }[];

/** Removes the items of `list` that sit on `layerId`, remembering where they were. */
function take<T extends { layer?: string }>(d: MapDoc, list: T[] | undefined, layerId: string): { kept: T[]; removed: Removed<T> } {
  const removed: Removed<T> = [];
  const kept: T[] = [];
  (list ?? []).forEach((item, index) => (itemLayer(d, item)?.id === layerId ? removed.push({ index, item }) : kept.push(item)));
  return { kept, removed };
}

function putBack<T>(list: T[], removed: Removed<T>): T[] {
  const out = [...list];
  for (const { index, item } of removed) out.splice(index, 0, item);
  return out;
}

/** Deletes a paint or object layer with everything on it, as one step. The base, walls, lights and roofs layers can't be deleted. */
export function deleteLayer(id: string): Command {
  let saved: { index: number; layer: Layer; objects: Removed<PlacedObject>; areas: Removed<ScatterArea>; paths: Removed<MapPath>; had: { scatter: boolean; paths: boolean } } | null = null;
  return {
    label: 'Delete layer',
    do: (d) => {
      const layer = need(d, id);
      const index = layerIndex(d, id);
      if (index === 0 || isFixedKind(layer.kind)) throw new Error(`The ${layer.name} layer can't be deleted`);
      // Work out what is on it before it goes: items without a layer belong to the bottom object layer.
      const o = take(d, d.objects, id), a = take(d, d.scatter, id), p = take(d, d.paths, id);
      saved = { index, layer, objects: o.removed, areas: a.removed, paths: p.removed, had: { scatter: 'scatter' in d, paths: 'paths' in d } };
      d.objects = o.kept;
      if (d.scatter) { if (a.kept.length) d.scatter = a.kept; else delete d.scatter; }
      if (d.paths) { if (p.kept.length) d.paths = p.kept; else delete d.paths; }
      d.layers = d.layers.filter((l) => l.id !== id);
    },
    undo: (d) => {
      const s = saved!;
      d.layers = [...d.layers.slice(0, s.index), s.layer, ...d.layers.slice(s.index)];
      d.objects = putBack(d.objects, s.objects);
      if (s.had.scatter) d.scatter = putBack(d.scatter ?? [], s.areas);
      if (s.had.paths) d.paths = putBack(d.paths ?? [], s.paths);
    },
  };
}

export function renameLayer(id: string, name: string): Command {
  let prev = '';
  return {
    label: 'Rename layer',
    do: (d) => {
      const l = need(d, id);
      prev = l.name;
      l.name = name;
    },
    undo: (d) => void (need(d, id).name = prev),
  };
}

/** Moves a layer to `toIndex`, kept above the base layer. */
export function moveLayer(id: string, toIndex: number): Command {
  let prev: Layer[] = [], kept: Command | null = null;
  return {
    label: 'Move layer',
    do: (d) => {
      const from = layerIndex(d, id);
      if (from < 0) throw new Error(`No layer ${id}`);
      if (from === 0) throw new Error("The base layer can't be moved");
      prev = d.layers;
      const rest = d.layers.filter((l) => l.id !== id);
      const at = Math.max(1, Math.min(rest.length, toIndex));
      kept = reorder(d, [...rest.slice(0, at), d.layers[from], ...rest.slice(at)]);
    },
    undo: (d) => { kept?.undo(d); d.layers = prev; },
  };
}

/** Sets or clears a flag; "not set" comes back on undo. */
function flag(id: string, key: 'hidden' | 'locked', on: boolean, label: string): Command {
  let prev: boolean | undefined;
  const put = (l: Layer, v: boolean | undefined) => (v ? (l[key] = true) : delete l[key]);
  return {
    label,
    do: (d) => {
      const l = need(d, id);
      if (key === 'hidden' && on && layerIndex(d, id) === 0) throw new Error("The base layer can't be hidden");
      prev = l[key];
      put(l, on);
    },
    undo: (d) => void put(need(d, id), prev),
  };
}

export const setLayerHidden = (id: string, hidden: boolean): Command => flag(id, 'hidden', hidden, hidden ? 'Hide layer' : 'Show layer');
export const setLayerLocked = (id: string, locked: boolean): Command => flag(id, 'locked', locked, locked ? 'Lock layer' : 'Unlock layer');

/** Makes an object layer one that only the GM sees, or an ordinary one. Things without a layer that count as on it are put on it for good. */
export function setLayerGm(id: string, gm: boolean): Command {
  let prev: boolean | undefined, kept: Command | null = null;
  const put = (d: MapDoc, on: boolean | undefined) => {
    const l = need(d, id);
    if (l.kind !== 'objects') throw new Error('Only an object layer can be for the GM alone');
    if (on) l.gm = true; else delete l.gm;
    return l;
  };
  return {
    label: gm ? 'Only for the GM' : 'Show to players',
    do: (d) => {
      prev = (need(d, id) as { gm?: boolean }).gm;
      put(d, gm);
      kept = settle(d, id);
      kept?.do(d);
    },
    undo: (d) => { kept?.undo(d); put(d, prev); },
  };
}

/** Puts the listed objects, scatter areas and paths on an object layer. Areas and paths are replaced by copies so renderers see the change. */
export function moveToLayer(itemIds: string[], layerId: string): Command {
  const prev = new Map<string, string | undefined>();
  const set = (d: MapDoc, layerOf: (id: string) => string | undefined) => {
    const put = <T extends { id: string; layer?: string }>(item: T): T => {
      if (!prev.has(item.id)) return item;
      const v = layerOf(item.id);
      const { layer: _old, ...rest } = item;
      return (v === undefined ? rest : { ...rest, layer: v }) as T;
    };
    for (const o of d.objects) if (prev.has(o.id)) { const v = layerOf(o.id); if (v === undefined) delete o.layer; else o.layer = v; }
    if (d.scatter) d.scatter = d.scatter.map(put);
    if (d.paths) d.paths = d.paths.map(put);
  };
  return {
    label: 'Move to layer',
    do: (d) => {
      if (need(d, layerId).kind !== 'objects') throw new Error('Things can only go on an object layer');
      prev.clear();
      for (const item of [...d.objects, ...(d.scatter ?? []), ...(d.paths ?? [])]) if (itemIds.includes(item.id)) prev.set(item.id, item.layer);
      set(d, () => layerId);
    },
    undo: (d) => set(d, (id) => prev.get(id)),
  };
}
