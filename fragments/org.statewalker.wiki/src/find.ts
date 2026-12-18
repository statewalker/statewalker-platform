// Finding sections: the wikis a caller may read, each searched under its folder through the search
// fragment (statewalker/statewalker-root#862), which brings its index up to date first and answers
// only what the caller may read.

import type { CommandScope, Workspace } from "@statewalker/core.kernel";
import { Search } from "@statewalker/fragment.search/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type SearchResult } from "./api.js";
import { citation, WIKI_EXTENSIONS } from "./index-core.js";
import { pick, type WikiRef } from "./indexer.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** Whose saved answers and viewer a command works on: its caller's. The runtime's own work (no
 * caller: an in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** The sections that match `query` best, in the wikis the caller may read, with their text. */
export async function find(
  f: Link,
  scope: CommandScope,
  query: string,
  wiki: string | undefined,
  limit: number,
): Promise<(SearchResult & { text: string })[]> {
  const t = await textsOf(scope.workspace);
  const words = query.trim();
  if (!words) throw new Error(t("error.query", "Nothing to look for"));
  const found: (SearchResult & { text: string })[] = [];
  for (const w of await wikisFor(f, scope, wiki)) {
    const { results } = await scope.runtime.run(Search, {
      query: words,
      under: w.uri,
      limit,
      extensions: WIKI_EXTENSIONS,
      text: true,
    });
    for (const h of results) {
      const path = h.uri.slice(w.uri.length + 1);
      // never a document under a dot folder of the wiki (the search skips them too)
      if (path.split("/").some((p) => p.startsWith("."))) continue;
      found.push({
        wiki: w.id,
        uri: h.uri,
        path,
        section: h.key,
        title: h.title,
        startLine: h.startLine,
        endLine: h.endLine,
        score: h.score,
        snippet: h.snippet,
        cite: citation(path, h.key),
        text: h.text ?? "",
      });
    }
  }
  return found.sort((a, b) => b.score - a.score || a.uri.localeCompare(b.uri)).slice(0, limit);
}

/** The wikis the caller may read (`wiki` alone when given): a hidden folder is no wiki to them. */
export async function wikisFor(f: Link, scope: CommandScope, wiki?: string): Promise<WikiRef[]> {
  const all = await pick(scope.workspace, wiki);
  const visible = new Set(await f.for(scope.caller).server.visible(all.map((w) => w.uri)));
  const shown = all.filter((w) => visible.has(w.uri));
  if (wiki && !shown.length) throw new Error(`No wiki "${wiki}"`);
  return shown;
}
