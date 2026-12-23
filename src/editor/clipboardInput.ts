/** The actions a system Edit menu can also ask for, through the page's clipboard events. */
export type ClipAction = 'copy' | 'cut' | 'paste';

/** Longest time, in ms, between a key press and the clipboard event it also causes. */
const ECHO_MS = 100;

/**
 * On a Mac the app's own Edit menu can take Cmd+C, X and V: a press may then reach the page as a key
 * press, as a clipboard event, or as both. This lets each press act once.
 */
export class OnePress {
  private last: { action: ClipAction; from: 'key' | 'event'; at: number } | null = null;

  /** False when this is the other half of a press that has already acted. */
  takes(action: ClipAction, from: 'key' | 'event', now: number): boolean {
    const l = this.last;
    if (l && l.action === action && l.from !== from && now - l.at < ECHO_MS) {
      this.last = null;
      return false;
    }
    this.last = { action, from, at: now };
    return true;
  }
}

/** True for elements that take typing or keys of their own. */
export function isField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true);
}

/** True when copy, cut, paste or duplicate is meant for the page and not for the map. */
export function isForPage(action: ClipAction | 'duplicate', target: EventTarget | null): boolean {
  if (isField(target) || document.querySelector('dialog[open], section.start-screen:not([hidden])')) return true;
  // Text selected on the page can be copied, but nothing can be pasted over it.
  return (action === 'copy' || action === 'cut') && !!getSelection()?.toString();
}

/** Calls `run` for the page's copy, cut and paste events that are meant for the map; `can` says whether there is anything to act on. */
export function bindClipboardEvents(can: (a: ClipAction) => boolean, run: (a: ClipAction) => void): void {
  for (const action of ['copy', 'cut', 'paste'] as const) {
    window.addEventListener(action, (e) => {
      if (isForPage(action, e.target)) return;
      e.preventDefault();
      run(action);
    });
    // Prevented means "yes, this can be done": WebKit then keeps the system menu's item enabled.
    window.addEventListener(`before${action}`, (e) => {
      if (!isForPage(action, e.target) && can(action)) e.preventDefault();
    });
  }
}
