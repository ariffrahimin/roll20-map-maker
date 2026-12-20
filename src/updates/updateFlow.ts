import type { AvailableUpdate } from '../platform/types';

/** The app's version, from package.json. */
export const APP_VERSION: string = __APP_VERSION__;

/** The GM's answer when updating with unsaved changes: Save and update, Update without saving, Cancel. */
export type UpdateChoice = 'save' | 'discard' | 'cancel';

export interface UpdateDeps {
  isDirty(): boolean;
  /** Saves the open project; resolves true if it is now saved (false if the GM cancelled). */
  save(): Promise<boolean>;
  askUnsaved(): Promise<UpdateChoice>;
  progress(fraction: number | null): void;
  relaunch(): Promise<void>;
}

export type UpdateResult = 'restarting' | 'cancelled' | { failed: string };

/** Runs updates one at a time: a second call while one is running gets the first call's promise. */
export function createUpdater(deps: UpdateDeps): { run(update: AvailableUpdate): Promise<UpdateResult> } {
  let running: Promise<UpdateResult> | null = null;
  const once = async (update: AvailableUpdate): Promise<UpdateResult> => {
    if (deps.isDirty()) {
      const choice = await deps.askUnsaved();
      if (choice === 'cancel') return 'cancelled';
      if (choice === 'save' && !(await deps.save())) return 'cancelled';
    }
    try {
      await update.install((f) => deps.progress(f));
    } catch (e) {
      return { failed: e instanceof Error ? e.message : String(e) };
    }
    await deps.relaunch();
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
