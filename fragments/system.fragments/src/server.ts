// The fragment's server part, its package's `./server` entry: the repositories read with
// webrun-vcs, over its own storage and the folders the runtime half lends it, and the proposals.

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { FilesApi } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import type { Proposal } from "./api.js";
import { commitBuild, copyRelease, storedFile, storeFile, tagBuild } from "./builds.js";
import { FILES, type Outcome, type RepositoriesApi } from "./halves.js";
import { folderHistory, folderShelf, forget, releaseFile, remoteShelf } from "./shelf.js";

/** The instance's own storage of what was brought from URLs and out of bundles. */
const STORAGE = { backend: "sqlite", root: "repositories" } as const;
/** The most proposals kept: the oldest go. */
const PROPOSALS = 100;

type Ask = (op: string, args: unknown[]) => Promise<unknown>;

/** The files lent under `token`, each call answered by the runtime half. */
const lent = (ask: Ask, token: string): FilesApi =>
  newFilesRpcClient({
    rpc: new Proxy({} as FilesRpc, {
      get:
        (_, method) =>
        (...args: unknown[]) =>
          ask(FILES, [token, method, args]),
    }),
  });

const turns = new Map<string, Promise<unknown>>();
/** One call at a time for each repository: each writes what it brings. Its failure is data. */
async function inTurn<T>(uri: string, work: () => Promise<T>): Promise<Outcome<T>> {
  const its = (turns.get(uri) ?? Promise.resolve()).then(work);
  const over = its.catch(() => {});
  turns.set(uri, over);
  try {
    return { value: await its };
  } catch (e) {
    return { failure: e instanceof Error ? e.message : String(e) };
  } finally {
    if (turns.get(uri) === over) turns.delete(uri);
  }
}

const state = {
  repositories: s.json<string[]>({ type: "array" }, { default: [] }),
  proposals: s.json<Proposal[]>({ type: "array" }, { default: [] }),
};

const methods = {
  shelf: ({ ask, files }, { uri, files: token }) =>
    inTurn(uri, async () =>
      token
        ? folderShelf(await files(STORAGE), uri, lent(ask, token))
        : remoteShelf(await files(STORAGE), uri),
    ),
  file: ({ ask, files }, { uri, files: token }, release, name) =>
    inTurn(uri, async () =>
      releaseFile(await files(STORAGE), uri, token ? lent(ask, token) : undefined, release, name),
    ),
  publish: ({ ask, files }, { uri, files: token }, release, to) =>
    inTurn(uri, async () => {
      if (!token) throw new Error("Only a folder's release is copied");
      const from = await folderHistory(
        await files(STORAGE),
        uri,
        lent(ask, token),
        release.at ?? "",
      );
      return copyRelease(from, lent(ask, to), release);
    }),
  store: ({ ask }, { uri, files: token = "" }, text) =>
    inTurn(uri, () => storeFile(lent(ask, token), text)),
  stored: ({ ask }, { uri, files: token = "" }, id) =>
    inTurn(uri, () => storedFile(lent(ask, token), id)),
  commit: ({ ask }, { uri, files: token = "" }, built, manifest, used, by) =>
    inTurn(uri, () => commitBuild(lent(ask, token), built, manifest, used, { by, at: Date.now() })),
  release: ({ ask }, { uri, files: token = "" }, source, by) =>
    inTurn(uri, () => tagBuild(lent(ask, token), source, { by, at: Date.now() })),
  forget: async ({ files }, uri) => {
    await inTurn(uri, async () => forget(await files(STORAGE), uri));
  },
  places: ({ state }) => state.get("repositories"),
  addPlace: ({ state }, uri, first) => {
    const others = state.get("repositories").filter((u) => u !== uri);
    state.put("repositories", first ? [uri, ...others] : [...others, uri]);
  },
  removePlace: ({ state }, uri) => {
    const others = state.get("repositories").filter((u) => u !== uri);
    state.put("repositories", others);
  },
  proposals: ({ state }) => state.get("proposals"),
  propose: ({ state }, proposal) => {
    const others = state.get("proposals").filter((p) => p.id !== proposal.id);
    const all = [...others, proposal].slice(-PROPOSALS);
    state.put("proposals", all);
    return all;
  },
  dismiss: ({ state }, ids) => {
    const left = state.get("proposals").filter((p) => !ids.includes(p.id));
    state.put("proposals", left);
    return left;
  },
} satisfies ServerOf<RepositoriesApi, typeof state>;

export const server = defineServer(methods, { state });
