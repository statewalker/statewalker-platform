// The chat fragment's public contract (statewalker/statewalker-platform#313): sandclaw's chat-mini
// sessions on the platform. A session is its member's alone (a command acts on its caller's), a
// list of events kept in the fragment's instance; each
// turn runs through the assistant (`RunTurn`), so its tools, policy and model are the assistant's.
// No command here is exposed to agents: no agent drives a chat.

import { commandToken } from "@statewalker/core.kernel";
import type { SessionEvent } from "@statewalker/fragment.assistant/api";

export type { SessionEvent };

export const ID = "org.statewalker.chat";

/** A session, as the list shows it. */
export interface ChatSession {
  id: string;
  title: string;
  /** When it was created and last changed (ms since the epoch). */
  created: number;
  updated: number;
}

type Id = { id: string };
type Events = { events: SessionEvent[] };

/** A new session (untitled: its first message names it), opened in its view. */
export const NewSession = commandToken<{ title?: string }, Id & { surfaceId: string }>(`${ID}/new`);
/** The sessions, the last changed first. */
export const ListSessions = commandToken<Record<string, never>, { sessions: ChatSession[] }>(
  `${ID}/list`,
  { access: "read" },
);
/** Sends the user's text to a session and runs its turn: the events it added. */
export const SendMessage = commandToken<Id & { text: string; stream?: string }, Events>(
  `${ID}/send`,
);
/** A session's events, oldest first. */
export const SessionHistory = commandToken<Id, Events>(`${ID}/history`, { access: "read" });
export const RenameSession = commandToken<Id & { title: string }, ChatSession>(`${ID}/rename`);
/** Deletes a session and closes its view. */
export const DeleteSession = commandToken<Id, { ok: true }>(`${ID}/delete`);
/** Opens a session's view. */
export const OpenSession = commandToken<Id, { surfaceId: string }>(`${ID}/open`, {
  access: "read",
});
/** Opens the Sessions view. */
export const ShowSessions = commandToken<Record<string, never>, { surfaceId: string }>(
  `${ID}/sessions`,
  { access: "read" },
);

/** A member's part of a view id: lower case letters, digits and hyphens. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
/** The Sessions view: one per member (its `params.user`). */
export const SESSIONS_VIEW_PREFIX = "chat-list-";
export const sessionsView = (user: string) => `${SESSIONS_VIEW_PREFIX}${part(user)}`;
export const SESSIONS_TYPE = `${ID}/sessions`;
/** A session's view: one per session (`params.user`, `params.session`). */
export const SESSION_TYPE = `${ID}/session`;
export const SESSION_VIEW_PREFIX = "chat-session-";
export const sessionView = (user: string, id: string) =>
  `${SESSION_VIEW_PREFIX}${part(user)}-${part(id)}`;

/** The client half's components: each draws its view object's whole data model. */
export const CHAT_SESSION = "ChatSession";
export const CHAT_SESSIONS = "ChatSessions";
