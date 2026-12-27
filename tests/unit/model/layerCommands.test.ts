import { describe, expect, it } from 'vitest';
import { History } from '../../../src/model/history';
import { addLayer, deleteLayer, moveLayer, moveToLayer, renameLayer, setLayerHidden, setLayerLocked } from '../../../src/model/layerCommands';
import { canAddPaintLayer, cleanLayerName, ensureGround, layerContents, layerListing, layerSummary, newLayerName } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { emptyMask } from '../../../src/model/scatterMask';
import type { MapDoc, MapPath, PaintLayer, PlacedObject, ScatterArea } from '../../../src/model/types';

const obj = (id: string, layer?: string): PlacedObject => ({ id, asset: 'starter:crate', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0, ...(layer ? { layer } : {}) });
const area = (doc: MapDoc, id: string, layer?: string): ScatterArea => ({ id, preset: 'forest', picks: [], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask: emptyMask(doc), ...(layer ? { layer } : {}) });
const path = (id: string, layer?: string): MapPath => ({ id, points: [{ x: 0, y: 0 }, { x: 2, y: 2 }], style: 'trail', texture: 'starter:dirt', width: 1, edges: 0.5, bank: false, ...(layer ? { layer } : {}) });
const ids = (d: MapDoc) => d.layers.map((l) => l.id);

function setup() {
  const doc = createMap({ width: 4, height: 4 });
  const history = new History(doc);
  return { doc, history };
}

describe('layer commands', () => {
  it('addLayer puts the layer at the index and undo removes it', () => {
    const { doc, history } = setup();
    history.apply(addLayer({ id: 'p2', kind: 'paint', name: 'Paint layer 2' }, 1));
    expect(ids(doc)).toEqual(['base', 'p2', 'objects', 'lights', 'walls', 'roofs']);
    history.undo();
    expect(ids(doc)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  });

  it("the Roofs layer can't be deleted or doubled, but moves, hides and locks", () => {
    const { doc, history } = setup();
    expect(() => history.apply(deleteLayer('roofs'))).toThrow("The Roofs layer can't be deleted");
    expect(() => history.apply(addLayer({ id: 'r2', kind: 'roofs', name: 'Roofs 2' }, 1))).toThrow('A map has one roofs layer');
    history.apply(moveLayer('roofs', 1));
    expect(ids(doc)).toEqual(['base', 'roofs', 'objects', 'lights', 'walls']);
    history.apply(setLayerHidden('roofs', true));
    history.apply(setLayerLocked('roofs', true));
    expect(doc.layers[1]).toMatchObject({ hidden: true, locked: true });
  });

  it('addLayer refuses a ninth paint layer, a second walls layer and the bottom slot', () => {
    const { doc, history } = setup();
    for (let i = 2; i <= 8; i++) history.apply(addLayer({ id: `p${i}`, kind: 'paint', name: `P${i}` }, 1));
    expect(canAddPaintLayer(doc)).toBe(false);
    expect(() => history.apply(addLayer({ id: 'p9', kind: 'paint', name: 'P9' }, 1))).toThrow();
    expect(() => history.apply(addLayer({ id: 'w2', kind: 'walls', name: 'W' }, 1))).toThrow();
    expect(() => history.apply(addLayer({ id: 'o2', kind: 'objects', name: 'O' }, 0))).toThrow();
    expect(doc.layers.filter((l) => l.kind === 'paint')).toHaveLength(8);
  });

  it('deleting an object layer removes its contents and undo restores them in place', () => {
    const { doc, history } = setup();
    history.apply(addLayer({ id: 'o2', kind: 'objects', name: 'Object layer 2' }, 2));
    doc.objects.push(obj('a'), obj('b', 'o2'), obj('c'));
    doc.scatter = [area(doc, 's1', 'o2'), area(doc, 's2')];
    doc.paths = [path('p1', 'o2')];
    const before = JSON.stringify({ o: doc.objects, s: doc.scatter.map((a) => a.id), p: doc.paths, l: ids(doc) });
    history.apply(deleteLayer('o2'));
    expect(ids(doc)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
    expect(doc.objects.map((o) => o.id)).toEqual(['a', 'c']);
    expect(doc.scatter?.map((a) => a.id)).toEqual(['s2']);
    expect(doc.paths ?? []).toEqual([]);
    history.undo();
    expect(JSON.stringify({ o: doc.objects, s: doc.scatter!.map((a) => a.id), p: doc.paths, l: ids(doc) })).toBe(before);
  });

  it('deleting the bottom object layer takes the items that have no layer', () => {
    const { doc, history } = setup();
    history.apply(addLayer({ id: 'o2', kind: 'objects', name: 'O2' }, 2));
    doc.objects.push(obj('a'), obj('b', 'o2'));
    history.apply(deleteLayer('objects'));
    expect(doc.objects.map((o) => o.id)).toEqual(['b']);
  });

  it('deleting a paint layer drops its painting; undo brings it back', () => {
    const { doc, history } = setup();
    const p: PaintLayer = { id: 'p2', kind: 'paint', name: 'P' };
    history.apply(addLayer(p, 1));
    ensureGround(doc, p).slots[0] = 'starter:dirt';
    history.apply(deleteLayer('p2'));
    expect(ids(doc)).not.toContain('p2');
    history.undo();
    expect((doc.layers[1] as PaintLayer).ground?.slots[0]).toBe('starter:dirt');
  });

  it("base can't be hidden, moved or deleted; walls and lights can't be deleted", () => {
    const { doc, history } = setup();
    expect(() => history.apply(deleteLayer('base'))).toThrow();
    expect(() => history.apply(moveLayer('base', 2))).toThrow();
    expect(() => history.apply(setLayerHidden('base', true))).toThrow();
    expect(() => history.apply(deleteLayer('walls'))).toThrow();
    expect(() => history.apply(deleteLayer('lights'))).toThrow();
    history.apply(setLayerLocked('base', true));
    expect(doc.layers[0].locked).toBe(true);
    history.apply(renameLayer('base', 'Grassland'));
    expect(doc.layers[0].name).toBe('Grassland');
  });

  it('moveLayer never goes below the base and undo puts it back', () => {
    const { doc, history } = setup();
    history.apply(moveLayer('walls', 0));
    expect(ids(doc)).toEqual(['base', 'walls', 'objects', 'lights', 'roofs']);
    history.apply(moveLayer('objects', 99));
    expect(ids(doc)).toEqual(['base', 'walls', 'lights', 'roofs', 'objects']);
    history.undo();
    history.undo();
    expect(ids(doc)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
  });

  it('hide, show, lock and unlock are undo steps with their own labels', () => {
    const { doc, history } = setup();
    const c = setLayerHidden('objects', true);
    expect(c.label).toBe('Hide layer');
    history.apply(c);
    expect(doc.layers[1].hidden).toBe(true);
    expect(setLayerHidden('objects', false).label).toBe('Show layer');
    expect(setLayerLocked('objects', true).label).toBe('Lock layer');
    expect(setLayerLocked('objects', false).label).toBe('Unlock layer');
    history.undo();
    expect(doc.layers[1].hidden).toBeFalsy();
  });

  it('moveToLayer moves objects, areas and paths and undo moves them back', () => {
    const { doc, history } = setup();
    history.apply(addLayer({ id: 'o2', kind: 'objects', name: 'O2' }, 2));
    doc.objects.push(obj('a'));
    doc.scatter = [area(doc, 's1')];
    doc.paths = [path('p1', 'objects')];
    const oldArea = doc.scatter[0], oldPath = doc.paths[0];
    history.apply(moveToLayer(['a', 's1', 'p1'], 'o2'));
    expect(layerContents(doc, 'o2')).toEqual({ objects: [doc.objects[0]], areas: [doc.scatter[0]], paths: [doc.paths[0]] });
    expect(doc.scatter[0]).not.toBe(oldArea);
    expect(doc.paths[0]).not.toBe(oldPath);
    history.undo();
    expect(layerContents(doc, 'o2')).toEqual({ objects: [], areas: [], paths: [] });
    expect(doc.objects[0].layer).toBeUndefined();
    expect(doc.paths[0].layer).toBe('objects');
    expect(() => history.apply(moveToLayer(['a'], 'walls'))).toThrow();
  });
});

describe('layerListing', () => {
  it('lists each kind topmost first, and leaves the drawing order alone', () => {
    const doc = createMap({ width: 4, height: 4 });
    doc.objects.push({ ...obj('a'), z: 1 }, { ...obj('b'), z: 0 }, { ...obj('c'), z: 1 }, { ...obj('d', 'gone'), z: 5 });
    doc.scatter = [area(doc, 's1'), area(doc, 's2')];
    doc.paths = [path('p1'), path('p2'), path('p3')];
    const got = layerListing(doc, 'objects'), drawn = layerContents(doc, 'objects');
    expect([got.objects, got.areas, got.paths].map((l) => l.map((x) => x.id))).toEqual([['d', 'c', 'a', 'b'], ['s2', 's1'], ['p3', 'p2', 'p1']]);
    expect([drawn.objects, drawn.areas, drawn.paths].map((l) => l.map((x) => x.id))).toEqual([['a', 'b', 'c', 'd'], ['s1', 's2'], ['p1', 'p2', 'p3']]);
    expect(doc.objects.map((o) => o.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('layer names and summaries', () => {
  it('newLayerName counts and skips used names', () => {
    const doc = createMap({ width: 2, height: 2 });
    expect(newLayerName(doc, 'paint')).toBe('Paint layer 2');
    expect(newLayerName(doc, 'objects')).toBe('Object layer 2');
    doc.layers.splice(1, 0, { id: 'x', kind: 'objects', name: 'Object layer 3' });
    expect(newLayerName(doc, 'objects')).toBe('Object layer 4');
  });

  it('cleanLayerName trims and refuses blank names', () => {
    expect(cleanLayerName('  House floor ')).toBe('House floor');
    expect(cleanLayerName('   ')).toBeNull();
  });

  it('layerSummary describes each kind', () => {
    const doc = createMap({ width: 4, height: 4 });
    for (let i = 0; i < 10; i++) doc.objects.push(obj(`o${i}`));
    expect(layerSummary(doc, doc.layers[1])).toBe('10 objects');
    doc.paths = [path('p')];
    expect(layerSummary(doc, doc.layers[1])).toBe('10 objects · 1 path');
    const g = doc.layers[0] as PaintLayer;
    g.ground!.slots[1] = 'starter:dirt';
    g.ground!.slots[2] = 'starter:water';
    expect(layerSummary(doc, g)).toBe('Paint · 3 textures');
    expect(layerSummary(doc, { id: 'e', kind: 'paint', name: 'E' })).toBe('Paint · empty');
    doc.walls.push({ id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], kinds: ['door', 'window', 'window'] });
    expect(layerSummary(doc, doc.layers[3])).toBe('1 wall · 1 door · 2 windows');
    doc.lights.push({ id: 'l1', pos: { x: 1, y: 1 }, radius: 2, color: '#fff', intensity: 1 }, { id: 'l2', pos: { x: 1, y: 1 }, radius: 2, color: '#fff', intensity: 1 });
    expect(layerSummary(doc, doc.layers[2])).toBe('2 lights');
    expect(layerSummary(createMap({ width: 2, height: 2 }), doc.layers[1])).toBe('Empty');
    expect(layerSummary(doc, { ...doc.layers[1], hidden: true })).toBe('Hidden · left out of export');
    expect(layerSummary(doc, { ...doc.layers[3], hidden: true })).toBe('Hidden · kept for dynamic lighting');
  });
});
