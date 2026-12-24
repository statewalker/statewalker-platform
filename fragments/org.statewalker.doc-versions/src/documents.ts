// A document as the commands reach it for their caller (statewalker/statewalker-root#863): its
// resource, its format (the resource's `DocumentFormat`, by its MIME type or extension), and the
// caller's access. Everything is decided at the document's URI (read to list, compare and
// download; write to save and restore), so a hidden document is a 404 that names nothing, and a
// part at `<document URI>/<part path>`, so a path rule can hide a part (word/media/**): hidden
// parts are left out of what a command reports, and a version holding one is never rebuilt for
// that caller. Without a caller (the runtime's own work), everything.
//
// One operation at a time per document: they share its repository.
//
// The declared errors these helpers end with (`no-format`, `no-file`, `not-a-document`): every
// command that reaches a document declares those it may meet (api.ts), so `fail` names them
// through one token of those; the runtime answers them as the command run's own.

import {
  Access,
  CommandFailure,
  type CommandScope,
  declare,
  fail,
  type Resource,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { FileContent, FileInfoChanged } from "@statewalker/system.files/api";
import { type FilesApi, tryReadFile } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import {
  DocumentFormat,
  type DocumentFormatApi,
  ID,
  type Parts,
  SaveVersion,
  type VersionsServerApi,
} from "./api.js";
import { openStore, type Store } from "./store.js";

export interface Doc {
  uri: string;
  /** Its file's name ("report.docx"). */
  name: string;
  resource: Resource;
  format: DocumentFormatApi;
  workspace: Workspace;
  /** Whether the caller sees a part. */
  visible(path: string): boolean;
}

/** The fragment's settings, with their defaults: `auto` a version on every change, `keep` how
 * many versions a document keeps ("all", or a number). */
export const SETTINGS = { auto: true, keep: "100" };
export type Settings = typeof SETTINGS;

/** The instance's storage as a FilesApi in the runtime (each call goes to the instance). */
export function storageOf(instance: VersionsServerApi): FilesApi {
  const rpc = new Proxy({} as FilesRpc, {
    get:
      (_, method) =>
      (...args: unknown[]) =>
        instance.rpc(method as keyof FilesRpc, args),
  });
  return newFilesRpcClient({ rpc });
}

/** The versions' storage and the fragment's settings, as the workspace has them. */
export interface VersionStore {
  files: FilesApi;
  setting<K extends keyof Settings>(key: K): Promise<Settings[K]>;
}

/** The versions' storage: the fragment's own gateway to its instance's storage. It acts as the
 * runtime, whoever calls (the change stream's versions are the runtime's own work too): every
 * caller's access is decided at the document before it is reached. Internal: no other fragment
 * requires it. */
export const VersionStorage = declare(ID).adapter<VersionStore>("storage");

const queues = new WeakMap<Workspace, Map<string, Promise<unknown>>>();

/** Runs `fn` after every earlier operation on the document `uri` has settled. */
export function serial<T>(workspace: Workspace, uri: string, fn: () => Promise<T>): Promise<T> {
  const byDoc = queues.get(workspace) ?? new Map<string, Promise<unknown>>();
  queues.set(workspace, byDoc);
  const before = byDoc.get(uri) ?? Promise.resolve();
  const run = before.then(fn, fn);
  byDoc.set(
    uri,
    run.catch(() => {}),
  );
  return run;
}

export const nameOf = (uri: string) => uri.slice(uri.lastIndexOf("/") + 1);

/** The document `uri` for the scope's caller, who must `need` it there; the declared error
 * `no-format` when no format takes it. */
export function documentOf(
  scope: Pick<CommandScope, "workspace" | "caller">,
  uri: unknown,
  need: "read" | "write",
): Doc {
  if (typeof uri !== "string" || !/^resource:\/\/[^/]+\/./.test(uri))
    throw new Error("A document's URI is needed (resource://<project>/<path>)");
  const { workspace, caller } = scope;
  // first the caller's access: a hidden document is a 404 whatever else is true of it
  if (caller) workspace.require(Access).assert(uri, need, { caller });
  const resource = workspace.resource(uri);
  const name = nameOf(uri);
  const format = resource.get(DocumentFormat);
  if (!format) return fail(SaveVersion, "no-format", { name });
  const access = caller ? workspace.require(Access).of({ caller }) : undefined;
  return {
    uri,
    name,
    resource,
    format,
    workspace,
    visible: (path) => access?.(`${uri}/${path}`) !== "hidden",
  };
}

/** Whether the caller may write the document. */
export function writes(
  { workspace, caller }: Pick<CommandScope, "workspace" | "caller">,
  uri: string,
) {
  const mode = caller ? workspace.require(Access).of({ caller })(uri) : "admin";
  return mode === "write" || mode === "admin";
}

/** The document's parts as its file holds them now (read from its storage, not the resource's
 * cached content: a change from outside may not have reached the change stream yet). */
export async function currentParts(doc: Doc): Promise<Parts> {
  const { files, path } = doc.resource.require(FileContent);
  const bytes = await tryReadFile(files, path);
  if (!bytes) return fail(SaveVersion, "no-file", { uri: doc.uri });
  return doc.format.decompose(bytes).catch((e: unknown) => {
    if (e instanceof CommandFailure) throw e;
    // the format's refusal (no archive of it, too large, an unsafe part name) names no part
    return fail(SaveVersion, "not-a-document", {
      name: doc.name,
      reason: String((e as Error)?.message ?? e),
    });
  });
}

/** Refuses (403) a version holding a part the caller may not see; names none of them. */
export function assertWhole(doc: Doc, paths: Iterable<string>) {
  for (const path of paths)
    if (!doc.visible(path))
      throw new AuthError(403, `A version of ${doc.name} holds parts you may not read`);
}

/** Runs `fn` on the document's repository (made when `create`), one operation at a time. */
export function withStore<T>(
  storage: FilesApi,
  doc: Doc,
  create: boolean,
  fn: (store: Store | undefined) => Promise<T>,
): Promise<T> {
  return serial(doc.workspace, doc.uri, async () => {
    const store = await openStore(storage, doc.uri, create);
    try {
      return await fn(store);
    } finally {
      await store?.close();
    }
  });
}

/** Tells what shows files that what this fragment says of the document changed. */
export const announce = ({ workspace, uri }: Doc) =>
  workspace.publish(FileInfoChanged, { uris: [uri] });

/** How many versions a document keeps (the setting `keep`; 0: all). */
export async function keepOf(store: VersionStore): Promise<number> {
  const value = String((await store.setting("keep")) ?? SETTINGS.keep);
  if (value === "all") return 0;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : Number(SETTINGS.keep);
}
