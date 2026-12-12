import { Application, Container } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { GroundRect } from '../model/mapDoc';
import type { MapDoc } from '../model/types';
import { GridOverlay } from './gridOverlay';
import { GroundLayer } from './groundLayer';
import { TextureCache } from './textures';
import { Viewport } from './viewport';

/** Draws a map on screen. Everything inside `world` is in grid units; the viewport maps it to pixels. */
export class MapRenderer {
  readonly viewport = new Viewport();
  readonly textures: TextureCache;
  private world = new Container();
  private ground!: GroundLayer;
  private grid = new GridOverlay();

  private constructor(private app: Application, doc: MapDoc, private lib: AssetLibrary) {
    this.textures = new TextureCache(lib);
    app.stage.addChild(this.world);
    this.world.addChild(this.grid);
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

  get canvas(): HTMLCanvasElement {
    return this.app.canvas;
  }

  get screenSize(): { width: number; height: number } {
    return { width: this.app.screen.width, height: this.app.screen.height };
  }

  setDoc(doc: MapDoc): void {
    if (this.ground) {
      this.world.removeChild(this.ground);
      this.ground.destroy();
    }
    this.ground = new GroundLayer(doc, this.lib, this.textures);
    this.world.addChildAt(this.ground, 0);
    this.grid.draw(doc);
  }

  /** The ground weights changed. The whole mask is re-uploaded once per frame; `rect` is accepted for future partial uploads. */
  markGroundDirty(_rect?: GroundRect): void {
    this.ground.markDirty();
  }

  /** Re-read the map after any change other than ground painting. */
  refresh(): void {
    this.ground.syncSlots();
  }

  setGridVisible(v: boolean): void {
    this.grid.visible = v;
  }

  destroy(): void {
    this.app.destroy(true, { children: true });
  }

  private tick(): void {
    this.world.position.set(this.viewport.offset.x, this.viewport.offset.y);
    this.world.scale.set(this.viewport.pxPerSquare);
    this.ground.flush();
  }
}
