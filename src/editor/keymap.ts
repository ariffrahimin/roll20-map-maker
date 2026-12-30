/**
 * Keys as text: 'b', 'shift+r', 'mod+shift+z', 'mod+[', 'space', 'delete'. `mod` is Cmd on a Mac and
 * Ctrl elsewhere. Letters and symbols are what the key types, not where it sits on the keyboard.
 */
export type Combo = string;

export type ActionId =
  | 'tool:select' | 'tool:brush' | 'tool:wall' | 'tool:room' | 'tool:scatter' | 'tool:path' | 'tool:light' | 'tool:text'
  | 'rotate' | 'rotate-back' | 'bigger' | 'smaller' | 'flip' | 'forward' | 'backward' | 'duplicate' | 'delete'
  | 'undo' | 'redo' | 'grid' | 'pan' | 'fit' | 'zoom-actual' | 'zoom-in' | 'zoom-out' | 'floor-up' | 'floor-down'
  | 'new-project' | 'new' | 'open' | 'save' | 'save-as' | 'export' | 'settings' | 'shortcuts'
  | 'copy' | 'cut' | 'paste' | 'select-all';

export type ActionGroup = 'Tools' | 'Objects' | 'Map' | 'Project' | 'Fixed';

export interface ActionInfo {
  id: ActionId;
  group: ActionGroup;
  label: string;
  /** The keys it has until the GM changes them. */
  keys: readonly Combo[];
}

const act = (group: ActionGroup, id: ActionId, label: string, ...keys: Combo[]): ActionInfo => ({ id, group, label, keys });

/** Everything a key can do, in the order the Shortcuts tab shows it. Nothing else may look at `KeyboardEvent.key`, but for Esc and Enter. */
export const ACTIONS: readonly ActionInfo[] = [
  act('Tools', 'tool:select', 'Select', 'v'),
  act('Tools', 'tool:brush', 'Paint', 'b'),
  act('Tools', 'tool:wall', 'Walls', 'w'),
  act('Tools', 'tool:room', 'Rooms', 'o'),
  act('Tools', 'tool:scatter', 'Scatter', 't'),
  act('Tools', 'tool:path', 'Paths', 'p'),
  act('Tools', 'tool:light', 'Lights', 'l'),
  act('Tools', 'tool:text', 'Text', 'n'),
  act('Objects', 'rotate', 'Turn right', 'r'),
  act('Objects', 'rotate-back', 'Turn left', 'shift+r'),
  act('Objects', 'bigger', 'Bigger (object or brush)', ']'),
  act('Objects', 'smaller', 'Smaller (object or brush)', '['),
  act('Objects', 'flip', 'Mirror', 'f'),
  act('Objects', 'forward', 'Bring forward', 'mod+]'),
  act('Objects', 'backward', 'Send back', 'mod+['),
  act('Objects', 'duplicate', 'Duplicate', 'mod+d'),
  act('Objects', 'delete', 'Delete', 'delete', 'backspace'),
  act('Map', 'undo', 'Undo', 'mod+z'),
  act('Map', 'redo', 'Redo', 'mod+shift+z', 'mod+y'),
  act('Map', 'grid', 'Show or hide the grid', 'g'),
  act('Map', 'pan', 'Move the map (hold)', 'space'),
  act('Map', 'fit', 'Fit map', 'mod+0'),
  act('Map', 'zoom-actual', 'Actual size', 'mod+1'),
  act('Map', 'zoom-in', 'Zoom in', 'mod+=', 'mod++'),
  act('Map', 'zoom-out', 'Zoom out', 'mod+-'),
  act('Map', 'floor-up', 'Go up a floor', 'pageup'),
  act('Map', 'floor-down', 'Go down a floor', 'pagedown'),
  act('Project', 'new-project', 'New project', 'mod+shift+n'),
  act('Project', 'new', 'New map', 'mod+n'),
  act('Project', 'open', 'Open project', 'mod+o'),
  act('Project', 'save', 'Save', 'mod+s'),
  act('Project', 'save-as', 'Save as', 'mod+shift+s'),
  act('Project', 'export', 'Export for Roll20', 'mod+e'),
  act('Project', 'settings', 'Settings', 'mod+,'),
  act('Project', 'shortcuts', 'Keyboard shortcuts', '?'),
  act('Fixed', 'copy', 'Copy', 'mod+c'),
  act('Fixed', 'cut', 'Cut', 'mod+x'),
  act('Fixed', 'paste', 'Paste', 'mod+v'),
  act('Fixed', 'select-all', 'Select all', 'mod+a'),
];

export type KeyTable = Readonly<Record<ActionId, readonly Combo[]>>;

export const FIRST_KEYS: KeyTable = Object.fromEntries(ACTIONS.map((a) => [a.id, a.keys])) as unknown as KeyTable;

/** Actions of the active tool, or else for what is picked (see `picked.ts`); the App runs the others. */
export const TOOL_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>(['rotate', 'rotate-back', 'bigger', 'smaller', 'flip', 'forward', 'backward', 'delete']);

/** The actions that change what is picked, or the map with it. */
export const PICK_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([...TOOL_ACTIONS, 'cut', 'paste', 'duplicate', 'select-all']);

/** The only actions that work while the start screen shows. */
export const START_SCREEN_ACTIONS: readonly ActionId[] = ['new-project', 'open', 'settings', 'shortcuts'];

const MODIFIERS = new Set(['shift', 'control', 'alt', 'altgraph', 'meta', 'capslock', 'numlock', 'scrolllock', 'fn', 'fnlock', 'os', 'hyper', 'super']);
/** Presses that name no key: accents waiting for their letter, and input methods. */
const NOT_KEYS = new Set([...MODIFIERS, 'dead', 'process', 'unidentified', 'compose']);

/** True for Shift, Ctrl and the like pressed alone, on the way to a whole shortcut. */
export const isModifierPress = (e: KeyboardEvent): boolean => MODIFIERS.has(e.key.toLowerCase());

/** Digits, punctuation and the like: keys that have no capital form. */
export const isSymbol = (k: string): boolean => k.length === 1 && k === k.toUpperCase();

/** The keys of a press, or null when they can't be a shortcut. */
export function comboOf(e: KeyboardEvent, isMac: boolean): Combo | null {
  const k = e.key === ' ' ? 'space' : e.key.toLowerCase();
  if (!k || NOT_KEYS.has(k)) return null;
  const symbol = isSymbol(k);
  const altGr = symbol && e.getModifierState('AltGraph');
  if (isMac ? e.ctrlKey : e.metaKey) return null;
  // Many keyboards need Alt (Option, AltGr) to type a symbol such as "[". With any other key it isn't ours,
  // and a symbol like "©" is only what Option happens to turn a letter into.
  if (e.altKey && !(symbol && k >= '!' && k <= '~')) return null;
  const mod = (isMac ? e.metaKey : e.ctrlKey) && !altGr;
  return `${mod ? 'mod+' : ''}${e.shiftKey && !symbol ? 'shift+' : ''}${k}`;
}

/** A combo's key without `mod+` and `shift+`. */
export function bareKey(c: Combo): string {
  return c.replace(/^mod\+(?=.)/, '').replace(/^shift\+(?=.)/, '');
}

const KEY_NAMES: Record<string, string> = {
  escape: 'Esc', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', pageup: 'Page Up', pagedown: 'Page Down',
};

/** What the GM reads for a combo, e.g. "⇧⌘Z" or "Ctrl+Shift+Z". */
export function comboLabel(c: Combo, isMac: boolean): string {
  const k = bareKey(c), before = c.slice(0, c.length - k.length);
  const name = KEY_NAMES[k] ?? k[0].toUpperCase() + k.slice(1);
  const mod = before.includes('mod+'), shift = before.includes('shift+');
  return isMac ? `${shift ? '⇧' : ''}${mod ? '⌘' : ''}${name}` : `${mod ? 'Ctrl+' : ''}${shift ? 'Shift+' : ''}${name}`;
}

/** The keys as they are now: what a press means, and what to write beside a menu item or button. */
export class Keymap {
  private actions = new Map<Combo, ActionId>();

  constructor(readonly table: KeyTable, private isMac: boolean) {
    for (const a of ACTIONS) for (const c of table[a.id]) this.actions.set(c, a.id);
  }

  actionFor(e: KeyboardEvent): ActionId | null {
    const c = comboOf(e, this.isMac);
    if (!c) return null;
    const k = bareKey(c), mod = c.startsWith('mod+') && c !== k;
    const found = this.actions.get(c) ?? this.actions.get(`${mod ? 'mod+' : ''}${k}`);
    // Delete, Space and the like also work with Ctrl or Cmd held.
    return found ?? (k.length > 1 ? this.actions.get(k) : undefined) ?? null;
  }

  /** The label of the action's first key, '' when it has none. */
  hint(id: ActionId): string {
    const c = this.table[id][0];
    return c === undefined ? '' : comboLabel(c, this.isMac);
  }

  /** `text (B)`, or just `text` when the action has no key. */
  title(text: string, id: ActionId): string {
    const hint = this.hint(id);
    return hint ? `${text} (${hint})` : text;
  }
}

/** True for keys that reload a browser window: Ctrl/Cmd+R and F5, with or without Shift. */
export function isReload(e: KeyboardEvent, isMac: boolean): boolean {
  const c = comboOf(e, isMac);
  return c !== null && (bareKey(c) === 'f5' || c === 'mod+r' || c === 'mod+shift+r');
}
