// PROTOTYPE: folder handles (File System Access API) by key, in IndexedDB, which the page (it
// picks folders) and the CellB worker (its "local" backend opens them) share.

/** Folder handles by key, in IndexedDB (shared by the page and its workers). */
export const handles = {
  db: () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open("platform-model-handles", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("handles");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }),
  async get(key) {
    const db = await handles.db();
    return new Promise((resolve, reject) => {
      const req = db.transaction("handles").objectStore("handles").get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async keys() {
    const db = await handles.db();
    return new Promise((resolve, reject) => {
      const req = db.transaction("handles").objectStore("handles").getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async put(key, handle) {
    const db = await handles.db();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("handles", "readwrite");
      tx.objectStore("handles").put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
};
