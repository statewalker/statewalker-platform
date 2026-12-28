// The files backends every host has: `sqlite`, a project's files in the SQLite of the instance that
// opens them (@statewalker/webrun-files-sqlite over @statewalker/db-sqlite-do), and `memory`, kept
// while that instance is awake (@statewalker/webrun-files-mem). The registry it
// joins, and the hosts' and fragments' other backends, are @statewalker/core.sdk/files's.

import { type InstanceStorage, registerFilesBackend } from "@statewalker/core.sdk/files";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { SqliteFilesApi } from "@statewalker/webrun-files-sqlite";

// Several projects share one instance's database: each gets its own tables ("fs_<root>_paths", …).
registerFilesBackend("sqlite", async ({ root = "files" }, { storage }) => {
  const files = new SqliteFilesApi(newDoSqliteDb(storage), {
    tablePrefix: `fs_${root.replace(/[^A-Za-z0-9]/g, "_")}_`,
  });
  await files.init();
  return files;
});

// By the instance's storage and root: a storage opened anew (Reconnect) finds the same files, and
// two instances of one host never share them.
const memories = new WeakMap<InstanceStorage, Map<string, MemFilesApi>>();
registerFilesBackend("memory", ({ root = "files" }, { storage }) => {
  const kept = memories.get(storage) ?? new Map<string, MemFilesApi>();
  memories.set(storage, kept);
  const files = kept.get(root) ?? new MemFilesApi();
  kept.set(root, files);
  return files;
});

/** Forgets the files an instance kept in memory (its purge). */
export const forgetMemory = (storage: InstanceStorage) => void memories.delete(storage);
