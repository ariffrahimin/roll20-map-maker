import { Graphics } from 'pixi.js';
import type { MapDoc } from '../model/types';

/** Editor-only grid lines, drawn in grid units with 1-pixel strokes. Never exported. */
export class GridOverlay extends Graphics {
  private drawn = '';

  /** Cheap while the map's size stays the same. */
  draw(doc: MapDoc): void {
    const size = `${doc.width}x${doc.height}`;
    if (this.drawn === size) return;
    this.drawn = size;
    this.clear();
    for (let x = 0; x <= doc.width; x++) this.moveTo(x, 0).lineTo(x, doc.height);
    for (let y = 0; y <= doc.height; y++) this.moveTo(0, y).lineTo(doc.width, y);
    this.stroke({ width: 1, color: 0x000000, alpha: 0.35, pixelLine: true });
  }
}
