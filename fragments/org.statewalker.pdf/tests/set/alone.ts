// The indexes asked by themselves, on the database a run left: what the library takes without the
// application around it, and regular expressions, which no command of the search offers yet.
// It runs in a process of its own, so that its memory is its own:
//
//   node alone.ts <data folder> <queries.json>      prints `Alone` as JSON

import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type DoSqlStorage, newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { DocumentPath, Index } from "@statewalker/indexer-api";
import { newFullTextAccess } from "@statewalker/indexer-fulltext";
import { openModel } from "@statewalker/indexer-model2vec";
import { grep } from "@statewalker/indexer-ngram";
import {
  createSqliteIndexer,
  newSqliteFullTextProvider,
  newSqliteNgramProvider,
  newSqliteVectorProvider,
} from "@statewalker/indexer-sqlite";
import { newVectorAccess } from "@statewalker/indexer-vector";
import { indexesIn } from "./meter.ts";
import { KINDS, type Kind, type Query } from "./queries.ts";
import { type Answer, type Found, tally } from "./tally.ts";

export type Alone = Record<Kind, Answer & { peak: number }>;

const LIMIT = 10;

/** A database file as a Durable Object's storage, read only. */
function storageOf(path: string): DoSqlStorage {
  const db = new DatabaseSync(path, { readOnly: true });
  const bound = (v: unknown) =>
    (v instanceof ArrayBuffer
      ? new Uint8Array(v)
      : typeof v === "number" && Number.isSafeInteger(v)
        ? BigInt(v)
        : v) as SQLInputValue;
  return {
    sql: {
      exec(query: string, ...bindings: unknown[]) {
        // opened, the indexer makes the tables that are there already
        if (/^\s*(CREATE|INSERT|UPDATE|DELETE|DROP)\b/i.test(query)) return { toArray: () => [] };
        const rows = db.prepare(query).all(...bindings.map(bound)) as Record<string, unknown>[];
        for (const row of rows)
          for (const [key, value] of Object.entries(row))
            if (value instanceof Uint8Array) row[key] = value.slice().buffer;
        return { toArray: () => rows };
      },
    },
    transaction: (closure: () => Promise<unknown>) => closure(),
  } as DoSqlStorage;
}

const [data, file] = process.argv.slice(2);
if (!data || !file) throw new Error("usage: node alone.ts <data folder> <queries.json>");
const queries = JSON.parse(readFileSync(file, "utf8")) as Record<Kind, Query[]>;
const { path, names } = indexesIn(data);
const indexer = await createSqliteIndexer({
  db: newDoSqliteDb(storageOf(path)),
  providers: [newSqliteFullTextProvider(), newSqliteVectorProvider(), newSqliteNgramProvider()],
});
const opened = async (letter: string): Promise<Index> => {
  const name = names.find((n) => n.startsWith(letter));
  const index = name && (await indexer.getIndex(name));
  if (!index) throw new Error(`No index "${letter}" in ${path}`);
  return index;
};
const words = await opened("i");
const vectors = await opened("v");
const grams = await opened("g");
const shipped = new URL("./shipped/org.statewalker.search/model/", import.meta.url);
const model = await openModel(
  {
    async read(name, range) {
      const bytes = new Uint8Array(await readFile(new URL(name, shipped)));
      return range ? bytes.slice(range.offset, range.offset + range.length) : bytes;
    },
  },
  { cacheBytes: 16 * 1024 * 1024 },
);

const paths = ["/files"] as DocumentPath[];
const foundOf = (r: { path: string; blockId: string }): Found => ({ path: r.path.slice(1) });
const taken = async (results: AsyncIterable<{ path: string; blockId: string }>) => {
  const found: Found[] = [];
  for await (const r of results) found.push(foundOf(r));
  return found;
};
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const ask: Record<Kind, (query: string) => Promise<Found[]>> = {
  text(query) {
    const request = { topK: LIMIT, paths };
    newFullTextAccess("text").setQuery(request, { queries: [query], topK: LIMIT });
    return taken(words.search(request));
  },
  async similarity(query) {
    const embedding = await model.embed(query);
    if (!embedding) return [];
    const request = { topK: LIMIT, paths };
    newVectorAccess("vector").setQuery(request, { embeddings: [embedding], topK: LIMIT });
    return taken(vectors.search(request));
  },
  async regexp(query) {
    const { hits } = await grep(grams, "grams", query, {
      regex: true,
      caseSensitive: false,
      topK: LIMIT,
      paths,
    });
    return hits.map(foundOf);
  },
  async parts(query) {
    const { hits } = await grep(grams, "grams", escaped(query), {
      regex: true,
      caseSensitive: false,
      topK: LIMIT,
      paths,
    });
    return hits.map(foundOf);
  },
};
const out = {} as Alone;
for (const kind of KINDS) {
  const answer = await tally(
    queries[kind],
    ask[kind],
    () => process.cpuUsage().user / 1e6 + process.cpuUsage().system / 1e6,
  );
  out[kind] = { ...answer, peak: process.resourceUsage().maxRSS / 1024 };
}
process.stdout.write(JSON.stringify(out), () => process.exit(0));
