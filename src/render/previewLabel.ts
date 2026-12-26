import type { Vec2 } from '../model/types';
import type { Viewport } from './viewport';

/** Screen pixels between the point and its label. */
const GAP = 16;

/** A small box of text beside a point of the map. It lies over the canvas, so it keeps its size at every zoom and never reaches an export. */
export class PreviewLabel {
  private el = document.createElement('div');
  private at: Vec2 | null = null;
  private size = { w: 0, h: 0 };

  constructor(host: HTMLElement) {
    this.el.className = 'preview-label';
    this.el.hidden = true;
    host.append(this.el);
  }

  set(l: { text: string; at: Vec2 } | null): void {
    this.at = l && l.at;
    if (l && (this.el.hidden || this.el.textContent !== l.text)) {
      this.el.textContent = l.text;
      this.el.hidden = false;
      this.size = { w: this.el.offsetWidth, h: this.el.offsetHeight };
    }
    if (!l) this.el.hidden = true;
  }

  /** Puts it to the right of its point and below it, or on the other side where the view ends. */
  place(viewport: Viewport, screen: { width: number; height: number }): void {
    if (!this.at) return;
    const p = viewport.gridToScreen(this.at), { w, h } = this.size;
    const beside = (v: number, size: number, room: number) => Math.round(Math.max(0, Math.min(room - size, v + GAP + size > room ? v - GAP - size : v + GAP)));
    this.el.style.transform = `translate(${beside(p.x, w, screen.width)}px, ${beside(p.y, h, screen.height)}px)`;
  }

  remove(): void {
    this.el.remove();
  }
}
