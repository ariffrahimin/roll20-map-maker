import { BufferImageSource, Texture, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { PROP_PX_PER_SQUARE, STARTER_PROPS, drawProp, type StarterProp } from '../assets/starterProps';
import { STARTER_TEXTURES, generateTexture, type StarterTexture } from '../assets/starterTextures';
import type { AssetId } from '../model/types';

const MISSING_SIZE = 64;

function solidSource(rgba: [number, number, number, number], size = 1): BufferImageSource {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return new BufferImageSource({ resource: data, width: size, height: size, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha' });
}

/** Turns asset ids into GPU textures, caching each one. Unknown or unreadable assets become magenta. */
export class TextureCache {
  private cache = new Map<AssetId, Texture>();
  private pending = new Map<AssetId, Promise<Texture>>();
  readonly missing: Texture = new Texture({ source: solidSource([255, 0, 255, 255], MISSING_SIZE) });
  readonly blank: TextureSource = solidSource([255, 255, 255, 255]);

  constructor(private lib: AssetLibrary) {}

  /** Cached texture, or undefined while it is still loading. */
  peek(id: AssetId): Texture | undefined {
    return this.cache.get(id);
  }

  isMissing(t: Texture): boolean {
    return t === this.missing;
  }

  get(id: AssetId): Promise<Texture> {
    const hit = this.cache.get(id);
    if (hit) return Promise.resolve(hit);
    let p = this.pending.get(id);
    if (!p) {
      p = this.load(id).then((t) => {
        this.cache.set(id, t);
        this.pending.delete(id);
        return t;
      });
      this.pending.set(id, p);
    }
    return p;
  }

  private async load(id: AssetId): Promise<Texture> {
    const kind = id.startsWith('starter:') ? id.slice('starter:'.length) : null;
    if (kind && (STARTER_TEXTURES as readonly string[]).includes(kind)) {
      const size = 256;
      const source = new BufferImageSource({
        resource: new Uint8Array(generateTexture(kind as StarterTexture, size).buffer), width: size, height: size,
        format: 'rgba8unorm', addressMode: 'repeat', scaleMode: 'linear',
      });
      return new Texture({ source });
    }
    if (kind && kind in STARTER_PROPS) {
      const p = STARTER_PROPS[kind as StarterProp];
      const canvas = document.createElement('canvas');
      canvas.width = p.w * PROP_PX_PER_SQUARE;
      canvas.height = p.h * PROP_PX_PER_SQUARE;
      drawProp(canvas.getContext('2d')!, kind as StarterProp);
      return Texture.from(canvas);
    }
    const bytes = this.lib.bytes(id);
    if (!bytes) return this.missing;
    try {
      const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
      const t = Texture.from(bmp);
      t.source.style.addressMode = 'repeat';
      return t;
    } catch {
      return this.missing;
    }
  }
}
