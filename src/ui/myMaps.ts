import { logo } from './logo';
import type { App } from '../app';
import { AccountError, type Me, type OnlineProject } from '../account/api';
import type { LeftCopy } from '../account/copies';
import { fresh } from '../account/saver';
import type { Account } from '../account/start';
import { bringPictures, ownPictures } from '../account/thin';
import { daysLeft, megabytes, whenWords } from '../account/when';
import { loadProjectArchive, PROJECT_FILTER, saveProjectArchive } from '../project/projectArchive';
import { SITE, toLogin } from '../site';
import { confirmDialog, showDialog, messageDialog, showRenameDialog } from './dialogs';
import { h } from './dom';
import { fullWords, tellTrouble } from './homeWindow';
import { icon } from './icons';
import { showMenu } from './menu';
import { watchPresses } from './presses';
import type { ProjectActions } from './projectActions';
import { openSettingsWindow } from './settingsWindow';
import { onlyStartKeys } from './startScreen';

const mapCount = (n: number) => (n === 1 ? '1 map' : `${n} maps`);

/** The editor's first page on the website: the GM's projects, and work that a closed window left in this browser. */
export function buildMyMaps(app: App, actions: ProjectActions, { api, me, copies, platform, windows, first }: Account): { el: HTMLElement; show(): void; hide(): void } {
  const say = h('p.maps-say', { role: 'status' }), left = h('div.maps-left', { dataset: { copies: '' }, hidden: true });
  const list = h('ul.map-cards', { dataset: { maps: '' }, 'aria-label': 'Projects' }), none = h('p.maps-none', { hidden: true }), used = h('p.maps-used');
  const gone = h('details.maps-gone', { hidden: true }), goneList = h('ul');
  gone.append(h('summary', {}, 'Recently deleted'), goneList);
  const button = (label: string, onclick: () => void, more: Record<string, unknown> = {}) => h('button', { type: 'button', onclick, ...more }, label);
  const person = h('button.maps-person', { type: 'button', 'aria-haspopup': 'menu', onclick: () => {
    const r = person.getBoundingClientRect();
    showMenu({ x: r.left, y: r.bottom + 2 }, [
      { label: 'Account', action: () => void window.open(`${SITE}account/`, '_blank', 'noopener') },
      { label: 'Log out', action: () => void logOut() },
    ], person);
  } }, me.name, icon('chevron-down', 14));
  const make = button('New project', () => void actions.newProject().then(() => refresh()), { className: 'primary', dataset: { action: 'new-project', focus: 'new' } });
  const title = h('h1', { id: 'my-maps' }, 'My maps');
  const el = h('section.start-screen', { 'aria-labelledby': 'my-maps' },
    h('div.maps-page', {},
      h('div.maps-top', {}, h('div.start-brand', {}, logo(30), h('span.brand-name', {}, 'Cartogrim')), person),
      h('div.maps-head', {}, title, h('div.start-buttons', {}, make, button('Open a file…', () => void actions.open().then(() => refresh()), { dataset: { action: 'open-project' } }))),
      say, left, none, list, gone,
      h('div.maps-foot', {}, used, h('button.start-settings', { type: 'button', dataset: { action: 'settings' }, onclick: () => openSettingsWindow(app) }, 'Settings')),
    ),
  );
  const released = watchPresses(el);
  let visible = false, generation = 0, shown = false, asked = false;

  /** Runs something on the account, one thing at a time, and lists what is there then. */
  const act = async (title: string, words: string, fn: () => Promise<void>, focus = '') => {
    if (words) say.textContent = words;
    el.setAttribute('aria-busy', 'true');
    await actions.guard(title, async () => {
      try {
        await fn();
      } catch (e) {
        if (!(e instanceof AccountError)) throw e;
        if (!elsewhere(e)) await tellTrouble(title, e, me);
      }
    })();
    el.removeAttribute('aria-busy');
    if (say.textContent === words) say.textContent = '';
    await refresh(focus);
  };
  /** Without this login there is nothing to show: true when the page is on its way to another. */
  const elsewhere = (e: unknown) => {
    if (!(e instanceof AccountError) || (e.kind !== 'login' && e.kind !== 'other-account')) return false;
    if (e.kind === 'login') toLogin(); else location.reload();
    return true;
  };

  const duplicate = async (p: OnlineProject) => {
    const now = await api.me();
    if (now.used.projects >= now.limits.projects) return messageDialog('Your account is full', fullWords(now));
    const { file } = await api.open(p.id);
    await api.save(crypto.randomUUID(), { from: [''], revision: fresh(), name: `${p.name} (copy)`, maps: p.maps, uses: ownPictures(loadProjectArchive(file)) }, file);
  };
  const download = async (p: OnlineProject) => {
    const loaded = loadProjectArchive((await api.open(p.id)).file), wrong = await bringPictures(loaded, { packs: app.packs, library: app.library, picture: api.picture, say: (w) => (say.textContent = w) });
    if (wrong && !(wrong instanceof AccountError && wrong.kind === 'not-found')) throw wrong;
    const art = new Map([...loaded.userAssets, ...app.library.userAssets()]);
    await app.platform.saveFile(`${p.name}.mapproject`, saveProjectArchive({ ...loaded, name: p.name }, art, loaded.fileAssets), PROJECT_FILTER);
    if (loaded.missing.length) await messageDialog('Some images are missing', `These pictures could not be found, and the file is without them: ${loaded.missing.map((id) => loaded.names.get(id) ?? 'an unnamed image').join(', ')}.`);
  };
  const card = (p: OnlineProject, now: number) => {
    const more = h('button.icon-button.map-more', { type: 'button', 'aria-haspopup': 'menu', 'aria-label': `More for ${p.name}`, dataset: { focus: `more:${p.id}` }, onclick: () => {
      const r = more.getBoundingClientRect(), focus = `more:${p.id}`;
      showMenu({ x: r.left, y: r.bottom + 2 }, [
        { label: 'Open', action: () => void open(p) },
        { label: 'Rename…', action: () => void act('Could not rename the project', '', async () => {
          const name = await showRenameDialog('Rename project', 'Project name', p.name);
          if (name !== null && name !== p.name) await api.rename(p.id, name);
        }, focus) },
        { label: 'Duplicate', action: () => void act('Could not duplicate the project', `Duplicating ${p.name}…`, () => duplicate(p), focus) },
        { label: 'Download a copy', action: () => void act('Could not download the project', `Downloading ${p.name}…`, () => download(p), focus) },
        { label: 'Delete', separatorBefore: true, action: () => void act('Could not delete the project', '', async () => {
          if (await confirmDialog('Delete project', `Delete “${p.name}”? You can bring it back for 30 days, under Recently deleted.`, 'Delete')) await api.remove(p.id);
        }, focus) },
      ], more);
    } }, icon('more', 18));
    return h('li.map-card', {},
      h('button.map-open', { type: 'button', 'aria-label': `Open ${p.name}`, 'aria-describedby': `about-${p.id}`, dataset: { focus: `open:${p.id}` }, onclick: () => void open(p) },
        h('span.map-name', {}, p.name), h('span.map-about', { id: `about-${p.id}` }, h('span', {}, mapCount(p.maps)), h('span', {}, whenWords(p.edited, now)))),
      more);
  };
  const open = async (p: OnlineProject) => {
    const waits = (await copies.left().catch(() => [])).find((c) => c.project === p.id && c.revision !== p.revision);
    const how = waits && (await showDialog({
      title: 'Open project',
      body: `“${p.name}” has changes that are only on this computer, from ${whenWords(waits.at, Date.now())}. Go on with them, or open the one online? They stay here until you go on with them or discard them.`,
      buttons: [{ label: 'Cancel', value: 'no' }, { label: 'Open the one online', value: 'online' }, { label: 'Go on with the changes', value: 'copy', primary: true }],
      enter: true,
    }));
    if (waits && how !== 'online') {
      if (how !== 'copy') return;
      await actions.openCopy(waits);
      if (visible) await refresh(`open:${p.id}`);
      return;
    }
    const words = `Opening ${p.name}…`;
    say.textContent = words;
    await actions.openOnline(p.id);
    if (say.textContent === words) say.textContent = '';
    if (visible) await refresh(`open:${p.id}`);
  };

  /** A project that the account has as it is in the copy lacks at most pictures. True when the copy isn't needed any more. */
  const isThere = async (c: LeftCopy, online: OnlineProject[]): Promise<boolean> => {
    if (!online.some((p) => p.id === c.project && p.revision === c.revision && p.deleted === null)) return false;
    try {
      for (const [id, { bytes }] of loadProjectArchive(c.file).userAssets) if (id.startsWith('user:')) await api.sendPicture(id.slice(5), bytes);
      await copies.discard(c);
      return true;
    } catch {
      return false;
    }
  };
  const copyRow = (c: LeftCopy, now: number) => h('li', {},
    h('span', {}, h('b', {}, c.name), ` · ${whenWords(c.at, now)}`),
    button('Go on with it', () => void actions.openCopy(c).then(() => { if (visible) return refresh(); }), { className: 'primary' }),
    button('Discard', () => void act('Could not discard the changes', '', async () => {
      if (await confirmDialog('Discard the changes', `Discard the changes in “${c.name}” that are only on this computer?`, 'Discard')) await copies.discard(c);
    })));

  async function refresh(focus = ''): Promise<void> {
    if (!visible) return;
    const gen = ++generation;
    if (!shown) say.textContent = 'Loading your maps…';
    // In this order, so that a window that closes meanwhile is seen by one of the two.
    await copies.whenOneCloses(() => void refresh()).catch(() => {});
    const had = await copies.left().catch(() => []);
    let online: OnlineProject[] | null = null, now = Date.now(), holds: Me = me;
    try {
      const answer = asked ? Promise.all([api.projects(), api.me()]) : Promise.all([first, me]);
      asked = true;
      const [l, m] = await answer;
      online = l.projects;
      now = l.now;
      holds = m;
    } catch (e) {
      if (elsewhere(e)) return;
    }
    const open: LeftCopy[] = [];
    for (const c of had) if (!online || !(await isThere(c, online))) open.push(c);
    await released();
    if (gen !== generation) return;
    const at = focus || (document.activeElement as HTMLElement | null)?.dataset.focus || '';
    left.hidden = !open.length;
    left.replaceChildren(h('h2', {}, 'Changes that are only on this computer'), h('ul', {}, ...open.map((c) => copyRow(c, Date.now()))));
    if (online) {
      shown = true;
      const alive = online.filter((p) => p.deleted === null), deleted = online.filter((p) => p.deleted !== null);
      list.replaceChildren(...alive.map((p) => card(p, now)));
      none.hidden = alive.length > 0;
      none.textContent = 'No maps yet. Start with New project, or open a file from your computer.';
      used.textContent = `${holds.used.projects} of ${holds.limits.projects} projects · ${megabytes(holds.used.bytes)} of ${megabytes(holds.limits.bytes)} MB`;
      gone.hidden = !deleted.length;
      if (!deleted.length) gone.open = false;
      goneList.replaceChildren(...deleted.map((p) => h('li', {}, h('span', {}, h('b', {}, p.name), ` · ${daysLeft(p.deleted!, now)}`),
        button('Bring back', () => void act('Could not bring back the project', '', () => api.bringBack(p.id), `more:${p.id}`), { 'aria-label': `Bring back ${p.name}` }),
        button('Delete for good', () => void act('Could not delete the project', '', async () => {
          if (await confirmDialog('Delete for good', `Delete “${p.name}” for good? It can't be brought back.`, 'Delete for good')) await api.remove(p.id, true);
        }), { 'aria-label': `Delete ${p.name} for good` }))));
      say.textContent = '';
    } else {
      say.replaceChildren("The website can't be reached. Check your internet connection. ", button('Try again', () => void refresh()));
    }
    if (at && (document.activeElement === document.body || !document.activeElement?.isConnected || focus)) (el.querySelector<HTMLElement>(`[data-focus="${at}"]`) ?? make).focus();
  }

  async function logOut(): Promise<void> {
    await act('Could not log out', 'Logging out…', async () => {
      await platform.sendWaiting();
      if (((await platform.waiting()) || (await platform.hasCopies())) && !(await confirmDialog('Log out', 'Some of your work is only on this computer. Logging out deletes it here.', 'Log out'))) return;
      await api.logout().catch((e) => { if (!(e instanceof AccountError && e.kind === 'login')) throw e; });
      await platform.forget();
      windows.postMessage('logout');
      toLogin();
    });
  }

  onlyStartKeys(app, () => visible);
  // What a pack's download says.
  app.on('notice', () => { if (visible && app.notice) say.textContent = app.notice; });
  // Another window may have changed something.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !actions.guard.busy()) void refresh(); });

  return {
    el,
    show() {
      visible = true;
      el.hidden = false;
      void refresh();
    },
    hide() {
      visible = false;
      generation++;
      el.hidden = true;
      say.textContent = '';
    },
  };
}
