// The notebooks builder (statewalker/statewalker-root#859; the projects ADR's decision 11): a
// builder fragment of org.statewalker.build. A project is built by it when its manifest names it
// (`builders`) or it has its nature (a `notebooks` folder). Its engines' state is in its own
// instance; its server part is the package's `./server` entry (the host pairs the halves).

import { adapter, command, defineFragment, provide } from "@statewalker/core.sdk";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Build, Builder, ProjectTemplate } from "@statewalker/fragment.build/api";
import { instanceStorage } from "@statewalker/fragment.build/builder";
import { Nature } from "@statewalker/system.files/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, type NotebooksServerApi, ReadGuide, State } from "./api.js";
import { GUIDE, INSTRUCTIONS } from "./guide.js";
import { notebooksHelp } from "./help.js";
import { isMarkdown, pagePath } from "./names.js";
import { pipeline } from "./notebooks.js";
import type { server } from "./server.js";
import { TEMPLATES } from "./templates.js";

/** Its builder and its nature, as data on their providers: a catalog reads them with no link and
 * nothing created. */
const BUILDER = { id: ID, title: "Notebooks", version: "7" };
const NATURE = { id: ID, title: "Notebooks", fragments: ["org.statewalker.build", ID] };

export default defineFragment({
  id: ID,
  title: "Notebooks",
  requires: [Nature, Build],
  contributes: [
    // its instance, as the runtime: a build is the runtime's own work
    adapter<NotebooksServerApi, typeof server>(State, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        page: (path, text, urls, site) => runtime.server.page(path, text, urls, site),
        module: (path, source, cdn) => runtime.server.module(path, source, cdn),
        fetched: (url, origin) => runtime.server.fetched(url, origin),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const { storage, page, module, fetched } = workspace.requireFor(State, undefined);
        return {
          ...BUILDER,
          storage,
          pipeline: (target) => pipeline(target, { storage, page, module, fetched }),
          pageOf: (path) => (isMarkdown(path) ? pagePath(path) : undefined),
        };
      },
    }),
    ...TEMPLATES.map((template) =>
      provide(ProjectTemplate, { level: "workspace", create: () => template }),
    ),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => notebooksHelp }) }),
    // where agents work: how they come to write notebooks
    command(ReadGuide, async () => ({ guide: GUIDE })),
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "notebooks", instructions: INSTRUCTIONS, tools: [ReadGuide.id] }),
    }),
    provide(Nature, {
      level: "workspace",
      facts: NATURE,
      create: () => ({
        ...NATURE,
        detect: (project) => project.has("notebooks"),
      }),
    }),
  ],
});
