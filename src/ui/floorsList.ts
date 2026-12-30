import type { App } from '../app';
import { shortFloorName } from '../model/floors';
import type { SessionMap } from '../project/session';
import { h } from './dom';
import { icon } from './icons';
import type { ProjectActions } from './projectActions';

/** Below this width of the map area only the open floor's name shows, until it is clicked. */
const NARROW = 420;

/** The floors of the open building over the map's upper left corner, highest first; hidden on a map without floors. */
export function buildFloorsList(app: App, actions: ProjectActions): HTMLElement {
  const rows = h('ol.floor-rows'), openName = h('span');
  const fold = h('button.floors-fold', { type: 'button', 'aria-expanded': 'false', onclick: () => unfold(!nav.classList.contains('unfolded')) }, openName, icon('chevron-down', 16));
  const add = (way: 'above' | 'below') => h('button.floor-add', { type: 'button', dataset: { addFloor: way }, onclick: () => app.addFloor(way) }, `+ Floor ${way}`);
  const nav = h('nav.floors-list', { 'aria-label': 'Floors', hidden: true }, fold, add('above'), rows, add('below'));
  const unfold = (on: boolean) => {
    nav.classList.toggle('unfolded', on);
    fold.setAttribute('aria-expanded', String(on));
  };

  const row = (m: SessionMap, name: string, open: boolean) => h('li', {},
    h('button.floor-row', {
      type: 'button', dataset: { floorId: m.id }, title: m.problem ?? m.name, 'aria-current': open ? 'true' : undefined, 'aria-disabled': m.openable ? undefined : 'true',
      onclick: () => {
        if (!m.openable) return;
        unfold(false);
        if (!open) void actions.openFloor(m.id);
      },
    }, name));

  // Session changes fire on every edit; only another list is built anew.
  let shown = '';
  const render = () => {
    const floors = actions.session?.building() ?? [], active = actions.session?.activeId, key = JSON.stringify([active, floors]);
    if (key === shown) return;
    shown = key;
    nav.hidden = !floors.length;
    const names = floors.map((m) => m.name), short = floors.map((m) => shortFloorName(m.name, m.floor!.level, names));
    const at = floors.findIndex((m) => m.id === active), held = rows.contains(document.activeElement);
    openName.textContent = short[at] ?? '';
    rows.replaceChildren(...floors.map((m, i) => row(m, short[i], i === at)));
    const current = rows.querySelector<HTMLElement>('[aria-current]');
    // The keyboard stays on the list it was in.
    if (held) current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: 'nearest' });
  };
  actions.onSessionChange(render);
  render();

  new ResizeObserver(([e]) => nav.classList.toggle('narrow', e.contentRect.width < NARROW)).observe(app.renderer.canvas.parentElement!);
  return nav;
}
