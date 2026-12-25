// The search fragment's server half (statewalker/statewalker-root#862): the indexes, one per
// project, on statewalker-search's SQLite indexer (FTS5) in the instance's own SQLite storage
// (`ctx.storage`, its Durable Object's on every host), so they survive the runtime's sleep with
// nothing to load and are only brought up to date, never rebuilt. Beside each index, its documents
// in its stored state (`doc/<project>/<path>`: hash, mtime, size and blocks with their text), which the
// scan compares and a hit is read from. A search answers only what the caller may read
// (`access.check`); the runtime drops a hidden URI again.
//
// Beside a project's index of words, one of vectors (statewalker/statewalker-root#1088), when the
// application ships a model (meaning.ts) and the setting is on: the same blocks, embedded in the
// background by the instance's alarm, a slice at a time, so it goes on after a restart and no
// search waits for it. `pending/<project>/<path>` names each document whose vectors are not made
// yet, by its hash. The index of vectors remembers its model: another model makes a new one, and
// the index of words stays.

import { defineServer, type Remote, type ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { DocumentPath, Index, Indexer } from "@statewalker/indexer-api";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import type { EmbeddingModel } from "@statewalker/indexer-model2vec";
import {
  createSqliteIndexer,
  newSqliteFullTextProvider,
  newSqliteVectorProvider,
} from "@statewalker/indexer-sqlite";
import { newVectorAccess, setVectorConfig, type VectorBlock } from "@statewalker/indexer-vector";
import type { Hit, IndexStatus } from "./api.js";
import { at, extensionOf, type TextBlock } from "./blocks.js";
import { embedQuery, embedText, MIN_SIMILARITY, modelOf, rankScore } from "./meaning.js";

export { at };

/** What the stored state keeps of a document. */
export interface StoredDoc {
  /** In its project: "guide/setup.md". */
  path: string;
  hash: string;
  mtime?: number;
  size?: number;
  blocks: TextBlock[];
}

/** Part of a project: its folder and, inside it, a folder's path ("" for all of it). */
export interface Scope {
  project: string;
  prefix: string;
}

export interface SearchOptions {
  limit: number;
  extensions?: string[];
  text?: boolean;
  /** Whether to find by meaning too (the setting). */
  meaning?: boolean;
}

const TEXT = "text";
const text = newFullTextAccess(TEXT);
/** How deep a search reads into an index at most, looking for hits the caller may read. */
const MAX_DEPTH = 2000;
const VECTOR = "vector";
const vector = newVectorAccess(VECTOR);
/** How many of the best blocks by words and by meaning are put in one order, at least. */
const FUSED = 40;
/** How long the alarm embeds (ms) before it lets others in, and how many blocks at once. */
const SLICE_MS = 250;
const BATCH = 200;
/** When a slice that failed is tried again (ms). */
const RETRY_MS = 60_000;
/** How long after a change its vectors are made (ms): files written one after another are first
 * all found by their words, and embedded together. */
const SETTLE_MS = 1000;

/** Its stored state: each project's documents (`doc/<project, URI-encoded>/<path>`), its index's
 * name (`index/<project>`) beside the sequence the names come from (`index/next`), and when it
 * was last scanned (`scanned/<project>`). For search by meaning: whether it is on, each project's
 * index of vectors with its model (`vectors/<project>`), and the documents whose vectors are to be
 * made (`pending/<project, URI-encoded>/<path>`: the document's hash). */
const state = {
  doc: s.map(
    s.json<StoredDoc>({
      type: "object",
      properties: { path: { type: "string" }, hash: { type: "string" }, blocks: { type: "array" } },
      required: ["path", "hash", "blocks"],
    }),
  ),
  index: s.map(s.union([s.string(), s.integer()])),
  scanned: s.map(s.number()),
  meaning: s.boolean({ default: true }),
  vectors: s.map(s.object({ name: s.string(), model: s.string() })),
  pending: s.map(s.string()),
};
type Ctx = ServerContext<typeof state>;

const docPrefix = (project: string) => `${encodeURIComponent(project)}/`;
const docKey = (project: string, path: string) => `${docPrefix(project)}${path}`;
const uriOf = (project: string, path: string) => `${project}/${path}`;
/** A project's documents, all or those at or under `scope.prefix` (a file's path or a folder's). */
function docsOf({ state }: Ctx, scope: Scope): StoredDoc[] {
  const inScope = at(scope.prefix);
  return state
    .map("doc")
    .list(`${docPrefix(scope.project)}${scope.prefix}`)
    .map(([, v]) => v)
    .filter((d) => inScope(d.path));
}
/** A project's index's name, if it has one. */
const indexNameOf = ({ state }: Ctx, project: string): string | undefined => {
  const name = state.map("index").get(project);
  return typeof name === "string" ? name : undefined;
};

// The indexer of an instance's storage, opened once while it is awake: by its stored state, which
// the instance replaces when it is purged (its tables dropped).
const indexers = new WeakMap<object, Promise<Indexer>>();
function indexerOf(ctx: Ctx): Promise<Indexer> {
  let indexer = indexers.get(ctx.state);
  if (!indexer) {
    indexer = createSqliteIndexer({
      db: newDoSqliteDb(ctx.storage),
      providers: [newSqliteFullTextProvider(), newSqliteVectorProvider()],
    });
    indexers.set(ctx.state, indexer);
    indexer.catch(() => indexers.delete(ctx.state));
  }
  return indexer;
}

/** A new index's name: its tables' names stay short. */
function nextName({ state }: Ctx, letter: "i" | "v"): string {
  const indexes = state.map("index");
  const n = Number(indexes.get("next") ?? 0) + 1;
  indexes.put("next", n);
  return `${letter}${n}`;
}

/** A project's index: named `i<n>` (its tables' names stay short), created when `create`. */
async function indexOf(ctx: Ctx, project: string, create: true): Promise<Index>;
async function indexOf(ctx: Ctx, project: string, create?: boolean): Promise<Index | null>;
async function indexOf(ctx: Ctx, project: string, create = false) {
  const indexes = ctx.state.map("index");
  const indexer = await indexerOf(ctx);
  let name = indexNameOf(ctx, project);
  if (name) {
    const found = await indexer.getIndex(name);
    if (found || !create) return found;
  }
  if (!create) return null;
  if (!name) {
    name = nextName(ctx, "i");
    indexes.put(project, name);
  }
  const params = { name, metadata: { project } };
  setFullTextConfig(params, TEXT, { language: "en" });
  return indexer.createIndex({ ...params, overwrite: true });
}

const pathOf = (path: string) => `/${path}` as DocumentPath;

// ---- writing: one piece of work at a time, as the alarm's slices and the scans' interleave ------

const queues = new WeakMap<object, Promise<unknown>>();
function serial<T>(ctx: Ctx, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(ctx.state) ?? Promise.resolve()).then(work, work);
  queues.set(
    ctx.state,
    run.catch(() => {}),
  );
  return run;
}

// ---- meaning: the vectors, made in the background ----------------------------------------------

/** A project's index of vectors, if it has one. */
async function vectorsOf(ctx: Ctx, project: string): Promise<Index | null> {
  const made = ctx.state.map("vectors").get(project);
  return made ? (await indexerOf(ctx)).getIndex(made.name) : null;
}

/** Drops a project's vectors, and what was still to be made. */
async function dropVectors(ctx: Ctx, project: string): Promise<void> {
  const { state } = ctx;
  const pending = state.map("pending");
  for (const [sub] of pending.list(docPrefix(project))) pending.delete(sub);
  const made = state.map("vectors").get(project);
  if (!made) return;
  await (await indexerOf(ctx)).deleteIndex(made.name);
  state.map("vectors").delete(project);
}

/** Gives a project an empty index for `model`'s vectors, all its documents to be embedded. */
async function renewVectors(ctx: Ctx, project: string, model: EmbeddingModel): Promise<void> {
  const { state } = ctx;
  await dropVectors(ctx, project);
  const name = nextName(ctx, "v");
  const params = { name, metadata: { project } };
  setVectorConfig(params, VECTOR, { dimensionality: model.dimensionality, model: model.id });
  await (await indexerOf(ctx)).createIndex({ ...params, overwrite: true });
  for (const doc of docsOf(ctx, { project, prefix: "" }))
    state.map("pending").put(docKey(project, doc.path), doc.hash);
  state.map("vectors").put(project, { name, model: model.id });
}

/** The project whose document `sub` (`docKey`) names. */
const projectOf = (sub: string) => decodeURIComponent(sub.slice(0, sub.indexOf("/")));

/** Embeds pending documents for a while; whether some are left. */
async function embedSome(ctx: Ctx, model: EmbeddingModel): Promise<boolean> {
  const { state } = ctx;
  const until = Date.now() + SLICE_MS;
  for (const [project, name] of state.map("index").list())
    if (typeof name === "string" && state.map("vectors").get(project)?.model !== model.id)
      await renewVectors(ctx, project, model);
  const pending = state.map("pending");
  const left = pending.list().map(([sub]) => sub);
  while (left.length) {
    if (Date.now() >= until) return true;
    // the documents of one project, until there are enough blocks
    const project = projectOf(left[0] as string);
    const done: string[] = [];
    const blocks: VectorBlock[] = [];
    while (left.length && blocks.length < BATCH && projectOf(left[0] as string) === project) {
      const sub = left.shift() as string;
      done.push(sub);
      const doc = state.map("doc").get(sub);
      for (const [i, block] of (doc?.blocks ?? []).entries()) {
        const embedding = await embedText(model, contentOf(block));
        // no vector for a text of which the model knows no word: found by its words only
        if (embedding)
          blocks.push({ path: pathOf(doc?.path as string), blockId: String(i), embedding });
      }
    }
    const index = await vectorsOf(ctx, project);
    if (index && blocks.length) {
      await vector.get(index).addDocument(blocks);
      await index.flush();
    }
    for (const sub of done) pending.delete(sub);
  }
  return false;
}

/** When each instance's alarm comes, as far as it knows while it is awake. */
const due = new WeakMap<object, number>();
/** Sets the alarm in `ms`, unless it comes sooner: work that goes on never puts it off. */
function wakeIn(ctx: Ctx, ms: number): void {
  const at = Date.now() + ms;
  if ((due.get(ctx.state) ?? Number.POSITIVE_INFINITY) <= at) return;
  due.set(ctx.state, at);
  ctx.alarm.set(at);
}

/** Takes the setting, and wakes the alarm when there may be vectors to make. */
function follow(ctx: Ctx, on: boolean, ms = 0): void {
  const { state, shipped } = ctx;
  if (state.get("meaning") !== on) state.put("meaning", on);
  if (on && shipped) wakeIn(ctx, ms);
}

/** What a block is found by. */
const contentOf = (block: TextBlock) => `${block.title}\n${block.text}`;

// ---- searching ----------------------------------------------------------------------------------

/** A block found by one of the two ways. */
interface Found {
  scope: Scope;
  path: string;
  block: number;
  score: number;
  snippet?: string;
}

/** What the caller may read, asked once per document in one search. */
function readable({ access }: Ctx) {
  const allowed = new Map<string, boolean>();
  return async (uris: string[]): Promise<(uri: string) => boolean> => {
    const unknown = [...new Set(uris.filter((u) => !allowed.has(u)))];
    if (unknown.length) {
      const checked = await access.check(unknown);
      for (const u of unknown) allowed.set(u, checked[u] !== "hidden");
    }
    return (uri) => allowed.get(uri) === true;
  };
}

/** The best blocks of `index` that the caller may read, the best first: it is read deeper until
 * `enough` are found or `ask` answers fewer than asked for. */
async function bestOf(
  scope: Scope,
  options: SearchOptions,
  enough: number,
  may: ReturnType<typeof readable>,
  ask: (depth: number, paths: DocumentPath[] | undefined) => Promise<Omit<Found, "scope">[]>,
): Promise<Found[]> {
  const inScope = at(scope.prefix);
  const extensions = options.extensions?.length
    ? new Set(options.extensions.map((e) => e.replace(/^\./, "").toLowerCase()))
    : undefined;
  for (let depth = Math.max(enough * 4, 40); ; depth *= 4) {
    const found = await ask(depth, scope.prefix ? [pathOf(scope.prefix)] : undefined);
    const candidates = found.filter(
      (r) => inScope(r.path) && (!extensions || extensions.has(extensionOf(r.path))),
    );
    const sees = await may(candidates.map((r) => uriOf(scope.project, r.path)));
    const seen = candidates.filter((r) => sees(uriOf(scope.project, r.path)));
    if (seen.length >= enough || found.length < depth || depth >= MAX_DEPTH)
      return seen.map((r) => ({ ...r, scope }));
  }
}

const uriOfFound = (f: Found) => uriOf(f.scope.project, f.path);
const byScore = (a: Found, b: Found) =>
  b.score - a.score || uriOfFound(a).localeCompare(uriOfFound(b)) || a.block - b.block;

/** The blocks nearest to `query` in meaning; none without a model, or before there are vectors. */
async function byMeaning(
  ctx: Ctx,
  scopes: Scope[],
  query: string,
  options: SearchOptions,
  enough: number,
  may: ReturnType<typeof readable>,
): Promise<Found[]> {
  const model = await modelOf(ctx.shipped);
  const embedding = model && (await embedQuery(model, query));
  if (!embedding) return [];
  const all: Found[] = [];
  for (const scope of scopes) {
    if (ctx.state.map("vectors").get(scope.project)?.model !== model.id) continue;
    const index = await vectorsOf(ctx, scope.project);
    if (!index) continue;
    all.push(
      ...(await bestOf(scope, options, enough, may, async (depth, paths) => {
        const request = { topK: depth, ...(paths ? { paths } : {}) };
        vector.setQuery(request, { embeddings: [embedding], topK: depth });
        const found: Omit<Found, "scope">[] = [];
        for await (const r of index.search(request)) {
          const native = vector.getResult(r);
          if (native && native.score >= MIN_SIMILARITY)
            found.push({ path: r.path.slice(1), block: Number(r.blockId), score: native.score });
        }
        return found;
      })),
    );
  }
  return all.sort(byScore);
}

/** The blocks that hold `query`'s words, by BM25. */
async function byWords(
  ctx: Ctx,
  scopes: Scope[],
  query: string,
  options: SearchOptions,
  enough: number,
  may: ReturnType<typeof readable>,
): Promise<Found[]> {
  const all: Found[] = [];
  for (const scope of scopes) {
    const index = await indexOf(ctx, scope.project);
    if (!index) continue;
    all.push(
      ...(await bestOf(scope, options, enough, may, async (depth, paths) => {
        const request = { topK: depth, ...(paths ? { paths } : {}) };
        text.setQuery(request, { queries: [query], topK: depth });
        const found: Omit<Found, "scope">[] = [];
        for await (const r of index.search(request)) {
          const native = text.getResult(r);
          if (native)
            found.push({
              path: r.path.slice(1),
              block: Number(r.blockId),
              score: native.score,
              snippet: native.snippet,
            });
        }
        return found;
      })),
    );
  }
  return all.sort(byScore);
}

/** The start of a block's text, as the snippet of one found by its meaning only. */
const startOf = (text: string) => {
  const plain = text.slice(0, 1000).replace(/\s+/g, " ").trim();
  return plain.length > 200 ? `${plain.slice(0, 200).replace(/\s\S*$/, "")}…` : plain;
};

export const server = defineServer(
  {
    /** A project's documents (under a folder) as the scan compares them: no blocks. */
    docs: (ctx: Ctx, scope: Scope): Omit<StoredDoc, "blocks">[] =>
      docsOf(ctx, scope).map(({ path, hash, mtime, size }) => ({ path, hash, mtime, size })),
    /** Puts documents into a project's index (replacing their blocks) and drops others. */
    apply: (ctx: Ctx, project: string, put: StoredDoc[], removed: string[]): Promise<void> =>
      serial(ctx, async () => {
        if (!put.length && !removed.length) return;
        const index = await indexOf(ctx, project, true);
        const fulltext = text.get(index);
        const gone = [...removed, ...put.map((d) => d.path)].map((p) => ({ path: pathOf(p) }));
        // their vectors are made later, by the alarm (all of them, for an index with none yet)
        const vectors = await vectorsOf(ctx, project);
        const pending = ctx.state.map("pending");
        if (vectors) for (const doc of put) pending.put(docKey(project, doc.path), doc.hash);
        for (const path of removed) pending.delete(docKey(project, path));
        if (vectors) {
          await vector.get(vectors).deleteDocuments(gone);
          await vectors.flush();
        }
        await fulltext.deleteDocuments(gone);
        const blocks = put.flatMap((d) =>
          d.blocks.map((b, i) => ({
            path: pathOf(d.path),
            blockId: String(i),
            content: contentOf(b),
          })),
        );
        if (blocks.length) await fulltext.addDocument(blocks);
        await index.flush();
        for (const path of removed) ctx.state.map("doc").delete(docKey(project, path));
        for (const doc of put) ctx.state.map("doc").put(docKey(project, doc.path), doc);
        follow(ctx, ctx.state.get("meaning"), SETTLE_MS);
      }),
    /** A document touched, not changed: its mtime and size only. */
    touch: ({ state }: Ctx, project: string, path: string, mtime?: number, size?: number): void => {
      const doc = state.map("doc").get(docKey(project, path));
      if (doc) state.map("doc").put(docKey(project, path), { ...doc, mtime, size });
    },
    scanned: ({ state }: Ctx, project: string, at: number): void =>
      state.map("scanned").put(project, at),
    /** When each of `projects` was last scanned; null for one that never was. */
    scans: ({ state }: Ctx, projects: string[]): (number | null)[] =>
      projects.map((p) => state.map("scanned").get(p) ?? null),
    /** A project's index is gone with its project: its documents and its tables. */
    drop: (ctx: Ctx, project: string): Promise<void> =>
      serial(ctx, async () => {
        const docs = ctx.state.map("doc");
        for (const [sub] of docs.list(docPrefix(project))) docs.delete(sub);
        ctx.state.map("scanned").delete(project);
        const name = indexNameOf(ctx, project);
        if (name) await (await indexerOf(ctx)).deleteIndex(name);
        ctx.state.map("index").delete(project);
        await dropVectors(ctx, project);
      }),
    /** Search by meaning is on, or off: its vectors are then made no more, and not searched.
     * Whether there are vectors to make: it is on, and the application ships a model. */
    follow: async (ctx: Ctx, on: boolean): Promise<boolean> => {
      follow(ctx, on);
      return on && (await modelOf(ctx.shipped)) !== undefined;
    },
    /** The instance's alarm: a slice of the vectors to make, then the next. */
    alarm: async (ctx: Ctx): Promise<void> => {
      due.delete(ctx.state);
      if (!ctx.state.get("meaning")) return;
      try {
        const model = await modelOf(ctx.shipped);
        if (model && (await serial(ctx, () => embedSome(ctx, model)))) wakeIn(ctx, 0);
      } catch (e) {
        console.error("Search by meaning: vectors were not made, trying again:", e);
        wakeIn(ctx, RETRY_MS);
      }
    },
    /** The indexes as the caller sees them: only the documents they may read are counted. */
    status: async (ctx: Ctx, scopes: Scope[], meaning = false): Promise<IndexStatus[]> => {
      const { state, access } = ctx;
      if (state.get("meaning") !== meaning) follow(ctx, meaning);
      const model = meaning ? (await modelOf(ctx.shipped).catch(() => undefined))?.id : undefined;
      const docs = scopes.map((scope) => ({ scope, docs: docsOf(ctx, scope) }));
      const uris = docs.flatMap(({ scope, docs }) => docs.map((d) => uriOf(scope.project, d.path)));
      const allowed = await access.check(uris);
      return docs.map(({ scope, docs }) => {
        const seen = docs.filter((d) => allowed[uriOf(scope.project, d.path)] !== "hidden");
        const indexed = state.map("scanned").get(scope.project);
        const made = state.map("vectors").get(scope.project)?.model === model;
        const pending = new Set(
          state
            .map("pending")
            .list(docPrefix(scope.project))
            .map(([sub]) => sub),
        );
        return {
          project: scope.project,
          documents: seen.length,
          blocks: seen.reduce((n, d) => n + d.blocks.length, 0),
          ...(indexed ? { indexed } : {}),
          ...(model
            ? {
                meaning: made
                  ? seen.filter((d) => !pending.has(docKey(scope.project, d.path))).length
                  : 0,
              }
            : {}),
        };
      });
    },
    /** Which of `uris` the caller may read. */
    visible: async ({ access }: Ctx, uris: string[]): Promise<string[]> => {
      const allowed = await access.check(uris);
      return uris.filter((u) => allowed[u] !== "hidden");
    },
    /** A document's block with its text; undefined when the caller may not read it. */
    block: async ({ state, access }: Ctx, project: string, path: string, key?: string) => {
      const doc = state.map("doc").get(docKey(project, path));
      const block =
        (key === undefined ? undefined : doc?.blocks.find((b) => b.key === key)) ?? doc?.blocks[0];
      if (!doc || !block) return undefined;
      const uri = uriOf(project, path);
      if ((await access.check([uri]))[uri] === "hidden") return undefined;
      return { uri, project, path, ...block };
    },
    /** The blocks that match `query` best in `scopes`, only those the caller may read: by their
     * words, and by their meaning when it is on, in one order. */
    search: async (
      ctx: Ctx,
      scopes: Scope[],
      query: string,
      options: SearchOptions,
    ): Promise<Hit[]> => {
      const limit = Math.max(0, options.limit);
      const on = options.meaning === true;
      if (ctx.state.get("meaning") !== on) follow(ctx, on);
      const may = readable(ctx);
      const near = on
        ? await byMeaning(ctx, scopes, query, options, Math.max(limit, FUSED), may).catch((e) => {
            // the words are found all the same
            console.error("Search by meaning failed:", e);
            return [];
          })
        : [];
      const words = await byWords(
        ctx,
        scopes,
        query,
        options,
        near.length ? Math.max(limit, FUSED) : limit,
        may,
      );
      const best = new Map<string, Found & { by: Hit["by"] }>();
      for (const [by, list] of [
        ["words", words],
        ["meaning", near],
      ] as const)
        list.forEach((f, rank) => {
          const key = `${uriOfFound(f)}#${f.block}`;
          const other = best.get(key);
          // one list alone keeps its own scores
          const score = near.length ? rankScore(rank) : f.score;
          best.set(
            key,
            other
              ? { ...other, score: other.score + score, by: [...other.by, by] }
              : { ...f, score, by: [by] },
          );
        });
      const hits: Hit[] = [];
      const docs = new Map<string, StoredDoc | undefined>();
      for (const f of [...best.values()].sort(byScore)) {
        if (hits.length >= limit) break;
        const { project } = f.scope;
        const uri = uriOfFound(f);
        if (!docs.has(uri)) docs.set(uri, ctx.state.map("doc").get(docKey(project, f.path)));
        const block = docs.get(uri)?.blocks[f.block];
        if (!block) continue;
        hits.push({
          uri,
          project,
          path: f.path,
          key: block.key,
          title: block.title,
          startLine: block.startLine,
          endLine: block.endLine,
          score: f.score,
          by: f.by,
          snippet: f.snippet?.replace(/\s+/g, " ").trim() ?? startOf(block.text),
          ...(options.text ? { text: block.text } : {}),
        });
      }
      return hits;
    },
  },
  { state },
);

/** The server part as the runtime half calls it (through the fragment's adapter, `SearchIndex`). */
export type ServerPart = Remote<typeof server>;
