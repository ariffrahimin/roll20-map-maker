import { describe, expect, test } from 'vitest';
import { buildUvtt, serializeUvtt, type UvttFile } from '../../../src/export/uvtt';
import { distToSegment } from '../../../src/model/geometry';
import { createMap } from '../../../src/model/mapDoc';
import { emptyMask } from '../../../src/model/scatterMask';
import { doorsMap, hasSecrets, playersMap, secretPieces, secretsMap, secretsOf } from '../../../src/model/secrets';
import type { MapDoc, ObjectsLayer, Vec2, WallStyle } from '../../../src/model/types';
import { MapBuilder } from '../../../src/templates/builder';
import { crate, name, note, path, snapshot } from './items';

const gmLayer = (more: Partial<ObjectsLayer> = {}): ObjectsLayer => ({ id: 'gm', kind: 'objects', name: 'GM only', gm: true, ...more });
const area = (doc: MapDoc, id: string, layer: string) => ({ id, preset: 'forest' as const, picks: [], density: 1, sizeMin: 1, sizeMax: 1, seed: 1, mask: emptyMask(doc), layer });
/** Two rooms side by side and a wall drawn over the second one's far side, beside a cave; with secrets, or as if they had never been. */
function map(secrets: boolean, style: WallStyle = 'masonry'): MapDoc {
  const b = new MapBuilder('S', 24, 16, 'grass').room(2, 2, 6, 6, { style, roof: 'thatch' }).room(7, 2, 11, 6, { style }).wall([[12, 2], [12, 7]], style).wall([[2, 10], [8, 14]], style).opening('door', 4.5, 7).opening('window', 2, 4.5).cave([[14, 4.5], [18, 5]], 5);
  if (secrets) b.opening('secret', 7, 4.5).opening('secret', 12, 4.5).opening('secret', 5, 12);
  const { doc } = b;
  doc.objects = [crate('crate', 4, 4, { layer: 'objects' })];
  doc.paths = [{ ...path('road', [1, 9], [20, 9]), layer: 'objects' }];
  doc.scatter = [area(doc, 'wood', 'objects')];
  if (secrets) {
    doc.layers.splice(2, 0, gmLayer());
    doc.objects.push(crate('trap', 5, 5, { asset: 'starter:spiked-pit', layer: 'gm' }), crate('pillar', 9, 4, { asset: 'starter:pillar', layer: 'gm' }));
    doc.paths.push({ ...path('tunnel', [3, 3], [9, 3]), layer: 'gm' });
    doc.scatter.push(area(doc, 'moss', 'gm'));
  }
  return doc;
}
/** The map for comparing: walls without ids, in one order and direction. */
const plain = (doc: MapDoc) => {
  const { walls, ...rest } = snapshot(doc) as MapDoc;
  const line = (w: MapDoc['walls'][number]) => {
    const f = w.points.map((p) => `${p.x},${p.y}`);
    return `${w.style}/${w.thickness}/${!!w.room}/${[`${f.join(' ')}|${w.kinds.join(' ')}`, `${[...f].reverse().join(' ')}|${[...w.kinds].reverse().join(' ')}`].sort()[0]}`;
  };
  return { ...rest, walls: walls.map(line).sort() };
};
const onLine = (f: UvttFile, p: Vec2) => f.line_of_sight.some((l) => l.slice(1).some((b, i) => distToSegment(p, l[i], b) < 1e-6));
/** Points every 0.05 squares along the lines of `f` that no line of `g` passes. */
const beyond = (f: UvttFile, g: UvttFile) => f.line_of_sight.flatMap((l) => l.slice(1).flatMap((b, i) => {
  const a = l[i], n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.05));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
})).filter((p) => !onLine(g, p));
const linesOver = (f: UvttFile, p: Vec2) => f.line_of_sight.filter((l) => l.slice(1).some((b, i) => distToSegment(p, l[i], b) < 1e-6));

describe("the players' map", () => {
  test.each(['wood', 'battlement', 'masonry', 'rough', 'plain'] as const)('is the map as if it never had secrets: %s', (style) => {
    const doc = map(true, style), before = snapshot(doc), players = playersMap(doc);
    expect(plain(players)).toEqual(plain(map(false, style)));
    expect(snapshot(doc)).toEqual(before);
    for (const made of [players, doorsMap(doc)]) expect(JSON.stringify([made.layers.map(({ id, name, kind }) => [id, name, kind]), made.walls, made.objects, made.paths, made.scatter])).not.toMatch(/secret|gm/i);
  });

  test('keeps the walls in their order', () => {
    const order = (doc: MapDoc) => doc.walls.map((w) => [w.points[0], w.points.at(-1)]);
    expect(order(playersMap(map(true)))).toEqual(order(map(false)));
  });

  test('of a map without secrets is equal to it', () => {
    const doc = map(false);
    expect(snapshot(playersMap(doc))).toEqual(snapshot(doc));
    expect(snapshot(doorsMap(doc))).toEqual(snapshot(doc));
    expect(secretsOf(doc)).toEqual({ doors: 0, layers: [], notes: 0 });
  });

  test('leaves out what counts as on the GM\'s layer without naming one, also when no object layer is left', () => {
    const doc = createMap({ width: 8, height: 8 });
    doc.layers = [doc.layers[0], gmLayer(), ...doc.layers.slice(2)];
    doc.objects = [crate('trap', 3, 3)];
    expect(playersMap(doc).objects).toEqual([]);
    doc.layers.splice(2, 0, { id: 'top', kind: 'objects', name: 'Top' });
    doc.objects.push(crate('crate', 4, 4, { layer: 'top' }));
    expect(playersMap(doc).objects.map((o) => o.id)).toEqual(['crate']);
  });
});

test('secrets are counted by door and by layer, without hidden layers', () => {
  const doc = map(true);
  doc.layers.push(gmLayer({ id: 'more', name: 'Notes' }), gmLayer({ id: 'off', name: 'Off', hidden: true }));
  doc.objects.push(crate('x', 1, 1, { layer: 'off' }));
  expect(secretsOf(doc)).toEqual({ doors: 3, layers: [{ name: 'GM only', things: 4 }, { name: 'Notes', things: 0 }], notes: 0 });
  // The same place in two walls that lie on each other is one door.
  doc.walls.push({ ...doc.walls.find((w) => w.kinds.includes('secret') && !w.room)!, id: 'twin' });
  expect(secretsOf(doc).doors).toBe(3);
});

describe("the GM's map", () => {
  test('holds the secrets and nothing else', () => {
    const doc = map(true);
    doc.layers.find((l) => l.kind === 'walls')!.hidden = true;
    doc.layers.push(gmLayer({ id: 'off', name: 'Off', hidden: true }));
    doc.lights.push({ id: 'l', pos: { x: 3, y: 3 }, radius: 3, color: '#ffffff', intensity: 1 });
    const before = snapshot(doc), gm = secretsMap(doc);
    expect([gm.width, gm.height]).toEqual([24, 16]);
    expect(gm.layers.filter((l) => !l.hidden).map((l) => l.id)).toEqual(['gm', 'walls']);
    expect(gm.objects.map((o) => o.id)).toEqual(['trap', 'pillar']);
    expect([gm.paths!.map((p) => p.id), gm.scatter!.map((a) => a.id)]).toEqual([['tunnel'], ['moss']]);
    expect(gm.walls.map((w) => [w.kinds, w.points.length, w.style])).toEqual([[['secret'], 2, 'masonry'], [['secret'], 2, 'masonry'], [['secret'], 2, 'masonry']]);
    expect([gm.lights, gm.rooms, gm.cave]).toEqual([[], undefined, undefined]);
    expect(snapshot(doc)).toEqual(before);
  });
});

describe('in Roll20', () => {
  const PIECES: [Vec2, Vec2][] = [[{ x: 7, y: 4 }, { x: 7, y: 5 }], [{ x: 12, y: 4 }, { x: 12, y: 5 }]];
  test('a secret door is solid wall, a piece of its own and only one', () => {
    const doc = map(true), f = buildUvtt(playersMap(doc), '', 70, secretPieces(doc)), without = buildUvtt(map(false), '', 70);
    expect([beyond(f, without), beyond(without, f)]).toEqual([[], []]);
    expect(f.portals).toEqual(without.portals);
    expect(serializeUvtt(f)).not.toMatch(/secret|gm/i);
    for (const [a, b] of PIECES) {
      const over = linesOver(f, { x: a.x, y: 4.5 });
      expect(over).toHaveLength(1);
      expect([...over[0]].sort((p, q) => p.y - q.y)).toEqual([a, b]);
    }
    expect(linesOver(f, { x: 5, y: 12 })).toHaveLength(1);
    expect(linesOver(f, { x: 5, y: 12 })[0]).toHaveLength(2);
    // The wall beside it stays one line up to it.
    expect(linesOver(f, { x: 7, y: 3 })).toHaveLength(1);
  });

  test('or a closed door', () => {
    const f = buildUvtt(doorsMap(map(true)), '', 70), without = buildUvtt(map(false), '', 70);
    expect(f.portals).toHaveLength(without.portals.length + 3);
    const at = f.portals.filter((p) => Math.abs(p.position.y - 4.5) < 1e-6 && p.position.x > 6);
    expect(at.map((p) => [p.position.x, p.closed]).sort()).toEqual([[12, true], [7, true]].sort());
    expect(linesOver(f, { x: 12, y: 4.5 })).toEqual([]);
  });

  test("the GM's pillar casts no shadow", () => {
    const doc = map(true), seen = (d: MapDoc) => buildUvtt(d, '', 70).line_of_sight.length;
    expect(seen(playersMap(doc))).toBe(seen(map(false)));
    doc.objects.find((o) => o.id === 'pillar')!.layer = 'objects';
    expect(seen(playersMap(doc))).toBeGreaterThan(seen(map(false)));
  });

  test('a real door in the same place stays a door', () => {
    const doc = createMap({ width: 8, height: 8 });
    const w = (id: string, kind: 'door' | 'secret') => ({ id, points: [1, 3, 4, 7].map((x) => ({ x, y: 2 })), kinds: ['wall' as const, kind, 'wall' as const] });
    doc.walls = [w('a', 'door'), w('b', 'secret')];
    const f = buildUvtt(playersMap(doc), '', 70, secretPieces(doc));
    expect(f.portals).toHaveLength(1);
    expect(linesOver(f, { x: 3.5, y: 2 })).toEqual([]);
  });
});

describe('names and notes', () => {
  /** A map with a name and two notes, whose words nothing else has. */
  function told(more: { hidden?: boolean } = {}): MapDoc {
    const doc = map(true);
    doc.names = { items: [name('a', 3, 3, { text: 'Millbrook' })] };
    doc.notes = { items: [note('zugzwang-1', 3, 3, { number: 7331, title: 'Zugzwang', text: 'The Zugzwang is a mimic' }), note('zugzwang-2', 8, 8, { number: 7332 })], ...more };
    return doc;
  }
  const said = (doc: MapDoc) => JSON.stringify(snapshot(doc));

  test('players get the names and nothing of the notes', () => {
    const doc = told(), before = snapshot(doc);
    for (const made of [playersMap(doc), doorsMap(doc), playersMap(told({ hidden: true }))]) {
      expect(made).not.toHaveProperty('notes');
      expect(said(made)).toContain('Millbrook');
      expect(said(made)).not.toMatch(/zugzwang|733|mimic/i);
    }
    expect(snapshot(doc)).toEqual(before);
    for (const f of [buildUvtt(playersMap(doc), '', 70, secretPieces(doc)), buildUvtt(doorsMap(doc), '', 70)]) {
      expect(serializeUvtt(f)).not.toMatch(/zugzwang|733|mimic|millbrook/i);
    }
  });

  test("the GM's picture has the notes and not the names", () => {
    const secrets = secretsMap(told());
    expect(secrets.notes!.items.map((n) => n.number)).toEqual([7331, 7332]);
    expect(secrets).not.toHaveProperty('names');
  });

  test('notes are secrets of the map, unless they are hidden', () => {
    const doc = createMap({ width: 4, height: 4 });
    doc.names = { items: [name('a', 1, 1)] };
    expect(hasSecrets(doc)).toBe(false);
    doc.notes = { items: [note('n', 1, 1), note('m', 2, 2, { number: 2 })] };
    expect(secretsOf(doc)).toEqual({ doors: 0, layers: [], notes: 2 });
    expect(hasSecrets(doc)).toBe(true);
    doc.notes.hidden = true;
    expect(secretsOf(doc).notes).toBe(0);
    expect(hasSecrets(doc)).toBe(false);
  });
});
