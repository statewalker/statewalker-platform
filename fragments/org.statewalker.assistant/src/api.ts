// The assistant fragment's public contract (statewalker/statewalker-root#847, A3): an agent session
// per runtime on a fake model, its tools the commands exposed to agents, its calls under the
// user's policy. None of its commands is exposed to agents: no agent drives a session.

import { commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.assistant";

/** One step of the session: what the user said, what the agent answered, a tool's call. */
export interface SessionEvent {
  role: "user" | "agent" | "tool";
  text: string;
  at: number;
}

/** What the policy says for a command's access level. */
export type Decision = "allow" | "ask" | "block";

/** Sends the user's text to the session's model and runs its turn: the events it added. */
export const Send = commandToken<{ text: string }, { events: SessionEvent[] }>(`${ID}/send`);
/** The session's events, oldest first. */
export const History = commandToken<Record<string, never>, { events: SessionEvent[] }>(
  `${ID}/history`,
  { access: "read" },
);
/** A new session: the events go. */
export const ClearSession = commandToken<Record<string, never>, { events: SessionEvent[] }>(
  `${ID}/clear`,
);
/** Opens the Chat view. */
export const ShowChat = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

export const CHAT_VIEW = "chat";
export const CHAT_TYPE = `${ID}/chat`;
