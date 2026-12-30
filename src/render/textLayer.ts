import { CanvasSource, Container, Sprite, Texture } from 'pixi.js';
import { namesOf, notesOf, noteBox } from '../model/texts';
import type { MapDoc, Vec2 } from '../model/types';
import { lettersMissing, loadLetters, nameBox, paintName, paintNumber, textsShown } from './letters';
import type { PathView } from './pathLayer';

/** Pixels a square that a text is painted with: steps of two, so that not every zoom paints it anew. */
const FINEST = 1024, COARSEST = 16;
/** What is outside the view keeps no picture finer than this. */
const RESTING = 128;
/** The longest side of a text's picture; how long a frame may paint them (ms), and how many pixels, as those go to the graphics card. */
const MAX_SIDE = 4096, FRAME_MS = 4, FRAME_PIXELS = 200_000;

interface Drawn {
  sprite: Sprite;
  /** All that its picture shows, and what the picture there is shows. */
  look: string;
  painted: string | null;
  /** Pixels a square of its picture. */
  scale: number;
  box: { w: number; h: number };
  paint(ctx: CanvasRenderingContext2D): void;
}

/** The names, and above them the numbers of the notes, on the screen. An export paints them by itself (see `paintTexts`). */
export class TextLayer extends Container {
  private lists = { names: new Container(), notes: new Container() };
  private drawn = new Map<string, Drawn>();
  private loading: Promise<void> | null = null;
  private doc: MapDoc | null = null;

  /** `onLoaded`: letters have come, so that sizes are known and there is something to draw. */
  constructor(private onLoaded: () => void) {
    super();
    this.addChild(this.lists.names, this.lists.notes);
  }

  sync(doc: MapDoc): void {
    this.doc = doc;
    this.lists.names.visible = textsShown(doc, 'names');
    this.lists.notes.visible = textsShown(doc, 'notes');
    const live = new Set<string>();
    for (const n of this.lists.names.visible ? namesOf(doc) : []) {
      live.add(n.id);
      this.place('names', n.id, n.pos, n.rotation, `${n.letters} ${n.size} ${n.color} ${n.text}`, () => nameBox(n), (ctx) => paintName(ctx, n));
    }
    for (const n of this.lists.notes.visible ? notesOf(doc) : []) {
      live.add(n.id);
      this.place('notes', n.id, n.pos, 0, String(n.number), () => noteBox(n.number), (ctx) => paintNumber(ctx, n.number));
    }
    for (const [id, d] of this.drawn) if (!live.has(id)) this.drop(id, d);
    if (live.size && lettersMissing(doc)) this.load(doc);
  }

  /** Paints what the view needs anew. False: there is more to paint in the next frame. */
  sharpen({ scale, x, y, width, height, resolution }: Pick<PathView, 'scale' | 'x' | 'y' | 'width' | 'height' | 'resolution'>): boolean {
    if (this.loading || !this.drawn.size) return true;
    let pixels = 0;
    const from = performance.now(), wanted = Math.min(FINEST, Math.max(COARSEST, 2 ** Math.ceil(Math.log2(scale * resolution))));
    const todo: { d: Drawn; to: number; urgent: boolean }[] = [];
    for (const d of this.drawn.values()) {
      const r = Math.hypot(d.box.w, d.box.h) / 2, at = d.sprite.position, sx = at.x * scale + x, sy = at.y * scale + y, reach = r * scale;
      const seen = sx + reach > 0 && sy + reach > 0 && sx - reach < width && sy - reach < height;
      const most = MAX_SIDE / Math.max(d.box.w, d.box.h), stale = d.painted !== d.look;
      const to = Math.min(most, seen ? wanted : Math.min(d.painted === null ? 0 : d.scale, RESTING));
      if (to && (stale ? seen || d.painted !== null : to !== d.scale)) todo.push({ d, to, urgent: stale && seen });
    }
    todo.sort((a, b) => Number(b.urgent) - Number(a.urgent));
    for (const [i, { d, to }] of todo.entries()) {
      if (i && (pixels > FRAME_PIXELS || performance.now() - from > FRAME_MS)) return false;
      pixels += d.box.w * d.box.h * to * to;
      this.paint(d, to);
    }
    return true;
  }

  async settled(): Promise<void> {
    while (this.loading) await this.loading;
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    for (const [id, d] of this.drawn) this.drop(id, d);
    this.doc = null;
    super.destroy(options);
  }

  private place(list: 'names' | 'notes', id: string, pos: Vec2, rotation: number, look: string, box: () => Drawn['box'], paint: Drawn['paint']): void {
    let d = this.drawn.get(id);
    if (!d) {
      d = { sprite: new Sprite({ texture: Texture.EMPTY, anchor: 0.5 }), look: '', painted: null, scale: 0, box: { w: 0, h: 0 }, paint };
      this.drawn.set(id, d);
    }
    // In the order of the map, so that the same one lies on top in a picture.
    this.lists[list].addChild(d.sprite);
    d.sprite.position.set(pos.x, pos.y);
    d.sprite.angle = rotation;
    d.look = look;
    d.box = box();
    d.paint = paint;
  }

  private paint(d: Drawn, scale: number): void {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(d.box.w * scale));
    canvas.height = Math.max(1, Math.ceil(d.box.h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, scale);
    d.paint(ctx);
    this.free(d);
    d.sprite.texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: 'linear' }) });
    d.sprite.scale.set(1 / scale);
    d.painted = d.look;
    d.scale = scale;
  }

  private free(d: Drawn): void {
    const old = d.sprite.texture;
    if (old !== Texture.EMPTY) old.destroy(true);
  }

  private drop(id: string, d: Drawn): void {
    this.drawn.delete(id);
    this.free(d);
    d.sprite.destroy();
  }

  private load(doc: MapDoc): void {
    if (this.loading) return;
    this.loading = loadLetters(doc).then(() => {
      this.loading = null;
      if (!this.doc) return;
      // The letters of before may have been the computer's own.
      for (const d of this.drawn.values()) d.painted = d.painted === null ? null : '';
      this.sync(this.doc);
      if (!this.loading) this.onLoaded();
    });
  }
}
