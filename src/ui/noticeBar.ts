import type { App } from '../app';
import { layerById } from '../model/layers';
import { h } from './dom';
import { switchLayer } from './switchLayer';

/** How long a message stays: long enough to read it. */
export const noticeMs = (text: string): number => Math.min(9000, Math.max(5000, 3000 + 80 * text.length));

/** The app's short messages, over the lower edge of the map. One about a locked or hidden layer has a button that opens it, others may have one of their own. */
export function buildNoticeBar(app: App): HTMLElement {
  const text = h('span.notice-text', { role: 'status' });
  const open = h('button', { type: 'button', dataset: { openLayer: '' }, onclick: () => {
    const l = app.blockedLayer !== null && layerById(app.doc, app.blockedLayer);
    app.endNotice();
    if (l && (l.locked || l.hidden)) switchLayer(app, l, l.locked ? 'locked' : 'hidden', false);
  } });
  const offer = h('button', { type: 'button', dataset: { noticeButton: '' }, onclick: () => {
    const run = app.offer?.run;
    app.endNotice();
    run?.();
  } });
  const bar = h('div.map-notice', {}, text, open, offer);
  const sync = () => {
    const l = app.blockedLayer === null ? undefined : layerById(app.doc, app.blockedLayer);
    // Only when it is another one: a screen reader reads out what is put here.
    if (text.textContent !== (app.notice ?? '')) text.textContent = app.notice ?? '';
    bar.classList.toggle('shown', app.notice !== null);
    open.hidden = !l?.locked && !l?.hidden;
    open.textContent = l?.locked ? 'Unlock' : 'Show';
    offer.hidden = !app.offer;
    offer.textContent = app.offer?.button ?? '';
  };
  app.on('notice', sync);
  app.on('history', sync);
  sync();
  return bar;
}
