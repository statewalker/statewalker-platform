// The search fragment's commands: search and status for people, views, agents and MCP; reindex and
// a block's text for the views and fragments built on it (the wiki); the search view's opener.

import { type CommandScope, command, menu, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  GetBlock,
  ID,
  Reindex,
  SEARCH_TYPE,
  Search,
  ShowSearch,
  Status,
  searchView,
} from "./api.js";
import { indexesOf, type ProjectScope, scopeOf, scopesOf } from "./indexing.js";
import type { Link, Scope } from "./server.js";

/** The default and the largest number of results a search answers. */
const LIMIT = 10;
const MAX_LIMIT = 100;

export const textsOf = (scope: CommandScope) => scope.workspace.require(L10n).translator(ID);

/** Whose view a command opens: its caller's; the runtime's own work has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** What `under` names, as the caller sees it: the index holding it (that folder of it), and every
 * index of a project under it (all of each); every index the caller sees when absent. A folder
 * the caller may not see is nothing to them. */
export async function scopesFor(
  f: Link,
  scope: CommandScope,
  under?: string,
): Promise<{ scope: ProjectScope; prefix: string }[]> {
  const all = await scopesOf(scope.workspace);
  const visible = new Set(
    await f
      .for(scope.caller)
      .server.visible([
        ...all.map((s) => s.project),
        ...(under ? [under.replace(/\/+$/, "")] : []),
      ]),
  );
  if (!under)
    return all.filter((s) => visible.has(s.project)).map((s) => ({ scope: s, prefix: "" }));
  const folder = under.replace(/\/+$/, "");
  const holder = /^resource:\/\//.test(folder) ? scopeOf(all, folder) : undefined;
  if (!holder || !visible.has(folder)) {
    const t = await textsOf(scope);
    // without the URI: a message naming a resource hidden from the caller is dropped on its way
    throw new Error(t("error.under", "Nothing to search there"));
  }
  return [
    { scope: holder.scope, prefix: holder.path },
    ...all
      .filter((s) => s.project.startsWith(`${folder}/`) && visible.has(s.project))
      .map((s) => ({ scope: s, prefix: "" })),
  ];
}

const plain = (found: { scope: ProjectScope; prefix: string }[]): Scope[] =>
  found.map(({ scope, prefix }) => ({ project: scope.project, prefix }));

export const commands = (f: Link) => [
  command(
    Search,
    async (scope, { query, under, limit, extensions, text }) => {
      const words = String(query ?? "").trim();
      if (!words) {
        const t = await textsOf(scope);
        throw new Error(t("error.query", "Nothing to look for"));
      }
      const n = Math.min(MAX_LIMIT, Math.max(1, Math.floor(Number(limit) || LIMIT)));
      const found = await scopesFor(f, scope, under);
      await indexesOf(scope.workspace, f).ready(found.map((s) => s.scope));
      const results = await f.for(scope.caller).server.search(plain(found), words, {
        limit: n,
        ...(Array.isArray(extensions) ? { extensions: extensions.map(String) } : {}),
        ...(text ? { text: true } : {}),
      });
      return { results };
    },
    "Search",
  ),
  command(
    Status,
    async (scope, { under }) => {
      const found = await scopesFor(f, scope, under);
      return { indexes: await f.server.status(plain(found)) };
    },
    "Search Indexes",
  ),
  command(
    Reindex,
    async (scope, { under, force }) => {
      const indexes = indexesOf(scope.workspace, f);
      const reports = [];
      for (const s of await scopesFor(f, scope, under))
        reports.push(await indexes.reindex(s.scope, s.prefix, !!force));
      return { indexes: reports };
    },
    "Index Again",
  ),
  command(GetBlock, async (scope, { uri, key }) => {
    const found = scopeOf(await scopesOf(scope.workspace), String(uri ?? ""));
    if (!found?.path) return {};
    const block = await f
      .for(scope.caller)
      .server.block(found.scope.project, found.path, key === undefined ? undefined : String(key));
    return block ? { block } : {};
  }),
  command(
    ShowSearch,
    async (scope) => {
      const user = whose(scope);
      const views = scope.workspace.require(Views);
      const id = searchView(user);
      const surfaceId = await views.open({ id, type: SEARCH_TYPE, params: { user } });
      return { surfaceId };
    },
    "Search",
  ),
];

export const menus = () => [
  menu(ShowSearch, { menu: "view", title: "Search", group: "5", icon: "search" }),
];
