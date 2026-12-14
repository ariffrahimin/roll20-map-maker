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
  tex('grass', 'lush deep-green meadow grass with a few large clumps of clover and small white, yellow, blue and violet flowers, each clump about one sixth of the image across, spread evenly'),
  tex('dirt', 'packed brown earth with small pebbles, faint cart ruts, dry cracks and a few sparse weeds'),
  tex('flagstone', 'a floor of irregular grey flagstones with narrow dark mortar joints, worn edges and a little moss'),
  tex('cobblestone', 'small rounded cobblestones in warm grey and brown, tightly packed, with dark gaps and some wear'),
  tex('wood-planks', 'a floor of long brown wooden planks with visible grain, nail heads, knots and scuffs, evenly lit with no cast shadows or dappled light'),
  tex('sand', 'pale golden desert sand with soft wind ripples and a few small pebbles'),
  tex('water', 'an even expanse of shallow clear blue-green water over a sandy bed, seen from above with gentle ripples and soft caustic light, the same everywhere, no shoreline, no rocks or plants'),
  tex('snow', 'fresh white snow with soft blue shadows, wind drifts, a few ice glints and tiny scattered twigs'),
  tex('cave-rock', 'rough dark grey cave floor of broken rock with cracks, small stones and damp patches, an even floor with no walls or boulders'),
  tex('mud', 'smooth, glossy wet dark brown mud with a few shallow puddles catching the light, soft churned ruts and a few pebbles, no plants'),

  prop('crate', { w: 1, h: 1 }, 2, 'a sturdy wooden storage crate with iron-bound corners, seen only as its square closed lid of planks, no sides of the crate visible'),
  prop('barrel', { w: 1, h: 1 }, 2, 'an upright wooden barrel seen straight down onto its round lid, a circle of planks inside iron hoops, no side of the barrel visible'),
  prop('table', { w: 2, h: 1 }, 1, 'a long rectangular wooden tavern table with worn planks, bare top'),
  prop('chair', { w: 1, h: 1 }, 1, 'a simple wooden chair as drawn on a fantasy battle map, seen from directly overhead like a floor plan: a square wooden seat, with the straight backrest seen from above as a thin wooden bar along its top edge, no legs or sides visible'),
  prop('bed', { w: 1, h: 2 }, 1, 'a single bed with a wooden frame, a plum purple blanket, a white pillow at the head end and a pink trim', {
    key: 'green',
  }),
  prop('rock', { w: 1, h: 1 }, 3, 'a single grey boulder with lichen patches and cracks, rounded and irregular'),
  prop('tree', { w: 2, h: 2 }, 3, 'a large broad-leaved tree, the full round canopy of layered olive and golden-green leaves with the branches showing through'),
  prop('bush', { w: 1, h: 1 }, 3, 'a round leafy green shrub with a few small white flowers'),
  prop('chest', { w: 1, h: 1 }, 1, 'a closed wooden treasure chest seen from directly overhead like a floor plan: a flat rectangle of lid planks crossed by brass bands, with a small brass lock plate on the bottom edge, no front or sides visible'),
  prop('door-frame', { w: 1, h: 1 }, 1, 'a stone doorway seen straight down as on a floor plan: two square stone door posts at the far left and right joined by a worn stone threshold, a long narrow horizontal shape, no wall around it', {
    edgeToEdge: true,
  }),
  prop('bookshelf', { w: 2, h: 1 }, 1, 'a long wooden bookshelf seen from directly overhead like a floor plan: a narrow rectangular wooden frame packed with a row of books whose colourful top edges face up, and a few rolled scrolls, no front face or shelves visible'),
  prop('torch-stand', { w: 1, h: 1 }, 1, 'an iron torch stand seen straight down from above: a round iron base ring and bracket with a burning torch at the centre, its bright orange flame seen from overhead as a round glow, no side view'),
  prop('well', { w: 1, h: 1 }, 1, 'a round stone well with a wooden crossbeam and a rope, dark water inside'),
  prop('campfire', { w: 1, h: 1 }, 1, 'a small campfire with a ring of stones, charred logs and glowing orange flames'),
  prop('statue', { w: 1, h: 1 }, 1, 'a weathered grey marble statue of a robed figure on a square plinth, seen straight down from overhead: the square plinth with the hooded head, shoulders and robe of the figure seen from above, no front view'),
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
    // No "battle-map squares" here: with that wording Gemini painted a square grid over the ground.
    body =
      `Seamless tileable top-down ground texture of ${p.prompt}. It fills the image edge to edge with even lighting, ` +
      'no vignette, no border and no objects cut off at the edges, and it looks the same near the edges as in the middle. ' +
      'The area shown is about nine metres across, so a clover or flower patch is about a sixth of the image wide. ' +
      'No grid and no guide lines of any kind.';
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
