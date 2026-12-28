import type { FolderResult, RememberedFolder } from '../assets/library';

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What adding an art folder did, for the GM. */
export function folderText({ added, skipped, resized, moved }: FolderResult, now: Pick<RememberedFolder, 'category' | 'pxPerSquare'>): string {
  const said: string[] = [];
  if (added || !(resized || moved)) said.push(`Added ${count(added, 'image')}.`);
  if (resized) said.push(`Changed ${count(resized, 'image')} to ${now.pxPerSquare} pixels per square. Pieces on your maps change size too.`);
  if (moved) said.push(`Moved ${count(moved, 'image')} to ${now.category === 'ground' ? 'Textures' : 'Objects'}.`);
  if (skipped) said.push(`Skipped ${count(skipped, 'file')} that could not be used (not an image, unreadable, or larger than 8192 px).`);
  return said.join(' ');
}
