// The assistant fragment's public contract (statewalker/statewalker-root#847, A3): an agent session
// per member of the runtime (statewalker-platform#324) on a fake model, its tools the commands exposed to agents, its calls under the
// user's policy. Only ask-user is exposed to agents: no agent drives a session.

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

/** Sends the user's text to the caller's session's model and runs its turn: the events it added. */
export const Send = commandToken<{ text: string }, { events: SessionEvent[] }>(`${ID}/send`);
/** The caller's session's events, oldest first. */
export const History = commandToken<Record<string, never>, { events: SessionEvent[] }>(
  `${ID}/history`,
  { access: "read" },
);
/** A new session for the caller: their events go. */
export const ClearSession = commandToken<Record<string, never>, { events: SessionEvent[] }>(
  `${ID}/clear`,
);
/** One turn of a session another fragment keeps (A8: the chat fragment's sessions): its earlier
 * events and the user's text; answers the events the turn adds, the user's first. The tools, the
 * policy, the approvals, the agent plugins and the model provider are this fragment's, and the
 * calls run as the caller. Not exposed: no agent runs turns. */
export const RunTurn = commandToken<
  { history: SessionEvent[]; text: string },
  { events: SessionEvent[] }
>(`${ID}/turn`);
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

/** The name an agent's calls carry in their token (core.access `asAgent`): path rules for agents
 * hold for them. */
export const AGENT = "assistant";
