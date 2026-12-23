/** The platform's command key: Cmd on Mac, Ctrl elsewhere. */
export function isModKey(e: KeyboardEvent, isMac: boolean): boolean {
  return isMac ? e.metaKey : e.ctrlKey;
}

export type ShortcutAction =
  | 'tool:brush' | 'tool:select' | 'tool:wall' | 'tool:room' | 'tool:light' | 'tool:scatter' | 'tool:path'
  | 'grid' | 'undo' | 'redo' | 'save' | 'save-as' | 'open' | 'new' | 'new-project' | 'export'
  | 'copy' | 'cut' | 'paste' | 'duplicate';

/** The only shortcuts that work while the start screen shows. */
export const START_SCREEN_SHORTCUTS: readonly ShortcutAction[] = ['new-project', 'open'];

const PLAIN: Record<string, ShortcutAction> = { b: 'tool:brush', v: 'tool:select', w: 'tool:wall', o: 'tool:room', t: 'tool:scatter', l: 'tool:light', p: 'tool:path', g: 'grid' };
const WITH_MOD: Record<string, ShortcutAction> = { z: 'undo', y: 'redo', s: 'save', o: 'open', n: 'new', e: 'export', c: 'copy', x: 'cut', v: 'paste', d: 'duplicate' };
const WITH_MOD_SHIFT: Record<string, ShortcutAction> = { z: 'redo', n: 'new-project', s: 'save-as' };

/** App-level shortcut for a key press, or null if the active tool should handle it. */
export function matchShortcut(e: KeyboardEvent, isMac: boolean): ShortcutAction | null {
  const k = e.key.toLowerCase();
  if (isModKey(e, isMac)) {
    return (e.shiftKey ? WITH_MOD_SHIFT[k] : undefined) ?? WITH_MOD[k] ?? null;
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
