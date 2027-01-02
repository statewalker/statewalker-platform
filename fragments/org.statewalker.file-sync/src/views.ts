// The Sync view (statewalker/statewalker-root#861): a member's own (`params.user`, served to that
// member alone), drawn as A2UI. It shows this device's peer id (what a sharer shares with), the
// shares and the joined projects, and offers Share (the owner's), Join, Sync, Leave and Unshare.
// Its actions run the commands as the member who acted (their access holds); a refusal shows as
// its status. A share's link (its grant) is shown once, in the view of the member who made it.
// Its tab's title and icon are its type's (no client half), and it reloads when the shares or the
// joins change (`SyncChanged`), whoever changed them.

import { type Ctx, shownPath, typedUri, Views, viewType } from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import {
  Join,
  Leave,
  type MeshLink,
  ShareProject,
  SYNC_TYPE,
  Sync,
  SyncChanged,
  syncView,
  Unshare,
} from "./api.js";
import { SyncStore } from "./store.js";
import { TEXTS } from "./texts.js";

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Ends an action with what is still to type. */
async function asked(ctx: Ctx, key: string): Promise<never> {
  throw new Error(await ctx.t(key, TEXTS[key] as string));
}

/** The view's texts, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  const entries = Object.entries(TEXTS);
  const texts = await Promise.all(entries.map(([k, english]) => ctx.t(k, english)));
  return Object.fromEntries(entries.map(([k], i) => [k, texts[i] as string]));
}

/** Opens (or brings back) `user`'s Sync view. */
export async function showSync(ctx: Ctx, user: string) {
  const views = ctx.get(Views);
  const id = syncView(user);
  const surfaceId = await views.open({ id, type: SYNC_TYPE, params: user ? { user } : {} });
  return surfaceId;
}

export const views = (mesh: () => MeshLink | undefined) => {
  /** Runs an action as the member; its outcome (or refusal) is the status line beside the action
   * that made it (#371): the shares' (`shareStatus`, `shareError`) or the joins' (`status`,
   * `error`). */
  const acting =
    (
      fn: (
        ctx: Ctx,
        fields: Record<string, unknown>,
        input: Record<string, unknown>,
      ) => Promise<string>,
      line: "share" | "join" = "join",
    ) =>
    async ({ object, input, ctx }: ActionContext) => {
      const [status, error] =
        line === "share" ? ["shareStatus", "shareError"] : ["status", "error"];
      try {
        object.data[status] = await fn(
          ctx,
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
      title: "Sync with Another Server",
      icon: "refresh-cw",
      on: [SyncChanged],
      fields: ["project", "peer", "mode", "link", "folder"],
      data: [
        "labels",
        "titles",
        "self",
        "connected",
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
      async load(object, ctx) {
        // one view object per member, loaded as the runtime: no grant reaches it
        const labels = await labelsOf(ctx);
        const store = ctx.get(SyncStore);
        const shares = await store.shares();
        const joined = await store.joined();
        object.data.labels = labels;
        object.data.self = mesh()?.self ? `${labels.self} ${mesh()?.self}` : (labels.offline ?? "");
        // the forms, once each: none while this device reaches no other
        object.data.connected = mesh() ? [{}] : [];
        object.data.shares = shares.map((s) => ({
          id: s.id,
          line: `${shownPath(s.project)} → ${s.peer} (${s.mode === "write" ? labels["mode.write"] : labels["mode.read"]})`,
        }));
        object.data.joined = joined.map((j) => ({
          project: j.project,
          line: `${shownPath(j.project)} ← ${j.peer}`,
        }));
        // nothing to share with: the view says that, and shows no empty lists
        object.data.titles = {
          shares: mesh() || shares.length ? labels.shares : "",
          joined: mesh() || joined.length ? labels.joined : "",
        };
        object.data.noShares = shares.length || !mesh() ? "" : labels["shares.none"];
        object.data.noJoined = joined.length || !mesh() ? "" : labels["joined.none"];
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
          "shareForms",
          "shareStatus",
          "shareError",
          "made",
          "joinedTitle",
          "noJoined",
          "joined",
          "joinForms",
          "status",
          "error",
        ]),
        text("title", bind("/title"), "h4"),
        text("self", bind("/self"), "caption"),
        text("sharesTitle", bind("/titles/shares"), "h5"),
        text("noShares", bind("/noShares"), "caption"),
        list("shares", "share", "/shares"),
        row("share", ["shareLine", "unshare"]),
        text("shareLine", bind("line")),
        ...act("unshare", bind("/labels/unshare"), "unshare", { id: bind("id") }, "default"),
        list("shareForms", "shareForm", "/connected"),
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
        text("joinedTitle", bind("/titles/joined"), "h5"),
        text("noJoined", bind("/noJoined"), "caption"),
        list("joined", "joinedRow", "/joined"),
        row("joinedRow", ["joinedLine", "sync", "leave"]),
        text("joinedLine", bind("line")),
        ...act("sync", bind("/labels/sync"), "sync", { project: bind("project") }, "default"),
        ...act("leave", bind("/labels/leave"), "leave", { project: bind("project") }, "default"),
        list("joinForms", "joinForm", "/connected"),
        row("joinForm", ["link", "folder", "doJoin"]),
        field("link", bind("/labels/link"), bind("/link")),
        field("folder", bind("/labels/folder"), bind("/folder")),
        ...act("doJoin", bind("/labels/join"), "join", {}, "default"),
        text("status", bind("/status"), "caption"),
        text("error", bind("/error"), "caption"),
      ],
      actions: {
        share: async (context) => {
          await acting(async (ctx, fields) => {
            const mode = modeOf(fields.mode);
            const project = typedUri(str(fields.project));
            const peer = str(fields.peer);
            if (!project) await asked(ctx, "ask.project");
            if (!peer) await asked(ctx, "ask.peer");
            const made = await ctx.runtime.run(ShareProject, { project, peer, mode });
            context.object.data.made = made.link;
            context.object.fields.project = "";
            context.object.fields.peer = "";
            return `${shownPath(made.share.project)} → ${made.share.peer}`;
          }, "share")(context);
        },
        unshare: acting(async (ctx, _fields, input) => {
          await ctx.runtime.run(Unshare, { id: str(input.id) });
          return "";
        }, "share"),
        join: async (context) => {
          await acting(async (ctx, fields) => {
            const link = str(fields.link);
            const project = typedUri(str(fields.folder));
            if (!link.startsWith("httpeers://")) await asked(ctx, "ask.link");
            if (!project) await asked(ctx, "ask.folder");
            const r = await ctx.runtime.run(Join, { link, project });
            context.object.fields.link = "";
            context.object.fields.folder = "";
            return shownPath(r.project);
          })(context);
        },
        sync: acting(async (ctx, _fields, input) => {
          const r = await ctx.runtime.run(Sync, { project: str(input.project) });
          if (r.conflicts.length)
            return `${await ctx.t("conflicts", TEXTS.conflicts as string)} ${r.conflicts.join(", ")}`;
          return ctx.t("synced", TEXTS.synced as string);
        }),
        leave: acting(async (ctx, _fields, input) => {
          await ctx.runtime.run(Leave, { project: str(input.project) });
          return "";
        }),
      },
    }),
  ];
};
