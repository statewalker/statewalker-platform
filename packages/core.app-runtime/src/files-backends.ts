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

import type { FilesSpec } from "@statewalker/core.kernel";
import { type DoSqlStorage, newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import { SqliteFilesApi } from "@statewalker/webrun-files-sqlite";

/** What a backend gets from the fragment instance that opens it. */
export interface BackendContext {
  storage: DoSqlStorage;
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

// Several projects share one instance's database: each gets its own tables ("fs_<root>_paths", …).
registerFilesBackend("sqlite", async ({ root = "files" }, { storage }) => {
  const files = new SqliteFilesApi(newDoSqliteDb(storage), {
    tablePrefix: `fs_${root.replace(/[^A-Za-z0-9]/g, "_")}_`,
  });
  await files.init();
  return files;
});
