import { Application, Container, Graphics, ImageSource, Sprite, Texture, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { GroundRect } from '../model/mapDoc';
import { CELLS_PER_SQUARE } from '../model/scatterMask';
import { isOpeningId, openingId } from '../model/openings';
import type { Placement } from '../model/placement';
import type { RoomOutline } from '../model/roomClip';
import { sameBeneath, type Beneath } from '../model/beneath';
import { smoothPath } from '../model/pathGeometry';
import { roofEaves, roofEdges } from '../model/roofGeometry';
import { ROOF_OVERHANG, roofGroups } from '../model/roofs';
import { carriedArt } from '../project/projectFile';
import { namesOf, noteBox, notesOf } from '../model/texts';
import type { AssetId, MapDoc, MapPath, ScatterArea, Vec2, WallKind } from '../model/types';
import type { ScatterInstance } from '../model/scatterPlace';
import { versionOf } from '../model/variants';
import type { HandPicture, ObjectLook, PreviewLook } from '../editor/tools/tool';
import { Awake } from './awake';
import { BeneathPicture } from './beneathPicture';
import { GridOverlay } from './gridOverlay';
import { GuideLayer } from './guideLayer';
import { LayerStack } from './layerStack';
import { nameBox } from './letters';
import { HOVER_PX, pill, roundIn, strokeMarked } from './marks';
import { dressSprite, objectFootprint } from './objectLayer';
import { PreviewLabel } from './previewLabel';
import { TextureCache } from './textures';
import type { WallLayer } from './wallLayer';
import { Viewport, type MapView } from './viewport';
import { drawWallPreview } from './wallPreview';

/** The most pixels drawn for each one on the page, each way: more would cost much and show little. */
const MAX_RESOLUTION = 2;

/**
 * Draws a map on screen. Everything inside `world` is in grid units; the viewport maps it to pixels.
 *
 * It rests while nothing changes (see `Awake`): whatever changes the picture calls `wake`. A new view, size or screen
 * is noticed here.
 */
export class MapRenderer {
  readonly viewport = new Viewport();
  readonly textures: TextureCache;
  private world = new Container();
  /** The map's layers, bottom to top. */
  private stack: LayerStack;
  /** What shows around and through an open floor, under the layers. */
  private beneath: BeneathPicture;
  private below: Beneath | null = null;
  private grid = new GridOverlay();
  readonly guide = new GuideLayer();
  /** Scatter area props, for tools that need the placed instances. */
  readonly scatter: { instancesOf(areaId: string): ScatterInstance[] };
  private hover = new Graphics();
  private selection = new Graphics();
  private previewObject = new Container({ alpha: 0.5 });
  private previewObjectShape: ObjectLook[] | null = null;
  private previewRect = new Graphics();
  private previewCircle = new Graphics();
  private previewCells = new Graphics();
  private previewCopy = new Graphics();
  /** The picture of a saved room, under its outline. */
  private previewPicture = new Container({ alpha: 0.6 });
  /** Both, so that one move takes both. */
  private inHand = new Container();
  private handPicture: HandPicture | null = null;
  private pictureReady: Promise<void> = Promise.resolve();
  private previewWall = new Graphics();
  private previewLabel: PreviewLabel;
  private previewDot = new Graphics();
  private copyOutline: RoomOutline | null = null;
  /** How the marks of what is selected are turned, to move with the copy's outline; null while they stay where they are. */
  private marks: Placement | null = null;
  private handles = new Graphics();
  private handlePoints: Vec2[] | null = null;
  private previewPath: MapPath | null = null;
  /** Zoom the marks and outlines were last drawn at; they are sized in screen pixels. */
  private marksZoom = 0;
  private selectedIds: string[] = [];
  /** Scatter areas drawn elsewhere than they lie, while they are dragged. */
  private shifted: { ids: ReadonlySet<string>; by: Vec2 } | null = null;
  /** What a click would take. */
  private hoverId: string | null = null;
  private preview: { points: Vec2[]; kind: WallKind; width?: number } | null = null;
  private doc!: MapDoc;
  /** The theme's accent: handles and previews. */
  private accent = 0x9c2e1b; // replaced by the theme (setThemeColors) before anything is drawn
  /** The theme's marks: the line round what is picked, and the edge under it. */
  private mark = 0x9c2e1b;
  private markEdge = 0xffffff;
  private previewRectShape: { x: number; y: number; w: number; h: number } | null = null;
  private previewRectLook: PreviewLook = 'paint';
  /** The edges of the cells outlined, as `outlineRuns` gives them. */
  private previewCellRuns: Float32Array | null = null;
  private previewDotAt: Vec2 | null = null;
  private previewCircleShape: { x: number; y: number; r: number } | null = null;
  private pointerShown = true;
  private awake = new Awake();
  /** The view the last frame showed. */
  private shownView: MapView | null = null;
  /** The size of what holds the canvas, in page pixels. */
  private size: { w: number; h: number };
  private sharp = true;
  private sizes = new ResizeObserver(() => this.fitHolder());
  private onVisible = () => this.wake();
  private onRestored = () => { this.stack.forgetDrawn(); this.beneath.forgetDrawn(); this.wake(); };
  /** How many frames have been drawn (for tests). */
  framesDrawn = 0;

  private constructor(private app: Application, private host: HTMLElement, doc: MapDoc, private lib: AssetLibrary) {
    this.size = { w: host.clientWidth || app.screen.width, h: host.clientHeight || app.screen.height };
    this.textures = new TextureCache(lib, () => this.wake());
    // Styled walls draw in flat colours until their textures arrive, then again with them.
    this.stack = new LayerStack(lib, this.textures, { editor: true, onWallsLoaded: () => { this.stack.drawWalls(this.doc); this.wake(); }, onLetters: () => { this.drawSelection(); this.drawHover(); this.wake(); } });
    this.beneath = new BeneathPicture(lib, this.textures, () => this.wake());
    this.scatter = { instancesOf: (id) => this.stack.instancesOf(id) };
    this.previewLabel = new PreviewLabel(host);
    app.stage.addChild(this.world);
    // The marks go over the grid: walls and whole-square objects lie right on its lines.
    this.world.addChild(this.beneath, this.stack, this.previewObject, this.grid, this.guide, this.hover, this.selection, this.previewWall, this.previewRect, this.previewCells, this.inHand, this.previewCircle, this.previewDot, this.handles);
    this.inHand.addChild(this.previewPicture, this.previewCopy);
    this.setDoc(doc);
    // PixiJS would draw every frame; `frame` draws those that are due.
    app.ticker.remove(app.render, app);
    app.ticker.add(() => this.frame());
    this.sizes.observe(host);
    document.addEventListener('visibilitychange', this.onVisible);
    app.canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  static async create(host: HTMLElement, doc: MapDoc, lib: AssetLibrary): Promise<MapRenderer> {
    const app = new Application();
    // A holder without a size leaves PixiJS its own first one, until `fitHolder` hears of a real one.
    await app.init({
      width: host.clientWidth || undefined, height: host.clientHeight || undefined, resolution: screenResolution(), autoDensity: true,
      background: '#26262b', antialias: true, preference: 'webgl', preserveDrawingBuffer: true,
    });
    host.appendChild(app.canvas);
    const r = new MapRenderer(app, host, doc, lib);
    r.viewport.fit(doc, app.screen.width, app.screen.height);
    return r;
  }

  /** The picture changed: draw it on the next frame, and keep drawing for a moment. */
  wake(): void {
    this.awake.wake(performance.now());
  }

  /** Draw with all the screen's pixels (up to twice as many each way), or one for each on the page. */
  setSharp(on: boolean): void {
    this.sharp = on;
    this.fitHolder();
  }

  /** Pixels to draw for each one on the page, each way. */
  private get resolution(): number {
    return this.sharp ? screenResolution() : 1;
  }

  /** Follows the size of what holds the canvas and the screen's pixels; the middle of the view stays in the middle. */
  private fitHolder(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight, res = this.resolution;
    const { renderer } = this.app, was = this.size, sized = w !== was.w || h !== was.h;
    // Without a size there is nothing to show: a minimised window comes back as it was.
    if (!w || !h || (!sized && res === renderer.resolution)) return;
    // PixiJS keeps the old size on the page when only the number of pixels stays the same: 800 at 2 is 1600 at 1.
    if (sized && res !== renderer.resolution) renderer.resize(w, h + 1, res);
    renderer.resize(w, h, res);
    this.size = { w, h };
    this.viewport.panBy((w - was.w) / 2, (h - was.h) / 2);
    // Now, not on the next frame: a canvas of a new size is empty.
    this.draw();
    this.wake();
  }

  /** Colours that follow the window's theme: the marks of what is picked, the accent for previews, and the backdrop around the map. */
  setThemeColors(c: { accent: number; backdrop: number; mark: number; markEdge: number }): void {
    this.accent = c.accent;
    this.mark = c.mark;
    this.markEdge = c.markEdge;
    this.guide.color(c.accent);
    this.app.renderer.background.color = c.backdrop;
    this.drawMarks();
    this.wake();
  }

  /** Draws again what is sized in screen pixels or has the theme's colours. */
  private drawMarks(): void {
    this.marksZoom = this.viewport.pxPerSquare;
    this.drawSelection();
    this.drawHover();
    this.drawHandles();
    this.drawPreviewRect();
    this.drawPreviewCircle();
    this.drawPreviewCells();
    this.drawPreviewWall();
    this.drawPreviewDot();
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

  /** `beneath`: what shows through it when it is an open floor. */
  setDoc(doc: MapDoc, beneath: Beneath | null = null): void {
    this.wake();
    this.doc = doc;
    this.below = beneath;
    this.beneath.set(doc, beneath);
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
    this.wake();
  }

  /** The wall drawing (the map has one walls layer). */
  get walls(): WallLayer {
    return this.stack.walls;
  }

  /** Shows this floor's walls over the open map as a guide, or none; `anew` when something changed on it. */
  setGuide(next: MapDoc | null, anew = false): void {
    const sizeOf = (id: AssetId) => { const m = this.lib.get(id); return m && { w: m.width / m.pxPerSquare, h: m.height / m.pxPerSquare }; };
    if (this.guide.set(this.doc, next, sizeOf, anew)) this.wake();
  }

  /** What shows through the open map now; the same as before changes nothing, unless a map in it was changed (`anew`). */
  setBeneath(beneath: Beneath | null, anew = false): void {
    if (beneath === this.below || (!anew && sameBeneath(beneath, this.below))) return;
    const turned = !beneath !== !this.below;
    this.below = beneath;
    this.beneath.set(this.doc, beneath);
    if (turned) this.refresh();
    this.wake();
  }

  /** Re-read the map after any change other than ground painting. */
  refresh(): void {
    this.stack.seeThrough = !!this.below;
    this.stack.sync(this.doc, this.previewPath);
    this.grid.draw(this.doc);
    this.drawSelection();
    this.drawHover();
    this.wake();
  }

  /** These ids have other pictures now, or have one at last: a map that shows any of them is drawn anew. */
  swapArt(ids: AssetId[]): void {
    const now = new Set(ids);
    const docs = [this.doc];
    for (let b = this.below; b; b = b.under) docs.push(b.doc);
    if (!this.textures.forget(ids) && !docs.some((d) => carriedArt(d).some((id) => now.has(id)))) return;
    this.beneath.redo();
    this.stack.forgetViews();
    this.refresh();
  }

  /** Resolves when every texture the map needs has loaded. */
  async settled(): Promise<void> {
    await Promise.all([this.stack.settled(), this.beneath.settled(), this.pictureReady]);
  }

  setSelection(ids: string[]): void {
    this.selectedIds = ids;
    this.drawSelection();
    this.wake();
  }

  /** Draws these scatter areas moved by `by` squares, or back where they lie. Their outlines follow with the next `refresh`. */
  shiftAreas(ids: ReadonlySet<string>, by: Vec2 | null): void {
    this.shifted = by && { ids, by };
    this.stack.shiftAreas(ids, by);
    this.wake();
  }

  /** Outline what a click would take, or null to clear that. */
  setHover(id: string | null): void {
    // Asked for at every move: the same again changes nothing.
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.drawHover();
    this.wake();
  }

  /** Show an in-progress wall (or null to clear it). */
  setPreviewWall(points: Vec2[] | null, kind: WallKind, width?: number): void {
    // Tools say it on every move: the same again changes nothing.
    const was = this.preview, stays = points && was ? was.kind === kind && was.width === width && was.points.length === points.length && points.every((p, i) => p.x === was.points[i].x && p.y === was.points[i].y) : !points && !was;
    if (stays) return;
    this.preview = points ? { points: [...points], kind, width } : null;
    this.drawPreviewWall();
    this.wake();
  }

  private drawPreviewWall(): void {
    // With a width it is a door that a click would close: that is what the pointer shows, not a wall being drawn.
    this.previewWall.visible = this.pointerShown || (this.preview?.kind === 'wall' && this.preview.width === undefined);
    drawWallPreview(this.previewWall, this.preview, this.screenPx, this.mark, this.markEdge);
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
    this.wake();
  }

  /** Show an unfinished path, drawn exactly as a real one on top of the others (or null to clear it). */
  setPreviewPath(p: MapPath | null): void {
    this.previewPath = p;
    this.stack.syncPaths(this.doc, p);
    this.wake();
  }

  /** Show round handles at these points (grid squares), or null to clear them. */
  setPathHandles(points: Vec2[] | null): void {
    this.handlePoints = points;
    this.drawHandles();
    this.wake();
  }

  private drawHandles(): void {
    const g = this.handles.clear(), px = this.screenPx;
    // 6 screen px in radius: a white disc with a 2 px ring at its edge, drawn in screen pixels as the dot is.
    for (const p of this.handlePoints ?? []) g.circle(p.x / px, p.y / px, 5).fill(0xffffff).stroke({ width: 2, color: this.accent });
    g.scale.set(px);
  }

  /** Show the outline of a rectangle being painted or selecting, or of the brush (grid squares), or null to clear it. */
  setPreviewRect(r: { x: number; y: number; w: number; h: number } | null, look: PreviewLook = 'paint'): void {
    const was = this.previewRectShape;
    if (r && was ? look === this.previewRectLook && r.x === was.x && r.y === was.y && r.w === was.w && r.h === was.h : !r && !was) return;
    this.previewRectShape = r;
    this.previewRectLook = look;
    this.drawPreviewRect();
    this.wake();
  }

  private drawPreviewRect(): void {
    this.previewRect.clear();
    const r = this.previewRectShape;
    if (!r) return;
    if (this.previewRectLook === 'brush') {
      if (!this.pointerShown) return;
      strokeMarked(this.previewRect, (g) => g.rect(r.x, r.y, r.w, r.h), this.screenPx, this.mark, this.markEdge, HOVER_PX);
      return;
    }
    if (this.previewRectLook === 'select') {
      // Lighter than painting: what is being picked must stay readable underneath.
      this.previewRect.rect(r.x, r.y, r.w, r.h).fill({ color: this.accent, alpha: 0.12 });
      strokeMarked(this.previewRect, (g) => g.rect(r.x, r.y, r.w, r.h), this.screenPx, this.mark, this.markEdge);
      return;
    }
    // Tinted fill plus a solid edge, drawn above the grid so it shows on any texture.
    this.previewRect.rect(r.x, r.y, r.w, r.h).fill({ color: this.accent, alpha: 0.4 }).stroke({ width: 0.08, color: this.accent, alignment: 1 });
  }

  /** Show the brush circle (grid squares), or null to clear it. */
  setPreviewCircle(c: { x: number; y: number; r: number } | null): void {
    const was = this.previewCircleShape;
    if (c?.x === was?.x && c?.y === was?.y && c?.r === was?.r) return;
    this.previewCircleShape = c;
    this.drawPreviewCircle();
    this.wake();
  }

  private drawPreviewCircle(): void {
    this.previewCircle.clear();
    const c = this.previewCircleShape;
    if (c && this.pointerShown) roundIn(this.previewCircle, c.x, c.y, c.r, this.screenPx).stroke({ width: this.screenPx, color: this.accent });
  }

  /**
   * Whether what is under the pointer shows: a brush, the object in the hand, the dot of the next point, a door to come.
   * A wall that is being drawn stays. What was asked for meanwhile shows when it is back.
   */
  setPointerShown(shown: boolean): void {
    if (shown === this.pointerShown) return;
    this.pointerShown = this.previewObject.visible = this.previewDot.visible = shown;
    this.drawPreviewWall();
    this.drawPreviewRect();
    this.drawPreviewCircle();
    this.wake();
  }

  /** Show the outline of a mask's cells, or null to clear it. */
  setPreviewCells(mask: Uint8Array | null): void {
    this.previewCellRuns = mask && outlineRuns(this.doc, { mask });
    this.drawPreviewCells();
    this.wake();
  }

  private drawPreviewCells(): void {
    this.previewCells.clear();
    const runs = this.previewCellRuns;
    if (!runs?.length) return;
    for (let i = 0; i < runs.length; i += 4) this.previewCells.moveTo(runs[i], runs[i + 1]).lineTo(runs[i + 2], runs[i + 3]);
    this.previewCells.stroke({ width: 2 * this.screenPx, color: this.accent, cap: 'square' });
  }

  /** Show where rooms would go, at the place they come from, or null to clear it. With `marks`, the marks of the selection are turned as it says and move with it. */
  setPreviewCopy(o: RoomOutline | null, marks: Placement | null = null): void {
    this.copyOutline = o;
    this.inHand.position.set(0, 0);
    this.selection.position.set(marks?.d.x ?? 0, marks?.d.y ?? 0);
    this.selection.scale.x = marks?.mirror ? -1 : 1;
    this.selection.rotation = ((marks?.quarters ?? 0) * Math.PI) / 2;
    this.drawCopy();
    // Names and notes stay upright in what turns.
    const redraw = !marks !== !this.marks || marks?.quarters !== this.marks?.quarters || marks?.mirror !== this.marks?.mirror;
    this.marks = marks;
    if (redraw) this.drawSelection();
    this.wake();
  }

  /** Move that outline by `d` squares. It isn't drawn again, so it keeps up with the pointer. */
  movePreviewCopy(d: Vec2): void {
    this.inHand.position.set(d.x, d.y);
    if (this.marks) this.selection.position.set(this.marks.d.x + d.x, this.marks.d.y + d.y);
    this.wake();
  }

  /** Show a saved room's picture faintly under that outline, moving with it, or null to clear it. */
  setPreviewPicture(p: HandPicture | null): void {
    const shown = this.previewPicture.children[0] as Sprite | undefined, same = p?.url === this.handPicture?.url;
    this.handPicture = p;
    if (shown && !same) shown.destroy({ texture: true, textureSource: true });
    if (p && !same) this.pictureReady = this.loadPicture(p.url);
    this.placePicture();
    if (!same) this.drawCopy();
    this.wake();
  }

  /** A picture that can't be read is left out: the outline shows where the room goes. */
  private async loadPicture(url: string): Promise<void> {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { return; }
    // Put away, or another one is in the hand by now.
    if (this.handPicture?.url !== url || this.previewPicture.children.length) return;
    this.previewPicture.addChild(new Sprite(new Texture({ source: new ImageSource({ resource: img, scaleMode: 'linear', autoGenerateMipmaps: true }) })));
    this.placePicture();
    this.drawCopy();
    this.wake();
  }

  private placePicture(): void {
    const s = this.previewPicture.children[0] as Sprite | undefined, p = this.handPicture;
    if (!s || !p) return;
    const t = p.turned;
    s.setSize(p.w, p.h);
    this.previewPicture.position.set(t?.d.x ?? 0, t?.d.y ?? 0);
    this.previewPicture.scale.x = t?.mirror ? -1 : 1;
    this.previewPicture.rotation = ((t?.quarters ?? 0) * Math.PI) / 2;
  }

  private drawCopy(): void {
    const g = this.previewCopy, o = this.copyOutline;
    g.clear();
    if (!o) return;
    const px = this.screenPx;
    // A picture of the room says more than a tint, and shows its colours as they are.
    if (!this.previewPicture.children.length) {
      for (const b of o.boxes) g.rect(b.x, b.y, b.w, b.h);
      g.fill({ color: this.accent, alpha: 0.25 });
    }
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
    this.wake();
  }

  /** Show a dot on a grid point, or null to clear it. */
  setPreviewDot(p: Vec2 | null): void {
    const was = this.previewDotAt;
    if (p?.x === was?.x && p?.y === was?.y) return;
    this.previewDotAt = p;
    this.drawPreviewDot();
    this.wake();
  }

  private drawPreviewDot(): void {
    const g = this.previewDot.clear(), p = this.previewDotAt;
    if (!p) return;
    // Drawn in screen pixels, then made small: a circle of a tenth of a unit gets only eight corners.
    g.circle(0, 0, 5).fill(this.mark).stroke({ width: 2, color: this.markEdge });
    g.position.set(p.x, p.y);
    g.scale.set(this.screenPx);
  }

  setLightsVisible(v: boolean): void {
    this.stack.lights.visible = v;
    this.wake();
  }

  /** Outlines what is selected, all as one mark, so that no edge lies over the line of something else. */
  private drawSelection(): void {
    this.drawOutlines(this.selection, this.selectedIds);
  }

  private drawHover(): void {
    this.drawOutlines(this.hover, this.hoverId === null ? [] : [this.hoverId], HOVER_PX);
  }

  private drawOutlines(to: Graphics, ids: string[], widths?: typeof HOVER_PX): void {
    to.clear();
    const outlines = ids.length ? this.outlinesOf(new Set(ids)) : [];
    if (outlines.length) strokeMarked(to, (g) => { for (const o of outlines) o(g); }, this.screenPx, this.mark, this.markEdge, widths);
  }

  /** What draws the outline of each picked thing that has one. It goes through the map once, however many are picked. */
  private outlinesOf(picked: Set<string>): ((g: Graphics) => void)[] {
    const { doc } = this, out: ((g: Graphics) => void)[] = [], doors = [...picked].some(isOpeningId);
    for (const path of doc.paths ?? []) {
      if (!picked.has(path.id)) continue;
      const line = smoothPath(path.points).flatMap((p) => [p.x, p.y]);
      out.push((g) => g.poly(line, false));
    }
    // While the marks move, the outline of the rooms that are dragged stands for their roofs too.
    for (const roof of !this.marks && [...picked].some((id) => id.startsWith('roof:')) ? roofGroups(doc) : []) {
      if (!picked.has(roof.id)) continue;
      const eaves = roofEaves(roofEdges(roof.squares, doc.width), ROOF_OVERHANG);
      out.push((g) => { for (const { p, q } of eaves) g.moveTo(p.x, p.y).lineTo(q.x, q.y); });
    }
    for (const area of doc.scatter ?? []) {
      if (!picked.has(area.id)) continue;
      const runs = outlineRuns(doc, area), { x, y } = this.shifted?.ids.has(area.id) ? this.shifted.by : { x: 0, y: 0 };
      if (runs.length) out.push((g) => { for (let i = 0; i < runs.length; i += 4) g.moveTo(runs[i] + x, runs[i + 1] + y).lineTo(runs[i + 2] + x, runs[i + 3] + y); });
    }
    for (const o of doc.objects) {
      if (!picked.has(o.id)) continue;
      const { w, h } = objectFootprint(o, this.lib);
      const a = (o.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].flatMap(([x, y]) => [o.pos.x + x * cos - y * sin, o.pos.y + x * sin + y * cos]);
      out.push((g) => g.poly(pts));
    }
    for (const l of doc.lights) if (picked.has(l.id)) out.push((g) => roundIn(g, l.pos.x, l.pos.y, 0.3, this.screenPx));
    for (const w of doc.walls) {
      if (picked.has(w.id)) {
        const line = w.points.flatMap((p) => [p.x, p.y]);
        out.push((g) => g.poly(line, false));
      }
      if (doors) w.kinds.forEach((kind, i) => {
        if (kind === 'wall' || !picked.has(openingId(w, i))) return;
        const a = w.points[i], b = w.points[i + 1];
        out.push((g) => g.moveTo(a.x, a.y).lineTo(b.x, b.y));
      });
    }
    const written = (pos: Vec2, round: Vec2[], degrees = 0) => {
      // Turned back by as much as the marks are turned as a whole.
      const { mirror, quarters } = this.marks ?? { mirror: false, quarters: 0 }, a = ((degrees - quarters * 90) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), side = mirror ? -1 : 1;
      const pts = round.flatMap(({ x, y }) => [pos.x + side * (x * cos - y * sin), pos.y + x * sin + y * cos]);
      out.push((g) => g.poly(pts));
    };
    for (const n of namesOf(doc)) {
      if (!picked.has(n.id)) continue;
      const { w, h } = nameBox(n);
      written(n.pos, [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }], n.rotation);
    }
    for (const n of notesOf(doc)) if (picked.has(n.id)) { const { w, h } = noteBox(n.number); written(n.pos, pill(w, h, this.screenPx)); }
    return out;
  }

  setGridVisible(v: boolean): void {
    this.grid.visible = v;
    this.wake();
  }

  get gridVisible(): boolean {
    return this.grid.visible;
  }

  destroy(): void {
    this.previewLabel.remove();
    this.sizes.disconnect();
    document.removeEventListener('visibilitychange', this.onVisible);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.beneath.destroy({ children: true });
    this.app.destroy(true, { children: true });
  }

  private maxTextureSize(): number | undefined {
    const gl = (this.app.renderer as { gl?: WebGL2RenderingContext }).gl;
    return gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : undefined;
  }

  /** The size of one pixel on the page, in squares. */
  private get screenPx(): number {
    return 1 / this.viewport.pxPerSquare;
  }

  /** Every frame of the screen: draws when something changed, else twice a second. */
  private frame(): void {
    // The window may have moved to a screen with other pixels, and not every system tells of that.
    if (this.resolution !== this.app.renderer.resolution) this.fitHolder();
    const { zoom, offset } = this.viewport, was = this.shownView;
    if (!was || zoom !== was.zoom || offset.x !== was.offset.x || offset.y !== was.offset.y) this.wake();
    if (this.awake.due(performance.now())) this.draw();
  }

  private draw(): void {
    this.shownView = this.viewport.view();
    this.tick();
    this.app.render();
    this.framesDrawn++;
  }

  /** Brings the layers up to date with the view. */
  private tick(): void {
    this.world.position.set(this.viewport.offset.x, this.viewport.offset.y);
    this.world.scale.set(this.viewport.pxPerSquare);
    const maxTextureSize = this.maxTextureSize();
    this.stack.cacheFor(this.viewport.pxPerSquare, this.app.screen.width * this.app.screen.height, this.app.renderer.resolution, maxTextureSize);
    this.grid.fitTo(this.viewport.pxPerSquare, this.app.renderer.resolution);
    this.guide.fitTo(this.viewport.pxPerSquare, this.app.renderer.resolution);
    if (this.marksZoom !== this.viewport.pxPerSquare) this.drawMarks();
    this.previewLabel.place(this.viewport, this.screenSize);
    this.stack.flush();
    const view = {
      scale: this.viewport.pxPerSquare, x: this.viewport.offset.x, y: this.viewport.offset.y,
      width: this.app.screen.width, height: this.app.screen.height, resolution: this.app.renderer.resolution, maxTextureSize,
    };
    this.stack.prepare(this.app.renderer, view);
    if (this.beneath.frame(this.app.renderer, view, performance.now())) this.wake();
    if (!this.stack.sharpenTexts(view)) this.wake();
  }
}

/** Pixels to draw for each one on the page to use all that the screen has. */
const screenResolution = (): number => Math.min(MAX_RESOLUTION, window.devicePixelRatio || 1);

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
