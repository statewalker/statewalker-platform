// A chart among a view's components (the page's `Chart`): its rows, which columns it draws, and what
// that comes to: the type of each column, the numbers of each series along `x`. A command checks its
// rows with it before it answers; the page draws with it.

import { ui } from "@statewalker/webrun-views";
import type { Bound, Component } from "./a2ui-types.js";

/** How a chart draws its rows: "bar" compares, "line" and "area" follow what goes on (areas stand on
 * each other), "dot" sets one number against another. */
export type ChartKind = "bar" | "line" | "area" | "dot";

/** Rows, and which of their columns a chart draws (the page's `Chart`). A number may be a text
 * ("40", "1,5"), a date is ISO's ("2027-03", "2027-03-14"). Rows with the same `x` are added up,
 * except as dots. */
export interface ChartSpec {
  rows: readonly Readonly<Record<string, unknown>>[];
  /** Without it: bars for names, a line for dates and numbers. */
  kind?: ChartKind;
  /** The column along the chart; the first one, else. */
  x?: string;
  /** The column of numbers, or several, each a series; the first one beside `x`, else. */
  y?: string | readonly string[];
  /** The column whose values are the series ("room": one for each room). */
  by?: string;
  /** The bars of the series on each other, not side by side. */
  stack?: boolean;
  title?: string;
}

/** A chart of `spec`, a value of the view's data (`bind("/chart")`), with a table of the same rows
 * beside it; what holds no number is that table. */
export const chart = (id: string, spec: Bound<ChartSpec>): Component =>
  ui.component(id, "Chart", { spec });

type Row = Readonly<Record<string, unknown>>;
export type Along = "number" | "date" | "text";

export interface ChartData {
  kind: ChartKind;
  stack: boolean;
  /** What `xs` are: numbers, dates (ms since the epoch, UTC) or names. */
  type: Along;
  /** The names of the columns; `y` is "" where the series are columns. */
  x: string;
  y: string;
  /** The columns of numbers. */
  columns: string[];
  series: string[];
  xs: (number | string)[];
  /** The number of each series (first index) at each of `xs`; as dots, every row has its own. */
  values: (number | undefined)[][];
}

/** The most series told apart by their colour. */
export const MAX_SERIES = 8;

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
/** Beyond this a number is none (1e999 is infinite), and under its inverse it is 0: the sums and the
 * axes of what is left are finite. */
const LARGEST = 1e100;
const COMMA = /^[-+]?\d+,\d+$/;
const DATE = /^\d{4}-\d\d(?:-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[-+]\d\d:?\d\d)?)?)?$/;

const isEmpty = (v: unknown) => v === undefined || v === null || v === "";
const textOf = (v: unknown): string =>
  isEmpty(v) ? "" : typeof v === "object" ? JSON.stringify(v) : String(v).trim();

/** The values of a column as numbers, as a chart reads them; undefined when one of them is none. */
export function chartNumbers(
  rows: readonly Row[],
  column: string,
): (number | undefined)[] | undefined {
  const texts = rows.map((row) => textOf(row[column]));
  const given = texts.filter(Boolean);
  if (!given.length) return;
  // "1,5" is a number where commas can't be what parts the thousands ("1,234")
  const commas = given.filter((t) => COMMA.test(t));
  const decimal = commas.some((t) => !/,\d{3}$/.test(t)) && given.every((t) => !t.includes("."));
  const read = (t: string) => (decimal ? t.replace(",", ".") : t);
  if (!given.every((t) => NUMBER.test(read(t)))) return;
  const numbers = texts.map((t) => (t ? Number(read(t)) : undefined));
  if (numbers.some((n) => n !== undefined && Math.abs(n) > LARGEST)) return;
  return numbers.map((n) => (n !== undefined && Math.abs(n) < 1 / LARGEST ? 0 : n));
}

/** The values of a column as dates (ms); undefined when one of them is none. */
function datesOf(rows: readonly Row[], column: string): (number | undefined)[] | undefined {
  const texts = rows.map((row) => textOf(row[column]));
  if (!texts.some(Boolean) || !texts.every((t) => !t || DATE.test(t))) return;
  const dates = texts.map((t) => {
    if (!t) return undefined;
    const iso = t.replace(" ", "T");
    // a time without a zone is told as it is written
    return Date.parse(/T/.test(iso) && !/(?:Z|[-+]\d\d:?\d\d)$/.test(iso) ? `${iso}Z` : iso);
  });
  return dates.some(Number.isNaN) ? undefined : dates;
}

/** Why rows can't be drawn: a column that none of them has, no numbers in one, more series than can
 * be told apart (`MAX_SERIES`). */
export interface ChartProblem {
  problem: "no-rows" | "no-column" | "no-numbers" | "too-many-series";
  column?: string;
}

/** What a chart draws of its rows, or why it can't. */
export function chartData(spec: ChartSpec): ChartData | ChartProblem {
  const { rows } = spec;
  if (!Array.isArray(rows) || !rows.length) return { problem: "no-rows" };
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const given = typeof spec.y === "string" ? [spec.y] : (spec.y ?? []);
  const asked = [spec.x, spec.by, ...given];
  const missing = asked.find((c) => c !== undefined && !columns.includes(c));
  if (missing !== undefined) return { problem: "no-column", column: missing };
  const x = spec.x ?? columns.find((c) => c !== spec.by && !asked.includes(c));
  if (x === undefined) return { problem: "no-numbers" };
  const free = columns.filter((c) => c !== x && c !== spec.by);
  const first = spec.y === undefined ? free.find((c) => chartNumbers(rows, c)) : undefined;
  const measures = spec.y === undefined ? (first === undefined ? [] : [first]) : [...given];
  const numbers = measures.map((c) => chartNumbers(rows, c));
  const none = numbers.findIndex((n) => !n);
  if (!measures.length || none >= 0)
    return { problem: "no-numbers", ...(none >= 0 ? { column: measures[none] } : {}) };

  const dates = datesOf(rows, x);
  const along = dates ?? chartNumbers(rows, x);
  const type: Along = dates ? "date" : along ? "number" : "text";
  const kind = spec.kind ?? (type === "text" ? "bar" : "line");

  const names = new Map<string, number>();
  const points: { at: number | string; series: number; value: number }[] = [];
  rows.forEach((row, i) => {
    const at = along ? along[i] : textOf(row[x]);
    if (at === undefined || at === "") return;
    measures.forEach((measure, m) => {
      const value = numbers[m]?.[i];
      if (value === undefined) return;
      const of = spec.by === undefined ? "" : textOf(row[spec.by]) || "–";
      const name = [of, measures.length > 1 || !spec.by ? measure : ""].filter(Boolean).join(" · ");
      if (!names.has(name)) names.set(name, names.size);
      points.push({ at, series: names.get(name) as number, value });
    });
  });
  if (!points.length) return { problem: "no-numbers" };
  if (names.size > MAX_SERIES)
    return { problem: "too-many-series", ...(spec.by ? { column: spec.by } : {}) };

  const series = [...names.keys()];
  const head = {
    kind,
    stack: kind === "area" || (kind === "bar" && !!spec.stack),
    type,
    x,
    y: measures.length === 1 ? (measures[0] as string) : "",
    columns: measures,
    series,
  };
  if (kind === "dot")
    return {
      ...head,
      xs: points.map((p) => p.at),
      values: series.map((_, s) => points.map((p) => (p.series === s ? p.value : undefined))),
    };
  const xs = [...new Set(points.map((p) => p.at))];
  if (type !== "text") xs.sort((a, b) => Number(a) - Number(b));
  const place = new Map(xs.map((at, i) => [at, i]));
  const values = series.map(() => xs.map((): number | undefined => undefined));
  for (const { at, series: s, value } of points) {
    const line = values[s] as (number | undefined)[];
    const i = place.get(at) as number;
    line[i] = (line[i] ?? 0) + value;
  }
  return { ...head, xs, values };
}
