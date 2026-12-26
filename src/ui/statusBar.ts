import type { App } from '../app';
import { largestAllowedPpg } from '../export/sizing';
import { h } from './dom';
import { icon } from './icons';
import { keyTitle } from './keyTitle';
import { closeMenu, menuOpenFrom, showMenu } from './menu';
import { ZOOM_STEP } from '../render/viewport';

/** The strip under the map: its size, the export resolution, and zoom −/+ with a menu on the number between them. */
export function buildStatusBar(app: App): HTMLElement {
  const size = h('span.status-size');
  const ppg = h('span.status-ppg');
  const zoom = h('button.zoom-value', { type: 'button', title: 'Choose a zoom', dataset: { zoom: '' }, 'aria-haspopup': 'menu', onclick: () => {
    if (menuOpenFrom(zoom)) return closeMenu();
    const r = zoom.getBoundingClientRect();
    showMenu({ x: r.left, y: r.top - 4, up: true }, [
      { label: 'Fit map', hint: app.keys.hint('fit'), action: () => app.fitMap() },
      ...[0.5, 1, 2].map((z) => ({ label: `${z * 100}%`, hint: z === 1 ? app.keys.hint('zoom-actual') : '', action: () => app.zoomTo(z) })),
    ], zoom);
  } });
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
  const zoomButton = (action: 'zoom-in' | 'zoom-out', label: string, factor: number, glyph: string) =>
    keyTitle(app, h('button.icon-button', { type: 'button', dataset: { action }, 'aria-label': label, onclick: () => app.zoomBy(factor) }, glyph === '+' ? icon('plus', 16) : h('span.minus', { 'aria-hidden': 'true' }, '−')), label, action);
  return h('footer.status-bar', {},
    size, h('span.status-dot', { 'aria-hidden': 'true' }, '·'), ppg, notice, h('div.spacer'),
    zoomButton('zoom-out', 'Zoom out', 1 / ZOOM_STEP, '−'), zoom, zoomButton('zoom-in', 'Zoom in', ZOOM_STEP, '+'));
}
