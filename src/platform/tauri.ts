import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';
import { BaseDirectory, exists, mkdir, readDir, readFile, writeFile } from '@tauri-apps/plugin-fs';
import type { AvailableUpdate, FileFilter, FolderRef, ImageEntry, Platform } from './types';

const IMAGE_EXT = /\.(png|webp|jpe?g)$/i;

const sepOf = (path: string) => (path.includes('\\') && !path.includes('/') ? '\\' : '/');
const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** Desktop implementation using Tauri's dialog and file-system plugins. */
export class TauriPlatform implements Platform {
  readonly isMac = /Mac/.test(navigator.userAgent);
  readonly remembersPaths = true;

  async pickFolder(): Promise<FolderRef | null> {
    const path = await open({ directory: true, multiple: false, recursive: true, title: 'Choose a folder of art' });
    if (typeof path !== 'string') return null;
    return { id: path, label: basename(path) };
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

  async saveFile(suggestedName: string, data: Uint8Array, filter: FileFilter): Promise<string | null> {
    const path = await save({ defaultPath: suggestedName, filters: [filter] });
    if (!path) return null;
    await writeFile(path, data);
    return path;
  }

  async openFile(filter: FileFilter): Promise<{ name: string; data: Uint8Array; path: string | null } | null> {
    const path = await open({ directory: false, multiple: false, filters: [filter] });
    if (typeof path !== 'string') return null;
    return { name: basename(path), data: await readFile(path), path };
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    await writeFile(path, data);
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

  async appDataWrite(key: string, data: Uint8Array): Promise<void> {
    await mkdir('', { baseDir: BaseDirectory.AppData, recursive: true });
    await writeFile(key, data, { baseDir: BaseDirectory.AppData });
  }

  async appDataRead(key: string): Promise<Uint8Array | null> {
    if (!(await exists(key, { baseDir: BaseDirectory.AppData }))) return null;
    return readFile(key, { baseDir: BaseDirectory.AppData });
  }

  guardClose(isDirty: () => boolean, confirmClose: () => Promise<boolean>): void {
    // Webviews don't show beforeunload prompts on window close, so ask with the app's own dialog.
    void getCurrentWindow().onCloseRequested(async (e) => {
      if (isDirty() && !(await confirmClose())) e.preventDefault();
    });
  }

  /** Asks GitHub's latest release for a newer signed build (see docs/updates.md). Throws when offline. */
  async checkForUpdate(): Promise<AvailableUpdate | null> {
    const { check } = await import('@tauri-apps/plugin-updater');
    const u = await check();
    if (!u) return null;
    return {
      version: u.version,
      notes: u.body ?? '',
      install: async (progress) => {
        let total: number | null = null;
        let done = 0;
        await u.downloadAndInstall((e) => {
          if (e.event === 'Started') {
            total = e.data.contentLength ?? null;
            progress(total ? 0 : null);
          } else if (e.event === 'Progress') {
            done += e.data.chunkLength;
            progress(total ? Math.min(1, done / total) : null);
          }
        });
      },
    };
  }

  async relaunch(): Promise<void> {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  }
}
