import { batch } from './commands';
import type { Command } from './history';
import { addLayer, moveToLayer } from './layerCommands';
import { isOpen, itemLayer, layerIndex, objectLayers, refusal, type Refusal } from './layers';
import type { MapDoc, ObjectsLayer } from './types';

/** What the layer for things only the GM sees is called when the app makes it. */
export const GM_LAYER = 'GM only';

/** Whether an object, scatter area or path lies on a layer only the GM sees. */
export const isGmItem = (doc: Pick<MapDoc, 'layers'>, item: { layer?: string }): boolean => !!itemLayer(doc, item)?.gm;

const freeName = (doc: MapDoc, name: string): string => {
  let out = name;
  for (let n = 2; doc.layers.some((l) => l.name === out); n++) out = `${name} ${n}`;
  return out;
};

/** The topmost open layer only the GM sees; without any, a new one directly above the topmost object layer; or why the one there is can't be used. `index` is where it lies, or will. */
export function gmLayerFor(doc: MapDoc, newId: () => string): { id: string; index: number; add?: Command } | Refusal {
  const top = objectLayers(doc).reverse(), secret = top.filter((l) => l.gm), open = secret.find(isOpen);
  if (open) return { id: open.id, index: layerIndex(doc, open.id) };
  if (secret.length) return refusal(secret[0])!;
  const id = newId(), index = top.length ? layerIndex(doc, top[0].id) + 1 : 1;
  return { id, index, add: addLayer({ id, kind: 'objects', name: freeName(doc, GM_LAYER), gm: true }, index) };
}

const named = (doc: MapDoc, ids: string[]): { id: string; layer?: string }[] =>
  [...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])].filter((x) => ids.includes(x.id));

/** Puts objects, scatter areas and paths where only the GM sees them, as one step. */
export function hideFromPlayers(doc: MapDoc, ids: string[], newId: () => string): Command | Refusal {
  const to = gmLayerFor(doc, newId);
  if ('notice' in to) return to;
  const move = moveToLayer(named(doc, ids).filter((x) => !isGmItem(doc, x)).map((x) => x.id), to.id);
  return batch('Only for the GM', to.add ? [to.add, move] : [move]);
}

/** Each of them to the nearest ordinary object layer below its own, else above, else to a new "Objects" layer below; one step. */
export function showToPlayers(doc: MapDoc, ids: string[], newId: () => string): Command | Refusal {
  const commands: Command[] = [];
  const from = new Set(named(doc, ids).map((x) => itemLayer(doc, x)).filter((l): l is ObjectsLayer => !!l?.gm));
  const all = objectLayers(doc);
  let made: string | null = null;
  for (const layer of from) {
    const at = all.indexOf(layer), to = all.slice(0, at).reverse().find((l) => !l.gm) ?? all.slice(at + 1).find((l) => !l.gm);
    const why = to && refusal(to);
    if (why) return why;
    if (!to && !made) {
      made = newId();
      commands.push(addLayer({ id: made, kind: 'objects', name: freeName(doc, 'Objects') }, layerIndex(doc, layer.id)));
    }
    commands.push(moveToLayer(named(doc, ids).filter((x) => itemLayer(doc, x) === layer).map((x) => x.id), to?.id ?? made!));
  }
  return batch('Show to players', commands);
}
