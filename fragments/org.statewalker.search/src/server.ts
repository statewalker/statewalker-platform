// The search fragment's server half (statewalker/statewalker-root#862): the indexes, one per
// project, on statewalker-search's SQLite indexer (FTS5) in the instance's own SQLite storage
// (`ctx.storage`, its Durable Object's on every host), so they survive the runtime's sleep with
// nothing to load and are only brought up to date, never rebuilt. Beside each index, its documents
// in the kv (`doc/<project>/<path>`: hash, mtime, size and blocks with their text), which the
// scan compares and a hit is read from. A search answers only what the caller may read
// (`access.check`); the runtime drops a hidden URI again.

import { defineServer, type Kv, type Remote, type ServerContext } from "@statewalker/core.kernel";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { DocumentPath, Index, Indexer } from "@statewalker/indexer-api";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import { createSqliteIndexer, newSqliteFullTextProvider } from "@statewalker/indexer-sqlite";
import type { Hit, IndexStatus } from "./api.js";
import { extensionOf, type TextBlock } from "./blocks.js";

/** What the kv keeps of a document. */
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
}

const TEXT = "text";
const text = newFullTextAccess(TEXT);
/** How deep a search reads into an index at most, looking for hits the caller may read. */
const MAX_DEPTH = 2000;

const docPrefix = (project: string) => `doc/${encodeURIComponent(project)}/`;
const docKey = (project: string, path: string) => `${docPrefix(project)}${path}`;
const uriOf = (project: string, path: string) => `${project}/${path}`;
/** Whether a path is `prefix` or under it ("" holds every path). */
export const at = (prefix: string) => (path: string) =>
  !prefix || path === prefix || path.startsWith(`${prefix}/`);

/** A project's documents, all or those at or under `scope.prefix` (a file's path or a folder's). */
function docsOf(kv: Kv, scope: Scope): StoredDoc[] {
  const inScope = at(scope.prefix);
  return kv
    .list(`${docPrefix(scope.project)}${scope.prefix}`)
    .map(([, v]) => v as StoredDoc)
    .filter((d) => inScope(d.path));
}

// The indexer of an instance's storage, opened once while it is awake: by its kv, which the
// instance replaces when it is purged (its tables dropped).
const indexers = new WeakMap<Kv, Promise<Indexer>>();
function indexerOf(ctx: ServerContext): Promise<Indexer> {
  let indexer = indexers.get(ctx.kv);
  if (!indexer) {
    indexer = createSqliteIndexer({
      db: newDoSqliteDb(ctx.storage),
      providers: [newSqliteFullTextProvider()],
    });
    indexers.set(ctx.kv, indexer);
    indexer.catch(() => indexers.delete(ctx.kv));
  }
  return indexer;
}

/** A project's index: named `i<n>` (its tables' names stay short), created when `create`. */
async function indexOf(ctx: ServerContext, project: string, create: true): Promise<Index>;
async function indexOf(
  ctx: ServerContext,
  project: string,
  create?: boolean,
): Promise<Index | null>;
async function indexOf(ctx: ServerContext, project: string, create = false) {
  const { kv } = ctx;
  const indexer = await indexerOf(ctx);
  let name = kv.get<string>(`index/${project}`);
  if (name) {
    const found = await indexer.getIndex(name);
    if (found || !create) return found;
  }
  if (!create) return null;
  if (!name) {
    const n = (kv.get<number>("index/next") ?? 0) + 1;
    kv.put("index/next", n);
    name = `i${n}`;
    kv.put(`index/${project}`, name);
  }
  const params = { name, metadata: { project } };
  setFullTextConfig(params, TEXT, { language: "en" });
  return indexer.createIndex({ ...params, overwrite: true });
}

const pathOf = (path: string) => `/${path}` as DocumentPath;

export const server = defineServer({
  /** A project's documents (under a folder) as the scan compares them: no blocks. */
  docs: ({ kv }, scope: Scope): Omit<StoredDoc, "blocks">[] =>
    docsOf(kv, scope).map(({ path, hash, mtime, size }) => ({ path, hash, mtime, size })),
  /** Puts documents into a project's index (replacing their blocks) and drops others. */
  apply: async (ctx, project: string, put: StoredDoc[], removed: string[]): Promise<void> => {
    if (!put.length && !removed.length) return;
    const index = await indexOf(ctx, project, true);
    const fulltext = text.get(index);
    const gone = [...removed, ...put.map((d) => d.path)];
    if (gone.length) await fulltext.deleteDocuments(gone.map((p) => ({ path: pathOf(p) })));
    const blocks = put.flatMap((d) =>
      d.blocks.map((b, i) => ({
        path: pathOf(d.path),
        blockId: String(i),
        content: `${b.title}\n${b.text}`,
      })),
    );
    if (blocks.length) await fulltext.addDocument(blocks);
    await index.flush();
    for (const path of removed) ctx.kv.delete(docKey(project, path));
    for (const doc of put) ctx.kv.put(docKey(project, doc.path), doc);
  },
  /** A document touched, not changed: its mtime and size only. */
  touch: ({ kv }, project: string, path: string, mtime?: number, size?: number): void => {
    const doc = kv.get<StoredDoc>(docKey(project, path));
    if (doc) kv.put(docKey(project, path), { ...doc, mtime, size });
  },
  scanned: ({ kv }, project: string, at: number): void => kv.put(`scanned/${project}`, at),
  /** A project's index is gone with its project: its documents and its tables. */
  drop: async (ctx, project: string): Promise<void> => {
    for (const [k] of ctx.kv.list(docPrefix(project))) ctx.kv.delete(k);
    ctx.kv.delete(`scanned/${project}`);
    const name = ctx.kv.get<string>(`index/${project}`);
    if (name) await (await indexerOf(ctx)).deleteIndex(name);
    ctx.kv.delete(`index/${project}`);
  },
  /** The indexes as the caller sees them: only the documents they may read are counted. */
  status: async ({ kv, access }, scopes: Scope[]): Promise<IndexStatus[]> => {
    const docs = scopes.map((scope) => ({ scope, docs: docsOf(kv, scope) }));
    const uris = docs.flatMap(({ scope, docs }) => docs.map((d) => uriOf(scope.project, d.path)));
    const allowed = await access.check(uris);
    return docs.map(({ scope, docs }) => {
      const seen = docs.filter((d) => allowed[uriOf(scope.project, d.path)] !== "hidden");
      const indexed = kv.get<number>(`scanned/${scope.project}`);
      return {
        project: scope.project,
        documents: seen.length,
        blocks: seen.reduce((n, d) => n + d.blocks.length, 0),
        ...(indexed ? { indexed } : {}),
      };
    });
  },
  /** Which of `uris` the caller may read. */
  visible: async ({ access }, uris: string[]): Promise<string[]> => {
    const allowed = await access.check(uris);
    return uris.filter((u) => allowed[u] !== "hidden");
  },
  /** A document's block with its text; undefined when the caller may not read it. */
  block: async ({ kv, access }, project: string, path: string, key?: string) => {
    const doc = kv.get<StoredDoc>(docKey(project, path));
    const block =
      (key === undefined ? undefined : doc?.blocks.find((b) => b.key === key)) ?? doc?.blocks[0];
    if (!doc || !block) return undefined;
    const uri = uriOf(project, path);
    if ((await access.check([uri]))[uri] === "hidden") return undefined;
    return { uri, project, path, ...block };
  },
  /** The blocks that match `query` best in `scopes`, only those the caller may read: each index
   * is read deeper until enough are found or it holds no more. */
  search: async (ctx, scopes: Scope[], query: string, options: SearchOptions): Promise<Hit[]> => {
    const { kv, access } = ctx;
    const limit = Math.max(0, options.limit);
    const extensions = options.extensions?.length
      ? new Set(options.extensions.map((e) => e.replace(/^\./, "").toLowerCase()))
      : undefined;
    const allowed = new Map<string, boolean>();
    const hits: Hit[] = [];
    for (const scope of scopes) {
      const index = await indexOf(ctx, scope.project);
      if (!index) continue;
      const docs = new Map<string, StoredDoc | undefined>();
      const inScope = at(scope.prefix);
      for (let depth = Math.max(limit * 4, 40); ; depth *= 4) {
        const request = {
          topK: depth,
          ...(scope.prefix ? { paths: [pathOf(scope.prefix)] } : {}),
        };
        text.setQuery(request, { queries: [query], topK: depth });
        const found: { path: string; blockId: string; score: number; snippet: string }[] = [];
        for await (const r of index.search(request)) {
          const native = text.getResult(r);
          if (native) found.push({ ...native, path: r.path.slice(1) });
        }
        const candidates = found.filter(
          (r) => inScope(r.path) && (!extensions || extensions.has(extensionOf(r.path))),
        );
        const unknown = [
          ...new Set(
            candidates.map((r) => uriOf(scope.project, r.path)).filter((u) => !allowed.has(u)),
          ),
        ];
        if (unknown.length) {
          const checked = await access.check(unknown);
          for (const u of unknown) allowed.set(u, checked[u] !== "hidden");
        }
        const seen = candidates.filter((r) => allowed.get(uriOf(scope.project, r.path)));
        if (seen.length >= limit || found.length < depth || depth >= MAX_DEPTH) {
          for (const r of seen) {
            if (!docs.has(r.path))
              docs.set(r.path, kv.get<StoredDoc>(docKey(scope.project, r.path)));
            const block = docs.get(r.path)?.blocks[Number(r.blockId)];
            if (!block) continue;
            hits.push({
              uri: uriOf(scope.project, r.path),
              project: scope.project,
              path: r.path,
              key: block.key,
              title: block.title,
              startLine: block.startLine,
              endLine: block.endLine,
              score: r.score,
              snippet: r.snippet.replace(/\s+/g, " ").trim(),
              ...(options.text ? { text: block.text } : {}),
            });
          }
          break;
        }
      }
    }
    return hits.sort((a, b) => b.score - a.score || a.uri.localeCompare(b.uri)).slice(0, limit);
  },
});

/** The server part as the runtime half calls it (through the fragment's adapter, `SearchIndex`). */
export type ServerPart = Remote<typeof server>;
