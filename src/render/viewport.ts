import type { MapDoc, Vec2 } from '../model/types';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
/** How much one step zooms in, by key, menu or button. */
export const ZOOM_STEP = 1.25;

/** Screen pixels per square at actual size. */
export const SCREEN_PX_PER_SQUARE = 70;

export type MapView = { zoom: number; offset: Vec2 };

/** Maps grid units to screen pixels: screen = grid * basePx * zoom + offset. */
export class Viewport {
  zoom = 1;
  offset: Vec2 = { x: 0, y: 0 };

  constructor(readonly screenPxPerSquare = SCREEN_PX_PER_SQUARE) {}

  /** Screen pixels per square at the current zoom. */
  get pxPerSquare(): number {
    return this.screenPxPerSquare * this.zoom;
  }

  gridToScreen(p: Vec2): Vec2 {
    return { x: p.x * this.pxPerSquare + this.offset.x, y: p.y * this.pxPerSquare + this.offset.y };
  }

  screenToGrid(p: Vec2): Vec2 {
    return { x: (p.x - this.offset.x) / this.pxPerSquare, y: (p.y - this.offset.y) / this.pxPerSquare };
  }

  zoomAt(screen: Vec2, factor: number): void {
    this.zoomTo(screen, this.zoom * factor);
  }

  /** Gives the view this zoom; what is at `screen` stays there. */
  zoomTo(screen: Vec2, zoom: number): void {
    const g = this.screenToGrid(screen);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    this.offset = { x: screen.x - g.x * this.pxPerSquare, y: screen.y - g.y * this.pxPerSquare };
  }

  view(): MapView {
    return { zoom: this.zoom, offset: { ...this.offset } };
  }

  setView(v: MapView): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom));
    this.offset = { ...v.offset };
  }

  panBy(dx: number, dy: number): void {
    this.offset = { x: this.offset.x + dx, y: this.offset.y + dy };
  }

  /** Zoom and centre so the whole map fits the screen with a small margin. */
  fit(doc: MapDoc, screenW: number, screenH: number): void {
    const z = 0.92 * Math.min(screenW / (doc.width * this.screenPxPerSquare), screenH / (doc.height * this.screenPxPerSquare));
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    this.offset = {
      x: (screenW - doc.width * this.pxPerSquare) / 2,
      y: (screenH - doc.height * this.pxPerSquare) / 2,
    };
  }
}
