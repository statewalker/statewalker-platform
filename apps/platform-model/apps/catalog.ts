// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.

import explorer from "../fragments/explorer/index.ts";
import explorerDe from "../fragments/explorer.de/index.ts";
import explorerFr from "../fragments/explorer.fr/index.ts";
import explorerRu from "../fragments/explorer.ru/index.ts";
import files from "../fragments/files/index.ts";
import filesDe from "../fragments/files.de/index.ts";
import filesFr from "../fragments/files.fr/index.ts";
import filesRu from "../fragments/files.ru/index.ts";
import image from "../fragments/image/index.ts";
import imageDe from "../fragments/image.de/index.ts";
import imageFr from "../fragments/image.fr/index.ts";
import imageRu from "../fragments/image.ru/index.ts";
import l10n from "../fragments/l10n/index.ts";
import l10nDe from "../fragments/l10n.de/index.ts";
import l10nFr from "../fragments/l10n.fr/index.ts";
import l10nRu from "../fragments/l10n.ru/index.ts";
import markdown from "../fragments/markdown/index.ts";
import markdownDe from "../fragments/markdown.de/index.ts";
import markdownFr from "../fragments/markdown.fr/index.ts";
import markdownRu from "../fragments/markdown.ru/index.ts";
import pdf from "../fragments/pdf/index.ts";
import portableText from "../fragments/portable-text/index.ts";
import s3 from "../fragments/s3/index.ts";
import s3De from "../fragments/s3.de/index.ts";
import s3Fr from "../fragments/s3.fr/index.ts";
import s3Ru from "../fragments/s3.ru/index.ts";
import workbench from "../fragments/workbench/index.ts";
import workbenchDe from "../fragments/workbench.de/index.ts";
import workbenchFr from "../fragments/workbench.fr/index.ts";
import workbenchRu from "../fragments/workbench.ru/index.ts";
import { newCatalog } from "../src/model/catalog.ts";
import { filesApp } from "./files.ts";
import { notesApp } from "./notes.ts";

/** The languages, one sidecar per fragment and locale: a runtime loads those of its fragments. */
const sidecars = [
  explorerDe,
  explorerFr,
  explorerRu,
  workbenchDe,
  workbenchFr,
  workbenchRu,
  l10nDe,
  l10nFr,
  l10nRu,
  s3De,
  s3Fr,
  s3Ru,
  markdownDe,
  markdownFr,
  markdownRu,
  filesDe,
  filesFr,
  filesRu,
  imageDe,
  imageFr,
  imageRu,
];

export const catalog = newCatalog(
  [notesApp, filesApp],
  [files, l10n, workbench, markdown, portableText, image, explorer, pdf, s3, ...sidecars],
);
