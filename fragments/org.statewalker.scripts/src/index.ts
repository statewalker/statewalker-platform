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
import { Builder, ProblemSource, ProjectTemplate } from "@statewalker/fragment.build/api";
import { answerLent, instanceStorage, lend } from "@statewalker/fragment.build/builder";
import { PreviewSource } from "@statewalker/fragment.preview/api";
import { FileMoves, Nature, ProjectFiles, ProjectManifests } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { accessViews } from "./access-view.js";
import {
  ACCESS_PANEL,
  BUILT_NATURE,
  DATA_PANEL,
  DEFAULT_LIMITS,
  ID,
  type Limits,
  MadeData,
  ProjectDatabases,
  Releases,
  SCRIPTS_PANEL,
  Scripts,
  type ScriptsApi,
} from "./api.js";
import { commands } from "./commands.js";
import { followCommits } from "./commits.js";
import { dataViews } from "./data-view.js";
import { projectDatabases } from "./databases.js";
import { ASKED, answerAsked, following } from "./following.js";
import { SKILL } from "./guide.js";
import { scriptsHelp } from "./help.js";
import { madeData } from "./made-data.js";
import { followMoves } from "./moves.js";
import { notMade, previewSource } from "./page.js";
import { pipeline } from "./pipeline.js";
import { releases } from "./releases.js";
import { scriptTypes } from "./script-types.js";
import { Building, type BuildingApi, dataKey, deployOf } from "./scripts.js";
import type { server } from "./server.js";
import { TEMPLATES } from "./templates.js";
import { counting, views } from "./views.js";

/** Its builder and its nature, as data on their providers: a catalog reads them with no link and
 * nothing created. */
const BUILDER = { id: ID, title: "Scripts", version: "1" };
const NATURE = { id: ID, title: "Scripts", fragments: ["org.statewalker.build", ID] };
const BUILT = { id: BUILT_NATURE, title: "Scripts of a release", fragments: [ID] };

/** The settings: one for each limit. */
const LIMITS: { key: keyof Limits; title: string; choices: Record<string, string> }[] = [
  {
    key: "seconds",
    title: "Longest run of a script",
    choices: { 10: "10 s", 60: "1 min", 300: "5 min" },
  },
  {
    key: "minutes",
    title: "Least time between two scheduled runs of a script",
    choices: { 1: "1 min", 5: "5 min", 15: "15 min", 60: "1 h" },
  },
  {
    key: "lines",
    title: "Longest log of a run",
    choices: { 200: "200 lines", 1000: "1000 lines", 5000: "5000 lines" },
  },
  {
    key: "days",
    title: "Runs are kept for",
    choices: { 3: "3 days", 10: "10 days", 30: "30 days" },
  },
];
const SETTINGS = Object.fromEntries(
  Object.entries(DEFAULT_LIMITS).map(([key, value]) => [key, String(value)]),
);

export default defineFragment({
  id: ID,
  title: "Scripts",
  // (where builds are, its builder is one of them; a release needs none)
  requires: [L10n, Nature, ProjectFiles, ProjectManifests, Projects, Views, Workbench],
  bindings: { loader: true },
  client: { source: "../client/client.tsx", components: [SCRIPTS_PANEL, DATA_PANEL, ACCESS_PANEL] },
  // the project's files, while its server part bundles them; its schedules, when one is
  // due; its page, when someone asks for it; what a run asks of the platform
  answer: (op, args) => (ASKED.includes(op) ? answerAsked(op, args) : answerLent(op, args)),
  settings: SETTINGS,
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
    scriptTypes(),
    adapter<ScriptsApi, typeof server>(Scripts, (f) => ({
      of: async (uri) => f.instance(await f.server.keyOf(uri)).server,
      data: async (uri) => f.instance(dataKey(await f.server.keyOf(uri))).server,
      erase: async (uri) => f.server.eraseOf(dataKey(await f.server.keyOf(uri))),
      copy: (from, to) => f.server.copyOf(from, to),
    })),
    // a build is the runtime's own work
    adapter<BuildingApi, typeof server>(Building, (f) => {
      const runtime = f.asRuntime();
      const key = (uri: string) => runtime.server.keyOf(uri);
      const of = async (uri: string) => runtime.instance(await key(uri)).server;
      return {
        storage: instanceStorage(runtime),
        key,
        moved: (folders, projects) => runtime.server.moved(folders, projects),
        build: (uri, deploy) => async (files, scripts) => {
          const server = await of(uri);
          const how = await deploy();
          return lend(files, (token) => server.build(uri, token, scripts, how));
        },
        notMade: async (uri) => (await of(uri)).notMade(),
        touched: async (uri, paths) => (await of(uri)).touched(paths),
        versions: async (uri) => (await of(uri)).versions(),
        follow: async (uri, now) => (await of(uri)).follow(uri, now),
        told: async (uri, file) => (await of(uri)).told(file),
        wait: async (uri, run) => (await of(uri)).wait(run),
        state: async (uri) => (await of(uri)).state(),
        resume: async (uri) => (await of(uri)).resumeNow(),
        toldWaiting: async (uri) => (await of(uri)).toldWaiting(),
        take: async (uri) => (await (await of(uri)).take()) ?? undefined,
        install: async (uri, bundle, now, by) =>
          (await of(uri)).install(uri, bundle ?? null, now, by),
        portable: async (uri) => (await (await of(uri)).portable()) ?? undefined,
        tables: async (uri) => runtime.instance(dataKey(await key(uri))).server.tablesOf(),
        blobs: async (uri) =>
          (await runtime.instance(dataKey(await key(uri))).server.blobs("")).map((b) => b.key),
        blob: async (uri, blob) => runtime.instance(dataKey(await key(uri))).server.getBlob(blob),
        answer: async (uri, request, by) => {
          const its = await of(uri);
          return by.makes ? its.load(by, request.headers) : its.answer(request, by);
        },
        kept: async (uri) => {
          const [its, data] = [await of(uri), runtime.instance(dataKey(await key(uri))).server];
          const { version, schedules } = await its.state();
          return {
            ...(version && { version }),
            tables: (await data.tables()).length,
            blobs: (await data.blobs("")).length,
            variables: (await its.variables()).length,
            sources: Object.keys(await its.sources()).length,
            schedules: schedules.filter((s) => s.on).length,
          };
        },
        secrets: async (uri) => {
          const its = await of(uri);
          const variables = (await its.variables()).filter((v) => v.secret).map((v) => v.name);
          const sources = Object.entries(await its.sources());
          return [
            ...variables,
            ...sources.flatMap(([name, to]) => ("key" in to && to.key ? [name] : [])),
          ];
        },
        erase: (uri) => runtime.server.eraseAll(uri),
        committed: async (uri, version, commit) => (await of(uri)).committed(version, commit),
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
    provide(FileMoves, { level: "workspace", create: () => followMoves }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => scriptsHelp }) }),
    provide(Nature, { level: "workspace", facts: NATURE, create: () => NATURE }),
    provide(Nature, { level: "workspace", facts: BUILT, create: () => BUILT }),
    ...TEMPLATES.map((template) =>
      provide(ProjectTemplate, { level: "workspace", create: () => template }),
    ),
    provide(MadeData, { level: "workspace", create: madeData }),
    provide(ProjectDatabases, { level: "workspace", create: projectDatabases }),
    provide(Releases, { level: "workspace", create: releases }),
    provide(ProblemSource, {
      level: "workspace",
      create: (workspace) => ({ problems: (uri) => notMade(workspace, uri) }),
    }),
    provide(PreviewSource, {
      level: "workspace",
      create: (workspace) => previewSource({ workspace }),
    }),
    // where agents work: how they come to write scripts
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "scripts", skills: [SKILL] }),
    }),
    ...commands(),
    ...views(),
    ...dataViews(),
    ...accessViews(),
    settingsGroup({ id: "scripts", title: "Scripts", icon: "square-terminal", order: 52 }),
    ...LIMITS.map(({ key, title, choices }) =>
      setting({
        key,
        group: "scripts",
        title,
        type: "choice",
        choices: Object.entries(choices).map(([value, label]) => ({ value, label })),
      }),
    ),
  ],
});
