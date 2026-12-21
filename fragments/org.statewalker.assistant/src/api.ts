// The assistant fragment's public contract (statewalker/statewalker-root#847, A3): an agent session
// per member of the runtime (statewalker-platform#324) on statewalker-ai's harness, through
// system.agents (statewalker/statewalker-root#940-#945), its tools the commands exposed to agents,
// its calls under the user's policy. Only ask-user and get-context are exposed to agents: no agent
// drives a session. In the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1012): its commands with their title, input, output and errors (in
// Valibot, plain JSON Schema at run time), its adapters, its typed change and its view.

import {
  type AdapterToken,
  adapterToken,
  changeToken,
  commandToken,
} from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.assistant";

const EventSchema = v.object({
  role: v.pipe(
    v.picklist(["user", "agent", "tool"]),
    v.description("Who: the user, the agent, a tool"),
  ),
  text: v.pipe(v.string(), v.description("What was said, or the tool's call")),
  at: v.pipe(v.number(), v.description("When (ms)")),
});
/** One step of the session: what the user said, what the agent answered, a tool's call. */
export type SessionEvent = v.InferOutput<typeof EventSchema>;

/** What the policy says for a command's access level. */
export type Decision = "allow" | "ask" | "block";

const Events = json(
  v.object({ events: v.pipe(v.array(EventSchema), v.description("The session's events")) }),
);
const Said = v.pipe(v.string(), v.regex(/\S/), v.description("What the user says (not empty)"));
const Stream = v.optional(
  v.pipe(v.string(), v.description("A key of TurnStreams the turn's progress goes to")),
);
/** Where no agents run (plain Node, no model chosen): why, as the agents say. */
const Unavailable = json(v.pipe(v.object({ reason: v.string() }), v.description("{reason}")));

/** Sends the user's text to the caller's session's model and runs its turn: the events it added.
 * `stream`: a key of `TurnStreams` the turn's progress goes to while it runs. */
export const Send = commandToken(`${ID}/send`, {
  title: "Send to the Assistant",
  input: json(v.strictObject({ text: Said, stream: Stream })),
  output: Events,
  errors: { unavailable: Unavailable },
});
/** The caller's session's events, oldest first. */
export const History = commandToken(`${ID}/history`, {
  title: "Session",
  access: "read",
  input: json(v.strictObject({})),
  output: Events,
});
/** The approvals the caller's agent waits on (statewalker/statewalker-root#941): a call their
 * policy asks about, or a file change the harness asks about, kept while the runtime sleeps. */
export const Approvals = commandToken(`${ID}/approvals`, {
  title: "Waiting Approvals",
  access: "read",
  input: json(v.strictObject({})),
  output: json(
    v.object({
      approvals: v.pipe(
        v.array(
          v.object({
            id: v.string(),
            reason: v.string(),
            action: v.optional(v.object({ method: v.string(), path: v.optional(v.string()) })),
          }),
        ),
        v.description("The approvals waiting"),
      ),
    }),
  ),
});
/** Answers one of the caller's approvals: allowed, the call runs once and the turn goes on; the
 * events the turn adds. */
export const AnswerApproval = commandToken(`${ID}/answer-approval`, {
  title: "Answer an Approval",
  access: "read",
  input: json(
    v.strictObject({
      id: v.pipe(v.string(), v.description("The approval's id (from approvals)")),
      allow: v.pipe(v.boolean(), v.description("Whether the call runs")),
      stream: Stream,
    }),
  ),
  output: Events,
  errors: { unavailable: Unavailable },
});
/** Stops the caller's running turn: whether one was running. */
export const StopTurn = commandToken(`${ID}/stop`, {
  title: "Stop",
  access: "read",
  input: json(v.strictObject({})),
  output: json(
    v.object({ stopped: v.pipe(v.boolean(), v.description("Whether a turn was running")) }),
  ),
});
/** A new session for the caller: their events go. */
export const ClearSession = commandToken(`${ID}/clear`, {
  title: "New Session",
  input: json(v.strictObject({})),
  output: Events,
});
/** One turn of a session another fragment keeps (A8: the chat fragment's sessions): the user's
 * text; answers the events the turn adds, the user's first. The tools, the policy, the approvals
 * and the agent plugins are this fragment's, the model the owner's (system.agents), and the calls
 * run as the caller. `thread` names the caller's harness session the turn goes to (one per chat
 * session, statewalker/statewalker-root#943), which keeps its history; none, their current one.
 * Fails `unavailable`, with why, where no agents run (plain Node, no model chosen). Not exposed:
 * no agent runs turns. */
export const RunTurn = commandToken(`${ID}/turn`, {
  title: "Run a Turn",
  input: json(
    v.strictObject({
      text: Said,
      stream: Stream,
      thread: v.optional(
        v.pipe(v.string(), v.description("The caller's harness session the turn goes to")),
      ),
    }),
  ),
  output: Events,
  errors: { unavailable: Unavailable },
});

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
export const ShowChat = commandToken(`${ID}/show`, {
  title: "Chat",
  access: "read",
  output: json(v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) })),
});

/** The Chat views' transcripts, kept by the server part (each member's, `user`; "" the runtime's
 * own): the only part of the runtime half that knows the server part. It acts as its caller. */
export interface TranscriptsApi {
  events(user: string): Promise<SessionEvent[]>;
  /** Appends a turn's events; the transcript then. */
  append(user: string, events: SessionEvent[]): Promise<SessionEvent[]>;
  /** Empties it; none. */
  clear(user: string): Promise<SessionEvent[]>;
}
export const Transcripts = adapterToken<TranscriptsApi>(`${ID}/transcripts`);

/** A member's transcript changed (`user`): their Chat view reads again. */
export const TranscriptChanged = changeToken<{ user: string }>(`${ID}/transcript-changed`);

/** The Chat view of the runtime's own work (no caller: an in-process call). */
export const CHAT_VIEW = "chat";
/** A member's Chat view: theirs alone (its `params.user`), so the hub serves it only to their
 * connections (statewalker-platform#324). */
export const chatView = (user: string) =>
  user ? `assistant-chat-${encodeURIComponent(user)}` : CHAT_VIEW;
export const CHAT_TYPE = `${ID}/chat`;

/** An agent's question to the user, as a dialog form (A4): `fields` names its inputs, else one,
 * `answer`. Answers `{ answers }`, or `{ cancelled: true }`; with no page to ask, it fails
 * `unavailable`. Exposed to agents as a read: it only asks. */
export const AskUser = commandToken(`${ID}/ask-user`, {
  title: "Ask the User",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      title: v.pipe(v.string(), v.description("The dialog's title")),
      question: v.pipe(v.string(), v.description("What to ask")),
      fields: v.optional(v.pipe(v.array(v.string()), v.description("The answers' names"))),
    }),
  ),
  // an object (one of the two properties), so MCP's structuredContent is the answer itself
  output: json(
    v.object({
      answers: v.optional(
        v.pipe(v.record(v.string(), v.string()), v.description("The answers, by name")),
      ),
      cancelled: v.optional(v.pipe(v.literal(true), v.description("The user declined"))),
    }),
  ),
  errors: {
    unavailable: json(v.pipe(v.object({}), v.description("No page to ask the user"))),
  },
});

/** What an agent context's `describe` runs with: the get-context call's context (core.kernel's
 * `Ctx`), whose adapters act as its caller. */
export interface AgentContextScope {
  get<T>(token: AdapterToken<T>): T;
}

/** What a view tells an agent that asks (A7): a fragment provides one per view it describes, on
 * the workspace; `describe` gives what it shows now, read as the asking call's caller. */
export interface AgentContextApi {
  view: string;
  description: string;
  describe(ctx: AgentContextScope): Promise<unknown>;
}
export const AgentContext = adapterToken<AgentContextApi>(`${ID}/context`);

/** What the open views describe (A7): an agent's read. */
export const GetContext = commandToken(`${ID}/get-context`, {
  title: "What the Views Show",
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(
    v.object({
      views: v.pipe(
        v.array(v.object({ view: v.string(), description: v.string(), content: v.unknown() })),
        v.description("Each open view an agent may read: its id, what it is, what it shows"),
      ),
    }),
  ),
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
