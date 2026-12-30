// The usage view (statewalker/statewalker-root#1187), one per owner (`params.user`): how many tokens
// the owner's model read and wrote in a month, against the limit they set, by day, by member, by
// what asked for it and by model. It reads the record again when the model was used.

import { type Ctx, changeWhen, declare, SettingChanged, viewType } from "@statewalker/core.sdk";
import {
  act,
  bind,
  type ChartSpec,
  chart,
  column,
  list,
  row,
  text,
} from "@statewalker/core.sdk/a2ui";
import { ID, USAGE_TYPE, Usage, UsageChanged, type UsageLine } from "./api.js";
import { monthNow, tokensOf } from "./ledger.js";

/** The setting that holds the owner's monthly limit. */
const LIMIT = declare(ID).key("monthly-tokens");

/** Whether `user` may see what everyone used here now. */
function sees(ctx: Ctx, user: string): boolean {
  if (!user) return true; // the runtime's own view
  try {
    return ctx.runtime.member(user).level === "admin";
  } catch {
    return false;
  }
}

/** `month` moved by `by` months. */
export function monthOf(month: string, by: number): string {
  const [year = 0, at = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, at - 1 + by, 1)).toISOString().slice(0, 7);
}

/** A fragment's id as people read it: its last name, unless it is known better. */
const nameOf = (id: string) => {
  const name = id.slice(id.lastIndexOf(".") + 1).replaceAll("-", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** The tokens of the lines under each name, the most first. */
async function sums(ctx: Ctx, lines: UsageLine[], name: (l: UsageLine) => string) {
  const by = new Map<string, { tokens: number; requests: number }>();
  for (const line of lines) {
    const sum = by.get(name(line)) ?? { tokens: 0, requests: 0 };
    sum.tokens += tokensOf(line);
    sum.requests += line.requests;
    by.set(name(line), sum);
  }
  const most = [...by].sort(([, a], [, b]) => b.tokens - a.tokens);
  return Promise.all(
    most.map(async ([name, sum]) => ({
      name,
      detail: await ctx.t("usage.sum", "{tokens} tokens in {requests} requests", sum),
    })),
  );
}

const section = (id: string) => [
  column(`${id}Section`, [`${id}Title`, id]),
  text(`${id}Title`, bind(`/labels/${id}`), "h5"),
  list(id, `${id}Row`, `/${id}`),
  row(`${id}Row`, [`${id}Name`, `${id}Detail`]),
  text(`${id}Name`, bind("name")),
  text(`${id}Detail`, bind("detail"), "caption"),
];

export const usageType = viewType({
  type: USAGE_TYPE,
  title: "Model usage",
  icon: "chart-column",
  on: [UsageChanged, changeWhen(SettingChanged, ({ key }) => key === LIMIT)],
  data: ["labels", "month", "total", "cached", "problem", "chart", "members", "askers", "models"],
  async load({ data, params }, ctx) {
    data.labels = {
      before: await ctx.t("usage.before", "Previous month"),
      after: await ctx.t("usage.after", "Next month"),
      members: await ctx.t("usage.members", "By member"),
      askers: await ctx.t("usage.askers", "By use"),
      models: await ctx.t("usage.models", "By model"),
    };
    data.month ??= monthNow();
    const month = String(data.month);
    const may = sees(ctx, String(params?.user ?? ""));
    const used = may ? await ctx.get(Usage).month(month) : { tokens: 0, lines: [] };
    const { tokens, lines } = used;
    const limit = "limit" in used ? used.limit : undefined;
    data.problem = ("problem" in used && used.problem) || "";
    data.total = !may
      ? await ctx.t("usage.refused", "Only an owner can see this.")
      : limit
        ? await ctx.t("usage.of", "{tokens} of {limit} tokens used ({share}%)", {
            tokens,
            limit,
            share: Math.floor((tokens / limit) * 100),
          })
        : lines.length
          ? await ctx.t("usage.tokens", "{tokens} tokens used", { tokens })
          : await ctx.t("usage.none", "Nothing was asked of the model.");
    const cached = lines.reduce((sum, l) => sum + l.cached, 0);
    data.cached = cached
      ? await ctx.t("usage.cached", "{tokens} of them came from the provider's cache", {
          tokens: cached,
        })
      : "";
    const day = await ctx.t("usage.day", "Day");
    const count = await ctx.t("usage.count", "Tokens");
    // every day of the month, so that a day without requests is seen as one
    const days = new Date(Date.parse(`${monthOf(month, 1)}-01`) - 1).getUTCDate();
    const rows = Array.from({ length: days }, (_, i) => {
      const at = `${month}-${String(i + 1).padStart(2, "0")}`;
      const sum = lines.reduce((sum, l) => (l.day === at ? sum + tokensOf(l) : sum), 0);
      return { [day]: at, [count]: sum };
    });
    data.chart = { rows, kind: "bar", x: day, y: count } satisfies ChartSpec;
    const own = await ctx.t("usage.own", "The workspace itself");
    const chats = await ctx.t("usage.chats", "Chats");
    const other = await ctx.t("usage.other", "Other");
    data.members = await sums(ctx, lines, (l) => l.user || own);
    data.askers = await sums(ctx, lines, (l) =>
      l.for === ID ? chats : l.for ? nameOf(l.for) : other,
    );
    data.models = await sums(ctx, lines, (l) => l.model);
  },
  components: () => [
    column("root", [
      "title",
      "pick",
      "total",
      "cached",
      "problem",
      "chart",
      "membersSection",
      "askersSection",
      "modelsSection",
    ]),
    text("title", bind("/title"), "h4"),
    row("pick", ["before", "month", "after"]),
    ...act("before", bind("/labels/before"), "move", { by: -1 }),
    text("month", bind("/month")),
    ...act("after", bind("/labels/after"), "move", { by: 1 }),
    text("total", bind("/total")),
    text("cached", bind("/cached"), "caption"),
    text("problem", bind("/problem"), "caption"),
    chart("chart", bind("/chart")),
    ...section("members"),
    ...section("askers"),
    ...section("models"),
  ],
  actions: {
    /** The month before, or after, up to this one. */
    async move({ object, input }) {
      const next = monthOf(String(object.data.month), Number(input.by) < 0 ? -1 : 1);
      if (next <= monthNow()) object.data.month = next;
    },
  },
});
