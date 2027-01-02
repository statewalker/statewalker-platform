// The Deployments view, one per member (`params.user`): the deployments they see, the release in use
// of each and those to go back to. A member who only reads has the pages, and no other button.

import { Access, type Ctx, changeWhen, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, type Component, column, list, text } from "@statewalker/core.sdk/a2ui";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { Scripts, ScriptsChanged, ShowScripts } from "@statewalker/fragment.scripts/api";
import { SetVariable, ShowWorker, WorkerChanged } from "@statewalker/fragment.workers/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  DEPLOYMENTS_TYPE,
  Deploy,
  type Deployment,
  DeploymentsChanged,
  deploymentsView,
  ExportDeployment,
  OpenDeployment,
  type Release,
  RemoveDeployment,
  SetVisitors,
  UseRelease,
} from "./api.js";
import {
  addressesOf,
  list as deployments,
  hasWorker,
  linkOf,
  whose,
  workersOf,
} from "./deployments.js";

/** The earlier releases shown of each. */
const SHOWN = 5;

export function openView(ctx: Ctx): Promise<string> {
  const user = whose(ctx);
  return ctx
    .get(Views)
    .open({ id: deploymentsView(user), type: DEPLOYMENTS_TYPE, params: user ? { user } : {} });
}

/** What the view's member may do at a deployment now; undefined once they are no longer one. */
function rightsOf(ctx: Ctx, user: string) {
  if (!user) return { may: () => "admin", level: "admin" };
  try {
    const { level } = ctx.runtime.member(user);
    const of = ctx.get(Access).ofMember?.(user);
    return { may: (uri: string) => of?.(uri) ?? level, level };
  } catch {
    return undefined;
  }
}

/** To whom it is open, and where (`link`: to open and to copy, by whoever it opens for): the link
 * itself is an administrator's alone. */
async function whoOf(
  ctx: Ctx,
  uri: string,
  { url, visitors }: NonNullable<Deployment["address"]>,
  admin: boolean,
): Promise<{ address: string; link?: string }> {
  if (visitors === "everyone")
    return { address: await ctx.t("view.everyone", "Open to everyone"), link: url };
  if (visitors === "nobody")
    return { address: await ctx.t("view.nobody", "Closed to visitors: {url}", { url }) };
  const link = admin ? await linkOf(ctx.workspace, ctx.workspace.resource(uri).mount) : undefined;
  const address = await ctx.t("view.link", "Open to who has the link");
  return link ? { address, link } : { address: `${address}: ${url}` };
}

/** That the scripts of a deployment do not run on this server; "" when they do, or it has none. */
export async function scriptsOff(ctx: Ctx, uri: string): Promise<string> {
  const { registry } = ctx.workspace;
  if (!registry.has(Scripts.id)) return "";
  const { host, files } = await (
    await ctx.workspace.requireFor(Scripts, undefined).of(uri)
  ).state();
  if (host === "on" || !files.length) return "";
  return ctx.t(
    "scripts.off",
    "Its scripts do not run on this server: pages that ask them get no answer.",
  );
}

const when = (at: number) => `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;

const row = (id: string): Component => ({
  id,
  component: "Row",
  align: "center",
  children: { path: "buttons", componentId: "go" },
});

export const deploymentsType = viewType({
  type: DEPLOYMENTS_TYPE,
  title: "Deployments",
  icon: "rocket",
  place: { zone: "side" },
  on: [
    DeploymentsChanged,
    ScriptsChanged,
    // a variable was set there
    changeWhen(WorkerChanged, ({ project }) => project.startsWith("resource://deployed/")),
  ],
  data: ["deployments", "none", "who", "status"],
  async load({ data, params }, ctx) {
    const rights = rightsOf(ctx, String(params?.user ?? ""));
    const all = rights ? await deployments(ctx, (uri) => rights.may(uri) !== "hidden") : [];
    const { registry } = ctx.workspace;
    const [open, worker, scripts, again, exporting, remove, set, stable, visitors] =
      await Promise.all([
        ctx.t("view.open", "Open"),
        ctx.t("view.worker", "Worker"),
        ctx.t("view.scripts", "Scripts"),
        ctx.t("view.again", "Deploy again"),
        ctx.t("view.export", "Export…"),
        ctx.t("view.remove", "Remove"),
        ctx.t("view.set", "Set a variable…"),
        ctx.t("view.stable", "stable"),
        ctx.t("view.visitors", "Visitors…"),
      ]);
    const opens = addressesOf(ctx.workspace) !== undefined;
    const line = async ({ id, at, by, commit, since, stable: kept }: Release) =>
      [
        await ctx.t("view.release", "Release {id}", { id }),
        when(at),
        by,
        commit?.slice(0, 7),
        since &&
          (await ctx.t("view.since", "{commit} and changes not committed (files: {count})", {
            commit: since.commit.slice(0, 7),
            count: since.changed,
          })),
        kept && stable,
      ]
        .filter(Boolean)
        .join(" · ");
    data.deployments = await Promise.all(
      all.map(async ({ name, uri, project, release, releases, address }) => {
        const writes = ["write", "admin"].includes(String(rights?.may(uri)));
        const button = (label: string, go: string, at = "") => ({ label, go, uri, at });
        const now = releases.find((r) => r.id === release);
        const unset = writes ? ((await workersOf(ctx.workspace)?.unset(uri)) ?? []) : [];
        const others = releases.filter((r) => r !== now).slice(0, SHOWN);
        return {
          title: name,
          detail: now ? await line(now) : "",
          from: await ctx.t("view.from", "From {project}", { project }),
          buttons: [
            ...(registry.command(ShowPreview.id) ? [button(open, "open")] : []),
            ...((await hasWorker(ctx.workspace, uri)) ? [button(worker, "worker")] : []),
            ...(registry.command(ShowScripts.id) ? [button(scripts, "scripts")] : []),
            ...(unset.length ? [button(set, "set")] : []),
            ...(writes ? [button(again, "again", project)] : []),
            ...(rights?.level === "admin"
              ? [
                  ...(opens ? [button(visitors, "visitors")] : []),
                  button(exporting, "export"),
                  button(remove, "remove"),
                ]
              : []),
          ],
          address: "",
          ...(address && (await whoOf(ctx, uri, address, rights?.level === "admin"))),
          off: await scriptsOff(ctx, uri),
          unset: unset.length
            ? await ctx.t(
                "view.unset",
                "It has variables of its own. Of the project's, these are not set here: {names}",
                { names: unset.join(", ") },
              )
            : "",
          releases: await Promise.all(
            others.map(async (r) => ({
              text: await line(r),
              buttons: writes
                ? [button(await ctx.t("view.use", "Use release {id}", { id: r.id }), "use", r.id)]
                : [],
            })),
          ),
        };
      }),
    );
    data.none = all.length
      ? ""
      : await ctx.t(
          "view.none",
          "Nothing is deployed. Run, Deploy Project makes a release of the project you work in: its pages and scripts then run apart from it.",
        );
    const who = opens
      ? ctx.t(
          "view.who-visits",
          "The members of this workspace open these. Visitors… opens one to people with no account, at an address of its own. Export… writes one to run elsewhere.",
        )
      : ctx.t(
          "view.who",
          "The members of this workspace open these, and nobody else: they have no public address. Export… writes one to run elsewhere.",
        );
    data.who = all.length ? await who : "";
    data.status ??= "";
  },
  components: () => [
    column("root", ["none", "who", "deployments", "status"]),
    text("none", bind("/none"), "caption"),
    text("who", bind("/who"), "caption"),
    list("deployments", "deployment", "/deployments"),
    column("deployment", [
      "title",
      "detail",
      "from",
      "off",
      "unset",
      "address",
      "link",
      "buttons",
      "releases",
    ]),
    text("title", bind("title"), "h5"),
    text("detail", bind("detail"), "caption"),
    text("from", bind("from"), "caption"),
    text("off", bind("off"), "caption"),
    text("unset", bind("unset"), "caption"),
    text("address", bind("address"), "caption"),
    { id: "link", component: "CopyText", text: bind("link"), label: bind("title"), opens: true },
    row("buttons"),
    list("releases", "release", "releases"),
    column("release", ["release.text", "release.buttons"]),
    text("release.text", bind("text"), "caption"),
    row("release.buttons"),
    ...act("go", bind("label"), "go", { go: bind("go"), uri: bind("uri"), at: bind("at") }),
    text("status", bind("/status"), "caption"),
  ],
  actions: {
    async go({ object, input, ctx }) {
      const [go, deployment, at] = [String(input.go), String(input.uri), String(input.at)];
      const run = () => {
        switch (go) {
          case "open":
            return ctx.command(OpenDeployment).settle({ deployment });
          case "scripts":
            return ctx.command(ShowScripts).settle({ project: deployment });
          case "worker":
            return ctx.command(ShowWorker).settle({ project: deployment });
          case "set":
            return ctx.command(SetVariable).settle({ project: deployment });
          case "use":
            return ctx.command(UseRelease).settle({ deployment, release: at });
          case "export":
            return ctx.command(ExportDeployment).settle({ deployment });
          case "visitors":
            return ctx.command(SetVisitors).settle({ deployment });
          case "remove":
            return ctx.command(RemoveDeployment).settle({ deployment });
          default:
            return ctx
              .command(Deploy)
              .settle({ project: at, name: deployment.slice(deployment.lastIndexOf("/") + 1) });
        }
      };
      const r = await run();
      object.data.status = "value" in r ? "" : r.error.message;
      // what it opened comes to the front: on a phone it is behind this view
      const shown = "value" in r && r.value && "surfaceId" in r.value && r.value.surfaceId;
      if (shown) ctx.get(Workbench).focus(String(shown), { user: whose(ctx) });
    },
  },
});
