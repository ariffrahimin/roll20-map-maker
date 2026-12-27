import { BufferImageSource, ImageSource, Texture, type TextureSource } from 'pixi.js';
import type { AssetLibrary } from '../assets/library';
import { castsShadow, isPackArt } from '../assets/artRules';
import { STARTER_ROOF_TEXTURES, STARTER_TEXTURES, starterImageUrl } from '../assets/starterArt';
import type { AssetId } from '../model/types';
import { silhouette } from './propShadows';

const MISSING_SIZE = 64;

function solidSource(rgba: [number, number, number, number], size = 1): BufferImageSource {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return new BufferImageSource({ resource: data, width: size, height: size, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha' });
}

/** Cache key of an image: starter and pack art have versions, a user image is the same whatever version is asked for. */
const key = (id: AssetId, version: number) => `${id}#${id.startsWith('starter:') || isPackArt(id) ? version : 0}`;

/**
 * Turns asset ids into GPU textures, caching each version of each one. Unknown or unreadable assets
 * become magenta.
 */
export class TextureCache {
  private cache = new Map<string, Texture>();
  private pending = new Map<string, Promise<Texture>>();
  private shadows = new Map<string, Texture | null>();
  private pendingShadows = new Map<string, Promise<Texture | null>>();
  readonly missing: Texture = new Texture({ source: solidSource([255, 0, 255, 255], MISSING_SIZE) });
  readonly blank: TextureSource = solidSource([255, 255, 255, 255]);
  /** How many textures have been asked for so far. A drawing that asks for one is not ready until it has settled again. */
  asked = 0;

  /** `onArrive` hears of each picture that is ready: what draws it does so in the same moment. */
  constructor(private lib: AssetLibrary, private onArrive: () => void = () => {}) {}

  /** Cached texture, or undefined while it is still loading. `version` picks a starter or pack image's version (0-based). */
  peek(id: AssetId, version = 0): Texture | undefined {
    return this.cache.get(key(id, version));
  }

  isMissing(t: Texture): boolean {
    return t === this.missing;
  }

  get(id: AssetId, version = 0): Promise<Texture> {
    this.asked++;
    const k = key(id, version);
    const hit = this.cache.get(k);
    if (hit) return Promise.resolve(hit);
    let p = this.pending.get(k);
    if (!p) {
      p = this.load(id, version).then((t) => {
        // Forgotten on the way: another picture has this id now.
        if (this.pending.get(k) !== p) return this.get(id, version);
        this.cache.set(k, t);
        this.pending.delete(k);
        this.onArrive();
        return t;
      });
      this.pending.set(k, p);
    }
    return p;
  }

  /**
   * Cached shadow texture of a prop's version: null when the asset casts no shadow (see
   * `castsShadow`, or its image is missing), undefined while it is still being made.
   */
  peekShadow(id: AssetId, version = 0): Texture | null | undefined {
    if (!castsShadow(id)) return null;
    return this.shadows.get(key(id, version));
  }

  /**
   * A prop's shadow: its silhouette, blurred, black at 50% and padded by the blur radius
   * (see `silhouette`), made once per image. Null for any other asset.
   */
  shadow(id: AssetId, version = 0): Promise<Texture | null> {
    this.asked++;
    if (!castsShadow(id)) return Promise.resolve(null);
    const k = key(id, version);
    const hit = this.shadows.get(k);
    if (hit !== undefined) return Promise.resolve(hit);
    let p = this.pendingShadows.get(k);
    if (!p) {
      p = this.get(id, version).then((t) => {
        let made: Texture | null = null;
        // A prop's texture holds the ImageBitmap it was loaded from. No shadow if it is missing or can't be read.
        if (!this.isMissing(t)) {
          try {
            made = silhouetteTexture(t.source.resource as ImageBitmap);
          } catch {
            made = null;
          }
        }
        if (this.pendingShadows.get(k) !== p) return this.shadow(id, version);
        this.shadows.set(k, made);
        this.pendingShadows.delete(k);
        this.onArrive();
        return made;
      });
      this.pendingShadows.set(k, p);
    }
    return p;
  }

  /** Lets go of these pictures and their shadows: the library has others for them now. Says whether there were any. */
  forget(ids: Iterable<AssetId>): boolean {
    const gone = new Set(ids);
    let any = false;
    for (const kept of [this.cache, this.pending, this.shadows, this.pendingShadows]) {
      for (const k of [...kept.keys()]) if (gone.has(k.slice(0, k.lastIndexOf('#')))) any = kept.delete(k);
    }
    return any;
  }

  private async load(id: AssetId, version: number): Promise<Texture> {
    if (id.startsWith('starter:')) {
      const url = starterImageUrl(id, version);
      if (!url) return this.missing;
      try {
        const bmp = await createImageBitmap(await (await fetch(url)).blob());
        const kind = id.slice('starter:'.length);
        const ground = (STARTER_TEXTURES as readonly string[]).includes(kind) || (STARTER_ROOF_TEXTURES as readonly string[]).includes(kind);
        return painted(bmp, ground);
      } catch {
        return this.missing;
      }
    }
    const bytes = this.lib.bytes(id, isPackArt(id) ? version : 0);
    if (!bytes) return this.missing;
    try {
      const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
      if (isPackArt(id)) return painted(bmp, this.lib.get(id)?.category !== 'object');
      const t = Texture.from(bmp);
      t.source.style.addressMode = 'repeat';
      return t;
    } catch {
      return this.missing;
    }
  }
}

/**
 * Starter and pack art is drawn far smaller than its 256 px per square when zoomed out: mipmaps keep ground
 * textures from shimmering and props from sparkling. Ground textures tile; props are clamped.
 */
function painted(resource: ImageBitmap, tiles: boolean): Texture {
  return new Texture({ source: new ImageSource({ resource, scaleMode: 'linear', autoGenerateMipmaps: true, mipmapFilter: 'linear', addressMode: tiles ? 'repeat' : 'clamp-to-edge' }) });
}

function silhouetteTexture(img: ImageBitmap): Texture {
  const s = silhouette(img);
  return new Texture({
    source: new BufferImageSource({ resource: s.data, width: s.width, height: s.height, format: 'rgba8unorm', alphaMode: 'premultiplied-alpha', scaleMode: 'linear' }),
  });
}
