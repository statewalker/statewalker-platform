// Remotes, push and pull (statewalker/statewalker-root#858), done by the server part (./work.ts):
// smart HTTP, and `httpeers://<peer>/<repo>` through the workspace's `GitMesh` when something
// joined the runtime to a mesh, which this half lends it (./mesh.ts). A `vault:<key>` token is the
// owner's vault's secret: this half gives the server part the secret, for one push or pull.

import {
  type CommandFailure,
  type Ctx,
  command,
  fail,
  isVaultRef,
  Vault,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Workbench } from "@statewalker/system.workbench/api";
import { agentMay } from "@statewalker/system.workbench/undo";
import {
  AddRemote,
  Clone,
  Fetch,
  GetStatus,
  GitMesh,
  ListRemotes,
  Pull,
  Push,
  RemoveRemote,
  Sync,
} from "./api.js";
import { accessOf, projectNamed, projectOf, serial, tellWritten } from "./project.js";
import { perform, Refused, withRepo } from "./repositories.js";
import { CONFIRM, TOKEN } from "./texts.js";

/** Asks about an agent's act on the remote `name`, once it may do it (`AGENT_ASKED`). */
const agentAsks = async (scope: Ctx, project: string, what: "force" | "remote", name: string) => {
  const text = (key: "title" | "message" | "ok") =>
    scope.t(`${what}.${key}`, CONFIRM[`${what}.${key}`], { name });
  await withRepo(scope, project, "write", async () => {});
  await agentMay(scope, async () => ({
    title: await text("title"),
    message: await text("message"),
    yes: await text("ok"),
  }));
};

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

/** The tokens given on a page, by who gave it and the remote's URL: kept in memory, until the
 * runtime sleeps, and never told to anyone. */
const given = new WeakMap<Workspace, Map<string, string>>();

/** Runs `exchange` with the token its command got, or the one its person gave for this remote
 * before; when the remote refuses, asks the person for one, in a command a page ran. */
async function withToken<T>(
  scope: Ctx,
  remote: string,
  token: string | undefined,
  exchange: (token?: string) => Promise<T>,
): Promise<T> {
  const secret = await secretOf(scope, token);
  if (secret) return exchange(secret);
  const { user, agent } = scope.caller
    ? scope.runtime.principal({ caller: scope.caller })
    : { user: undefined, agent: undefined };
  const known = given.get(scope.workspace) ?? new Map<string, string>();
  given.set(scope.workspace, known);
  const key = `${user}\n${remote}`;
  // an agent acts without its person's tokens
  const asks = !!scope.page && agent === undefined && scope.workspace.registry.has(Workbench.id);
  let mine = agent === undefined ? known.get(key) : undefined;
  for (let again = false; ; again = true) {
    try {
      const done = await exchange(mine);
      if (mine) known.set(key, mine);
      return done;
    } catch (e) {
      if (!asks || (e as CommandFailure).code !== "needs-token") throw e;
      known.delete(key);
      const t = scope.t.bind(scope);
      const answer = await scope.get(Workbench).ask({
        ...(user ? { answeredBy: user } : {}),
        title: await t("token.title", TOKEN["token.title"]),
        message: await t("token.message", TOKEN["token.message"], { remote }),
        ...(again && mine ? { problem: await t("token.problem", TOKEN["token.problem"]) } : {}),
        inputs: [
          {
            name: "token",
            label: await t("token.label", TOKEN["token.label"]),
            type: "password",
            required: true,
            help: await t("token.help", TOKEN["token.help"]),
          },
        ],
        choices: [
          { id: "ok", label: await t("token.ok", TOKEN["token.ok"]), variant: "primary" },
          { id: "cancel", label: await t("dialog.cancel", TOKEN["dialog.cancel"]) },
        ],
      });
      if (answer.choice !== "ok") throw e;
      mine = String(answer.values.token ?? "").trim();
    }
  }
}

/** The URLs an exchange with `remote` contacts, for who may read the project: a token is asked and
 * kept for them, and the server part sends it to no other. */
const urlOf = (scope: Ctx, project: string, remote: string, push = false) =>
  withRepo(scope, project, "read", (repo) => repo.run("contacted", { remote, push }));

export const remoteCommands = () => [
  command(ListRemotes, async (scope, { project }) =>
    withRepo(scope, project, "read", (repo) => repo.run("remotes", {})),
  ),
  command(AddRemote, async (scope, { project, name, url }) =>
    withRepo(scope, project, "write", (repo) => repo.run("addRemote", { name, url })),
  ),
  command(RemoveRemote, async (scope, { project, name }) => {
    await agentAsks(scope, project, "remote", name);
    return withRepo(scope, project, "write", (repo) => repo.run("removeRemote", { name }));
  }),
  command(Push, async (scope, { project, remote = "origin", branch, force, token }) => {
    if (force) await agentAsks(scope, project, "force", remote);
    const to = await urlOf(scope, project, remote, true);
    return withToken(scope, to, token, (secret) =>
      withRepo(scope, project, "write", (repo) =>
        repo.run(
          "push",
          { remote, branch, force: !!force, token: secret, to },
          { mesh: meshOf(scope) },
        ),
      ),
    );
  }),
  command(Pull, async (scope, { project, remote = "origin", branch, token }) => {
    const to = await urlOf(scope, project, remote);
    return withToken(scope, to, token, (secret) =>
      withRepo(scope, project, "tree", (repo) =>
        repo.run("pull", { remote, branch, token: secret, to }, { mesh: meshOf(scope) }),
      ),
    );
  }),
  command(Fetch, async (scope, { project, remote = "origin", token }) => {
    const to = await urlOf(scope, project, remote);
    return withToken(scope, to, token, (secret) =>
      withRepo(scope, project, "write", (repo) =>
        repo.run("fetch", { remote, token: secret, to }, { mesh: meshOf(scope) }),
      ),
    );
  }),
  // as VS Code's Sync: a pull, then a push of what the remote has not
  command(Sync, async ({ runtime }, { project, remote: named, token }) => {
    const { branch, upstream } = await runtime.run(GetStatus, { project });
    if (!branch) return fail(Sync, "detached", { project });
    const { remotes } = await runtime.run(ListRemotes, { project });
    const remote =
      named ??
      remotes.find((r) => upstream?.name.startsWith(`${r.name}/`))?.name ??
      remotes.find((r) => r.name === "origin")?.name ??
      remotes[0]?.name ??
      "origin";
    const at = { project, remote, ...(token ? { token } : {}) };
    // another remote than the one it follows has only a push to take
    if (upstream && !upstream.gone && upstream.name.startsWith(`${remote}/`)) {
      const before = (await runtime.run(GetStatus, { project })).head;
      // (it may follow a branch of another name)
      const from = upstream.name.slice(remote.length + 1);
      const { head } = await runtime.run(Pull, { ...at, branch: from });
      const { upstream: now } = await runtime.run(GetStatus, { project });
      if (!now?.gone && !now?.ahead) return { pulled: head !== before, pushed: false };
      await runtime.run(Push, at);
      return { pulled: head !== before, pushed: true };
    }
    await runtime.run(Push, at);
    return { pulled: false, pushed: true };
  }),
  command(Clone, async (scope, { project, url, token }) => {
    const at = projectOf(scope, await projectNamed(scope, project));
    const access = accessOf(scope, at);
    access.assert("", "write");
    access.assertGit("write");
    return withToken(scope, url, token, (secret) =>
      serial(scope.workspace, at.root, async () => {
        const made = await perform(
          at,
          "clone",
          { url, token: secret },
          { mesh: meshOf(scope) },
        ).catch((e: unknown) => {
          if (!(e instanceof Refused)) throw e;
          return fail(Clone, "refused", { project, reason: e.message });
        });
        tellWritten(at);
        return made;
      }),
    );
  }),
];
