import type { App } from '../app';
import type { MapDoc } from '../model/types';
import type { OutputFolder } from '../platform/types';
import { prepareExport, prepareSecrets, type ExportOptions, type PreparedExport } from './exportFlow';

/** What an export makes of one floor. `gm`: the picture of what its file leaves out. */
export interface FloorFile {
  floor: string;
  file: PreparedExport;
  gm: PreparedExport | null;
}

/** What a computer may take two names by: not all tell capitals apart, or an accent that is a sign of its own. */
const sameAs = (name: string) => name.normalize('NFC').toLowerCase();

/** File names that differ from each other on any computer: those that come later get a number. */
export function differentNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    let out = name;
    for (let n = 2; used.has(sameAs(out)); n++) out = `${name.slice(0, dot)} ${n}${name.slice(dot)}`;
    used.add(sameAs(out));
    return out;
  });
}

/** The files of one floor, or of what a blocking issue left of them: then its `data` is null. */
export async function prepareFloor(app: App, doc: MapDoc, opts: ExportOptions & { gmPicture: boolean }): Promise<FloorFile> {
  const file = await prepareExport(app, opts, doc);
  return { floor: doc.name, file, gm: file.data && file.secrets && opts.kind === 'uvtt' && opts.gmPicture ? await prepareSecrets(app, file.secrets, opts) : null };
}

/** One entry per floor, highest first, with file names that differ from each other. They are drawn one after the other: a picture can take 1 GB while it is made. */
export async function prepareFloors(app: App, docs: readonly MapDoc[], opts: ExportOptions & { gmPicture: boolean }, onFloor: (n: number, of: number) => void): Promise<FloorFile[]> {
  const out: FloorFile[] = [];
  for (const [i, doc] of docs.entries()) {
    onFloor(i + 1, docs.length);
    out.push(await prepareFloor(app, doc, opts));
  }
  const all = filesOf(out), names = differentNames(all.map((f) => f.filename));
  all.forEach((f, i) => { f.filename = names[i]; });
  return out;
}

export const filesOf = (floors: readonly FloorFile[]): PreparedExport[] => floors.flatMap(({ file, gm }) => (gm ? [file, gm] : [file]));

/** Writes them one after the other; stops at the first that fails and says which are there. */
export async function saveFloors(folder: OutputFolder, files: { name: string; data: Uint8Array }[]): Promise<{ saved: string[]; failed: { name: string; why: string } | null }> {
  const saved: string[] = [];
  for (const { name, data } of files) {
    try {
      await folder.write(name, data);
    } catch (e) {
      return { saved, failed: { name, why: e instanceof Error ? e.message : String(e) } };
    }
    saved.push(name);
  }
  return { saved, failed: null };
}
