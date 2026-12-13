// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.

import explorer from "../fragments/explorer/index.ts";
import files from "../fragments/files/index.ts";
import image from "../fragments/image/index.ts";
import l10n from "../fragments/l10n/index.ts";
import markdown from "../fragments/markdown/index.ts";
import pdf from "../fragments/pdf/index.ts";
import s3 from "../fragments/s3/index.ts";
import workbench from "../fragments/workbench/index.ts";
import { newCatalog } from "../src/model/catalog.ts";
import { filesApp } from "./files.ts";
import { notesApp } from "./notes.ts";

export const catalog = newCatalog(
  [notesApp, filesApp],
  [files, l10n, workbench, markdown, image, explorer, pdf, s3],
);
