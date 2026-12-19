import type { Wall, WallStyle, WallThickness } from './types';

/** A wall's style and thickness. */
export interface WallLook {
  style: WallStyle;
  thickness: WallThickness;
}

/** What new walls are drawn with until another look is chosen. */
export const DEFAULT_WALL_LOOK: Readonly<WallLook> = { style: 'masonry', thickness: 'standard' };

export const WALL_STYLE_LABELS: Record<WallStyle, string> = { plain: 'Plain', masonry: 'Masonry', rough: 'Rough stone', wood: 'Wood', battlement: 'Battlements' };
export const WALL_THICKNESS_LABELS: Record<WallThickness, string> = { thin: 'Thin', standard: 'Standard', thick: 'Thick' };

/** A wall's look, filling in what maps made before wall styles leave out. */
export function lookOf(w: Pick<Wall, 'style' | 'thickness'>): WallLook {
  return { style: w.style ?? 'plain', thickness: w.thickness ?? 'standard' };
}

const PLAIN_WIDTHS: Record<WallThickness, number> = { thin: 0.12, standard: 0.24, thick: 0.44 };
const TEXTURED_WIDTHS: Record<WallThickness, number> = { thin: 0.16, standard: 0.32, thick: 0.55 };

/** Drawn wall width in squares. */
export function wallWidth(look: WallLook): number {
  return (look.style === 'plain' ? PLAIN_WIDTHS : TEXTURED_WIDTHS)[look.thickness];
}
