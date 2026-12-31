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
