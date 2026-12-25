// The wiki's test application for how its index follows its pages (statewalker-platform#323,
// statewalker/statewalker-root#883): the fragment, the search fragment that keeps its index,
// org.statewalker.build whose chain fills it,
// system.files (the projects' storages and the change stream), system.jobs (its jobs for people),
// and what they require (system.l10n, system.workbench). Host-free: the Node host (tests/app.ts)
// and the Worker on every host (tests/hosts/) run it.

import {
  type AnyFragment,
  type Application,
  defineFragment,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import searchRuntime from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
// by its package name: node runs tests/hosts/ without a TypeScript resolver (its build, dist/)
import wikiRuntime from "@statewalker/fragment.wiki";
import wikiPackage from "@statewalker/fragment.wiki/package.json" with { type: "json" };
import { server as wikiServer } from "@statewalker/fragment.wiki/server";
// by its package name: node runs tests/hosts/ without a TypeScript resolver (its build, dist/)
import filesRuntime from "@statewalker/system.files";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { markdownDocument } from "@statewalker/system.files/content";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
export const build = withServer(buildRuntime, buildServer);
const search = withServer(searchRuntime, searchServer);
// its halves are built apart: its runtime half, its server part, its package's version
const wiki = withServer(wikiRuntime, wikiServer, { version: wikiPackage.version });

/** Reads Markdown, as the Markdown fragment does: the headings of a file are its sections. */
export const markdown = defineFragment({
  id: "org.statewalker.wiki.tests-markdown",
  contributes: [
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".md"],
      create: (resource) => ({
        document: async () => {
          const text = await resource.require(FileContent).text();
          const name = resource.path.split("/").pop() ?? "";
          return text === undefined ? undefined : markdownDocument(name, text);
        },
      }),
    }),
  ],
});

export const wikiTestApp: Application = {
  id: "org.statewalker.wiki.tests",
  version: "1.0.0",
  title: "Wiki (tests)",
  fragments: [l10n.id, workbench.id, files.id, markdown.id, jobs.id, build.id, search.id, wiki.id],
};

export const fragments: AnyFragment[] = [
  l10n,
  workbench,
  files,
  markdown,
  jobs,
  build,
  search,
  wiki,
];
