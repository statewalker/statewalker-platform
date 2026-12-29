// The versions view (statewalker/statewalker-root#863): a member's view of one document's
// versions, its id per member and document, `params.user` its audience (the runtime's view hub
// serves it to that member alone). Its `load` runs as the runtime, which knows no member's path
// rules, so it sets only the labels: the data (the versions, and what the member may do) is filled
// as the member, through the commands, by the Show command and by every action, which run with the
// acting connection's caller; a refusal shows as `error`. Reading again and comparing are commands
// too: a member who may only read runs no action. When its document changes, or what this
// fragment says of it, the view is marked `stale` and the panel reads it again as its member. Its
// tab (the type's title and icon, the title "Versions: <name>" as `load` sets it) comes with its
// surface, so the client half registers no surface.

import {
  type CommandScope,
  type Ctx,
  changeWhen,
  childUri,
  command,
  fail,
  nameOf,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import {
  FileInfoChanged,
  FileSelection,
  type FileSelectionApi,
} from "@statewalker/system.files/api";
import {
  ListVersions,
  MAX_VERSIONS,
  NameVersion,
  ReconstructVersion,
  RefreshVersions,
  RestoreVersion,
  SaveVersion,
  ShowBeside,
  ShowVersions,
  VERSIONS_PANEL,
  VERSIONS_TYPE,
  type Version,
  versionsView,
} from "./api.js";
import { compares, showBeside } from "./beside.js";
import { versionName } from "./commands.js";
import { writes } from "./documents.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

/** The caller's selection in the explorer, if something keeps one. */
async function selectionOf(ctx: Ctx): Promise<readonly string[] | undefined> {
  let selection: FileSelectionApi;
  try {
    selection = ctx.get(FileSelection);
  } catch {
    return undefined; // no explorer in this runtime
  }
  return selection.selection();
}

/** A document's URI: a file in a project. */
const DOCUMENT = /^resource:\/\/[^/]+\/./;

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(
        async ([k, english]) =>
          [
            k,
            // `{n}` and `{name}` are the page's to fill
            await ctx.t(k, english, { n: "{n}", name: "{name}" }),
          ] as const,
      ),
    ),
  );
}

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The view's data, read as the scope's caller: what their commands answer them. `filled` tells the
 * view's `load`, which runs after every change of its data, that this one is no news. */
export async function dataOf(scope: CommandScope, uri: string): Promise<Record<string, unknown>> {
  let error = "";
  let versions: Version[] = [];
  let changed = false;
  let unreadable = false;
  try {
    const listed = await scope.runtime.run(ListVersions, { uri, max: MAX_VERSIONS });
    ({ versions, changed } = listed);
    unreadable = listed.unreadable ?? false;
  } catch (e) {
    error = failure(e);
  }
  return {
    uri,
    name: nameOf(uri),
    versions,
    changed,
    unreadable,
    writable: writes(scope, uri),
    comparable: compares(scope),
    copied: "",
    error,
    filled: true,
  };
}

/** Writes a version beside its document, and says under which name: the first one free. */
async function copy(ctx: Ctx, uri: string, id: string): Promise<string> {
  for (let n = 1; ; n++) {
    try {
      const { versions } = await ctx.runtime.run(ListVersions, { uri, max: MAX_VERSIONS });
      const number = versions.find((v) => v.id === id)?.number;
      const beside = uri.slice(0, uri.lastIndexOf("/"));
      const to =
        n > 1 && number ? childUri(beside, versionName(nameOf(uri), number, n)) : undefined;
      const made = await ctx.runtime.run(ReconstructVersion, { uri, id, ...(to ? { to } : {}) });
      return nameOf(made.uri);
    } catch (e) {
      if (n >= COPIES || (e as { code?: string })?.code !== "exists") throw e;
    }
  }
}
/** The most copies of one version beside its document. */
const COPIES = 20;

/** Opens (or brings back) the caller's view of `uri`, filled as the caller. */
export async function showVersions(ctx: Ctx, uri: string) {
  const views = ctx.get(Views);
  const user = whose(ctx);
  const id = versionsView(user, uri);
  const surfaceId = await views.open({
    id,
    type: VERSIONS_TYPE,
    params: { ...(user ? { user } : {}), uri },
  });
  await views.update(id, await dataOf(ctx, uri));
  return surfaceId;
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view's data again as them, with what
   * it answers; a refusal shows as `error`. */
  const acting =
    (
      fn: (
        ctx: Ctx,
        uri: string,
        input: Record<string, unknown>,
      ) => Promise<Record<string, unknown> | undefined>,
    ) =>
    async ({ object, input, ctx }: ActionContext) => {
      const uri = String(object.data.uri ?? (object.params as { uri?: string }).uri);
      let said: Record<string, unknown> | undefined;
      try {
        said = await fn(ctx, uri, (input ?? {}) as Record<string, unknown>);
      } catch (e) {
        said = { error: failure(e) };
      }
      Object.assign(object.data, await dataOf(ctx, uri), said);
    };
  return [
    viewType({
      type: VERSIONS_TYPE,
      title: "Versions",
      icon: "history",
      // right of its document, with what else is said of it (the explorer's Properties)
      place: [
        { beside: VERSIONS_TYPE, side: "tab" },
        { beside: "system.explorer/properties", side: "tab" },
        { zone: "aside", width: 360 },
      ],
      data: [
        "title",
        "labels",
        "uri",
        "name",
        "versions",
        "changed",
        "unreadable",
        "writable",
        "comparable",
        "copied",
        "error",
        "stale",
        "filled",
      ],
      watches: (object, uri) => uri === (object.params as { uri?: string }).uri,
      on: [
        changeWhen(FileInfoChanged, ({ uris }, params) =>
          uris.includes(String((params as { uri?: string }).uri)),
        ),
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        const uri = String((object.params as { uri?: string })?.uri ?? "");
        // loaded again: something changed, and only the member's own page may read it for them
        if (object.data.filled) object.data.filled = false;
        else if (object.data.labels) object.data.stale = Number(object.data.stale ?? 0) + 1;
        object.data.labels = labels;
        // the tab's title: the type's ("Versions", translated as `views.versions`) and the name
        object.data.title = `${object.data.title ?? labels["view.title"]}: ${nameOf(uri)}`;
        object.data.uri ??= uri;
      },
      components: () => [{ id: "root", component: VERSIONS_PANEL }],
      actions: {
        save: acting(async (ctx, uri, { name }) => {
          await ctx.runtime.run(SaveVersion, { uri, ...(name ? { name: String(name) } : {}) });
          return undefined;
        }),
        name: acting(async (ctx, uri, { id, name }) => {
          await ctx.runtime.run(NameVersion, { uri, id: String(id), name: String(name ?? "") });
          return undefined;
        }),
        /** A version as a file beside the document. */
        copy: acting(async (ctx, uri, { id }) => ({ copied: await copy(ctx, uri, String(id)) })),
        restore: acting(async (ctx, uri, { id }) => {
          await ctx.runtime.run(RestoreVersion, { uri, id: String(id) });
          return undefined;
        }),
      },
    }),
    command(ShowVersions, async (ctx, { uri }) => {
      const target = uri ?? (await selectionOf(ctx))?.[0];
      // a file of a project: a project's root is no document
      if (!target || !DOCUMENT.test(target)) return fail(ShowVersions, "no-selection", {});
      // the caller must read it (a hidden one is a 404) before a view is opened for them
      await ctx.runtime.run(ListVersions, { uri: target, max: 1 });
      return { surfaceId: await showVersions(ctx, target) };
    }),
    command(RefreshVersions, async (ctx, { uri }) => {
      const id = versionsView(whose(ctx), uri);
      await ctx.get(Views).update(id, await dataOf(ctx, uri), { copies: true });
      return {};
    }),
    command(ShowBeside, async (ctx, { uri, from, to, page }) => {
      await showBeside(ctx, uri, { from, ...(to ? { to } : {}), ...(page ? { page } : {}) });
      return {};
    }),
  ];
};
