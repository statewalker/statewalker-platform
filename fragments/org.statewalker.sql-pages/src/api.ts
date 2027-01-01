// The public contract of the SQL pages: a `.sql` file whose queries name components, shown as a page.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { MAX_SECONDS } from "@statewalker/fragment.sql-tables/api";

export const ID = "org.statewalker.sql-pages";
const { command, key } = declare(ID);

/** The component of the view, drawn by the client half. */
export const SQL_PAGE = "SqlPage";
export const PAGE_TYPE = key("page");

/** The most queries a page has, and the most rows of each it takes. */
export const MAX_QUERIES = 100;
export const MAX_ROWS = 1000;
/** The rows of a table or a chart that a command answers, when it is not told how many. */
export const ROWS = 50;
/** The longest a page is read by a command, in seconds: all its queries together. */
export const SECONDS = MAX_SECONDS;

const Line = s.integer({ description: "The line of the file its query starts at" });
const Title = s.optional(s.string());
const Value = s.nullable(s.union([s.string(), s.number(), s.boolean()]));
const Column = s.object({ name: s.string(), type: s.string() });
const Rows = {
  columns: s.array(Column),
  rows: s.array(s.array(s.json<unknown>({}))),
  more: s.boolean({ description: "Whether there are more rows than these" }),
};
/** What a person enters on a page, and in a form, which has longer texts and values that are not
 * shown too. */
export const INPUTS = ["text", "number", "date", "checkbox"] as const;
export const FIELDS = [...INPUTS, "long", "hidden"] as const;
const FieldSchema = s.object({
  name: s.string(),
  label: s.string(),
  kind: s.enum(FIELDS),
  value: Value,
  required: s.optional(s.boolean()),
  placeholder: s.optional(s.string()),
  options: s.optional(s.array(s.object({ value: Value, label: s.string() }))),
});
export type Field = Infer<typeof FieldSchema>;

const BlockSchema = s.union([
  s.object({ type: s.literal("title"), line: Line, text: s.string(), level: s.integer() }),
  s.object({
    type: s.literal("text"),
    line: Line,
    title: Title,
    paragraphs: s.array(s.string()),
  }),
  s.object({
    type: s.literal("number"),
    line: Line,
    title: Title,
    numbers: s.array(
      s.object({
        title: Title,
        value: Value,
        unit: s.optional(s.string()),
        contents: s.optional(s.string()),
      }),
    ),
  }),
  s.object({
    type: s.literal("link"),
    line: Line,
    title: Title,
    links: s.array(
      s.object({ title: s.string(), link: s.string(), contents: s.optional(s.string()) }),
    ),
  }),
  s.object(
    {
      type: s.literal("choice"),
      line: Line,
      name: s.string(),
      label: s.string(),
      value: Value,
      options: s.array(s.object({ value: Value, label: s.string() })),
    },
    { description: "What a person chooses: `value` is chosen now, the queries below use `$name`" },
  ),
  s.object(
    {
      type: s.literal("input"),
      line: Line,
      name: s.string(),
      label: s.string(),
      kind: s.enum(INPUTS),
      value: Value,
      placeholder: s.optional(s.string()),
    },
    { description: "What a person enters: `value` now, which the queries below use as `$name`" },
  ),
  s.object(
    {
      type: s.literal("pages"),
      line: Line,
      name: s.string(),
      rows: s.integer({ description: "How many rows there are in all" }),
      size: s.integer({ description: "How many are on a page" }),
      value: s.integer({ description: "The page shown now, from 1: `$name` in the queries below" }),
      last: s.integer({ description: "The last page" }),
    },
    { description: "The pages of a long result" },
  ),
  s.object(
    {
      type: s.literal("form"),
      line: Line,
      title: Title,
      contents: s.optional(s.string()),
      project: s.string({ description: "The project's URI, for the command that runs a script" }),
      action: s.string({
        description: "The DataAction it runs: a script, its path in the project",
      }),
      button: s.optional(s.string()),
      fields: s.array(FieldSchema),
    },
    {
      description:
        "A form that changes data: a person fills it and presses its button, which runs the script `action` with the fields' values by their names as its input",
    },
  ),
  s.object({ type: s.literal("table"), line: Line, title: Title, ...Rows }),
  s.object({
    type: s.literal("chart"),
    line: Line,
    title: Title,
    kind: s.optional(s.enum(["bar", "line", "area", "dot"])),
    x: s.string(),
    y: s.array(s.string()),
    by: s.optional(s.string()),
    stack: s.optional(s.boolean()),
    ...Rows,
  }),
  s.object(
    { type: s.literal("problem"), line: Line, message: s.string() },
    { description: "A query that failed, in its place: the others are answered all the same" },
  ),
]);
/** A part of a page. */
export type Block = Infer<typeof BlockSchema>;
export type BlockOf<T extends Block["type"]> = Extract<Block, { type: T }>;

const NotFound = s.object({ file: s.string() }, { description: "There is no file {file}" });
const NotAPage = s.object(
  { file: s.string() },
  { description: "{file} is no page: a page is a .sql file" },
);

/** What a page shows, with no page open. */
export const ReadPage = command("read", {
  title: "Read a SQL Page",
  description:
    "Runs the queries of a page made of SQL (a .sql file) and answers what the page shows: its titles, texts, numbers, choices, inputs, forms, tables and the rows of its charts. Other values than the page's own are given by name; the queries that use them follow.",
  categories: ["Files"],
  tags: ["tables.read"],
  keywords: ["sql", "page", "dashboard", "report", "numbers", "chart", "table"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.string({ description: "The page's resource URI (resource://…/costs.sql)" }),
    choices: s.optional(
      s.describe(
        s.record(Value),
        'What is chosen and entered, by the names of the page\'s choices, inputs and pages, { "room": "Kitchen", "search": "tiles", "page": 2 }; what the page has at first when absent',
      ),
    ),
    rows: s.optional(
      s.integer({
        minimum: 1,
        maximum: MAX_ROWS,
        description: `The most rows of each table and chart, ${ROWS} when absent`,
      }),
    ),
  }),
  output: s.object({ title: s.string(), content: s.array(BlockSchema) }),
  errors: {
    "not-found": NotFound,
    "not-a-page": NotAPage,
    "not-a-choice": s.object(
      { name: s.string() },
      {
        description: "The page has no such choice or input, or it does not take that value: {name}",
      },
    ),
    "no-engine": s.object(
      {},
      {
        description:
          "This host has no SQL engine (DuckDB): “Show as a Page” in the file's menu asks in the page",
      },
    ),
    unreadable: s.object(
      { reason: s.string() },
      { description: "The page's data can't be read: {reason}" },
    ),
  },
});

/** Shows a `.sql` file as a page. */
export const OpenPage = command("open", {
  title: "Show as a Page",
  description:
    "Shows a .sql file as a page: its queries, one after the other, as titles, numbers, charts, tables and choices.",
  categories: ["Files"],
  tags: ["tables"],
  keywords: ["sql", "page", "dashboard", "report", "chart", "form", "search"],
  access: "read",
  input: s.strict({ file: s.string({ description: "The file's resource URI" }) }),
  output: s.object({ surfaceId: s.string() }),
  errors: { "not-found": NotFound, "not-a-page": NotAPage },
});
