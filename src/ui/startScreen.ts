import type { App } from '../app';
import { START_SCREEN_ACTIONS } from '../editor/keymap';
import { Autosaver } from '../project/autosave';
import { forgetRecent, listRecent, type RecentEntry } from '../project/recent';
import { h } from './dom';
import { icon } from './icons';
import { openSettingsWindow } from './settingsWindow';
import { restorableName, type ProjectActions } from './projectActions';

function edited(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (!(days >= 0)) return '';
  return days === 0 ? 'edited today' : days === 1 ? 'edited yesterday' : `edited ${days} days ago`;
}

/** Keeps the editor behind a start screen from hearing the keyboard, but for the few keys that work there. */
export function onlyStartKeys(app: App, visible: () => boolean): void {
  window.addEventListener('keydown', (e) => {
    if (!visible() || document.querySelector('div.menu')) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('dialog') || (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
    const action = app.keys.actionFor(e);
    if (action && START_SCREEN_ACTIONS.includes(action)) return;
    // These press the button that has the focus, whatever they do in the editor.
    const presses = (e.key === ' ' || e.key === 'Enter') && target?.closest('button, summary, a');
    if (action && !presses) e.preventDefault();
    e.stopImmediatePropagation();
  }, { capture: true });
}

/** The screen shown on launch and after Close project: New project, Open project…, Recent, Restore. */
export function buildStartScreen(app: App, actions: ProjectActions): { el: HTMLElement; show(): void; hide(): void } {
  const platform = app.platform;
  const banner = h('div.restore');
  const list = h('ul.recent-list');
  const recent = h('div.recent-section', {}, h('h2', {}, 'Recent'), list);
  const el = h('section.start-screen', {},
    h('div.start-card', {},
      h('div.start-brand', {}, icon('map', 30), h('h1', {}, 'Cartogrim')),
      banner,
      h('div.start-buttons', {},
        h('button.primary', { type: 'button', dataset: { action: 'new-project' }, onclick: () => void actions.newProject() }, 'New project'),
        h('button', { type: 'button', dataset: { action: 'open-project' }, onclick: () => void actions.open() }, 'Open project…'),
      ),
      platform.remembersPaths && recent,
      h('button.start-settings', { type: 'button', dataset: { action: 'settings' }, onclick: () => openSettingsWindow(app) }, 'Settings'),
    ),
  );
  let visible = false;
  let generation = 0;

  const renderBanner = async (gen: number) => {
    const r = await Autosaver.restore(platform);
    if (gen !== generation) return;
    banner.replaceChildren();
    if (!r) return;
    banner.append(
      h('p', {}, `The app closed with unsaved changes in “${restorableName(r)}”.`),
      h('button.primary', { type: 'button', dataset: { action: 'restore' }, onclick: async () => {
        await actions.restore(r);
        refresh();
      } }, 'Restore'),
      h('button', { type: 'button', dataset: { action: 'discard' }, onclick: async () => {
        await actions.discardRestore();
        refresh();
      } }, 'Discard'),
    );
  };

  const recentItem = async (e: RecentEntry) => {
    const found = await platform.fileExists(e.path);
    const file = e.path.split(/[\\/]/).pop() ?? e.path;
    const li = h('li.recent', { dataset: { path: e.path }, title: e.path },
      h('div.recent-name', {}, e.name, found ? null : h('span.not-found', {}, ' (not found)')),
      h('div.recent-meta', {}, `${file} · ${e.maps === 1 ? '1 map' : `${e.maps} maps`} · ${edited(e.editedAt)}`),
    );
    if (found) {
      li.tabIndex = 0;
      li.addEventListener('click', async () => {
        await actions.openRecent(e.path);
        refresh();
      });
      li.addEventListener('keydown', (k) => {
        if (k.key === 'Enter') li.click();
      });
    } else {
      li.classList.add('missing');
      li.append(h('button', { type: 'button', dataset: { action: 'remove' }, onclick: async () => {
        await forgetRecent(platform, e.path).catch(() => {});
        refresh();
      } }, 'Remove'));
    }
    return li;
  };

  const renderRecent = async (gen: number) => {
    if (!platform.remembersPaths) return;
    const items = await Promise.all((await listRecent(platform)).map(recentItem));
    if (gen !== generation) return;
    list.replaceChildren(...(items.length ? items : [h('li.empty', {}, 'No recent projects')]));
  };

  const refresh = () => {
    if (!visible) return;
    const gen = ++generation;
    void renderBanner(gen);
    void renderRecent(gen);
  };

  onlyStartKeys(app, () => visible);

  return {
    el,
    show() {
      visible = true;
      el.hidden = false;
      refresh();
    },
    hide() {
      visible = false;
      generation++;
      el.hidden = true;
    },
  };
}
