// The search fragment's server half (statewalker/statewalker-root#862): the indexes, one per
// project, on statewalker-search's SQLite indexer (FTS5) in the instance's own SQLite storage
// (`ctx.storage`, its Durable Object's on every host), so they survive the runtime's sleep with
// nothing to load and are only brought up to date, never rebuilt. Beside each index, its documents
// in its stored state (`doc/<project>/<path>`: hash, mtime, size and blocks with their text), which the
// scan compares and a hit is read from. A search answers only what the caller may read
// (`access.check`); the runtime drops a hidden URI again.

import { defineServer, type Remote, type ServerContext } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { DocumentPath, Index, Indexer } from "@statewalker/indexer-api";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import { createSqliteIndexer, newSqliteFullTextProvider } from "@statewalker/indexer-sqlite";
import type { Hit, IndexStatus } from "./api.js";
import { at, extensionOf, type TextBlock } from "./blocks.js";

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
}

const TEXT = "text";
const text = newFullTextAccess(TEXT);
/** How deep a search reads into an index at most, looking for hits the caller may read. */
const MAX_DEPTH = 2000;

/** Its stored state: each project's documents (`doc/<project, URI-encoded>/<path>`), its index's
 * name (`index/<project>`) beside the sequence the names come from (`index/next`), and when it
 * was last scanned (`scanned/<project>`). */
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
      providers: [newSqliteFullTextProvider()],
    });
    indexers.set(ctx.state, indexer);
    indexer.catch(() => indexers.delete(ctx.state));
  }
  return indexer;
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
    const n = Number(indexes.get("next") ?? 0) + 1;
    indexes.put("next", n);
    name = `i${n}`;
    indexes.put(project, name);
  }
  const params = { name, metadata: { project } };
  setFullTextConfig(params, TEXT, { language: "en" });
  return indexer.createIndex({ ...params, overwrite: true });
}

const pathOf = (path: string) => `/${path}` as DocumentPath;

export const server = defineServer(
  {
    /** A project's documents (under a folder) as the scan compares them: no blocks. */
    docs: (ctx: Ctx, scope: Scope): Omit<StoredDoc, "blocks">[] =>
      docsOf(ctx, scope).map(({ path, hash, mtime, size }) => ({ path, hash, mtime, size })),
    /** Puts documents into a project's index (replacing their blocks) and drops others. */
    apply: async (
      ctx: Ctx,
      project: string,
      put: StoredDoc[],
      removed: string[],
    ): Promise<void> => {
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
      for (const path of removed) ctx.state.map("doc").delete(docKey(project, path));
      for (const doc of put) ctx.state.map("doc").put(docKey(project, doc.path), doc);
    },
    /** A document touched, not changed: its mtime and size only. */
    touch: ({ state }: Ctx, project: string, path: string, mtime?: number, size?: number): void => {
      const doc = state.map("doc").get(docKey(project, path));
      if (doc) state.map("doc").put(docKey(project, path), { ...doc, mtime, size });
    },
    scanned: ({ state }: Ctx, project: string, at: number): void =>
      state.map("scanned").put(project, at),
    /** A project's index is gone with its project: its documents and its tables. */
    drop: async (ctx: Ctx, project: string): Promise<void> => {
      const docs = ctx.state.map("doc");
      for (const [sub] of docs.list(docPrefix(project))) docs.delete(sub);
      ctx.state.map("scanned").delete(project);
      const name = indexNameOf(ctx, project);
      if (name) await (await indexerOf(ctx)).deleteIndex(name);
      ctx.state.map("index").delete(project);
    },
    /** The indexes as the caller sees them: only the documents they may read are counted. */
    status: async (ctx: Ctx, scopes: Scope[]): Promise<IndexStatus[]> => {
      const { state, access } = ctx;
      const docs = scopes.map((scope) => ({ scope, docs: docsOf(ctx, scope) }));
      const uris = docs.flatMap(({ scope, docs }) => docs.map((d) => uriOf(scope.project, d.path)));
      const allowed = await access.check(uris);
      return docs.map(({ scope, docs }) => {
        const seen = docs.filter((d) => allowed[uriOf(scope.project, d.path)] !== "hidden");
        const indexed = state.map("scanned").get(scope.project);
        return {
          project: scope.project,
          documents: seen.length,
          blocks: seen.reduce((n, d) => n + d.blocks.length, 0),
          ...(indexed ? { indexed } : {}),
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
    /** The blocks that match `query` best in `scopes`, only those the caller may read: each index
     * is read deeper until enough are found or it holds no more. */
    search: async (
      ctx: Ctx,
      scopes: Scope[],
      query: string,
      options: SearchOptions,
    ): Promise<Hit[]> => {
      const { state, access } = ctx;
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
                docs.set(r.path, state.map("doc").get(docKey(scope.project, r.path)));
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
  },
  { state },
);

/** The server part as the runtime half calls it (through the fragment's adapter, `SearchIndex`). */
export type ServerPart = Remote<typeof server>;
