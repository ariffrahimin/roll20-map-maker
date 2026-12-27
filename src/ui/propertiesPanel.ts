import type { App } from '../app';
import { h } from './dom';
import type { Panel } from './panel/fields';
import { mapSection } from './panel/mapSection';
import { selectionSection } from './panel/selectionSection';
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

  const panel: Panel = {
    app,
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
  };

  /** The state of the map's history the panel was last drawn for. No two histories ever have the same. */
  let drawn = 0;

  /** The controls of the panel that are what `el` is, by their data attributes: two sections can each have one. */
  const alike = (el: HTMLElement) => [...body.querySelectorAll<HTMLElement>(el.tagName)].filter((x) => JSON.stringify(x.dataset) === JSON.stringify(el.dataset));

  /** Whether the last thing pressed was a key. `:focus-visible` can't tell: a list matches it after a click too. The panel is there as long as the window. */
  let byKeys = false;
  window.addEventListener('keydown', () => { byKeys = true; }, true);
  window.addEventListener('pointerdown', () => { byKeys = false; }, true);

  /**
   * Remembers the control in the panel that is worked by keys, and gives back what focuses the one drawn in its place.
   * After a choice with the mouse nothing gets the focus: a list would keep Delete and the other keys meant for the map.
   */
  function keepFocus(): () => void {
    const el = document.activeElement as HTMLElement | null;
    if (!byKeys || !el || !body.contains(el) || !Object.keys(el.dataset).length) return () => {};
    const before = alike(el), at = before.indexOf(el);
    return () => {
      const now = alike(el);
      if (now.length === before.length) now[at].focus({ preventScroll: true });
    };
  }

  function render(): void {
    const begun = app.history.revision, refocus = keepFocus();
    draw();
    // Taking away a box with a half-typed value records that value, too late for what was drawn. Once more is enough: nobody has typed in the new boxes.
    if (app.history.revision !== begun) draw();
    refocus();
  }

  function draw(): void {
    drawn = app.history.revision;
    body.replaceChildren(...[toolSection(panel), selectionSection(panel), mapSection(panel)].filter((x): x is HTMLElement => !!x));
  }

  app.on('tool', render);
  app.on('selection', render);
  app.on('doc', render);
  app.on('keys', render);
  app.library.onChange(() => (sliding ? (staleAfterSlide = true) : render()));
  // Undo and Redo can change map settings shown here (e.g. Borders). A save changes nothing here, and must not take away the box being typed in.
  app.on('history', () => { if (app.history.revision !== drawn) render(); });
  app.settings.onChange((_s, changed) => { if (changed.has('snap')) render(); });
  app.on('layer', render);     // the Paint section's Erase and slot follow the target layer
  watchMap?.(render);
  return h('aside.panel.properties', {}, top, body);
}
