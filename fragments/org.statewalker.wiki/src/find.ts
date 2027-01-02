// Finding sections: the wikis a caller may read, each searched under its folder through the search
// fragment (statewalker/statewalker-root#862), which brings its index up to date first and answers
// only what the caller may read.

import { type CommandScope, type Ctx, fail } from "@statewalker/core.sdk";
import type { Hit } from "@statewalker/fragment.search/api";
import { Search } from "@statewalker/fragment.search/api";
import { type SearchResult, SearchWiki, WikiStore } from "./api.js";
import { citation, placeOf, WIKI_EXTENSIONS } from "./index-core.js";
import { pick, type WikiRef } from "./indexer.js";

/** Whose saved answers and viewer a command works on: its caller's. The runtime's own work (no
 * caller: an in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** A section found, with its text and what found it. */
export type Found = SearchResult & { text: string; by: Hit["by"] };

/** The sections that match `query` best, in the wikis the caller may read, with their text: the
 * texts cut to `size` characters together, when given, around what was found. */
export async function find(
  ctx: Ctx,
  query: string,
  wiki: string | undefined,
  limit: number,
  size?: number,
): Promise<Found[]> {
  const words = query.trim();
  if (!words) fail(SearchWiki, "no-query", {});
  const found: Found[] = [];
  const wikis = await wikisFor(ctx, wiki);
  if (!wikis.length) return found;
  // one search for all of them: the scores of two searches can't be compared
  const { results } = await ctx.runtime.run(Search, {
    query: words,
    folders: wikis.map((w) => w.uri),
    limit,
    extensions: WIKI_EXTENSIONS,
    // an answer cites what the documents say, not what a model said of them
    summaries: false,
    ...(size === undefined ? { text: true } : { size }),
  });
  for (const h of results) {
    // of a wiki inside another, the inner one
    const w = wikis
      .filter((w) => h.uri.startsWith(`${w.uri}/`))
      .sort((a, b) => b.uri.length - a.uri.length)[0];
    if (!w) continue;
    const path = decodeURIComponent(h.uri.slice(w.uri.length + 1));
    // never a document under a dot folder of the wiki (the search skips them too)
    if (path.split("/").some((p) => p.startsWith("."))) continue;
    found.push({
      wiki: w.id,
      uri: h.uri,
      path,
      section: h.key,
      title: h.title,
      ...placeOf(h),
      score: h.score,
      by: h.by,
      snippet: h.snippet,
      cite: citation(path, h.key),
      text: h.text ?? "",
    });
  }
  return found;
}

/** The wikis the caller may read (`wiki` alone when given): a hidden folder is no wiki to them. */
export async function wikisFor(ctx: Ctx, wiki?: string): Promise<WikiRef[]> {
  const all = await pick(ctx.workspace, wiki);
  const visible = new Set(await ctx.get(WikiStore).visible(all.map((w) => w.uri)));
  const shown = all.filter((w) => visible.has(w.uri));
  // a wiki the caller may not read is none to them (the same failure as an unknown one)
  if (wiki && !shown.length) fail(SearchWiki, "no-wiki", { wiki });
  return shown;
}
