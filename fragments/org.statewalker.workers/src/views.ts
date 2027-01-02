// The Worker view, one per member (`params.user`): whether the Worker of the project they work in
// runs, its Durable Objects and its log. A member who only reads has no button that changes it.

import { Access, type Ctx, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, type Component, column, list, text } from "@statewalker/core.sdk/a2ui";
import { PageChanged, ShowPreview } from "@statewalker/fragment.preview/api";
import { OpenResource } from "@statewalker/system.files/api";
import { ProjectChosen, Workbench } from "@statewalker/system.workbench/api";
import {
  ClearLog,
  EraseData,
  type ObjectInfo,
  RemoveVariable,
  SetVariable,
  WORKER_TYPE,
  WorkerChanged,
  workerView,
} from "./api.js";
import { chosenOf, projectsOf, whose } from "./chosen.js";
import { unsetOf, whyNot } from "./site.js";

/** The lines shown of the log. */
const SHOWN = 100;

/** A Durable Object as it is called here. */
export const nameOfObject = ({ class: its, id, name }: ObjectInfo) =>
  `${its} ${name ?? id.slice(0, 8)}`;

/** What `user` may do at a URI now; undefined once they are no member. */
function rightsOf(ctx: Ctx, user: string): ((uri: string) => string) | undefined {
  if (!user) return () => "admin";
  try {
    const { level } = ctx.runtime.member(user);
    const of = ctx.get(Access).ofMember?.(user);
    return (uri) => of?.(uri) ?? level;
  } catch {
    return undefined;
  }
}

/** What the view shows its member, of the project named, else of the one they work in. */
async function dataOf(ctx: Ctx, user: string, named?: string): Promise<Record<string, unknown>> {
  const rights = rightsOf(ctx, user);
  const all = await projectsOf(ctx, (uri) => !!rights && rights(uri) !== "hidden");
  const its = await chosenOf(ctx, all, named, ctx.get(Workbench).projectOf(user));
  const [open, clear, erase, set, secretText] = await Promise.all([
    ctx.t("view.open", "Open the preview"),
    ctx.t("view.clear", "Clear the log"),
    ctx.t("view.erase", "Erase the data…"),
    ctx.t("view.set", "Set a variable…"),
    ctx.t("view.secret", "a secret"),
  ]);
  if (!its)
    return {
      ...{ project: "", heading: "", detail: "", objects: [], variables: [], log: [], buttons: [] },
      none: await ctx.t(
        "view.none",
        "This project has no Worker. One whose wrangler.json names a module as its main runs it here: its preview shows what the Worker answers.",
      ),
    };
  const { project, site, worker } = its;
  const [not, objects, lines, variables] = await Promise.all([
    whyNot(ctx.workspace, site),
    worker.objects(),
    worker.log(0, SHOWN),
    worker.variables(),
  ]);
  const missing = site.missing.map((what) =>
    ctx.t("problem.missing", "{what} has no effect here", { what }),
  );
  const unset = unsetOf(site, variables);
  if (unset.length)
    missing.push(
      ctx.t("view.unset", "Variables and secrets of the project that are not set here: {names}", {
        names: unset.join(", "),
      }),
    );
  // named from elsewhere, as by the Deployments: a way back to the project they work in
  const at = ctx.get(Workbench).projectOf(user);
  const own = named && at !== project.uri ? all.find((p) => p.uri === at) : undefined;
  const back =
    own && (await chosenOf(ctx, all, own.uri))
      ? await ctx.t("view.back", "Show {name}", { name: own.name })
      : "";
  const button = (label: string, go: string) => ({ label, go });
  const writes = ["write", "admin"].includes(String(rights?.(project.uri)));
  const date = (at: number) => new Date(at).toISOString().slice(0, 19).replace("T", " ");
  return {
    none: "",
    project: project.uri,
    heading: site.config ? `${project.name}: ${site.config.main}` : project.name,
    detail: [not?.problem, ...(await Promise.all(missing))].filter(Boolean).join("\n"),
    buttons: [
      ...(back ? [button(back, "back")] : []),
      ...(ctx.workspace.registry.command(ShowPreview.id) ? [button(open, "open")] : []),
      ...(writes ? [button(set, "set")] : []),
      ...(writes && lines.length ? [button(clear, "clear")] : []),
      ...(writes && objects.length ? [button(erase, "erase")] : []),
    ],
    objects: await Promise.all(
      objects.map(async (object) => ({
        text: [
          nameOfObject(object),
          ...(object.alarm
            ? [await ctx.t("view.alarm", "alarm at {at} UTC", { at: date(object.alarm) })]
            : []),
        ].join(" · "),
      })),
    ),
    variables: await Promise.all(
      variables.map(async ({ name, secret, value }) => ({
        text: `${name}: ${secret ? secretText : value}`,
        buttons: writes
          ? [{ label: await ctx.t("view.remove", "Remove {name}", { name }), name }]
          : [],
      })),
    ),
    // the last first
    log: lines.reverse().map(({ at, level, object, text, path, line }) => ({
      text: [date(at).slice(11), level === "request" ? "" : level, object, text]
        .filter(Boolean)
        .join("  "),
      places: path
        ? [{ label: `${path}${line ? `:${line}` : ""}`, uri: `${project.uri}/${path}` }]
        : [],
    })),
  };
}

/** Opens (or brings back) the caller's view: on `project`, or on the one they work in from then on. */
export async function openView(ctx: Ctx, project?: string): Promise<string> {
  const user = whose(ctx);
  const views = ctx.get(Views);
  const id = workerView(user);
  const surfaceId = await views.open({ id, type: WORKER_TYPE, params: user ? { user } : {} });
  await views.update(id, {
    ...(await dataOf(ctx, user, project)),
    named: project ?? "",
    while: ctx.get(Workbench).projectOf(user) ?? "",
    status: "",
  });
  return surfaceId;
}

const row = (id: string, path: string, componentId: string): Component => ({
  id,
  component: "Row",
  align: "center",
  children: { path, componentId },
});

export const workerType = viewType({
  type: WORKER_TYPE,
  title: "Worker",
  icon: "cpu",
  place: { zone: "side" },
  on: [WorkerChanged, PageChanged, ProjectChosen],
  data: [
    ...[
      "none",
      "named",
      // the project its member worked in when one was named
      "while",
      "project",
      "heading",
      "detail",
      "buttons",
      "variables",
      "objects",
      "log",
      "status",
    ],
  ],
  async load({ data, params }, ctx) {
    const user = String(params?.user ?? "");
    // it stays on the one named until they turn to another
    if (data.named && (ctx.get(Workbench).projectOf(user) ?? "") !== data.while) data.named = "";
    const named = String(data.named ?? "") || undefined;
    Object.assign(data, await dataOf(ctx, user, named));
    data.status ??= "";
  },
  components: () => [
    column("root", [
      "none",
      "heading",
      "detail",
      "buttons",
      "status",
      "variables",
      "objects",
      "log",
    ]),
    text("none", bind("/none"), "caption"),
    text("heading", bind("/heading"), "h5"),
    text("detail", bind("/detail"), "caption"),
    row("buttons", "/buttons", "go"),
    ...act("go", bind("label"), "go", { go: bind("go") }),
    text("status", bind("/status"), "caption"),
    list("variables", "variable", "/variables"),
    {
      id: "variable",
      component: "Row",
      align: "center",
      justify: "spaceBetween",
      children: ["variable.text", "variable.buttons"],
    },
    text("variable.text", bind("text"), "caption"),
    row("variable.buttons", "buttons", "unset"),
    ...act("unset", bind("label"), "remove", { name: bind("name") }, "borderless"),
    list("objects", "object", "/objects"),
    text("object", bind("text"), "caption"),
    list("log", "line", "/log"),
    column("line", ["line.text", "line.places"]),
    text("line.text", bind("text")),
    row("line.places", "places", "place"),
    ...act("place", bind("label"), "source", { uri: bind("uri") }, "borderless"),
  ],
  actions: {
    async go({ object, input, ctx }) {
      const project = String(object.data.project ?? "");
      if (input.go === "back") {
        Object.assign(object.data, { named: "", status: "" });
        Object.assign(object.data, await dataOf(ctx, String(object.params?.user ?? "")));
        return;
      }
      const run = () => {
        switch (input.go) {
          case "open":
            return ctx.command(ShowPreview).settle({ project });
          case "set":
            return ctx.command(SetVariable).settle({ project });
          case "clear":
            return ctx.command(ClearLog).settle({ project });
          default:
            return ctx.command(EraseData).settle({ project });
        }
      };
      const r = await run();
      object.data.status = "value" in r ? "" : r.error.message;
    },
    async remove({ object, input, ctx }) {
      const project = String(object.data.project ?? "");
      const r = await ctx.command(RemoveVariable).settle({ project, name: String(input.name) });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    async source({ object, input, ctx }) {
      const r = await ctx.command(OpenResource).settle({ uri: String(input.uri) });
      object.data.status = "value" in r ? "" : r.error.message;
    },
  },
});
