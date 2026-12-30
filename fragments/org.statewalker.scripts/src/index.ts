// The scripts fragment (statewalker/statewalker-root#1143): the TypeScript files of a project that
// run on the platform. Its runtime half: the nature "Scripts" and its builder for
// org.statewalker.build, the gateway to the instance of the server part that holds a project's
// scripts, the commands and the Scripts view. The host pairs it with its server part (`./server`).

import {
  adapter,
  defineFragment,
  Projects,
  provide,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Build, Builder } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { PreviewSource } from "@statewalker/fragment.preview/api";
import { Nature, ProjectFiles, ProjectManifests } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { accessViews } from "./access-view.js";
import {
  ACCESS_PANEL,
  DATA_PANEL,
  DEFAULT_SECONDS,
  ID,
  ReadGuide,
  SCRIPTS_PANEL,
  Scripts,
  type ScriptsApi,
} from "./api.js";
import { commands } from "./commands.js";
import { followCommits } from "./commits.js";
import { dataViews } from "./data-view.js";
import { ASKED, answerAsked, following } from "./following.js";
import { INSTRUCTIONS } from "./guide.js";
import { previewSource } from "./page.js";
import { pipeline } from "./pipeline.js";
import { Building, type BuildingApi, dataKey, deployOf, projectKey } from "./scripts.js";
import type { server } from "./server.js";
import { counting, views } from "./views.js";

/** Its builder and its nature, as data on their providers: a catalog reads them with no link and
 * nothing created. */
const BUILDER = { id: ID, title: "Scripts", version: "1" };
const NATURE = { id: ID, title: "Scripts", fragments: ["org.statewalker.build", ID] };

const TIMES = [
  { value: "10", label: "10 s" },
  { value: String(DEFAULT_SECONDS), label: "1 min" },
  { value: "300", label: "5 min" },
];

export default defineFragment({
  id: ID,
  title: "Scripts",
  requires: [Build, L10n, Nature, ProjectFiles, ProjectManifests, Projects, Views, Workbench],
  bindings: { loader: true },
  client: { source: "../client/client.tsx", components: [SCRIPTS_PANEL, DATA_PANEL, ACCESS_PANEL] },
  // the project's files, while its server part bundles them; its schedules, when one is
  // due; its page, when someone asks for it; what a run asks of the platform
  answer: (op, args) => (ASKED.includes(op) ? answerAsked(op, args) : answerLent(op, args)),
  settings: { seconds: String(DEFAULT_SECONDS) },
  start: (scope, f) => {
    const stops = [
      counting(scope.workspace, (hear) => f.on(hear)),
      followCommits(scope),
      following(scope, (hear) => f.on(hear)),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  },
  contributes: [
    adapter<ScriptsApi, typeof server>(Scripts, (f) => ({
      of: async (uri) => f.instance(await projectKey(uri)).server,
      data: async (uri) => f.instance(dataKey(await projectKey(uri))).server,
      erase: async (uri) => f.server.eraseOf(dataKey(await projectKey(uri))),
    })),
    // a build is the runtime's own work
    adapter<BuildingApi, typeof server>(Building, (f) => {
      const runtime = f.asRuntime();
      return {
        storage: instanceStorage(runtime),
        build: (uri, deploy) => async (files, scripts) => {
          const { server } = runtime.instance(await projectKey(uri));
          const how = await deploy();
          return lend(files, (token) => server.build(uri, token, scripts, how));
        },
        versions: async (uri) => runtime.instance(await projectKey(uri)).server.versions(),
        follow: async (uri, now) => runtime.instance(await projectKey(uri)).server.follow(uri, now),
        told: async (uri, file) => runtime.instance(await projectKey(uri)).server.told(file),
        wait: async (uri, run) => runtime.instance(await projectKey(uri)).server.wait(run),
        state: async (uri) => runtime.instance(await projectKey(uri)).server.state(),
        resume: async (uri) => runtime.instance(await projectKey(uri)).server.resumeNow(),
        toldWaiting: async (uri) => runtime.instance(await projectKey(uri)).server.toldWaiting(),
        committed: async (uri, version, commit) =>
          runtime.instance(await projectKey(uri)).server.committed(version, commit),
      };
    }),
    provide(Builder, {
      level: "workspace",
      facts: BUILDER,
      create: (workspace) => {
        const { storage, build } = workspace.requireFor(Building, undefined);
        return {
          ...BUILDER,
          storage,
          pipeline: (target) => {
            const { uri } = target.project;
            const deploy = async () =>
              deployOf((await workspace.requireFor(Projects, undefined).of(uri))?.manifest);
            return pipeline(target, build(uri, deploy));
          },
        };
      },
    }),
    provide(Nature, { level: "workspace", facts: NATURE, create: () => NATURE }),
    provide(PreviewSource, {
      level: "workspace",
      create: (workspace) => previewSource({ workspace }),
    }),
    // where agents work: how they come to write scripts
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "scripts", instructions: INSTRUCTIONS, tools: [ReadGuide.id] }),
    }),
    ...commands(),
    ...views(),
    ...dataViews(),
    ...accessViews(),
    settingsGroup({ id: "scripts", title: "Scripts", icon: "square-terminal", order: 52 }),
    setting({
      key: "seconds",
      group: "scripts",
      title: "Longest run of a script",
      type: "choice",
      choices: TIMES,
    }),
  ],
});
