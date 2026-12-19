import type { App } from '../app';
import { shortcutLabel } from '../editor/shortcuts';
import type { ToolId } from '../editor/tools/tool';
import { h } from './dom';
import { icon, type IconName } from './icons';

const TOOLS: { id: Exclude<ToolId, 'pan'>; label: string; key: string; icon: IconName }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: 'select' },
  { id: 'brush', label: 'Paint', key: 'b', icon: 'paint' },
  { id: 'wall', label: 'Walls', key: 'w', icon: 'walls' },
  { id: 'room', label: 'Rooms', key: 'o', icon: 'rooms' },
  { id: 'scatter', label: 'Scatter', key: 't', icon: 'scatter' },
  { id: 'path', label: 'Paths', key: 'p', icon: 'paths' },
  { id: 'light', label: 'Lights', key: 'l', icon: 'lights' },
];

/** The column of tools down the left edge, each with its icon and name, then the grid switch. */
export function buildToolRail(app: App): HTMLElement {
  const mac = app.platform.isMac;
  const toolButtons = TOOLS.map((t) => h('button.rail-button', {
    type: 'button', dataset: { tool: t.id }, title: `${t.label} (${shortcutLabel(t.key, false, mac)})`,
    onclick: () => app.setTool(t.id),
  }, icon(t.icon, 22), h('span', {}, t.label)));
  const grid = h('button.rail-button', { type: 'button', dataset: { action: 'grid-toggle' }, title: 'Show grid (G)',
    onclick: () => app.setGridVisible(!app.renderer.gridVisible) }, icon('grid', 22), h('span', {}, 'Grid'));

  const sync = () => {
    for (const b of toolButtons) {
      const on = b.dataset.tool === app.activeTool.id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    grid.classList.toggle('active', app.renderer.gridVisible);
    grid.setAttribute('aria-pressed', String(app.renderer.gridVisible));
  };
  app.on('tool', sync);
  app.on('view', sync);
  sync();
  return h('nav.tool-rail', { 'aria-label': 'Tools' }, ...toolButtons, h('hr.rail-divider'), grid);
}
