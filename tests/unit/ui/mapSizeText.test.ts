import { describe, expect, it } from 'vitest';
import type { Counted } from '../../../src/model/mapSize';
import { floorLossText, lossText, sidesText, sizeNote } from '../../../src/ui/mapSizeText';

const none: Counted = { objects: 0, lights: 0, walls: 0, rooms: 0, paths: 0, areas: 0, names: 0, notes: 0 };

describe('sidesText', () => {
  it('says what is added and what is cut on each side', () => {
    expect(sidesText({ left: 0, top: 0, right: 10, bottom: 5 })).toBe('10 squares added on the right, 5 at the bottom.');
    expect(sidesText({ left: -2, top: 1, right: -3, bottom: 0 })).toBe('1 square added at the top. 2 squares cut from the left, 3 from the right.');
    expect(sidesText({ left: 1, top: -1, right: 0, bottom: -4 })).toBe('1 square added on the left. 1 square cut from the top, 4 from the bottom.');
  });

  it('says so when nothing changes', () => {
    expect(sidesText({ left: 0, top: 0, right: 0, bottom: 0 })).toBe('The size stays as it is.');
  });
});

describe('floorLossText', () => {
  it('names the floor and what goes on it', () => {
    expect(floorLossText('Cellar', { gone: { ...none, objects: 2 }, cut: none })).toBe('On Cellar: 2 objects will be gone.');
    expect(floorLossText('Attic', { gone: { ...none, lights: 1 }, cut: { ...none, walls: 1, rooms: 2 } })).toBe('On Attic: 1 light will be gone, 2 rooms and 1 wall will be cut through.');
    expect(floorLossText('Attic', { gone: none, cut: none })).toBe('');
  });
});

describe('lossText', () => {
  it('counts what goes and what is cut through', () => {
    expect(lossText({ gone: { ...none, objects: 14, lights: 2 }, cut: none })).toBe('Cuts off 14 objects and 2 lights.');
    expect(lossText({ gone: { ...none, objects: 1 }, cut: { ...none, rooms: 1, walls: 3, paths: 1 } }))
      .toBe('Cuts off 1 object. Cuts through 1 room, 3 walls and 1 road or river.');
    expect(lossText({ gone: { ...none, lights: 1, paths: 2, areas: 1 }, cut: { ...none, areas: 2 } }))
      .toBe('Cuts off 1 light, 2 roads and rivers and 1 Scatter area. Cuts through 2 Scatter areas.');
  });

  it('names names and notes', () => {
    expect(lossText({ gone: { ...none, names: 1, notes: 3 }, cut: none })).toBe('Cuts off 1 name and 3 notes.');
  });

  it('is empty when nothing is lost', () => {
    expect(lossText({ gone: none, cut: none })).toBe('');
  });
});

describe('sizeNote', () => {
  it('is empty when every export size works', () => {
    expect(sizeNote(57, 40)).toBe('');
  });

  it('names the sizes Roll20 would shrink and those that cannot be exported', () => {
    expect(sizeNote(58, 40)).toBe('Roll20 would shrink this map at 175 pixels per square. Smaller sizes are fine.');
    expect(sizeNote(72, 40)).toBe('Roll20 would shrink this map at 140 or 175 pixels per square. 70 is fine.');
    expect(sizeNote(94, 40)).toBe('At 175 pixels per square this map is too large to export, and at 140 Roll20 would shrink it. 70 is fine.');
  });

  it('goes by the longer side', () => {
    expect(sizeNote(10, 72)).toBe(sizeNote(72, 10));
    expect(sizeNote(100, 100)).toBe(sizeNote(94, 40));
  });
});
