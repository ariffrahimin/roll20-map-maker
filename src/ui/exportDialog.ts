import type { App } from '../app';
import { prepareExport, type ExportOptions } from '../export/exportFlow';
import { DEFAULT_PPG, PPG_OPTIONS, checkDimensions, exportPixelSize, largestAllowedPpg } from '../export/sizing';
import { messageDialog, showDialog } from './dialogs';
import { h } from './dom';
import { roofsLayer } from '../model/layers';
import { roofGroups } from '../model/roofs';

/** Asks for export settings. Resolves with the chosen options, or null if cancelled. */
function askOptions(app: App, initial: ExportOptions): Promise<ExportOptions | null> {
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
    const ok = h('button.primary', { type: 'button', dataset: { value: 'ok' } }, 'Export');
    const cancel = h('button', { type: 'button', dataset: { value: 'cancel' } }, 'Cancel');
    const read = (): ExportOptions => ({
      kind: ((dlg.querySelector('input[name=kind]:checked') as HTMLInputElement)?.value ?? 'uvtt') as ExportOptions['kind'],
      ppg: Number(ppg.value),
      format: format.value as ExportOptions['format'],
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
        size, roofHint, issue, fix),
      h('div.buttons', {}, cancel, ok));
    const close = (v: ExportOptions | null) => {
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    ppg.addEventListener('change', update);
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
let lastOptions: ExportOptions | null = null;

/** The next export starts from the settings again. */
export function forgetExportChoice(): void {
  lastOptions = null;
}

/** The whole export flow: options → render → size warnings → save → instructions. */
export async function exportWithDialog(app: App): Promise<void> {
  const s = app.settings.get();
  let opts = await askOptions(app, lastOptions ?? { kind: s.exportKind, ppg: s.exportPpg, format: s.exportFormat });
  while (opts) {
    lastOptions = opts;
    const p = await prepareExport(app, opts);
    if (!p.data) {
      await messageDialog('Could not export the map', p.issues.map((i) => i.message).join(' '));
      return;
    }
    const tooBig = p.issues.find((i) => i.kind === 'file-over-free-limit');
    if (tooBig) {
      const choice = await showDialog({
        title: 'File is large for a Free Roll20 account',
        body: tooBig.message,
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          ...(opts.format !== 'webp' ? [{ label: 'Switch to WebP', value: 'webp' as const }] : []),
          ...(opts.ppg !== DEFAULT_PPG ? [{ label: `Use ${DEFAULT_PPG} px`, value: 'ppg' as const }] : []),
          { label: 'Export anyway', value: 'anyway', primary: true },
        ],
      });
      if (choice === 'webp') { opts = { ...opts, format: 'webp' }; continue; }
      if (choice === 'ppg') { opts = { ...opts, ppg: DEFAULT_PPG }; continue; }
      if (choice !== 'anyway') return;
    }
    const saved = await app.platform.saveFile(p.filename, p.data, p.filter);
    if (!saved) return;
    const mb = (p.bytes / (1024 * 1024)).toFixed(1);
    const webpNote = opts.format === 'webp' && p.format !== 'webp' ? ' This system cannot write WebP, so the image was saved as PNG.' : '';
    // The size that was exported: the map may have another by now.
    const [across, down] = [p.width / opts.ppg, p.height / opts.ppg];
    const body = opts.kind === 'uvtt'
      ? `Saved ${p.filename} (${mb} MB).${webpNote} In Roll20, open the Page Menu and upload it as a Universal VTT file: the map, walls, doors, windows and lights come in together.`
      : `Saved ${p.filename} (${mb} MB).${webpNote} In Roll20, set the page size to ${across} × ${down} squares, then drop the image onto the Map layer and size it to fill the page.`;
    await messageDialog('Export complete', body);
    return;
  }
}

