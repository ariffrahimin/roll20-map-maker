/** A folder the user picked. `id` is a path on desktop, or an opaque key in the browser. */
export type FolderRef = { id: string; label: string };

/** A folder that files are written into. In the browser it is the downloads: nothing is known to be there already. */
export interface OutputFolder {
  label: string;
  has(name: string): Promise<boolean>;
  write(name: string, data: Uint8Array): Promise<void>;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface ImageEntry {
  path: string;
  /** Subfolder path relative to the picked folder, '' at the top. */
  group: string;
  name: string;
}

/** Everything the app needs from the operating system. Only src/platform may touch Tauri or browser file APIs. */
/** A newer version of the app, ready to download and install. */
export interface AvailableUpdate {
  version: string;
  /** The release's notes; may be empty. */
  notes: string;
  /** `progress` gets 0..1 (or null while the size is unknown). Rejects on failure. */
  download(progress: (fraction: number | null) => void): Promise<void>;
  /** Installs what was downloaded. Rejects on failure. On Windows it ends the app, so nothing may be left to do after it. */
  install(): Promise<void>;
}

export interface Platform {
  readonly isMac: boolean;
  /** True on desktop, where files have paths that can be remembered and reopened. */
  readonly remembersPaths: boolean;
  pickFolder(): Promise<FolderRef | null>;
  /** Asks for a folder to save several files in; null when cancelled. */
  pickOutputFolder(): Promise<OutputFolder | null>;
  listImages(f: FolderRef): Promise<ImageEntry[]>;
  readFile(path: string): Promise<Uint8Array>;
  /** Returns where it was saved, or null if the user cancelled. On desktop `onChosen` runs once a place is chosen, before the writing. */
  saveFile(suggestedName: string, data: Uint8Array, filter: FileFilter, onChosen?: () => void): Promise<string | null>;
  /** `path` is null where files have no path (the browser). */
  openFile(filter: FileFilter): Promise<{ name: string; data: Uint8Array; path: string | null } | null>;
  /** Asks for one or more files; empty when cancelled. `data` is null for one that can't be read. */
  openFiles(filter: FileFilter): Promise<{ name: string; data: Uint8Array | null }[]>;
  /** Writes to a known path without asking. The browser downloads it under the path's base name. */
  writeFile(path: string, data: Uint8Array): Promise<void>;
  fileExists(path: string): Promise<boolean>;
  /** Reads a path remembered from an earlier open or save. Desktop only; the browser throws. */
  openPath(path: string): Promise<{ name: string; data: Uint8Array; path: string }>;
  appDataWrite(key: string, data: Uint8Array): Promise<void>;
  appDataRead(key: string): Promise<Uint8Array | null>;
  /** Names of the app's own files that start with `prefix`, in no order. */
  appDataList(prefix: string): Promise<string[]>;
  /** Deletes one of the app's own files. One that is gone already is no error. */
  appDataDelete(key: string): Promise<void>;
  /**
   * Called once at startup: when the user tries to close the window or leave the page while
   * `isDirty()` is true (unsaved work, or a save still running), ask with `confirmClose()` (desktop) or the browser's own prompt (web).
   * `confirmClose()` may take as long as a save takes; true lets the window close. Requests made meanwhile are ignored,
   * so it must always come to a question the user can answer.
   */
  guardClose(isDirty: () => boolean, confirmClose: () => Promise<boolean>): void;
  /** A newer version, null if none, or throws if the check failed (offline, server error). Web: always null. */
  checkForUpdate(): Promise<AvailableUpdate | null>;
  /** Restarts the app after an install (desktop); never called on web. */
  relaunch(): Promise<void>;
  /** Opens a page of the app's website in the browser. On desktop it rejects when none can be opened. */
  openWeb(url: string): Promise<void>;
}
