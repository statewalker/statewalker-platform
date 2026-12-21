// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.
// The applications move to folders of their own, apps/<name> (statewalker-platform#338): the
// assistant is apps/assistant, the chat apps/chat,
// PeerShare apps/peershare, the sandbox apps/sandbox, the processes
// apps/processes, the files apps/files.

import { newCatalog, withServer } from "@statewalker/core.kernel";
import image from "@statewalker/fragment.image";
import imageTexts from "@statewalker/fragment.image/l10n";
import markdownRuntime from "@statewalker/fragment.markdown";
import markdownTexts from "@statewalker/fragment.markdown/l10n";
import markdownPackage from "@statewalker/fragment.markdown/package.json" with { type: "json" };
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import notes from "@statewalker/fragment.notes";
import notesTexts from "@statewalker/fragment.notes/l10n";
import notesExport from "@statewalker/fragment.notes-export";
import notesExportTexts from "@statewalker/fragment.notes-export/l10n";
import pdf from "@statewalker/fragment.pdf";
import explorer from "@statewalker/system.explorer";
import explorerTexts from "@statewalker/system.explorer/l10n";
import filesRuntime from "@statewalker/system.files";
import filesTexts from "@statewalker/system.files/l10n";
import filesPackage from "@statewalker/system.files/package.json" with { type: "json" };
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { notesApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
// markdown's halves are built apart: its runtime half, its server part, its package's version
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });

/** The languages, one translation sidecar per fragment: a runtime loads those of its fragments. */
const sidecars = [
  imageTexts,
  markdownTexts,
  notesTexts,
  notesExportTexts,
  explorerTexts,
  filesTexts,
  jobsTexts,
  l10nTexts,
  workbenchTexts,
];

export const catalog = newCatalog(
  [notesApp],
  [files, l10n, workbench, jobs, markdown, image, explorer, pdf, notes, notesExport, ...sidecars],
);
