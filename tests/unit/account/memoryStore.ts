/** The app's own files, in memory. */
export function memoryStore() {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    appDataWrite: async (key: string, data: Uint8Array): Promise<void> => void files.set(key, data.slice()),
    appDataRead: async (key: string) => files.get(key) ?? null,
    appDataList: async (prefix: string) => [...files.keys()].filter((k) => k.startsWith(prefix)),
    appDataDelete: async (key: string): Promise<void> => void files.delete(key),
  };
}
