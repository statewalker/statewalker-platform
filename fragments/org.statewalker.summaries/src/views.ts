// The Summaries view, one per owner (`params.user`): each project with the files it has, what
// making their summaries reads at most, and the switch. An owner sees the cost before they turn
// it on.

import { type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, list, row, text } from "@statewalker/core.sdk/a2ui";
import {
  type ProjectSummaries,
  Status,
  SUMMARIES_TYPE,
  SummariesChanged,
  TurnOff,
  TurnOn,
  Update,
} from "./api.js";

/** Whether `user` is an owner now: the view is loaded as the runtime. */
function owns(ctx: Ctx, user: string): boolean {
  if (!user) return true; // the runtime's own view
  try {
    return ctx.runtime.member(user).level === "admin";
  } catch {
    return false;
  }
}

const number = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, "\u202f");

async function lineOf(ctx: Ctx, p: ProjectSummaries) {
  const cost = { tokens: number(p.tokens) };
  const parts = [
    await ctx.t("view.files", "Files with text: {count}", { count: p.files }),
    p.on
      ? p.waiting
        ? await ctx.t("view.waiting", "not summed up yet: {count}", { count: p.waiting })
        : await ctx.t("view.done", "all summed up")
      : "",
    p.waiting ? await ctx.t("view.cost", "the model reads up to {tokens} tokens", cost) : "",
    p.failed ? await ctx.t("view.failed", "without an answer: {count}", { count: p.failed }) : "",
    p.extensions?.length
      ? await ctx.t("view.only", "only {names}", { names: p.extensions.join(", ") })
      : "",
    p.exclude?.length
      ? await ctx.t("view.without", "without {names}", { names: p.exclude.join(", ") })
      : "",
  ];
  return { project: p.project, name: p.name, detail: parts.filter(Boolean).join(" · ") };
}

export const summariesType = viewType({
  type: SUMMARIES_TYPE,
  title: "Summaries",
  icon: "align-left",
  on: [SummariesChanged],
  data: ["labels", "intro", "on", "off", "standing", "again", "status"],
  async load({ data, params }, ctx) {
    const may = owns(ctx, String(params?.user ?? ""));
    data.labels = {
      on: await ctx.t("view.turnOn", "Turn on"),
      off: await ctx.t("view.turnOff", "Turn off"),
      again: await ctx.t("view.goOn", "Go on"),
      refresh: await ctx.t("view.refresh", "Refresh"),
    };
    data.intro = may
      ? await ctx.t(
          "view.intro",
          "The model reads each file once and writes what it is about; agents and the search find documents by it. It works again when a file changes, and stops at your monthly limit of tokens. Turning it off drops the summaries.",
        )
      : await ctx.t("view.refused", "Only an owner can see this.");
    const now = may ? await ctx.command(Status)({}) : undefined;
    const lines = await Promise.all(
      (now?.projects ?? []).map(async (p) => ({ on: p.on, line: await lineOf(ctx, p) })),
    );
    data.on = lines.flatMap(({ on, line }) => (on ? [line] : []));
    data.off = lines.flatMap(({ on, line }) => (on ? [] : [line]));
    const missing = now?.projects.some((p) => p.on && (p.waiting || p.failed)) ?? false;
    data.standing = !now
      ? ""
      : now.working
        ? await ctx.t("view.working", "Working now.")
        : now.stopped && missing
          ? await ctx.t("view.stopped", "It stopped: {why}", { why: now.stopped })
          : now.model
            ? ""
            : await ctx.t("view.noModel", "No model is chosen: choose one in the settings.");
    data.again = now && !now.working && now.model && missing ? [{}] : [];
    data.status ??= "";
  },
  components: () => [
    column("root", ["title", "intro", "standing", "again", "on", "off", "status", "doRefresh"]),
    text("title", bind("/title"), "h4"),
    text("intro", bind("/intro"), "caption"),
    text("standing", bind("/standing")),
    list("again", "againRow", "/again"),
    row("againRow", ["doAgain"]),
    ...act("doAgain", bind("/labels/again"), "again"),
    ...(["on", "off"] as const).flatMap((id) => [
      list(id, `${id}Row`, `/${id}`),
      row(`${id}Row`, [`${id}Text`, `${id}Do`], { justify: "spaceBetween" }),
      column(`${id}Text`, [`${id}Name`, `${id}Detail`]),
      text(`${id}Name`, bind("name")),
      text(`${id}Detail`, bind("detail"), "caption"),
      ...act(`${id}Do`, bind(`/labels/${id === "on" ? "off" : "on"}`), "turn", {
        project: bind("project"),
        on: id === "off",
      }),
    ]),
    text("status", bind("/status"), "caption"),
    ...act("doRefresh", bind("/labels/refresh"), "refresh"),
  ],
  actions: {
    async turn({ object, input, ctx }) {
      const project = String(input.project);
      const r = input.on
        ? await ctx.command(TurnOn).settle({ project })
        : await ctx.command(TurnOff).settle({ project });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    async again({ object, ctx }) {
      const r = await ctx.command(Update).settle({});
      object.data.status = "value" in r ? "" : r.error.message;
    },
    /** The view is loaded again after each action. */
    async refresh({ object }) {
      object.data.status = "";
    },
  },
});
