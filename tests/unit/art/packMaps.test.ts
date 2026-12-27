// The finished maps and ready-made rooms that come with an art pack.
import { describe, expect, it } from 'vitest';
import { STARTER_PROPS, STARTER_TEXTURES } from '../../../src/assets/starterArt';
import type { MapDoc } from '../../../src/model/types';
import { HAUNTED_VALLEY } from '../../../tools/art/packs/hauntedValley';
import { castleNightfall } from '../../../tools/art/packs/maps/castleNightfall';
import { hollowChapel } from '../../../tools/art/packs/maps/hollowChapel';
import { HAUNTED_VALLEY_ROOMS } from '../../../tools/art/packs/rooms/hauntedValley';

const PACK = 'pack:haunted-valley:';
const all: [string, () => MapDoc][] = [['The Hollow Chapel', hollowChapel], ['Castle Nightfall', castleNightfall], ...HAUNTED_VALLEY_ROOMS.map((r) => [r.name, r.build] as [string, () => MapDoc])];

describe.each(all)('%s', (name, build) => {
  const doc = build();

  it('is the same every time, with its name', () => {
    expect(doc.name).toBe(name);
    expect(build()).toEqual(doc);
  });

  it('uses only art that exists, in a version that exists', () => {
    for (const o of doc.objects) {
      const piece = HAUNTED_VALLEY.find((p) => p.kind === 'prop' && PACK + p.name === o.asset);
      expect(piece ?? STARTER_PROPS[o.asset.replace('starter:', '')], o.asset).toBeDefined();
      if (piece) expect((o.variant ?? 0) < piece.versions, o.asset).toBe(true);
    }
    const grounds = JSON.stringify(doc.layers).match(/(pack|starter):[a-z0-9:-]+/g) ?? [];
    const known = [...HAUNTED_VALLEY.filter((p) => p.kind === 'texture').map((p) => PACK + p.name), ...STARTER_TEXTURES.map((t) => `starter:${t}`)];
    expect(grounds.filter((g) => !known.includes(g))).toEqual([]);
  });

  it('keeps everything on the map, and has walls, a door and lights', () => {
    for (const { pos } of [...doc.objects, ...doc.lights]) expect(pos.x > 0 && pos.y > 0 && pos.x < doc.width && pos.y < doc.height).toBe(true);
    expect(doc.walls.some((w) => w.kinds.includes('door'))).toBe(true);
    expect(doc.lights.length).toBeGreaterThan(0);
  });
});

it('Haunted Valley comes with two maps and five rooms, which together use most of its pieces', () => {
  expect(HAUNTED_VALLEY_ROOMS).toHaveLength(5);
  const used = new Set(all.flatMap(([, build]) => build().objects.map((o) => o.asset)));
  expect(HAUNTED_VALLEY.filter((p) => p.kind === 'prop' && used.has(PACK + p.name)).length).toBeGreaterThan(60);
});
