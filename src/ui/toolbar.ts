import type { App } from '../app';
import { shortcutLabel } from '../editor/shortcuts';
import type { ToolId } from '../editor/tools/tool';
import { h } from './dom';

export interface ToolbarActions {
  newMap(): void;
  open(): void;
  save(): void;
  exportMap(): void;
}

const TOOLS: { id: Exclude<ToolId, 'pan'>; label: string; key: string }[] = [
  { id: 'select', label: 'Select', key: 'v' },
  { id: 'brush', label: 'Paint', key: 'b' },
  { id: 'wall', label: 'Walls', key: 'w' },
  { id: 'room', label: 'Rooms', key: 'o' },
  { id: 'scatter', label: 'Scatter', key: 't' },
  { id: 'path', label: 'Paths', key: 'p' },
  { id: 'light', label: 'Lights', key: 'l' },
];

export function buildToolbar(app: App, actions: ToolbarActions): HTMLElement {
  const mac = app.platform.isMac;
  const btn = (action: string, label: string, title: string, onclick: () => void) =>
    h('button', { type: 'button', dataset: { action }, title, onclick }, label);
  const toolButtons = TOOLS.map((t) => h('button.tool', {
    type: 'button', dataset: { tool: t.id }, title: `${t.label} (${shortcutLabel(t.key, false, mac)})`,
    onclick: () => app.setTool(t.id),
  }, t.label));
  const sync = () => toolButtons.forEach((b) => b.classList.toggle('active', b.dataset.tool === app.activeTool.id));
  app.on('tool', sync);
  sync();
  const undo = btn('undo', 'Undo', shortcutLabel('z', true, mac), () => app.undo());
  const redo = btn('redo', 'Redo', shortcutLabel('z', true, mac, true), () => app.redo());
  const grid = h('button', { type: 'button', dataset: { action: 'grid' }, title: 'Show grid (G)', onclick: () => {
    app.renderer.setGridVisible(!app.renderer.gridVisible);
    grid.classList.toggle('active', app.renderer.gridVisible);
  } }, 'Grid');
  grid.classList.add('active');
  return h('header.toolbar', {},
    h('div.group', {},
      btn('new', 'New', shortcutLabel('n', true, mac), actions.newMap),
      btn('open', 'Open', shortcutLabel('o', true, mac), actions.open),
      btn('save', 'Save', shortcutLabel('s', true, mac), actions.save),
      h('button.primary', { type: 'button', dataset: { action: 'export' }, title: `Export for Roll20 (${shortcutLabel('e', true, mac)})`, onclick: actions.exportMap }, 'Export for Roll20'),
    ),
    h('div.group', {}, undo, redo),
    h('div.group.tools', {}, ...toolButtons),
    h('div.group', {}, grid),
  );
}
