import { Container, Geometry, Matrix, Mesh, RenderTexture, Shader, Sprite, Texture, UniformGroup, type Renderer, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { originOf } from '../model/origin';
import { PATH_LOOK } from '../model/pathStyles';
import type { AssetId, MapDoc, MapPath } from '../model/types';
import { textureSideLimit } from './cacheLimit';
import { buildRibbon, lineBounds, pathShape, ribbonLine } from './pathRibbon';
import { GROUPS_PER_PASS, compositeFragment, compositeVertex, ribbonFragment, ribbonVertex } from './pathShader';
import type { TextureCache } from './textures';

/** Where the layer is drawn: map squares to target pixels is `p * scale + (x, y)`, on a target of width x height. */
export interface PathView {
  scale: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Device pixels per target pixel. */
  resolution: number;
  maxTextureSize?: number;
}

type Bounds = { x0: number; y0: number; x1: number; y1: number };

type Entry = {
  path: MapPath;
  /** Everything visible of the path lies inside. */
  bounds: Bounds;
  mesh: Mesh<Geometry, Shader>;
  group: Group;
};

type Group = {
  texture: AssetId;
  members: Set<Entry>;
  /** The members' ribbons; never on stage, only drawn into `coverage`. */
  ribbons: Container;
  /** Coverage of the whole view (see pathShader.ts); made on the first prepare. */
  coverage: RenderTexture | null;
  /** The texture once loaded, and whether it is missing. */
  source: TextureSource | null;
  missing: boolean;
  /** Index of the topmost member in the drawing list: groups stack by it. */
  top: number;
  /** The coverage must be drawn again (a member changed). */
  dirty: boolean;
  /** Where members changed since the coverage was drawn (their old and new bounds), or null if unknown. */
  dirtyRect: Bounds | null;
  /** A quad that clears part of the coverage before the paths there are drawn again (first in `ribbons`). */
  eraser: Sprite;
  /** The view the coverage was last drawn for. */
  drawnFor: string;
};

type Pass = { mesh: Mesh<Geometry, Shader>; uniforms: UniformGroup };

const PREVIEW_KEY = '\u0000preview';

/**
 * Paths, between the ground and the scatter props. Paths that share a texture are one group, drawn
 * as one shape: their ribbons go into the group's coverage texture with a MAX blend, then a composite
 * pass draws the groups over the map, up to four at a time, bottom to top (see pathShader.ts). Groups
 * stack by their topmost member.
 *
 * `sync` rebuilds only paths whose object changed and redraws only their groups' coverage; `prepare`
 * (called once before each frame, and for each export tile) redraws a group's coverage when the group
 * changed or the view moved. When only members changed, just the region around their old and new
 * bounds is cleared and drawn again (with the group's paths that reach it); with MAX blending that
 * gives exactly the full redraw. Nothing outside the map is drawn: the passes cover map squares only.
 */
export class PathLayer extends Container {
  private entries = new Map<string, Entry>();
  private groups = new Map<AssetId, Group>();
  private passes: Pass[] = [];
  /** The groups, bottom to top, whose texture has loaded and whose coverage has been drawn. */
  private shown: Group[] = [];
  private layoutDirty = true;
  /** What the ribbons and every pass share: the map's first corner. */
  private mapUniforms = new UniformGroup({ uOrigin: { value: new Float32Array(2), type: 'vec2<f32>' } });
  private ribbonShader = Shader.from({ gl: { vertex: ribbonVertex, fragment: ribbonFragment }, resources: { mapUniforms: this.mapUniforms } });
  private pending = new Set<Promise<unknown>>();
  private mapW = 0;
  private mapH = 0;
  private covXform = new Float32Array(4);
  private lodBias: number;

  /** `lodBias`: added to the mip level of every texture sample, as in GroundLayer. */
  constructor(private lib: AssetLibrary, private textures: TextureCache, { lodBias = 0 } = {}) {
    super();
    this.lodBias = lodBias;
    this.eventMode = 'none';
    this.interactiveChildren = false;
  }

  /** Re-read the map's paths, plus an unfinished one drawn on top (as if it were the last path). */
  sync(doc: MapDoc, preview?: MapPath | null, paths: MapPath[] = doc.paths ?? []): void {
    const list: [string, MapPath][] = paths.map((p) => [p.id, p]);
    if (preview) list.push([PREVIEW_KEY, preview]);
    if (doc.width !== this.mapW || doc.height !== this.mapH) this.layoutDirty = true;
    this.mapW = doc.width;
    this.mapH = doc.height;
    const origin = originOf(doc), at = this.mapUniforms.uniforms.uOrigin as Float32Array;
    if (at[0] !== origin.x || at[1] !== origin.y) {
      at.set([origin.x, origin.y]);
      this.mapUniforms.update();
      // Every edge wanders differently, so no coverage can be kept.
      for (const g of this.groups.values()) g.drawnFor = '';
    }
    const live = new Set<string>();
    const tops = new Map<Group, number>();
    list.forEach(([key, p], i) => {
      live.add(key);
      let e = this.entries.get(key);
      if (e && e.path !== p) {
        this.dropEntry(e);
        e = undefined;
      }
      if (!e) {
        e = this.makeEntry(p);
        this.entries.set(key, e);
      }
      tops.set(e.group, i);
    });
    for (const [key, e] of this.entries) {
      if (live.has(key)) continue;
      this.dropEntry(e);
      this.entries.delete(key);
    }
    for (const [id, g] of this.groups) {
      if (g.members.size === 0) {
        this.destroyGroup(g);
        this.groups.delete(id);
        this.layoutDirty = true;
        continue;
      }
      const top = tops.get(g)!;
      if (g.top !== top) this.layoutDirty = true;
      g.top = top;
    }
    // A texture's tile size can change with the library.
    if (this.passes.some((p, i) => this.tilesFor(i).some((t, k) => t !== (p.uniforms.uniforms.uTiles as Float32Array)[k]))) this.layoutDirty = true;
    this.layout();
  }

  /** Resolves once every texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /**
   * Draw each group's coverage for this view if the group changed or the view moved. Call before
   * rendering the layer, with the transform the layer will be rendered with.
   */
  prepare(renderer: Renderer, view: PathView): void {
    const side = textureSideLimit(view.maxTextureSize);
    const w = Math.max(1, Math.ceil(view.width)), h = Math.max(1, Math.ceil(view.height));
    const res = Math.min(view.resolution, side / w, side / h);
    // Textures have whole pixels, and an odd size times 1.5 isn't whole.
    const pw = Math.round(w * res), ph = Math.round(h * res);
    const key = `${view.scale},${view.x},${view.y},${w},${h},${res}`;
    for (const g of this.groups.values()) {
      if (!g.dirty && g.drawnFor === key) continue;
      if (!g.coverage) {
        g.coverage = RenderTexture.create({ width: w, height: h, resolution: res, scaleMode: 'nearest', antialias: false });
        this.layoutDirty = true;
      }
      const { source } = g.coverage;
      if (source.pixelWidth !== pw || source.pixelHeight !== ph || source.resolution !== res) {
        g.coverage.resize(w, h, res);
        // PixiJS only does this itself when the number of pixels changes, and 356 x 614 at 2 has as many as 712 x 1228 at 1.
        g.coverage.update();
      }
      const transform = new Matrix(view.scale, 0, 0, view.scale, view.x, view.y);
      if (g.drawnFor === key && g.dirtyRect) this.redrawRegion(renderer, g, g.dirtyRect, view.scale, transform);
      else renderer.render({ container: g.ribbons, target: g.coverage, clear: true, clearColor: [0, 0, 0, 0], transform });
      g.dirty = false;
      g.dirtyRect = null;
      g.drawnFor = key;
      // Map squares to the coverage textures' device pixels (all groups share the view).
      const xf = [view.scale * res, view.scale * res, view.x * res, view.y * res];
      if (xf.some((v, i) => v !== this.covXform[i])) {
        this.covXform.set(xf);
        for (const p of this.passes) {
          (p.uniforms.uniforms.uCovXform as Float32Array).set(xf);
          p.uniforms.update();
        }
      }
    }
    this.layout();
  }

  /** The graphics card lost what was drawn: every coverage is drawn again. */
  forgetDrawn(): void {
    for (const g of this.groups.values()) g.drawnFor = '';
  }

  /**
   * Clears the coverage over `rect` (padded by 2 pixels) and draws again every member that reaches
   * it. A member drawn again outside the cleared part changes nothing there (MAX of a value with
   * itself), and every member with coverage inside it is drawn, so this equals a full redraw.
   */
  private redrawRegion(renderer: Renderer, g: Group, rect: Bounds, scale: number, transform: Matrix): void {
    const pad = 2 / scale;
    const x0 = rect.x0 - pad, y0 = rect.y0 - pad, x1 = rect.x1 + pad, y1 = rect.y1 + pad;
    g.eraser.position.set(x0, y0);
    g.eraser.width = x1 - x0;
    g.eraser.height = y1 - y0;
    g.eraser.visible = true;
    for (const e of g.members) {
      const b = e.bounds;
      e.mesh.visible = b.x0 <= x1 + pad && b.x1 >= x0 - pad && b.y0 <= y1 + pad && b.y1 >= y0 - pad;
    }
    renderer.render({ container: g.ribbons, target: g.coverage!, clear: false, transform });
    g.eraser.visible = false;
    for (const e of g.members) e.mesh.visible = true;
  }

  /** Records that the coverage under `b` must be drawn again. */
  private markRegion(g: Group, b: Bounds): void {
    const r = g.dirtyRect;
    g.dirtyRect = r ? { x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) } : { ...b };
    g.dirty = true;
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    for (const e of this.entries.values()) this.dropEntry(e);
    this.entries.clear();
    // The passes first: they are bound to the groups' coverage.
    for (const p of this.passes) this.destroyPass(p);
    this.passes = [];
    for (const g of this.groups.values()) this.destroyGroup(g);
    this.groups.clear();
    this.ribbonShader.destroy();
    super.destroy(options);
  }

  private makeEntry(path: MapPath): Entry {
    const shape = pathShape(path);
    const line = ribbonLine(path.points);
    const r = buildRibbon(line, shape);
    const geometry = new Geometry({
      attributes: { aPosition: r.positions, aLocal: r.locals, aParams: { buffer: r.params, format: 'float32x4' } },
      indexBuffer: r.indices,
    });
    const mesh = new Mesh<Geometry, Shader>({ geometry, shader: this.ribbonShader });
    mesh.blendMode = 'max';
    const group = this.groupFor(path.texture);
    const e: Entry = { path, bounds: lineBounds(line, shape.extent), mesh, group };
    group.members.add(e);
    group.ribbons.addChild(mesh);
    this.markRegion(group, e.bounds);
    this.layoutDirty = true;
    return e;
  }

  private dropEntry(e: Entry): void {
    e.group.members.delete(e);
    this.markRegion(e.group, e.bounds);
    this.layoutDirty = true;
    const geometry = e.mesh.geometry;
    e.mesh.destroy();
    geometry.destroy(true);
  }

  private groupFor(texture: AssetId): Group {
    const hit = this.groups.get(texture);
    if (hit) return hit;
    const eraser = new Sprite(Texture.WHITE);
    eraser.blendMode = 'erase';
    eraser.visible = false;
    const ribbons = new Container();
    ribbons.addChild(eraser);
    const g: Group = { texture, members: new Set(), ribbons, coverage: null, source: null, missing: false, top: -1, dirty: true, dirtyRect: null, eraser, drawnFor: '' };
    this.groups.set(texture, g);
    const p = this.textures.get(texture).then((t) => {
      if (this.groups.get(texture) !== g) return;
      g.missing = this.textures.isMissing(t);
      if (!g.missing) t.source.style.addressMode = 'repeat';
      g.source = t.source as TextureSource;
      this.layoutDirty = true;
      this.layout();
    });
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
    return g;
  }

  private tileOf(g: Group): number {
    const meta = this.lib.get(g.texture);
    return meta ? meta.width / meta.pxPerSquare : 2;
  }

  private tilesFor(pass: number): number[] {
    const out = [2, 2, 2, 2];
    this.shown.slice(pass * GROUPS_PER_PASS, (pass + 1) * GROUPS_PER_PASS).forEach((g, k) => (out[k] = this.tileOf(g)));
    return out;
  }

  /** Hand the ready groups, bottom to top, to as many passes as they need; each covers its groups' part of the map. */
  private layout(): void {
    if (!this.layoutDirty) return;
    this.layoutDirty = false;
    this.shown = [...this.groups.values()].filter((g) => g.source && g.coverage && g.members.size).sort((a, b) => a.top - b.top);
    const need = Math.ceil(this.shown.length / GROUPS_PER_PASS);
    while (this.passes.length > need) this.destroyPass(this.passes.pop()!);
    while (this.passes.length < need) this.passes.push(this.makePass());
    this.passes.forEach((pass, i) => {
      const groups = this.shown.slice(i * GROUPS_PER_PASS, (i + 1) * GROUPS_PER_PASS);
      const res = pass.mesh.shader!.resources;
      const u = pass.uniforms.uniforms;
      const missing = u.uMissing as Float32Array;
      for (let k = 0; k < GROUPS_PER_PASS; k++) {
        const g = groups[k];
        res[`uTex${k}`] = g?.source ?? this.textures.blank;
        res[`uCov${k}`] = g?.coverage?.source ?? this.textures.blank;
        missing[k] = g?.missing ? 1 : 0;
      }
      (u.uTiles as Float32Array).set(this.tilesFor(i));
      (u.uCovXform as Float32Array).set(this.covXform);
      u.uCount = groups.length;
      pass.uniforms.update();
      // Cover the map squares the groups' paths reach.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const g of groups) for (const e of g.members) {
        x0 = Math.min(x0, e.bounds.x0);
        y0 = Math.min(y0, e.bounds.y0);
        x1 = Math.max(x1, e.bounds.x1);
        y1 = Math.max(y1, e.bounds.y1);
      }
      x0 = Math.max(0, Math.floor(x0));
      y0 = Math.max(0, Math.floor(y0));
      x1 = Math.min(this.mapW, Math.ceil(x1));
      y1 = Math.min(this.mapH, Math.ceil(y1));
      const buf = pass.mesh.geometry.getBuffer('aPosition');
      (buf.data as Float32Array).set([x0, y0, x1, y0, x1, y1, x0, y1]);
      buf.update();
      pass.mesh.visible = x1 > x0 && y1 > y0;
      if (this.children[i] !== pass.mesh) this.addChildAt(pass.mesh, i);
    });
  }

  private makePass(): Pass {
    const uniforms = new UniformGroup({
      uCovXform: { value: new Float32Array(4), type: 'vec4<f32>' },
      uTiles: { value: new Float32Array([2, 2, 2, 2]), type: 'vec4<f32>' },
      uMissing: { value: new Float32Array(4), type: 'vec4<f32>' },
      uCount: { value: 0, type: 'f32' },
      uBankDark: { value: PATH_LOOK.bankDarken, type: 'f32' },
      uLodBias: { value: this.lodBias, type: 'f32' },
    });
    const resources: Record<string, unknown> = { pathUniforms: uniforms, mapUniforms: this.mapUniforms };
    for (let k = 0; k < GROUPS_PER_PASS; k++) resources[`uTex${k}`] = resources[`uCov${k}`] = this.textures.blank;
    const shader = Shader.from({ gl: { vertex: compositeVertex, fragment: compositeFragment }, resources });
    const geometry = new Geometry({ attributes: { aPosition: new Float32Array(8) }, indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    return { mesh: new Mesh<Geometry, Shader>({ geometry, shader }), uniforms };
  }

  private destroyPass(p: Pass): void {
    const { geometry } = p.mesh;
    const shader = p.mesh.shader!;
    p.mesh.destroy();
    geometry.destroy(true);
    shader.destroy();
  }

  private destroyGroup(g: Group): void {
    g.ribbons.destroy({ children: true });
    g.coverage?.destroy(true);
    g.coverage = null;
  }
}
