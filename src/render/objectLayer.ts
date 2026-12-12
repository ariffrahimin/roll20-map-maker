import { Container, Sprite } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import type { MapDoc, PlacedObject } from '../model/types';
import type { TextureCache } from './textures';

/** Size in squares of an object at scale 1; unknown assets are one square. */
export function objectFootprint(o: PlacedObject, lib: AssetLibrary): { w: number; h: number } {
  const meta = lib.get(o.asset);
  if (!meta) return { w: o.scale, h: o.scale };
  return { w: (meta.width / meta.pxPerSquare) * o.scale, h: (meta.height / meta.pxPerSquare) * o.scale };
}

/** Placed objects as sprites, drawn in grid units and sorted by z. */
export class ObjectLayer extends Container {
  private sprites = new Map<string, Sprite>();
  private pending = new Set<Promise<unknown>>();

  constructor(private lib: AssetLibrary, private textures: TextureCache) {
    super({ sortableChildren: true });
  }

  sync(doc: MapDoc): void {
    const seen = new Set<string>();
    for (const o of doc.objects) {
      seen.add(o.id);
      let s = this.sprites.get(o.id);
      if (!s) {
        s = new Sprite();
        s.anchor.set(0.5);
        this.sprites.set(o.id, s);
        this.addChild(s);
      }
      const known = this.lib.get(o.asset) !== undefined;
      const tex = known ? this.textures.peek(o.asset) : this.textures.missing;
      if (tex) s.texture = tex;
      else {
        s.texture = this.textures.missing;
        s.visible = false;
        const p = this.textures.get(o.asset).then(() => this.sync(doc));
        this.pending.add(p);
        void p.finally(() => this.pending.delete(p));
      }
      if (tex) s.visible = true;
      const { w, h } = objectFootprint(o, this.lib);
      s.scale.set((w / s.texture.width) * (o.flipX ? -1 : 1), h / s.texture.height);
      s.position.set(o.pos.x, o.pos.y);
      s.angle = o.rotation;
      s.zIndex = o.z;
    }
    for (const [id, s] of this.sprites) {
      if (seen.has(id)) continue;
      s.destroy();
      this.sprites.delete(id);
    }
  }

  /** Resolves once every texture requested so far has loaded. */
  async settled(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending]);
  }
}
