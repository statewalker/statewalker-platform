// PROTOTYPE: the files application, apps/files on this platform: the explorer over every
// storage (S3 buckets among them), the editors (Markdown with its preview, rich text, images,
// PDF, text in CodeMirror), and the
// workbench (menus, dialogs, notifications, settings). Plain data, like every application.

import { EXPLORER } from "../fragments/explorer/api.ts";
import { FILES } from "../fragments/files/api.ts";
import { IMAGE } from "../fragments/image/api.ts";
import { L10N } from "../fragments/l10n/api.ts";
import { MARKDOWN } from "../fragments/markdown/api.ts";
import { PDF } from "../fragments/pdf/api.ts";
import { PORTABLE_TEXT } from "../fragments/portable-text/api.ts";
import { S3 } from "../fragments/s3/api.ts";
import { WORKBENCH } from "../fragments/workbench/api.ts";
import type { Application } from "../src/model/catalog.ts";

export const filesApp: Application = {
  id: "org.example.files-app",
  version: "1.0.0",
  title: "Files",
  fragments: [FILES, L10N, WORKBENCH, EXPLORER, MARKDOWN, PORTABLE_TEXT, IMAGE, PDF, S3],
  branding: { title: "Files", accent: "#2f6fde" },
};
