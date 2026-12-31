import { artVersions } from '../../assets/artRules';
import { batch, reorderObjects, setSegmentKind, setWallLook, updateObject, type OrderWay } from '../../model/commands';
import { wholeRooms } from '../../model/wholeRooms';
import { roofGroupById } from '../../model/roofs';
import { openingById, type Opening } from '../../model/openings';
import { versionOf } from '../../model/variants';
import type { MapPath, PlacedObject, ScatterArea, Wall } from '../../model/types';
import { namesOf, notesOf } from '../../model/texts';
import { lookOf } from '../../model/wallLook';
import { h } from '../dom';
import { pictureName } from '../libraryFilter';
import { layerOfItem, objectLayers } from '../../model/layers';
import { moveToLayer } from '../../model/layerCommands';
import type { ActionId } from '../../editor/keymap';
import { choice, numberInput, pickKeys, segmented, shared, turnRow, wallLookRows, type Panel } from './fields';
import { lightSection } from './lightSection';
import { pathSection } from './pathSection';
import { deleteButton, gmButton, kindsAmong, saveButton, summaryOf, trapNote, trapNoteFor } from './pickedParts';
import { floorsPart, roofSection, roomSection } from './roomSection';
import { scatterSection } from './scatterSection';
import { stairsPart } from './stairsPart';
import { nameSection, noteSection } from './textSection';

/** The one selected area, if the selection is exactly one id and it is an area. */
function selectedArea(p: Panel): ScatterArea | null {
  const { app } = p;
  const ids = app.selected();
  return ids.length === 1 ? app.doc.scatter?.find((a) => a.id === ids[0]) ?? null : null;
}

/** The one selected path, if the selection is exactly one id and it is a path. */
function selectedPath(p: Panel): MapPath | null {
  const { app } = p;
  const ids = app.selected();
  return ids.length === 1 ? app.doc.paths?.find((p) => p.id === ids[0]) ?? null : null;
}

/** A picked door, window or opening. */
function openingSection(p: Panel, o: Opening): HTMLElement {
  const kinds: [Opening['kind'], string][] = [['door', 'Door'], ['window', 'Window'], ['opening', 'Opening'], ['secret', 'Secret door']];
  const row = segmented(p, 'openingKind', kinds, o.kind, (v) => { if (v !== o.kind) p.apply(setSegmentKind(o.wallId, o.index, v)); });
  row.classList.add('cols-2');
  return h('section', {}, h('h2', {}, kinds.find(([k]) => k === o.kind)![1]), row,
    deleteButton(p, [o.id]),
    pickKeys(p, { turns: false, sized: false, many: false }));
}

/** A selection of two or more kinds of thing, or of several paths, scatter areas or notes: how many of each, and one Delete for all of it. */
function mixedSection(p: Panel, ids: string[]): HTMLElement | null {
  const { app } = p;
  const kinds = kindsAmong(p, ids);
  const several = (list: { id: string }[] = []) => list.filter((x) => ids.includes(x.id)).length > 1;
  if (kinds.length < 2 && !several(app.doc.paths) && !several(app.doc.scatter) && !several(notesOf(app.doc))) return null;
  const turns = turnRow(p), total = kinds.reduce((sum, [n]) => sum + n, 0);
  return h('section', {}, h('h2', {}, `${total} things selected`),
    summaryOf(kinds),
    trapNoteFor(p, ids),
    turns,
    deleteButton(p, ids),
    pickKeys(p, { turns: !!turns, sized: kinds.some(([, what]) => what === 'object' || what === 'name'), many: true }));
}

/** "Layer": the object layer the selected objects, areas and paths sit on; changing it moves them there (one step). */
function layerField(p: Panel): HTMLElement | null {
  const { app } = p;
  const doc = app.doc, ids = new Set(app.selected());
  const items = [...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])].filter((x) => ids.has(x.id)).map((x) => x.id);
  if (!items.length) return null;
  const on = new Set(items.map((id) => layerOfItem(doc, id)?.id));
  const select = choice('layerSelect', on.size > 1 ? 'mixed' : [...on][0] ?? '', objectLayers(doc).reverse().map((l) => h('option', { value: l.id }, l.name)), (v) => p.apply(moveToLayer(items, v)));
  return h('label.field', {}, h('span', {}, 'Layer'), select);
}

/** Those of `items` still on the map: a value typed in a box is recorded when the box goes, and by then the thing may be gone. */
const still = <T extends { id: string }>(list: readonly { id: string }[], items: T[]): T[] => items.filter((x) => list.some((y) => y.id === x.id));

function objectSection(p: Panel, objs: PlacedObject[]): HTMLElement {
  const { app } = p, [o] = objs, ids = objs.map((x) => x.id), many = objs.length > 1;
  const count = many ? 0 : artVersions(o.asset);
  const step = (d: number) => p.apply(updateObject(o.id, { variant: (versionOf(o.asset, o.id, o.variant) + d + count) % count }));
  const all = (label: string, patch: Partial<PlacedObject>) => {
    const on = still(app.doc.objects, objs);
    if (on.length) p.apply(batch(label, on.map((x) => updateObject(x.id, patch))));
  };
  const round = (deg: number) => ((deg % 360) + 360) % 360;
  const orders: [OrderWay, string, ActionId?][] = [['up', 'Bring forward', 'forward'], ['down', 'Send back', 'backward'], ['top', 'To front'], ['bottom', 'To back']];
  return h('section', {}, h('h2', {}, many ? `${objs.length} objects` : pictureName(app.library, o.asset)),
    count > 1 ? h('div.row', {},
      h('button', { type: 'button', dataset: { objectVersion: 'prev' }, 'aria-label': 'Previous version', onclick: () => step(-1) }, '‹'),
      h('span', { dataset: { objectVersionLabel: '' } }, `Version ${versionOf(o.asset, o.id, o.variant) + 1} of ${count}`),
      h('button', { type: 'button', dataset: { objectVersion: 'next' }, 'aria-label': 'Next version', onclick: () => step(1) }, '›')) : null,
    trapNote(p, objs),
    numberInput('objectAngle', 'Angle (°)', shared(objs, (x) => round(x.rotation)), -360, 360, 15, (v) => all('Rotate', { rotation: round(v) })),
    numberInput('objectSize', 'Size (%)', shared(objs, (x) => x.scale * 100), 10, 2000, 10, (v) => all('Scale', { scale: v / 100 })),
    turnRow(p),
    h('div.order-row', {}, ...orders.map(([way, label, key]) => h('button', {
      type: 'button', dataset: { order: way }, title: key ? app.keys.title(label, key) : label,
      onclick: () => { const c = reorderObjects(app.doc, ids, way); if (c) p.apply(c); },
    }, label))),
    deleteButton(p, ids),
    pickKeys(p, { turns: true, sized: true, many }));
}

function wallSection(p: Panel, walls: Wall[]): HTMLElement {
  const ids = walls.map((w) => w.id), style = shared(walls, (w) => lookOf(w).style), thickness = shared(walls, (w) => lookOf(w).thickness);
  return h('section', {}, h('h2', {}, walls.length > 1 ? `${walls.length} walls` : 'Wall'),
    ...wallLookRows(p, { ...(style !== 'mixed' && { style }), ...(thickness !== 'mixed' && { thickness }) }, (patch) => {
      if ((patch.style ?? style) !== style || (patch.thickness ?? thickness) !== thickness) p.apply(setWallLook(ids, patch));
    }),
    turnRow(p),
    deleteButton(p, ids),
    pickKeys(p, { turns: true, sized: false, many: walls.length > 1 }));
}

function pickedSection(p: Panel): HTMLElement | null {
  const { app } = p;
  const ids = app.selected();
  // With something in the hand the panel is about that.
  if (!ids.length || app.tools.select.setDown || app.tools.select.placeAsset) return null;
  const whole = wholeRooms(app.doc, ids);
  if (whole) return roomSection(p, whole, ids);
  const mixed = mixedSection(p, ids);
  if (mixed) return mixed;
  const area = selectedArea(p);
  if (area) return scatterSection(p, area);
  const path = selectedPath(p);
  if (path) return pathSection(p, path);
  const opening = openingById(app.doc, ids[0]);
  if (opening) return openingSection(p, opening);
  const names = namesOf(app.doc).filter((n) => ids.includes(n.id));
  if (names.length) return nameSection(p, names);
  const note = notesOf(app.doc).find((n) => ids.includes(n.id));
  if (note) return noteSection(p, note);
  const objs = app.doc.objects.filter((o) => ids.includes(o.id));
  const lights = app.doc.lights.filter((l) => ids.includes(l.id));
  const walls = app.doc.walls.filter((w) => ids.includes(w.id));
  if (objs.length) return objectSection(p, objs);
  if (lights.length) return lightSection(p, lights);
  if (walls.length) return wallSection(p, walls);
  const roofs = ids.map((id) => roofGroupById(app.doc, id)).filter((g) => g !== null);
  if (roofs.length) return roofSection(p, roofs.map((g) => g.id));
  return null;
}

/** What is picked on the map, and what can be changed about it. */
export function selectionSection(p: Panel): HTMLElement | null {
  const section = pickedSection(p);
  if (!section) return null;
  const note = section.querySelector<HTMLElement>('[data-trap-note]');
  note?.remove();
  // Below the heading, or for a room below what it says of it: with its floor and roof.
  const before = section.querySelector('[data-room-floor-now]')?.parentElement ?? section.children[1] ?? null;
  const ids = p.app.selected(), stairs = ids.length === 1 ? p.app.doc.objects.find((o) => o.id === ids[0]) : undefined;
  for (const el of [stairs ? stairsPart(p, stairs) : null, ...floorsPart(p), saveButton(p, p.app.selected()), layerField(p), note, gmButton(p)]) if (el) section.insertBefore(el, before);
  return section;
}
