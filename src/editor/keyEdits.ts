import { ACTIONS, FIRST_KEYS, bareKey, comboLabel, isSymbol, type ActionId, type Combo, type KeyTable } from './keymap';

/** Only the actions whose keys the GM changed. An empty list means "No key". */
export type KeyOverrides = Readonly<Partial<Record<ActionId, readonly Combo[]>>>;

/** A change of keys: the new overrides, the action that has the keys already, or why it can't be done. */
export type KeyEdit = { overrides: KeyOverrides } | { taken: ActionId } | { refused: string };

const FIXED = ACTIONS.filter((a) => a.group === 'Fixed');
/** Keys the computer or the window needs: quit, close, hide, minimise, select all, and Tab to move between controls. */
const RESERVED = { mac: ['mod+q', 'mod+w', 'mod+h', 'mod+m', 'mod+a', 'tab', 'shift+tab'], other: ['mod+a', 'tab', 'shift+tab'] };
const PAN_NEEDS = 'Move the map is held down, so it needs a single key.';

const same = (a: readonly Combo[], b: readonly Combo[]): boolean => a.length === b.length && a.every((c, i) => c === b[i]);

/** Every action's keys now. An override beats another action's first key, which then goes. */
export function keyTable(o: KeyOverrides): KeyTable {
  const given = new Set(Object.values(o).flat());
  return Object.fromEntries(ACTIONS.map((a) => [a.id, o[a.id] ?? a.keys.filter((c) => !given.has(c))])) as unknown as KeyTable;
}

/** Why these keys can't be used for this action, or null. `combo` is null for a press that can't be a shortcut. */
export function refusal(id: ActionId, combo: Combo | null, isMac: boolean): string | null {
  if (FIXED.some((a) => a.id === id)) return "These keys can't be changed.";
  if (combo === null) return `That can't be a shortcut. Use a key, with ${isMac ? 'Cmd' : 'Ctrl'} or Shift if you like.`;
  const label = comboLabel(combo, isMac), k = bareKey(combo);
  const fixed = FIXED.find((a) => a.keys.includes(combo));
  if (fixed) return `${label} is ${fixed.label} and can't be changed.`;
  if (k === 'escape' || k === 'enter') return `${label} is used to cancel and finish.`;
  if ((isMac ? RESERVED.mac : RESERVED.other).includes(combo)) return `Your computer needs ${label} itself.`;
  if (id === 'pan' && combo !== k) return PAN_NEEDS;
  return null;
}

/** Gives `id` exactly `keys`. Another action that has one of them is reported, or with `swap` takes `id`'s old keys instead. */
function give(o: KeyOverrides, id: ActionId, keys: readonly Combo[], swap: boolean): KeyEdit {
  const table = keyTable(o);
  const holders = ACTIONS.filter((a) => a.id !== id && table[a.id].some((c) => keys.includes(c)));
  if (holders.length && !swap) return { taken: holders[0].id };
  const next: Partial<Record<ActionId, readonly Combo[]>> = { ...o, [id]: keys };
  let old = table[id].filter((c) => !keys.includes(c));
  for (const { id: other } of holders) {
    // The first of them takes the old keys, in the place of the one it gives up.
    const at = table[other].findIndex((c) => keys.includes(c));
    const list = table[other].flatMap((c, i) => (i === at ? old : keys.includes(c) ? [] : [c]));
    if (other === 'pan' && list.some((c) => c !== bareKey(c))) return { refused: PAN_NEEDS };
    next[other] = list;
    old = [];
  }
  for (const a of ACTIONS) if (next[a.id] && same(next[a.id]!, FIRST_KEYS[a.id])) delete next[a.id];
  return { overrides: next };
}

/** Gives `id` the one key `combo`. With `swap`, an action that has it takes `id`'s old keys instead. */
export function assignKey(o: KeyOverrides, id: ActionId, combo: Combo, isMac: boolean, swap = false): KeyEdit {
  const refused = refusal(id, combo, isMac);
  return refused ? { refused } : give(o, id, [combo], swap);
}

/** Gives `id` its first keys back; `taken` and `swap` as for `assignKey`. */
export function resetKey(o: KeyOverrides, id: ActionId, swap = false): KeyEdit {
  return give(o, id, FIRST_KEYS[id], swap);
}

/** Whether text from a file is a combo as `comboOf` writes them. */
function isCombo(c: unknown): c is Combo {
  if (typeof c !== 'string' || !/^(mod\+)?(shift\+)?(.|[a-z][a-z0-9]+)$/u.test(c)) return false;
  const k = bareKey(c);
  return k === k.toLowerCase() && k !== ' ' && !(isSymbol(k) && c.includes('shift+'));
}

/** Reads saved overrides, leaving out what can't be used: a key named twice stays with the first action. Never throws. */
export function parseOverrides(raw: unknown, isMac: boolean): KeyOverrides {
  const out: Partial<Record<ActionId, readonly Combo[]>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const seen = new Set<Combo>();
  for (const a of ACTIONS) {
    const saved = (raw as Record<string, unknown>)[a.id];
    if (a.group === 'Fixed' || !Array.isArray(saved)) continue;
    const keys = saved.filter((c): c is Combo => isCombo(c) && !refusal(a.id, c, isMac) && !seen.has(c) && !!seen.add(c));
    if (saved.length && !keys.length) continue;
    if (!same(keys, a.keys)) out[a.id] = keys;
  }
  return out;
}
