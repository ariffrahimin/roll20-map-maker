import { copyPart, needsObjectLayer, pasteBy, type Clip, type Paste } from './clipboard';
import { batch } from './commands';
import { lockedOver } from './floorClip';
import { floorCalled, floorShift, type FloorWay } from './floors';
import type { FloorStep, NewFloor } from './history';
import { floorSquares, list, type Floor, type House, type Piece } from './house';
import { addLayer } from './layerCommands';
import { baseLayer, layerById, type Refusal } from './layers';
import { emptyFloor } from './newFloor';
import { hiddenFloors } from './placeFloor';
import { coversOn, lockedOverOn, noRoomOn, refusedOn, roofsHiddenOn, tookRooms } from './placeHouse';
import { leftBehind } from './placeItems';
import { squaresTaken } from './roomClip';
import { inMap } from './squares';
import { objectsIndex, targetsOf } from './targets';
import type { MapDoc, PaintLayer, Vec2 } from './types';
import { roomsWhole } from './wholeRooms';

/** What a piece leaves out because its layer is hidden or locked. The base ground counts even when it is hidden: a floor has no holes. */
function leftOutOf({ floor: { name, doc }, squares }: Piece): string[] {
  const names = leftBehind(doc, squares, hiddenFloors(doc, squares).filter((l) => l !== baseLayer(doc)));
  return names.length ? [`What is on ${list(names)} was left out on ${name}.`] : [];
}

/** The house in one clip, with the open floor in the hand. `leftOut` as for `copyItems`; `says` names what is on hidden and locked layers, by floor. */
export function copyHouse(h: House): { clip: Clip; leftOut: boolean; says: string[] } {
  const copy = ({ floor: { doc }, ids, rooms, boards }: Piece) => copyPart(doc, ids, rooms.length ? roomsWhole(doc, rooms) : null, boards);
  const open = copy(h.open), others = h.others.map((p) => ({ by: p.floor.level - h.open.floor.level, shift: { ...p.shift }, ...copy(p) }));
  return {
    clip: { ...open.clip, others: others.map(({ by, shift, clip }) => ({ by, shift, clip })) },
    leftOut: open.leftOut || others.some((o) => o.leftOut),
    says: [h.open, ...h.others].flatMap(leftOutOf),
  };
}

/** What to say of the paint of a floor that the clip was set down on, when it doesn't look as it was copied. */
export function saidOfPaint(name: string, doc: MapDoc, clip: Clip, d: Vec2, p: Exclude<Paste, Refusal>): string[] {
  if (!p.ground) return [];
  const over = lockedOver(doc, squaresTaken(clip.rooms, clip.boards, d), layerById(doc, p.ground.layer) as PaintLayer);
  return [...lockedOverOn(name, over.map((l) => l.name)), ...(p.covers ? [coversOn(name)] : [])];
}

/** Pastes on a map that isn't open. A layer that it lacks for what players see is part of the step. */
function pasteOn(doc: MapDoc, clip: Clip, d: Vec2, newId: () => string): Paste {
  const { create, ...to } = targetsOf(doc);
  if (!create || !needsObjectLayer(doc, clip)) return pasteBy(doc, clip, d, to, newId);
  const at = objectsIndex(doc), then: MapDoc = { ...doc, layers: [...doc.layers.slice(0, at), create, ...doc.layers.slice(at)] };
  const p = pasteBy(then, clip.from === doc ? { ...clip, from: then } : clip, d, to, newId);
  return 'notice' in p ? p : { ...p, command: batch(p.command.label, [addLayer(create, at), p.command]) };
}

/**
 * What setting `clip` down moved by `d` does on the floors other than the `open` one; the first refusal of any floor
 * instead. A map without floors is given as one of level 0. Floors that the building lacks are `added`, outwards, those
 * above first. No map changes here.
 */
export function pasteOthers(clip: Clip, d: Vec2, floors: readonly Floor[], open: string, newId: () => string): { steps: FloorStep[]; added: NewFloor[]; says: string[] } | Refusal {
  const here = floors.find((f) => f.id === open);
  if (!here?.doc) throw new Error(`No floor ${open}`);
  const steps: FloorStep[] = [], added: NewFloor[] = [], took: string[] = [], says: string[] = [], others = clip.others ?? [];
  for (const way of ['above', 'below'] satisfies FloorWay[]) {
    const up = way === 'above' ? 1 : -1, far = Math.max(0, ...others.map((o) => o.by * up));
    for (let n = 1; n <= far; n++) {
      const level = here.level + n * up, there = floors.find((f) => f.level === level), other = others.find((o) => o.by === n * up);
      if (there && !other) continue;
      const name = there?.name ?? floorCalled(level);
      if (there && !there.doc) return { notice: `${name} can't be opened` };
      const doc = there?.doc ?? emptyFloor(here.doc, way);
      let command = batch('Paste', []);
      if (other) {
        // It is worked out for the floor it is going to be: open above the ground.
        const as: MapDoc = there || way === 'below' ? doc : { ...doc, floor: { building: 'new', level, open: true } };
        const { shift } = other, to = floorShift(here.doc, doc), step = { x: d.x - shift.x + to.x, y: d.y - shift.y + to.y };
        const part: Clip = clip.cut ? { ...other.clip, cut: true } : other.clip, squares = squaresTaken(part.rooms, part.boards, step);
        if (!squares.every((s) => inMap(doc, s))) return noRoomOn(name);
        const p = pasteOn(as, part, step, newId), on = floorSquares(as);
        if ('notice' in p) return refusedOn(name, p);
        if (squares.some((s) => on[s.y * doc.width + s.x])) took.push(name);
        says.push(...saidOfPaint(name, as, part, step, p));
        if (p.roofsHidden) says.push(roofsHiddenOn(name, doc));
        command = p.command;
      }
      if (there) steps.push({ id: there.id, command });
      else added.push({ doc, way, command });
    }
  }
  return { steps, added, says: [...tookRooms(took), ...says] };
}
