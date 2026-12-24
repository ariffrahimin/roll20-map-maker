import type { App } from '../app';
import type { FileFilter } from '../platform/types';
import { drawStack, encodeImage, loadStack, toBase64, type ImageFormat } from './imageExport';
import { checkDimensions, checkFileSize, exportPixelSize, type ExportIssue } from './sizing';
import { buildUvtt, serializeUvtt } from './uvtt';

export interface ExportOptions {
  kind: 'uvtt' | 'image';
  ppg: number;
  format: ImageFormat;
}

export interface PreparedExport {
  /** The file's bytes, or null when a blocking issue stopped the export. */
  data: Uint8Array | null;
  filename: string;
  filter: FileFilter;
  issues: ExportIssue[];
  width: number;
  height: number;
  bytes: number;
  /** The image format actually written (WebP may fall back to PNG). */
  format: ImageFormat;
}

export interface ExportResult {
  saved: string | null;
  issues: ExportIssue[];
  width: number;
  height: number;
  bytes: number;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'map';

/** Render and encode the export without saving it. */
export async function prepareExport(app: App, opts: ExportOptions): Promise<PreparedExport> {
  const doc = app.doc;
  const name = safeName(doc.name);
  const measure = () => {
    const size = exportPixelSize(doc, opts.ppg), issues = checkDimensions(size);
    return { ...size, format: opts.format, issues, blocked: issues.some((i) => i.blocking) };
  };
  const nothing = ({ blocked: _, ...base }: ReturnType<typeof measure>): PreparedExport =>
    ({ ...base, data: null, bytes: 0, filename: '', filter: { name: '', extensions: [] } });
  const before = measure();
  if (before.blocked) return nothing(before);

  const stack = await loadStack(app.renderer, doc, app.library);
  // The map may have changed while its images loaded, and may again while the picture is encoded. So its size, picture
  // and walls are all taken here, with nothing awaited in between.
  const { blocked, ...base } = measure();
  if (blocked) {
    stack.destroy({ children: true });
    return nothing({ ...base, blocked });
  }
  const canvas = drawStack(app.renderer, stack, doc, opts.ppg);
  const uvtt = opts.kind === 'uvtt' ? buildUvtt(doc, '', opts.ppg) : null;

  const image = await encodeImage(canvas, opts.format);
  let data: Uint8Array, filename: string, filter: FileFilter;
  if (uvtt) {
    data = new TextEncoder().encode(serializeUvtt({ ...uvtt, image: toBase64(image.data) }));
    filename = `${name}.uvtt`;
    filter = { name: 'Universal VTT map', extensions: ['uvtt'] };
  } else {
    data = image.data;
    filename = `${name}.${image.format}`;
    filter = { name: image.format.toUpperCase() + ' image', extensions: [image.format] };
  }
  return { ...base, format: image.format, data, filename, filter, bytes: data.length, issues: [...base.issues, ...checkFileSize(data.length)] };
}

/** Prepare and save. Stops (without saving) on a blocking issue. */
export async function runExport(app: App, opts: ExportOptions): Promise<ExportResult> {
  const p = await prepareExport(app, opts);
  const result = { saved: null, issues: p.issues, width: p.width, height: p.height, bytes: p.bytes };
  if (!p.data) return result;
  return { ...result, saved: await app.platform.saveFile(p.filename, p.data, p.filter) };
}
