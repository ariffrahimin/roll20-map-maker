import { ACTIONS, type ActionId } from './keymap';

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

/** What a field does with keys: a box that takes typing, a list, or a control worked by a few keys (slider, tick box, radio, colour). Null for anything else. */
export function fieldKind(target: EventTarget | null): 'text' | 'list' | 'control' | null {
  if (!isField(target)) return null;
  const { tagName, type } = target as HTMLInputElement;
  if (tagName === 'SELECT') return 'list';
  return tagName === 'INPUT' && CONTROLS.has(type) ? 'control' : 'text';
}

const CONTROLS = new Set(['range', 'checkbox', 'radio', 'color']);
/** The keys that work a control itself. */
const CONTROL_KEYS = new Set([' ', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
/** New, Open, Save, Export and the like: they work from any field. */
export const FILE_ACTIONS: ReadonlySet<ActionId> = new Set(ACTIONS.filter((a) => a.group === 'Project').map((a) => a.id));

/** True when a press belongs to the field it lands in and not to the editor, where it would mean `action`. False outside fields. */
export function fieldKeeps(target: EventTarget | null, action: ActionId | null, e: KeyboardEvent, isMac: boolean): boolean {
  const kind = fieldKind(target);
  if (!kind) return false;
  const forFile = action !== null && FILE_ACTIONS.has(action);
  // Esc is for the tool, but in a colour field for the picker, which may be open.
  if (kind === 'control') return !forFile && (CONTROL_KEYS.has(e.key) || (e.key === 'Escape' && (target as HTMLInputElement).type === 'color'));
  if (!forFile) return true;
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return false;
  // The GM may give a File action any key, but what types a character must type it: also with Alt (Option on a Mac,
  // numbers on Windows) and with AltGr, which Windows reports as Ctrl+Alt. Ctrl+Z is the text's own.
  const command = isMac ? e.metaKey : e.ctrlKey && !e.altKey && !e.getModifierState('AltGraph');
  return !command || (kind === 'text' && e.key.toLowerCase() === 'z');
}

/**
 * Tells whether Space or Enter is for the button it lands on: when the GM got there with the Tab key, and until the mouse
 * is used again. `:focus-visible` can't tell: a button that was clicked matches it too, from the next key on.
 */
export function watchButtonKeys(): (e: KeyboardEvent) => boolean {
  let byTab = false;
  window.addEventListener('pointerdown', () => { byTab = false; }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) byTab = true; }, true);
  return (e) => byTab && (e.key === ' ' || e.key === 'Enter') && !!(e.target as Element).closest?.('button');
}

/** True when copy, cut, paste or duplicate is meant for the page and not for the map. */
export function isForPage(action: ClipAction | 'duplicate', target: EventTarget | null): boolean {
  // Behind the open list of maps the map is out of sight.
  if (isField(target) || document.querySelector('dialog[open], section.start-screen:not([hidden]), section.map-switcher:not([hidden])')) return true;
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
