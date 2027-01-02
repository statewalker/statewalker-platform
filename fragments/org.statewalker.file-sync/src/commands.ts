// The file-sync commands (statewalker/statewalker-root#861). Share and unshare are the owner's;
// join, leave and sync an editor's, run through org.statewalker.git's commands as the caller (the
// scope's `runtime.run` acts for it, so its access holds); the serve commands answer a share's
// peer. Only the list is an agent's: it holds no grant. In the fragment declaration API (ADR
// fragment-declaration-api): each command reaches the server part through the fragment's store
// (`ctx.get(SyncStore)`), ends with a declared error where its caller can act (`fail`), and the
// Sync view's menu item is its command's.

import {
  CommandFailure,
  type CommandScope,
  type Ctx,
  childUri,
  command,
  fail,
  shownPath,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { attenuate, forRuntime } from "@statewalker/core.sdk/access/tokens";
import {
  AddRemote,
  GetStatus,
  Commit as GitCommit,
  GitServer,
  Init,
  Pull,
  Push,
  RemoveRemote,
  type Status,
} from "@statewalker/fragment.git/api";
import { projectOf } from "@statewalker/fragment.git/project";
import { ReadFile } from "@statewalker/system.files/api";
import { Expose, Unexpose } from "@statewalker/system.peers/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  Join,
  type Joined,
  Leave,
  ListSync,
  type MeshLink,
  REMOTE,
  ServeRead,
  ServeWrite,
  type Share,
  ShareProject,
  ShowSync,
  Sync,
  type SyncResult,
  Unshare,
} from "./api.js";
import { randomId } from "./bytes.js";
import { parseRemote } from "./mesh.js";
import { serve } from "./serve.js";
import { SyncStore } from "./store.js";
import { TEXTS } from "./texts.js";
import { showSync } from "./views.js";

/** The caller's user; none for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** What a failure of git's says: a refused push's ref updates (`refs/heads/main rejected`), a
 * command's message, or the error's. */
function reasonOf(e: unknown): string {
  if (e instanceof CommandFailure) {
    const updates = (e.data as { updates?: unknown } | undefined)?.updates;
    return e.code === "push-refused" && typeof updates === "string" ? updates : e.message;
  }
  return String((e as Error)?.message ?? e);
}

/** A share's link: its remote and its grant (the input schema of `Join` checks its form). */
export function parseLink(link: unknown) {
  const [url = "", grant = ""] = String(link ?? "")
    .trim()
    .split("#");
  const remote = parseRemote(url);
  if (!remote || !grant) throw new Error("Not a share's link (httpeers://…#grant)");
  return { url, grant, ...remote };
}

/** Whether a file still holds git's conflict markers. */
async function marked(scope: CommandScope, root: string, path: string) {
  try {
    const { text = "" } = await scope.runtime.run(ReadFile, { uri: childUri(root, path) });
    return /^<{7} |^>{7} /m.test(text);
  } catch {
    return false;
  }
}

const conflicting = (s: Status) =>
  s.entries.filter((e) => e.state === "conflicting").map((e) => e.path);

/** Syncs a joined project: commit, pull (a merge), push; a refused push (the sharer moved on
 * since the pull) is pulled and pushed once more. */
async function syncJoined(scope: CommandScope, join: Joined): Promise<SyncResult> {
  const { project } = join;
  const run = scope.runtime.run;
  const root = projectOf(scope, project).root;
  const result: SyncResult = {
    project,
    committed: false,
    pulled: false,
    pushed: false,
    conflicts: [],
  };
  const before = await run(GetStatus, { project });
  // a conflict a person has not resolved yet stays theirs
  const open = [];
  for (const path of conflicting(before)) if (await marked(scope, root, path)) open.push(path);
  if (open.length) return { ...result, conflicts: open };
  if (!before.clean) {
    await run(GitCommit, { project, message: `Sync by ${whose(scope) || "the runtime"}` });
    result.committed = true;
  }
  const pull = async () => {
    try {
      await run(Pull, { project, remote: REMOTE });
      result.pulled = true;
      return true;
    } catch (e) {
      const conflicts = conflicting(await run(GetStatus, { project }));
      if (!conflicts.length) fail(Sync, "pull-failed", { project, reason: reasonOf(e) });
      result.conflicts = conflicts;
      return false;
    }
  };
  if (!(await pull())) return result;
  // a read share, an ended one, a path the peer may not write: the changes stay here, committed
  const refused = (e: unknown) => fail(Sync, "push-refused", { project, reason: reasonOf(e) });
  try {
    await run(Push, { project, remote: REMOTE });
  } catch (e) {
    const reason = reasonOf(e);
    // the sharer moved on since the pull: pulled and pushed once more
    if (
      /\b403\b|\b404\b|may not/.test(reason) ||
      !/non-fast-forward|fetch first|rejected/i.test(reason)
    )
      refused(e);
    if (!(await pull())) return result;
    await run(Push, { project, remote: REMOTE }).catch(refused);
  }
  result.pushed = true;
  const head = (await run(GetStatus, { project })).head;
  return { ...result, ...(head ? { head } : {}) };
}

export const commands = (mesh: () => MeshLink | undefined) => {
  /** The host's mesh; a command that needs it fails with `no-mesh` without one. */
  const meshOf = (token: typeof ShareProject | typeof Join): MeshLink =>
    mesh() ?? fail(token, "no-mesh", {});
  return [
    command(ShareProject, async (ctx, { project, peer, mode = "write" }) => {
      const link = meshOf(ShareProject);
      if (!ctx.caller) throw new AuthError(401, "Sharing needs the owner's token");
      if (ctx.runtime.principal({ caller: ctx.caller }).agent !== undefined)
        throw new AuthError(403, "An agent shares nothing");
      // the grant is the caller's token narrowed: the whole folder must be theirs to send
      await ctx.get(GitServer).assertWhole(project, mode);
      await ctx.runtime.run(Init, { project });
      await ctx.runtime.run(Expose, { peer });
      const allowed = mode === "write" ? [ServeRead.id, ServeWrite.id] : [ServeRead.id];
      const grant = attenuate(
        ctx.caller,
        `check if peer({peer}); check if operation("run"), command($c), ${JSON.stringify(allowed)}.contains($c);`,
        { peer },
      );
      const share: Share = { id: randomId(), project, peer, mode, at: Date.now() };
      // the serve commands get the grant as the edge sends it here: narrowed to this runtime
      await ctx.get(SyncStore).addShare(share, await forRuntime(grant, ctx.workspace.id));
      return {
        share,
        link: `httpeers://${link.self}/${ctx.workspace.id}/${share.id}#${grant}`,
      };
    }),
    command(Unshare, async (ctx, { id, confirm = true }) => {
      const store = ctx.get(SyncStore);
      const share = (await store.shares()).find((s) => s.id === id);
      if (!share) return fail(Unshare, "not-found", { id });
      if (
        confirm &&
        !(await confirmed(ctx, {
          title: await ctx.t("unshare.title", TEXTS["unshare.title"] as string, {
            folder: shownPath(share.project),
          }),
          message: await ctx.t("unshare.message", TEXTS["unshare.message"] as string, {
            peer: share.peer,
          }),
          yes: await ctx.t("unshare", TEXTS.unshare as string),
        }))
      )
        return { shares: await store.shares() };
      const rest = await store.removeShare(share.id);
      if (!rest.some((s) => s.peer === share.peer))
        await ctx.runtime.run(Unexpose, { peer: share.peer, confirm: false });
      return { shares: rest };
    }),
    command(ListSync, async (ctx) => {
      const self = mesh()?.self;
      const store = ctx.get(SyncStore);
      return {
        ...(self ? { self } : {}),
        shares: await store.shares(),
        joined: await store.joined(),
      };
    }),
    command(Join, async (ctx, { link, project }) => {
      meshOf(Join);
      const parsed = parseLink(link);
      const store = ctx.get(SyncStore);
      const { files } = projectOf(ctx, project);
      if ((await store.joined()).some((j) => j.project === project))
        return fail(Join, "joined-already", { project });
      for await (const _ of files.list("/")) return fail(Join, "not-empty", { project });
      await ctx.runtime.run(Init, { project });
      await ctx.runtime.run(AddRemote, { project, name: REMOTE, url: parsed.url });
      const join: Joined = { project, url: parsed.url, peer: parsed.peer, at: Date.now() };
      await store.addJoin(join, parsed.grant);
      try {
        await ctx.runtime.run(Pull, { project, remote: REMOTE });
      } catch (e) {
        await store.removeJoin(project);
        await ctx.runtime.run(RemoveRemote, { project, name: REMOTE }).catch(() => {});
        return fail(Join, "pull-failed", { project, reason: reasonOf(e) });
      }
      const head = (await ctx.runtime.run(GetStatus, { project })).head;
      return {
        project,
        committed: false,
        pulled: true,
        pushed: false,
        conflicts: [],
        ...(head ? { head } : {}),
      };
    }),
    command(Leave, async (ctx, { project, confirm = true }) => {
      const store = ctx.get(SyncStore);
      if (!(await store.joined()).some((j) => j.project === project))
        return fail(Leave, "not-joined", { project });
      if (
        confirm &&
        !(await confirmed(ctx, {
          title: await ctx.t("leave.title", TEXTS["leave.title"] as string, {
            folder: shownPath(project),
          }),
          message: await ctx.t("leave.message", TEXTS["leave.message"] as string),
          yes: await ctx.t("leave", TEXTS.leave as string),
        }))
      )
        return { joined: await store.joined() };
      const rest = await store.removeJoin(project);
      await ctx.runtime.run(RemoveRemote, { project, name: REMOTE }).catch(() => {});
      return { joined: rest };
    }),
    command(Sync, async (ctx, { project }) => {
      const store = ctx.get(SyncStore);
      const join = (await store.joined()).find((j) => j.project === project);
      if (join) return syncJoined(ctx, join);
      if (!(await store.shares()).some((s) => s.project === project))
        return fail(Sync, "not-synced", { project });
      // the sharer's side: its changes committed, for the history and the peers' next pull
      const status = await ctx.runtime.run(GetStatus, { project });
      if (!status.clean)
        await ctx.runtime.run(GitCommit, {
          project,
          message: `Sync by ${whose(ctx) || "the runtime"}`,
        });
      const head = (await ctx.runtime.run(GetStatus, { project })).head;
      return {
        project,
        committed: !status.clean,
        pulled: false,
        pushed: false,
        conflicts: [],
        ...(head ? { head } : {}),
      };
    }),
    command(ServeRead, async (ctx, request) => serve(ctx, request, false)),
    command(ServeWrite, async (ctx, request) => serve(ctx, request, true)),
    command(ShowSync, async (ctx: Ctx) => ({ surfaceId: await showSync(ctx, whose(ctx)) }), {
      menu: { menu: "view", order: 1, icon: "refresh-cw" },
    }),
  ];
};
