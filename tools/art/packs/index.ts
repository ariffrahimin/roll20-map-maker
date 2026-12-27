import type { Piece } from '../pieces';
import { HAUNTED_VALLEY } from './hauntedValley';

/** Art packs by id: painted like the starter art, but downloaded by the GM instead of shipping with the app. */
export const PACKS: Record<string, Piece[]> = { 'haunted-valley': HAUNTED_VALLEY };
