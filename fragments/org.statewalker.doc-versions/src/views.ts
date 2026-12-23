// The versions view (statewalker/statewalker-root#863): a member's view of one document's
// versions, its id per member and document, `params.user` its audience (the runtime's view hub
// serves it to that member alone). Its `load` runs as the runtime, which knows no member's path
// rules, so it sets only the labels: the data (the versions, a comparison of two of them part by
// part, one part's diff) is filled as the member, through the commands, by the Show command and by
// every action (`refresh`, `save`, `compare`, `part`, `reconstruct`, `restore`), which run with
// the acting connection's caller; a refusal shows as `error`. When the change stream touches its
// document, the view is marked `stale` and the panel reads it again as its member. Its tab (the
// type's title and icon, the title "Versions: <name>" as `load` sets it) comes with its surface,
// so the client half registers no surface.

import {
  type CommandScope,
  type Ctx,
  command,
  fail,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import {
  FileSelection,
  type FileSelectionApi,
  ProjectChanges,
} from "@statewalker/system.files/api";
import {
  CompareVersions,
  ListVersions,
  type PartChange,
  ReconstructVersion,
  RestoreVersion,
  SaveVersion,
  ShowVersions,
  VERSIONS_PANEL,
  VERSIONS_TYPE,
  type Version,
  versionsView,
} from "./api.js";
import { compares, showBeside } from "./beside.js";
import { nameOf } from "./documents.js";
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
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)] as const),
    ),
  );
}

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The versions views open per workspace (id -> its document), and the change stream's
 * subscription that marks them stale. */
const open = new WeakMap<Workspace, Map<string, string>>();

/** The change stream is read as the runtime (`workspace.require` here on purpose: the
 * subscription outlives every caller), and only says when. */
function watch(ctx: Ctx, id: string, uri: string) {
  const { workspace } = ctx;
  let views = open.get(workspace);
  if (!views) {
    const known = new Map<string, string>();
    views = known;
    open.set(workspace, known);
    const hub = ctx.get(Views);
    if (workspace.registry.has(ProjectChanges.id))
      workspace.require(ProjectChanges).subscribe((batch) => {
        for (const [view, at] of known) {
          if (!batch.uris.includes(at)) continue;
          hub.update(view, { stale: batch.seq }).catch(() => known.delete(view)); // closed meanwhile
        }
      });
  }
  views.set(id, uri);
}

/** What the view compares: two versions, or a version and the document as it is now (`to`
 * empty), and one part. */
interface Selection {
  from?: string;
  to?: string;
  path?: string;
}

/** The view's data, read as the scope's caller: what their commands answer them. */
export async function dataOf(
  scope: CommandScope,
  uri: string,
  selection: Selection = {},
): Promise<Record<string, unknown>> {
  const run = scope.runtime.run.bind(scope.runtime);
  let error = "";
  let versions: Version[] = [];
  let changed = false;
  try {
    ({ versions, changed } = await run(ListVersions, { uri }));
  } catch (e) {
    error = failure(e);
  }
  const known = new Set(versions.map((v) => v.id));
  const from = selection.from && known.has(selection.from) ? selection.from : "";
  const to = selection.to && known.has(selection.to) ? selection.to : "";
  let changes: PartChange[] = [];
  let path = "";
  let diff = "";
  if (from) {
    try {
      const wanted = selection.path ?? "";
      const r = await run(CompareVersions, {
        uri,
        from,
        ...(to ? { to } : {}),
        ...(wanted ? { path: wanted } : {}),
      });
      changes = r.changes;
      path = wanted;
      diff = r.diff ?? "";
    } catch (e) {
      error ||= failure(e);
    }
  }
  const comparable = compares(scope);
  return {
    uri,
    name: nameOf(uri),
    versions,
    changed,
    from,
    to,
    changes,
    path,
    diff,
    comparable,
    error,
  };
}

/** Opens (or brings back) the caller's view of `uri`, filled as the caller. */
export async function showVersions(ctx: Ctx, uri: string) {
  const views = ctx.get(Views);
  const user = whose(ctx);
  const id = versionsView(user, uri);
  await views.open({ id, type: VERSIONS_TYPE, params: { ...(user ? { user } : {}), uri } });
  await views.update(id, await dataOf(ctx, uri));
  watch(ctx, id, uri);
  return id;
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view's data again as them; a
   * refusal shows as `error`. */
  const acting =
    (
      fn: (
        ctx: Ctx,
        uri: string,
        input: Record<string, unknown>,
        selection: Selection,
      ) => Promise<unknown>,
      select?: (input: Record<string, unknown>, before: Selection) => Selection,
    ) =>
    async ({ object, input, ctx }: ActionContext) => {
      const uri = String(object.data.uri ?? (object.params as { uri?: string }).uri);
      const given = (input ?? {}) as Record<string, unknown>;
      const before: Selection = {
        from: String(object.data.from ?? ""),
        to: String(object.data.to ?? ""),
        path: String(object.data.path ?? ""),
      };
      let error = "";
      try {
        await fn(ctx, uri, given, before);
      } catch (e) {
        error = failure(e);
      }
      Object.assign(object.data, await dataOf(ctx, uri, select ? select(given, before) : before));
      if (error) object.data.error = error;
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
        "from",
        "to",
        "changes",
        "path",
        "diff",
        "comparable",
        "error",
        "stale",
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        const uri = String((object.params as { uri?: string })?.uri ?? "");
        object.data.labels = labels;
        // the tab's title: the type's ("Versions", translated as `views.versions`) and the name
        object.data.title = `${object.data.title ?? labels["view.title"]}: ${nameOf(uri)}`;
        object.data.uri ??= uri;
      },
      components: () => [{ id: "root", component: VERSIONS_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        save: acting((ctx, uri, { message }) =>
          ctx.runtime.run(SaveVersion, { uri, message: String(message ?? "") }),
        ),
        /** Two versions to compare (`to` empty: the document as it is now). */
        compare: acting(
          async () => {},
          (input) => ({ from: String(input.from ?? ""), to: String(input.to ?? ""), path: "" }),
        ),
        /** The same two, side by side in a view of their own. */
        beside: acting((ctx, uri, input) =>
          showBeside(ctx, uri, input as { from: string; to?: string; page?: string }),
        ),
        /** One part of the comparison, its diff. */
        part: acting(
          async () => {},
          (input, before) => ({ ...before, path: String(input.path ?? "") }),
        ),
        reconstruct: acting((ctx, uri, { id }) =>
          ctx.runtime.run(ReconstructVersion, { uri, id: String(id) }),
        ),
        restore: acting((ctx, uri, { id }) =>
          ctx.runtime.run(RestoreVersion, { uri, id: String(id) }),
        ),
      },
    }),
    command(
      ShowVersions,
      async (ctx, { uri }) => {
        const target = uri ?? (await selectionOf(ctx))?.[0];
        // a file of a project: a project's root is no document
        if (!target || !DOCUMENT.test(target)) return fail(ShowVersions, "no-selection", {});
        // the caller must read it (a hidden one is a 404) before a view is opened for them
        await ctx.runtime.run(ListVersions, { uri: target, max: 1 });
        return { surfaceId: await showVersions(ctx, target) };
      },
      { menu: { menu: "system.explorer/context", group: "5", when: ["file"] } },
    ),
  ];
};
