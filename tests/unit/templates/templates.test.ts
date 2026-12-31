import { describe, expect, it } from 'vitest';
import { createMap } from '../../../src/model/mapDoc';
import { TEMPLATES, floorsFromChoice, mapFromChoice, templateById, type MapTemplate } from '../../../src/templates/templates';
import { buildUvtt } from '../../../src/export/uvtt';
import { objectOutlines } from '../../../src/model/buildingOutlines';
import { roofsLayer } from '../../../src/model/layers';
import { matching, waysOf } from '../../../src/model/stairs';
import { roofGroups } from '../../../src/model/roofs';
import { segmentsOf } from '../../../src/model/geometry';
import { starterVersions, STARTER_PROPS, STARTER_RUGS, STARTER_TEXTURES, STARTER_UNDER } from '../../../src/assets/starterArt';
import { FURNITURE } from '../art/furnitureSet';
import { OUTDOORS } from '../art/outdoorSet';
import { distToSegment } from '../../../src/model/geometry';
import { smoothPath } from '../../../src/model/pathGeometry';
import { caveShape, distanceAt } from '../../../src/model/caveShape';
import type { WallSegment } from '../../../src/model/geometry';
import type { MapDoc, PaintLayer, Vec2 } from '../../../src/model/types';

const IDS = [
  'millbrook', 'greywatch-keep', 'crossing-inn', 'under-hollow',
  'forest-crossroads', 'snowbound-watchtower', 'oasis-ruins', 'bog-hut', 'sunken-crypt', 'glimmer-cave', 'ashdown-manor', 'alder-bridge',
];

/** Can someone walk from one point to another over room squares, with the doors in `shut` closed? */
function reaches(doc: MapDoc, from: Vec2, to: Vec2, shut: WallSegment[]): boolean {
  const { width: w } = doc, ids = doc.rooms!.ids;
  const solid = [...doc.walls.flatMap(segmentsOf).filter((s) => s.kind !== 'door'), ...shut];
  /** Does the step between neighbouring square centres p and q cross a wall? */
  const blocked = (p: Vec2, q: Vec2) => solid.some(({ a, b }) => {
    const x = (p.x + q.x) / 2, y = (p.y + q.y) / 2;
    return p.y === q.y
      ? a.x === b.x && a.x === x && Math.min(a.y, b.y) < y && Math.max(a.y, b.y) > y
      : a.y === b.y && a.y === y && Math.min(a.x, b.x) < x && Math.max(a.x, b.x) > x;
  });
  const at = (p: Vec2) => Math.floor(p.y) * w + Math.floor(p.x);
  const seen = new Set([at(from)]), queue = [at(from)];
  for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
    if (i === at(to)) return true;
    const p = { x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 };
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q = { x: p.x + dx, y: p.y + dy };
      if (q.x < 0 || q.y < 0 || q.x > w || q.y > doc.height || !ids[at(q)] || seen.has(at(q)) || blocked(p, q)) continue;
      seen.add(at(q));
      queue.push(at(q));
    }
  }
  return false;
}

/** Can someone walk from one point to another through the cave, keeping 0.4 squares off the rock? */
function caveReaches(doc: MapDoc, from: Vec2, to: Vec2): boolean {
  const s = caveShape(doc)!, N = 4, w = doc.width * N, at = (p: Vec2) => Math.floor(p.y * N) * w + Math.floor(p.x * N);
  const open = (i: number) => distanceAt(s, { x: ((i % w) + 0.5) / N, y: (Math.floor(i / w) + 0.5) / N }) > 0.4;
  const seen = new Set([at(from)]), queue = [at(from)];
  for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
    if (i === at(to)) return true;
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= w * doc.height * N || seen.has(j) || !open(j)) continue;
      seen.add(j);
      queue.push(j);
    }
  }
  return false;
}
/** The longest run of cave along the map's border, in squares. */
function mouthWidth(doc: MapDoc): number {
  const s = caveShape(doc)!, { width: w, height: h } = doc, step = 0.125;
  let best = 0;
  for (const [n, p] of [[w, (t: number) => ({ x: t, y: 0.05 })], [w, (t: number) => ({ x: t, y: h - 0.05 })], [h, (t: number) => ({ x: 0.05, y: t })], [h, (t: number) => ({ x: w - 0.05, y: t })]] as [number, (t: number) => Vec2][]) {
    for (let t = step / 2, run = 0; t < n; t += step) {
      run = distanceAt(s, p(t)) > 0 ? run + step : 0;
      best = Math.max(best, run);
    }
  }
  return best;
}

describe('template list', () => {
  it('ids and names', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(IDS);
    expect(templateById('greywatch-keep')?.name).toBe('Greywatch Keep');
    expect(templateById('nope')).toBeUndefined();
  });

  it('sizes: the long side 24 to 32 squares, the short side at least 16', () => {
    for (const t of TEMPLATES) {
      expect(Math.max(t.width, t.height), t.id).toBeGreaterThanOrEqual(24);
      expect(Math.max(t.width, t.height), t.id).toBeLessThanOrEqual(32);
      expect(Math.min(t.width, t.height), t.id).toBeGreaterThanOrEqual(16);
    }
  });
});

/** Each template's maps: what opens, and the other floors of a building. */
const MAPS = TEMPLATES.flatMap((t) => {
  const floors = () => { const { above = [], below = [] } = t.others?.() ?? {}; return [...above, ...below]; };
  return [{ id: t.id, t, build: t.build }, ...floors().map((_, i) => ({ id: `${t.id}, floor ${i + 2}`, t, build: () => floors()[i] }))];
});

describe.each(MAPS)('$id', ({ t, build }) => {
  const doc = build();
  const within = (p: { x: number; y: number }, m = 0) => p.x >= -m && p.y >= -m && p.x <= doc.width + m && p.y <= doc.height + m;

  it('builds a map of its stated size and name', () => {
    expect(doc.width).toBe(t.width);
    expect(doc.height).toBe(t.height);
    expect(doc.name.startsWith(t.name)).toBe(true);
  });

  it('everything is on the map', () => {
    for (const o of doc.objects) expect(within(o.pos), `${o.asset} at ${o.pos.x},${o.pos.y}`).toBe(true);
    for (const l of doc.lights) expect(within(l.pos)).toBe(true);
    for (const w of doc.walls) for (const p of w.points) expect(within(p), `wall ${w.id} ${p.x},${p.y}`).toBe(true);
    for (const p of doc.paths ?? []) for (const q of p.points) expect(within(q, 1), `path ${p.id} ${q.x},${q.y}`).toBe(true);
  });

  it('uses only starter art', () => {
    const textures = new Set<string>(STARTER_TEXTURES.map((k) => `starter:${k}`));
    for (const o of doc.objects) expect(o.asset.slice(8) in STARTER_PROPS && o.asset.startsWith('starter:'), o.asset).toBe(true);
    for (const a of doc.scatter ?? []) for (const p of a.picks) expect(p.asset.slice(8) in STARTER_PROPS, p.asset).toBe(true);
    for (const p of doc.paths ?? []) expect(textures.has(p.texture), p.texture).toBe(true);
    for (const l of doc.layers) {
      if (l.kind !== 'paint' || !(l as PaintLayer).ground) continue;
      for (const s of (l as PaintLayer).ground!.slots) if (s !== null) expect(textures.has(s), s).toBe(true);
    }
  });

  it('Roll20 gets its doors, windows and lights', () => {
    const u = buildUvtt(doc, '', 70);
    const openings = doc.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door' || s.kind === 'window');
    expect(u.portals.length).toBe(openings.length);
    expect(u.lights.length).toBe(doc.lights.length);
    // Walls become sight lines; only the open country of these two has none.
    expect(u.line_of_sight.length > 0).toBe(!['forest-crossroads', 'alder-bridge'].includes(t.id));
  });

  it('is the same map every time', () => {
    expect(build()).toEqual(build());
  });
});

describe('The Crossing Inn', () => {
  const { docs, ground } = floorsFromChoice({ name: 'The Lucky Duck', width: 1, height: 1, template: 'crossing-inn' });
  const [upper, inn, cellar] = docs;
  const at = (doc: MapDoc, a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`);

  it('has three floors, called after the name that was typed, and opens on the ground', () => {
    expect(docs.map((d) => d.name)).toEqual(['The Lucky Duck, upper floor', 'The Lucky Duck', 'The Lucky Duck, cellar']);
    expect(ground).toBe(1);
    expect(floorsFromChoice({ name: 'Mill', width: 1, height: 1, template: 'millbrook' }).docs).toEqual([mapFromChoice({ name: 'Mill', width: 1, height: 1, template: 'millbrook' })]);
    expect(floorsFromChoice({ name: 'Blank', width: 7, height: 5 }).docs.map((d) => [d.name, d.width, d.height])).toEqual([['Blank', 7, 5]]);
  });

  it("a building's floors keep the names they have after it, whatever the GM calls it", () => {
    const floor = (name: string) => createMap({ name, width: 6, height: 5 });
    const temple: MapTemplate = {
      id: 'pack:x:temple', name: 'The Temple', blurb: '', width: 6, height: 5, build: () => floor('The Temple'),
      others: () => ({ above: [floor('The Temple, roof'), floor('Bell tower')], below: [floor('The Temple, tomb, east'), floor('The Temple, ')] }),
    };
    const { docs, ground } = floorsFromChoice({ name: 'Lost Temple', width: 1, height: 1, template: temple.id }, [temple]);
    expect([docs.map((d) => d.name), ground]).toEqual([['Lost Temple, second upper floor', 'Lost Temple, roof', 'Lost Temple', 'Lost Temple, tomb, east', 'Lost Temple, lower cellar'], 2]);
  });

  it('every stair leads to one that leads back', () => {
    for (const [doc, stairs] of [[upper, 1], [inn, 2], [cellar, 1]] as const) {
      const found = doc.objects.flatMap((o) => waysOf(o.asset).map((way) => ({ o, way })));
      expect(found).toHaveLength(stairs);
      for (const { o, way } of found) {
        const there = docs[docs.indexOf(doc) + (way === 'above' ? -1 : 1)], to = matching(doc, o, there, way);
        expect(to, `${o.asset} on ${doc.name}`).not.toBeNull();
        expect(matching(there, to!, doc, way === 'above' ? 'below' : 'above')).toBe(o);
      }
    }
  });

  it('has three bedrooms on a landing upstairs, on the walls of the floor below', () => {
    const { ids } = upper.rooms!, stairs = at(upper, 'stairs-down')[0].pos, doors = upper.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door');
    expect([doors.length, at(upper, 'bed').length + at(upper, 'double-bed').length]).toEqual([3, 3]);
    for (let i = 0; i < ids.length; i++) {
      const p = { x: (i % 24) + 0.5, y: Math.floor(i / 24) + 0.5 }, inside = p.x > 9 && p.x < 17 && p.y > 7 && p.y < 13;
      expect(ids[i] > 0, `square ${i}`).toBe(inside);
      if (inside) expect(reaches(upper, { x: stairs.x + 0.5, y: stairs.y - 0.5 }, p, []), `square ${i}`).toBe(true);
    }
    expect(upper.walls.flatMap(segmentsOf).filter((s) => s.kind === 'window').length).toBeGreaterThanOrEqual(4);
  });

  it('has a store room and a small cave below, both within reach of the steps', () => {
    const s = caveShape(cellar)!, steps = at(cellar, 'stairs-up')[0].pos;
    expect(cellar.cave!.fill).toBe(true);
    expect(cellar.rooms!.ids.filter(Boolean)).toHaveLength(6 * 5);
    expect(caveReaches(cellar, at(cellar, 'crystals')[0].pos, { x: 14.6, y: 10 })).toBe(true);
    expect(cellar.walls.flatMap(segmentsOf).filter((w) => w.kind === 'opening').some((w) => w.a.x === 15 && w.b.x === 15)).toBe(true);
    expect(cellar.rooms!.ids[Math.floor(steps.y) * 24 + Math.floor(steps.x)]).toBeGreaterThan(0);
    for (const o of [...cellar.objects, ...cellar.lights]) expect(cellar.rooms!.ids[Math.floor(o.pos.y) * 24 + Math.floor(o.pos.x)] > 0 || distanceAt(s, o.pos) > 0.2, `${o.id} at ${o.pos.x},${o.pos.y}`).toBe(true);
  });

  it('nothing stands in anything else, in a wall or in a doorway', () => {
    for (const doc of [upper, cellar]) {
      const solid = doc.objects.filter((o) => !STARTER_RUGS.has(o.asset)), segs = doc.walls.flatMap(segmentsOf);
      solid.forEach((o, i) => solid.slice(i + 1).forEach((q) => expect(Math.hypot(o.pos.x - q.pos.x, o.pos.y - q.pos.y), `${o.asset} and ${q.asset} at ${q.pos.x},${q.pos.y}`).toBeGreaterThanOrEqual(0.6)));
      for (const o of solid) {
        for (const s of segs) expect(distToSegment(o.pos, s.a, s.b), `${o.asset} at ${o.pos.x},${o.pos.y}`).toBeGreaterThanOrEqual(s.kind === 'door' || s.kind === 'opening' ? 1 : 0.4);
        if (starterVersions(o.asset) > 1) expect(o.variant, o.asset).toBeDefined();
      }
      expect(doc.lights.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps its ground floor but for the ways up and down, and a roof that is hidden', () => {
    expect([at(inn, 'stairs-up')[0].pos, at(inn, 'trapdoor')[0].pos]).toEqual([{ x: 10, y: 12 }, { x: 18.4, y: 10.6 }]);
    expect(inn.objects.filter((o) => o.pos.x < 11 && o.pos.y > 11 && o.pos.x > 9 && o.pos.y < 13).map((o) => o.asset)).toEqual(['starter:stairs-up']);
    expect(roofGroups(inn).map((g) => g.squares.length)).toEqual([4 * 5]);
    expect(roofsLayer(inn).hidden).toBe(true);
    expect(inn.objects.length).toBe(30 - 3 + 2);
  });
});

describe('template contents', () => {
  const materials = (id: string) => roofGroups(templateById(id)!.build()).map((g) => g.material).sort();

  it('Millbrook has a slate and a thatch roof', () => {
    expect(materials('millbrook')).toEqual(['slate', 'thatch']);
  });

  it('Greywatch Keep has flat and wood roofs and battlements', () => {
    expect(materials('greywatch-keep')).toEqual(expect.arrayContaining(['flat', 'wood']));
    expect(templateById('greywatch-keep')!.build().walls.some((w) => w.style === 'battlement')).toBe(true);
  });

  it("Greywatch Keep's walls meet its towers and gatehouse, so nobody sees past them", () => {
    const doc = templateById('greywatch-keep')!.build(), loops = objectOutlines(doc);
    for (const w of doc.walls.filter((x) => x.style === 'battlement')) {
      for (const p of [w.points[0], w.points[w.points.length - 1]]) {
        const meets = loops.some((l) => {
          // Inside the outline, or on it.
          let inside = false;
          l.slice(1).forEach((b, i) => { const a = l[i]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside; });
          return inside || l.slice(1).some((b, i) => distToSegment(p, l[i], b) < 1e-6);
        });
        expect(meets, `wall end at ${p.x},${p.y}`).toBe(true);
      }
    }
  });

  const kinds = (id: string) => templateById(id)!.build().walls.flatMap(segmentsOf).map((s) => s.kind);

  it('Snowbound Watchtower and Bog Hut each have one roofed hut with a door', () => {
    for (const id of ['snowbound-watchtower', 'bog-hut']) {
      expect(roofGroups(templateById(id)!.build()), id).toHaveLength(1);
      expect(kinds(id), id).toContain('door');
    }
    expect(kinds('bog-hut')).toContain('window');
  });

  it('Oasis Ruins has broken masonry walls and no rooms', () => {
    const doc = templateById('oasis-ruins')!.build();
    expect(doc.walls.length).toBeGreaterThan(1);
    expect(doc.walls.every((w) => w.style === 'masonry')).toBe(true);
    expect(doc.rooms).toBeUndefined();
  });

  it('The Sunken Crypt has its tombs, traps and pillars, and two ways to the altar', () => {
    const doc = templateById('sunken-crypt')!.build();
    const count = (a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`).length;
    expect(count('stairs-down') + count('stairs-up')).toBeGreaterThanOrEqual(1);
    expect(count('pillar')).toBeGreaterThanOrEqual(4);
    expect(count('sarcophagus')).toBeGreaterThanOrEqual(3);
    expect(count('altar')).toBe(1);
    expect(count('brazier')).toBeGreaterThanOrEqual(2);
    expect(count('spiked-pit')).toBeGreaterThanOrEqual(1);
    expect(count('pressure-plate')).toBeGreaterThanOrEqual(1);
    const stairs = doc.objects.find((o) => o.asset.startsWith('starter:stairs-'))!.pos;
    const altar = doc.objects.find((o) => o.asset === 'starter:altar')!.pos;
    const doors = doc.walls.flatMap(segmentsOf).filter((s) => s.kind === 'door');
    expect(doors.length).toBeGreaterThanOrEqual(3);
    expect(reaches(doc, stairs, altar, [])).toBe(true);
    // Shut every door and there is no way: the walls really are walls.
    expect(reaches(doc, stairs, altar, doors)).toBe(false);
    // Shut the doors on any one side of a room and there is still a way round.
    const side = (d: WallSegment) => (d.a.x === d.b.x ? `x${d.a.x}` : `y${d.a.y}`);
    for (const k of new Set(doors.map(side))) expect(reaches(doc, stairs, altar, doors.filter((d) => side(d) === k)), `doors on ${k}`).toBe(true);
    // Every room can be entered.
    for (let i = 0; i < doc.rooms!.ids.length; i++) {
      if (doc.rooms!.ids[i]) expect(reaches(doc, stairs, { x: (i % doc.width) + 0.5, y: Math.floor(i / doc.width) + 0.5 }, []), `square ${i}`).toBe(true);
    }
  });

  it('Ashdown Manor is furnished in every room, and every room can be reached from the throne', () => {
    const doc = templateById('ashdown-manor')!.build();
    const count = (a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`).length;
    expect(Object.keys(FURNITURE).filter((k) => count(k) > 0).length).toBeGreaterThanOrEqual(20);
    for (const a of ['throne', 'long-table', 'double-bed', 'stove', 'forge']) expect(count(a), a).toBeGreaterThanOrEqual(1);
    expect(roofGroups(doc)).toEqual([]);
    const segs = doc.walls.flatMap(segmentsOf);
    expect(segs.filter((s) => s.kind === 'door').length).toBeGreaterThanOrEqual(7);
    expect(segs.filter((s) => s.kind === 'window').length).toBeGreaterThanOrEqual(6);
    expect(doc.lights.length).toBeGreaterThanOrEqual(5);
    const throne = doc.objects.find((o) => o.asset === 'starter:throne')!.pos;
    for (let i = 0; i < doc.rooms!.ids.length; i++) {
      if (doc.rooms!.ids[i]) expect(reaches(doc, throne, { x: (i % doc.width) + 0.5, y: Math.floor(i / doc.width) + 0.5 }, []), `square ${i}`).toBe(true);
    }
    // Nothing solid stands in anything else, and nothing stands in a doorway.
    const solid = doc.objects.filter((o) => !STARTER_RUGS.has(o.asset));
    solid.forEach((o, i) => solid.slice(i + 1).forEach((q) =>
      expect(Math.hypot(o.pos.x - q.pos.x, o.pos.y - q.pos.y), `${o.asset} and ${q.asset} at ${q.pos.x},${q.pos.y}`).toBeGreaterThanOrEqual(0.6)));
    for (const s of segs.filter((x) => x.kind === 'door')) {
      for (const o of solid) expect(Math.hypot((s.a.x + s.b.x) / 2 - o.pos.x, (s.a.y + s.b.y) / 2 - o.pos.y), `${o.asset} by the door at ${s.a.x},${s.a.y}`).toBeGreaterThanOrEqual(1);
    }
    // Rugs lie under the furniture.
    const top = Math.max(...doc.objects.filter((o) => STARTER_RUGS.has(o.asset)).map((o) => o.z));
    expect(top).toBeLessThan(Math.min(...solid.map((o) => o.z)));
  });

  it('Alder Bridge carries the road over the river, with a camp on the bank and a boat at the jetty', () => {
    const doc = templateById('alder-bridge')!.build();
    const at = (a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`);
    const used = new Set([...doc.objects.map((o) => o.asset), ...doc.scatter!.flatMap((s) => s.picks.map((p) => p.asset))]);
    expect(Object.keys(OUTDOORS).filter((k) => used.has(`starter:${k}`)).length).toBeGreaterThanOrEqual(15);
    for (const a of ['tent', 'campfire', 'gate', 'hay-bale', 'signpost']) expect(at(a).length, a).toBeGreaterThanOrEqual(1);
    for (const a of ['stone-bridge', 'jetty', 'rowboat']) expect(at(a).length, a).toBe(1);
    expect(doc.lights.length).toBeGreaterThanOrEqual(2);
    expect(doc.rooms).toBeUndefined();
    expect(doc.walls).toEqual([]);

    /** How far p is outside the nearest path of a texture (negative when on it), measured to its smooth centre line. */
    const off = (texture: string, p: Vec2) => Math.min(...doc.paths!.filter((q) => q.texture === `starter:${texture}`).map((q) => {
      const line = smoothPath(q.points);
      return Math.min(...line.slice(1).map((b, i) => distToSegment(p, line[i], b))) - q.width / 2;
    }));
    // The bridge spans the river: its ends are on the banks, and on the road.
    const bridge = at('stone-bridge')[0];
    const end = (o: typeof bridge, d: number): Vec2 => {
      const a = (o.rotation * Math.PI) / 180;
      return { x: o.pos.x + Math.cos(a) * d, y: o.pos.y + Math.sin(a) * d };
    };
    expect(off('water', bridge.pos)).toBeLessThan(-1);
    for (const d of [-2.5, 2.5]) {
      expect(off('water', end(bridge, d)), `bridge end ${d}`).toBeGreaterThan(0.2);
      expect(off('dirt', end(bridge, d)), `bridge end ${d}`).toBeLessThan(-0.5);
    }
    // One end of the jetty is on land and the other over the water; the boat floats.
    const jetty = [end(at('jetty')[0], -1.4), end(at('jetty')[0], 1.4)].map((p) => off('water', p)).sort((a, b) => a - b);
    expect(jetty[0]).toBeLessThan(-0.3);
    expect(jetty[1]).toBeGreaterThan(0.2);
    expect(off('water', at('rowboat')[0].pos)).toBeLessThan(-0.5);
    // What stands on the bridge or jetty is above them, nothing else is in the water, and nothing stands in anything else.
    const under = doc.objects.filter((o) => STARTER_UNDER.has(o.asset)), solid = doc.objects.filter((o) => !STARTER_UNDER.has(o.asset));
    expect(Math.max(...under.map((o) => o.z))).toBeLessThan(Math.min(...solid.map((o) => o.z)));
    for (const o of solid) {
      if (o.asset === 'starter:rowboat' || o.asset === 'starter:reeds' || (Math.abs(o.pos.x - bridge.pos.x) < 2.5 && Math.abs(o.pos.y - bridge.pos.y) < 1.5)) continue;
      expect(off('water', o.pos), `${o.asset} at ${o.pos.x},${o.pos.y}`).toBeGreaterThan(0);
    }
    solid.forEach((o, i) => solid.slice(i + 1).forEach((q) =>
      expect(Math.hypot(o.pos.x - q.pos.x, o.pos.y - q.pos.y), `${o.asset} and ${q.asset} at ${q.pos.x},${q.pos.y}`).toBeGreaterThanOrEqual(0.6)));
    // Every piece with versions says which one it is.
    for (const o of doc.objects) if (starterVersions(o.asset) > 1) expect(o.variant, o.asset).toBeDefined();
  });

  it('The Glimmer Cave is all cave, and everything in it can be reached', () => {
    const doc = templateById('glimmer-cave')!.build();
    expect(doc.walls).toEqual([]);
    expect(doc.cave?.fill).toBe(true);
    const s = caveShape(doc)!;
    const at = (a: string) => doc.objects.filter((o) => o.asset === `starter:${a}`);
    for (const [a, n] of [['rock-column', 2], ['crystals', 3], ['mushrooms', 3], ['stalagmites', 2], ['campfire', 1]] as const) expect(at(a).length, a).toBeGreaterThanOrEqual(n);
    expect(doc.paths?.some((p) => p.style === 'stream')).toBe(true);
    // No prop or light stands in rock, and the crystals are joined to the camp by open floor.
    for (const o of [...doc.objects, ...doc.lights]) expect(distanceAt(s, o.pos), `${o.id} at ${o.pos.x},${o.pos.y}`).toBeGreaterThan(0.2);
    for (const o of at('crystals')) expect(caveReaches(doc, at('campfire')[0].pos, o.pos), `${o.pos.x},${o.pos.y}`).toBe(true);
    // The mouth is open at the map's edge, and one can walk in from it.
    expect(mouthWidth(doc)).toBeGreaterThanOrEqual(2);
    // One rock island in the cave: two loops of edge.
    expect(s.edges).toHaveLength(2);
    // Every piece with versions says which one it is.
    for (const o of doc.objects) if (starterVersions(o.asset) > 1) expect(o.variant, o.asset).toBeDefined();
  });
});
