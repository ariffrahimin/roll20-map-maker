import type { App } from '../app';
import type { ToolId } from '../editor/tools/tool';
import { h } from './dom';
import { keyTitle } from './keyTitle';
import { icon, type IconName } from './icons';

const TOOLS: { id: Exclude<ToolId, 'pan'>; label: string; icon: IconName }[] = [
  { id: 'select', label: 'Select', icon: 'select' },
  { id: 'brush', label: 'Paint', icon: 'paint' },
  { id: 'wall', label: 'Walls', icon: 'walls' },
  { id: 'room', label: 'Rooms', icon: 'rooms' },
  { id: 'scatter', label: 'Scatter', icon: 'scatter' },
  { id: 'path', label: 'Paths', icon: 'paths' },
  { id: 'light', label: 'Lights', icon: 'lights' },
  { id: 'text', label: 'Text', icon: 'text' },
];

/** The column of tools down the left edge, each with its icon and name, then the grid switch, and with `foot` whose account it is. */
export function buildToolRail(app: App, foot?: HTMLElement): HTMLElement {
  const toolButtons = TOOLS.map((t) => keyTitle(app, h('button.rail-button', {
    type: 'button', dataset: { tool: t.id },
    onclick: () => app.pickTool(t.id),
  }, icon(t.icon, 22), h('span', {}, t.label)), t.label, `tool:${t.id}`));
  const grid = keyTitle(app, h('button.rail-button', { type: 'button', dataset: { action: 'grid-toggle' },
    onclick: () => app.setGridVisible(!app.renderer.gridVisible) }, icon('grid', 22), h('span', {}, 'Grid')), 'Show grid', 'grid');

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
  const tools = h('div.rail-tools', {}, ...toolButtons, h('hr.rail-divider'), grid), rail = h('nav.tool-rail', { 'aria-label': 'Tools' }, tools, foot);
  if (foot) {
    // In a low window the buttons move closer, then lose their words; only then do the tools scroll.
    const fit = () => {
      rail.classList.remove('close', 'bare');
      for (const c of ['close', 'bare']) if (tools.scrollHeight > tools.clientHeight) rail.classList.add(c);
    };
    new ResizeObserver(fit).observe(rail);
    void document.fonts.ready.then(fit);
  }
  return rail;
}
