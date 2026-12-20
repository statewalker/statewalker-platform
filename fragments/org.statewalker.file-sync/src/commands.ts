// The file-sync commands (statewalker/statewalker-root#861). Share and unshare are the owner's;
// join, leave and sync an editor's, run through org.statewalker.git's commands as the caller (the
// scope's `runtime.run` acts for it, so its access holds); the serve commands answer a share's
// peer. Only the list is an agent's: it holds no grant.

import { AuthError, attenuate } from "@statewalker/core.app-runtime/access";
import { type CommandScope, command, menu } from "@statewalker/core.kernel";
import {
  AddRemote,
  GetStatus,
  Commit as GitCommit,
  Init,
  Pull,
  Push,
  RemoveRemote,
  type Status,
} from "@statewalker/fragment.git/api";
import { projectOf } from "@statewalker/fragment.git/repo";
import { ReadFile } from "@statewalker/system.files/api";
import { Expose, Unexpose } from "@statewalker/system.peers/api";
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
import { randomId, sha256 } from "./bytes.js";
import { parseRemote } from "./mesh.js";
import { assertWholeProject, serve } from "./serve.js";
import type { Link, StoredJoin, StoredShare } from "./server.js";
import { showSync } from "./views.js";

/** The caller's user; none for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

const shareOf = ({ grant: _, ...share }: StoredShare): Share => share;
const joinedOf = ({ grant: _, ...joined }: StoredJoin): Joined => joined;

function meshOf(mesh: () => MeshLink | undefined): MeshLink {
  const link = mesh();
  if (!link) throw new Error("This host is on no mesh: its host entry joins one (./host)");
  return link;
}

function peerOf(value: unknown): string {
  const peer = typeof value === "string" ? value.trim() : "";
  if (!peer || !/^[A-Za-z0-9._-]+$/.test(peer))
    throw new Error(`Not a peer id: "${String(value)}"`);
  return peer;
}

/** A share's link: its remote and its grant. */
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
    const { text = "" } = await scope.runtime.run(ReadFile, { uri: `${root}/${path}` });
    return /^<{7} |^>{7} /m.test(text);
  } catch {
    return false;
  }
}

const conflicting = (s: Status) =>
  s.entries.filter((e) => e.state === "conflicting").map((e) => e.path);

/** Syncs a joined project: commit, pull (a merge), push; a refused push (the sharer moved on
 * since the pull) is pulled and pushed once more. */
async function syncJoined(scope: CommandScope, join: StoredJoin): Promise<SyncResult> {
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
      if (!conflicts.length) throw e;
      result.conflicts = conflicts;
      return false;
    }
  };
  if (!(await pull())) return result;
  const push = async () => {
    try {
      await run(Push, { project, remote: REMOTE });
    } catch (e) {
      const message = String((e as Error)?.message ?? e);
      // a read share, or an ended one: the changes stay here, committed
      if (/\b403\b|\b404\b|may not/.test(message))
        throw new Error(`The push was refused: ${message}`);
      throw e;
    }
  };
  try {
    await push();
  } catch (e) {
    if (!/non-fast-forward|fetch first|rejected/i.test(String((e as Error).message))) throw e;
    if (!(await pull())) return result;
    await push();
  }
  result.pushed = true;
  const head = (await run(GetStatus, { project })).head;
  return { ...result, ...(head ? { head } : {}) };
}

export const commands = (f: Link, mesh: () => MeshLink | undefined) => [
  command(
    ShareProject,
    async (scope, { project, peer, mode = "write" }) => {
      const link = meshOf(mesh);
      const to = peerOf(peer);
      if (mode !== "read" && mode !== "write") throw new Error(`Not a mode: "${String(mode)}"`);
      if (!scope.caller) throw new AuthError(401, "Sharing needs the owner's token");
      if (scope.runtime.principal({ caller: scope.caller }).agent !== undefined)
        throw new AuthError(403, "An agent shares nothing");
      const name = String(project);
      // the grant is the caller's token narrowed: the whole folder must be theirs to send
      await assertWholeProject(scope, projectOf(scope, name), mode);
      await scope.runtime.run(Init, { project: name });
      await scope.runtime.run(Expose, { peer: to });
      const allowed = mode === "write" ? [ServeRead.id, ServeWrite.id] : [ServeRead.id];
      const grant = attenuate(
        scope.caller,
        `check if peer({peer}); check if operation("run"), command($c), ${JSON.stringify(allowed)}.contains($c);`,
        { peer: to },
      );
      const id = randomId();
      const share: StoredShare = {
        id,
        project: name,
        peer: to,
        mode,
        at: Date.now(),
        grant: await sha256(grant),
      };
      await f.server.putShare(share);
      return {
        share: shareOf(share),
        link: `httpeers://${link.self}/${scope.workspace.id}/${id}#${grant}`,
      };
    },
    "File sync: Share",
  ),
  command(
    Unshare,
    async (scope, { id }) => {
      const share = (await f.server.shares()).find((s) => s.id === id);
      if (!share) throw new Error(`No share "${String(id)}"`);
      const rest = await f.server.removeShare(share.id);
      if (!rest.some((s) => s.peer === share.peer))
        await scope.runtime.run(Unexpose, { peer: share.peer });
      return { shares: rest.map(shareOf) };
    },
    "File sync: Unshare",
  ),
  command(ListSync, async () => {
    const self = mesh()?.self;
    return {
      ...(self ? { self } : {}),
      shares: (await f.server.shares()).map(shareOf),
      joined: (await f.server.joins()).map(joinedOf),
    };
  }),
  command(
    Join,
    async (scope, { link, project }) => {
      meshOf(mesh);
      const parsed = parseLink(link);
      const name = String(project);
      const { files } = projectOf(scope, name);
      if ((await f.server.joins()).some((j) => j.project === name))
        throw new Error(`${name} is joined already`);
      for await (const _ of files.list("/")) throw new Error(`${name} is not an empty folder`);
      await scope.runtime.run(Init, { project: name });
      await scope.runtime.run(AddRemote, { project: name, name: REMOTE, url: parsed.url });
      const join: StoredJoin = {
        project: name,
        url: parsed.url,
        peer: parsed.peer,
        at: Date.now(),
        grant: parsed.grant,
      };
      await f.server.putJoin(join);
      try {
        await scope.runtime.run(Pull, { project: name, remote: REMOTE });
      } catch (e) {
        await f.server.removeJoin(name);
        await scope.runtime.run(RemoveRemote, { project: name, name: REMOTE }).catch(() => {});
        throw e;
      }
      const head = (await scope.runtime.run(GetStatus, { project: name })).head;
      return {
        project: name,
        committed: false,
        pulled: true,
        pushed: false,
        conflicts: [],
        ...(head ? { head } : {}),
      };
    },
    "File sync: Join",
  ),
  command(
    Leave,
    async (scope, { project }) => {
      const name = String(project);
      if (!(await f.server.joins()).some((j) => j.project === name))
        throw new Error(`${name} is not joined`);
      const rest = await f.server.removeJoin(name);
      await scope.runtime.run(RemoveRemote, { project: name, name: REMOTE }).catch(() => {});
      return { joined: rest.map(joinedOf) };
    },
    "File sync: Leave",
  ),
  command(
    Sync,
    async (scope, { project }) => {
      const name = String(project);
      const join = (await f.server.joins()).find((j) => j.project === name);
      if (join) return syncJoined(scope, join);
      if (!(await f.server.shares()).some((s) => s.project === name))
        throw new Error(`${name} is neither shared nor joined`);
      // the sharer's side: its changes committed, for the history and the peers' next pull
      const status = await scope.runtime.run(GetStatus, { project: name });
      if (!status.clean)
        await scope.runtime.run(GitCommit, {
          project: name,
          message: `Sync by ${whose(scope) || "the runtime"}`,
        });
      const head = (await scope.runtime.run(GetStatus, { project: name })).head;
      return {
        project: name,
        committed: !status.clean,
        pulled: false,
        pushed: false,
        conflicts: [],
        ...(head ? { head } : {}),
      };
    },
    "File sync: Sync",
  ),
  command(ServeRead, async (scope, request) => serve(f, scope, request, false)),
  command(ServeWrite, async (scope, request) => serve(f, scope, request, true)),
  command(
    ShowSync,
    async (scope) => ({ surfaceId: await showSync(f, mesh, scope, whose(scope)) }),
    "File sync",
  ),
];

export const menus = () => [
  menu(ShowSync, { menu: "view", title: "File sync", group: "5", icon: "refresh-cw" }),
];
