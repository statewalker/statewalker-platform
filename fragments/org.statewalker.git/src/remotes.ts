// Remotes, push and pull (statewalker/statewalker-root#858), done by the server part (./work.ts):
// smart HTTP, and `httpeers://<peer>/<repo>` through the workspace's `GitMesh` when something
// joined the runtime to a mesh, which this half lends it (./mesh.ts). A `vault:<key>` token is the
// owner's vault's secret: this half gives the server part the secret, for one push or pull.

import { type Ctx, command, isVaultRef, Vault } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { AddRemote, GitMesh, ListRemotes, Pull, Push, RemoveRemote } from "./api.js";
import { withRepo } from "./repositories.js";

/** The token a remote is given. A `vault:<key>` one is the owner's vault's secret, which the
 * vault hands to whoever asks: only the owner themselves (not their agent) may name one, else any
 * member could send the owner's secrets to a server of theirs (gate of #344). */
async function secretOf(scope: Ctx, token?: string): Promise<string | undefined> {
  if (!token || !isVaultRef(token)) return token || undefined;
  if (scope.caller) {
    const who = scope.runtime.principal({ caller: scope.caller });
    if (who.level !== "admin" || who.agent !== undefined)
      throw new AuthError(403, "Only the runtime's owner names a vault secret as a token");
  }
  return String(await scope.get(Vault).fill(token));
}

/** The mesh the runtime joined, if any. */
const meshOf = (scope: Ctx) =>
  scope.workspace.registry.has(GitMesh.id) ? scope.get(GitMesh) : undefined;

export const remoteCommands = () => [
  command(ListRemotes, async (scope, { project }) =>
    withRepo(scope, project, "read", (repo) => repo.run("remotes", {})),
  ),
  command(AddRemote, async (scope, { project, name, url }) =>
    withRepo(scope, project, "write", (repo) => repo.run("addRemote", { name, url })),
  ),
  command(RemoveRemote, async (scope, { project, name }) =>
    withRepo(scope, project, "write", (repo) => repo.run("removeRemote", { name })),
  ),
  command(Push, async (scope, { project, remote = "origin", branch, force, token }) =>
    withRepo(scope, project, "write", async (repo) => {
      const secret = await secretOf(scope, token);
      const input = { remote, branch, force: !!force, token: secret };
      return repo.run("push", input, { mesh: meshOf(scope) });
    }),
  ),
  command(Pull, async (scope, { project, remote = "origin", branch, token }) =>
    withRepo(scope, project, "tree", async (repo) => {
      const secret = await secretOf(scope, token);
      return repo.run("pull", { remote, branch, token: secret }, { mesh: meshOf(scope) });
    }),
  ),
];
