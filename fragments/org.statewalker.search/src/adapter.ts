// The search fragment's adapter (ADR fragment-declaration-api, point 2): the only gateway of its
// commands and view to its server part. Its reads act as the call's caller (the server part
// answers only what they may read, `access.check`); its indexes act as the runtime, an explicit
// choice: files are read as the runtime, so an index is the same whoever used it last.

import { adapter } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { type BlockText, type Hit, ID, type IndexStatus, MEANING } from "./api.js";
import { type Indexes, indexesOf } from "./indexing.js";
import type { Scope, SearchOptions, server } from "./server.js";

export interface SearchIndexApi {
  /** Which of `uris` the caller may read. */
  visible(uris: string[]): Promise<string[]>;
  /** The blocks matching `query` best in `scopes`, only those the caller may read. */
  search(scopes: Scope[], query: string, options: SearchOptions): Promise<Hit[]>;
  /** The indexes of `scopes`, counting only what the caller may read. */
  status(scopes: Scope[]): Promise<IndexStatus[]>;
  /** A document's block with its text; undefined when the caller may not read it. */
  block(project: string, path: string, key?: string): Promise<BlockText | undefined>;
  /** Starts what search by meaning does by itself, when the setting is on and there is a model: the
   * vectors, and the first scan of the indexes that never had one. */
  start(): Promise<void>;
  /** The workspace's indexes, brought up to date as the runtime. */
  readonly indexes: Indexes;
}

/** Internal to the fragment: other fragments run its commands. */
export const SearchIndex = declare(ID).adapter<SearchIndexApi>("index");

/** Whether search by meaning is on (the setting). */
const meaningOn = async (f: { setting(key: typeof MEANING): Promise<unknown> }) =>
  (await f.setting(MEANING)) !== false;

export const searchIndex = () =>
  adapter<SearchIndexApi, typeof server, { [MEANING]: boolean }>(SearchIndex, (f) => ({
    visible: (uris) => f.server.visible(uris),
    search: async (scopes, query, options) =>
      f.server.search(scopes, query, { ...options, meaning: await meaningOn(f) }),
    status: async (scopes) => f.server.status(scopes, await meaningOn(f)),
    block: (project, path, key) => f.server.block(project, path, key),
    start: async () => {
      const { server } = f.asRuntime();
      if (await server.follow(await meaningOn(f))) await indexesOf(f.workspace, server).ahead();
    },
    get indexes() {
      return indexesOf(f.workspace, f.asRuntime().server);
    },
  }));
