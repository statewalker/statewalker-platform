// The documents of a collection (`org.statewalker.collections`), of any project, searched instead of a
// wiki's folder: the search is held to them by the caller's rights, as a chat's agent is.

import { type Ctx, fail, isFail, plainUri, uriPath, withCaller } from "@statewalker/core.sdk";
import { chosen } from "@statewalker/core.sdk/access";
import { withinFiles } from "@statewalker/core.sdk/access/tokens";
import { ListDocuments } from "@statewalker/fragment.collections/api";
import { type Hit, MAX_LIMIT, Search } from "@statewalker/fragment.search/api";
import { Ask, type SearchResult } from "./api.js";
import { citation, placeOf } from "./index-core.js";

export interface Collected {
  uri: string;
  /** What it takes, as `chosen` reads it. */
  files: string[];
  /** Its documents, as the caller may read them: the first of them, when `partial`. */
  documents: { path: string; state?: string }[];
  partial: boolean;
}

/** `<project>/<path>` of a file's URI, as a collection names it. */
const pathOf = (uri: string) => plainUri(uri.replace("resource://", ""));

/** The collection `uri`, which the caller may read. */
export async function collected(ctx: Ctx, uri: string): Promise<Collected> {
  if (!ctx.workspace.registry.command(ListDocuments.id))
    return fail(Ask, "no-collection", { collection: uri });
  try {
    // the one read of a collection that agents have too
    const { collection, ...rest } = await ctx.runtime.run(ListDocuments, { collection: uri });
    return { uri, files: collection.files, ...rest };
  } catch (e) {
    if (isFail(e, ListDocuments, "not-found") || isFail(e, ListDocuments, "not-a-collection"))
      return fail(Ask, "no-collection", { collection: uri });
    throw e;
  }
}

/** The folders and files its documents are in, as URIs: the names of each path before its first
 * mask, where there is something for the caller (a search of a folder with nothing fails). */
function placesOf({ files, documents, partial }: Collected): string[] {
  const inside = (place: string) =>
    documents.some(({ path }) => path === place || path.startsWith(`${place}/`));
  const places = files
    .filter((f) => !f.startsWith("!"))
    .map((f) => {
      const names = f.split("/").filter(Boolean);
      const mask = names.findIndex((n) => /[*?]/.test(n));
      return (mask < 0 ? names : names.slice(0, mask)).join("/");
    });
  // a mask of any project, or documents that were not listed: everywhere
  if (partial || places.includes("")) return [];
  return [...new Set(places)].filter(inside).map((place) => `resource://${uriPath(place)}`);
}

/** The sections of its documents that match best, with their text. */
export async function findIn(
  ctx: Ctx,
  held: Collected,
  query: string,
  limit: number,
  size: number,
): Promise<(SearchResult & { text: string })[]> {
  const { files, documents } = held;
  if (!documents.length) return [];
  const taken = ({ uri }: { uri: string }) => chosen(files, pathOf(uri));
  // an answer cites what the documents say, not what a model said of them
  const args = { query, limit, size, summaries: false };
  const { results } = await searchIn(ctx, held, args, taken);
  return sectionsOf(ctx, results.filter(taken));
}

/** The same of the files of `folders` that `taken` takes, for the runtime's own work. */
export async function findAmong(
  ctx: Ctx,
  folders: readonly string[],
  taken: (uri: string) => boolean,
  query: string,
  limit: number,
  size: number,
): Promise<(SearchResult & { text: string })[]> {
  const its = ({ uri }: { uri: string }) => taken(uri);
  const args = { query, limit, size, summaries: false };
  try {
    const { results } = await searchAmong(ctx, folders, args, its);
    return sectionsOf(ctx, results.filter(its));
  } catch (e) {
    // an empty folder
    if (isFail(e, Search, "nothing-there")) return [];
    throw e;
  }
}

const sectionsOf = (ctx: Ctx, results: readonly Hit[]) =>
  results.map((hit) => {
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

/** A search held to its documents. */
async function searchIn(
  ctx: Ctx,
  held: Collected,
  args: { query: string; limit: number; size: number; summaries: boolean },
  taken: (hit: { uri: string }) => boolean,
) {
  let token: string | undefined;
  try {
    token = ctx.caller && withinFiles(ctx.caller, held.files);
  } catch {
    // more names than a token carries
  }
  if (token) return withCaller(ctx, token).runtime.run(Search, args);
  return searchAmong(ctx, placesOf(held), args, taken);
}

/** A search of some files of `folders` (of everywhere, when there is none), with no rights to narrow
 * (the runtime's own work has none either): which of the files match best, then their sections. */
async function searchAmong(
  ctx: Ctx,
  folders: readonly string[],
  args: { query: string; limit: number; size: number; summaries: boolean },
  taken: (hit: { uri: string }) => boolean,
) {
  const { size: _size, ...plain } = args;
  const { results } = await ctx.runtime.run(Search, {
    ...plain,
    limit: MAX_LIMIT,
    ...(folders.length ? { folders: [...folders] } : {}),
  });
  const best = [...new Set(results.filter(taken).map((r) => r.uri))].slice(0, args.limit);
  return best.length ? ctx.runtime.run(Search, { ...args, folders: best }) : { results: [] };
}

/** How many documents it has for the caller, and how many of them the search could not read. */
export async function howMany(ctx: Ctx, { uri }: Collected) {
  const { documents } = await ctx.runtime.run(ListDocuments, { collection: uri });
  return {
    documents: documents.length,
    unread: documents.filter((d) => d.state === "unread").length,
  };
}
