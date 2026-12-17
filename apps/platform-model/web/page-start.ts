// What the page does when it starts a runtime of one of this host's applications
// (statewalker-root#846): which application the address names, and the sample files a new runtime
// gets, only when its application has the files fragment.

import type { Application } from "@statewalker/core.kernel";
import { ID as FILES } from "@statewalker/system.files/api";
import { filesApp } from "../apps/files.ts";
import { notesApp } from "../apps/notes.ts";
import { templateApp } from "../apps/template.ts";

const APPLICATIONS = [filesApp, notesApp, templateApp];

/** The application `?app=` names; the files application without one, or for one not here. */
export const applicationOf = (id: string | null): Application =>
  APPLICATIONS.find((a) => a.id === id) ?? filesApp;

/** A new runtime's first files (apps/files seeded its browser storage alike). */
const SEED: Record<string, string> = {
  "resource://notes/welcome.md":
    "# Welcome\n\nThe files app on the platform model. Right-click an entry for its menu, drag it onto a folder, or use File and Edit.\n\n## Storages\n\nFile > Add S3 Storage… mounts a bucket.\n",
  "resource://notes/notes/ideas.md":
    "# Ideas\n\n- A file panel per folder\n- S3 beside the browser\n",
  "resource://notes/notes/todo.txt": "buy milk\nwrite the report\n",
  "resource://notes/data/sample.json": '{\n  "name": "sample",\n  "items": [1, 2, 3]\n}\n',
};

/** The sample files a new runtime of `application` gets: none without the files fragment. */
export const firstFiles = (application: Application): Record<string, string> =>
  application.fragments.includes(FILES) ? SEED : {};
