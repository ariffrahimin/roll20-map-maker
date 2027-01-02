import type { App } from '../app';
import { DEFAULT_PPG, PPG_OPTIONS } from '../export/sizing';
import type { Settings } from '../settings/settings';
import { EDITOR } from '../site';
import { h } from './dom';
import { buildShortcutsTab } from './shortcutsTab';

export type SettingsTab = 'general' | 'editing' | 'export' | 'shortcuts';

/** Changes settings; the window says so when they couldn't be saved. */
export type ChangeSettings = (patch: Partial<Settings>) => void;

const TABS: readonly [SettingsTab, string][] = [['general', 'General'], ['editing', 'Editing'], ['export', 'Export'], ['shortcuts', 'Shortcuts']];
const NOT_SAVED = "Couldn't save your settings. They hold until the app closes.";

/** Settings with a few values, and those that are on or off. */
type Choice = Exclude<keyof Settings, 'keys' | Switch>;
type Switch = 'sharpMap' | 'checkUpdates' | 'gridAtStart' | 'snap' | 'wheelReversed';

let open: { show(tab: SettingsTab): void } | null = null;

/** Opens the Settings window on a tab, or turns the open one to it. Everything in it applies at once. */
export function openSettingsWindow(app: App, tab: SettingsTab = 'general'): void {
  if (open) return open.show(tab);
  const settings = app.settings;
  /** Bring the controls up to date with the settings. */
  const syncs: (() => void)[] = [];
  const note = h('p.settings-note', { role: 'status' });
  const change: ChangeSettings = (patch) => {
    void settings.set(patch).then((saved) => { note.textContent = saved ? '' : NOT_SAVED; });
  };

  const row = (label: string, control: HTMLElement, hint?: string) => {
    const id = `setting-${control.dataset.setting}`;
    control.setAttribute('aria-labelledby', id);
    return h('div.setting', {}, h('div.setting-name', {}, h('span', { id }, label), hint ? h('small', {}, hint) : null), control);
  };
  const choice = <K extends Choice>(key: K, label: string, options: readonly (readonly [Settings[K], string])[], hint?: string) => {
    const buttons = options.map(([v, name]) => h('button', { type: 'button', dataset: { value: String(v) }, onclick: () => change({ [key]: v } as Partial<Settings>) }, name));
    syncs.push(() => buttons.forEach((b, i) => {
      const on = settings.get()[key] === options[i][0];
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }));
    return row(label, h('div.segmented', { role: 'group', dataset: { setting: key } }, ...buttons), hint);
  };
  const onOff = (key: Switch, label: string, hint?: string) => {
    const box = h('input', { type: 'checkbox', dataset: { setting: key }, onchange: () => change({ [key]: box.checked }) });
    syncs.push(() => { box.checked = settings.get()[key]; });
    return row(label, box, hint);
  };

  const shortcuts = buildShortcutsTab(app, change);
  const pages: Record<SettingsTab, HTMLElement[]> = {
    general: [
      choice('theme', 'Theme', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]),
      choice('textSize', 'Text size', [['normal', 'Normal'], ['large', 'Large']]),
      onOff('sharpMap', 'Sharp map', 'Uses all the detail your screen has. Turn it off if the app feels slow. Exports stay the same.'),
      ...(EDITOR ? [] : [choice('recoveryMinutes', 'Save a recovery copy every', [[1, '1 minute'], [5, '5 minutes'], [10, '10 minutes']],
        "Offered on the start screen if the app closes unexpectedly. It doesn't replace Save."),
      onOff('checkUpdates', 'Check for updates at start')]),
    ],
    editing: [
      onOff('gridAtStart', 'Show the grid at start', 'The Grid button still shows or hides it at any time.'),
      onOff('snap', 'Snap to the grid', 'Hold Alt while placing or moving to do the opposite.'),
      choice('wheelSpeed', 'Wheel zoom speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']]),
      onOff('wheelReversed', "Reverse the wheel's direction"),
    ],
    export: [
      choice('exportKind', 'What to export', [['uvtt', 'Roll20 map file'], ['image', 'Image only']]),
      choice('exportPpg', 'Resolution', PPG_OPTIONS.map((p) => [p, `${p} px`] as const), `Pixels per square. Roll20 uses ${DEFAULT_PPG}.`),
      choice('exportFormat', 'Image format', [['png', 'PNG'], ['webp', 'WebP']], 'PNG looks best. WebP makes a smaller file.'),
      h('p.hint', {}, 'The export window starts with these. You can still choose differently there.'),
    ],
    shortcuts: [shortcuts.el],
  };

  const panels = TABS.map(([id]) => h('div.settings-page', { id: `settings-${id}`, role: 'tabpanel', 'aria-labelledby': `settings-tab-${id}` }, ...pages[id]));
  const tabs = TABS.map(([id, label]) => h('button.settings-tab', {
    type: 'button', id: `settings-tab-${id}`, role: 'tab', dataset: { tab: id }, 'aria-controls': `settings-${id}`, onclick: () => show(id),
  }, label));
  const show = (id: SettingsTab) => TABS.forEach(([t], i) => {
    const on = t === id;
    tabs[i].setAttribute('aria-selected', String(on));
    tabs[i].tabIndex = on ? 0 : -1;
    panels[i].hidden = !on;
    if (on) tabs[i].focus();
  });
  const list = h('div.settings-tabs', { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Settings', onkeydown: (e: KeyboardEvent) => {
    const at = tabs.indexOf(e.target as HTMLButtonElement), n = tabs.length;
    const to = { ArrowDown: (at + 1) % n, ArrowUp: (at + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    show(TABS[to][0]);
  } }, ...tabs);

  const dlg = h('dialog.modal.settings', { 'aria-label': 'Settings' },
    h('h2', {}, 'Settings'), list, h('div.settings-pages', {}, ...panels),
    h('div.settings-foot', {}, note, h('button.primary', { type: 'button', onclick: () => close() }, 'Done')));
  const sync = () => syncs.forEach((f) => f());
  const stop = settings.onChange(sync);
  const self = { show };
  // All at once: the browser's `close` event can come after the next key, which the hidden window would swallow.
  const close = () => {
    if (open !== self) return;
    open = null;
    stop();
    shortcuts.stop();
    dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dlg.addEventListener('close', close);
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  sync();
  document.body.append(dlg);
  dlg.showModal();
  open = self;
  show(tab);
}
