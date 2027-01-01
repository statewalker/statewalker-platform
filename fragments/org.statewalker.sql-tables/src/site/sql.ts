// What a page of a built site asks in SQL: `sql.js` of the site (scripts/site.ts), which is small. The
// engine, beside it, is loaded when a cell asks its first query, and never for a saved answer. Nothing
// here asks another server.

import type { TableFile } from "../engine/database.js";
import type { Asked, Told } from "../engine/page-worker.js";
import { type AnswerLike, type Rows, rowsOf } from "./rows.js";

/** A file of the site and the tables that are of it; `problem`: why the site has none. */
export interface PageFile extends Pick<TableFile, "name" | "tables" | "problem"> {
  /** Its address from the page. */
  at?: string;
}
/** notebook-kit's `sql`, which joins the pieces of a query. */
type Sql = (
  strings: readonly string[],
  ...params: unknown[]
) => { flat(dialect: string): { strings: string[]; params: unknown[] } };

/** The most rows a cell takes: more are a mistake, and would stop the page. */
const MOST = 1_000_000;

const ENGINE = Object.fromEntries(
  ["duckdb", "trampolines", "parquet", "excel", "json"].map((name) => [
    `${name}.wasm`,
    new URL(`./${name}.wasm.gzip`, import.meta.url).href,
  ]),
);

type Question = Asked extends infer A ? (A extends { id: number } ? Omit<A, "id"> : never) : never;

class Client {
  readonly dialect = "duckdb";
  readonly #files: () => Promise<TableFile[]>;
  readonly #sql: Sql;
  readonly #waiting = new Map<number, { done(value: unknown): void; failed(e: Error): void }>();
  #worker: Promise<Worker> | undefined;
  #last = 0;

  constructor(files: () => Promise<TableFile[]>, sql: Sql) {
    this.#files = files;
    this.#sql = sql;
  }

  /** A cell's query: what stands in ${…} is bound, never written into the text. */
  async sql(strings: readonly string[], ...params: unknown[]): Promise<Rows> {
    const flat = this.#sql.call(null, strings, ...params).flat(this.dialect);
    const [first = "", ...rest] = flat.strings;
    const text = rest.reduce((said, piece, i) => `${said}$p${i + 1}${piece}`, first);
    return this.query(
      text,
      Object.fromEntries(flat.params.map((value, i) => [`p${i + 1}`, value])),
    );
  }
  /** `params`: values by the names a query leaves open, { room: "Kitchen" } for `$room`; or in
   * their order, for each `?`. */
  async query(
    sql: string,
    params: Readonly<Record<string, unknown>> | readonly unknown[] = {},
  ): Promise<Rows> {
    if (Array.isArray(params)) return this.sql(sql.split("?"), ...params);
    const given = Object.entries(params).map(([name, value]) => [name, value ?? null]);
    const query = {
      sql: sql.replace(/[\s;]+$/, ""),
      rows: MOST,
      ...(given.length && { params: Object.fromEntries(given) }),
    };
    const answer = (await this.#ask({ query } as Question)) as AnswerLike & { more: boolean };
    if (answer.more)
      throw new Error(`The query answers more than ${MOST.toLocaleString("en")} rows`);
    return rowsOf(answer);
  }
  async queryRow(sql: string, params?: Readonly<Record<string, unknown>> | readonly unknown[]) {
    return (await this.query(sql, params))[0] ?? null;
  }
  async describeTables() {
    return (await this.query("show tables")).map(({ name }) => ({ name }));
  }

  async #start(): Promise<Worker> {
    const files = await this.#files();
    const worker = new Worker(new URL("./engine.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Told>) => {
      const waits = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if ("problem" in data)
        waits?.failed(new Error(data.problem.message || `The query failed: ${data.problem.code}`));
      else waits?.done(data.value);
    };
    worker.onerror = (e) => {
      const failed = new Error(e.message || "The SQL engine did not start");
      for (const waits of this.#waiting.values()) waits.failed(failed);
      this.#waiting.clear();
    };
    await this.#send(worker, { open: { files, urls: ENGINE } });
    return worker;
  }
  #send(worker: Worker, question: Question): Promise<unknown> {
    const id = ++this.#last;
    return new Promise((done, failed) => {
      this.#waiting.set(id, { done, failed });
      worker.postMessage({ id, ...question });
    });
  }
  async #ask(question: Question): Promise<unknown> {
    this.#worker ??= this.#start();
    return this.#send(await this.#worker, question);
  }
}

/** The tables of a page's folder, or of the database a cell names, whose files are at `page`. */
export const database = (files: readonly PageFile[], page: string, sql: Sql) =>
  new Client(
    () =>
      Promise.all(
        files.map(async ({ at, ...file }): Promise<TableFile> => {
          if (at === undefined) return file;
          const answer = await fetch(new URL(at, page));
          if (answer.status === 404) return { ...file, problem: "not-found" };
          if (!answer.ok) throw new Error(`${file.name}: ${answer.status} ${answer.statusText}`);
          return { ...file, bytes: new Uint8Array(await answer.arrayBuffer()) };
        }),
      ),
    sql,
  );

/** The answer that a cell's query had when the site was built, whatever is asked. */
export const saved = (at: string, page: string) => ({
  dialect: "duckdb",
  async sql(): Promise<Rows> {
    const answer = await fetch(new URL(at, page));
    if (!answer.ok) throw new Error(`The saved answer is not there: ${answer.status}`);
    return rowsOf(await answer.json());
  },
});

/** What a cell gives as a table: a file of the notebook's, or rows. */
type Given =
  | { name: string; arrayBuffer(): Promise<ArrayBuffer> }
  | readonly Record<string, unknown>[];

/** Observable's `DuckDBClient`, on the site's own engine: `DuckDBClient.of({ days, sales: file })`. */
export const clientOf = (sql: Sql) => ({
  of: async (sources: Record<string, Given | Promise<Given>> = {}) =>
    new Client(
      () =>
        Promise.all(
          Object.entries(sources).map(async ([name, given]): Promise<TableFile> => {
            const source = await given;
            if (Array.isArray(source)) {
              const lines = source.map((row) => JSON.stringify(row)).join("\n");
              const bytes = new TextEncoder().encode(lines);
              return { name: `${name}.jsonl`, bytes, tables: [{ name }] };
            }
            if (typeof source !== "object" || !("arrayBuffer" in source))
              throw new Error(`"${name}" is no table here: give a file, or an array of rows`);
            const bytes = new Uint8Array(await source.arrayBuffer());
            // the tabs of an Excel file are tables of their own names
            const tabs = /\.xls[xm]$/i.test(source.name);
            return { name: source.name, bytes, ...(!tabs && { tables: [{ name }] }) };
          }),
        ),
      sql,
    ),
});
