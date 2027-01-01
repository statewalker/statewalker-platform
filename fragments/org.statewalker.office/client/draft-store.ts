// Edits of a Word document that its file does not hold yet, kept in this browser while they are
// unsaved: a page that ends (a reload, a phone that closes it, access taken away for a moment) has
// them again when the document is opened in it. They are one person's in one workspace, and one
// page's at a time: a second tab opens the file as it is. Signing out deletes them.

import {
  browserPerson,
  needsNoLogin,
  PERSONAL_DATABASE,
  RUNTIME,
} from "@statewalker/core.shell.browser/connection";
import type { EngineId } from "./saving.js";

/** What is kept of an unsaved document: the file it was edited from, as it was last read or written,
 * and the document as edited. */
export interface StoredDraft {
  own: Uint8Array;
  disk: Uint8Array;
  edited: ArrayBuffer;
  told: Record<string, number>;
  /** What another engine's edits took out of it, which the person is not told yet. */
  owed?: Record<string, number>;
  /** The engine that wrote `edited`; without it, the Document Viewer's. */
  by?: EngineId;
}
type Entry = StoredDraft & { at: number };

/** The browser's database; a test gives another. */
export interface DraftDatabase {
  get(key: string): Promise<Entry | undefined>;
  put(key: string, entry: Entry): Promise<void>;
  delete(key: string): Promise<void>;
  /** Forgets what is not to be kept: what was kept last `at` a time, under `key`. */
  tidy(stale: (key: string, at: number) => boolean): Promise<void>;
}

/** Edits nobody came back to are forgotten after this long. */
const KEPT_MS = 30 * 24 * 3600 * 1000;

const STORE = "drafts";
const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
async function inStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const opening = indexedDB.open(`${PERSONAL_DATABASE}word-drafts`, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
  const db = await settled(opening);
  try {
    const transaction = db.transaction(STORE, mode);
    const written = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
    const [done] = await Promise.all([work(transaction.objectStore(STORE)), written]);
    return done;
  } finally {
    db.close();
  }
}
const browserDatabase: DraftDatabase = {
  get: (key) => inStore("readonly", (store) => settled(store.get(key))),
  put: (key, entry) => inStore("readwrite", async (store) => void store.put(entry, key)),
  delete: (key) => inStore("readwrite", async (store) => void store.delete(key)),
  tidy: (stale) =>
    inStore("readwrite", async (store) => {
      const [keys, all] = await Promise.all([
        settled(store.getAllKeys()),
        settled(store.getAll() as IDBRequest<Entry[]>),
      ]);
      keys.forEach((key, i) => {
        if (stale(String(key), all[i]?.at ?? 0)) store.delete(key);
      });
    }),
};

let database: DraftDatabase | undefined =
  typeof indexedDB === "undefined" ? undefined : browserDatabase;
export const setDraftDatabase = (other: DraftDatabase | undefined): void => {
  database = other;
  held.clear();
  whose = undefined;
};

/** The documents whose edits this page keeps, by key, and what lets another page have them. */
const held = new Map<string, () => void>();

/** Who the page's edits are of: signed out since, a page that ends keeps nothing more. */
let whose: string | undefined;

const SEPARATOR = "\n";
/** Whose edits this page keeps: the person signed in, and nobody's ("") where nobody signs in,
 * whoever signs in at this address in another tab. */
const personNow = async () => {
  if (await needsNoLogin().catch(() => false)) return "";
  return (await browserPerson.get().catch(() => undefined))?.name ?? "";
};
const keyOf = async (uri: string) => [await personNow(), RUNTIME, uri].join(SEPARATOR);

/** Whether the edits under `key` are this page's to keep: no other page has the document unsaved. */
async function claim(key: string): Promise<boolean> {
  if (held.has(key)) return true;
  const locks = globalThis.navigator?.locks as LockManager | undefined;
  if (!locks) {
    held.set(key, () => {});
    return true;
  }
  return new Promise((answer) => {
    void locks
      .request(`statewalker-word-draft ${key}`, { ifAvailable: true }, (lock) => {
        if (!lock) return answer(false);
        return new Promise<void>((release) => {
          held.set(key, release);
          answer(true);
        });
      })
      .catch(() => answer(false));
  });
}
function release(key: string): void {
  held.get(key)?.();
  held.delete(key);
}

/** One thing at a time: what is forgotten is not written again by a keeping that was under way. */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T | undefined> {
  // a browser that keeps nothing (a private window, no room): the edits are this page's alone
  const done = last.then(work).catch(() => undefined);
  last = done;
  return done;
}

/** Forgets what nobody came back to, and what somebody else left who used this browser. */
async function tidy(from: DraftDatabase): Promise<void> {
  const name = await personNow();
  whose ??= name;
  const since = Date.now() - KEPT_MS;
  // where nobody signs in, the page can't tell whose the others are
  const ours = (key: string) => !name || [name, ""].some((who) => key.startsWith(who + SEPARATOR));
  await from.tidy((key, at) => at < since || !ours(key));
}

export const draftStore = {
  /** Forgets old edits and somebody else's. */
  tidy: (): Promise<void> => inTurn(async () => void (database && (await tidy(database)))),
  /** The edits left unsaved in the document `uri`, if this page may have them. */
  get: (uri: string): Promise<StoredDraft | undefined> =>
    inTurn(async () => {
      if (!database) return undefined;
      await tidy(database);
      const key = await keyOf(uri);
      if (!(await claim(key))) return undefined;
      const found = await database.get(key);
      if (!found) release(key);
      return found;
    }),
  /** Keeps what `draft` gives, which is asked once it is this keeping's turn: nothing when there is
   * nothing unsaved any more. */
  put: (uri: string, draft: () => Promise<StoredDraft | undefined>): Promise<void> =>
    inTurn(async () => {
      const signedOut = async () => whose !== undefined && whose !== (await personNow());
      if (!database || (await signedOut())) return;
      const key = await keyOf(uri);
      if (!(await claim(key))) return;
      const kept = await draft();
      if (kept && !(await signedOut())) await database.put(key, { ...kept, at: Date.now() });
    }),
  /** The document has no unsaved edits any more. */
  forget: (uri: string): Promise<void> =>
    inTurn(async () => {
      if (!database) return;
      const key = await keyOf(uri);
      if (!held.has(key)) return;
      await database.delete(key);
      release(key);
    }),
};
