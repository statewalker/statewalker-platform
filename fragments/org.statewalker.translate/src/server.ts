// The fragment's server part, the package's `./server` entry: keeps what was translated, piece by
// piece, and starts the jobs.

import { defineServer, type ServerOf, type SqlStorage } from "@statewalker/core.sdk";
import type { Answer } from "./ask.js";
import { TranslateFlow, type TranslateParams } from "./job.js";
import type { Made } from "./keep.js";
import type { KeptApi, TranslationsApi } from "./tokens.js";

/** What nobody asked for so long is forgotten. */
const KEPT_MS = 180 * 24 * 3600 * 1000;
const MADE_MS = 4 * KEPT_MS;
/** The values of one query. */
const MANY = 50;

const ready = new WeakSet<SqlStorage>();
function table(storage: SqlStorage) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS piece (key TEXT PRIMARY KEY, text TEXT,
      used INTEGER NOT NULL) WITHOUT ROWID`);
    sql(`CREATE TABLE IF NOT EXISTS made (uri TEXT PRIMARY KEY, source TEXT NOT NULL,
      about TEXT NOT NULL, pieces TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID`);
    sql("CREATE INDEX IF NOT EXISTS made_of ON made (source)");
    ready.add(storage);
  }
  return sql;
}

const methods = {
  get({ storage }, keys: string[]): Record<string, Answer> {
    const sql = table(storage);
    const found: Record<string, Answer> = {};
    for (let i = 0; i < keys.length; i += MANY) {
      const some = keys.slice(i, i + MANY);
      const rows = sql(
        `SELECT key, text FROM piece WHERE key IN (${some.map(() => "?").join()})`,
        ...some,
      );
      for (const { key, text } of rows) found[key as string] = text as Answer;
    }
    return found;
  },
  put({ storage }, kept: [string, Answer][]): null {
    const sql = table(storage);
    for (const [key, text] of kept)
      sql("INSERT OR REPLACE INTO piece (key, text, used) VALUES (?, ?, ?)", key, text, Date.now());
    return null;
  },
  keep({ storage }, { pieces, ...about }: Made): null {
    table(storage)(
      "INSERT OR REPLACE INTO made (uri, source, about, pieces, at) VALUES (?, ?, ?, ?, ?)",
      ...[about.uri, about.source, JSON.stringify(about), JSON.stringify(pieces), Date.now()],
    );
    return null;
  },
  next({ storage }, uri: string, next: string): null {
    const sql = table(storage);
    const [row] = sql("SELECT about FROM made WHERE uri = ?", uri);
    if (row) {
      const about = JSON.stringify({ ...JSON.parse(row.about as string), next });
      sql("UPDATE made SET about = ? WHERE uri = ?", about, uri);
    }
    return null;
  },
  made({ storage }, uri: string): Made | null {
    const [row] = table(storage)("SELECT about, pieces FROM made WHERE uri = ?", uri);
    return row
      ? { ...JSON.parse(row.about as string), pieces: JSON.parse(row.pieces as string) }
      : null;
  },
  about({ storage }, uri: string): Omit<Made, "pieces">[] {
    const sql = table(storage);
    const own = sql("SELECT about FROM made WHERE uri = ?", uri);
    const rows = own.length
      ? own
      : sql("SELECT about FROM made WHERE source = ? ORDER BY uri LIMIT 100", uri);
    return rows.map((row) => JSON.parse(row.about as string));
  },
  async start({ jobs, storage }, title: string, params: TranslateParams): Promise<string> {
    if (!jobs) throw new Error("This host runs no jobs");
    // what could not be translated is tried again
    table(storage)("DELETE FROM piece WHERE text IS NULL OR used < ?", Date.now() - KEPT_MS);
    table(storage)("DELETE FROM made WHERE at < ?", Date.now() - MADE_MS);
    return jobs.start(TranslateFlow, { title, params });
  },
} satisfies ServerOf<KeptApi & TranslationsApi>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { workflows: { translate: TranslateFlow } });
