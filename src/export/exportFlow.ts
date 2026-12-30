import type { App } from '../app';
import type { FileFilter } from '../platform/types';
import { drawStack, encodeImage, loadStack, type ImageFormat } from './imageExport';
import { checkDimensions, checkFileSize, exportPixelSize, type ExportIssue } from './sizing';
import { doorsMap, hasSecrets, playersMap, secretPieces, secretsMap } from '../model/secrets';
import { notesOf } from '../model/texts';
import type { MapDoc, MapNote } from '../model/types';
import { buildUvtt, uvttBytes } from './uvtt';

export interface ExportOptions {
  kind: 'uvtt' | 'image';
  ppg: number;
  format: ImageFormat;
  /** Who an image is for; the GM's shows the secrets too. A map file is always for the players. */
  audience?: 'players' | 'gm';
  /** What a secret door is in a map file: solid wall unless it says otherwise. */
  secretDoors?: 'wall' | 'door';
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
  /** The secrets this file leaves out, as they were when it was made, for `prepareSecrets`; null when there are none. */
  secrets: MapDoc | null;
  /** The notes as they were when it was made, unless they are hidden. */
  notes: MapNote[];
  /** Whether it shows the map's secrets. */
  forGm: boolean;
}

export interface ExportResult {
  saved: string | null;
  issues: ExportIssue[];
  width: number;
  height: number;
  bytes: number;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'map';

/** What only the GM sees ends in this, so that the file isn't taken for the players'. */
const FOR_GM = ' (GM only)';

/** The map's secrets as they are now: what is done to the map later doesn't reach them. */
function secretsNow(doc: MapDoc): MapDoc | null {
  if (!hasSecrets(doc)) return null;
  const m = secretsMap(doc);
  // The ground isn't drawn, and it is large.
  return { ...m, layers: m.layers.map((l) => ({ ...l })), ...structuredClone({ objects: m.objects, scatter: m.scatter, paths: m.paths, walls: m.walls, ...(m.notes && { notes: m.notes }) }) };
}

/** Makes `into` equal to `from`. */
function refill(into: MapDoc, from: MapDoc): void {
  for (const k of Object.keys(into) as (keyof MapDoc)[]) if (!(k in from)) delete into[k];
  Object.assign(into, from);
}

const nothing = (at: Measured): PreparedExport =>
  ({ width: at.width, height: at.height, format: at.format, issues: at.issues, data: null, bytes: 0, filename: '', filter: { name: '', extensions: [] }, secrets: null, notes: [], forGm: false });

interface Measured { width: number; height: number; format: ImageFormat; issues: ExportIssue[]; blocked: boolean }
function measure(doc: MapDoc, opts: ExportOptions): Measured {
  const size = exportPixelSize(doc, opts.ppg), issues = checkDimensions(size);
  return { ...size, format: opts.format, issues, blocked: issues.some((i) => i.blocking) };
}

/** Render and encode the export without saving it. */
export async function prepareExport(app: App, opts: ExportOptions): Promise<PreparedExport> {
  const doc = app.doc, name = safeName(doc.name), forGm = opts.kind === 'image' && opts.audience === 'gm' && hasSecrets(doc);
  return prepare(app, opts, name, forGm, () => (forGm ? doc : playersMap(doc)), () => ({
    uvtt: opts.kind !== 'uvtt' ? null : opts.secretDoors === 'door' ? buildUvtt(doorsMap(doc), '', opts.ppg) : buildUvtt(playersMap(doc), '', opts.ppg, secretPieces(doc)),
    secrets: forGm ? null : secretsNow(doc),
    notes: doc.notes?.hidden ? [] : [...notesOf(doc)],
  }));
}

/** The GM's picture of what an export left out: see-through, and as large as the map. */
export async function prepareSecrets(app: App, secrets: MapDoc, opts: ExportOptions): Promise<PreparedExport> {
  return prepare(app, { ...opts, kind: 'image' }, safeName(secrets.name), true, () => secrets, () => ({ uvtt: null, secrets: null, notes: [] }));
}

/** `drawn` gives the map to draw as it is when asked, `rest` what else belongs to the file, of the same state. */
async function prepare(app: App, opts: ExportOptions, base: string, forGm: boolean, drawn: () => MapDoc, rest: () => { uvtt: ReturnType<typeof buildUvtt> | null; secrets: MapDoc | null; notes: MapNote[] }): Promise<PreparedExport> {
  const doc = { ...drawn() }, before = measure(doc, opts);
  if (before.blocked) return nothing(before);

  // One map all along, or the drawing would forget what it has loaded.
  let also!: ReturnType<typeof rest>;
  const stack = await loadStack(app.renderer, () => { refill(doc, drawn()); return doc; }, app.library, () => { also = rest(); });
  // The map may have changed while its images loaded, and may again while the picture is encoded. So its size, picture
  // and walls are all those of the last time it was read, with nothing awaited before they are drawn.
  const { blocked, ...made } = measure(doc, opts);
  if (blocked) {
    stack.destroy({ children: true });
    return nothing({ ...made, blocked });
  }
  const canvas = drawStack(app.renderer, stack, doc, opts.ppg), { uvtt, secrets, notes } = also;

  let image: Awaited<ReturnType<typeof encodeImage>>;
  try {
    image = await encodeImage(canvas, opts.format);
  } finally {
    // Gives its memory back (up to 1 GB) before the file is built.
    canvas.width = canvas.height = 0;
  }
  const name = forGm ? base + FOR_GM : base;
  let data: Uint8Array, filename: string, filter: FileFilter;
  if (uvtt) {
    data = uvttBytes(uvtt, image.data);
    filename = `${name}.uvtt`;
    filter = { name: 'Universal VTT map', extensions: ['uvtt'] };
  } else {
    data = image.data;
    filename = `${name}.${image.format}`;
    filter = { name: image.format.toUpperCase() + ' image', extensions: [image.format] };
  }
  return { ...made, format: image.format, data, filename, filter, bytes: data.length, issues: [...made.issues, ...checkFileSize(data.length)], secrets, notes, forGm };
}

/** Prepare and save. Stops (without saving) on a blocking issue. */
export async function runExport(app: App, opts: ExportOptions): Promise<ExportResult> {
  const p = await prepareExport(app, opts);
  const result = { saved: null, issues: p.issues, width: p.width, height: p.height, bytes: p.bytes };
  if (!p.data) return result;
  return { ...result, saved: await app.platform.saveFile(p.filename, p.data, p.filter) };
}
