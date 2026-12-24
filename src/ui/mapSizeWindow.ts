import type { App } from '../app';
import { renderMapImage } from '../export/imageExport';
import { lossesOf, sidesOf, type Keep, type SizeChange } from '../model/mapSize';
import { MAX_MAP_SIDE, MIN_MAP_SIDE, type MapDoc } from '../model/types';
import type { Sides } from '../model/wallClip';
import { numberField, showDialog, sizeProblem } from './dialogs';
import { h } from './dom';
import { lossText, sidesText, sizeNote } from './mapSizeText';
import { THEMES, type ThemeTokens } from './theme';

/** Row by row: a choice's column is what stays put across, its row what stays put down (see Keep). */
const KEEP_NAMES = ['Top left', 'Top', 'Top right', 'Left', 'Middle', 'Right', 'Bottom left', 'Bottom', 'Bottom right'];

/** The picture's size on screen, and the space kept free around the map in it. */
const PICTURE_W = 320;
const PICTURE_H = 260;
const PICTURE_PAD = 12;
/** The map is drawn once for the picture, at most this many pixels a side. */
const MAP_IMAGE_PX = 320;

/** The Map size window: asks for a size and which side stays put, shows what that does, and changes the open map. */
export async function showMapSizeWindow(app: App): Promise<void> {
  // An unfinished road or stroke is part of what the window counts and shows.
  app.commitPending();
  const doc = app.doc;
  const fields = [numberField('Width (squares)', 'width', doc.width, MIN_MAP_SIDE, MAX_MAP_SIDE), numberField('Height (squares)', 'height', doc.height, MIN_MAP_SIDE, MAX_MAP_SIDE)];
  const [width, height] = fields.map((f) => f.querySelector('input') as HTMLInputElement);
  const keep = keepPicker();
  const canvas = h('canvas.size-picture', { dataset: { sizePicture: '' }, 'aria-hidden': 'true' });
  const change = h('p', { dataset: { sizeChange: '' } }), loss = h('p', { dataset: { sizeLoss: '' } }), note = h('p', { dataset: { sizeNote: '' } });
  const body = h('div.size-window', {},
    h('div.size-choices', {}, ...fields, h('div.keep', {}, h('span', { 'aria-hidden': 'true' }, 'Keep the map at'), keep.el)),
    canvas,
    h('div.size-says', {}, h('div', { 'aria-live': 'polite' }, change, loss), note));

  const read = (): SizeChange => ({ width: Number(width.value), height: Number(height.value), ...keep.value() });
  let image: HTMLCanvasElement | null = null;
  const draw = () => {
    const c = read();
    drawPicture(canvas, THEMES[app.theme.mode()], doc, sizeProblem(c.width, c.height) ? null : c, image);
  };
  const update = () => {
    const c = read(), wrong = sizeProblem(c.width, c.height) !== null;
    say(change, wrong ? '' : sidesText(sidesOf(doc, c)));
    say(loss, wrong ? '' : lossText(lossesOf(doc, c)));
    say(note, wrong ? '' : sizeNote(c.width, c.height));
    draw();
  };
  body.addEventListener('input', update);

  let open = true;
  const showMap = async () => {
    // Drawing the map holds everything up for a moment: let the window appear first.
    await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
    if (!open) return;
    const px = Math.max(1, Math.floor(MAP_IMAGE_PX / Math.max(doc.width, doc.height)));
    const drawn = await renderMapImage(app.renderer, doc, app.library, px);
    if (!open) return;
    image = drawn;
    draw();
  };
  const stopTheme = app.theme.onChange(draw);
  const answer = showDialog({
    title: 'Map size',
    body,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Change size', value: 'ok', primary: true }],
    validate: (v) => (v === 'ok' ? sizeProblem(read().width, read().height) : null),
  });
  update();
  showMap().catch(() => { /* The plain squares stay. */ });
  const chosen = await answer;
  open = false;
  stopTheme();
  // A project that finished opening meanwhile is not the map the numbers were for.
  if (chosen === 'ok' && app.doc === doc) app.changeMapSize(read());
}

/** Sets a line's text only when it differs, so a screen reader hears each line once. */
function say(line: HTMLElement, text: string): void {
  if (line.textContent !== text) line.textContent = text;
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
  const all: Sides = { x0: Math.min(0, was.x0), y0: Math.min(0, was.y0), x1: Math.max(now.x1, was.x1), y1: Math.max(now.y1, was.y1) };
  const px = Math.min((PICTURE_W - 2 * PICTURE_PAD) / (all.x1 - all.x0), (PICTURE_H - 2 * PICTURE_PAD) / (all.y1 - all.y0));
  const left = (PICTURE_W - (all.x0 + all.x1) * px) / 2, top = (PICTURE_H - (all.y0 + all.y1) * px) / 2;
  const box = (s: Sides): [number, number, number, number] => [left + s.x0 * px, top + s.y0 * px, (s.x1 - s.x0) * px, (s.y1 - s.y0) * px];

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
    for (let x = s.x0 + each; x < s.x1; x += each) { ctx.moveTo(left + x * px, top + s.y0 * px); ctx.lineTo(left + x * px, top + s.y1 * px); }
    for (let y = s.y0 + each; y < s.y1; y += each) { ctx.moveTo(left + s.x0 * px, top + y * px); ctx.lineTo(left + s.x1 * px, top + y * px); }
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  squares(now, t.field);
  if (image) ctx.drawImage(image, ...box(was)); else squares(was, t.selected);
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
