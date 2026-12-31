import type { Command } from '../model/history';
import type { FloorOf } from '../model/types';

type Listed = { readonly id: string; readonly floor?: FloorOf };

/** Where the floors of a step were when Undo took them away. */
export interface Away {
  /** The whole building then, highest first, also with floors that other steps had taken away before. */
  readonly was: readonly Listed[];
  /** Its ground floor then. */
  readonly ground?: string;
  /** Place in the list of maps, for when nothing of the building is left. */
  readonly at: number;
}

/** One step on several maps: done, undone and forgotten on all of them or on none. */
export interface SharedStep {
  /** What it does, by map. */
  readonly parts: Map<string, Command>;
  /** The map that was open when it was made. */
  readonly from: string;
  /** Those of its maps that it added: Undo takes them away, Redo brings them back. */
  readonly added: Set<string>;
  /** Null while its added floors are there. */
  away: Away | null;
  /** The part on the open map when nothing was done there: it does nothing, but Undo finds the step by it. */
  readonly empty?: Command;
}

/** Which steps in the maps' histories belong together. */
export class SharedSteps {
  private byCommand = new Map<Command, SharedStep>();

  add(step: SharedStep): void {
    for (const c of step.parts.values()) this.byCommand.set(c, step);
  }

  /** The shared step that a map's step is part of. */
  of(c: Command): SharedStep | undefined {
    return this.byCommand.get(c);
  }

  private all(): SharedStep[] {
    return [...new Set(this.byCommand.values())];
  }

  /** Lets go of the shared steps that these are part of, and returns them: their other parts have to go too. */
  drop(steps: readonly Command[]): SharedStep[] {
    const gone = new Set(steps.flatMap((c) => this.byCommand.get(c) ?? []));
    for (const s of gone) for (const c of s.parts.values()) this.byCommand.delete(c);
    return [...gone];
  }

  /** Takes a deleted map out of every step. Returns the steps of which only added floors are left, and lets go of those that do nothing any more, whose `empty` parts have to go. */
  leave(id: string): { onlyAdded: SharedStep[]; idle: SharedStep[] } {
    const left = this.all().filter((s) => {
      const c = s.parts.get(id);
      if (!c) return false;
      this.byCommand.delete(c);
      s.parts.delete(id);
      s.added.delete(id);
      return s.parts.size > 0;
    });
    const idle = left.filter((s) => s.empty && s.parts.size === 1 && [...s.parts.values()][0] === s.empty);
    for (const s of idle) this.byCommand.delete(s.empty!);
    return { onlyAdded: left.filter((s) => s.parts.size === s.added.size), idle };
  }

  /** `building` with the floors that Undo has taken out of it, where they would come back. */
  withAway(building: readonly Listed[]): readonly Listed[] {
    return this.all().reduce<readonly Listed[]>((list, s) => (s.away?.was.some((m) => list.some((x) => x.id === m.id)) ? putBeside(list, s, s.away) : list), building);
  }
}

/** Puts a step's added floors into a list of floors, each beside the one that was nearest to it, rather on the side of the floor the step was made from. */
function putBeside(list: readonly Listed[], { added, from }: SharedStep, { was }: Away): Listed[] {
  const out = [...list], home = was.findIndex((m) => m.id === from);
  const place = (i: number): number => {
    const inward = home >= 0 && home < i ? -1 : 1;
    for (let d = 1; d < was.length; d++) {
      for (const side of [inward, -inward]) {
        const k = out.findIndex((x) => x.id === was[i + side * d]?.id);
        if (k >= 0) return side < 0 ? k + 1 : k;
      }
    }
    return out.length;
  };
  was.forEach((m, i) => { if (added.has(m.id) && !out.some((x) => x.id === m.id)) out.splice(place(i), 0, m); });
  return out;
}

/**
 * The floors of a building once a step's added ones are back in it. `now` is what there is of it, highest first. The ground
 * floor is the one it was, if taking the added floors away again would then leave `now` as it is; else it stays the one it is.
 * `isOpen` says which are open around their house.
 */
export function floorsBack(now: readonly Listed[], step: SharedStep, away: Away, isOpen: (id: string) => boolean): Listed[] {
  const order = putBeside(now, step, away), here = new Set(now.map((m) => m.id)), { was } = away;
  if (!now.length) return order;
  const stays = Math.max(0, now.findIndex((m) => m.floor?.level === 0));
  let ground = order.findIndex((m) => m.id === away.ground);
  const above = order.slice(0, ground + 1).filter((m) => here.has(m.id)).length;
  if (ground < 0 || Math.max(0, above - 1) !== stays) ground = order.findIndex((m) => m.id === now[stays].id);
  const building = now[0].floor?.building ?? was.find((m) => m.floor)!.floor!.building;
  return order.map(({ id }, i) => ({ id, floor: { building, level: ground - i, ...(isOpen(id) && { open: true as const }) } }));
}
