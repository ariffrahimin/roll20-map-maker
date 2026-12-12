/** A folder the user picked. `id` is a path on desktop, or an opaque key in the browser. */
export type FolderRef = { id: string; label: string };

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
export interface Platform {
  readonly isMac: boolean;
  pickFolder(): Promise<FolderRef | null>;
  listImages(f: FolderRef): Promise<ImageEntry[]>;
  readFile(path: string): Promise<Uint8Array>;
  /** Returns where it was saved, or null if the user cancelled. */
  saveFile(suggestedName: string, data: Uint8Array, filter: FileFilter): Promise<string | null>;
  openFile(filter: FileFilter): Promise<{ name: string; data: Uint8Array } | null>;
  appDataWrite(key: string, data: Uint8Array): Promise<void>;
  appDataRead(key: string): Promise<Uint8Array | null>;
  /**
   * Called once at startup: when the user tries to close the window or leave the page while
   * `isDirty()` is true, ask with `confirmClose()` (desktop) or the browser's own prompt (web).
   */
  guardClose(isDirty: () => boolean, confirmClose: () => Promise<boolean>): void;
}
