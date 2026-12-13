import { Container, Sprite } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { placeArea, type ScatterInstance } from '../model/scatterPlace';
import type { MapDoc, ScatterArea } from '../model/types';
import { shouldCache } from './cacheLimit';
import { dressSprite } from './objectLayer';
import type { TextureCache } from './textures';

type Placed = {
  /** The area object these instances were placed from; a new object means "place again". */
  area: ScatterArea;
  instances: ScatterInstance[];
  container: Container;
  /** Keyed by `areaId + ':' + key`. */
  sprites: Map<string, Sprite>;
  /** Size of the props' bounding box, in squares. */
  extentW: number;
  extentH: number;
  /** Zoom (px per square) the area is cached as a texture at, or 0 when drawn sprite by sprite. */
  cachedAt: number;
};

/** Candidate rows draw top to bottom, so a lower prop overlaps the one above it. */
function zOf(key: string): number {
  const comma = key.indexOf(',');
  return Number(key.slice(comma + 1)) * 65536 + Number(key.slice(0, comma));
}

/** What placement reads besides the area itself: library revision, map size and wall segments. */
function wallSignature(doc: MapDoc, libRevision: number): string {
  const parts: number[] = [libRevision, doc.width, doc.height];
  for (const w of doc.walls) {
    parts.push(w.points.length);
    for (const p of w.points) parts.push(p.x, p.y);
  }
  return parts.join(',');
}

/**
 * The props of every scatter area, as sprites in grid units. One child container per area,
 * in `doc.scatter` order (later areas on top). Placement is only redone for an area whose
 * object changed, or for every area when the walls or the asset library changed.
 *
 * Zoomed out, thousands of small sprites cost the GPU far more than their pixels do, so an
 * area whose whole picture fits in the screen's pixel count is drawn once into a texture
 * (see `cacheFor`) and redrawn only when its props change.
 */
export class ScatterLayer extends Container {
  private placed = new Map<string, Placed>();
  private walls = '';
  private pending = new Set<Promise<unknown>>();
  /** The instance each sprite shows now, for dressing it again once its texture loads. */
  private shown = new WeakMap<Sprite, ScatterInstance>();
  private lastZoom = 0;
  /** Counts library changes; placement skips assets the library lacks, so a change means "place again". */
  private libRevision = 0;
  private unsubLib: () => void;

  constructor(private lib: AssetLibrary, private textures: TextureCache) {
    super({ isRenderGroup: true });
    this.unsubLib = lib.onChange(() => this.libRevision++);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.unsubLib();
    super.destroy(options);
  }

  sync(doc: MapDoc): void {
    const areas = doc.scatter ?? [];
    const sig = wallSignature(doc, this.libRevision);
    const wallsChanged = sig !== this.walls;
    this.walls = sig;
    const order: Container[] = [];
    for (const area of areas) {
      let p = this.placed.get(area.id);
      if (!p) {
        p = { area, instances: [], container: new Container({ sortableChildren: true }), sprites: new Map(), extentW: 0, extentH: 0, cachedAt: 0 };
        this.placed.set(area.id, p);
        this.place(doc, p);
      } else if (wallsChanged || p.area !== area) {
        p.area = area;
        this.place(doc, p);
      }
      order.push(p.container);
    }
    const live = new Set(areas.map((a) => a.id));
    for (const [id, p] of this.placed) {
      if (live.has(id)) continue;
      p.container.destroy({ children: true });
      this.placed.delete(id);
    }
    order.forEach((c, i) => {
      if (this.children[i] !== c) this.addChildAt(c, i);
    });
  }

  /** The props last placed for an area (empty for an unknown area). */
  instancesOf(areaId: string): ScatterInstance[] {
    return this.placed.get(areaId)?.instances ?? [];
  }

  /**
   * Called every frame with the view's zoom and the screen's size in pixels (and the renderer's resolution and max texture size). Once the zoom has
   * held still for a frame, caches each area whose picture at this zoom has no more pixels than
   * the screen and whose cache texture fits the GPU, and draws the others sprite by sprite. Never called for export.
   */
  cacheFor(pxPerSquare: number, screenPixels: number, resolution = 1, maxTextureSize?: number): void {
    const zoom = pxPerSquare;
    if (zoom !== this.lastZoom) {
      // Mid-zoom: keep whatever is cached (scaled) until the zoom settles.
      this.lastZoom = zoom;
      return;
    }
    for (const p of this.placed.values()) {
      const want = p.sprites.size > 0 && shouldCache({ width: p.extentW, height: p.extentH, zoom, resolution, screenPixels, maxTextureSize });
      if (want && p.cachedAt !== zoom && !this.pending.size) {
        p.container.cacheAsTexture({ resolution: zoom, antialias: false });
        p.cachedAt = zoom;
      } else if (!want && p.cachedAt) this.uncache(p);
    }
  }

  /** Resolves once every texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  private place(doc: MapDoc, p: Placed): void {
    const id = p.area.id;
    p.instances = placeArea(doc, p.area, this.lib);
    const live = new Set<string>();
    for (const inst of p.instances) {
      const sid = `${id}:${inst.key}`;
      live.add(sid);
      let s = p.sprites.get(sid);
      if (!s) {
        s = new Sprite();
        s.anchor.set(0.5);
        s.zIndex = zOf(inst.key);
        p.sprites.set(sid, s);
        p.container.addChild(s);
      }
      this.dress(s, inst, p);
    }
    for (const [sid, s] of p.sprites) {
      if (live.has(sid)) continue;
      s.destroy();
      p.sprites.delete(sid);
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of p.instances) {
      // Half the diagonal of the prop's square: its reach at any rotation.
      const r = i.radius * Math.SQRT2;
      x0 = Math.min(x0, i.pos.x - r);
      y0 = Math.min(y0, i.pos.y - r);
      x1 = Math.max(x1, i.pos.x + r);
      y1 = Math.max(y1, i.pos.y + r);
    }
    p.extentW = p.instances.length ? x1 - x0 : 0;
    p.extentH = p.instances.length ? y1 - y0 : 0;
    if (!p.sprites.size) this.uncache(p);
    else if (p.cachedAt) p.container.updateCacheTexture();
  }

  private uncache(p: Placed): void {
    if (!p.cachedAt) return;
    p.container.cacheAsTexture(false);
    p.cachedAt = 0;
  }

  private dress(s: Sprite, inst: ScatterInstance, area: Placed): void {
    this.shown.set(s, inst);
    const loading = dressSprite(s, inst, this.lib, this.textures);
    if (!loading) return;
    const p = loading.then(() => {
      const now = this.shown.get(s);
      if (!now || s.destroyed) return;
      this.dress(s, now, area);
      if (area.cachedAt) area.container.updateCacheTexture();
    });
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }
}
