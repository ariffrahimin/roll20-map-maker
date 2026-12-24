import { Container, Sprite } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { MapDoc, PlacedObject } from '../model/types';
import { versionOf } from '../model/variants';
import { dressShadow } from './propShadows';
import type { TextureCache } from './textures';

/** Size in squares of an object at its scale; unknown assets are `scale` squares. */
export function objectFootprint(o: Pick<PlacedObject, 'asset' | 'scale'>, lib: AssetLibrary): { w: number; h: number } {
  const meta = lib.get(o.asset);
  if (!meta) return { w: o.scale, h: o.scale };
  return { w: (meta.width / meta.pxPerSquare) * o.scale, h: (meta.height / meta.pxPerSquare) * o.scale };
}

/**
 * Point a sprite (anchored at its centre) at a prop's texture and size, position and angle.
 * Unknown assets show the magenta "missing" texture. Returns a promise when the texture is still
 * loading: the sprite stays hidden until the caller dresses it again once that resolves.
 */
export function dressSprite(
  s: Sprite, o: Pick<PlacedObject, 'asset' | 'pos' | 'rotation' | 'scale' | 'flipX'>, lib: AssetLibrary, textures: TextureCache, version = 0,
): Promise<unknown> | null {
  const known = lib.get(o.asset) !== undefined;
  const tex = known ? textures.peek(o.asset, version) : textures.missing;
  s.texture = tex ?? textures.missing;
  s.visible = tex !== undefined;
  const { w, h } = objectFootprint(o, lib);
  s.scale.set((w / s.texture.width) * (o.flipX ? -1 : 1), h / s.texture.height);
  s.position.set(o.pos.x, o.pos.y);
  s.angle = o.rotation;
  return tex ? null : textures.get(o.asset, version);
}

/** Placed objects as sprites, drawn in grid units and sorted by z, over their shadows. */
export class ObjectLayer extends Container {
  private sprites = new Map<string, Sprite>();
  /** Every object's shadow, beneath all the objects. */
  private shadowLayer = new Container();
  /** The shadow sprite of each object that casts one, by object id. */
  private shadows = new Map<string, Sprite>();
  private pending = new Set<Promise<unknown>>();
  /** Texture loads a re-sync is already queued for. */
  private waiting = new Set<Promise<unknown>>();
  /** The map and objects last synced, which a queued re-sync draws. */
  private doc: MapDoc | null = null;
  private objects: PlacedObject[] = [];

  constructor(private lib: AssetLibrary, private textures: TextureCache) {
    super({ sortableChildren: true });
    this.shadowLayer.zIndex = Number.MIN_SAFE_INTEGER;
    this.addChild(this.shadowLayer);
  }

  /** Draws `objects` (by default all the map's; a layer passes its own). */
  sync(doc: MapDoc, objects: PlacedObject[] = doc.objects): void {
    this.doc = doc;
    this.objects = objects;
    const seen = new Set<string>();
    for (const o of objects) {
      seen.add(o.id);
      let s = this.sprites.get(o.id);
      if (!s) {
        s = new Sprite();
        s.anchor.set(0.5);
        this.sprites.set(o.id, s);
        this.addChild(s);
      }
      const version = versionOf(o.asset, o.id, o.variant);
      const loading = dressSprite(s, o, this.lib, this.textures, version);
      this.resyncAfter(loading);
      this.resyncAfter(this.dressShadow(o, s, version));
      s.zIndex = o.z;
    }
    for (const [id, s] of this.sprites) {
      if (seen.has(id)) continue;
      s.destroy();
      this.sprites.delete(id);
      this.dropShadow(id);
    }
  }

  /**
   * Queue a re-sync for when a texture load ends. One re-sync per load, not one per object waiting
   * for it: each re-sync re-dresses every object, so one per object grows without bound while
   * several textures load at once.
   */
  private resyncAfter(loading: Promise<unknown> | null): void {
    if (!loading || this.waiting.has(loading)) return;
    this.waiting.add(loading);
    const p = loading.then(() => {
      this.waiting.delete(loading);
      if (!this.destroyed) this.sync(this.doc!, this.objects);
    });
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  /** Dress the shadow of object `o` (drawn by sprite `s`), if it casts one; returns a load to wait for, as `dressSprite` does. */
  private dressShadow(o: PlacedObject, s: Sprite, version: number): Promise<unknown> | null {
    if (!this.lib.get(o.asset) || this.textures.peekShadow(o.asset, version) === null) {
      this.dropShadow(o.id);
      return null;
    }
    let sh = this.shadows.get(o.id);
    if (!sh) {
      sh = new Sprite();
      sh.anchor.set(0.5);
      this.shadows.set(o.id, sh);
      this.shadowLayer.addChild(sh);
    }
    return dressShadow(sh, o, objectFootprint(o, this.lib), this.textures, version, s.visible);
  }

  private dropShadow(id: string): void {
    this.shadows.get(id)?.destroy();
    this.shadows.delete(id);
  }

  /** Resolves once every texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }
}
