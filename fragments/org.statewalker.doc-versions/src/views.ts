// The versions view (statewalker/statewalker-root#863): a member's view of one document's
// versions, its id per member and document, `params.user` its audience (the runtime's view hub
// serves it to that member alone). Its `load` runs as the runtime, which knows no member's path
// rules, so it sets only the labels: the data (the versions, a comparison of two of them part by
// part, one part's diff) is filled as the member, through the commands, by the Show command and by
// every action (`refresh`, `save`, `compare`, `part`, `reconstruct`, `restore`), which run with
// the acting connection's caller; a refusal shows as `error`. When the change stream touches its
// document, the view is marked `stale` and the panel reads it again as its member.

import {
  type CommandScope,
  command,
  menu,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { FileSelection, ProjectChanges } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CompareVersions,
  ID,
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
import { nameOf } from "./documents.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await workspace.require(L10n).translator(ID);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

/** The caller's user; none for the runtime's own work. */
const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** The versions views open per workspace (id -> its document), and the change stream's
 * subscription that marks them stale. */
const open = new WeakMap<Workspace, Map<string, string>>();

function watch(workspace: Workspace, id: string, uri: string) {
  let views = open.get(workspace);
  if (!views) {
    const known = new Map<string, string>();
    views = known;
    open.set(workspace, known);
    if (workspace.registry.has(ProjectChanges.id))
      workspace.require(ProjectChanges).subscribe((batch) => {
        for (const [view, at] of known) {
          if (!batch.uris.includes(at)) continue;
          workspace
            .require(Views)
            .update(view, { stale: batch.seq })
            .catch(() => known.delete(view)); // closed meanwhile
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
  return { uri, name: nameOf(uri), versions, changed, from, to, changes, path, diff, error };
}

/** Opens (or brings back) the caller's view of `uri`, filled as the caller. */
export async function showVersions(scope: CommandScope, uri: string) {
  const views = scope.workspace.require(Views);
  const user = whose(scope);
  const id = versionsView(user, uri);
  await views.open({ id, type: VERSIONS_TYPE, params: { ...(user ? { user } : {}), uri } });
  await views.update(id, await dataOf(scope, uri));
  watch(scope.workspace, id, uri);
  return id;
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view's data again as them; a
   * refusal shows as `error`. */
  const acting =
    (
      fn: (
        scope: CommandScope,
        uri: string,
        input: Record<string, unknown>,
        selection: Selection,
      ) => Promise<unknown>,
      select?: (input: Record<string, unknown>, before: Selection) => Selection,
    ) =>
    async ({ object, input, scope }: ActionContext) => {
      const uri = String(object.data.uri ?? (object.params as { uri?: string }).uri);
      const given = (input ?? {}) as Record<string, unknown>;
      const before: Selection = {
        from: String(object.data.from ?? ""),
        to: String(object.data.to ?? ""),
        path: String(object.data.path ?? ""),
      };
      let error = "";
      try {
        await fn(scope, uri, given, before);
      } catch (e) {
        error = failure(e);
      }
      Object.assign(object.data, await dataOf(scope, uri, select ? select(given, before) : before));
      if (error) object.data.error = error;
    };
  return [
    viewType({
      type: VERSIONS_TYPE,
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
        "error",
        "stale",
      ],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        const uri = String((object.params as { uri?: string })?.uri ?? "");
        object.data.labels = labels;
        object.data.title = `${labels["view.title"]}: ${nameOf(uri)}`;
        object.data.uri ??= uri;
      },
      components: () => [{ id: "root", component: VERSIONS_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        save: acting((scope, uri, { message }) =>
          scope.runtime.run(SaveVersion, { uri, message: String(message ?? "") }),
        ),
        /** Two versions to compare (`to` empty: the document as it is now). */
        compare: acting(
          async () => {},
          (input) => ({ from: String(input.from ?? ""), to: String(input.to ?? ""), path: "" }),
        ),
        /** One part of the comparison, its diff. */
        part: acting(
          async () => {},
          (input, before) => ({ ...before, path: String(input.path ?? "") }),
        ),
        reconstruct: acting((scope, uri, { id }) =>
          scope.runtime.run(ReconstructVersion, { uri, id: String(id) }),
        ),
        restore: acting((scope, uri, { id }) =>
          scope.runtime.run(RestoreVersion, { uri, id: String(id) }),
        ),
      },
    }),
    command(
      ShowVersions,
      async (scope, { uri }) => {
        const target = uri ?? (await scope.workspace.get(FileSelection)?.selection())?.[0];
        if (!target) throw new Error("Select a document first");
        // the caller must read it (a hidden one is a 404) before a view is opened for them
        await scope.runtime.run(ListVersions, { uri: target, max: 1 });
        return { surfaceId: await showVersions(scope, target) };
      },
      "Versions…",
    ),
    menu(ShowVersions, {
      menu: "system.explorer/context",
      title: "Versions…",
      group: "5",
      when: ["file"],
    }),
  ];
};
