import type { MapDoc, ObjectsLayer, Vec2, Wall } from './types';
import { isGmItem } from './gmLayer';
import { layerContents, objectLayers } from './layers';
import { closeOpening, openingId } from './openings';
import { notesOf } from './texts';

/** A straight piece of wall. */
export type Piece = [Vec2, Vec2];

const NEAR = 0.01;
const near = (p: Vec2, q: Vec2) => Math.hypot(p.x - q.x, p.y - q.y) <= NEAR;

/** The secret doors, each with the wall it is in. Walls that lie on each other can each have one in the same place: that is one door. */
function secretDoors(doc: MapDoc): { wall: Wall; piece: Piece }[] {
  const out: { wall: Wall; piece: Piece }[] = [];
  for (const wall of doc.walls) wall.kinds.forEach((k, i) => {
    if (k !== 'secret') return;
    const a = wall.points[i], b = wall.points[i + 1];
    if (!out.some(({ piece: [p, q] }) => (near(p, a) && near(q, b)) || (near(p, b) && near(q, a)))) out.push({ wall, piece: [a, b] });
  });
  return out;
}

/** Where the secret doors are, each place once. */
export const secretPieces = (doc: MapDoc): Piece[] => secretDoors(doc).map((d) => d.piece);

/** How many secrets an export hides: secret doors, the things on each GM layer that isn't hidden, and the notes unless they are. */
export function secretsOf(doc: MapDoc): { doors: number; layers: { name: string; things: number }[]; notes: number } {
  const layers = objectLayers(doc).filter((l) => l.gm && !l.hidden).map((l) => {
    const c = layerContents(doc, l.id);
    return { name: l.name, things: c.objects.length + c.areas.length + c.paths.length };
  });
  return { doors: secretPieces(doc).length, layers, notes: doc.notes?.hidden ? 0 : notesOf(doc).length };
}

/** Whether an export for the players leaves anything out. */
export function hasSecrets(doc: MapDoc): boolean {
  const { doors, layers, notes } = secretsOf(doc);
  return doors > 0 || notes > 0 || layers.some((l) => l.things > 0);
}

/** What only the GM knows on this map, shown now or hidden. */
export function gmKnows(doc: MapDoc): { notes: boolean; secrets: boolean } {
  const things = objectLayers(doc).filter((l) => l.gm).some((l) => { const c = layerContents(doc, l.id); return c.objects.length + c.areas.length + c.paths.length > 0; });
  return { notes: notesOf(doc).length > 0, secrets: things || doc.walls.some((w) => w.kinds.includes('secret')) };
}

/** A copy without the notes, the GM's layers and what is on them. It shares pictures, ground and things with `doc`. */
function withoutGm(doc: MapDoc): MapDoc {
  const { notes: _notes, ...out }: MapDoc = doc;
  if (!objectLayers(doc).some((l) => l.gm)) return out;
  const open = <T extends { layer?: string }>(list: T[]): T[] => list.filter((x) => !isGmItem(doc, x));
  out.layers = doc.layers.filter((l) => !(l.kind === 'objects' && l.gm));
  out.objects = open(doc.objects);
  if (doc.scatter) out.scatter = open(doc.scatter);
  if (doc.paths) out.paths = open(doc.paths);
  return out;
}

/** The map as the players see it: without the GM's layers and the notes, and every secret door closed up, so that the wall is the one it would be without it. */
export function playersMap(doc: MapDoc): MapDoc {
  const out = withoutGm(doc);
  // Ids that no wall has: closing one door may join walls, and the next one is looked for again.
  let n = 0;
  const newId = () => { let id = ''; do id = `w${n++}`; while (out.walls.some((w) => w.id === id)); return id; };
  for (;;) {
    const w = out.walls.find((x) => x.kinds.includes('secret'));
    if (!w) return out;
    const before = out.walls;
    closeOpening(out, openingId(w, w.kinds.indexOf('secret')), newId)!.do(out);
    // In its old place: where several walls meet, their order decides which two are joined.
    const old = new Set(before), kept = new Set(out.walls), at = before.findIndex((x) => !kept.has(x));
    const made = out.walls.filter((x) => !old.has(x));
    out.walls = before.flatMap((x, i) => [...(i === at ? made : []), ...(kept.has(x) ? [x] : [])]);
  }
}

/** The map as the players get it in Roll20 when secret doors come in as doors there. */
export function doorsMap(doc: MapDoc): MapDoc {
  const walls = doc.walls.map((w) => (w.kinds.includes('secret') ? { ...w, kinds: w.kinds.map((k) => (k === 'secret' ? 'door' : k)) } : w));
  return { ...withoutGm(doc), walls };
}

/** The map's secrets alone: the notes, what is on the GM's layers, and each secret door with its own piece of wall. Nothing else is drawn of it. */
export function secretsMap(doc: MapDoc): MapDoc {
  const gm = <T extends { layer?: string }>(list: T[] = []): T[] => list.filter((x) => isGmItem(doc, x));
  const { rooms: _rooms, cave: _cave, names: _names, floor: _floor, ...rest } = doc;
  return {
    ...rest,
    layers: doc.layers.filter((l) => l.kind !== 'objects' || l.gm).map((l) => {
      const { hidden: _hidden, ...shown } = l;
      return l.kind === 'walls' ? shown as typeof l : (l as ObjectsLayer).gm ? l : { ...l, hidden: true };
    }),
    objects: gm(doc.objects),
    scatter: gm(doc.scatter),
    paths: gm(doc.paths),
    lights: [],
    walls: secretDoors(doc).map(({ wall: { style, thickness }, piece: [a, b] }, i) => ({ id: `secret-${i}`, points: [a, b], kinds: ['secret'], ...(style && { style }), ...(thickness && { thickness }) })),
  };
}
