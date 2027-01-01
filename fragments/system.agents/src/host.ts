// The embedding host system.agents gives statewalker-ai's harness (statewalker/statewalker-root#940,
// #942; statewalker-ai's EmbeddingHost), in two halves:
// - in the app runtime (`answers`): what the runtime side put in the registry when a member's turn
//   started, answered there, in the runtime's own Durable Object (`f.answer`, the runtime's
//   `objectCall`): the caller a token names, the member's role, the owner's model and key, the
//   member's files (served as webrun-files-rpc), and the turn's tools, gate, hooks and
//   instructions;
// - in the harness's Durable Objects (`remoteHost`): each method one call back to the app runtime
//   the workspace or the token names, through the Worker's binding of the runtime (`RUNTIME` on
//   workerd and CellB, `RUNTIME_SERVICE` in a fragment's Worker on Cloudflare). A Durable Object
//   may not do I/O on behalf of another (workerd, Cloudflare), and on Cloudflare they need not
//   share an isolate: nothing passes between them but these calls.
// What the registry holds:
// - one harness workspace per member of an app runtime (`workspaceOf`): their sessions are theirs
//   alone, and their files are theirs as their agent may see them. A workspace's files are those of
//   its latest turn, so a conversation held to chosen files (statewalker/statewalker-platform#388)
//   has a workspace of its own: a turn of another one, running at once, never gives it more;
// - callers: short-lived tokens the runtime side mints for a member's turn (`mint`), never the
//   member's own token; each names its runtime, so the harness knows whom to ask;
// - files: the runtime's projects, one first-level folder per mount, each as the member's agent may
//   reach it (the path rules for agents: hidden is missing, read-only refuses writes);
// - members: the member alone, in the role their level gives (admin: owner, and the workspace's
//   admin; write: editor; read: reader);
// - models and secrets: the owner's provider, endpoint and model, and the key from their vault, as
//   the harness's catalog and a deployment secret bound to its model gateway and the endpoint's host.
// A runtime that holds no entry for a workspace (it slept since) answers EAGAIN: the member's next
// message fills it again.
import type {
  EmbeddingHost,
  EmbeddingHostTool,
  HostCaller,
  HostGateAnswer,
  HostSecret,
} from "@statewalker/ai-host-do";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcClient,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import { type AgentShellRun, type AgentTurnHost, DRAFT_MODE, ID } from "./api.js";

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
  /** What each harness session's turn is given, while it runs (`sessionKey`): a member's turns run
   * at once, and `grants` holds the latest one's. */
  turns: Map<string, AgentTurnHost>;
  /** The mode the harness has for each of its workspaces, as far as it was told (`tellMode`). */
  modes: Map<string, { mode: string | undefined; last: Promise<unknown> }>;
  tokens: Map<string, HostCaller>;
  /** The files of each grant, served as webrun-files-rpc. */
  servers: WeakMap<FilesApi, FilesRpcServer>;
  harness?: HarnessFetch;
}

const KEY = Symbol.for("@statewalker/system.agents/registry");

/** This realm's registry. */
export function registry(): Registry {
  const g = globalThis as { [KEY]?: Registry };
  g[KEY] ??= {
    grants: new Map(),
    turns: new Map(),
    modes: new Map(),
    tokens: new Map(),
    servers: new WeakMap(),
  };
  return g[KEY];
}

/** Tells the harness the mode of `workspace` with `tell`, one after the other, so that the last told
 * is the one it has. Until it took another, it counts as `DRAFT_MODE`: no session that keeps no
 * files apart writes then (`filesOf`). */
export async function tellMode(
  workspace: string,
  mode: string,
  tell: () => Promise<unknown>,
): Promise<void> {
  const { modes } = registry();
  const known = modes.get(workspace) ?? { mode: undefined, last: Promise.resolve() };
  modes.set(workspace, known);
  const told = known.last.then(async () => {
    if (mode === DRAFT_MODE) known.mode = mode;
    await tell();
    known.mode = mode;
  });
  known.last = told.catch(() => {});
  await told;
}

/** Where the turn of a harness session is kept (`turns`). */
export const sessionKey = (workspace: string, session: string): string =>
  JSON.stringify([workspace, session]);

/** The harness workspace of `user` in app runtime `runtime`; with `own`, the one of that
 * conversation alone. */
export const workspaceOf = (runtime: string, user: string, own?: string): string =>
  [runtime, user, ...(own === undefined ? [] : [own])].map(encodeURIComponent).join(":");

/** The app runtime a harness workspace belongs to. */
export const runtimeOfWorkspace = (workspace: string): string =>
  decodeURIComponent(workspace.slice(0, workspace.indexOf(":")));

/** The app runtime a minted token names (`mint`), if it is one. */
export const runtimeOfToken = (token: string): string | undefined => {
  const m = /^sw-agents-[0-9a-f-]+:(.+)$/.exec(token);
  return m ? decodeURIComponent(String(m[1])) : undefined;
};

/** How long a minted token names its member. */
const TOKEN_MS = 15 * 60_000;

/** A new token naming `user` in `workspace` for the harness, valid for a while. */
export function mint(user: string, workspace: string): string {
  const { tokens } = registry();
  const now = Date.now();
  for (const [t, c] of tokens) if ((c.expires ?? 0) <= now) tokens.delete(t);
  const runtime = encodeURIComponent(runtimeOfWorkspace(workspace));
  const token = `sw-agents-${crypto.randomUUID()}:${runtime}`;
  tokens.set(token, { user, workspace, expires: now + TOKEN_MS });
  return token;
}

/** An error whose code leads its message: a call back keeps only the message. */
const coded = (code: string, message: string) =>
  Object.assign(new Error(`${code}: ${message}`), { code });

/** Reads a code back from a message (`coded`). */
const recoded = (e: unknown) => {
  const message = String((e as Error)?.message ?? e);
  const code = /^(E[A-Z]+):/.exec(message)?.[1];
  return code ? Object.assign(new Error(message), { code }) : e;
};

function grantOf(workspace: string): MemberGrant {
  const grant = registry().grants.get(workspace);
  if (!grant)
    throw coded("EAGAIN", "the application runtime has not started this agent workspace yet");
  return grant;
}

/** What the turn of a harness session is given: its own while it runs here, else that of the
 * member's latest turn (one that goes on from an approval, a session's own MCP endpoint). */
const turnOf = (workspace: string, session: unknown): AgentTurnHost | undefined => {
  const { turn } = grantOf(workspace);
  return registry().turns.get(sessionKey(workspace, String(session))) ?? turn;
};

/** `files`, to read only. */
function readOnly(files: FilesApi): FilesApi {
  const no = async () => {
    throw coded(
      "EACCES",
      "files are not changed in this conversation now: how the person reviews changes was switched while it ran. Stop, and tell them to send their message again",
    );
  };
  return new Proxy(files, {
    get(target, key) {
      if (WRITES.has(key)) return no;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
const WRITES = new Set<string | symbol>([
  ...["write", "createExclusive", "mkdir", "remove", "move", "copy"],
]);
const locked = new WeakMap<FilesApi, FilesApi>();

/** The files of a workspace, or of one session of it: as its turn has them, and only its own. The
 * harness's mode is the member's, one for all their sessions: while it is `DRAFT_MODE`, where no
 * change is asked about, a session that keeps none apart writes nothing. */
const drafted = new WeakMap<AgentTurnHost, { base: FilesApi; files: Promise<FilesApi> }>();
async function filesOf(workspace: string, session: unknown): Promise<FilesApi> {
  const { files: base, turn: latest } = grantOf(workspace);
  const turn =
    session === undefined
      ? undefined
      : registry().turns.get(sessionKey(workspace, String(session)));
  if (session !== undefined && !turn)
    throw coded("EAGAIN", "the application runtime does not follow this conversation's turn now");
  // (the latest turn's is told to the harness a moment after its grant is here)
  const modes = [latest?.mode, registry().modes.get(workspace)?.mode];
  let files = base;
  if (turn?.files) {
    let known = drafted.get(turn);
    if (known?.base !== base) {
      known = { base, files: turn.files(base) };
      drafted.set(turn, known);
    }
    files = await known.files;
  }
  if (!modes.includes(DRAFT_MODE) || turn?.mode === DRAFT_MODE) return files;
  const kept = locked.get(files) ?? readOnly(files);
  locked.set(files, kept);
  return kept;
}

/** A tool as the harness is told of it (its `run` stays in the runtime). */
type ToolInfo = Omit<EmbeddingHostTool, "execute">;

/** The runtime's half: each call back of the harness's objects, answered from the registry of the
 * runtime's realm (`f.answer`). */
export async function answers(op: string, args: unknown[]): Promise<unknown> {
  const [a, b, c, d] = args;
  const workspace = String(a);
  switch (op) {
    case "identify": {
      const caller = registry().tokens.get(String(a));
      if (!caller || (caller.expires ?? 0) <= Date.now())
        throw coded("EAUTH", "not a token of this application's");
      return caller;
    }
    case "members": {
      const grant = registry().grants.get(workspace);
      if (!grant) return undefined;
      if (b === "") return grant.admin ? { [grant.user]: ["admin"] } : {};
      return { [grant.user]: [grant.role] };
    }
    case "models":
      return grantOf(workspace).models ?? { providers: [], models: [] };
    case "secrets":
      return grantOf(workspace).secrets ?? {};
    case "files": {
      const files = await filesOf(workspace, d);
      const { servers } = registry();
      let server = servers.get(files);
      if (!server) {
        server = newFilesRpcServer({ fs: files });
        servers.set(files, server);
      }
      const method = String(b) as keyof FilesRpc;
      return (server[method] as (...x: unknown[]) => Promise<unknown>)(
        ...(Array.isArray(c) ? c : []),
      );
    }
    case "tools": {
      const tools = (await turnOf(workspace, b)?.tools?.()) ?? [];
      return tools.map(
        (t): ToolInfo => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
          ...(t.parallel ? { executionMode: "parallel" as const } : {}),
        }),
      );
    }
    case "tool": {
      const tools = (await turnOf(workspace, b)?.tools?.()) ?? [];
      const tool = tools.find((t) => t.name === String(c));
      if (!tool) return { output: `${String(c)} is not a tool here`, isError: true };
      // the call's signal stays with the harness (statewalker-platform#490)
      return tool.run((d ?? {}) as Record<string, unknown>, new AbortController().signal);
    }
    // the shell's commands, by name, and one run of one (statewalker/statewalker-root#1190)
    case "commands":
      return ((await turnOf(workspace, b)?.commands?.()) ?? []).map(({ name }) => name);
    case "command": {
      const commands = (await turnOf(workspace, b)?.commands?.()) ?? [];
      const command = commands.find(({ name }) => name === String(c));
      if (!command) return { stderr: `${String(c)}: not a command here\n`, exitCode: 127 };
      return command.run(d as AgentShellRun);
    }
    case "gate":
      return turnOf(workspace, b)?.gate?.(
        c as { tool: string; kind: string; args: Record<string, unknown> },
      );
    case "beforeTools":
      // the turn that calls the tools, whichever of the member's began last
      return turnOf(workspace, b)?.beforeTools?.();
    case "instructions":
      return turnOf(workspace, b)?.instructions?.();
    default:
      throw new Error(`${ID}: no call back "${op}"`);
  }
}

/** The env key of the instance's way to its runtime (`HostEnv`). */
export const ASK = "SYSTEM_AGENTS_ASK";

/** The app runtime `runtime`, as the harness's objects reach it through the Worker's env. */
interface RuntimeStub {
  call(method: string, args: unknown[]): Promise<unknown>;
}
type HostEnv = {
  /** The fragment's instance's own way to its runtime (`ServerContext.ask`), when the harness's
   * fetch runs there (server.ts): the Worker's fetch is not a Durable Object of the harness. */
  [ASK]?: (op: string, args: unknown[]) => Promise<unknown>;
  RUNTIME?: { getByName(name: string): RuntimeStub };
  RUNTIME_SERVICE?: { call(name: string, method: string, args: unknown[]): Promise<unknown> };
};

/** One call back to app runtime `runtime`: its `objectCall`, for this fragment. */
async function callRuntime(env: unknown, runtime: string, op: string, args: unknown[]) {
  const e = (env ?? {}) as HostEnv;
  const call = [ID, op, args];
  try {
    if (e[ASK]) return await e[ASK](op, args);
    if (e.RUNTIME) return await e.RUNTIME.getByName(runtime).call("objectCall", call);
    if (e.RUNTIME_SERVICE) return await e.RUNTIME_SERVICE.call(runtime, "objectCall", call);
  } catch (err) {
    throw recoded(err);
  }
  throw coded("EIO", "the harness cannot reach the application runtime from here");
}

/** The harness's half: each method of the embedding host, a call back to the runtime. */
export const remoteHost: EmbeddingHost = {
  async identify(token, env) {
    const runtime = runtimeOfToken(token);
    if (runtime === undefined) throw coded("EAUTH", "not a token of this application's");
    return (await callRuntime(env, runtime, "identify", [token])) as HostCaller;
  },
  async files(workspace, env, session) {
    const runtime = runtimeOfWorkspace(workspace);
    const rpc = new Proxy({} as FilesRpc, {
      get:
        (_, method) =>
        (...args: unknown[]) =>
          callRuntime(env, runtime, "files", [
            workspace,
            String(method),
            args,
            ...(session === undefined ? [] : [session]),
          ]),
    });
    return newFilesRpcClient({ rpc });
  },
  async members(workspace, project, env) {
    return (await callRuntime(env, runtimeOfWorkspace(workspace), "members", [
      workspace,
      project,
    ])) as Record<string, string[]> | undefined;
  },
  async models(workspace, env) {
    return callRuntime(env, runtimeOfWorkspace(workspace), "models", [workspace]);
  },
  async secrets(workspace, env) {
    return (await callRuntime(env, runtimeOfWorkspace(workspace), "secrets", [
      workspace,
    ])) as Record<string, HostSecret>;
  },
  async tools(session, env) {
    const runtime = runtimeOfWorkspace(session.workspace);
    const tools = (await callRuntime(env, runtime, "tools", [
      session.workspace,
      session.session,
    ])) as ToolInfo[];
    return tools.map((t) => ({
      ...t,
      execute: async (args) =>
        (await callRuntime(env, runtime, "tool", [
          session.workspace,
          session.session,
          t.name,
          args,
        ])) as {
          output: string;
          isError?: boolean;
        },
    }));
  },
  async gate(call, env) {
    return (await callRuntime(env, runtimeOfWorkspace(call.workspace), "gate", [
      call.workspace,
      call.session,
      { tool: call.tool, kind: call.kind, args: call.args },
    ])) as HostGateAnswer | undefined;
  },
  async beforeTools(turn, env) {
    await callRuntime(env, runtimeOfWorkspace(turn.workspace), "beforeTools", [
      turn.workspace,
      turn.session,
    ]);
  },
  async instructions(session, env) {
    return (await callRuntime(env, runtimeOfWorkspace(session.workspace), "instructions", [
      session.workspace,
      session.session,
    ])) as string | undefined;
  },
  async commands(session, env) {
    const runtime = runtimeOfWorkspace(session.workspace);
    const names = (await callRuntime(env, runtime, "commands", [
      session.workspace,
      session.session,
    ])) as string[];
    return names.map((name) => ({
      name,
      run: async ({ args, stdin, cwd }) =>
        (await callRuntime(env, runtime, "command", [
          session.workspace,
          session.session,
          name,
          { args, cwd, ...(stdin === undefined ? {} : { stdin }) },
        ])) as { stdout?: string; stderr?: string; exitCode?: number },
    }));
  },
};
