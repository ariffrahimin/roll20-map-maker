import type { PathSettings, PathStyle } from './types';

export const PATH_STYLES: Record<Exclude<PathStyle, 'custom'>, PathSettings> = {
  'dirt-road': { style: 'dirt-road', texture: 'starter:dirt', width: 2, edges: 0.5, bank: false },
  'cobblestone-road': { style: 'cobblestone-road', texture: 'starter:cobblestone', width: 2, edges: 0.3, bank: false },
  trail: { style: 'trail', texture: 'starter:dirt', width: 1, edges: 0.7, bank: false },
  river: { style: 'river', texture: 'starter:water', width: 3, edges: 0.5, bank: true },
  stream: { style: 'stream', texture: 'starter:water', width: 1, edges: 0.6, bank: true },
};

export const PATH_STYLE_LABELS: Record<PathStyle, string> = {
  'dirt-road': 'Dirt road',
  'cobblestone-road': 'Cobblestone road',
  trail: 'Trail',
  river: 'River',
  stream: 'Stream',
  custom: 'Custom',
};

/** A fresh copy of the Dirt road defaults; never share the object. */
export function defaultPathSettings(): PathSettings {
  return { ...PATH_STYLES['dirt-road'] };
}

export const WIDTH_RANGE = { min: 0.25, max: 8, step: 0.25 };
export const EDGES_RANGE = { min: 0, max: 1 };
export const MAX_PATH_POINTS = 500;
/** Squares a path point may lie outside the map: the editor clamps to it and the loader rejects beyond it. */
export const PATH_POINT_MARGIN = 1000;

/** `p` limited to the margin around a width x height map. */
export function clampPathPoint(p: { x: number; y: number }, width: number, height: number): { x: number; y: number } {
  const m = PATH_POINT_MARGIN;
  return { x: Math.max(-m, Math.min(width + m, p.x)), y: Math.max(-m, Math.min(height + m, p.y)) };
}

/** Lengths in squares unless noted. */
export const PATH_LOOK = {
  softEdge: 0.2,
  softEdgeFrac: 0.25,
  raggedFrac: 0.25,
  bankWidth: 0.35,
  bankFrac: 0.25,
  bankDarken: 0.35,
  missingColor: 0x808080,
};

/** How far from the centre line a path is drawn (and clicks hit): half the width, the ragged edge and half the fade. */
export function pathHitExtent(p: { width: number; edges: number }): number {
  return p.width / 2 + pathRagged(p) + pathSoft(p) / 2;
}

/** How far a path's edge wanders in and out, in squares. */
export const pathRagged = (p: { width: number; edges: number }): number => p.edges * p.width * PATH_LOOK.raggedFrac;
/** Width of the fade from ground to path, in squares. */
export const pathSoft = (p: { width: number }): number => Math.min(PATH_LOOK.softEdge, p.width * PATH_LOOK.softEdgeFrac);

/** The style whose four settings match, else `custom`. */
export function styleOf(s: Omit<PathSettings, 'style'>): PathStyle {
  for (const [id, p] of Object.entries(PATH_STYLES)) {
    if (p.texture === s.texture && p.width === s.width && p.edges === s.edges && p.bank === s.bank) return id as PathStyle;
  }
  return 'custom';
}

/** What a road or river is called where a GM sees it. */
export const pathName = (p: { style: PathStyle }): string => (p.style === 'custom' ? 'Road or river' : PATH_STYLE_LABELS[p.style]);
