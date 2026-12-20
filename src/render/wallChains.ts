import type { Vec2 } from '../model/types';

/** A line of wall to stroke in one go; a closed one also joins its last point back to its first. */
export type Chain = { points: Vec2[]; closed: boolean };

const key = (p: Vec2) => `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)}`;

/**
 * Joins wall runs whose ends meet, so a corner between two walls (rooms keep each side as its own
 * wall) or a wall ending where it started is drawn with a proper corner instead of two flat ends
 * with a notch between them. Only ends where exactly two run ends meet are joined; a junction of
 * three or more walls is already covered by the wall running through it. Pure.
 */
export function joinRuns(runs: Vec2[][]): Chain[] {
  const ends = new Map<string, { run: number; start: boolean }[]>();
  runs.forEach((r, i) => {
    for (const start of [true, false]) {
      const k = key(start ? r[0] : r[r.length - 1]);
      const list = ends.get(k);
      if (list) list.push({ run: i, start });
      else ends.set(k, [{ run: i, start }]);
    }
  });
  /** The other run end joined to this one, if exactly two ends meet here. */
  const partner = (run: number, start: boolean) => {
    const r = runs[run];
    const list = ends.get(key(start ? r[0] : r[r.length - 1]))!;
    if (list.length !== 2) return null;
    return list.find((e) => e.run !== run || e.start !== start)!;
  };

  const used = new Array(runs.length).fill(false);
  const chains: Chain[] = [];
  /** Walk from `run`, entering at its start (or end), through joined ends; returns the points and whether it came back round. */
  const walk = (first: number, fromStart: boolean): Chain => {
    const points: Vec2[] = [];
    let run = first, start = fromStart;
    for (;;) {
      used[run] = true;
      const r = start ? runs[run] : [...runs[run]].reverse();
      points.push(...(points.length ? r.slice(1) : r));
      const next = partner(run, !start);
      if (!next) return { points, closed: false };
      if (next.run === first && next.start === fromStart) {
        points.pop();
        return { points, closed: true };
      }
      if (used[next.run]) return { points, closed: false };
      run = next.run;
      start = next.start;
    }
  };
  // Open chains first, each from a loose end; whatever is left is a loop.
  runs.forEach((_, i) => {
    if (used[i]) return;
    if (!partner(i, true)) chains.push(walk(i, true));
    else if (!partner(i, false)) chains.push(walk(i, false));
  });
  runs.forEach((_, i) => { if (!used[i]) chains.push(walk(i, true)); });
  return chains;
}
