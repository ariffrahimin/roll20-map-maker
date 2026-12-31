import { cantTake, type App } from '../app';
import type { Clip } from '../model/clipboard';
import { roomName } from '../rooms/roomFile';
import { roomOf, type SizeOf } from '../rooms/roomMap';
import { drawRoom } from '../rooms/roomPicture';
import { showSaveRoomDialog } from './dialogs';

/** What the app gives to keep: a house comes with its other floors, and `all` says whether they are chosen at first (when it doesn't, they are). */
interface ToSave { clip: Clip; leftOut: boolean; all?: boolean }

/** "Save to Library…": asks for a name, and which floors of a house, and keeps what is picked, as Copy would take it. It changes nothing on the map. */
export async function saveSelection(app: App): Promise<void> {
  const { saved, library } = app, taken: ToSave | null = app.clipToSave(), level = app.doc.floor?.level ?? 0;
  if (!taken) return;
  const { clip, leftOut, all = true } = taken, others = clip.others?.length ?? 0;
  const suggested = saved.freeName(others ? 'House' : clip.rooms ? 'Room' : 'Group');
  const said = await showSaveRoomDialog(suggested, others ? { count: others + 1, all } : undefined);
  if (!said) return;
  const name = roomName(said.name) || suggested;
  const sizeOf: SizeOf = (id) => {
    const m = library.get(id);
    return m && { w: m.width / m.pxPerSquare, h: m.height / m.pxPerSquare };
  };
  const { docs, w, h } = roomOf(clip, level, said.all, name, sizeOf);
  await saved.add(docs, library.userAssets(), { name, w, h }, await drawRoom(app.renderer, docs[0], library));
  const done = `${name} is saved in the Library`;
  app.notify(leftOut ? `${done}. ${cantTake('saved')}.` : done, { button: 'Show', run: () => app.showSaved() });
}
