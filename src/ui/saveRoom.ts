import { cantTake, type App } from '../app';
import type { Clip } from '../model/clipboard';
import { roomName } from '../rooms/roomFile';
import { roomOf, type SizeOf } from '../rooms/roomMap';
import { drawRoom } from '../rooms/roomPicture';
import { showSaveRoomDialog } from './dialogs';

/**
 * What the app gives to keep. `clip` is what Copy takes of the open floor without its house; `leftOut` says that roofs
 * were picked which can't be saved. `house` comes along when the house has other floors: `clip` with them as `others`,
 * `says` what hidden and locked layers kept back, and `all` whether all floors are chosen at first.
 */
export interface ToSave { clip: Clip; leftOut: boolean; house?: { clip: Clip; says: string[]; all: boolean } }

/** "Save to Library…": asks for a name, and which floors of a house, and keeps what is picked, as Copy would take it. It changes nothing on the map. */
export async function saveSelection(app: App): Promise<void> {
  const { saved, library } = app, taken: ToSave | null = app.clipToSave(), level = app.doc.floor?.level ?? 0;
  if (!taken) return;
  const { clip, leftOut, house } = taken, others = house?.clip.others?.length ?? 0;
  const suggested = saved.freeName(others ? 'House' : clip.rooms ? 'Room' : 'Group');
  const said = await showSaveRoomDialog(suggested, house && others ? { count: others + 1, all: house.all } : undefined);
  if (!said) return;
  const name = roomName(said.name) || suggested, whole = others && said.all ? house : undefined;
  const sizeOf: SizeOf = (id) => {
    const m = library.get(id);
    return m && { w: m.width / m.pxPerSquare, h: m.height / m.pxPerSquare };
  };
  const { docs, w, h } = roomOf(whole?.clip ?? clip, level, name, sizeOf);
  await saved.add(docs, library.userAssets(), { name, w, h }, await drawRoom(app.renderer, docs[0], library));
  const done = `${name} is saved in the Library`, but = [...(leftOut ? [`${cantTake('saved')}.`] : []), ...(whole?.says ?? [])];
  app.notify(but.length ? `${done}. ${but.join(' ')}` : done, { button: 'Show', run: () => app.showSaved() });
}
