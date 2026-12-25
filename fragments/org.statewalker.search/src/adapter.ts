// The search fragment's adapter (ADR fragment-declaration-api, point 2): the only gateway of its
// commands and view to its server part. Its reads act as the call's caller (the server part
// answers only what they may read, `access.check`); its indexes act as the runtime, an explicit
// choice: files are read as the runtime, so an index is the same whoever used it last.

import { adapter } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { type BlockText, type Hit, ID, type IndexStatus, MEANING, PARTS } from "./api.js";
import { type Indexes, indexesOf } from "./indexing.js";
import type { Scope, SearchOptions, server, Ways } from "./server.js";

export interface SearchIndexApi {
  /** Which of `uris` the caller may read. */
  visible(uris: string[]): Promise<string[]>;
  /** The blocks matching `query` best in `scopes`, only those the caller may read. */
  search(scopes: Scope[], query: string, options: Omit<SearchOptions, "ways">): Promise<Hit[]>;
  /** The indexes of `scopes`, counting only what the caller may read. */
  status(scopes: Scope[]): Promise<IndexStatus[]>;
  /** A document's block with its text; undefined when the caller may not read it. */
  block(project: string, path: string, key?: string): Promise<BlockText | undefined>;
  /** Starts what the server part does by itself: the indexes of parts of words, and where search by
   * meaning is on and there is a model, the vectors and the first scan of the indexes that never
   * had one. */
  start(): Promise<void>;
  /** The workspace's indexes, brought up to date as the runtime. */
  readonly indexes: Indexes;
}

/** Internal to the fragment: other fragments run its commands. */
export const SearchIndex = declare(ID).adapter<SearchIndexApi>("index");

/** The ways to find, beside the words, that are on (the settings). */
async function waysOf(f: { setting(key: Way): Promise<unknown> }): Promise<Ways> {
  const [meaning, parts] = await Promise.all([f.setting(MEANING), f.setting(PARTS)]);
  return { meaning: meaning !== false, parts: parts === true };
}
type Way = typeof MEANING | typeof PARTS;

export const searchIndex = () =>
  adapter<SearchIndexApi, typeof server, Record<Way, boolean>>(SearchIndex, (f) => ({
    visible: (uris) => f.server.visible(uris),
    search: async (scopes, query, options) =>
      f.server.search(scopes, query, { ...options, ways: await waysOf(f) }),
    status: async (scopes) => f.server.status(scopes, await waysOf(f)),
    block: (project, path, key) => f.server.block(project, path, key),
    start: async () => {
      const { server } = f.asRuntime();
      if (await server.follow(await waysOf(f))) await indexesOf(f.workspace, server).ahead();
    },
    get indexes() {
      return indexesOf(f.workspace, f.asRuntime().server);
    },
  }));
