import { describe, expect, test } from 'vitest';
import { clipOfMap, pasteBy } from '../../../src/model/clipboard';
import { placeOpening, setSegmentKind } from '../../../src/model/commands';
import { layerSummary, wallsLayer } from '../../../src/model/layers';
import { createMap } from '../../../src/model/mapDoc';
import { closeOpening, openingById, openingId, slideOpeningTo } from '../../../src/model/openings';
import { turnItems } from '../../../src/model/turnItems';
import type { MapDoc, WallStyle } from '../../../src/model/types';
import { clipWall } from '../../../src/model/wallClip';
import { MapBuilder } from '../../../src/templates/builder';
import { checkRooms, snapshot, wall } from './items';

let n = 0;
const nextId = () => `new-${n++}`;
const secrets = (doc: MapDoc) => doc.walls.flatMap((w) => w.kinds.flatMap((k, i) => (k === 'secret' ? [openingId(w, i)] : [])));
/** The walls whatever their order, ids and direction. */
const shape = (doc: MapDoc) => doc.walls.map((w) => {
  const there = w.points.map((p) => `${p.x},${p.y}`), back = [...there].reverse();
  return `${w.style}/${w.thickness}/${!!w.room}/${[`${there.join(' ')}|${w.kinds.join(' ')}`, `${back.join(' ')}|${[...w.kinds].reverse().join(' ')}`].sort()[0]}`;
}).sort();

/** Two rooms side by side, a bent wall, one over a room's side and a slanted one; with secret doors in all of them, or without. */
function built(style: WallStyle, doors: boolean): MapDoc {
  const b = new MapBuilder('S', 20, 20, 'grass').room(2, 2, 7, 7, { style }).room(8, 2, 13, 7, { style })
    .wall([[2, 12], [12, 12], [12, 18]], style).wall([[14, 2], [14, 8]], style).wall([[1, 19], [9, 15]], style);
  if (doors) b.opening('secret', 8, 4.5).opening('secret', 2, 6.5).opening('secret', 5.5, 12).opening('secret', 12, 15.5).opening('secret', 14, 5.5).opening('secret', 5, 17);
  return b.doc;
}

describe('a secret door', () => {
  test('is placed, found, slid and closed as a door is', () => {
    const doc = createMap({ width: 12, height: 12 });
    doc.walls = [wall('w', [0, 2], [8, 2])];
    const place = placeOpening('w', 0, { x: 3, y: 2 }, { x: 4, y: 2 }, 'secret');
    expect(place.label).toBe('Make secret door');
    place.do(doc);
    const id = 'opening:w@3.5,2';
    expect(openingById(doc, id)).toMatchObject({ kind: 'secret', index: 1 });
    expect(slideOpeningTo(doc, id, { x: 2, y: 0 }, false)).toMatchObject({ id: 'opening:w@5.5,2' });
    const close = closeOpening(doc, id, nextId)!;
    expect(close.label).toBe('Delete secret door');
    close.do(doc);
    expect(doc.walls).toEqual([wall('w', [0, 2], [8, 2])]);
    expect(setSegmentKind('w', 0, 'door').label).toBe('Make door');
  });

  test.each(['wood', 'battlement', 'masonry', 'rough', 'plain'] as const)('leaves no trace in the walls when it is closed: %s', (style) => {
    const doc = built(style, true), before = snapshot(doc), open = { ...doc };
    expect(secrets(open)).toHaveLength(6);
    for (let [id] = secrets(open); id; [id] = secrets(open)) closeOpening(open, id, nextId)!.do(open);
    expect(shape(open)).toEqual(shape(built(style, false)));
    expect(snapshot(doc)).toEqual(before);
  });

  test('stays when a room is made beside it, when the wall is cut or turned, and in a copy', () => {
    const b = new MapBuilder('S', 20, 20, 'grass').room(2, 2, 5, 5).opening('secret', 6, 4.5);
    b.room(6, 2, 9, 5);
    expect(secrets(b.doc).map((id) => id.split('@')[1])).toEqual(['6,4.5']);
    checkRooms(b.doc);
    const w = b.doc.walls.find((x) => x.kinds.includes('secret'))!;
    expect(clipWall(w, 20, 4.5, nextId).flatMap((x) => x.kinds)).toContain('secret');
    const turned = turnItems(b.doc, b.doc.walls.map((x) => x.id), 'right', nextId);
    if (!turned || 'notice' in turned) throw new Error('not turned');
    turned.command.do(b.doc);
    expect(secrets(b.doc)).toHaveLength(1);
    const to = createMap({ width: 20, height: 20 }), copy = pasteBy(to, clipOfMap(b.doc)!, { x: 3, y: 3 }, { objects: 'objects', paint: 'base' }, nextId);
    if ('notice' in copy) throw new Error(copy.notice);
    copy.command.do(to);
    expect(secrets(to)).toHaveLength(1);
  });

  test('is counted by itself in the Layers list', () => {
    const doc = createMap({ width: 12, height: 12 });
    doc.walls = [{ ...wall('w', [0, 1], [1, 1], [2, 1], [3, 1], [4, 1]), kinds: ['door', 'secret', 'wall', 'secret'] }];
    expect(layerSummary(doc, wallsLayer(doc))).toBe('1 wall · 1 door · 2 secret doors');
  });
});
