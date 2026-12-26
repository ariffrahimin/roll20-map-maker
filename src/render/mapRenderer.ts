import { Application, Container, Graphics, Sprite, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { GroundRect } from '../model/mapDoc';
import { CELLS_PER_SQUARE } from '../model/scatterMask';
import { openingById } from '../model/openings';
import type { Placement } from '../model/placement';
import type { RoomOutline } from '../model/roomClip';
import { smoothPath } from '../model/pathGeometry';
import type { MapDoc, MapPath, ScatterArea, Vec2, WallKind } from '../model/types';
import type { ScatterInstance } from '../model/scatterPlace';
import { versionOf } from '../model/variants';
import type { ObjectLook, PreviewLook } from '../editor/tools/tool';
import { GridOverlay } from './gridOverlay';
import { LayerStack } from './layerStack';
import { dressSprite, objectFootprint } from './objectLayer';
import { PreviewLabel } from './previewLabel';
import { TextureCache } from './textures';
import type { WallLayer } from './wallLayer';
import { Viewport } from './viewport';

/** Draws a map on screen. Everything inside `world` is in grid units; the viewport maps it to pixels. */
export class MapRenderer {
  readonly viewport = new Viewport();
  readonly textures: TextureCache;
  private world = new Container();
  /** The map's layers, bottom to top. */
  private stack: LayerStack;
  private grid = new GridOverlay();
  /** Scatter area props, for tools that need the placed instances. */
  readonly scatter: { instancesOf(areaId: string): ScatterInstance[] };
  private selection = new Graphics();
  private previewObject = new Container({ alpha: 0.5 });
  private previewObjectShape: ObjectLook[] | null = null;
  private previewRect = new Graphics();
  private previewCircle = new Graphics();
  private previewCells = new Graphics();
  private previewCopy = new Graphics();
  private previewLabel: PreviewLabel;
  private copyOutline: RoomOutline | null = null;
  /** How the marks of what is selected are turned, to move with the copy's outline; null while they stay where they are. */
  private marks: Placement | null = null;
  /** Zoom the copy's outline was last drawn at; its lines are sized in screen pixels. */
  private copyZoom = 0;
  private handles = new Graphics();
  private handlePoints: Vec2[] | null = null;
  /** Zoom the handles were last drawn at; they are sized in screen pixels. */
  private handlesZoom = 0;
  private previewPath: MapPath | null = null;
  /** Zoom the selection was last stroked at; area outlines are stroked in screen pixels. */
  private selectionZoom = 0;
  private selectedIds: string[] = [];
  private preview: { points: Vec2[]; kind: WallKind } | null = null;
  private doc!: MapDoc;
  /** The theme's accent: selection outlines, handles and previews. */
  private accent = 0x9c2e1b; // replaced by the theme (setThemeColors) before anything is drawn
  private previewRectShape: { x: number; y: number; w: number; h: number } | null = null;
  private previewRectLook: PreviewLook = 'paint';
  private previewCircleShape: { x: number; y: number; r: number } | null = null;

  private constructor(private app: Application, doc: MapDoc, private lib: AssetLibrary) {
    this.textures = new TextureCache(lib);
    // Styled walls draw in flat colours until their textures arrive, then again with them.
    this.stack = new LayerStack(lib, this.textures, { editor: true, onWallsLoaded: () => this.stack.drawWalls(this.doc, this.preview) });
    this.scatter = { instancesOf: (id) => this.stack.instancesOf(id) };
    this.previewLabel = new PreviewLabel(app.canvas.parentElement!);
    app.stage.addChild(this.world);
    this.world.addChild(this.stack, this.previewObject, this.selection, this.grid, this.previewRect, this.previewCells, this.previewCopy, this.previewCircle, this.handles);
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

  /** Colours that follow the window's theme: the accent for selections and previews, and the backdrop around the map. */
  setThemeColors(c: { accent: number; backdrop: number }): void {
    this.accent = c.accent;
    this.app.renderer.background.color = c.backdrop;
    this.drawSelection();
    this.drawHandles();
    this.setPreviewRect(this.previewRectShape, this.previewRectLook);
    this.setPreviewCircle(this.previewCircleShape);
    this.drawCopy();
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
    this.previewPath = null;
    this.setPathHandles(null);
    this.refresh();
  }

  /**
   * A paint layer's weights changed (no `layerId`: every paint layer). Its mask is re-uploaded once per
   * frame; borders are re-checked inside `rect` (everywhere without it).
   */
  markGroundDirty(rect?: GroundRect, layerId?: string): void {
    this.stack.markGroundDirty(layerId, rect);
  }

  /** The wall drawing (the map has one walls layer). */
  get walls(): WallLayer {
    return this.stack.walls;
  }

  /** Re-read the map after any change other than ground painting. */
  refresh(): void {
    this.stack.sync(this.doc, { path: this.previewPath, wall: this.preview });
    this.grid.draw(this.doc);
    this.drawSelection();
  }

  /** Resolves when every texture the map needs has loaded. */
  async settled(): Promise<void> {
    await this.stack.settled();
  }

  setSelection(ids: string[]): void {
    this.selectedIds = ids;
    this.drawSelection();
  }

  /** Show an in-progress wall (or null to clear it). */
  setPreviewWall(points: Vec2[] | null, kind: WallKind): void {
    this.preview = points ? { points, kind } : null;
    this.stack.drawWalls(this.doc, this.preview);
  }

  /** Show objects about to be placed, half see-through above the map's own, or null to clear them. */
  setPreviewObject(o: ObjectLook[] | null): void {
    const g = this.previewObject, looks = o ?? [];
    this.previewObjectShape = o;
    while (g.children.length > looks.length) g.children[g.children.length - 1].destroy();
    looks.forEach((look, i) => {
      const s = (g.children[i] as Sprite | undefined) ?? g.addChild(new Sprite({ anchor: 0.5 }));
      // A picture not loaded yet shows once it is, if this is still what to show.
      void dressSprite(s, look, this.lib, this.textures, versionOf(look.asset, look.id))?.then(() => { if (this.previewObjectShape === o) this.setPreviewObject(o); });
    });
  }

  /** Show an unfinished path, drawn exactly as a real one on top of the others (or null to clear it). */
  setPreviewPath(p: MapPath | null): void {
    this.previewPath = p;
    this.stack.syncPaths(this.doc, p);
  }

  /** Show round handles at these points (grid squares), or null to clear them. */
  setPathHandles(points: Vec2[] | null): void {
    this.handlePoints = points;
    this.drawHandles();
  }

  private drawHandles(): void {
    this.handles.clear();
    this.handlesZoom = this.viewport.pxPerSquare;
    if (!this.handlePoints) return;
    // 6 screen px in radius: a white disc with a 2 px blue ring at its edge.
    const px = 1 / this.handlesZoom;
    for (const p of this.handlePoints) this.handles.circle(p.x, p.y, 5 * px).fill(0xffffff).stroke({ width: 2 * px, color: this.accent });
  }

  /** Show the outline of a rectangle being painted or selecting (grid squares), or null to clear it. */
  setPreviewRect(r: { x: number; y: number; w: number; h: number } | null, look: PreviewLook = 'paint'): void {
    this.previewRect.clear();
    this.previewRectShape = r;
    this.previewRectLook = look;
    if (!r) return;
    if (look === 'select') {
      // Lighter than painting: what is being picked must stay readable underneath.
      // A white line around the coloured one shows it on dark ground as well as light. In screen pixels.
      const px = 1 / this.viewport.pxPerSquare;
      this.previewRect.rect(r.x, r.y, r.w, r.h).fill({ color: this.accent, alpha: 0.12 })
        .stroke({ width: 4 * px, color: 0xffffff, alpha: 0.7 })
        .rect(r.x, r.y, r.w, r.h).stroke({ width: 2 * px, color: this.accent });
      return;
    }
    // Tinted fill plus a solid edge, drawn above the grid so it shows on any texture.
    this.previewRect.rect(r.x, r.y, r.w, r.h).fill({ color: this.accent, alpha: 0.4 }).stroke({ width: 0.08, color: this.accent, alignment: 1 });
  }

  /** Show the brush circle (grid squares), or null to clear it. */
  setPreviewCircle(c: { x: number; y: number; r: number } | null): void {
    this.previewCircle.clear();
    this.previewCircleShape = c;
    if (c) this.previewCircle.circle(c.x, c.y, c.r).stroke({ width: 1, color: this.accent, pixelLine: true });
  }

  /** Show the outline of a mask's cells, or null to clear it. */
  setPreviewCells(mask: Uint8Array | null): void {
    this.previewCells.clear();
    if (!mask) return;
    const runs = outlineRuns(this.doc, { mask });
    for (let i = 0; i < runs.length; i += 4) this.previewCells.moveTo(runs[i], runs[i + 1]).lineTo(runs[i + 2], runs[i + 3]);
    if (runs.length) this.previewCells.stroke({ width: 2 / this.viewport.pxPerSquare, color: this.accent, cap: 'square' });
  }

  /** Show where rooms would go, at the place they come from, or null to clear it. With `marks`, the marks of the selection are turned as it says and move with it. */
  setPreviewCopy(o: RoomOutline | null, marks: Placement | null = null): void {
    this.copyOutline = o;
    this.previewCopy.position.set(0, 0);
    this.selection.position.set(marks?.d.x ?? 0, marks?.d.y ?? 0);
    this.selection.scale.x = marks?.mirror ? -1 : 1;
    this.selection.rotation = ((marks?.quarters ?? 0) * Math.PI) / 2;
    this.drawCopy();
    const redraw = !marks !== !this.marks;
    this.marks = marks;
    if (redraw) this.drawSelection();
  }

  /** Move that outline by `d` squares. It isn't drawn again, so it keeps up with the pointer. */
  movePreviewCopy(d: Vec2): void {
    this.previewCopy.position.set(d.x, d.y);
    if (this.marks) this.selection.position.set(this.marks.d.x + d.x, this.marks.d.y + d.y);
  }

  private drawCopy(): void {
    const g = this.previewCopy, o = this.copyOutline;
    g.clear();
    this.copyZoom = this.viewport.pxPerSquare;
    if (!o) return;
    const px = 1 / this.copyZoom;
    for (const b of o.boxes) g.rect(b.x, b.y, b.w, b.h);
    g.fill({ color: this.accent, alpha: 0.25 });
    if (!o.lines.length) return;
    // A white line around the coloured one shows the walls on dark ground as well as light.
    for (const [width, color] of [[6, 0xffffff], [3, this.accent]]) {
      for (const [x0, y0, x1, y1] of o.lines) g.moveTo(x0, y0).lineTo(x1, y1);
      g.stroke({ width: width * px, color, cap: 'square' });
    }
  }

  /** Show a small box of text beside a grid point, or null to clear it. */
  setPreviewLabel(l: { text: string; at: Vec2 } | null): void {
    this.previewLabel.set(l);
    this.previewLabel.place(this.viewport, this.screenSize);
  }

  setLightsVisible(v: boolean): void {
    this.stack.lights.visible = v;
  }

  private drawSelection(): void {
    this.selection.clear();
    this.selectionZoom = this.viewport.pxPerSquare;
    for (const id of this.selectedIds) {
      const path = this.doc.paths?.find((x) => x.id === id);
      if (path) {
        const line = smoothPath(path.points);
        line.forEach((p, i) => (i ? this.selection.lineTo(p.x, p.y) : this.selection.moveTo(p.x, p.y)));
        // 2 screen pixels wide at the current zoom; tick() re-strokes it when the zoom changes.
        this.selection.stroke({ width: 2 / this.selectionZoom, color: this.accent, cap: 'round', join: 'round' });
        continue;
      }
      const area = this.doc.scatter?.find((x) => x.id === id);
      if (area) {
        // Scatter areas stay where they are.
        if (this.marks) continue;
        const runs = outlineRuns(this.doc, area);
        for (let i = 0; i < runs.length; i += 4) this.selection.moveTo(runs[i], runs[i + 1]).lineTo(runs[i + 2], runs[i + 3]);
        // 2 screen pixels wide at the current zoom; tick() re-strokes it when the zoom changes.
        if (runs.length) this.selection.stroke({ width: 2 / this.selectionZoom, color: this.accent, cap: 'square' });
        continue;
      }
      const o = this.doc.objects.find((x) => x.id === id);
      if (o) {
        const { w, h } = objectFootprint(o, this.lib);
        const a = (o.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
        const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => ({
          x: o.pos.x + x * cos - y * sin, y: o.pos.y + x * sin + y * cos,
        }));
        this.selection.poly(pts.flatMap((p) => [p.x, p.y])).stroke({ width: 2, color: this.accent, pixelLine: true });
        continue;
      }
      const l = this.doc.lights.find((x) => x.id === id);
      if (l) this.selection.circle(l.pos.x, l.pos.y, 0.3).stroke({ width: 2, color: this.accent, pixelLine: true });
      const w = this.doc.walls.find((x) => x.id === id);
      if (w) this.selection.poly(w.points.flatMap((p) => [p.x, p.y]), false).stroke({ width: 0.2, color: this.accent, alpha: 0.6 });
      const door = openingById(this.doc, id);
      if (door) this.selection.moveTo(door.a.x, door.a.y).lineTo(door.b.x, door.b.y).stroke({ width: 0.2, color: this.accent, alpha: 0.6 });
    }
  }

  setGridVisible(v: boolean): void {
    this.grid.visible = v;
  }

  get gridVisible(): boolean {
    return this.grid.visible;
  }

  destroy(): void {
    this.previewLabel.remove();
    this.app.destroy(true, { children: true });
  }

  private maxTextureSize(): number | undefined {
    const gl = (this.app.renderer as { gl?: WebGL2RenderingContext }).gl;
    return gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : undefined;
  }

  private tick(): void {
    this.world.position.set(this.viewport.offset.x, this.viewport.offset.y);
    this.world.scale.set(this.viewport.pxPerSquare);
    const maxTextureSize = this.maxTextureSize();
    this.stack.cacheFor(this.viewport.pxPerSquare, this.app.screen.width * this.app.screen.height, this.app.renderer.resolution, maxTextureSize);
    if (this.selectionZoom !== this.viewport.pxPerSquare && this.selectedIds.some((id) => this.doc.scatter?.some((a) => a.id === id) || this.doc.paths?.some((p) => p.id === id))) {
      this.drawSelection();
    }
    if (this.handlePoints && this.handlesZoom !== this.viewport.pxPerSquare) this.drawHandles();
    if (this.copyOutline && this.copyZoom !== this.viewport.pxPerSquare) this.drawCopy();
    this.previewLabel.place(this.viewport, this.screenSize);
    this.stack.flush();
    this.stack.prepare(this.app.renderer, {
      scale: this.viewport.pxPerSquare, x: this.viewport.offset.x, y: this.viewport.offset.y,
      width: this.app.screen.width, height: this.app.screen.height, resolution: this.app.renderer.resolution, maxTextureSize,
    });
  }
}

const outlines = new WeakMap<Pick<ScatterArea, 'mask'>, Float32Array>();

/** Four mask cells read as one word: all empty or all set. */
const EMPTY4 = 0;
const FULL4 = 0x01010101;

/**
 * The boundary of an area's mask as cell-edge runs merged along rows and columns:
 * x0, y0, x1, y1 per run, in squares. Cached per area object. Painting re-outlines a selected
 * area on every move, so both passes go row by row and skip four uniform cells at a time
 * (a row is a whole number of squares, CELLS_PER_SQUARE cells each, so words never straddle rows).
 */
export function outlineRuns(doc: Pick<MapDoc, 'width' | 'height'>, area: Pick<ScatterArea, 'mask'>): Float32Array {
  const hit = outlines.get(area);
  if (hit) return hit;
  const out: number[] = [];
  const cols = doc.width * CELLS_PER_SQUARE;
  const rows = doc.height * CELLS_PER_SQUARE;
  const m = area.mask;
  const w = m.byteOffset % 4 === 0 ? new Uint32Array(m.buffer, m.byteOffset, m.length >> 2) : new Uint32Array(m.slice().buffer);
  const wc = cols >> 2;
  const S = 1 / CELLS_PER_SQUARE;
  // Horizontal edges between row y-1 and row y (rows outside the map count as empty).
  for (let y = 0; y <= rows; y++) {
    const a = (y - 1) * cols, b = y * cols;
    const hasA = y > 0, hasB = y < rows;
    let start = -1;
    for (let x = 0; x < cols; x += 4) {
      const wa = hasA ? w[(a + x) >> 2] : EMPTY4;
      const wb = hasB ? w[(b + x) >> 2] : EMPTY4;
      if (wa === wb && (wa === EMPTY4 || wa === FULL4)) {
        // No edge in these four cells.
        if (start >= 0) {
          out.push(start * S, y * S, x * S, y * S);
          start = -1;
        }
        continue;
      }
      for (let k = x; k < x + 4; k++) {
        const edge = (hasA && m[a + k] === 1) !== (hasB && m[b + k] === 1);
        if (edge) {
          if (start < 0) start = k;
        } else if (start >= 0) {
          out.push(start * S, y * S, k * S, y * S);
          start = -1;
        }
      }
    }
    if (start >= 0) out.push(start * S, y * S, cols * S, y * S);
  }
  // Vertical edges between column x-1 and column x. Each row lists its edge columns; a run stays
  // open (from row open[x]) while the next rows have an edge at x too.
  const open = new Int32Array(cols + 1);
  let openXs: number[] = [], nextXs: number[] = [];
  const edges: number[] = [];
  for (let y = 0; y <= rows; y++) {
    edges.length = 0;
    if (y < rows) {
      const row = y * cols;
      let left = false;
      for (let i = 0; i < wc; i++) {
        const v = w[(row >> 2) + i];
        // Same as the cell to the left all the way: no edges in these four cells.
        if ((v === EMPTY4 && !left) || (v === FULL4 && left)) continue;
        for (let k = i << 2, k1 = k + 4; k < k1; k++) {
          const here = m[row + k] === 1;
          if (here !== left) edges.push(k);
          left = here;
        }
      }
      if (left) edges.push(cols);
    }
    nextXs.length = 0;
    let i = 0, j = 0;
    while (i < openXs.length || j < edges.length) {
      const ox = i < openXs.length ? openXs[i] : Infinity;
      const ex = j < edges.length ? edges[j] : Infinity;
      if (ox === ex) {
        nextXs.push(ox);
        i++;
        j++;
      } else if (ox < ex) {
        out.push(ox * S, open[ox] * S, ox * S, y * S);
        i++;
      } else {
        open[ex] = y;
        nextXs.push(ex);
        j++;
      }
    }
    [openXs, nextXs] = [nextXs, openXs];
  }
  const runs = Float32Array.from(out);
  outlines.set(area, runs);
  return runs;
}
