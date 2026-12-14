// PROTOTYPE: FilesApi backends, registered per host. A project names one in its declaration
// (`{ name, files: { backend, root } }`); the files fragment's instance opens it. Every backend is
// a real FilesApi implementation from the webrun-files family:
//
//   sqlite  every host: the instance's own Durable Object SQLite
//           (@statewalker/webrun-files-sqlite SqliteFilesApi over @statewalker/db-sqlite-do)
//   node    CellB on Node, the in-process host: a directory   (hosts/node-backends.ts, webrun-files-node)
//   opfs    CellB in a browser: an OPFS directory             (hosts/browser-backends.ts, webrun-files-browser)
//   local   CellB in a browser: a folder the user picked       (hosts/browser-backends.ts, webrun-files-browser)
//   s3      every host: a bucket of S3 or an S3-compatible store (storage/s3/backend.ts, webrun-files-s3)
//
// Sources: files.core's mount table and `system.files/mount-types` extension point (a mount type = a
// factory of FilesApi from a JSON spec): statewalker-platform packages/files.core/src/{mounts,
// mount-types}.ts. Simplified: one module-level map, filled by the host's entry module before the
// Worker runs (backends are host code, not fragment code); a project has exactly one storage.

import { type DoSqlStorage, newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import { SqliteFilesApi } from "@statewalker/webrun-files-sqlite";
import type { S3Connection } from "./s3/backend.ts";

/** A project's storage, as its declaration names it. */
export interface FilesSpec {
  backend: string;
  /** sqlite: a name inside the instance; node: a directory; opfs: a directory name. */
  root?: string;
  /** local: the key of a picked folder's handle (hosts/folder-handles.ts). */
  handle?: string;
  /** s3: the bucket and its keys (the secret never leaves the runtime and the files instance). */
  s3?: S3Connection;
}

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
