import { Container, Graphics, TilingSprite, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { Beneath } from '../model/beneath';
import { originOf } from '../model/origin';
import type { MapDoc } from '../model/types';
import { LayerStack } from './layerStack';
import type { PathView } from './pathLayer';
import type { TextureCache } from './textures';

/** How much black lies over what is beneath a floor, once for each floor it is seen through. */
export const BENEATH_DIM = 0.45;
/** Where nothing lies beneath either. */
const STONE = 'starter:solid-rock';
/** Its colour until its picture is there. */
export const STONE_COLOR = 0x252423;

/** Makes `into` equal to `from`: a drawing keeps what it has made only for one and the same map. */
export function refill(into: MapDoc, from: MapDoc): void {
  for (const k of Object.keys(into) as (keyof MapDoc)[]) if (!(k in from)) delete into[k];
  Object.assign(into, from);
}

type Opts = { lodBias?: number };

/** What shows through an open floor, darker: stone, and on it the floor beneath with what shows through that. In grid units of the floor above. */
export class UnderStack extends Container {
  private stone: TilingSprite | null = null;
  private stack: FloorStack;
  private dim = new Graphics();
  /** The floor shown, and the map its drawing was made for. */
  private shown: { from: MapDoc; doc: MapDoc } | null = null;
  private d = { x: 0, y: 0 };
  private loading: Promise<void>;

  constructor(lib: AssetLibrary, textures: TextureCache, opts: Opts) {
    super();
    this.stack = new FloorStack(lib, textures, opts);
    this.addChild(this.stack, this.dim);
    this.loading = textures.get(STONE).then((texture) => {
      if (this.destroyed) return;
      this.stone = new TilingSprite({ texture });
      this.addChildAt(this.stone, 0);
      const meta = lib.get(STONE);
      this.stone.tileScale.set(1 / (meta?.pxPerSquare ?? 256));
    });
  }

  /** `above` is the open floor. */
  sync(above: MapDoc, b: Beneath): void {
    if (this.shown?.from !== b.from) this.shown = { from: b.from, doc: { ...b.doc } };
    else refill(this.shown.doc, b.doc);
    this.stack.sync(this.shown.doc, b.under);
    this.d = b.d;
    this.stack.position.set(b.d.x, b.d.y);
    const { width, height } = above, origin = originOf(above);
    if (this.stone) {
      this.stone.setSize(width, height);
      this.stone.tilePosition.set(origin.x, origin.y);
    }
    // A floor beneath may be larger than the one above.
    const x0 = Math.min(0, b.d.x), y0 = Math.min(0, b.d.y), x1 = Math.max(width, b.d.x + b.doc.width), y1 = Math.max(height, b.d.y + b.doc.height);
    this.dim.clear().rect(x0, y0, x1 - x0, y1 - y0).fill({ color: 0x000000, alpha: BENEATH_DIM });
  }

  markGroundDirty(): void {
    this.stack.markGroundDirty();
  }

  flush(): void {
    this.stack.flush();
  }

  /** `view` is that of the floor above. */
  prepare(renderer: Renderer, view: PathView): void {
    this.stack.prepare(renderer, { ...view, x: view.x + this.d.x * view.scale, y: view.y + this.d.y * view.scale });
  }

  /** Makes every drawing anew at the next `sync`. */
  forgetViews(): void {
    this.stack.forgetViews();
  }

  forgetDrawn(): void {
    this.stack.forgetDrawn();
  }

  /** Resolves once all that was asked for has loaded; what is synced then may ask for more. */
  async settled(): Promise<void> {
    await Promise.all([this.loading, this.stack.settled()]);
  }
}

/** A floor as players see it, with what shows through it: for exports, and for what lies beneath another one. */
export class FloorStack extends Container {
  readonly map: LayerStack;
  private under: UnderStack | null = null;
  private doc: MapDoc | null = null;

  constructor(private lib: AssetLibrary, private textures: TextureCache, private opts: Opts = {}) {
    super();
    this.map = new LayerStack(lib, textures, { editor: false, ...opts, onWallsLoaded: () => { if (this.doc) this.map.drawWalls(this.doc); } });
    this.addChild(this.map);
  }

  sync(doc: MapDoc, beneath: Beneath | null): void {
    if (beneath) {
      if (!this.under) this.addChildAt(this.under = new UnderStack(this.lib, this.textures, this.opts), 0);
      this.under.sync(doc, beneath);
    } else if (this.under) {
      this.under.destroy({ children: true });
      this.under = null;
    }
    this.doc = doc;
    this.map.seeThrough = !!beneath;
    this.map.sync(doc);
  }

  markGroundDirty(): void {
    this.map.markGroundDirty();
    this.under?.markGroundDirty();
  }

  flush(): void {
    this.map.flush();
    this.under?.flush();
  }

  prepare(renderer: Renderer, view: PathView): void {
    this.map.prepare(renderer, view);
    this.under?.prepare(renderer, view);
  }

  forgetViews(): void {
    this.map.forgetViews();
    this.under?.forgetViews();
  }

  forgetDrawn(): void {
    this.map.forgetDrawn();
    this.under?.forgetDrawn();
  }

  async settled(): Promise<void> {
    await Promise.all([this.map.settled(), this.under?.settled()]);
  }
}
