// The charts fragment's public contract: one command, whose answer is what the page's `Chart` draws.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.charts";
const { command, key } = declare(ID);
/** The view where a chart is made of a table, one per member and file. */
export const MAKE_TYPE = key("make");
export const KINDS = ["bar", "line", "area", "dot"] as const;

/** The most rows a chart is made of. */
export const MAX_ROWS = 5000;
/** The most columns of a table it is made from. */
export const MAX_COLUMNS = 200;
/** The largest file read for one, in bytes. */
export const MAX_BYTES = 2_000_000;
/** The most that is answered, as JSON: the host draws no answer over 256 KiB. */
export const MAX_DRAWN = 250_000;

const Row = s.json<Record<string, unknown>>({ type: "object" });
const Kind = s.enum(KINDS);
const Columns = s.union([s.string(), s.array(s.string())]);
const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));

/** A chart of a file's rows, or of rows given: they are read as the caller, and answered as they are
 * drawn (`ChartSpec`). Where the answer is shown, it is the chart. */
export const DrawChart = command("chart", {
  title: "Chart",
  description:
    "Draws a CSV, TSV or JSON file, or the rows given, as bars, lines, areas or dots, with their table.",
  categories: ["Files"],
  tags: ["charts.show"],
  keywords: ["graph", "plot", "diagram", "bar", "line", "csv", "visualize"],
  access: "read",
  embed: "at-once",
  // the page a text is in: `file` is read from there
  embedIn: "page",
  input: s.strict({
    file: optional(
      s.string(),
      "A .csv, .tsv or .json file (an array of objects): its resource URI, or its address from the page (data/costs.csv)",
    ),
    rows: optional(s.array(Row), "The rows themselves, each an object, when there is no file"),
    kind: optional(Kind, "bar, line, area or dot; bars for names, a line for dates, when absent"),
    x: optional(s.string(), "The column along the chart; the first one when absent"),
    y: optional(
      Columns,
      "The column of numbers, or a list of them, each a series; the first one when absent",
    ),
    by: optional(s.string(), "The column whose values are the series, at most 8"),
    stack: optional(s.boolean(), "true: the bars of the series on each other"),
    title: optional(s.string(), "Written over the chart"),
    page: optional(s.string(), "The file the call is written in: a page gives its own"),
  }),
  output: s.object({
    rows: s.array(Row),
    kind: s.optional(Kind),
    x: s.optional(s.string()),
    y: s.optional(Columns),
    by: s.optional(s.string()),
    stack: s.optional(s.boolean()),
    title: s.optional(s.string()),
    source: s.optional(
      s.object(
        { uri: s.string(), at: s.optional(s.number()) },
        { description: "The file it was read from, and when that was last changed (ms)" },
      ),
    ),
  }),
  errors: {
    // what reading the file is refused with (system.files' `storage` errors), said as it says it
    "bad-uri": s.object(
      { uri: s.string() },
      { description: "Not a resource URI of this workspace: {uri}" },
    ),
    "storage-unavailable": s.object(
      { storage: s.string() },
      { description: "This storage is kept by a browser ({storage}): open the app there" },
    ),
    "nothing-given": s.object({}, { description: "Name a `file`, or give `rows`" }),
    "bad-address": s.object({ file: s.string() }, { description: "No file of a project: {file}" }),
    "not-found": s.object(
      { file: s.string(), folder: s.string() },
      { description: "There is no file {file} in the folder {folder}" },
    ),
    "found-elsewhere": s.object(
      { file: s.string(), folder: s.string(), meant: s.string() },
      { description: "There is no file {file} in the folder {folder}. Did you mean {meant}?" },
    ),
    "not-rows": s.object(
      { file: s.string() },
      { description: "No rows in {file}: a chart reads .csv, .tsv and .json (a list of objects)" },
    ),
    "too-large": s.object(
      { rows: s.integer(), columns: s.integer(), bytes: s.integer(), drawn: s.integer() },
      {
        description:
          "Too much for a chart: at most {rows} rows, {columns} columns, {bytes} bytes of a file, and {drawn} characters in the columns drawn",
      },
    ),
    "no-column": s.object(
      { column: s.string(), columns: s.string() },
      { description: "There is no column {column}. The columns: {columns}" },
    ),
    "no-numbers": s.object(
      { column: s.string() },
      { description: "A chart needs a column of numbers, with nothing else in it: {column}" },
    ),
    "too-many-series": s.object(
      { most: s.integer() },
      { description: "More series than can be told apart: at most {most}" },
    ),
  },
});

/** Opens the view where a chart is made of a table: its kind and its columns chosen, seen at once,
 * then put into a page. Without a file, asks for one of the workspace's tables. */
export const MakeChart = command("make", {
  title: "Chart from a Table…",
  description:
    "Makes a chart of a CSV, TSV or JSON file by choosing its columns, to put into a page.",
  categories: ["Files"],
  tags: ["charts.show"],
  keywords: ["graph", "plot", "diagram", "insert chart", "show as chart", "csv", "visualize"],
  access: "read",
  input: s.strict({
    file: optional(s.string(), "The table's resource URI; asked for when absent"),
  }),
  output: s.object({ surfaceId: s.optional(s.string()) }),
  errors: {
    "no-table": s.object(
      {},
      { description: "No table here yet: a chart is made of a .csv, .tsv or .json file" },
    ),
    refused: s.object({ reason: s.string() }, { description: "{reason}" }),
  },
});
