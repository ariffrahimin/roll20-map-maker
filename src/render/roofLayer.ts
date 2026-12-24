import { BufferImageSource, Container, Graphics, MeshSimple, Sprite, Texture } from 'pixi.js';
import { originOf } from '../model/origin';
import { roofTriangles, type Down, type RoofEdge } from '../model/roofGeometry';
import { ROOF_MATERIALS, ROOF_OVERHANG, roofGroups, type RoofGroup, type RoofMaterial } from '../model/roofs';
import type { MapDoc, Vec2 } from '../model/types';
import { blurAlpha } from './propShadows';
import type { TextureCache } from './textures';

/** A roof texture repeats every this many squares. */
const TEXTURE_SQUARES = 3;
/** Light from the top-left: how much each slope, named by the way it faces, is darkened. */
const SLOPE_TINT: Record<Down, number> = { n: 0xffffff, w: 0xeeeeee, e: 0xb4b4b4, s: 0x9c9c9c };
/** Colours used while a roof's texture is missing. */
const FALLBACK: Record<RoofMaterial, number> = { thatch: 0xb08a4a, slate: 0x5d6470, wood: 0x8a5a36, flat: 0x8c867c };
const LINE = { width: 0.035, color: 0x2a1f17, alpha: 0.6 };
/** A flat roof's parapet: its width, how far in from the eave it sits, and its merlons. */
const PARAPET = { width: 0.2, inset: 0.1, color: 0x8c867c, outline: 0x1d1a17, outlineWidth: 0.03 };
const MERLON = { size: 0.2, spacing: 0.5, color: 0x9e988d };
/** The shadow: offset down-right, black at 35%, blurred over SHADOW_BLUR squares. */
const SHADOW = { x: 0.15, y: 0.2, alpha: 0.35 };
const SHADOW_PX = 16;
const SHADOW_BLUR_PX = 4;

const NORMAL: Record<Down, Vec2> = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, w: { x: -1, y: 0 }, e: { x: 1, y: 0 } };

interface Drawn {
  key: string;
  shadow: Sprite;
  body: Container;
}

const multiply = (a: number, b: number): number =>
  (Math.round(((a >> 16) & 255) * ((b >> 16) & 255) / 255) << 16) |
  (Math.round(((a >> 8) & 255) * ((b >> 8) & 255) / 255) << 8) |
  Math.round((a & 255) * (b & 255) / 255);

/**
 * The map's roofs, in grid units: hip roofs over each group of same-material roofed squares, a
 * parapet with merlons round flat ones, and a soft shadow down-right under them all. A group is
 * rebuilt only when its squares or material, or the map's width or first corner, change (or its texture arrives).
 */
export class RoofLayer extends Container {
  private shadows = new Container();
  private bodies = new Container();
  private drawn = new Map<string, Drawn>();
  private tex = new Map<RoofMaterial, Texture>();
  private loading: Promise<void>;
  private doc: MapDoc | null = null;

  /** Without `textures`, roofs draw in flat colours. */
  constructor(textures?: TextureCache) {
    super();
    this.addChild(this.shadows, this.bodies);
    this.loading = !textures ? Promise.resolve() : Promise.all(ROOF_MATERIALS.map(async (m) => {
      const t = await textures.get(`starter:roof-${m}`);
      if (textures.isMissing(t)) return;
      t.source.style.addressMode = 'repeat';
      t.source.style.update();
      this.tex.set(m, t);
    })).then(() => { if (!this.destroyed && this.doc) this.sync(this.doc); });
  }

  /** Resolves when the roof textures have loaded (or failed to). */
  settled(): Promise<void> {
    return this.loading;
  }

  sync(doc: MapDoc): void {
    this.doc = doc;
    const live = new Set<string>(), origin = originOf(doc);
    for (const g of roofGroups(doc)) {
      live.add(g.id);
      const key = `${g.material}|${this.tex.has(g.material) ? 1 : 0}|${doc.width}|${origin.x},${origin.y}|${g.squares.join(',')}`;
      const old = this.drawn.get(g.id);
      if (old?.key === key) continue;
      if (old) this.drop(old);
      const d = { key, shadow: this.shadowOf(g, doc.width), body: this.bodyOf(g, doc.width, origin) };
      this.drawn.set(g.id, d);
    }
    for (const [id, d] of [...this.drawn]) if (!live.has(id)) { this.drop(d); this.drawn.delete(id); }
    // Draw order follows the groups' ids, so a redraw never reshuffles overlapping eaves.
    const order = [...this.drawn.keys()].sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
    order.forEach((id, i) => {
      const d = this.drawn.get(id)!;
      this.shadows.addChildAt(d.shadow, i);
      this.bodies.addChildAt(d.body, i);
    });
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    for (const d of this.drawn.values()) this.drop(d);
    this.drawn.clear();
    super.destroy(options);
  }

  private drop(d: Drawn): void {
    d.shadow.texture.destroy(true);
    d.shadow.destroy();
    d.body.destroy({ children: true });
  }

  private bodyOf(g: RoofGroup, width: number, origin: Vec2): Container {
    const { edges, triangles, lines } = roofTriangles(g, width);
    const body = new Container();
    const tex = this.tex.get(g.material);
    const base = tex ? 0xffffff : FALLBACK[g.material];
    if (g.material === 'flat') {
      body.addChild(mesh(triangles.map((t) => t.pts), tex, base, false, origin));
      body.addChild(parapet(edges));
      return body;
    }
    for (const down of ['n', 'w', 'e', 's'] as Down[]) {
      const tris = triangles.filter((t) => edges[t.edge].down === down).map((t) => t.pts);
      if (tris.length) body.addChild(mesh(tris, tex, multiply(base, SLOPE_TINT[down]), down === 'e' || down === 'w', origin));
    }
    const gfx = new Graphics();
    for (const [a, b] of lines) gfx.moveTo(a.x, a.y).lineTo(b.x, b.y);
    gfx.stroke({ ...LINE, cap: 'round' });
    body.addChild(gfx);
    return body;
  }

  /** The roof's outline grown by the overhang, blurred, as one sprite. */
  private shadowOf(g: RoofGroup, width: number): Sprite {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of g.squares) {
      const x = i % width, y = Math.floor(i / width);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
    }
    const pad = 2 * SHADOW_BLUR_PX, grow = ROOF_OVERHANG * SHADOW_PX;
    const w = (x1 - x0) * SHADOW_PX + 2 * grow + 2 * pad, h = (y1 - y0) * SHADOW_PX + 2 * grow + 2 * pad;
    const alpha = new Uint8Array(w * h);
    for (const i of g.squares) {
      const px = (i % width - x0) * SHADOW_PX + pad, py = (Math.floor(i / width) - y0) * SHADOW_PX + pad;
      for (let y = py; y < py + SHADOW_PX + 2 * grow; y++) alpha.fill(255, y * w + px, y * w + px + SHADOW_PX + 2 * grow);
    }
    const blurred = blurAlpha(alpha, w, h, SHADOW_BLUR_PX);
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < blurred.length; i++) rgba[i * 4 + 3] = Math.round(blurred[i] * SHADOW.alpha);
    const source = new BufferImageSource({ resource: rgba, width: w, height: h, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha', scaleMode: 'linear' });
    const s = new Sprite(new Texture({ source }));
    s.scale.set(1 / SHADOW_PX);
    s.position.set(x0 - ROOF_OVERHANG - pad / SHADOW_PX + SHADOW.x, y0 - ROOF_OVERHANG - pad / SHADOW_PX + SHADOW.y);
    return s;
  }
}

/** Triangles as one textured mesh, the texture laid out from `origin`; `across` lays its grain along x instead of y. */
function mesh(tris: [Vec2, Vec2, Vec2][], tex: Texture | undefined, tint: number, across: boolean, origin: Vec2): MeshSimple {
  const vertices = new Float32Array(tris.length * 6), uvs = new Float32Array(tris.length * 6);
  let k = 0;
  for (const t of tris) for (const p of t) {
    vertices[k] = p.x; vertices[k + 1] = p.y;
    const u = (p.x - origin.x) / TEXTURE_SQUARES, v = (p.y - origin.y) / TEXTURE_SQUARES;
    uvs[k] = across ? v : u; uvs[k + 1] = across ? u : v;
    k += 2;
  }
  const indices = new Uint32Array(tris.length * 3).map((_, i) => i);
  const m = new MeshSimple({ texture: tex ?? Texture.WHITE, vertices, uvs, indices });
  m.tint = tint;
  return m;
}

/**
 * A flat roof's parapet: a band PARAPET.width wide whose outer side is PARAPET.inset in from the
 * eave, along every eave, with square merlons on it every MERLON.spacing.
 */
function parapet(edges: RoofEdge[]): Graphics {
  const hw = PARAPET.width / 2;
  const d = ROOF_OVERHANG - PARAPET.inset - hw;
  const at = new Map<string, number[]>();
  const k = (p: Vec2) => `${p.x},${p.y}`;
  edges.forEach((e, i) => { for (const p of [e.a, e.b]) at.set(k(p), [...(at.get(k(p)) ?? []), i]); });
  /** The normal of the eave meeting edge `i` at `p`, preferring an outside corner where several meet. */
  const neighbour = (i: number, p: Vec2, out: Vec2): Vec2 => {
    const normals = (at.get(k(p)) ?? []).filter((j) => j !== i).map((j) => NORMAL[edges[j].down]);
    return normals.find((n) => n.x === out.x && n.y === out.y) ?? normals.find((n) => n.x === -out.x && n.y === -out.y) ?? out;
  };
  const bands: { p: Vec2; q: Vec2; dir: Vec2; n: Vec2; len: number }[] = [];
  edges.forEach((e, i) => {
    const n = NORMAL[e.down];
    const len0 = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    const dir = { x: (e.b.x - e.a.x) / len0, y: (e.b.y - e.a.y) / len0 };
    const na = neighbour(i, e.a, { x: -dir.x, y: -dir.y }), nb = neighbour(i, e.b, dir);
    const p = { x: e.a.x + (n.x + na.x) * d, y: e.a.y + (n.y + na.y) * d };
    const q = { x: e.b.x + (n.x + nb.x) * d, y: e.b.y + (n.y + nb.y) * d };
    bands.push({ p, q, dir, n, len: Math.hypot(q.x - p.x, q.y - p.y) });
  });
  const g = new Graphics();
  const band = (b: (typeof bands)[number], grow: number) => {
    const e = hw + grow;
    const s = { x: b.p.x - b.dir.x * e, y: b.p.y - b.dir.y * e }, t = { x: b.q.x + b.dir.x * e, y: b.q.y + b.dir.y * e };
    g.poly([s.x + b.n.x * e, s.y + b.n.y * e, t.x + b.n.x * e, t.y + b.n.y * e, t.x - b.n.x * e, t.y - b.n.y * e, s.x - b.n.x * e, s.y - b.n.y * e]);
  };
  for (const b of bands) band(b, PARAPET.outlineWidth);
  g.fill(PARAPET.outline);
  for (const b of bands) band(b, 0);
  g.fill(PARAPET.color);
  const m = MERLON.size / 2;
  for (const b of bands) {
    const count = Math.max(1, Math.round(b.len / MERLON.spacing));
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) * b.len / count;
      g.rect(b.p.x + b.dir.x * t - m, b.p.y + b.dir.y * t - m, MERLON.size, MERLON.size);
    }
  }
  g.fill(MERLON.color).stroke({ width: PARAPET.outlineWidth, color: PARAPET.outline });
  return g;
}
