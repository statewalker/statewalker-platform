// What the Chat application's hosts can run: the application, every fragment it names (and
// those it offers to add while it runs), with their languages (one translation sidecar per
// fragment, with every locale), bundled with the Worker.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import assistantRuntime from "@statewalker/fragment.assistant";
import assistantTexts from "@statewalker/fragment.assistant/l10n";
import assistantPackage from "@statewalker/fragment.assistant/package.json" with { type: "json" };
import { server as assistantServer } from "@statewalker/fragment.assistant/server";
import buildRuntime from "@statewalker/fragment.build";
import buildTexts from "@statewalker/fragment.build/l10n";
import buildPackage from "@statewalker/fragment.build/package.json" with { type: "json" };
import { server as buildServer } from "@statewalker/fragment.build/server";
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
import image from "@statewalker/fragment.image";
import imageTexts from "@statewalker/fragment.image/l10n";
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
import reportsRuntime from "@statewalker/fragment.reports";
import reportsTexts from "@statewalker/fragment.reports/l10n";
import reportsPackage from "@statewalker/fragment.reports/package.json" with { type: "json" };
import { server as reportsServer } from "@statewalker/fragment.reports/server";
import searchRuntime from "@statewalker/fragment.search";
import searchTexts from "@statewalker/fragment.search/l10n";
import searchPackage from "@statewalker/fragment.search/package.json" with { type: "json" };
import { server as searchServer } from "@statewalker/fragment.search/server";
import sitesRuntime from "@statewalker/fragment.sites";
import sitesTexts from "@statewalker/fragment.sites/l10n";
import sitesPackage from "@statewalker/fragment.sites/package.json" with { type: "json" };
import { server as sitesServer } from "@statewalker/fragment.sites/server";
import summariesRuntime from "@statewalker/fragment.summaries";
import summariesTexts from "@statewalker/fragment.summaries/l10n";
import summariesPackage from "@statewalker/fragment.summaries/package.json" with { type: "json" };
import { server as summariesServer } from "@statewalker/fragment.summaries/server";
import webPages from "@statewalker/fragment.web-pages";
import webPagesTexts from "@statewalker/fragment.web-pages/l10n";
import wikiRuntime from "@statewalker/fragment.wiki";
import wikiTexts from "@statewalker/fragment.wiki/l10n";
import wikiPackage from "@statewalker/fragment.wiki/package.json" with { type: "json" };
import { server as wikiServer } from "@statewalker/fragment.wiki/server";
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
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { chatApp } from "./application.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer, { version: filesPackage.version });
// the PDF fragment's server part reads a PDF in a Worker of its own
const pdf = withServer(pdfRuntime, pdfServer, { version: pdfPackage.version });
const ocr = withServer(ocrRuntime, ocrServer, { version: ocrPackage.version });
const search = withServer(searchRuntime, searchServer, { version: searchPackage.version });
// the assistant's and the chat's halves are built apart: each runtime half, its server part, its
// version
const assistant = withServer(assistantRuntime, assistantServer, {
  version: assistantPackage.version,
});
const chat = withServer(chatRuntime, chatServer, { version: chatPackage.version });
// wiki's halves are built apart: its runtime half, its server part, its package's version
const wiki = withServer(wikiRuntime, wikiServer, { version: wikiPackage.version });
// the chain, the sites, the reports and the summaries, whose Workflows run as jobs
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });
const reports = withServer(reportsRuntime, reportsServer, { version: reportsPackage.version });
const summaries = withServer(summariesRuntime, summariesServer, {
  version: summariesPackage.version,
});
const sites = withServer(sitesRuntime, sitesServer, { version: sitesPackage.version });

// markdown's halves are built apart: its runtime half, its server part, its package's version
const markdown = withServer(markdownRuntime, markdownServer, { version: markdownPackage.version });
// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });
// so are the help's
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });

// the outside MCP servers' tools, for the agents
const mcpServers = withServer(mcpServersRuntime, mcpServersServer, {
  version: mcpServersPackage.version,
});

export const catalog = newCatalog(
  [chatApp],
  [
    agents,
    assistant,
    mcpServers,
    build,
    chat,
    collections,
    reports,
    summaries,
    image,
    markdown,
    office,
    pdf,
    charts,
    compare,
    ocr,
    search,
    sites,
    webPages,
    wiki,
    explorer,
    files,
    jobs,
    l10n,
    workbench,
    help,
    members,
    agentsTexts,
    assistantTexts,
    chatTexts,
    mcpServersTexts,
    collectionsTexts,
    reportsTexts,
    summariesTexts,
    imageTexts,
    officeTexts,
    ocrTexts,
    pdfTexts,
    chartsTexts,
    compareTexts,
    markdownTexts,
    searchTexts,
    buildTexts,
    sitesTexts,
    jobsTexts,
    webPagesTexts,
    wikiTexts,
    explorerTexts,
    filesTexts,
    l10nTexts,
    workbenchTexts,
    helpTexts,
    membersTexts,
  ],
);
