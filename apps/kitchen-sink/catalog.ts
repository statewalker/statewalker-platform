// What the kitchen sink's hosts can run: the application, every fragment it names, with their
// languages (one translation sidecar per fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import assistantTexts from "@statewalker/fragment.assistant/l10n";
import assistantPackage from "@statewalker/fragment.assistant/package.json" with { type: "json" };
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import buildRuntime from "@statewalker/fragment.build";
import buildTexts from "@statewalker/fragment.build/l10n";
import buildPackage from "@statewalker/fragment.build/package.json" with { type: "json" };
import { server as buildServer } from "@statewalker/fragment.build/server";
import buildAstroRuntime from "@statewalker/fragment.build-astro";
import buildAstroTexts from "@statewalker/fragment.build-astro/l10n";
import buildAstroPackage from "@statewalker/fragment.build-astro/package.json" with {
  type: "json",
};
import { server as buildAstroServer } from "@statewalker/fragment.build-astro/server";
import buildBundleRuntime from "@statewalker/fragment.build-bundle";
import buildBundleTexts from "@statewalker/fragment.build-bundle/l10n";
import buildBundlePackage from "@statewalker/fragment.build-bundle/package.json" with {
  type: "json",
};
import { server as buildBundleServer } from "@statewalker/fragment.build-bundle/server";
import buildFragmentRuntime from "@statewalker/fragment.build-fragment";
import buildFragmentTexts from "@statewalker/fragment.build-fragment/l10n";
import buildFragmentPackage from "@statewalker/fragment.build-fragment/package.json" with {
  type: "json",
};
import { server as buildFragmentServer } from "@statewalker/fragment.build-fragment/server";
import buildModulesRuntime from "@statewalker/fragment.build-modules";
import buildModulesTexts from "@statewalker/fragment.build-modules/l10n";
import buildModulesPackage from "@statewalker/fragment.build-modules/package.json" with {
  type: "json",
};
import { server as buildModulesServer } from "@statewalker/fragment.build-modules/server";
import buildNotebooksRuntime from "@statewalker/fragment.build-notebooks";
import buildNotebooksTexts from "@statewalker/fragment.build-notebooks/l10n";
import buildNotebooksPackage from "@statewalker/fragment.build-notebooks/package.json" with {
  type: "json",
};
import { server as buildNotebooksServer } from "@statewalker/fragment.build-notebooks/server";
import buildTestsRuntime from "@statewalker/fragment.build-tests";
import buildTestsTexts from "@statewalker/fragment.build-tests/l10n";
import buildTestsPackage from "@statewalker/fragment.build-tests/package.json" with {
  type: "json",
};
import { server as buildTestsServer } from "@statewalker/fragment.build-tests/server";
import charts from "@statewalker/fragment.charts";
import chartsTexts from "@statewalker/fragment.charts/l10n";
import chatRuntime from "@statewalker/fragment.chat";
import chatTexts from "@statewalker/fragment.chat/l10n";
import chatPackage from "@statewalker/fragment.chat/package.json" with { type: "json" };
import { server as chatServer } from "@statewalker/fragment.chat/server";
import collections from "@statewalker/fragment.collections";
import collectionsTexts from "@statewalker/fragment.collections/l10n";
import compare from "@statewalker/fragment.compare";
import compareTexts from "@statewalker/fragment.compare/l10n";
import deployRuntime from "@statewalker/fragment.deploy";
import deployTexts from "@statewalker/fragment.deploy/l10n";
import deployPackage from "@statewalker/fragment.deploy/package.json" with { type: "json" };
import { server as deployServer } from "@statewalker/fragment.deploy/server";
import developer from "@statewalker/fragment.developer";
import developerTexts from "@statewalker/fragment.developer/l10n";
import development from "@statewalker/fragment.development";
import docVersionsRuntime from "@statewalker/fragment.doc-versions";
import docVersionsTexts from "@statewalker/fragment.doc-versions/l10n";
import docVersionsPackage from "@statewalker/fragment.doc-versions/package.json" with {
  type: "json",
};
import { server as docVersionsServer } from "@statewalker/fragment.doc-versions/server";
import documentToolsRuntime from "@statewalker/fragment.document-tools";
import documentToolsTexts from "@statewalker/fragment.document-tools/l10n";
import documentToolsPackage from "@statewalker/fragment.document-tools/package.json" with {
  type: "json",
};
import { server as documentToolsServer } from "@statewalker/fragment.document-tools/server";
import drawingRuntime from "@statewalker/fragment.drawing";
import drawingTexts from "@statewalker/fragment.drawing/l10n";
import drawingPackage from "@statewalker/fragment.drawing/package.json" with { type: "json" };
import { server as drawingServer } from "@statewalker/fragment.drawing/server";
import extractionsRuntime from "@statewalker/fragment.extractions";
import extractionsTexts from "@statewalker/fragment.extractions/l10n";
import extractionsPackage from "@statewalker/fragment.extractions/package.json" with {
  type: "json",
};
import { server as extractionsServer } from "@statewalker/fragment.extractions/server";
import fileSyncRuntime from "@statewalker/fragment.file-sync";
import fileSyncTexts from "@statewalker/fragment.file-sync/l10n";
import fileSyncPackage from "@statewalker/fragment.file-sync/package.json" with { type: "json" };
import { server as fileSyncServer } from "@statewalker/fragment.file-sync/server";
import floorPlan from "@statewalker/fragment.floor-plan";
import floorPlanTexts from "@statewalker/fragment.floor-plan/l10n";
import folderSyncRuntime from "@statewalker/fragment.folder-sync";
import folderSyncTexts from "@statewalker/fragment.folder-sync/l10n";
import folderSyncPackage from "@statewalker/fragment.folder-sync/package.json" with {
  type: "json",
};
import { server as folderSyncServer } from "@statewalker/fragment.folder-sync/server";
import fsmProcessRuntime from "@statewalker/fragment.fsm-process";
import fsmProcessTexts from "@statewalker/fragment.fsm-process/l10n";
import fsmProcessPackage from "@statewalker/fragment.fsm-process/package.json" with {
  type: "json",
};
import { server as fsmProcessServer } from "@statewalker/fragment.fsm-process/server";
import geoLayersRuntime from "@statewalker/fragment.geo-layers";
import geoLayersTexts from "@statewalker/fragment.geo-layers/l10n";
import geoLayersPackage from "@statewalker/fragment.geo-layers/package.json" with { type: "json" };
import { server as geoLayersServer } from "@statewalker/fragment.geo-layers/server";
import gitRuntime from "@statewalker/fragment.git";
import gitTexts from "@statewalker/fragment.git/l10n";
import gitPackage from "@statewalker/fragment.git/package.json" with { type: "json" };
import { server as gitServer } from "@statewalker/fragment.git/server";
import household from "@statewalker/fragment.household";
import image from "@statewalker/fragment.image";
import imageTexts from "@statewalker/fragment.image/l10n";
import imageToolsRuntime from "@statewalker/fragment.image-tools";
import imageToolsTexts from "@statewalker/fragment.image-tools/l10n";
import imageToolsPackage from "@statewalker/fragment.image-tools/package.json" with {
  type: "json",
};
import { server as imageToolsServer } from "@statewalker/fragment.image-tools/server";
import javascript from "@statewalker/fragment.javascript";
import mapArchivesRuntime from "@statewalker/fragment.map-archives";
import mapArchivesTexts from "@statewalker/fragment.map-archives/l10n";
import mapArchivesPackage from "@statewalker/fragment.map-archives/package.json" with {
  type: "json",
};
import { server as mapArchivesServer } from "@statewalker/fragment.map-archives/server";
import maps from "@statewalker/fragment.maps";
import mapsTexts from "@statewalker/fragment.maps/l10n";
import markdownRuntime from "@statewalker/fragment.markdown";
import markdownTexts from "@statewalker/fragment.markdown/l10n";
import markdownPackage from "@statewalker/fragment.markdown/package.json" with { type: "json" };
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import matrix from "@statewalker/fragment.matrix";
import matrixTexts from "@statewalker/fragment.matrix/l10n";
import mcpServersRuntime from "@statewalker/fragment.mcp-servers";
import mcpServersTexts from "@statewalker/fragment.mcp-servers/l10n";
import mcpServersPackage from "@statewalker/fragment.mcp-servers/package.json" with {
  type: "json",
};
import { server as mcpServersServer } from "@statewalker/fragment.mcp-servers/server";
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
import office from "@statewalker/fragment.office";
import officeTexts from "@statewalker/fragment.office/l10n";
import pdfRuntime from "@statewalker/fragment.pdf";
import pdfTexts from "@statewalker/fragment.pdf/l10n";
import pdfPackage from "@statewalker/fragment.pdf/package.json" with { type: "json" };
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import pdfToolsRuntime from "@statewalker/fragment.pdf-tools";
import pdfToolsTexts from "@statewalker/fragment.pdf-tools/l10n";
import pdfToolsPackage from "@statewalker/fragment.pdf-tools/package.json" with { type: "json" };
import { server as pdfToolsServer } from "@statewalker/fragment.pdf-tools/server";
import peershareRuntime from "@statewalker/fragment.peershare";
import peershareTexts from "@statewalker/fragment.peershare/l10n";
import peersharePackage from "@statewalker/fragment.peershare/package.json" with { type: "json" };
import { server as peershareServer } from "@statewalker/fragment.peershare/server";
import portableText from "@statewalker/fragment.portable-text";
import portableTextTexts from "@statewalker/fragment.portable-text/l10n";
import preview from "@statewalker/fragment.preview";
import previewTexts from "@statewalker/fragment.preview/l10n";
import reportsRuntime from "@statewalker/fragment.reports";
import reportsTexts from "@statewalker/fragment.reports/l10n";
import reportsPackage from "@statewalker/fragment.reports/package.json" with { type: "json" };
import { server as reportsServer } from "@statewalker/fragment.reports/server";
import research from "@statewalker/fragment.research";
import scriptsRuntime from "@statewalker/fragment.scripts";
import scriptsTexts from "@statewalker/fragment.scripts/l10n";
import scriptsPackage from "@statewalker/fragment.scripts/package.json" with { type: "json" };
import { server as scriptsServer } from "@statewalker/fragment.scripts/server";
import searchRuntime from "@statewalker/fragment.search";
import searchTexts from "@statewalker/fragment.search/l10n";
import searchPackage from "@statewalker/fragment.search/package.json" with { type: "json" };
import { server as searchServer } from "@statewalker/fragment.search/server";
import sitesRuntime from "@statewalker/fragment.sites";
import sitesTexts from "@statewalker/fragment.sites/l10n";
import sitesPackage from "@statewalker/fragment.sites/package.json" with { type: "json" };
import { server as sitesServer } from "@statewalker/fragment.sites/server";
import sqlPages from "@statewalker/fragment.sql-pages";
import sqlPagesTexts from "@statewalker/fragment.sql-pages/l10n";
import sqlRuntime from "@statewalker/fragment.sql-tables";
import sqlTexts from "@statewalker/fragment.sql-tables/l10n";
import sqlPackage from "@statewalker/fragment.sql-tables/package.json" with { type: "json" };
import { server as sqlServer } from "@statewalker/fragment.sql-tables/server";
import summariesRuntime from "@statewalker/fragment.summaries";
import summariesTexts from "@statewalker/fragment.summaries/l10n";
import summariesPackage from "@statewalker/fragment.summaries/package.json" with { type: "json" };
import { server as summariesServer } from "@statewalker/fragment.summaries/server";
import svg from "@statewalker/fragment.svg";
import svgTexts from "@statewalker/fragment.svg/l10n";
import todosRuntime from "@statewalker/fragment.todos";
import todosTexts from "@statewalker/fragment.todos/l10n";
import todosPackage from "@statewalker/fragment.todos/package.json" with { type: "json" };
import { server as todosServer } from "@statewalker/fragment.todos/server";
import transcriptsRuntime from "@statewalker/fragment.transcripts";
import transcriptsTexts from "@statewalker/fragment.transcripts/l10n";
import transcriptsPackage from "@statewalker/fragment.transcripts/package.json" with {
  type: "json",
};
import { server as transcriptsServer } from "@statewalker/fragment.transcripts/server";
import translateRuntime from "@statewalker/fragment.translate";
import translateTexts from "@statewalker/fragment.translate/l10n";
import translatePackage from "@statewalker/fragment.translate/package.json" with { type: "json" };
import { server as translateServer } from "@statewalker/fragment.translate/server";
import typescriptRuntime from "@statewalker/fragment.typescript";
import typescriptTexts from "@statewalker/fragment.typescript/l10n";
import typescriptPackage from "@statewalker/fragment.typescript/package.json" with { type: "json" };
import { server as typescriptServer } from "@statewalker/fragment.typescript/server";
import webPages from "@statewalker/fragment.web-pages";
import webPagesTexts from "@statewalker/fragment.web-pages/l10n";
import wikiRuntime from "@statewalker/fragment.wiki";
import wikiTexts from "@statewalker/fragment.wiki/l10n";
import wikiPackage from "@statewalker/fragment.wiki/package.json" with { type: "json" };
import { server as wikiServer } from "@statewalker/fragment.wiki/server";
import workersRuntime from "@statewalker/fragment.workers";
import workersTexts from "@statewalker/fragment.workers/l10n";
import workersPackage from "@statewalker/fragment.workers/package.json" with { type: "json" };
import { server as workersServer } from "@statewalker/fragment.workers/server";
import agentsRuntime from "@statewalker/system.agents";
import agentsTexts from "@statewalker/system.agents/l10n";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import explorer from "@statewalker/system.explorer";
import explorerTexts from "@statewalker/system.explorer/l10n";
import filesRuntime from "@statewalker/system.files";
import filesTexts from "@statewalker/system.files/l10n";
import filesPackage from "@statewalker/system.files/package.json" with { type: "json" };
import { server as filesServer } from "@statewalker/system.files/server";
import fragmentsRuntime from "@statewalker/system.fragments";
import fragmentsTexts from "@statewalker/system.fragments/l10n";
import fragmentsPackage from "@statewalker/system.fragments/package.json" with { type: "json" };
import { server as fragmentsServer } from "@statewalker/system.fragments/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import members from "@statewalker/system.members";
import membersTexts from "@statewalker/system.members/l10n";
import peersRuntime from "@statewalker/system.peers";
import peersTexts from "@statewalker/system.peers/l10n";
import peersPackage from "@statewalker/system.peers/package.json" with { type: "json" };
import { server as peersServer } from "@statewalker/system.peers/server";
import s3 from "@statewalker/system.s3";
import s3Texts from "@statewalker/system.s3/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { kitchenSinkApp } from "./application.ts";

// the fragments built in halves: each runtime half, its server part, its package's version
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });
const peers = withServer(peersRuntime, peersServer, { version: peersPackage.version });
const fragments = withServer(fragmentsRuntime, fragmentsServer, {
  version: fragmentsPackage.version,
});
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });
const typescript = withServer(typescriptRuntime, typescriptServer, {
  version: typescriptPackage.version,
});
const pdf = withServer(pdfRuntime, pdfServer, { version: pdfPackage.version });
const transcripts = withServer(transcriptsRuntime, transcriptsServer, {
  version: transcriptsPackage.version,
});
const translate = withServer(translateRuntime, translateServer, {
  version: translatePackage.version,
});
const documentTools = withServer(documentToolsRuntime, documentToolsServer, {
  version: documentToolsPackage.version,
});
const imageTools = withServer(imageToolsRuntime, imageToolsServer, {
  version: imageToolsPackage.version,
});
const pdfTools = withServer(pdfToolsRuntime, pdfToolsServer, { version: pdfToolsPackage.version });
const ocr = withServer(ocrRuntime, ocrServer, { version: ocrPackage.version });
const git = withServer(gitRuntime, gitServer, { version: gitPackage.version });
const docVersions = withServer(docVersionsRuntime, docVersionsServer, {
  version: docVersionsPackage.version,
});
const folderSync = withServer(folderSyncRuntime, folderSyncServer, {
  version: folderSyncPackage.version,
});
const peershare = withServer(peershareRuntime, peershareServer, {
  version: peersharePackage.version,
});
const fileSync = withServer(fileSyncRuntime, fileSyncServer, { version: fileSyncPackage.version });
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });
const buildBundle = withServer(buildBundleRuntime, buildBundleServer, {
  version: buildBundlePackage.version,
});
const buildModules = withServer(buildModulesRuntime, buildModulesServer, {
  version: buildModulesPackage.version,
});
const buildNotebooks = withServer(buildNotebooksRuntime, buildNotebooksServer, {
  version: buildNotebooksPackage.version,
});
const buildAstro = withServer(buildAstroRuntime, buildAstroServer, {
  version: buildAstroPackage.version,
});
const buildFragment = withServer(buildFragmentRuntime, buildFragmentServer, {
  version: buildFragmentPackage.version,
});
const buildTests = withServer(buildTestsRuntime, buildTestsServer, {
  version: buildTestsPackage.version,
});
const deploy = withServer(deployRuntime, deployServer, { version: deployPackage.version });
const scripts = withServer(scriptsRuntime, scriptsServer, { version: scriptsPackage.version });
const workers = withServer(workersRuntime, workersServer, { version: workersPackage.version });
const sql = withServer(sqlRuntime, sqlServer, { version: sqlPackage.version });
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });
const assistant = withServer(assistantRuntime, assistantServer, {
  version: assistantPackage.version,
});
const chat = withServer(chatRuntime, chatServer, { version: chatPackage.version });
const mcpServers = withServer(mcpServersRuntime, mcpServersServer, {
  version: mcpServersPackage.version,
});
const search = withServer(searchRuntime, searchServer, { version: searchPackage.version });
const wiki = withServer(wikiRuntime, wikiServer, { version: wikiPackage.version });
const sites = withServer(sitesRuntime, sitesServer, { version: sitesPackage.version });
const reports = withServer(reportsRuntime, reportsServer, { version: reportsPackage.version });
const summaries = withServer(summariesRuntime, summariesServer, {
  version: summariesPackage.version,
});
const extractions = withServer(extractionsRuntime, extractionsServer, {
  version: extractionsPackage.version,
});
const drawing = withServer(drawingRuntime, drawingServer, { version: drawingPackage.version });
const geoLayers = withServer(geoLayersRuntime, geoLayersServer, {
  version: geoLayersPackage.version,
});
const mapArchives = withServer(mapArchivesRuntime, mapArchivesServer, {
  version: mapArchivesPackage.version,
});
const notes = withServer(notesRuntime, notesServer, { version: notesPackage.version });
const notesExport = withServer(notesExportRuntime, notesExportServer, {
  version: notesExportPackage.version,
});
const todos = withServer(todosRuntime, todosServer, { version: todosPackage.version });
const fsmProcess = withServer(fsmProcessRuntime, fsmProcessServer, {
  version: fsmProcessPackage.version,
});

export const catalog = newCatalog(
  [kitchenSinkApp],
  [
    files,
    l10n,
    workbench,
    help,
    members,
    jobs,
    explorer,
    s3,
    peers,
    peersTexts,
    fragments,
    markdown,
    portableText,
    portableTextTexts,
    typescript,
    javascript,
    image,
    svg,
    office,
    pdf,
    imageTools,
    documentTools,
    transcripts,
    translate,
    pdfTools,
    ocr,
    charts,
    webPages,
    git,
    compare,
    docVersions,
    folderSync,
    peershare,
    fileSync,
    build,
    buildBundle,
    buildModules,
    buildNotebooks,
    buildAstro,
    buildFragment,
    buildTests,
    preview,
    scripts,
    workers,
    sql,
    sqlPages,
    deploy,
    developer,
    agents,
    assistant,
    chat,
    mcpServers,
    search,
    collections,
    wiki,
    sites,
    reports,
    summaries,
    extractions,
    drawing,
    mapArchives,
    geoLayers,
    maps,
    floorPlan,
    notes,
    notesExport,
    todos,
    todosTexts,
    fsmProcess,
    matrix,
    household,
    research,
    development,
    filesTexts,
    l10nTexts,
    workbenchTexts,
    helpTexts,
    membersTexts,
    jobsTexts,
    explorerTexts,
    s3Texts,
    fragmentsTexts,
    markdownTexts,
    typescriptTexts,
    imageTexts,
    svgTexts,
    officeTexts,
    pdfTexts,
    imageToolsTexts,
    documentToolsTexts,
    transcriptsTexts,
    translateTexts,
    pdfToolsTexts,
    ocrTexts,
    chartsTexts,
    webPagesTexts,
    gitTexts,
    compareTexts,
    docVersionsTexts,
    folderSyncTexts,
    peershareTexts,
    fileSyncTexts,
    buildTexts,
    buildBundleTexts,
    buildModulesTexts,
    buildNotebooksTexts,
    buildAstroTexts,
    buildFragmentTexts,
    buildTestsTexts,
    previewTexts,
    scriptsTexts,
    workersTexts,
    sqlTexts,
    sqlPagesTexts,
    deployTexts,
    developerTexts,
    agentsTexts,
    assistantTexts,
    chatTexts,
    mcpServersTexts,
    searchTexts,
    collectionsTexts,
    wikiTexts,
    sitesTexts,
    reportsTexts,
    summariesTexts,
    extractionsTexts,
    drawingTexts,
    mapArchivesTexts,
    geoLayersTexts,
    mapsTexts,
    floorPlanTexts,
    notesTexts,
    notesExportTexts,
    fsmProcessTexts,
    matrixTexts,
  ],
);

// the host release's catalog (scripts/build.ts `runtimeRelease`)
export default catalog;
