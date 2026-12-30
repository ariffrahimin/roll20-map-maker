import type { ExportOptions } from '../export/exportFlow';
import type { secretsOf } from '../model/secrets';

/** A file that was saved. `asPng`: WebP was asked for, and this system can't write it. `across`, `down`: the map's size in squares when it was made. */
export interface SavedFile { name: string; bytes: number; asPng: boolean; across: number; down: number }

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What an export for the players leaves out, on all of these maps together. */
export function hiddenText(...maps: ReturnType<typeof secretsOf>[]): string {
  const sum = (of: 'doors' | 'notes') => maps.reduce((n, m) => n + m[of], 0), doors = sum('doors'), notes = sum('notes'), things = new Map<string, number>();
  for (const l of maps.flatMap((m) => m.layers)) things.set(l.name, (things.get(l.name) ?? 0) + l.things);
  const layers = [...things].map(([name, things]) => ({ name, things }));
  const parts = [...(doors ? [count(doors, 'secret door')] : []), ...(notes ? [count(notes, 'note')] : []), ...layers.filter((l) => l.things).map((l) => `${count(l.things, 'thing')} on "${l.name}"`)];
  return `Hidden from players: ${parts.join(', ')}.`;
}

const HANDOUT = 'Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there.';

/** What to do about secret doors in a map file, or null without any. */
function doorsText(doors: number, how: ExportOptions['secretDoors'], who: string): string | null {
  if (!doors) return null;
  if (how !== 'door') return 'Secret doors are solid wall. When the players find one, delete that piece of wall on the Dynamic Lighting layer.';
  const [them, each] = doors === 1 ? ['it', 'it'] : ['them', 'each one'];
  return `${who} ${count(doors, 'secret door')}, and players can see ${them} for now. In Roll20, right-click ${each} and turn on Secret before players come to the page.`;
}

/** What was saved and what to do with it in Roll20, one paragraph each. `doors`, `notes`: how many secret doors and notes the map has. */
export function doneText({ map, gm }: { map: SavedFile; gm?: SavedFile | 'cancelled' }, opts: ExportOptions, doors: number, notes: number): string[] {
  const saved = (f: SavedFile) => `Saved ${f.name} (${(f.bytes / (1024 * 1024)).toFixed(1)} MB).`;
  const first = `${saved(map)}${map.asPng ? ' This system cannot write WebP, so the image was saved as PNG.' : ''}`;
  const last = notes ? [HANDOUT] : [];
  if (opts.kind === 'image') {
    return [opts.audience === 'gm'
      ? `${first} It shows the secrets too, so keep it away from the players.`
      : `${first} In Roll20, set the page size to ${map.across} × ${map.down} squares, then drop the image onto the Map layer and size it to fill the page.`, ...last];
  }
  const text = [`${first} In Roll20, open the Page Menu and upload it as a Universal VTT file: the map, walls, doors, windows and lights come in together.`];
  const about = doorsText(doors, opts.secretDoors, 'This map has');
  if (about) text.push(about);
  if (gm === 'cancelled') text.push("The map was saved. The GM's picture wasn't.");
  else if (gm) text.push(`${saved(gm)} In Roll20, choose the GM Info Overlay layer, drop the picture on the page and size it to fill the page. Only you see it there.`);
  return [...text, ...last];
}

/** `floors` maps and `gm` pictures for the GM were saved in `folder`. `page`: the size they all have, when they begin at the same corner too. `left`: floors that can't be opened. */
export interface SavedFloors { folder: string; floors: number; gm: number; asPng: boolean; page: { across: number; down: number } | null; left: string[] }

/** The same for all floors of a building. */
export function doneFloorsText({ folder, floors, gm, asPng, page, left }: SavedFloors, opts: ExportOptions, doors: number, notes: number): string[] {
  const image = opts.kind === 'image', forGm = image && opts.audience === 'gm';
  const how = forGm ? 'They show the secrets too, so keep them away from the players.'
    : image ? `In Roll20, make a page ${page ? `of ${page.across} × ${page.down} squares` : 'as large as its map'} for each floor, drop its picture onto the Map layer and size it to fill the page.`
    : 'In Roll20, make a page for each floor, open its Page Menu and upload its file there.';
  const text = [[`Saved ${count(floors, image ? 'picture' : 'map')} to ${folder}.`, ...(asPng ? ['This system cannot write WebP, so the images were saved as PNG.'] : []), how, ...(page && !forGm ? ['Squares lie the same on every page.'] : [])].join(' ')];
  if (left.length) text.push(leftOutText(left, 'was'));
  const about = image ? null : doorsText(doors, opts.secretDoors, 'These maps have');
  if (about) text.push(about);
  if (gm) text.push(`Saved ${count(gm, 'picture')} for the GM there too. In Roll20, choose the GM Info Overlay layer, drop ${gm === 1 ? 'it' : 'each'} on its floor's page and size it to fill the page. Only you see it there.`);
  return notes ? [...text, HANDOUT] : text;
}

/** Of floors that can't be opened: that they aren't in the export. */
export const leftOutText = (names: string[], was: 'is' | 'was'): string => `${names.join(', ')} can’t be opened, so ${names.length > 1 ? `they ${was === 'is' ? 'are' : 'were'}` : `it ${was}`} left out.`;

/** Only some of the files could be written. */
export const failedText = (folder: string, saved: string[], of: number, why: string): string =>
  (saved.length ? `${saved.length} of ${of} files were saved in ${folder}: ${saved.join(', ')}. Then this went wrong: ` : `None of the ${of} files was saved in ${folder}. This went wrong: `) + why;
