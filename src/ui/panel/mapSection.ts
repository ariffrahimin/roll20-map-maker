import { h } from '../dom';
import { showMapSizeWindow } from '../mapSizeWindow';
import { setBorders } from '../../model/commands';
import { bordersOn } from '../../model/mapDoc';
import { tickBox, type Panel } from './fields';

/** The name and size of the open map. */
export function mapSection(p: Panel): HTMLElement {
  const { app } = p;
  const name = h('input', { type: 'text', value: app.doc.name, dataset: { mapName: '' } });
  name.addEventListener('change', () => {
    const from = app.doc.name, to = name.value.trim() || 'Untitled map';
    if (to !== from) p.apply({ label: 'Rename map', do: (d) => void (d.name = to), undo: (d) => void (d.name = from) });
  });
  return h('section', {}, h('h2', {}, 'Map'), h('label.field', {}, h('span', {}, 'Name'), name),
    h('div.map-size', {}, h('span', {}, `${app.doc.width} × ${app.doc.height} squares`),
      h('button', { type: 'button', dataset: { action: 'map-size' }, onclick: () => void showMapSizeWindow(app) }, 'Map size…')),
    tickBox('borders', 'Borders between textures', bordersOn(app.doc), (on) => p.apply(setBorders(on))));
}
