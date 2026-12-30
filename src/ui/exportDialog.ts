import type { App } from '../app';
import { filesOf, prepareFloor, prepareFloors, saveFloors, type FloorFile } from '../export/exportFloors';
import type { ExportOptions, PreparedExport } from '../export/exportFlow';
import { floorShift } from '../model/floors';
import type { MapDoc } from '../model/types';
import { DEFAULT_PPG, PPG_OPTIONS, checkDimensions, exportPixelSize, largestAllowedPpg } from '../export/sizing';
import { messageDialog, showDialog } from './dialogs';
import { h } from './dom';
import { roofsLayer } from '../model/layers';
import { roofGroups } from '../model/roofs';
import { hasSecrets, secretsOf } from '../model/secrets';
import { copyNotesButton, floorsNotes, notesText } from './copyNotes';
import { doneFloorsText, doneText, failedText, hiddenText, leftOutText, type SavedFile } from './exportText';

/** What the window asks. `gmPicture`: also save the picture of what a map file leaves out. */
interface Choice extends ExportOptions { audience: 'players' | 'gm'; secretDoors: 'wall' | 'door'; gmPicture: boolean }

/** A choice of two, side by side. */
function two<T extends string>(name: string, label: string, options: readonly [T, string][], initial: T, onChange: () => void): { row: HTMLElement; value: () => T } {
  let now = initial;
  const mark = () => buttons.forEach((b, i) => {
    b.classList.toggle('active', options[i][0] === now);
    b.setAttribute('aria-pressed', String(options[i][0] === now));
  });
  const buttons = options.map(([value, text]) => h('button', { type: 'button', dataset: { value }, onclick: () => { now = value; mark(); onChange(); } }, text));
  mark();
  const row = h('div.field', { dataset: name === 'floors' ? { floors: '' } : { secrets: name } }, h('span', {}, label), h('div.segmented', { role: 'group', ariaLabel: label }, ...buttons));
  return { row, value: () => now };
}

/** The floors of a building an export is about. `left`: the names of those that can't be opened. */
interface Building { floors: readonly MapDoc[]; left: string[] }

const sameSize = (docs: readonly MapDoc[]) => docs.every((d) => d.width === docs[0].width && d.height === docs[0].height);
const sameCorner = (docs: readonly MapDoc[]) => docs.every((d) => { const by = floorShift(docs[0], d); return !by.x && !by.y; });

/** Asks for export settings. Resolves with the chosen options and maps, or null if cancelled. */
function askOptions(app: App, initial: Choice, { floors, left }: Building): Promise<{ opts: Choice; docs: readonly MapDoc[] } | null> {
  return new Promise((resolve) => {
    const several = floors.length > 1;
    const which = two('floors', 'Which floors', [['all', `All ${floors.length} floors`], ['one', 'Only this one']], several ? 'all' : 'one', () => update());
    const chosen = (): readonly MapDoc[] => (which.value() === 'all' ? floors : [app.doc]);
    const leftOut = left.length ? h('p.hint', { dataset: { leftOut: '' } }, leftOutText(left, 'is')) : null;
    const radio = (value: ExportOptions['kind'], title: string, sub: string) => h('label.choice', {},
      h('input', { type: 'radio', name: 'kind', value, checked: initial.kind === value }),
      h('span', {}, title, h('small', {}, sub)));
    const ppg = h('select', { name: 'ppg' }, ...PPG_OPTIONS.map((p) => h('option', { value: String(p), selected: p === initial.ppg }, `${p} px per square${p === DEFAULT_PPG ? ' (Roll20 default)' : ''}`)));
    const format = h('select', { name: 'format' }, h('option', { value: 'png', selected: initial.format === 'png' }, 'PNG (best quality)'), h('option', { value: 'webp', selected: initial.format === 'webp' }, 'WebP (smaller file)'));
    const size = h('p.size');
    const issue = h('p.error');
    const fix = h('button', { type: 'button', dataset: { fix: 'ppg' }, hidden: true });
    // Roofs cover the rooms' insides; say how to export those instead.
    const roofHint = h('p.hint', { dataset: { roofHint: '' } }, 'Roofs are shown. Hide the Roofs layer to export the inside.');
    const roofed = new Set((several ? floors : [app.doc]).filter((d) => !roofsLayer(d).hidden && roofGroups(d).length > 0));
    // What the players don't get, and what the GM does. Nothing of it on a map without secrets.
    const secrets = new Map((several ? floors : [app.doc]).filter(hasSecrets).map((d) => [d, secretsOf(d)]));
    const audience = two('audience', 'For', [['players', 'Players'], ['gm', 'GM']], initial.audience, () => update());
    const doors = two('doors', 'Secret doors', [['wall', 'Solid wall'], ['door', 'Roll20 door']], initial.secretDoors, () => update());
    const gmPicture = h('input', { type: 'checkbox', name: 'gm-picture', checked: initial.gmPicture });
    const gmRow = h('label.field.check', { dataset: { secrets: 'gm-picture' } }, gmPicture, h('span', {}, "Also save the GM's picture"));
    const summary = h('p.hint', { dataset: { secrets: 'summary' }, role: 'status' });
    const ok = h('button.primary', { type: 'button', dataset: { value: 'ok' } }, 'Export');
    const cancel = h('button', { type: 'button', dataset: { value: 'cancel' } }, 'Cancel');
    const read = (): Choice => ({
      kind: ((dlg.querySelector('input[name=kind]:checked') as HTMLInputElement)?.value ?? 'uvtt') as ExportOptions['kind'],
      ppg: Number(ppg.value),
      format: format.value as ExportOptions['format'],
      audience: audience.value(),
      secretDoors: doors.value(),
      gmPicture: gmPicture.checked,
    });
    const update = () => {
      const docs = chosen(), all = docs.length > 1, same = sameSize(docs), of = (d: MapDoc) => exportPixelSize(d, Number(ppg.value));
      const sizeOf = (d: MapDoc) => { const s = of(d); return `${s.width} × ${s.height} px (${d.width} × ${d.height} squares)`; };
      size.textContent = !all ? `Image size: ${sizeOf(docs[0])}` : same ? `Image size: ${sizeOf(docs[0])} for each floor` : `Image sizes: ${docs.map((d) => `${d.name} ${sizeOf(d)}`).join('; ')}`;
      const issues = docs.flatMap((d) => checkDimensions(of(d)).map((i) => ({ ...i, message: all ? `${d.name}: ${i.message}` : i.message })));
      const blocked = issues.some((i) => i.blocking);
      const apart = !all ? '' : !same ? "These floors have different sizes, so their squares won't match in Roll20." : sameCorner(docs) ? '' : "These floors begin at different corners, so their squares won't match in Roll20.";
      // Of a building the floors that can't be made come first, or alone.
      issue.textContent = blocked ? issues.filter((i) => i.blocking).map((i) => i.message).join(' ') : [...issues.map((i) => i.message), apart].filter(Boolean).join(' ');
      issue.className = blocked ? 'error' : 'hint';
      ok.disabled = blocked;
      const best = bestPpg(docs);
      fix.hidden = !blocked || !best;
      if (best) fix.textContent = `Use ${best} px`;
      roofHint.hidden = !docs.some((d) => roofed.has(d));
      const hidden = docs.flatMap((d) => secrets.get(d) ?? []), image = read().kind === 'image';
      summary.hidden = !hidden.length;
      audience.row.hidden = !hidden.length || !image;
      gmRow.hidden = !hidden.length || image;
      doors.row.hidden = image || !hidden.some((s) => s.doors);
      if (hidden.length) summary.textContent = image && audience.value() === 'gm' ? 'Shows everything, secrets too.' : hiddenText(...hidden);
    };
    fix.addEventListener('click', () => {
      const best = bestPpg(chosen());
      if (best) ppg.value = String(best);
      update();
    });
    const dlg = h('dialog.modal', {},
      h('h2', {}, 'Export for Roll20'),
      h('div.form', {},
        several ? which.row : null, leftOut,
        radio('uvtt', 'Roll20 map file (.uvtt)', 'Image plus walls, doors, windows and lights. Upload it from Roll20’s Page Menu.'),
        radio('image', 'Image only', 'Just the picture. You draw walls in Roll20 yourself.'),
        h('label.field', {}, h('span', {}, 'Resolution'), ppg),
        h('label.field', {}, h('span', {}, 'Image format'), format),
        size,
        ...(secrets.size ? [audience.row, summary, ...([...secrets.values()].some((s) => s.doors) ? [doors.row] : []), gmRow] : []),
        roofed.size ? roofHint : null, issue, fix),
      h('div.buttons', {}, cancel, ok));
    const close = (v: Choice | null) => {
      const docs = chosen();
      dlg.close();
      dlg.remove();
      resolve(v && { opts: v, docs });
    };
    ppg.addEventListener('change', update);
    dlg.querySelectorAll('input[name=kind]').forEach((r) => r.addEventListener('change', update));
    ok.addEventListener('click', () => close(read()));
    cancel.addEventListener('click', () => close(null));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(null);
    });
    dlg.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.append(dlg);
    update();
    dlg.showModal();
  });
}

/** The largest resolution at which all of these can be made. */
function bestPpg(docs: readonly MapDoc[]): number | null {
  const each = docs.map(largestAllowedPpg);
  return each.includes(null) ? null : Math.min(...(each as number[]));
}

/** What was chosen in this window last, but for which floors, until the app closes or an export setting changes. */
let lastOptions: Choice | null = null;

/** The next export starts from the settings again. */
export function forgetExportChoice(): void {
  lastOptions = null;
}

const savedFile = (p: PreparedExport, opts: ExportOptions): SavedFile =>
  // The size that was exported: the map may have another by now.
  ({ name: p.filename, bytes: p.bytes, asPng: opts.format === 'webp' && p.format !== 'webp', across: p.width / opts.ppg, down: p.height / opts.ppg });

/** Says that a file is large for Roll20. Gives what to export with then, the same options for "Export anyway", or null to stop. */
async function askTooBig(title: string, body: Node | string, opts: Choice): Promise<Choice | null> {
  const choice = await showDialog({
    title, body,
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      ...(opts.format !== 'webp' ? [{ label: 'Switch to WebP', value: 'webp' as const }] : []),
      ...(opts.ppg !== DEFAULT_PPG ? [{ label: `Use ${DEFAULT_PPG} px`, value: 'ppg' as const }] : []),
      { label: 'Export anyway', value: 'anyway', primary: true },
    ],
  });
  return choice === 'webp' ? { ...opts, format: 'webp' } : choice === 'ppg' ? { ...opts, ppg: DEFAULT_PPG } : choice === 'anyway' ? opts : null;
}
const tooBigIn = (p: PreparedExport) => p.issues.find((i) => i.kind === 'file-over-free-limit');

/** The whole export flow: options → render → size warnings → save → instructions. `left`: the names of floors of this building that can't be opened. */
export async function exportWithDialog(app: App, left: string[] = []): Promise<void> {
  const s = app.settings.get();
  const asked = await askOptions(app, lastOptions ?? { kind: s.exportKind, ppg: s.exportPpg, format: s.exportFormat, audience: 'players', secretDoors: 'wall', gmPicture: true }, { floors: app.floors(), left });
  if (!asked) return;
  if (asked.docs.length > 1) return exportFloors(app, asked.docs, asked.opts, left);
  let opts = asked.opts;
  asking: while (true) {
    lastOptions = opts;
    const { file: map, gm } = await prepareFloor(app, app.doc, opts);
    const files = gm ? [map, gm] : [map];
    for (const p of files) {
      if (p.data) continue;
      await messageDialog('Could not export the map', p.issues.map((i) => i.message).join(' '));
      return;
    }
    // Both are asked about before any is saved: another format or size is one for both.
    for (const p of files) {
      const tooBig = tooBigIn(p);
      if (!tooBig) continue;
      const next = await askTooBig(p === gm ? "The GM's picture is large for a Free Roll20 account" : 'File is large for a Free Roll20 account', tooBig.message, opts);
      if (!next) return;
      if (next !== opts) { opts = next; continue asking; }
    }
    if (!await app.platform.saveFile(map.filename, map.data!, map.filter)) return;
    let gmSaved: SavedFile | 'cancelled' | undefined;
    if (gm) {
      try {
        gmSaved = await app.platform.saveFile(gm.filename, gm.data!, gm.filter) ? savedFile(gm, opts) : 'cancelled';
      } catch (e) {
        throw new Error(`The map was saved, but the GM's picture could not be: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const text = doneText({ map: savedFile(map, opts), gm: gmSaved }, { ...opts, audience: map.forGm ? 'gm' : 'players' }, map.secrets?.walls.length ?? 0, map.notes.length);
    await messageDialog('Export complete', h('div', {}, ...text.map((t) => h('p', {}, t)), map.notes.length ? copyNotesButton(() => notesText(map.notes)) : null));
    return;
  }
}

/** Stands where the window was while the floors are drawn. It can't be closed: nothing is saved yet, and the end is near. */
function working(): { say(text: string): void; close(): void } {
  const text = h('p', { role: 'status', dataset: { working: '' } });
  const dlg = h('dialog.modal', {}, h('h2', {}, 'Export for Roll20'), text);
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  dlg.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') e.preventDefault(); });
  document.body.append(dlg);
  dlg.showModal();
  return { say: (t) => { text.textContent = t; }, close: () => { dlg.close(); dlg.remove(); } };
}

const paragraphs = (text: string[], ...more: (HTMLElement | null)[]) => h('div', {}, ...text.map((t) => h('p', {}, t)), ...more);

/** All floors of a building: one file each, into one folder. */
async function exportFloors(app: App, docs: readonly MapDoc[], first: Choice, left: string[]): Promise<void> {
  let opts = first, made: FloorFile[], files: PreparedExport[];
  while (true) {
    lastOptions = opts;
    const now = working();
    try {
      made = await prepareFloors(app, docs, opts, (n, of) => now.say(`Floor ${n} of ${of}`));
    } finally {
      now.close();
    }
    files = filesOf(made);
    const named = made.flatMap(({ floor, file, gm }) => [{ floor, p: file }, ...(gm ? [{ floor: `${floor}, the GM's picture`, p: gm }] : [])]);
    const none = named.filter(({ p }) => !p.data);
    if (none.length) return messageDialog('Could not export the maps', paragraphs(none.map(({ floor, p }) => `${floor}: ${p.issues.map((i) => i.message).join(' ')}`)));
    const big = named.flatMap(({ floor, p }) => { const i = tooBigIn(p); return i ? [`${floor}: ${i.message}`] : []; });
    if (!big.length) break;
    const next = await askTooBig(big.length > 1 ? 'These files are large for a Free Roll20 account' : 'File is large for a Free Roll20 account', paragraphs(big), opts);
    if (!next) return;
    if (next === opts) break;
    opts = next;
  }

  const folder = await app.platform.pickOutputFolder();
  if (!folder) return;
  const there: string[] = [];
  for (const f of files) if (await folder.has(f.filename)) there.push(f.filename);
  if (there.length) {
    const answer = await showDialog({
      title: `Replace ${there.length} file${there.length > 1 ? 's' : ''} in ${folder.label}?`, body: `${there.join(', ')}`,
      buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Replace', value: 'ok', primary: true }],
    });
    if (answer !== 'ok') return;
  }
  const { saved, failed } = await saveFloors(folder, files.map((f) => ({ name: f.filename, data: f.data! })));
  if (failed) return messageDialog('Export failed', failedText(folder.label, saved, files.length, failed.why));

  const maps = made.map((m) => m.file), sizes = new Set(maps.map((m) => `${m.width} ${m.height}`)), forGm = maps.some((m) => m.forGm), notes = made.map((m) => ({ floor: m.floor, notes: m.file.notes }));
  const text = doneFloorsText({
    folder: folder.label, floors: maps.length, gm: files.length - maps.length, asPng: opts.format === 'webp' && files.some((f) => f.format !== 'webp'), left,
    page: sizes.size === 1 && sameCorner(docs) ? { across: maps[0].width / opts.ppg, down: maps[0].height / opts.ppg } : null,
  }, { ...opts, audience: forGm ? 'gm' : 'players' }, maps.reduce((n, m) => n + (m.secrets?.walls.length ?? 0), 0), notes.reduce((n, m) => n + m.notes.length, 0));
  await messageDialog('Export complete', paragraphs(text, notes.some((n) => n.notes.length) ? copyNotesButton(() => floorsNotes(notes)) : null));
}
