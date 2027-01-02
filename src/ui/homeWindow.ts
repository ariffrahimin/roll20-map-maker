import type { App } from '../app';
import { AccountApi, AccountError, type Me } from '../account/api';
import type { AccountHome } from '../account/home';
import type { Person } from '../account/person';
import type { SaveState } from '../account/saver';
import { SITE } from '../site';
import { dialogOpen, messageDialog, showDialog } from './dialogs';
import type { ProjectActions } from './projectActions';

const NO_COPY = "Your latest changes are only in this window, because the browser can't keep a copy. Choose File, Download a copy… before you close it.";

/** The save status in the top bar. */
export function saveWords({ state, noCopy }: Pick<AccountHome, 'state' | 'noCopy'>): string {
  if (state.is === 'saved') return 'Saved';
  if (state.is === 'saving') return 'Saving…';
  const where = state.is === 'offline' ? 'Not online' : 'Not saved online';
  return noCopy ? `${where}: only in this window` : `${where}: kept on this computer`;
}

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

/** Why the website refused something, and what helps. `picture`: the name of the picture that it is about. */
export function refusedWords(why: Extract<SaveState, { is: 'refused' }>['why'], { limits }: Pick<Me, 'limits'>, picture?: string): string {
  if (picture !== undefined) {
    const what = {
      space: `The picture “${picture}” didn't fit: your account holds ${megabytes(limits.bytes)}, and it is full. Make room under My maps, then choose Save.`,
      ceiling: `The picture “${picture}” wasn't saved: the website has no room for new pictures right now. Choose Save later to try again.`,
      large: `The picture “${picture}” is too large. A picture may have 15 MB.`,
      kind: `The picture “${picture}” can't be kept in your account. Only PNG, JPEG and WebP pictures can.`,
    }[why as string] ?? `The website didn't accept the picture “${picture}”.`;
    return `${what} Everything else in this project is saved.`;
  }
  return {
    projects: `Your account has room for ${limits.projects} projects, and it is full. Delete one under My maps, then choose Save.`,
    space: `Your account holds ${megabytes(limits.bytes)}, and it is full. Make room under My maps, then choose Save.`,
    ceiling: 'The website has no room for new projects right now. Choose Save later to try again.',
    large: 'This project is too large for the website: it may have 10 MB without its pictures. Two smaller projects would fit.',
  }[why as string] ?? "The website didn't accept this project. Please tell us with Help, Report something….";
}

/** Before another project is made. */
export const fullWords = ({ limits }: Pick<Me, 'limits'>): string => `Your account has room for ${limits.projects} projects, and it is full. Delete one under My maps first.`;

/** What to say when something asked of the account didn't work. */
export function troubleWords(e: unknown, me: Pick<Me, 'limits'>): string {
  const kind = e instanceof AccountError ? e.kind : 'offline';
  switch (kind) {
    case 'offline': return "The website can't be reached. Check your internet connection, then try again.";
    case 'login': return "You're logged out. Log in again, then try once more.";
    case 'other-account': return 'Somebody else is logged in on this computer now. Log in again, then try once more.';
    case 'not-found': case 'deleted': return 'This project was deleted.';
    case 'newer': return 'This project was changed in another window.';
    default: return refusedWords(kind, me);
  }
}

/** The login page in a window of its own: the work here stays open. */
export const openLogin = (): void => void window.open(`${SITE}login/?to=window`, '_blank', 'popup,width=520,height=700');

/** Tells what keeps the open project from being saved online, once for each trouble and again when the GM presses Save. */
export function watchHome(app: App, home: AccountHome, actions: Pick<ProjectActions, 'openOnline' | 'session'>, person: Pick<Person, 'me'>): void {
  let told = '', shown: { key: string; close: () => void } | null = null, waiting = false, warned = false;

  const tell = async (s: SaveState): Promise<void> => {
    const kept = home.noCopy ? NO_COPY : 'Your work is kept on this computer.';
    let closed!: () => void;
    const until = new Promise<void>((r) => (closed = r));
    const key = told;
    shown = { key, close: closed };
    const ask = <T extends string>(body: string, ...buttons: [T, string][]) => showDialog<T>({
      title: 'Not saved online', body, until, enter: true,
      buttons: buttons.map(([value, label], i) => ({ value, label, primary: i === buttons.length - 1 })),
    });
    const mine = async () => void (await home.keepAsCopy());
    if (s.is === 'asks' && s.why === 'newer') {
      const a = await ask('This project was changed in another window.', ['mine', 'Keep mine as a copy'], ['newer', 'Open the newer one']);
      if (a === 'mine') await mine();
      else if (a === 'newer') await actions.openOnline(home.id!, true);
    } else if (s.is === 'asks') {
      if (await ask('This project was deleted in another window.', ['mine', 'Keep mine as a copy'])) await mine();
    } else if (s.is === 'login') {
      if (await ask(`You're logged out. ${kept}`, ['login', 'Log in'])) openLogin();
    } else if (s.is === 'other-account') {
      const now = await new AccountApi(null).me().then((m) => m.name, () => null);
      if (shown?.key !== key) return;
      const who = now === null ? "Somebody else is logged in on this computer now" : `You're logged in as ${now} now`, whose = now === null ? 'their' : `${now}'s`;
      if (await ask(`${who}. This project is ${person.me.name}'s, and nothing of it was saved to ${whose} account. ${kept}`, ['login', 'Log in again'])) openLogin();
    } else if (s.is === 'refused') {
      const picture = s.picture === undefined ? undefined : app.library.get(`user:${s.picture}`)?.name ?? 'without a name';
      await ask(`${refusedWords(s.why, person.me, picture)}${picture !== undefined ? '' : ` ${kept}`}`, ['ok', 'OK']);
    }
    if (shown?.key === key) shown = null;
  };

  /** Waits until nothing is in the way: another window of the app, or a drag. */
  const soon = () => {
    if (waiting) return;
    waiting = true;
    const look = () => {
      if (dialogOpen() || app.midway) return void setTimeout(look, 300);
      waiting = false;
      const { state } = home, key = keyOf(state);
      if (!quiet(state) && key !== told) {
        told = key;
        void tell(state);
      }
    };
    look();
  };
  const quiet = (s: SaveState) => s.is === 'saved' || s.is === 'saving' || s.is === 'offline';
  const keyOf = (s: SaveState) => JSON.stringify([home.presses, home.id, s]);

  home.onState(() => {
    const { state } = home;
    if (state.is === 'saved') told = '';
    if (shown && keyOf(state) !== shown.key) {
      shown.close();
      shown = null;
    }
    if (!quiet(state) && keyOf(state) !== told) soon();
    if (!home.noCopy) warned = false;
    else if (!warned && state.is === 'offline') {
      warned = true;
      app.notify(NO_COPY);
    }
  });
}

/** Neither the account nor the browser has the work: whether the GM stays. */
export async function askToStay(name: string): Promise<boolean> {
  return (await showDialog({
    title: 'Not saved',
    body: `The latest changes in “${name}” couldn't be saved online, and this browser can't keep a copy. Stay, and choose File, Download a copy… to keep them.`,
    buttons: [{ label: 'Leave without them', value: 'leave' }, { label: 'Stay', value: 'stay', primary: true }],
    enter: true,
  })) !== 'leave';
}

export const tellTrouble = (title: string, e: unknown, me: Pick<Me, 'limits'>): Promise<void> => messageDialog(title, troubleWords(e, me));
