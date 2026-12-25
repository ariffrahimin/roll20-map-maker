import type { Command } from '../model/history';

const same = (a: string[], b: string[]): boolean => a.length === b.length && new Set([...a, ...b]).size === a.length;

/**
 * What was selected before and after a step that can give things other ids: a wall that two rooms share stays with
 * one of them, and the other gets its own. Undo and Redo bring that selection back, so that a house stays whole.
 */
export class StepPicks {
  /** By step, so that no selection crosses to another map, and a step that is forgotten takes its own along. */
  private picks = new WeakMap<Command, { before: string[]; after: string[] }>();

  note(step: Command, before: string[], after: string[]): void {
    this.picks.set(step, { before, after });
  }

  /** What to select once `step` is undone or redone, while `now` is selected; null when something else was picked since, which then stays. */
  back(step: Command | null, way: 'undo' | 'redo', now: string[]): string[] | null {
    const picks = step && this.picks.get(step);
    if (!picks) return null;
    const [left, other] = way === 'undo' ? [picks.after, picks.before] : [picks.before, picks.after];
    return same(now, left) ? other : null;
  }
}
