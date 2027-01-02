// The search fragment's server half (statewalker/statewalker-root#862): the indexes, on
// statewalker-search's SQLite indexer in the instance's own SQLite storage (`ctx.storage`, its
// Durable Object's on every host), so they survive the runtime's sleep with nothing to load. A
// project has up to three: of words (FTS5), of parts of words (statewalker/statewalker-root#1098,
// parts.ts) and of vectors (statewalker/statewalker-root#1088, meaning.ts), all of the same blocks,
// the pieces of its files.
//
// Three steps of the build fragment's chain fill them (../steps.ts), a file at a time; nothing here
// reads a file. `put` gives a file its place in the index of words, and a number (`rev`); the two
// others follow with that number, and what they hold of an older one is gone by then. Every
// method that writes may be called again with the same file: it then does nothing. Of a file only
// its sections are kept beside the indexes, not their texts, which the chain has.
//
// A search answers only what the caller may read (`access.check`); the runtime drops a hidden URI
// again.

import { defineServer, type Remote, type ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { CreateIndexParams, DocumentPath, Index, Indexer } from "@statewalker/indexer-api";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import { newNgramAccess, setNgramConfig } from "@statewalker/indexer-ngram";
import {
  createSqliteIndexer,
  newSqliteFullTextProvider,
  newSqliteNgramProvider,
  newSqliteVectorProvider,
} from "@statewalker/indexer-sqlite";
import { newVectorAccess, setVectorConfig, type VectorBlock } from "@statewalker/indexer-vector";
import type { Hit, IndexKind, IndexStatus } from "./api.js";
import { at, extensionOf, type IndexedBlock, type IndexedSection, SUMMARY } from "./blocks.js";
import type { CommandQuery, CommandText, FoundBy, FoundCommand } from "./commands-index.js";
import { closestIn, embedQuery, embedText, MIN_SIMILARITY, modelOf, rankScore } from "./meaning.js";
import { addressOf } from "./names.js";
import { partsOf, patternOf } from "./parts.js";

/** What the stored state keeps of a file. */
interface StoredFile {
  /** In its project: "guide/setup.md". */
  path: string;
  /** Of what was put into the index. */
  hash: string;
  /** The number it was put with: another one each time. */
  rev: number;
  sections: IndexedSection[];
}

/** Part of a project: its folder and, inside it, a folder's path ("" for all of it). */
export interface Scope {
  project: string;
  prefix: string;
  /** The ways to find that are on for the project; those of the question when absent. */
  ways?: Ways;
}

/** The most summaries found beside the sections. */
const BESIDE = 3;

export interface SearchOptions {
  limit: number;
  extensions?: string[];
  /** Which ways to find by, beside the words. */
  ways: Ways;
  /** Only these of them, and of the words; all when absent. */
  by?: readonly IndexKind[];
  /** `false`: no summary of a file is found, only its own text. */
  summaries?: boolean;
}

/** How the best blocks are chosen: one enough for each document, none of this one. */
interface Choosing extends SearchOptions {
  documents?: boolean;
  except?: string;
}

/** What is counted of an index: how many of its documents its other two hold, where they are on. */
export type Counted = Pick<
  IndexStatus,
  "project" | "documents" | "blocks" | "indexed" | "meaning"
> & { parts?: number };

/** The ways to find beside the words, on or off (the settings). */
export interface Ways {
  meaning: boolean;
  parts: boolean;
}

/** What `follow` is told of a project: its choice now, and the one its steps were made by. */
export interface Followed {
  project: string;
  on: boolean;
  parts: boolean;
  by?: { on: boolean; parts: boolean };
  kept?: string;
}

/** A section found, without what only the chain has: its text, and a snippet when it was not
 * found by its words. */
export interface FoundSection extends Omit<Hit, "snippet" | "text"> {
  snippet?: string;
  /** Which of its pieces was found, and the part of a word it was found by. */
  piece: number;
  part?: string;
}

const TEXT = "text";
const text = newFullTextAccess(TEXT);
/** How deep a search reads into an index at most, looking for hits the caller may read. */
const MAX_DEPTH = 2560;
const VECTOR = "vector";
const vector = newVectorAccess(VECTOR);
const GRAMS = "grams";
const grams = newNgramAccess(GRAMS);
/** How many of the best blocks of each way are put in one order, at least. */
const FUSED = 40;
/** The most blocks asked for of those that hold a word: the index looks at no more. */
const ALL_BLOCKS = 10_000;
/** The indexes are made anew when what they hold is of another form. */
const FORMAT = 2;

/** Its stored state: each project's files (`file/<project, URI-encoded>/<path>`), its index's name
 * (`index/<project>`) beside the sequence the names come from (`index/next`), and when its files
 * were last looked at (`scanned/<project>`). Its index of vectors with its model
 * (`vectors/<project>`), its index of parts of words (`grams/<project>`), and the number of each
 * file in them (`embedded/…`, `cut/…`, by `file`'s keys). How often the indexes of parts of words
 * were dropped (`drops`), and, of one project, all its indexes or one of them (`dropped/<which>/<project>`).
 * The choice last heeded for each project, as JSON (`choice/<project>`).
 * The commands in their index by id, as they were put (`command/…`), and that
 * index with the model of its vectors, "" for none (`commands`). The maps `doc`, `pending` and `behind`
 * are those of the form before `FORMAT` 2. */
const state = {
  file: s.map(
    s.json<StoredFile>({
      type: "object",
      properties: {
        path: { type: "string" },
        hash: { type: "string" },
        rev: { type: "number" },
        sections: { type: "array" },
      },
      required: ["path", "hash", "rev", "sections"],
    }),
  ),
  index: s.map(s.union([s.string(), s.integer()])),
  scanned: s.map(s.number()),
  vectors: s.map(s.object({ name: s.string(), model: s.string() })),
  embedded: s.map(s.integer()),
  grams: s.map(s.string()),
  cut: s.map(s.integer()),
  rev: s.integer({ default: 0 }),
  drops: s.integer({ default: 0 }),
  dropped: s.map(s.integer()),
  choice: s.map(s.string()),
  command: s.map(s.string()),
  commands: s.object({ name: s.string(), model: s.string() }, { default: { name: "", model: "" } }),
  format: s.integer({ default: 0 }),
  doc: s.map(s.unknown()),
  pending: s.map(s.unknown()),
  behind: s.map(s.unknown()),
};
type Ctx = ServerContext<typeof state>;

const filePrefix = (project: string) => `${encodeURIComponent(project)}/`;
const fileKey = (project: string, path: string) => `${filePrefix(project)}${path}`;
const uriOf = (project: string, path: string) => addressOf(`${project}/${path}`);
/** A project's files, all or those at or under `scope.prefix` (a file's path or a folder's). */
function filesOf({ state }: Ctx, scope: Scope): StoredFile[] {
  const inScope = at(scope.prefix);
  return state
    .map("file")
    .list(`${filePrefix(scope.project)}${scope.prefix}`)
    .map(([, v]) => v)
    .filter((d) => inScope(d.path));
}
/** The projects that have an index, with its name. */
const indexNames = ({ state }: Ctx): [project: string, name: string][] =>
  state
    .map("index")
    .list()
    .flatMap(([project, name]) => (typeof name === "string" ? [[project, name]] : []));

// The indexer of an instance's storage, opened once while it is awake: by its stored state, which
// the instance replaces when it is purged (its tables dropped).
const indexers = new WeakMap<object, Promise<Indexer>>();
function indexerOf(ctx: Ctx): Promise<Indexer> {
  let indexer = indexers.get(ctx.state);
  if (!indexer) {
    indexer = createSqliteIndexer({
      db: newDoSqliteDb(ctx.storage),
      providers: [newSqliteFullTextProvider(), newSqliteVectorProvider(), newSqliteNgramProvider()],
    });
    indexers.set(ctx.state, indexer);
    indexer.catch(() => indexers.delete(ctx.state));
  }
  return indexer;
}

/** A new index for a project: its tables' names stay short. */
async function newIndex(
  ctx: Ctx,
  letter: "i" | "v" | "g" | "c",
  project: string,
  configure: (params: CreateIndexParams) => void,
): Promise<{ name: string; index: Index }> {
  const indexes = ctx.state.map("index");
  const n = Number(indexes.get("next") ?? 0) + 1;
  indexes.put("next", n);
  const name = `${letter}${n}`;
  const params: CreateIndexParams = { name, metadata: { project } };
  configure(params);
  return { name, index: await (await indexerOf(ctx)).createIndex({ ...params, overwrite: true }) };
}
/** The index of this name, when there is one. */
const opened = async (ctx: Ctx, name: string | undefined): Promise<Index | null> =>
  name ? (await indexerOf(ctx)).getIndex(name) : null;

const wordsOf = (ctx: Ctx, project: string) => {
  const name = ctx.state.map("index").get(project);
  return opened(ctx, typeof name === "string" ? name : undefined);
};
const vectorsOf = (ctx: Ctx, project: string) =>
  opened(ctx, ctx.state.map("vectors").get(project)?.name);
const gramsOf = (ctx: Ctx, project: string) => opened(ctx, ctx.state.map("grams").get(project));

const pathOf = (path: string) => `/${path}` as DocumentPath;
const placed = (path: string, blocks: readonly IndexedBlock[]) =>
  blocks.map(([blockId, content]) => ({ path: pathOf(path), blockId, content }));

// ---- writing: one piece of work at a time ------------------------------------------------------

const queues = new WeakMap<object, Promise<unknown>>();
function serial<T>(ctx: Ctx, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(ctx.state) ?? Promise.resolve()).then(async () => {
    await renew(ctx);
    return work();
  });
  queues.set(
    ctx.state,
    run.catch(() => {}),
  );
  return run;
}

/** Drops the indexes of another form: the chain's steps fill the new ones. */
async function renew(ctx: Ctx): Promise<void> {
  const { state } = ctx;
  if (state.get("format") === FORMAT) return;
  const indexer = await indexerOf(ctx);
  for (const name of [
    ...indexNames(ctx).map(([, name]) => name),
    ...state
      .map("vectors")
      .list()
      .map(([, { name }]) => name),
    ...state
      .map("grams")
      .list()
      .map(([, name]) => name),
  ])
    await indexer.deleteIndex(name);
  for (const [project] of indexNames(ctx)) state.map("index").delete(project);
  for (const map of ["doc", "pending", "behind", "file", "embedded", "cut"] as const)
    for (const [key] of state.map(map).list()) state.map(map).delete(key);
  for (const map of ["vectors", "grams", "scanned"] as const)
    for (const [key] of state.map(map).list()) state.map(map).delete(key);
  state.put("format", FORMAT);
}

/** Takes a file out of every index. */
async function remove(ctx: Ctx, project: string, path: string): Promise<void> {
  const { state } = ctx;
  const key = fileKey(project, path);
  const gone = [{ path: pathOf(path) }];
  // first, so that what a stop leaves half done is put again
  state.map("file").delete(key);
  const words = await wordsOf(ctx, project);
  if (words) {
    await text.get(words).deleteDocuments(gone);
    await words.flush();
  }
  for (const [made, open, access] of [
    ["embedded", vectorsOf, vector],
    ["cut", gramsOf, grams],
  ] as const) {
    const index = await open(ctx, project);
    if (!index) continue;
    await access.get(index).deleteDocuments(gone);
    await index.flush();
    state.map(made).delete(key);
  }
}

/** Drops one of a project's other indexes. */
async function dropOther(ctx: Ctx, project: string, which: "vectors" | "grams"): Promise<void> {
  const { state } = ctx;
  const made = state.map(which === "vectors" ? "embedded" : "cut");
  for (const [key] of made.list(filePrefix(project))) made.delete(key);
  const name =
    which === "vectors" ? state.map("vectors").get(project)?.name : state.map("grams").get(project);
  if (!name) return;
  await (await indexerOf(ctx)).deleteIndex(name);
  state.map(which).delete(project);
}

/** Drops all that is kept of a project. */
async function drop(ctx: Ctx, project: string): Promise<void> {
  const { state } = ctx;
  const files = state.map("file");
  for (const [key] of files.list(filePrefix(project))) files.delete(key);
  state.map("scanned").delete(project);
  const name = state.map("index").get(project);
  if (typeof name === "string") await (await indexerOf(ctx)).deleteIndex(name);
  state.map("index").delete(project);
  await dropOther(ctx, project, "vectors");
  await dropOther(ctx, project, "grams");
}

/** What of a project's indexes was dropped to be made anew if it is turned on again. */
export type Dropped = "all" | "vectors" | "grams";
const droppedKey = (which: Dropped, project: string) => `${which}/${encodeURIComponent(project)}`;
/** Drops a project's indexes, or one of the others. Counted at once, before the work that waits:
 * from here on, nothing is put by steps made before (`dropsOf`), and a stop on the way leaves them
 * to be made again all the same. */
function dropCounted(ctx: Ctx, project: string, which: Dropped): Promise<void> {
  const dropped = ctx.state.map("dropped");
  const key = droppedKey(which, project);
  dropped.put(key, (dropped.get(key) ?? 0) + 1);
  return serial(ctx, () => (which === "all" ? drop(ctx, project) : dropOther(ctx, project, which)));
}
/** How often each of a project's indexes was dropped. A step is made by this number, and what it
 * still brings after another drop is not taken: it would be a part of an index that is off, or that
 * the steps made since fill from the start. */
function dropsOf({ state }: Ctx, project: string): Record<Dropped, number> {
  const count = (which: Dropped) => state.map("dropped").get(droppedKey(which, project)) ?? 0;
  const all = count("all");
  return {
    all,
    vectors: all + count("vectors"),
    grams: state.get("drops") + all + count("grams"),
  };
}

/** Whether a step may go on with a file: it is still the one it was given. */
const current = ({ state }: Ctx, project: string, path: string, rev: number) =>
  state.map("file").get(fileKey(project, path))?.rev === rev;

// ---- searching ----------------------------------------------------------------------------------

/** A block found by one of the ways. */
interface Found {
  scope: Scope;
  path: string;
  /** `<section>.<piece>`. */
  block: string;
  score: number;
  snippet?: string;
  /** The part of a word it was found by. */
  part?: string;
  /** It is the summary of the file. */
  summary?: boolean;
}

/** What the caller may read, asked once per document in one search. */
function readable({ access }: Ctx) {
  const allowed = new Map<string, boolean>();
  return async (uris: string[]): Promise<(uri: string) => boolean> => {
    const unknown = [...new Set(uris.filter((u) => !allowed.has(u)))];
    // asked in any case: how long a search takes must not tell that a hidden file matched
    const checked = await access.check(unknown.length ? unknown : uris.slice(0, 1));
    for (const u of unknown) allowed.set(u, checked[u] !== "hidden");
    return (uri) => allowed.get(uri) === true;
  };
}

/** The extensions asked for, as `extensionOf` tells them; undefined: all. */
const extensionsIn = (extensions: readonly string[] | undefined) =>
  extensions?.length
    ? new Set(extensions.map((e) => e.replace(/^\./, "").toLowerCase()))
    : undefined;

/** The best blocks of `index` that the caller may read, the best first: it is read deeper until
 * `enough` are found or `ask` answers fewer than asked for. The summaries among them count for
 * nothing: short as they are, those of many files stand before the files' own blocks. */
async function bestOf(
  { state }: Ctx,
  scope: Scope,
  options: Choosing,
  enough: number,
  may: ReturnType<typeof readable>,
  ask: (depth: number, paths: DocumentPath[] | undefined) => Promise<Omit<Found, "scope">[]>,
): Promise<Found[]> {
  const inScope = at(scope.prefix);
  const extensions = extensionsIn(options.extensions);
  const files = state.map("file");
  const isSummary = ({ path, block }: Omit<Found, "scope">) =>
    files.get(fileKey(scope.project, path))?.sections[Number(block.split(".")[0])]?.key === SUMMARY;
  let deepest = MAX_DEPTH;
  for (let depth = Math.max(enough * 4, 40); ; depth = Math.min(depth * 4, deepest)) {
    const found = await ask(depth, scope.prefix ? [pathOf(scope.prefix)] : undefined);
    const candidates = found.filter(
      (r) => inScope(r.path) && (!extensions || extensions.has(extensionOf(r.path))),
    );
    const uris = candidates.map((r) => uriOf(scope.project, r.path));
    const sees = await may([addressOf(scope.project), ...uris]);
    const seen = candidates.flatMap((r): Found[] => {
      const uri = uriOf(scope.project, r.path);
      if (uri === options.except || !sees(uri)) return [];
      if (!isSummary(r)) return [{ ...r, scope }];
      return options.summaries === false ? [] : [{ ...r, scope, summary: true }];
    });
    const count = options.documents
      ? new Set(seen.map((r) => r.path)).size
      : seen.filter((r) => !r.summary).length;
    deepest = MAX_DEPTH + found.filter(isSummary).length;
    if (count >= enough || found.length < depth || depth >= deepest) return seen;
  }
}

const uriOfFound = (f: Found) => uriOf(f.scope.project, f.path);
const byScore = (a: Found, b: Found) =>
  b.score - a.score || uriOfFound(a).localeCompare(uriOfFound(b)) || (a.block < b.block ? -1 : 1);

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
  return nearest(ctx, scopes, { id: model.id, embedding }, options, enough, may);
}

/** The blocks nearest to a vector of the model `id`. */
async function nearest(
  ctx: Ctx,
  scopes: Scope[],
  { id, embedding }: { id: string; embedding: Float32Array },
  options: Choosing,
  enough: number,
  may: ReturnType<typeof readable>,
): Promise<Found[]> {
  const all: Found[] = [];
  for (const scope of scopes) {
    if (ctx.state.map("vectors").get(scope.project)?.model !== id) continue;
    const index = await vectorsOf(ctx, scope.project);
    if (!index) continue;
    all.push(
      ...(await bestOf(ctx, scope, options, enough, may, async (depth, paths) => {
        const request = { topK: depth, ...(paths ? { paths } : {}) };
        vector.setQuery(request, { embeddings: [embedding], topK: depth });
        const found: Omit<Found, "scope">[] = [];
        for await (const r of index.search(request)) {
          const native = vector.getResult(r);
          if (native && native.score >= MIN_SIMILARITY)
            found.push({ path: r.path.slice(1), block: r.blockId, score: native.score });
        }
        return found;
      })),
    );
  }
  return all.sort(byScore);
}

/** A block found, as its section. */
function sectionFound(ctx: Ctx, f: Found, by: Hit["by"]): FoundSection | undefined {
  const { project } = f.scope;
  const [section, piece] = f.block.split(".").map(Number);
  const found = ctx.state.map("file").get(fileKey(project, f.path))?.sections[section ?? 0];
  return (
    found && {
      ...found,
      uri: uriOfFound(f),
      project,
      path: f.path,
      score: f.score,
      by,
      piece: piece ?? 0,
      ...(f.snippet ? { snippet: f.snippet.replace(/\s+/g, " ").trim() } : {}),
      ...(f.part ? { part: f.part } : {}),
      ...(found.key === SUMMARY ? { summary: true } : {}),
    }
  );
}

/** The files of a project whose texts hold one of `words` in its index of parts of words;
 * undefined when that does not tell of all. */
async function holding(ctx: Ctx, project: string, words: string[]) {
  const index = await gramsOf(ctx, project);
  if (!index) return undefined;
  const paths = new Set<string>();
  for (const word of words) {
    const query = { pattern: patternOf([word]), regex: true, caseSensitive: false };
    const found = grams.get(index).search({ ...query, topK: ALL_BLOCKS });
    for (;;) {
      const next = await found.next();
      if (!next.done) paths.add(next.value.path.slice(1));
      else if (next.value?.truncated !== false) return undefined;
      else break;
    }
  }
  return paths;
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
    const index = await wordsOf(ctx, scope.project);
    if (!index) continue;
    all.push(
      ...(await bestOf(ctx, scope, options, enough, may, async (depth, paths) => {
        const request = { topK: depth, ...(paths ? { paths } : {}) };
        text.setQuery(request, { queries: [query], topK: depth });
        const found: Omit<Found, "scope">[] = [];
        for await (const r of index.search(request)) {
          const native = text.getResult(r);
          if (native)
            found.push({
              path: r.path.slice(1),
              block: r.blockId,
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

/** The blocks whose text holds each of `query`'s words, at least as parts of others: those that hold
 * the longest one earliest first (in their title, that is, before in their text). */
async function byParts(
  ctx: Ctx,
  scopes: Scope[],
  query: string,
  options: SearchOptions,
  enough: number,
  may: ReturnType<typeof readable>,
): Promise<Found[]> {
  const parts = partsOf(query);
  const [part] = parts;
  if (!part) return [];
  const pattern = patternOf(parts);
  const all: Found[] = [];
  for (const scope of scopes) {
    const index = await gramsOf(ctx, scope.project);
    if (!index) continue;
    // looked up once, as deep as it goes: each lookup reads all the blocks that hold the part
    const found: Omit<Found, "scope">[] = [];
    let asked = 0;
    all.push(
      ...(await bestOf(ctx, scope, options, enough, may, async (depth, paths) => {
        if (depth <= asked) return found.slice(0, depth);
        asked = Math.max(depth, MAX_DEPTH);
        found.length = 0;
        const query = { pattern, regex: true, caseSensitive: false, topK: asked };
        for await (const r of grams.get(index).search({ ...query, ...(paths ? { paths } : {}) })) {
          const end = r.matches[0]?.end ?? 0;
          found.push({ path: r.path.slice(1), block: r.blockId, score: 1 / end, part });
        }
        return found.slice(0, depth);
      })),
    );
  }
  return all.sort(byScore);
}

// ---- the commands ------------------------------------------------------------------------------

/** What a command is found by, as two blocks of one document: a word of its name counts for more
 * than one of a long description. */
const NAME = "name";
const DOES = "does";
const commandPath = (id: string) => pathOf(encodeURIComponent(id));
const commandOf = (path: string) => decodeURIComponent(path.slice(1));

async function putCommands(ctx: Ctx, commands: CommandText[], meaning: boolean): Promise<void> {
  const { state } = ctx;
  const model = meaning
    ? await modelOf(ctx.shipped).catch((e) => {
        console.error("The model of search by meaning can't be read:", e);
        return undefined;
      })
    : undefined;
  const kept = state.map("command");
  let index = await opened(ctx, state.get("commands").name);
  if (!index || state.get("commands").model !== (model?.id ?? "")) {
    // another model's vectors can't be compared
    for (const [id] of kept.list()) kept.delete(id);
    if (index) await (await indexerOf(ctx)).deleteIndex(state.get("commands").name);
    const made = await newIndex(ctx, "c", "commands", (params) => {
      setFullTextConfig(params, TEXT, { language: "en" });
      setNgramConfig(params, GRAMS, {});
      if (model)
        setVectorConfig(params, VECTOR, { dimensionality: model.dimensionality, model: model.id });
    });
    index = made.index;
    state.put("commands", { name: made.name, model: model?.id ?? "" });
  }
  const now = new Map(commands.map((c) => [c.id, JSON.stringify([c.name, c.text])]));
  const before = new Map(kept.list());
  const gone = [...before].filter(([id, as]) => now.get(id) !== as).map(([id]) => id);
  const fresh = commands.filter((c) => before.get(c.id) !== now.get(c.id));
  if (!gone.length && !fresh.length) return;
  // first, so that what a stop leaves half done is put again
  for (const id of gone) kept.delete(id);
  const paths = [...new Set([...gone, ...fresh.map((c) => c.id)])].map((id) => ({
    path: commandPath(id),
  }));
  const blocks = fresh.flatMap(({ id, name, text }) => [
    { path: commandPath(id), blockId: NAME, content: name },
    ...(text ? [{ path: commandPath(id), blockId: DOES, content: text }] : []),
  ]);
  for (const access of [text, grams]) {
    await access.get(index).deleteDocuments(paths);
    if (blocks.length) await access.get(index).addDocument(blocks);
  }
  if (model) {
    await vector.get(index).deleteDocuments(paths);
    const made: VectorBlock[] = [];
    for (const { content, ...block } of blocks) {
      const embedding = await embedText(model, content);
      if (embedding) made.push({ ...block, embedding });
    }
    if (made.length) await vector.get(index).addDocument(made);
  }
  await index.flush();
  for (const { id } of fresh) kept.put(id, now.get(id) as string);
}

/** Every command found, the best first. */
async function findCommands(ctx: Ctx, { query, pattern }: CommandQuery): Promise<FoundCommand[]> {
  const { name, model: withModel } = ctx.state.get("commands");
  const index = await opened(ctx, name);
  if (!index) return [];
  const topK = MAX_DEPTH;
  /** The commands of these blocks, each once, in their order. */
  const ids = async (found: AsyncIterable<{ path: string }> | { path: string }[]) => {
    const all = new Set<string>();
    for await (const { path } of found) all.add(commandOf(path));
    return [...all];
  };
  const matching = (regex: string) =>
    ids(grams.get(index).search({ pattern: regex, regex: true, caseSensitive: false, topK }));
  const lists: [FoundBy, string[]][] = [];
  if (query) {
    const words = { topK };
    text.setQuery(words, { queries: [query], topK });
    lists.push(["words", await ids(index.search(words))]);
    const parts = partsOf(query);
    if (parts.length) lists.push(["parts", await matching(patternOf(parts))]);
    const model = withModel ? await modelOf(ctx.shipped).catch(() => undefined) : undefined;
    const embedding = model && (await embedQuery(model, query));
    if (embedding) {
      const near = { topK };
      vector.setQuery(near, { embeddings: [embedding], topK });
      const found: { path: string }[] = [];
      for await (const r of index.search(near))
        if ((vector.getResult(r)?.score ?? 0) >= MIN_SIMILARITY) found.push(r);
      lists.push(["meaning", await ids(found)]);
    }
  }
  const matched = pattern === undefined ? undefined : await matching(pattern);
  // both given: what the words find, among what the pattern does
  if (matched && !query) return matched.map((id) => ({ id, by: ["pattern"] }));
  const best = new Map<string, { score: number; by: FoundBy[] }>();
  for (const [by, list] of lists)
    for (const [rank, id] of list.entries()) {
      const other = best.get(id) ?? { score: 0, by: [] };
      other.score += rankScore(rank);
      // a whole word is a part too: not said twice
      if (by !== "parts" || !other.by.length) other.by.push(by);
      best.set(id, other);
    }
  return [...best]
    .filter(([id]) => !matched || matched.includes(id))
    .sort(([a, x], [b, y]) => y.score - x.score || (a < b ? -1 : 1))
    .map(([id, { by }]) => ({ id, by: matched ? [...by, "pattern"] : by }));
}

export const server = defineServer(
  {
    /** The runtime's commands as they are now: the index holds these, and no others. */
    putCommands: (ctx: Ctx, commands: CommandText[], meaning: boolean): Promise<void> =>
      serial(ctx, () => putCommands(ctx, commands, meaning)),
    /** The commands that match, the best first. */
    findCommands: (ctx: Ctx, query: CommandQuery): Promise<FoundCommand[]> =>
      findCommands(ctx, query),
    /** Puts a file into its project's index of words, instead of what is there of it: its number,
     * another one when `hash` is. Out of the other indexes until their steps come to it. None when
     * the project's indexes were dropped since the step was made, `drops` times by then. */
    put: (
      ctx: Ctx,
      project: string,
      file: { path: string; hash: string; sections: IndexedSection[] },
      blocks: IndexedBlock[],
      drops: number,
    ): Promise<number | undefined> =>
      serial(ctx, async () => {
        const { state } = ctx;
        if (dropsOf(ctx, project).all !== drops) return undefined;
        const key = fileKey(project, file.path);
        const before = state.map("file").get(key);
        if (before?.hash === file.hash) return before.rev;
        await remove(ctx, project, file.path);
        let index = await wordsOf(ctx, project);
        if (!index) {
          const made = await newIndex(ctx, "i", project, (params) =>
            setFullTextConfig(params, TEXT, { language: "en" }),
          );
          index = made.index;
          state.map("index").put(project, made.name);
        }
        if (blocks.length) await text.get(index).addDocument(placed(file.path, blocks));
        await index.flush();
        const rev = state.get("rev") + 1;
        state.put("rev", rev);
        const { path, hash, sections } = file;
        state.map("file").put(key, { path, hash, sections, rev });
        return rev;
      }),
    /** A file is gone. */
    remove: (ctx: Ctx, project: string, path: string): Promise<void> =>
      serial(ctx, () => remove(ctx, project, path)),
    /** Puts the file numbered `rev` into its project's index of parts of words, unless that was
     * dropped since (`drops`, as for `put`). */
    cut: (
      ctx: Ctx,
      project: string,
      path: string,
      rev: number,
      blocks: IndexedBlock[],
      drops: number,
    ): Promise<void> =>
      serial(ctx, async () => {
        const { state } = ctx;
        const key = fileKey(project, path);
        if (dropsOf(ctx, project).grams !== drops) return;
        if (!current(ctx, project, path, rev) || state.map("cut").get(key) === rev) return;
        let index = await gramsOf(ctx, project);
        if (!index) {
          const made = await newIndex(ctx, "g", project, (params) =>
            setNgramConfig(params, GRAMS, {}),
          );
          index = made.index;
          state.map("grams").put(project, made.name);
        }
        // one cut short may have put it there already
        await grams.get(index).deleteDocuments([{ path: pathOf(path) }]);
        if (blocks.length) await grams.get(index).addDocument(placed(path, blocks));
        await index.flush();
        state.map("cut").put(key, rev);
      }),
    /** Makes the vectors of some blocks of the file numbered `rev`, the first ones or, with
     * `part`, more, or the last. Whether to go on with the next: not when they are all made, nor
     * when the vectors were dropped since (`drops`, as for `put`). */
    embed: (
      ctx: Ctx,
      project: string,
      path: string,
      rev: number,
      blocks: IndexedBlock[],
      part: { first: boolean; last: boolean },
      drops: number,
    ): Promise<boolean> =>
      serial(ctx, async () => {
        const { state } = ctx;
        if (dropsOf(ctx, project).vectors !== drops) return false;
        const model = await modelOf(ctx.shipped);
        const key = fileKey(project, path);
        if (!model || !current(ctx, project, path, rev)) return false;
        if (state.map("vectors").get(project)?.model !== model.id) {
          // another model's vectors can't be compared
          await dropOther(ctx, project, "vectors");
          const { name } = await newIndex(ctx, "v", project, (params) =>
            setVectorConfig(params, VECTOR, {
              dimensionality: model.dimensionality,
              model: model.id,
            }),
          );
          state.map("vectors").put(project, { name, model: model.id });
        }
        if (state.map("embedded").get(key) === rev) return false;
        const index = await vectorsOf(ctx, project);
        if (!index) throw new Error("The index of vectors is gone");
        if (part.first) await vector.get(index).deleteDocuments([{ path: pathOf(path) }]);
        const made: VectorBlock[] = [];
        for (const [blockId, content] of blocks) {
          const embedding = await embedText(model, content);
          // no vector for a text of which the model knows no word: found by its words only
          if (embedding) made.push({ path: pathOf(path), blockId, embedding });
        }
        if (made.length) await vector.get(index).addDocument(made);
        await index.flush();
        if (part.last) state.map("embedded").put(key, rev);
        return !part.last;
      }),
    /** The model the application ships for search by meaning, if any. */
    model: async (ctx: Ctx): Promise<string | undefined> => (await modelOf(ctx.shipped))?.id,
    /** Drops what the choices of these projects leave out: all the indexes of one that is off, and
     * the index of parts of words, five times as large as the texts, where that is off. Also where
     * there is none yet and the steps that run (`by`) are about to make it. `kept`: the choice, to
     * be answered by `choice`. */
    follow: async (ctx: Ctx, projects: Followed[]): Promise<void> => {
      const { state } = ctx;
      const work: Promise<void>[] = [];
      for (const { project, on, parts, by, kept } of projects) {
        if (kept !== undefined && state.map("choice").get(project) !== kept)
          state.map("choice").put(project, kept);
        if (!on) {
          if (by?.on || typeof state.map("index").get(project) === "string")
            work.push(dropCounted(ctx, project, "all"));
        } else if (!parts && ((by?.on && by.parts) || state.map("grams").get(project)))
          work.push(dropCounted(ctx, project, "grams"));
      }
      await Promise.all(work);
    },
    /** The choice last heeded for a project, as `follow` was given it. */
    choice: ({ state }: Ctx, project: string): string | undefined =>
      state.map("choice").get(project),
    /** Drops a project's vectors: made again when search by meaning is turned on again. */
    dropVectors: (ctx: Ctx, project: string): Promise<void> => dropCounted(ctx, project, "vectors"),
    /** How often each of a project's indexes was dropped: each time, all files are to be put in it
     * again. */
    drops: (ctx: Ctx, project: string): Record<Dropped, number> => dropsOf(ctx, project),
    /** Notes when a project's files were last looked at. */
    scanned: (ctx: Ctx, project: string, at: number): Promise<void> =>
      serial(ctx, async () => ctx.state.map("scanned").put(project, at)),
    /** The projects that have an index. */
    indexed: (ctx: Ctx): string[] => indexNames(ctx).map(([project]) => project),
    /** Which projects have files that their ways don't find yet, or none that was ever looked for. */
    late: async (ctx: Ctx, projects: { project: string; ways: Ways }[]): Promise<string[]> => {
      const { state } = ctx;
      const id = projects.some((p) => p.ways.meaning)
        ? (await modelOf(ctx.shipped))?.id
        : undefined;
      return projects.flatMap(({ project, ways }) => {
        const model = ways.meaning ? id : undefined;
        if (!model && !ways.parts) return [];
        if (state.map("scanned").get(project) === undefined) return model ? [project] : [];
        const made = [
          ...(model ? [state.map("embedded")] : []),
          ...(ways.parts ? [state.map("cut")] : []),
        ].map((map) => new Map(map.list(filePrefix(project))));
        const behind = state
          .map("file")
          .list(filePrefix(project))
          .some(([key, { rev }]) => made.some((m) => m.get(key) !== rev));
        return behind ? [project] : [];
      });
    },
    /** How a project's index differs from `known`, the files the chain has put there with their
     * numbers: those it holds besides, and those it lacks. */
    compare: (
      ctx: Ctx,
      project: string,
      known: [path: string, rev: number][],
    ): { strays: string[]; missing: string[] } => {
      const held = new Map(filesOf(ctx, { project, prefix: "" }).map((f) => [f.path, f.rev]));
      const missing = known.filter(([path, rev]) => (held.get(path) ?? 0) < rev);
      for (const [path] of known) held.delete(path);
      return { strays: [...held.keys()], missing: missing.map(([path]) => path) };
    },
    /** Drops what is kept of projects that are not among these. */
    keep: (ctx: Ctx, projects: string[]): Promise<void> =>
      serial(ctx, async () => {
        for (const [project] of indexNames(ctx))
          if (!projects.includes(project)) await drop(ctx, project);
        const choices = ctx.state.map("choice");
        for (const [project] of choices.list())
          if (!projects.includes(project)) choices.delete(project);
      }),
    /** The indexes as the caller sees them: only the files they may read are counted. */
    status: async (ctx: Ctx, scopes: Scope[], ways: Ways): Promise<Counted[]> => {
      const { state, access } = ctx;
      const id = scopes.some((s) => (s.ways ?? ways).meaning)
        ? (await modelOf(ctx.shipped).catch(() => undefined))?.id
        : undefined;
      const files = scopes.map((scope) => ({ scope, files: filesOf(ctx, scope) }));
      const uris = files.flatMap(({ scope, files }) =>
        files.map((f) => uriOf(scope.project, f.path)),
      );
      const allowed = await access.check(uris);
      return files.map(({ scope: { project, ways: own = ways }, files }) => {
        const model = own.meaning ? id : undefined;
        const seen = files.filter((f) => allowed[uriOf(project, f.path)] !== "hidden");
        const indexed = state.map("scanned").get(project);
        const made =
          model && state.map("vectors").get(project)?.model === model
            ? new Map(state.map("embedded").list(filePrefix(project)))
            : undefined;
        const cut = own.parts ? new Map(state.map("cut").list(filePrefix(project))) : undefined;
        return {
          project,
          documents: seen.length,
          blocks: seen.reduce((n, f) => n + f.sections.filter((s) => s.key !== SUMMARY).length, 0),
          ...(indexed ? { indexed } : {}),
          ...(model
            ? { meaning: seen.filter((f) => made?.get(fileKey(project, f.path)) === f.rev).length }
            : {}),
          ...(own.parts
            ? { parts: seen.filter((f) => cut?.get(fileKey(project, f.path)) === f.rev).length }
            : {}),
        };
      });
    },
    /** Which of `uris` the caller may read. */
    visible: async ({ access }: Ctx, uris: string[]): Promise<string[]> => {
      const allowed = await access.check(uris);
      return uris.filter((u) => allowed[u] !== "hidden");
    },
    /** The sections that match `query` best in `scopes`, only those the caller may read: by their
     * words, and by parts of words and their meaning when those are on, in one order. */
    search: async (
      ctx: Ctx,
      scopes: Scope[],
      query: string,
      options: SearchOptions,
    ): Promise<FoundSection[]> => {
      const limit = Math.max(0, options.limit);
      const { by } = options;
      const having = (way: keyof Ways) =>
        !by || by.includes(way) ? scopes.filter((s) => (s.ways ?? options.ways)[way]) : [];
      const [meaning, parts] = [having("meaning"), having("parts")];
      const may = readable(ctx);
      // a section may be found by several of its pieces
      const deep = Math.max(limit, FUSED);
      // when one of these fails, the words are found all the same
      const missed = (way: string) => (e: unknown) => {
        console.error(`Search by ${way} failed:`, e);
        return [];
      };
      const near = meaning.length
        ? await byMeaning(ctx, meaning, query, options, deep, may).catch(missed("meaning"))
        : [];
      const within = parts.length
        ? await byParts(ctx, parts, query, options, deep, may).catch(missed("parts of words"))
        : [];
      const several = near.length + within.length > 0;
      const words =
        !by || by.includes("words") ? await byWords(ctx, scopes, query, options, deep, may) : [];
      const best = new Map<string, Found & { by: Hit["by"] }>();
      for (const [by, list] of [
        ["words", words],
        ["parts", within],
        ["meaning", near],
      ] as const) {
        /** The sections of this list so far: each counts once, by its best piece. */
        const listed = new Set<string>();
        /** How many sections are before it: a summary moves none of them down. */
        let rank = 0;
        for (const f of list) {
          const key = `${uriOfFound(f)}#${f.block.split(".")[0]}`;
          if (listed.has(key)) continue;
          // one list alone keeps its own scores
          const score = several ? rankScore(rank) : f.score;
          listed.add(key);
          if (!f.summary) rank++;
          const other = best.get(key);
          best.set(
            key,
            other
              ? {
                  ...other,
                  score: other.score + score,
                  // a whole word is a part too: not said twice
                  by: by === "parts" ? other.by : [...other.by, by],
                }
              : { ...f, score, by: [by] },
          );
        }
      }
      const hits: FoundSection[] = [];
      let sections = 0;
      for (const f of [...best.values()].sort(byScore)) {
        if (sections >= limit) break;
        const found = sectionFound(ctx, f, f.by);
        if (!found) continue;
        hits.push(found);
        if (!found.summary) sections++;
      }
      // a summary takes no section's place, and tells nothing new of a file that is found anyway
      const files = new Set(hits.flatMap((h) => (h.summary ? [] : [h.uri])));
      let left = Math.min(limit, BESIDE);
      return hits.filter((h) => !h.summary || (!files.has(h.uri) && left-- > 0));
    },
    /** The model of search by meaning; null when the application ships none. */
    meaningModel: async (ctx: Ctx): Promise<string | null> =>
      (await modelOf(ctx.shipped))?.id ?? null,
    closest: async (ctx: Ctx, phrases: string[], text: string): Promise<number[]> => {
      const model = await modelOf(ctx.shipped);
      if (!model) throw new Error("This application has no model of meaning");
      return closestIn(model, phrases, text);
    },

    /** The documents nearest in meaning to `text`, each by its nearest section, only those the
     * caller may read and not `except`; undefined where there is no search by meaning. */
    similar: async (
      ctx: Ctx,
      scopes: Scope[],
      text: string,
      options: SearchOptions,
      except?: string,
    ): Promise<FoundSection[] | undefined> => {
      const near = scopes.filter((s) => (s.ways ?? options.ways).meaning);
      const model = near.length ? await modelOf(ctx.shipped) : undefined;
      if (!model) return undefined;
      const embedding = await embedText(model, text);
      if (!embedding) return [];
      const choosing = { ...options, documents: true, ...(except ? { except } : {}) };
      const vector = { id: model.id, embedding };
      const all = await nearest(ctx, near, vector, choosing, options.limit, readable(ctx));
      const best = new Map<string, FoundSection>();
      for (const f of all) {
        if (best.size >= options.limit) break;
        const uri = uriOfFound(f);
        const found = best.has(uri) ? undefined : sectionFound(ctx, f, ["meaning"]);
        if (found) best.set(uri, found);
      }
      return [...best.values()];
    },
    /** The files of `scopes` that the caller may read, by path, without those whose texts hold none
     * of `words`, as far as the indexes of parts of words tell. */
    files: async (
      ctx: Ctx,
      scopes: Scope[],
      options: { words?: string[]; extensions?: string[]; ways: Ways },
    ): Promise<{ project: string; path: string }[]> => {
      const { words, ways } = options;
      const kinds = extensionsIn(options.extensions);
      const found = new Map<string, { project: string; path: string }>();
      for (const scope of scopes) {
        const { project } = scope;
        const parts = words && (scope.ways ?? ways).parts;
        // read before the index is asked: one put there meanwhile is not in its answer
        const cut = parts ? new Map(ctx.state.map("cut").list(filePrefix(project))) : undefined;
        const held = parts ? await holding(ctx, project, words) : undefined;
        for (const { path, rev } of filesOf(ctx, scope)) {
          if (kinds && !kinds.has(extensionOf(path))) continue;
          // one that is not in that index yet may hold them
          const told = held && cut?.get(fileKey(project, path)) === rev;
          if (!told || held.has(path)) found.set(uriOf(project, path), { project, path });
        }
      }
      const sees = await readable(ctx)([...found.keys()]);
      return [...found].filter(([uri]) => sees(uri)).map(([, file]) => file);
    },
  },
  { state },
);

/** The server part as the runtime half calls it (through the fragment's adapters, adapter.ts). */
export type ServerPart = Remote<typeof server>;
