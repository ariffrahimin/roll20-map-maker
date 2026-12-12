import { Graphics } from 'pixi.js';
import { segmentsOf, type WallSegment } from '../model/geometry';
import type { MapDoc, Vec2, WallKind } from '../model/types';

export const WALL_WIDTH = 0.12;
const COLOURS: Record<WallKind, number> = { wall: 0x1c1c1f, door: 0x8a5228, window: 0x8fc8ee };

/** Walls, doors and windows as editor lines (never exported in the image). */
export class WallLayer extends Graphics {
  draw(doc: MapDoc, preview: { points: Vec2[]; kind: WallKind } | null): void {
    this.clear();
    for (const w of doc.walls) for (const seg of segmentsOf(w)) this.segment(seg, 1);
    if (preview && preview.points.length > 1) {
      for (let i = 0; i < preview.points.length - 1; i++) {
        this.segment({ a: preview.points[i], b: preview.points[i + 1], kind: preview.kind }, 0.6);
      }
    }
    for (const w of doc.walls) {
      for (const p of w.points) this.circle(p.x, p.y, WALL_WIDTH * 0.7).fill({ color: 0x1c1c1f });
    }
  }

  private segment({ a, b, kind }: WallSegment, alpha: number): void {
    if (kind === 'window') {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const dashes = Math.max(1, Math.round(len / 0.25));
      for (let i = 0; i < dashes; i += 2) {
        const t0 = i / dashes, t1 = Math.min(1, (i + 1) / dashes);
        this.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0).lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
      }
      this.stroke({ width: WALL_WIDTH, color: COLOURS.window, alpha, cap: 'butt' });
      return;
    }
    if (kind === 'door') {
      this.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: WALL_WIDTH * 2, color: COLOURS.door, alpha, cap: 'butt' });
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      this.circle(mx, my, WALL_WIDTH * 0.9).fill({ color: 0xf0d090, alpha });
      return;
    }
    this.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: WALL_WIDTH, color: COLOURS.wall, alpha, cap: 'round' });
  }
}
