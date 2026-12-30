// The Workers' runtime half (statewalker/statewalker-platform#381): the preview's page of a project
// that has a `wrangler.json`, what its server part asks of the project, the commands and the view.

import {
  Access,
  adapter,
  type Ctx,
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
import { ProblemSource, ProblemsChanged } from "@statewalker/fragment.build/api";
import { PreviewSource } from "@statewalker/fragment.preview/api";
import { followingMoves } from "@statewalker/fragment.scripts/keys";
import { FileMoves, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  ClearLog,
  EraseData,
  ID,
  ReadLog,
  ReadWorker,
  ShowWorker,
  WorkerChanged,
  Workers,
  type WorkersApi,
} from "./api.js";
import { chosenOf, projectsOf } from "./chosen.js";
import { ANSWERING, ASSET, CODE, type server } from "./server.js";
import { assetAt, followFiles, pageOf, problemsOf, siteOf, whyNot } from "./site.js";
import { openView, whose, workerType } from "./views.js";

/** The project a command is about: the one it names, else the one the caller works in, else the first
 * of theirs with a Worker. */
function chosen(ctx: Ctx, name?: string) {
  const access = ctx.caller ? ctx.get(Access).of({ caller: ctx.caller }) : undefined;
  return projectsOf(ctx, (uri) => access?.(uri) !== "hidden").then((all) =>
    chosenOf(ctx, all, name, ctx.get(Workbench).projectOf(whose(ctx))),
  );
}

const mayWrite = (ctx: Ctx, uri: string) => {
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
};

/** The runtimes assembled here, by workspace id: an instance's question names only that. */
const runtimes = new Map<string, Workspace>();

/** The runtime's answer to what an instance asks of a project. */
async function answer(op: string, args: unknown[]): Promise<unknown> {
  const [runtime, uri] = args as [string, string];
  const workspace = runtimes.get(runtime);
  if (!workspace) throw new Error(`Nothing answers "${op}" here`);
  if (op === ASSET) return assetAt(workspace, uri, String(args[2]), args[3] === true);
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
    adapter<WorkersApi, typeof server>(Workers, (f) => {
      const runtime = f.asRuntime();
      return {
        of: async (uri) => {
          const its = runtime.instance(await runtime.server.keyOf(uri)).server;
          return {
            objects: () => its.objects(),
            log: (after, limit) => its.log(after, limit),
            clear: () => its.clear(),
            erase: () => its.erase(),
            failing: (version) => its.failing(version),
          };
        },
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
      return {
        project: project.uri,
        ...(config && { main: config.main }),
        ...(version && { version: version.version }),
        ...(await whyNot(ctx.workspace, site)),
        missing,
        host: await ctx.get(Workers).host(),
        objects: await worker.objects(),
      };
    }),
    command(ReadLog, async (ctx, { project: name, after = 0, limit = 100 }) => {
      const its = await chosen(ctx, name);
      if (!its) return fail(ReadLog, "not-found", { project: name ?? "" });
      return { lines: await its.worker.log(after, limit) };
    }),
    command(ClearLog, async (ctx, { project: name }) => {
      const its = await chosen(ctx, name);
      if (!its) return fail(ClearLog, "not-found", { project: name ?? "" });
      mayWrite(ctx, its.project.uri);
      await its.worker.clear();
      return {};
    }),
    command(EraseData, async (ctx, { project: name, confirm = true }) => {
      if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent !== undefined)
        throw new AuthError(403, "The data of a Worker is erased by people");
      const its = await chosen(ctx, name);
      if (!its) return fail(EraseData, "not-found", { project: name ?? "" });
      const { project, worker } = its;
      mayWrite(ctx, project.uri);
      if (confirm) {
        const { choice } = await ctx.get(Workbench).ask({
          title: await ctx.t("erase.title", "Erase what the Worker of {name} keeps?", {
            name: project.name,
          }),
          message: await ctx.t(
            "erase.message",
            "The storage and the alarms of its {count} Durable Objects here are erased for good. Its deployments keep theirs.",
            { count: String((await worker.objects()).length) },
          ),
          choices: [
            { id: "erase", label: await ctx.t("erase.ok", "Erase it"), variant: "destructive" },
            { id: "cancel", label: await ctx.t("erase.cancel", "Cancel") },
          ],
        });
        if (choice !== "erase") return { erased: 0 };
      }
      return { erased: await worker.erase() };
    }),
    command(ShowWorker, async (ctx, { project }) => ({ surfaceId: await openView(ctx, project) }), {
      menu: [{ menu: "view", group: "development", order: 7, icon: "server" }],
    }),
    workerType,
  ],
});
