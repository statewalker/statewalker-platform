// PROTOTYPE: the files application, apps/files on this platform: the explorer over every
// storage (S3 buckets among them), folders
// kept the same between them, folders under git, the editors (Markdown with its preview, rich text, images,
// office files with their versions, PDF, text in CodeMirror), and the
// workbench (menus, dialogs, notifications, settings). Plain data, like every application.

import type { Application } from "@statewalker/core.sdk";
import { ID as COMPARE } from "@statewalker/fragment.compare/api";
import { ID as VERSIONS } from "@statewalker/fragment.doc-versions/api";
import { ID as FOLDER_SYNC } from "@statewalker/fragment.folder-sync/api";
import { ID as GIT } from "@statewalker/fragment.git/api";
import { ID as IMAGE } from "@statewalker/fragment.image/api";
import { ID as JAVASCRIPT } from "@statewalker/fragment.javascript/api";
import { ID as MARKDOWN } from "@statewalker/fragment.markdown/api";
import { ID as OFFICE } from "@statewalker/fragment.office/api";
import { ID as PDF } from "@statewalker/fragment.pdf/api";
import { ID as PORTABLE_TEXT } from "@statewalker/fragment.portable-text/api";
import { ID as SVG } from "@statewalker/fragment.svg/api";
import { ID as EXPLORER, ShowExplorer } from "@statewalker/system.explorer/api";
import { ID as FILES } from "@statewalker/system.files/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as S3 } from "@statewalker/system.s3/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const filesApp: Application = {
  id: "org.statewalker.app.files",
  version: "1.0.0",
  title: "Files",
  fragments: [
    FILES,
    L10N,
    WORKBENCH,
    HELP,
    EXPLORER,
    MARKDOWN,
    PORTABLE_TEXT,
    IMAGE,
    SVG,
    JAVASCRIPT,
    OFFICE,
    VERSIONS,
    COMPARE,
    PDF,
    S3,
    FOLDER_SYNC,
    GIT,
  ],
  branding: { title: "Files", accent: "#2f6fde" },
  // its initial layout: the views its page opens, in order (statewalker-platform#340)
  layout: [{ command: ShowExplorer.id }],
};
