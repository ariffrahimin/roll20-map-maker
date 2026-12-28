import type { FolderResult } from '../assets/library';

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What adding an art folder did, for the GM. */
export function folderText({ added, skipped, changed, resized }: FolderResult, pxPerSquare: number): string {
  const left = skipped ? `skipped ${count(skipped, 'file')} that could not be used (not an image, unreadable, or larger than 8192 px)` : '';
  const said = added || !changed ? [`Added ${count(added, 'image')}${left && !changed ? `, ${left}` : ''}.`] : [];
  if (!changed) return said[0];
  said.push(resized ? `Changed ${count(changed, 'image')} to ${pxPerSquare} pixels per square. Pieces on your maps change size too.` : `Changed ${count(changed, 'image')}.`);
  if (left) said.push(`S${left.slice(1)}.`);
  return said.join(' ');
}
