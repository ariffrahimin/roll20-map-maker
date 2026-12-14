import { BufferImageSource, ImageSource, Texture, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { STARTER_TEXTURES, starterImageUrl } from '../assets/starterArt';
import type { AssetId } from '../model/types';

const MISSING_SIZE = 64;

function solidSource(rgba: [number, number, number, number], size = 1): BufferImageSource {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return new BufferImageSource({ resource: data, width: size, height: size, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha' });
}

/** Cache key of an image: only starter art has versions, a user image is the same whatever version is asked for. */
const key = (id: AssetId, version: number) => `${id}#${id.startsWith('starter:') ? version : 0}`;

/**
 * Turns asset ids into GPU textures, caching each version of each one. Unknown or unreadable assets
 * become magenta.
 */
export class TextureCache {
  private cache = new Map<string, Texture>();
  private pending = new Map<string, Promise<Texture>>();
  readonly missing: Texture = new Texture({ source: solidSource([255, 0, 255, 255], MISSING_SIZE) });
  readonly blank: TextureSource = solidSource([255, 255, 255, 255]);

  constructor(private lib: AssetLibrary) {}

  /** Cached texture, or undefined while it is still loading. `version` picks a starter image's version (0-based). */
  peek(id: AssetId, version = 0): Texture | undefined {
    return this.cache.get(key(id, version));
  }

  isMissing(t: Texture): boolean {
    return t === this.missing;
  }

  get(id: AssetId, version = 0): Promise<Texture> {
    const k = key(id, version);
    const hit = this.cache.get(k);
    if (hit) return Promise.resolve(hit);
    let p = this.pending.get(k);
    if (!p) {
      p = this.load(id, version).then((t) => {
        this.cache.set(k, t);
        this.pending.delete(k);
        return t;
      });
      this.pending.set(k, p);
    }
    return p;
  }

  private async load(id: AssetId, version: number): Promise<Texture> {
    if (id.startsWith('starter:')) {
      const url = starterImageUrl(id, version);
      if (!url) return this.missing;
      try {
        const bmp = await createImageBitmap(await (await fetch(url)).blob());
        // Ground textures are drawn far smaller than their 1536 px when zoomed out: mipmaps keep them from shimmering.
        const ground = (STARTER_TEXTURES as readonly string[]).includes(id.slice('starter:'.length));
        const source = new ImageSource({
          resource: bmp, scaleMode: 'linear',
          ...(ground ? { addressMode: 'repeat' as const, autoGenerateMipmaps: true, mipmapFilter: 'linear' as const } : {}),
        });
        return new Texture({ source });
      } catch {
        return this.missing;
      }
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
