import { unzipSync, strFromU8, strToU8 } from 'fflate';
import type { AssetMeta, StoredAsset } from '../assets/types';
import type { AssetId, MapDoc } from '../model/types';
import { ProjectFormatError, assetEntries, carriedArt, loadProject, mapEntries, readAssetEntries, readMapEntries, zipEntries, type PictureChoice } from './projectFile';

export const PROJECT_FORMAT = 1;
export const PROJECT_FILTER = { name: 'Map project', extensions: ['mapproject'] };
export const OPEN_FILTER = { name: 'Map project or map', extensions: ['mapproject', 'battlemap'] };

const ID_RE = /^[a-z0-9]{8}$/;
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newMapId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => ID_CHARS[b % ID_CHARS.length]).join('');
}

export interface ArchiveMap {
  id: string;
  name: string;
  /** null when the map could not be read. */
  doc: MapDoc | null;
  /** An unreadable map's entries, with the `maps/<id>/` prefix removed. */
  raw?: Record<string, Uint8Array>;
  problem?: string;
}

export interface ProjectArchive {
  name: string;
  maps: ArchiveMap[];
}

export interface LoadedArchive extends ProjectArchive {
  userAssets: Map<AssetId, StoredAsset>;
  /** Images readable maps use that the file lacks. */
  missing: AssetId[];
  names: Map<AssetId, string>;
  /** Every image id in the file's index. */
  fileAssets: Set<AssetId>;
  /** What the file's index says of each image, also of those the file lacks. */
  fileMetas: Map<AssetId, AssetMeta>;
}

/** Writes the project. Images are those readable maps use, then those in `keepAssets`, each once; `choice` may leave some of their files out. */
export function saveProjectArchive(p: ProjectArchive, userAssets: Map<AssetId, StoredAsset>, keepAssets?: ReadonlySet<AssetId>, choice?: PictureChoice): Uint8Array {
  return zipEntries(projectEntries(p, userAssets, keepAssets, choice));
}

/** The files that `saveProjectArchive` writes. Some are the maps' own memory, not a copy of it. */
export function projectEntries(p: ProjectArchive, userAssets: Map<AssetId, StoredAsset>, keepAssets?: ReadonlySet<AssetId>, choice?: PictureChoice): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {
    'project.json': strToU8(JSON.stringify({ format: PROJECT_FORMAT, name: p.name, maps: p.maps.map((m) => ({ id: m.id, name: m.name })) })),
  };
  const ids = new Set<AssetId>();
  for (const m of p.maps) {
    const entries = m.doc ? mapEntries(m.doc) : (m.raw ?? {});
    for (const [path, bytes] of Object.entries(entries)) files[`maps/${m.id}/${path}`] = bytes;
    if (m.doc) for (const id of carriedArt(m.doc)) ids.add(id);
  }
  for (const id of keepAssets ?? []) ids.add(id);
  return Object.assign(files, assetEntries(ids, userAssets, choice));
}

function unzipOrThrow(zip: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(zip);
  } catch {
    throw new ProjectFormatError('This file is not a map project.');
  }
}

export function loadProjectArchive(zip: Uint8Array): LoadedArchive {
  const files = unzipOrThrow(zip);
  if (!files['project.json']) throw new ProjectFormatError('This file is not a map project.');
  const damaged = () => new ProjectFormatError('The project data in this file is damaged.');
  let raw: any;
  try {
    raw = JSON.parse(strFromU8(files['project.json']));
  } catch {
    throw damaged();
  }
  if (!raw || typeof raw !== 'object') throw damaged();
  if (typeof raw.format === 'number' && raw.format > PROJECT_FORMAT) {
    throw new ProjectFormatError(`This project was made by a newer version of the app (format ${raw.format}).`);
  }
  if (raw.format !== PROJECT_FORMAT || typeof raw.name !== 'string' || !Array.isArray(raw.maps) || raw.maps.length === 0) throw damaged();
  const seen = new Set<string>();
  for (const m of raw.maps) {
    if (!m || typeof m.id !== 'string' || !ID_RE.test(m.id) || seen.has(m.id) || typeof m.name !== 'string') throw damaged();
    seen.add(m.id);
  }

  const maps: ArchiveMap[] = raw.maps.map((m: { id: string; name: string }): ArchiveMap => {
    const prefix = `maps/${m.id}/`;
    const entries: Record<string, Uint8Array> = {};
    for (const [path, bytes] of Object.entries(files)) if (path.startsWith(prefix)) entries[path.slice(prefix.length)] = bytes;
    try {
      const doc = readMapEntries(entries);
      return { id: m.id, name: doc.name, doc };
    } catch (e) {
      const problem = e instanceof ProjectFormatError ? e.message : 'The map data in this file is damaged.';
      return { id: m.id, name: m.name, doc: null, raw: entries, problem };
    }
  });

  const { userAssets, names, metas } = readAssetEntries(files);
  const missing = [...new Set(maps.flatMap((m) => (m.doc ? carriedArt(m.doc) : [])))].filter((id) => !userAssets.has(id));
  return { name: raw.name, maps, userAssets, missing, names, fileAssets: new Set(names.keys()), fileMetas: metas };
}

export function isProjectArchive(zip: Uint8Array): boolean {
  try {
    return 'project.json' in unzipSync(zip);
  } catch {
    return false;
  }
}

export function archiveFromBattlemap(zip: Uint8Array): LoadedArchive {
  const { doc, userAssets, missing, names, metas } = loadProject(zip);
  return { name: doc.name, maps: [{ id: newMapId(), name: doc.name, doc }], userAssets, missing, names, fileAssets: new Set(names.keys()), fileMetas: metas };
}
