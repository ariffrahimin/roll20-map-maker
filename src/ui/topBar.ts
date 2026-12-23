import type { App } from '../app';
import { shortcutLabel } from '../editor/shortcuts';
import { h } from './dom';
import { icon } from './icons';
import { closeMenu, menuOpenFrom, showMenu, type MenuItem } from './menu';
import type { ThemeChoice } from './theme';

export interface TopBarActions {
  newProject(): void;
  projects(): void;
  open(): void;
  save(): void;
  saveAs(): void;
  exportMap(): void;
  /** File > Check for updates…: says whether a newer version is out. */
  checkUpdates(): void;
  /** Whether the open project has unsaved changes; false when none is open. */
  dirty(): boolean;
  /** Calls back whenever the project, its maps or its saved state change. */
  onSessionChange(cb: () => void): () => void;
}

/** The window's top bar: app name, File/Edit/View menus, the map switcher, save state, undo/redo and Export. */
export function buildTopBar(app: App, actions: TopBarActions, switcher: HTMLElement): HTMLElement {
  const mac = app.platform.isMac;
  const key = (k: string, shift = false) => shortcutLabel(k, true, mac, shift);
  const themeItem = (c: ThemeChoice, label: string, first = false): MenuItem => ({
    id: `theme-${c}`, label, checked: app.theme.choice() === c, separatorBefore: first, action: () => void app.theme.set(c),
  });
  const menus: Record<'file' | 'edit' | 'view', { label: string; items: () => MenuItem[] }> = {
    file: { label: 'File', items: () => [
      { id: 'new-project', label: 'New project', hint: key('n', true), action: actions.newProject },
      { id: 'open', label: 'Open project…', hint: key('o'), action: actions.open },
      { id: 'save', label: 'Save', hint: key('s'), action: actions.save, separatorBefore: true },
      { id: 'save-as', label: 'Save as…', hint: key('s', true), action: actions.saveAs },
      { id: 'export', label: 'Export for Roll20…', hint: key('e'), action: actions.exportMap, separatorBefore: true },
      { id: 'projects', label: 'Close project', action: actions.projects, separatorBefore: true },
      { id: 'check-updates', label: 'Check for updates…', action: actions.checkUpdates, separatorBefore: true },
    ] },
    edit: { label: 'Edit', items: () => [
      { id: 'undo', label: 'Undo', hint: key('z'), action: () => app.undo() },
      { id: 'redo', label: 'Redo', hint: key('z', true), action: () => app.redo() },
      { id: 'cut', label: 'Cut', hint: key('x'), disabled: !app.canCopy(), action: () => app.cutSelection(), separatorBefore: true },
      { id: 'copy', label: 'Copy', hint: key('c'), disabled: !app.canCopy(), action: () => app.copySelection() },
      { id: 'paste', label: 'Paste', hint: key('v'), disabled: !app.canPaste(), action: () => app.pasteCopy() },
      { id: 'duplicate', label: 'Duplicate', hint: key('d'), disabled: !app.canCopy(), action: () => app.duplicateSelection() },
    ] },
    view: { label: 'View', items: () => [
      { id: 'grid', label: 'Show grid', hint: 'G', checked: app.renderer.gridVisible, action: () => app.setGridVisible(!app.renderer.gridVisible) },
      themeItem('system', 'System theme', true),
      themeItem('light', 'Light theme'),
      themeItem('dark', 'Dark theme'),
    ] },
  };
  const menuButtons = (Object.keys(menus) as (keyof typeof menus)[]).map((id) => {
    const b = h('button.menu-button', { type: 'button', dataset: { menu: id }, 'aria-haspopup': 'menu', onclick: () => {
      if (menuOpenFrom(b)) return closeMenu();
      const r = b.getBoundingClientRect();
      showMenu({ x: r.left, y: r.bottom + 2 }, menus[id].items(), b);
    } }, menus[id].label);
    return b;
  });

  const status = h('span.save-status', { dataset: { saveStatus: '' }, 'aria-live': 'polite' });
  const syncStatus = () => {
    const dirty = actions.dirty();
    status.textContent = dirty ? 'Unsaved changes' : 'All changes saved';
    status.classList.toggle('dirty', dirty);
  };
  actions.onSessionChange(syncStatus);
  app.on('history', syncStatus);
  app.on('doc', syncStatus);
  syncStatus();

  const iconButton = (action: string, name: 'undo' | 'redo', title: string, onclick: () => void) =>
    h('button.icon-button', { type: 'button', dataset: { action }, title, 'aria-label': title, onclick }, icon(name, 18));

  return h('header.top-bar', {},
    h('div.brand', {}, icon('map', 22), h('span.brand-name', {}, 'Map Maker')),
    h('nav.menus', { 'aria-label': 'Menus' }, ...menuButtons),
    switcher,
    h('div.spacer'),
    status,
    iconButton('undo-button', 'undo', `Undo (${key('z')})`, () => app.undo()),
    iconButton('redo-button', 'redo', `Redo (${key('z', true)})`, () => app.redo()),
    h('button.primary.export-button', { type: 'button', dataset: { action: 'export-button' }, title: `Export for Roll20 (${key('e')})`, onclick: actions.exportMap },
      icon('export', 18), h('span', {}, 'Export for Roll20')),
  );
}
