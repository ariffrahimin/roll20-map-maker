import type { RememberedFolder } from '../assets/library';
import { MAX_MAP_SIDE, MIN_MAP_SIDE } from '../model/types';
import { h } from './dom';
import { whichFloors } from './panel/fields';
import type { PackMap } from '../packs/artPacks';
import { TEMPLATES, floorsOf, templateById, type MapTemplate, type NewMapChoice } from '../templates/templates';
import { templateThumb } from '../templates/thumbs';

export interface DialogButton<T> {
  label: string;
  value: T;
  primary?: boolean;
}

/** Keeps everything else from being used while `work` goes on. Windows that it opens itself come on top. */
export async function busy<T>(words: string, work: () => Promise<T>): Promise<T> {
  const dlg = h('dialog.modal.busy', { 'aria-label': words }, h('p', { role: 'status' }, words));
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  // Some browsers close a window at the second Esc, whatever it says to the first.
  dlg.addEventListener('close', () => { if (dlg.isConnected) dlg.showModal(); });
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  document.body.append(dlg);
  dlg.showModal();
  try {
    return await work();
  } finally {
    dlg.remove();
  }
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
  /** Starts on the primary button, so Enter chooses it. */
  enter?: boolean;
  /** Closes the window by itself once this settles, as Esc would. */
  until?: Promise<unknown>;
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
      if (!dlg.isConnected) return;
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(null);
    });
    dlg.addEventListener('keydown', (e) => {
      // A key still held from before the window opened must not press the button it starts on.
      if (opts.enter && e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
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
    if (opts.enter) (dlg.querySelector('button.primary') as HTMLButtonElement | null)?.focus();
    if (opts.until) void opts.until.then(() => close(null), () => close(null));
  });
}

/** Whether any window of the app is open over the page. */
export const dialogOpen = (): boolean => document.querySelector('dialog[open]') !== null;

export async function confirmDialog(title: string, message: string, ok = 'OK'): Promise<boolean> {
  return (await showDialog({ title, body: message, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: ok, value: 'ok', primary: true }] })) === 'ok';
}

export async function messageDialog(title: string, message: Node | string): Promise<void> {
  await showDialog({ title, body: message, buttons: [{ label: 'OK', value: 'ok', primary: true }] });
}

export type SaveAnswer = 'save' | 'discard' | 'cancel';

/** Asks what to do with unsaved changes before the project goes. Esc is Cancel. `busy`: another action is running, unseen, and closing the app would stop it. */
export async function askSave(name: string, busy = false): Promise<SaveAnswer> {
  const ask = `Save the changes to “${name}” first?`;
  return (await showDialog<SaveAnswer>({
    title: 'Unsaved changes',
    body: busy ? h('div', {}, h('p', {}, 'Cartogrim is still busy with something else, such as an export. Closing stops it.'), h('p', {}, ask)) : ask,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't save", value: 'discard' }, { label: 'Save', value: 'save', primary: true }],
    enter: true,
  })) ?? 'cancel';
}

/** Asks whether to close the app although a save is still being written. Goes away when `over` settles; Esc and that count as 'stay'. */
export async function askStillSaving(name: string, over: Promise<unknown>): Promise<'close' | 'stay'> {
  return (await showDialog<'close' | 'stay'>({
    title: 'Still saving',
    body: `“${name}” is still being saved. If you close now, the changes since your last save may be lost.`,
    buttons: [{ label: 'Close anyway', value: 'close' }, { label: 'Stay open', value: 'stay', primary: true }],
    enter: true,
    until: over,
  })) ?? 'stay';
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
export async function showNewMapDialog(packMaps: readonly PackMap[] = []): Promise<NewMapChoice | null> {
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
  const sizeOf = (t: { width: number; height: number }, floors: number) => `${t.width} × ${t.height} squares${floors > 1 ? ` · ${floors} floors` : ''}`;
  const cards = h('div.template-cards', { role: 'radiogroup', 'aria-label': 'Start from' },
    card('blank', 'Blank', 'Any size', 'An empty map of grass, the size you choose.', h('span.template-picture.blank')),
    ...packMaps.map((m) => card(m.id, m.name, `${m.pack} · ${sizeOf(m, m.floors)}`, m.blurb,
      m.picture ? h('img.template-picture', { src: m.picture, alt: '', loading: 'lazy' }) : h('span.template-picture.blank'))),
    ...TEMPLATES.map((t) => card(t.id, t.name, sizeOf(t, floorsOf(t)), t.blurb,
      h('img.template-picture', { src: templateThumb(t.id) ?? '', alt: '', loading: 'lazy' }))),
  );
  const chosen = (): MapTemplate | undefined => {
    const id = (cards.querySelector('input:checked') as HTMLInputElement | null)?.value ?? 'blank';
    return templateById(id) ?? packMaps.find((m) => m.id === id);
  };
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

/** Asks for one line of text, with `more` below it. An empty answer keeps `value`. Resolves null if cancelled. */
async function askText(title: string, label: string, value: string, ok: string, more?: HTMLElement): Promise<string | null> {
  const input = h('input', { type: 'text', name: 'name', value });
  const body = h('div.form', {}, h('label.field', {}, h('span', {}, label), input), more);
  const res = await showDialog({ title, body, buttons: [{ label: 'Cancel', value: 'cancel' }, { label: ok, value: 'ok', primary: true }] });
  return res === 'ok' ? input.value.trim() || value : null;
}

export function showNewProjectDialog(): Promise<string | null> {
  return askText('New project', 'Project name', 'Untitled project', 'Next');
}

export function showRenameDialog(title: string, label: string, value: string, ok = 'Rename'): Promise<string | null> {
  return askText(title, label, value, ok);
}

/** The name to keep a room under, and of a house with `floors` whether all of them are kept; null when it isn't to be kept. `floors.all` is what is chosen at first. */
export async function showSaveRoomDialog(suggested: string, floors?: { count: number; all: boolean }): Promise<{ name: string; all: boolean } | null> {
  const which = floors && whichFloors(floors.count, floors.all), name = await askText('Save to Library', 'Name', suggested, 'Save', which?.row);
  return name === null ? null : { name, all: which?.value() === 'all' };
}

/** Asks which kind of art a folder holds and how big one square is in its images. `was` is what was said when it was added before. */
export async function showImportFolderDialog(label: string, was?: Pick<RememberedFolder, 'category' | 'pxPerSquare'>): Promise<{ category: 'ground' | 'object'; pxPerSquare: number } | null> {
  const body = h('div.form', {},
    h('p', {}, was ? `“${label}” is already in your Library. Add it again to bring in new images or to change these.` : `Add images from “${label}”.`),
    h('label.field', {}, h('span', {}, 'These images are'),
      h('select', { name: 'category' }, h('option', { value: 'object' }, 'Objects (furniture, crates, trees)'), h('option', { value: 'ground', selected: was?.category === 'ground' }, 'Ground textures (tileable)'))),
    numberField('Pixels per square in this art', 'pxPerSquare', was?.pxPerSquare ?? 256, 8, 2048),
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
  (title: string, fn: () => Promise<void>, left?: string): () => Promise<void>;
  /** Runs `fn` at once, also beside an action that is running. No other starts until both are done. */
  now(title: string, fn: () => Promise<void>, left?: string): Promise<void>;
  busy(): boolean;
  idle(): Promise<void>;
}

/**
 * Wraps user actions (save, open, export, import…) so that only one runs at a time —
 * a second click while one is running does nothing — and any failure is shown with `say`
 * instead of being lost: `left`, what a failure leaves as it was, then the reason. `refused` hears of an action that didn't start.
 */
export function actionGuard(say = messageDialog, refused?: () => void): ActionGuard {
  let running = 0;
  const waiting: (() => void)[] = [];
  const now = async (title: string, fn: () => Promise<void>, left?: string) => {
    running++;
    try {
      await fn();
    } catch (e) {
      const why = e instanceof Error && e.message ? e.message : String(e);
      await say(title, left ? `${left} ${why}` : why);
    } finally {
      if (!--running) for (const done of waiting.splice(0)) done();
    }
  };
  const guard = (title: string, fn: () => Promise<void>, left?: string) => async () => {
    if (running) refused?.();
    else await now(title, fn, left);
  };
  return Object.assign(guard, { now, busy: () => running > 0, idle: () => (running ? new Promise<void>((r) => waiting.push(r)) : Promise.resolve()) });
}
