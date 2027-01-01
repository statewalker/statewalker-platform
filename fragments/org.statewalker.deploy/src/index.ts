// The deploy fragment's runtime half (statewalker/statewalker-root#1164): the kind of storage that
// shows a deployment, the commands and the view. It needs neither builders, editors nor git: where they
// are, `deploy` builds first and names the commit.

import {
  adapter,
  type Ctx,
  command,
  defineFragment,
  fail,
  isChangeEvent,
  isPublicName,
  type Mount,
  Projects,
  provide,
  Views,
  Visited,
} from "@statewalker/core.sdk";
import { notHeldToPart } from "@statewalker/core.sdk/access";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { ProjectFiles, StorageTypes } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import {
  Deploy,
  type Deployment,
  DeploymentImported,
  Deployments,
  type DeploymentsApi,
  ExportDeployment,
  ID,
  ListDeployments,
  OpenDeployment,
  RemoveDeployment,
  SetVisitors,
  ShowDeployments,
  UseRelease,
  VISITORS,
  type Visitors,
} from "./api.js";
import {
  addressesOf,
  as,
  asPerson,
  deploy,
  find,
  imported,
  infoOf,
  inTurn,
  isDeployed,
  keptOf,
  linkOf,
  list,
  mayWrite,
  nameFor,
  openTo,
  remove,
  restore,
  seenBy,
  started,
  useRelease,
  whose,
} from "./deployments.js";
import { exportTo, isTaken } from "./export.js";
import { deployHelp } from "./help.js";
import { TooLarge } from "./release.js";
import type { server } from "./server.js";
import { deploymentStorage, Instances, type InstancesApi, specOf } from "./storage.js";
import { deploymentsType, openView, scriptsOff } from "./views.js";
import { visits } from "./visits.js";

/** Asks where a deployment is exported to; undefined when the person cancels. */
async function askWhere(ctx: Ctx, mount: Mount, data: boolean) {
  const own = ctx.workspace.mounts().find((m) => !m.shows && !specOf(m));
  const { choice, values } = await ctx.get(Workbench).ask({
    title: await ctx.t("export.title", "Export {name}", { name: mount.title }),
    message: await ctx.t(
      "export.message",
      "Writes the release in use as a folder that runs without this application, with wrangler or CellB: its pages, its scripts and a README. Secrets are not in it.",
    ),
    inputs: [
      {
        name: "to",
        label: await ctx.t("export.to", "Folder"),
        value: `${own?.root ?? "resource://"}/${mount.title}-export`,
        help: await ctx.t("export.help", "One that is empty or not there yet"),
        required: true,
      },
      {
        name: "data",
        label: await ctx.t("export.data", "With what its scripts keep: tables and blobs"),
        type: "checkbox",
        value: data,
      },
    ],
    choices: [
      { id: "export", label: await ctx.t("export.ok", "Export"), variant: "primary" },
      { id: "cancel", label: await ctx.t("remove.cancel", "Cancel") },
    ],
  });
  if (choice !== "export") return undefined;
  return { to: String(values.to ?? ""), data: values.data === true };
}

/** The name nearest to `text` that an address may have; empty when there is none. */
const publicNameOf = (text: string) => {
  const name = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 63)
    .replace(/^-+|-+$/g, "");
  return isPublicName(name) ? name : "";
};

/** Asks who may open a deployment; undefined when the person cancels. `again`: what was wrong with
 * their last answer, `visitors` and the address it gave. */
async function askWho(
  ctx: Ctx,
  { uri, name, address }: Deployment,
  { address: wanted, visitors, again }: { address?: string; visitors?: Visitors; again?: string },
): Promise<{ visitors: Visitors; address?: string; newLink?: boolean } | undefined> {
  const who = {
    everyone: await ctx.t("visitors.everyone", "Everyone"),
    link: await ctx.t("visitors.link", "People with a secret link"),
    nobody: await ctx.t("visitors.nobody", "Nobody"),
  };
  const { choice, values } = await ctx.get(Workbench).ask({
    title: await ctx.t("visitors.title", "Who may open {name}?", { name }),
    message: [
      again ??
        address?.url ??
        (await ctx.t(
          "visitors.message",
          "Visitors need no account. They get its pages, the data files beside them and what its scripts answer, and nothing else of this application. Its address is its own, and stays.",
        )),
      await scriptsOff(ctx, uri),
    ]
      .filter(Boolean)
      .join("\n\n"),
    inputs: [
      {
        name: "visitors",
        label: await ctx.t("visitors.who", "Visitors"),
        type: "select",
        value: visitors ?? address?.visitors ?? "link",
        options: VISITORS.map((value) => ({ value, label: who[value] })),
      },
      ...(address
        ? [
            {
              name: "newLink",
              label: await ctx.t("visitors.new", "Make a new secret link: the old one ends"),
              type: "checkbox" as const,
              value: false,
            },
          ]
        : [
            {
              name: "address",
              label: await ctx.t("visitors.address", "Its name in the address"),
              value: wanted ?? "",
              placeholder: name,
              help: await ctx.t("visitors.help", "Small letters, digits and -. By default {name}", {
                name,
              }),
            },
          ]),
    ],
    choices: [
      { id: "ok", label: await ctx.t("visitors.ok", "Save"), variant: "primary" },
      { id: "cancel", label: await ctx.t("remove.cancel", "Cancel") },
    ],
  });
  if (choice !== "ok") return undefined;
  const at = String(values.address ?? "").trim();
  return {
    visitors: VISITORS.find((v) => v === values.visitors) ?? "nobody",
    ...(at && { address: at }),
    ...(values.newLink === true && { newLink: true }),
  };
}

/** The folder at `uri`; undefined where none can be. */
function placeOf(ctx: Ctx, uri: string) {
  try {
    const { mount, path } = ctx.workspace.resource(uri);
    if (specOf(mount)) return undefined;
    return { files: mount.require(ProjectFiles).files, path };
  } catch {
    return undefined;
  }
}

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
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => deployHelp }) }),
    adapter<InstancesApi, typeof server>(Instances, (f) => {
      const runtime = f.asRuntime();
      return {
        of: (key) => {
          const its = runtime.instance(key).server;
          return {
            rpc: (...args) => its.rpc(...args),
            read: () => its.read(),
            open: (opened) => its.open(opened),
            visited: (...args) => its.visited(...args),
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
    provide(Visited, { level: "workspace", create: visits }),
    command(
      Deploy,
      async (ctx, { project: wanted, name, stable = false }) => {
        const all = notHeldToPart(ctx, await ctx.get(Projects).list(as(ctx))).filter(
          (p) => !isDeployed(p),
        );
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
          if (made.refused === "taken")
            return fail(Deploy, "taken", { name: its, project: made.by });
          if (made.refused === "hidden")
            return fail(Deploy, "hidden", { project: project.name, deployment: made.uri });
          if (made.refused === "not-built")
            return fail(Deploy, made.refused, { project: project.name, builders: made.builders });
          return fail(Deploy, made.refused, {});
        } catch (e) {
          if (e instanceof TooLarge) return fail(Deploy, "too-large", {});
          throw e;
        }
      },
      { menu: [{ menu: "run", group: "build", order: 6, icon: "rocket" }] },
    ),
    command(ListDeployments, async (ctx) => ({
      deployments: await list(ctx, seenBy(ctx, ctx.caller)),
    })),
    command(UseRelease, async (ctx, { deployment, release }) => {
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
            "It stops, and this is erased for good: releases {releases}, data tables {tables}, blobs {blobs}, Durable Objects {objects}, variables and secrets {variables}, data sources {sources}, schedules that are on {schedules}, and the log of its runs. The project it was made from stays.",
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
    command(ExportDeployment, async (ctx, { deployment, to, data }) => {
      asPerson(ctx);
      const mount = find(ctx, deployment);
      if (!mount) return fail(ExportDeployment, "no-deployment", { deployment });
      const asked = to === undefined ? await askWhere(ctx, mount, data ?? false) : { to, data };
      if (!asked) return { files: 0, secrets: [], without: [] };
      const uri = asked.to.trim().replace(/\/+$/, "");
      const at = placeOf(ctx, uri);
      if (!at) return fail(ExportDeployment, "bad-folder", { to: uri });
      mayWrite(ctx, uri);
      if (await isTaken(at.files, at.path)) return fail(ExportDeployment, "not-empty", { to: uri });
      const made = await inTurn(ctx.workspace, mount.title, () =>
        exportTo(ctx, mount, at.files, at.path, asked.data ?? false),
      );
      return { uri, ...made };
    }),
    command(SetVisitors, async (ctx, { deployment, ...given }) => {
      asPerson(ctx);
      const { workspace } = ctx;
      const mount = find(ctx, deployment);
      if (!mount) return fail(SetVisitors, "no-deployment", { deployment });
      if (!addressesOf(workspace)) return fail(SetVisitors, "no-addresses", {});
      const asks = !given.visitors;
      let said: { address?: string; visitors?: Visitors; again?: string } = given;
      for (;;) {
        const wanted = given.visitors
          ? { ...given, visitors: given.visitors }
          : await askWho(ctx, await infoOf(workspace, mount), said);
        if (!wanted) break;
        const { address = "", visitors } = wanted;
        // given with the command, it was checked already
        if (address && !isPublicName(address)) {
          const again = await ctx.t(
            "visitors.bad",
            "An address can't hold “{address}”: small letters, digits and - only.",
            { address },
          );
          said = { visitors, again, address: publicNameOf(address) || address };
          continue;
        }
        const no = await inTurn(workspace, mount.title, () => openTo(ctx, mount, visitors, wanted));
        if (no?.refused === "address-taken") {
          if (!asks) return fail(SetVisitors, no.refused, { address });
          const again = await ctx.t("visitors.taken", "The address “{address}” is taken.", {
            address,
          });
          said = { visitors, again, ...(address && { address }) };
          continue;
        }
        if (no) {
          const { url = "" } = (await infoOf(workspace, mount)).address ?? {};
          return fail(SetVisitors, no.refused, { url });
        }
        break;
      }
      const { address } = await infoOf(workspace, mount);
      const link = await linkOf(workspace, mount);
      return { visitors: "nobody" as const, ...address, ...(link && { link }) };
    }),
    command(OpenDeployment, async (ctx, { deployment }) => {
      const mount = find(ctx, deployment);
      if (!mount) return fail(OpenDeployment, "no-deployment", { deployment });
      if (!ctx.workspace.registry.command(ShowPreview.id))
        return fail(OpenDeployment, "no-preview", {});
      return ctx.command(ShowPreview)({ project: mount.root });
    }),
    command(ShowDeployments, async (ctx) => ({ surfaceId: await openView(ctx) }), {
      menu: [{ menu: "view", group: "development", order: 6, icon: "rocket" }],
    }),
    adapter<DeploymentsApi>(Deployments, (f) => ({
      list: ({ caller } = {}) => list(f, seenBy(f, caller)),
    })),
    deploymentsType,
  ],
});
