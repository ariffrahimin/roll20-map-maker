import { batch } from './commands';
import { deleteItems } from './deleteItems';
import type { Command, FloorStep } from './history';
import { floorSquares, list, type House, type Piece } from './house';
import { refusal, type Refusal, roofsLayer, wallsLayer } from './layers';
import { clearFloor } from './placeFloor';
import { placeItems, type Placed } from './placeItems';
import { placementOn, putSquare, type Corner, type Placement } from './placement';
import { inMap, type Square } from './squares';

/** A refusal with the floor it is about. The layer is on another map: there is none here to point at. */
const refusedOn = ({ floor }: Piece, { notice }: Refusal): Refusal => ({ notice: `${notice} on ${floor.name}` });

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
    if (!landed.every((s) => inMap(doc, s))) return { notice: `There is no room for this on ${name}` };
    const there = placeItems(doc, ids, q, newId, piece);
    if (!there) continue;
    if ('notice' in there) return refusedOn(piece, there);
    others.push({ id, command: batch(placed.command.label, [there.command]) });
    if (takesRooms(piece, landed)) took.push(name);
    if (there.stayed) says.push(`What is on ${list(there.stayed)} stayed where it was on ${name}.`);
    if (there.roofsHidden) says.push(`${roofsLayer(doc).name} is hidden on ${name}.`);
  }
  if (took.length) says.unshift(`On ${list(took)} it took the place of other rooms.`);
  return { ...placed, ...(others.length && { others }), ...(says.length && { says }) };
}

/** The corners of the other floors' pieces, in the open map's squares, each with the map it has to stay on: a drag and a turn keep them there. */
export function cornersOf(h: House): Corner[] {
  return h.others.flatMap(({ floor: { doc }, shift, squares }) => {
    const map = { x: 0 - shift.x, y: 0 - shift.y, w: doc.width, h: doc.height };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { x, y } of squares) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
    // Two opposite ones are enough: the box turns by quarters.
    return [{ x: x0 - shift.x, y: y0 - shift.y, map }, { x: x1 - shift.x, y: y1 - shift.y, map }];
  });
}

/** The steps that take the house off its other floors, or why one of them can't. Open floors are open there again; others keep their paint, as when a room is deleted. */
export function deleteOthers(h: House, newId: () => string): FloorStep[] | Refusal {
  const out: FloorStep[] = [];
  for (const piece of h.others) {
    const { floor: { id, doc }, rooms, ids, squares } = piece, commands: Command[] = [];
    const why = rooms.length ? refusal(wallsLayer(doc)) : null, gone = why ?? deleteItems(doc, ids, newId, rooms);
    if (gone && 'notice' in gone) return refusedOn(piece, gone);
    if (gone) commands.push(gone);
    const cleared = doc.floor?.open ? clearFloor(doc, squares) : [];
    if ('notice' in cleared) return refusedOn(piece, cleared);
    commands.push(...cleared);
    if (commands.length) out.push({ id, command: batch('Delete', commands) });
  }
  return out;
}
