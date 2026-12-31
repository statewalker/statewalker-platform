// The charts of a page, in a site of notebooks (notebooks.ts): the model names a table and its
// columns, code checks them against the table and writes the cell. A cell reads a copy of the table
// in the site's `data`, of the columns its charts draw alone: what a site publishes of a file is
// what it shows of it. Each copy follows its table, and goes with it.

import {
  type ChartKind,
  type ChartProblem,
  type ChartSpec,
  chartData,
  chartNumbers,
  MAX_SERIES,
} from "@statewalker/core.sdk/a2ui";
import type { Row } from "@statewalker/fragment.charts/rows";
import type { SiteState } from "./state.js";

/** The folder of the copies, in the site's. */
export const DATA = "data";
/** The most charts of a page, and names one goes along. */
export const CHARTS = 3;
const NAMES = 30;
const KINDS: readonly string[] = ["bar", "line", "area", "dot"] satisfies ChartKind[];

export interface PageChart {
  /** The key of the topic it stands under. */
  topic: string;
  /** Its table, in the project, and the name of the copy it reads. */
  path: string;
  data: string;
  kind: ChartKind;
  x: string;
  y: string;
  by?: string;
  title: string;
  /** What it goes along: names in the order of the table, years, or anything else. */
  along?: "names" | "years";
  /** The letters of the longest name; they stand beside the bars when they are long. */
  letters?: number;
}

export interface PageCharts {
  drawn: PageChart[];
  /** Those that could not be drawn, each with why. */
  dropped: { title: string; path: string; reason: string }[];
}

type Asked = Pick<PageChart, "x" | "y" | "by" | "title"> & { kind: string };

const why = ({ problem, column = "" }: ChartProblem) =>
  ({
    "no-rows": "The table has no rows.",
    "no-column": `The table has no column “${column}”.`,
    "no-numbers": `“${column}” is no column of numbers.`,
    "too-many-series": `“${column}” has more than ${MAX_SERIES} values to tell apart.`,
  })[problem];

/** What a chart of `rows` is, or why there is none. */
export function chartOf(
  { kind, x, y, by }: Omit<Asked, "title">,
  rows: readonly Row[],
): Pick<PageChart, "kind" | "x" | "y" | "by" | "along" | "letters"> | string {
  if (!KINDS.includes(kind)) return `“${kind}” is no kind of chart.`;
  if (!x || !y || x === y || by === y) return "It names no two columns.";
  const spec: ChartSpec = { rows, kind: kind as ChartKind, x, y, ...(by && { by }) };
  const read = chartData(spec);
  if ("problem" in read) return why(read);
  const places = new Set(read.xs);
  if (places.size < 2) return "There is a single value to draw.";
  if ((kind === "bar" || read.type === "text") && places.size > NAMES)
    return `“${x}” has more than ${NAMES} values to stand side by side.`;
  const years =
    read.type === "number" &&
    read.xs.every((at) => Number.isInteger(at) && Number(at) >= 1000 && Number(at) < 3000);
  return {
    kind: kind as ChartKind,
    x,
    y,
    ...(by && { by }),
    ...(read.type === "text" && {
      along: "names",
      letters: Math.max(...read.xs.map((at) => String(at).length)),
    }),
    ...(years && { along: "years" }),
  };
}

/** The first rows of a table, as the model reads them. */
export function headOf(rows: readonly Row[], most = 6): string {
  const columns = columnsOf(rows).slice(0, 40);
  const line = (values: unknown[]) => values.map((v) => cellText(v).slice(0, 60)).join("\t");
  return [line(columns), ...rows.slice(0, most).map((r) => line(columns.map((c) => r[c])))].join(
    "\n",
  );
}

const columnsOf = (rows: readonly Row[]) => [...new Set(rows.flatMap((row) => Object.keys(row)))];
const cellText = (value: unknown) =>
  value === undefined || value === null
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value).trim();

const DAY_AND_TIME = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)/;

/** A table as a page's cell reads it: commas between its values, a point in its numbers, a "T" in
 * its times; undefined when it lacks one of the columns. */
export function copyOf(rows: readonly Row[], columns: readonly string[]): string | undefined {
  const present = new Set(columnsOf(rows));
  if (!columns.every((c) => present.has(c))) return undefined;
  const numbers = columns.map((c) => chartNumbers(rows, c));
  const field = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  const lines = rows.map((row, i) =>
    columns.map((c, n) => {
      const own = numbers[n];
      return own ? String(own[i] ?? "") : cellText(row[c]).replace(DAY_AND_TIME, "$1T$2");
    }),
  );
  return `${[columns, ...lines].map((line) => line.map(field).join(",")).join("\n")}\n`;
}

/** A name or a title as the text of a cell: "${" would be code to a reader of notebooks. */
const quoted = (text: string) => JSON.stringify(text).replace(/\$(?=\{)/g, "\\u0024");

/** The columns of the copy `name` that `texts` still read; undefined: all, as far as code can tell,
 * since a person's own code reads it, and how is theirs. */
function columnsRead(
  state: SiteState,
  name: string,
  texts: readonly (readonly [page: string, text: string])[],
): Set<string> | undefined {
  const read = new Set<string>();
  for (const [page, text] of texts) {
    let left = text;
    for (const chart of state.pages[page]?.charts?.drawn ?? []) {
      const cell = cellOf(chart);
      if (chart.data !== name || !left.includes(cell)) continue;
      left = left.replace(cell, () => "");
      for (const column of [chart.x, chart.y, chart.by]) if (column) read.add(column);
    }
    // a link to a table of that very path is no code: code names a file in quotes, or in the
    // page's properties
    const front = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(left)?.[0] ?? "";
    const file = `${DATA}/${name}`;
    const quoting = new RegExp(`["'\`](?:\\.{0,2}/)*${file.replace(/\./g, "\\.")}`, "u");
    if (front.includes(file) || quoting.test(left)) return undefined;
  }
  return read;
}

/** The first colour of the charts' own palette, where one series needs no other. */
const COLOUR = "#4269d0";

/** The cell that draws `chart`: one expression, so that it takes no name from another. */
export function cellOf(chart: PageChart): string {
  const q = quoted;
  const { kind, x, y, by, along, letters = 0 } = chart;
  const names = along === "names";
  // long names stand beside their bars
  const beside = kind === "bar" && names && letters > 10;
  const paint = kind === "bar" || kind === "area" ? "fill" : "stroke";
  const channels = [
    beside ? `x: ${q(y)}, y: ${q(x)}` : `x: ${q(x)}, y: ${q(y)}`,
    `${paint}: ${q(by ?? COLOUR)}`,
    ...(names ? [`sort: { ${beside ? "y" : "x"}: null }`] : []),
    ...(kind === "line" ? ["strokeWidth: 2"] : []),
    "tip: true",
  ].join(", ");
  const added = `Plot.groupX({ y: "sum" }, { ${channels} })`;
  const mark = {
    bar: `Plot.${beside ? "barX" : "barY"}(rows, { ${channels} })`,
    line: `Plot.lineY(rows, ${added})`,
    area: `Plot.areaY(rows, ${added})`,
    dot: `Plot.dot(rows, { ${channels}, r: 4 })`,
  }[kind];
  const zero = kind === "bar" || kind === "area";
  return [
    "```js",
    `FileAttachment(${q(`${DATA}/${chart.data}`)}).csv({ typed: true }).then((table) => {`,
    `  const rows = table.filter((row) => row[${q(x)}] !== null && row[${q(y)}] !== null);`,
    "  return Plot.plot({",
    `    title: ${q(chart.title)},`,
    "    width: Math.min(width, 720),",
    ...(beside ? [`    marginLeft: ${Math.min(220, 24 + letters * 6)},`] : []),
    ...(along === "years"
      ? ['    x: { tickFormat: (year) => (Number.isInteger(year) ? String(year) : "") },']
      : []),
    `    ${beside ? "x" : "y"}: { grid: true },`,
    ...(by ? ["    color: { legend: true },"] : []),
    `    marks: [${mark}${zero ? `, Plot.rule${beside ? "X" : "Y"}([0])` : ""}],`,
    "  });",
    "})",
    "```",
  ].join("\n");
}

const lines = (cell: string) => new Set(cell.split("\n").map((line) => line.trim()));

/** The charts a page still draws beside those a person made of them, which read the same copy. */
export function notYours<C extends { data: string; block: string }>(
  charts: readonly C[],
  kept: readonly string[],
): C[] {
  const left = [...charts];
  for (const text of kept) {
    const own = lines(text);
    const [nearest] = left
      .filter((c) => text.includes(`${DATA}/${c.data}`))
      .map((c) => ({ c, same: [...lines(c.block)].filter((line) => own.has(line)).length }))
      .sort((a, b) => b.same - a.same);
    if (nearest) left.splice(left.indexOf(nearest.c), 1);
  }
  return left;
}

/** The site's folder, as the copies need it. */
export interface DataFolder {
  /** The rows of a table among the site's sources now; undefined: none that all its readers may see. */
  rows(path: string): Promise<readonly Row[] | undefined>;
  read(file: string): Promise<string | undefined>;
  save(file: string, text: string): Promise<void>;
  remove(file: string): Promise<void>;
}

const fileName = (path: string) =>
  (path.split("/").pop() ?? "")
    .normalize()
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "table";

/** The name of the copy of `path` with `columns` among others, made or brought up to date. */
export async function keepCopy(
  state: SiteState,
  folder: DataFolder,
  path: string,
  columns: readonly string[],
): Promise<string> {
  state.data ??= {};
  const known = Object.entries(state.data).find(([, d]) => d.path === path);
  const all = [...new Set([...(known?.[1].columns ?? []), ...columns])];
  const rows = (await folder.rows(path)) ?? [];
  // a column that went since is kept no more
  const present = new Set(columnsOf(rows));
  const text = copyOf(
    rows,
    all.filter((c) => present.has(c)),
  );
  let name = known?.[0];
  for (let n = 1; name === undefined; n++) {
    const next = `${fileName(path)}${n > 1 ? `-${n}` : ""}.csv`;
    if (next in state.data) continue;
    const there = await folder.read(`${DATA}/${next}`);
    // a person's own file of that name, unless it is this copy, made by a run cut there
    if (there === undefined || there === text) name = next;
  }
  state.data[name] = { path, columns: all };
  if (text !== undefined && (await folder.read(`${DATA}/${name}`)) !== text)
    await folder.save(`${DATA}/${name}`, text);
  return name;
}

/** Brings the copies up to date with their tables, and removes those no page reads and those whose
 * table went, or is hidden from a reader of the site. A column no chart draws any more goes too,
 * unless a person's own code reads the copy. `pages`: the site's, and a person's own beside them. */
export async function followTables(
  state: SiteState,
  folder: DataFolder,
  pages: readonly string[],
): Promise<void> {
  const copies = Object.entries(state.data ?? {});
  if (!copies.length) return;
  const texts = await Promise.all(
    pages.map(async (file) => [file, (await folder.read(file)) ?? ""] as const),
  );
  for (const [name, { path, columns }] of copies) {
    const reads = texts.filter(([, text]) => text.includes(`${DATA}/${name}`));
    if (reads.length && (await folder.rows(path))) {
      const read = columnsRead(state, name, reads);
      // none by name (a link to the copy alone): it stays as it is. One read again comes back
      if (read?.size && state.data) {
        const columnsNow = new Set([...columns.filter((c) => read.has(c)), ...read]);
        state.data[name] = { path, columns: [...columnsNow] };
      }
      await keepCopy(state, folder, path, []);
    } else {
      await folder.remove(`${DATA}/${name}`);
      delete state.data?.[name];
    }
  }
}
