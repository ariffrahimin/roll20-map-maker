// Where a pack is on this computer. Only Node here: the painting tool and plain scripts read it without Vite.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Packs whose art isn't for everyone: a checkout of the private repository, which git ignores here. */
export const PRIVATE = 'private-packs';

/** Where a pack's pictures are: `packs/<id>/`, or for a private one `private-packs/<id>/pictures/`. */
export function picturesOf(id: string, root: string): string {
  const open = join(root, 'packs', id, '/'), closed = join(root, PRIVATE, id);
  if (existsSync(open)) return open;
  if (existsSync(closed)) return join(closed, 'pictures', '/');
  throw new Error(`There is no pack ${id} in packs/ or ${PRIVATE}/ (that one is a checkout of the private art repository; see docs/packs.md)`);
}
