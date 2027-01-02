// The search fragment's commands: search and status for people, views, agents and MCP; reindex and
// a block's text for the views and fragments built on it (the wiki); the search view's opener,
// with its menu item. They reach the server part through the fragment's adapter (`SearchIndex`),
// as their caller.

import {
  type Command,
  type CommandScope,
  type Ctx,
  command,
  commandCard,
  fail,
  isUnderTag,
  Projects,
  plainUri,
  Views,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { CONTENT, type ContentRow, Products } from "@statewalker/fragment.build/api";
import { ProjectManifests } from "@statewalker/system.files/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import { CommandIndex, SearchIndex } from "./adapter.js";
import {
  COMMANDS_LIMIT,
  CreateIndex,
  FindCommands,
  FindSimilar,
  GetBlock,
  INDEXES_TYPE,
  type IndexReport,
  indexesView,
  LIMIT,
  LINES_LIMIT,
  MAX_UNREAD,
  Reindex,
  RemoveIndex,
  SEARCH_TYPE,
  Search,
  SearchPattern,
  ShowIndexes,
  ShowSearch,
  Status,
  searchView,
  Unread,
  type UnreadFiles,
  type UnreadReason,
  UpdateIndex,
} from "./api.js";
import { at, extensionOf } from "./blocks.js";
import { type Change, changed } from "./choice.js";
import type { FoundBy } from "./commands-index.js";
import { type ProjectScope, scopeOf, scopesOf } from "./indexing.js";
import { addressOf, nameOf } from "./names.js";
import { MAX_PATTERN, type Refusal, refusedPattern } from "./patterns.js";
import type { Scope } from "./server.js";

/** Whose view a command opens: its caller's; the runtime's own work has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** What `under` names, as the caller sees it: the index holding it (that folder of it), and every
 * index of a project under it (all of each); every index the caller sees when absent. A folder
 * the caller may not see is nothing to them: `token`'s `nothing-there`. */
export async function scopesFor(
  ctx: Ctx,
  token:
    | typeof Search
    | typeof FindSimilar
    | typeof SearchPattern
    | typeof Status
    | typeof Unread
    | typeof Reindex,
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
  "no-text": "scanned",
  recognizing: "recognizing",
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

/** `scopesFor` each of these folders, each scope with the folder it was asked for. */
async function inFolders(
  ctx: Ctx,
  token: typeof Status | typeof Unread,
  folders: readonly (string | undefined)[],
) {
  const found = [];
  for (const folder of folders)
    for (const scope of await scopesFor(ctx, token, folder)) found.push({ ...scope, folder });
  return found;
}

/** The files of a project under a folder of it that its index left out (only those with
 * `extensions` when given), as the caller sees them, by path; a project is read once. */
function leftOut(ctx: Ctx, extensions?: readonly string[]) {
  const kinds = extensions && new Set(extensions.map((e) => e.replace(/^\./, "").toLowerCase()));
  // as the runtime: they may see a folder and not the project around it
  const products = ctx.workspace.requireFor(Products, undefined);
  const read = async (project: string): Promise<UnreadFiles["files"]> => {
    const left = (await products.rows<ContentRow>(project, CONTENT)).flatMap(({ path, value }) =>
      "unread" in value && (!kinds || kinds.has(extensionOf(path)))
        ? [{ path, reason: REASONS[value.unread] ?? ("unreadable" as const) }]
        : [],
    );
    const address = (path: string) => addressOf(`${project}/${path}`);
    const seen = new Set(await ctx.get(SearchIndex).visible(left.map((l) => address(l.path))));
    return left
      .filter((l) => seen.has(address(l.path)))
      .sort((a, b) => a.path.localeCompare(b.path));
  };
  const known = new Map<string, ReturnType<typeof read>>();
  return async (project: string, prefix: string) => {
    const files = known.get(project) ?? read(project);
    known.set(project, files);
    return (await files).filter((l) => at(prefix)(l.path));
  };
}

/** How many files of a project under a folder of it a step failed on, and their errors, as the caller
 * sees them. */
async function failedIn(ctx: Ctx, project: string, prefix: string) {
  const products = ctx.workspace.requireFor(Products, undefined);
  const failures = (await products.failures(project)).filter((f) => at(prefix)(f.path));
  const address = (path: string) => addressOf(`${project}/${path}`);
  const seen = new Set(await ctx.get(SearchIndex).visible(failures.map((f) => address(f.path))));
  // a file may fail in several steps: told once
  return new Map(
    failures.filter((f) => seen.has(address(f.path))).map(({ path, error }) => [path, error]),
  );
}

/** Changes what the index of the project a caller names is made of, in its manifest. */
async function choose(
  ctx: Ctx,
  token: typeof CreateIndex | typeof UpdateIndex | typeof RemoveIndex,
  name: string,
  change: Change,
  /** Asked before anything changes; what is there stays when it says no. */
  agreed?: (name: string) => Promise<boolean>,
) {
  const wanted = name.replace(/\/+$/, "");
  const projects = ctx.workspace.registry.has(Projects.id)
    ? await ctx.get(Projects).list(ctx.caller ? { caller: ctx.caller } : {})
    : [];
  const known = projects.map((p) => ({ name: p.name, uri: plainUri(p.uri.replace(/\/+$/, "")) }));
  const named = known.filter((p) => p.name === wanted).map((p) => p.uri);
  const uri = known.find((p) => p.uri === wanted || addressOf(p.uri) === wanted)?.uri ?? named[0];
  if (named.length > 1 && !known.some((p) => p.uri === wanted || addressOf(p.uri) === wanted))
    return fail(token, "several-projects", { projects: named.join(", ") });
  const scope = (await scopesOf(ctx.workspace)).find((s) => s.project === uri);
  if (!uri || !scope) return fail(token, "not-a-project", {});
  const index = ctx.get(SearchIndex);
  const [status] =
    token.id === CreateIndex.id ? [] : await index.status([{ project: uri, prefix: "" }]);
  if (token.id === UpdateIndex.id && !status?.on) return fail(UpdateIndex, "no-index", {});
  if (agreed && status?.on && !(await agreed(uri.slice(uri.lastIndexOf("/") + 1))))
    return { index: { project: uri, ...(await index.chosen(scope)) }, before: [] };
  const refused = await ctx.workspace
    .require(ProjectManifests)
    .update(
      addressOf(uri),
      (manifest) => changed(manifest, change),
      ctx.caller ? { caller: ctx.caller } : {},
    );
  if (refused) return fail(token, refused, {});
  return {
    index: { project: uri, ...(await index.chosen(scope, change.without)) },
    /** The kinds it was of, for what takes some away. */
    before: status?.on ? status.kinds : [],
  };
}

/** The categories of `commands`, by name, with the tags and the number of those of each. */
function categoriesOf(commands: readonly Command[]) {
  const names = [...new Set(commands.flatMap((c) => c.categories ?? []))].sort();
  return names.map((name) => {
    const its = commands.filter((c) => c.categories?.includes(name));
    const tags = [...new Set(its.flatMap((c) => c.tags ?? []))].sort();
    return { name, commands: its.length, tags };
  });
}

/** Why a pattern is not taken, as whoever wrote it is told. */
async function reasonOf(ctx: Ctx, refused: Refusal): Promise<string> {
  switch (refused) {
    case "long":
      return ctx.t("pattern.long", "it is longer than {max} characters", { max: MAX_PATTERN });
    case "escape":
      return ctx.t("pattern.escape", "\\p and \\k are not taken");
    case "invalid":
      return ctx.t("pattern.invalid", "it is not a regular expression");
    case "group":
      return ctx.t(
        "pattern.group",
        "it has a group: write the choices apart, as in move|copy, and \\( for the character",
      );
    case "repeats":
      return ctx.t("pattern.repeats", "it repeats too much: one of * + {} at most");
  }
}

export const commands = () => [
  command(
    Search,
    async (ctx, { query, under, folders, limit, extensions, by, text, size, summaries }) => {
      const found = folders
        ? apart((await Promise.all(folders.map((f) => scopesFor(ctx, Search, f)))).flat())
        : await scopesFor(ctx, Search, under);
      const index = ctx.get(SearchIndex);
      await index.ready(found.map((s) => s.scope));
      const results = await index.search(plain(found), query.trim(), {
        limit: limit ?? LIMIT,
        ...(extensions ? { extensions } : {}),
        ...(by ? { by } : {}),
        ...(text ? { text: true } : {}),
        ...(summaries === undefined ? {} : { summaries }),
        ...(size === undefined ? {} : { size }),
      });
      return { results };
    },
  ),
  command(FindSimilar, async (ctx, { uri, key, text, under, limit }) => {
    if ((uri === undefined) === (text === undefined))
      return fail(FindSimilar, "nothing-to-compare", {});
    const found = await scopesFor(ctx, FindSimilar, under);
    const index = ctx.get(SearchIndex);
    let to: Parameters<typeof index.similar>[1] = { text: text ?? "" };
    const scopes = found.map((s) => s.scope);
    if (uri !== undefined) {
      const its = scopeOf(await scopesOf(ctx.workspace), nameOf(ctx.workspace, uri) ?? "");
      if (!its?.path) return fail(FindSimilar, "nothing-there", {});
      const { scope, path } = its;
      to = { project: scope.project, path, ...(key === undefined ? {} : { key }) };
      if (!scopes.some((s) => s.project === scope.project)) scopes.push(scope);
    }
    await index.ready(scopes);
    const results = await index.similar(plain(found), to, limit ?? LIMIT);
    return typeof results === "string" ? fail(FindSimilar, results, {}) : { results };
  }),
  command(SearchPattern, async (ctx, { pattern, under, limit, ignoreCase, extensions }) => {
    const refused = refusedPattern(pattern);
    if (refused)
      return fail(SearchPattern, "bad-pattern", { reason: await reasonOf(ctx, refused) });
    const found = await scopesFor(ctx, SearchPattern, under);
    const index = ctx.get(SearchIndex);
    await index.ready(found.map((s) => s.scope));
    return index.lines(plain(found), pattern, {
      limit: limit ?? LINES_LIMIT,
      ...(ignoreCase ? { ignoreCase } : {}),
      ...(extensions ? { extensions } : {}),
    });
  }),
  command(Status, async (ctx, { under, folders, unread }) => {
    const found = await inFolders(ctx, Status, folders ?? [under]);
    const indexes = await ctx.get(SearchIndex).status(plain(found));
    const leftOf = unread && leftOut(ctx, unread);
    const failuresOf = async (project: string, prefix: string) => {
      const failed = (await failedIn(ctx, project, prefix)).size;
      return failed ? { failed } : {};
    };
    return {
      indexes: await Promise.all(
        indexes.map(async (status, i) => {
          const { scope, prefix = "", folder } = found[i] ?? {};
          return {
            ...status,
            ...(folders ? { folder } : {}),
            // a number alone: `unread` names them
            ...(leftOf && scope ? { unread: (await leftOf(scope.project, prefix)).length } : {}),
            ...(await failuresOf(status.project, prefix)),
          };
        }),
      ),
    };
  }),
  command(Unread, async (ctx, { under, folders, extensions }) => {
    const products = ctx.workspace.requireFor(Products, undefined);
    const leftOf = leftOut(ctx, extensions);
    const indexes: UnreadFiles[] = [];
    for (const { scope, prefix, folder } of await inFolders(ctx, Unread, folders ?? [under])) {
      const { project } = scope;
      const files = await leftOf(project, prefix);
      const left = new Set(files.map((f) => f.path));
      const kinds = extensions?.map((e) => e.replace(/^\./, "").toLowerCase());
      for (const [path, error] of await failedIn(ctx, project, prefix))
        if (!left.has(path) && (!kinds || kinds.includes(extensionOf(path))))
          files.push({ path, reason: "failed", error });
      files.sort((a, b) => a.path.localeCompare(b.path));
      indexes.push({
        project,
        ...(folders ? { folder } : {}),
        files: files.slice(0, MAX_UNREAD),
        total: files.length,
        partial: (await products.state(project)).partial,
      });
    }
    return { indexes };
  }),
  command(Reindex, async (ctx, { under, force, wait }) => {
    // it reads every file again, as the runtime: long work that an agent could ask for at each turn.
    // A person may, by whatever client holds their own token
    if (force && ctx.caller && ctx.runtime.principal().agent)
      throw new AuthError(403, "Agents do not read every file again: leave out force");
    const index = ctx.get(SearchIndex);
    if (wait === false) {
      const found = await scopesFor(ctx, Reindex, under);
      // one after the other, as when waited for; the chain hands long work to a job
      void (async () => {
        for (const s of found)
          await index
            .reindex(s.scope, s.prefix, !!force)
            .catch((e) => console.error(`${s.scope.project}: not indexed again:`, e));
      })();
      return { indexes: [], started: found.map((s) => s.scope.project) };
    }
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
  command(CreateIndex, async (ctx, { project, ...choice }) => {
    const { index } = await choose(ctx, CreateIndex, project, { on: true, ...choice });
    return { index };
  }),
  command(UpdateIndex, async (ctx, { project, ...choice }) => {
    const { index } = await choose(ctx, UpdateIndex, project, choice);
    return { index };
  }),
  command(RemoveIndex, async (ctx, { project, kinds, confirm = true }) => {
    const whole = !kinds || kinds.includes("words");
    const done = await choose(
      ctx,
      RemoveIndex,
      project,
      whole ? { on: false } : { without: kinds },
      confirm
        ? async (name) =>
            confirmed(ctx, {
              title: await ctx.t("index.remove.title", "Remove the index of {project}?", {
                project: name,
              }),
              message: whole
                ? await ctx.t(
                    "index.remove.message",
                    "Searches find nothing there any more. The files stay.",
                  )
                : await ctx.t("index.remove.kinds", "Only a part of it goes. The files stay."),
              undo: true,
              yes: await ctx.t("index.remove.yes", "Remove Index"),
            })
        : undefined,
    );
    const { index, before } = done;
    // what it is made of stays in the manifest: turned on again, it is made as it was
    if (before.length > index.kinds.length) {
      const [undo, args] = whole
        ? [CreateIndex, { project: index.project }]
        : [UpdateIndex, { project: index.project, kinds: before }];
      const name = index.project.slice(index.project.lastIndexOf("/") + 1);
      const said = await ctx.t("index.removed", "Index removed: {project}", { project: name });
      await offerUndo(ctx, said, undo, args);
    }
    return { index };
  }),
  command(GetBlock, async (ctx, { uri, key }) => {
    const found = scopeOf(await scopesOf(ctx.workspace), nameOf(ctx.workspace, uri) ?? "");
    if (!found?.path) return {};
    const block = await ctx.get(SearchIndex).block(found.scope.project, found.path, key);
    return block ? { block } : {};
  }),
  command(FindCommands, async (ctx, { query, pattern, category, tags, limit }) => {
    const refused = pattern === undefined ? undefined : refusedPattern(pattern);
    if (refused) fail(FindCommands, "bad-pattern", { reason: await reasonOf(ctx, refused) });
    const all = ctx.workspace.registry
      .commandsFor(ctx.caller ? ctx.runtime.principal() : undefined)
      // an MCP client is told those it can run
      .filter((c) => c.id !== FindCommands.id && (!ctx.tool || c.expose.includes("mcp")));
    if (!query && !pattern && !category && !tags?.length)
      return { commands: [], categories: categoriesOf(all) };
    const same = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase();
    const asked = new Map(
      all
        .filter(
          (c) =>
            (!category || c.categories?.some(same(category))) &&
            (!tags?.length || tags.some((group) => c.tags?.some((tag) => isUnderTag(group, tag)))),
        )
        .map((c) => [c.id, c]),
    );
    const found: { id: string; by?: FoundBy[] }[] =
      query || pattern
        ? await ctx.get(CommandIndex).find({
            ...(query ? { query: query.trim() } : {}),
            ...(pattern ? { pattern } : {}),
          })
        : [...asked.keys()].map((id) => ({ id }));
    const matching = found.flatMap(({ id, by }) => {
      const c = asked.get(id);
      return c ? [{ ...commandCard(c), ...(by ? { by } : {}) }] : [];
    });
    const commands = matching.slice(0, limit ?? COMMANDS_LIMIT);
    const more = matching.length - commands.length;
    return { commands, ...(more ? { more } : {}) };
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
    { menu: { menu: "view", order: 3, icon: "search", key: "Ctrl+Shift+F" } },
  ),
  command(
    ShowIndexes,
    async (ctx) => {
      const user = whose(ctx);
      const surfaceId = await ctx
        .get(Views)
        .open({ id: indexesView(user), type: INDEXES_TYPE, params: { user } });
      return { surfaceId };
    },
    { menu: { menu: "settings", icon: "file-search" } },
  ),
];
