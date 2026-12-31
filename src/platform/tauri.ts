import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';
import { BaseDirectory, exists, readDir, readFile } from '@tauri-apps/plugin-fs';
import type { AvailableUpdate, FileFilter, FolderRef, ImageEntry, OutputFolder, Platform } from './types';

const IMAGE_EXT = /\.(png|webp|jpe?g)$/i;

const sepOf = (path: string) => (path.includes('\\') && !path.includes('/') ? '\\' : '/');
const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/**
 * Desktop implementation using Tauri's dialog and file-system plugins. Writing goes through the app's own commands
 * (src-tauri/src/lib.rs) and not the plugin, which empties the old file before it writes the new one.
 */
export class TauriPlatform implements Platform {
  readonly isMac = /Mac/.test(navigator.userAgent);
  readonly remembersPaths = true;
  /** The last write to each place, until it is done. */
  private writing = new Map<string, Promise<void>>();

  private write(cmd: 'save_file' | 'save_app_data', header: 'path' | 'key', place: string, data: Uint8Array): Promise<void> {
    return this.inTurn(`${cmd} ${place}`, async () => invoke<void>(cmd, data, { headers: { [header]: encodeURIComponent(place) } })); // headers take plain letters only
  }

  /** One write at a time to each place, in the order asked, so an older one can't land last. */
  private inTurn(id: string, send: () => Promise<void>): Promise<void> {
    const before = this.writing.get(id);
    const now = (before ? before.then(send, send) : send()).finally(() => {
      if (this.writing.get(id) === now) this.writing.delete(id);
    });
    this.writing.set(id, now);
    return now;
  }

  async pickFolder(): Promise<FolderRef | null> {
    const path = await open({ directory: true, multiple: false, recursive: true, title: 'Choose a folder of art' });
    if (typeof path !== 'string') return null;
    return { id: path, label: basename(path) };
  }

  async pickOutputFolder(): Promise<OutputFolder | null> {
    const dir = await open({ directory: true, multiple: false, recursive: true, title: 'Choose a folder for the maps' });
    if (typeof dir !== 'string') return null;
    // A whole drive ends in its separator already.
    const place = (name: string) => `${dir}${/[\\/]$/.test(dir) ? '' : sepOf(dir)}${name}`;
    return { label: basename(dir), has: (name) => this.fileExists(place(name)), write: (name, data) => this.writeFile(place(name), data) };
  }

  async listImages(f: FolderRef): Promise<ImageEntry[]> {
    const sep = sepOf(f.id);
    const out: ImageEntry[] = [];
    const walk = async (dir: string, group: string[]) => {
      const entries = await readDir(dir);
      entries.sort((a, b) => Number(a.isDirectory) - Number(b.isDirectory) || a.name.localeCompare(b.name));
      for (const e of entries) {
        const path = `${dir}${sep}${e.name}`;
        if (e.isDirectory) await walk(path, [...group, e.name]);
        else if (e.isFile && IMAGE_EXT.test(e.name)) out.push({ path, group: group.join('/'), name: e.name });
      }
    };
    await walk(f.id, []);
    return out;
  }

  readFile(path: string): Promise<Uint8Array> {
    return readFile(path);
  }

  async saveFile(suggestedName: string, data: Uint8Array, filter: FileFilter, onChosen?: () => void): Promise<string | null> {
    const path = await save({ defaultPath: suggestedName, filters: [filter] });
    if (!path) return null;
    onChosen?.();
    await this.writeFile(path, data);
    return path;
  }

  async openFile(filter: FileFilter): Promise<{ name: string; data: Uint8Array; path: string | null } | null> {
    const path = await open({ directory: false, multiple: false, filters: [filter] });
    if (typeof path !== 'string') return null;
    return { name: basename(path), data: await readFile(path), path };
  }

  async openFiles(filter: FileFilter): Promise<{ name: string; data: Uint8Array | null }[]> {
    const paths = await open({ directory: false, multiple: true, filters: [filter] });
    return Promise.all((paths ?? []).map(async (path) => ({ name: basename(path), data: await readFile(path).catch(() => null) })));
  }

  writeFile(path: string, data: Uint8Array): Promise<void> {
    return this.write('save_file', 'path', path, data);
  }

  async fileExists(path: string): Promise<boolean> {
    try {
      return await exists(path);
    } catch {
      return false; // a path the app may not reach counts as missing
    }
  }

  async openPath(path: string): Promise<{ name: string; data: Uint8Array; path: string }> {
    return { name: basename(path), data: await readFile(path), path };
  }

  appDataWrite(key: string, data: Uint8Array): Promise<void> {
    return this.write('save_app_data', 'key', key, data);
  }

  async appDataRead(key: string): Promise<Uint8Array | null> {
    if (!(await exists(key, { baseDir: BaseDirectory.AppData }))) return null;
    return readFile(key, { baseDir: BaseDirectory.AppData });
  }

  appDataList(prefix: string): Promise<string[]> {
    return invoke('list_app_data', { prefix });
  }

  appDataDelete(key: string): Promise<void> {
    return this.inTurn(`save_app_data ${key}`, () => invoke('delete_app_data', { key }));
  }

  guardClose(isDirty: () => boolean, confirmClose: () => Promise<boolean>): void {
    // Webviews don't show beforeunload prompts on window close, so ask with the app's own dialog. One question at a time:
    // Cmd+Q held down asks to close again and again.
    let asking = false;
    void getCurrentWindow().onCloseRequested(async (e) => {
      if (asking) return e.preventDefault();
      asking = true;
      try {
        if (isDirty() && !(await confirmClose())) e.preventDefault();
      } finally {
        asking = false;
      }
    });
  }

  /** Asks the website, and GitHub when that fails, for a newer signed build (see docs/updates.md). Throws when neither answers. */
  async checkForUpdate(): Promise<AvailableUpdate | null> {
    const { check } = await import('@tauri-apps/plugin-updater');
    // For each address: one that takes the question and then says nothing must not keep the next from being asked.
    const u = await check({ timeout: 30_000 });
    if (!u) return null;
    return {
      version: u.version,
      notes: u.body ?? '',
      download: async (progress) => {
        let total: number | null = null;
        let done = 0;
        await u.download((e) => {
          if (e.event === 'Started') {
            total = e.data.contentLength ?? null;
            progress(total ? 0 : null);
          } else if (e.event === 'Progress') {
            done += e.data.chunkLength;
            progress(total ? Math.min(1, done / total) : null);
          }
        });
      },
      install: () => u.install(),
    };
  }

  async relaunch(): Promise<void> {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  }

  async openWeb(url: string): Promise<void> {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  }
}
