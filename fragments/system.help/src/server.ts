// The help's server part: its search index, on statewalker-search's SQLite indexer (FTS5) in the
// instance's own storage, one index per language, built again when what the fragments contribute
// changes. The pages stay the runtime's: a caller names what it searches by a hash of it, and gives
// the pages when the index holds others.

import { defineServer, type ServerContext, type ServerOf } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { DocumentPath, Indexer } from "@statewalker/indexer-api";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import { createSqliteIndexer, newSqliteFullTextProvider } from "@statewalker/indexer-sqlite";
import { wordsOf } from "./vocabulary.js";

/** A page as it is indexed. */
export interface HelpDoc {
  id: string;
  title: string;
  keywords: string;
  text: string;
}

export interface HelpHit {
  id: string;
  /** Higher is better, comparable within one search. */
  score: number;
}

export interface HelpIndexServer {
  /** The pages that match any of `queries`, the best first; undefined when the index of
   * `locale` does not hold `hash`. `typing`: the last word of the first query may be unfinished. */
  find(
    locale: string,
    hash: string,
    queries: string[],
    typing: boolean,
  ): Promise<HelpHit[] | undefined>;
  /** Makes the index of `locale` hold `docs`, named `hash`. */
  put(locale: string, hash: string, docs: HelpDoc[]): Promise<void>;
}

const TEXT = "text";
const text = newFullTextAccess(TEXT);
/** A page found by its title or its keywords comes before one that only uses the word. */
const TITLE_WEIGHT = 3;
const MAX_ENDINGS = 8;

/** Per language: what its index holds, and every word of it (for a word being typed). */
export const state = { hash: s.map(s.string()), words: s.map(s.array(s.string())) };
type Ctx = ServerContext<typeof state>;

// opened once while the instance is awake, by its stored state, which a purge replaces
const indexers = new WeakMap<object, Promise<Indexer>>();
function indexerOf(ctx: Ctx): Promise<Indexer> {
  let indexer = indexers.get(ctx.state);
  if (!indexer) {
    indexer = createSqliteIndexer({
      db: newDoSqliteDb(ctx.storage),
      providers: [newSqliteFullTextProvider()],
    });
    indexers.set(ctx.state, indexer);
    indexer.catch(() => indexers.delete(ctx.state));
  }
  return indexer;
}

/** Writes of one instance's indexes, one after another. */
const writes = new WeakMap<object, Promise<void>>();

const nameOf = (locale: string) => `help-${locale.toLowerCase()}`;

const methods = {
  async find(ctx, locale, hash, queries, typing) {
    if (ctx.state.map("hash").get(locale) !== hash) return undefined;
    const index = await (await indexerOf(ctx)).getIndex(nameOf(locale));
    if (!index) return undefined;
    const [first = "", ...more] = queries;
    const last = typing ? wordsOf(first).at(-1) : undefined;
    const endings =
      last && last.length > 1
        ? (ctx.state.map("words").get(locale) ?? [])
            .filter((w) => w !== last && w.startsWith(last))
            .slice(0, MAX_ENDINGS)
        : [];
    const request = { topK: 200 };
    text.setQuery(request, { queries: [[first, ...endings].join(" "), ...more], topK: 200 });
    const scores = new Map<string, number>();
    for await (const found of index.search(request)) {
      const native = text.getResult(found);
      if (!native) continue;
      const id = found.path.slice(1);
      const weight = native.blockId === "title" ? TITLE_WEIGHT : 1;
      scores.set(id, (scores.get(id) ?? 0) + native.score * weight);
    }
    return [...scores]
      .map(([id, score]) => ({ id, score }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  },
  async put(ctx, locale, hash, docs) {
    const write = (writes.get(ctx.state) ?? Promise.resolve()).then(async () => {
      if (ctx.state.map("hash").get(locale) === hash) return;
      ctx.state.map("hash").delete(locale);
      const params = { name: nameOf(locale) };
      setFullTextConfig(params, TEXT, { language: locale.split("-")[0] ?? "en" });
      const index = await (await indexerOf(ctx)).createIndex({ ...params, overwrite: true });
      const blocks = docs.flatMap((d) => {
        const path = `/${d.id}` as DocumentPath;
        return [
          { path, blockId: "title", content: `${d.title}\n${d.keywords}` },
          { path, blockId: "text", content: d.text },
        ];
      });
      if (blocks.length) await text.get(index).addDocument(blocks);
      await index.flush();
      const all = docs.flatMap((d) => wordsOf(`${d.title} ${d.keywords} ${d.text}`));
      ctx.state.map("words").put(locale, [...new Set(all)].sort());
      ctx.state.map("hash").put(locale, hash);
    });
    writes.set(
      ctx.state,
      write.catch(() => {}),
    );
    await write;
  },
} satisfies ServerOf<HelpIndexServer, typeof state>;

export const server = defineServer(methods, { state });
