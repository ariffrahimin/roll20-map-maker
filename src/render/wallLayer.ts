import { Graphics, Matrix, type Texture } from 'pixi.js';
import { segmentsOf, type WallSegment } from '../model/geometry';
import type { AssetId, MapDoc, Vec2, Wall, WallKind, WallStyle } from '../model/types';
import { originOf } from '../model/origin';
import { lookOf, wallWidth } from '../model/wallLook';
import type { TextureCache } from './textures';
import { joinRuns, type Chain } from './wallChains';

/** Standard plain wall thickness in squares (walls made before wall styles). */
export const WALL_WIDTH = 0.24;

const STONE_EDGE = 0x5a544c, STONE = 0x2f2b27;
const DOOR_EDGE = 0x3e2410, DOOR = 0x8a5228;
const GLASS = 0x9fd4f0;

type Textured = Exclude<WallStyle, 'plain'>;

/** How each textured style is drawn: its texture, squares per texture tile, tint, outline, and flat colour while loading. */
const STYLE: Record<Textured, { texture: AssetId; tile: number; tint: number; outline: number; fallback: number }> = {
  masonry: { texture: 'starter:flagstone', tile: 1.4, tint: 0xb9b2a6, outline: 0x1d1a17, fallback: 0x6f685e },
  rough: { texture: 'starter:cobblestone', tile: 1.6, tint: 0xc4bcae, outline: 0x1d1a17, fallback: 0x6f685e },
  wood: { texture: 'starter:wood-planks', tile: 1.0, tint: 0xd9a777, outline: 0x1f120a, fallback: 0x7a5230 },
  battlement: { texture: 'starter:flagstone', tile: 1.4, tint: 0xa9a49a, outline: 0x1d1a17, fallback: 0x6f685e },
};
/** Battlements' merlons: squares this share of the wall's width, every MERLON_STEP squares along both edges. */
const MERLON_SIZE = 0.35, MERLON_STEP = 0.5, MERLON = 0x8c867c;
const POST = 0x6b4626;
const DOOR_SLAB_EDGE = 0x24140a, DOOR_SLAB_TINT = 0xe0a060, KNOB = 0xe8c477;
const PANE = 0x8ccbe8;
/** The violet of what only the GM sees. */
export const SECRET = 0x8a4fd0;
export const SECRET_EDGE = 0xf3ecff;

/** A secret door is drawn as the wall it hides in, with a mark over it. */
const isSolid = (k: WallKind): boolean => k === 'wall' || k === 'secret';

/** Runs of consecutive segments of one kind, as polylines. */
function runs(w: Wall, kind: (k: WallKind) => boolean): Vec2[][] {
  const out: Vec2[][] = [];
  let cur: Vec2[] | null = null;
  w.kinds.forEach((k, i) => {
    if (!kind(k)) { cur = null; return; }
    if (!cur) { cur = [w.points[i]]; out.push(cur); }
    cur.push(w.points[i + 1]);
  });
  return out;
}

/**
 * Walls, doors and windows as map art. The same drawing is used in the editor and baked into exports,
 * so what you see is what Roll20 shows. The walls' line-of-sight data is exported separately.
 */
export class WallLayer extends Graphics {
  private tex = new Map<AssetId, Texture>();
  private loading: Promise<void>;

  /** Without `textures`, textured styles draw in flat colours. `onLoaded` runs once their textures arrive. */
  constructor(textures?: TextureCache, onLoaded?: () => void) {
    super();
    const ids = [...new Set(Object.values(STYLE).map((s) => s.texture))];
    this.loading = !textures ? Promise.resolve() : Promise.all(ids.map(async (id) => {
      const t = await textures.get(id);
      if (textures.isMissing(t)) return;
      t.source.style.addressMode = 'repeat';
      t.source.style.update();
      this.tex.set(id, t);
    })).then(() => { if (!this.destroyed) onLoaded?.(); });
  }

  /** Resolves when the wall textures have loaded (or failed to). */
  settled(): Promise<void> {
    return this.loading;
  }

  draw(doc: MapDoc, opts: { editor?: boolean } = {}): void {
    this.clear();
    const plain = doc.walls.filter((w) => lookOf(w).style === 'plain');
    const textured = doc.walls.filter((w) => lookOf(w).style !== 'plain');
    // Plain walls: stone first so doors and windows sit on top of the wall ends they meet.
    for (const w of plain) for (const s of segmentsOf(w)) if (isSolid(s.kind)) this.line(s.a, s.b, wallWidth(lookOf(w)) + 0.04, STONE_EDGE, 1, 'round');
    for (const w of plain) for (const s of segmentsOf(w)) if (isSolid(s.kind)) this.line(s.a, s.b, wallWidth(lookOf(w)) - 0.04, STONE, 1, 'round');
    for (const w of plain) for (const s of segmentsOf(w)) if (s.kind === 'door' || s.kind === 'window') this.opening(s, wallWidth(lookOf(w)));
    // Textured walls: every shadow, then every outline, then bodies, so walls that meet join cleanly.
    // Walls of one look whose ends meet are stroked as one line, so their corners are mitred, not notched.
    const chains = this.chains(textured);
    for (const w of textured) this.shadow(w);
    for (const c of chains) this.outline(c);
    for (const c of chains) if (c.style !== 'wood') this.body(c, originOf(doc));
    for (const w of textured) if (w.style === 'wood') this.planks(w);
    // Posts go under doors and windows, which then run between them.
    for (const w of textured) if (w.style === 'wood') this.posts(w);
    for (const w of textured) if (w.style === 'battlement') this.merlons(w);
    for (const w of textured) this.openings(w);
    for (const w of doc.walls) for (const s of segmentsOf(w)) if (s.kind === 'secret') this.secretMark(s, wallWidth(lookOf(w)));
    if (opts.editor) {
      for (const w of doc.walls) for (const p of w.points) this.circle(p.x, p.y, 0.05).fill({ color: 0xffffff, alpha: 0.5 });
    }
  }

  private line(a: Vec2, b: Vec2, width: number, color: number, alpha: number, cap: 'round' | 'butt'): void {
    this.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color, alpha, cap, join: 'round' });
  }

  private polyline(pts: Vec2[], d: Vec2 = { x: 0, y: 0 }): this {
    pts.forEach((p, i) => (i ? this.lineTo(p.x + d.x, p.y + d.y) : this.moveTo(p.x + d.x, p.y + d.y)));
    return this;
  }

  /** A plain wall's door or window. */
  private opening({ a, b, kind }: WallSegment, width: number): void {
    if (kind === 'door') {
      this.line(a, b, width * 0.8, DOOR_EDGE, 1, 'butt');
      this.line(a, b, width * 0.55, DOOR, 1, 'butt');
    } else {
      this.line(a, b, width * 0.8, STONE, 1, 'butt');
      this.line(a, b, width * 0.4, GLASS, 1, 'butt');
    }
    // Jambs at both ends.
    for (const p of [a, b]) this.circle(p.x, p.y, width * 0.55).fill({ color: STONE });
  }

  /** The GM's mark on a secret door: a violet frame round that piece of wall, and an upright S in its middle. */
  private secretMark(seg: WallSegment, width: number): void {
    const half = width / 2 + 0.02, { a, b } = this.inset(seg, 0.03);
    const corners = [this.offset(a, seg, half), this.offset(b, seg, half), this.offset(b, seg, -half), this.offset(a, seg, -half)];
    for (const [w, color] of [[0.1, SECRET_EDGE], [0.06, SECRET]]) this.poly(corners).stroke({ width: w, color, join: 'round' });
    const c = this.lerp(seg.a, seg.b, 0.5), r = 0.055, turn = Math.PI / 180, s: Vec2[] = [];
    this.circle(c.x, c.y, 0.17).fill({ color: SECRET }).stroke({ width: 0.02, color: SECRET_EDGE });
    for (let d = -20; d >= -270; d -= 25) s.push({ x: c.x + r * Math.cos(d * turn), y: c.y - r + r * Math.sin(d * turn) });
    for (let d = -90; d <= 160; d += 25) s.push({ x: c.x + r * Math.cos(d * turn), y: c.y + r + r * Math.sin(d * turn) });
    this.polyline(s).stroke({ width: 0.035, color: 0xffffff, cap: 'round', join: 'round' });
  }

  /** A soft shadow cast down and to the right, faked with a few translucent strokes. */
  private shadow(w: Wall): void {
    const W = wallWidth(lookOf(w));
    const d = { x: W * 0.18, y: W * 0.28 };
    for (const run of runs(w, (k) => k !== 'opening')) {
      for (const grow of [0.1, 0.05, 0]) {
        this.polyline(run, d).stroke({ width: W * 1.15 + grow, color: 0x000000, alpha: 0.16, cap: 'round', join: 'round' });
      }
    }
  }

  /** Square merlons along both edges of each wall segment, inside the wall, evenly spaced. */
  private merlons(w: Wall): void {
    const W = wallWidth(lookOf(w));
    const side = MERLON_SIZE * W, off = W / 2 - side / 2;
    for (const seg of segmentsOf(w)) {
      if (!isSolid(seg.kind)) continue;
      const dx = seg.b.x - seg.a.x, dy = seg.b.y - seg.a.y, len = Math.hypot(dx, dy);
      if (len === 0) continue;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const n = Math.max(1, Math.round(len / MERLON_STEP));
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) * len) / n;
        for (const s of [-1, 1]) {
          const cx = seg.a.x + ux * t + nx * off * s, cy = seg.a.y + uy * t + ny * off * s;
          const h = side / 2;
          this.poly([
            cx + (-ux - nx) * h, cy + (-uy - ny) * h, cx + (ux - nx) * h, cy + (uy - ny) * h,
            cx + (ux + nx) * h, cy + (uy + ny) * h, cx + (-ux + nx) * h, cy + (-uy + ny) * h,
          ]);
        }
      }
    }
    this.fill({ color: MERLON }).stroke({ width: Math.max(0.015, W * 0.06), color: STYLE.battlement.outline });
  }

  /** The wall runs of textured walls, joined where ends of walls of the same look meet. */
  private chains(walls: Wall[]): (Chain & { style: Textured; width: number })[] {
    const groups = new Map<string, { style: Textured; width: number; runs: Vec2[][] }>();
    for (const w of walls) {
      const look = lookOf(w);
      const k = `${look.style}:${look.thickness}`;
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { style: look.style as Textured, width: wallWidth(look), runs: [] }));
      g.runs.push(...runs(w, isSolid));
    }
    return [...groups.values()].flatMap((g) => joinRuns(g.runs).map((c) => ({ ...c, style: g.style, width: g.width })));
  }

  /** Strokes the chain's line, shifted by `d`, closing it if it is a loop. */
  private chainPath(c: Chain, d?: Vec2): this {
    this.polyline(c.points, d);
    return c.closed ? this.closePath() : this;
  }

  private outline(c: Chain & { style: Textured; width: number }): void {
    const W = c.width;
    this.chainPath(c).stroke({ width: W + Math.max(0.04, W * 0.16), color: STYLE[c.style].outline, cap: 'butt', join: 'miter' });
  }

  /** The wall itself, its stones laid out from `origin`, the map's first corner. */
  private body(c: Chain & { style: Textured; width: number }, origin: Vec2): void {
    const W = c.width;
    const s = STYLE[c.style];
    const t = this.tex.get(s.texture);
    if (!t) { this.chainPath(c).stroke({ width: W, color: s.fallback, cap: 'butt', join: 'miter' }); return; }
    const matrix = new Matrix().scale(s.tile / t.source.width, s.tile / t.source.height).translate(origin.x, origin.y);
    this.chainPath(c).stroke({ width: W, texture: t, color: s.tint, matrix, textureSpace: 'global', cap: 'butt', join: 'miter' });
    // A little light on the upper-left edge.
    this.chainPath(c, { x: -W * 0.12, y: -W * 0.12 }).stroke({ width: W * 0.35, color: 0xffffff, alpha: 0.08, cap: 'butt', join: 'miter' });
  }

  /** Wood walls: planks run along each segment. */
  private planks(w: Wall): void {
    const W = wallWidth(lookOf(w));
    const s = STYLE.wood;
    const t = this.tex.get(s.texture);
    for (const seg of segmentsOf(w)) {
      if (!isSolid(seg.kind)) continue;
      if (t) this.alongSegment(seg, W, t, s.tile, s.tint);
      else this.line(seg.a, seg.b, W, s.fallback, 1, 'butt');
      this.seams(seg, W, false);
    }
  }

  /** Fill the rectangle `width` wide around segment a→b with `t`, its rows running along the segment. */
  private alongSegment({ a, b }: WallSegment, width: number, t: Texture, tile: number, tint: number, across = false): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) return;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
    const nx = -uy * (width / 2), ny = ux * (width / 2);
    const angle = Math.atan2(uy, ux) + (across ? Math.PI / 2 : 0);
    const matrix = new Matrix().scale(tile / t.source.width, tile / t.source.height).rotate(angle).translate(a.x, a.y);
    this.poly([a.x + nx, a.y + ny, b.x + nx, b.y + ny, b.x - nx, b.y - ny, a.x - nx, a.y - ny])
      .fill({ texture: t, color: tint, matrix, textureSpace: 'global' });
  }

  /** Doors and windows of a textured wall. */
  private openings(w: Wall): void {
    const W = wallWidth(lookOf(w));
    const s = STYLE[w.style as Textured];
    const wood = this.tex.get(STYLE.wood.texture);
    for (const seg of segmentsOf(w)) {
      if (seg.kind === 'door') {
        const t = Math.max(0.13, W * 0.8);
        this.line(seg.a, seg.b, t + 0.04, DOOR_SLAB_EDGE, 1, 'butt');
        if (wood) this.alongSegment(this.inset(seg, 0.03), t, wood, 0.9, DOOR_SLAB_TINT, true);
        else this.line(seg.a, seg.b, t, DOOR, 1, 'butt');
        this.seams(this.inset(seg, 0.03), t, true);
        const knob = this.inset(seg, 0.13).b;
        this.circle(knob.x, knob.y, 0.035).fill({ color: KNOB });
      } else if (seg.kind === 'window') {
        const t = Math.max(0.09, W * 0.45);
        this.line(seg.a, seg.b, t + 0.06, s.outline, 1, 'butt');
        const pane = this.inset(seg, 0.03);
        this.line(pane.a, pane.b, t, PANE, 1, 'butt');
        const shine = this.inset({ ...seg, b: this.lerp(seg.a, seg.b, 0.4) }, 0.08);
        this.line(this.offset(shine.a, seg, -t * 0.2), this.offset(shine.b, seg, -t * 0.2), Math.max(0.02, t * 0.25), 0xffffff, 0.75, 'butt');
        // A bar across the middle of the pane.
        const mid = this.lerp(seg.a, seg.b, 0.5);
        this.line(this.offset(mid, seg, -t / 2), this.offset(mid, seg, t / 2), 0.045, s.outline, 1, 'butt');
      }
    }
  }

  /**
   * Plank seams, drawn as lines so they show at any zoom (the texture's own fine lines blur away
   * when it is shrunk to map scale). Planks run along the segment, or across it for a door.
   */
  private seams(seg: WallSegment, width: number, across: boolean): void {
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    if (len === 0) return;
    const style = { width: Math.max(0.012, width * 0.05), color: 0x1f120a, alpha: 0.55, cap: 'butt' as const };
    const at = (t: number, d: number) => this.offset(this.lerp(seg.a, seg.b, t), seg, d);
    if (across) {
      const planks = Math.max(2, Math.round(len / 0.22));
      for (let i = 1; i < planks; i++) this.moveTo(at(i / planks, -width / 2).x, at(i / planks, -width / 2).y).lineTo(at(i / planks, width / 2).x, at(i / planks, width / 2).y).stroke(style);
      return;
    }
    const rows = Math.max(2, Math.round(width / 0.1));
    for (let r = 1; r < rows; r++) {
      const d = -width / 2 + (width * r) / rows;
      this.moveTo(at(0, d).x, at(0, d).y).lineTo(at(1, d).x, at(1, d).y).stroke(style);
    }
    // Butt joints, staggered row by row.
    for (let r = 0; r < rows; r++) {
      const d0 = -width / 2 + (width * r) / rows, d1 = d0 + width / rows;
      for (let x = 0.45 + (r % 2) * 0.45; x < len - 0.1; x += 0.9) {
        const t = x / len;
        this.moveTo(at(t, d0).x, at(t, d0).y).lineTo(at(t, d1).x, at(t, d1).y).stroke(style);
      }
    }
  }

  /** Square posts at every point of a wood wall. */
  private posts(w: Wall): void {
    const W = wallWidth(lookOf(w));
    const side = W * 1.25, edge = Math.max(0.03, W * 0.1);
    for (const p of w.points) {
      this.rect(p.x - side / 2 - edge, p.y - side / 2 - edge, side + 2 * edge, side + 2 * edge).fill({ color: STYLE.wood.outline });
      this.rect(p.x - side / 2, p.y - side / 2, side, side).fill({ color: POST });
    }
  }

  private lerp(a: Vec2, b: Vec2, t: number): Vec2 {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /** The segment shortened by `d` squares at each end. */
  private inset(seg: WallSegment, d: number): WallSegment {
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    const k = len > 2 * d ? d / len : 0;
    return { ...seg, a: this.lerp(seg.a, seg.b, k), b: this.lerp(seg.a, seg.b, 1 - k) };
  }

  /** `p` moved `d` squares to the left of the segment's direction. */
  private offset(p: Vec2, seg: WallSegment, d: number): Vec2 {
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y) || 1;
    return { x: p.x + ((seg.b.y - seg.a.y) / len) * d, y: p.y - ((seg.b.x - seg.a.x) / len) * d };
  }
}
