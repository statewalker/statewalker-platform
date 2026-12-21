// Remotes, push and pull (statewalker/statewalker-root#858): smart HTTP with the default
// transports (the global fetch), and `httpeers://<peer>/<repo>` through the workspace's `GitMesh`
// when something joined the runtime to a mesh. A remote's URL is checked before any transport:
// only `http(s)://`, `httpeers://` and `httpeers+git://` (never a path or `file://`, which would
// reach the host's own files, nor ssh). A `vault:<key>` token is the owner's vault's secret.

import { AuthError } from "@statewalker/core.app-runtime/access";
import { type Ctx, command, fail, isVaultRef, Vault } from "@statewalker/core.kernel";
import { type Git, isPushSuccessful } from "@statewalker/vcs-commands";
import { createDefaultTransports, type GitTransportRegistry } from "@statewalker/vcs-transport";
import { createHttpeersConnector } from "@statewalker/vcs-transport-httpeers";
import {
  AddRemote,
  GitMesh,
  type GitMeshApi,
  ListRemotes,
  Pull,
  Push,
  type Remote,
  RemoveRemote,
} from "./api.js";
import { changed } from "./commands.js";
import { type Repo, withRepo } from "./repo.js";

const SCHEMES = /^(https?|httpeers|httpeers\+git):\/\//i;

/** Throws unless `url` is a remote the runtime may reach. */
export function assertRemoteUrl(url: string): string {
  if (typeof url !== "string" || !SCHEMES.test(url))
    throw new AuthError(
      403,
      `Not a remote the runtime reaches: ${String(url)} (https://, httpeers://)`,
    );
  return url;
}

/** The transports for a call: smart HTTP, and HTTPeers when the workspace has a mesh. */
export function transportsOf(ctx: Ctx): GitTransportRegistry {
  const transports = createDefaultTransports();
  if (ctx.workspace.registry.has(GitMesh.id)) {
    const mesh = ctx.get(GitMesh) as GitMeshApi;
    transports.register(
      createHttpeersConnector({
        fetchImpl: (request: Request) => mesh.fetch(request),
        peerUrl: (peer: string) => mesh.peerUrl(peer),
        ...(mesh.token ? { token: () => mesh.token?.() ?? Promise.resolve("") } : {}),
      }),
    );
  }
  return transports;
}

async function remotesOf(git: Git): Promise<Remote[]> {
  return (await git.remoteList().call())
    .map((r) => ({ name: r.name, url: r.urls[0] ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The remote's URL(s), each checked: a remote named in `.git/config` may have been written by
 * anyone who writes the project's files. */
async function checkedRemote(git: Git, name: string): Promise<void> {
  const config = (await git.remoteList().call()).find((r) => r.name === name);
  if (!config) fail(Push, "unknown-remote", { remote: name });
  for (const url of [...config.urls, ...config.pushUrls]) assertRemoteUrl(url);
}

/** A token as transport credentials. A `vault:<key>` one is the owner's vault's secret, which the
 * vault hands to whoever asks: only the owner themselves (not their agent) may name one, else any
 * member could send the owner's secrets to a server of theirs (gate of #344). */
async function credentialsOf(scope: Ctx, token?: string) {
  if (!token) return undefined;
  if (!isVaultRef(token)) return { token };
  if (scope.caller) {
    const who = scope.runtime.principal({ caller: scope.caller });
    if (who.level !== "admin" || who.agent !== undefined)
      throw new AuthError(403, "Only the runtime's owner names a vault secret as a token");
  }
  return { token: String(await scope.get(Vault).fill(token)) };
}

async function currentBranch(git: Git, project: string): Promise<string> {
  const branch = (await git.workingCopy.getCurrentBranch())?.replace(/^refs\/heads\//, "");
  return branch || fail(Push, "detached", { project });
}

const withRemote = <T>(
  scope: Ctx,
  project: string,
  need: "read" | "write" | "tree",
  fn: (repo: Repo) => Promise<T>,
) => withRepo(scope, project, need, fn, { transports: transportsOf(scope) });

export const remoteCommands = () => [
  command(ListRemotes, async (scope, { project }) =>
    withRepo(scope, project, "read", async ({ git }) => ({ remotes: await remotesOf(git) })),
  ),
  command(AddRemote, async (scope, { project, name, url }) =>
    withRepo(scope, project, "write", async ({ git }) => {
      await git.remoteAdd().setName(String(name)).setUri(assertRemoteUrl(url)).call();
      return { name: String(name), url };
    }),
  ),
  command(RemoveRemote, async (scope, { project, name }) =>
    withRepo(scope, project, "write", async ({ git }) => {
      await git.remoteRemove().setRemoteName(String(name)).call();
      return { name: String(name) };
    }),
  ),
  command(Push, async (scope, { project, remote = "origin", branch, force, token }) =>
    withRemote(scope, project, "write", async ({ git }) => {
      await checkedRemote(git, String(remote));
      const name = branch ? String(branch) : await currentBranch(git, project);
      const push = git
        .push()
        .setRemote(String(remote))
        .setRefSpecs(`refs/heads/${name}:refs/heads/${name}`);
      if (force) push.setForce(true);
      const credentials = await credentialsOf(scope, token);
      if (credentials) push.setCredentials(credentials);
      const result = await push.call();
      const updates = result.remoteUpdates.map((u) => ({
        ref: u.remoteName,
        status: String(u.status),
      }));
      if (!isPushSuccessful(result))
        fail(Push, "push-refused", {
          updates: updates.map((u) => `${u.ref} ${u.status}`).join(", "),
        });
      return { updates };
    }),
  ),
  command(Pull, async (scope, { project, remote = "origin", branch, token }) =>
    withRemote(scope, project, "tree", async (repo) => {
      const { git } = repo;
      await checkedRemote(git, String(remote));
      const name = branch ? String(branch) : await currentBranch(git, project);
      const before = await git.workingCopy.getHead();
      // fetch and merge: diverged branches are merged (git's `--no-rebase`), never refused
      const pull = git.pull().setRemote(String(remote)).setRemoteBranchName(name).setRebase(false);
      const credentials = await credentialsOf(scope, token);
      if (credentials) pull.setCredentials(credentials);
      const result = await pull.call();
      const status = String(result.mergeResult?.status ?? result.rebaseResult?.status ?? "");
      if (!result.successful) fail(Pull, "not-merged", { status });
      const head = await git.workingCopy.getHead();
      if (before && head && before !== head) {
        const entries = await git.diff().setOldTree(before).setNewTree(head).call();
        changed(
          repo,
          entries.flatMap((e) =>
            [e.oldPath, e.newPath].filter((p): p is string => !!p && p !== "/dev/null"),
          ),
        );
      } else if (!before && head) {
        // the first pull into a new repository: every file it brought is news
        const paths: string[] = [];
        for await (const e of repo.files.list("/", { recursive: true })) {
          const path = e.path.replace(/^\/+/, "");
          if (e.kind === "file" && path !== ".git" && !path.startsWith(".git/")) paths.push(path);
        }
        changed(repo, paths);
      }
      return { ...(head ? { head } : {}), status };
    }),
  ),
];
