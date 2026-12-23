import { describe, expect, it } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { baseGround, ensureGround, itemLayer, layerOfItem, layerSummary, roofsLayer, wallsLayer } from '../../../src/model/layers';
import { planRoomChange } from '../../../src/model/rooms';
import { pruneSelection } from '../../../src/model/selection';
import { rectSquares } from '../../../src/model/squares';
import type { PaintLayer } from '../../../src/model/types';

describe('layers model', () => {
  it('createMap makes the five starting layers', () => {
    const doc = createMap({ width: 4, height: 3 });
    expect(doc.version).toBe(2);
    expect(doc.layers.map((l) => l.id)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
    expect(doc.layers.map((l) => l.name)).toEqual(['Base ground', 'Objects', 'Lights', 'Walls', 'Roofs']);
    expect(doc.layers.map((l) => l.kind)).toEqual(['paint', 'objects', 'lights', 'walls', 'roofs']);
    expect(baseGround(doc).slots[0]).toBe('starter:grass');
  });

  it('a new map has the Roofs layer on top', () => {
    const doc = createMap({ width: 4, height: 3 });
    expect(doc.layers.map((l) => l.id)).toEqual(['base', 'objects', 'lights', 'walls', 'roofs']);
    expect(doc.layers[4]).toEqual({ id: 'roofs', kind: 'roofs', name: 'Roofs' });
    expect(roofsLayer(doc).id).toBe('roofs');
  });

  it('the walls summary counts openings', () => {
    const doc = createMap({ width: 10, height: 10 });
    doc.walls.push({ id: 'w', points: [1, 2, 3, 4].map((x) => ({ x, y: 1 })), kinds: ['door', 'wall', 'opening'] });
    expect(layerSummary(doc, wallsLayer(doc))).toBe('1 wall · 1 door · 1 opening');
    doc.cave = { mask: new Uint8Array(6400).fill(1) };
    expect(layerSummary(doc, wallsLayer(doc))).toBe('1 wall · 1 door · 1 opening · cave');
    doc.walls = [];
    expect(layerSummary(doc, wallsLayer(doc))).toBe('Cave');
    doc.cave = { mask: new Uint8Array(6400), fill: true };
    expect(layerSummary(doc, wallsLayer(doc))).toBe('Rock');
  });

  it('the roofs summary counts groups', () => {
    const doc = createMap({ width: 10, height: 10 });
    expect(layerSummary(doc, roofsLayer(doc))).toBe('Empty');
    doc.rooms = planRoomChange(doc, rectSquares({ x: 0, y: 0 }, { x: 1, y: 1 }), 'add', 'thatch').next;
    expect(layerSummary(doc, roofsLayer(doc))).toBe('1 roof');
    doc.rooms = planRoomChange(doc, rectSquares({ x: 5, y: 5 }, { x: 6, y: 6 }), 'add', 'slate').next;
    expect(layerSummary(doc, roofsLayer(doc))).toBe('2 roofs');
    expect(layerOfItem(doc, 'roof:0')?.id).toBe('roofs');
    expect(layerOfItem(doc, 'roof:1')).toBeUndefined();
    roofsLayer(doc).hidden = true;
    expect(layerSummary(doc, roofsLayer(doc))).toBe('Hidden · left out of export');
  });

  it('a roof stays selected only while the Roofs layer is open and the roof exists', () => {
    const doc = createMap({ width: 10, height: 10 });
    doc.rooms = planRoomChange(doc, rectSquares({ x: 0, y: 0 }, { x: 1, y: 1 }), 'add', 'thatch').next;
    expect(pruneSelection(doc, ['roof:0', 'roof:5'])).toEqual(['roof:0']);
    roofsLayer(doc).locked = true;
    expect(pruneSelection(doc, ['roof:0'])).toEqual([]);
  });

  it('itemLayer falls back to the bottom object layer', () => {
    const doc = createMap({ width: 4, height: 3 });
    doc.layers.splice(2, 0, { id: 'upper', kind: 'objects', name: 'Upper' });
    expect(itemLayer(doc, {})?.id).toBe('objects');
    expect(itemLayer(doc, { layer: 'walls' })?.id).toBe('objects');
    expect(itemLayer(doc, { layer: 'nope' })?.id).toBe('objects');
    expect(itemLayer(doc, { layer: 'upper' })?.id).toBe('upper');
  });

  it('layerOfItem finds walls and lights', () => {
    const doc = createMap({ width: 4, height: 3 });
    doc.walls.push({ id: 'w', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], kinds: ['wall'] });
    doc.lights.push({ id: 'l', pos: { x: 1, y: 1 }, radius: 2, color: '#ffffff', intensity: 1 });
    doc.objects.push({ id: 'o', asset: 'starter:tree', pos: { x: 1, y: 1 }, rotation: 0, scale: 1, flipX: false, z: 0 });
    expect(layerOfItem(doc, 'w')?.id).toBe('walls');
    expect(layerOfItem(doc, 'l')?.id).toBe('lights');
    expect(layerOfItem(doc, 'o')?.id).toBe('objects');
    expect(layerOfItem(doc, 'nothing')).toBeUndefined();
  });

  it('ensureGround creates empty slots and zero weights once', () => {
    const doc = createMap({ width: 4, height: 3 });
    const layer: PaintLayer = { id: 'p2', kind: 'paint', name: 'Paint layer 2' };
    doc.layers.splice(1, 0, layer);
    const g = ensureGround(doc, layer);
    expect(g.slots).toEqual(new Array(8).fill(null));
    expect(g.weights[0].length).toBe(4 * 16 * 3 * 16 * 4);
    expect(g.weights[0].every((v) => v === 0) && g.weights[1].every((v) => v === 0)).toBe(true);
    expect(ensureGround(doc, layer)).toBe(g);
    expect(layer.ground).toBe(g);
  });
});
