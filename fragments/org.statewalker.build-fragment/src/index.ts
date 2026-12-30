// The fragment builder (statewalker/statewalker-root#1102): a builder fragment of
// org.statewalker.build that makes, from a project that holds a fragment's sources, the archive a
// running application installs. A project is built by it when its manifest names it
// (`builders`). Its engines' state is in its own instance, and esbuild runs in its server part, the
// package's `./server` entry (the host pairs the halves). It installs nothing: the runtime's
// owner uploads the archive and installs it.

import { adapter, childUri, defineFragment, provide } from "@statewalker/core.sdk";
import { Build, Builder, ProjectTemplate } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { ModuleTypes } from "@statewalker/fragment.typescript/api";
import { BUILDS_FOLDER, FragmentBuilds, FragmentStart } from "@statewalker/system.fragments/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { type BuilderState, ID, NewFeature, State, type Store } from "./api.js";
import { commands } from "./commands.js";
import names from "./generated/type-names.js";
import { featureHelp } from "./help.js";
import { newFragment } from "./new-fragment.js";
import { pipeline } from "./pipeline.js";
import type { server } from "./server.js";
import { FEATURE } from "./templates.js";

/** Its builder, as data on its provider: a catalog reads it with no link and nothing created. */
const BUILDER = { id: ID, title: "Fragment", version: "2" };

export default defineFragment({
  id: ID,
  title: "Fragment builder",
  requires: [Build, FragmentBuilds],
  // the Worker that runs a project's definition (src/definition.ts)
  bindings: { loader: true },
  // the project's files, while its server part bundles them
  answer: answerLent,
  // no agent sees the builds, as it sees no `.git`, unless the owner lets it
  rules: [{ path: `resource://**/${BUILDS_FOLDER}`, mode: "hidden", agent: true }],
  contributes: [
    ...commands,
    provide(ProjectTemplate, { level: "workspace", create: () => FEATURE }),
    provide(ProjectTemplate, {
      level: "workspace",
      create: () => ({
        id: `${ID}/fragment`,
        title: "Fragment of the platform",
        description: "commands, a server part, a view and tests, to install here",
        order: 65,
        open: "src/index.ts",
        files: newFragment,
      }),
    }),
    provide(FragmentStart, { level: "workspace", create: () => ({ command: NewFeature.id }) }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => featureHelp }) }),
    // its instance, as the runtime: a build is the runtime's own work
    adapter<BuilderState, typeof server>(State, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        half: (files, ...asked) => lend(files, (from) => runtime.server.half(from, ...asked)),
        facts: (index, api) => runtime.server.facts(index, api),
        run: (code) => runtime.server.run(code),
        styles: (files, ...asked) => lend(files, (from) => runtime.server.styles(from, ...asked)),
      };
    }),
    // the platform's own packages are in no registry: their types come from what it builds against
    provide(ModuleTypes, {
      level: "workspace",
      create: () => ({
        package: names,
        files: async (name) => (await import("./generated/types.js")).default[name] ?? {},
      }),
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const { storage, ...built } = workspace.requireFor(State, undefined);
        const builds = workspace.require(FragmentBuilds);
        return {
          ...BUILDER,
          storage,
          pipeline: (target) => {
            const place = {
              uri: childUri(target.project.uri, BUILDS_FOLDER),
              files: target.place(BUILDS_FOLDER),
            };
            const store: Store = {
              write: (code) => builds.write(place, code),
              read: (stored) => builds.read(place, stored),
              commit: (files, manifest) => builds.commit(place, { files, manifest }),
            };
            return pipeline(target, { ...built, store });
          },
        };
      },
    }),
  ],
});
