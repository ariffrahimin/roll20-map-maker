import { h } from '../dom';
import { showMapSizeWindow } from '../mapSizeWindow';
import { setBorders } from '../../model/commands';
import { setOpenFloor } from '../../model/floors';
import { bordersOn } from '../../model/mapDoc';
import { segmented, tickBox, type Panel } from './fields';

/** The name and size of the open map. */
export function mapSection(p: Panel): HTMLElement {
  const { app } = p;
  const name = h('input', { type: 'text', value: app.doc.name, dataset: { mapName: '' } });
  name.addEventListener('change', () => {
    const from = app.doc.name, to = name.value.trim() || 'Untitled map';
    if (to !== from) p.apply({ label: 'Rename map', do: (d) => void (d.name = to), undo: (d) => void (d.name = from) });
  });
  const { floor } = app.doc;
  // Above the ground there is a floor beneath; one that became the ground floor or a cellar may still be open.
  const around = floor && (floor.level > 0 || floor.open)
    ? h('div.field', {}, h('span', {}, 'Around it'), segmented<'beneath' | 'own'>(p, 'around', [['beneath', 'Floor beneath'], ['own', 'Own ground']], floor.open ? 'beneath' : 'own', (v) => { if ((v === 'beneath') !== !!app.doc.floor?.open) p.apply(setOpenFloor(v === 'beneath')); }))
    : null;
  return h('section', {}, h('h2', {}, 'Map'), h('label.field', {}, h('span', {}, 'Name'), name),
    h('div.map-size', {}, h('span', {}, `${app.doc.width} × ${app.doc.height} squares`),
      h('button', { type: 'button', dataset: { action: 'map-size' }, onclick: () => void showMapSizeWindow(app) }, 'Map size…')),
    around,
    tickBox('borders', 'Borders between textures', bordersOn(app.doc), (on) => p.apply(setBorders(on))));
}
