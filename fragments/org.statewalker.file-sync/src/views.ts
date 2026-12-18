// The Sync view (statewalker/statewalker-root#861): a member's own (`params.user`, served to that
// member alone), drawn as A2UI. It shows this device's peer id (what a sharer shares with), the
// shares and the joined projects, and offers Share (the owner's), Join, Sync, Leave and Unshare.
// Its actions run the commands as the member who acted (their access holds); a refusal shows as
// its status. A share's link (its grant) is shown once, in the view of the member who made it.

import { type CommandScope, Views, viewType, type Workspace } from "@statewalker/core.kernel";
import { act, bind, column, field, list, row, text } from "@statewalker/core.kernel/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import {
  ID,
  Join,
  Leave,
  type MeshLink,
  ShareProject,
  SYNC_TYPE,
  Sync,
  syncView,
  Unshare,
} from "./api.js";
import type { Link } from "./server.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

export async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await workspace.require(L10n).translator(ID);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

export async function showSync(
  _f: Link,
  _mesh: () => MeshLink | undefined,
  scope: CommandScope,
  user: string,
) {
  const views = scope.workspace.require(Views);
  const id = syncView(user);
  await views.open({ id, type: SYNC_TYPE, params: user ? { user } : {} });
  return id;
}

export const views = (f: Link, mesh: () => MeshLink | undefined) => {
  /** Runs an action as the member; its outcome (or refusal) is the status line beside the action
   * that made it (#371): the shares' (`shareStatus`, `shareError`) or the joins' (`status`,
   * `error`). */
  const acting =
    (
      fn: (
        scope: CommandScope,
        fields: Record<string, unknown>,
        input: Record<string, unknown>,
      ) => Promise<string>,
      line: "share" | "join" = "join",
    ) =>
    async ({ object, input, scope }: ActionContext) => {
      const [status, error] =
        line === "share" ? ["shareStatus", "shareError"] : ["status", "error"];
      try {
        object.data[status] = await fn(
          scope,
          object.fields as Record<string, unknown>,
          (input ?? {}) as Record<string, unknown>,
        );
        object.data[error] = "";
      } catch (e) {
        object.data[error] = failure(e);
      }
    };
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  /** The Mode picker's value: a list of one (A2UI's ChoicePicker), or a string as an API gives. */
  const modeOf = (v: unknown) => (str(Array.isArray(v) ? v[0] : v) === "read" ? "read" : "write");
  return [
    viewType({
      type: SYNC_TYPE,
      fields: ["project", "peer", "mode", "link", "folder"],
      data: [
        "title",
        "labels",
        "self",
        "shares",
        "joined",
        "noShares",
        "noJoined",
        "made",
        "shareStatus",
        "shareError",
        "status",
        "error",
      ],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        const shares = await f.server.shares();
        const joined = await f.server.joins();
        object.data.title = labels.title;
        object.data.labels = labels;
        object.data.self = mesh()?.self ? `${labels.self} ${mesh()?.self}` : (labels.offline ?? "");
        object.data.shares = shares.map((s) => ({
          id: s.id,
          line: `${s.project} → ${s.peer} (${s.mode === "write" ? labels["mode.write"] : labels["mode.read"]})`,
        }));
        object.data.joined = joined.map((j) => ({
          project: j.project,
          line: `${j.project} ← ${j.peer}`,
        }));
        object.data.noShares = shares.length ? "" : labels["shares.none"];
        object.data.noJoined = joined.length ? "" : labels["joined.none"];
        object.data.made ??= "";
        object.data.shareStatus ??= "";
        object.data.shareError ??= "";
        object.data.status ??= "";
        object.data.error ??= "";
        object.fields.project ??= "";
        object.fields.peer ??= "";
        object.fields.mode ??= ["write"];
        object.fields.link ??= "";
        object.fields.folder ??= "";
      },
      components: () => [
        column("root", [
          "title",
          "self",
          "sharesTitle",
          "noShares",
          "shares",
          "shareForm",
          "shareStatus",
          "shareError",
          "made",
          "joinedTitle",
          "noJoined",
          "joined",
          "joinForm",
          "status",
          "error",
        ]),
        text("title", bind("/title"), "h4"),
        text("self", bind("/self"), "caption"),
        text("sharesTitle", bind("/labels/shares"), "h5"),
        text("noShares", bind("/noShares"), "caption"),
        list("shares", "share", "/shares"),
        row("share", ["shareLine", "unshare"]),
        text("shareLine", bind("line")),
        ...act("unshare", bind("/labels/unshare"), "unshare", { id: bind("id") }, "default"),
        row("shareForm", ["project", "peer", "mode", "doShare"]),
        field("project", bind("/labels/project"), bind("/project")),
        field("peer", bind("/labels/peer"), bind("/peer")),
        // Mode, a choice of two (#371)
        {
          id: "mode",
          component: "ChoicePicker",
          label: bind("/labels/mode"),
          variant: "mutuallyExclusive",
          options: [
            { label: bind("/labels/mode.option.read"), value: "read" },
            { label: bind("/labels/mode.option.write"), value: "write" },
          ],
          value: bind("/mode"),
        },
        ...act("doShare", bind("/labels/share"), "share", {}, "default"),
        text("shareStatus", bind("/shareStatus"), "caption"),
        text("shareError", bind("/shareError"), "caption"),
        // the link made, shown once, with a Copy button (#370, #371)
        { id: "made", component: "CopyText", text: bind("/made"), label: bind("/labels/link") },
        text("joinedTitle", bind("/labels/joined"), "h5"),
        text("noJoined", bind("/noJoined"), "caption"),
        list("joined", "joinedRow", "/joined"),
        row("joinedRow", ["joinedLine", "sync", "leave"]),
        text("joinedLine", bind("line")),
        ...act("sync", bind("/labels/sync"), "sync", { project: bind("project") }, "default"),
        ...act("leave", bind("/labels/leave"), "leave", { project: bind("project") }, "default"),
        row("joinForm", ["link", "folder", "doJoin"]),
        field("link", bind("/labels/link"), bind("/link")),
        field("folder", bind("/labels/folder"), bind("/folder")),
        ...act("doJoin", bind("/labels/join"), "join", {}, "default"),
        text("status", bind("/status"), "caption"),
        text("error", bind("/error"), "caption"),
      ],
      actions: {
        share: async (ctx) => {
          await acting(async (scope, fields) => {
            const mode = modeOf(fields.mode);
            const made = await scope.runtime.run(ShareProject, {
              project: str(fields.project),
              peer: str(fields.peer),
              mode,
            });
            ctx.object.data.made = made.link;
            ctx.object.fields.project = "";
            ctx.object.fields.peer = "";
            return `${made.share.project} → ${made.share.peer}`;
          }, "share")(ctx);
        },
        unshare: acting(async (scope, _fields, input) => {
          await scope.runtime.run(Unshare, { id: str(input.id) });
          return "";
        }, "share"),
        join: async (ctx) => {
          await acting(async (scope, fields) => {
            const r = await scope.runtime.run(Join, {
              link: str(fields.link),
              project: str(fields.folder),
            });
            ctx.object.fields.link = "";
            ctx.object.fields.folder = "";
            return r.project;
          })(ctx);
        },
        sync: acting(async (scope, _fields, input) => {
          const r = await scope.runtime.run(Sync, { project: str(input.project) });
          const labels = await labelsOf(scope.workspace);
          if (r.conflicts.length) return `${labels.conflicts} ${r.conflicts.join(", ")}`;
          return labels.synced ?? "";
        }),
        leave: acting(async (scope, _fields, input) => {
          await scope.runtime.run(Leave, { project: str(input.project) });
          return "";
        }),
      },
    }),
  ];
};
