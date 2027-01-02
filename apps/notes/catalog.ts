// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.
// The applications move to folders of their own, apps/<name> (statewalker-platform#338): the
// assistant is apps/assistant, the chat apps/chat,
// PeerShare apps/peershare, the sandbox apps/sandbox, the processes
// apps/processes, the files apps/files.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import buildTexts from "@statewalker/fragment.build/l10n";
import buildPackage from "@statewalker/fragment.build/package.json" with { type: "json" };
import { server as buildServer } from "@statewalker/fragment.build/server";
import charts from "@statewalker/fragment.charts";
import chartsTexts from "@statewalker/fragment.charts/l10n";
import image from "@statewalker/fragment.image";
import imageTexts from "@statewalker/fragment.image/l10n";
import markdownRuntime from "@statewalker/fragment.markdown";
import markdownTexts from "@statewalker/fragment.markdown/l10n";
import markdownPackage from "@statewalker/fragment.markdown/package.json" with { type: "json" };
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import notesRuntime from "@statewalker/fragment.notes";
import notesTexts from "@statewalker/fragment.notes/l10n";
import notesPackage from "@statewalker/fragment.notes/package.json" with { type: "json" };
import { server as notesServer } from "@statewalker/fragment.notes/server";
import notesExportRuntime from "@statewalker/fragment.notes-export";
import notesExportTexts from "@statewalker/fragment.notes-export/l10n";
import notesExportPackage from "@statewalker/fragment.notes-export/package.json" with {
  type: "json",
};
import { server as notesExportServer } from "@statewalker/fragment.notes-export/server";
import ocrRuntime from "@statewalker/fragment.ocr";
import ocrTexts from "@statewalker/fragment.ocr/l10n";
import ocrPackage from "@statewalker/fragment.ocr/package.json" with { type: "json" };
import { server as ocrServer } from "@statewalker/fragment.ocr/server";
import pdfRuntime from "@statewalker/fragment.pdf";
import pdfTexts from "@statewalker/fragment.pdf/l10n";
import pdfPackage from "@statewalker/fragment.pdf/package.json" with { type: "json" };
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import portableText from "@statewalker/fragment.portable-text";
import portableTextTexts from "@statewalker/fragment.portable-text/l10n";
import searchRuntime from "@statewalker/fragment.search";
import searchTexts from "@statewalker/fragment.search/l10n";
import searchPackage from "@statewalker/fragment.search/package.json" with { type: "json" };
import { server as searchServer } from "@statewalker/fragment.search/server";
import explorer from "@statewalker/system.explorer";
import explorerTexts from "@statewalker/system.explorer/l10n";
import filesRuntime from "@statewalker/system.files";
import filesTexts from "@statewalker/system.files/l10n";
import filesPackage from "@statewalker/system.files/package.json" with { type: "json" };
import { server as filesServer } from "@statewalker/system.files/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { notesApp, notesFilesApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });
const search = withServer(searchRuntime, searchServer, { version: searchPackage.version });
// the PDF fragment's server part reads a PDF in a Worker of its own
const pdf = withServer(pdfRuntime, pdfServer, { version: pdfPackage.version });
const ocr = withServer(ocrRuntime, ocrServer, { version: ocrPackage.version });
// the notes fragments' halves are built apart: each runtime half, its server part, its version
const notes = withServer(notesRuntime, notesServer, { version: notesPackage.version });
const notesExport = withServer(notesExportRuntime, notesExportServer, {
  version: notesExportPackage.version,
});
// markdown's halves are built apart: its runtime half, its server part, its package's version
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });

/** The languages, one translation sidecar per fragment: a runtime loads those of its fragments. */
const sidecars = [
  buildTexts,
  imageTexts,
  ocrTexts,
  pdfTexts,
  chartsTexts,
  searchTexts,
  markdownTexts,
  notesTexts,
  notesExportTexts,
  explorerTexts,
  filesTexts,
  jobsTexts,
  l10nTexts,
  workbenchTexts,
  helpTexts,
];
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

export const catalog = newCatalog(
  [notesApp, notesFilesApp],
  [
    files,
    l10n,
    workbench,
    help,
    jobs,
    build,
    search,
    markdown,
    portableText,
    portableTextTexts,
    image,
    explorer,
    pdf,
    charts,
    ocr,
    notes,
    notesExport,
    ...sidecars,
  ],
);
