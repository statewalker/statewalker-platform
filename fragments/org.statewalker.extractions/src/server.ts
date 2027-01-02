// The extractions' server half: what the model answered on each text, for each field or table, and
// the jobs that ask it (the Workflow "fill"). An answer is found by what was asked and of which
// text, never by where the file lies: a copy of a file, or its new name, asks nothing.

import { defineServer, type ServerOf, type SqlStorage } from "@statewalker/core.sdk";
import type { Followed, Kept, RunParams, StoreApi } from "./api.js";
import { FillFlow } from "./workflow.js";

const ready = new WeakSet<SqlStorage>();
/** Runs SQL on the fragment's tables: `kept`, the answers; `used_text` and `used_unit`,
 * what each definition uses of them; `words`, the text behind a fingerprint of the chain. */
function tables(storage: SqlStorage) {
  const sql = (query: string, ...values: unknown[]) => storage.sql.exec(query, ...values).toArray();
  if (!ready.has(storage)) {
    sql(`CREATE TABLE IF NOT EXISTS kept (text TEXT NOT NULL, unit TEXT NOT NULL, failed INTEGER NOT NULL,
      value TEXT NOT NULL, PRIMARY KEY (text, unit))`);
    for (const name of ["text", "unit"])
      sql(`CREATE TABLE IF NOT EXISTS used_${name} (definition TEXT NOT NULL, ${name} TEXT NOT NULL,
        PRIMARY KEY (definition, ${name}))`);
    sql(`CREATE TABLE IF NOT EXISTS tested (text TEXT NOT NULL, search TEXT NOT NULL,
      score REAL NOT NULL, PRIMARY KEY (text, search))`);
    sql("CREATE TABLE IF NOT EXISTS words (stored TEXT PRIMARY KEY, text TEXT NOT NULL)");
    sql("CREATE TABLE IF NOT EXISTS followed (definition TEXT PRIMARY KEY, value TEXT NOT NULL)");
    sql(`CREATE TABLE IF NOT EXISTS stood (definition TEXT NOT NULL, file TEXT NOT NULL,
      text TEXT NOT NULL, PRIMARY KEY (definition, file))`);
    sql("CREATE TABLE IF NOT EXISTS home (name TEXT NOT NULL)");
    sql("CREATE INDEX IF NOT EXISTS used_by_text ON used_text (text)");
    ready.add(storage);
  }
  return sql;
}

/** The values of a list, for a statement that takes them as one JSON text. */
const list = (values: readonly string[]) => JSON.stringify(values);
const IN = "IN (SELECT value FROM json_each(?))";

type Sql = ReturnType<typeof tables>;
const followedOf = (sql: Sql, definition: string): Followed =>
  JSON.parse(
    String(sql("SELECT value FROM followed WHERE definition = ?", definition)[0]?.value ?? "{}"),
  );
const follow = (sql: Sql, definition: string, value: object) =>
  sql(
    "INSERT OR REPLACE INTO followed (definition, value) VALUES (?, ?)",
    definition,
    JSON.stringify(value),
  );

const methods = {
  missing: ({ storage }, texts: string[], units: string[]): number[][] => {
    const sql = tables(storage);
    const there = new Map<string, Set<unknown>>();
    for (const { text, unit } of sql(
      `SELECT text, unit FROM kept WHERE text ${IN} AND unit ${IN}`,
      list(texts),
      list(units),
    )) {
      const own = there.get(String(text)) ?? new Set();
      there.set(String(text), own.add(unit));
    }
    return texts.map((text) => units.flatMap((unit, i) => (there.get(text)?.has(unit) ? [] : [i])));
  },
  get: ({ storage }, texts: string[], units: string[]): (Kept | null)[][] => {
    const sql = tables(storage);
    const found = new Map(
      sql(
        `SELECT text, unit, value FROM kept WHERE text ${IN} AND unit ${IN}`,
        list(texts),
        list(units),
      ).map((r) => [`${r.text} ${r.unit}`, JSON.parse(String(r.value)) as Kept]),
    );
    return texts.map((text) => units.map((unit) => found.get(`${text} ${unit}`) ?? null));
  },
  put: ({ storage }, text: string, kept: [unit: string, value: Kept][]): null => {
    const sql = tables(storage);
    for (const [unit, value] of kept)
      sql(
        "INSERT OR REPLACE INTO kept (text, unit, failed, value) VALUES (?, ?, ?, ?)",
        text,
        unit,
        value.failed ? 1 : 0,
        JSON.stringify(value),
      );
    return null;
  },
  words: ({ storage }, stored: string[]): (string | null)[] => {
    const known = new Map(
      tables(storage)(`SELECT stored, text FROM words WHERE stored ${IN}`, list(stored)).map(
        (r) => [r.stored, String(r.text)],
      ),
    );
    return stored.map((one) => known.get(one) ?? null);
  },
  keepWords: ({ storage }, known: [stored: string, words: string][]): null => {
    const sql = tables(storage);
    for (const [stored, text] of known)
      sql("INSERT OR REPLACE INTO words (stored, text) VALUES (?, ?)", stored, text);
    return null;
  },
  scores: ({ storage }, texts: string[], searches: string[]): (number | null)[][] => {
    const found = new Map(
      tables(storage)(
        `SELECT text, search, score FROM tested WHERE text ${IN} AND search ${IN}`,
        list(texts),
        list(searches),
      ).map((r) => [`${r.text} ${r.search}`, Number(r.score)]),
    );
    return texts.map((text) => searches.map((search) => found.get(`${text} ${search}`) ?? null));
  },
  score: ({ storage }, tested: { text: string; search: string; score: number }[]): null => {
    tables(storage)(
      `INSERT OR REPLACE INTO tested (text, search, score)
        SELECT value ->> 'text', value ->> 'search', value ->> 'score' FROM json_each(?)`,
      JSON.stringify(tested),
    );
    return null;
  },
  use: ({ storage }, definition: string, texts: string[], units: string[]): null => {
    const sql = tables(storage);
    for (const [name, values] of [
      ["text", texts],
      ["unit", units],
    ] as const) {
      sql(`DELETE FROM used_${name} WHERE definition = ?`, definition);
      sql(
        `INSERT OR IGNORE INTO used_${name} (definition, ${name}) SELECT ?, value FROM json_each(?)`,
        definition,
        list(values),
      );
    }
    return null;
  },
  stood: ({ storage }, definition: string): Record<string, string> =>
    Object.fromEntries(
      tables(storage)("SELECT file, text FROM stood WHERE definition = ?", definition).map((r) => [
        String(r.file),
        String(r.text),
      ]),
    ),
  stand: ({ storage }, definition: string, texts: Record<string, string>): null => {
    const sql = tables(storage);
    sql("DELETE FROM stood WHERE definition = ?", definition);
    sql(
      "INSERT INTO stood (definition, file, text) SELECT ?, value ->> 0, value ->> 1 FROM json_each(?)",
      definition,
      JSON.stringify(Object.entries(texts)),
    );
    return null;
  },
  home: ({ storage }): string => {
    const sql = tables(storage);
    const known = sql("SELECT name FROM home")[0]?.name;
    if (known) return String(known);
    const name = crypto.randomUUID();
    sql("INSERT INTO home (name) VALUES (?)", name);
    return name;
  },
  used: ({ storage }): string[] =>
    tables(storage)("SELECT DISTINCT definition FROM used_unit").map((r) => String(r.definition)),
  drop: ({ storage }, definitions: string[]): null => {
    const sql = tables(storage);
    for (const name of ["text", "unit"])
      sql(`DELETE FROM used_${name} WHERE definition ${IN}`, list(definitions));
    for (const name of ["followed", "stood"])
      sql(`DELETE FROM ${name} WHERE definition ${IN}`, list(definitions));
    sql(`DELETE FROM kept WHERE NOT EXISTS (SELECT 1 FROM used_text t JOIN used_unit u
      ON t.definition = u.definition WHERE t.text = kept.text AND u.unit = kept.unit)`);
    for (const name of ["words", "tested"])
      sql(`DELETE FROM ${name} WHERE text NOT IN (SELECT text FROM used_text)`);
    return null;
  },
  forgetFailed: ({ storage }, texts: string[], units: string[]): null => {
    tables(storage)(
      `DELETE FROM kept WHERE failed = 1 AND text ${IN} AND unit ${IN}`,
      list(texts),
      list(units),
    );
    return null;
  },
  followed: ({ storage }): Record<string, Followed> =>
    Object.fromEntries(
      tables(storage)("SELECT definition, value FROM followed").map((r) => [
        String(r.definition),
        JSON.parse(String(r.value)) as Followed,
      ]),
    ),
  note: ({ storage }, definition: string, more: object): null => {
    const sql = tables(storage);
    const all = Object.entries({ ...followedOf(sql, definition), ...more });
    follow(sql, definition, Object.fromEntries(all.filter(([, value]) => value !== null)));
    return null;
  },
  spend: ({ storage }, definition: string, month: string, tokens: number): null => {
    const sql = tables(storage);
    const now = followedOf(sql, definition);
    const before = now.month === month ? (now.used ?? 0) : 0;
    follow(sql, definition, { ...now, month, used: before + tokens });
    return null;
  },
  start: async ({ jobs }, title: string, params: RunParams): Promise<string> => {
    if (!jobs) throw new Error("This host runs no jobs");
    return jobs.start(FillFlow, { title, params, resources: [params.definition] });
  },
} satisfies ServerOf<StoreApi>;

/** Its Workflow's name is its identity on the hosts and in the jobs that store it. */
export const server = defineServer(methods, { workflows: { fill: FillFlow } });
