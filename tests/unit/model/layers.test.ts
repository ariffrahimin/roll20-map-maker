import { describe, expect, it } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { baseGround, ensureGround, itemLayer, layerOfItem } from '../../../src/model/layers';
import type { PaintLayer } from '../../../src/model/types';

describe('layers model', () => {
  it('createMap makes the four starting layers', () => {
    const doc = createMap({ width: 4, height: 3 });
    expect(doc.version).toBe(2);
    expect(doc.layers.map((l) => l.id)).toEqual(['base', 'objects', 'lights', 'walls']);
    expect(doc.layers.map((l) => l.name)).toEqual(['Base ground', 'Objects', 'Lights', 'Walls']);
    expect(doc.layers.map((l) => l.kind)).toEqual(['paint', 'objects', 'lights', 'walls']);
    expect(baseGround(doc).slots[0]).toBe('starter:grass');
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
