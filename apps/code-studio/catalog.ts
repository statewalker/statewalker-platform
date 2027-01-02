// What the code studio's hosts can run: the application, every fragment it names, with their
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
import fileSyncRuntime from "@statewalker/fragment.file-sync";
import fileSyncTexts from "@statewalker/fragment.file-sync/l10n";
import fileSyncPackage from "@statewalker/fragment.file-sync/package.json" with { type: "json" };
import { server as fileSyncServer } from "@statewalker/fragment.file-sync/server";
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
import markdownRuntime from "@statewalker/fragment.markdown";
import markdownTexts from "@statewalker/fragment.markdown/l10n";
import markdownPackage from "@statewalker/fragment.markdown/package.json" with { type: "json" };
import { server as markdownServer } from "@statewalker/fragment.markdown/server";
import mcpServersRuntime from "@statewalker/fragment.mcp-servers";
import mcpServersTexts from "@statewalker/fragment.mcp-servers/l10n";
import mcpServersPackage from "@statewalker/fragment.mcp-servers/package.json" with {
  type: "json",
};
import { server as mcpServersServer } from "@statewalker/fragment.mcp-servers/server";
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
import typescriptRuntime from "@statewalker/fragment.typescript";
import typescriptTexts from "@statewalker/fragment.typescript/l10n";
import typescriptPackage from "@statewalker/fragment.typescript/package.json" with { type: "json" };
import { server as typescriptServer } from "@statewalker/fragment.typescript/server";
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
import peersRuntime from "@statewalker/system.peers";
import peersTexts from "@statewalker/system.peers/l10n";
import peersPackage from "@statewalker/system.peers/package.json" with { type: "json" };
import { server as peersServer } from "@statewalker/system.peers/server";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { codeStudioApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const fileSync = withServer(fileSyncRuntime, fileSyncServer, { version: fileSyncPackage.version });

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
const folderSync = withServer(folderSyncRuntime, folderSyncServer, {
  version: folderSyncPackage.version,
});
const typescript = withServer(typescriptRuntime, typescriptServer, {
  version: typescriptPackage.version,
});
const git = withServer(gitRuntime, gitServer, { version: gitPackage.version });
const deploy = withServer(deployRuntime, deployServer, { version: deployPackage.version });
const scripts = withServer(scriptsRuntime, scriptsServer, { version: scriptsPackage.version });
const workers = withServer(workersRuntime, workersServer, { version: workersPackage.version });
const search = withServer(searchRuntime, searchServer, { version: searchPackage.version });
const wiki = withServer(wikiRuntime, wikiServer, { version: wikiPackage.version });
const sites = withServer(sitesRuntime, sitesServer, { version: sitesPackage.version });
const reports = withServer(reportsRuntime, reportsServer, { version: reportsPackage.version });
// the assistant's and the chat's halves are built apart: each runtime half, its server part, its
// version
const assistant = withServer(assistantRuntime, assistantServer, {
  version: assistantPackage.version,
});
const chat = withServer(chatRuntime, chatServer, { version: chatPackage.version });
// PeerShare's halves are built apart: its runtime half, its server part, its version
const peershare = withServer(peershareRuntime, peershareServer, {
  version: peersharePackage.version,
});
// the builders' halves are built apart: each runtime half, its server part, its version
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });
const buildBundle = withServer(buildBundleRuntime, buildBundleServer, {
  version: buildBundlePackage.version,
});
const buildFragment = withServer(buildFragmentRuntime, buildFragmentServer, {
  version: buildFragmentPackage.version,
});
const buildModules = withServer(buildModulesRuntime, buildModulesServer, {
  version: buildModulesPackage.version,
});
const buildNotebooks = withServer(buildNotebooksRuntime, buildNotebooksServer, {
  version: buildNotebooksPackage.version,
});
const buildTests = withServer(buildTestsRuntime, buildTestsServer, {
  version: buildTestsPackage.version,
});
// markdown's halves are built apart: its runtime half, its server part, its package's version
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });

// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

// system.peers' halves are built apart: its runtime half, its server part, its version
const peers = withServer(peersRuntime, peersServer, { version: peersPackage.version });
// and those of the fragments view, which reads the repositories
const fragments = withServer(fragmentsRuntime, fragmentsServer, {
  version: fragmentsPackage.version,
});
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

// the outside MCP servers' tools, for the agents
const mcpServers = withServer(mcpServersRuntime, mcpServersServer, {
  version: mcpServersPackage.version,
});

export const catalog = newCatalog(
  [codeStudioApp],
  [
    files,
    l10n,
    workbench,
    help,
    explorer,
    fragments,
    folderSync,
    typescript,
    markdown,
    portableText,
    portableTextTexts,
    build,
    buildBundle,
    buildFragment,
    buildModules,
    buildNotebooks,
    buildTests,
    preview,
    scripts,
    workers,
    deploy,
    agents,
    assistant,
    mcpServers,
    chat,
    developer,
    git,
    compare,
    search,
    wiki,
    jobs,
    sites,
    collections,
    reports,
    peers,
    peersTexts,
    peershare,
    fileSync,
    agentsTexts,
    assistantTexts,
    filesTexts,
    l10nTexts,
    workbenchTexts,
    helpTexts,
    explorerTexts,
    fragmentsTexts,
    folderSyncTexts,
    typescriptTexts,
    markdownTexts,
    buildTexts,
    buildBundleTexts,
    buildFragmentTexts,
    buildModulesTexts,
    buildNotebooksTexts,
    buildTestsTexts,
    previewTexts,
    scriptsTexts,
    workersTexts,
    deployTexts,
    chatTexts,
    mcpServersTexts,
    developerTexts,
    fileSyncTexts,
    gitTexts,
    compareTexts,
    searchTexts,
    wikiTexts,
    jobsTexts,
    sitesTexts,
    collectionsTexts,
    reportsTexts,
    peershareTexts,
  ],
);

// the host release's catalog (scripts/build.ts `runtimeRelease`)
export default catalog;
