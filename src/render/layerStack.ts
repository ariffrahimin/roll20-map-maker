import { Container, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { AreaShift } from '../editor/tools/tool';
import { isOpenGround } from '../model/floors';
import { isBase, itemLayer, layerContents } from '../model/layers';
import type { GroundRect } from '../model/mapDoc';
import { gridKey } from '../model/origin';
import type { ScatterInstance } from '../model/scatterPlace';
import type { Layer, MapDoc, MapPath, PaintLayer } from '../model/types';
import { CaveLayer } from './caveLayer';
import { GroundLayer } from './groundLayer';
import { LightLayer } from './lightLayer';
import { ObjectLayer } from './objectLayer';
import { PathLayer, type PathView } from './pathLayer';
import { RoofLayer } from './roofLayer';
import { ScatterLayer } from './scatterLayer';
import { TextLayer } from './textLayer';
import type { TextureCache } from './textures';
import { WallLayer } from './wallLayer';

/** What one layer draws, inside a holder that is hidden with the layer. */
type View =
  | { kind: 'paint'; holder: Container; ground: GroundLayer | null; open: boolean }
  | { kind: 'objects'; holder: Container; paths: PathLayer; scatter: ScatterLayer; objects: ObjectLayer }
  | { kind: 'walls' | 'lights' | 'roofs'; holder: Container };

/**
 * The map's layers, bottom to top, for the screen (`editor`) or an export. Paint layers draw their
 * ground (upper ones see-through where unpainted), object layers their paths, scatter areas and
 * objects in that order, then the walls, (on screen only) the lights and the roofs where their layers sit.
 * On the screen the names and the notes lie above all of them; an export paints those on its picture.
 * Hidden layers are not drawn. Everything is in grid units.
 */
export class LayerStack extends Container {
  /** The one wall and light drawing, moved into whichever holder the map's walls and lights layers have. */
  readonly walls: WallLayer;
  readonly lights = new LightLayer();
  /** The one cave drawing: its lip and rock, under the walls in the same holder. */
  readonly cave: CaveLayer;
  /** The one roof drawing, in the roofs layer's holder. */
  readonly roofs: RoofLayer;
  /** Always the last child. */
  private texts: TextLayer | null = null;
  private views = new Map<string, View>();
  private doc: MapDoc | null = null;
  /** The map's size and first corner when the views were made. */
  private grid = '';
  private lodBias: number;
  /** Whether something lies beneath: only then an open floor is see-through. Counts from the next `sync` on. */
  seeThrough = false;
  /** What `shiftAreas` last asked for. */
  shifted: AreaShift | null = null;

  constructor(private lib: AssetLibrary, private textures: TextureCache, private opts: { editor: boolean; lodBias?: number; onWallsLoaded?: () => void; onLetters?: () => void }) {
    super();
    this.lodBias = opts.lodBias ?? 0;
    this.walls = new WallLayer(textures, opts.onWallsLoaded);
    this.cave = new CaveLayer(lib, textures, { lodBias: this.lodBias });
    this.roofs = new RoofLayer(textures);
    if (opts.editor) this.addChild(this.texts = new TextLayer(() => opts.onLetters?.()));
  }

  /** Re-read the layers and everything on them; `preview` is an unfinished path drawn as a real one. */
  sync(doc: MapDoc, preview: MapPath | null = null): void {
    const grid = gridKey(doc);
    if (this.doc !== doc || this.grid !== grid) this.forgetViews();
    this.doc = doc;
    this.grid = grid;
    const live = new Set<string>();
    doc.layers.forEach((layer, i) => {
      live.add(layer.id);
      let v = this.views.get(layer.id);
      if (v && v.kind !== layer.kind) {
        this.dropView(layer.id);
        v = undefined;
      }
      if (!v) {
        v = this.makeView(layer);
        this.views.set(layer.id, v);
      }
      if (this.children[i] !== v.holder) this.addChildAt(v.holder, Math.min(i, this.children.length));
      v.holder.visible = !layer.hidden && (layer.kind !== 'lights' || this.opts.editor);
      this.fill(doc, layer, v, preview);
    });
    for (const id of [...this.views.keys()]) if (!live.has(id)) this.dropView(id);
    this.texts?.sync(doc);
  }

  /** Re-read only the paths, with an unfinished one drawn on its layer. */
  syncPaths(doc: MapDoc, preview: MapPath | null): void {
    for (const layer of doc.layers) {
      const v = this.views.get(layer.id);
      if (v?.kind === 'objects') v.paths.sync(doc, this.previewFor(doc, layer, preview), layerContents(doc, layer.id).paths);
    }
  }

  /** Re-draw the walls. */
  drawWalls(doc: MapDoc): void {
    this.walls.draw(doc, { editor: this.opts.editor });
  }

  /** A paint layer's weights changed (no id: every paint layer). Re-checks borders inside `rect` (everywhere without it). */
  markGroundDirty(layerId?: string, rect?: GroundRect): void {
    const doc = this.doc;
    if (!doc) return;
    for (const layer of doc.layers) {
      if (layer.kind !== 'paint' || (layerId !== undefined && layer.id !== layerId)) continue;
      const v = this.views.get(layer.id);
      // The layer's ground may have just been created (first stroke): draw it from now on.
      if (v?.kind === 'paint') this.fillPaint(doc, layer, v);
      if (v?.kind === 'paint') v.ground?.markDirty(rect);
    }
  }

  /** Upload changed weights; once per frame. */
  flush(): void {
    for (const v of this.views.values()) if (v.kind === 'paint') v.ground?.flush();
  }

  /** Draw path coverage for this view (each frame on screen, each tile in an export). */
  prepare(renderer: Renderer, view: PathView): void {
    for (const v of this.views.values()) if (v.kind === 'objects' && v.holder.visible) v.paths.prepare(renderer, view);
  }

  /** Paint names and notes for this view (each frame on screen). False: the next frame has more to do. */
  sharpenTexts(view: PathView): boolean {
    return this.texts?.sharpen(view) ?? true;
  }

  /** The graphics card lost its textures. PixiJS loads pictures again by itself, but not what was drawn into one. */
  forgetDrawn(): void {
    for (const v of this.views.values()) {
      if (v.kind !== 'objects') continue;
      v.paths.forgetDrawn();
      v.scatter.forgetDrawn();
    }
  }

  cacheFor(pxPerSquare: number, screenPixels: number, resolution: number, maxTextureSize?: number): void {
    for (const v of this.views.values()) if (v.kind === 'objects') v.scatter.cacheFor(pxPerSquare, screenPixels, resolution, maxTextureSize);
  }

  shiftAreas(s: AreaShift | null): void {
    const was = this.shifted;
    this.shifted = s;
    for (const v of this.views.values()) {
      if (v.kind !== 'objects') continue;
      if (was) v.scatter.shift(was.ids, null);
      if (s) v.scatter.shift(s.ids, s.by);
    }
  }

  instancesOf(areaId: string): ScatterInstance[] {
    for (const v of this.views.values()) {
      if (v.kind !== 'objects') continue;
      const found = v.scatter.instancesOf(areaId);
      if (found.length) return found;
    }
    return [];
  }

  async settled(): Promise<void> {
    const waits: Promise<unknown>[] = [this.walls.settled(), this.cave.settled(), this.roofs.settled(), ...(this.texts ? [this.texts.settled()] : [])];
    for (const v of this.views.values()) {
      if (v.kind === 'paint' && v.ground) waits.push(v.ground.settled());
      if (v.kind === 'objects') waits.push(v.paths.settled(), v.scatter.settled(), v.objects.settled());
    }
    await Promise.all(waits);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.forgetViews();
    this.walls.destroy();
    this.cave.destroy();
    this.lights.destroy({ children: true });
    this.roofs.destroy();
    this.texts?.destroy();
    super.destroy(options);
  }

  private makeView(layer: Layer): View {
    const holder = new Container();
    switch (layer.kind) {
      case 'paint':
        return { kind: 'paint', holder, ground: null, open: false };
      case 'objects': {
        const paths = new PathLayer(this.lib, this.textures, { lodBias: this.lodBias });
        const scatter = new ScatterLayer(this.lib, this.textures);
        const objects = new ObjectLayer(this.lib, this.textures);
        holder.addChild(paths, scatter, objects);
        return { kind: 'objects', holder, paths, scatter, objects };
      }
      case 'walls':
        holder.addChild(this.cave, this.walls);
        return { kind: 'walls', holder };
      case 'lights':
        holder.addChild(this.lights);
        return { kind: 'lights', holder };
      case 'roofs':
        holder.addChild(this.roofs);
        return { kind: 'roofs', holder };
    }
  }

  private fill(doc: MapDoc, layer: Layer, v: View, previewPath: MapPath | null): void {
    if (layer.kind === 'paint' && v.kind === 'paint') {
      this.fillPaint(doc, layer, v);
      v.ground?.syncSlots();
    } else if (v.kind === 'objects') {
      const c = layerContents(doc, layer.id);
      v.paths.sync(doc, this.previewFor(doc, layer, previewPath), c.paths);
      const s = this.shifted;
      v.scatter.sync(doc, c.areas.map((a) => s?.as?.get(a.id) ?? a));
      // A layer made anew, or an area that came to it, doesn't know yet.
      if (s) v.scatter.shift(s.ids, s.by);
      v.objects.sync(doc, c.objects);
    } else if (v.kind === 'walls') {
      if (this.walls.parent !== v.holder) v.holder.addChild(this.cave, this.walls);
      this.cave.sync(doc);
      this.walls.draw(doc, { editor: this.opts.editor });
    } else if (v.kind === 'lights' && this.opts.editor) {
      if (this.lights.parent !== v.holder) v.holder.addChild(this.lights);
      this.lights.sync(doc);
    } else if (v.kind === 'roofs') {
      if (this.roofs.parent !== v.holder) v.holder.addChild(this.roofs);
      this.roofs.sync(doc);
    }
  }

  /** (Re)builds a paint layer's ground drawing when its ground appeared or was replaced, or opened or closed. */
  private fillPaint(doc: MapDoc, layer: PaintLayer, v: Extract<View, { kind: 'paint' }>): void {
    const open = this.seeThrough && !!layer.ground && isOpenGround(doc, layer.ground);
    if (v.ground?.ground === layer.ground && v.open === open) return;
    v.open = open;
    v.ground?.destroy();
    v.ground = layer.ground ? new GroundLayer(doc, layer.ground, this.lib, this.textures, { lodBias: this.lodBias, coverage: !isBase(doc, layer), open }) : null;
    if (v.ground) {
      v.holder.addChild(v.ground);
      v.ground.markDirty();
    }
  }

  private previewFor(doc: MapDoc, layer: Layer, preview: MapPath | null): MapPath | null {
    return preview && itemLayer(doc, preview)?.id === layer.id ? preview : null;
  }

  private dropView(id: string): void {
    const v = this.views.get(id);
    if (!v) return;
    this.views.delete(id);
    // The shared wall, cave and light drawings outlive their holder.
    v.holder.removeChild(this.cave);
    v.holder.removeChild(this.walls);
    v.holder.removeChild(this.lights);
    v.holder.removeChild(this.roofs);
    v.holder.destroy({ children: true });
  }

  /** The next `sync` makes every layer's drawing anew. */
  forgetViews(): void {
    for (const id of [...this.views.keys()]) this.dropView(id);
  }
}
