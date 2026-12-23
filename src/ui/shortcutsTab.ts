import type { App } from '../app';
import { assignKey, refusal, resetKey, type KeyEdit } from '../editor/keyEdits';
import { ACTIONS, comboLabel, comboOf, isModifierPress, type ActionGroup, type ActionId, type ActionInfo, type Combo } from '../editor/keymap';
import { confirmDialog } from './dialogs';
import { h } from './dom';
import type { ChangeSettings } from './settingsWindow';

export interface Row { label: string; keys: string[] }

/** What the keyboard also does, and always the same way. */
const FIXED_ROWS: readonly Row[] = [
  { label: 'Cancel', keys: ['Esc'] },
  { label: 'Finish a wall, room or path', keys: ['Enter', 'Double-click'] },
];
const MOUSE_ROWS: readonly Row[] = [
  { label: 'Zoom', keys: ['Wheel'] },
  { label: 'Move the map', keys: ['Middle button'] },
  { label: 'Select one more thing, or place another', keys: ['Shift+click'] },
  { label: 'Paint a straight line with the pencil', keys: ['Shift+click'] },
  { label: 'Place without snapping, or with it when snapping is off', keys: ['Alt'] },
  { label: 'Erase with Rooms, caves or Scatter', keys: ['Alt+drag'] },
  { label: 'Take a point out of a path', keys: ['Alt+click'] },
];
export const OTHER_ROWS: readonly Row[] = [...FIXED_ROWS, ...MOUSE_ROWS];

/** Whether every word of the search is in the row's name or keys. One letter means that key, or a name starting with it. */
export function matchesSearch(row: Row, query: string): boolean {
  const label = row.label.toLowerCase(), keys = row.keys.map((k) => k.toLowerCase());
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => (w.length === 1
    ? label.split(/[\s(]+/).some((x) => x.startsWith(w)) || keys.some((k) => k === w || k.endsWith(`+${w}`))
    : label.includes(w) || keys.some((k) => k.includes(w))));
}

/** What a row is in the middle of: waiting for keys (perhaps after some it couldn't use), or asking about a swap. */
type Busy = { id: ActionId; note?: string; swap?: () => KeyEdit };

/** The list of every shortcut, where the GM can change them. Call `stop` when it goes. */
export function buildShortcutsTab(app: App, change: ChangeSettings): { el: HTMLElement; stop(): void } {
  const mac = app.platform.isMac;
  const label = (c: Combo) => comboLabel(c, mac);
  const nameOf = (id: ActionId) => ACTIONS.find((a) => a.id === id)!.label;
  const saved = () => app.settings.get().keys;
  let busy: Busy | null = null;

  /** Carries out a change of keys, or shows on the row why not. `retry` does the same with a swap. */
  const apply = (id: ActionId, edit: KeyEdit, wanted: readonly Combo[], retry: () => KeyEdit) => {
    if ('overrides' in edit) {
      setBusy(null);
      change({ keys: edit.overrides });
    } else if ('refused' in edit) setBusy({ id, note: edit.refused });
    else {
      const key = wanted.find((c) => app.keys.table[edit.taken].includes(c))!;
      setBusy({ id, note: `${label(key)} is ${nameOf(edit.taken)}. Swap them?`, swap: retry });
    }
    focusRow(id);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!busy) return;
    const { id, swap } = busy;
    if (swap && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat || isModifierPress(e)) return;
    if (e.key === 'Escape') {
      setBusy(null);
      return focusRow(id);
    }
    const c = comboOf(e, mac);
    if (c === null) return setBusy({ id, note: refusal(id, null, mac)! });
    apply(id, assignKey(saved(), id, c, mac), [c], () => assignKey(saved(), id, c, mac, true));
  };
  /** A click anywhere but on the row's own buttons leaves the keys as they were. */
  const onClick = (e: MouseEvent) => {
    if (busy && !(e.target as Element).closest?.(`[data-key-row="${busy.id}"] button`)) setBusy(null);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('click', onClick, true);

  const keyList = (keys: readonly string[]) => h('span.keys', {}, ...(keys.length ? keys.flatMap((k, i) => (i ? [' or ', h('kbd', {}, k)] : [h('kbd', {}, k)])) : ['No key']));
  const button = (text: string, about: string, onclick: () => void) => h('button', { type: 'button', title: `${text}: ${about}`, onclick }, text);

  const actionRow = (a: ActionInfo): HTMLElement => {
    const mine = busy?.id === a.id ? busy : null, waiting = !!mine && !mine.swap;
    const reset = () => apply(a.id, resetKey(saved(), a.id), a.keys, () => resetKey(saved(), a.id, true));
    const buttons = a.group === 'Fixed' ? []
      : mine?.swap ? [button('Swap', a.label, () => apply(a.id, mine.swap!(), [], mine.swap!)), button('Cancel', a.label, () => { setBusy(null); focusRow(a.id); })]
        : waiting ? [button('Cancel', a.label, () => { setBusy(null); focusRow(a.id); })]
          : [saved()[a.id] && button('Reset', a.label, reset), button('Change', a.label, () => { setBusy({ id: a.id }); focusRow(a.id); })];
    return h('div.key-row', { dataset: { keyRow: a.id }, className: `key-row${mine ? ' busy' : ''}` },
      h('span.key-name', {}, a.label),
      waiting ? h('span.key-wait', {}, 'Press the new keys') : keyList(app.keys.table[a.id].map(label)),
      h('span.key-buttons', {}, ...buttons),
      mine?.note ? h('p.key-note', { role: 'status' }, mine.note) : null);
  };
  const otherRow = (r: Row) => h('div.key-row', {}, h('span.key-name', {}, r.label), keyList(r.keys));
  /** On a Mac, "cmd d" finds ⌘D. */
  const searched = (keys: readonly Combo[]) => keys.flatMap((c) => (mac ? [label(c), comboLabel(c, false).replace('Ctrl+', 'Cmd+')] : [label(c)]));

  const search = h('input', { type: 'search', placeholder: 'Search by name or key', 'aria-label': 'Search by name or key', oninput: () => render() });
  const list = h('div.key-list');
  const resetAll = h('button', { type: 'button', onclick: async () => {
    if (await confirmDialog('Reset all shortcuts', 'Every shortcut gets back the keys it had at first.', 'Reset all')) change({ keys: {} });
  } }, 'Reset all shortcuts');

  function render(): void {
    const q = search.value;
    const section = (name: string, rows: HTMLElement[]) => (rows.length ? [h('h3', {}, name), ...rows] : []);
    const actions = (g: ActionGroup) => ACTIONS.filter((a) => a.group === g && (busy?.id === a.id || matchesSearch({ label: a.label, keys: searched(app.keys.table[a.id]) }, q))).map(actionRow);
    const others = (rows: readonly Row[]) => rows.filter((r) => matchesSearch(r, q)).map(otherRow);
    const all = [
      ...(['Tools', 'Objects', 'Map', 'Project'] as const).flatMap((g) => section(g, actions(g))),
      ...section('Always the same', [...actions('Fixed'), ...others(FIXED_ROWS)]),
      ...section('With the mouse', others(MOUSE_ROWS)),
    ];
    list.replaceChildren(...(all.length ? all : [h('p.hint', {}, 'Nothing is called that, and no shortcut has those keys.')]));
    resetAll.disabled = !Object.keys(saved()).length;
  }
  function setBusy(to: Busy | null): void {
    busy = to;
    render();
  }
  /** Drawing the list anew drops the focus; this gives it to the row's last button. */
  function focusRow(id: ActionId): void {
    list.querySelector<HTMLElement>(`[data-key-row="${id}"] .key-buttons`)?.querySelector<HTMLElement>(busy?.swap ? 'button' : 'button:last-child')?.focus();
  }

  const off = app.on('keys', render);
  render();
  return {
    el: h('div.shortcuts', {}, h('div.key-search', {}, search), list, h('div.key-foot', {}, resetAll)),
    stop() {
      off();
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('click', onClick, true);
    },
  };
}
