import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { MapDoc } from '../model/types';

/** Editor-only grid lines, drawn in grid units with 1-pixel strokes. Never exported. */
export class GridOverlay extends Container {
  private drawn = '';
  private lines = new GraphicsContext();
  /** The same lines, one pixel further on: see `fitTo`. */
  private beside = new Graphics(this.lines);

  constructor() {
    super();
    this.addChild(new Graphics(this.lines), this.beside);
  }

  /** Cheap while the map's size stays the same. */
  draw(doc: MapDoc): void {
    const size = `${doc.width}x${doc.height}`;
    if (this.drawn === size) return;
    this.drawn = size;
    const g = this.lines.clear();
    for (let x = 0; x <= doc.width; x++) g.moveTo(x, 0).lineTo(x, doc.height);
    for (let y = 0; y <= doc.height; y++) g.moveTo(0, y).lineTo(doc.width, y);
    g.stroke({ width: 1, color: 0x000000, alpha: 0.35, pixelLine: true });
  }

  /** Keeps the lines as wide on the page on a screen of twice the pixels, where one of its pixels would hardly show. */
  fitTo(pxPerSquare: number, resolution: number): void {
    this.beside.visible = resolution >= 1.5;
    this.beside.position.set(1 / (pxPerSquare * resolution));
  }
}
