import type { App } from '../app';
import type { PackRoomTile } from '../packs/artPacks';
import { roomName } from '../rooms/roomFile';
import { aboutRoomFile, addRoomFiles, ROOM_FILTER, roomFileName } from '../rooms/sentRoom';
import { readyPicture } from '../rooms/readyPictures';
import { READY_ROOMS } from '../rooms/readyRooms';
import type { SavedRoom } from '../rooms/savedRooms';
import { readyRoom, type RoomInHand } from '../rooms/takeRoom';
import { actionGuard, confirmDialog, messageDialog, showRenameDialog } from './dialogs';
import { h } from './dom';
import { icon } from './icons';
import { bindLibraryDrag } from './libraryDrag';
import { matchesRoom } from './libraryFilter';
import { showMenu, type MenuItem } from './menu';

export interface SavedTab {
  el: HTMLElement;
  /** The button that adds rooms from files, for the panel's foot. */
  add: HTMLElement;
  /** Shows the rooms that match, and says how many there are. */
  render(query: string): number;
  count(query: string): number;
}

/** The Library's third tab: rooms to take in the hand. */
export function buildSavedTab(app: App): SavedTab {
  const { saved } = app, guard = actionGuard();
  /** The rooms that come with the app, by their tile's id: a saved room's is the name of its file. */
  const ready = new Map(READY_ROOMS.map((r) => [`ready:${r.id}`, r]));
  const packRoom = (id: string) => app.packs.rooms().flatMap((p) => p.rooms).find((r) => r.id === id);
  const pictureOf = (id: string) => (ready.has(id) ? readyPicture(ready.get(id)!.id) : (packRoom(id) ?? saved.list().find((r) => r.key === id))?.picture) ?? null;
  const open = async (id: string): Promise<RoomInHand | null> => {
    const made = ready.get(id), whole = made ?? packRoom(id);
    return readyRoom(id, whole ? { docs: [whole.build(), ...(made?.others?.() ?? [])], userAssets: new Map() } : await saved.open(id), pictureOf(id), app.library);
  };
  const take = (id: string) => void app.takeRoom(id, () => open(id));

  const label = (r: SavedRoom) => r.name || 'this room';
  const rename = (r: SavedRoom) => guard('Could not rename the room', async () => {
    const name = roomName((await showRenameDialog('Rename room', 'Name', r.name)) ?? '');
    if (name && name !== r.name) {
      await saved.rename(r.key, name);
      // Its tile is a new one.
      cells.get(r.key)?.el.querySelector('button')?.focus();
    }
  }, 'The room still has its old name.');
  const remove = (r: SavedRoom) => guard('Could not delete the room', async () => {
    if (!(await confirmDialog(`Delete ${label(r)}?`, 'Maps that use this room keep it.', 'Delete'))) return;
    const cell = cells.get(r.key)?.el, next = cell?.nextElementSibling ?? cell?.previousElementSibling;
    await saved.remove(r.key);
    if (app.roomInHand === r.key) app.putRoomAway();
    (next ?? readyPart).querySelector('button')?.focus();
  }, 'The room is still in your Library.');
  const send = (r: SavedRoom) => guard('Could not save the file', async () => {
    const file = await saved.bytes(r.key), about = aboutRoomFile(file);
    if ('refused' in about) return messageDialog('Could not save the file', about.refused);
    if (!(await app.platform.saveFile(roomFileName(r.name), file, ROOM_FILTER))) return;
    const done = `${r.name} is saved as a file`;
    app.notify(about.says.length ? [`${done}.`, ...about.says].join(' ') : done);
  }, 'The room is still in your Library.');
  const add = h('button', { type: 'button', dataset: { action: 'add-rooms' }, onclick: guard('Could not add the room', async () => {
    const { added, refused } = await addRoomFiles(saved, await app.platform.openFiles(ROOM_FILTER));
    if (added.length) {
      app.showSaved();
      app.notify(added.length > 1 ? `${added.length} rooms are added to the Library` : `${added[0].name} is added to the Library`);
    }
    if (refused.length) await messageDialog(`Could not add the room${refused.length > 1 ? 's' : ''}`, h('div', {}, ...refused.map((why) => h('p', {}, why))));
  }) }, 'Add from file…');
  const menu = (r: SavedRoom, at: { x: number; y: number }, from?: HTMLElement) => {
    const items: MenuItem[] = [{ label: 'Delete', action: () => void remove(r)() }];
    if (r.state === 'ok') items.unshift({ label: 'Rename…', action: () => void rename(r)() }, { label: 'Save as file…', action: () => void send(r)() });
    showMenu(at, items, from);
  };

  /** A tile that is a button: a click takes the room. */
  const tileOf = (id: string, { name, w, h: high, floors = 1 }: { name: string; w: number; h: number; floors?: number }) => {
    const more = floors > 1 ? `, ${floors} floors` : '';
    return h('button.room-tile', { type: 'button', title: `${name}, ${w} × ${high} squares${more}`, 'aria-label': `${name}, ${w} by ${high} squares${more}`, dataset: { room: id }, onclick: () => take(id) }, ...insideOf(pictureOf(id), name, `${w} × ${high}${more}`));
  };
  const insideOf = (picture: string | null, name: string, size: string) => [
    picture ? h('img', { src: picture, alt: '', draggable: false, decoding: 'async' }) : h('span.no-picture', {}),
    h('span.room-name', {}, name), h('span.room-size', {}, size),
  ];

  /** The tiles by room, kept while they stay the same: a picture that is made anew blinks, and loses the keyboard. */
  const cells = new Map<string, { el: HTMLElement; room: SavedRoom }>();
  function cellOf(r: SavedRoom): HTMLElement {
    const had = cells.get(r.key);
    if (had?.room === r) return had.el;
    const name = r.name || 'Unknown room', wrong = { newer: 'Made by a newer version', held: "Can't be opened now", damaged: "Can't be read", ok: '' }[r.state];
    const why = r.state === 'held' ? "Another program is using this room's file. Close Map Maker and start it again." : `${name}: ${wrong}`;
    const tile = r.state === 'ok' ? tileOf(r.key, { ...r, name }) : h('div.room-tile.broken', { title: why }, ...insideOf(r.picture, name, wrong));
    const more = (r.state === 'ok' || r.state === 'damaged') && h('button.room-more', { type: 'button', dataset: { roomMenu: r.key }, title: 'More', 'aria-label': `More for ${name}`, 'aria-haspopup': 'menu',
      onclick: (e: MouseEvent) => { const b = e.currentTarget as HTMLElement, at = b.getBoundingClientRect(); menu(r, { x: at.left, y: at.bottom + 2 }, b); } }, icon('more', 14));
    const el = h('div.room-cell', {}, tile, more);
    if (more) el.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(r, { x: e.clientX, y: e.clientY }); });
    cells.set(r.key, { el, room: r });
    return el;
  }

  const matching = (query: string) => saved.list().filter((r) => matchesRoom(r, query));
  const own = h('div.rooms'), how = h('p.hint', {});
  const ownPart = h('section', { dataset: { part: 'own' } }, h('h3.section-label', {}, 'Your rooms'), how, own);
  const readyTiles = [...ready].map(([id, room]) => ({ id, room, el: h('div.room-cell', {}, tileOf(id, room)) }));
  const readyPart = h('section', { dataset: { part: 'ready' } }, h('h3.section-label', {}, 'Ready-made'), h('div.rooms', {}, ...readyTiles.map((t) => t.el)));
  /** A part for each pack that has rooms, kept as long as its rooms are the same. */
  let packParts: { rooms: PackRoomTile[]; el: HTMLElement; tiles: { room: PackRoomTile; el: HTMLElement }[] }[] = [];
  const packsPart = h('div.pack-rooms', {});
  function syncPacks(): void {
    const packs = app.packs.rooms();
    if (packs.length === packParts.length && packs.every((p, i) => p.rooms === packParts[i].rooms)) return;
    packParts = packs.map((p) => {
      const tiles = p.rooms.map((room) => ({ room, el: h('div.room-cell', {}, tileOf(room.id, room)) }));
      return { rooms: p.rooms, tiles, el: h('section', { dataset: { part: p.pack } }, h('h3.section-label', {}, p.name), h('div.rooms', {}, ...tiles.map((t) => t.el))) };
    });
    packsPart.replaceChildren(...packParts.map((p) => p.el));
  }
  /** Shows the tiles that match and hides a part without any; says how many there are. */
  const sift = (part: HTMLElement, tiles: { room: { name: string; words?: readonly string[] }; el: HTMLElement }[], query: string) => {
    let found = 0;
    for (const t of tiles) if (!(t.el.hidden = !matchesRoom(t.room, query))) found++;
    part.hidden = !found;
    return found;
  };
  const el = h('div.asset-list.saved-rooms', { dataset: { tab: 'saved' } }, ownPart, packsPart, readyPart);

  bindLibraryDrag(app, el, {
    tile: 'button.room-tile',
    id: (t) => t.dataset.room!,
    picture: (id) => pictureOf(id) ?? '',
    start: (id) => { if (app.roomInHand !== id) take(id); },
    drop: (_id, at) => app.dropRoom(at),
    stop: () => app.putRoomAway(),
    held: (id) => app.roomInHand === id,
  });

  return {
    el,
    add,
    count: (query) => matching(query).length + [...READY_ROOMS, ...app.packs.rooms().flatMap((p) => p.rooms)].filter((r) => matchesRoom(r, query)).length,
    render(query) {
      const rooms = matching(query), shown = rooms.map(cellOf), none = !saved.list().length;
      for (const key of [...cells.keys()]) if (!saved.list().some((r) => r.key === key)) cells.delete(key);
      if (shown.length !== own.children.length || shown.some((c, i) => c !== own.children[i])) own.replaceChildren(...shown);
      syncPacks();
      const found = [{ el: readyPart, tiles: readyTiles }, ...packParts].reduce((n, p) => n + sift(p.el, p.tiles, query), 0);
      for (const tile of el.querySelectorAll<HTMLElement>('button.room-tile')) {
        const held = app.roomInHand === tile.dataset.room;
        tile.classList.toggle('active', held);
        tile.setAttribute('aria-pressed', String(held));
      }
      ownPart.hidden = !rooms.length && !!query.trim();
      how.textContent = saved.unread ? "Your rooms can't be read now. Close Map Maker and start it again." : 'Pick a room on the map, then Save to Library.';
      if (none && saved.loaded) own.before(how);
      else how.remove();
      return rooms.length + found;
    },
  };
}
