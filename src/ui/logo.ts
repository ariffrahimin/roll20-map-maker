/** Cartogrim's sign: a round tower seen from above, whose open door makes it a C, with a light inside. */
const WALL = 'M70.3 67.0L87.5 81.5A49 49 0 0 1 65.9 96.4L62.9 87.8A40 40 0 0 1 41.5 89.1L39.6 97.9A49 49 0 0 1 16.4 85.6L22.6 79.1A40 40 0 0 1 11.5 60.7L2.8 63.1A49 49 0 0 1 2.8 36.9L11.5 39.3A40 40 0 0 1 22.6 20.9L16.4 14.4A49 49 0 0 1 39.6 2.1L41.5 10.9A40 40 0 0 1 62.9 12.2L65.9 3.6A49 49 0 0 1 87.5 18.5L70.3 33.0A26.5 26.5 0 1 0 70.3 67.0z';
const LIGHT = 'M50.0 32.0L54.2 45.8L68.0 50.0L54.2 54.2L50.0 68.0L45.8 54.2L32.0 50.0L45.8 45.8z';
const SVG = 'http://www.w3.org/2000/svg';

/** The sign as an inline SVG, hidden from screen readers: the name stands beside it. The wall takes the text colour. */
export function logo(size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  // Its open side weighs less than its wall: this is the middle the eye sees.
  for (const [k, v] of Object.entries({ width: String(size), height: String(size), viewBox: '-6 0 100 100', fill: 'currentColor', 'aria-hidden': 'true', class: 'logo' })) svg.setAttribute(k, v);
  for (const [d, part] of [[WALL, 'logo-wall'], [LIGHT, 'logo-light']]) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', part);
    svg.append(path);
  }
  return svg;
}
