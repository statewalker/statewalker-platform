// Finding sections: the wikis a caller may read, each brought up to date, then searched as them.

import type { CommandScope, Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type SearchResult } from "./api.js";
import { citation } from "./index-core.js";
import { pick, refresh, type WikiRef } from "./indexer.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** Whose saved answers and viewer a command works on: its caller's. The runtime's own work (no
 * caller: an in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** The sections that match `query` best, in the wikis the caller may read (each brought up to
 * date first), with their text. */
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
  const wikis = await wikisFor(f, scope, wiki);
  for (const w of wikis) await refresh(f, w);
  const hits = await f.for(scope.caller).server.search(
    wikis.map((w) => w.id),
    words,
    limit,
  );
  return hits.map((h) => ({
    wiki: h.wiki,
    uri: h.uri,
    path: h.path,
    section: h.key,
    title: h.title,
    startLine: h.startLine,
    endLine: h.endLine,
    score: h.score,
    snippet: h.snippet,
    cite: citation(h.path, h.key),
    text: h.text,
  }));
}

/** The wikis the caller may read (`wiki` alone when given): a hidden folder is no wiki to them. */
export async function wikisFor(f: Link, scope: CommandScope, wiki?: string): Promise<WikiRef[]> {
  const all = await pick(scope.workspace, wiki);
  const visible = new Set(await f.for(scope.caller).server.visible(all.map((w) => w.uri)));
  const shown = all.filter((w) => visible.has(w.uri));
  if (wiki && !shown.length) throw new Error(`No wiki "${wiki}"`);
  return shown;
}
