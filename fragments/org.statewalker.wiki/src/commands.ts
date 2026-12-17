// The wiki's commands: for agents and MCP (wikis, search), the views and the JSON API.

import { type CommandScope, command, type Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, ListWikis, Reindex, type SearchResult, SearchWiki } from "./api.js";
import { citation } from "./index-core.js";
import { pick, refresh, type WikiRef } from "./indexer.js";
import type { Link } from "./server.js";

/** The wikis the caller may read (`wiki` alone when given): a hidden folder is no wiki to them. */
async function wikisFor(f: Link, scope: CommandScope, wiki?: string): Promise<WikiRef[]> {
  const all = await pick(scope.workspace, wiki);
  const visible = new Set(await f.for(scope.caller).server.visible(all.map((w) => w.uri)));
  const shown = all.filter((w) => visible.has(w.uri));
  if (wiki && !shown.length) throw new Error(`No wiki "${wiki}"`);
  return shown;
}

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** The default and the largest number of sections a search answers. */
const LIMIT = 10;
const MAX_LIMIT = 50;

export const commands = (f: Link) => [
  command(
    ListWikis,
    async (scope) => {
      const wikis = await wikisFor(f, scope);
      const stats = await f.for(scope.caller).server.stats(wikis.map((w) => w.id));
      return {
        wikis: wikis.map((w, i) => {
          const s = stats[i];
          return {
            id: w.id,
            uri: w.uri,
            title: w.title,
            documents: s?.documents ?? 0,
            sections: s?.sections ?? 0,
            ...(s?.indexed ? { indexed: s.indexed } : {}),
          };
        }),
      };
    },
    "Wikis",
  ),
  command(
    SearchWiki,
    async (scope, { query, wiki, limit }) => {
      const t = await textsOf(scope.workspace);
      const words = String(query ?? "").trim();
      if (!words) throw new Error(t("error.query", "Nothing to look for"));
      const wikis = await wikisFor(f, scope, wiki);
      for (const w of wikis) await refresh(f, w);
      const n = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(limit) || LIMIT)));
      const hits = await f.for(scope.caller).server.search(
        wikis.map((w) => w.id),
        words,
        n,
      );
      const results: SearchResult[] = hits.map((h) => ({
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
      }));
      return { results };
    },
    "Search the Wikis",
  ),
  command(
    Reindex,
    async (scope, { wiki, force }) => {
      const reports = [];
      for (const w of await wikisFor(f, scope, wiki)) reports.push(await refresh(f, w, !!force));
      return { wikis: reports };
    },
    "Index the Wikis",
  ),
];
