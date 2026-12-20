// The runtime side of system.agents (statewalker/statewalker-root#940): the `Agents` adapter the
// assistant sends through. Before each turn it puts the member's grant in the realm's registry
// (host.ts: their projects as their agent may reach them, their role, the owner's model and key)
// and mints a short-lived token naming them; then it talks to the harness through the fragment's
// instance (server.ts): their current session (a new one when they have none or it is gone), the
// message, and the turn followed to its end, its items read as they come.

import { asAgent } from "@statewalker/core.access";
import {
  Access,
  isVaultRef,
  Settings,
  Vault,
  vaultRef,
  type Workspace,
} from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  CompositeFilesApi,
  FilteredFilesApi,
  GuardedFilesApi,
} from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import {
  type AgentEvent,
  type AgentMember,
  type AgentsApi,
  type AgentsStatus,
  ID,
  VAULT_KEY,
} from "./api.js";
import { type HarnessRole, type MemberGrant, mint, registry, workspaceOf } from "./host.js";
import type { HarnessAnswer, HarnessCall, Link } from "./server.js";

/** What the owner's provider kinds speak, and their defaults. */
const PROVIDERS = {
  anthropic: {
    api: "anthropic-messages",
    endpoint: "https://api.anthropic.com",
    model: "claude-opus-5-5",
  },
  openai: { api: "openai-completions", endpoint: "https://api.openai.com/v1", model: "" },
} as const;
export type ProviderKind = keyof typeof PROVIDERS;
type Model = NonNullable<Awaited<ReturnType<typeof ownerModel>>>;
export const isProvider = (p: string): p is ProviderKind => Object.hasOwn(PROVIDERS, p);

/** The harness's secret holding the owner's key. */
const SECRET = "SYSTEM_AGENTS_MODEL_KEY";
/** The agent a member's turns run as, in their token's narrowing. */
const AGENT = ID;
/** The project a session is in when the runtime has none (a chat with no files). */
const SCRATCH = "assistant";
/** How often a running turn is read. */
const POLL_MS = 150;
/** A turn followed longer than this is left running and reported. */
const TURN_MS = 10 * 60_000;

const ROLES: Record<AgentMember["level"], HarnessRole> = {
  admin: "owner",
  write: "editor",
  read: "reader",
};

/** The owner's model: their provider, endpoint and model, from their own settings only. */
export async function ownerModel(workspace: Workspace) {
  const own = async (key: string) => {
    const { user } = await workspace.require(Settings).inspect(`${ID}/${key}`);
    return typeof user === "string" ? user.trim() : "";
  };
  const provider = await own("provider");
  if (!isProvider(provider)) return undefined;
  const kind = PROVIDERS[provider];
  const endpoint = (await own("endpoint")) || kind.endpoint;
  const model = (await own("model")) || kind.model;
  if (!endpoint || !model) return undefined;
  let host: string;
  try {
    host = new URL(endpoint).hostname;
  } catch {
    return undefined;
  }
  return { provider, api: kind.api, endpoint, model, host };
}

/** A project's FilesApi as `caller` may reach it: hidden paths missing, writes where they may
 * not write refused. */
function guarded(workspace: Workspace, files: FilesApi, root: string, caller: string): FilesApi {
  const access = workspace.require(Access);
  const of = access.of({ caller });
  const uriOf = (path: string) => (path === "/" ? root : `${root}${path}`);
  return new GuardedFilesApi(new FilteredFilesApi(files, (path) => of(uriOf(path)) !== "hidden"), [
    {
      operations: ["write", "mkdir", "remove", "move"],
      check: (path) => {
        access.assert(uriOf(path), "write", { caller });
        return true;
      },
    },
  ]);
}

/** The turn statuses that are still going. */
const RUNNING = new Set(["queued", "running"]);

// biome-ignore lint/suspicious/noExplicitAny: the harness's items, as JSON
type Item = any;

/** A harness item as the assistant shows it, if it shows it. */
function eventOf(item: Item, at: number): AgentEvent | undefined {
  if (item.kind === "message" && typeof item.text === "string")
    return { role: item.role === "user" ? "user" : "agent", text: item.text, at };
  if (item.kind === "tool_call")
    return { role: "tool", text: `${item.name} ${JSON.stringify(item.args ?? {})}`, at };
  if (item.kind === "tool_result")
    return {
      role: "tool",
      text: `${item.isError ? "failed" : "answered"}: ${item.output ?? ""}`,
      at,
    };
  if (item.kind === "approval" || item.kind === "question")
    return { role: "agent", text: String(item.request?.reason ?? "waiting for an answer"), at };
  return undefined;
}

const eventsOf = (items: Item[], at: number) =>
  items.map((i) => eventOf(i, at)).filter((e): e is AgentEvent => !!e);

export function agents(workspace: Workspace, f: Link): AgentsApi {
  const call = async (c: HarnessCall): Promise<HarnessAnswer & { status: number }> => {
    const answer = await f.server.harness(c);
    if (answer.status === 0) throw new Error("unavailable: this host does not run agents");
    return answer;
  };
  const ok = async <T>(c: HarnessCall): Promise<T> => {
    const answer = await call(c);
    if (answer.status >= 400) {
      const body = answer.body as { error?: { message?: string } | string } | undefined;
      const error = body?.error;
      throw new Error(
        typeof error === "string"
          ? error
          : (error?.message ?? `the agent answered ${answer.status}`),
      );
    }
    return answer.body as T;
  };

  /** Scratch projects, per member, while the runtime is awake. */
  const scratch = new Map<string, FilesApi>();

  /** Puts the member's grant in the registry: their projects as their agent may reach them and
   * their role, with the owner's model and key when given (a turn's). Their workspace's token and
   * first project. */
  async function grant(member: AgentMember, model?: Model) {
    let key = "";
    if (model) {
      const vault = workspace.require(Vault);
      if ((await vault.keys()).includes(VAULT_KEY)) {
        const filled = await vault.fill(vaultRef(VAULT_KEY));
        if (typeof filled === "string" && !isVaultRef(filled)) key = filled;
      }
      if (!key) throw new Error("The owner has not set the model provider's key");
    }
    const agent = asAgent(member.caller, AGENT);
    const files = new CompositeFilesApi(new MemFilesApi());
    const projects: string[] = [];
    for (const m of workspace.mounts()) {
      let raw: FilesApi;
      try {
        raw = m.require(ProjectFiles).files;
      } catch {
        continue;
      }
      files.mount(`/${m.name}`, guarded(workspace, raw, m.root, agent));
      projects.push(m.name);
    }
    if (!projects.length) {
      const own = scratch.get(member.user) ?? new MemFilesApi();
      scratch.set(member.user, own);
      files.mount(`/${SCRATCH}`, own);
      projects.push(SCRATCH);
    }
    const ws = workspaceOf(await f.server.runtime(), member.user);
    const entry: MemberGrant = {
      user: member.user,
      role: ROLES[member.level],
      admin: member.level === "admin",
      files,
      ...(model
        ? {
            models: {
              providers: [{ id: "owner", api: model.api, baseUrl: model.endpoint, secret: SECRET }],
              models: [{ id: `owner/${model.model}`, alias: "default" }],
              default: `owner/${model.model}`,
            },
            secrets: { [SECRET]: { value: key, plugins: ["model-gateway"], hosts: [model.host] } },
          }
        : {}),
    };
    registry().grants.set(ws, entry);
    return { token: mint(member.user, ws), project: projects[0] as string };
  }

  async function startSession(user: string, token: string, project: string) {
    const session = await ok<{ id: string }>({
      method: "POST",
      path: "/v1/sessions",
      token,
      body: { project },
    });
    await f.server.setSession(user, session.id);
    return session.id;
  }

  return {
    async status(): Promise<AgentsStatus> {
      const available = await f.server.available();
      const configured = !!(await ownerModel(workspace));
      return {
        available,
        configured,
        ...(!available
          ? { reason: "unavailable: this host does not run agents" }
          : !configured
            ? { reason: "The owner has not chosen a model provider" }
            : {}),
      };
    },

    async send(member, text, progress) {
      if (!member.user) throw new Error("An agent session is a member's: no caller");
      if (!(await f.server.available()))
        throw new Error("unavailable: this host does not run agents");
      const model = await ownerModel(workspace);
      if (!model) throw new Error("The owner has not chosen a model provider");
      const { token, project } = await grant(member, model);
      const at = Date.now();
      const mine: AgentEvent = { role: "user", text, at };
      progress?.([mine]);
      let session = await f.server.session(member.user);
      const post = (id: string) =>
        call({
          method: "POST",
          path: `/v1/sessions/${encodeURIComponent(id)}/messages`,
          token,
          body: { content: text },
        });
      let accepted = session ? await post(session) : undefined;
      if (!session || (accepted && accepted.status === 404)) {
        session = await startSession(member.user, token, project);
        accepted = await post(session);
      }
      if (!accepted || accepted.status >= 400)
        throw new Error(
          String(
            (accepted?.body as { error?: { message?: string } })?.error?.message ??
              `the agent answered ${accepted?.status}`,
          ),
        );
      const turnId = String((accepted.body as { turn_id: string }).turn_id);
      const deadline = Date.now() + TURN_MS;
      let shown = 0;
      for (;;) {
        // biome-ignore lint/suspicious/noExplicitAny: the harness's turn, as JSON
        const turn = await ok<any>({
          method: "GET",
          path: `/v1/turns/${encodeURIComponent(turnId)}`,
          token,
        });
        const events = eventsOf(
          (turn.items ?? []).filter((i: Item) => !(i.kind === "message" && i.role === "user")),
          at,
        );
        if (events.length > shown) {
          shown = events.length;
          progress?.([mine, ...events]);
        }
        if (!RUNNING.has(turn.status)) {
          if (turn.status === "failed")
            throw new Error(String(turn.error ?? "the agent's turn failed"));
          return [mine, ...events];
        }
        if (Date.now() > deadline) return [mine, ...events];
        await new Promise((r) => setTimeout(r, POLL_MS));
      }
    },

    async history(member) {
      const session = await f.server.session(member.user);
      if (!session || !(await f.server.available())) return [];
      const { token } = await grant(member);
      const page = await ok<{ items: Item[] }>({
        method: "GET",
        path: `/v1/sessions/${encodeURIComponent(session)}/items`,
        token,
      });
      return eventsOf(page.items ?? [], 0);
    },

    async clear(user) {
      await f.server.setSession(user, undefined);
    },
  };
}
