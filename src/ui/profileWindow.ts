import { AccountError, type LoginWay } from '../account/api';
import type { Person } from '../account/person';
import { megabytes, sinceWords } from '../account/when';
import { SITE } from '../site';
import { confirmDialog, messageDialog, showDialog, showRenameDialog } from './dialogs';
import { h } from './dom';
import { troubleWords } from './homeWindow';
import { face, whileShown } from './person';

/** Leaves the account, and says so when that didn't work. */
export interface Ways {
  logOut(everywhere?: boolean): Promise<void>;
  /** Rejects when the account is still there. */
  deleteAccount(name: string): Promise<void>;
}

const WAYS: readonly [LoginWay, string][] = [['google', 'Google'], ['discord', 'Discord']];
const plain = (name: string) => name.trim().normalize();
let open = false;

/** The profile: who it is, how full the account is, the ways to log in, and the ways out. */
export function openProfileWindow(person: Person, ways: Ways): void {
  if (open) return;
  open = true;
  const tell = (title: string, e: unknown) => {
    if (!(e instanceof AccountError)) throw e;
    return messageDialog(title, troubleWords(e, person.me));
  };
  const button = (label: string, onclick: () => void, more: Record<string, unknown> = {}) => h('button', { type: 'button', onclick, ...more }, label);

  const rename = async () => {
    const name = await showRenameDialog('Change name', 'Name', person.me.name, 'Save');
    if (name === null || name === person.me.name) return;
    await person.changeName(name).catch((e) => (e instanceof AccountError && e.kind === 'bad' ? messageDialog('Change name', 'This name has nothing in it that can be shown.') : tell('Could not change the name', e)));
  };
  const everywhere = async () => {
    if (await confirmDialog('Log out everywhere', 'This logs you out on every computer and browser, this one too.', 'Log out everywhere')) await ways.logOut(true);
  };
  const remove = async () => {
    const { name } = person.me, typed = h('input', { type: 'text', name: 'name', autocomplete: 'off' });
    const sure = () => plain(typed.value) === plain(name);
    const sync = () => { const b = typed.closest('dialog')?.querySelector<HTMLButtonElement>('[data-value=delete]'); if (b) b.disabled = !sure(); };
    typed.addEventListener('input', sync);
    const answer = showDialog({
      title: 'Delete my account',
      className: 'typed-sure',
      body: h('div.form', {},
        h('p', {}, 'All your projects, pictures, saved rooms and logins are deleted at once and for good. Nobody can bring them back.'),
        h('label.field', {}, h('span', {}, 'Type your name'), typed),
        h('p.hint', {}, `Your name here is ${name}.`)),
      buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Delete for good', value: 'delete', primary: true }],
    });
    sync();
    if ((await answer) !== 'delete') return;
    try {
      await ways.deleteAccount(name);
    } catch (e) {
      if (e instanceof AccountError && e.kind === 'bad') await person.refresh();
      if (person.me.name === name && e instanceof AccountError && e.kind === 'bad') return messageDialog('Could not delete the account', "Nothing was deleted: the website didn't accept the name. Please try again.");
      if (person.me.name === name) return tell('Could not delete the account', e);
      await messageDialog('Delete my account', `Nothing was deleted: you changed your name meanwhile. Your name is ${person.me.name} now.`);
    }
  };

  const body = h('div.profile-body');
  const part = (title: string, ...rows: HTMLElement[]) => h('section.profile-part', {}, h('h3', {}, title), ...rows);
  const space = (label: string, words: string, is: number, of: number) => h('div.profile-space', {},
    h('div.profile-row', {}, h('span', {}, label), h('small', {}, words)),
    h('div.profile-bar', { 'aria-hidden': 'true' }, h('i', { style: `width:${Math.min(100, (100 * is) / of)}%` })));
  let drawn = '';
  const draw = () => {
    // A button that is being pressed stays the one it is, unless there is something new.
    if (drawn === (drawn = JSON.stringify(person.me))) return;
    const { me } = person, at = (document.activeElement as HTMLElement | null)?.dataset?.keep;
    body.replaceChildren(
      h('div.profile-head', {}, face(me, 'big'), h('div', {}, h('h2', {}, me.name), h('small', {}, `Here since ${sinceWords(me.joined)}`)),
        button('Change name…', () => void rename(), { dataset: { keep: 'name' } })),
      part('Your space',
        space('Projects', `${me.used.projects} of ${me.limits.projects}`, me.used.projects, me.limits.projects),
        space('Maps, pictures and saved rooms', `${megabytes(me.used.bytes)} of ${megabytes(me.limits.bytes)} MB`, me.used.bytes, me.limits.bytes)),
      part('Ways to log in', ...WAYS.map(([way, name]) => {
        const has = me.logins.includes(way);
        return h('div.profile-row', { dataset: { login: way } },
          h('span', {}, name, !has && me.logins.length < 2 && h('small', {}, 'A second way keeps your maps safe if you lose the first.')),
          has ? h('small', {}, 'In use') : button('Add', () => void window.open(`${SITE}api/login/${way}?${new URLSearchParams({ to: 'add-window', for: person.me.id })}`, '_blank', 'popup,width=520,height=700'), { 'aria-label': `Add ${name}`, dataset: { keep: way } }));
      })));
    if (at) body.querySelector<HTMLElement>(`[data-keep="${at}"]`)?.focus();
  };
  const done = button('Done', () => close(), { className: 'primary' });
  const dlg = h('dialog.modal.profile', { 'aria-label': 'Profile' }, body,
    h('div.profile-part.profile-row.profile-out', {},
      h('span', {}, button('Log out', () => void ways.logOut()), button('Log out everywhere', () => void everywhere())),
      button('Delete my account…', () => void remove(), { className: 'quiet-danger' })),
    h('div.buttons', {}, done));
  const close = () => {
    if (!open) return;
    open = false;
    dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('close', close);
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(dlg);
  whileShown(person, dlg, draw);
  dlg.showModal();
  done.focus();
  void person.refresh();
}
