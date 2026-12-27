import { starterVersions } from '../../assets/starterArt';
import { batch, deleteObjects, reorderObjects, setSegmentKind, setWallLook, updateLight, updateObject } from '../../model/commands';
import { wholeRooms } from '../../model/wholeRooms';
import { roofGroupById } from '../../model/roofs';
import { openingById, type Opening } from '../../model/openings';
import { versionOf } from '../../model/variants';
import type { Light, MapPath, ScatterArea } from '../../model/types';
import { lookOf } from '../../model/wallLook';
import { h } from '../dom';
import { layerOfItem, objectLayers } from '../../model/layers';
import { moveToLayer } from '../../model/layerCommands';
import { numberInput, segmented, slider, turnRow, wallLookRows, type Panel } from './fields';
import { pathSection } from './pathSection';
import { deleteAll, kindsAmong, remove, summaryOf, trapNote, trapNoteFor } from './pickedParts';
import { roofSection, roomSection } from './roomSection';
import { scatterSection } from './scatterSection';

/** Previews the intensity of all the lights live while dragging, then records one undoable step on release. */
function intensitySlider(p: Panel, lights: Light[], change: (patch: Partial<Light>) => void): HTMLElement {
  const starts = lights.map((l) => l.intensity), [start] = starts;
  // Back where the slider began, each light has its own again: letting go there tells nobody.
  const show = (v: number) => lights.forEach((l, i) => { l.intensity = v === start ? starts[i] : v; });
  return slider('Intensity', start, 0.05, 1, 0.05, (v) => { show(v); p.app.refresh(); }, undefined, (v) => {
    show(start);
    if (v !== start) change({ intensity: v });
  });
}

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
  const kinds: [Opening['kind'], string][] = [['door', 'Door'], ['window', 'Window'], ['opening', 'Opening']];
  const row = segmented(p, 'openingKind', kinds, o.kind, (v) => { if (v !== o.kind) p.apply(setSegmentKind(o.wallId, o.index, v)); });
  row.classList.add('cols-3');
  return h('section', {}, h('h2', {}, kinds.find(([k]) => k === o.kind)![1]), row,
    h('button.danger', { type: 'button', onclick: () => remove(p, [o.id]) }, 'Delete'));
}

/** A selection of two or more kinds of thing, or of several paths: how many of each, and one Delete for all of it. */
function mixedSection(p: Panel, ids: string[]): HTMLElement | null {
  const { app } = p;
  const kinds = kindsAmong(p, ids);
  if (kinds.length < 2 && (app.doc.paths ?? []).filter((p) => ids.includes(p.id)).length < 2) return null;
  const total = kinds.reduce((sum, [n]) => sum + n, 0);
  return h('section', {}, h('h2', {}, `${total} things selected`),
    summaryOf(kinds),
    trapNoteFor(p, ids),
    turnRow(p),
    deleteAll(p, ids));
}

/** "Layer": the object layer the selected objects, areas and paths sit on; changing it moves them there (one step). */
function layerField(p: Panel): HTMLElement | null {
  const { app } = p;
  const doc = app.doc, ids = new Set(app.selected());
  const items = [...doc.objects, ...(doc.scatter ?? []), ...(doc.paths ?? [])].filter((x) => ids.has(x.id)).map((x) => x.id);
  if (!items.length) return null;
  const on = new Set(items.map((id) => layerOfItem(doc, id)?.id));
  const several = on.size > 1;
  const select = h('select', { dataset: { layerSelect: '' } },
    several ? h('option', { value: '', disabled: true }, 'Several layers') : null,
    ...objectLayers(doc).reverse().map((l) => h('option', { value: l.id }, l.name)));
  select.value = several ? '' : [...on][0] ?? '';
  select.addEventListener('change', () => {
    if (select.value) p.apply(moveToLayer(items, select.value));
  });
  return h('label.field', {}, h('span', {}, 'Layer'), select);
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
  const objs = app.doc.objects.filter((o) => ids.includes(o.id));
  const lights = app.doc.lights.filter((l) => ids.includes(l.id));
  const walls = app.doc.walls.filter((w) => ids.includes(w.id));
  if (objs.length) {
    const o = objs[0];
    const name = app.library.get(o.asset)?.name ?? 'Missing image';
    const count = objs.length === 1 ? starterVersions(o.asset) : 0;
    const order = (way: 'top' | 'bottom') => {
      const c = reorderObjects(app.doc, objs.map((x) => x.id), way);
      if (c) p.apply(c);
    };
    const step = (d: number) => p.apply(updateObject(o.id, { variant: (versionOf(o.asset, o.id, o.variant) + d + count) % count }));
    return h('section', {}, h('h2', {}, objs.length > 1 ? `${objs.length} objects` : name),
      count > 1 ? h('div.row', {},
        h('button', { type: 'button', dataset: { objectVersion: 'prev' }, 'aria-label': 'Previous version', onclick: () => step(-1) }, '‹'),
        h('span', { dataset: { objectVersionLabel: '' } }, `Version ${versionOf(o.asset, o.id, o.variant) + 1} of ${count}`),
        h('button', { type: 'button', dataset: { objectVersion: 'next' }, 'aria-label': 'Next version', onclick: () => step(1) }, '›')) : null,
      trapNote(objs),
      numberInput('Rotation (°)', o.rotation, -360, 360, 15, (v) => p.apply(batch('Rotate', objs.map((x) => updateObject(x.id, { rotation: ((v % 360) + 360) % 360 }))))),
      numberInput('Scale', o.scale, 0.1, 20, 0.1, (v) => p.apply(batch('Scale', objs.map((x) => updateObject(x.id, { scale: v }))))),
      turnRow(p),
      h('div.row', {},
        h('button', { type: 'button', onclick: () => order('top') }, 'To front'),
        h('button', { type: 'button', onclick: () => order('bottom') }, 'To back')),
      h('button.danger', { type: 'button', onclick: () => { p.apply(deleteObjects(objs.map((x) => x.id))); app.select([]); } }, 'Delete'));
  }
  if (lights.length) {
    const [light] = lights, change = (patch: Partial<Light>) => p.apply(batch('Change light', lights.map((l) => updateLight(l.id, patch))));
    const color = h('input', { type: 'color', value: light.color });
    color.addEventListener('change', () => change({ color: color.value }));
    return h('section', {}, h('h2', {}, lights.length > 1 ? `${lights.length} lights` : 'Light'),
      numberInput('Radius (squares)', light.radius, 0.5, 100, 0.5, (v) => change({ radius: v })),
      h('label.field', {}, h('span', {}, 'Colour'), color),
      intensitySlider(p, lights, change),
      turnRow(p),
      h('button.danger', { type: 'button', onclick: () => remove(p, lights.map((l) => l.id)) }, 'Delete'));
  }
  if (walls.length) {
    const ids = walls.map((w) => w.id);
    return h('section', {}, h('h2', {}, walls.length > 1 ? `${walls.length} walls` : 'Wall'),
      walls.length === 1 ? h('p', {}, `${walls[0].points.length - 1} segment(s)`) : null,
      ...wallLookRows(p, lookOf(walls[0]), (patch) => p.apply(setWallLook(ids, patch))),
      turnRow(p),
      h('button.danger', { type: 'button', onclick: () => remove(p, walls.map((w) => w.id)) }, 'Delete'));
  }
  const roofs = ids.map((id) => roofGroupById(app.doc, id)).filter((g) => g !== null);
  if (roofs.length) return roofSection(p, roofs.map((g) => g.id));
  return null;
}

/** What is picked on the map, and what can be changed about it. */
export function selectionSection(p: Panel): HTMLElement | null {
  const section = pickedSection(p), layer = section && layerField(p);
  // Below the heading, or for a room below what it says of it: with its floor and roof.
  if (section && layer) section.insertBefore(layer, section.querySelector('[data-room-floor-now]')?.parentElement ?? section.children[1] ?? null);
  return section;
}
