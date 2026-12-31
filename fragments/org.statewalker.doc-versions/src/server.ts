// The versioned documents fragment's server part (its instance), the package's `./server` entry:
// the versions of each document, a repository in the instance's own `sqlite` storage
// (src/store.ts), so they persist with the instance and never touch a project's files or its
// `.git`. It knows no caller: the runtime half decides each one's access before it asks
// (src/halves.ts). Built and loaded apart from it.

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { type Large, partDiff } from "./diff.js";
import { MAX_DIFF, type Side, type VersionsServerApi } from "./halves.js";
import {
  bytesOf,
  hasVersions,
  moveVersions,
  nameVersion,
  openStore,
  partsOfVersion,
  type Store,
  savedOf,
  saveVersion,
  storeSent,
  versionsOf,
} from "./store.js";

/** The instance's storage of the versions: one hidden repository per document, by its URI. */
export const STORAGE = { backend: "sqlite", root: "versions" } as const;

/** Runs `fn` on the repository of the document `uri`, made when `create`; undefined when there is
 * none. The runtime half asks one operation at a time of a document. */
async function withStore<T>(
  { files }: Pick<ServerContext, "files">,
  uri: string,
  create: boolean,
  fn: (store: Store) => Promise<T>,
): Promise<T | undefined> {
  const store = await openStore(await files(STORAGE), uri, create);
  if (!store) return undefined;
  try {
    return await fn(store);
  } finally {
    await store.close();
  }
}

/** One side of a diff: the bytes given, or the stored blob's; its id alone when it is too large. */
async function sideOf(store: Store, side: Side | null): Promise<Uint8Array | Large | undefined> {
  if (!side) return undefined;
  if (side.size > MAX_DIFF) return { id: side.id };
  return side.bytes ?? (await bytesOf(store, side));
}

const methods = {
  has: async ({ files }, uri) => hasVersions(await files(STORAGE), uri),
  versions: async (ctx, uri, max) =>
    (await withStore(ctx, uri, false, async (store) => {
      const all = await versionsOf(store);
      return { all, saved: await savedOf(store, all.slice(0, max)) };
    })) ?? null,
  parts: async (ctx, uri, id) =>
    (await withStore(ctx, uri, false, async (store) => {
      const found = (await versionsOf(store)).find((v) => v.id === id);
      return found ? { number: found.number, parts: [...(await partsOfVersion(store, id))] } : null;
    })) ?? null,
  read: async (ctx, uri, pieces) =>
    (await withStore(ctx, uri, false, async (store) => {
      const out: Uint8Array[] = [];
      for (const { id, at, length } of pieces)
        out.push(await bytesOf(store, { id, size: at + length }, at));
      return out;
    })) ?? [],
  async write(ctx, uri, sent) {
    await withStore(ctx, uri, true, (store) => storeSent(store, sent));
  },
  save: async (ctx, uri, { parts, message, author, keep, name }) => {
    const ids = new Set(parts.map(([, part]) => part.id));
    const saved = await withStore(ctx, uri, false, async (store) => {
      const missing: string[] = [];
      for (const id of ids) if (!(await store.history.blobs.has(id))) missing.push(id);
      if (missing.length) return { missing };
      return saveVersion(store, parts, message, author, { keep, ...(name ? { name } : {}) });
    });
    return saved ?? { missing: [...ids] };
  },
  async name(ctx, uri, version, name, author) {
    await withStore(ctx, uri, false, (store) => nameVersion(store, version, name, author));
  },
  async move({ files }, from, to) {
    await moveVersions(await files(STORAGE), from, to);
  },
  diff: async (ctx, uri, path, older, newer) =>
    (await withStore(ctx, uri, false, async (store) =>
      partDiff(store.history.blobs, path, await sideOf(store, older), await sideOf(store, newer)),
    )) ?? "",
} satisfies ServerOf<VersionsServerApi>;

export const server = defineServer(methods);
