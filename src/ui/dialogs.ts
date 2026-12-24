import { MAX_MAP_SIDE, MIN_MAP_SIDE } from '../model/types';
import { h } from './dom';
import { TEMPLATES, templateById, type MapTemplate, type NewMapChoice } from '../templates/templates';
import { templateThumb } from '../templates/thumbs';

export interface DialogButton<T> {
  label: string;
  value: T;
  primary?: boolean;
}

/** Modal dialog. Resolves with the clicked button's value, or null if dismissed with Esc. */
export function showDialog<T extends string>(opts: {
  title: string;
  body: Node | string;
  buttons: DialogButton<T>[];
  validate?: (value: T) => string | null;
  /** A wider window, for a grid of choices. */
  wide?: boolean;
  /** A class of the window's own, for its styles. */
  className?: string;
}): Promise<T | null> {
  return new Promise((resolve) => {
    const error = h('div.error');
    const dlg = h(opts.wide ? 'dialog.modal.wide' : 'dialog.modal', {},
      h('h2', {}, opts.title),
      typeof opts.body === 'string' ? h('p', {}, opts.body) : opts.body,
      error,
      h('div.buttons', {}, ...opts.buttons.map((b) => h(b.primary ? 'button.primary' : 'button', {
        type: 'button',
        dataset: { value: b.value },
        onclick: () => {
          const msg = opts.validate?.(b.value) ?? null;
          if (msg) {
            error.textContent = msg;
            return;
          }
          close(b.value);
        },
      }, b.label))),
    );
    if (opts.className) dlg.classList.add(opts.className);
    const close = (v: T | null) => {
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(null);
    });
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
        e.preventDefault();
        (dlg.querySelector('button.primary') as HTMLButtonElement | null)?.click();
      }
      e.stopPropagation();
    });
    // A message about what was typed goes as soon as it changes.
    dlg.addEventListener('input', () => { error.textContent = ''; });
    document.body.append(dlg);
    dlg.showModal();
    (dlg.querySelector('input') as HTMLInputElement | null)?.select();
  });
}

export async function confirmDialog(title: string, message: string, ok = 'OK'): Promise<boolean> {
  return (await showDialog({ title, body: message, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: ok, value: 'ok', primary: true }] })) === 'ok';
}

export async function messageDialog(title: string, message: Node | string): Promise<void> {
  await showDialog({ title, body: message, buttons: [{ label: 'OK', value: 'ok', primary: true }] });
}

export function numberField(label: string, name: string, value: number, min: number, max: number, step = 1): HTMLLabelElement {
  return h('label.field', {}, h('span', {}, label), h('input', { type: 'number', name, value: String(value), min, max, step }));
}

/** What is wrong with a map size someone typed, or null. */
export function sizeProblem(width: number, height: number): string | null {
  const ok = (n: number) => Number.isInteger(n) && n >= MIN_MAP_SIDE && n <= MAX_MAP_SIDE;
  return ok(width) && ok(height) ? null : `Width and height must be whole numbers from ${MIN_MAP_SIDE} to ${MAX_MAP_SIDE}.`;
}

export type { NewMapChoice } from '../templates/templates';

/** The New map window: a name, and Blank (with a size) or one of the templates, shown as cards. */
export async function showNewMapDialog(): Promise<NewMapChoice | null> {
  const BLANK_NAME = 'Untitled map';
  const name = h('input', { type: 'text', name: 'name', value: BLANK_NAME });
  const width = numberField('Width (squares)', 'width', 30, MIN_MAP_SIDE, MAX_MAP_SIDE);
  const height = numberField('Height (squares)', 'height', 20, MIN_MAP_SIDE, MAX_MAP_SIDE);
  const sizeInputs = [width, height].map((f) => f.querySelector('input') as HTMLInputElement);
  /** Until the GM types a name, the Name field follows the card they pick. */
  let typed = false;
  name.addEventListener('input', () => (typed = true));

  const card = (id: string, title: string, detail: string, blurb: string, picture: HTMLElement) =>
    h('label.template-card', { dataset: { template: id } },
      h('input', { type: 'radio', name: 'template', value: id, checked: id === 'blank' }),
      picture,
      h('span.template-name', {}, title),
      h('span.template-size', {}, detail),
      h('span.template-blurb', {}, blurb));
  const cards = h('div.template-cards', { role: 'radiogroup', 'aria-label': 'Start from' },
    card('blank', 'Blank', 'Any size', 'An empty map of grass, the size you choose.', h('span.template-picture.blank')),
    ...TEMPLATES.map((t) => card(t.id, t.name, `${t.width} × ${t.height} squares`, t.blurb,
      h('img.template-picture', { src: templateThumb(t.id) ?? '', alt: '', loading: 'lazy' }))),
  );
  const chosen = (): MapTemplate | undefined =>
    templateById((cards.querySelector('input:checked') as HTMLInputElement | null)?.value ?? 'blank');
  cards.addEventListener('change', () => {
    const t = chosen();
    for (const i of sizeInputs) i.disabled = !!t;
    if (!typed) name.value = t?.name ?? BLANK_NAME;
  });

  const body = h('div.form.new-map', {},
    h('label.field', {}, h('span', {}, 'Name'), name),
    cards,
    h('div.size-fields', {}, width, height),
  );
  const read = (): NewMapChoice => {
    const t = chosen();
    const r: NewMapChoice = {
      name: name.value.trim() || (t?.name ?? BLANK_NAME),
      width: Number(sizeInputs[0].value),
      height: Number(sizeInputs[1].value),
    };
    if (t) r.template = t.id;
    return r;
  };
  const res = await showDialog({
    title: 'New map',
    body,
    wide: true,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Create', value: 'ok', primary: true }],
    validate: (v) => {
      if (v !== 'ok') return null;
      const r = read();
      if (r.template) return null;
      return sizeProblem(r.width, r.height);
    },
  });
  return res === 'ok' ? read() : null;
}

/** Asks for one line of text. An empty answer keeps `value`. Resolves null if cancelled. */
async function askText(title: string, label: string, value: string, ok: string): Promise<string | null> {
  const input = h('input', { type: 'text', name: 'name', value });
  const body = h('div.form', {}, h('label.field', {}, h('span', {}, label), input));
  const res = await showDialog({ title, body, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: ok, value: 'ok', primary: true }] });
  return res === 'ok' ? input.value.trim() || value : null;
}

export function showNewProjectDialog(): Promise<string | null> {
  return askText('New project', 'Project name', 'Untitled project', 'Next');
}

export function showRenameDialog(title: string, label: string, value: string): Promise<string | null> {
  return askText(title, label, value, 'Rename');
}

/** Asks which kind of art a folder holds and how big one square is in its images. */
export async function showImportFolderDialog(label: string): Promise<{ category: 'ground' | 'object'; pxPerSquare: number } | null> {
  const body = h('div.form', {},
    h('p', {}, `Add images from “${label}”.`),
    h('label.field', {}, h('span', {}, 'These images are'),
      h('select', { name: 'category' }, h('option', { value: 'object' }, 'Objects (props, furniture, trees)'), h('option', { value: 'ground' }, 'Ground textures (tileable)'))),
    numberField('Pixels per square in this art', 'pxPerSquare', 256, 8, 2048),
    h('p.hint', {}, 'Most battle-map art packs use 256 or 300 pixels per square. Check the pack’s readme if unsure.'),
  );
  const res = await showDialog({
    title: 'Add art folder', body,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Add', value: 'ok', primary: true }],
    validate: (v) => {
      const px = Number((body.querySelector('[name=pxPerSquare]') as HTMLInputElement).value);
      return v === 'ok' && !(px >= 8 && px <= 2048) ? 'Pixels per square must be between 8 and 2048.' : null;
    },
  });
  if (res !== 'ok') return null;
  return {
    category: (body.querySelector('[name=category]') as HTMLSelectElement).value as 'ground' | 'object',
    pxPerSquare: Number((body.querySelector('[name=pxPerSquare]') as HTMLInputElement).value),
  };
}

/** Runs one user action at a time; `idle()` resolves once none is running. */
export interface ActionGuard {
  (title: string, fn: () => Promise<void>): () => Promise<void>;
  idle(): Promise<void>;
}

/**
 * Wraps user actions (save, open, export, import…) so that only one runs at a time —
 * a second click while one is running does nothing — and any failure is shown in a
 * dialog instead of being lost.
 */
export function actionGuard(): ActionGuard {
  let running: Promise<void> | null = null;
  const guard = ((title: string, fn: () => Promise<void>) => async () => {
    if (running) return;
    let done!: () => void;
    running = new Promise((r) => (done = r));
    try {
      await fn();
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : String(e);
      await messageDialog(title, why);
    } finally {
      running = null;
      done();
    }
  }) as ActionGuard;
  guard.idle = () => running ?? Promise.resolve();
  return guard;
}
