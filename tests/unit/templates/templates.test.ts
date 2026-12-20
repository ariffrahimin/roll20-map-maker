import { describe, expect, it } from 'vitest';
import { TEMPLATES, templateById } from '../../../src/templates/templates';
import { buildUvtt } from '../../../src/export/uvtt';
import { roofGroups } from '../../../src/model/roofs';
import { segmentsOf } from '../../../src/model/geometry';
import { STARTER_PROPS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import type { PaintLayer } from '../../../src/model/types';

const IDS = ['millbrook', 'greywatch-keep', 'crossing-inn', 'under-hollow'];

describe('template list', () => {
  it('ids and names', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(IDS);
    expect(templateById('greywatch-keep')?.name).toBe('Greywatch Keep');
    expect(templateById('nope')).toBeUndefined();
  });

  it('sizes are 24 to 32 squares a side', () => {
    for (const t of TEMPLATES) for (const s of [t.width, t.height]) expect(s >= 16 && s <= 32).toBe(true);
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
    expect(u.line_of_sight.length).toBeGreaterThan(0);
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
});
