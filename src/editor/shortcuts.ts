/** The platform's command key: Cmd on Mac, Ctrl elsewhere. */
export function isModKey(e: KeyboardEvent, isMac: boolean): boolean {
  return isMac ? e.metaKey : e.ctrlKey;
}

export type ShortcutAction =
  | 'tool:brush' | 'tool:select' | 'tool:wall' | 'tool:room' | 'tool:light' | 'tool:scatter' | 'tool:path'
  | 'grid' | 'undo' | 'redo' | 'save' | 'open' | 'new' | 'export';

const PLAIN: Record<string, ShortcutAction> = { b: 'tool:brush', v: 'tool:select', w: 'tool:wall', o: 'tool:room', t: 'tool:scatter', l: 'tool:light', p: 'tool:path', g: 'grid' };
const WITH_MOD: Record<string, ShortcutAction> = { z: 'undo', y: 'redo', s: 'save', o: 'open', n: 'new', e: 'export' };

/** App-level shortcut for a key press, or null if the active tool should handle it. */
export function matchShortcut(e: KeyboardEvent, isMac: boolean): ShortcutAction | null {
  const k = e.key.toLowerCase();
  if (isModKey(e, isMac)) {
    if (k === 'z' && e.shiftKey) return 'redo';
    return WITH_MOD[k] ?? null;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  return PLAIN[k] ?? null;
}

/** Human-readable label for a shortcut, e.g. "⌘Z" or "Ctrl+Z". */
export function shortcutLabel(key: string, mod: boolean, isMac: boolean, shift = false): string {
  if (!mod) return key.toUpperCase();
  if (isMac) return `${shift ? '⇧' : ''}⌘${key.toUpperCase()}`;
  return `Ctrl+${shift ? 'Shift+' : ''}${key.toUpperCase()}`;
}
