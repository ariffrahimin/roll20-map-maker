// The starter set: 12 ground textures, 4 roof textures, 15 props, 9 building pieces, 19 dungeon props, 25 pieces of furniture and 21 outdoor pieces, with the prompt for each.
// Ids, footprints and version counts are fixed by the app; see the plan's Global Constraints.

export type Piece = {
  name: string;
  kind: 'texture' | 'prop';
  footprint: { w: number; h: number };
  versions: number;
  key?: 'magenta' | 'green';
  prompt: string;
  /** One prompt per version, instead of `prompt`, for versions that show different things (a closed and an open tomb). */
  versionPrompts?: string[];
  edgeToEdge?: boolean;
  /** Pixels per square of the cleaned image (default 256); building pieces are 128. */
  pxPerSquare?: number;
  /** Nothing but green, yellow and brown leaves: what the magenta backdrop coloured at their edges is made green again. */
  leafy?: true;
  /** Painted with the same model in another service; its raw file is saved by hand. */
  service?: 'openart';
  /** A roof texture: pitched roofs are laid in rows, a flat roof is slabs. */
  roof?: 'rows' | 'flat';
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

const roof = (name: string, prompt: string, kind: 'rows' | 'flat' = 'rows'): Piece => ({ ...tex(name, prompt), roof: kind });

/** A building piece: one version, magenta key, 128 px per square. */
const building = (name: string, footprint: { w: number; h: number }, prompt: string): Piece =>
  ({ name, kind: 'prop', footprint, versions: 1, key: 'magenta', prompt, pxPerSquare: 128 });

const prop = (
  name: string,
  footprint: { w: number; h: number },
  versions: number,
  prompt: string,
  extra: Partial<Piece> = {},
): Piece => ({ name, kind: 'prop', footprint, versions, key: 'magenta', prompt, ...extra });

/** A piece of furniture: one version, painted in OpenArt. Those that stand against a wall have their back along the top edge. */
const furniture = (name: string, w: number, h: number, what: string, key: 'magenta' | 'green' = 'magenta'): Piece =>
  prop(name, { w, h }, 1, `${what}, no sides visible`, { key, service: 'openart' });

/** An outdoor piece, painted in OpenArt like the furniture. */
const outdoor = (name: string, w: number, h: number, what: string, extra: Partial<Piece> = {}): Piece =>
  prop(name, { w, h }, 1, what, { service: 'openart', ...extra });

const OVERHEAD = 'seen from directly overhead like a floor plan:';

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
  tex('crypt-floor', 'the floor of an ancient crypt: old worn flat stone slabs of mixed sizes laid tightly, in cold dark grey, cracked and chipped, with pale grey dust and black grime in the thin joints, cool and colourless with no brown, no moss and no plants'),
  tex('solid-rock', 'solid uncut bedrock deep underground: very dark, almost black grey rock with faint cracks and barely visible facets, low contrast, the same everywhere, no loose stones and no floor'),

  roof('roof-thatch', 'thick golden straw thatch, the bundles combed smooth'),
  roof('roof-slate', 'grey slate tiles, overlapping, with slight variations of blue and green grey'),
  roof('roof-wood', 'weathered brown wooden shingles, overlapping, with a little moss'),
  roof('roof-flat', 'flat stone roof slabs with lead seams', 'flat'),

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
  building('cottage', { w: 4, h: 6 }, 'the roof of a small rectangular country cottage: a golden straw thatch hip roof with its ridge running from top to bottom and a small stone chimney'),
  building('house', { w: 6, h: 8 }, 'the roof of a rectangular town house: grey slate tiles on a hip roof with its ridge running from top to bottom and two brick chimneys'),
  building('tavern', { w: 8, h: 12 }, 'the roof of a large rectangular tavern, drawn flat like a floor plan with no perspective and no walls visible: a tall rectangle of weathered wooden shingles on a hip roof, its long ridge running from top to bottom down the middle, short hips at the top and bottom ends, a square stone chimney beside the ridge'),
  building('barn', { w: 6, h: 10 }, 'the roof of a long rectangular farm barn: a weathered wooden plank roof with its ridge running from top to bottom and a little moss'),
  building('windmill', { w: 4, h: 4 }, 'the round thatched cap of a windmill tower: a circular cone of straw thatch with a small wooden hub at its centre, no sails'),
  building('windmill-sails', { w: 10, h: 10 }, 'four wooden lattice windmill sails in an X, joined at a small round hub in the centre, each sail an open wooden lattice frame'),
  building('round-tower', { w: 6, h: 6 }, 'the crenellated top of a round stone castle tower: a circular stone parapet with square merlons around a flagstone roof with a wooden trapdoor'),
  building('square-tower', { w: 6, h: 6 }, 'the crenellated top of a square stone castle tower: a square stone parapet with square merlons around a flagstone roof with a wooden trapdoor'),
  building('gatehouse', { w: 8, h: 6 }, 'the flat rooftop of a castle gatehouse drawn flat like a floor plan with no perspective and no walls visible, filling a 4:3 rectangle: at the left and right two tall rectangular crenellated stone tower tops, each as tall as the whole gatehouse and three eighths of its width, joined across the middle by a narrow crenellated stone walkway; above and below the walkway the gap between the towers is empty background'),

  prop('statue', { w: 1, h: 1 }, 1, 'a weathered grey marble statue of a robed figure on a square plinth, seen straight down from overhead: the square plinth with the hooded head, shoulders and robe of the figure seen from above, no front view'),

  prop('stairs-down', { w: 2, h: 2 }, 1, 'a flight of grey stone stairs going down into the dark, seen from directly overhead like a floor plan: a flat shape with four equal sides and a thin worn stone border, inside it eight straight horizontal steps drawn as parallel bands from the bottom edge to the top edge, light grey at the bottom and each band darker than the one below until the top one is almost black, no perspective, no walls and no sides visible'),
  prop('stairs-up', { w: 2, h: 2 }, 1, 'a flight of grey stone stairs going up, seen from directly overhead like a floor plan: a flat shape with four equal sides, eight straight horizontal steps drawn as parallel bands from the bottom edge to the top edge, dark grey at the bottom and each band lighter than the one below, ending at the top edge in one wide pale stone landing, low stone kerbs down the left and right edges, no perspective, no walls and no sides visible'),
  prop('spiral-stairs', { w: 2, h: 2 }, 1, 'a round spiral staircase of grey stone, seen from directly overhead like a floor plan: a full circle of wedge-shaped steps around a small round central post, the steps getting steadily darker clockwise from pale grey to almost black, inside a thin round stone rim, no perspective, no walls and no sides visible'),
  prop('pillar', { w: 1, h: 1 }, 2, 'a grey stone pillar', {
    versionPrompts: [
      'the top of a round grey stone pillar, seen from directly overhead like a floor plan: a full circle of pale weathered stone with a carved raised ring and a few small cracks, no shaft and no sides visible',
      'the top of a square grey stone pillar, seen from directly overhead like a floor plan: a full square block of pale weathered stone with a carved raised square border and a few small cracks and chips, no shaft and no sides visible',
    ],
  }),
  prop('broken-pillar', { w: 1, h: 2 }, 1, 'a fallen broken grey stone pillar lying on its side on the ground, seen from directly overhead: a long fluted column lying from top to bottom of a tall narrow image, snapped into two pieces with a jagged gap, with a few small chips of stone beside it'),
  prop('sarcophagus', { w: 1, h: 2 }, 2, 'a stone sarcophagus', {
    versionPrompts: [
      'a closed grey stone sarcophagus, seen from directly overhead like a floor plan: a tall narrow rectangular stone lid with a carved robed figure lying on it, arms crossed, head at the top, and a carved border, no sides visible',
      'an open grey stone sarcophagus, seen from directly overhead like a floor plan: a tall narrow rectangular stone coffin with thick stone walls and a dark inside where an old skeleton lies in rags, skull at the top, the cracked lid gone, no outer sides visible',
    ],
  }),
  prop('altar', { w: 2, h: 1 }, 1, 'an old stone altar, seen from directly overhead like a floor plan: a wide rectangular grey stone slab with a carved border, a worn dark red cloth runner across its middle, a bronze bowl in the centre and two short burning candles near the left and right ends, no front face or sides visible'),
  prop('brazier', { w: 1, h: 1 }, 1, 'a round iron brazier seen straight down from directly overhead: a wide circular black iron bowl with a riveted rim and three small feet just showing, filled with glowing red coals and bright orange flames, no side view'),
  prop('rubble', { w: 1, h: 1 }, 3, 'a loose pile of broken grey stone: a few large cracked blocks among many smaller chips and gravel, thinning out towards an irregular edge, all neutral grey, no wall, no bricks in rows and no brown earth'),
  prop('bones', { w: 1, h: 1 }, 3, 'a small scatter of old yellowed bones on the ground: one small skull, some ribs and several long bones lying loosely with gaps between them, all to the same scale, dry and dusty'),
  prop('spiked-pit', { w: 2, h: 2 }, 1, 'an open pit trap, seen from directly overhead like a floor plan: only a deep hole with four equal sides whose thin crumbled grey stone rim reaches the edges of the image, very dark inside, with sixteen large iron spikes in four rows of four, each spike big and clear, seen from straight above as a pale steel four-sided point like a small pyramid that is bright on one side and dark on the other, no floor tiles or ground around the rim, no perspective and no inner walls visible'),
  prop('pressure-plate', { w: 1, h: 1 }, 1, 'a pressure plate trap in a stone floor, seen from directly overhead like a floor plan: one square grey stone slab sunk a little into a thin square stone frame, with a dark worn seam all round it and a faint worn circular carving in its middle, no sides visible'),
  prop('trapdoor', { w: 1, h: 1 }, 1, 'a closed square wooden trapdoor, seen from directly overhead like a floor plan: old brown planks in a thin wooden frame with two black iron strap hinges on the left and an iron ring handle on the right, no sides visible'),
  prop('floor-grate', { w: 1, h: 1 }, 1, 'a square iron floor grate over a drain, seen from directly overhead like a floor plan: thick rusty crossed iron bars in a square stone frame, with solid black darkness between the bars, no background colour showing between the bars'),
  prop('cobweb', { w: 1, h: 1 }, 1, 'a simple cobweb for the corner of a room, seen from directly overhead: a quarter of a round spider web, its centre at the top left corner of the image, a few thick strands spreading from it and curved cross strands between them, all strands thick, solid and plain light grey, no dust, no spider and no frame, the flat background colour showing clean and unshaded through every gap'),
  prop('stalagmites', { w: 1, h: 1 }, 3, 'a small group of five stalagmites, drawn as a map symbol from straight above like the contour lines of small hills on a map: each one a rounded blob of concentric grey brown stone rings with its small pale tip exactly in the middle of its own rings, different sizes, joined by a low rocky base, the cones never leaning and never seen from the side'),
  prop('rock-column', { w: 2, h: 2 }, 1, 'a massive natural rock column in a cave, seen from directly overhead like a floor plan: one large solid roughly round mass of dark grey rock with a craggy uneven outline, cracked ledges and a lighter flat top, filling the image, no side view'),
  prop('crystals', { w: 1, h: 1 }, 2, 'a cluster of glowing ice blue and teal crystals growing from a small patch of dark rock, seen from directly overhead: pointed faceted crystals spreading outwards from the middle, no purple and no pink'),
  prop('mushrooms', { w: 1, h: 1 }, 3, 'a loose group of seven cave mushrooms, seen from straight above: flat round caps of clearly different sizes in brown, tan and cream, each a clean circle with fine lines running out from its centre, a darker middle and a thin pale rim, some overlapping, a little dark earth and moss between them, no pink and no purple, no stems and no side view'),

  furniture('hearth', 2, 1, `a stone fireplace set against a wall, ${OVERHEAD} a low flat U shape of pale grey stone wall tops, one thick wall along the whole top edge and one short thick wall at the left and at the right, and on the floor between them a flat bed of grey ash with three charred logs lying crosswise and glowing orange embers around them, closed at the bottom by one flat grey stone slab, no arch, no mantel, no chimney front, no light spilling outside the stone`),
  furniture('stove', 1, 1, `a cast iron cooking stove, ${OVERHEAD} a square dark grey iron top with two round cooking plates, a copper pan on one of them, a thin glow of embers around the other, and a round flue pipe at the middle of the top edge`),
  furniture('kitchen-counter', 2, 1, `a long wooden kitchen work counter, ${OVERHEAD} a wide rectangle of brown planks holding a cutting board with a knife and a cut loaf of bread, a round clay bowl of green apples and a few carrots, all seen straight down from above and well inside the edge`),
  furniture('cauldron', 1, 1, 'a round black iron cauldron seen straight down from directly overhead: a thick iron rim with two ring handles, filled with bubbling brown stew with bits of vegetables, a wooden ladle resting inside, no legs'),
  furniture('larder-shelf', 2, 1, `a long wooden larder shelf stocked with food, ${OVERHEAD} a wide narrow rectangular wooden frame with a straight back along the top edge, packed with a row of round clay jar lids, round yellow cheeses, tied flour sacks and a string of sausages, all seen straight down from above, no bottles, no front face`),
  furniture('bar-counter', 3, 1, `a long tavern bar counter, ${OVERHEAD} one wide polished rectangle of warm honey brown planks with a darker carved wooden edge all round, and on it, spread out along its length and all seen straight down from above, only four round pewter mugs, each just a circle of ale foam inside a metal rim with a small handle at one side, one round wooden plate of bread and one folded cream cloth, everything well inside the edge, no bottles and nothing drawn from the side`),
  furniture('keg-rack', 2, 1, `three wooden ale kegs lying side by side on a low wooden rack, ${OVERHEAD} each keg a stout barrel lying down with its long side running from the top edge to the bottom edge, brown staves with dark iron hoops, a small brass tap at each bottom end`),
  furniture('long-table', 4, 1, `one very long banquet table, ${OVERHEAD} one very long narrow strip reaching almost to the left and right sides of the image, five times as wide as it is tall, with wide empty background above and below it, made of only two smooth honey brown boards that each run its whole length, inside a darker carved wooden edge all round, bare, no short planks, no plates, no chairs`),
  furniture('round-table', 2, 2, `a large round wooden tavern table, ${OVERHEAD} a full circle cut from six smooth straight honey brown boards lying side by side from left to right, with a thin darker wooden rim, a bare worn top with a few scratches, no rings, no centre boss, no chairs`),
  furniture('bench', 2, 1, `a plain wooden bench, ${OVERHEAD} one narrow wide plank seat, five times as wide as it is tall, of worn brown wood with two dark wooden pegs near each end`),
  furniture('stool', 1, 1, `a small round wooden stool, ${OVERHEAD} a full circle of brown wood with a visible grain, a slightly worn dip in the middle and three dark round pegs where the legs join, no legs visible`),
  furniture('double-bed', 2, 2, `a wide double bed, ${OVERHEAD} a brown wooden frame with a carved headboard as a wooden bar along the top edge, two white pillows side by side below it, a wine red blanket with a gold border, neatly folded back`, 'green'),
  furniture('wardrobe', 2, 1, `a closed wooden wardrobe, ${OVERHEAD} only the flat top of it, a wide rectangle of warm reddish brown boards inside a thick carved and polished cornice of equal width on all four sides, with a folded cream blanket and a round straw hat box lying on it, no knobs, no doors and no front face`),
  furniture('desk', 2, 1, `a writing desk, ${OVERHEAD} a wide rectangle of polished brown wood holding an open book, a sheet of blank parchment with a white quill lying on it, a round ink pot, a round brass candle dish and a rolled scroll, all seen straight down from above`),
  furniture('armchair', 1, 1, `a padded armchair, ${OVERHEAD} a square seat cushion in wine red cloth, a thick curved padded backrest along the top edge and a padded armrest down the left and right sides, with brown wood showing at the front ends of the armrests, open at the bottom edge`, 'green'),
  furniture('throne', 1, 1, `a royal throne, ${OVERHEAD} a square seat with a wine red cushion, a thick carved and gilded wooden backrest along the top edge with a small gold crown shape in its middle, and gilded armrests ending in round knobs, open at the bottom edge`, 'green'),
  furniture('banner', 1, 1, `a heraldic banner on a stand, ${OVERHEAD} a brown wooden crossbar with gold ball ends along the top edge, and hanging from it a wine red cloth laid flat towards the bottom edge, with a gold border, a plain gold lion emblem and a swallow-tailed end`, 'green'),
  furniture('large-rug', 3, 2, `a large rectangular woven rug lying flat, ${OVERHEAD} a wide rectangle with straight edges in wine red with a broad gold and dark blue border of simple repeating diamonds, one large eight-pointed star medallion in gold and dark blue filling the middle and a short fringe along the left and right ends`, 'green'),
  furniture('round-rug', 2, 2, `a round woven rug lying flat, ${OVERHEAD} a perfectly flat full circle of thin cloth, evenly lit with the same brightness from the middle to the edge, a wide plain wine red ring, one thin gold ring and one dark blue ring near the edge, a plain gold star in the middle and a short even cream fringe all round, no shading, not domed`, 'green'),
  furniture('carpet-runner', 1, 3, `a long narrow carpet runner lying flat, ${OVERHEAD} a tall narrow rectangle, three times as tall as it is wide, in wine red with a plain gold stripe along the left and right edges and a short gold fringe at the top and bottom ends`, 'green'),
  furniture('anvil', 1, 1, `a blacksmith's iron anvil on a round wooden stump, ${OVERHEAD} the long flat steel top of the anvil with its pointed horn to the left and a square heel to the right, a hammer lying across it, the round tree stump showing behind it`),
  furniture('forge', 2, 2, `a blacksmith's stone forge set against a wall, ${OVERHEAD} a square block of grey stone with a thick straight back along the top edge, a deep square fire bed in the middle full of glowing orange coals, iron tongs and a poker lying on the stone rim, and leather bellows on the right side pointing at the coals, no light spilling outside the stone`),
  furniture('workbench', 2, 1, `a craftsman's wooden workbench, ${OVERHEAD} a wide rectangle of thick pale golden beech planks, well lit and evenly coloured, with a small wooden vice at the left end, and spread out over its whole length a hand saw, a hammer, two chisels, a wooden plane and a few curled wood shavings`),
  furniture('weapon-rack', 2, 1, `a wooden weapon rack, ${OVERHEAD} a flat shallow tray, a perfect wide rectangle with parallel sides and square corners, a low honey brown wooden rim and dark red cloth inside, with weapons lying flat in it side by side with their points towards the top edge: two swords, an axe, a mace and two short spears, bright steel blades and brown grips`),
  furniture('market-stall', 3, 2, `a market stall, ${OVERHEAD} a wide rectangular cloth awning with straight broad stripes in cream and faded blue running from the top edge to the bottom edge, a scalloped edge along the bottom, with a narrow wooden counter below it showing baskets of apples, bread and green cabbages`),
  outdoor('wooden-bridge', 5, 2, `a sturdy wooden footbridge running from left to right, ${OVERHEAD} a long straight deck of worn warm brown planks laid side by side across it, every plank running from the top edge to the bottom edge, with a simple low handrail of brown beams and square posts along the whole top edge and another along the whole bottom edge, both ends cut off straight, a perfect long rectangle, no water, no river, no banks, no ground, no sides visible`),
  outdoor('stone-bridge', 5, 3, `an old stone road bridge running from left to right, ${OVERHEAD} a broad straight roadway of worn pale grey cobbles, with a low parapet wall of large grey stone blocks along the whole top edge and another along the whole bottom edge, a little moss in the joints, a small square stone pier at each of the four corners, both ends open and cut off straight, a perfect wide rectangle, no arch visible, no water, no river, no banks, no ground, no sides visible`),
  outdoor('jetty', 3, 1, `a small wooden fishing jetty running from left to right, ${OVERHEAD} a long narrow deck of weathered warm brown planks, every plank running from the top edge to the bottom edge, with the round tops of thick wooden posts standing along both long edges and a coil of rope at the right end, no water, no shore, no sides visible`),
  outdoor('rowboat', 1, 3, `an empty wooden rowing boat pointing to the top of the picture, ${OVERHEAD} a long slim hull with a pointed bow at the top and a flat stern at the bottom, its warm brown planked inside in full view, two bench boards across it and two oars lying lengthways inside, no water`),
  outdoor('fence', 2, 1, `a straight piece of rustic wooden farm fence running from left to right, ${OVERHEAD} a chunky horizontal bar of two thick split-log rails of warm brown wood lying directly against each other with no gap, together about one eighth as high as the fence is long, running unbroken from the left edge to the right edge of the picture and cut off flat at both ends, with the round cut tops of two very thick wooden posts, twice as wide as the rails, standing on the line, one a quarter of the way from the left and one a quarter of the way from the right, seen exactly from above so that no sides of the posts show, no front view, no grass`, { edgeToEdge: true }),
  outdoor('gate', 2, 1, `the top edge of a closed wooden farm gate in a fence running from left to right, ${OVERHEAD} one solid chunky horizontal bar of warm brown wood about one eighth as high as it is long, running unbroken from the left edge to the right edge of the picture and cut off flat at both ends, with the square cut tops of two very thick wooden posts standing on the bar, one a quarter of the way from the left and one a quarter of the way from the right, and between the two posts the bar is two thick squared beams meeting end to end in the middle with a dark iron latch plate across the joint and a dark iron hinge strap next to each post, all of it one straight solid bar without any openings, no gate panels, no cross braces, no diagonal boards, seen exactly from above so that no sides show, no front view, no grass`, { edgeToEdge: true }),
  outdoor('signpost', 1, 1, `a wooden crossroads signpost, ${OVERHEAD} the round top of a thick wooden post in the middle, and three plain blank pointed arrow boards of warm brown wood fixed to it, reaching out to the left, to the right and to the lower right, each seen from above lying almost flat, blank boards without any writing, no front view`),
  outdoor('tent', 2, 2, `a small adventurer's ridge tent, closed, ${OVERHEAD} undyed cream canvas pitched over one straight wooden ridge pole that runs from the top edge to the bottom edge through the middle, both ends of the pole poking out a little, two steep roof slopes of cloth falling to the left and to the right, each sewn from three broad strips with visible seams and a few patches, taut folds fanning out from the ridge down to the pegs, a muted wine red trim along the hem, the hem curving inwards between the pegs, eight short guy ropes tied to wooden pegs all round, no open front, no entrance, no inside visible, no front view`, { key: 'green' }),
  outdoor('large-tent', 4, 3, `a large rectangular command pavilion tent, closed, ${OVERHEAD} a wide rectangle of undyed cream canvas with one long straight ridge running from left to right in the middle, the cloth falling in even broad panels to the top edge and to the bottom edge and hipped at both ends, a scalloped muted wine red trim along all four outer edges, short guy ropes with wooden pegs all round, no open front, no entrance, no inside visible, no front view`, { key: 'green' }),
  outdoor('bedroll', 1, 2, `a traveller's bedroll unrolled on the ground, ${OVERHEAD} a tall narrow rectangle of brown leather with a sheepskin lining, a small cream pillow at the top end and a dark blue woollen blanket folded back a little below it, leather straps at the bottom end, no person`),
  outdoor('cart', 2, 3, `an empty two-wheeled wooden farm cart, ${OVERHEAD} a rectangular cart bed of warm brown planks with low side boards, one wooden wheel on the left side and one on the right side seen from above as narrow bars, and two long straight pulling shafts reaching to the top of the picture, no animal, no load, no side view`),
  outdoor('covered-wagon', 2, 4, `a covered travelling wagon, ${OVERHEAD} a tall narrow rectangle: a long arched cover of undyed cream canvas stretched over hoops that show as soft cross ribs, filling most of the length, a small wooden driver's bench and a drawbar at the top end, a strip of brown wooden wagon side and two iron-rimmed wheels seen from above as narrow bars along the left and along the right, no animals, no front view, no side view`),
  outdoor('hay-bale', 1, 1, `one round bale of golden hay standing on its flat end, ${OVERHEAD} a circle of tightly wound pale golden straw in a spiral with a few loose stalks at the rim`),
  outdoor('woodpile', 2, 1, `a stack of chopped firewood, ${OVERHEAD} a wide low heap of short round and split logs lying side by side, all pointing the same way in two long rows, warm brown bark and honey brown cut wood with little contrast between them, two loose logs lying across the top, a slightly uneven outline, no white wood, no axe, no front view`, { key: 'green' }),
  outdoor('pine', 2, 2, '', {
    versions: 2,
    versionPrompts: [
      `a tall pine tree, ${OVERHEAD} a round star of many layered branches reaching out evenly from the tip in the middle, deep forest green needles, the plain natural green of a real pine wood, a little lighter towards the middle and dark green in between, no blue and no teal, a full and nearly round outline with short pointed branch ends all the way round, no trunk visible, no side view`,
      `an old spruce tree, ${OVERHEAD} a round, slightly ragged star of thick layered branches reaching out from the tip in the middle, deep moss green and dark forest green needles, no blue and no teal, with a few brown twigs and cones showing through, a full and nearly round outline with uneven pointed branch ends, no trunk visible, no side view`,
    ],
  }),
  outdoor('dead-tree', 2, 2, `a bare dead tree without any leaves, ${OVERHEAD} crooked grey-brown branches spreading out in all directions from the broken top of the trunk in the middle, forking into thin twigs, a wide and nearly round outline, no side view`),
  outdoor('fallen-log', 3, 1, `a fallen tree trunk lying on its side from left to right, ${OVERHEAD} one long thick straight log with rough brown bark, patches of green moss, a few short broken branch stubs and a jagged broken end on the left, no ground, no front view`),
  outdoor('stump', 1, 1, `the stump of a felled tree, ${OVERHEAD} a round pale brown cut face with growth rings and a crack, a rim of dark rough bark and short roots spreading out all round, cut out like a sticker on a glowing neon green backdrop with fully saturated colour from edge to edge`, { key: 'green' }),
  outdoor('reeds', 1, 1, `a clump of marsh reeds, ${OVERHEAD} many long narrow green and yellow-green blades spreading out in all directions from the middle, with a few brown cattail heads among them, an airy round shape, no water, no side view`),
  outdoor('standing-stone', 1, 1, `the top of a rough ancient standing stone, ${OVERHEAD} only its uneven flat grey top face in view, a lopsided five-sided natural outline with broken chipped edges like a weathered boulder, wider than it is high, a worn spiral carved in the middle, moss and pale lichen in the cracks, no sides, not square, not a tile, no front view, cut out like a sticker on a glowing neon magenta backdrop with fully saturated colour from edge to edge`),
  outdoor('gravestone', 1, 1, `one old gravestone that has fallen over and lies flat on its back, ${OVERHEAD} a tall grey stone slab with a rounded top at the upper end and a straight lower end, its worn face with a simple carved ring cross in full view, chipped edges, a long crack and a little moss, narrower than it is long, no writing, no base, no grave, no ground, no front view`),
];

/** Gemini aspect ratio for a piece: square, 21:9 for long footprints, 16:9 for wide ones, 9:16 for tall ones. */
export function aspectFor(p: Piece): '1:1' | '21:9' | '16:9' | '9:16' {
  if (p.kind === 'texture') return '1:1';
  if (p.footprint.w >= 2.5 * p.footprint.h) return '21:9';
  if (p.footprint.w > p.footprint.h) return '16:9';
  if (p.footprint.h > p.footprint.w) return '9:16';
  return '1:1';
}

/** The size to paint a piece at: 1K is too small for one that is four squares or more long. */
export function resolutionFor(p: Piece): '1K' | '2K' {
  return Math.max(p.footprint.w, p.footprint.h) >= 4 ? '2K' : '1K';
}

const KEY_WORDS = { magenta: 'magenta (#FF00FF)', green: 'pure green (#00FF00)' } as const;

/** The exact prompt sent to Gemini for a piece (its version's own prompt, if it has one), and recorded in the manifest. */
export function buildPrompt(p: Piece, version = 1): string {
  const what = p.versionPrompts?.[version - 1] ?? p.prompt;
  let body: string;
  if (p.roof) {
    const cover = p.roof === 'rows' ? `a roof covering of ${p.prompt}, laid in straight rows that run horizontally across the image` : p.prompt;
    body =
      `Seamless tileable top-down texture of ${cover}. It fills the image edge to edge with even lighting, ` +
      'no vignette, no border and no objects cut off at the edges, and it looks the same near the edges as in the middle. ' +
      'The area shown is about four and a half metres across. No grid and no guide lines of any kind.';
  } else if (p.kind === 'texture') {
    // No "battle-map squares" here: with that wording Gemini painted a square grid over the ground.
    body =
      `Seamless tileable top-down ground texture of ${what}. It fills the image edge to edge with even lighting, ` +
      'no vignette, no border and no objects cut off at the edges, and it looks the same near the edges as in the middle. ' +
      'The area shown is about nine metres across, so a clover or flower patch is about a sixth of the image wide. ' +
      'No grid and no guide lines of any kind.';
  } else {
    body =
      `${what[0].toUpperCase()}${what.slice(1)}, seen from directly above (top-down orthographic view, as on a battle map), ` +
      `centred, on a flat solid ${KEY_WORDS[p.key ?? 'magenta']} background, no cast shadow, nothing else in the image, ` +
      'no text, lettering, numbers or labels.';
    // No version number in the prompt: Gemini painted "Version 1 of 2" into the image.
    if (p.versions > 1 && !p.versionPrompts) body += ' Give it its own distinct shape and arrangement.';
  }
  return `${STYLE_PROMPT} ${body}`;
}

/** File stem for a piece version: `tree-2` for multi-version pieces, `grass` otherwise. */
export function stemFor(p: Piece, version: number): string {
  return p.versions > 1 ? `${p.name}-${version}` : p.name;
}
