import { describe, expect, test } from 'vitest';
import { GM_LAYER, gmLayerFor, hideFromPlayers, isGmItem, showToPlayers } from '../../../src/model/gmLayer';
import { History, type Command } from '../../../src/model/history';
import { addLayer, moveLayer, setLayerGm } from '../../../src/model/layerCommands';
import { layerById, layerSummary, objectLayers } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc, ObjectsLayer } from '../../../src/model/types';
import { crate, path, snapshot } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
/** base, objects, Props, lights, walls, roofs; a crate and a trap on Objects, a path and an area on Props. */
function map(): MapDoc {
  const doc = createMap({ width: 10, height: 10 });
  doc.layers.splice(2, 0, { id: 'props', kind: 'objects', name: 'Props' });
  doc.objects = [crate('crate', 1, 1, { layer: 'objects' }), crate('trap', 3, 3, { layer: 'objects', asset: 'starter:spiked-pit' })];
  doc.paths = [{ ...path('path', [1, 1], [4, 4]), layer: 'props' }];
  doc.scatter = [{ id: 'area', preset: 'forest', picks: [], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask: emptyMask(doc), layer: 'props' }];
  return doc;
}
const names = (doc: MapDoc) => doc.layers.map((l) => l.name);
const layerOf = (doc: MapDoc, id: string) => layerById(doc, [...doc.objects, ...doc.paths!, ...doc.scatter!].find((x) => x.id === id)!.layer!)!.name;
function done(doc: MapDoc, c: Command | { notice: string }): History {
  if ('notice' in c) throw new Error(c.notice);
  const h = new History(doc);
  h.apply(c);
  return h;
}
const gm = (doc: MapDoc) => objectLayers(doc).filter((l) => l.gm);

describe('things only the GM sees', () => {
  test('the first go on a new layer directly above the topmost object layer, and one Undo takes both back', () => {
    const doc = map(), before = snapshot(doc);
    const h = done(doc, hideFromPlayers(doc, ['trap', 'path', 'area'], nextId));
    expect(names(doc)).toEqual(['Base ground', 'Objects', 'Props', GM_LAYER, 'Lights', 'Walls', 'Roofs']);
    expect(gm(doc)).toHaveLength(1);
    expect(['trap', 'path', 'area', 'crate'].map((id) => layerOf(doc, id))).toEqual([GM_LAYER, GM_LAYER, GM_LAYER, 'Objects']);
    expect(['trap', 'crate'].map((id) => isGmItem(doc, doc.objects.find((o) => o.id === id)!))).toEqual([true, false]);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
  });

  test('the next go on the same layer, the topmost open one, and what is there already stays', () => {
    const doc = map();
    done(doc, hideFromPlayers(doc, ['trap'], nextId));
    const [first] = gm(doc);
    doc.layers.splice(1, 0, { id: 'low', kind: 'objects', name: 'Low', gm: true });
    doc.objects.push(crate('low-trap', 5, 5, { layer: 'low' }));
    done(doc, hideFromPlayers(doc, ['crate', 'low-trap'], nextId));
    expect(['crate', 'low-trap'].map((id) => layerOf(doc, id))).toEqual([GM_LAYER, 'Low']);
    first.locked = true;
    expect(gmLayerFor(doc, nextId)).toEqual({ id: 'low', index: 1 });
  });

  test('a locked or hidden layer is named, and nothing moves', () => {
    for (const [flag, notice] of [['locked', 'GM only is locked'], ['hidden', 'GM only is hidden']] as const) {
      const doc = map();
      done(doc, hideFromPlayers(doc, ['trap'], nextId));
      gm(doc)[0][flag] = true;
      const before = snapshot(doc);
      expect(hideFromPlayers(doc, ['crate'], nextId)).toEqual({ notice, blocked: gm(doc)[0].id });
      expect(snapshot(doc)).toEqual(before);
    }
  });

  test('a layer that has the name already keeps it', () => {
    const doc = map();
    doc.layers[2].name = GM_LAYER;
    done(doc, hideFromPlayers(doc, ['trap'], nextId));
    expect(layerOf(doc, 'trap')).toBe('GM only 2');
  });

  test('shown again they go to the nearest ordinary object layer: below, else above, else a new one', () => {
    const doc = map();
    done(doc, hideFromPlayers(doc, ['trap'], nextId));
    done(doc, showToPlayers(doc, ['trap'], nextId));
    expect(layerOf(doc, 'trap')).toBe('Props');

    done(doc, setLayerGm('objects', true));
    done(doc, showToPlayers(doc, ['crate', 'path'], nextId));
    expect(['crate', 'path'].map((id) => layerOf(doc, id))).toEqual(['Props', 'Props']);

    (layerById(doc, 'props') as ObjectsLayer).gm = true;
    (layerById(doc, 'objects') as ObjectsLayer).name = 'Traps';
    const before = snapshot(doc), h = done(doc, showToPlayers(doc, ['crate', 'path'], nextId));
    expect(names(doc)).toEqual(['Base ground', 'Traps', 'Objects', 'Props', GM_LAYER, 'Lights', 'Walls', 'Roofs']);
    expect(['crate', 'path'].map((id) => layerOf(doc, id))).toEqual(['Objects', 'Objects']);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
  });

  test('a locked layer below is named', () => {
    const doc = map();
    done(doc, hideFromPlayers(doc, ['trap'], nextId));
    layerById(doc, 'props')!.locked = true;
    expect(showToPlayers(doc, ['trap'], nextId)).toEqual({ notice: 'Props is locked', blocked: 'props' });
  });

  test.each(['the GM layer goes below', 'an ordinary layer is added below'])('things without a layer of their own stay where they were when %s', (how) => {
    const doc = createMap({ width: 8, height: 8 });
    doc.layers.splice(2, 0, { id: 'gm', kind: 'objects', name: 'GM only', gm: true });
    if (how !== 'the GM layer goes below') doc.layers = doc.layers.filter((l) => l.id !== 'objects');
    doc.objects = [crate('crate', 2, 2), crate('gone', 3, 3, { layer: 'no-such-layer' })];
    doc.paths = [path('river', [1, 1], [5, 5])];
    const things = () => [...doc.objects, ...doc.paths!], secret = () => things().map((x) => isGmItem(doc, x)), was = secret(), before = snapshot(doc);
    const h = new History(doc);
    h.apply(how === 'the GM layer goes below' ? moveLayer('gm', 1) : addLayer({ id: 'more', kind: 'objects', name: 'More' }, 1));
    expect(secret()).toEqual(was);
    h.undo();
    expect(snapshot(doc)).toEqual(before);
  });

  test('things without a layer of their own go with the bottom object layer, and stay on it when it is made secret', () => {
    const doc = map();
    delete doc.objects[1].layer;
    expect(isGmItem(doc, doc.objects[1])).toBe(false);
    const h = new History(doc);
    h.apply(setLayerGm('objects', true));
    expect(isGmItem(doc, doc.objects[1])).toBe(true);
    h.apply(moveLayer('objects', 2));
    expect(isGmItem(doc, doc.objects[1])).toBe(true);
    h.undo(); h.undo();
    expect(doc.objects[1]).not.toHaveProperty('layer');
    expect(layerById(doc, 'objects')).not.toHaveProperty('gm');
  });

  test('only an object layer can be the GM\'s; the list says so', () => {
    const doc = map();
    for (const id of ['base', 'walls', 'lights', 'roofs']) expect(() => setLayerGm(id, true).do(doc), id).toThrow();
    expect([setLayerGm('props', true).label, setLayerGm('props', false).label]).toEqual(['Only for the GM', 'Show to players']);
    done(doc, setLayerGm('objects', true));
    const layer = layerById(doc, 'objects')!;
    expect(layerSummary(doc, layer)).toBe('Only for the GM · 2 objects');
    doc.objects = [];
    expect(layerSummary(doc, layer)).toBe('Only for the GM · empty');
    layer.hidden = true;
    expect(layerSummary(doc, layer)).toBe('Hidden · left out of export');
  });
});
