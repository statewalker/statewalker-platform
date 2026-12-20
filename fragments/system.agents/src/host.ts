// The embedding host system.agents gives statewalker-ai's harness (statewalker/statewalker-root#940;
// statewalker-ai's EmbeddingHost): what the harness's Durable Objects ask of the application, read
// from what the runtime side put in this realm's registry when a member's turn started.
// - One harness workspace per member of an app runtime (`workspaceOf`): their sessions are theirs
//   alone, and their files are theirs as their agent may see them.
// - Callers: short-lived tokens the runtime side mints for a member's turn (`mint`), never the
//   member's own token.
// - Files: the runtime's projects, one first-level folder per mount, each as the member's agent may
//   reach it (the path rules for agents: hidden is missing, read-only refuses writes).
// - Members: the member alone, in the role their level gives (admin: owner, and the workspace's
//   admin; write: editor; read: reader).
// - Models and secrets: the owner's provider, endpoint and model, and the key from their vault, as
//   the harness's catalog and a deployment secret bound to its model gateway and the endpoint's host.
// The registry is held on the realm's global object, so the runtime side (the app runtime's
// Durable Object) and the harness's Durable Objects find the same one: CellB on Node runs them in
// one realm. A realm that holds no entry for a workspace (the runtime slept since) answers EAGAIN:
// the member's next message fills it again.
import type { EmbeddingHost, HostCaller, HostSecret } from "@statewalker/ai-host-do";
import type { FilesApi } from "@statewalker/webrun-files";
import type { AgentTurnHost } from "./api.js";

/** The roles of the harness, by the platform's levels. */
export type HarnessRole = "owner" | "editor" | "reader";

/** What a member's harness workspace is given while their turns run. */
export interface MemberGrant {
  user: string;
  role: HarnessRole;
  /** Workspace-level admin (the runtime's owner and admins). */
  admin: boolean;
  /** Their projects, as their agent may see them: one first-level folder per project. */
  files: FilesApi;
  /** The harness's model configuration (`{providers, models, default}`), for a turn. */
  models?: unknown;
  /** The owner's key, for a turn. */
  secrets?: Record<string, HostSecret>;
  /** The runtime's tools, rules, hooks and instructions, for a turn (statewalker/statewalker-root#941). */
  turn?: AgentTurnHost;
}

/** The harness's fetch, as the Worker module registers it (objects.ts). */
export type HarnessFetch = (request: Request, env: Record<string, unknown>) => Promise<Response>;

interface Registry {
  grants: Map<string, MemberGrant>;
  tokens: Map<string, HostCaller>;
  harness?: HarnessFetch;
}

const KEY = Symbol.for("@statewalker/system.agents/registry");

/** This realm's registry. */
export function registry(): Registry {
  const g = globalThis as { [KEY]?: Registry };
  g[KEY] ??= { grants: new Map(), tokens: new Map() };
  return g[KEY];
}

/** The harness workspace of `user` in app runtime `runtime`. */
export const workspaceOf = (runtime: string, user: string): string =>
  `${encodeURIComponent(runtime)}:${encodeURIComponent(user)}`;

/** How long a minted token names its member. */
const TOKEN_MS = 15 * 60_000;

/** A new token naming `user` in `workspace` for the harness, valid for a while. */
export function mint(user: string, workspace: string): string {
  const { tokens } = registry();
  const now = Date.now();
  for (const [t, c] of tokens) if ((c.expires ?? 0) <= now) tokens.delete(t);
  const token = `sw-agents-${crypto.randomUUID()}`;
  tokens.set(token, { user, workspace, expires: now + TOKEN_MS });
  return token;
}

const coded = (code: string, message: string) =>
  Object.assign(new Error(`${code}: ${message}`), { code });

function grantOf(workspace: string): MemberGrant {
  const grant = registry().grants.get(workspace);
  if (!grant)
    throw coded("EAGAIN", "the application runtime has not started this agent workspace yet");
  return grant;
}

/** The embedding host over this realm's registry. */
export const host: EmbeddingHost = {
  async identify(token) {
    const caller = registry().tokens.get(token);
    if (!caller || (caller.expires ?? 0) <= Date.now())
      throw coded("EAUTH", "not a token of this application's");
    return caller;
  },
  async files(workspace) {
    return grantOf(workspace).files;
  },
  async members(workspace, project) {
    const grant = registry().grants.get(workspace);
    if (!grant) return undefined;
    if (project === "") return grant.admin ? { [grant.user]: ["admin"] } : {};
    return { [grant.user]: [grant.role] };
  },
  async models(workspace) {
    return grantOf(workspace).models ?? { providers: [], models: [] };
  },
  async secrets(workspace) {
    return grantOf(workspace).secrets ?? {};
  },
  async tools(session) {
    const tools = (await grantOf(session.workspace).turn?.tools?.()) ?? [];
    return tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      ...(t.parallel ? { executionMode: "parallel" as const } : {}),
      execute: (args, call) => t.run(args, call.signal),
    }));
  },
  async gate(call) {
    return grantOf(call.workspace).turn?.gate?.({
      tool: call.tool,
      kind: call.kind,
      args: call.args,
    });
  },
  async beforeTools(turn) {
    await grantOf(turn.workspace).turn?.beforeTools?.();
  },
  async instructions(session) {
    return grantOf(session.workspace).turn?.instructions?.();
  },
};
