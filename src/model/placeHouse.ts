import { batch } from './commands';
import { deleteItems } from './deleteItems';
import type { Command, FloorStep } from './history';
import { floorSquares, list, type House, type Piece } from './house';
import { refusal, type Refusal, roofsLayer, wallsLayer } from './layers';
import { clearFloor } from './placeFloor';
import { leftBehind, placeItems, type Placed } from './placeItems';
import { placementOn, putSquare, squaresAround, type Corner, type Placement } from './placement';
import { inMap, type Square } from './squares';
import type { MapDoc } from './types';

/** A refusal with the name of the floor it is about. The layer is on another map: there is none here to point at. */
export const refusedOn = (floor: string, { notice }: Refusal): Refusal => ({ notice: `${notice} on ${floor}` });
export const noRoomOn = (floor: string): Refusal => refusedOn(floor, { notice: 'There is no room for this' });
export const tookRooms = (floors: string[]): string[] => (floors.length ? [`On ${list(floors)} it took the place of other rooms.`] : []);
export const roofsHiddenOn = (floor: string, doc: MapDoc): string => `${roofsLayer(doc).name} is hidden on ${floor}.`;
/** What is said of a locked paint layer that a floor set down lies under. */
export const lockedOverOn = (floor: string, layers: string[]): string[] => layers.map((l) => `${l} is locked on ${floor}, so its paint still lies over the house.`);
/** What is said of a floor set down over its own things. */
export const coversOn = (floor: string): string => `Every open paint layer on ${floor} lies over the things, so its floor covers them.`;

/** What is said of layers whose things a floor keeps. */
const stayedOn = ({ floor }: Piece, layers: string[]): string[] => (layers.length ? [`What is on ${list(layers)} stayed where it was on ${floor.name}.`] : []);

/** Whether rooms, or painted floor on an open floor, that aren't part of the piece lose squares where it lands. */
function takesRooms({ floor: { doc }, squares }: Piece, landed: Square[]): boolean {
  const others = floorSquares(doc), at = (s: Square) => s.y * doc.width + s.x;
  for (const s of squares) others[at(s)] = 0;
  return landed.some((s) => others[at(s)]);
}

/**
 * `placed`, the step on the open floor, with those that put the house's other floors where `p` puts it; the first
 * refusal of any floor instead. No map changes before all of it is worked out.
 */
export function alongWith(placed: Exclude<Placed, Refusal>, h: House, p: Placement, newId: () => string): Placed {
  const others: FloorStep[] = [], took: string[] = [], says: string[] = [];
  for (const piece of h.others) {
    const { floor: { id, name, doc }, shift, squares, ids } = piece, q = placementOn(p, shift), landed = squares.map((s) => putSquare(q, s));
    if (!landed.every((s) => inMap(doc, s))) return noRoomOn(name);
    const there = placeItems(doc, ids, q, newId, piece);
    // The house would come apart without a word.
    if (!there) throw new Error(`Nothing goes along on ${name}`);
    if ('notice' in there) return refusedOn(name, there);
    others.push({ id, command: batch(placed.command.label, [there.command]) });
    if (takesRooms(piece, landed)) took.push(name);
    says.push(...stayedOn(piece, there.stayed ?? []));
    if (there.roofsHidden) says.push(roofsHiddenOn(name, doc));
  }
  says.unshift(...tookRooms(took));
  return { ...placed, ...(others.length && { others }), ...(says.length && { says }) };
}

/** The corners of the other floors' pieces, in the open map's squares, each with the map it has to stay on: a drag and a turn keep them there. */
export function cornersOf(h: House): Corner[] {
  return h.others.flatMap(({ floor: { doc }, shift, squares }) => {
    const map = { x: 0 - shift.x, y: 0 - shift.y, w: doc.width, h: doc.height };
    const { x, y, w, h: high } = squaresAround(squares.flatMap((s) => [s, { x: s.x + 1, y: s.y + 1 }])), left = x - shift.x, top = y - shift.y;
    // Two opposite ones are enough: the box turns by quarters.
    return [{ x: left, y: top, map }, { x: left + w, y: top + high, map }];
  });
}

/**
 * The steps that take the house off its other floors, with what to say of things that stay on hidden and locked layers, or
 * why one of them can't. Open floors are open there again; others keep their paint, as when a room is deleted.
 */
export function deleteOthers(h: House, newId: () => string): { steps: FloorStep[]; says: string[] } | Refusal {
  const steps: FloorStep[] = [], says: string[] = [];
  for (const piece of h.others) {
    const { floor: { id, name, doc }, rooms, ids, squares } = piece, commands: Command[] = [];
    const why = rooms.length ? refusal(wallsLayer(doc)) : null, gone = why ?? deleteItems(doc, ids, newId, rooms);
    if (gone && 'notice' in gone) return refusedOn(name, gone);
    if (gone) commands.push(gone);
    const cleared = doc.floor?.open ? clearFloor(doc, squares) : [];
    if ('notice' in cleared) return refusedOn(name, cleared);
    commands.push(...cleared);
    if (commands.length) steps.push({ id, command: batch('Delete', commands) });
    says.push(...stayedOn(piece, leftBehind(doc, squares, doc.floor?.open ? undefined : [])));
  }
  return { steps, says };
}
