// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import fsmProcess from "../fragments/org.statewalker.fsm-process/index.ts";
import image from "../fragments/org.statewalker.image/index.ts";
import imageDe from "../fragments/org.statewalker.image.l10n-de/index.ts";
import imageFr from "../fragments/org.statewalker.image.l10n-fr/index.ts";
import imageRu from "../fragments/org.statewalker.image.l10n-ru/index.ts";
import javascript from "../fragments/org.statewalker.javascript/index.ts";
import markdown from "../fragments/org.statewalker.markdown/index.ts";
import markdownDe from "../fragments/org.statewalker.markdown.l10n-de/index.ts";
import markdownFr from "../fragments/org.statewalker.markdown.l10n-fr/index.ts";
import markdownRu from "../fragments/org.statewalker.markdown.l10n-ru/index.ts";
import pdf from "../fragments/org.statewalker.pdf/index.ts";
import portableText from "../fragments/org.statewalker.portable-text/index.ts";
import explorer from "../fragments/system.explorer/index.ts";
import explorerDe from "../fragments/system.explorer.l10n-de/index.ts";
import explorerFr from "../fragments/system.explorer.l10n-fr/index.ts";
import explorerRu from "../fragments/system.explorer.l10n-ru/index.ts";
import files from "../fragments/system.files/index.ts";
import filesDe from "../fragments/system.files.l10n-de/index.ts";
import filesFr from "../fragments/system.files.l10n-fr/index.ts";
import filesRu from "../fragments/system.files.l10n-ru/index.ts";
import l10n from "../fragments/system.l10n/index.ts";
import l10nDe from "../fragments/system.l10n.l10n-de/index.ts";
import l10nFr from "../fragments/system.l10n.l10n-fr/index.ts";
import l10nRu from "../fragments/system.l10n.l10n-ru/index.ts";
import s3 from "../fragments/system.s3/index.ts";
import s3De from "../fragments/system.s3.l10n-de/index.ts";
import s3Fr from "../fragments/system.s3.l10n-fr/index.ts";
import s3Ru from "../fragments/system.s3.l10n-ru/index.ts";
import workbench from "../fragments/system.workbench/index.ts";
import workbenchDe from "../fragments/system.workbench.l10n-de/index.ts";
import workbenchFr from "../fragments/system.workbench.l10n-fr/index.ts";
import workbenchRu from "../fragments/system.workbench.l10n-ru/index.ts";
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
  [
    files,
    l10n,
    workbench,
    markdown,
    portableText,
    image,
    javascript,
    explorer,
    pdf,
    s3,
    fsmProcess,
    ...sidecars,
  ],
);
