import { describe, expect, it } from 'vitest';
import { TEMPLATES, templateById } from '../../../src/templates/templates';
import { buildUvtt } from '../../../src/export/uvtt';
import { roofGroups } from '../../../src/model/roofs';
import { segmentsOf } from '../../../src/model/geometry';
import { STARTER_PROPS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import type { PaintLayer } from '../../../src/model/types';

const IDS = [
  'millbrook', 'greywatch-keep', 'crossing-inn', 'under-hollow',
  'forest-crossroads', 'snowbound-watchtower', 'oasis-ruins', 'bog-hut',
];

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
});
