/** The cards' pictures of the templates, made by tools/templates/thumbs.mjs. */
const urls = import.meta.glob('../assets/templates/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** The URL of a template's picture, or undefined if it has none. */
export function templateThumb(id: string): string | undefined {
  return urls[`../assets/templates/${id}.webp`];
}
