import { artWords } from '../assets/artRules';
import type { AssetLibrary } from '../assets/library';
import { searchWords, TOOL_HINTS, type ToolHint } from '../assets/searchWords';
import type { AssetMeta } from '../assets/types';
import type { AssetId } from '../model/types';

/** A group as the GM reads it. */
export const groupLabel = (group: string): string => (group === 'Starter' ? 'Basics' : group || 'Imported');

/** A picture's name as the GM reads it: an added one without the end of its file name. */
export const shownName = (m: { id: string; name: string }): string => (m.id.startsWith('starter:') ? m.name : m.name.replace(/(.)\.(png|jpe?g|webp)$/i, '$1'));

/** The name to show for the picture with this id; `none` when it is missing. */
export function pictureName(library: Pick<AssetLibrary, 'get'>, id: AssetId | null, none = 'Missing image'): string {
  const m = id !== null ? library.get(id) : undefined;
  return m ? shownName(m) : none;
}

/** A picture's size in squares, "6 × 8", with at most one decimal. */
export const sizeText = (m: Pick<AssetMeta, 'width' | 'height' | 'pxPerSquare'>): string =>
  [m.width, m.height].map((px) => Math.max(0.1, Math.round((px / m.pxPerSquare) * 10) / 10)).join(' × ');

const wordsOf = (query: string): string[] => query.toLowerCase().split(/[\s-]+/).filter(Boolean);

/** Whether every word typed is part of the name, or starts a word of the group ("door" isn't about Outdoors) or one of the piece's other words. */
export function matches(item: { id: string; name: string; group: string }, query: string): boolean {
  const name = shownName(item).toLowerCase(), others = [...groupLabel(item.group).toLowerCase().split(/[^\p{L}\p{N}]+/u), ...searchWords(item.id), ...artWords(item.id)];
  return wordsOf(query).every((q) => name.includes(q) || others.some((w) => w.startsWith(q)));
}

/** Whether every word typed is part of a saved room's name, or starts one of its other words. */
export function matchesRoom(room: { name: string; words?: readonly string[] }, query: string): boolean {
  const name = room.name.toLowerCase();
  return wordsOf(query).every((q) => name.includes(q) || room.words?.some((w) => w.startsWith(q)));
}

/** The items that match `query`, within one group (null = every group). */
export function filterAssets<T extends { id: string; name: string; group: string }>(items: T[], query: string, group: string | null): T[] {
  return items.filter((it) => (group === null || it.group === group) && matches(it, query));
}

/** What to say when something that isn't a picture is looked for; null otherwise. Goes by words of three letters or more. */
export function hintFor(query: string): ToolHint | null {
  const typed = wordsOf(query).filter((q) => q.length >= 3);
  return TOOL_HINTS.find((h) => typed.some((q) => h.words.some((w) => w.startsWith(q)))) ?? null;
}

/** Where a chosen texture goes: the slot already holding it, else the first free one, else none (full). */
export function chooseSlotFor(slots: readonly (AssetId | null)[], asset: AssetId): { slot: number } | { full: true } {
  const held = slots.indexOf(asset);
  if (held >= 0) return { slot: held };
  const free = slots.indexOf(null);
  return free >= 0 ? { slot: free } : { full: true };
}
