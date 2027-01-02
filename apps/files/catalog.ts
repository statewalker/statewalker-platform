// What the Files application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import compare from "@statewalker/fragment.compare";
import compareTexts from "@statewalker/fragment.compare/l10n";
import versionsRuntime from "@statewalker/fragment.doc-versions";
import versionsTexts from "@statewalker/fragment.doc-versions/l10n";
import versionsPackage from "@statewalker/fragment.doc-versions/package.json" with { type: "json" };
import { server as versionsServer } from "@statewalker/fragment.doc-versions/server";
import folderSyncRuntime from "@statewalker/fragment.folder-sync";
import folderSyncTexts from "@statewalker/fragment.folder-sync/l10n";
import folderSyncPackage from "@statewalker/fragment.folder-sync/package.json" with {
  type: "json",
};
import { server as folderSyncServer } from "@statewalker/fragment.folder-sync/server";
import gitRuntime from "@statewalker/fragment.git";
import gitTexts from "@statewalker/fragment.git/l10n";
import gitPackage from "@statewalker/fragment.git/package.json" with { type: "json" };
import { server as gitServer } from "@statewalker/fragment.git/server";
import image from "@statewalker/fragment.image";
import imageTexts from "@statewalker/fragment.image/l10n";
import javascript from "@statewalker/fragment.javascript";
import markdownRuntime from "@statewalker/fragment.markdown";
import markdownTexts from "@statewalker/fragment.markdown/l10n";
import markdownPackage from "@statewalker/fragment.markdown/package.json" with { type: "json" };
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import office from "@statewalker/fragment.office";
import officeTexts from "@statewalker/fragment.office/l10n";
import pdfRuntime from "@statewalker/fragment.pdf";
import pdfTexts from "@statewalker/fragment.pdf/l10n";
import pdfPackage from "@statewalker/fragment.pdf/package.json" with { type: "json" };
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import portableText from "@statewalker/fragment.portable-text";
import portableTextTexts from "@statewalker/fragment.portable-text/l10n";
import svg from "@statewalker/fragment.svg";
import svgTexts from "@statewalker/fragment.svg/l10n";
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
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import peersRuntime from "@statewalker/system.peers";
import peersTexts from "@statewalker/system.peers/l10n";
import peersPackage from "@statewalker/system.peers/package.json" with { type: "json" };
import { server as peersServer } from "@statewalker/system.peers/server";
import s3 from "@statewalker/system.s3";
import s3Texts from "@statewalker/system.s3/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { filesApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
// the PDF fragment's server part reads a PDF in a Worker of its own
const pdf = withServer(pdfRuntime, pdfServer, { version: pdfPackage.version });
// markdown's halves are built apart: its runtime half, its server part, its package's version
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });
// so are the versioned documents'
const versions = withServer(versionsRuntime, versionsServer, { version: versionsPackage.version });
// system.peers' halves are built apart: its runtime half, its server part, its version
const peers = withServer(peersRuntime, peersServer, { version: peersPackage.version });
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

// so is the folder synchronization
const folderSync = withServer(folderSyncRuntime, folderSyncServer, {
  version: folderSyncPackage.version,
});

// and git
const git = withServer(gitRuntime, gitServer, { version: gitPackage.version });

export const catalog = newCatalog(
  [filesApp],
  [
    compare,
    versions,
    folderSync,
    git,
    image,
    svg,
    javascript,
    markdown,
    office,
    pdf,
    portableText,
    portableTextTexts,
    explorer,
    files,
    l10n,
    s3,
    workbench,
    help,
    peers,
    peersTexts,
    compareTexts,
    versionsTexts,
    folderSyncTexts,
    gitTexts,
    imageTexts,
    svgTexts,
    officeTexts,
    pdfTexts,
    markdownTexts,
    explorerTexts,
    filesTexts,
    l10nTexts,
    s3Texts,
    workbenchTexts,
    helpTexts,
  ],
);
