/** Largest side (device pixels) an area's cache texture may have, whatever the GPU allows. */
const MAX_CACHE_SIDE = 8192;

/** The side limit for cache textures: the GPU's maximum texture size, capped at 8192 (8192 when unknown). */
export function textureSideLimit(maxTextureSize: number | undefined): number {
  return Math.min(maxTextureSize && maxTextureSize > 0 ? maxTextureSize : MAX_CACHE_SIDE, MAX_CACHE_SIDE);
}

/**
 * Whether an area is worth drawing into one texture: its picture at this zoom has no more
 * pixels than the screen, and its longer side (in device pixels) fits a texture. PixiJS rounds
 * each side of a pooled texture up to a power of two, so a long thin strip can need a texture
 * past what the GPU supports even when its pixel count is small.
 */
export function shouldCache(a: {
  /** Bounding box of the props, in squares. */
  width: number;
  height: number;
  zoom: number;
  /** The renderer's device pixel ratio. */
  resolution: number;
  screenPixels: number;
  maxTextureSize?: number;
}): boolean {
  if (!(a.width > 0 && a.height > 0)) return false;
  if (a.width * a.height * a.zoom * a.zoom > a.screenPixels) return false;
  return Math.max(a.width, a.height) * a.zoom * a.resolution <= textureSideLimit(a.maxTextureSize);
}
