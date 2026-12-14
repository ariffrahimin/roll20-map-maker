// The starter set: 10 ground textures and 15 props, with the prompt for each.
// Ids, footprints and version counts are fixed by the app; see the plan's Global Constraints.

export type Piece = {
  name: string;
  kind: 'texture' | 'prop';
  footprint: { w: number; h: number };
  versions: number;
  key?: 'magenta' | 'green';
  prompt: string;
  edgeToEdge?: boolean;
};

export const MODEL = 'gemini-3-pro-image';

export const STYLE_PROMPT =
  'Hand-painted digital illustration in the style of a premium fantasy tabletop RPG battle map asset: painterly brush strokes, rich but natural colours, soft top-left lighting, subtle texture detail.';

const tex = (name: string, prompt: string): Piece => ({
  name,
  kind: 'texture',
  footprint: { w: 6, h: 6 },
  versions: 1,
  prompt,
});

const prop = (
  name: string,
  footprint: { w: number; h: number },
  versions: number,
  prompt: string,
  extra: Partial<Piece> = {},
): Piece => ({ name, kind: 'prop', footprint, versions, key: 'magenta', prompt, ...extra });

export const PIECES: Piece[] = [
  tex('grass', 'lush meadow grass with scattered small clover, white, yellow and blue flower patches and a few darker tufts'),
  tex('dirt', 'packed brown earth with small pebbles, faint cart ruts, dry cracks and a few sparse weeds'),
  tex('flagstone', 'a floor of irregular grey flagstones with narrow dark mortar joints, worn edges and a little moss'),
  tex('cobblestone', 'small rounded cobblestones in warm grey and brown, tightly packed, with dark gaps and some wear'),
  tex('wood-planks', 'a floor of long brown wooden planks with visible grain, nail heads, knots and scuffs'),
  tex('sand', 'pale golden desert sand with soft wind ripples and a few small pebbles'),
  tex('water', 'shallow clear blue-green water seen from above with gentle ripples, soft caustic light and a little foam'),
  tex('snow', 'fresh white snow with soft blue shadows, wind drifts, a few ice glints and tiny scattered twigs'),
  tex('cave-rock', 'rough dark grey cave floor of broken rock with cracks, small stones and damp patches'),
  tex('mud', 'wet dark brown mud with puddles, churned footprints and a few scattered pebbles'),

  prop('crate', { w: 1, h: 1 }, 2, 'a sturdy wooden storage crate with iron-bound corners, closed lid with visible planks'),
  prop('barrel', { w: 1, h: 1 }, 2, 'a round wooden barrel with iron hoops, closed lid with visible planks, seen from above'),
  prop('table', { w: 2, h: 1 }, 1, 'a long rectangular wooden tavern table with worn planks, bare top'),
  prop('chair', { w: 1, h: 1 }, 1, 'a simple wooden chair with a straight back and a flat seat'),
  prop('bed', { w: 1, h: 2 }, 1, 'a single bed with a wooden frame, a plum purple blanket, a white pillow at the head end and a pink trim', {
    key: 'green',
  }),
  prop('rock', { w: 1, h: 1 }, 3, 'a single grey boulder with lichen patches and cracks, rounded and irregular'),
  prop('tree', { w: 2, h: 2 }, 3, 'a large broad-leaved tree, the full round canopy of layered olive and golden-green leaves with the branches showing through'),
  prop('bush', { w: 1, h: 1 }, 3, 'a round leafy green shrub with a few small white flowers'),
  prop('chest', { w: 1, h: 1 }, 1, 'a wooden treasure chest with brass bands and a lock, closed lid'),
  prop('door-frame', { w: 1, h: 1 }, 1, 'a stone doorway frame, the open passage between two stout side posts and a lintel, wide and flat, no wall around it', {
    edgeToEdge: true,
  }),
  prop('bookshelf', { w: 2, h: 1 }, 1, 'a wide wooden bookshelf filled with leather-bound books and a few scrolls, viewed from above'),
  prop('torch-stand', { w: 1, h: 1 }, 1, 'an iron torch stand with a burning torch and a bright orange flame, viewed from above'),
  prop('well', { w: 1, h: 1 }, 1, 'a round stone well with a wooden crossbeam and a rope, dark water inside'),
  prop('campfire', { w: 1, h: 1 }, 1, 'a small campfire with a ring of stones, charred logs and glowing orange flames'),
  prop('statue', { w: 1, h: 1 }, 1, 'a weathered stone statue of a robed figure on a square plinth, grey marble'),
];

/** Gemini aspect ratio for a piece: square, 16:9 for wide footprints, 9:16 for tall ones. */
export function aspectFor(p: Piece): '1:1' | '16:9' | '9:16' {
  if (p.kind === 'texture') return '1:1';
  if (p.footprint.w > p.footprint.h) return '16:9';
  if (p.footprint.h > p.footprint.w) return '9:16';
  return '1:1';
}

const KEY_WORDS = { magenta: 'magenta (#FF00FF)', green: 'pure green (#00FF00)' } as const;

/** The exact prompt sent to Gemini for a piece (every version alike), and recorded in the manifest. */
export function buildPrompt(p: Piece): string {
  let body: string;
  if (p.kind === 'texture') {
    body =
      `Seamless tileable top-down ground texture of ${p.prompt}. It fills the square edge to edge with even lighting, ` +
      'no vignette, no border and no objects cut off at the edges. The area shown is about six by six battle-map squares, ' +
      'so a clover or flower patch is only about one square wide, a sixth of the image.';
  } else {
    body =
      `${p.prompt[0].toUpperCase()}${p.prompt.slice(1)}, seen from directly above (top-down orthographic view, as on a battle map), ` +
      `centred, on a flat solid ${KEY_WORDS[p.key ?? 'magenta']} background, no cast shadow, nothing else in the image, ` +
      'no text, lettering, numbers or labels.';
    // No version number in the prompt: Gemini painted "Version 1 of 2" into the image.
    if (p.versions > 1) body += ' Give it its own distinct shape and arrangement.';
  }
  return `${STYLE_PROMPT} ${body}`;
}

/** File stem for a piece version: `tree-2` for multi-version pieces, `grass` otherwise. */
export function stemFor(p: Piece, version: number): string {
  return p.versions > 1 ? `${p.name}-${version}` : p.name;
}
