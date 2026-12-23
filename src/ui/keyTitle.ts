import type { App } from '../app';
import type { ActionId } from '../editor/keymap';

/** Titles a button `text (B)` with the action's key, now and whenever the keys change. */
export function keyTitle<E extends HTMLElement>(app: App, el: E, text: string, id: ActionId): E {
  const sync = () => {
    el.title = app.keys.title(text, id);
    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.title);
  };
  app.on('keys', sync);
  sync();
  return el;
}
