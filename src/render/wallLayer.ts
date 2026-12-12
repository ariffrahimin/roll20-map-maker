import { Graphics } from 'pixi.js';
import { segmentsOf, type WallSegment } from '../model/geometry';
import type { MapDoc, Vec2, WallKind } from '../model/types';

/** Wall thickness in squares. */
export const WALL_WIDTH = 0.24;

const STONE_EDGE = 0x5a544c, STONE = 0x2f2b27;
const DOOR_EDGE = 0x3e2410, DOOR = 0x8a5228;
const GLASS = 0x9fd4f0;

/**
 * Walls, doors and windows as map art. The same drawing is used in the editor and baked into exports,
 * so what you see is what Roll20 shows. The walls' line-of-sight data is exported separately.
 */
export class WallLayer extends Graphics {
  draw(doc: MapDoc, preview: { points: Vec2[]; kind: WallKind } | null = null, opts: { editor?: boolean } = {}): void {
    this.clear();
    const segs = doc.walls.flatMap((w) => segmentsOf(w));
    // Stone first so doors and windows sit on top of the wall ends they meet.
    for (const s of segs) if (s.kind === 'wall') this.line(s.a, s.b, WALL_WIDTH + 0.04, STONE_EDGE, 1, 'round');
    for (const s of segs) if (s.kind === 'wall') this.line(s.a, s.b, WALL_WIDTH - 0.04, STONE, 1, 'round');
    for (const s of segs) if (s.kind !== 'wall') this.opening(s, 1);
    if (preview && preview.points.length > 1) {
      for (let i = 0; i < preview.points.length - 1; i++) {
        const s = { a: preview.points[i], b: preview.points[i + 1], kind: preview.kind };
        if (s.kind === 'wall') this.stone(s, 0.6);
        else this.opening(s, 0.6);
      }
    }
    if (opts.editor) {
      for (const w of doc.walls) for (const p of w.points) this.circle(p.x, p.y, 0.05).fill({ color: 0xffffff, alpha: 0.5 });
    }
  }

  private line(a: Vec2, b: Vec2, width: number, color: number, alpha: number, cap: 'round' | 'butt'): void {
    this.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color, alpha, cap, join: 'round' });
  }

  private stone({ a, b }: WallSegment, alpha: number): void {
    this.line(a, b, WALL_WIDTH + 0.04, STONE_EDGE, alpha, 'round');
    this.line(a, b, WALL_WIDTH - 0.04, STONE, alpha, 'round');
  }

  private opening({ a, b, kind }: WallSegment, alpha: number): void {
    if (kind === 'door') {
      this.line(a, b, WALL_WIDTH * 0.8, DOOR_EDGE, alpha, 'butt');
      this.line(a, b, WALL_WIDTH * 0.55, DOOR, alpha, 'butt');
    } else {
      this.line(a, b, WALL_WIDTH * 0.8, STONE, alpha, 'butt');
      this.line(a, b, WALL_WIDTH * 0.4, GLASS, alpha, 'butt');
    }
    // Jambs at both ends.
    for (const p of [a, b]) this.circle(p.x, p.y, WALL_WIDTH * 0.55).fill({ color: STONE, alpha });
  }
}
