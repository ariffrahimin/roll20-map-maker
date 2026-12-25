import type { AvailableUpdate } from '../platform/types';

/** The app's version, from package.json. */
export const APP_VERSION: string = __APP_VERSION__;

/** The GM's answer when updating with unsaved changes: Save and update, Update without saving, Cancel. */
export type UpdateChoice = 'save' | 'discard' | 'cancel';

export interface UpdateDeps {
  /** The unsaved work, as a number that moves with every change; null when there is none. */
  unsaved(): number | null;
  /** Saves the open project; resolves true if it is now saved (false if the GM cancelled). */
  save(): Promise<boolean>;
  /** Waits for a save that is running; false when it failed or the GM won't leave it behind. */
  saveOver(): Promise<boolean>;
  /** `installed`: the update is in place, and only the restart is left. */
  askUnsaved(installed: boolean): Promise<UpdateChoice>;
  progress(fraction: number | null): void;
  /** The download is done and the install begins. */
  installing(): void;
  relaunch(): Promise<void>;
}

/** 'installed': in place, but the app goes on without a restart; it starts the next time. */
export type UpdateResult = 'restarting' | 'installed' | 'cancelled' | { failed: string };

/** Runs updates one at a time: a second call while one is running gets the first call's promise. */
export function createUpdater(deps: UpdateDeps): { run(update: AvailableUpdate): Promise<UpdateResult> } {
  let running: Promise<UpdateResult> | null = null;
  /** Downloaded, but not installed because the GM cancelled. */
  const downloaded = new WeakSet<AvailableUpdate>();
  const once = async (update: AvailableUpdate): Promise<UpdateResult> => {
    let givenUp: number | null = null;
    /** Waits for a running save, then asks about unsaved work, but for what the GM has given up already. */
    const mayGo = async (installed = false) => {
      if (!(await deps.saveOver())) return false;
      for (let at = deps.unsaved(); at !== null && at !== givenUp; at = deps.unsaved()) {
        const choice = await deps.askUnsaved(installed);
        if (choice === 'cancel' || (choice === 'save' && !(await deps.save()))) return false;
        if (choice === 'discard') givenUp = at;
      }
      return true;
    };
    if (!(await mayGo())) return 'cancelled';
    try {
      if (!downloaded.has(update)) await update.download((f) => deps.progress(f));
      downloaded.add(update);
      // The GM may have worked on while it came down.
      if (!(await mayGo())) return 'cancelled';
      // A failed install starts afresh next time. On Windows a good one ends the app right here.
      downloaded.delete(update);
      deps.installing();
      await update.install();
    } catch (e) {
      return { failed: e instanceof Error ? e.message : String(e) };
    }
    // From here on only on a Mac, where the GM could work on during the install too.
    try {
      if (!(await mayGo(true))) return 'installed';
      await deps.relaunch();
    } catch {
      return 'installed';
    }
    return 'restarting';
  };
  return {
    run(update) {
      running ??= once(update).finally(() => (running = null));
      return running;
    },
  };
}

export type CheckResult = { kind: 'update'; update: AvailableUpdate } | { kind: 'latest' } | { kind: 'failed' };

/** Asks for an update, turning a failed check into `failed` rather than an error. */
export async function checkNow(check: () => Promise<AvailableUpdate | null>): Promise<CheckResult> {
  try {
    const update = await check();
    return update ? { kind: 'update', update } : { kind: 'latest' };
  } catch {
    return { kind: 'failed' };
  }
}
