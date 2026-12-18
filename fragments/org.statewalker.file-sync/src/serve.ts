// The sharer's side (statewalker/statewalker-root#861): a share's repository served to its peer
// as git's smart HTTP (vcs-transport's `createFetchHandler`), one exchange per serve command.
//
// Who: the caller must hold the very grant the share was made with (its hash is the share's), so
// another share's grant, the owner's own token or a stolen link on another machine (the grant is
// bound to its peer by the runtime's authorizer) reach nothing. What: a read share answers
// upload-pack only. The project's `.git` must be the caller's to read (or write) under the path
// rules, as for org.statewalker.git's commands.
//
// The sharer's folder is a working copy, not a bare repository: before answering, its changes are
// committed (so the peer pulls what the folder holds now); after a push moved its current branch,
// its files are brought to the new commit (git's `receive.denyCurrentBranch=updateInstead`,
// safe here because the folder was just committed), and the change stream hears the paths.

import { AuthError } from "@statewalker/core.access";
import type { CommandScope } from "@statewalker/core.kernel";
import {
  accessOf,
  type GitProject,
  openRepository,
  projectOf,
  serial,
} from "@statewalker/fragment.git/repo";
import { type Git, ResetMode } from "@statewalker/vcs-commands";
import {
  createFetchHandler,
  createRepositoryFacade,
  createTransportRefStore,
  type RefStore,
} from "@statewalker/vcs-transport";
import type { FilesApi } from "@statewalker/webrun-files";
import type { ServeRequest, ServeResponse } from "./api.js";
import { fromBase64, sha256, toBase64 } from "./bytes.js";
import type { Link } from "./server.js";

const GIT_HEADERS = ["content-type", "accept", "git-protocol", "content-encoding"];

/** The share a serve command names, if the caller holds its grant; a 404 otherwise. */
async function shareFor(f: Link, scope: CommandScope, id: string) {
  const share = (await f.server.shares()).find((s) => s.id === id);
  if (!share || !scope.caller || (await sha256(scope.caller)) !== share.grant)
    throw new AuthError(404, `No share "${String(id)}"`);
  return share;
}

/** Every change of the working tree committed (`git add -A`), as the runtime's own work. */
export async function commitPending(git: Git, message: string): Promise<boolean> {
  const status = await git.status().call();
  if (status.isClean()) return false;
  await git.add().addFilepattern(".").call();
  await git.add().setUpdate(true).addFilepattern(".").call();
  await git
    .commit()
    .setMessage(message)
    .setAuthor("File sync", "file-sync@statewalker.local")
    .setCommitter("File sync", "file-sync@statewalker.local")
    .call();
  return true;
}

/** The paths that differ between two commits. */
async function changedBetween(git: Git, from?: string, to?: string): Promise<string[]> {
  if (!from || !to || from === to) return [];
  const entries = await git.diff().setOldTree(from).setNewTree(to).call();
  return entries.flatMap((e) =>
    [e.oldPath, e.newPath].filter((p): p is string => !!p && p !== "/dev/null"),
  );
}

/** The files of a project's folder, `.git` aside. */
async function filesOf(files: FilesApi): Promise<string[]> {
  const paths: string[] = [];
  for await (const e of files.list("/", { recursive: true })) {
    const path = e.path.replace(/^\/+/, "");
    if (e.kind === "file" && path !== ".git" && !path.startsWith(".git/")) paths.push(path);
  }
  return paths;
}

/**
 * Throws unless the caller may take the whole project through a pack (a pack carries whole
 * trees, and their history: per-path rules cannot hold inside one): `read`, every entry
 * visible, none hidden (`.git` aside, which git never puts in a tree); `write`, every entry
 * writable too. Checked when sharing (as the owner, whose token the grant narrows) and at every
 * exchange (as the grant), since rules change.
 */
export async function assertWholeProject(
  scope: CommandScope,
  project: GitProject,
  need: "read" | "write",
): Promise<void> {
  const access = accessOf(scope, project);
  /** Why `path` may not travel in a pack, if it may not. */
  const why = (path: string) => {
    const at = path || "itself";
    if (!access.visible(path))
      return `${project.name} hides ${at} from its peer: a share sends the whole folder`;
    if (need === "write" && !access.writable(path))
      return `${project.name} holds ${at}, which its peer may not write: no push`;
    return undefined;
  };
  const paths = [""];
  for await (const e of project.files.list("/", { recursive: true })) {
    const path = e.path.replace(/^\/+/, "");
    if (path !== ".git" && !path.startsWith(".git/")) paths.push(path);
  }
  for (const path of paths) {
    const reason = why(path);
    if (reason) throw new AuthError(403, reason);
  }
}

/** The ref store receive-pack updates, which first checks every path a pushed commit changes
 * against what the caller may write: a path they may not write rejects the ref's update, so the
 * refs stay as they were (the pack's objects are unreachable garbage). */
function guardedRefs(base: RefStore, git: Git, writable: (path: string) => boolean): RefStore {
  const check = async (from: string | null | undefined, to: string | null | undefined) => {
    if (!to) throw new AuthError(403, "A share's refs are not deleted by its peer");
    const paths = from
      ? await changedBetween(git, from, to)
      : (await git.diff().setNewTree(to).call()).flatMap((e) => (e.newPath ? [e.newPath] : []));
    for (const path of paths)
      if (path === ".git" || path.startsWith(".git/") || !writable(path))
        throw new AuthError(403, `The push changes ${path}, which this share may not write`);
  };
  return new Proxy(base, {
    get(target, key) {
      if (key === "update")
        return async (name: string, oid: string) => {
          await check(await target.get(name), oid);
          return target.update(name, oid);
        };
      if (key === "batch" && target.batch)
        return async (
          commands: Parameters<NonNullable<RefStore["batch"]>>[0],
          options?: object,
        ) => {
          for (const c of commands) await check(c.old ?? (await target.get(c.name)), c.new);
          return target.batch?.(commands, options);
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export async function serve(
  f: Link,
  scope: CommandScope,
  request: ServeRequest,
  write: boolean,
): Promise<ServeResponse> {
  const share = await shareFor(f, scope, request.share);
  const receives =
    request.path.endsWith("/git-receive-pack") || request.query?.service === "git-receive-pack";
  if (receives && (!write || share.mode !== "write"))
    throw new AuthError(403, "This share is read-only");
  const project = projectOf(scope, share.project);
  accessOf(scope, project).assertGit(receives ? "write" : "read");
  return serial(scope.workspace, project.root, async () => {
    await assertWholeProject(scope, project, receives ? "write" : "read");
    let git = await openRepository(project.files, project.name);
    try {
      await commitPending(git, `Changes in ${share.project}`);
      const before = await git.workingCopy.getHead();
      const history = git.history;
      if (!history) throw new Error(`${share.project} has no history`);
      const handler = createFetchHandler({
        resolveRepository: async () => ({
          repository: createRepositoryFacade({ history }),
          refStore: receives
            ? guardedRefs(
                createTransportRefStore(history.refs),
                git,
                accessOf(scope, project).writable,
              )
            : createTransportRefStore(history.refs),
        }),
      });
      const query = new URLSearchParams(request.query ?? {}).toString();
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(request.headers ?? {}))
        if (GIT_HEADERS.includes(k.toLowerCase())) headers[k] = String(v);
      const res = await handler(
        new Request(`http://share/repo.git${request.path}${query ? `?${query}` : ""}`, {
          method: request.method,
          headers,
          ...(request.body ? { body: fromBase64(request.body) as BodyInit } : {}),
        }),
      );
      const body = new Uint8Array(await res.arrayBuffer());
      if (receives) {
        // the push moved the current branch: the folder follows it
        await git.close?.();
        git = await openRepository(project.files, project.name);
        const after = await git.workingCopy.getHead();
        if (after && after !== before) {
          await git.reset().setMode(ResetMode.HARD).setRef(after).call();
          // a first push into an empty folder: every file it brought is news
          const paths = before
            ? await changedBetween(git, before, after)
            : await filesOf(project.files);
          for (const path of paths) scope.workspace.changed(`${project.root}/${path}`);
        }
      }
      const out: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        out[k] = v;
      });
      return { status: res.status, headers: out, body: toBase64(body) };
    } finally {
      await git.close?.();
    }
  });
}
