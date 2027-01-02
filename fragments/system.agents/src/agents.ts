// The runtime side of system.agents (statewalker/statewalker-root#940): the `Agents` adapter the
// assistant sends through. Before each turn it puts the member's grant in the realm's registry
// (host.ts: their projects as their agent may reach them, their role, the owner's model and key)
// and mints a short-lived token naming them; then it talks to the harness through the fragment's
// instance (server.ts): their current session (a new one when they have none or it is gone), the
// message, and the turn followed to its end, its items read as they come.

import {
  Access,
  declare,
  isVaultRef,
  Settings,
  Vault,
  vaultRef,
  type Workspace,
} from "@statewalker/core.sdk";
import { agentOf, type HeldAgent } from "@statewalker/core.sdk/access";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import {
  type AgentApproval,
  type AgentEvent,
  type AgentMember,
  type AgentsApi,
  type AgentsStatus,
  type AgentTurnHost,
  ID,
  VAULT_KEY,
} from "./api.js";
import {
  type HarnessRole,
  type MemberGrant,
  mint,
  registry,
  sessionKey,
  tellMode,
  workspaceOf,
} from "./host.js";
import type { HarnessAnswer, HarnessApi, HarnessCall } from "./server.js";
import { HELD, SECRET } from "./vars.js";
import { cancelTurn, RUNNING, useOf, watchTurn } from "./watch.js";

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

/** The agent a member's turns run as, in their token's narrowing. */
const AGENT = ID;
/** The project a session is in when the runtime has none (a chat with no files). */
const SCRATCH = "assistant";
/** How often a running turn is read. */
const POLL_MS = 150;
/** A turn followed longer than this is left running and reported. */
const TURN_MS = 10 * 60_000;
/** How often a turn left running is read, to count it (ms). */
const WATCH_MS = 5_000;

const ROLES: Record<AgentMember["level"], HarnessRole> = {
  admin: "owner",
  write: "editor",
  read: "reader",
};

/** The owner's model: their provider, endpoint and model, from their own settings only; `fast` is the
 * one for small requests, the same model where they chose none. */
export async function ownerModel(workspace: Workspace) {
  const own = async (key: string) => {
    const { user } = await workspace.require(Settings).inspect(declare(ID).key(key));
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
  const fast = (await own("fast-model")) || model;
  return { provider, api: kind.api, endpoint, model, fast, host };
}

/** Why nothing answers, as whoever asks is told: in the owner's own words of the settings. */
export const NO_MODEL =
  "No model provider is chosen yet: the owner does it in Settings, Agents' model";
export const NO_KEY =
  "The key of the model is missing: the owner sets it in Settings, Agents' model";

/** What the owner has still to give before anything answers. */
export const lacks = async (workspace: Workspace): Promise<"model" | "key" | undefined> =>
  !(await ownerModel(workspace)) ? "model" : (await hasOwnerKey(workspace)) ? undefined : "key";

/** The error whose reason the member who sends is told. */
export const unavailable = (why: string) => Object.assign(new Error(why), { code: "unavailable" });

/** The most tokens the owner lets their model read and write in a month, from their own settings only;
 * undefined for no limit. A text that says no number is refused, not taken for none. */
export async function monthlyLimit(workspace: Workspace): Promise<number | undefined> {
  const { user } = await workspace.require(Settings).inspect(declare(ID).key("monthly-tokens"));
  const text = typeof user === "string" ? user.trim() : "";
  if (!text) return undefined;
  const [, digits = "", unit = ""] = /^(\d[\d\s_]*(?:\.\d+)?)\s*([kKM]?)$/.exec(text) ?? [];
  const limit = Math.floor(
    Number(digits.replace(/[\s_]/g, "") || Number.NaN) * (unit === "M" ? 1e6 : unit ? 1e3 : 1),
  );
  if (!Number.isSafeInteger(limit))
    throw unavailable(
      `The monthly limit "${text}" is no number of tokens: write it as 2000000, 500k or 2M`,
    );
  return limit || undefined;
}

/** Whether the owner's vault holds the provider's key (its value is not read). */
export async function hasOwnerKey(workspace: Workspace): Promise<boolean> {
  return (await workspace.require(Vault).keys()).includes(VAULT_KEY);
}

/** The provider's key from the owner's vault, when it is there. Fails `unavailable`, with why, when
 * no page of the owner's opens the vault: a member who sends is told. */
export async function ownerKey(workspace: Workspace): Promise<string | undefined> {
  if (!(await hasOwnerKey(workspace))) return undefined;
  const filled = await workspace
    .require(Vault)
    .fill(vaultRef(VAULT_KEY))
    .catch((e: unknown) => {
      throw unavailable(String((e as Error)?.message ?? e));
    });
  return typeof filled === "string" && filled && !isVaultRef(filled) ? filled : undefined;
}

/** The turn statuses that are still going. */

// biome-ignore lint/suspicious/noExplicitAny: the harness's items, as JSON
type Item = any;

const idOf = (item: Item) => ({
  ...(item.callId ? { id: String(item.callId) } : {}),
  ...(item.approval ? { approval: String(item.approval) } : {}),
});

/** The approval a call's result says it waits on. */
const waitsOn = (item: Item): string | undefined =>
  item.kind === "tool_result" && item.isError
    ? /^waiting on the user's approval (\S+):/.exec(String(item.output ?? ""))?.[1]
    : undefined;

/** A harness item as the assistant shows it, if it shows it. */
function eventOf(item: Item, at: number): AgentEvent | undefined {
  if (item.kind === "message" && typeof item.text === "string")
    return item.role === "user"
      ? { role: "user", text: item.text.split(SAID_END).at(-1) ?? "", at }
      : { role: "agent", text: item.text, at };
  if (item.kind === "tool_call")
    return {
      role: "tool",
      text: `${item.name} ${JSON.stringify(item.args ?? {})}`,
      at,
      tool: { ...idOf(item), name: String(item.name) },
    };
  // a call left waiting on an approval: the approval's own item says so
  if (item.kind === "tool_result" && item.isError && /^waiting on /.test(String(item.output ?? "")))
    return undefined;
  if (item.kind === "tool_result")
    return {
      role: "tool",
      text: `${item.isError ? "failed" : "answered"}: ${item.output ?? ""}`,
      at,
      tool: { ...idOf(item), ok: !item.isError },
    };
  if (item.kind === "approval" || item.kind === "question")
    return { role: "agent", text: String(item.request?.reason ?? "waiting for an answer"), at };
  return undefined;
}

/** The items' events, each call that waits on an approval with it: the answer it gets once the user
 * allows it names the approval alone. */
function eventsOf(items: Item[], at: number): AgentEvent[] {
  const waiting = new Map(
    items.flatMap((i) => {
      const approval = waitsOn(i);
      return approval && i.callId ? [[i.callId, approval] as const] : [];
    }),
  );
  return items
    .map((i) => {
      const approval = i.kind === "tool_call" && waiting.get(i.callId);
      return eventOf(approval ? { ...i, approval } : i, at);
    })
    .filter((e): e is AgentEvent => !!e);
}

/** A member's turn as it is followed: their token, the owner's model it runs on and the monthly
 * limit it stops at. */
interface Followed {
  token: string;
  /** Their harness workspace, for another token when the turn outlives this one. */
  ws: string;
  model: string;
  /** The conversation whose harness workspace it runs in, when it has its own. */
  own?: string;
  limit?: number;
  /** Ends with the turn, when it goes on after nobody waits for it any more. */
  goesOn?: Promise<void>;
}

/** What a runtime's agents keep while it is awake, whichever caller its adapter is made for. */
interface AgentsState {
  /** Scratch projects, per harness workspace. */
  scratch: Map<string, FilesApi>;
  /** The turn each member's agent runs now, in each of their sessions (`turnKey`). */
  turns: Map<string, string>;
  /** A message being posted: its turn id once the harness accepts it, so that a stop asked while
   * the post is on its way (the model may already run) still finds the turn. */
  posting: Map<string, Promise<string | undefined>>;
}
/** Where a member's turn is kept: as its thread's, or as their own session's with none. */
const turnKey = (user: string, thread?: string) => JSON.stringify(thread ? [user, thread] : [user]);
/** Where a conversation held to chosen files is kept (`Held`): apart from the session it had when it
 * was held to none. */
const heldThread = (thread = "") => `${HELD}${thread}`;
/** A conversation once held to chosen files. In a harness workspace, what one session read or was
 * told to remember is found by the others: so it has one of its own (`own`), and another one each
 * time it is held to less. */
interface Held {
  own: string;
  session: string;
  /** What its agent was held to at its last turn; no turn before in `own` reached more. */
  within: HeldAgent["within"];
}
/** What was said before a conversation moved to a workspace of its own, for its first message there:
 * the newest of it. */
const MOST_SAID = 20_000;
/** Where that ends, and the member's own words begin: they are shown these alone. */
const SAID_END = "\n\nEnd of what was said before.)\n\n";
export function saidBefore(events: readonly AgentEvent[]): string {
  const said = events
    .filter(({ role, text }) => role !== "tool" && text.trim())
    .map(({ role, text }) => `${role === "user" ? "User" : "You"}: ${text}`)
    .join("\n\n")
    .slice(-MOST_SAID);
  return said ? `(What was said in this conversation before:\n\n${said}${SAID_END}` : "";
}
/** Whether an agent held to `now` reaches every file it reached when it was held to `before`, as far
 * as the two say it themselves: it may then keep what it remembers. */
export function reachesAsMuch(before: HeldAgent["within"], now: HeldAgent["within"]): boolean {
  if (!now.length || JSON.stringify(before) === JSON.stringify(now)) return true;
  const [was, is] = [before[0], now[0]];
  if (before.length !== 1 || now.length !== 1 || !was || !is) return false;
  const out = (file: string) => file.startsWith("!");
  return (
    was.every((file) => out(file) || is.includes(file)) &&
    is.every((file) => !out(file) || was.includes(file))
  );
}
/** Forgets `value` under `key`, unless a later turn took its place. */
const forget = <T>(kept: Map<string, T>, key: string, value: T) => {
  if (kept.get(key) === value) kept.delete(key);
};
const states = new WeakMap<Workspace, AgentsState>();
const stateOf = (workspace: Workspace): AgentsState => {
  let state = states.get(workspace);
  if (!state) {
    state = { scratch: new Map(), turns: new Map(), posting: new Map() };
    states.set(workspace, state);
  }
  return state;
};

/** The `Agents` adapter of `workspace`, reaching the fragment's instance through `server`. Its
 * turns and scratch projects are the workspace's, kept while it is awake: every adapter made for
 * it (one per caller) shares them. */
export function agents(workspace: Workspace, server: HarnessApi): AgentsApi {
  const { scratch, turns, posting } = stateOf(workspace);
  const call = async (c: HarnessCall): Promise<HarnessAnswer & { status: number }> => {
    const answer = await server.harness(c);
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

  /** The conversation of `thread` in the harness: once held to chosen files it has a workspace of its
   * own (`own`), where it stays also when it is held to none again. For a turn held to `within`, and
   * to less than the last one, that is a new one, without a session yet. One whose agent only `reads`
   * has its own too: what another conversation's turn may do meanwhile is not its. */
  async function placeOf(
    user: string,
    thread?: string,
    within?: HeldAgent["within"],
    reads?: boolean,
  ): Promise<{ own?: string; session?: string; moves?: string }> {
    const kept = await server.session(user, heldThread(thread));
    const held = kept ? (JSON.parse(kept) as Held) : undefined;
    if (held && (!within || reachesAsMuch(held.within, within)))
      return { own: held.own, session: held.session };
    if (within?.length) return { own: `${heldThread(thread)}:${crypto.randomUUID()}` };
    const session = await server.session(user, thread);
    if (reads)
      return {
        own: `${heldThread(thread)}:${crypto.randomUUID()}`,
        ...(session ? { moves: session } : {}),
      };
    return { ...(session ? { session } : {}) };
  }

  /** What a session of the harness holds. */
  async function heldBy(token: string, session: string): Promise<AgentEvent[]> {
    const page = await ok<{ items: Item[] }>({
      method: "GET",
      path: `/v1/sessions/${encodeURIComponent(session)}/items`,
      token,
    });
    return eventsOf(page.items ?? [], 0);
  }

  /** Puts the member's grant in the registry: their projects as their agent may reach them and
   * their role, with the owner's model and key when given (a turn's). Their workspace's token and
   * first project. */
  async function grant(member: AgentMember, own?: string, model?: Model, turn?: AgentTurnHost) {
    let key = "";
    if (model) {
      key = (await ownerKey(workspace)) ?? "";
      if (!key) throw unavailable(NO_KEY);
    }
    const agent = asAgent(member.caller, AGENT);
    const ws = workspaceOf(await server.runtime(), member.user, own);
    // without a model (a read of the history), a turn running now keeps its model and key
    const running = model ? undefined : registry().grants.get(ws);
    const files = new CompositeFilesApi(new MemFilesApi());
    const projects: string[] = [];
    // an agent held to chosen files is not told of the projects that hold none of them
    const access = agentOf(member.agent ?? "").within.length
      ? workspace.require(Access).of({ caller: agent })
      : undefined;
    for (const m of workspace.mounts()) {
      if (access?.(m.root) === "hidden") continue;
      let reached: FilesApi;
      try {
        // path rules for agents hold, folder copies, moves and removes too (system.files)
        reached = m.require(ProjectFiles).as(agent);
      } catch {
        continue;
      }
      files.mount(`/${m.name}`, reached);
      projects.push(m.name);
    }
    if (!projects.length) {
      const kept = scratch.get(ws) ?? new MemFilesApi();
      scratch.set(ws, kept);
      files.mount(`/${SCRATCH}`, kept);
      projects.push(SCRATCH);
    }
    const entry: MemberGrant = {
      user: member.user,
      role: ROLES[member.level],
      admin: member.level === "admin",
      // a read tells nothing of what the conversation is held to: its turn's files stay, and there
      // are none where the runtime slept since
      files: own === undefined || model ? files : (running?.files ?? new MemFilesApi()),
      ...(model
        ? {
            models: {
              providers: [{ id: "owner", api: model.api, baseUrl: model.endpoint, secret: SECRET }],
              models: [{ id: `owner/${model.model}`, alias: "default" }],
              default: `owner/${model.model}`,
            },
            secrets: { [SECRET]: { value: key, plugins: ["model-gateway"], hosts: [model.host] } },
          }
        : {
            ...(running?.models ? { models: running.models } : {}),
            ...(running?.secrets ? { secrets: running.secrets } : {}),
          }),
      // a read without a turn's host keeps the running turn's
      ...(turn ? { turn } : running?.turn ? { turn: running.turn } : {}),
    };
    registry().grants.set(ws, entry);
    return { token: mint(member.user, ws), project: projects[0] as string, ws };
  }

  /** A token to read what the member's own workspace holds. Their grant there stays as it is: a turn of
   * another conversation, which may write, may run with it now. */
  async function toRead(member: AgentMember): Promise<string> {
    const ws = workspaceOf(await server.runtime(), member.user);
    return registry().grants.has(ws) ? mint(member.user, ws) : (await grant(member)).token;
  }

  async function startSession(token: string, project: string) {
    const session = await ok<{ id: string }>({
      method: "POST",
      path: "/v1/sessions",
      token,
      body: { project },
    });
    return session.id;
  }

  /** The member's grant for a turn: the harness runs, the owner's model and key, the mode. */
  async function ready(member: AgentMember, host?: AgentTurnHost, own?: string) {
    if (!member.user) throw new Error("An agent session is a member's: no caller");
    if (!(await server.available())) throw new Error("unavailable: this host does not run agents");
    const model = await ownerModel(workspace);
    if (!model) throw unavailable(NO_MODEL);
    const limit = await monthlyLimit(workspace);
    const granted = await grant(member, own, model, host);
    await settle(member.user, granted.token, own);
    const why = await server.refusal(limit);
    if (why) throw unavailable(why);
    const mode = host?.mode;
    if (mode)
      await tellMode(granted.ws, mode, () =>
        ok({ method: "PUT", path: "/v1/me/mode", token: granted.token, body: { mode } }),
      );
    return {
      ...granted,
      model: model.model,
      ...(own === undefined ? {} : { own }),
      ...(limit ? { limit } : {}),
    };
  }

  /** Counts what the member's turns used that nobody follows any more: the runtime slept, or gave
   * one up as too long. */
  async function settle(user: string, token: string, own?: string): Promise<void> {
    const followed = new Set(turns.values());
    for (const id of await server.begun(user, own)) {
      if (followed.has(id)) continue;
      const path = `/v1/turns/${encodeURIComponent(id)}`;
      const { status, body } = await call({ method: "GET", path, token });
      // a turn that is gone has nothing more to count
      if (status < 400) await server.count(id, useOf(body), !RUNNING.has((body as Item).status));
      else if (status === 404) await server.count(id, useOf({}), true);
    }
  }

  /** The approvals the member's turns wait on. */
  async function pendingOf(token: string): Promise<(AgentApproval & { session: string })[]> {
    const { approvals } = await ok<{ approvals: Item[] }>({
      method: "GET",
      path: "/v1/approvals",
      token,
    });
    return (approvals ?? [])
      .filter((a: Item) => a.status === "pending")
      .map((a: Item) => ({
        id: String(a.id),
        reason: String(a.reason ?? ""),
        // whose turn waits: a sub-agent's is its root session's
        session: String(a.root ?? a.session ?? ""),
        ...(a.action?.method
          ? {
              action: {
                method: String(a.action.method),
                ...(a.action.path ? { path: String(a.action.path) } : {}),
              },
            }
          : {}),
      }));
  }

  /** Answers one approval and follows the turn it continues (`thread` null: of a session not known
   * here, whose turn a stop asks the harness for). */
  async function answerOne(
    member: AgentMember,
    by: Followed,
    approval: string,
    allow: boolean,
    at: number,
    before: AgentEvent[],
    progress?: (events: AgentEvent[]) => void,
    host?: AgentTurnHost,
    thread?: string | null,
  ): Promise<AgentEvent[]> {
    const answered = await ok<{ accepted?: { turn_id?: string } }>({
      method: "POST",
      path: `/v1/approvals/${encodeURIComponent(approval)}`,
      token: by.token,
      body: { decision: allow ? "allow" : "deny", scope: "once" },
    });
    const next = answered.accepted?.turn_id;
    if (!next) return [];
    return follow(member, by, String(next), at, before, progress, host, thread);
  }

  /** Follows a turn to its end, its events (no user message); a turn that waits on approvals asks
   * `host.approve` for each and follows the turn the answer continues. What it uses is counted as it
   * goes; at the owner's monthly limit it is stopped, and its last event says so. */
  async function follow(
    member: AgentMember,
    by: Followed,
    turnId: string,
    at: number,
    before: AgentEvent[],
    progress?: (events: AgentEvent[]) => void,
    host?: AgentTurnHost,
    thread?: string | null,
  ): Promise<AgentEvent[]> {
    const key = turnKey(member.user, thread ?? undefined);
    if (thread !== null) turns.set(key, turnId);
    const { token, model, own, limit } = by;
    await server.begin(turnId, {
      user: member.user,
      for: ID,
      model,
      ...(own === undefined ? {} : { own }),
    });
    const deadline = Date.now() + TURN_MS;
    let counted = 0;
    let over: string | undefined;
    let shown = 0;
    let events: AgentEvent[] = [];
    let turn: Item;
    for (;;) {
      turn = await ok<Item>({
        method: "GET",
        path: `/v1/turns/${encodeURIComponent(turnId)}`,
        token,
      }).catch((e) => {
        forget(turns, key, turnId);
        throw e;
      });
      events = eventsOf(
        (turn.items ?? []).filter((i: Item) => !(i.kind === "message" && i.role === "user")),
        at,
      );
      if (events.length > shown) {
        shown = events.length;
        progress?.([...before, ...events]);
      }
      const use = useOf(turn);
      const ended = !RUNNING.has(turn.status);
      if (ended || use.requests > counted) {
        counted = use.requests;
        const why = await server.count(turnId, use, ended, limit);
        if (why && !ended && !over) {
          over = why;
          await cancelTurn(server, token, turnId);
        }
      }
      if (ended) break;
      if (Date.now() > deadline) {
        // it goes on, counted; what stops the count (this runtime slept, an error) is made up for
        // at the member's next message (`settle`)
        by.goesOn = watchTurn(
          server,
          { mint: () => mint(member.user, by.ws), limit },
          turnId,
          WATCH_MS,
        )
          .then(
            () => {},
            (e) => console.error(`${ID}: a long turn is not counted now:`, e),
          )
          .finally(() => forget(turns, key, turnId));
        return events;
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    forget(turns, key, turnId);
    if (over) {
      events = [...events, { role: "agent", text: over, at }];
      progress?.([...before, ...events]);
      return events;
    }
    if (turn.status === "failed") throw new Error(String(turn.error ?? "the agent's turn failed"));
    const waiting: string[] =
      turn.status === "waiting" ? (turn.stop_reason?.approval_ids ?? []) : [];
    if (!waiting.length || !host?.approve) return events;
    const pending = await pendingOf(token);
    for (const id of waiting) {
      const approval = pending.find((a) => a.id === id) ?? { id: String(id), reason: "" };
      const allow = await host.approve(approval);
      if (allow === undefined) return events;
      const more = await answerOne(
        member,
        by,
        approval.id,
        allow,
        at,
        [...before, ...events],
        progress,
        host,
        thread,
      );
      return [...events, ...more];
    }
    return events;
  }

  return {
    async status(): Promise<AgentsStatus> {
      const available = await server.available();
      const needs = await lacks(workspace);
      const configured = !needs;
      return {
        available,
        configured,
        ...(needs ? { needs } : {}),
        ...(!available
          ? { reason: "unavailable: this host does not run agents" }
          : needs
            ? { reason: needs === "model" ? NO_MODEL : NO_KEY }
            : {}),
      };
    },

    async send(member, text, progress, host, thread) {
      const { within, reads } = agentOf(member.agent ?? "");
      const place = await placeOf(member.user, thread, within, reads);
      const before = place.moves
        ? saidBefore(await heldBy(await toRead(member), place.moves).catch(() => []))
        : "";
      const by: Followed & { project: string } = await ready(member, host, place.own);
      const { token, project, ws } = by;
      const at = Date.now();
      let mine: AgentEvent = { role: "user", text, at };
      progress?.([mine]);
      let { session } = place;
      // the session this turn is in, by which the harness asks for its instructions
      const own = registry().turns;
      let inSession = "";
      const given: AgentTurnHost = host ?? {};
      const post = async (id: string) => {
        if (place.own) {
          const held: Held = { own: place.own, session: id, within };
          await server.setSession(member.user, JSON.stringify(held), heldThread(thread));
        } else await server.setSession(member.user, id, thread);
        inSession = sessionKey(ws, id);
        own.set(inSession, given);
        return call({
          method: "POST",
          path: `/v1/sessions/${encodeURIComponent(id)}/messages`,
          token,
          body: { content: `${before}${text}` },
        });
      };
      let posted!: (turnId: string | undefined) => void;
      const accepting = new Promise<string | undefined>((r) => (posted = r));
      const key = turnKey(member.user, thread);
      posting.set(key, accepting);
      try {
        let accepted: Awaited<ReturnType<typeof post>> | undefined;
        try {
          accepted = session ? await post(session) : undefined;
          if (!session || (accepted && accepted.status === 404)) {
            session = await startSession(token, project);
            if (!before) mine = { ...mine, anew: true };
            accepted = await post(session);
          }
        } finally {
          const id = (accepted?.body as { turn_id?: string } | undefined)?.turn_id;
          posted(accepted && accepted.status < 400 && id ? String(id) : undefined);
          forget(posting, key, accepting);
        }
        if (!accepted || accepted.status >= 400)
          throw new Error(
            String(
              (accepted?.body as { error?: { message?: string } })?.error?.message ??
                `the agent answered ${accepted?.status}`,
            ),
          );
        const turnId = String((accepted.body as { turn_id: string }).turn_id);
        return [mine, ...(await follow(member, by, turnId, at, [mine], progress, host, thread))];
      } finally {
        // one that goes on keeps its tools, its policy and its files until it ends
        const over = () => forget(own, inSession, given);
        if (by.goesOn) void by.goesOn.then(over);
        else over();
      }
    },

    async approvals(member) {
      if (!(await server.available())) return [];
      const { token } = await grant(member);
      return Promise.all(
        (await pendingOf(token)).map(async ({ session, ...approval }) => {
          const thread = session ? await server.threadOf(member.user, session) : undefined;
          return { ...approval, ...(thread === undefined ? {} : { thread }) };
        }),
      );
    },

    async answer(member, approval, allow, progress, host) {
      const by: Followed = await ready(member, host);
      const at = Date.now();
      // its session's calls reach this turn, whichever other turn of the member's starts meanwhile
      const session = (await pendingOf(by.token)).find(({ id }) => id === approval)?.session;
      const own = registry().turns;
      const key = sessionKey(by.ws, session ?? "");
      const given: AgentTurnHost = host ?? {};
      if (session) own.set(key, given);
      try {
        return await answerOne(member, by, approval, allow, at, [], progress, host, null);
      } finally {
        const over = () => forget(own, key, given);
        if (by.goesOn) void by.goesOn.then(over);
        else over();
      }
    },

    async stop(member, thread) {
      if (!member.user || !(await server.available())) return false;
      const { own, session } = await placeOf(member.user, thread);
      const { token } = await grant(member, own);
      // the turn this runtime follows, else the session's last one: the harness keeps it, so a
      // stop finds the turn even when the send was followed elsewhere (another wake, another call)
      const key = turnKey(member.user, thread);
      let current = (await posting.get(key)) ?? turns.get(key);
      if (!current && session) {
        const last = await call({
          method: "GET",
          path: `/v1/sessions/${encodeURIComponent(session)}/items?order=desc&limit=1`,
          token,
        });
        const items = (last.body as { items?: Item[] } | undefined)?.items ?? [];
        current = last.status < 400 && items[0]?.turn ? String(items[0].turn) : undefined;
      }
      if (!current) return false;
      const turn = await call({
        method: "GET",
        path: `/v1/turns/${encodeURIComponent(current)}`,
        token,
      });
      const status = String((turn.body as Item | undefined)?.status);
      if (turn.status >= 400 || !(RUNNING.has(status) || status === "waiting")) return false;
      const answer = await call({
        method: "POST",
        path: `/v1/turns/${encodeURIComponent(current)}/cancel`,
        token,
      });
      return answer.status < 400;
    },

    async history(member, thread) {
      const { own, session } = await placeOf(member.user, thread);
      if (!session || !(await server.available())) return [];
      const { token } = await grant(member, own);
      return heldBy(token, session);
    },

    async hasThread(user, thread) {
      return !!(await placeOf(user, thread)).session;
    },

    async clear(user, thread) {
      await server.setSession(user, undefined, thread);
      await server.setSession(user, undefined, heldThread(thread));
    },
  };
}
