// The fragment's server part, the package's `./server` entry: keeps the text recognized so far, by
// the content of each file, and the files that wait; reads their pictures in a Worker of its own,
// which the host's Worker Loader loads (`bindings: { loader: true }`), as Tesseract can't be
// interrupted. Tesseract and its languages are files the application ships (scripts/ship-ocr.ts):
// nothing is downloaded, and no picture leaves the host.

import {
  defineServer,
  type ServerContext,
  type ServerOf,
  type ShippedFiles,
  type SqlStorage,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { RecognizedPage } from "./api.js";
import reader, { id } from "./generated/reader.js";
import { type Answer, type Ask, LIMITS } from "./limits.js";
import { inTurn } from "./turns.js";
import { RecognizeFlow } from "./workflow.js";

/** The version of what is kept: raised when pages would be read otherwise. */
const VERSION = 1;
/** So often a page is tried whose Worker ended. */
const TRIES = 3;
/** How long a call waits for its turn, and how long a turn may last beyond the Worker's time. */
const WAIT = 5 * 60_000;
const GRACE = 5_000;
const MANIFEST = "manifest.json";

/** A file to read: its content's hash instead of its bytes. */
export interface Wanted {
  uri: string;
  hash: string;
  kind: Ask["kind"];
  pages: number[];
}
/** What there is of it. `job`: the one that was started for the files that wait. */
export type Found = { pages: RecognizedPage[]; pending: boolean; job?: string } | undefined;
/** The file whose turn it is, by any of its addresses; `read`: all its pages are, and it is to be
 * told of. `left`: the pages that wait, of all files. */
export interface Turn {
  key: string;
  uris: string[];
  read: boolean;
  left: number;
}

/** The server part as the fragment's runtime half calls it. */
export interface RecognizerApi {
  find(wanted: Wanted): Promise<Found>;
  start(title: string, ended?: string): Promise<null>;
  turn(): Promise<Turn | null>;
  read(key: string, bytes: Uint8Array, limits?: Partial<typeof LIMITS>): Promise<number>;
  told(key: string): Promise<null>;
  later(key: string): Promise<null>;
  waits(): Promise<{ job?: string } | null>;
  forget(uri: string, key: string): Promise<null>;
}

/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
type Loaded = ReturnType<NonNullable<ServerContext["loader"]>["get"]> & {
  dispose?(): void;
  [Symbol.dispose]?(): void;
};

// ---- what is kept ----

const ready = new WeakSet<SqlStorage>();
/** Runs SQL on the fragment's tables: `file`, by its content; `address`, where it is; `page`. */
function tables(storage: SqlStorage) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS file (key TEXT PRIMARY KEY, kind TEXT NOT NULL,
      language TEXT, alone INTEGER NOT NULL DEFAULT 0,
      ended INTEGER NOT NULL DEFAULT 0, later INTEGER NOT NULL DEFAULT 0, told INTEGER NOT NULL DEFAULT 0)`);
    sql(`CREATE TABLE IF NOT EXISTS address (uri TEXT NOT NULL, key TEXT NOT NULL,
      PRIMARY KEY (uri, key))`);
    sql(`CREATE TABLE IF NOT EXISTS page (key TEXT NOT NULL, page INTEGER NOT NULL,
      paragraphs TEXT, PRIMARY KEY (key, page))`);
    ready.add(storage);
  }
  return sql;
}
type Sql = ReturnType<typeof tables>;

/** Forgets the files that are nowhere any more. */
function tidy(sql: Sql) {
  sql("DELETE FROM file WHERE key NOT IN (SELECT key FROM address)");
  sql("DELETE FROM page WHERE key NOT IN (SELECT key FROM file)");
}
const waiting = (sql: Sql, key?: string) =>
  Number(
    (key
      ? sql("SELECT count(*) AS n FROM page WHERE paragraphs IS NULL AND key = ?", key)
      : sql("SELECT count(*) AS n FROM page WHERE paragraphs IS NULL"))[0]?.n ?? 0,
  );

// ---- what the application ships ----

const shippedBy = new WeakMap<ShippedFiles, Promise<string[]>>();
/** The languages the application ships; none when it ships nothing. */
function languagesOf(shipped: ShippedFiles): Promise<string[]> {
  let languages = shippedBy.get(shipped);
  if (!languages) {
    languages = shipped
      .read(MANIFEST)
      .then((bytes) => (bytes ? JSON.parse(new TextDecoder().decode(bytes)).languages : []));
    shippedBy.set(shipped, languages);
    // a failed read is tried again
    languages.catch(() => shippedBy.delete(shipped));
  }
  return languages;
}
async function shippedFile(shipped: ShippedFiles, name: string): Promise<Uint8Array> {
  const bytes = await shipped.read(name);
  if (!bytes) throw new Error(`The application ships no ${name} for text recognition`);
  return bytes;
}

// ---- the Worker ----

/** Reads some pages of the file in `bytes`. `none`: they can't be read, or not in time; `ended`: the
 * Worker did, out of memory or with its host, which may be stopping. */
async function readAlone(
  { loader, shipped }: { loader: NonNullable<ServerContext["loader"]>; shipped: ShippedFiles },
  bytes: Uint8Array,
  ask: Pick<Ask, "kind" | "pages"> & { language?: string },
  limits: typeof LIMITS,
): Promise<Answer | "none" | "ended"> {
  // before the Worker's time starts, and its failures are not the file's
  const names = ask.language ? [ask.language] : await languagesOf(shipped);
  const models = await Promise.all(names.map((l) => shippedFile(shipped, `${l}.traineddata`)));
  const tesseract = await shippedFile(shipped, "tesseract-core.wasm");
  const body = new Uint8Array(models.reduce((sum, m) => sum + m.length, bytes.length));
  let at = 0;
  for (const part of [bytes, ...models]) {
    body.set(part, at);
    at += part.length;
  }
  const header = (share: number): Ask => ({
    kind: ask.kind,
    pages: ask.pages,
    size: bytes.length,
    languages: names.map((name, i) => [name, models[i]?.length ?? 0]),
    share,
  });

  let worker: Loaded | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // under one name, as org.statewalker.pdf's reader: CellB loads it anew once it is ended
    const its = loader.get(
      id,
      () =>
        ({
          compatibilityDate: "2026-02-24",
          mainModule: "reader.js",
          modules: { "reader.js": reader, "tesseract-core.wasm": { wasm: tesseract } },
          globalOutbound: null,
          limits: { cpuMs: limits.time },
        }) as never,
    ) as Loaded;
    worker = its;
    // a host that can't end a Worker (workerd) may run it on the server's own thread: a page at a
    // time then, and the server answers others in between
    const share = its.dispose || its[Symbol.dispose] ? limits.share : 0;
    const answer = (async (): Promise<Answer | "none"> => {
      const response = await its.getEntrypoint().fetch("http://ocr/", {
        method: "POST",
        headers: { "x-ask": JSON.stringify(header(share)) },
        body: body as BodyInit,
      });
      const text = await response.text();
      if (response.ok) return JSON.parse(text);
      console.warn(`org.statewalker.ocr: pictures were not read: ${text.slice(0, 300)}`);
      return "none";
    })();
    // its Worker is ended with the call still open
    answer.catch(() => undefined);
    const late = new Promise<"none">((resolve) => {
      timer = setTimeout(() => resolve("none"), limits.time);
    });
    return await Promise.race([answer, late]);
  } catch {
    return "ended";
  } finally {
    clearTimeout(timer);
    if (worker?.dispose) worker.dispose();
    else worker?.[Symbol.dispose]?.();
  }
}

/** Its stored state: the job started last for the files that wait, until it finds none. */
const state = { job: s.string() };
/** The jobs being started: several files are read at once, and one job is for all. */
const starting = new WeakMap<SqlStorage, Promise<null>>();
type Ctx = ServerContext<typeof state>;

const methods = {
  /** The text of a file's pictures as far as it is known; what is not waits from now on.
   * Undefined where nothing can be recognized. */
  async find({ loader, shipped, jobs, storage, state }: Ctx, wanted: Wanted): Promise<Found> {
    if (!loader || !shipped || !jobs) return undefined;
    const languages = await languagesOf(shipped);
    if (!languages.length) return undefined;
    const sql = tables(storage);
    const { uri, kind } = wanted;
    const key = [wanted.hash, kind, languages.join("+"), VERSION].join(":");
    // the file as it was before is there no more
    if (sql("SELECT 1 FROM address WHERE uri = ? AND key <> ?", uri, key).length) {
      sql("DELETE FROM address WHERE uri = ? AND key <> ?", uri, key);
      tidy(sql);
    }
    sql("INSERT OR IGNORE INTO address (uri, key) VALUES (?, ?)", uri, key);
    if (!sql("SELECT 1 FROM file WHERE key = ?", key).length) {
      sql("INSERT INTO file (key, kind) VALUES (?, ?)", key, kind);
      for (const page of wanted.pages.slice(0, LIMITS.pages))
        sql("INSERT OR IGNORE INTO page (key, page) VALUES (?, ?)", key, page);
    }
    const pages = sql(
      "SELECT page, paragraphs FROM page WHERE key = ? AND paragraphs IS NOT NULL ORDER BY page",
      key,
    ).map((r): RecognizedPage => [Number(r.page), JSON.parse(String(r.paragraphs))]);
    const job = state.get("job");
    return { pages, pending: waiting(sql, key) > 0, ...(job ? { job } : {}) };
  },

  /** Starts the job for the files that wait, unless one runs: `ended` is one that does not. */
  async start({ jobs, state, storage }: Ctx, title: string, ended?: string): Promise<null> {
    const under = starting.get(storage);
    if (under) return under;
    const job = state.get("job");
    if (!jobs || (job && job !== ended)) return null;
    const start = jobs.start(RecognizeFlow, { title, params: null }).then((id) => {
      state.put("job", id);
      return null;
    });
    starting.set(storage, start);
    try {
      return await start;
    } finally {
      starting.delete(storage);
    }
  },

  /** Whether files wait, and the job started last for them. */
  waits({ storage, state }: Ctx): { job?: string } | null {
    if (!tables(storage)("SELECT 1 FROM file WHERE told = 0 LIMIT 1").length) return null;
    const job = state.get("job");
    return job ? { job } : {};
  },

  /** The file whose turn it is: one that was read and not told of first, so that a host that
   * restarts between the two still tells; those put off come last. None waits: the job ends, and the next file starts another. */
  turn({ storage, state }: Ctx): Turn | null {
    const sql = tables(storage);
    const key = sql(
      `SELECT key FROM file WHERE told = 0
       ORDER BY later, key IN (SELECT key FROM page WHERE paragraphs IS NULL), rowid LIMIT 1`,
    )[0]?.key;
    if (key === undefined) {
      state.delete("job");
      return null;
    }
    const uris = sql("SELECT uri FROM address WHERE key = ? ORDER BY uri", key);
    return {
      key: String(key),
      uris: uris.map((r) => String(r.uri)),
      read: !waiting(sql, String(key)),
      left: waiting(sql),
    };
  },

  /** Reads some of the pages of file `key` that wait. When its Worker gives no answer, they are
   * read one by one, and one that gives none by itself is left without text: at once when it can't be
   * read, after a few tries when the Worker ended. Answers how many. */
  async read(
    { loader, shipped, storage }: Ctx,
    key: string,
    bytes: Uint8Array,
    limits: Partial<typeof LIMITS> = {},
  ): Promise<number> {
    if (!loader || !shipped) throw new Error("This host recognizes no text");
    const sql = tables(storage);
    const its = { ...LIMITS, ...limits };
    const done = await inTurn(
      its.time + GRACE,
      async () => {
        // as it stands now that its turn has come
        const file = sql("SELECT kind, language, alone, ended FROM file WHERE key = ?", key)[0];
        const pages = sql(
          "SELECT page FROM page WHERE key = ? AND paragraphs IS NULL ORDER BY page",
          key,
        ).map((r) => Number(r.page));
        if (!file || !pages.length) return undefined;
        const alone = Number(file.alone) > 0 || pages.length === 1;
        const answer = await readAlone(
          { loader, shipped },
          bytes,
          {
            kind: file.kind as Ask["kind"],
            pages: alone ? pages.slice(0, 1) : pages,
            ...(file.language ? { language: String(file.language) } : {}),
          },
          its,
        );
        return { file, pages, alone, answer };
      },
      WAIT,
    );
    // it is read already, or others take long: the job's next step asks again
    if (!done) return 0;
    const { file, pages, alone, answer } = done;
    const keep = (page: number, paragraphs: string[]) =>
      sql(
        "UPDATE page SET paragraphs = ? WHERE key = ? AND page = ?",
        JSON.stringify(paragraphs),
        key,
        page,
      );
    if (typeof answer === "object") {
      for (const [page, paragraphs] of answer.pages) keep(page, paragraphs);
      if (answer.language) sql("UPDATE file SET language = ? WHERE key = ?", answer.language, key);
      sql("UPDATE file SET ended = 0, later = 0 WHERE key = ?", key);
      return answer.pages.length;
    }
    if (!alone) {
      sql("UPDATE file SET alone = 1 WHERE key = ?", key);
      return 0;
    }
    if (answer === "ended" && Number(file.ended) < TRIES - 1) {
      sql("UPDATE file SET ended = ended + 1 WHERE key = ?", key);
      // the job's step is tried again a little later, on the host as it is then
      throw new Error("The Worker that recognizes text ended");
    }
    keep(pages[0] as number, []);
    sql("UPDATE file SET ended = 0 WHERE key = ?", key);
    return 1;
  },

  /** Who asked for the file `key` was told that its text is known. */
  told({ storage }: Ctx, key: string): null {
    tables(storage)("UPDATE file SET told = 1 WHERE key = ?", key);
    return null;
  },

  /** The file `key` can't be read now, or not be told of: the others go first. */
  later({ storage }: Ctx, key: string): null {
    tables(storage)("UPDATE file SET later = later + 1 WHERE key = ?", key);
    return null;
  },

  /** The file `key` is not at `uri`, or not as it was. */
  forget({ storage }: Ctx, uri: string, key: string): null {
    const sql = tables(storage);
    sql("DELETE FROM address WHERE uri = ? AND key = ?", uri, key);
    tidy(sql);
    return null;
  },
} satisfies ServerOf<RecognizerApi, typeof state>;

/** Its Workflow by name: the name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { state, workflows: { recognize: RecognizeFlow } });
