// The Notes application's page: the platform's page (@statewalker/core.workbench.view-shadcn) on
// this build, its runtime `alice/notes` of the Notes application unless the address names
// another (`?runtime=`, `?app=`), seeded with a few files when new.
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { ID as FILES, WriteFile } from "@statewalker/system.files/api";
import { notesApp } from "../application.ts";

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
  runtime: "alice/notes",
  application: notesApp.id,
  // a new runtime's first files, when its application has files (the processes and assistant
  // applications have none)
  async onCreate({ run, rt }) {
    const { fragments } = (await rt("describe")) as { fragments: string[] };
    if (!fragments.includes(FILES)) return;
    for (const [uri, text] of Object.entries(SEED)) await run(WriteFile, { uri, text });
  },
  // a file of the notes project says only its path in its tab
  homeProject: "notes",
});
