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
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import type { Cursor } from "./containers/track.js";
import type { Phrase } from "./hearing.js";
import { TranscribeFlow, type TranscribeParams } from "./job.js";
import { LIMITS, type Limits, type Manifest } from "./limits.js";
import type { Heard, Sound, State, TranscriberApi, TranscriptJobsApi } from "./tokens.js";
import { ear, inTurn, sounds } from "./workers.js";

/** The version of what is kept: raised when recordings would be heard otherwise. */
const VERSION = 1;
/** So many recordings are remembered: those asked for last. */
const KEPT = 1000;
/** How long a host that hears on the server's own thread is left to the others after each piece. */
const REST = 500;

const ready = new WeakSet<SqlStorage>();
/** Runs SQL on the fragment's tables: `sound`, a recording by its content; `phrase`, what was said. */
function tables(storage: SqlStorage) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS sound (key TEXT PRIMARY KEY, language TEXT, heard REAL NOT NULL
      DEFAULT 0, seconds REAL, share REAL NOT NULL DEFAULT 0, place TEXT, trouble TEXT,
      done INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0)`);
    sql(`CREATE TABLE IF NOT EXISTS phrase (key TEXT NOT NULL, start REAL NOT NULL, stop REAL NOT NULL,
      text TEXT NOT NULL)`);
    sql("CREATE INDEX IF NOT EXISTS phrases ON phrase (key, start)");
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
        (SELECT key FROM sound ORDER BY used DESC LIMIT ?)`,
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

const methods = {
  /** How far a recording is heard; undefined where none can be. */
  async look({ loader, shipped, jobs, storage }: ServerContext, sound: Sound) {
    const model = loader && shipped && jobs ? await modelOf(shipped) : undefined;
    return model && rowOf(tables(storage), sound, model).row().state;
  },

  async start({ jobs }: ServerContext, title: string, params: TranscribeParams) {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start(TranscribeFlow, { title, params, resources: [params.uri] });
  },

  /** Hears the recording from where it was left, for the time of a share. */
  async hear(
    { loader, shipped, ask, storage }: ServerContext,
    sound: Sound,
    lent: LentFile,
    given: Partial<Limits> = {},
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
          whole = Date.now() < until;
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
  },

  /** What was said in it, as far as it is heard. */
  async text({ shipped, storage }: ServerContext, sound: Sound) {
    const model = shipped && (await modelOf(shipped));
    if (!model) return [];
    const sql = tables(storage);
    const { key } = rowOf(sql, sound, model);
    return sql("SELECT start, stop, text FROM phrase WHERE key = ? ORDER BY start, rowid", key).map(
      (r): Phrase => ({ start: Number(r.start), end: Number(r.stop), text: String(r.text) }),
    );
  },
} satisfies ServerOf<TranscriberApi & TranscriptJobsApi>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { workflows: { transcribe: TranscribeFlow } });
