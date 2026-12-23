import type { App } from '../app';
import type { ActionId } from '../editor/keymap';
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
  /** File > Settings… and Keyboard shortcuts…: the Settings window, on that tab. */
  settings(): void;
  shortcuts(): void;
  /** Whether the open project has unsaved changes; false when none is open. */
  dirty(): boolean;
  /** Calls back whenever the project, its maps or its saved state change. */
  onSessionChange(cb: () => void): () => void;
}

/** The window's top bar: app name, File/Edit/View menus, the map switcher, save state, undo/redo and Export. */
export function buildTopBar(app: App, actions: TopBarActions, switcher: HTMLElement): HTMLElement {
  const key = (id: ActionId) => app.keys.hint(id);
  const themeItem = (c: ThemeChoice, label: string, first = false): MenuItem => ({
    id: `theme-${c}`, label, checked: app.theme.choice() === c, separatorBefore: first, action: () => void app.theme.set(c),
  });
  const menus: Record<'file' | 'edit' | 'view', { label: string; items: () => MenuItem[] }> = {
    file: { label: 'File', items: () => [
      { id: 'new-project', label: 'New project', hint: key('new-project'), action: actions.newProject },
      { id: 'open', label: 'Open project…', hint: key('open'), action: actions.open },
      { id: 'save', label: 'Save', hint: key('save'), action: actions.save, separatorBefore: true },
      { id: 'save-as', label: 'Save as…', hint: key('save-as'), action: actions.saveAs },
      { id: 'export', label: 'Export for Roll20…', hint: key('export'), action: actions.exportMap, separatorBefore: true },
      { id: 'projects', label: 'Close project', action: actions.projects, separatorBefore: true },
      { id: 'settings', label: 'Settings…', hint: key('settings'), action: actions.settings, separatorBefore: true },
      { id: 'shortcuts', label: 'Keyboard shortcuts…', hint: key('shortcuts'), action: actions.shortcuts },
      { id: 'check-updates', label: 'Check for updates…', action: actions.checkUpdates, separatorBefore: true },
    ] },
    edit: { label: 'Edit', items: () => [
      { id: 'undo', label: 'Undo', hint: key('undo'), action: () => app.undo() },
      { id: 'redo', label: 'Redo', hint: key('redo'), action: () => app.redo() },
      { id: 'cut', label: 'Cut', hint: key('cut'), disabled: !app.canCopy(), action: () => app.cutSelection(), separatorBefore: true },
      { id: 'copy', label: 'Copy', hint: key('copy'), disabled: !app.canCopy(), action: () => app.copySelection() },
      { id: 'paste', label: 'Paste', hint: key('paste'), disabled: !app.canPaste(), action: () => app.pasteCopy() },
      { id: 'duplicate', label: 'Duplicate', hint: key('duplicate'), disabled: !app.canCopy(), action: () => app.duplicateSelection() },
    ] },
    view: { label: 'View', items: () => [
      { id: 'grid', label: 'Show grid', hint: key('grid'), checked: app.renderer.gridVisible, action: () => app.setGridVisible(!app.renderer.gridVisible) },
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
    iconButton('undo-button', 'undo', app.keys.title('Undo', 'undo'), () => app.undo()),
    iconButton('redo-button', 'redo', app.keys.title('Redo', 'redo'), () => app.redo()),
    h('button.primary.export-button', { type: 'button', dataset: { action: 'export-button' }, title: app.keys.title('Export for Roll20', 'export'), onclick: actions.exportMap },
      icon('export', 18), h('span', {}, 'Export for Roll20')),
  );
}
