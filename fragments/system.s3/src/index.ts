// PROTOTYPE fragment: s3. apps/files' S3 fragment on this platform: buckets of S3 and
// S3-compatible stores (AWS, MinIO, RustFS, R2) mounted as projects of the workspace, each a real
// FilesApi (the "s3" backend, ./backend.ts), so every files command works on
// them as on any other storage; a page to add, test, edit and remove them (views.ts), and menu
// items in File, the explorer's toolbar, View and Settings (commands.ts).

import { defineFragment, provide, Views } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID as S3 } from "./api.js";
import { commands } from "./commands.js";
import { s3Help } from "./help.js";
import { storageType } from "./storage-type.js";
import { views } from "./views.js";

export default defineFragment({
  id: S3,
  title: "S3 Storages",
  requires: [ProjectFiles, Views, Workbench, L10n],
  // its commands with their menu items (File, the explorer's toolbar, View, Settings), and its
  // storages page, whose view type names its tab: no client half. Its contributions are data.
  contributes: [
    ...commands(),
    storageType(),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => s3Help }) }),
  ],
});
