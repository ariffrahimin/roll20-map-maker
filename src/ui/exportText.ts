import type { ExportOptions } from '../export/exportFlow';
import type { secretsOf } from '../model/secrets';

/** A file that was saved. `asPng`: WebP was asked for, and this system can't write it. `across`, `down`: the map's size in squares when it was made. */
export interface SavedFile { name: string; bytes: number; asPng: boolean; across: number; down: number }

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What an export for the players leaves out. */
export function hiddenText({ doors, layers, notes }: ReturnType<typeof secretsOf>): string {
  const parts = [...(doors ? [count(doors, 'secret door')] : []), ...(notes ? [count(notes, 'note')] : []), ...layers.filter((l) => l.things).map((l) => `${count(l.things, 'thing')} on "${l.name}"`)];
  return `Hidden from players: ${parts.join(', ')}.`;
}

/** What was saved and what to do with it in Roll20, one paragraph each. `doors`, `notes`: how many secret doors and notes the map has. */
export function doneText({ map, gm }: { map: SavedFile; gm?: SavedFile | 'cancelled' }, opts: ExportOptions, doors: number, notes: number): string[] {
  const saved = (f: SavedFile) => `Saved ${f.name} (${(f.bytes / (1024 * 1024)).toFixed(1)} MB).`;
  const first = `${saved(map)}${map.asPng ? ' This system cannot write WebP, so the image was saved as PNG.' : ''}`;
  const last = notes ? ['Make a handout in Roll20 and paste your notes into its GM Notes. Only you see them there.'] : [];
  if (opts.kind === 'image') {
    return [opts.audience === 'gm'
      ? `${first} It shows the secrets too, so keep it away from the players.`
      : `${first} In Roll20, set the page size to ${map.across} × ${map.down} squares, then drop the image onto the Map layer and size it to fill the page.`, ...last];
  }
  const text = [`${first} In Roll20, open the Page Menu and upload it as a Universal VTT file: the map, walls, doors, windows and lights come in together.`];
  if (doors && opts.secretDoors === 'door') {
    const [them, each] = doors === 1 ? ['it', 'it'] : ['them', 'each one'];
    text.push(`This map has ${count(doors, 'secret door')}, and players can see ${them} for now. In Roll20, right-click ${each} and turn on Secret before players come to the page.`);
  } else if (doors) {
    text.push('Secret doors are solid wall. When the players find one, delete that piece of wall on the Dynamic Lighting layer.');
  }
  if (gm === 'cancelled') text.push("The map was saved. The GM's picture wasn't.");
  else if (gm) text.push(`${saved(gm)} In Roll20, choose the GM Info Overlay layer, drop the picture on the page and size it to fill the page. Only you see it there.`);
  return [...text, ...last];
}
