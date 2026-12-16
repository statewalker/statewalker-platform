// PROTOTYPE: the files application, apps/files on this platform: the explorer over every
// storage (S3 buckets among them), the editors (Markdown with its preview, rich text, images,
// PDF, text in CodeMirror), and the
// workbench (menus, dialogs, notifications, settings). Plain data, like every application.

import type { Application } from "@statewalker/core.kernel";
import { ID as IMAGE } from "../fragments/org.statewalker.image/api.ts";
import { ID as JAVASCRIPT } from "../fragments/org.statewalker.javascript/api.ts";
import { ID as MARKDOWN } from "../fragments/org.statewalker.markdown/api.ts";
import { ID as PDF } from "../fragments/org.statewalker.pdf/api.ts";
import { ID as PORTABLE_TEXT } from "../fragments/org.statewalker.portable-text/api.ts";
import { ID as EXPLORER } from "../fragments/system.explorer/api.ts";
import { ID as FILES } from "../fragments/system.files/api.ts";
import { ID as L10N } from "../fragments/system.l10n/api.ts";
import { ID as S3 } from "../fragments/system.s3/api.ts";
import { ID as WORKBENCH } from "../fragments/system.workbench/api.ts";

export const filesApp: Application = {
  id: "org.statewalker.app.files",
  version: "1.0.0",
  title: "Files",
  fragments: [
    FILES,
    L10N,
    WORKBENCH,
    EXPLORER,
    MARKDOWN,
    PORTABLE_TEXT,
    IMAGE,
    JAVASCRIPT,
    PDF,
    S3,
  ],
  branding: { title: "Files", accent: "#2f6fde" },
};
