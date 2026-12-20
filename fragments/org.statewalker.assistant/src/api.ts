// The assistant fragment's public contract (statewalker/statewalker-root#847, A3): an agent session
// per member of the runtime (statewalker-platform#324) on statewalker-ai's harness, through
// system.agents (statewalker/statewalker-root#940-#945), its tools the commands exposed to agents,
// its calls under the user's policy. Only ask-user is exposed to agents: no agent drives a session.

import { adapterToken, commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.assistant";

/** One step of the session: what the user said, what the agent answered, a tool's call. */
export interface SessionEvent {
  role: "user" | "agent" | "tool";
  text: string;
  at: number;
}

/** What the policy says for a command's access level. */
export type Decision = "allow" | "ask" | "block";

/** Sends the user's text to the caller's session's model and runs its turn: the events it added.
 * `stream`: a key of `TurnStreams` the turn's progress goes to while it runs. */
export const Send = commandToken<{ text: string; stream?: string }, { events: SessionEvent[] }>(
  `${ID}/send`,
);
/** The caller's session's events, oldest first. */
export const History = commandToken<Record<string, never>, { events: SessionEvent[] }>(
  `${ID}/history`,
  { access: "read" },
);
/** The approvals the caller's agent waits on (statewalker/statewalker-root#941): a call their
 * policy asks about, or a file change the harness asks about, kept while the runtime sleeps. */
export const Approvals = commandToken<
  Record<string, never>,
  { approvals: { id: string; reason: string; action?: { method: string; path?: string } }[] }
>(`${ID}/approvals`, { access: "read" });
/** Answers one of the caller's approvals: allowed, the call runs once and the turn goes on; the
 * events the turn adds. */
export const AnswerApproval = commandToken<
  { id: string; allow: boolean; stream?: string },
  { events: SessionEvent[] }
>(`${ID}/answer-approval`, {
  access: "read",
  input: {
    type: "object",
    properties: { id: { type: "string" }, allow: { type: "boolean" }, stream: { type: "string" } },
    required: ["id", "allow"],
    additionalProperties: false,
  },
});
/** Stops the caller's running turn: whether one was running. */
export const StopTurn = commandToken<Record<string, never>, { stopped: boolean }>(`${ID}/stop`, {
  access: "read",
});
/** A new session for the caller: their events go. */
export const ClearSession = commandToken<Record<string, never>, { events: SessionEvent[] }>(
  `${ID}/clear`,
);
/** One turn of a session another fragment keeps (A8: the chat fragment's sessions): the user's
 * text; answers the events the turn adds, the user's first. The tools, the policy, the approvals
 * and the agent plugins are this fragment's, the model the owner's (system.agents), and the calls
 * run as the caller. `thread` names the caller's harness session the turn goes to (one per chat
 * session, statewalker/statewalker-root#943), which keeps its history; none, their current one.
 * Throws why where no agents run (plain Node, no model chosen). Not exposed: no agent runs turns. */
export const RunTurn = commandToken<
  { text: string; stream?: string; thread?: string },
  { events: SessionEvent[] }
>(`${ID}/turn`);

/** A running turn's progress (statewalker/statewalker-root#908): a view action that runs `Send`
 * or `RunTurn` with `stream: key` listens to `key` as its member and gets the turn's events so
 * far each time they grow (the user's, then the agent's text as it comes, then each tool call),
 * until the turn ends. In the runtime only, never on the wire. A turn reaches only the listeners
 * of its own member: a key another member names (the key is a random id, and even if learned)
 * takes nothing to them, and `has` says nothing of their turns. */
export interface TurnStreamsApi {
  /** Calls `listener` with `user`'s turn's events so far; returns the function that stops it. */
  listen(key: string, user: string, listener: (events: SessionEvent[]) => void): () => void;
  /** The turn's side, as its member `user`: tells `key`'s listeners of that member. */
  publish(key: string, user: string, events: SessionEvent[]): void;
  /** Whether `user` listens to `key` (a turn with no listener does not type its answer out). */
  has(key: string, user: string): boolean;
}
export const TurnStreams = adapterToken<TurnStreamsApi>(`${ID}/turn-streams`);

/** The default: listeners by key, in the runtime. */
export function turnStreams(): TurnStreamsApi {
  /** By key and member: each listener hears only its own member's turns. */
  const listeners = new Map<string, Set<(events: SessionEvent[]) => void>>();
  const slot = (key: string, user: string) => JSON.stringify([key, user]);
  return {
    listen(key, user, listener) {
      const at = slot(key, user);
      const set = listeners.get(at) ?? new Set();
      set.add(listener);
      listeners.set(at, set);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(at);
      };
    },
    publish(key, user, events) {
      for (const listener of [...(listeners.get(slot(key, user)) ?? [])])
        listener(events.map((e) => ({ ...e })));
    },
    has: (key, user) => !!listeners.get(slot(key, user))?.size,
  };
}

/** A new stream key: a random id, so nobody guesses another's. */
export const streamKey = (): string => crypto.randomUUID();

/** How often a streamed turn is published at most (ADR surface-data-and-editor-races, 5). */
export const STREAM_MS = 100;

/** Throttles a view action's `flush`: `push()` publishes now when the last one is `ms` old, else
 * once that much has passed; `stop()` drops what is pending (the action's end writes it). */
export function throttled(flush: () => Promise<void>, ms = STREAM_MS) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => {
    timer = undefined;
    last = Date.now();
    void flush().catch(() => {});
  };
  return {
    push() {
      if (timer) return;
      const wait = last + ms - Date.now();
      if (wait <= 0) now();
      else timer = setTimeout(now, wait);
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
/** Opens the caller's Chat view (`chatView`). */
export const ShowChat = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

/** The Chat view of the runtime's own work (no caller: an in-process call). */
export const CHAT_VIEW = "chat";
/** A member's Chat view: theirs alone (its `params.user`), so the hub serves it only to their
 * connections (statewalker-platform#324). */
export const chatView = (user: string) =>
  user ? `assistant-chat-${encodeURIComponent(user)}` : CHAT_VIEW;
export const CHAT_TYPE = `${ID}/chat`;

/** An agent's question to the user, as a dialog form (A4): `fields` names its inputs, else one,
 * `answer`. Answers `{ answers }`, or `{ cancelled: true }`; with no page to ask, it fails
 * "unavailable". Exposed to agents as a read: it only asks. */
export const AskUser = commandToken<
  { title: string; question: string; fields?: string[] },
  { answers: Record<string, string> } | { cancelled: true }
>(`${ID}/ask-user`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: {
      title: { type: "string", description: "The dialog's title" },
      question: { type: "string", description: "What to ask" },
      fields: { type: "array", items: { type: "string" }, description: "The answers' names" },
    },
    required: ["title", "question"],
    additionalProperties: false,
  },
});

/** What a view tells an agent that asks (A7): a fragment provides one per view it describes, on
 * the workspace; `describe` gives what it shows now. */
export interface AgentContextApi {
  view: string;
  description: string;
  describe(): Promise<unknown>;
}
export const AgentContext = adapterToken<AgentContextApi>(`${ID}/context`);

/** What the open views describe (A7): an agent's read. */
export const GetContext = commandToken<
  Record<string, never>,
  { views: { view: string; description: string; content: unknown }[] }
>(`${ID}/get-context`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: { type: "object", properties: {}, additionalProperties: false },
});

/** An agent plugin a fragment carries (A6): instructions every session gets, the skills it
 * names. A fragment provides one on the workspace; it joins while the fragment is installed. */
export interface AgentPluginApi {
  name: string;
  instructions: string;
  skills?: string[];
  agents?: string[];
}
export const AgentPlugin = adapterToken<AgentPluginApi>(`${ID}/plugin`);

/** An agent's run (statewalker/statewalker-root#858): a turn that calls tools. Every hook provided
 * on the workspace (its provider's `create` gets the workspace) runs once, in order, before the
 * turn's first tool call, with the turn's text and user (none for the runtime's own turn): the git
 * fragment takes a checkpoint there. A hook that throws stops the turn's calls; the turn says
 * why. */
export interface AgentRunHook {
  before(run: { text: string; user?: string }): Promise<void>;
}
export const AgentRunHooks = adapterToken<AgentRunHook>(`${ID}/run-hook`);

/** The name an agent's calls carry in their token (core.app-runtime/access `asAgent`): path rules for agents
 * hold for them. */
export const AGENT = "assistant";
