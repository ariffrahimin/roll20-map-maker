import { cantTake, type App } from '../app';
import { roomName } from '../rooms/roomFile';
import { clipSize, mapOfClip, type SizeOf } from '../rooms/roomMap';
import { drawRoom } from '../rooms/roomPicture';
import { showSaveRoomDialog } from './dialogs';

/** "Save to Library…": asks for a name and keeps what is picked, as Copy would take it. It changes nothing on the map. */
export async function saveSelection(app: App): Promise<void> {
  const { saved, library } = app, taken = app.clipToSave();
  if (!taken) return;
  const { clip, leftOut } = taken, suggested = saved.freeName(clip.rooms ? 'Room' : 'Group');
  const typed = await showSaveRoomDialog(suggested);
  if (typed === null) return;
  const name = roomName(typed) || suggested;
  const sizeOf: SizeOf = (id) => {
    const m = library.get(id);
    return m && { w: m.width / m.pxPerSquare, h: m.height / m.pxPerSquare };
  };
  const map = mapOfClip(clip, name, sizeOf);
  await saved.add(map, library.userAssets(), { name, ...clipSize(clip, sizeOf) }, await drawRoom(app.renderer, map, library));
  const done = `${name} is saved in the Library`;
  app.notify(leftOut ? `${done}. ${cantTake(clip, 'saved')}.` : done, { button: 'Show', run: () => app.showSaved() });
}
