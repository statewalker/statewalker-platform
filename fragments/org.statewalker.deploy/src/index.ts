// The deploy fragment's runtime half (statewalker/statewalker-root#1164): the kind of storage that
// shows a deployment, the commands and the view. It needs neither builders, editors nor git: where they
// are, `deploy` builds first and names the commit.

import {
  adapter,
  command,
  defineFragment,
  fail,
  isChangeEvent,
  Projects,
  Views,
} from "@statewalker/core.sdk";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { ProjectFiles, StorageTypes } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  Deploy,
  DeploymentImported,
  Deployments,
  type DeploymentsApi,
  ID,
  ListDeployments,
  OpenDeployment,
  RemoveDeployment,
  ShowDeployments,
  UseRelease,
} from "./api.js";
import {
  as,
  asPerson,
  deploy,
  find,
  imported,
  infoOf,
  inTurn,
  isDeployed,
  keptOf,
  list,
  nameFor,
  remove,
  restore,
  seenBy,
  started,
  useRelease,
  whose,
} from "./deployments.js";
import { TooLarge } from "./release.js";
import type { server } from "./server.js";
import { deploymentStorage, Instances, type InstancesApi } from "./storage.js";
import { deploymentsType, openView } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Deployments",
  requires: [L10n, ProjectFiles, Projects, StorageTypes, Views, Workbench],
  start: (scope, f) => {
    const { workspace } = scope;
    const failed = (e: unknown) =>
      console.error(`${ID}: the scripts of a deployment were not put back:`, e);
    const stops = [
      started(scope),
      f.on((event) => {
        if (isChangeEvent(event) && event.change === DeploymentImported.id)
          imported(workspace, (event.payload as { deployment: string }).deployment).catch(failed);
      }),
    ];
    void Promise.resolve()
      .then(() => restore(workspace))
      .catch(failed);
    return () => {
      for (const stop of stops) stop();
    };
  },
  contributes: [
    adapter<InstancesApi, typeof server>(Instances, (f) => {
      const runtime = f.asRuntime();
      return {
        of: (key) => {
          const its = runtime.instance(key).server;
          return {
            rpc: (...args) => its.rpc(...args),
            read: () => its.read(),
            next: () => its.next(),
            add: (...args) => its.add(...args),
            scripts: (release) => its.scripts(release),
            drop: (ids) => its.drop(ids),
            using: (release) => its.using(release),
          };
        },
        erase: (key) => runtime.server.erase(key),
      };
    }),
    deploymentStorage(),
    command(
      Deploy,
      async (ctx, { project: wanted, name, stable = false }) => {
        asPerson(ctx);
        const all = (await ctx.get(Projects).list(as(ctx))).filter((p) => !isDeployed(p));
        const at = wanted?.replace(/\/+$/, "") ?? ctx.get(Workbench).projectOf(whose(ctx));
        const project =
          all.find((p) => p.uri === at) ??
          all.find((p) => p.name === at) ??
          (wanted === undefined ? all[0] : undefined);
        if (!project) return fail(Deploy, "not-found", { project: wanted ?? "" });
        const its = name ?? nameFor(project.name);
        try {
          const made = await inTurn(ctx.workspace, its, () => deploy(ctx, project, its, stable));
          if (!("refused" in made))
            return {
              surfaceId: await openView(ctx),
              deployment: await infoOf(ctx.workspace, made),
            };
          return made.refused === "taken"
            ? fail(Deploy, "taken", { name: its, project: made.by })
            : fail(Deploy, made.refused, {});
        } catch (e) {
          if (e instanceof TooLarge) return fail(Deploy, "too-large", {});
          throw e;
        }
      },
      { menu: [{ menu: "run", group: "build", order: 6, icon: "server" }] },
    ),
    command(ListDeployments, async (ctx) => ({
      deployments: await list(ctx, seenBy(ctx, ctx.caller)),
    })),
    command(UseRelease, async (ctx, { deployment, release }) => {
      asPerson(ctx);
      const mount = find(ctx, deployment);
      if (!mount) return fail(UseRelease, "no-deployment", { deployment });
      const now = await inTurn(ctx.workspace, mount.title, () => useRelease(ctx, mount, release));
      if (!now) return fail(UseRelease, "no-release", { release });
      return infoOf(ctx.workspace, now);
    }),
    command(RemoveDeployment, async (ctx, { deployment, confirm = true }) => {
      asPerson(ctx);
      const mount = find(ctx, deployment);
      if (!mount) return fail(RemoveDeployment, "no-deployment", { deployment });
      const erased = await keptOf(ctx, mount);
      if (confirm) {
        const { choice } = await ctx.get(Workbench).ask({
          title: await ctx.t("remove.title", "Remove {name}?", { name: mount.title }),
          message: await ctx.t(
            "remove.message",
            "It stops, and this is erased for good: releases {releases}, data tables {tables}, blobs {blobs}, variables and secrets {variables}, data sources {sources}, schedules that are on {schedules}, and the log of its runs. The project it was made from stays.",
            erased,
          ),
          choices: [
            { id: "remove", label: await ctx.t("remove.ok", "Erase it"), variant: "destructive" },
            { id: "cancel", label: await ctx.t("remove.cancel", "Cancel") },
          ],
        });
        if (choice !== "remove") return { removed: false, erased };
      }
      await inTurn(ctx.workspace, mount.title, () => remove(ctx, mount));
      return { removed: true, erased };
    }),
    command(OpenDeployment, async (ctx, { deployment }) => {
      const mount = find(ctx, deployment);
      if (!mount) return fail(OpenDeployment, "no-deployment", { deployment });
      if (!ctx.workspace.registry.command(ShowPreview.id))
        return fail(OpenDeployment, "no-preview", {});
      return ctx.command(ShowPreview)({ project: mount.root });
    }),
    command(ShowDeployments, async (ctx) => ({ surfaceId: await openView(ctx) }), {
      menu: [{ menu: "view", group: "development", order: 6, icon: "server" }],
    }),
    adapter<DeploymentsApi>(Deployments, (f) => ({
      list: ({ caller } = {}) => list(f, seenBy(f, caller)),
    })),
    deploymentsType,
  ],
});
