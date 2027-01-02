// What a script imports of this fragment, as the TypeScript editor is told it (`ModuleTypes`): the
// part "what a script is given" of ./api.ts, word for word (tests/contract.test.ts).

import { provide } from "@statewalker/core.sdk";
import { ModuleTypes } from "@statewalker/fragment.typescript/api";

export const SCRIPT_TYPES = `/** A script's second argument: \`export default async (input, { sql, blobs, files, vars }: ScriptContext) => …\`. */
export interface ScriptContext {
  sql: ScriptSql;
  blobs: ScriptBlobs;
  files: ScriptFiles;
  /** Runs a command that the project's grant names, and answers what it answers. */
  call<T = unknown>(command: string, input?: unknown): Promise<T>;
  /** The project's variables, by name; undefined for one that is not set. A secret is given only to
   * a script whose files write its name. */
  vars: Readonly<Record<string, string | undefined>>;
  /** The project's data sources, by the names its manifest gives them. Each has what its kind has;
   * one that is not connected refuses. */
  sources: Readonly<Record<string, ScriptSource>>;
  /** The owner's language model. It refuses until the project's manifest asks for it
   * (\`"scripts": { "ai": true }\`) and an administrator allows it. */
  ai: ScriptAi;
}
/** The owner's model: its key and its name stay on the platform's side. Each request counts against
 * the project's limit, and against a visitor's where a page is answered; one past a limit refuses. */
export interface ScriptAi {
  /** What the model answers. */
  text(prompt: string, options?: AiOptions): Promise<string>;
  /** Data that fits a JSON Schema of an object (plain ones: no \`pattern\`, no \`$ref\`): what does not fit is refused. */
  data<T = Record<string, unknown>>(
    prompt: string,
    schema: Record<string, unknown>,
    options?: AiOptions,
  ): Promise<T>;
  /** An answer from documents alone: those of a folder of the project ("docs"), of a file, of a
   * collection ("papers.collection.json"), or of a data source that is a folder. */
  ask(about: string | { source: string; path?: string }, question: string): Promise<AiAnswer>;
  /** Typed rows from documents, one of each or, with \`each\`, one of each thing in them. \`files\` are
   * paths and masks in the project ("invoices/**\\/*.pdf", "!invoices/drafts") or in a data source that
   * is a folder. What was read is kept: a document is read again only when its words or the fields
   * changed, and a run that was stopped goes on where it was. */
  extract<T = Record<string, string | number | boolean | unknown[] | null>>(
    files: string | string[] | { source: string; path?: string | string[] },
    fields: AiField[],
    options?: AiExtractOptions,
  ): Promise<AiRows<T>>;
}
/** One thing to find in a document: a column of the rows. */
export interface AiField {
  /** Letters without accents, digits and "_", a letter first. */
  name: string;
  /** A decimal is given as its digits ("1234.50"), a date as "2026-03-31", a datetime with its time. */
  type: "text" | "integer" | "decimal" | "boolean" | "date" | "datetime" | "choice";
  /** What is expected: the model reads it. */
  description?: string;
  /** What a choice chooses from. */
  options?: string[];
  example?: string;
  required?: boolean;
  unit?: string;
  minimum?: number;
  maximum?: number;
  /** Of a decimal: how many digits stand after the point (2 when absent). */
  digits?: number;
  /** Any number of values instead of one. Not of a boolean. */
  list?: boolean;
}
export interface AiExtractOptions {
  /** What one row is, "one line of the invoice"; without it, a document gives one row. */
  each?: string;
  /** Told to the model for all fields. */
  about?: string;
  /** The owner's strong model confirms each yes and helps where the checks fail: dearer. */
  larger?: boolean;
}
export interface AiRows<T> {
  /** A value that the document does not say is null. \`_file\` is the document's path. */
  rows: (T & { _file: string })[];
  /** What could not be read or did not pass the checks. */
  problems: { file: string; field?: string; message: string }[];
  /** How many documents are left out, as some members of the project may not read them. */
  leftOut: number;
}
export interface AiOptions {
  /** Instructions, which come before the prompt. */
  system?: string;
  /** \`strong\`, the default, writes and reasons; \`fast\` is for many small requests. */
  use?: "fast" | "strong";
  /** The longest answer, in tokens: 4096 by default. */
  maxTokens?: number;
}
export interface AiAnswer {
  /** With [1], [2]… after what each source says; empty when nothing there matches. */
  text: string;
  /** What it cites, in the order of those numbers. */
  sources: {
    /** The file, by its path in the project, or in the data source \`source\`. */
    path: string;
    source?: string;
    title: string;
    snippet: string;
    /** Its place: lines, a page, a slide, a second of a recording, or rows of a sheet. */
    startLine?: number;
    endLine?: number;
    page?: number;
    slide?: number;
    time?: number;
    sheet?: string;
    startRow?: number;
    endRow?: number;
  }[];
}
/** A data source: its key and its address stay on the platform's side. */
export interface ScriptSource {
  /** Of a web service: \`path\` under its address, with its key added. */
  fetch(path?: string, init?: RequestInit): Promise<Response>;
  /** Of a database: a statement and its values, or a template whose parts are values, in the
   * database's own SQL. It answers the rows. */
  sql: ScriptQuery;
  /** Of a folder. */
  read: ScriptFiles["read"];
  list: ScriptFiles["list"];
  write: ScriptFiles["write"];
  delete: ScriptFiles["delete"];
}
/** The project's files, by their paths in it ("notes/today.md"); no name that begins with a dot.
 * Writing and deleting take the project's grant. */
export interface ScriptFiles {
  /** The file as a \`Response\` (\`.text()\`, \`.json()\`, \`.arrayBuffer()\`), undefined for none. */
  read(path: string): Promise<Response | undefined>;
  write(
    path: string,
    value: string | ArrayBuffer | ArrayBufferView | Blob | Response,
  ): Promise<void>;
  /** Whether there was one. */
  delete(path: string): Promise<boolean>;
  /** What a folder holds, the project's by default. */
  list(folder?: string): Promise<{ name: string; path: string; folder: boolean; size?: number }[]>;
}
type SqlRow = Record<string, unknown>;
export interface ScriptQuery {
  <T = SqlRow>(statement: string, ...values: unknown[]): Promise<T[]>;
  <T = SqlRow>(statement: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
}
/** The project's SQLite database. A statement and its values (\`?\`), or a template whose parts are
 * values: \`\` sql\`select * from notes where id = \${id}\` \`\`. It answers the rows. */
export interface ScriptSql extends ScriptQuery {
  /** Several statements, each with its values, applied whole or not at all; the rows of each. */
  batch(statements: (string | [statement: string, ...values: unknown[]])[]): Promise<SqlRow[][]>;
}
/** The project's blobs: bytes or texts by key. */
export interface ScriptBlobs {
  /** The blob as a \`Response\` (\`.text()\`, \`.json()\`, \`.arrayBuffer()\`), undefined for none. */
  get(key: string): Promise<Response | undefined>;
  put(key: string, value: string | ArrayBuffer | ArrayBufferView | Blob | Response): Promise<void>;
  /** Whether there was one. */
  delete(key: string): Promise<boolean>;
  list(prefix?: string): Promise<{ key: string; size: number; at: number }[]>;
}
`;

export const scriptTypes = () =>
  provide(ModuleTypes, {
    level: "workspace",
    create: () => ({
      package: "@statewalker/fragment.scripts",
      files: () => ({
        "package.json": JSON.stringify({
          name: "@statewalker/fragment.scripts",
          version: "0.0.0",
          type: "module",
          exports: { "./api": { types: "./api.d.ts" } },
        }),
        "api.d.ts": SCRIPT_TYPES,
      }),
    }),
  });
