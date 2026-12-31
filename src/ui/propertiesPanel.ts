import type { App } from '../app';
import { h } from './dom';
import type { Panel } from './panel/fields';
import { mapSection } from './panel/mapSection';
import { selectionSection } from './panel/selectionSection';
import { composing, nextNameSection, notesSection } from './panel/textSection';
import { toolSection } from './panel/toolSection';

/**
 * The right panel: `top` (the Layers panel) above the tool, selection and map sections. `watchMap` reports changes to
 * the open map made outside its undo history (a rename from the Maps list).
 */
export function buildPropertiesPanel(app: App, watchMap?: (redraw: () => void) => void, top?: HTMLElement): HTMLElement {
  const body = h('div.props');

  /** A slider is mid-drag; a library change then waits for the release before redrawing the panel. */
  let sliding = false;
  let staleAfterSlide = false;

  let drawing = false;

  const panel: Panel = {
    app,
    get drawing() { return drawing; },
    apply: (c) => {
      app.history.apply(c);
      app.refresh();
      render();
    },
    render: () => render(),
    slideStart: () => { sliding = true; },
    slideEnd: () => {
      sliding = false;
      if (staleAfterSlide) {
        staleAfterSlide = false;
        render();
      }
    },
    hints: (...ids) => ids.map((id) => app.keys.hint(id)).filter(Boolean),
    search: { text: '' },
  };

  /** The state of the map's history the panel was last drawn for. No two histories ever have the same. */
  let drawn = 0;
  /** The tool and what was picked then. */
  let about = '';

  /** The controls of the panel that are what `el` is, by their data attributes: two sections can each have one. */
  const alike = (el: HTMLElement) => [...body.querySelectorAll<HTMLElement>(el.tagName)].filter((x) => JSON.stringify(x.dataset) === JSON.stringify(el.dataset));

  /** Whether the last thing pressed was a key. `:focus-visible` can't tell: a list matches it after a click too. The panel is there as long as the window. */
  let byKeys = false;
  window.addEventListener('keydown', () => { byKeys = true; }, true);
  window.addEventListener('pointerdown', () => { byKeys = false; }, true);

  /** What the box with the cursor held when the cursor came. Enter draws the panel anew, so it is then what Enter took. */
  let held = '';
  const typing = (e: Event) => (e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && ['text', 'number'].includes(e.target.type)) ? e.target : null);
  /** Whether the cursor is in a field whose letters go right onto the map. */
  const writes = () => body.contains(document.activeElement) && (document.activeElement as HTMLElement).dataset.writes !== undefined;
  /** The control the cursor is on its way to from a box, by Tab or a click. The box hands over its value on the way, and the panel is drawn anew. */
  let going: HTMLElement | null = null;
  /** The last key was Tab in a box: what it comes to is marked, so that typing takes its place. A step may draw the panel more than once. */
  let tabbed = false;
  body.addEventListener('focusin', (e) => {
    held = typing(e)?.value ?? '';
    going = null;
  });
  body.addEventListener('change', (e) => { held = typing(e)?.value ?? held; });
  body.addEventListener('keydown', (e) => {
    tabbed = e.key === 'Tab' && !!typing(e);
    if (!tabbed) return;
    const all = [...body.querySelectorAll<HTMLElement>('input, textarea, select, button')].filter((x) => x.offsetParent && !x.matches(':disabled'));
    going = all[all.indexOf(e.target as HTMLElement) + (e.shiftKey ? -1 : 1)] ?? null;
  });
  window.addEventListener('pointerdown', (e) => { going = document.activeElement !== e.target && body.contains(document.activeElement) ? typing(e) : null; }, true);
  // Enter keeps the cursor, so Esc is the way back to the map's keys. What was only half typed goes, but for what the map shows already.
  body.addEventListener('keydown', (e) => {
    const box = e.key === 'Escape' && !composing(e) ? typing(e) : null;
    if (!box) return;
    if (box.dataset.writes === undefined) box.value = held;
    box.blur();
  });

  /**
   * Remembers the control in the panel that is worked by keys, and gives back what focuses the one drawn in its place.
   * After a choice with the mouse nothing gets the focus: a list would keep Delete and the other keys meant for the map.
   * Only a box with the cursor in it keeps that.
   */
  function keepFocus(): () => void {
    const el = going ?? document.activeElement as HTMLElement | null;
    const box = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'number', 'search'].includes(el.type)) ? el : null;
    if (!(byKeys || box) || !el || !body.contains(el) || !Object.keys(el.dataset).length) return () => {};
    const before = alike(el), at = before.indexOf(el), cursor = box && box.type !== 'number' ? [box.selectionStart, box.selectionEnd] : null;
    return () => {
      const now = alike(el);
      if (now.length !== before.length) return;
      now[at].focus({ preventScroll: true });
      // What is typed can be recorded in the middle of a sentence, as when the GM saves: the blank or new line at its end isn't on the map, but goes on here.
      const again = now[at] as HTMLTextAreaElement;
      if (box?.dataset.writes && box.dataset.writes === again.dataset.writes && box.value !== again.value && box.value.trim() === again.value.trim()) again.value = box.value;
      if (byKeys && tabbed && !(now[at] instanceof HTMLTextAreaElement)) (now[at] as HTMLInputElement).select?.();
      else if (cursor) (now[at] as HTMLInputElement).setSelectionRange(cursor[0], cursor[1]);
    };
  }

  function render(): void {
    const begun = app.history.revision, refocus = keepFocus(), wrote = writes();
    draw();
    // Taking away a box with a half-typed value records that value, too late for what was drawn. Once more is enough: nobody has typed in the new boxes.
    if (app.history.revision !== begun) draw();
    refocus();
    // The field went with what it was about.
    if (wrote && !writes()) app.writing.land();
  }

  function draw(): void {
    drawn = app.history.revision;
    const now = [app.activeTool.id, ...app.selected()].join(), same = now === about, list = () => body.querySelector('.scatter-picks, .note-list'), listTop = list()?.scrollTop ?? 0;
    const inText = app.activeTool.id === 'text', walked = inText && about.startsWith('text');
    about = now;
    if (!same) panel.search.text = '';
    const { activeTool, tools: { select } } = app, picked = selectionSection(panel), inSelect = activeTool.id === 'select';
    const notes = inText && app.tools.text.kind === 'note';
    const inHand = inSelect && !!(select.setDown || select.placeAsset);
    const sections = [inSelect && picked ? null : toolSection(panel), picked ?? (inText && !notes ? nextNameSection(panel) : null), notes ? notesSection(panel) : null, picked || inHand ? null : mapSection(panel)];
    drawing = true;
    body.replaceChildren(...sections.filter((x): x is HTMLElement => !!x));
    drawing = false;
    // Something else begins at its top, but the list of notes stays under the pointer.
    if (!same && !walked) body.scrollTop = 0;
    if (listTop && (same || walked)) list()?.scrollTo({ top: listTop });
  }

  app.on('tool', render);
  app.on('selection', render);
  app.on('doc', render);
  app.on('keys', render);
  app.on('edit-text', () => {
    const el = body.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-writes]');
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });
  app.library.onChange(() => (sliding ? (staleAfterSlide = true) : render()));
  // Undo and Redo can change map settings shown here (e.g. Borders). A save changes nothing here, and must not take away the box being typed in.
  app.on('history', () => { if (app.history.revision !== drawn) render(); });
  app.settings.onChange((_s, changed) => { if (changed.has('snap') || changed.has('allFloors')) render(); });
  app.on('layer', render);     // the Paint section's Erase and slot follow the target layer
  watchMap?.(render);
  return h('aside.panel.properties', {}, top, body);
}
