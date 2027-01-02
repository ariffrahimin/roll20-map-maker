import { EDITOR, toLogin } from '../site';
import { h } from '../ui/dom';
import { gate } from '../ui/gate';
import { troubleWords } from '../ui/homeWindow';
import { AccountApi, AccountError, type Me } from './api';
import { Copies, holdWindow } from './copies';
import { Person } from './person';
import { AccountPlatform } from './platform';
import { WebPlatform } from '../platform/web';

/** Who works here, and where their work goes. */
export interface Account {
  me: Me;
  person: Person;
  api: AccountApi;
  copies: Copies;
  platform: AccountPlatform;
  /** Between the windows of the website: 'login', 'logout', 'person' (something about them changed) and { deleted: account }. This window's own messages don't come back to it. */
  windows: BroadcastChannel;
  /** The projects, asked for before the editor and its art, which are large. */
  first: ReturnType<AccountApi['projects']>;
}

const LEAST_WIDTH = 700;

/** Asks the website who is logged in. Null when the editor can't start here: the page then says why, or is on its way to another. */
export async function openAccount(root: HTMLElement): Promise<Account | null> {
  // A page that the browser kept and brings back may be somebody else's by now.
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  if (!window.matchMedia('(any-pointer: fine)').matches || window.innerWidth < LEAST_WIDTH) {
    const narrow = window.matchMedia('(any-pointer: fine)').matches;
    gate(root, narrow ? 'Cartogrim needs a wider window.' : 'Cartogrim needs a computer with a mouse or trackpad. Log in there with the same account to paint your maps.', narrow
      ? h('button.primary', { type: 'button', onclick: () => location.reload() }, 'Try again') : h('a', { href: '/account/' }, 'Your account'));
    return null;
  }
  for (;;) {
    try {
      const me = await new AccountApi(null).me(), api = new AccountApi(me.id, undefined, EDITOR), platform = new AccountPlatform(me.id, api, (e) => troubleWords(e, me));
      const first = api.projects();
      first.catch(() => { /* My maps says so */ });
      void platform.bringUpToDate();
      root.replaceChildren();
      const windows = new BroadcastChannel('map-maker');
      // However this login came about: another window may have work that waits for one.
      windows.postMessage('login');
      return { me, person: new Person(me, api, windows), api, platform, copies: new Copies(new WebPlatform(), me.id, holdWindow()), windows, first };
    } catch (e) {
      if (e instanceof AccountError && e.kind === 'login') {
        toLogin();
        return null;
      }
      if (!(e instanceof AccountError)) throw e;
      await new Promise<void>((again) => gate(root, "The website can't be reached. Check your internet connection, then try again.",
        h('button.primary', { type: 'button', onclick: () => again() }, 'Try again')));
    }
  }
}
