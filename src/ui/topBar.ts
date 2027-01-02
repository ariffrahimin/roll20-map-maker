import { logo } from './logo';
import type { App } from '../app';
import type { ActionId } from '../editor/keymap';
import { h } from './dom';
import { icon } from './icons';
import { keyTitle } from './keyTitle';
import { showMapSizeWindow } from './mapSizeWindow';
import { openPage } from './webPages';
import { closeMenu, menuOpenFrom, showMenu, type MenuItem } from './menu';
import { ZOOM_STEP } from '../render/viewport';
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
  /** With an account: the status in words, and whether anything is wrong. The menus then say what is so there. */
  online?: { status(): { text: string; wrong: boolean } };
  /** Calls back whenever the project, its maps or its saved state change. */
  onSessionChange(cb: () => void): () => void;
}

/** The window's top bar: app name, File/Edit/View/Help menus, the map switcher, save state, undo/redo and Export. */
export function buildTopBar(app: App, actions: TopBarActions, switcher: HTMLElement): HTMLElement {
  const key = (id: ActionId) => app.keys.hint(id);
  const themeItem = (c: ThemeChoice, label: string, first = false): MenuItem => ({
    id: `theme-${c}`, label, checked: app.theme.choice() === c, separatorBefore: first, action: () => void app.theme.set(c),
  });
  const menus: Record<'file' | 'edit' | 'view' | 'help', { label: string; items: () => MenuItem[] }> = {
    file: { label: 'File', items: () => [
      { id: 'new-project', label: 'New project', hint: key('new-project'), action: actions.newProject },
      { id: 'open', label: actions.online ? 'Open a file…' : 'Open project…', hint: key('open'), action: actions.open },
      { id: 'save', label: 'Save', hint: key('save'), action: actions.save, separatorBefore: true },
      { id: 'save-as', label: actions.online ? 'Download a copy…' : 'Save as…', hint: key('save-as'), action: actions.saveAs },
      { id: 'export', label: 'Export for Roll20…', hint: key('export'), action: actions.exportMap, separatorBefore: true },
      { id: 'projects', label: actions.online ? 'My maps' : 'Close project', action: actions.projects, separatorBefore: true },
      { id: 'settings', label: 'Settings…', hint: key('settings'), action: actions.settings, separatorBefore: true },
      { id: 'shortcuts', label: 'Keyboard shortcuts…', hint: key('shortcuts'), action: actions.shortcuts },
      ...(actions.online ? [] : [{ id: 'check-updates', label: 'Check for updates…', action: actions.checkUpdates, separatorBefore: true }]),
    ] },
    edit: { label: 'Edit', items: () => [
      { id: 'undo', label: 'Undo', hint: key('undo'), action: () => app.undo() },
      { id: 'redo', label: 'Redo', hint: key('redo'), action: () => app.redo() },
      { id: 'cut', label: 'Cut', hint: key('cut'), disabled: !app.canCopy(), action: () => app.cutSelection(), separatorBefore: true },
      { id: 'copy', label: 'Copy', hint: key('copy'), disabled: !app.canCopy(), action: () => app.copySelection() },
      { id: 'paste', label: 'Paste', hint: key('paste'), disabled: !app.canPaste(), action: () => app.pasteCopy() },
      { id: 'duplicate', label: 'Duplicate', hint: key('duplicate'), disabled: !app.canCopy(), action: () => app.duplicateSelection() },
      { id: 'save-room', label: 'Save to Library…', disabled: !app.canCopy(), action: () => app.saveToLibrary() },
      { id: 'select-all', label: 'Select all', hint: key('select-all'), action: () => app.selectAll() },
      { id: 'map-size', label: 'Map size…', action: () => void showMapSizeWindow(app, menuButtons.find((b) => b.dataset.menu === 'edit')), separatorBefore: true },
      { id: 'floor-above', label: 'Floor above', action: () => app.addFloor('above') },
      { id: 'floor-below', label: 'Floor below', action: () => app.addFloor('below') },
    ] },
    view: { label: 'View', items: () => [
      { id: 'grid', label: 'Show grid', hint: key('grid'), checked: app.renderer.gridVisible, action: () => app.setGridVisible(!app.renderer.gridVisible) },
      ...(app.floors().length ? [{ id: 'floor-guide', label: "Show the next floor's walls", checked: app.settings.get().floorGuide, action: () => void app.settings.set({ floorGuide: !app.settings.get().floorGuide }) }] : []),
      { id: 'fit', label: 'Fit map', hint: key('fit'), action: () => app.fitMap(), separatorBefore: true },
      { id: 'zoom-actual', label: 'Actual size', hint: key('zoom-actual'), action: () => app.zoomTo(1) },
      { id: 'zoom-in', label: 'Zoom in', hint: key('zoom-in'), action: () => app.zoomBy(ZOOM_STEP) },
      { id: 'zoom-out', label: 'Zoom out', hint: key('zoom-out'), action: () => app.zoomBy(1 / ZOOM_STEP) },
      themeItem('system', 'System theme', true),
      themeItem('light', 'Light theme'),
      themeItem('dark', 'Dark theme'),
    ] },
    help: { label: 'Help', items: () => [
      { id: 'guide', label: 'How to use Cartogrim', action: () => void openPage(app.platform, 'guide') },
      { id: 'whats-new', label: "What's new", action: () => void openPage(app.platform, 'changelog') },
      { id: 'report', label: 'Report something…', action: () => void openPage(app.platform, 'report'), separatorBefore: true },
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
    const dirty = actions.dirty(), { text, wrong } = actions.online?.status() ?? { text: dirty ? 'Unsaved changes' : 'All changes saved', wrong: false };
    // Only when it is another: a screen reader reads out what is put here.
    if (status.textContent !== text) status.textContent = text;
    status.classList.toggle('dirty', dirty);
    status.classList.toggle('wrong', wrong);
  };
  actions.onSessionChange(syncStatus);
  app.on('history', syncStatus);
  app.on('doc', syncStatus);
  syncStatus();

  const iconButton = (name: 'undo' | 'redo', label: string, onclick: () => void) =>
    keyTitle(app, h('button.icon-button', { type: 'button', dataset: { action: `${name}-button` }, 'aria-label': label, onclick }, icon(name, 18)), label, name);

  return h('header.top-bar', {},
    h('div.brand', {}, logo(22), h('span.brand-name', {}, 'Cartogrim')),
    h('nav.menus', { 'aria-label': 'Menus' }, ...menuButtons),
    switcher,
    h('div.spacer'),
    status,
    iconButton('undo', 'Undo', () => app.undo()),
    iconButton('redo', 'Redo', () => app.redo()),
    keyTitle(app, h('button.primary.export-button', { type: 'button', dataset: { action: 'export-button' }, onclick: actions.exportMap },
      icon('export', 18), h('span', {}, 'Export for Roll20')), 'Export for Roll20', 'export'),
  );
}
