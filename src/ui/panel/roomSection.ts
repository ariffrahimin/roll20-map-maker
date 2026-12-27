import { setRoofMaterial, setWallLook } from '../../model/commands';
import { floorOf, roofOf, setFloor, setRoof } from '../../model/roomSettings';
import type { WholeRooms } from '../../model/wholeRooms';
import type { Command } from '../../model/history';
import { ROOF_LABELS, ROOF_MATERIALS, roofGroupById, roofGroups, type RoofMaterial } from '../../model/roofs';
import { lookOf, type WallLook } from '../../model/wallLook';
import { h } from '../dom';
import { roofsLayer } from '../../model/layers';
import type { Placed } from '../../model/placeItems';
import { groundOptions, roofOptions, turnRow, wallLookRows, type Panel } from './fields';
import { deleteAll, kindsAmong, summaryOf, trapNoteFor } from './pickedParts';

/** Rooms picked whole, with what else is picked: their floor, roof and the walls around them. */
export function roomSection(p: Panel, { rooms, squares, walls }: WholeRooms, ids: string[]): HTMLElement {
  const { app } = p;
  /** One step that leaves `keep` picked. A notice, or nothing to change, puts back what the choice showed. */
  const change = (c: Omit<Extract<Placed, { command: Command }>, 'ids'> | { notice: string } | null, keep = app.selected()) => {
    if (!c || !app.applyPlaced('notice' in c ? c : { ...c, ids: keep })) p.render();
  };
  /** A list showing what the rooms have now, also when that is none of `options`, and "Mixed" when they differ. */
  const choice = (key: string, now: string, options: HTMLElement[], pick: (v: string) => void) => {
    const known = options.some((o) => (o as HTMLOptionElement).value === now);
    const select = h('select', { dataset: { [key]: '' } }, known ? null : h('option', { value: now, disabled: true }, now === 'mixed' ? 'Mixed' : now ? 'Missing image' : 'Not showing'), ...options);
    select.value = now;
    select.addEventListener('change', () => pick(select.value));
    return select;
  };
  const floor = choice('roomFloorNow', floorOf(app.doc, squares) ?? '', groundOptions(app), (v) => {
    const c = setFloor(app.doc, squares, v);
    change(c && 'command' in c ? { command: c.command, ground: [{ rect: c.rect, layer: c.layer }] } : c);
  });
  const roof = choice('roomRoofNow', roofOf(app.doc, squares) ?? '', roofOptions(), (v) => {
    const c = setRoof(app.doc, squares, (v || null) as RoofMaterial | null);
    change(c && 'do' in c ? { command: c, ground: [], ...(roofsLayer(app.doc).hidden && { roofsHidden: true as const }) } : c,
      // A picked roof may join a neighbour's under the same id: Delete would take that one too.
      app.selected().filter((id) => !id.startsWith('roof:')));
  });
  const looks = app.doc.walls.filter((w) => walls.includes(w.id)).map(lookOf);
  const has = (patch: Partial<WallLook>) => looks.every((l) => l.style === (patch.style ?? l.style) && l.thickness === (patch.thickness ?? l.thickness));
  const [{ style, thickness }] = looks;
  const span = (of: number[]) => Math.max(...of) - Math.min(...of) + 1;
  return h('section', {}, h('h2', {}, rooms.length > 1 ? `${rooms.length} rooms` : 'Room'),
    rooms.length > 1 ? null : h('p', { dataset: { roomSize: '' } }, `${span(squares.map((s) => s.x))} × ${span(squares.map((s) => s.y))} squares`),
    summaryOf(kindsAmong(p, ids)),
    trapNoteFor(p, ids),
    h('label.field', {}, h('span', {}, 'Floor'), floor),
    h('label.field', {}, h('span', {}, 'Roof'), roof),
    ...wallLookRows(p, { ...(has({ style }) && { style }), ...(has({ thickness }) && { thickness }) }, (patch) => { if (!has(patch)) change({ command: setWallLook(walls, patch), ground: [] }); }),
    turnRow(p),
    deleteAll(p, ids));
}

/** Picked roofs. */
export function roofSection(p: Panel, roofIds: string[]): HTMLElement {
  const { app } = p;
  const groups = roofIds.map((id) => roofGroupById(app.doc, id)!);
  const material = h('select', { dataset: { roofMaterial: '' } }, ...ROOF_MATERIALS.map((m) => h('option', { value: m }, ROOF_LABELS[m])));
  material.value = groups[0].material;
  material.addEventListener('change', () => {
    const c = setRoofMaterial(app.doc, roofIds, material.value as RoofMaterial);
    if (!c) return;
    app.history.apply(c);
    // A roof that now matches its neighbour joins it, and the joined roof may go by another id: keep it selected.
    const firsts = groups.map((g) => g.squares[0]);
    app.select(roofGroups(app.doc).filter((g) => firsts.some((i) => g.squares.includes(i))).map((g) => g.id));
    app.refresh();
    p.render();
  });
  return h('section', {}, h('h2', {}, roofIds.length > 1 ? `${roofIds.length} roofs` : 'Roof'),
    h('label.field', {}, h('span', {}, 'Material'), material),
    h('button.danger', { type: 'button', dataset: { action: 'remove-roof' }, onclick: () => {
      const c = setRoofMaterial(app.doc, roofIds, null);
      if (c) p.apply(c);
      app.select([]);
    } }, roofIds.length > 1 ? 'Remove roofs' : 'Remove roof'));
}
