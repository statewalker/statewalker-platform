// The search fragment's commands: search and status for people, views, agents and MCP; reindex and
// a block's text for the views and fragments built on it (the wiki); the search view's opener,
// with its menu item. They reach the server part through the fragment's adapter (`SearchIndex`),
// as their caller.

import { type CommandScope, type Ctx, command, fail, Views } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { SearchIndex } from "./adapter.js";
import {
  GetBlock,
  type IndexReport,
  LIMIT,
  MAX_UNREAD,
  Reindex,
  SEARCH_TYPE,
  Search,
  ShowSearch,
  Status,
  searchView,
  Unread,
} from "./api.js";
import { filesOf, type ProjectScope, scopeOf, scopesOf } from "./indexing.js";
import type { Scope } from "./server.js";

/** Whose view a command opens: its caller's; the runtime's own work has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** What `under` names, as the caller sees it: the index holding it (that folder of it), and every
 * index of a project under it (all of each); every index the caller sees when absent. A folder
 * the caller may not see is nothing to them: `token`'s `nothing-there`. */
export async function scopesFor(
  ctx: Ctx,
  token: typeof Search | typeof Status | typeof Unread | typeof Reindex,
  under?: string,
): Promise<{ scope: ProjectScope; prefix: string }[]> {
  const all = await scopesOf(ctx.workspace);
  const visible = new Set(
    await ctx
      .get(SearchIndex)
      .visible([...all.map((s) => s.project), ...(under ? [under.replace(/\/+$/, "")] : [])]),
  );
  if (!under)
    return all.filter((s) => visible.has(s.project)).map((s) => ({ scope: s, prefix: "" }));
  const folder = under.replace(/\/+$/, "");
  const holder = /^resource:\/\//.test(folder) ? scopeOf(all, folder) : undefined;
  // without the URI: a message naming a resource hidden from the caller is dropped on its way
  if (!holder || !visible.has(folder)) fail(token, "nothing-there", {});
  return [
    { scope: holder.scope, prefix: holder.path },
    ...all
      .filter((s) => s.project.startsWith(`${folder}/`) && visible.has(s.project))
      .map((s) => ({ scope: s, prefix: "" })),
  ];
}

const plain = (found: { scope: ProjectScope; prefix: string }[]): Scope[] =>
  found.map(({ scope, prefix }) => ({ project: scope.project, prefix }));

/** `found` without what another of them holds: a block is searched, and ranked, once. */
function apart(found: Awaited<ReturnType<typeof scopesFor>>): typeof found {
  const holds = (a: string, b: string) => !a || a === b || b.startsWith(`${a}/`);
  return found.filter(
    (s, i) =>
      !found.some(
        (o, j) =>
          o.scope.project === s.scope.project &&
          (o.prefix === s.prefix ? j < i : holds(o.prefix, s.prefix)),
      ),
  );
}

export const commands = () => [
  command(Search, async (ctx, { query, under, folders, limit, extensions, text }) => {
    const found = folders
      ? apart((await Promise.all(folders.map((f) => scopesFor(ctx, Search, f)))).flat())
      : await scopesFor(ctx, Search, under);
    const index = ctx.get(SearchIndex);
    await index.indexes.ready(found.map((s) => s.scope));
    const results = await index.search(plain(found), query.trim(), {
      limit: limit ?? LIMIT,
      ...(extensions ? { extensions } : {}),
      ...(text ? { text: true } : {}),
    });
    return { results };
  }),
  command(Status, async (ctx, { under }) => {
    const found = await scopesFor(ctx, Status, under);
    return { indexes: await ctx.get(SearchIndex).status(plain(found)) };
  }),
  command(Unread, async (ctx, { under }) => {
    const index = ctx.get(SearchIndex);
    const indexes = [];
    for (const { scope, prefix } of await scopesFor(ctx, Unread, under)) {
      const { unread, truncated, more } = await filesOf(scope, prefix);
      // listed as the runtime, answered as the caller sees them
      const seen = new Set(await index.visible(unread.map((f) => `${scope.project}/${f.path}`)));
      const files = unread.filter((f) => seen.has(`${scope.project}/${f.path}`));
      indexes.push({
        project: scope.project,
        files: files.slice(0, MAX_UNREAD),
        total: files.length,
        partial: truncated || more,
      });
    }
    return { indexes };
  }),
  command(Reindex, async (ctx, { under, force }) => {
    // indexing runs as the runtime: never for an agent, which gets search and status only
    if (ctx.caller && ctx.runtime.principal().agent)
      throw new AuthError(403, "Agents do not index: they search");
    const index = ctx.get(SearchIndex);
    const reports: IndexReport[] = [];
    for (const s of await scopesFor(ctx, Reindex, under)) {
      const { paths, ...synced } = await index.indexes.reindex(s.scope, s.prefix, !!force);
      // counted as the caller sees them: a reindex reads nothing they may not
      const all = [...paths.documents, ...paths.removed].map((p) => `${synced.project}/${p}`);
      const seen = new Set(await index.visible(all));
      const count = (list: string[]) =>
        list.filter((p) => seen.has(`${synced.project}/${p}`)).length;
      reports.push({
        project: synced.project,
        documents: count(paths.documents),
        added: count(paths.added),
        updated: count(paths.updated),
        removed: count(paths.removed),
      });
    }
    return { indexes: reports };
  }),
  command(GetBlock, async (ctx, { uri, key }) => {
    const found = scopeOf(await scopesOf(ctx.workspace), uri);
    if (!found?.path) return {};
    const block = await ctx.get(SearchIndex).block(found.scope.project, found.path, key);
    return block ? { block } : {};
  }),
  command(
    ShowSearch,
    async (ctx) => {
      const user = whose(ctx);
      const surfaceId = await ctx
        .get(Views)
        .open({ id: searchView(user), type: SEARCH_TYPE, params: { user } });
      return { surfaceId };
    },
    { menu: { menu: "view", group: "files", order: 3, icon: "search" } },
  ),
];
