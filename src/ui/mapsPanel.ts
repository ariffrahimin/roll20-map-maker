import { shortcutLabel } from '../editor/shortcuts';
import type { SessionMap } from '../project/session';
import { h } from './dom';
import { showMenu, type MenuItem } from './menu';
import type { ProjectActions } from './projectActions';

/** Left panel, above the art: the project's name and its maps. Click a map to open it; ⋯ or right-click for more. */
export function buildMapsPanel(actions: ProjectActions, isMac = false): HTMLElement {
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
      { label: 'Move up', action: () => void actions.moveMap(id, -1), disabled: i === 0 },
      { label: 'Move down', action: () => void actions.moveMap(id, 1), disabled: i === maps.length - 1 },
      { label: 'Export as .battlemap…', action: () => void actions.exportMap(id) },
      del,
    ];
  };

  const row = (m: SessionMap, active: boolean) => {
    const menu = h('button.map-menu', { type: 'button', title: 'More', 'aria-label': `More for ${m.name}`, 'aria-haspopup': 'menu' }, '⋯');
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
      if (m.openable && !active) void actions.switchMap(m.id);
    });
    li.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu({ x: e.clientX, y: e.clientY }, menuItems(m.id));
    });
    return li;
  };

  // Session changes fire on every edit; only rebuild the list when something it shows changed.
  let shown = '';
  const render = () => {
    const s = actions.session;
    const maps = s?.maps ?? [];
    const key = JSON.stringify([s?.name, s?.activeId, maps]);
    if (key === shown) return;
    shown = key;
    projectName.textContent = s?.name ?? '';
    list.replaceChildren(...maps.map((m) => row(m, m.id === s!.activeId)));
  };
  actions.onSessionChange(render);
  render();

  return h('section.panel.maps-panel', {},
    projectName,
    list,
    h('div.maps-buttons', {},
      h('button', { type: 'button', dataset: { action: 'new' }, title: `New map (${shortcutLabel('n', true, isMac)})`, onclick: () => void actions.newMap() }, 'New map'),
      h('button', { type: 'button', dataset: { action: 'import-map' }, title: 'Add a .battlemap file to this project as a new map', onclick: () => void actions.importMap() }, 'Import map…'),
    ),
  );
}
