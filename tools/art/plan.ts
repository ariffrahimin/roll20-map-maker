// Which images a run generates and which it only re-cleans. Pure, so it is unit-tested without network.
import { PIECES, type Piece } from './pieces';

/** How many requests were made, by the logs that are kept of them: the longest one is right. */
export const callsUsed = (logs: string[]): number => Math.max(0, ...logs.map((l) => l.split('\n').filter((line) => line.trim()).length));

export type Job = { piece: Piece; version: number };

export const allJobs = (pieces: Piece[] = PIECES): Job[] =>
  pieces.flatMap((piece) => Array.from({ length: piece.versions }, (_, i) => ({ piece, version: i + 1 })));

/** `tree` is every version of tree, `tree-2` only version 2. */
export function selectJobs(only: string[], pieces: Piece[] = PIECES): Job[] {
  const picked: Job[] = [];
  for (const token of only) {
    const whole = pieces.find((p) => p.name === token);
    if (whole) {
      picked.push(...allJobs(pieces).filter((j) => j.piece === whole));
      continue;
    }
    const m = /^(.*)-(\d+)$/.exec(token);
    const piece = m && pieces.find((p) => p.name === m[1]);
    const version = m ? Number(m[2]) : 0;
    if (!piece || version < 1 || version > piece.versions) {
      throw new Error(`--only: no piece or version called "${token}"`);
    }
    picked.push({ piece, version });
  }
  return picked.filter((j, i) => picked.findIndex((k) => k.piece === j.piece && k.version === j.version) === i);
}

/**
 * Default run: nothing with a cleaned file is touched; a missing one is re-cleaned from its raw file
 * if there is one (no call, so a clean-up failure never costs a second call), else generated.
 * With `only`, the named images are always generated again. A piece painted in another service is
 * never generated here: it is listed in `elsewhere` until its raw file has been saved.
 */
export function planRun(
  only: string[] | null,
  has: { cleaned: (j: Job) => boolean; raw: (j: Job) => boolean },
  pieces: Piece[] = PIECES,
): { generate: Job[]; reclean: Job[]; elsewhere: Job[] } {
  const split = (jobs: Job[]) => ({ generate: jobs.filter((j) => !j.piece.service), elsewhere: jobs.filter((j) => j.piece.service) });
  if (only) return { ...split(selectJobs(only, pieces)), reclean: [] };
  const missing = allJobs(pieces).filter((j) => !has.cleaned(j));
  return { ...split(missing.filter((j) => !has.raw(j))), reclean: missing.filter((j) => has.raw(j)) };
}
