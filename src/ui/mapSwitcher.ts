import type { App } from '../app';
import type { SessionMap } from '../project/session';
import { h } from './dom';
import { icon } from './icons';
import { keyTitle } from './keyTitle';
import { showMenu, type MenuItem } from './menu';
import type { ProjectActions } from './projectActions';

/**
 * The "<project> / <map>" button in the top bar. It opens a panel with the project's name and its
 * maps: click a map to open it; ⋯ or right-click for more; New map and Import map… at the bottom.
 */
export function buildMapSwitcher(app: App, actions: ProjectActions): HTMLElement {
  const projectLabel = h('span.switcher-project');
  const mapLabel = h('span.switcher-map');
  const button = h('button.map-switcher-button', { type: 'button', dataset: { action: 'maps' }, 'aria-haspopup': 'true', 'aria-expanded': 'false' },
    projectLabel, h('span.switcher-slash', { 'aria-hidden': 'true' }, '/'), mapLabel, icon('chevron-down', 16));

  const projectName = h('button.project-name', { type: 'button', dataset: { action: 'rename-project' }, title: 'Rename project', onclick: () => void actions.renameProject() });
  const list = h('ul.map-list');

  const menuItems = (id: string): MenuItem[] => {
    const maps = actions.session?.maps ?? [];
    const i = maps.findIndex((m) => m.id === id);
    if (i < 0) return [];
    const last = maps[i].openable && maps.filter((m) => m.openable).length <= 1;
    const del: MenuItem = { label: 'Delete', action: () => void actions.deleteMap(id), disabled: last, title: last ? 'A project needs at least one map' : undefined };
    if (!maps[i].openable) return [del];
    return [
      { label: 'Rename', action: () => void actions.renameMap(id) },
      { label: 'Duplicate', action: () => void actions.duplicateMap(id) },
      { label: 'Floor above', action: () => { close(); void actions.addFloor('above', id); } },
      { label: 'Floor below', action: () => { close(); void actions.addFloor('below', id); } },
      { label: 'Move up', action: () => void actions.moveMap(id, -1), disabled: !actions.session!.canMove(id, -1) },
      { label: 'Move down', action: () => void actions.moveMap(id, 1), disabled: !actions.session!.canMove(id, 1) },
      { label: 'Export as .battlemap…', action: () => void actions.exportMap(id) },
      del,
    ];
  };

  const row = (m: SessionMap, active: boolean) => {
    const menu = h('button.map-menu', { type: 'button', title: 'More', 'aria-label': `More for ${m.name}`, 'aria-haspopup': 'menu' }, icon('more', 18));
    menu.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = menu.getBoundingClientRect();
      showMenu({ x: r.left, y: r.bottom + 2 }, menuItems(m.id));
    });
    const li = h('li.map', { dataset: { mapId: m.id }, title: m.problem },
      h('button.map-name', { type: 'button', 'aria-current': active ? 'true' : undefined }, m.name, !m.openable && h('span.problem', {}, ' (can\'t be opened)')),
      menu,
    );
    li.classList.toggle('active', active);
    li.classList.toggle('broken', !m.openable);
    li.addEventListener('click', () => {
      if (!m.openable) return;
      close();
      if (!active) void actions.switchMap(m.id);
    });
    li.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu({ x: e.clientX, y: e.clientY }, menuItems(m.id));
    });
    return li;
  };

  const panel = h('section.map-switcher', { 'aria-label': 'Maps in this project', hidden: true },
    h('div.switcher-heading', {}, 'Project'),
    projectName,
    h('div.switcher-heading', {}, 'Maps'),
    list,
    h('div.maps-buttons', {},
      keyTitle(app, h('button', { type: 'button', dataset: { action: 'new' }, onclick: () => { close(); void actions.newMap(); } }, icon('plus', 16), 'New map'), 'New map', 'new'),
      h('button', { type: 'button', dataset: { action: 'import-map' }, title: 'Add a .battlemap file to this project as a new map', onclick: () => { close(); void actions.importMap(); } }, 'Import map…'),
    ),
  );

  // Session changes fire on every edit; only rebuild what is shown when something in it changed.
  let shown = '';
  const render = () => {
    const s = actions.session;
    const maps = s?.maps ?? [];
    const key = JSON.stringify([s?.name, s?.activeId, maps]);
    if (key === shown) return;
    shown = key;
    const active = maps.find((m) => m.id === s?.activeId);
    projectLabel.textContent = s?.name ?? '';
    mapLabel.textContent = active?.name ?? '';
    button.title = s ? `${s.name} / ${active?.name ?? ''} — switch map` : '';
    projectName.textContent = s?.name ?? '';
    list.replaceChildren(...maps.map((m) => row(m, m.id === s!.activeId)));
  };
  actions.onSessionChange(render);
  render();

  // Menus and dialogs opened from the panel sit outside it; using them leaves the panel open.
  const outside = (t: EventTarget | null) => t instanceof Node && !wrap.contains(t) && !(t instanceof Element && t.closest('div.menu, dialog'));
  const onPointer = (e: Event) => { if (outside(e.target)) close(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open], div.menu')) return;
    // Not for the map: Esc there lets go of what is picked.
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
    button.focus();
  };
  function open() {
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    (list.querySelector('li.active button.map-name') as HTMLElement | null)?.focus();
  }
  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('keydown', onKey, true);
  }
  button.addEventListener('click', () => (panel.hidden ? open() : close()));

  const wrap = h('div.map-switcher-wrap', {}, button, panel);
  return wrap;
}
