import type { AvailableUpdate, Platform } from '../platform/types';
import { APP_VERSION, checkNow, createUpdater, type UpdateChoice, type UpdateResult } from '../updates/updateFlow';
import { messageDialog, showDialog } from './dialogs';
import { h } from './dom';
import type { ProjectActions } from './projectActions';

type Run = (u: AvailableUpdate) => Promise<UpdateResult>;

let shown: { el: HTMLElement; progress(fraction: number | null): void } | null = null;

/** Asks what to do with unsaved changes before updating. */
async function askUnsaved(): Promise<UpdateChoice> {
  const r = await showDialog({
    title: 'Unsaved changes',
    body: 'Save your changes before updating?',
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Update without saving', value: 'discard' },
      { label: 'Save and update', value: 'save', primary: true },
    ],
  });
  return r ?? 'cancel';
}

/** One updater for the window: unsaved work is asked about, progress shows in the notice. */
export function makeUpdateRunner(platform: Pick<Platform, 'relaunch'>, actions: Pick<ProjectActions, 'session' | 'save' | 'unsaved' | 'saveOver'>): Run {
  const updater = createUpdater({
    unsaved: () => (actions.unsaved() ? actions.session!.revision : null),
    save: async () => {
      await actions.save();
      return !(actions.session?.dirty ?? false);
    },
    saveOver: async () => (await actions.saveOver()) !== 'stay',
    askUnsaved,
    progress: (f) => shown?.progress(f),
    relaunch: () => platform.relaunch(),
  });
  return (u) => updater.run(u);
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
  const go = async () => {
    busy(true);
    status.textContent = 'Downloading…';
    const r = await run(update);
    if (r === 'restarting') return;
    busy(false);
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
  };
  document.body.append(el);
  return remove;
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
  else await messageDialog('Check for updates', 'Couldn\'t check for updates. Check your internet connection and try again later.');
}
