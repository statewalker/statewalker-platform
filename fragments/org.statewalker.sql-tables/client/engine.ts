// The page's side of its engine: one worker per file opened. DuckDB is served by the application,
// beside the page's other files, and loaded when the first file is opened.

import type { SqlAnswer, TableInfo } from "../src/api.js";
import type { Format, Params, TableFile } from "../src/engine/database.js";
import type { Asked, Told } from "../src/engine/page-worker.js";

/** The engine's files, as the page's build names them. */
const URLS: Record<string, string> = {
  "duckdb.wasm": String(new URL("../src/generated/duckdb.wasm", import.meta.url)),
  "trampolines.wasm": String(new URL("../src/generated/trampolines.wasm", import.meta.url)),
  "parquet.wasm": String(new URL("../src/generated/parquet.wasm", import.meta.url)),
  "excel.wasm": String(new URL("../src/generated/excel.wasm", import.meta.url)),
  "json.wasm": String(new URL("../src/generated/json.wasm", import.meta.url)),
};
/** How long a query may take to hear that it is stopped (ms). */
const HEARS = 1500;

export class EngineProblem extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
export interface Opened {
  tables: TableInfo[];
  functions: string[];
}
export type GivenFile = TableFile;

type Question = Asked extends infer A ? (A extends { id: number } ? Omit<A, "id"> : never) : never;

export class PageEngine {
  #worker: Worker | undefined;
  #waiting = new Map<number, { done(value: unknown): void; failed(e: Error): void }>();
  #last = 0;
  #turn = 0;
  #querying: Promise<unknown> | undefined;
  #given: readonly GivenFile[] | undefined;
  /** DuckDB ended while it ran, for want of memory: the next question opens the files again. */
  #broken = false;

  /** The tables of `files`. */
  open(files: readonly GivenFile[]): Promise<Opened> {
    this.#given = files;
    this.close();
    const worker = new Worker(new URL("./engine-worker.js", import.meta.url), { type: "module" });
    this.#worker = worker;
    this.#broken = false;
    worker.onmessage = ({ data }: MessageEvent<Told>) => {
      const waits = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if ("problem" in data) {
        this.#broken ||= !!data.problem.broken;
        waits?.failed(new EngineProblem(data.problem.code, data.problem.message));
      } else waits?.done(data.value);
    };
    worker.onerror = (e) => this.#fail(new EngineProblem("engine", e.message || "worker"));
    return this.#ask({ open: { files: [...files], urls: URLS } }) as Promise<Opened>;
  }

  /** The rows of a query, with values for its `$name`s; one that still runs is ended for it. */
  query(sql: string, rows: number, params?: Params): Promise<SqlAnswer> {
    return this.#one({
      query: { sql, rows, ...(params && { params }) },
    }) as Promise<SqlAnswer>;
  }
  /** All rows of a query as a file's bytes; what runs is ended for it. */
  save(sql: string, format: Format): Promise<Uint8Array> {
    return this.#one({ save: { sql, format } }) as Promise<Uint8Array>;
  }

  async #one(question: Question): Promise<unknown> {
    const turn = ++this.#turn;
    await this.stop();
    if (turn === this.#turn && this.#broken && this.#given) await this.open(this.#given);
    // another was asked meanwhile
    if (turn !== this.#turn) throw new EngineProblem("stopped", "");
    const answer = this.#ask(question);
    this.#querying = answer;
    return answer;
  }

  /** Ends what runs: asked to, then with its worker, whose tables are read again. */
  async stop(): Promise<void> {
    const running = this.#querying;
    if (!running) return;
    this.#worker?.postMessage({ stop: true } satisfies Asked);
    let ended = false;
    await Promise.race([
      running.then(
        () => (ended = true),
        () => (ended = true),
      ),
      new Promise((next) => setTimeout(next, HEARS)),
    ]);
    if (this.#querying === running) this.#querying = undefined;
    if (!ended && this.#given) {
      this.#fail(new EngineProblem("stopped", ""));
      await this.open(this.#given);
    }
  }

  close(): void {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#fail(new EngineProblem("stopped", ""));
  }

  #fail(e: Error) {
    const waiting = [...this.#waiting.values()];
    this.#waiting.clear();
    for (const { failed } of waiting) failed(e);
  }

  #ask(question: Question): Promise<unknown> {
    const id = ++this.#last;
    return new Promise((done, failed) => {
      if (!this.#worker) return failed(new EngineProblem("stopped", ""));
      this.#waiting.set(id, { done, failed });
      this.#worker.postMessage({ id, ...question });
    });
  }
}
