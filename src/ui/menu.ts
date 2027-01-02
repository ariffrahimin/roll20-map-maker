import { h } from './dom';
import { icon, type IconName } from './icons';

export interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  /** Tooltip, e.g. why an item is disabled. */
  title?: string;
  /** Shortcut shown at the right of the item, e.g. "Ctrl+S". */
  hint?: string;
  /** Makes the item a radio/check item showing this state. */
  checked?: boolean;
  /** Copied to the item's `data-action`, so the UI and tests can find it. */
  id?: string;
  /** In place of the check mark's room. */
  icon?: IconName;
  /** Draws a divider above the item. */
  separatorBefore?: boolean;
}

let closeOpen: (() => void) | null = null;
/** The button that opened the menu now showing, if one was given. */
let openAnchor: HTMLElement | null = null;

/** Whether the menu now showing was opened from `anchor`. */
export function menuOpenFrom(anchor: HTMLElement): boolean {
  return closeOpen !== null && openAnchor === anchor;
}

/** Closes the menu now showing, if any. */
export function closeMenu(): void {
  closeOpen?.();
}

/**
 * A small pop-up menu at a point on screen (`div.menu` with a `button[data-item]` per item).
 * Closes when an item is chosen, on Esc, or on a click outside it. Only one is open at a time.
 * With `up` the menu stands on the point in place of hanging from it. A press on `anchor` (the button that opened it) is not "outside": that button's own click decides.
 * `head` stands above the items and names the menu; it is no item itself.
 */
export function showMenu(at: { x: number; y: number; up?: boolean }, items: MenuItem[], anchor?: HTMLElement, head?: HTMLElement): void {
  closeOpen?.();
  const returnFocus = document.activeElement as HTMLElement | null;
  const buttons = items.map((it) => {
    const b = h('button', {
      type: 'button', role: it.checked === undefined ? 'menuitem' : 'menuitemradio', dataset: { item: it.label }, disabled: !!it.disabled, title: it.title,
      onclick: () => {
        close();
        it.action();
      },
    }, h('span.check', { 'aria-hidden': 'true' }, it.icon ? icon(it.icon, 17) : it.checked ? '✓' : ''), h('span.label', {}, it.label), it.hint ? h('span.hint', {}, it.hint) : '');
    if (it.checked !== undefined) b.setAttribute('aria-checked', String(it.checked));
    if (it.id) b.dataset.action = it.id;
    return b;
  });
  if (head) head.id = 'menu-head';
  const el = h('div.menu', { role: 'menu', ...(head && { 'aria-labelledby': head.id }) }, head, ...items.flatMap((it, i) => it.separatorBefore ? [h('hr.menu-separator', { role: 'separator' }), buttons[i]] : [buttons[i]]));

  const move = (step: 1 | -1) => {
    const enabled = buttons.filter((b) => !b.disabled);
    if (!enabled.length) return;
    const i = enabled.indexOf(document.activeElement as HTMLButtonElement);
    enabled[(i + step + enabled.length) % enabled.length].focus();
  };
  // Capture on the window, so the editor's own keys (tool shortcuts, Esc, Enter, Space) don't
  // also act while the menu is open.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      returnFocus?.focus?.();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopImmediatePropagation();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if ((e.key === 'Enter' || e.key === ' ') && el.contains(document.activeElement)) {
      e.stopImmediatePropagation(); // the focused item's own click still happens
    } else {
      close();
    }
  };
  const onPointer = (e: Event) => {
    if (!el.contains(e.target as Node) && !anchor?.contains(e.target as Node)) close();
  };
  const close = () => {
    if (closeOpen !== close) return;
    closeOpen = null;
    openAnchor = null;
    el.remove();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('blur', close);
    window.removeEventListener('resize', close);
  };
  closeOpen = close;
  openAnchor = anchor ?? null;
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('blur', close);
  window.addEventListener('resize', close);

  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(at.up ? at.y - r.height : at.y, window.innerHeight - r.height - 4))}px`;
  buttons.find((b) => !b.disabled)?.focus();
}
