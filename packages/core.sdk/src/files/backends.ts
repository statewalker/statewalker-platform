// PROTOTYPE: FilesApi backends, registered per host. A project names one in its declaration
// (`{ name, files: { backend, root } }`); the files fragment's instance opens it. Every backend is
// a real FilesApi implementation from the webrun-files family:
//
//   sqlite  every host: the instance's own Durable Object SQLite
//           (@statewalker/webrun-files-sqlite SqliteFilesApi over @statewalker/db-sqlite-do)
//   node    CellB on Node, the in-process host: a directory   (core.host.node/backends, webrun-files-node)
//   opfs    CellB in a browser: an OPFS directory             (core.host.browser/backends, webrun-files-browser)
//   local   CellB in a browser: a folder the user picked       (core.host.browser/backends, webrun-files-browser)
//   s3      where the application enables it: a bucket        (system.s3/backend, webrun-files-s3)
//
// Sources: files.core's mount table and `system.files/mount-types` extension point (a mount type = a
// factory of FilesApi from a JSON spec): statewalker-platform packages/files.core/src/{mounts,
// mount-types}.ts. Simplified: one module-level map, filled by the application's host entries before
// the Worker runs (ADR minimal-core: they import the hosts' and fragments' backends); a project has
// exactly one storage.

import type { FilesApi } from "@statewalker/webrun-files";
import type { FilesSpec } from "../storage.js";

/** The part of an instance's own storage a backend may keep files in: SQL and transactions, as a
 * Durable Object's `ctx.storage` gives them. Named here so that a backend, and the fragment that
 * brings it, needs no Durable Object package. */
export interface InstanceStorage {
  sql: {
    exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
  };
  transaction<T>(closure: () => Promise<T>): Promise<T>;
}

/** What a backend gets from the fragment instance that opens it. */
export interface BackendContext {
  storage: InstanceStorage;
}

export type FilesBackend = (spec: FilesSpec, ctx: BackendContext) => FilesApi | Promise<FilesApi>;

const backends = new Map<string, FilesBackend>();

export function registerFilesBackend(name: string, open: FilesBackend): void {
  backends.set(name, open);
}

export const filesBackends = (): string[] => [...backends.keys()];

/** A host's watcher of a backend's storage (statewalker-root#857): calls `onChange` with the paths
 * changed outside the runtime ("/docs/a.md"), batched; returns the function that stops it, or
 * undefined where it cannot watch this storage (the caller then scans). */
export type FilesWatcher = (
  spec: FilesSpec,
  files: FilesApi,
  onChange: (paths: string[]) => void,
) => (() => void) | undefined | Promise<(() => void) | undefined>;

const watchers = new Map<string, FilesWatcher>();

/** Registers the host's watcher of a backend's storages (a host entry, beside its backend). */
export function registerFilesWatcher(backend: string, watch: FilesWatcher): void {
  watchers.set(backend, watch);
}

/** The backends this host watches. */
export const filesWatchers = (): string[] => [...watchers.keys()];

/** Watches a storage with its backend's watcher; undefined when this host has none for it. */
export async function watchFiles(
  spec: FilesSpec,
  files: FilesApi,
  onChange: (paths: string[]) => void,
): Promise<(() => void) | undefined> {
  return (await watchers.get(spec.backend)?.(spec, files, onChange)) ?? undefined;
}

export async function openFiles(spec: FilesSpec, ctx: BackendContext): Promise<FilesApi> {
  const open = backends.get(spec.backend);
  if (!open)
    throw new Error(
      `No files backend "${spec.backend}" on this host (have: ${filesBackends().join(", ")})`,
    );
  return open(spec, ctx);
}

// ---- the host's free space ---------------------------------------------------------------------

type Room = () => Promise<number | undefined>;
interface Estimating {
  estimate?(): Promise<{ quota?: number; usage?: number }>;
}

/** A browser's own answer: what this origin may still store. */
let room: Room = async () => {
  const { storage } = (globalThis as { navigator?: { storage?: Estimating } }).navigator ?? {};
  const { quota, usage } = (await storage?.estimate?.()) ?? {};
  return quota === undefined ? undefined : quota - (usage ?? 0);
};

/** A host entry says how much space is free for its Durable Objects, as it registers its
 * storages. */
export function registerHostRoom(free: Room): void {
  room = free;
}

/** Free space in bytes, or undefined where the host can't tell. */
export const hostRoom: Room = () => room().catch(() => undefined);
