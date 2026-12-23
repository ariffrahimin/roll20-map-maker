import { describe, expect, it } from 'vitest';
import { TEMPLATES, templateById } from '../../../src/templates/templates';
import { buildUvtt } from '../../../src/export/uvtt';
import { roofGroups } from '../../../src/model/roofs';
import { segmentsOf } from '../../../src/model/geometry';
import { STARTER_PROPS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import type { WallSegment } from '../../../src/model/geometry';
import type { MapDoc, PaintLayer, Vec2 } from '../../../src/model/types';

const IDS = [
  'millbrook', 'greywatch-keep', 'crossing-inn', 'under-hollow',
  'forest-crossroads', 'snowbound-watchtower', 'oasis-ruins', 'bog-hut', 'sunken-crypt',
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

describe.each(TEMPLATES)('$id', (t) => {
  const doc = t.build();
  const within = (p: { x: number; y: number }, m = 0) => p.x >= -m && p.y >= -m && p.x <= doc.width + m && p.y <= doc.height + m;

  it('builds a map of its stated size and name', () => {
    expect(doc.width).toBe(t.width);
    expect(doc.height).toBe(t.height);
    expect(doc.name).toBe(t.name);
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
    // Walls become sight lines; only the open woods of Forest Crossroads has none.
    expect(u.line_of_sight.length > 0).toBe(t.id !== 'forest-crossroads');
  });

  it('is the same map every time', () => {
    expect(t.build()).toEqual(t.build());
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
});
