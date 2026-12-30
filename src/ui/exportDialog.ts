import type { App } from '../app';
import { prepareExport, prepareSecrets, type ExportOptions, type PreparedExport } from '../export/exportFlow';
import { DEFAULT_PPG, PPG_OPTIONS, checkDimensions, exportPixelSize, largestAllowedPpg } from '../export/sizing';
import { messageDialog, showDialog } from './dialogs';
import { h } from './dom';
import { roofsLayer } from '../model/layers';
import { roofGroups } from '../model/roofs';
import { hasSecrets, secretsOf } from '../model/secrets';
import { copyNotesButton } from './copyNotes';
import { doneText, hiddenText, type SavedFile } from './exportText';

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
  const row = h('div.field', { dataset: { secrets: name } }, h('span', {}, label), h('div.segmented', { role: 'group', ariaLabel: label }, ...buttons));
  return { row, value: () => now };
}

/** Asks for export settings. Resolves with the chosen options, or null if cancelled. */
function askOptions(app: App, initial: Choice): Promise<Choice | null> {
  return new Promise((resolve) => {
    const doc = app.doc;
    const radio = (value: ExportOptions['kind'], title: string, sub: string) => h('label.choice', {},
      h('input', { type: 'radio', name: 'kind', value, checked: initial.kind === value }),
      h('span', {}, title, h('small', {}, sub)));
    const ppg = h('select', { name: 'ppg' }, ...PPG_OPTIONS.map((p) => h('option', { value: String(p), selected: p === initial.ppg }, `${p} px per square${p === DEFAULT_PPG ? ' (Roll20 default)' : ''}`)));
    const format = h('select', { name: 'format' }, h('option', { value: 'png', selected: initial.format === 'png' }, 'PNG (best quality)'), h('option', { value: 'webp', selected: initial.format === 'webp' }, 'WebP (smaller file)'));
    const size = h('p.size');
    const issue = h('p.error');
    const fix = h('button', { type: 'button', dataset: { fix: 'ppg' }, hidden: true });
    // Roofs cover the rooms' insides; say how to export those instead.
    const roofHint = !roofsLayer(doc).hidden && roofGroups(doc).length > 0
      ? h('p.hint', { dataset: { roofHint: '' } }, 'Roofs are shown. Hide the Roofs layer to export the inside.')
      : null;
    // What the players don't get, and what the GM does. Nothing of it on a map without secrets.
    const secrets = hasSecrets(doc) ? secretsOf(doc) : null;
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
      const s = exportPixelSize(doc, Number(ppg.value));
      size.textContent = `Image size: ${s.width} × ${s.height} px (${doc.width} × ${doc.height} squares)`;
      const issues = checkDimensions(s);
      issue.textContent = issues.map((i) => i.message).join(' ');
      issue.className = issues.some((i) => i.blocking) ? 'error' : 'hint';
      const blocked = issues.some((i) => i.blocking);
      ok.disabled = blocked;
      const best = largestAllowedPpg(doc);
      fix.hidden = !blocked || !best;
      if (best) fix.textContent = `Use ${best} px`;
      if (!secrets) return;
      const image = read().kind === 'image';
      audience.row.hidden = !image;
      doors.row.hidden = gmRow.hidden = image;
      summary.textContent = image && audience.value() === 'gm' ? 'Shows everything, secrets too.' : hiddenText(secrets);
    };
    fix.addEventListener('click', () => {
      const best = largestAllowedPpg(doc);
      if (best) ppg.value = String(best);
      update();
    });
    const dlg = h('dialog.modal', {},
      h('h2', {}, 'Export for Roll20'),
      h('div.form', {},
        radio('uvtt', 'Roll20 map file (.uvtt)', 'Image plus walls, doors, windows and lights. Upload it from Roll20’s Page Menu.'),
        radio('image', 'Image only', 'Just the picture. You draw walls in Roll20 yourself.'),
        h('label.field', {}, h('span', {}, 'Resolution'), ppg),
        h('label.field', {}, h('span', {}, 'Image format'), format),
        size,
        ...(secrets ? [audience.row, summary, ...(secrets.doors ? [doors.row] : []), gmRow] : []),
        roofHint, issue, fix),
      h('div.buttons', {}, cancel, ok));
    const close = (v: Choice | null) => {
      dlg.close();
      dlg.remove();
      resolve(v);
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

/** What was chosen in this window last, until the app closes or an export setting changes. */
let lastOptions: Choice | null = null;

/** The next export starts from the settings again. */
export function forgetExportChoice(): void {
  lastOptions = null;
}

const savedFile = (p: PreparedExport, opts: ExportOptions): SavedFile =>
  // The size that was exported: the map may have another by now.
  ({ name: p.filename, bytes: p.bytes, asPng: opts.format === 'webp' && p.format !== 'webp', across: p.width / opts.ppg, down: p.height / opts.ppg });

/** The whole export flow: options → render → size warnings → save → instructions. */
export async function exportWithDialog(app: App): Promise<void> {
  const s = app.settings.get();
  let opts = await askOptions(app, lastOptions ?? { kind: s.exportKind, ppg: s.exportPpg, format: s.exportFormat, audience: 'players', secretDoors: 'wall', gmPicture: true });
  asking: while (opts) {
    lastOptions = opts;
    const map = await prepareExport(app, opts);
    const gm = map.data && map.secrets && opts.kind === 'uvtt' && opts.gmPicture ? await prepareSecrets(app, map.secrets, opts) : null;
    const files = gm ? [map, gm] : [map];
    for (const p of files) {
      if (p.data) continue;
      await messageDialog('Could not export the map', p.issues.map((i) => i.message).join(' '));
      return;
    }
    // Both are asked about before any is saved: another format or size is one for both.
    for (const p of files) {
      const tooBig = p.issues.find((i) => i.kind === 'file-over-free-limit');
      if (!tooBig) continue;
      const choice = await showDialog({
        title: p === gm ? "The GM's picture is large for a Free Roll20 account" : 'File is large for a Free Roll20 account',
        body: tooBig.message,
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          ...(opts.format !== 'webp' ? [{ label: 'Switch to WebP', value: 'webp' as const }] : []),
          ...(opts.ppg !== DEFAULT_PPG ? [{ label: `Use ${DEFAULT_PPG} px`, value: 'ppg' as const }] : []),
          { label: 'Export anyway', value: 'anyway', primary: true },
        ],
      });
      if (choice === 'webp') { opts = { ...opts, format: 'webp' }; continue asking; }
      if (choice === 'ppg') { opts = { ...opts, ppg: DEFAULT_PPG }; continue asking; }
      if (choice !== 'anyway') return;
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
    await messageDialog('Export complete', h('div', {}, ...text.map((t) => h('p', {}, t)), map.notes.length ? copyNotesButton(() => map.notes) : null));
    return;
  }
}
