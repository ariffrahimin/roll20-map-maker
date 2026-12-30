import { batch } from '../../model/commands';
import { setNoteNumber, updateName } from '../../model/textCommands';
import { cutText, LETTERINGS, lettersIn, NAME_COLORS, NAME_MAX, NAME_SIZE, namesOf, NOTE_MAX, notesOf, NUMBER_MAX, textRow, TITLE_MAX } from '../../model/texts';
import { refusal } from '../../model/layers';
import { tidyAngle } from '../../model/placement';
import { TURN_STEP } from '../../model/turnItems';
import type { Lettering, MapName, MapNote, NameLook } from '../../model/types';
import { copyNotesButton, noteHeading, notesText } from '../copyNotes';
import { h } from '../dom';
import { numberInput, pickKeys, segmented, shared, turnRow, type Panel } from './fields';
import { deleteButton } from './pickedParts';

const COLOR_NAMES = ['Parchment', 'Ink', 'Red', 'Water', 'Forest'];

/** The Text tool: whether a click sets down a name or a note. */
export function textToolSection(p: Panel): HTMLElement {
  const { app } = p, { text } = app.tools;
  return h('section', {}, h('h2', {}, 'Text'),
    segmented<'name' | 'note'>(p, 'textKind', [['name', 'Name'], ['note', 'Note']], text.kind, (v) => {
      if (v !== text.kind) app.select([]);
      text.kind = v;
    }),
    app.selected().length ? null : h('p.hint', {}, text.kind === 'name'
      ? 'Click the map and type a name. Players see names.'
      : 'Click the map and write a note. Only you see notes: players get no number and no word of them.'));
}

/** Letters, size, colour and angle of these names. */
function lookControls(looks: readonly NameLook[], change: (patch: Partial<NameLook>) => void): HTMLElement[] {
  const letters = shared(looks, (l) => l.letters), color = shared(looks, (l) => l.color.toLowerCase());
  const own = h('input', { type: 'color', value: looks[0].color, 'aria-label': 'Your own colour', title: 'Your own colour', dataset: { nameOwnColor: '' } });
  own.addEventListener('change', () => change({ color: own.value }));
  return [
    h('div.segmented.cols-2', { role: 'group', 'aria-label': 'Letters' }, ...(Object.keys(LETTERINGS) as Lettering[]).map((k) => h(`button.in-${k}`, {
      type: 'button', 'aria-pressed': String(letters === k), dataset: { letters: k }, onclick: () => change({ letters: k }),
    }, LETTERINGS[k]))),
    numberInput('nameSize', 'Size (squares)', shared(looks, (l) => l.size), NAME_SIZE.min, NAME_SIZE.max, NAME_SIZE.step, (v) => change({ size: v })),
    h('div.field', {}, h('span', {}, 'Colour'), h('div.swatches', {}, ...NAME_COLORS.map((c, i) => {
      const swatch = h('button', { type: 'button', title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], 'aria-pressed': String(color === c), dataset: { nameColor: c }, onclick: () => change({ color: c }) });
      swatch.style.background = c;
      return swatch;
    }), own)),
    numberInput('nameAngle', 'Angle (°)', shared(looks, (l) => l.rotation), -360, 360, 15, (v) => change({ rotation: ((v % 360) + 360) % 360 })),
  ];
}

/** What the next name gets, with the Text tool. */
export function nextNameSection(p: Panel): HTMLElement {
  const { text } = p.app.tools;
  return h('section', {}, h('h2', {}, 'Next name'), ...lookControls([text.look], (patch) => {
    text.setLook(patch);
    p.render();
  }));
}

/** The control that a press just went down on, until the button is let go: where the cursor is on its way to. Some web views don't say it when it is a button. */
let pressed: EventTarget | null = null;
window.addEventListener('pointerdown', (e) => { pressed = e.target; }, true);
for (const over of ['pointerup', 'pointercancel', 'keydown']) window.addEventListener(over, () => { pressed = null; }, true);

/** What is typed in a field of `section` ends when the cursor leaves it: not for another control of it or a menu, nor because the panel is drawn anew or the GM looks at another window. */
function landsWhenLeft(p: Panel, section: HTMLElement): HTMLElement {
  section.addEventListener('focusout', (e) => {
    const to = e.relatedTarget ?? pressed;
    // What a menu does ends it, and Undo takes a name without a letter back instead.
    if (p.drawing || document.activeElement === e.target || (to instanceof Element && (section.contains(to) || to.closest('header.top-bar, div.menu')))) return;
    // Landing draws this panel and the lists beside the map anew, and a button that goes before it is let go gets no click.
    if (pressed instanceof Element && !pressed.closest('canvas')) for (const over of ['pointerup', 'pointercancel']) window.addEventListener(over, () => setTimeout(() => p.app.writing.land()), { once: true });
    else p.app.writing.land();
  });
  return section;
}

/** A field whose letters show on the map as they are typed. What is too much isn't taken. */
function writes<T extends HTMLInputElement | HTMLTextAreaElement>(p: Panel, el: T, id: string, field: 'text' | 'title', max: number): T {
  const { writing } = p.app;
  el.dataset.writes = id;
  const take = () => {
    if (lettersIn(el.value) > max) {
      const at = el.selectionStart ?? el.value.length, after = el.value.slice(at), before = cutText(el.value.slice(0, at), Math.max(0, max - lettersIn(after)));
      el.value = cutText(before + after, max);
      el.setSelectionRange(before.length, before.length);
    }
    writing.edit(id);
    writing.show({ [field]: el.value });
    const row = el.closest('.props')?.querySelector(`[data-note="${CSS.escape(id)}"]`), note = row && notesOf(p.app.doc).find((n) => n.id === id);
    if (note) row.textContent = noteHeading(note);
  };
  // While a letter is put together from several keys the field is left alone.
  el.addEventListener('input', (e) => { if (!(e as InputEvent).isComposing) take(); });
  el.addEventListener('compositionend', take);
  return el;
}

/** Whether Enter or Esc is only the end of a letter put together from several keys. */
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;

/** Picked names. */
export function nameSection(p: Panel, names: MapName[]): HTMLElement {
  const { app } = p, many = names.length > 1, [n] = names;
  const change = (patch: Partial<NameLook>) => {
    if (app.writing.fresh && app.writing.id === n.id) {
      // Not in the history yet: it comes there with this look, and the GM goes on typing.
      app.writing.show(patch);
      p.render();
      if (document.activeElement === document.body) app.editText(n.id);
      return;
    }
    const on = names.filter((x) => namesOf(app.doc).some((y) => y.id === x.id));
    if (on.some((x) => (Object.keys(patch) as (keyof NameLook)[]).some((k) => x[k] !== patch[k]))) p.apply(batch('Change name', on.map((x) => updateName(x.id, patch))));
    else p.render();
  };
  const text = many ? null : writes(p, h('textarea', { rows: 2, value: n.text, spellcheck: false, dataset: { nameText: '' } }), n.id, 'text', NAME_MAX);
  text?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || composing(e)) return;
    e.preventDefault();
    text.blur();
  });
  return landsWhenLeft(p, h('section', {}, h('h2', {}, many ? `${names.length} names` : 'Name'),
    text && h('label.field.stacked', {}, h('span', {}, 'Text'), text),
    ...lookControls(names, change),
    // A name without a letter yet would go if this were a step of its own.
    turnRow(p, (way) => (app.writing.fresh ? change({ rotation: tidyAngle(n.rotation + (way === 'right' ? TURN_STEP : -TURN_STEP)) }) : void app.tools.select.turn(way))),
    deleteButton(p, names.map((x) => x.id)),
    pickKeys(p, { turns: true, sized: true, many, mirrors: many })));
}

/** A picked note. */
export function noteSection(p: Panel, n: MapNote): HTMLElement {
  const { app } = p;
  const title = writes(p, h('input', { type: 'text', value: n.title, dataset: { noteTitle: '' } }), n.id, 'title', TITLE_MAX);
  const text = writes(p, h('textarea', { rows: 6, value: n.text, dataset: { noteText: '' } }), n.id, 'text', NOTE_MAX);
  title.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || composing(e)) return;
    e.preventDefault();
    text.focus();
  });
  return landsWhenLeft(p, h('section', {}, h('h2', {}, 'Note'),
    numberInput('noteNumber', 'Number', n.number, 1, NUMBER_MAX, 1, (v) => {
      const c = setNoteNumber(app.doc, n.id, Math.round(v));
      if (c) p.apply(c);
      else p.render();
    }),
    h('label.field.stacked', {}, h('span', {}, 'Title'), title),
    h('label.field.stacked', {}, h('span', {}, 'Text'), text),
    h('p.hint', {}, 'Only you see this.'),
    deleteButton(p, [n.id]),
    pickKeys(p, { turns: false, sized: false, many: false })));
}

/** The button of each panel stays the same one, so that what it says outlives a redraw. */
const copyButtons = new WeakMap<Panel, HTMLElement>();

/** All notes by number; a click picks one and brings it into view. */
export function notesSection(p: Panel): HTMLElement {
  const { app } = p, picked = new Set(app.selected()), notes = notesOf(app.doc).slice().sort((a, b) => a.number - b.number);
  if (!copyButtons.has(p)) copyButtons.set(p, copyNotesButton(() => notesText(notesOf(app.doc))));
  return h('section', {}, h('h2', {}, 'Notes on this map'),
    notes.length
      ? h('div.note-list', {}, ...notes.map((n) => h('button', {
        type: 'button', 'aria-pressed': String(picked.has(n.id)), dataset: { note: n.id }, onclick: () => {
          app.select([n.id]);
          app.bringIntoView(n.pos);
          // On locked or hidden notes nothing gets picked.
          const closed = refusal(textRow(app.doc, 'notes'));
          if (closed) app.notify(closed.notice, closed.blocked);
        },
      }, noteHeading(n))))
      : h('p.hint', {}, 'None yet.'),
    notes.length ? copyButtons.get(p) : null);
}
