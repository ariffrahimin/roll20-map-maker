import type { Me } from '../account/api';
import { firstLetter, type Person } from '../account/person';
import { roomWords } from '../account/when';
import { h } from './dom';
import { openLogin } from './homeWindow';
import { icon } from './icons';
import { closeMenu, menuOpenFrom, showMenu, type MenuItem } from './menu';

/** What the menu under the person's circle does. */
export interface PersonActions {
  profile(): void;
  /** Left out where My maps is already open. */
  myMaps?(): void;
  settings(): void;
  page(name: 'guide' | 'report'): void;
  logOut(): void;
}

/** The first letter of a name in a filled circle. Screen readers pass over it: the name stands beside it. */
export const face = (me: Pick<Me, 'name'>, size: 'small' | 'middle' | 'big' = 'small'): HTMLElement => h(`span.face.${size}`, { 'aria-hidden': 'true' }, firstLetter(me.name));

/** Calls `show` now and whenever something about the person changes, for as long as `el` is on the page. */
export function whileShown(person: Person, el: HTMLElement, show: () => void): void {
  let seen = false;
  const stop = person.onChange(() => {
    seen ||= el.isConnected;
    if (seen && !el.isConnected) stop(); else show();
  });
  show();
}

/** Whose account is open, at the bottom of the bar on the left: its menu, or the way back in once the login has ended. */
export function buildPersonButton(person: Person, actions: PersonActions): HTMLButtonElement {
  const open = () => {
    if (person.loggedOut) return openLogin();
    if (menuOpenFrom(el)) return closeMenu();
    const name = h('b', {}, ''), room = h('small', {}, ''), circle = h('span', {}), head = h('div.menu-person', {}, circle, h('div', {}, name, ' ', room));
    whileShown(person, head, () => {
      circle.replaceChildren(face(person.me, 'middle'));
      name.textContent = person.me.name.trim();
      room.textContent = roomWords(person.me);
    });
    const items: MenuItem[] = [
      { label: 'Profile', icon: 'person', action: actions.profile },
      ...(actions.myMaps ? [{ label: 'My maps', icon: 'map' as const, action: actions.myMaps }] : []),
      { label: 'Settings…', icon: 'gear', action: actions.settings },
      { label: 'How to use Cartogrim', icon: 'help', separatorBefore: true, action: () => actions.page('guide') },
      { label: 'Report something…', icon: 'report', action: () => actions.page('report') },
      { label: 'Log out', icon: 'logout', separatorBefore: true, action: actions.logOut },
    ];
    const r = el.getBoundingClientRect();
    // A window that opens from here gives the focus back to the circle when it closes.
    const back = items.map((i) => ({ ...i, action: () => { el.focus(); i.action(); } }));
    showMenu({ x: r.right + 8, y: r.bottom, up: true }, back, el, head);
    void person.refresh();
  };
  const el = h('button.rail-button.rail-person', { type: 'button', onclick: open });
  person.onChange(() => sync());
  const sync = () => {
    const { name } = person.me;
    if (person.loggedOut) {
      el.replaceChildren(h('span.face.small.out', { 'aria-hidden': 'true' }, icon('person', 17)), h('span.rail-name', {}, 'Log in'));
      el.removeAttribute('aria-label');
      el.removeAttribute('aria-haspopup');
      el.title = "You're logged out. Your work stays here.";
    } else {
      el.replaceChildren(face(person.me), h('span.rail-name', {}, name));
      el.setAttribute('aria-label', `${name}, your account`);
      el.setAttribute('aria-haspopup', 'menu');
      el.title = name;
    }
  };
  sync();
  return el;
}
