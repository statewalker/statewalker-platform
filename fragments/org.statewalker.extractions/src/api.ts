// What an extraction is asked for, and what it gives: the definition file (`*.extraction.json`), the
// rows with the words behind each value, and the commands that fill tables from the files it names.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { type ModelUse, NoModel } from "@statewalker/system.agents/api";
import type { SectionPlace } from "@statewalker/system.files/api";
import { AGENT_ASKED } from "@statewalker/system.workbench/api";

export const ID = "org.statewalker.extractions";
const { adapter, change, command, key } = declare(ID);

/** How a definition's file is named. */
export const SUFFIX = ".extraction.json";

export const FIELD_TYPES = [
  "text",
  "integer",
  "decimal",
  "boolean",
  "date",
  "datetime",
  "choice",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** One thing to find, a column of the table. */
export interface Field {
  /** The column: letters without accents, digits and "_", a letter first. */
  name: string;
  type: FieldType;
  /** What is expected: the model reads it. */
  description?: string;
  /** What a choice chooses from. */
  options?: string[];
  /** A value as it should look. */
  example?: string;
  /** A row without it is reported. */
  required?: boolean;
  /** What a number counts: "EUR", "days". */
  unit?: string;
  minimum?: number;
  maximum?: number;
  /** Of a decimal: how many digits stand after the point (2 when absent). */
  digits?: number;
  /** Any number of values instead of one. Not of a boolean. */
  list?: boolean;
}

/** Searches that choose the files to read, by code: a file that one of them matches is read. */
export interface Find {
  /** What they are for: tables, `<table>.<field>`, fields. The others are asked of every file. */
  fields?: string[];
  /** Regular expressions, as the search takes them: no group, one repetition. */
  patterns?: string[];
  /** What a passage would say, compared by meaning. */
  like?: string[];
  /** How close it has to be. */
  near?: number;
  /** How many of the files left out are read all the same. */
  sample?: number;
}

/** How the files of the tables are saved. */
export const SAVES = ["parquet", "csv", "jsonl"] as const;
export type Save = (typeof SAVES)[number];

export interface Table {
  /** What one row is. Without it, a document gives one row. */
  each?: string;
  fields: Field[];
}
export type Tables = Record<string, Table>;

export interface Definition {
  title?: string;
  /** The documents, as a collection names them: `<project>/<path>`, with masks, "!" first leaves out. */
  files: string[];
  /** Told to the model once, for all fields: the domain, the units, what to assume. */
  about?: string;
  /** The owner's strong model confirms each "yes" of the fast one, and is asked where its answers
   * fail the checks. Without it, the fast one reads alone. */
  larger?: boolean;
  /** `auto`: the tables follow their files, where an administrator allows it. */
  update?: "auto";
  /** What the files of the tables are; `parquet` when absent. */
  save?: Save;
  /** A SQL database of the project, by the name of its data source: it gets the rows too. */
  to?: string;
  /** What a file has to be. Its first page tells; of another one nothing is asked. */
  only?: string;
  find?: Find;
  tables: Tables;
}

/** A value as it is kept: a decimal as its digits ("1234.50"), a date and a time in ISO 8601, without
 * a zone. */
export type Value = string | number | boolean;
/** A row: every field of its table, null where the document does not say it. */
export type Row = Record<string, Value | Value[] | null>;

/** The words behind a value; of a list, one for each of its values, in their order. */
export interface Evidence {
  table: string;
  /** The place of the row in its table, from 0. */
  row: number;
  field: string;
  /** As the model copied them. The document holds them. */
  quote: string;
  /** Who gave the value. */
  by: "reader" | "larger";
  /** A "yes" that the larger model confirmed. */
  confirmed?: true;
}

/** Why something is missing:
 * - `wrong`: what was answered did not pass the checks;
 * - `unconfirmed`: the larger model did not confirm a "yes", or gave no answer on it;
 * - `disagree`: parts of the document say different things, and the model chose none;
 * - `required`: the document does not say what is required;
 * - `unread`: the model gave no usable answer for the document, or for a part of it. */
export type ProblemKind = "wrong" | "unconfirmed" | "disagree" | "required" | "unread";
export interface ExtractionProblem {
  kind: ProblemKind;
  table: string;
  row?: number;
  field?: string;
  /** In words, English. */
  message: string;
}

export interface Extracted {
  /** By table; each one asked for is there. */
  tables: Record<string, Row[]>;
  evidence: Evidence[];
  problems: ExtractionProblem[];
  /** What the requests read and wrote, by who was asked. */
  used: { reader: ModelUse; larger: ModelUse };
}

// ---- the commands ----------------------------------------------------------------------------------

/** How a file of a definition stands:
 * - `done`: read, all it says is there;
 * - `partly`: read, but something is missing (`problem`);
 * - `no text`: it holds none that can be read;
 * - `failed`: the model gave no usable answer on it. The next run asks again;
 * - `not opened`: no search of `find` matches it, so what these are for was not looked for;
 * - `other kind`: its first page is not what `only` says;
 * - `waiting`: not read yet. */
export const STATES = [
  "done",
  "partly",
  "no text",
  "failed",
  "not opened",
  "other kind",
  "waiting",
] as const;
export type FileState = (typeof STATES)[number];

const Uri = s.string({
  description: "The definition's file (resource://…/<name>.extraction.json)",
});
const NotFound = s.object({ definition: s.string() }, { description: "There is no {definition}" });
const NotOne = s.object(
  { definition: s.string(), problems: s.array(s.object({ at: s.string(), message: s.string() })) },
  { description: "{definition} can't be used: its problems say where and why" },
);
const Nothing = s.object(
  { leftOut: s.integer() },
  {
    description:
      "Its `files` choose no file with text that the readers of its results may read ({leftOut} left out). Each begins with its project, as in notes/invoices/*.pdf",
  },
);
const NoFiles = s.object(
  { files: s.string() },
  {
    description:
      "No file matches {files}. A path begins with the project's name, as in notes/offers/*.pdf, and Copy Path in the menu of a file gives it",
  },
);
const Busy = s.object({ job: s.string() }, { description: "Its tables are being filled already" });
const InTheWay = s.object(
  { file: s.string() },
  { description: "{file} is in the place of a table, and was not made from a definition" },
);

const OutOfReach = s.object(
  { projects: s.string() },
  { description: "{projects} can't be read now, and the tables need its files: try again later" },
);
const Held = s.object(
  { file: s.string() },
  {
    description:
      "You may read only a part of what {file} names: its tables would lack the rest. Narrow `files` to your part",
  },
);

const NoMeaning = s.object(
  {},
  {
    description:
      "This application can't compare by meaning (`find.like`): it has no model for that. Use `patterns`",
  },
);
const NoDatabase = s.object(
  { name: s.string(), reason: s.string() },
  { description: "The rows can't go to the database {name}: {reason}" },
);

const Cost = {
  files: s.integer({ minimum: 0, description: "The files with text that the model has to read" }),
  tokens: s.integer({ minimum: 0, description: "About how many tokens of text these are at most" }),
};
const Left = s.integer({
  minimum: 0,
  description: "Files left out, as some who may read the results may not read them",
});

const RUN_ERRORS = {
  "not-found": NotFound,
  "not-a-definition": NotOne,
  nothing: Nothing,
  busy: Busy,
  "in-the-way": InTheWay,
  "out-of-reach": OutOfReach,
  held: Held,
  "no-meaning": NoMeaning,
  ...AGENT_ASKED,
  "no-database": NoDatabase,
  "no-model": NoModel,
};

/** Fills the tables of a definition: a job that reads the files the model has not read yet. */
export const Run = command("run", {
  title: "Fill Tables from Files",
  description:
    "Reads the files that an .extraction.json names with the owner's fast model and fills its tables, as a job: Parquet files in a folder beside it, with a database that names them, and rows in a SQL database where the definition names one. Nothing is asked twice for the same text and field.",
  categories: ["Files"],
  tags: ["extractions.run"],
  expose: ["agent", "mcp"],
  keywords: ["extract", "extraction", "table", "fields", "structured data", "parquet"],
  input: { definition: Uri },
  output: s.object({
    job: s.string(),
    folder: s.string({ description: "Where the tables are" }),
    ...Cost,
    leftOut: Left,
  }),
  errors: RUN_ERRORS,
});

/** The same, once its person has seen what the model would read. */
export const Ask = command("ask", {
  title: "Fill Tables…",
  description:
    "Tells how much the model would read for a definition, and fills its tables on a yes.",
  categories: ["Files"],
  tags: ["extractions.run"],
  input: { definition: Uri },
  output: s.object({ job: s.optional(s.string()), cancelled: s.optional(s.literal(true)) }),
  errors: { ...RUN_ERRORS, "no-files": NoFiles },
});

const ValueSchema = s.json<Value | Value[] | null>({
  type: ["string", "number", "boolean", "array", "null"],
});
const ProblemSchema = s.object({
  kind: s.enum(["wrong", "unconfirmed", "disagree", "required", "unread"]),
  table: s.string(),
  row: s.optional(s.integer()),
  field: s.optional(s.string()),
  message: s.string(),
});

/** The most files that are tried at once. */
export const MAX_TRIED = 5;

/** Asks a person which files and what to find, and writes a definition of it. */
export const New = command("new", {
  title: "New Table from Files…",
  description:
    "Asks which files and what to find in each, and makes a definition that a table is filled by.",
  categories: ["Files"],
  tags: ["extractions.run"],
  keywords: ["extract", "extraction", "table", "fill tables", "offers", "invoices", "compare"],
  input: {
    files: s.optional(s.array(s.string(), { description: "Files and folders (resource://…)" })),
  },
  output: s.object({
    definition: s.optional(s.string()),
    cancelled: s.optional(s.literal(true)),
  }),
});

/** Proposes a definition from a few sample files; nothing is written. */
export const Suggest = command("suggest", {
  title: "Suggest Fields for Tables from Files",
  description:
    "Reads a few sample files and proposes an extraction definition: tables and typed, described fields. It writes nothing.",
  categories: ["Files"],
  tags: ["extractions.run"],
  expose: ["agent", "mcp"],
  keywords: ["extract", "schema", "fields", "columns", "propose"],
  input: {
    files: s.array(s.string({ minLength: 1, maxLength: 500 }), {
      minItems: 1,
      maxItems: 100,
      description:
        "The files the tables are for: <project>/<path>, with * and **; ! first leaves out",
    }),
    wish: s.optional(
      s.string({ minLength: 1, maxLength: 2000, description: "What is wanted of them, in words" }),
    ),
  },
  output: s.object({
    definition: s.json<Definition>({ type: "object" }),
    read: s.array(s.string(), { description: "The files it read" }),
    tokens: s.integer({ description: "The tokens that were used" }),
  }),
  errors: {
    nothing: Nothing,
    "no-model": NoModel,
    "no-answer": s.object(
      { reason: s.string() },
      { description: "The model proposed nothing usable: {reason}" },
    ),
  },
});

/** Reads a few files as a definition asks, and keeps nothing. */
export const Try = command("try", {
  title: "Try a Definition on a Few Files",
  description: `Reads a few of the files that an .extraction.json names (the first 3 when none are given, ${MAX_TRIED} at most) and answers their rows with the words behind each value. It asks the model each time, and keeps nothing.`,
  categories: ["Files"],
  tags: ["extractions.run"],
  expose: ["agent", "mcp"],
  keywords: ["extract", "extraction", "test", "sample"],
  input: {
    definition: Uri,
    files: s.optional(
      s.array(s.string(), { minItems: 1, maxItems: MAX_TRIED, description: "Their addresses" }),
    ),
  },
  output: s.object({
    files: s.array(
      s.object({
        uri: s.string(),
        tables: s.record(s.array(s.record(ValueSchema)), { description: "The rows, by table" }),
        evidence: s.array(
          s.object({
            table: s.string(),
            row: s.integer(),
            field: s.string(),
            quote: s.string(),
            by: s.enum(["reader", "larger"]),
            confirmed: s.optional(s.literal(true)),
          }),
        ),
        problems: s.array(ProblemSchema),
      }),
    ),
    tokens: s.integer({ description: "What the model read and wrote for it" }),
  }),
  errors: {
    "not-found": NotFound,
    "not-a-definition": NotOne,
    nothing: Nothing,
    "no-model": NoModel,
  },
});

const FieldName = s.string({ minLength: 1, maxLength: 63, description: "A column there is" });
const TableName = s.string({ minLength: 1, maxLength: 63, description: "One of its tables" });
const NoTable = s.object(
  { table: s.string() },
  { description: "The definition has no table {table}" },
);
const NoField = s.object(
  { table: s.string(), field: s.string() },
  { description: "The table {table} has no column {field} any more: look again" },
);

/** The most files of which the grid gets the rows at once. */
export const MAX_SHOWN = 200;

/** What is known of one file for a table, as the grid shows it (`cells.ts`). */
export interface GridFile {
  uri: string;
  /** `<project>/<path>` */
  path: string;
  state: FileState;
  problem?: string;
  /** The rows are those of an earlier text: the file changed, and was not read since. */
  old?: true;
  rows: Row[];
  /** The words behind the values, and what is missing, by the place of the row in `rows`. */
  evidence: Pick<Evidence, "row" | "field" | "quote">[];
  problems: Pick<ExtractionProblem, "row" | "field" | "message">[];
  /** Columns with no answer of this file: not read yet, or not looked for, as no search matches it. */
  open: Record<string, "waiting" | "not opened">;
}

/** The rows of a table, file by file, with the words behind each value. */
export const Grid = command("grid", {
  title: "Tables from Files: Rows",
  description:
    "Tells the rows of a table of an .extraction.json by file, as far as they are known, with the words behind each value and what is missing. It asks no model.",
  categories: ["Files"],
  tags: ["extractions.read"],
  access: "read",
  input: {
    definition: Uri,
    table: s.optional(TableName),
    from: s.optional(s.integer({ minimum: 0, description: "The place of the first file" })),
  },
  output: s.object({
    tables: s.json<Tables>({ type: "object" }),
    table: s.string(),
    files: s.array(s.json<GridFile>({ type: "object" })),
    count: s.integer({ description: "How many files there are" }),
    chosen: s.array(s.string(), { description: "The files that the definition names" }),
    write: s.boolean({ description: "Whether the caller may change the definition" }),
    unreachable: s.array(s.string(), { description: "Projects that can't be read now" }),
  }),
  errors: { "not-found": NotFound, "not-a-definition": NotOne, "no-table": NoTable },
});

/** Changes one column in the definition's file, and nothing else of it. */
export const ChangeColumn = command("change-column", {
  title: "Change a Column of Tables from Files",
  description:
    "Adds, changes, moves or removes a column of a table of an .extraction.json. With `put` alone it is added; with `column` and `put`, changed; with `column` and `at`, moved; with `column` alone, removed once its person said yes.",
  categories: ["Files"],
  tags: ["extractions.write"],
  input: {
    definition: Uri,
    table: TableName,
    column: s.optional(FieldName),
    put: s.optional(
      s.json<Field>({ type: "object", description: "What the column is from now on" }),
    ),
    at: s.optional(s.integer({ minimum: 0, description: "Its place among the columns" })),
    confirm: s.optional(
      s.boolean({ description: "false: whoever asks for its removal was asked already" }),
    ),
  },
  output: s.object({ cancelled: s.optional(s.literal(true)) }),
  errors: {
    "not-found": NotFound,
    "not-a-definition": NotOne,
    "no-table": NoTable,
    "no-column": NoField,
    "no-change": s.object(
      { reason: s.string() },
      { description: "The column can't be so: {reason}" },
    ),
    "nobody-to-ask": s.object({}, { description: "No page is open to ask whether to remove it" }),
  },
});

/** A place to open a document at (core.sdk's `DocumentPlace`), and the words to mark there. */
export interface ValuePlace extends SectionPlace {
  section: string;
  found?: { pattern: string; flags: string; near: string };
}

/** Where the words behind a value stand in a file, as it is now. */
export const Locate = command("locate", {
  title: "Tables from Files: Find a Value's Words",
  description: "Tells where words that a table was filled from stand in their file.",
  categories: ["Files"],
  tags: ["extractions.read"],
  access: "read",
  input: {
    uri: s.string({ description: "The file (resource://…)" }),
    quote: s.string({ minLength: 1, maxLength: 20_000, description: "The words behind a value" }),
  },
  output: s.object({
    place: s.optional(
      s.json<ValuePlace>({ type: "object", description: "None when they are there no more" }),
    ),
  }),
});

/** The tables as a file to keep: what they hold now, and nothing is asked. */
export const Export = command("export", {
  title: "Export Tables from Files",
  description:
    "Gives the tables of an .extraction.json as far as they are filled: one as CSV, or all of them as an Excel workbook.",
  categories: ["Files"],
  tags: ["extractions.read"],
  access: "read",
  input: {
    definition: Uri,
    as: s.enum(["csv", "xlsx"], { description: "csv: one table; xlsx: all of them" }),
    table: s.optional(TableName),
  },
  output: s.object({ name: s.string(), base64: s.string() }),
  errors: {
    "not-found": NotFound,
    "not-a-definition": NotOne,
    "no-table": NoTable,
    "out-of-reach": OutOfReach,
  },
});

const AutoSchema = s.object(
  {
    asked: s.boolean({ description: 'Whether the definition says "update": "auto"' }),
    tokens: s.optional(
      s.integer({ description: "The tokens of a month that an administrator allows" }),
    ),
    used: s.integer({ description: "Those used this month (UTC) by these updates" }),
    waits: s.optional(
      s.enum(["permission", "run", "limit", "model"], {
        description:
          "Why nothing runs by itself: no administrator allows it, the definition was changed and nobody filled its tables by hand since, what is left of the month is too little for the next file, or no model is ready",
      }),
    ),
    stopped: s.optional(s.string({ description: "Why the last update stopped before its end" })),
  },
  { description: "Of tables that are to follow their files: how that stands" },
);

/** The most tokens of a month that can be allowed. */
export const MAX_TOKENS = 1_000_000_000;

/** An administrator lets the tables of a definition follow their files. Never open to agents: it
 * spends the owner's tokens with nobody asking. */
export const Allow = command("allow", {
  title: "Allow Automatic Updates of Tables",
  description:
    'Lets the tables of an .extraction.json that says "update": "auto" be filled again by themselves as files change, until so many tokens of a month are used.',
  categories: ["Files"],
  tags: ["extractions.manage"],
  access: "admin",
  input: {
    definition: Uri,
    tokens: s.integer({
      minimum: 1,
      maximum: MAX_TOKENS,
      description: "The most tokens of a month, read and written",
    }),
  },
  output: s.object({ ok: s.literal(true) }),
  errors: { "not-found": NotFound, "not-a-definition": NotOne },
});

/** Asks how many tokens a month may take, then allows them. */
export const AskAllow = command("ask-allow", {
  title: "Allow Automatic Updates of Tables…",
  categories: ["Files"],
  tags: ["extractions.manage"],
  access: "admin",
  input: { definition: Uri },
  output: s.object({ cancelled: s.optional(s.literal(true)) }),
  errors: {
    "not-found": NotFound,
    "not-a-definition": NotOne,
    "not-a-number": s.object({}, { description: "Give a whole number of tokens" }),
  },
});

/** Takes that back: the tables stay as they are. */
export const Forbid = command("forbid", {
  title: "Stop Automatic Updates of Tables",
  categories: ["Files"],
  tags: ["extractions.manage"],
  access: "admin",
  input: { definition: Uri },
  output: s.object({ ok: s.literal(true) }),
});

/** The tables of a definition were filled, are being filled, or may follow their files or not. */
export const ExtractionsChanged = change<{ definition: string }>("extractions-changed");

/** The view of a definition, one a file. */
export const DEFINITION_TYPE = key("definition");
/** What draws it (client/). */
export const GRID_PANEL = "ExtractionGrid";

const FileSchema = s.object({
  uri: s.string(),
  state: s.enum(STATES),
  problem: s.optional(s.string()),
});

/** The most files that `status` tells by name. */
export const MAX_TOLD = 200;

const FoundSchema = s.object(
  {
    opened: s.integer({ description: "The files that a search matches" }),
    others: s.integer({ description: "Those that none matches" }),
    untested: s.integer({
      description: "Those that were not looked at yet: a run goes on with them",
    }),
    searches: s.array(s.object({ search: s.string(), files: s.integer() }), {
      description: "How many files each search matches",
    }),
    sample: s.integer({ description: "How many of the others were read as a sample, by chance" }),
    found: s.integer({ description: "In how many of the sample something was found" }),
    atMost: s.optional(
      s.number({
        description:
          "The share of the others that have something, at most, with 95% confidence (0 to 1)",
      }),
    ),
    foundIn: s.array(s.string(), {
      description: "Files of the sample with something in them: what the searches miss",
    }),
  },
  { description: "Of a definition with `find`: what its searches choose, and what they may miss" },
);

const StandingSchema = s.object({
  folder: s.string({ description: "Where the tables are" }),
  states: s.record(s.integer(), { description: "How many files are in each state" }),
  ...Cost,
  job: s.optional(s.string({ description: "The job that fills them now" })),
  auto: s.optional(AutoSchema),
  to: s.optional(s.string({ description: "The SQL database that gets the rows too" })),
  unsent: s.optional(s.string({ description: "Why rows wait to be written to it" })),
  find: s.optional(FoundSchema),
  incomplete: s.array(FileSchema, {
    description: "The files that are not done; not those left unopened, or of another kind",
  }),
  leftOut: s.array(s.string(), {
    description: "Files left out, as some who may read the results may not read them",
  }),
  more: s.optional(
    s.boolean({ description: "A project has more files than are looked at: some are not seen" }),
  ),
  unreachable: s.optional(
    s.array(s.string(), {
      description: "Projects that may hold some of the files and can't be read now: no run starts",
    }),
  ),
});
/** How the tables of a definition stand. */
export type Standing = Infer<typeof StandingSchema>;

/** How the files of a definition stand, and what a run would read. */
export const Status = command("status", {
  title: "Tables from Files: Status",
  description:
    "Tells how the files of an .extraction.json stand, and how much the model would read if its tables were filled now. It asks no model.",
  categories: ["Files"],
  tags: ["extractions.read"],
  expose: ["agent", "mcp"],
  access: "read",
  input: { definition: Uri },
  output: StandingSchema,
  errors: { "not-found": NotFound, "not-a-definition": NotOne },
});

// ---- what is kept ----------------------------------------------------------------------------------

/** What was answered on one text for one unit: a field of a table of one row, or a table with `each`. */
export interface Kept {
  rows: Row[];
  evidence: Placed[];
  problems: ExtractionProblem[];
  /** When (ms), by which models, and its share of what they read and wrote. */
  at: number;
  model: string;
  tokens: number;
  /** The model gave no usable answer on the text, or on a part of it: the next run asks again. */
  failed?: true;
}
/** The words behind a value, with their section in the file. */
export interface Placed extends Evidence {
  section?: string;
  page?: number;
}

/** The answers by the fingerprint of a text and of a unit. Internal to the fragment. */
export interface StoreApi {
  /** Of each text, the units (their places in `units`) with no answer. */
  missing(texts: string[], units: string[]): Promise<number[][]>;
  get(texts: string[], units: string[]): Promise<(Kept | null)[][]>;
  put(text: string, kept: [unit: string, value: Kept][]): Promise<null>;
  /** The fingerprint of the words alone behind each stored text, as known. The chain's own
   * fingerprint of a file with no heading holds its name too. */
  words(stored: string[]): Promise<(string | null)[]>;
  keepWords(known: [stored: string, words: string][]): Promise<null>;
  /** How well each search matches each text, as known: 0 to 1, null for one that was not tested. */
  scores(texts: string[], searches: string[]): Promise<(number | null)[][]>;
  score(tested: { text: string; search: string; score: number }[]): Promise<null>;
  /** A definition uses these; what it used before, and nobody else does, is dropped at `ended`. */
  use(definition: string, texts: string[], units: string[]): Promise<null>;
  /** Of each file of a definition, the text whose rows its tables have. */
  stood(definition: string): Promise<Record<string, string>>;
  stand(definition: string, texts: Record<string, string>): Promise<null>;
  /** The name of this store, for what it writes elsewhere. */
  home(): Promise<string>;
  /** The definitions that are in use. */
  used(): Promise<string[]>;
  /** Drops these definitions, and then every answer that none uses. */
  drop(definitions: string[]): Promise<null>;
  /** Forgets what failed on these texts: they are asked again. */
  forgetFailed(texts: string[], units: string[]): Promise<null>;
  /** What is kept of each definition. */
  followed(): Promise<Record<string, Followed>>;
  /** Adds to what is kept of it; `null` takes one away. */
  note(definition: string, more: { [K in keyof Followed]: Followed[K] | null }): Promise<null>;
  /** Counts what an update that nobody asked for used. */
  spend(definition: string, month: string, tokens: number): Promise<null>;
  /** Starts the job of its caller. */
  start(title: string, params: RunParams): Promise<string>;
}
export const Store = adapter<StoreApi>("store");

/** What the job is given. `auto`: nobody asked, a file changed. */
export type RunParams = {
  definition: string;
  auto?: boolean;
  /** The fingerprint of what was agreed to: the job ends when the definition asks for something else. */
  agreed?: string;
};

/** What is kept of a definition beside its answers. */
export interface Followed {
  /** What an administrator allows of a month, in tokens. */
  tokens?: number;
  /** The fingerprint of what somebody asked for who may (`agreedOf`): the definition as it was allowed,
   * or filled by hand the last time. Updates do nothing else. */
  agreed?: string;
  /** What updates that nobody asked for used in `month` (UTC, "2027-03"). */
  month?: string;
  used?: number;
  /** The job that updates by itself now. */
  job?: string;
  /** A file changed, and no job looked at it yet. */
  changed?: boolean;
  /** Why the last job stopped before its end. */
  stopped?: string;
  /** When it was last looked at for what changed (ms). */
  looked?: number;
  /** The fingerprint of what the tables were written from. */
  written?: string;
  /** The names of the tables' files that were written and can hold no mark. */
  made?: string[];
  /** Why the rows did not all reach the database. */
  unsent?: string;
}
