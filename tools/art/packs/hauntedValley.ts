// Haunted Valley, the first art pack: original gothic horror art. No names, places or people from published adventures.
import type { Piece } from '../pieces';

const OVERHEAD = 'seen from directly overhead like a floor plan:';
/** What ties the pack together, and to the starter art it stands beside. */
const MOOD = 'muted gothic horror colours, cold greys, black and deep wine red with small touches of old gold';

const ground = (name: string, prompt: string): Piece => ({ name, kind: 'texture', footprint: { w: 6, h: 6 }, versions: 1, prompt });
const thing = (name: string, w: number, h: number, what: string, extra: Partial<Piece> = {}): Piece =>
  ({ name, kind: 'prop', footprint: { w, h }, versions: 1, key: 'green', prompt: `${what}, painted in ${MOOD}, with the glowing neon green backdrop in fully saturated colour touching the edge of the painted thing directly, no white outline and no border around it`, ...extra });

export const HAUNTED_VALLEY: Piece[] = [
  ground('graveyard-ground', 'an old neglected lawn seen from high above, straight down: a fine, dense, even carpet of very short withered grass in cold grey-green and pale straw, the blades so tiny that they read as soft texture, with small blurry patches of dark damp earth and a few very small fallen russet leaves, gloomy and cold, no tall grass, no tufts seen from the side, no big leaves, no puddles, no stones'),
  { ...thing('black-carriage', 2, 4, ''), prompt: `the roof of an elegant black horse-drawn coach without any horses, ${OVERHEAD} a long rounded rectangle of glossy black lacquered wood with thin old gold trim and a wine red centre panel, the driver's black leather bench at the top end, a luggage rack with one strapped trunk at the bottom end, the narrow top edges of two large and two small spoked wheels just showing at the left and right, two small brass lanterns at the front corners, a short wooden shaft at the top, no side view, ${MOOD}` },
  thing('pipe-organ', 3, 2, `a grand church pipe organ, ${OVERHEAD} the top edge is one long straight rectangle of dark carved wood, and inside it, looking straight down into them, two rows of perfectly round open pipe ends like rings of old brass and tarnished silver, large at both ends and small in the middle, only the round rims in view and never the length of a pipe; joined below its middle a smaller flat dark wooden rectangle with two straight rows of ivory and black keys and an open sheet of music lying flat; at the bottom a separate flat wine red cushioned bench; every edge straight and parallel, no perspective, no slanting sides, no legs, no front face`),
];
