// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import assistant from "@statewalker/fragment.assistant";
import fsmProcess from "@statewalker/fragment.fsm-process";
import image from "@statewalker/fragment.image";
import imageDe from "@statewalker/fragment.image.l10n-de";
import imageFr from "@statewalker/fragment.image.l10n-fr";
import imageRu from "@statewalker/fragment.image.l10n-ru";
import javascript from "@statewalker/fragment.javascript";
import markdown from "@statewalker/fragment.markdown";
import markdownDe from "@statewalker/fragment.markdown.l10n-de";
import markdownFr from "@statewalker/fragment.markdown.l10n-fr";
import markdownRu from "@statewalker/fragment.markdown.l10n-ru";
import modelProxy from "@statewalker/fragment.model-proxy";
import notes from "@statewalker/fragment.notes";
import notesFr from "@statewalker/fragment.notes.l10n-fr";
import notesExport from "@statewalker/fragment.notes-export";
import pdf from "@statewalker/fragment.pdf";
import planner from "@statewalker/fragment.planner";
import portableText from "@statewalker/fragment.portable-text";
import sandbox from "@statewalker/fragment.sandbox";
import tally from "@statewalker/fragment.tally";
import todos from "@statewalker/fragment.todos";
import explorer from "@statewalker/system.explorer";
import explorerDe from "@statewalker/system.explorer.l10n-de";
import explorerFr from "@statewalker/system.explorer.l10n-fr";
import explorerRu from "@statewalker/system.explorer.l10n-ru";
import files from "@statewalker/system.files";
import filesDe from "@statewalker/system.files.l10n-de";
import filesFr from "@statewalker/system.files.l10n-fr";
import filesRu from "@statewalker/system.files.l10n-ru";
import l10n from "@statewalker/system.l10n";
import l10nDe from "@statewalker/system.l10n.l10n-de";
import l10nFr from "@statewalker/system.l10n.l10n-fr";
import l10nRu from "@statewalker/system.l10n.l10n-ru";
import s3 from "@statewalker/system.s3";
import s3De from "@statewalker/system.s3.l10n-de";
import s3Fr from "@statewalker/system.s3.l10n-fr";
import s3Ru from "@statewalker/system.s3.l10n-ru";
import workbench from "@statewalker/system.workbench";
import workbenchDe from "@statewalker/system.workbench.l10n-de";
import workbenchFr from "@statewalker/system.workbench.l10n-fr";
import workbenchRu from "@statewalker/system.workbench.l10n-ru";
import { assistantApp } from "./assistant.ts";
import { filesApp } from "./files.ts";
import { notesApp } from "./notes.ts";
import { sandboxApp } from "./sandbox.ts";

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
  notesFr,
];

export const catalog = newCatalog(
  [notesApp, filesApp, assistantApp, sandboxApp],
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
    notes,
    notesExport,
    todos,
    tally,
    assistant,
    modelProxy,
    planner,
    sandbox,
    ...sidecars,
  ],
);
