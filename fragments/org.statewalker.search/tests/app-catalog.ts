// The search fragment's test application (statewalker/statewalker-root#862): a minimal
// application of this fragment and what it requires (org.statewalker.build, whose chain reads the
// files, system.files for the projects' storages and
// the change stream, system.l10n, system.workbench which system.files requires). Host-free: the
// Node host (tests/app.ts) and the Worker on workerd (tests/hosts/entry-workerd.ts) run it.

import {
  type AnyFragment,
  type Application,
  defineFragment,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import filesRuntime from "@statewalker/system.files";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { documentOf, markdownDocument } from "@statewalker/system.files/content";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import searchRuntime from "../src/index.js";
import { server as searchServer } from "../src/server.js";

// the fragments' halves are built apart: each runtime half paired with its server part
const files = withServer(filesRuntime, filesServer);
const build = withServer(buildRuntime, buildServer);
const search = withServer(searchRuntime, searchServer);

/** Reads Markdown, as the Markdown fragment does, and `.pages`: a page a paragraph, as a PDF. */
const markdown = defineFragment({
  id: "org.statewalker.search.tests-markdown",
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
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".pages"],
      create: (resource) => ({
        document: async () => {
          const text = await resource.require(FileContent).text();
          return (
            text &&
            documentOf(
              text.split("\n\n").map((page, i) => ({
                key: `page-${i + 1}`,
                title: `Page ${i + 1}`,
                level: 1,
                place: { page: i + 1 },
                blocks: () => [],
                markdown: () => page,
              })),
            )
          );
        },
      }),
    }),
  ],
});

export const searchTestApp: Application = {
  id: "org.statewalker.search.tests",
  version: "1.0.0",
  title: "Search (tests)",
  fragments: [l10n.id, workbench.id, files.id, markdown.id, build.id, search.id],
};

export const fragments: AnyFragment[] = [l10n, workbench, files, markdown, build, search];
