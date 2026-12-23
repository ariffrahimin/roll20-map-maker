import type { App } from '../app';
import { largestAllowedPpg } from '../export/sizing';
import { h } from './dom';
import { icon } from './icons';

const ZOOM_STEP = 1.25;

/** The strip under the map: its size, the export resolution, and zoom −/+. */
export function buildStatusBar(app: App): HTMLElement {
  const size = h('span.status-size');
  const ppg = h('span.status-ppg');
  const zoom = h('span.zoom-value', { dataset: { zoom: '' } });
  // A tool's short notice ("House floor is locked"); the App clears it after 4 s.
  const notice = h('span.status-notice', { role: 'status' });
  app.on('notice', () => {
    notice.textContent = app.notice ?? '';
    notice.title = notice.textContent;
  });
  const sync = () => {
    const d = app.doc, want = app.settings.get().exportPpg;
    size.textContent = `${d.width} × ${d.height} squares`;
    ppg.textContent = `Exports at ${Math.min(want, largestAllowedPpg(d) ?? want)} px a square`;
    ppg.title = ppg.textContent;
    zoom.textContent = `${Math.round(app.renderer.viewport.zoom * 100)}%`;
  };
  app.on('doc', sync);
  app.on('history', sync);
  app.on('view', sync);
  app.settings.onChange(sync);
  sync();
  const zoomButton = (action: string, label: string, factor: number, glyph: string) =>
    h('button.icon-button', { type: 'button', dataset: { action }, title: label, 'aria-label': label, onclick: () => app.zoomBy(factor) }, glyph === '+' ? icon('plus', 16) : h('span.minus', { 'aria-hidden': 'true' }, '−'));
  return h('footer.status-bar', {},
    size, h('span.status-dot', { 'aria-hidden': 'true' }, '·'), ppg, notice, h('div.spacer'),
    zoomButton('zoom-out', 'Zoom out', 1 / ZOOM_STEP, '−'), zoom, zoomButton('zoom-in', 'Zoom in', ZOOM_STEP, '+'));
}
