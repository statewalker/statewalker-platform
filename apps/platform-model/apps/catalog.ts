// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.

import { newCatalog } from "@statewalker/core.kernel";
import assistant from "@statewalker/fragment.assistant";
import chat from "@statewalker/fragment.chat";
import chatTexts from "@statewalker/fragment.chat.l10n";
import fsmProcess from "@statewalker/fragment.fsm-process";
import fsmProcessTexts from "@statewalker/fragment.fsm-process.l10n";
import image from "@statewalker/fragment.image";
import imageTexts from "@statewalker/fragment.image.l10n";
import javascript from "@statewalker/fragment.javascript";
import markdown from "@statewalker/fragment.markdown";
import markdownTexts from "@statewalker/fragment.markdown.l10n";
import modelProxy from "@statewalker/fragment.model-proxy";
import notes from "@statewalker/fragment.notes";
import notesTexts from "@statewalker/fragment.notes.l10n";
import notesExport from "@statewalker/fragment.notes-export";
import pdf from "@statewalker/fragment.pdf";
import peershare from "@statewalker/fragment.peershare";
import peershareTexts from "@statewalker/fragment.peershare.l10n";
import planner from "@statewalker/fragment.planner";
import portableText from "@statewalker/fragment.portable-text";
import sandbox from "@statewalker/fragment.sandbox";
import tally from "@statewalker/fragment.tally";
import todos from "@statewalker/fragment.todos";
import wiki from "@statewalker/fragment.wiki";
import wikiTexts from "@statewalker/fragment.wiki.l10n";
import explorer from "@statewalker/system.explorer";
import explorerTexts from "@statewalker/system.explorer.l10n";
import files from "@statewalker/system.files";
import filesTexts from "@statewalker/system.files.l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n.l10n";
import peers from "@statewalker/system.peers";
import s3 from "@statewalker/system.s3";
import s3Texts from "@statewalker/system.s3.l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench.l10n";
import { assistantApp } from "./assistant.ts";
import { chatApp } from "./chat.ts";
import { filesApp } from "./files.ts";
import { notesApp } from "./notes.ts";
import { peershareApp } from "./peershare.ts";
import { processExamplesApp, processesApp } from "./processes.ts";
import { sandboxApp } from "./sandbox.ts";

/** The languages, one translation sidecar per fragment: a runtime loads those of its fragments. */
const sidecars = [
  imageTexts,
  markdownTexts,
  notesTexts,
  explorerTexts,
  filesTexts,
  l10nTexts,
  s3Texts,
  workbenchTexts,
  chatTexts,
  wikiTexts,
  peershareTexts,
  fsmProcessTexts,
];

export const catalog = newCatalog(
  [
    notesApp,
    filesApp,
    assistantApp,
    sandboxApp,
    chatApp,
    peershareApp,
    processesApp,
    processExamplesApp,
  ],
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
    peers,
    fsmProcess,
    notes,
    notesExport,
    todos,
    tally,
    assistant,
    modelProxy,
    planner,
    sandbox,
    chat,
    wiki,
    peershare,
    ...sidecars,
  ],
);
