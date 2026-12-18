// The Files application's page: the platform's page (@statewalker/core.workbench.view-shadcn) on
// this build (its header shows the running application's brand), its runtime `alice/files` of the Files application unless the address names
// another (`?runtime=`, `?app=`), seeded with a few files when new.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { ID as FILES, WriteFile } from "@statewalker/system.files/api";
import { type DirectoryLike, migrateFilesAppData } from "@statewalker/system.s3/client";
import { filesApp } from "../application.ts";

/** A new runtime's first files (apps/files seeds its browser storage alike). */
const SEED: Record<string, string> = {
  "resource://notes/welcome.md":
    "# Welcome\n\nThe files app on the platform model. Right-click an entry for its menu, drag it onto a folder, or use File and Edit.\n\n## Storages\n\nFile > Add S3 Storage… mounts a bucket.\n",
  "resource://notes/notes/ideas.md":
    "# Ideas\n\n- A file panel per folder\n- S3 beside the browser\n",
  "resource://notes/notes/todo.txt": "buy milk\nwrite the report\n",
  "resource://notes/data/sample.json": '{\n  "name": "sample",\n  "items": [1, 2, 3]\n}\n',
};

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/files",
  application: filesApp.id,
  // a new runtime's first files
  async onCreate({ run, rt }) {
    const { fragments } = (await rt("describe")) as { fragments: string[] };
    if (!fragments.includes(FILES)) return;
    for (const [uri, text] of Object.entries(SEED)) await run(WriteFile, { uri, text });
  },
  // a file of the notes project says only its path in its tab
  homeProject: "notes",
  // apps/files' data in this browser (served at its origin), carried over once (system.s3/client)
  async afterStart({ rt, hasOpfs, application }) {
    if (application !== filesApp.id) return;
    const opfs = hasOpfs ? await navigator.storage.getDirectory() : undefined;
    await migrateFilesAppData({
      storage: localStorage,
      opfs: opfs as unknown as DirectoryLike | undefined,
      run: (command, args) => rt("run", command.id, args),
      taken: async () => {
        // the mounts' names and mount points (statewalker-platform#348: `describe`'s `mounts`)
        const { mounts } = (await rt("describe")) as {
          mounts: (string | { name: string; mountPoint?: string })[];
        };
        return mounts.flatMap((m) =>
          typeof m === "string" ? [m] : [m.name, m.mountPoint ?? m.name],
        );
      },
    }).then(
      (report) => report && console.info("apps/files' data carried over:", report),
      (error) => console.error("apps/files' data not carried over:", error),
    );
  },
});
