import { strToU8, zipSync } from 'fflate';
import { createMap } from '../../../src/model/mapDoc';
import type { MapDoc } from '../../../src/model/types';
import { mapEntries } from '../../../src/project/projectFile';

export const picture = (n: number) => new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, n]);

/** A map with one tree of the pack "tiny" on its lawn. */
export function tinyMap(name = 'Glade', asset = 'pack:tiny:tree'): MapDoc {
  const doc = createMap({ name, width: 6, height: 5, baseTexture: 'pack:tiny:lawn' });
  doc.objects.push({ id: 'o1', asset, pos: { x: 2, y: 2 }, rotation: 0, scale: 1, flipX: false, z: 0, variant: 1 });
  return doc;
}

export const under = (dir: string, files: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(files).map(([f, b]) => [`${dir}/${f}`, b]));

/** The files of a small pack that can be read. */
export function tinyFiles() {
  const label: any = {
    format: 1, id: 'tiny', name: 'Tiny pack', version: 1, needs: '0.10.0', blurb: 'A few things.',
    pieces: [
      { id: 'tree', name: 'Tree', category: 'object', w: 2, h: 3, width: 512, height: 768, versions: 2, words: ['oak'] },
      { id: 'lawn', name: 'Lawn', category: 'ground', w: 6, h: 6, width: 1536, height: 1536, versions: 1, flat: true },
    ],
    maps: [{ id: 'glade', name: 'Glade', w: 6, h: 5, blurb: 'A tree.' }],
    rooms: [{ id: 'hut', name: 'Hut', w: 4, h: 3, words: ['cabin'] }],
  };
  const files: Record<string, Uint8Array> = {
    'art/tree.webp': picture(1), 'art/tree-2.webp': picture(2), 'art/lawn.webp': picture(3),
    ...under('maps/glade', mapEntries(tinyMap())), 'maps/glade.webp': picture(4), ...under('rooms/hut', mapEntries(tinyMap('Hut'))), 'cover.webp': picture(5),
  };
  return { label, files };
}

export const FLOORS = { above: 1, below: 2 };
/** Gives the pack's map a floor above it and two below. */
export function withFloors({ label, files }: ReturnType<typeof tinyFiles>): void {
  label.maps[0].floors = FLOORS;
  for (const [level, name] of [[1, 'treetop'], [-1, 'roots'], [-2, 'deep roots']] as const) Object.assign(files, under(`floors/glade/${level}`, mapEntries(tinyMap(`Glade, ${name}`))));
}

/** The same pack as a file, changed by `edit`. */
export function tinyZip(edit: (p: ReturnType<typeof tinyFiles>) => void = () => {}): Uint8Array {
  const p = tinyFiles();
  edit(p);
  return zipSync({ 'pack.json': strToU8(JSON.stringify(p.label)), ...p.files });
}
