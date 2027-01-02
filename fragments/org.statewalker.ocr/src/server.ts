// The fragment's server part, the package's `./server` entry: keeps the text recognized so far, by
// the content of each file, and the files that wait. It takes the pictures out of a file one after
// the other, and has each recognized by one of a few instances of its own, its lanes: Durable
// Objects, so that several pages are read at once and none holds more than one (workers.ts).

import {
  defineServer,
  type ServerContext,
  type ServerOf,
  type ShippedFiles,
  type SqlStorage,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { PlacedPage, RecognizedPage } from "./api.js";
import { type Answer, type Extract, LIMITS, type Limits } from "./limits.js";
import type { Gray } from "./pixels.js";
import { type PlacedLine, placed } from "./places.js";
import { type LentFile, StorageFailed } from "./ranges.js";
import { extract, type Failure, recognize } from "./workers.js";
import { RecognizeFlow } from "./workflow.js";

/** The version of what is kept: raised when pages would be read otherwise. */
const VERSION = 1;
/** So often a page is tried whose Worker ended. */
const TRIES = 3;
const MANIFEST = "manifest.json";

/** A file to read: its content's hash instead of its bytes. */
export interface Wanted {
  uri: string;
  hash: string;
  kind: Extract["kind"];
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
  /** The languages it recognizes here; none where it can't run. */
  languages(): Promise<string[]>;
  find(wanted: Wanted): Promise<Found>;
  /** As `find`, with the places of the lines: pages read before they were kept are read again. */
  prepare(wanted: Wanted): Promise<{ waiting: number; job?: string } | undefined>;
  places(wanted: Wanted): Promise<PlacedPage[]>;
  start(title: string, ended?: string): Promise<null>;
  turn(): Promise<Turn | null>;
  /** `away`: the file's storage failed. */
  read(key: string, file: LentFile, limits?: Partial<Limits>): Promise<number | "away">;
  told(key: string): Promise<null>;
  later(key: string): Promise<null>;
  waits(): Promise<{ job?: string } | null>;
  forget(uri: string, key: string): Promise<null>;
}

/** What a lane does: it keeps nothing. */
interface LaneApi {
  recognize(
    picture: Gray,
    languages: string[],
    limits?: Partial<Limits>,
  ): Promise<Answer | Failure>;
}

// ---- what is kept ----

const ready = new WeakSet<SqlStorage>();
/** Runs SQL on the fragment's tables: `file`, by its content; `address`, where it is; `page`. */
function tables(storage: SqlStorage) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS file (key TEXT PRIMARY KEY, kind TEXT NOT NULL,
      language TEXT, alone INTEGER, bad INTEGER NOT NULL DEFAULT 0,
      ended INTEGER NOT NULL DEFAULT 0, later INTEGER NOT NULL DEFAULT 0, told INTEGER NOT NULL DEFAULT 0)`);
    sql(`CREATE TABLE IF NOT EXISTS address (uri TEXT NOT NULL, key TEXT NOT NULL,
      PRIMARY KEY (uri, key))`);
    sql(`CREATE TABLE IF NOT EXISTS page (key TEXT NOT NULL, page INTEGER NOT NULL,
      paragraphs TEXT, lines TEXT, PRIMARY KEY (key, page))`);
    // one made before the places of lines were kept
    if (!/\blines\b/.test(String(sql("SELECT sql FROM sqlite_master WHERE name = 'page'")[0]?.sql)))
      sql("ALTER TABLE page ADD COLUMN lines TEXT");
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

// ---- whether its lanes run beside it ----

/** A host that runs loaded Workers on the server's own thread, as a workerd one runs oneself does,
 * answers nobody while a picture is read, and gains nothing from lanes. No host says so, but there
 * no timer fires meanwhile. Undefined until a picture took long enough to tell. */
let beside: boolean | undefined;
const TICK = 50;
const TELLS = 250;
/** How long such a host is left to the others after each page. */
const REST = 500;

async function watched<T>(work: Promise<T>): Promise<T> {
  const start = Date.now();
  let [last, longest] = [start, 0];
  const tick = () => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  };
  const timer = setInterval(tick, TICK);
  try {
    return await work;
  } finally {
    clearInterval(timer);
    tick();
    if (last - start > TELLS) beside = longest < (last - start) / 2;
  }
}

// ---- its methods ----

const keyOf = ({ hash, kind }: Wanted, languages: string[]) =>
  [hash, kind, languages.join("+"), VERSION].join(":");

/** The file's key, its pages waiting when it is new; undefined where nothing can be recognized. */
async function known({ loader, shipped, jobs, storage }: Ctx, wanted: Wanted) {
  if (!loader || !shipped || !jobs) return undefined;
  const languages = await languagesOf(shipped);
  if (!languages.length) return undefined;
  const sql = tables(storage);
  const { uri, kind } = wanted;
  const key = keyOf(wanted, languages);
  // the file as it was before is there no more
  if (sql("SELECT 1 FROM address WHERE uri = ? AND key <> ?", uri, key).length) {
    sql("DELETE FROM address WHERE uri = ? AND key <> ?", uri, key);
    tidy(sql);
  }
  sql("INSERT OR IGNORE INTO address (uri, key) VALUES (?, ?)", uri, key);
  if (!sql("SELECT 1 FROM file WHERE key = ?", key).length) {
    sql("INSERT INTO file (key, kind) VALUES (?, ?)", key, kind);
    waits(sql, key, wanted.pages);
  }
  return { sql, key };
}

/** Has pages wait that the file is not known to have. */
function waits(sql: Sql, key: string, pages: number[]) {
  for (const page of pages.slice(0, LIMITS.pages))
    sql("INSERT OR IGNORE INTO page (key, page) VALUES (?, ?)", key, page);
}

/** Its stored state: the job started last for the files that wait, until it finds none. */
const state = { job: s.string() };
/** The jobs being started: several files are read at once, and one job is for all. */
const starting = new WeakMap<SqlStorage, Promise<null>>();
type Ctx = ServerContext<typeof state>;

const methods = {
  languages: async ({ loader, shipped, jobs }: Ctx): Promise<string[]> =>
    loader && shipped && jobs ? languagesOf(shipped) : [],
  /** The text of a file's pictures as far as it is known; what is not waits from now on.
   * Undefined where nothing can be recognized. */
  async find(ctx: Ctx, wanted: Wanted): Promise<Found> {
    const its = await known(ctx, wanted);
    if (!its) return undefined;
    const { sql, key } = its;
    const pages = sql(
      "SELECT page, paragraphs FROM page WHERE key = ? AND paragraphs IS NOT NULL ORDER BY page",
      key,
    ).map((r): RecognizedPage => [Number(r.page), JSON.parse(String(r.paragraphs))]);
    const job = ctx.state.get("job");
    return { pages, pending: waiting(sql, key) > 0, ...(job ? { job } : {}) };
  },

  async prepare(ctx: Ctx, wanted: Wanted): ReturnType<RecognizerApi["prepare"]> {
    const its = await known(ctx, wanted);
    if (!its) return undefined;
    const { sql, key } = its;
    waits(sql, key, wanted.pages);
    sql("UPDATE page SET paragraphs = NULL WHERE key = ? AND lines IS NULL", key);
    const count = waiting(sql, key);
    if (count) sql("UPDATE file SET told = 0 WHERE key = ?", key);
    const job = ctx.state.get("job");
    return { waiting: count, ...(job ? { job } : {}) };
  },

  async places({ shipped, storage }: Ctx, wanted: Wanted): Promise<PlacedPage[]> {
    if (!shipped) return [];
    const key = keyOf(wanted, await languagesOf(shipped));
    const sql = tables(storage);
    return wanted.pages.flatMap((page): PlacedPage[] => {
      const lines = sql("SELECT lines FROM page WHERE key = ? AND page = ?", key, page)[0]?.lines;
      return lines ? [[page, JSON.parse(String(lines))]] : [];
    });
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

  /** Reads some of the pages of file `key` that wait, a few at once. One that gives no answer is read
   * by itself next, and is left without text when it gives none then: at once when it can't be
   * read, after a few tries when its Worker ended. After a few such pages the rest of the file is
   * given up. Answers how many. */
  async read(
    ctx: Ctx,
    key: string,
    lent: LentFile,
    limits: Partial<Limits> = {},
  ): Promise<number | "away"> {
    const { loader, shipped } = ctx;
    if (!loader || !shipped) throw new Error("This host recognizes no text");
    const sql = tables(ctx.storage);
    const its = { ...LIMITS, ...limits };
    const file = sql("SELECT kind, language, alone, bad, ended FROM file WHERE key = ?", key)[0];
    const pages = sql(
      "SELECT page FROM page WHERE key = ? AND paragraphs IS NULL ORDER BY page",
      key,
    ).map((r) => Number(r.page));
    if (!file || !pages.length) return 0;
    /** The page read by itself. */
    const alone = pages.length === 1 ? pages[0] : (file.alone as number | null);
    let languages = file.language ? [String(file.language)] : await languagesOf(shipped);

    let count = 0;
    const keep = (page: number, paragraphs: string[], lines: PlacedLine[] = []) => {
      sql(
        "UPDATE page SET paragraphs = ?, lines = ? WHERE key = ? AND page = ?",
        JSON.stringify(paragraphs),
        JSON.stringify(lines),
        key,
        page,
      );
      count++;
    };
    /** Why a page was not read, the first of them. */
    let failure: { page: number; why: Failure } | undefined;
    /** The pages the extractor is done with; and when it gave the first picture of the next one. */
    let given = 0;
    let since: number | undefined;
    /** The lanes at work, each until its picture is read. */
    const lanes = new Map<number, Promise<void>>();
    const free = async (at: number) => {
      while (lanes.size >= at) await Promise.race(lanes.values());
    };
    let texts: Promise<Answer | Failure>[] = [];
    const ending: Promise<void>[] = [];
    const until = Date.now() + its.share;

    let away = false;
    const stopped = await extract(
      { loader, ask: ctx.ask },
      lent,
      { kind: file.kind as Extract["kind"], pages: alone === null ? pages : [Number(alone)] },
      its,
      async (head, pixels, ends) => {
        if ("end" in head) {
          const all = texts;
          texts = [];
          given++;
          since = undefined;
          ending.push(
            Promise.all(all).then((answers) => {
              const read = answers.filter((a): a is Answer => typeof a === "object");
              const texts = read.flatMap((a) => a.paragraphs);
              const why = answers.find((a): a is Failure => typeof a !== "object");
              // by itself, what one picture gave is kept though another gave nothing
              if (why && !(why === "none" && alone !== null && texts.length))
                failure ??= { page: head.page, why };
              else
                keep(
                  head.page,
                  texts,
                  read.flatMap((a) => a.lines),
                );
            }),
          );
          if (!ends && !beside) {
            // a page at a time, and the server is left to others after each
            await free(1);
            await new Promise((next) => setTimeout(next, REST));
          }
          return !failure && Date.now() < until;
        }
        // the rest of a page of very many pictures is left out
        since ??= Date.now();
        if (Date.now() - since > its.time) return true;
        // until the file's language is known, one picture at a time
        await free(languages.length > 1 || !(ends || beside) ? 1 : its.lanes);
        const lane = [...Array(its.lanes).keys()].find((n) => !lanes.has(n)) ?? 0;
        const { width, height, place } = head;
        const call = (ctx.instances.get(`lane-${lane + 1}`) as unknown as LaneApi).recognize(
          { width, height, data: pixels },
          languages,
          limits,
        );
        const text = (ends || beside ? call : watched(call))
          // a lane that is reset, out of memory say, is as its Worker
          .catch((): Failure => "ended")
          .then((answer) => {
            if (typeof answer === "object" && answer.language && languages.length > 1) {
              languages = [answer.language];
              sql("UPDATE file SET language = ? WHERE key = ?", answer.language, key);
            }
            return typeof answer === "object"
              ? { ...answer, lines: placed(answer.lines, place) }
              : answer;
          });
        texts.push(text);
        lanes.set(
          lane,
          text.then(() => void lanes.delete(lane)),
        );
        return true;
      },
    ).catch((e) => {
      if (!(e instanceof StorageFailed)) throw e;
      away = true;
      return undefined;
    });
    // a page cut off in the middle is read again
    await Promise.all(texts);
    await Promise.all(ending);
    if (stopped) failure ??= { page: alone ?? pages[given] ?? (pages[0] as number), why: stopped };

    if (count) sql("UPDATE file SET ended = 0, later = 0, alone = NULL WHERE key = ?", key);
    if (away) return count || "away";
    if (!failure || failure.why === "busy") return count;
    if (alone === null) {
      sql("UPDATE file SET alone = ? WHERE key = ?", failure.page, key);
      return count;
    }
    if (failure.why === "ended" && Number(file.ended) < TRIES - 1) {
      sql("UPDATE file SET ended = ended + 1 WHERE key = ?", key);
      // the job's step is tried again a little later, on the host as it is then
      throw new Error("The Worker that recognizes text ended");
    }
    const givenUp = Number(file.bad) + 1 >= its.bad;
    for (const page of givenUp ? pages : [failure.page]) keep(page, []);
    sql("UPDATE file SET ended = 0, alone = NULL, bad = bad + 1 WHERE key = ?", key);
    return count;
  },

  /** In a lane: the text of one picture. */
  async recognize(
    { loader, shipped }: Ctx,
    picture: Gray,
    languages: string[],
    limits: Partial<Limits> = {},
  ): Promise<Answer | Failure> {
    if (!loader || !shipped) throw new Error("This host recognizes no text");
    return recognize({ loader, shipped }, picture, languages, { ...LIMITS, ...limits });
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
} satisfies ServerOf<RecognizerApi & LaneApi, typeof state>;

/** Its Workflow by name: the name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { state, workflows: { recognize: RecognizeFlow } });
