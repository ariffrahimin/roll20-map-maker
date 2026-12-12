import { decodeImageSize } from './assets/decode';
import { AssetLibrary } from './assets/library';
import { History } from './model/history';
import { createMap } from './model/mapDoc';
import type { MapDoc } from './model/types';
import type { Platform } from './platform/types';
import { MapRenderer } from './render/mapRenderer';

/** The editor: owns the map, its undo history, the asset library and the renderer. */
export class App {
  ready = false;
  history: History;

  private constructor(
    readonly platform: Platform,
    readonly library: AssetLibrary,
    public doc: MapDoc,
    readonly renderer: MapRenderer,
  ) {
    this.history = new History(doc);
  }

  static async create(host: HTMLElement, platform: Platform): Promise<App> {
    const library = new AssetLibrary(platform, decodeImageSize);
    await library.loadStarter();
    const doc = createMap({});
    const renderer = await MapRenderer.create(host, doc, library);
    const app = new App(platform, library, doc, renderer);
    if (import.meta.env.DEV || import.meta.env.MODE === 'test') (window as unknown as { __app: App }).__app = app;
    app.ready = true;
    return app;
  }

  setDoc(doc: MapDoc): void {
    this.doc = doc;
    this.history = new History(doc);
    this.renderer.setDoc(doc);
    const { width, height } = this.renderer.screenSize;
    this.renderer.viewport.fit(doc, width, height);
  }

  undo(): void {
    if (this.history.undo()) this.afterChange();
  }

  redo(): void {
    if (this.history.redo()) this.afterChange();
  }

  private afterChange(): void {
    this.renderer.refresh();
    this.renderer.markGroundDirty();
  }
}
