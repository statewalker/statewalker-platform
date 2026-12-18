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
import { accessOf, openRepository, projectOf, serial } from "@statewalker/fragment.git/repo";
import { type Git, ResetMode } from "@statewalker/vcs-commands";
import {
  createFetchHandler,
  createRepositoryFacade,
  createTransportRefStore,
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
    let git = await openRepository(project.files, project.name);
    try {
      await commitPending(git, `Changes in ${share.project}`);
      const before = await git.workingCopy.getHead();
      const history = git.history;
      if (!history) throw new Error(`${share.project} has no history`);
      const handler = createFetchHandler({
        resolveRepository: async () => ({
          repository: createRepositoryFacade({ history }),
          refStore: createTransportRefStore(history.refs),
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
