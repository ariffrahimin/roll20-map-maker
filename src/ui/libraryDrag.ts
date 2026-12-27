import type { App } from '../app';
import { DRAG_MIN } from '../editor/tools/selectTool';
import { h } from './dom';

/** What a list does with its tiles, objects or rooms. */
export interface TileDrag {
  /** The selector of a tile that can be dragged. */
  tile: string;
  id(tile: HTMLElement): string;
  /** The picture that goes with the pointer. */
  picture(id: string): string;
  /** Takes it in the hand. */
  start(id: string): void;
  /** Sets it down at a point of the window. */
  drop(id: string, at: { x: number; y: number }): void;
  /** Puts it away. */
  stop(): void;
  /** Whether it is in the hand. */
  held(id: string): boolean;
}

/**
 * Lets the tiles in `list` be dragged onto the map with a mouse or pen. It follows the pointer itself: the
 * browser's own drag and drop behaves differently on Windows and Mac. Once a press moves, the object is in the hand
 * as after a click, and the map shows it there; until then its picture goes with the pointer.
 */
export function bindLibraryDrag(app: App, list: HTMLElement, tiles: TileDrag): void {
  /** A press on a tile; with a picture once it has become a drag. */
  let press: { id: number; what: string; x: number; y: number; picture?: HTMLElement } | null = null;
  /** The last press became a drag, so the click that may follow it isn't one. */
  let dragged = false;

  const overCanvas = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY) === app.renderer.canvas;
  const overMap = (e: PointerEvent) => overCanvas(e) && !!app.mapPoint({ x: e.clientX, y: e.clientY });
  const end = () => {
    press?.picture?.remove();
    document.body.classList.remove('dragging-tile');
    press = null;
  };
  const putAway = () => {
    const drag = !!press?.picture;
    end();
    if (drag) tiles.stop();
  };

  list.addEventListener('pointerdown', (e) => {
    dragged = false;
    const tile = (e.target as Element).closest<HTMLElement>(tiles.tile);
    if (!tile || e.button !== 0 || e.pointerType === 'touch') return;
    putAway();
    press = { id: e.pointerId, what: tiles.id(tile), x: e.clientX, y: e.clientY };
  });
  // Before the canvas hears of them: a first move that ends over the map shows the object there at once.
  window.addEventListener('pointermove', (e) => {
    if (!press || e.pointerId !== press.id) return;
    // The button was let go where the page couldn't see it.
    if (!(e.buttons & 1)) return putAway();
    if (!press.picture) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_MIN) return;
      dragged = true;
      tiles.start(press.what);
      press.picture = h('img.drag-picture', { src: tiles.picture(press.what), alt: '' });
      document.body.append(press.picture);
      document.body.classList.add('dragging-tile');
    }
    press.picture.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    press.picture.hidden = overMap(e);
    // Beside the map's squares nothing would land, so the map shows nothing either.
    if (!press.picture.hidden && overCanvas(e)) {
      app.leaveMap();
      e.stopPropagation();
    }
  }, true);
  window.addEventListener('pointerup', (e) => {
    if (!press || e.pointerId !== press.id) return;
    const { what, picture } = press, drop = picture && overMap(e);
    if (!drop) return putAway();
    end();
    tiles.drop(what, { x: e.clientX, y: e.clientY });
  }, true);
  window.addEventListener('pointercancel', (e) => { if (e.pointerId === press?.id) putAway(); }, true);
  list.addEventListener('click', (e) => { if (dragged && e.detail) e.stopPropagation(); }, true);
  // Esc, another tool, map or size took it out of the hand: the drag is over.
  const follow = () => { if (press?.picture && !tiles.held(press.what)) end(); };
  app.on('tool', follow);
  app.on('doc', follow);
}
