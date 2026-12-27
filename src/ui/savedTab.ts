import type { App } from '../app';
import { roomName } from '../rooms/roomFile';
import type { SavedRoom } from '../rooms/savedRooms';
import { readyRoom, type RoomInHand } from '../rooms/takeRoom';
import { actionGuard, confirmDialog, showRenameDialog } from './dialogs';
import { h } from './dom';
import { icon } from './icons';
import { bindLibraryDrag } from './libraryDrag';
import { matchesRoom } from './libraryFilter';
import { showMenu, type MenuItem } from './menu';

export interface SavedTab {
  el: HTMLElement;
  /** Shows the rooms that match, and says how many there are. */
  render(query: string): number;
  count(query: string): number;
}

/** The Library's third tab: rooms to take in the hand. */
export function buildSavedTab(app: App): SavedTab {
  const { saved } = app, guard = actionGuard();
  const pictureOf = (id: string) => saved.list().find((r) => r.key === id)?.picture ?? null;
  const open = async (id: string): Promise<RoomInHand | null> => readyRoom(id, await saved.open(id), pictureOf(id), app.library);
  const take = (id: string) => void app.takeRoom(id, () => open(id));

  const label = (r: SavedRoom) => r.name || 'this room';
  const rename = (r: SavedRoom) => guard('Could not rename the room', async () => {
    const name = roomName((await showRenameDialog('Rename room', 'Name', r.name)) ?? '');
    if (name && name !== r.name) {
      await saved.rename(r.key, name);
      // Its tile is a new one.
      cells.get(r.key)?.el.querySelector('button')?.focus();
    }
  });
  const remove = (r: SavedRoom) => guard('Could not delete the room', async () => {
    if (!(await confirmDialog(`Delete ${label(r)}?`, 'Maps that use this room keep it.', 'Delete'))) return;
    const cell = cells.get(r.key)?.el, next = cell?.nextElementSibling ?? cell?.previousElementSibling;
    await saved.remove(r.key);
    if (app.roomInHand === r.key) app.putRoomAway();
    next?.querySelector('button')?.focus();
  });
  const menu = (r: SavedRoom, at: { x: number; y: number }, from?: HTMLElement) => {
    const items: MenuItem[] = [{ label: 'Delete', action: () => void remove(r)() }];
    if (r.state === 'ok') items.unshift({ label: 'Rename…', action: () => void rename(r)() });
    showMenu(at, items, from);
  };

  /** The tiles by room, kept while they stay the same: a picture that is made anew blinks, and loses the keyboard. */
  const cells = new Map<string, { el: HTMLElement; room: SavedRoom }>();
  function cellOf(r: SavedRoom): HTMLElement {
    const had = cells.get(r.key);
    if (had?.room === r) return had.el;
    const ok = r.state === 'ok', size = ok ? `${r.w} × ${r.h}` : r.state === 'newer' ? 'Made by a newer version' : "Can't be read";
    const name = r.name || 'Unknown room';
    const inside = [
      r.picture ? h('img', { src: r.picture, alt: '', draggable: false, decoding: 'async' }) : h('span.no-picture', {}),
      h('span.room-name', {}, name), h('span.room-size', {}, size),
    ];
    const tile = ok
      ? h('button.room-tile', { type: 'button', title: `${name}, ${size} squares`, 'aria-label': `${name}, ${r.w} by ${r.h} squares`, dataset: { room: r.key }, onclick: () => take(r.key) }, ...inside)
      : h('div.room-tile.broken', { title: `${name}: ${size}` }, ...inside);
    const more = r.state !== 'newer' && h('button.room-more', { type: 'button', dataset: { roomMenu: r.key }, title: 'More', 'aria-label': `More for ${name}`, 'aria-haspopup': 'menu',
      onclick: (e: MouseEvent) => { const b = e.currentTarget as HTMLElement, at = b.getBoundingClientRect(); menu(r, { x: at.left, y: at.bottom + 2 }, b); } }, icon('more', 14));
    const el = h('div.room-cell', {}, tile, more);
    if (more) el.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(r, { x: e.clientX, y: e.clientY }); });
    cells.set(r.key, { el, room: r });
    return el;
  }

  const matching = (query: string) => saved.list().filter((r) => matchesRoom(r, query));
  const own = h('div.rooms'), how = h('p.hint', {}, 'Pick a room on the map, then Save to Library.');
  const ownPart = h('section', { dataset: { part: 'own' } }, h('h3.section-label', {}, 'Your rooms'), how, own);
  const el = h('div.asset-list.saved-rooms', { dataset: { tab: 'saved' } }, ownPart);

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
    count: (query) => matching(query).length,
    render(query) {
      const rooms = matching(query), shown = rooms.map(cellOf), none = !saved.list().length;
      for (const key of [...cells.keys()]) if (!saved.list().some((r) => r.key === key)) cells.delete(key);
      if (shown.length !== own.children.length || shown.some((c, i) => c !== own.children[i])) own.replaceChildren(...shown);
      for (const [key, { el }] of cells) {
        const held = app.roomInHand === key, tile = el.querySelector('button.room-tile');
        tile?.classList.toggle('active', held);
        tile?.setAttribute('aria-pressed', String(held));
      }
      ownPart.hidden = !rooms.length && !!query.trim();
      if (none && saved.loaded) own.before(how);
      else how.remove();
      return rooms.length;
    },
  };
}
