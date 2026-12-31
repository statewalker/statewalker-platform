// The documents of a collection (`org.statewalker.collections`), of any project, searched instead of a
// wiki's folder: the search is held to them by the caller's rights, as a chat's agent is.

import { type Ctx, fail, isFail, plainUri, withCaller } from "@statewalker/core.sdk";
import { chosen } from "@statewalker/core.sdk/access";
import { withinFiles } from "@statewalker/core.sdk/access/tokens";
import { GetCollection, ListDocuments } from "@statewalker/fragment.collections/api";
import { MAX_LIMIT, Search } from "@statewalker/fragment.search/api";
import { Ask, type SearchResult } from "./api.js";
import { citation, placeOf } from "./index-core.js";

export interface Collected {
  uri: string;
  /** What it takes, as `chosen` reads it. */
  files: string[];
}

/** `<project>/<path>` of a file's URI, as a collection names it. */
const pathOf = (uri: string) => plainUri(uri.replace("resource://", ""));

/** The collection `uri`, which the caller may read. */
export async function collected(ctx: Ctx, uri: string): Promise<Collected> {
  if (!ctx.workspace.registry.command(GetCollection.id))
    return fail(Ask, "no-collection", { collection: uri });
  try {
    const { files } = await ctx.runtime.run(GetCollection, { collection: uri });
    return { uri, files };
  } catch (e) {
    if (isFail(e, GetCollection, "not-found") || isFail(e, GetCollection, "not-a-collection"))
      return fail(Ask, "no-collection", { collection: uri });
    throw e;
  }
}

/** The sections of its documents that match best, with their text. */
export async function findIn(
  ctx: Ctx,
  { files }: Collected,
  query: string,
  limit: number,
  size: number,
): Promise<(SearchResult & { text: string })[]> {
  let runtime = ctx.runtime;
  let held = false;
  if (ctx.caller)
    try {
      runtime = withCaller(ctx, withinFiles(ctx.caller, files)).runtime;
      held = true;
    } catch {
      // more names than a token carries: what is found is sifted instead
    }
  const { results } = await runtime.run(Search, {
    query,
    size,
    // the runtime's own work has no rights to narrow either
    limit: held ? limit : MAX_LIMIT,
    // an answer cites what the documents say, not what a model said of them
    summaries: false,
  });
  return results
    .filter(({ uri }) => chosen(files, pathOf(uri)))
    .slice(0, limit)
    .map((hit) => {
      const path = pathOf(hit.uri);
      return {
        wiki: ctx.workspace.resource(hit.uri).mount.mountPoint,
        uri: hit.uri,
        path,
        section: hit.key,
        title: hit.title,
        ...placeOf(hit),
        score: hit.score,
        snippet: hit.snippet,
        cite: citation(path, hit.key),
        text: hit.text ?? "",
      };
    });
}

/** How many documents it has for the caller, and how many of them the search could not read. */
export async function howMany(ctx: Ctx, { uri }: Collected) {
  const { documents } = await ctx.runtime.run(ListDocuments, { collection: uri });
  return {
    documents: documents.length,
    unread: documents.filter((d) => d.state === "unread").length,
  };
}
