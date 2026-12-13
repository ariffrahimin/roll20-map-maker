import { Application, Container, Graphics, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { GroundRect } from '../model/mapDoc';
import { CELLS_PER_SQUARE, maskBounds } from '../model/scatterMask';
import type { MapDoc, ScatterArea, Vec2, WallKind } from '../model/types';
import { GridOverlay } from './gridOverlay';
import { GroundLayer } from './groundLayer';
import { LightLayer } from './lightLayer';
import { ObjectLayer, objectFootprint } from './objectLayer';
import { ScatterLayer } from './scatterLayer';
import { WallLayer } from './wallLayer';
import { TextureCache } from './textures';
import { Viewport } from './viewport';

/** Draws a map on screen. Everything inside `world` is in grid units; the viewport maps it to pixels. */
export class MapRenderer {
  readonly viewport = new Viewport();
  readonly textures: TextureCache;
  private world = new Container();
  private ground!: GroundLayer;
  private grid = new GridOverlay();
  /** Scatter area props, below hand-placed objects. Public so tools can read placed instances. */
  readonly scatter: ScatterLayer;
  private objects: ObjectLayer;
  private lights = new LightLayer();
  private walls = new WallLayer();
  private selection = new Graphics();
  private previewRect = new Graphics();
  private previewCircle = new Graphics();
  /** Zoom the selection was last stroked at; area outlines are stroked in screen pixels. */
  private selectionZoom = 0;
  private selectedIds: string[] = [];
  private preview: { points: Vec2[]; kind: WallKind } | null = null;
  private doc!: MapDoc;

  private constructor(private app: Application, doc: MapDoc, private lib: AssetLibrary) {
    this.textures = new TextureCache(lib);
    this.scatter = new ScatterLayer(lib, this.textures);
    this.objects = new ObjectLayer(lib, this.textures);
    app.stage.addChild(this.world);
    this.world.addChild(this.scatter, this.objects, this.lights, this.walls, this.selection, this.grid, this.previewRect, this.previewCircle);
    this.setDoc(doc);
    app.ticker.add(() => this.tick());
  }

  static async create(host: HTMLElement, doc: MapDoc, lib: AssetLibrary): Promise<MapRenderer> {
    const app = new Application();
    await app.init({ resizeTo: host, background: '#26262b', antialias: true, preference: 'webgl', preserveDrawingBuffer: true });
    host.appendChild(app.canvas);
    const r = new MapRenderer(app, doc, lib);
    r.viewport.fit(doc, app.screen.width, app.screen.height);
    return r;
  }

  /** The GPU renderer, for offscreen export rendering. */
  get pixi(): Renderer {
    return this.app.renderer;
  }

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  get screenSize(): { width: number; height: number } {
    return { width: this.app.screen.width, height: this.app.screen.height };
  }

  setDoc(doc: MapDoc): void {
    this.doc = doc;
    if (this.ground) {
      this.world.removeChild(this.ground);
      this.ground.destroy();
    }
    this.ground = new GroundLayer(doc, this.lib, this.textures);
    this.world.addChildAt(this.ground, 0);
    this.grid.draw(doc);
    this.refresh();
  }

  /** The ground weights changed. The whole mask is re-uploaded once per frame; borders are re-checked inside `rect` (everywhere without it). */
  markGroundDirty(rect?: GroundRect): void {
    this.ground.markDirty(rect);
  }

  /** Re-read the map after any change other than ground painting. */
  refresh(): void {
    this.ground.syncSlots();
    this.scatter.sync(this.doc);
    this.objects.sync(this.doc);
    this.lights.sync(this.doc);
    this.walls.draw(this.doc, this.preview, { editor: true });
    this.drawSelection();
  }

  /** Resolves when every texture the map needs has loaded. */
  async settled(): Promise<void> {
    await Promise.all([this.scatter.settled(), this.objects.settled(), this.ground.settled()]);
  }

  setSelection(ids: string[]): void {
    this.selectedIds = ids;
    this.drawSelection();
  }

  /** Show an in-progress wall (or null to clear it). */
  setPreviewWall(points: Vec2[] | null, kind: WallKind): void {
    this.preview = points ? { points, kind } : null;
    this.walls.draw(this.doc, this.preview, { editor: true });
  }

  /** Show the outline of a rectangle being painted (grid squares), or null to clear it. */
  setPreviewRect(r: { x: number; y: number; w: number; h: number } | null): void {
    this.previewRect.clear();
    // Tinted fill plus a solid edge, drawn above the grid so it shows on any texture.
    if (r) this.previewRect.rect(r.x, r.y, r.w, r.h).fill({ color: 0x4da3ff, alpha: 0.25 }).stroke({ width: 0.08, color: 0x4da3ff, alignment: 1 });
  }

  /** Show the brush circle (grid squares), or null to clear it. */
  setPreviewCircle(c: { x: number; y: number; r: number } | null): void {
    this.previewCircle.clear();
    if (c) this.previewCircle.circle(c.x, c.y, c.r).stroke({ width: 1, color: 0x4da3ff, pixelLine: true });
  }

  setLightsVisible(v: boolean): void {
    this.lights.visible = v;
  }

  private drawSelection(): void {
    this.selection.clear();
    this.selectionZoom = this.viewport.pxPerSquare;
    for (const id of this.selectedIds) {
      const area = this.doc.scatter?.find((x) => x.id === id);
      if (area) {
        const runs = outlineRuns(this.doc, area);
        for (let i = 0; i < runs.length; i += 4) this.selection.moveTo(runs[i], runs[i + 1]).lineTo(runs[i + 2], runs[i + 3]);
        // 2 screen pixels wide at the current zoom; tick() re-strokes it when the zoom changes.
        if (runs.length) this.selection.stroke({ width: 2 / this.selectionZoom, color: 0x4da3ff, cap: 'square' });
        continue;
      }
      const o = this.doc.objects.find((x) => x.id === id);
      if (o) {
        const { w, h } = objectFootprint(o, this.lib);
        const a = (o.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
        const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => ({
          x: o.pos.x + x * cos - y * sin, y: o.pos.y + x * sin + y * cos,
        }));
        this.selection.poly(pts.flatMap((p) => [p.x, p.y])).stroke({ width: 2, color: 0x4da3ff, pixelLine: true });
        continue;
      }
      const l = this.doc.lights.find((x) => x.id === id);
      if (l) this.selection.circle(l.pos.x, l.pos.y, 0.3).stroke({ width: 2, color: 0x4da3ff, pixelLine: true });
      const w = this.doc.walls.find((x) => x.id === id);
      if (w) this.selection.poly(w.points.flatMap((p) => [p.x, p.y]), false).stroke({ width: 0.2, color: 0x4da3ff, alpha: 0.6 });
    }
  }

  setGridVisible(v: boolean): void {
    this.grid.visible = v;
  }

  get gridVisible(): boolean {
    return this.grid.visible;
  }

  destroy(): void {
    this.app.destroy(true, { children: true });
  }

  private maxTextureSize(): number | undefined {
    const gl = (this.app.renderer as { gl?: WebGL2RenderingContext }).gl;
    return gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : undefined;
  }

  private tick(): void {
    this.world.position.set(this.viewport.offset.x, this.viewport.offset.y);
    this.world.scale.set(this.viewport.pxPerSquare);
    this.scatter.cacheFor(this.viewport.pxPerSquare, this.app.screen.width * this.app.screen.height, this.app.renderer.resolution, this.maxTextureSize());
    if (this.selectionZoom !== this.viewport.pxPerSquare && this.selectedIds.some((id) => this.doc.scatter?.some((a) => a.id === id))) {
      this.drawSelection();
    }
    this.ground.flush();
  }
}

const outlines = new WeakMap<ScatterArea, Float32Array>();

/**
 * The boundary of an area's mask as cell-edge runs merged along rows and columns:
 * x0, y0, x1, y1 per run, in squares. Cached per area object.
 */
export function outlineRuns(doc: Pick<MapDoc, 'width' | 'height'>, area: ScatterArea): Float32Array {
  const hit = outlines.get(area);
  if (hit) return hit;
  const out: number[] = [];
  const b = maskBounds(doc, area.mask);
  if (b) {
    const cols = doc.width * CELLS_PER_SQUARE;
    const m = area.mask;
    // Inside the bounds, plus one cell around them, which is always empty (or off the map).
    const at = (x: number, y: number) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h && m[y * cols + x] === 1;
    const S = 1 / CELLS_PER_SQUARE;
    // Horizontal edges between row y-1 and row y.
    for (let y = b.y; y <= b.y + b.h; y++) {
      let start = -1;
      for (let x = b.x; x <= b.x + b.w; x++) {
        const edge = x < b.x + b.w && at(x, y - 1) !== at(x, y);
        if (edge && start < 0) start = x;
        if (!edge && start >= 0) {
          out.push(start * S, y * S, x * S, y * S);
          start = -1;
        }
      }
    }
    // Vertical edges between column x-1 and column x.
    for (let x = b.x; x <= b.x + b.w; x++) {
      let start = -1;
      for (let y = b.y; y <= b.y + b.h; y++) {
        const edge = y < b.y + b.h && at(x - 1, y) !== at(x, y);
        if (edge && start < 0) start = y;
        if (!edge && start >= 0) {
          out.push(x * S, start * S, x * S, y * S);
          start = -1;
        }
      }
    }
  }
  const runs = Float32Array.from(out);
  outlines.set(area, runs);
  return runs;
}
