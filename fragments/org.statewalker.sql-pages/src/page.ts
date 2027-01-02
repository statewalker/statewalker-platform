// A page made of queries, as SQLPage has them: they run one after the other, and each row that names
// a component begins one; the rows that name none are its content. It is the same code for the page,
// which asks its own engine, and for the `read` command, which asks the host's.

import { chartData } from "@statewalker/core.sdk/a2ui";
import {
  type Statement,
  statementsOf,
  withNames,
} from "@statewalker/fragment.sql-tables/statements";
import {
  type Block,
  type BlockOf,
  FIELDS,
  type Field,
  INPUTS,
  MAX_QUERIES,
  MAX_ROWS,
} from "./api.js";
import { actionOf } from "./links.js";
import type { Say } from "./texts.js";

export type Value = string | number | boolean | null;
export type Values = Record<string, Value>;
export interface Answer {
  columns: { name: string; type: string }[];
  rows: unknown[][];
  more: boolean;
}
/** Runs a query with values for its names. It throws a `QueryFailed` for what the page shows in the
 * query's place; anything else ends the page. */
export type Ask = (sql: string, values: Values) => Promise<Answer>;
export class QueryFailed extends Error {}
/** A query that rests on a choice that failed: the page tells why there, once. */
class RestsOnFailed extends QueryFailed {}

export interface Run {
  ask: Ask;
  say: Say;
  /** The page's URI and that of its project, in which its forms find their actions. */
  at?: { uri: string; project: string };
  /** What is chosen and entered, by name. What a choice does not offer is its first option. */
  chosen?: Readonly<Record<string, Value>>;
  /** The tables that its queries may ask, told where one asks for another. */
  tables?: readonly string[];
  /** The most rows of a table or a chart. */
  rows?: number;
  /** Told of the parts so far, each time there are more. */
  shows?(blocks: readonly Block[]): void;
}

type Row = Record<string, unknown>;
type Column = Answer["columns"][number];
/** What gives the queries below it a value, by its name. */
interface Control {
  /** Its value, which does not change any more. */
  value(): Value;
  /** The input's kind: a date, and a number that is empty, are told to DuckDB as what they are. */
  kind?: (typeof INPUTS)[number];
  failed?: boolean;
}
interface Choice extends Control {
  block: BlockOf<"choice">;
  /** What its component's row says is chosen at first. */
  first: Value | undefined;
  settled: boolean;
}

const KINDS = ["bar", "line", "area", "dot"] as const;
const SERIES = 8;
/** What a row says that is content of a component; those not named here take any row. */
const CONTENT: Record<string, string[]> = {
  title: ["contents", "title"],
  text: ["contents"],
  number: ["value"],
  link: ["link"],
  choice: ["value"],
  input: [],
  pages: [],
  form: ["name"],
};
/** The most fields of a form, and the rows on one of its `pages`. */
const MAX_FIELDS = 50;
const PAGE_ROWS = 20;
/** All that a row says of a field: one that says more is no field, as a list of people by `name`. */
const FIELD = ["name", "label", "kind", "value", "required", "placeholder", "options"];
/** Whether a query that failed may have been one of fields: it names no component, and says `name`, or
 * all columns. */
const mayBeFields = (sql: string) =>
  !/\bcomponent\b/i.test(sql) && /\bname\b|^\s*from\b|(?:^|[\s,.])\*/i.test(sql);
const isGiven = (value: unknown) => value !== undefined && value !== null && value !== "";
const textOf = (value: unknown) =>
  !isGiven(value) ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
const plain = (value: unknown): Value =>
  value === undefined || value === null
    ? null
    : typeof value === "object"
      ? JSON.stringify(value)
      : (value as Value);
/** The properties that a row gives, those that are empty left out. */
const given = <K extends string>(row: Row, ...names: K[]): { [N in K]?: string } =>
  Object.fromEntries(names.filter((n) => isGiven(row[n])).map((n) => [n, textOf(row[n])])) as never;

/** Whether a query says yes: true, or 1, as SQLite keeps it. */
const isYes = (value: unknown) => /^(true|1)$/i.test(textOf(value).trim());

/** `value` as an input or a field of `kind` has it: an empty number or date is null. */
export function entered(kind: Field["kind"], value: unknown): Value {
  const text = textOf(value).trim();
  switch (kind) {
    case "number": {
      const number = text ? Number(text) : Number.NaN;
      return Number.isFinite(number) ? number : null;
    }
    case "date":
      return /^\d{4}-\d\d-\d\d/.test(text) ? text.slice(0, 10) : null;
    case "checkbox":
      return isYes(value);
    case "hidden":
      return plain(value);
    default:
      return textOf(value);
  }
}
/** A list, a text or a record of a query as the options of a field. */
const optionsOf = (given: unknown) =>
  (Array.isArray(given) ? given : isGiven(given) ? [given] : []).map((o: unknown) => {
    const { value, label } = (o && typeof o === "object" ? o : { value: o }) as Row;
    return { value: plain(value), label: textOf(label) || textOf(value) || "–" };
  });

/** What is wrong with a query, and its line in the file: DuckDB counts from the query's first. */
function placed(message: string, from: number): { message: string; line: number } {
  const at = /\n*\s*LINE (\d+):[\s\S]*$/.exec(message);
  if (!at) return { message: message.trim(), line: from };
  return { message: message.slice(0, at.index).trim(), line: from + Number(at[1]) - 1 };
}

/** The parts of the page that `text` is. */
export async function runPage(text: string, run: Run): Promise<Block[]> {
  const { ask, say, chosen = {}, rows: most = MAX_ROWS } = run;
  const blocks: Block[] = [];
  const controls = new Map<string, Control>();
  const choices: Choice[] = [];
  const picked = new Map(Object.entries(chosen).map(([name, v]) => [name.toLowerCase(), v]));
  /** The component whose content the next rows are; none is a table. */
  let current: { type: string; props: Row; block?: Block; choice?: Choice } | undefined;
  let line = 0;
  const problem = (message: string, at = line) =>
    void blocks.push({ type: "problem", line: at, message });

  /** Chooses among the options there are now, which a query is about to use or the page to show. */
  const settle = (choice: Choice): Value => {
    const { block, first } = choice;
    if (choice.settled) return block.value;
    choice.settled = true;
    const wanted = picked.get(block.name.toLowerCase());
    const offered = (value: Value | undefined) =>
      value === undefined
        ? undefined
        : block.options.find((o) => String(o.value) === String(value));
    const option = offered(wanted) ?? offered(first) ?? block.options[0];
    block.value = option?.value ?? null;
    return block.value;
  };

  /** Adds what gives a value, unless its name is none, or taken. */
  const control = <C extends Control>(props: Row, make: (name: string) => C): C | undefined => {
    const name = textOf(props.name);
    if (!/^[A-Za-z_]\w*$/.test(name)) return problem(say("page.choice.name")) as undefined;
    if (controls.has(name.toLowerCase()))
      return problem(say("page.choice.twice", { name })) as undefined;
    const made = make(name);
    controls.set(name.toLowerCase(), made);
    return made;
  };
  const labelOf = (props: Row) => textOf(props.label) || textOf(props.title) || textOf(props.name);
  const kindOf = <K extends string>(kinds: readonly K[], row: Row): K | undefined => {
    const name = textOf(row.kind).toLowerCase() || "text";
    const kind = kinds.find((k) => k === name);
    if (!kind) problem(say("page.input", { name, kinds: kinds.join(", ") }));
    return kind;
  };

  const begin = (type: string, props: Row) => {
    current = { type, props };
    const title = given(props, "title");
    switch (type) {
      case "title":
        break;
      case "text":
        current.block = { type, line, ...title, paragraphs: [] };
        break;
      case "number":
        current.block = { type, line, numbers: [] };
        // a title beside a value is that number's own
        if (!("value" in props)) Object.assign(current.block, title);
        break;
      case "link":
        current.block = { type, line, links: [] };
        if (!isGiven(props.link)) Object.assign(current.block, title);
        break;
      case "choice":
        current.choice = control(props, (name) => {
          const block = { type, line, name, label: labelOf(props), value: null, options: [] };
          const first = isGiven(props.value) ? plain(props.value) : undefined;
          const choice: Choice = { block, first, settled: false, value: () => settle(choice) };
          choices.push(choice);
          return choice;
        });
        current.block = current.choice?.block;
        break;
      case "input": {
        const kind = kindOf(INPUTS, props);
        if (!kind) break;
        control(props, (name) => {
          const wanted = picked.get(name.toLowerCase());
          const value = entered(kind, wanted === undefined ? props.value : wanted);
          const label = labelOf(props);
          current = { type, props };
          current.block = { type, line, name, label, kind, value, ...given(props, "placeholder") };
          return { kind, value: () => value };
        });
        break;
      }
      case "pages":
        control(props, (name) => {
          const whole = (v: unknown, least: number, or: number) =>
            isGiven(v) && Number(v) >= least ? Math.floor(Number(v)) : or;
          const rows = whole(props.rows, 0, 0);
          const size = whole(props.size, 1, PAGE_ROWS);
          const last = Math.max(1, Math.ceil(rows / size));
          const value = Math.min(last, whole(picked.get(name.toLowerCase()), 1, 1));
          current = { type, props, block: { type, line, name, rows, size, value, last } };
          return { value: () => value };
        });
        break;
      case "form": {
        const name = textOf(props.action);
        const action = run.at && actionOf(run.at.uri, run.at.project, name);
        if (!run.at || !action) {
          // its fields are no table: they go nowhere
          current.block = { type, line, project: "", action: "", fields: [] };
          return problem(say("page.action", { name }));
        }
        current.block = {
          type,
          line,
          ...given(props, "title", "contents", "button"),
          project: run.at.project,
          action,
          fields: [],
        };
        break;
      }
      case "table":
      case "chart":
        break;
      default:
        problem(say("page.component", { name: type }));
    }
    if (current.block) blocks.push(current.block);
    if (type !== "choice" && type !== "form") add(props);
  };

  /** A row as content of the component. */
  const add = (row: Row) => {
    const block = current?.block;
    if (current?.type === "title") {
      const text = textOf(row.contents) || textOf(row.title);
      const level = Math.min(3, Math.max(1, Number(row.level ?? current.props.level) || 1));
      if (text) blocks.push({ type: "title", line, text, level });
    } else if (block?.type === "text") {
      if (isGiven(row.contents)) block.paragraphs.push(textOf(row.contents));
    } else if (block?.type === "number") {
      if ("value" in row)
        block.numbers.push({
          ...given(row, "title", "unit", "contents"),
          value: plain(row.value),
        });
    } else if (block?.type === "link") {
      const link = textOf(row.link);
      if (link)
        block.links.push({ title: textOf(row.title) || link, link, ...given(row, "contents") });
    } else if (block?.type === "choice" && "value" in row) {
      const value = plain(row.value);
      if (!block.options.some((o) => o.value === value))
        block.options.push({ value, label: textOf(row.label) || textOf(value) || "–" });
    } else if (block?.type === "form" && block.action && isGiven(row.name)) {
      const kind = kindOf(FIELDS, row);
      const name = textOf(row.name);
      if (!kind || block.fields.some((f) => f.name === name)) return;
      if (block.fields.length === MAX_FIELDS)
        return problem(say("page.fields", { count: MAX_FIELDS }));
      const options = optionsOf(row.options);
      // the option's own value, as it is sent when it is chosen
      const chosen = options.find((o) => textOf(o.value) === textOf(row.value));
      block.fields.push({
        name,
        label: labelOf(row),
        kind,
        value: chosen && isGiven(row.value) ? chosen.value : entered(kind, row.value),
        ...(isYes(row.required) && { required: true }),
        ...given(row, "placeholder"),
        ...(options.length && { options }),
      });
    }
  };

  /** The rows of a query as a table or a chart. */
  const draw = (columns: Column[], rows: unknown[][], more: boolean) => {
    const { type = "table", props = {} } = current ?? {};
    const all = { columns, rows: rows.slice(0, most), more: more || rows.length > most };
    const title = given(props, "title");
    // the next query's rows are another one, under the same title
    if (current) current = { type, props: { ...props, title: undefined } };
    const table = () => void blocks.push({ type: "table", line, ...title, ...all });
    if (type !== "chart") return table();
    // what is no kind of chart leaves it to the rows
    const kind = KINDS.find((k) => k === textOf(props.kind).toLowerCase());
    const by = textOf(props.by) || undefined;
    const x = textOf(props.x) || columns.find((c) => c.name !== by)?.name || "";
    const asked = textOf(props.y)
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
    const others = columns.filter((c) => c.type === "number" && c.name !== x && c.name !== by);
    const y = asked.length ? asked : others.slice(0, by ? 1 : SERIES).map((c) => c.name);
    const block: BlockOf<"chart"> = {
      type: "chart",
      line,
      ...title,
      ...(kind && { kind }),
      x,
      y,
      ...(by && { by }),
      ...(props.stack === true && { stack: true }),
      ...all,
    };
    if (!rows.length) return void blocks.push(block);
    const drawn = chartData(chartSpec(block));
    if (!("problem" in drawn)) return void blocks.push(block);
    problem(
      drawn.problem === "no-column"
        ? say("page.column", { name: drawn.column ?? "" })
        : say(drawn.problem === "too-many-series" ? "page.series" : "page.numbers"),
    );
    table();
  };

  const take = ({ columns, rows, more }: Answer) => {
    const names = columns.map((c) => c.name.toLowerCase());
    const at = names.indexOf("component");
    // rows that say nothing to the component are not its: they are shown as those of no component
    const wanted = CONTENT[current?.type ?? ""];
    if (
      at < 0 &&
      wanted &&
      (!wanted.some((name) => names.includes(name)) ||
        (current?.type === "form" && !names.every((name) => FIELD.includes(name))))
    )
      current = undefined;
    const isDrawn = () => !current || current.type === "table" || current.type === "chart";
    if (at < 0 && isDrawn()) return draw(columns, rows, more);
    const rest = columns.filter((_, i) => i !== at);
    let content: unknown[][] = [];
    const drawContent = () => {
      if (content.length) draw(rest, content, false);
      content = [];
    };
    for (const values of rows) {
      const component = at < 0 ? "" : textOf(values[at]).trim().toLowerCase();
      if (component) {
        drawContent();
        const row = Object.fromEntries(names.map((name, i) => [name, values[i]]));
        begin(component, row);
      } else if (isDrawn()) content.push(values.filter((_, i) => i !== at));
      else add(Object.fromEntries(names.map((name, i) => [name, values[i]])));
    }
    drawContent();
  };

  const valuesFor = ({ names }: Statement): Values => {
    const values: Values = {};
    for (const name of names) {
      const control = controls.get(name.toLowerCase());
      if (control?.failed) throw new RestsOnFailed();
      if (!control) throw new QueryFailed(say("page.choice.none", { name: `$${name}` }));
      values[name] = control.value();
    }
    return values;
  };

  /** `sql` whose dates and empty numbers have a type: a value alone is a text to DuckDB. */
  const typed = (sql: string) =>
    withNames(sql, (name) => {
      const control = controls.get(name.toLowerCase());
      if (control?.kind === "date") return `($${name}::date)`;
      return control?.kind === "number" && control.value() === null
        ? `($${name}::bigint)`
        : undefined;
    });

  const statements = statementsOf(text);
  for (const statement of statements.slice(0, MAX_QUERIES)) {
    line = statement.line;
    try {
      const values = valuesFor(statement);
      take(await ask(typed(statement.sql), values));
    } catch (e) {
      if (!(e instanceof QueryFailed)) throw e;
      if (!(e instanceof RestsOnFailed)) {
        const { message, line: at } = placed(e.message, line);
        const [, missing] =
          /^Catalog Error: Table with name (.+?) does not exist!/.exec(message) ?? [];
        const tables = (run.tables ?? []).join(", ");
        problem(
          missing === undefined
            ? message
            : tables
              ? say("page.table", { name: missing, tables })
              : say("page.table.none", { name: missing }),
          at,
        );
      }
      if (current?.choice) current.choice.failed = true;
      // a form without one of its fields would tell its action something else: it is not shown
      else if (current?.block?.type === "form" && mayBeFields(statement.sql)) {
        const { block } = current;
        if (blocks.includes(block)) blocks.splice(blocks.indexOf(block), 1);
        block.action = "";
      }
      // its title is not the next table's
      else if (current && !current.block) current.props = { ...current.props, title: undefined };
    }
    run.shows?.(blocks);
  }
  if (statements.length > MAX_QUERIES) problem(say("page.queries", { count: MAX_QUERIES }));
  for (const choice of choices) settle(choice);
  return blocks;
}

/** What the page's `Chart` draws of a chart's block. */
export function chartSpec({ columns, rows, x, y, by, kind, stack, title }: BlockOf<"chart">) {
  return {
    rows: rows.map((row) => Object.fromEntries(columns.map((c, i) => [c.name, row[i]]))),
    x,
    y,
    ...(by && { by }),
    ...(kind && { kind }),
    ...(stack && { stack }),
    ...(title && { title }),
  };
}

/** `ask`, told how long each query may run: at most `each` seconds, and all of them `total`. One that
 * comes after is not run. */
export function timed(
  ask: (sql: string, values: Values, seconds: number) => Promise<Answer>,
  { each, total, say }: { each: number; total: number; say: Say },
): Ask {
  const until = Date.now() + total * 1000;
  return async (sql, values) => {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left <= 0) throw new QueryFailed(say("page.time", { seconds: total }));
    return ask(sql, values, Math.min(each, left));
  };
}

/** `ask`, whose answers are kept: a query whose values are the same is not run again. Of what is typed
 * the last ones are kept, more than a page has queries. */
export function remembered(ask: Ask, most = 2 * MAX_QUERIES): Ask {
  const kept = new Map<string, Answer>();
  return async (sql, values) => {
    const key = JSON.stringify([sql, values]);
    const answer = kept.get(key) ?? (await ask(sql, values));
    // the last one asked is the last to go
    kept.delete(key);
    kept.set(key, answer);
    for (const old of kept.keys()) if (kept.size > most) kept.delete(old);
    return answer;
  };
}
