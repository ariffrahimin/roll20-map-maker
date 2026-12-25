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

const STYLES = Object.keys(WALL_STYLE_LABELS), THICKNESSES = Object.keys(WALL_THICKNESS_LABELS);

/**
 * A wall's look, filling in what maps made before wall styles leave out. A style or thickness not known here counts as
 * left out too, but the wall keeps it: it may come from a newer version, which finds it again after a save.
 */
export function lookOf(w: Pick<Wall, 'style' | 'thickness'>): WallLook {
  const { style, thickness } = w;
  return { style: style && STYLES.includes(style) ? style : 'plain', thickness: thickness && THICKNESSES.includes(thickness) ? thickness : 'standard' };
}

const PLAIN_WIDTHS: Record<WallThickness, number> = { thin: 0.12, standard: 0.24, thick: 0.44 };
const TEXTURED_WIDTHS: Record<WallThickness, number> = { thin: 0.16, standard: 0.32, thick: 0.55 };

/** Drawn wall width in squares. */
export function wallWidth(look: WallLook): number {
  return (look.style === 'plain' ? PLAIN_WIDTHS : TEXTURED_WIDTHS)[look.thickness];
}
