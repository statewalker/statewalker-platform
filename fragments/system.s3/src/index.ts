// PROTOTYPE fragment: s3. apps/files' S3 fragment on this platform: buckets of S3 and
// S3-compatible stores (AWS, MinIO, RustFS, R2) mounted as projects of the workspace, each a real
// FilesApi (the "s3" backend, ./backend.ts), so every files command works on
// them as on any other storage; a page to add, test, edit and remove them (views.ts), and menu
// items in File, the explorer's toolbar and Settings.

import { defineFragment, menu, Views } from "@statewalker/core.kernel";
import { TITLE_MENU } from "@statewalker/system.explorer/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { AddConnection, ID as S3, ShowStorages } from "./api.js";
import { commands } from "./commands.js";
import { views } from "./views.js";

export default defineFragment({
  id: S3,
  version: "1.0.0",
  // the storages page's tab in the platform's page (src/client.ts)
  client: { source: "client.ts", components: [] },
  title: "S3 Storages",
  requires: [ProjectFiles, Views, Workbench, L10n],
  contributes: () => [
    ...commands(),
    ...views(),
    menu(AddConnection, { menu: "file", title: "Add S3 Storage…", group: "4" }),
    menu(ShowStorages, { menu: "view", title: "S3 Storages", group: "3" }),
    menu(AddConnection, { menu: TITLE_MENU, title: "+ S3" }),
    menu(ShowStorages, { menu: "settings", title: "S3 Storages…" }),
  ],
});
