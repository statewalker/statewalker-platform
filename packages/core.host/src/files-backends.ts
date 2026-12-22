// The files backend every host has: `sqlite`, a project's files in the SQLite of the instance that
// opens them (@statewalker/webrun-files-sqlite over @statewalker/db-sqlite-do). The registry it
// joins, and the hosts' and fragments' other backends, are @statewalker/core.sdk/files's.

import { registerFilesBackend } from "@statewalker/core.sdk/files";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import { SqliteFilesApi } from "@statewalker/webrun-files-sqlite";

// Several projects share one instance's database: each gets its own tables ("fs_<root>_paths", …).
registerFilesBackend("sqlite", async ({ root = "files" }, { storage }) => {
  const files = new SqliteFilesApi(newDoSqliteDb(storage), {
    tablePrefix: `fs_${root.replace(/[^A-Za-z0-9]/g, "_")}_`,
  });
  await files.init();
  return files;
});
