/** The app's line icons: 24-unit paths drawn with a 1.7 stroke in the current text colour. */
export type IconName =
  | 'select' | 'paint' | 'walls' | 'rooms' | 'scatter' | 'paths' | 'lights' | 'text' | 'note' | 'grid'
  | 'undo' | 'redo' | 'export' | 'search' | 'chevron-down' | 'chevron-right' | 'plus' | 'more'
  | 'flip' | 'to-front' | 'delete' | 'eye' | 'eye-off' | 'lock' | 'unlock' | 'map' | 'objects' | 'roofs'
  | 'person' | 'packs' | 'gear' | 'help' | 'report' | 'logout';

export const ICON_PATHS: Record<IconName, string> = {
  roofs: 'M2 12L12 4l10 8M5 9.6V20h14V9.6M12 4v16',
  select: 'M4 3l15 7.5-6.5 1.8L10.5 19z',
  paint: 'M18.5 3.5a2.1 2.1 0 013 3L12 16l-3-3zM9 13c-2 0-3.5 1.5-3.5 3.5 0 1.2-.8 2.2-2 2.5 1 .7 2.4 1 3.5 1 2.5 0 4-1.6 4-4z',
  walls: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19',
  rooms: 'M3 3h18v18H3zM12 3v7M12 14v7M3 12h6M15 12h6',
  scatter: 'M6 7m-2 0a2 2 0 104 0a2 2 0 10-4 0M17 6m-2 0a2 2 0 104 0a2 2 0 10-4 0M12 13m-2 0a2 2 0 104 0a2 2 0 10-4 0M6 18m-2 0a2 2 0 104 0a2 2 0 10-4 0M18 18m-2 0a2 2 0 104 0a2 2 0 10-4 0',
  paths: 'M5 21c1-5 6-6 7-10S16 5 19 3',
  lights: 'M12 12m-4 0a4 4 0 108 0a4 4 0 10-8 0M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  text: 'M5 8V4h14v4M12 4v16M8.5 20h7',
  note: 'M5 3h9l5 5v13H5zM14 3v5h5M8.5 12.5h7M8.5 16.5h7',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11',
  redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13',
  export: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  search: 'M11 11m-7 0a7 7 0 1014 0a7 7 0 10-14 0M20 20l-4-4',
  'chevron-down': 'M6 9l6 6 6-6',
  'chevron-right': 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  flip: 'M12 3v18M8 7l-5 5 5 5M16 7l5 5-5 5',
  'to-front': 'M8 8h12v12H8zM4 16V4h12',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 12m-3 0a3 3 0 106 0a3 3 0 10-6 0',
  'eye-off': 'M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4.2M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 005.4-1.6M9.9 9.9a3 3 0 004.2 4.2',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
  unlock: 'M5 11h14v10H5zM8 11V7a4 4 0 017.7-1.5',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  person: 'M12 8m-4 0a4 4 0 108 0a4 4 0 10-8 0M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7',
  packs: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 7m-2 0a2 2 0 104 0a2 2 0 10-4 0M9 17m-2 0a2 2 0 104 0a2 2 0 10-4 0',
  help: 'M12 12m-9 0a9 9 0 1018 0a9 9 0 10-18 0M9.5 9.3a2.6 2.6 0 115 .8c0 1.7-2.5 2-2.5 3.7M12 17h.01',
  report: 'M4 5h16v11H9l-5 4z',
  logout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9',
  objects: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
};

const SVG = 'http://www.w3.org/2000/svg';

/** One icon as an inline SVG, hidden from screen readers (its button carries the label). */
export function icon(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({
    width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: `icon icon-${name}`,
  })) svg.setAttribute(k, v);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICON_PATHS[name]);
  svg.append(path);
  return svg;
}
