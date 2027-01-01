// A chart made of a table without a line of code (statewalker-platform#932): the table's columns to
// choose from, its kind, the chart as it is chosen, and "Put into a page…", which adds the `view`
// block a page shows it by. One view per member and table: what it reads, it reads as its member.

import { Access, type Ctx, command, fail, provide, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, chart, chartData, column, field, row, text } from "@statewalker/core.sdk/a2ui";
import { isNote } from "@statewalker/system.files/addresses";
import {
  EditFile,
  FileActions,
  FindFiles,
  OpenFile,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { DrawChart, ID, KINDS, MAKE_TYPE, MakeChart } from "./api.js";
import { namedFrom, pathIn, rowsAt } from "./read.js";
import type { Row } from "./rows.js";

const TABLE = /\.(csv|tsv|json)$/i;
/** The most columns to choose from. */
const OFFERED = 60;

type Choice = { value: string; label: string };

const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

/** Files that a build made, or the platform keeps, which nobody chooses. */
const MADE = /(^|\/)(build|dist|node_modules|\.[^/]+)\/|(^|\/)package[^/]*\.json$/;

/** The files of the workspace `wanted` by their path, as a list to choose from; those of the
 * storage of `near` first, and those of a copy (a deployment) last and named so. Without `copies`,
 * those that can be written alone. */
async function filesOf(
  ctx: Ctx,
  wanted: (path: string) => boolean,
  { near = "", copies = false } = {},
): Promise<Choice[]> {
  const { projects } = await ctx.runtime.run(FindFiles, {});
  const root = /resource:\/\/[^/]+\//.exec(near)?.[0];
  const found = new Map<string, { label: string; rank: number }>();
  for (const { uri, name, paths, copy } of projects) {
    if (copy && !copies) continue;
    for (const path of paths.filter((p) => wanted(p) && !MADE.test(p))) {
      const at = `${uri.replace(/\/$/, "")}/${path.split("/").map(encodeURIComponent).join("/")}`;
      const rank = copy ? 2 : root && at.startsWith(root) ? 0 : 1;
      const label = `${name}/${path}${copy ? ` (${copy})` : ""}`;
      if (!found.has(at)) found.set(at, { label, rank });
    }
  }
  return [...found]
    .sort(([, a], [, b]) => a.rank - b.rank || a.label.localeCompare(b.label))
    .map(([value, { label }]) => ({ value, label }));
}

/** The name of the workbook in front, which a chart can't read. */
function workbookIn(front: string) {
  const [uri] = /resource:\/\/\S+\.(xlsx?|xlsm|ods)(?=#|$)/i.exec(front) ?? [];
  return uri && pathIn(uri).split("/").at(-1);
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A picker's values: a list (A2UI's ChoicePicker), or a text as an API gives one. */
const picked = (value: unknown) =>
  (Array.isArray(value) ? value : [value]).map((v) => String(v ?? "")).filter(Boolean);

/** What is chosen, as the command takes it; what is left out it chooses itself. */
function chosenIn(fields: Record<string, unknown>) {
  const [kind] = picked(fields.kind);
  const [x] = picked(fields.x);
  const [by] = picked(fields.by);
  const y = picked(fields.y);
  const title = String(fields.caption ?? "").trim();
  return {
    ...(KINDS.includes(kind as never) ? { kind: kind as (typeof KINDS)[number] } : {}),
    ...(x ? { x } : {}),
    ...(y.length ? { y: y.length === 1 ? (y[0] as string) : y } : {}),
    ...(by ? { by } : {}),
    ...(title ? { title } : {}),
  };
}

/** The block that shows the chart in a page. JSON is YAML too, so any name of a column fits. */
const blockOf = (args: object) =>
  `\`\`\`view\ncommand: ${DrawChart.id}\nargs: { ${Object.entries(args)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join(", ")} }\n\`\`\`\n`;

/** The columns that hold numbers alone. */
const numbersOf = (rows: Row[], columns: string[]) =>
  columns.filter((y) => !("problem" in chartData({ rows, y })));

export const makeChart = command(
  MakeChart,
  async (ctx, { file: given }) => {
    const user = whose(ctx);
    let file = given;
    if (!file) {
      const front = ctx.get(Workbench).active ?? "";
      const tables = await filesOf(ctx, (path) => TABLE.test(path), { near: front, copies: true });
      if (!tables.length) return fail(MakeChart, "no-table", {});
      const name = workbookIn(front);
      const help =
        name &&
        (await ctx.t(
          "ask.workbook",
          "{name} is a workbook, which a chart can't read: save its sheet as a .csv file first.",
          { name },
        ));
      const { choice, values } = await ctx.get(Workbench).ask({
        ...(user ? { answeredBy: user } : {}),
        title: await ctx.t("ask.title", "Make a chart"),
        inputs: [
          {
            name: "file",
            label: await ctx.t("ask.file", "Table"),
            type: "select",
            // the table in front, when one is
            value: (tables.find((t) => front.includes(t.value)) ?? tables[0])?.value ?? "",
            options: tables,
            ...(help && { help }),
          },
        ],
        choices: [
          { id: "ok", label: await ctx.t("ask.next", "Next"), variant: "primary" },
          { id: "cancel", label: await ctx.t("ask.cancel", "Cancel") },
        ],
      });
      file = String(values?.file ?? "");
      if (choice !== "ok" || !file) return {};
    }
    // refused now, in words, not in an empty view
    try {
      await rowsAt(ctx, file);
    } catch (e) {
      return fail(MakeChart, "refused", { reason: reasonOf(e) });
    }
    const surfaceId = await ctx.get(Views).open({
      id: `chart-${encodeURIComponent(user)}-${encodeURIComponent(file)}`,
      type: MAKE_TYPE,
      params: { file, ...(user ? { user } : {}) },
    });
    return { surfaceId };
  },
  { menu: { menu: "file", group: "new", order: 40, icon: "chart-column" } },
);

/** Draws what is chosen into the view. */
async function draw(
  ctx: Ctx,
  file: string,
  view: { data: Record<string, unknown>; fields: Record<string, unknown> },
) {
  const r = await ctx.command(DrawChart).settle({ file, ...chosenIn(view.fields) });
  view.data.chart = "value" in r ? r.value : null;
  view.data.status = "value" in r ? "" : r.error.message;
}

export const makeType = viewType({
  type: MAKE_TYPE,
  icon: "chart-column",
  fields: ["kind", "x", "y", "by", "caption"],
  data: ["title", "labels", "file", "columns", "numbers", "chart", "status"],
  // its table changed: it is drawn again
  watches: ({ params }, uri) => (params as { file?: string }).file === uri,
  async load({ data, fields, params }, ctx) {
    const file = String(params.file);
    data.title = await ctx.t("make.title", "Chart of {name}", {
      name: pathIn(file).split("/").at(-1) ?? file,
    });
    data.file = pathIn(file);
    data.labels = {
      kind: await ctx.t("make.kind", "Kind"),
      auto: await ctx.t("make.auto", "By itself"),
      bar: await ctx.t("make.bar", "Bars"),
      line: await ctx.t("make.line", "Line"),
      area: await ctx.t("make.area", "Area"),
      dot: await ctx.t("make.dot", "Dots"),
      x: await ctx.t("make.x", "Along the chart"),
      y: await ctx.t("make.y", "Numbers"),
      by: await ctx.t("make.by", "One series for each"),
      none: await ctx.t("make.none", "None"),
      caption: await ctx.t("make.heading", "Title"),
      draw: await ctx.t("make.draw", "Draw"),
      hint: await ctx.t("make.hint", "Draw shows what you have chosen in the chart."),
      put: await ctx.t("make.put", "Put into a Page…"),
    };
    data.status ??= "";
    data.columns ??= [];
    data.numbers ??= [];
    data.chart ??= null;
    // read as the member it is for, as they may read now
    const user = String(params.user ?? "");
    const rights =
      user && ctx.workspace.registry.has(Access.id) && ctx.get(Access).ofMember?.(user);
    try {
      if (rights && rights(file) === "hidden") throw new Error(`No file ${data.file}`);
      const { rows } = await rowsAt(ctx, file);
      const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].slice(0, OFFERED);
      data.columns = columns;
      data.numbers = numbersOf(rows, columns);
      // what it chooses itself is what is picked at first
      const first = chartData({ rows });
      const own = "problem" in first ? undefined : first;
      fields.kind ??= ["auto"];
      fields.x ??= own ? [own.x] : columns.slice(0, 1);
      fields.y ??= own ? [...own.columns] : (data.numbers as string[]).slice(0, 1);
      fields.by ??= ["none"];
      fields.caption ??= "";
      await draw(ctx, file, { data, fields: plainNone(fields) });
    } catch (e) {
      data.chart = null;
      data.status = reasonOf(e);
    }
  },
  components: ({ data }) => {
    const pick = (
      id: string,
      options: Choice[] | { value: string; label: unknown }[],
      many = false,
    ) => ({
      id,
      component: "ChoicePicker",
      label: bind(`/labels/${id}`),
      variant: many ? "multipleSelection" : "mutuallyExclusive",
      options,
      value: bind(`/${id}`),
    });
    const names = (all: unknown) => ((all ?? []) as string[]).map((c) => ({ value: c, label: c }));
    return [
      column("root", ["heading", "file", "drawn", "status", "choices", "titled", "acts", "hint"]),
      // beside each other, so that the chart they change stays in view
      { ...row("choices", ["kind", "x", "y", "by"]), align: "start" },
      text("heading", bind("/title"), "h4"),
      text("file", bind("/file"), "caption"),
      pick("kind", [
        { value: "auto", label: bind("/labels/auto") },
        ...KINDS.map((k) => ({ value: k, label: bind(`/labels/${k}`) })),
      ]),
      pick("x", names(data.columns)),
      pick("y", names(data.numbers), true),
      pick("by", [{ value: "none", label: bind("/labels/none") }, ...names(data.columns)]),
      field("titled", bind("/labels/caption"), bind("/caption")),
      row("acts", ["draw", "put"]),
      ...act("draw", bind("/labels/draw"), "draw", {}, "primary"),
      ...act("put", bind("/labels/put"), "put"),
      text("hint", bind("/labels/hint"), "caption"),
      text("status", bind("/status")),
      ...(data.chart ? [chart("drawn", bind("/chart"))] : [text("drawn", "")]),
    ];
  },
  actions: {
    async draw({ object, ctx }) {
      await draw(ctx, String(object.params.file), {
        data: object.data,
        fields: plainNone(object.fields),
      });
    },
    async put({ object, ctx }) {
      const file = String(object.params.file);
      const how = chosenIn(plainNone(object.fields));
      const r = await ctx.command(DrawChart).settle({ file, ...how });
      if (!("value" in r)) {
        object.data.status = r.error.message;
        return;
      }
      const pages = await filesOf(ctx, isNote, { near: file });
      if (!pages.length) {
        object.data.status = await ctx.t(
          "put.none",
          "There is no page yet: make one with New File, named with .md at its end.",
        );
        return;
      }
      const user = whose(ctx);
      const { choice, values } = await ctx.get(Workbench).ask({
        ...(user ? { answeredBy: user } : {}),
        title: await ctx.t("put.title", "Put the chart into a page"),
        inputs: [
          {
            name: "page",
            label: await ctx.t("put.page", "Page"),
            type: "select",
            value: pages[0]?.value ?? "",
            options: pages,
            help: await ctx.t(
              "put.help",
              "It is added at the end of the page, and follows the table: Refresh reads it again.",
            ),
          },
        ],
        choices: [
          { id: "ok", label: await ctx.t("put.ok", "Put"), variant: "primary" },
          { id: "cancel", label: await ctx.t("ask.cancel", "Cancel") },
        ],
      });
      const page = String(values?.page ?? "");
      if (choice !== "ok" || !page) return;
      const block = blockOf({ file: namedFrom(file, page), ...how });
      try {
        const { text: old = "" } = await ctx.command(ReadFile)({ uri: page });
        const now = old.trim() ? `${old.replace(/\s*$/, "")}\n\n${block}` : block;
        // an edit of the whole text: refused if somebody changed the page meanwhile
        if (old) await ctx.command(EditFile)({ uri: page, edits: [{ old, new: now }] });
        else await ctx.command(WriteFile)({ uri: page, text: now });
        await ctx.command(OpenFile)({ path: page });
        object.data.status = await ctx.t("put.done", "The chart is at the end of {page}", {
          page: pathIn(page),
        });
      } catch (e) {
        object.data.status = reasonOf(e);
      }
    },
  },
});

/** The fields without the pickers' words for no choice. */
const plainNone = (fields: Record<string, unknown>) => ({
  ...fields,
  kind: picked(fields.kind).filter((v) => v !== "auto"),
  by: picked(fields.by).filter((v) => v !== "none"),
});

/** "Show as a Chart…" on a table, in the menus of a file. */
export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer([uri, ...others]) {
        if (!uri || others.length || !TABLE.test(uri)) return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action.chart", "Show as a Chart…"),
            icon: "chart-column",
            group: "open",
            command: MakeChart.id,
            args: { file: uri },
          },
        ];
      },
    }),
  });
