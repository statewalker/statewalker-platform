// The fragment's server part, the package's `./server` entry: keeps what was said in recordings, by
// the content of each file, and hears them a part at a time: the sound comes out of the file in one
// Worker, piece by piece, and each piece is heard in another (workers.ts).

import {
  defineServer,
  type ServerContext,
  type ServerOf,
  type ShippedFiles,
  type SqlStorage,
} from "@statewalker/core.sdk";
import type { Turn } from "@statewalker/fragment.ocr/background";
import { startOnce, state } from "@statewalker/fragment.ocr/background-server";
import { type LentFile, StorageFailed } from "@statewalker/fragment.ocr/ranges";
import type { Phrases } from "./api.js";
import type { Cursor } from "./containers/track.js";
import type { Phrase } from "./hearing.js";
import { ListenFlow, TranscribeFlow, type TranscribeParams } from "./job.js";
import { LIMITS, type Limits, type Manifest } from "./limits.js";
import type {
  Found,
  Heard,
  ListenerApi,
  Sound,
  State,
  TranscriberApi,
  TranscriptJobsApi,
} from "./tokens.js";
import { afterPeople, ear, forPerson, inTurn, personWaits, sounds } from "./workers.js";

/** The version of what is kept: raised when recordings would be heard otherwise. */
const VERSION = 1;
/** So many recordings are remembered that no file is known of: those asked for last. */
const KEPT = 1000;
/** How long a host that hears on the server's own thread is left to the others after each piece. */
const REST = 500;
/** So often a recording is tried for the search whose Worker ended. */
const TRIES = 3;

type Ctx = ServerContext<typeof state>;

const ready = new WeakSet<SqlStorage>();
/** Runs SQL on the fragment's tables: `sound`, a recording by its content; `phrase`, what was said;
 * `wanted`, one read as a document, with the text it was told of; `address`, where it is. */
function tables(storage: SqlStorage) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS sound (key TEXT PRIMARY KEY, language TEXT, heard REAL NOT NULL
      DEFAULT 0, seconds REAL, share REAL NOT NULL DEFAULT 0, place TEXT, trouble TEXT,
      done INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0)`);
    sql(`CREATE TABLE IF NOT EXISTS phrase (key TEXT NOT NULL, start REAL NOT NULL, stop REAL NOT NULL,
      text TEXT NOT NULL)`);
    sql("CREATE INDEX IF NOT EXISTS phrases ON phrase (key, start)");
    sql(`CREATE TABLE IF NOT EXISTS wanted (hash TEXT PRIMARY KEY, told INTEGER NOT NULL DEFAULT 0,
      given TEXT, failed INTEGER NOT NULL DEFAULT 0, later INTEGER NOT NULL DEFAULT 0)`);
    sql(`CREATE TABLE IF NOT EXISTS address (uri TEXT NOT NULL, hash TEXT NOT NULL,
      PRIMARY KEY (uri, hash))`);
    ready.add(storage);
  }
  return sql;
}
type Sql = ReturnType<typeof tables>;

const shippedBy = new WeakMap<ShippedFiles, Promise<Manifest | undefined>>();
/** The model the application ships; undefined when it ships none. */
function modelOf(shipped: ShippedFiles): Promise<Manifest | undefined> {
  let model = shippedBy.get(shipped);
  if (!model) {
    model = shipped
      .read("manifest.json")
      .then((bytes) => bytes && JSON.parse(new TextDecoder().decode(bytes)));
    shippedBy.set(shipped, model);
    // a failed read is tried again
    model.catch(() => shippedBy.delete(shipped));
  }
  return model;
}

/** The recording's row, made when it is new. */
function rowOf(sql: Sql, { hash, language = "" }: Sound, { model }: Manifest) {
  const key = [hash, model, language, VERSION].join(":");
  if (!sql("SELECT 1 FROM sound WHERE key = ?", key).length) {
    sql("INSERT INTO sound (key, language) VALUES (?, ?)", key, language || null);
    sql(
      `DELETE FROM sound WHERE key <> ? AND key NOT IN
        (SELECT key FROM sound ORDER BY used DESC LIMIT ?)
        AND substr(key, 1, instr(key, ':') - 1) NOT IN (SELECT hash FROM wanted)`,
      key,
      KEPT,
    );
    sql("DELETE FROM phrase WHERE key NOT IN (SELECT key FROM sound)");
  }
  sql("UPDATE sound SET used = ? WHERE key = ?", Date.now(), key);
  const row = () => {
    const its = sql("SELECT * FROM sound WHERE key = ?", key)[0] ?? {};
    const state: State = {
      done: !!its.done,
      heard: Number(its.heard ?? 0),
      share: Number(its.share ?? 0),
      ...(its.seconds ? { seconds: Number(its.seconds) } : {}),
      ...(its.language ? { language: String(its.language) } : {}),
      ...(its.trouble ? { trouble: its.trouble as NonNullable<State["trouble"]> } : {}),
    };
    return { state, place: its.place ? (JSON.parse(String(its.place)) as Cursor) : undefined };
  };
  return { key, row };
}

/** What there is of the recording `hash`, in each language it was asked for. */
function rowsOf(sql: Sql, hash: string, { model }: Manifest) {
  const start = `${hash}:${model}:`;
  return sql("SELECT * FROM sound WHERE substr(key, 1, ?) = ?", start.length, start)
    .map((its) => ({ ...its, key: String(its.key) }) as { key: string } & typeof its)
    .filter(({ key }) => key.endsWith(`:${VERSION}`));
}
/** The text of the recording `hash` that is read as a document: the one a person chose the language
 * of before the one whose language was found, as both may be there. */
function heardOf(sql: Sql, hash: string, manifest: Manifest) {
  const start = `${hash}:${manifest.model}:`;
  return rowsOf(sql, hash, manifest)
    .filter(({ done }) => done)
    .sort(
      (a, b) =>
        Number(a.key.startsWith(`${start}:`)) - Number(b.key.startsWith(`${start}:`)) ||
        Number(b.used) - Number(a.used),
    )[0];
}
/** How far it is heard, in hundredths. */
const hundredths = ({ state }: { state: State }) => Math.round(100 * state.share);
const phrasesAt = (sql: Sql, key: string) =>
  sql("SELECT start, stop, text FROM phrase WHERE key = ? ORDER BY start, rowid", key).map(
    (r): Phrase => ({ start: Number(r.start), end: Number(r.stop), text: String(r.text) }),
  );

/** Forgets the recordings that no file is known of any more; what was said in them stays a while. */
const tidy = (sql: Sql) => sql("DELETE FROM wanted WHERE hash NOT IN (SELECT hash FROM address)");
/** The key of a recording that waits, as org.statewalker.ocr's job knows it. */
const hashIn = (key: string) => key.split(":")[0] as string;

/** Hears the recording from where it was left, for the time of a share; `behind`: until a person
 * waits for another. */
async function hearPart(
  { loader, shipped, ask, storage }: Ctx,
  sound: Sound,
  lent: LentFile,
  given: Partial<Limits>,
  behind = false,
): Promise<State> {
  const model = loader && shipped ? await modelOf(shipped) : undefined;
  if (!loader || !shipped || !model) throw new Error("This application ships no speech model");
  const limits = { ...LIMITS, ...given };
  const sql = tables(storage);
  const { key, row } = rowOf(sql, sound, model);
  const over = (trouble?: State["trouble"]) =>
    sql(
      "UPDATE sound SET done = 1, share = 1, place = NULL, trouble = ? WHERE key = ?",
      trouble ?? null,
      key,
    );
  await inTurn(limits, async () => {
    const { state, place } = row();
    if (state.done) return;
    const until = Date.now() + limits.share;
    let { language } = state;
    let its: Awaited<ReturnType<typeof ear>> | undefined;
    /** Whether all of it was heard, and not only this share. */
    let whole = true;
    try {
      const how = await sounds({ loader, ask }, lent, place, limits, async (head, body) => {
        if ("trouble" in head) {
          over(head.trouble);
          if (head.detail) console.warn(`org.statewalker.transcripts: ${head.detail}`);
          whole = false;
          return false;
        }
        let heard: Heard | undefined;
        if (body.length) {
          its ??= await ear({ loader, shipped }, model, limits);
          heard = await its.hear(body, language);
          // the first words tell the language of all
          if (heard.phrases.length) language ??= heard.language;
          if (!its.ends) await new Promise((next) => setTimeout(next, REST));
        }
        const phrases = (heard?.phrases ?? []).map(
          (p): Phrase => ({ ...p, start: p.start + head.start, end: p.end + head.start }),
        );
        // one that was cut off after it kept a piece hears it again
        sql("DELETE FROM phrase WHERE key = ? AND start >= ?", key, head.start);
        for (const { start, end, text } of phrases)
          sql("INSERT INTO phrase VALUES (?, ?, ?, ?)", key, start, end, text);
        const share = head.seconds ? head.end / head.seconds : head.next.at / lent.size;
        sql(
          `UPDATE sound SET heard = ?, seconds = ?, share = ?, place = ?, language = ?
              WHERE key = ?`,
          head.end,
          head.seconds ?? null,
          Math.min(1, share),
          JSON.stringify(head.next),
          language ?? null,
          key,
        );
        whole = Date.now() < until && !(behind && personWaits());
        if (head.end < limits.seconds) return whole;
        over("too-long");
        whole = false;
        return false;
      });
      if (how === "late") over("damaged");
      else if (whole) over();
    } finally {
      its?.close();
    }
  });
  return row().state;
}

const methods = {
  /** How far a recording is heard; undefined where none can be. */
  async look({ loader, shipped, jobs, storage }: Ctx, sound: Sound) {
    const model = loader && shipped && jobs ? await modelOf(shipped) : undefined;
    return model && rowOf(tables(storage), sound, model).row().state;
  },

  async start({ jobs }: Ctx, title: string, params: TranscribeParams) {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start(TranscribeFlow, { title, params, resources: [params.uri] });
  },

  /** Hears a part of the recording for a person. */
  hear: (ctx: Ctx, sound: Sound, lent: LentFile, given: Partial<Limits> = {}) =>
    forPerson(() => hearPart(ctx, sound, lent, given)),

  /** What was said in it, as far as it is heard. */
  async text({ shipped, storage }: Ctx, sound: Sound) {
    const model = shipped && (await modelOf(shipped));
    if (!model) return [];
    const sql = tables(storage);
    const { key } = rowOf(sql, sound, model);
    return phrasesAt(sql, key);
  },

  // ---- recordings as documents ----

  async find({ loader, shipped, jobs, storage, state }: Ctx, uri: string, hash: string) {
    const model = loader && shipped && jobs ? await modelOf(shipped) : undefined;
    if (!model) return undefined;
    const sql = tables(storage);
    // the file as it was before is there no more
    if (sql("SELECT 1 FROM address WHERE uri = ? AND hash <> ?", uri, hash).length) {
      sql("DELETE FROM address WHERE uri = ? AND hash <> ?", uri, hash);
      tidy(sql);
    }
    sql("INSERT OR IGNORE INTO address (uri, hash) VALUES (?, ?)", uri, hash);
    const heard = heardOf(sql, hash, model);
    if (heard) {
      // known already, from `transcribe` or from a copy: nobody has to be told
      sql("INSERT OR IGNORE INTO wanted (hash, told, given) VALUES (?, 1, ?)", hash, heard.key);
      const found: Found = { is: "heard", phrases: phrasesAt(sql, heard.key) };
      return heard.trouble
        ? { ...found, trouble: heard.trouble as NonNullable<State["trouble"]> }
        : found;
    }
    sql("INSERT OR IGNORE INTO wanted (hash) VALUES (?)", hash);
    const { failed } = sql("SELECT failed FROM wanted WHERE hash = ?", hash)[0] ?? {};
    if (Number(failed) >= TRIES) return { is: "failed" } satisfies Found;
    // one heard by another model, which is shipped no more
    sql("UPDATE wanted SET told = 0 WHERE hash = ?", hash);
    const job = state.get("job");
    return { is: "waiting", ...(job ? { job } : {}) } satisfies Found;
  },

  async phrases(
    { loader, shipped, jobs, storage }: Ctx,
    hash: string,
    known?: { text: string; count: number },
  ): Promise<Phrases | undefined> {
    const model = loader && shipped && jobs ? await modelOf(shipped) : undefined;
    if (!model) return undefined;
    const sql = tables(storage);
    const wanted = sql("SELECT told, failed FROM wanted WHERE hash = ?", hash)[0];
    const heard = heardOf(sql, hash, model);
    // the one furthest on, while none is heard to its end
    const its =
      heard ?? rowsOf(sql, hash, model).sort((a, b) => Number(b.share) - Number(a.share))[0];
    const share = heard ? 1 : Number(its?.share ?? 0);
    const state = heard
      ? heard.trouble && heard.trouble !== "too-long"
        ? "failed"
        : "heard"
      : share
        ? "hearing"
        : wanted && Number(wanted.failed) >= TRIES
          ? "failed"
          : wanted && !wanted.told
            ? "waiting"
            : "unheard";
    const text = its?.key.slice(hash.length + 1) ?? "";
    const all = its ? phrasesAt(sql, its.key) : [];
    // a piece cut off is heard again: what follows may be less than the caller has
    const from = known && known.text === text && known.count <= all.length ? known.count : 0;
    return { state, share, text, from, phrases: all.slice(from) };
  },

  async changed({ shipped, storage, state }: Ctx, hash: string) {
    const model = shipped && (await modelOf(shipped));
    const sql = tables(storage);
    const heard = model && heardOf(sql, hash, model);
    if (!heard) return null;
    sql(
      "UPDATE wanted SET told = 0, failed = 0 WHERE hash = ? AND given IS NOT ?",
      hash,
      heard.key,
    );
    if (!sql("SELECT 1 FROM wanted WHERE hash = ? AND told = 0", hash).length) return null;
    const job = state.get("job");
    return job ? { job } : {};
  },

  /** Starts the job for the recordings that wait, unless one runs: `ended` is one that does not. */
  begin: (ctx: Ctx, title: string, ended?: string) => startOnce(ctx, ListenFlow, title, ended),

  /** Whether recordings wait, and the job started last for them. */
  waits({ storage, state }: Ctx): { job?: string } | null {
    if (!tables(storage)("SELECT 1 FROM wanted WHERE told = 0 LIMIT 1").length) return null;
    const job = state.get("job");
    return job ? { job } : {};
  },

  /** The recording whose turn it is: one that is heard and not told of first. What is left is in
   * hundredths of a recording. */
  async turn({ shipped, storage, state }: Ctx): Promise<Turn | null> {
    const model = shipped && (await modelOf(shipped));
    const sql = tables(storage);
    const all = model
      ? sql("SELECT hash FROM wanted WHERE told = 0 ORDER BY later, rowid").map(({ hash }) => ({
          hash: String(hash),
          read: !!heardOf(sql, String(hash), model),
        }))
      : [];
    const its = all.find(({ read }) => read) ?? all[0];
    if (!its || !model) {
      state.delete("job");
      return null;
    }
    const left = all
      .filter(({ read }) => !read)
      .reduce((sum, { hash }) => sum + 100 - hundredths(rowOf(sql, { hash }, model).row()), 0);
    return {
      key: `${its.hash}:`,
      uris: sql("SELECT uri FROM address WHERE hash = ? ORDER BY uri", its.hash).map((r) =>
        String(r.uri),
      ),
      read: its.read,
      left,
    };
  },

  async listen(
    ctx: Ctx,
    key: string,
    lent: LentFile,
    limits: Partial<Limits> = {},
  ): Promise<number | "away"> {
    if (!(await afterPeople())) return 0;
    const model = ctx.shipped && (await modelOf(ctx.shipped));
    if (!model) return 0;
    const hash = hashIn(key);
    const sql = tables(ctx.storage);
    const { row } = rowOf(sql, { hash }, model);
    const before = hundredths(row());
    try {
      await hearPart(ctx, { hash }, lent, limits, true);
      sql("UPDATE wanted SET failed = 0, later = 0 WHERE hash = ?", hash);
    } catch (e) {
      if (e instanceof StorageFailed) return "away";
      // the others go first; after a few times this host does without it
      sql("UPDATE wanted SET failed = failed + 1, later = later + 1 WHERE hash = ?", hash);
      sql("UPDATE wanted SET told = 1 WHERE hash = ? AND failed >= ?", hash, TRIES);
      console.warn("org.statewalker.transcripts: a recording was not heard:", e);
    }
    return hundredths(row()) - before;
  },

  /** What reads the recording `key` was told of its text. */
  async told({ shipped, storage }: Ctx, key: string): Promise<null> {
    const model = shipped && (await modelOf(shipped));
    const sql = tables(storage);
    const hash = hashIn(key);
    const given = model ? heardOf(sql, hash, model)?.key : undefined;
    sql("UPDATE wanted SET told = 1, given = ? WHERE hash = ?", given ?? null, hash);
    return null;
  },

  /** The recording `key` can't be read now, or not be told of: the others go first. */
  later({ storage }: Ctx, key: string): null {
    tables(storage)("UPDATE wanted SET later = later + 1 WHERE hash = ?", hashIn(key));
    return null;
  },

  /** The recording `key` is not at `uri`, or not as it was. */
  forget({ storage }: Ctx, uri: string, key: string): null {
    const sql = tables(storage);
    sql("DELETE FROM address WHERE uri = ? AND hash = ?", uri, hashIn(key));
    tidy(sql);
    return null;
  },
} satisfies ServerOf<
  TranscriberApi & TranscriptJobsApi & Omit<ListenerApi, "start"> & { begin: ListenerApi["start"] },
  typeof state
>;

/** Its Workflows' names are their identity on the hosts and in the jobs that store them. */
export const server = defineServer(methods, {
  state,
  workflows: { transcribe: TranscribeFlow, listen: ListenFlow },
});
