import type { App } from '../app';
import type { FileFilter } from '../platform/types';
import { encodeImage, renderMapImage, toBase64, type ImageFormat } from './imageExport';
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
  const { width, height } = exportPixelSize(doc, opts.ppg);
  const issues = checkDimensions({ width, height });
  const base = { width, height, format: opts.format };
  const name = safeName(doc.name);
  const nothing = { ...base, data: null, bytes: 0, issues, filename: '', filter: { name: '', extensions: [] } };
  if (issues.some((i) => i.blocking)) return nothing;

  const canvas = await renderMapImage(app.renderer, doc, app.library, opts.ppg);
  const image = await encodeImage(canvas, opts.format);
  let data: Uint8Array, filename: string, filter: FileFilter;
  if (opts.kind === 'uvtt') {
    data = new TextEncoder().encode(serializeUvtt(buildUvtt(doc, toBase64(image.data), opts.ppg)));
    filename = `${name}.uvtt`;
    filter = { name: 'Universal VTT map', extensions: ['uvtt'] };
  } else {
    data = image.data;
    filename = `${name}.${image.format}`;
    filter = { name: image.format.toUpperCase() + ' image', extensions: [image.format] };
  }
  return { ...base, format: image.format, data, filename, filter, bytes: data.length, issues: [...issues, ...checkFileSize(data.length)] };
}

/** Prepare and save. Stops (without saving) on a blocking issue. */
export async function runExport(app: App, opts: ExportOptions): Promise<ExportResult> {
  const p = await prepareExport(app, opts);
  const result = { saved: null, issues: p.issues, width: p.width, height: p.height, bytes: p.bytes };
  if (!p.data) return result;
  return { ...result, saved: await app.platform.saveFile(p.filename, p.data, p.filter) };
}
