// The search fragment's commands: search and status for people, views, agents and MCP; reindex and
// a block's text for the views and fragments built on it (the wiki); the search view's opener,
// with its menu item. They reach the server part through the fragment's adapter (`SearchIndex`),
// as their caller.

import { type CommandScope, type Ctx, command, fail, Views } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { CONTENT, type ContentRow, Products } from "@statewalker/fragment.build/api";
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
  type UnreadReason,
} from "./api.js";
import { at } from "./blocks.js";
import { type ProjectScope, scopeOf, scopesOf } from "./indexing.js";
import { addressOf, nameOf } from "./names.js";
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
  const folder =
    under && /^resource:\/\//.test(under)
      ? nameOf(ctx.workspace, under.replace(/\/+$/, ""))
      : undefined;
  const asked = [...all.map((s) => s.project), ...(folder ? [folder] : [])];
  const seen = new Set(await ctx.get(SearchIndex).visible(asked.map(addressOf)));
  const visible = { has: (name: string) => seen.has(addressOf(name)) };
  if (!under)
    return all.filter((s) => visible.has(s.project)).map((s) => ({ scope: s, prefix: "" }));
  const holder = folder ? scopeOf(all, folder) : undefined;
  // without the URI: a message naming a resource hidden from the caller is dropped on its way
  if (!folder || !holder || !visible.has(folder)) fail(token, "nothing-there", {});
  return [
    { scope: holder.scope, prefix: holder.path },
    ...all
      .filter((s) => s.project.startsWith(`${folder}/`) && visible.has(s.project))
      .map((s) => ({ scope: s, prefix: "" })),
  ];
}

/** Why the chain read no text of a file, as people are told. */
const REASONS: Partial<Record<Extract<ContentRow, { unread: unknown }>["unread"], UnreadReason>> = {
  kind: "kind",
  "not-text": "kind",
  "too-large": "size",
  protected: "protected",
};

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
    await index.ready(found.map((s) => s.scope));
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
    // as the runtime: they may see a folder and not the project around it
    const products = ctx.workspace.requireFor(Products, undefined);
    const index = ctx.get(SearchIndex);
    const indexes = [];
    for (const { scope, prefix } of await scopesFor(ctx, Unread, under)) {
      const { project } = scope;
      const left = (await products.rows<ContentRow>(project, CONTENT)).flatMap(({ path, value }) =>
        "unread" in value && at(prefix)(path)
          ? [{ path, reason: REASONS[value.unread] ?? ("unreadable" as const) }]
          : [],
      );
      const address = (path: string) => addressOf(`${project}/${path}`);
      const seen = new Set(await index.visible(left.map((l) => address(l.path))));
      const files = left.filter((l) => seen.has(address(l.path)));
      indexes.push({
        project,
        files: files.sort((a, b) => a.path.localeCompare(b.path)).slice(0, MAX_UNREAD),
        total: files.length,
        partial: (await products.state(project)).partial,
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
      const { paths, ...synced } = await index.reindex(s.scope, s.prefix, !!force);
      // counted as the caller sees them: a reindex reads nothing they may not
      const address = (path: string) => addressOf(`${synced.project}/${path}`);
      const all = [...paths.documents, ...paths.removed].map(address);
      const seen = new Set(await index.visible(all));
      const count = (list: string[]) => list.filter((p) => seen.has(address(p))).length;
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
    const found = scopeOf(await scopesOf(ctx.workspace), nameOf(ctx.workspace, uri) ?? "");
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
