import type { App } from '../app';
import { renderMapImage } from '../export/imageExport';
import { lossesOf, sameChange, sidesOf, type Keep, type SizeChange } from '../model/mapSize';
import { MAX_MAP_SIDE, MIN_MAP_SIDE, type MapDoc } from '../model/types';
import type { Sides } from '../model/wallClip';
import { numberField, showDialog, sizeProblem } from './dialogs';
import { h } from './dom';
import { floorLossText, lossText, sidesText, sizeNote } from './mapSizeText';
import { THEMES, type ThemeTokens } from './theme';

/** Row by row: a choice's column is what stays put across, its row what stays put down (see Keep). */
const KEEP_NAMES = ['Top left', 'Top', 'Top right', 'Left', 'Middle', 'Right', 'Bottom left', 'Bottom', 'Bottom right'];

/** The picture's size on screen, and the space kept free around the map in it. */
const PICTURE_W = 320;
const PICTURE_H = 260;
const PICTURE_PAD = 12;
/** Kept, added and cut parts are each drawn at least this wide, so that the frame never hides one. */
const PART_PX = 10;
/** The map is drawn once for the picture, at most this many pixels a side. */
const MAP_IMAGE_PX = 320;
/** Milliseconds without typing after which a screen reader is told what the change does. */
const SPEAK_AFTER = 500;

/**
 * The Map size window: asks for a size and which side stays put, shows what that does, and changes the open map.
 * Focus then goes to `from`, or to the panel's Map size button.
 */
export async function showMapSizeWindow(app: App, from?: HTMLElement): Promise<void> {
  // An unfinished road, wall or stroke is part of what the window counts and shows.
  app.finishPending();
  const doc = app.doc;
  const fields = [numberField('Width (squares)', 'width', doc.width, MIN_MAP_SIDE, MAX_MAP_SIDE), numberField('Height (squares)', 'height', doc.height, MIN_MAP_SIDE, MAX_MAP_SIDE)];
  const [width, height] = fields.map((f) => f.querySelector('input') as HTMLInputElement);
  const keep = keepPicker();
  const floors = app.floors(), building = floors.length > 1;
  const alone = h('input', { type: 'checkbox', name: 'alone' });
  const canvas = h('canvas.size-picture', { dataset: { sizePicture: '' }, 'aria-hidden': 'true' });
  const change = h('p', { dataset: { sizeChange: '' } }), loss = h('p', { dataset: { sizeLoss: '' } }), note = h('p', { dataset: { sizeNote: '' } });
  // The same words for screen readers, apart from the lines so that those can change with every key.
  const spoken = h('div.size-spoken', { 'aria-live': 'polite' });
  const body = h('div.size-window', {},
    h('div.size-choices', {}, ...fields, h('div.keep', {}, h('span', { 'aria-hidden': 'true' }, 'Keep the map at'), keep.el),
      building ? h('label.field.check', {}, alone, h('span', {}, 'Only this floor')) : null),
    canvas,
    h('div.size-says', { 'aria-hidden': 'true' }, change, loss, note), spoken);

  const read = (): SizeChange => ({ width: Number(width.value), height: Number(height.value), ...keep.value() });
  let image: HTMLCanvasElement | null = null;
  const draw = () => {
    const c = read();
    drawPicture(canvas, THEMES[app.theme.mode()], doc, sizeProblem(c.width, c.height) ? null : c, image);
  };
  let pause: ReturnType<typeof setTimeout> | undefined;
  const speak = () => {
    const words = [change, loss, note].map((line) => line.textContent).filter(Boolean).join(' ');
    // Only when it differs, so that nothing is heard twice.
    if (spoken.textContent !== words) spoken.textContent = words;
  };
  const update = () => {
    const c = read(), wrong = sizeProblem(c.width, c.height) !== null;
    change.textContent = wrong ? '' : sidesText(sidesOf(doc, c));
    // Of a building each floor by its name; so also when only one of them changes, as the others stay.
    loss.textContent = wrong ? '' : !building ? lossText(lossesOf(doc, c))
      : (alone.checked ? [doc] : floors).map((d) => floorLossText(d.name, lossesOf(d, sameChange(doc, c, d)))).filter(Boolean).join(' ');
    note.textContent = wrong ? '' : sizeNote(c.width, c.height);
    draw();
    clearTimeout(pause);
    pause = setTimeout(speak, SPEAK_AFTER);
  };
  body.addEventListener('input', update);

  let open = true;
  const showMap = async () => {
    // Drawing the map holds everything up for a moment: let the window appear first.
    await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
    if (!open) return;
    const px = Math.max(1, Math.floor(MAP_IMAGE_PX / Math.max(doc.width, doc.height)));
    const drawn = await renderMapImage(app.renderer, doc, app.library, px, app.floors());
    if (!open) return;
    image = drawn;
    draw();
  };
  const stopTheme = app.theme.onChange(draw);
  // The numbers were for this map: when another one is opened, the window closes as with Esc.
  const stopDoc = app.on('doc', () => { if (app.doc !== doc) body.closest('dialog')?.dispatchEvent(new Event('cancel')); });
  const answer = showDialog({
    title: 'Map size',
    className: 'size-modal',
    body,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Change size', value: 'ok', primary: true }],
    validate: (v) => (v === 'ok' ? sizeProblem(read().width, read().height) : null),
  });
  update();
  // Without the picture, the plain squares stay.
  showMap().catch((e) => console.warn('The map could not be drawn for the Map size window.', e));
  const chosen = await answer;
  open = false;
  clearTimeout(pause);
  stopTheme();
  stopDoc();
  if (chosen === 'ok') app.changeMapSize(read(), building && !alone.checked);
  // Looked up only here: the panel makes its buttons anew when the size changes.
  (from ?? document.querySelector<HTMLElement>('aside.properties [data-action="map-size"]'))?.focus();
}

/** Nine squares, one for each side or corner that can stay put. The arrow keys go the way they point. */
function keepPicker(): { el: HTMLElement; value(): Pick<SizeChange, 'keepX' | 'keepY'> } {
  const choices = KEEP_NAMES.map((name, i) => h('input', { type: 'radio', name: 'keep', value: String(i), checked: i === 0, title: name, 'aria-label': name }));
  const el = h('div.keep-grid', { role: 'radiogroup', 'aria-label': 'Keep the map at' }, ...choices);
  el.addEventListener('keydown', (e) => {
    const i = choices.indexOf(e.target as HTMLInputElement);
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (i < 0 || !step) return;
    e.preventDefault();
    const x = (i % 3) + step[0], y = Math.floor(i / 3) + step[1];
    if (x < 0 || x > 2 || y < 0 || y > 2) return;
    const next = choices[y * 3 + x];
    next.focus();
    next.click();
  });
  return {
    el,
    value: () => {
      const i = choices.findIndex((c) => c.checked);
      return { keepX: (i % 3) as Keep, keepY: Math.floor(i / 3) as Keep };
    },
  };
}

/** One direction of the picture: where the squares of the old and the new map lie, in parts split at both maps' sides. */
interface Axis {
  /** The sides of the parts, in squares and in order. */
  sides: number[];
  /** Where a square's line lies in the picture. */
  at(square: number): number;
}

/** Squares per part, for the sides given. */
const partSizes = (sides: number[]) => sides.slice(1).map((s, i) => s - sides[i]);

/** The most pixels per square with which the parts fit in `room`, when narrow ones are widened to PART_PX. */
function scaleFor(sides: number[], room: number): number {
  const parts = partSizes(sides);
  let px = 0;
  // Widening one part leaves less for the others, which may then need widening too.
  for (let wide = parts, before = -1; wide.length !== before;) {
    before = wide.length;
    px = (room - (parts.length - wide.length) * PART_PX) / wide.reduce((a, n) => a + n, 0);
    wide = wide.filter((n) => n * px >= PART_PX);
  }
  return px;
}

function axisOf(sides: number[], px: number, length: number): Axis {
  const parts = partSizes(sides).map((n) => Math.max(n * px, PART_PX));
  let p = (length - parts.reduce((a, w) => a + w, 0)) / 2;
  // Whole pixels, so that no gap shows between two parts of the map.
  const places = [p, ...parts.map((w) => (p += w))].map(Math.round);
  return {
    sides,
    at: (square) => {
      const next = sides.findIndex((s) => s >= square), i = Math.max(1, next);
      return places[i - 1] + ((square - sides[i - 1]) / (sides[i] - sides[i - 1])) * (places[i] - places[i - 1]);
    },
  };
}

/**
 * Draws the map in its new frame: added squares are an empty grid marked "new", and what is cut lies outside the
 * frame, dimmed, striped and marked "cut off". Without a change (a wrong number) it draws just the map as it is.
 * `image` is the drawn map; plain squares stand in for it until it is there.
 */
function drawPicture(canvas: HTMLCanvasElement, t: ThemeTokens, doc: MapDoc, c: SizeChange | null, image: HTMLCanvasElement | null): void {
  const sides = c ? sidesOf(doc, c) : { left: 0, top: 0, right: 0, bottom: 0 };
  // In squares, counted from the new map's first corner.
  const now: Sides = { x0: 0, y0: 0, x1: c?.width ?? doc.width, y1: c?.height ?? doc.height };
  const was: Sides = { x0: sides.left, y0: sides.top, x1: sides.left + doc.width, y1: sides.top + doc.height };
  const inOrder = (...sides: number[]) => [...new Set(sides)].sort((a, b) => a - b);
  const across = inOrder(was.x0, was.x1, now.x0, now.x1), down = inOrder(was.y0, was.y1, now.y0, now.y1);
  const px = Math.min(scaleFor(across, PICTURE_W - 2 * PICTURE_PAD), scaleFor(down, PICTURE_H - 2 * PICTURE_PAD));
  const ax = axisOf(across, px, PICTURE_W), ay = axisOf(down, px, PICTURE_H);
  const box = (s: Sides): [number, number, number, number] => [ax.at(s.x0), ay.at(s.y0), ax.at(s.x1) - ax.at(s.x0), ay.at(s.y1) - ay.at(s.y0)];

  const sharp = window.devicePixelRatio || 1;
  canvas.width = Math.round(PICTURE_W * sharp);
  canvas.height = Math.round(PICTURE_H * sharp);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(sharp, sharp);
  ctx.imageSmoothingQuality = 'high';

  const squares = (s: Sides, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(...box(s));
    // Lines closer than 4 px would run together: then every fifth square.
    const each = px < 4 ? 5 : 1;
    ctx.beginPath();
    for (let x = s.x0 + each; x < s.x1; x += each) { ctx.moveTo(ax.at(x), ay.at(s.y0)); ctx.lineTo(ax.at(x), ay.at(s.y1)); }
    for (let y = s.y0 + each; y < s.y1; y += each) { ctx.moveTo(ax.at(s.x0), ay.at(y)); ctx.lineTo(ax.at(s.x1), ay.at(y)); }
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  squares(now, t.field);
  if (image) drawMap(ctx, image, doc.width, was, ax, ay); else squares(was, t.selected);
  if (!c) return;

  const cut = sides.left < 0 || sides.top < 0 || sides.right < 0 || sides.bottom < 0;
  if (cut) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(...box(was));
    ctx.clip();
    // Of the old map, all but the part inside the new one.
    ctx.beginPath();
    ctx.rect(...box(was));
    ctx.rect(...box(now));
    ctx.clip('evenodd');
    ctx.globalAlpha = 0.62;
    ctx.fillStyle = t.panel;
    ctx.fillRect(0, 0, PICTURE_W, PICTURE_H);
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = t.text;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < PICTURE_W + PICTURE_H; x += 8) { ctx.moveTo(x, 0); ctx.lineTo(x - PICTURE_H, PICTURE_H); }
    ctx.stroke();
    ctx.restore();
  }
  // The new frame, with an edge that shows on a dark map and on a light one.
  for (const [colour, w] of [[t.panel, 5], [t.accent, 2.5]] as const) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w;
    ctx.strokeRect(...box(now));
  }

  const css = getComputedStyle(canvas), size = parseFloat(css.fontSize);
  ctx.font = `600 ${size}px ${css.fontFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  /** Writes the word in the largest of these strips that has room for it. */
  const mark = (word: string, strips: Sides[], ink: string) => {
    const w = ctx.measureText(word).width + 10, hgt = size + 6;
    const fit = strips.map(box).filter((b) => b[2] >= w + 6 && b[3] >= hgt + 6).sort((a, b) => b[2] * b[3] - a[2] * a[3])[0];
    if (!fit) return;
    const x = fit[0] + fit[2] / 2, y = fit[1] + fit[3] / 2;
    ctx.fillStyle = t.panel;
    ctx.fillRect(x - w / 2, y - hgt / 2, w, hgt);
    ctx.fillStyle = ink;
    ctx.fillText(word, x, y + 1);
  };
  mark('new', [{ ...now, x1: was.x0 }, { ...now, x0: was.x1 }, { ...now, y1: was.y0 }, { ...now, y0: was.y1 }], t.text);
  mark('cut off', [{ ...was, x1: now.x0 }, { ...was, x0: now.x1 }, { ...was, y1: now.y0 }, { ...was, y0: now.y1 }], t.text);
}

/** Draws the old map part by part, as a widened part has a scale of its own. */
function drawMap(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement, width: number, was: Sides, ax: Axis, ay: Axis): void {
  const px = image.width / width;
  const within = (sides: number[], from: number, to: number) => sides.filter((s) => s >= from && s <= to);
  const xs = within(ax.sides, was.x0, was.x1), ys = within(ay.sides, was.y0, was.y1);
  for (let i = 1; i < xs.length; i++) for (let j = 1; j < ys.length; j++) {
    const x = ax.at(xs[i - 1]), y = ay.at(ys[j - 1]);
    ctx.drawImage(image, (xs[i - 1] - was.x0) * px, (ys[j - 1] - was.y0) * px, (xs[i] - xs[i - 1]) * px, (ys[j] - ys[j - 1]) * px,
      x, y, ax.at(xs[i]) - x, ay.at(ys[j]) - y);
  }
}
