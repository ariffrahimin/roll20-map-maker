import type { AvailableUpdate, FileFilter, FolderRef, ImageEntry, OutputFolder, Platform } from './types';

const IMAGE_EXT = /\.(png|webp|jpe?g)$/i;

function pickFiles(opts: { directory: boolean; multiple?: boolean; accept?: string }): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (opts.directory) input.webkitdirectory = true;
    if (opts.multiple) input.multiple = true;
    if (opts.accept) input.accept = opts.accept;
    input.style.display = 'none';
    input.addEventListener('change', () => {
      resolve(Array.from(input.files ?? []));
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('map-maker', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const acceptOf = (filter: FileFilter) => filter.extensions.map((e) => `.${e}`).join(',');

/** Browser implementation, used by `npm run dev` and the automated tests. */
export class WebPlatform implements Platform {
  readonly isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  readonly remembersPaths = false;
  private folders = new Map<string, File[]>();
  private files = new Map<string, File>();
  private nextId = 1;

  async pickFolder(): Promise<FolderRef | null> {
    const files = await pickFiles({ directory: true });
    if (files.length === 0) return null;
    const id = `web-folder-${this.nextId++}`;
    this.folders.set(id, files);
    const label = files[0].webkitRelativePath.split('/')[0] || 'Folder';
    return { id, label };
  }

  async pickOutputFolder(): Promise<OutputFolder> {
    return { label: 'your downloads', has: async () => false, write: async (name, data) => this.download(name, data) };
  }

  async listImages(f: FolderRef): Promise<ImageEntry[]> {
    const out: ImageEntry[] = [];
    for (const file of this.folders.get(f.id) ?? []) {
      if (!IMAGE_EXT.test(file.name)) continue;
      const rel = file.webkitRelativePath || file.name;
      const parts = rel.split('/');
      const path = `${f.id}/${rel}`;
      this.files.set(path, file);
      out.push({ path, group: parts.slice(1, -1).join('/'), name: file.name });
    }
    return out;
  }

  async readFile(path: string): Promise<Uint8Array> {
    const file = this.files.get(path);
    if (!file) throw new Error(`File not available: ${path}`);
    return new Uint8Array(await file.arrayBuffer());
  }

  async saveFile(suggestedName: string, data: Uint8Array): Promise<string | null> {
    this.download(suggestedName, data);
    return suggestedName;
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    this.download(path.split(/[\\/]/).filter(Boolean).pop() ?? path, data);
  }

  async fileExists(): Promise<boolean> {
    return false;
  }

  async openPath(): Promise<{ name: string; data: Uint8Array; path: string }> {
    throw new Error('This browser cannot reopen files by path.');
  }

  private download(suggestedName: string, data: Uint8Array): void {
    const url = URL.createObjectURL(new Blob([data as BlobPart]));
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async openFile(filter: FileFilter): Promise<{ name: string; data: Uint8Array; path: string | null } | null> {
    const [file] = await pickFiles({ directory: false, accept: acceptOf(filter) });
    if (!file) return null;
    return { name: file.name, data: new Uint8Array(await file.arrayBuffer()), path: null };
  }

  async openFiles(filter: FileFilter): Promise<{ name: string; data: Uint8Array | null }[]> {
    const files = await pickFiles({ directory: false, multiple: true, accept: acceptOf(filter) });
    return Promise.all(files.map(async (f) => ({ name: f.name, data: await f.arrayBuffer().then((b) => new Uint8Array(b), () => null) })));
  }

  async appDataWrite(key: string, data: Uint8Array): Promise<void> {
    const db = await idb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(data, key);
      tx.oncomplete = () => resolve();
      // A browser with no room left says so only at the end, by this.
      tx.onabort = () => reject(tx.error);
    });
  }

  async appDataRead(key: string): Promise<Uint8Array | null> {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const req = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as Uint8Array | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async appDataList(prefix: string): Promise<string[]> {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const req = db.transaction('kv', 'readonly').objectStore('kv').getAllKeys();
      req.onsuccess = () => resolve(req.result.map(String).filter((k) => k.startsWith(prefix)));
      req.onerror = () => reject(req.error);
    });
  }

  async appDataDelete(key: string): Promise<void> {
    const db = await idb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete(key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  }

  guardClose(isDirty: () => boolean): void {
    // Browsers only allow their own "Leave site?" prompt here.
    window.addEventListener('beforeunload', (e) => {
      if (isDirty()) e.preventDefault();
    });
  }

  /** The browser build never updates itself. */
  async checkForUpdate(): Promise<AvailableUpdate | null> {
    return null;
  }

  async relaunch(): Promise<void> {}

  async openWeb(url: string): Promise<void> {
    window.open(url, '_blank', 'noopener');
  }
}
