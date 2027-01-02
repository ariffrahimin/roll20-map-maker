import type { AvailableUpdate, Platform } from '../platform/types';
import { APP_VERSION, checkNow, createUpdater, type UpdateChoice, type UpdateResult } from '../updates/updateFlow';
import { messageDialog, showDialog } from './dialogs';
import { h } from './dom';
import type { ProjectActions } from './projectActions';

type Run = (u: AvailableUpdate) => Promise<UpdateResult>;

let shown: { el: HTMLElement; progress(fraction: number | null): void; installing(): void } | null = null;
/** The version that is in place and starts with the next start; it is not offered again. */
let installed: string | null = null;

/** Asks what to do with unsaved changes before updating, or before the restart once the update is in place. */
async function askUnsaved(inPlace: boolean): Promise<UpdateChoice> {
  const r = await showDialog({
    title: 'Unsaved changes',
    body: inPlace ? 'The update is installed. Save your changes before the restart?' : 'Save your changes before updating?',
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: inPlace ? 'Restart without saving' : 'Update without saving', value: 'discard' },
      { label: inPlace ? 'Save and restart' : 'Save and update', value: 'save', primary: true },
    ],
  });
  return r ?? 'cancel';
}

/** One updater for the window: unsaved work is asked about, progress shows in the notice. */
export function makeUpdateRunner(platform: Pick<Platform, 'relaunch'>, actions: Pick<ProjectActions, 'session' | 'save' | 'unsaved' | 'saveOver'>, ask = askUnsaved): Run {
  const updater = createUpdater({
    unsaved: () => (actions.unsaved() ? actions.session!.revision : null),
    save: async () => {
      await actions.save();
      // Refused because a save is running? Then that one saves once more, and this waits for it.
      return (await actions.saveOver()) === 'over' && !(actions.session?.dirty ?? false);
    },
    saveOver: async () => (await actions.saveOver()) !== 'stay',
    askUnsaved: ask,
    progress: (f) => shown?.progress(f),
    installing: () => shown?.installing(),
    relaunch: () => platform.relaunch(),
  });
  return (u) => updater.run(u);
}

/** The app's messages keep above the card, as high as it is; without one this is nothing (see .map-notice). */
function keepClear(card: HTMLElement): void {
  new ResizeObserver(() => document.documentElement.style.setProperty('--update-card', `${card.isConnected ? card.offsetHeight + 20 : 0}px`)).observe(card);
}

/** Shows the notice for `update` (replacing any shown); returns a function that removes it. */
export function showUpdateNotice(update: AvailableUpdate, run: Run): () => void {
  shown?.el.remove();
  const status = h('span.update-status', { role: 'status' }, `Map Maker ${update.version} is ready.`);
  const button = (action: string, label: string, onclick: () => void, primary = false) =>
    h(primary ? 'button.primary' : 'button', { type: 'button', dataset: { update: action }, onclick }, label);
  const notes = button('notes', 'What\'s new', () => void messageDialog(`What's new in ${update.version}`,
    h('p.update-notes', {}, update.notes.trim() || 'No notes for this version.')));
  const install = button('install', 'Update and restart', () => void go(), true);
  const later = button('later', 'Later', () => remove());
  const el = h('section.update-notice', { 'aria-label': 'Update' }, status, h('div.update-buttons', {}, notes, later, install));
  const busy = (on: boolean) => {
    for (const b of [notes, install, later]) b.disabled = on;
  };
  const remove = () => {
    el.remove();
    if (shown?.el === el) shown = null;
  };
  const showInstalled = () => {
    status.textContent = `Map Maker ${update.version} is installed. It starts the next time you open Map Maker.`;
    install.remove();
    later.textContent = 'OK';
  };
  const go = async () => {
    busy(true);
    status.textContent = 'Downloading…';
    const r = await run(update);
    if (r === 'restarting') return;
    busy(false);
    if (r === 'installed') {
      installed = update.version;
      return showInstalled();
    }
    status.textContent = `Map Maker ${update.version} is ready.`;
    if (r !== 'cancelled') {
      await messageDialog('Couldn\'t update', `The update could not be installed: ${r.failed}. Your map is as it was; try again later.`);
    }
  };
  shown = {
    el,
    progress: (f) => {
      if (shown?.el === el) status.textContent = f === null ? 'Downloading…' : `Downloading… ${Math.round(f * 100)}%`;
    },
    installing: () => {
      if (shown?.el === el) status.textContent = 'Installing…';
    },
  };
  if (update.version === installed) showInstalled();
  document.body.append(el);
  keepClear(el);
  return remove;
}

/** On the website: another version of the editor is there. */
export function showReloadNotice(reload: () => Promise<void>): void {
  shown?.el.remove();
  const button = (label: string, onclick: () => void, primary = false) => h(primary ? 'button.primary' : 'button', { type: 'button', onclick }, label);
  const go = button('Reload', async () => {
    go.disabled = true;
    await reload();
    go.disabled = false;
  }, true);
  const el = h('section.update-notice', { 'aria-label': 'Update' }, h('span.update-status', { role: 'status' }, 'A new version of Map Maker is ready.'),
    h('div.update-buttons', {}, button('Later', () => el.remove()), go));
  document.body.append(el);
  keepClear(el);
}

/** At start, if the setting is on: checks once and shows the notice if there is an update; shows nothing on failure or none. */
export async function startUpdateCheck(platform: Pick<Platform, 'checkForUpdate'>, run: Run, on: boolean): Promise<void> {
  if (!on) return;
  const r = await checkNow(() => platform.checkForUpdate());
  if (r.kind === 'update') showUpdateNotice(r.update, run);
}

/** The File menu's "Check for updates…". */
export async function checkForUpdatesNow(platform: Pick<Platform, 'checkForUpdate'>, run: Run): Promise<void> {
  const r = await checkNow(() => platform.checkForUpdate());
  if (r.kind === 'update') showUpdateNotice(r.update, run);
  else if (r.kind === 'latest') await messageDialog('Check for updates', `Map Maker ${APP_VERSION} is the latest version.`);
  else await messageDialog('Check for updates', "Couldn't reach the update service. Check your internet connection, or try again later.");
}
