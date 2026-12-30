import { Container, Graphics, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { Beneath } from '../model/beneath';
import type { MapDoc } from '../model/types';
import { STONE_COLOR, UnderStack } from './floorStack';
import type { PathView } from './pathLayer';
import type { TextureCache } from './textures';

/** The longer side of the picture of the whole map. */
const WHOLE_PX = 2048;
/** The longest side of the picture of the part in view. */
const PART_PX = 4096;
/** How long the view has to rest before the part in view is drawn. */
const REST_MS = 150;

type Rect = { x: number; y: number; w: number; h: number };

/** How far the map's first corner lies past a whole pixel of the screen: the picture is drawn just as far past, so that its pixels lie on those. */
const between = ({ x, y, resolution }: PathView): [number, number] => [x * resolution - Math.floor(x * resolution), y * resolution - Math.floor(y * resolution)];
const near = (a: number, b: number) => Math.abs(a - b) < 0.02 || Math.abs(a - b) > 0.98;

/**
 * What shows through the open floor on the screen, in its grid units. It is drawn once into two pictures, so that a frame
 * costs the same however much lies beneath: the whole map, and the part in view as sharp as the screen is.
 */
export class BeneathPicture extends Container {
  /** Shows until the pictures do. */
  private back = new Graphics();
  private whole = new Sprite();
  private part = new Sprite();
  /** What is drawn into them; never on the stage itself. */
  private root = new Container();
  private stack: UnderStack | null = null;
  /** Takes away what reaches past the edges of the floor above. */
  private edge = new Graphics({ blendMode: 'erase' });
  private now: { above: MapDoc; beneath: Beneath } | null = null;
  /** Counts what was asked for, so that a late answer to an older wish does nothing. */
  private wish = 0;
  private loaded = false;
  private loading: Promise<void> = Promise.resolve();
  private stale = true;
  /** Pixels per square of the whole picture. */
  private wholeScale = 0;
  /** What the part covers, in squares, and its pixels per square. */
  private partOf: (Rect & { scale: number; fx: number; fy: number }) | null = null;
  private view = { key: '', since: 0 };
  /** How many times each was drawn (for tests). */
  readonly drawn = { whole: 0, part: 0 };

  /** `wake` asks for frames. */
  constructor(private lib: AssetLibrary, private textures: TextureCache, private wake: () => void) {
    super();
    this.root.addChild(this.edge);
    this.addChild(this.back, this.whole, this.part);
    this.visible = false;
  }

  /** Shows this around `above`, or nothing. */
  set(above: MapDoc, beneath: Beneath | null): void {
    const wish = ++this.wish, other = this.now?.above !== above;
    this.now = beneath && { above, beneath };
    this.visible = !!beneath;
    if (!beneath) {
      this.drop();
      return;
    }
    this.back.clear().rect(0, 0, above.width, above.height).fill(STONE_COLOR);
    // What was around another floor is wrong here; around the same one it stands until the new picture is there.
    if (other) this.hidePictures();
    if (!this.stack) this.root.addChildAt(this.stack = new UnderStack(this.lib, this.textures, {}), 0);
    this.loaded = false;
    this.stack.sync(above, beneath);
    // The one beneath may have been the open one until now, and painted on.
    if (other) this.stack.markGroundDirty();
    const { width: w, height: h } = above;
    this.edge.clear().rect(-1, -1, w + 2, 1).rect(-1, h, w + 2, 1).rect(-1, 0, 1, h).rect(w, 0, 1, h).fill(0xffffff);
    this.loading = this.load(wish);
  }

  private async load(wish: number): Promise<void> {
    // What has loaded may ask for more.
    for (let asked = -1; asked !== this.textures.asked;) {
      await this.stack!.settled();
      if (this.wish !== wish || !this.now) return;
      asked = this.textures.asked;
      this.stack!.sync(this.now.above, this.now.beneath);
    }
    this.loaded = this.stale = true;
    this.wake();
  }

  /** Pictures have changed: everything is drawn anew. */
  redo(): void {
    if (!this.now) return;
    this.stack!.forgetViews();
    this.set(this.now.above, this.now.beneath);
  }

  /** The graphics card lost what was drawn. */
  forgetDrawn(): void {
    this.stack?.forgetDrawn();
    this.stale = true;
  }

  /** Resolves once everything it needs has loaded; the next frame then draws it. */
  async settled(): Promise<void> {
    for (let last; last !== this.loading;) {
      last = this.loading;
      await last;
    }
  }

  /** Once per frame, before it is drawn. True while there is more to do soon. */
  frame(renderer: Renderer, view: PathView, now: number): boolean {
    if (!this.now || !this.loaded) return false;
    if (this.stale) {
      this.stale = false;
      this.partOf = null;
      this.drawWhole(renderer, view.maxTextureSize);
    }
    const seen = this.inView(view), whole = view.scale * view.resolution;
    // A picture can be only so large.
    const wanted = seen ? Math.min(whole, ((view.maxTextureSize ?? PART_PX) - 2) / Math.max(seen.w, seen.h)) : whole;
    const key = `${view.scale},${view.x},${view.y},${view.width},${view.height},${view.resolution}`;
    if (key !== this.view.key) this.view = { key, since: now };
    if (wanted <= this.wholeScale * 1.05) {
      this.part.visible = false;
      this.partOf = null;
      return false;
    }
    if (this.covers(view, wanted)) return false;
    if (now - this.view.since < REST_MS) return true;
    this.drawPart(renderer, view, wanted);
    return false;
  }

  /** The part of the map in view, in squares. */
  private inView({ x, y, scale, width, height }: PathView, around = 0): Rect | null {
    const { width: w, height: h } = this.now!.above;
    const x0 = Math.max(0, (-x - width * around) / scale), y0 = Math.max(0, (-y - height * around) / scale);
    const x1 = Math.min(w, (width * (1 + around) - x) / scale), y1 = Math.min(h, (height * (1 + around) - y) / scale);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  private covers(view: PathView, wanted: number): boolean {
    const r = this.inView(view), p = this.partOf;
    if (!r) return true;
    const E = 1e-6, [fx, fy] = between(view);
    return !!p && near(p.fx, fx) && near(p.fy, fy) && Math.abs(p.scale / wanted - 1) < E && p.x <= r.x + E && p.y <= r.y + E && p.x + p.w >= r.x + r.w - E && p.y + p.h >= r.y + r.h - E;
  }

  private drawWhole(renderer: Renderer, maxSide = WHOLE_PX): void {
    const { width, height } = this.now!.above, scale = Math.min(WHOLE_PX, maxSide) / Math.max(width, height);
    const w = Math.ceil(width * scale), h = Math.ceil(height * scale);
    // Seen from further away it would shimmer without smaller copies of itself.
    this.draw(renderer, this.whole, { x: 0, y: 0, w, h }, scale, { autoGenerateMipmaps: true, mipmapFilter: 'linear' }, maxSide);
    this.wholeScale = scale;
    this.part.visible = false;
    this.drawn.whole++;
  }

  private drawPart(renderer: Renderer, view: PathView, scale: number): void {
    const seen = this.inView(view)!, wide = this.inView(view, 0.5)!;
    // Half a screen on each side, as far as a picture can be that large.
    const side = (at: number, long: number, from: number, all: number): [number, number] => {
      const lo = Math.floor(from * scale), hi = Math.ceil((from + all) * scale);
      const a = Math.floor(at * scale), need = Math.ceil((at + long) * scale) - a, most = Math.max(PART_PX - 1, need);
      if (hi - lo <= most) return [lo, hi - lo];
      const start = Math.min(hi - most, Math.max(lo, a - ((most - need) >> 1)));
      return [start, most];
    };
    const [fx, fy] = between(view);
    const [x, w] = side(seen.x, seen.w, wide.x, wide.w), [y, h] = side(seen.y, seen.h, wide.y, wide.h), at = { x: x - fx, y: y - fy, w: w + 1, h: h + 1 };
    this.draw(renderer, this.part, at, scale, { antialias: view.resolution < 2 }, view.maxTextureSize);
    this.partOf = { x: at.x / scale, y: at.y / scale, w: at.w / scale, h: at.h / scale, scale, fx, fy };
    this.part.visible = true;
    this.drawn.part++;
  }

  /** Draws `at`, in pixels, of the map at `scale` pixels per square, and shows it with `sprite` in its place. */
  private draw(renderer: Renderer, sprite: Sprite, at: Rect, scale: number, look: object, maxTextureSize?: number): void {
    if (sprite.texture.width !== at.w || sprite.texture.height !== at.h || !(sprite.texture instanceof RenderTexture)) {
      this.free(sprite);
      sprite.texture = RenderTexture.create({ width: at.w, height: at.h, resolution: 1, scaleMode: 'linear', ...look });
    }
    const target = sprite.texture as RenderTexture, stack = this.stack!;
    this.root.scale.set(scale);
    this.root.position.set(-at.x, -at.y);
    stack.flush();
    stack.prepare(renderer, { scale, x: -at.x, y: -at.y, width: at.w, height: at.h, resolution: 1, maxTextureSize });
    renderer.render({ container: this.root, target, clear: true, clearColor: [0, 0, 0, 0] });
    target.source.updateMipmaps();
    sprite.visible = true;
    sprite.position.set(at.x / scale, at.y / scale);
    sprite.setSize(at.w / scale, at.h / scale);
  }

  private free(sprite: Sprite): void {
    const { texture } = sprite;
    if (!(texture instanceof RenderTexture)) return;
    sprite.texture = Texture.EMPTY;
    texture.destroy(true);
  }

  private hidePictures(): void {
    this.whole.visible = this.part.visible = false;
    this.partOf = null;
    this.stale = true;
  }

  /** Gives the memory back that the floors beneath took. */
  private drop(): void {
    this.hidePictures();
    for (const s of [this.whole, this.part]) this.free(s);
    this.stack?.destroy({ children: true });
    this.stack = null;
    this.loaded = false;
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    this.drop();
    super.destroy(options);
  }
}
