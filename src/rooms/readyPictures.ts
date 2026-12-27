/** The ready-made rooms' pictures, made by tools/rooms/pictures.mjs. */
const urls = import.meta.glob('../assets/rooms/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** The URL of a ready-made room's picture, or undefined if it has none. */
export function readyPicture(id: string): string | undefined {
  return urls[`../assets/rooms/${id}.webp`];
}
