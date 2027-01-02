// The Workers' runtime half (statewalker/statewalker-platform#381): the preview's page of a project
// that has a `wrangler.json`, what its server part asks of the project, the commands and the view.

import {
  adapter,
  command,
  defineFragment,
  fail,
  isChangeEvent,
  Projects,
  provide,
  Views,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { ProblemSource, ProblemsChanged, ProjectTemplate } from "@statewalker/fragment.build/api";
import { PreviewSource } from "@statewalker/fragment.preview/api";
import { followingMoves } from "@statewalker/fragment.scripts/keys";
import { FileMoves, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  ClearLog,
  EraseData,
  ID,
  ReadLog,
  ReadWorker,
  RestoreLog,
  ShowWorker,
  WorkerChanged,
  WorkerReleases,
  Workers,
  type WorkersApi,
} from "./api.js";
import { ANSWERING, ASSET, CODE, RINGING, SECRETS } from "./asks.js";
import { chosen, mayWrite, whose } from "./chosen.js";
import { workersHelp } from "./help.js";
import { releases } from "./releases.js";
import type { server } from "./server.js";
import {
  assetAt,
  followFiles,
  pageOf,
  problemsOf,
  siteOf,
  startsAnew,
  unsetOf,
  whyNot,
} from "./site.js";
import { secretsOf, variableCommands } from "./variables.js";
import { nameOfObject, openView, workerType } from "./views.js";
import { webApp } from "./web-app.js";

/** The Durable Objects that are named at once, when they are erased. */
const NAMED = 10;

/** The runtimes assembled here, by workspace id: an instance's question names only that. */
const runtimes = new Map<string, Workspace>();

/** Whether the project at `uri` is there with its Worker, and the instance `key` is its own. Rejects
 * where that can't be told now. */
async function rings(workspace: Workspace, uri: string, key: string): Promise<boolean> {
  const there = workspace.mounts().some(({ root }) => uri === root || uri.startsWith(`${root}/`));
  const project = there ? await workspace.requireFor(Projects, undefined).of(uri) : undefined;
  if (project?.damaged) throw new Error(`The manifest of ${uri} is damaged`);
  if (project?.uri !== uri || !(await siteOf(workspace, project, true))) return false;
  return (await workspace.requireFor(Workers, undefined).key(uri)) === key;
}

/** The runtime's answer to what an instance asks of a project. */
async function answer(op: string, args: unknown[]): Promise<unknown> {
  const [runtime, uri] = args as [string, string];
  const workspace = runtimes.get(runtime);
  if (!workspace) throw new Error(`Nothing answers "${op}" here`);
  if (op === ASSET) return assetAt(workspace, uri, String(args[2]), args[3] === true);
  if (op === RINGING) return rings(workspace, uri, String(args[2]));
  if (op === SECRETS) return secretsOf(workspace, uri, args[2] as string[]);
  const project = await workspace.requireFor(Projects, undefined).of(uri);
  const site = project?.uri === uri ? await siteOf(workspace, project) : undefined;
  if (op === CODE) return site?.version ?? null;
  if (op === ANSWERING)
    return site?.config?.main === args[2] ? (site?.version?.version ?? null) : null;
  throw new Error(`Nothing answers "${op}" here`);
}

export default defineFragment({
  id: ID,
  title: "Worker",
  requires: [L10n, ProjectFiles, Projects, Views, Workbench],
  answer,
  bindings: { loader: true },
  start: ({ workspace }, f) => {
    runtimes.set(workspace.id, workspace);
    const stops = [
      followFiles(workspace),
      // the errors of a run are problems of its files
      f.on((event) => {
        if (isChangeEvent(event) && event.change === WorkerChanged.id)
          workspace.publish(ProblemsChanged, event.payload as { project: string });
      }),
    ];
    return () => {
      for (const stop of stops) stop();
      if (runtimes.get(workspace.id) === workspace) runtimes.delete(workspace.id);
    };
  },
  contributes: [
    provide(ProjectTemplate, {
      level: "workspace",
      create: () => ({
        id: `${ID}/web-app`,
        title: "Web app with a server",
        description: "a page, a Worker and a Durable Object that keeps its data",
        order: 25,
        open: "server/worker.ts",
        files: webApp,
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => workersHelp }) }),
    adapter<WorkersApi, typeof server>(Workers, (f) => {
      const runtime = f.asRuntime();
      return {
        of: async (uri) => {
          const its = runtime.instance(await runtime.server.keyOf(uri)).server;
          return {
            objects: () => its.objects(),
            log: (after, limit) => its.log(after, limit),
            clear: () => its.clear(),
            unclear: () => its.unclear(),
            erase: () => its.erase(),
            failing: (version) => its.failing(version),
            variables: () => its.variables(),
            setVariable: (variable) => its.setVariable(variable),
            removeVariable: (name) => its.removeVariable(name),
            use: (project, version) => its.use(project, version),
            visit: (project, version, request) => its.visit(project, version, request),
          };
        },
        key: (uri) => runtime.server.keyOf(uri),
        forget: (uri) => runtime.server.forget(uri),
        host: () => runtime.server.host(),
        moved: (folders, projects) => runtime.server.moved(folders, projects),
      };
    }),
    provide(PreviewSource, {
      level: "workspace",
      create: (workspace) => ({ page: (project) => pageOf(workspace, project) }),
    }),
    provide(ProblemSource, {
      level: "workspace",
      create: (workspace) => ({ problems: (uri) => problemsOf(workspace, uri) }),
    }),
    provide(WorkerReleases, { level: "workspace", create: releases }),
    provide(FileMoves, {
      level: "workspace",
      create: () =>
        followingMoves(
          () => true,
          (ctx, folders, projects) =>
            ctx.workspace.requireFor(Workers, undefined).moved(folders, projects),
        ),
    }),
    command(ReadWorker, async (ctx, { project: name }) => {
      const its = await chosen(ctx, name);
      if (!its) return fail(ReadWorker, "not-found", { project: name ?? "" });
      const { project, site, worker } = its;
      const { config, version, missing } = site;
      const variables = await worker.variables();
      return {
        project: project.uri,
        ...(config && { main: config.main }),
        ...(version && { version: version.version }),
        ...(await whyNot(ctx.workspace, site)),
        missing,
        host: await ctx.get(Workers).host(),
        variables,
        unset: unsetOf(site, variables),
        objects: await worker.objects(),
      };
    }),
    command(ReadLog, async (ctx, { project: name, after = 0, limit = 100 }) => {
      const its = await chosen(ctx, name);
      if (!its) return fail(ReadLog, "not-found", { project: name ?? "" });
      return { lines: await its.worker.log(after, limit) };
    }),
    command(ClearLog, async (ctx, { project: name, confirm = true }) => {
      const its = await chosen(ctx, name);
      if (!its) return fail(ClearLog, "not-found", { project: name ?? "" });
      mayWrite(ctx, its.project.uri);
      if (
        confirm &&
        !(await confirmed(ctx, {
          title: await ctx.t("log.clear.title", "Clear the log of {name}?", {
            name: its.project.name,
          }),
          undo: true,
          yes: await ctx.t("log.clear.yes", "Clear Log"),
        }))
      )
        return {};
      await its.worker.clear();
      await offerUndo(
        ctx,
        await ctx.t("log.cleared", "Log cleared: {name}", { name: its.project.name }),
        RestoreLog,
        { project: its.project.uri },
      );
      return {};
    }),
    command(RestoreLog, async (ctx, { project: name }) => {
      const its = await chosen(ctx, name);
      if (!its) return fail(RestoreLog, "not-found", { project: name ?? "" });
      mayWrite(ctx, its.project.uri);
      await its.worker.unclear();
      return {};
    }),
    command(EraseData, async (ctx, { project: name, confirm = true }) => {
      if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent !== undefined)
        throw new AuthError(403, "The data of a Worker is erased by people");
      const its = await chosen(ctx, name);
      if (!its) return fail(EraseData, "not-found", { project: name ?? "" });
      const { project, worker } = its;
      mayWrite(ctx, project.uri);
      const all = (await worker.objects()).map(nameOfObject);
      const objects = [...all.slice(0, NAMED), ...(all.length > NAMED ? ["…"] : [])].join(", ");
      if (confirm) {
        const { choice } = await ctx.get(Workbench).ask({
          title: await ctx.t("erase.title", "Erase what the Worker of {name} keeps?", {
            name: project.name,
          }),
          message: await ctx.t(
            "erase.message",
            "These Durable Objects are erased for good, with what they store and their alarms: {objects}. The variables and secrets stay, and so does the data of its deployments.",
            { objects },
          ),
          choices: [
            { id: "erase", label: await ctx.t("erase.ok", "Erase it"), variant: "destructive" },
            { id: "cancel", label: await ctx.t("erase.cancel", "Cancel") },
          ],
        });
        if (choice !== "erase") return { erased: 0 };
      }
      const erased = await worker.erase();
      startsAnew(ctx.workspace, project.uri);
      const user = whose(ctx);
      if (erased)
        ctx.get(Workbench).notify(
          "info",
          await ctx.t("erase.done", "Erased in {name}: {objects}", {
            name: project.name,
            objects,
          }),
          user ? { user } : {},
        );
      return { erased };
    }),
    ...variableCommands,
    command(ShowWorker, async (ctx, { project }) => ({ surfaceId: await openView(ctx, project) }), {
      menu: [{ menu: "view", order: 7, icon: "cpu" }],
    }),
    workerType,
  ],
});
