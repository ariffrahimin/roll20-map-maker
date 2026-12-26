import type { Graphics } from 'pixi.js';
import type { Vec2, WallKind } from '../model/types';
import { WALL_WIDTH } from './wallLayer';

/** What fills a door, window or opening about to be made. */
const FILL: Record<Exclude<WallKind, 'wall'>, { color: number; alpha: number }> = {
  door: { color: 0xb4692f, alpha: 0.9 }, window: { color: 0x9fd4f0, alpha: 0.9 }, opening: { color: 0x000000, alpha: 0.55 },
};
const STONE = 0x3a352f, STONE_EDGE = 0x9a9186;

/**
 * A wall being drawn, or the piece of wall a click would change, over the map and what is marked on it. A door, window
 * or opening has an edge in the theme's accent, as wide as the widest walls, so that it shows on any of them. `width` is
 * that of the wall a closed door becomes part of: it ends square where that wall goes on.
 */
export function drawWallPreview(g: Graphics, preview: { points: Vec2[]; kind: WallKind; width?: number } | null, accent: number): void {
  g.clear();
  if (!preview || preview.points.length < 2) return;
  const { points, kind, width } = preview, cap = width === undefined ? 'round' : 'butt', w = width ?? WALL_WIDTH;
  const line = (style: { width: number; color: number; alpha?: number; cap: 'round' | 'butt' }) => {
    points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke({ ...style, join: 'round' });
  };
  if (kind === 'wall') {
    line({ width: w + 0.08, color: STONE_EDGE, alpha: 0.75, cap });
    line({ width: w, color: STONE, alpha: 0.75, cap });
    return;
  }
  const [a, b] = points, len = Math.hypot(b.x - a.x, b.y - a.y) || 1, half = 0.28;
  const nx = (-(b.y - a.y) / len) * half, ny = ((b.x - a.x) / len) * half;
  const box = () => g.poly([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny]);
  box().fill(FILL[kind]);
  box().stroke({ width: 0.12, color: 0xffffff, alpha: 0.8, join: 'round' });
  box().stroke({ width: 0.06, color: accent, join: 'round' });
}
