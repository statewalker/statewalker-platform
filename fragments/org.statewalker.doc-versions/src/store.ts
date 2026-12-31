// The versions of a document (statewalker/statewalker-root#863): a bare repository per document in
// the fragment's instance storage, written as git's own layout (webrun-vcs' vcs-store-files), its
// git directory named by the document's URI. A version is a commit whose tree is the document's
// parts at their paths (real subtrees), so a part unchanged between versions is one blob, and a
// part a version no longer has is gone from its tree. Nothing has a working tree: blobs, trees and
// commits are written and read directly.
//
// Each version is its own ref, `refs/versions/<number>` (the number zero-padded, 1 the first), and
// its commit has no parent: a version dropped by the retention (`keep`) is a ref removed, after
// which `prune` deletes what no other version holds, while every kept version keeps its id and its
// number. `refs/heads/versions` (HEAD) points at the newest, for the git CLI.
//
// A version's name is an annotated tag of its commit, `refs/names/<number>`: the retention passes a
// named version over.
//
// It never touches a project's files or its `.git`: the parts are derived state (the projects
// ADR's decision 4), and the user's `.git` keeps tracking the document as one file.

import { within } from "@statewalker/core.sdk";
import { type Commit, FileMode, type History, ObjectType } from "@statewalker/vcs-core";
import { createGitFilesBackend, prune } from "@statewalker/vcs-store-files";
import type { FilesApi } from "@statewalker/webrun-files";
import type { Parts } from "./api.js";
import type { Author, Numbered, Saved, Sent, Stored } from "./halves.js";

export const BRANCH = "refs/heads/versions";
const VERSIONS = "refs/versions/";
const NAMES = "refs/names/";
const digits = (n: number) => String(n).padStart(8, "0");
const refOf = (n: number) => `${VERSIONS}${digits(n)}`;
const nameRefOf = (n: number) => `${NAMES}${digits(n)}`;

/** The git directory of a document's repository in the storage. */
export const gitDirOf = (uri: string) => `/${encodeURIComponent(uri)}`;

/** The document `from`, or a folder of documents, is at `to` now: their repositories follow. */
export async function moveVersions(storage: FilesApi, from: string, to: string): Promise<void> {
  const known: string[] = [];
  for await (const { kind, name } of storage.list("/"))
    if (kind === "directory" && within(decodeURIComponent(name), from))
      known.push(decodeURIComponent(name));
  for (const uri of known) {
    const target = gitDirOf(to + uri.slice(from.length));
    // of a document that is no more: it does not take the place of these
    if (await storage.exists(target)) await storage.move(target, `${target}.${Date.now()}`);
    await storage.move(gitDirOf(uri), target);
  }
}

export interface Store {
  history: History;
  storage: FilesApi;
  gitDir: string;
  close(): Promise<void>;
}

/** Whether `uri` has versions in `storage`. */
export const hasVersions = (storage: FilesApi, uri: string) =>
  storage.exists(`${gitDirOf(uri)}/HEAD`);

/** The document's repository, made when `create` and missing; undefined when missing. */
export async function openStore(
  storage: FilesApi,
  uri: string,
  create = false,
): Promise<Store | undefined> {
  const gitDir = gitDirOf(uri);
  const exists = await storage.exists(`${gitDir}/HEAD`);
  if (!exists && !create) return undefined;
  const { history } = await createGitFilesBackend({
    files: storage,
    gitDir,
    create: !exists,
    defaultBranch: "versions",
  });
  await history.initialize();
  return {
    history,
    storage,
    gitDir,
    close: () => history.close(),
  };
}

/** Stores the parts' blobs; each one's id and size, by path. */
export async function storeParts({ history }: Store, parts: Parts): Promise<Map<string, Stored>> {
  const out = new Map<string, Stored>();
  for (const [path, bytes] of Object.entries(parts))
    out.set(path, { id: await history.blobs.store([bytes], bytes.length), size: bytes.length });
  return out;
}

/** The blobs too large for one call, as their pieces come: each instance's, by document and id. */
const arriving = new WeakMap<FilesApi, Map<string, Uint8Array[]>>();

/** Stores the blobs sent, those in several pieces once the last has come. */
export async function storeSent(
  { history, storage, gitDir }: Store,
  sent: Iterable<Sent>,
): Promise<void> {
  const waiting = arriving.get(storage) ?? new Map<string, Uint8Array[]>();
  arriving.set(storage, waiting);
  for (const { id, size, at, bytes } of sent) {
    const key = `${gitDir}/${id}`;
    const pieces = at === 0 ? [] : (waiting.get(key) ?? []);
    if (pieces.reduce((n, p) => n + p.length, 0) !== at)
      throw new Error("A piece of a document's part is missing");
    pieces.push(bytes);
    waiting.set(key, pieces);
    if (at + bytes.length < size) continue;
    waiting.delete(key);
    if ((await history.blobs.store(pieces, size)) !== id)
      throw new Error("A document's part arrived damaged");
  }
}

/** Writes the parts, whose blobs are stored, as a tree (subtrees for folders); its id. */
async function storeTree(history: History, parts: Iterable<[string, Stored]>): Promise<string> {
  const entries = [];
  const folders = new Map<string, [string, Stored][]>();
  for (const [path, part] of parts) {
    const at = path.indexOf("/");
    if (at < 0) entries.push({ mode: FileMode.REGULAR_FILE, name: path, id: part.id });
    else {
      const name = path.slice(0, at);
      const sub = folders.get(name) ?? [];
      folders.set(name, sub);
      sub.push([path.slice(at + 1), part]);
    }
  }
  for (const [name, sub] of folders)
    entries.push({ mode: FileMode.TREE, name, id: await storeTree(history, sub) });
  return history.trees.store(entries);
}

/** Every part of a tree, by path. */
export async function partsOfTree(
  history: History,
  tree: string,
  prefix = "",
  out = new Map<string, Stored>(),
): Promise<Map<string, Stored>> {
  const entries = await history.trees.load(tree);
  if (!entries) return out;
  for await (const e of entries) {
    const path = `${prefix}${e.name}`;
    if (e.mode === FileMode.TREE) await partsOfTree(history, e.id, `${path}/`, out);
    else out.set(path, { id: e.id, size: await history.blobs.size(e.id) });
  }
  return out;
}

/** A version's parts (path, size, blob id), by path. */
export async function partsOfVersion(store: Store, id: string): Promise<Map<string, Stored>> {
  const tree = await store.history.commits.getTree(id);
  if (!tree) throw new Error(`No version "${id}"`);
  return partsOfTree(store.history, tree);
}

/** The bytes `at` … `at + length` of a blob (all by default). */
export async function bytesOf(
  { history }: Store,
  { id, size }: Stored,
  at = 0,
  length = size - at,
): Promise<Uint8Array> {
  const out = new Uint8Array(length);
  const content = length ? await history.blobs.load(id) : [];
  if (!content) throw new Error(`No part "${id}"`);
  let from = 0; // where the chunk starts in the blob
  for await (const c of content) {
    const piece = c.subarray(Math.max(0, at - from), Math.max(0, at + length - from));
    if (piece.length) out.set(piece, Math.max(0, from - at));
    from += c.length;
    if (from >= at + length) break;
  }
  if (from < at + length) throw new Error(`The part "${id}" is cut short`);
  return out;
}

/** A version's parts with their bytes. */
export async function readVersion(store: Store, id: string): Promise<Parts> {
  const out: Parts = Object.create(null);
  for (const [path, part] of await partsOfVersion(store, id))
    out[path] = await bytesOf(store, part);
  return out;
}

/** Every version, the newest first. */
export async function versionsOf(store: Store): Promise<Numbered[]> {
  const out: Numbered[] = [];
  for await (const ref of store.history.refs.list(VERSIONS)) {
    const number = Number(ref.name.slice(VERSIONS.length));
    const id = "objectId" in ref ? ref.objectId : undefined;
    if (id && Number.isInteger(number) && number > 0) out.push({ id, number });
  }
  return out.sort((a, b) => b.number - a.number);
}

/** The names given to versions, by their number. */
export async function namesOf(store: Store): Promise<Map<number, string>> {
  const { refs, tags } = store.history;
  const names = new Map<number, string>();
  for await (const ref of refs.list(NAMES)) {
    const tag = "objectId" in ref && ref.objectId ? await tags.load(ref.objectId) : undefined;
    if (tag) names.set(Number(ref.name.slice(NAMES.length)), tag.message.trim());
  }
  return names;
}

/** The versions as they were saved, with their names. */
export async function savedOf(store: Store, versions: Numbered[]): Promise<Saved[]> {
  const out: Saved[] = [];
  const names = versions.length ? await namesOf(store) : undefined;
  for (const { id, number } of versions) {
    const c = await store.history.commits.load(id);
    if (!c) continue;
    const name = names?.get(number);
    out.push({
      id,
      number,
      ...(name ? { name } : {}),
      message: c.message.trim(),
      author: c.author.name,
      at: c.author.timestamp * 1000,
    });
  }
  return out;
}

/** Names a version; an empty name takes it away. */
export async function nameVersion(
  { history }: Store,
  { id, number }: Numbered,
  name: string,
  author: Author,
): Promise<void> {
  const text = name.replace(/\s+/g, " ").trim();
  if (!text) {
    await history.refs.remove(nameRefOf(number));
    return;
  }
  const tag = await history.tags.store({
    object: id,
    objectType: ObjectType.COMMIT,
    tag: `version-${number}`,
    tagger: { ...author, timestamp: Math.floor(Date.now() / 1000), tzOffset: "+0000" },
    message: `${text}\n`,
  });
  await history.refs.set(nameRefOf(number), tag);
}

/** Records the parts (their blobs stored) as a new version, unless they are the newest version's already (`taken`
 * false, its id); names it `name`; then drops the oldest versions beyond `keep` (0: keep all). */
export async function saveVersion(
  store: Store,
  parts: Iterable<[string, Stored]>,
  message: string,
  author: Author,
  options: { now?: number; keep?: number; name?: string } = {},
): Promise<{ id: string; taken: boolean; number: number }> {
  const { history } = store;
  const tree = await storeTree(history, parts);
  const [newest] = await versionsOf(store);
  if (newest && (await history.commits.getTree(newest.id)) === tree) {
    if (options.name) await nameVersion(store, newest, options.name, author);
    return { ...newest, taken: false };
  }
  const who = {
    ...author,
    timestamp: Math.floor((options.now ?? Date.now()) / 1000),
    tzOffset: "+0000",
  };
  const commit: Commit = {
    tree,
    parents: [],
    author: who,
    committer: who,
    message: `${message.trim() || "Saved"}\n`,
  };
  const id = await history.commits.store(commit);
  const number = (newest?.number ?? 0) + 1;
  await history.refs.set(refOf(number), id);
  await history.refs.set(BRANCH, id);
  if (options.name) await nameVersion(store, { id, number }, options.name, author);
  if (options.keep) await retain(store, options.keep);
  return { id, number, taken: true };
}

/** Drops every version but the newest `keep` and the named ones, and what only they held. */
export async function retain(store: Store, keep: number): Promise<number> {
  const all = await versionsOf(store);
  if (all.length <= Math.max(1, keep)) return 0;
  const names = await namesOf(store);
  const dropped = all.slice(Math.max(1, keep)).filter((v) => !names.has(v.number));
  if (!dropped.length) return 0;
  for (const v of dropped) await store.history.refs.remove(refOf(v.number));
  const later = Date.now() + 365 * 24 * 3600 * 1000;
  await prune({
    history: store.history,
    files: store.storage,
    gitDir: store.gitDir,
    expire: later,
    now: later,
  });
  return dropped.length;
}
