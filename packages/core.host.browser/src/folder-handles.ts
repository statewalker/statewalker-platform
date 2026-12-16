// PROTOTYPE: folder handles (File System Access API) by key, in IndexedDB, which the page (it
// picks folders) and the CellB worker (its "local" backend opens them) share.

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const db = () => {
  const req = indexedDB.open("platform-model-handles", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("handles");
  return request(req);
};

export const folderHandles = {
  async get(key: string): Promise<FileSystemDirectoryHandle | undefined> {
    return request((await db()).transaction("handles").objectStore("handles").get(key));
  },
  async keys(): Promise<string[]> {
    const keys = await request(
      (await db()).transaction("handles").objectStore("handles").getAllKeys(),
    );
    return keys.map(String);
  },
  async put(key: string, handle: FileSystemDirectoryHandle): Promise<void> {
    const tx = (await db()).transaction("handles", "readwrite");
    tx.objectStore("handles").put(handle, key);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
