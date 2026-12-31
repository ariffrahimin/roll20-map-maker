import { Container, Sprite } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { originOf } from '../model/origin';
import { drawZ, placeAreaUnpathed, type FieldHold, type ScatterInstance } from '../model/scatterPlace';
import { pathBounds, pathIndexFor, type PathBounds } from '../model/pathGeometry';
import { CELLS_PER_SQUARE, maskBounds } from '../model/scatterMask';
import type { MapDoc, MapPath, ScatterArea, Vec2 } from '../model/types';
import { shouldCache } from './cacheLimit';
import { dressSprite, objectFootprint } from './objectLayer';
import { dressShadow } from './propShadows';
import { versionInArea } from '../model/variants';
import type { TextureCache } from './textures';

/**
 * Candidate rows per strip (24 squares). An area's sprites are split into full-width horizontal
 * strips so a cached area redraws only the strips an edit touched. Strips hold whole candidate
 * rows and draw in row order, so the draw order is the same as one container sorted by `drawZ`.
 * Each cached strip costs a little every frame (more strips made a full-map forest's idle frame
 * slower in software rendering), so strips are tall.
 */
const STRIP_ROWS = 48;

/** The strip of a prop with this draw order (`drawZ`): its row is the nearest one, as columns left of the first corner are negative. */
export const stripOf = (zIndex: number) => Math.floor(Math.round(zIndex / 65536) / STRIP_ROWS);

type Strip = {
  /** The strip's shadows, then its props. */
  container: Container;
  /** The shadows of the strip's props, beneath them (and cached with them). */
  shadows: Container;
  /** Zoom (px per square) the strip is cached as a texture at, or 0 when drawn sprite by sprite. */
  cachedAt: number;
};

type Placed = {
  /** The area object these instances were placed from; a new object means "place again". */
  area: ScatterArea;
  instances: ScatterInstance[];
  /** What the area shows with no paths (see placeAreaUnpathed); `instances` is these minus `hidden`. */
  unpathed: ScatterInstance[];
  /** 1 where the prop of `unpathed` at that index is on a path. */
  hidden: Uint8Array;
  /** The stacking field the area was last placed with, so re-placing it never rebuilds one. */
  hold: FieldHold;
  /** Holds the strips, in row order. */
  container: Container;
  /** Strip index -> strip. */
  strips: Map<number, Strip>;
  /** The sprite of each instance, in the same order. */
  sprites: Sprite[];
  /** Bounds of the area's mask in squares (null when empty), worked out once per area object. */
  maskBox?: { area: ScatterArea; box: { x0: number; y0: number; x1: number; y1: number } | null };
  /** Drawn elsewhere than it lies, see `shift`. */
  shifted?: boolean;
  /** Walls or paths changed while it was: it has to be placed again. */
  stale?: boolean;
  /** Size of the props' bounding box, in squares. */
  extentW: number;
  extentH: number;
};

/** Whether two instances of the same spot look the same. */
function sameLook(a: ScatterInstance, b: ScatterInstance): boolean {
  return a.asset === b.asset && a.pos.x === b.pos.x && a.pos.y === b.pos.y && a.rotation === b.rotation && a.scale === b.scale && a.flipX === b.flipX;
}

/** What placement reads besides the area itself: library revision, map size, first corner and wall segments. */
function wallSignature(doc: MapDoc): string {
  const origin = originOf(doc);
  const parts: number[] = [doc.width, doc.height, origin.x, origin.y];
  for (const w of doc.walls) {
    parts.push(w.points.length);
    for (const p of w.points) parts.push(p.x, p.y);
  }
  return parts.join(',');
}

/**
 * The props of every scatter area, as sprites in grid units. One child container per area,
 * in `doc.scatter` order (later areas on top). Placement is only redone for an area whose
 * object changed, or for every area when the walls or the asset library changed. A path change
 * only re-checks, in the areas it reaches, the props near the changed path.
 *
 * Zoomed out, thousands of small sprites cost the GPU far more than their pixels do, so an
 * area whose whole picture fits in the screen's pixel count is drawn once into textures, one per
 * strip of rows (see `cacheFor`), and a strip is redrawn only when its props change. Re-placing
 * an area touches only the sprites whose prop appeared, changed or went.
 */
export class ScatterLayer extends Container {
  private placed = new Map<string, Placed>();
  private walls = '';
  private placedRevision = -1;
  private pending = new Set<Promise<unknown>>();
  /** The instance each sprite shows now, for dressing it again once its texture loads. */
  private shown = new WeakMap<Sprite, ScatterInstance>();
  /** The shadow sprite of each prop sprite that casts one. */
  private shadowOf = new WeakMap<Sprite, Sprite>();
  private lastZoom = 0;
  /** Counts library changes; placement skips assets the library lacks, so a change means "place again". */
  private libRevision = 0;
  private unsubLib: () => void;
  /** The paths placement last saw; a path object that was added, replaced or removed is a change. */
  private paths: MapPath[] = [];
  private placeCount = 0;
  private fullCount = 0;

  constructor(private lib: AssetLibrary, private textures: TextureCache) {
    super({ isRenderGroup: true });
    // Never hit-tested: thousands of props would make every pointer move walk them.
    this.eventMode = 'none';
    this.interactiveChildren = false;
    this.unsubLib = lib.onChange(() => this.libRevision++);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.unsubLib();
    super.destroy(options);
  }

  /** Draws `areas` (by default all the map's; a layer passes its own). Props still hide under every path on the map. */
  sync(doc: MapDoc, areas: ScatterArea[] = doc.scatter ?? []): void {
    const sig = wallSignature(doc);
    const libChanged = this.libRevision !== this.placedRevision;
    const wallsChanged = sig !== this.walls || libChanged;
    this.walls = sig;
    this.placedRevision = this.libRevision;
    const changed = this.changedPaths(doc);
    const near = changed.length ? changed.map((p) => pathBounds(p)) : [];
    const order: Container[] = [];
    for (const area of areas) {
      let p = this.placed.get(area.id);
      if (!p) {
        p = { area, instances: [], unpathed: [], hidden: new Uint8Array(0), hold: {}, container: new Container({ sortableChildren: true }), strips: new Map(), sprites: [], extentW: 0, extentH: 0 };
        this.placed.set(area.id, p);
        this.place(doc, p, true);
      } else if (p.shifted && p.area === area && !libChanged) {
        p.stale ||= wallsChanged || near.length > 0;
      } else if (wallsChanged || p.area !== area || p.stale) {
        p.area = area;
        p.stale = false;
        // A library change may change a prop's texture or size: dress every sprite again.
        this.place(doc, p, libChanged);
      } else if (near.length && this.touches(p, doc, area, near)) {
        this.rehide(doc, p, near);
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

  /**
   * Draws what is placed of these areas moved by `by` squares, or back where they lie. Until then they aren't placed
   * anew, whatever changes around them: what is dragged along would clear their trees in the wrong place.
   */
  shift(ids: ReadonlySet<string>, by: Vec2 | null): void {
    for (const id of ids) {
      const p = this.placed.get(id);
      if (!p) continue;
      p.shifted = !!by;
      p.container.position.set(by?.x ?? 0, by?.y ?? 0);
    }
  }

  /** Paths added, replaced or removed since the last sync (by object identity). */
  private changedPaths(doc: MapDoc): MapPath[] {
    const now = doc.paths ?? [];
    const before = new Set(this.paths);
    const after = new Set(now);
    const out = [...this.paths.filter((p) => !after.has(p)), ...now.filter((p) => !before.has(p))];
    this.paths = [...now];
    return out;
  }

  /** Whether the area's mask comes within a square of any of the boxes. */
  private touches(p: Placed, doc: MapDoc, area: ScatterArea, boxes: { x0: number; y0: number; x1: number; y1: number }[]): boolean {
    if (p.maskBox?.area !== area) {
      const r = maskBounds(doc, area.mask);
      const N = CELLS_PER_SQUARE;
      p.maskBox = { area, box: r && { x0: r.x / N, y0: r.y / N, x1: (r.x + r.w) / N, y1: (r.y + r.h) / N } };
    }
    const m = p.maskBox.box;
    if (!m) return false;
    return boxes.some((b) => b.x0 - 1 <= m.x1 && b.x1 + 1 >= m.x0 && b.y0 - 1 <= m.y1 && b.y1 + 1 >= m.y0);
  }

  /** How many times an area has been placed, or had its props near a changed path re-checked (for tests). */
  placements(): number {
    return this.placeCount;
  }

  /** How many times an area has been placed from scratch (for tests). */
  fullPlacements(): number {
    return this.fullCount;
  }

  /** The props last placed for an area (empty for an unknown area). */
  instancesOf(areaId: string): ScatterInstance[] {
    return this.placed.get(areaId)?.instances ?? [];
  }

  /**
   * Called every frame with the view's zoom and the screen's size in pixels (and the renderer's resolution and max texture size). Once the zoom has
   * held still for a frame, caches (strip by strip) each area whose picture at this zoom has no more pixels than
   * the screen and whose cache texture fits the GPU, and draws the others sprite by sprite. Zoom and size are in page
   * pixels; the caches have `resolution` times as many, like the screen. Never called for export.
   */
  cacheFor(pxPerSquare: number, screenPixels: number, resolution = 1, maxTextureSize?: number): void {
    const zoom = pxPerSquare;
    if (zoom !== this.lastZoom) {
      // Mid-zoom: keep whatever is cached (scaled) until the zoom settles.
      this.lastZoom = zoom;
      return;
    }
    const detail = zoom * resolution;
    for (const p of this.placed.values()) {
      const want = p.sprites.length > 0 && shouldCache({ width: p.extentW, height: p.extentH, zoom, resolution, screenPixels, maxTextureSize });
      for (const st of p.strips.values()) {
        if (want && st.cachedAt !== detail && !this.pending.size) {
          st.container.cacheAsTexture({ resolution: detail, antialias: false });
          st.cachedAt = detail;
        } else if (!want && st.cachedAt) this.uncache(st);
      }
    }
  }

  /** The graphics card lost what was drawn: every cached strip is drawn again. */
  forgetDrawn(): void {
    for (const p of this.placed.values()) for (const st of p.strips.values()) if (st.cachedAt) st.container.updateCacheTexture();
  }

  /** Resolves once every texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  /** Places the area again from scratch (see `show` for which sprites are touched). */
  private place(doc: MapDoc, p: Placed, redressAll: boolean): void {
    this.placeCount++;
    this.fullCount++;
    p.unpathed = placeAreaUnpathed(doc, p.area, this.lib, p.hold);
    p.hidden = new Uint8Array(p.unpathed.length);
    const paths = doc.paths?.length ? pathIndexFor(doc) : null;
    if (paths) p.unpathed.forEach((inst, k) => (p.hidden[k] = paths.onPath(inst.pos) ? 1 : 0));
    this.show(p, p.unpathed.filter((_, k) => !p.hidden[k]), redressAll);
  }

  /**
   * Paths changed within `boxes` (their old and new bounds): re-check only the props there.
   * A prop outside every box was on a changed path before only if inside its old bounds, and is
   * on it now only if inside its new bounds, so the others keep their state.
   */
  private rehide(doc: MapDoc, p: Placed, boxes: PathBounds[]): void {
    this.placeCount++;
    const paths = doc.paths?.length ? pathIndexFor(doc) : null;
    let changed = false;
    p.unpathed.forEach((inst, k) => {
      const { x, y } = inst.pos;
      if (!boxes.some((b) => x >= b.x0 - 1 && x <= b.x1 + 1 && y >= b.y0 - 1 && y <= b.y1 + 1)) return;
      const h = paths?.onPath(inst.pos) ? 1 : 0;
      if (h !== p.hidden[k]) {
        p.hidden[k] = h;
        changed = true;
      }
    });
    if (changed) this.show(p, p.unpathed.filter((_, k) => !p.hidden[k]), false);
  }

  /** Shows `now` (sorted by key); only sprites whose prop appeared, changed or went are touched (all are dressed with `redressAll`). */
  private show(p: Placed, now: ScatterInstance[], redressAll: boolean): void {
    const was = p.instances;
    const old = p.sprites;
    const next: Sprite[] = new Array(now.length);
    const dirty = new Set<Strip>();
    const drop = (s: Sprite) => {
      dirty.add(p.strips.get(stripOf(s.zIndex))!);
      this.shadowOf.get(s)?.destroy();
      s.destroy();
    };
    // Both lists are sorted by key: walk them together.
    let a = 0;
    for (let b = 0; b < now.length; b++) {
      const inst = now[b];
      while (a < was.length && was[a].key < inst.key) drop(old[a++]);
      let s: Sprite;
      if (a < was.length && was[a].key === inst.key) {
        s = old[a];
        const same = !redressAll && sameLook(was[a], inst);
        a++;
        if (same) {
          next[b] = s;
          continue;
        }
      } else {
        s = new Sprite();
        s.anchor.set(0.5);
        s.zIndex = drawZ(inst.key);
        this.stripFor(p, s.zIndex).container.addChild(s);
      }
      next[b] = s;
      dirty.add(p.strips.get(stripOf(s.zIndex))!);
      this.dress(s, inst, p);
    }
    while (a < was.length) drop(old[a++]);
    p.instances = now;
    p.sprites = next;
    for (const st of dirty) {
      // Only its (then empty) shadow container left.
      if (st.container.children.length === 1) {
        this.uncache(st);
        st.container.destroy();
        for (const [k, v] of p.strips) if (v === st) p.strips.delete(k);
      } else if (st.cachedAt) st.container.updateCacheTexture();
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
  }

  /** The strip a sprite with this draw order goes in, made (uncached) if new. */
  private stripFor(p: Placed, zIndex: number): Strip {
    const k = stripOf(zIndex);
    let st = p.strips.get(k);
    if (!st) {
      st = { container: new Container({ sortableChildren: true }), shadows: new Container(), cachedAt: 0 };
      st.container.zIndex = k;
      // Below every prop, whose draw orders (drawZ) can be negative.
      st.shadows.zIndex = -Infinity;
      st.container.addChild(st.shadows);
      p.strips.set(k, st);
      p.container.addChild(st.container);
    }
    return st;
  }

  private uncache(st: Strip): void {
    if (!st.cachedAt) return;
    st.container.cacheAsTexture(false);
    st.cachedAt = 0;
  }

  private dress(s: Sprite, inst: ScatterInstance, area: Placed): void {
    this.shown.set(s, inst);
    const version = versionInArea(area.area, inst.asset, inst.key);
    const prop = dressSprite(s, inst, this.lib, this.textures, version);
    const shadow = this.dressShadow(s, inst, area, version);
    if (!prop && !shadow) return;
    const p = Promise.all([prop, shadow]).then(() => {
      const now = this.shown.get(s);
      if (!now || s.destroyed) return;
      this.dress(s, now, area);
      const st = area.strips.get(stripOf(s.zIndex));
      if (st?.cachedAt) st.container.updateCacheTexture();
    });
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  /** Dress the shadow of prop sprite `s`, if its prop casts one; returns a load to wait for, as `dressSprite` does. */
  private dressShadow(s: Sprite, inst: ScatterInstance, area: Placed, version: number): Promise<unknown> | null {
    let sh = this.shadowOf.get(s);
    if (!this.lib.get(inst.asset) || this.textures.peekShadow(inst.asset, version) === null) {
      sh?.destroy();
      this.shadowOf.delete(s);
      return null;
    }
    if (!sh) {
      sh = new Sprite();
      sh.anchor.set(0.5);
      this.shadowOf.set(s, sh);
      this.stripFor(area, s.zIndex).shadows.addChild(sh);
    }
    return dressShadow(sh, inst, objectFootprint(inst, this.lib), this.textures, version, s.visible);
  }
}
